import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useUpdateSlotStatus,
  useAssignCustomer,
  useUpdateCustomerStatus,
  getGetGameAccountsQueryKey,
  type GameAccountsResponse,
} from "@workspace/api-client-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { formatSlotLabel } from "@/lib/accountFormat";
import { Loader2, UserPlus, Settings2 } from "lucide-react";

type AccountDetailType = GameAccountsResponse["accounts"][number];
type SlotType = AccountDetailType["slots"][number];

const SLOT_STATUS_OPTIONS = [
  { value: "available", label: "موجود" },
  { value: "reserved", label: "رزرو شده" },
  { value: "sold", label: "فروخته شده" },
  { value: "disabled", label: "غیرفعال" },
] as const;

const CUSTOMER_STATUS_OPTIONS = [
  { value: "INACTIVE", label: "غیرفعال" },
  { value: "REFUNDED", label: "بازپرداخت شده" },
  { value: "TRANSFERRED", label: "منتقل شده" },
  { value: "CANCELLED", label: "لغو شده" },
] as const;

/**
 * PART D — Slot & Customer Management MVP.
 *
 * Compact operations surface for a single slot: change slot status, assign
 * a new customer (multiple ACTIVE customers per slot are intentionally
 * allowed — no "one customer per slot" guard here), and move an existing
 * ACTIVE customer to a terminal state. Lives inside the details accordion
 * so the main Telegram-style credential card never grows or changes shape.
 */
export function SlotOperations({
  slot,
  gameId,
  disabled,
}: {
  slot: SlotType;
  gameId: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [orderReference, setOrderReference] = useState("");
  const [description, setDescription] = useState("");

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const updateSlotStatus = useUpdateSlotStatus();
  const assignCustomer = useAssignCustomer();
  const updateCustomerStatus = useUpdateCustomerStatus();

  const label = formatSlotLabel(slot.slotType, slot.platform);

  async function invalidate() {
    await queryClient.invalidateQueries({ queryKey: getGetGameAccountsQueryKey(gameId) });
  }

  async function handleStatusChange(status: string) {
    if (status === slot.status) return;
    try {
      await updateSlotStatus.mutateAsync({ slotId: slot.id, data: { status: status as never } });
      await invalidate();
      toast({ title: `وضعیت اسلات ${label} به‌روزرسانی شد` });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "خطا در تغییر وضعیت اسلات",
        description: err instanceof Error ? err.message : "انتقال وضعیت مجاز نیست.",
      });
    }
  }

  async function handleAddCustomer() {
    if (!phoneNumber.trim()) {
      toast({ variant: "destructive", title: "شماره تماس الزامی است" });
      return;
    }
    try {
      await assignCustomer.mutateAsync({
        slotId: slot.id,
        data: {
          phoneNumber: phoneNumber.trim(),
          orderReference: orderReference.trim() || undefined,
          description: description.trim() || undefined,
        },
      });
      await invalidate();
      toast({ title: "مشتری به اسلات اضافه شد" });
      setPhoneNumber("");
      setOrderReference("");
      setDescription("");
      setAddCustomerOpen(false);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "خطا در ثبت مشتری",
        description: err instanceof Error ? err.message : "لطفاً دوباره تلاش کنید.",
      });
    }
  }

  async function handleCustomerStatusChange(customerId: string, status: string) {
    try {
      await updateCustomerStatus.mutateAsync({ customerId, data: { status: status as never } });
      await invalidate();
      toast({ title: "وضعیت مشتری به‌روزرسانی شد" });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "خطا در تغییر وضعیت مشتری",
        description: err instanceof Error ? err.message : "این مشتری ممکن است در وضعیت نهایی باشد.",
      });
    }
  }

  const activeCustomers = slot.activeCustomers ?? [];

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(true)}
          title={disabled ? "نیازمند سطح دسترسی" : "عملیات اسلات"}
          className={
            disabled
              ? "p-1 rounded text-muted-foreground/40 cursor-not-allowed"
              : "p-1 rounded text-muted-foreground hover:text-primary transition-colors"
          }
        >
          <Settings2 className="w-3.5 h-3.5" />
        </button>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle dir="ltr" className="font-mono text-base">
              {label}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>وضعیت اسلات</Label>
              <Select value={slot.status} onValueChange={handleStatusChange}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SLOT_STATUS_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>مشتریان فعال</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5 h-7 text-xs"
                  onClick={() => setAddCustomerOpen(true)}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  افزودن مشتری
                </Button>
              </div>

              {activeCustomers.length === 0 ? (
                <p className="text-xs text-muted-foreground">مشتری فعالی ثبت نشده است.</p>
              ) : (
                <div className="space-y-2">
                  {activeCustomers.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 bg-muted/30 rounded-md px-2.5 py-2 border border-border/20"
                    >
                      <div dir="ltr" className="font-mono text-xs">
                        {c.phoneNumber} {c.orderReference && `(#${c.orderReference.replace(/^#/, "")})`}
                      </div>
                      <Select onValueChange={(v) => handleCustomerStatusChange(c.id, v)}>
                        <SelectTrigger className="w-32 h-7 text-xs">
                          <SelectValue placeholder="تغییر وضعیت" />
                        </SelectTrigger>
                        <SelectContent>
                          {CUSTOMER_STATUS_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value} className="text-xs">
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              بستن
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={addCustomerOpen} onOpenChange={setAddCustomerOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>افزودن مشتری به {label}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>شماره تماس</Label>
              <Input
                dir="ltr"
                className="font-mono"
                placeholder="09xxxxxxxxx"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>شماره سفارش</Label>
              <Input
                dir="ltr"
                className="font-mono"
                value={orderReference}
                onChange={(e) => setOrderReference(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>توضیحات</Label>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={() => setAddCustomerOpen(false)}>
              انصراف
            </Button>
            <Button
              type="button"
              onClick={handleAddCustomer}
              disabled={assignCustomer.isPending}
              className="gap-1.5"
            >
              {assignCustomer.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
              ثبت مشتری
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
