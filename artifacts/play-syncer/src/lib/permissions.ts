import { useGetAdminMe, getGetAdminMeQueryKey } from "@workspace/api-client-react";

/**
 * Local capability helper — NOT a full staff/permission system.
 *
 * TODO(Phase 4 — Staff Management): replace this with a real permission
 * model (per-admin capability grants) once Staff Management exists. Until
 * then this maps the two known roles (`SUPER_ADMIN`, `ADMIN`) to the
 * operations the employer spec asks for, and defaults to fully-open in
 * AUTH_BYPASS-style dev setups where `/admin/me` still resolves an admin.
 */
export interface AccountCapabilities {
  isLoading: boolean;
  canAddAccount: boolean;
  canEditAccount: boolean;
  /** Hard delete (irreversible, no history) — reserved for SUPER_ADMIN only. */
  canHardDeleteAccount: boolean;
  /** Disable account (safe, reversible, keeps history) — any admin. */
  canDisableAccount: boolean;
  canManageSlots: boolean;
  canManageCustomers: boolean;
}

export function useAccountCapabilities(): AccountCapabilities {
  const { data: admin, isLoading } = useGetAdminMe({
    query: { queryKey: getGetAdminMeQueryKey() },
  });

  const isSuperAdmin = admin?.role === "SUPER_ADMIN";
  const isKnownAdmin = !!admin && admin.isActive;

  return {
    isLoading,
    canAddAccount: isKnownAdmin,
    canEditAccount: isKnownAdmin,
    canHardDeleteAccount: isSuperAdmin,
    canDisableAccount: isKnownAdmin,
    canManageSlots: isKnownAdmin,
    canManageCustomers: isKnownAdmin,
  };
}
