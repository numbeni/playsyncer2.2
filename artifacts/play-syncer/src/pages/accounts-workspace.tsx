import { useParams, Link } from "wouter";
import { motion } from "framer-motion";
import {
  useGetGameAccounts,
  getGetGameAccountsQueryKey,
} from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { ArrowRight, AlertCircle, Lock } from "lucide-react";
import { toPersianDigits } from "@/lib/persian";
import { AccountCard, AccountCardSkeleton } from "@/components/accounts/AccountCard";
import { AddAccountDialog } from "@/components/accounts/AddAccountDialog";
import { useAccountCapabilities } from "@/lib/permissions";

// ------------------------------------------------------------------
// Main Page
// ------------------------------------------------------------------
export default function AccountsWorkspace() {
  const params = useParams<{ id: string }>();
  const gameId = params.id;

  const { data, isLoading, isError } = useGetGameAccounts(gameId, {
    query: { queryKey: getGetGameAccountsQueryKey(gameId) },
  });
  const capabilities = useAccountCapabilities();

  const game = data?.game;
  const accounts = data?.accounts ?? [];

  const totalSlots = accounts.flatMap((a) => a.slots).length;
  const soldSlots = accounts
    .flatMap((a) => a.slots)
    .filter((s) => s.status === "sold" || s.status === "reserved").length;

  return (
    <div className="space-y-5 max-w-2xl mx-auto">
      {/* ── Page header ── */}
      <div className="flex items-start gap-3">
        <Link href="/games">
          <Button variant="ghost" size="sm" className="mt-0.5 gap-1.5 text-muted-foreground hover:text-foreground">
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت</span>
          </Button>
        </Link>
        <div className="flex-1">
          {isLoading ? (
            <Skeleton className="h-8 w-48 mb-2" />
          ) : (
            <>
              <h1 className="text-2xl font-bold tracking-tight">
                {game?.title ?? "اکانت‌ها"}
              </h1>
              <div className="flex flex-wrap items-center gap-3 mt-1">
                <span className="text-sm text-muted-foreground">
                  {toPersianDigits(accounts.length)} اکانت
                </span>
                {totalSlots > 0 && (
                  <>
                    <span className="text-border">·</span>
                    <span className="text-sm text-muted-foreground">
                      {toPersianDigits(soldSlots)} از {toPersianDigits(totalSlots)} اسلات پر
                    </span>
                  </>
                )}
              </div>
            </>
          )}
        </div>
        {capabilities.canAddAccount ? (
          <AddAccountDialog gameId={gameId} />
        ) : (
          <Button
            size="sm"
            disabled
            title="نیازمند سطح دسترسی مدیر"
            className="gap-1.5 mt-0.5 shrink-0"
          >
            <span>افزودن اکانت</span>
          </Button>
        )}
      </div>

      {/* ── Error state ── */}
      {isError && (
        <div className="flex flex-col items-center py-16 text-center text-muted-foreground gap-3">
          <AlertCircle className="w-10 h-10 opacity-40" />
          <p>خطا در بارگذاری اطلاعات. لطفاً دوباره تلاش کنید.</p>
        </div>
      )}

      {/* ── Skeleton loading ── */}
      {isLoading && (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <AccountCardSkeleton key={i} />
          ))}
        </div>
      )}

      {/* ── Empty state ── */}
      {!isLoading && !isError && accounts.length === 0 && (
        <div className="flex flex-col items-center py-20 text-center gap-3 bg-card border border-border/50 rounded-xl">
          <Lock className="w-12 h-12 text-muted-foreground opacity-30" />
          <p className="text-muted-foreground text-sm">
            برای این بازی هنوز اکانتی ثبت نشده است.
          </p>
        </div>
      )}

      {/* ── Account feed ── */}
      {!isLoading && accounts.length > 0 && (
        <motion.div
          className="space-y-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.3 }}
        >
          {accounts.map((account, idx) => (
            <motion.div
              key={account.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.06 }}
            >
              <AccountCard account={account} game={game} gameId={gameId} />
            </motion.div>
          ))}
        </motion.div>
      )}
    </div>
  );
}
