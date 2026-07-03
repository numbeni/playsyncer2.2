import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useUpdateAccount,
  getGetGameAccountsQueryKey,
  type GameAccountsResponse,
} from "@workspace/api-client-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { toPersianDigits } from "@/lib/persian";
import { Loader2, Trash2 } from "lucide-react";

type AccountDetailType = GameAccountsResponse["accounts"][number];

const CONFIRM_TEXT_PREFIX = "حذف #";

/**
 * PART E — Delete/Disable Account Flow.
 *
 * The backend has NO delete endpoint for accounts (by design — see
 * docs/INVENTORY_CORE.md). A destructive hard-delete is therefore never
 * exposed here regardless of permission level; this dialog always performs
 * the safe operation: PATCH status -> "disabled", which keeps all customer
 * and slot history intact and reversible by an admin re-enabling the
 * account later via Edit.
 *
 * TODO(Phase 4+): if/when a reviewed, safe hard-delete endpoint is added
 * (blocked when the account has any customer history), wire a genuine
 * "حذف کامل اکانت" action here for SUPER_ADMIN only.
 */
export function DeleteDisableDialog({
  account,
  gameTitle,
  gameId,
  canDisable,
}: {
  account: AccountDetailType;
  gameTitle: string;
  gameId: string;
  canDisable: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const updateAccount = useUpdateAccount();

  const expected = `${CONFIRM_TEXT_PREFIX}${account.accountNumber}`;
  const isMatch = confirmText.trim() === expected;
  const alreadyDisabled = account.status === "disabled";

  async function handleDisable() {
    try {
      await updateAccount.mutateAsync({ id: account.id, data: { status: "disabled" } });
      await queryClient.invalidateQueries({ queryKey: getGetGameAccountsQueryKey(gameId) });
      toast({ title: `اکانت #${toPersianDigits(account.accountNumber)} غیرفعال شد` });
      setOpen(false);
      setConfirmText("");
    } catch (err) {
      toast({
        variant: "destructive",
        title: "خطا در غیرفعال‌سازی اکانت",
        description: err instanceof Error ? err.message : "لطفاً دوباره تلاش کنید.",
      });
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) setConfirmText("");
      }}
    >
      <button
        type="button"
        disabled={!canDisable || alreadyDisabled}
        title={
          !canDisable
            ? "نیازمند سطح دسترسی"
            : alreadyDisabled
              ? "این اکانت از قبل غیرفعال است"
              : "غیرفعال‌سازی اکانت"
        }
        onClick={() => setOpen(true)}
        className={
          !canDisable || alreadyDisabled
            ? "w-full flex items-center justify-center gap-1.5 text-xs font-medium text-red-400/50 border border-red-500/20 rounded-md py-2 cursor-not-allowed opacity-60"
            : "w-full flex items-center justify-center gap-1.5 text-xs font-medium text-red-400 border border-red-500/40 rounded-md py-2 hover:bg-red-500/10 transition-colors"
        }
      >
        <Trash2 className="w-3.5 h-3.5" />
        <span>حذف کامل اکانت</span>
      </button>

      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>غیرفعال‌سازی اکانت #{toPersianDigits(account.accountNumber)}</AlertDialogTitle>
          <AlertDialogDescription className="space-y-2 text-right">
            <span className="block">
              بازی: <strong className="text-foreground">{gameTitle}</strong>
            </span>
            <span className="block text-red-400/90">
              برای حفظ سوابق مشتریان، ابتدا غیرفعال‌سازی انجام می‌شود. حذف کامل فقط برای اکانت بدون سابقه مشتری
              مجاز است و در حال حاضر در این نسخه پیاده‌سازی نشده است.
            </span>
            <span className="block">
              اکانت غیرفعال از فروش خارج می‌شود اما تاریخچه مشتریان و اسلات‌ها حفظ می‌شود و بعداً از طریق ویرایش
              قابل بازگردانی است.
            </span>
            <span className="block mt-3 text-foreground">
              برای تایید، عبارت زیر را دقیقاً وارد کنید:
            </span>
            <span dir="ltr" className="block font-mono text-sm bg-muted/40 rounded px-2 py-1 w-fit">
              {expected}
            </span>
          </AlertDialogDescription>
        </AlertDialogHeader>

        <Input
          dir="ltr"
          className="font-mono"
          placeholder={expected}
          value={confirmText}
          onChange={(e) => setConfirmText(e.target.value)}
        />

        <AlertDialogFooter>
          <AlertDialogCancel disabled={updateAccount.isPending}>انصراف</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={!isMatch || updateAccount.isPending}
            onClick={handleDisable}
            className="gap-1.5"
          >
            {updateAccount.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
            غیرفعال‌سازی اکانت
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
