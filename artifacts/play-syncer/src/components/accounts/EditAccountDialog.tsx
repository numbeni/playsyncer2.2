import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import {
  useUpdateAccount,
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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { toPersianDigits } from "@/lib/persian";
import { Loader2, Pencil } from "lucide-react";

type AccountDetailType = GameAccountsResponse["accounts"][number];

const schema = z.object({
  email: z.string().min(1, "ایمیل الزامی است").email("فرمت ایمیل نامعتبر است"),
  password: z.string().min(1, "رمز عبور الزامی است"),
  emailPassword: z.string().min(1, "رمز ایمیل الزامی است"),
  onlineId: z.string().optional(),
  familyManagementEmail: z.string().email("فرمت ایمیل نامعتبر است").optional().or(z.literal("")),
  familyManagementPassword: z.string().optional(),
  backupCodesRaw: z.string().optional(),
  birthDate: z.string().optional(),
  notes: z.string().optional(),
  status: z.enum(["available", "sold", "disabled"]),
});

type FormValues = z.infer<typeof schema>;

function parseBackupCodes(raw: string | undefined): string[] | undefined {
  if (!raw || !raw.trim()) return undefined;
  const codes = raw
    .split(/[\n|,]/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
  return codes.length > 0 ? codes : undefined;
}

function toDateInputValue(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

export function EditAccountDialog({
  account,
  gameId,
  disabled,
}: {
  account: AccountDetailType;
  gameId: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: account.email,
      password: account.password,
      emailPassword: account.emailPassword,
      onlineId: account.onlineId ?? "",
      familyManagementEmail: account.familyManagementEmail ?? "",
      familyManagementPassword: account.familyManagementPassword ?? "",
      backupCodesRaw: (account.backupCodes ?? []).join("\n"),
      birthDate: toDateInputValue(account.birthDate),
      notes: account.notes ?? "",
      status: account.status as FormValues["status"],
    },
  });

  useEffect(() => {
    if (open) {
      form.reset({
        email: account.email,
        password: account.password,
        emailPassword: account.emailPassword,
        onlineId: account.onlineId ?? "",
        familyManagementEmail: account.familyManagementEmail ?? "",
        familyManagementPassword: account.familyManagementPassword ?? "",
        backupCodesRaw: (account.backupCodes ?? []).join("\n"),
        birthDate: toDateInputValue(account.birthDate),
        notes: account.notes ?? "",
        status: account.status as FormValues["status"],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, account]);

  const updateAccount = useUpdateAccount();
  const hasSlots = account.slots.length > 0;

  async function onSubmit(values: FormValues) {
    try {
      await updateAccount.mutateAsync({
        id: account.id,
        data: {
          email: values.email,
          password: values.password,
          emailPassword: values.emailPassword,
          onlineId: values.onlineId || undefined,
          familyManagementEmail: values.familyManagementEmail || undefined,
          familyManagementPassword: values.familyManagementPassword || undefined,
          backupCodes: parseBackupCodes(values.backupCodesRaw),
          birthDate: values.birthDate || undefined,
          notes: values.notes || undefined,
          status: values.status,
          // platformType is intentionally omitted — see PART C note below.
        },
      });
      await queryClient.invalidateQueries({ queryKey: getGetGameAccountsQueryKey(gameId) });
      toast({ title: `اکانت #${toPersianDigits(account.accountNumber)} ذخیره شد` });
      setOpen(false);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "خطا در ذخیره تغییرات",
        description: err instanceof Error ? err.message : "لطفاً دوباره تلاش کنید.",
      });
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        title={disabled ? "نیازمند سطح دسترسی" : "ویرایش اکانت"}
        className={
          disabled
            ? "text-muted-foreground/50 hover:text-foreground p-1 rounded cursor-not-allowed"
            : "text-muted-foreground hover:text-primary transition-colors p-1 rounded"
        }
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>ویرایش اکانت #{toPersianDigits(account.accountNumber)}</DialogTitle>
        </DialogHeader>

        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5 col-span-2">
              <Label>ایمیل</Label>
              <Input dir="ltr" className="font-mono" {...form.register("email")} />
              {form.formState.errors.email && (
                <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>رمز عبور PlayStation</Label>
              <Input dir="ltr" className="font-mono" {...form.register("password")} />
            </div>

            <div className="space-y-1.5">
              <Label>رمز ایمیل</Label>
              <Input dir="ltr" className="font-mono" {...form.register("emailPassword")} />
            </div>

            <div className="space-y-1.5">
              <Label>شناسه آنلاین (Online ID)</Label>
              <Input dir="ltr" className="font-mono" {...form.register("onlineId")} />
            </div>

            <div className="space-y-1.5">
              <Label>تاریخ ثبت اکانت (Entered Date)</Label>
              <Input type="date" dir="ltr" className="font-mono" {...form.register("birthDate")} />
            </div>

            <div className="space-y-1.5">
              <Label>ایمیل مدیریت خانواده</Label>
              <Input dir="ltr" className="font-mono" {...form.register("familyManagementEmail")} />
            </div>

            <div className="space-y-1.5">
              <Label>رمز مدیریت خانواده</Label>
              <Input dir="ltr" className="font-mono" {...form.register("familyManagementPassword")} />
            </div>

            <div className="space-y-1.5">
              <Label>وضعیت</Label>
              <Select
                value={form.watch("status")}
                onValueChange={(v) => form.setValue("status", v as FormValues["status"])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="available">موجود</SelectItem>
                  <SelectItem value="sold">فروخته شده</SelectItem>
                  <SelectItem value="disabled">غیرفعال</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>پلتفرم</Label>
              <Input
                disabled
                dir="ltr"
                className="font-mono opacity-60"
                value={account.platformType === "PS4_PS5" ? "PS4 + PS5" : "PS5"}
                title={
                  hasSlots
                    ? "چون این اکانت اسلات دارد، تغییر پلتفرم غیرفعال است تا اسلات‌ها بازآرایی ناخواسته نشوند."
                    : "تغییر پلتفرم پس از ساخت اسلات‌های اکانت پشتیبانی نمی‌شود."
                }
              />
            </div>

            <div className="space-y-1.5 col-span-2">
              <Label>کدهای بازیابی (هر کد در یک خط، یا جدا شده با | یا ,)</Label>
              <Textarea dir="ltr" className="font-mono text-sm" rows={3} {...form.register("backupCodesRaw")} />
            </div>

            <div className="space-y-1.5 col-span-2">
              <Label>یادداشت</Label>
              <Textarea rows={2} {...form.register("notes")} />
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            نوع پلتفرم پس از ساخت اکانت قابل تغییر نیست تا اسلات‌های موجود بدون بازآرایی دستی حفظ شوند.
          </p>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={updateAccount.isPending}
            >
              انصراف
            </Button>
            <Button type="submit" disabled={updateAccount.isPending} className="gap-1.5">
              {updateAccount.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
              ذخیره تغییرات
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
