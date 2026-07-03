import type { AccountSlot, SlotCustomer } from "@workspace/api-client-react";

/** Literal separator line rendered directly after "Backup:" in the credential block. */
export const CREDENTIAL_SEPARATOR = "- - - - - - - - - - - - - - - - - - -";

/** "Name: {gameTitle} [#{accountNumber}]" — employer's exact bracketed format. */
export function formatAccountName(gameTitle: string | undefined, accountNumber: number): string {
  const title = gameTitle?.trim() || "";
  return title ? `${title} [#${accountNumber}]` : `[#${accountNumber}]`;
}

/**
 * Safely formats backupCodes for display, regardless of the actual JSON
 * shape stored in the DB (array of strings, `{ codes: [...] }`, an object
 * of string values, null, or something unexpected).
 *
 * Never returns "[object Object]" — falls back to "—" for anything it
 * cannot confidently render as a list of codes.
 */
export function formatBackupCodes(value: unknown): string {
  if (value == null) return "—";

  if (Array.isArray(value)) {
    const codes = value.filter((v): v is string => typeof v === "string" && v.length > 0);
    return codes.length > 0 ? codes.join(" | ") : "—";
  }

  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.codes)) {
      const codes = obj.codes.filter((v): v is string => typeof v === "string" && v.length > 0);
      return codes.length > 0 ? codes.join(" | ") : "—";
    }
    const values = Object.values(obj).filter(
      (v): v is string => typeof v === "string" && v.length > 0,
    );
    return values.length > 0 ? values.join(" | ") : "—";
  }

  if (typeof value === "string" && value.trim().length > 0) {
    return value;
  }

  return "—";
}

/** "Z2"/PS5 -> "Z2 5", "Z2"/PS4 -> "Z2 4" */
export function formatSlotLabel(slotType: string, platform: string): string {
  const num = platform === "PS5" ? "5" : platform === "PS4" ? "4" : platform;
  return `${slotType} ${num}`;
}

/**
 * Renders one or more customers on a slot line in the employer's exact
 * inline format: "phone (#order) & phone2 (#order2)".
 */
export function formatCustomersInline(
  customers: Pick<SlotCustomer, "phoneNumber" | "orderReference">[],
): string {
  if (!customers || customers.length === 0) return "";

  return customers
    .map((c) => {
      const phone = c.phoneNumber && c.phoneNumber.length > 0 ? c.phoneNumber : "—";
      const ref = c.orderReference?.trim();
      if (!ref) return phone;
      const refDisplay = ref.startsWith("#") ? ref : `#${ref}`;
      return `${phone} (${refDisplay})`;
    })
    .join(" & ");
}

/** ISO date string -> "YYYY.MM.DD" (Gregorian, matching employer's example format) */
export function formatEnteredDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}.${m}.${day}`;
}

const SLOT_STATUS_ICON: Record<string, string> = {
  available: "✅",
  reserved: "❌",
  sold: "❌",
  disabled: "⚪",
};

export function slotStatusIcon(status: string): string {
  return SLOT_STATUS_ICON[status] ?? "❔";
}

const SLOT_STATUS_LABEL: Record<string, string> = {
  available: "موجود",
  reserved: "رزرو شده",
  sold: "فروخته شده",
  disabled: "غیرفعال",
};

export function slotStatusLabel(status: string): string {
  return SLOT_STATUS_LABEL[status] ?? status;
}

/**
 * Stable employer-friendly slot ordering: Z2 PS5, Z2 PS5 (duplicates kept),
 * Z2 PS4, Z3 PS5, Z3 PS4 — falls back to createdAt for slots of the same
 * (slotType, platform) pair. There is no `displayOrder` column in the DB;
 * this is a pure display-layer sort over whatever slots the API returns.
 */
const SLOT_RANK: Record<string, number> = {
  "Z2:PS5": 0,
  "Z2:PS4": 1,
  "Z3:PS5": 2,
  "Z3:PS4": 3,
};

export function sortSlots<T extends Pick<AccountSlot, "slotType" | "platform" | "createdAt" | "id">>(
  slots: T[],
): T[] {
  return [...slots].sort((a, b) => {
    const rankA = SLOT_RANK[`${a.slotType}:${a.platform}`] ?? 99;
    const rankB = SLOT_RANK[`${b.slotType}:${b.platform}`] ?? 99;
    if (rankA !== rankB) return rankA - rankB;
    const dateA = new Date(a.createdAt).getTime();
    const dateB = new Date(b.createdAt).getTime();
    if (dateA !== dateB) return dateA - dateB;
    return a.id.localeCompare(b.id);
  });
}

/** Default slot set created when adding a new account, keyed by platformType. */
export function defaultSlotsForPlatformType(
  platformType: "PS5_ONLY" | "PS4_PS5",
): Array<{ slotType: "Z2" | "Z3"; platform: "PS4" | "PS5" }> {
  if (platformType === "PS4_PS5") {
    return [
      { slotType: "Z2", platform: "PS5" },
      { slotType: "Z2", platform: "PS5" },
      { slotType: "Z2", platform: "PS4" },
      { slotType: "Z3", platform: "PS5" },
    ];
  }
  return [
    { slotType: "Z2", platform: "PS5" },
    { slotType: "Z2", platform: "PS5" },
    { slotType: "Z3", platform: "PS5" },
  ];
}
