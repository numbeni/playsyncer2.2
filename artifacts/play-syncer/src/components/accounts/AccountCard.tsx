import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import type { GameAccountsResponse } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Eye, EyeOff, ChevronDown, User, History, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { toPersianDigits, formatPersianDate } from "@/lib/persian";
import {
  formatAccountName,
  formatBackupCodes,
  formatCustomersInline,
  formatEnteredDate,
  formatSlotLabel,
  sortSlots,
  slotStatusIcon,
  slotStatusLabel,
  CREDENTIAL_SEPARATOR,
} from "@/lib/accountFormat";
import { useAccountCapabilities } from "@/lib/permissions";
import { EditAccountDialog } from "@/components/accounts/EditAccountDialog";
import { DeleteDisableDialog } from "@/components/accounts/DeleteDisableDialog";
import { SlotOperations } from "@/components/accounts/SlotOperations";

type AccountStatus = "available" | "sold" | "disabled";
type AccountDetailType = GameAccountsResponse["accounts"][number];
type GameSummary = GameAccountsResponse["game"];

const PLATFORM_TYPE_LABEL: Record<string, string> = {
  PS5_ONLY: "PS5",
  PS4_PS5: "PS4 + PS5",
};

// ------------------------------------------------------------------
// AccordionPanel — animated height transition, shared by both accordions
// ------------------------------------------------------------------
function AccordionPanel({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="content"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.25, ease: "easeInOut" }}
          style={{ overflow: "hidden" }}
        >
          <div className="pt-3">{children}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ------------------------------------------------------------------
// AccountStatusBadge
// ------------------------------------------------------------------
function AccountStatusBadge({ status }: { status: AccountStatus }) {
  const map: Record<AccountStatus, { label: string; cls: string }> = {
    available: { label: "موجود", cls: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30" },
    sold: { label: "فروخته شده", cls: "bg-red-500/20 text-red-400 border-red-500/30" },
    disabled: { label: "غیرفعال", cls: "bg-zinc-600/30 text-zinc-400 border-zinc-600/30" },
  };
  const v = map[status];
  return (
    <span className={cn("px-2 py-0.5 rounded-full text-xs font-semibold border shrink-0", v.cls)}>
      {v.label}
    </span>
  );
}

function PlatformTypeBadge({ platformType }: { platformType?: string | null }) {
  if (!platformType) return null;
  const label = PLATFORM_TYPE_LABEL[platformType] ?? platformType;
  return (
    <span
      className="px-2 py-0.5 rounded-full text-xs font-semibold border bg-primary/10 text-primary/90 border-primary/25 font-mono shrink-0"
      dir="ltr"
    >
      {label}
    </span>
  );
}

// ------------------------------------------------------------------
// CredentialRow — a single "Label: value" line in the employer's format
// ------------------------------------------------------------------
function CredentialRow({
  label,
  value,
  secret,
  revealed,
  onToggle,
  bold,
}: {
  label: string;
  value: string | null | undefined;
  secret?: boolean;
  revealed?: boolean;
  onToggle?: () => void;
  bold?: boolean;
}) {
  if (!value) return null;
  const display = secret && !revealed ? "••••••••••••" : value;
  return (
    <div className="flex items-start gap-1.5 py-0.5 flex-wrap" dir="ltr">
      <span className="text-muted-foreground font-mono text-sm shrink-0">{label}:</span>
      <span
        className={cn(
          "font-mono text-sm text-foreground select-all break-all",
          bold && "font-semibold",
        )}
      >
        {display}
      </span>
      {secret && (
        <button
          onClick={onToggle}
          className="text-muted-foreground hover:text-primary transition-colors p-0.5 rounded shrink-0"
          aria-label={revealed ? "پنهان کردن" : "نمایش"}
          type="button"
        >
          {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------
// SlotLines — vertical list of "Z2 5: ✅" / "Z2 5: ❌ phone (#order) & ..."
// Rendered inline as part of the same LTR/monospace credential block, in
// stable employer-friendly order (Z2 PS5, Z2 PS5, Z2 PS4, Z3 PS5, ...).
// Customer data is shown whenever activeCustomers has records, regardless
// of slot.status — never hidden due to a status mismatch.
// ------------------------------------------------------------------
function SlotLines({
  slots,
  gameId,
  canManageSlots,
}: {
  slots: AccountDetailType["slots"];
  gameId: string;
  canManageSlots: boolean;
}) {
  if (slots.length === 0) return null;
  const ordered = sortSlots(slots);
  return (
    <div className="space-y-0.5">
      {ordered.map((slot) => {
        const label = formatSlotLabel(slot.slotType, slot.platform);
        const icon = slotStatusIcon(slot.status);
        const customers = slot.activeCustomers ?? (slot.activeCustomer ? [slot.activeCustomer] : []);
        const customersInline = customers.length > 0 ? formatCustomersInline(customers) : "";
        return (
          <div
            key={slot.id}
            className="flex items-center gap-1.5 text-sm font-mono flex-wrap"
            title={slotStatusLabel(slot.status)}
          >
            <span dir="ltr" className="text-foreground/80">
              {label}:
            </span>
            <span>{icon}</span>
            {customersInline && (
              <span dir="ltr" className="text-muted-foreground break-all">
                {customersInline}
              </span>
            )}
            <SlotOperations slot={slot} gameId={gameId} disabled={!canManageSlots} />
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------
// AccountDetailsAccordion — "مشاهده اطلاعات اکانت"
// ------------------------------------------------------------------
function AccountDetailsAccordion({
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
  const [emailPwRevealed, setEmailPwRevealed] = useState(false);
  const [familyPwRevealed, setFamilyPwRevealed] = useState(false);
  // "Entered Date" is account.birthDate — never the DB createdAt timestamp.
  const enteredDate = formatEnteredDate(account.birthDate);

  return (
    <div className="border border-border/30 rounded-lg overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium text-foreground hover:bg-muted/30 transition-colors"
        type="button"
      >
        <motion.div animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2 }}>
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        </motion.div>
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-primary/70" />
          <span>مشاهده اطلاعات اکانت</span>
        </div>
      </button>
      <AccordionPanel open={open}>
        <div className="px-3 pb-3 space-y-2">
          {/* Exact employer-required block — must appear first, in this order */}
          <div className="bg-muted/20 rounded-lg px-3 py-2 border border-border/20 space-y-0.5">
            <CredentialRow label="Email" value={account.email} />
            <CredentialRow
              label="Email Password"
              value={account.emailPassword}
              secret
              revealed={emailPwRevealed}
              onToggle={() => setEmailPwRevealed((v) => !v)}
            />
            <CredentialRow label="Online ID" value={account.onlineId} />
            <CredentialRow label="Entered Date" value={enteredDate ?? "—"} />
            <CredentialRow label="Family Management" value={account.familyManagementEmail ?? "—"} />
            {account.familyManagementPassword && (
              <CredentialRow
                label="Family Management Password"
                value={account.familyManagementPassword}
                secret
                revealed={familyPwRevealed}
                onToggle={() => setFamilyPwRevealed((v) => !v)}
              />
            )}
          </div>

          {/* Secondary/optional fields — after the required block */}
          <div className="bg-muted/20 rounded-lg px-3 py-2 border border-border/20 space-y-0.5">
            <CredentialRow label="Backup Codes" value={formatBackupCodes(account.backupCodes)} />
            <CredentialRow
              label="Platform Type"
              value={account.platformType ? PLATFORM_TYPE_LABEL[account.platformType] ?? account.platformType : null}
            />
            <CredentialRow label="Status" value={account.status} />
          </div>

          {account.notes && (
            <div className="bg-muted/20 rounded-lg px-3 py-2 border border-border/20">
              <p className="text-xs text-muted-foreground mb-1 font-sans">یادداشت</p>
              <p className="text-sm text-foreground/90">{account.notes}</p>
            </div>
          )}

          {/* DB metadata — secondary area, never a substitute for Entered Date */}
          <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
            <div className="bg-muted/20 rounded-md px-2.5 py-2 border border-border/20">
              <p className="mb-0.5 font-sans">تاریخ ثبت در سیستم</p>
              <p className="text-foreground/80 font-sans">{formatPersianDate(account.createdAt)}</p>
            </div>
            <div className="bg-muted/20 rounded-md px-2.5 py-2 border border-border/20">
              <p className="mb-0.5 font-sans">آخرین بروزرسانی</p>
              <p className="text-foreground/80 font-sans">{formatPersianDate(account.updatedAt)}</p>
            </div>
          </div>

          <DeleteDisableDialog
            account={account}
            gameTitle={gameTitle}
            gameId={gameId}
            canDisable={canDisable}
          />
        </div>
      </AccordionPanel>
    </div>
  );
}

// ------------------------------------------------------------------
// AccountHistoryAccordion — "تاریخچه فعالیت‌ها"
// ------------------------------------------------------------------
function AccountHistoryAccordion({ account }: { account: AccountDetailType }) {
  const [open, setOpen] = useState(false);

  const allHistory = [
    ...account.slots.flatMap((s) =>
      s.historicalCustomers.map((c) => ({
        id: c.id,
        label: `مشتری ${c.phoneNumber}${c.orderReference ? ` — ${c.orderReference}` : ""}`,
        note: "اشتراک پایان یافت",
        date: c.createdAt,
        type: "customer" as const,
      })),
    ),
    ...account.histories.map((h) => ({
      id: h.id,
      label: h.actionDetails,
      note: h.adminName,
      date: h.createdAt,
      type: "admin" as const,
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <div className="border border-border/30 rounded-lg overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium text-foreground hover:bg-muted/30 transition-colors"
        type="button"
      >
        <motion.div animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2 }}>
          <ChevronDown className="w-4 h-4 text-muted-foreground" />
        </motion.div>
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-primary/70" />
          <span>
            تاریخچه فعالیت‌ها{" "}
            {allHistory.length > 0 && (
              <span className="text-muted-foreground font-normal">
                ({toPersianDigits(allHistory.length)})
              </span>
            )}
          </span>
        </div>
      </button>
      <AccordionPanel open={open}>
        <div className="px-3 pb-3">
          {allHistory.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              سوابقی ثبت نشده است
            </p>
          ) : (
            <div className="relative border-r-2 border-primary/20 mr-3 space-y-0">
              {allHistory.map((item) => (
                <div key={item.id} className="flex gap-3 pb-4 last:pb-0">
                  <div className="relative -mr-[13px] mt-1.5 shrink-0">
                    <div
                      className={cn(
                        "w-5 h-5 rounded-full border-2 flex items-center justify-center",
                        item.type === "admin"
                          ? "bg-primary/20 border-primary/40"
                          : "bg-muted border-border",
                      )}
                    >
                      {item.type === "admin" ? (
                        <User className="w-2.5 h-2.5 text-primary" />
                      ) : (
                        <History className="w-2.5 h-2.5 text-muted-foreground" />
                      )}
                    </div>
                  </div>
                  <div className="flex-1 text-xs">
                    <p className="text-foreground/90 leading-relaxed">{item.label}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-muted-foreground">{item.note}</span>
                      <span className="text-muted-foreground/50">—</span>
                      <span className="text-muted-foreground font-sans">
                        {formatPersianDate(item.date)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </AccordionPanel>
    </div>
  );
}

// ------------------------------------------------------------------
// AccountCard — the main Telegram Saved Messages-style card unit
//
// Main display block always renders, in this exact order, regardless of
// which operations UI is added around it (PART J):
//   Name / User / Pass / Backup / separator / slot lines
// ------------------------------------------------------------------
export function AccountCard({
  account,
  game,
  gameId,
}: {
  account: AccountDetailType;
  game?: GameSummary;
  gameId: string;
}) {
  const [pwRevealed, setPwRevealed] = useState(false);
  const capabilities = useAccountCapabilities();

  const name = formatAccountName(game?.title, account.accountNumber);

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="bg-card border border-border/60 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-shadow"
    >
      {/* ── Card header ── */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border/40 bg-muted/20 gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <AccountStatusBadge status={account.status as AccountStatus} />
          <PlatformTypeBadge platformType={account.platformType} />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-foreground">
            اکانت #{toPersianDigits(account.accountNumber)}
          </span>
          <EditAccountDialog account={account} gameId={gameId} disabled={!capabilities.canEditAccount} />
        </div>
      </div>

      <div className="px-4 py-3 space-y-3">
        {/* ── Employer format: Name / User / Pass / Backup / separator / slots ── */}
        <div dir="ltr" className="bg-muted/30 rounded-lg px-3 py-2 border border-border/20 space-y-0.5">
          <CredentialRow label="Name" value={name} bold />
          <CredentialRow label="User" value={account.email} />
          <CredentialRow
            label="Pass"
            value={account.password}
            secret
            revealed={pwRevealed}
            onToggle={() => setPwRevealed((v) => !v)}
          />
          <CredentialRow label="Backup" value={formatBackupCodes(account.backupCodes)} />

          {account.slots.length > 0 && (
            <>
              <div className="py-1 text-muted-foreground/50 text-xs font-mono select-none">
                {CREDENTIAL_SEPARATOR}
              </div>
              <SlotLines slots={account.slots} gameId={gameId} canManageSlots={capabilities.canManageSlots} />
            </>
          )}
        </div>

        {/* ── Accordions ── */}
        <AccountDetailsAccordion
          account={account}
          gameTitle={game?.title ?? ""}
          gameId={gameId}
          canDisable={capabilities.canDisableAccount}
        />
        <AccountHistoryAccordion account={account} />
      </div>
    </motion.div>
  );
}

// ------------------------------------------------------------------
// AccountCardSkeleton
// ------------------------------------------------------------------
export function AccountCardSkeleton() {
  return (
    <div className="bg-card border border-border/60 rounded-xl overflow-hidden shadow-sm">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border/40 bg-muted/20">
        <Skeleton className="h-5 w-24 rounded-full" />
        <Skeleton className="h-5 w-20" />
      </div>
      <div className="px-4 py-4 space-y-3">
        <Skeleton className="h-24 w-full rounded-lg" />
        <Skeleton className="h-10 w-full rounded-lg" />
        <Skeleton className="h-10 w-full rounded-lg" />
      </div>
    </div>
  );
}
