import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQueryClient } from "@tanstack/react-query";
import {
  useCreateAccount,
  useCreateSlot,
  getGetGameAccountsQueryKey,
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
import { defaultSlotsForPlatformType } from "@/lib/accountFormat";
import { Loader2, Plus } from "lucide-react";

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
  platformType: z.enum(["PS5_ONLY", "PS4_PS5"]),
});

type FormValues = z.infer<typeof schema>;

/** Accepts one code per line, or codes separated by `|` or `,`. */
function parseBackupCodes(raw: string | undefined): string[] | undefined {
  if (!raw || !raw.trim()) return undefined;
  const codes = raw
    .split(/[\n|,]/)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
  return codes.length > 0 ? codes : undefined;
}

export function AddAccountDialog({ gameId }: { gameId: string }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: "",
      password: "",
      emailPassword: "",
      onlineId: "",
      familyManagementEmail: "",
      familyManagementPassword: "",
      backupCodesRaw: "",
      birthDate: "",
      notes: "",
      platformType: "PS4_PS5",
    },
  });

  const createAccount = useCreateAccount();
  const createSlot = useCreateSlot();

  const backupCodesRaw = form.watch("backupCodesRaw");
  const backupPreview = parseBackupCodes(backupCodesRaw)?.join(" | ") ?? "—";

  async function onSubmit(values: FormValues) {
    try {
      const account = await createAccount.mutateAsync({
        data: {
          gameId,
          email: values.email,
          password: values.password,
          emailPassword: values.emailPassword,
          onlineId: values.onlineId || undefined,
          familyManagementEmail: values.familyManagementEmail || undefined,
          familyManagementPassword: values.familyManagementPassword || undefined,
          backupCodes: parseBackupCodes(values.backupCodesRaw),
          birthDate: values.birthDate || undefined,
          notes: values.notes || undefined,
          platformType: values.platformType,
        },
      });

      // PART B.1 — create default slots based on platformType right after
      // account creation. Backend does not yet offer an atomic
      // "account + slots" endpoint, so this is a best-effort sequential
      // follow-up. If any slot creation fails, the account itself was
      // already created successfully — surface a clear partial-state
      // warning instead of silently losing the error.
      const defaultSlots = defaultSlotsForPlatformType(values.platformType);
      const failures: string[] = [];
      for (const slot of defaultSlots) {
        try {
          await createSlot.mutateAsync({
            accountId: account.id,
            data: { slotType: slot.slotType, platform: slot.platform },
          });
        } catch {
          failures.push(`${slot.slotType} ${slot.platform}`);
        }
      }

      await queryClient.invalidateQueries({ queryKey: getGetGameAccountsQueryKey(gameId) });

      if (failures.length > 0) {
        toast({
          variant: "destructive",
          title: "اکانت ساخته شد، اما برخی اسلات‌ها ایجاد نشدند",
          description: `اسلات‌های ناموفق: ${failures.join("، ")}. اکانت #${account.accountNumber} از طریق ویرایش قابل تکمیل است.`,
        });
      } else {
        toast({ title: `اکانت #${account.accountNumber} با موفقیت ایجاد شد` });
      }

      form.reset();
      setOpen(false);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "خطا در ایجاد اکانت",
        description: err instanceof Error ? err.message : "لطفاً دوباره تلاش کنید.",
      });
    }
  }

  const isSubmitting = createAccount.isPending || createSlot.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) form.reset();
      }}
    >
      <Button size="sm" className="gap-1.5 mt-0.5 shrink-0" onClick={() => setOpen(true)}>
        <Plus className="w-4 h-4" />
        <span>افزودن اکانت</span>
      </Button>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>افزودن اکانت</DialogTitle>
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
              {form.formState.errors.password && (
                <p className="text-xs text-destructive">{form.formState.errors.password.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>رمز ایمیل</Label>
              <Input dir="ltr" className="font-mono" {...form.register("emailPassword")} />
              {form.formState.errors.emailPassword && (
                <p className="text-xs text-destructive">{form.formState.errors.emailPassword.message}</p>
              )}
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
              {form.formState.errors.familyManagementEmail && (
                <p className="text-xs text-destructive">
                  {form.formState.errors.familyManagementEmail.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>رمز مدیریت خانواده</Label>
              <Input dir="ltr" className="font-mono" {...form.register("familyManagementPassword")} />
            </div>

            <div className="space-y-1.5 col-span-2">
              <Label>پلتفرم</Label>
              <Select
                value={form.watch("platformType")}
                onValueChange={(v) => form.setValue("platformType", v as FormValues["platformType"])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PS4_PS5">PS4 + PS5</SelectItem>
                  <SelectItem value="PS5_ONLY">فقط PS5</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                اسلات‌های پیش‌فرض بر اساس این انتخاب ساخته می‌شوند.
              </p>
            </div>

            <div className="space-y-1.5 col-span-2">
              <Label>کدهای بازیابی (هر کد در یک خط، یا جدا شده با | یا ,)</Label>
              <Textarea dir="ltr" className="font-mono text-sm" rows={3} {...form.register("backupCodesRaw")} />
              <p className="text-xs text-muted-foreground font-mono" dir="ltr">
                Backup: {backupPreview}
              </p>
            </div>

            <div className="space-y-1.5 col-span-2">
              <Label>یادداشت</Label>
              <Textarea rows={2} {...form.register("notes")} />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isSubmitting}>
              انصراف
            </Button>
            <Button type="submit" disabled={isSubmitting} className="gap-1.5">
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              ثبت اکانت
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
