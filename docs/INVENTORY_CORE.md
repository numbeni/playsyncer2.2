# PlaySyncer — Inventory Core Domain

## Schema Design

### pgEnum Types

| Enum | Values |
|------|--------|
| `account_status` | `available`, `sold`, `disabled` |
| `platform_type` | `PS5_ONLY`, `PS4_PS5` |
| `slot_type` | `Z2`, `Z3` |
| `platform` | `PS4`, `PS5` |
| `slot_status` | `available`, `reserved`, `sold`, `disabled` |
| `ownership_status` | `ACTIVE`, `INACTIVE`, `REFUNDED`, `TRANSFERRED`, `CANCELLED` |

### accounts
Core PSN account credential store. Each account belongs to a game via FK with `ON DELETE RESTRICT` (games cannot be deleted while accounts exist). `inventory_number` is a sequential counter managed by the application layer — unique within a game, enforced by a composite unique index `(game_id, inventory_number)`.

Fields added in Phase 1.5: `email_password`, `family_management_email`, `family_management_password`, `backup_codes` (JSONB array), `birth_date`.

Fields added in Phase 1.5-Fix1: `platform_type` (nullable — PS5_ONLY or PS4_PS5).

### account_slots
Represents a PSN capacity slot (Z2 or Z3) for a specific platform (PS4/PS5). A composite unique index on `(account_id, slot_type, platform)` prevents duplicate slot configurations per account.

### slot_customers — Concurrent Multi-Owner Model

**Critical Design Rule:** A single slot CAN hold multiple rows with `status = 'ACTIVE'` simultaneously. This is intentional — Z3 shared capacities support concurrent users. **No partial unique index is placed on (slot_id, status='ACTIVE') by design.**

The `status` column uses `ownership_status` enum. There is no `isActive` boolean — the domain uses a status-based model.

#### Ownership Status Lifecycle

```
ACTIVE ──→ INACTIVE     (subscription ended normally)
       ──→ REFUNDED     (refund issued, customer removed)
       ──→ TRANSFERRED  (ownership moved to another slot/account)
       ──→ CANCELLED    (operator-initiated cancellation)
```

ACTIVE is the only mutable-to state on insert. All other states are terminal — once a customer transitions out of ACTIVE, the row is historical audit data and must not be reactivated (create a new row instead).

Fields added in Phase 1.5-Fix1: `updated_at` for consistency with other domain tables.

### account_histories
Immutable admin action audit log. Append-only — no updates or deletes.

---

## Architecture Layers

```
artifacts/api-server/src/
├── repositories/     ← Pure DB operations, no business logic
│   ├── GameRepository
│   ├── AccountRepository
│   ├── AccountSlotRepository
│   ├── SlotCustomerRepository
│   └── AccountHistoryRepository
├── services/         ← Domain business rules
│   ├── GameService
│   ├── AccountService   ← Batch hydration (O(5) queries for list)
│   ├── SlotService      ← State transition validation
│   └── CustomerService  ← Concurrent assignment rules
├── validators/
│   └── inventoryValidators.ts  ← Zod schemas, Iranian phone validation
└── routes/
    └── accounts.ts   ← Full CRUD HTTP handlers delegating to services
```

### Batch Hydration Pattern (AccountService)

`getHydratedAccountsByGame(gameId)` uses exactly 5 DB queries regardless of account count:

1. `SELECT * FROM games WHERE id = $gameId`
2. `SELECT * FROM accounts WHERE game_id = $gameId ORDER BY inventory_number`
3. `SELECT * FROM account_slots WHERE account_id IN (...)`
4. `SELECT * FROM slot_customers WHERE slot_id IN (...)`
5. `SELECT * FROM account_histories WHERE account_id IN (...)`

Queries 3–5 run in parallel via `Promise.all`. Grouping into Maps gives O(1) assembly.

### Slot State Transition Matrix (SlotService)

| From | Allowed To |
|------|-----------|
| `available` | `reserved`, `disabled` |
| `reserved` | `sold`, `disabled` |
| `sold` | `available`, `disabled` |
| `disabled` | `available` |

`reserved → available` requires the explicit `slotService.releaseSlot()` call — cannot be done through `transitionStatus()` to prevent accidental releases.

---

## Phase 1.5-Fix1 Contract Alignment

This section documents the corrections applied in Phase 1.5-Fix1 to align Drizzle schema, OpenAPI contract, generated types, validators, services, and docs with actual business requirements.

### Final Account Model

| Field | Type | Notes |
|-------|------|-------|
| `id` | UUID text | PK, auto-generated |
| `gameId` | text | FK → games, ON DELETE RESTRICT |
| `inventoryNumber` | integer | Sequential per game, unique in scope |
| `email` | text | Required |
| `password` | text | Required |
| `emailPassword` | text | Required (email account password) |
| `onlineId` | text nullable | PSN online ID |
| `familyManagementEmail` | text nullable | Family management sub-account email |
| `familyManagementPassword` | text nullable | Family management sub-account password |
| `backupCodes` | jsonb (string[]) nullable | 2FA backup codes |
| `birthDate` | text nullable | ISO date string |
| `notes` | text nullable | Admin notes |
| `platformType` | enum nullable | `PS5_ONLY` or `PS4_PS5` |
| `status` | enum | `available`, `sold`, `disabled` |
| `createdAt` / `updatedAt` | timestamp | Auto-managed |

### Final Slot Model

| Field | Type | Notes |
|-------|------|-------|
| `id` | UUID text | PK |
| `accountId` | text | FK → accounts, ON DELETE CASCADE |
| `slotType` | enum | `Z2` or `Z3` |
| `platform` | enum | `PS4` or `PS5` |
| `status` | enum | `available`, `reserved`, `sold`, `disabled` |
| `createdAt` / `updatedAt` | timestamp | Auto-managed |

Unique constraint: `(accountId, slotType, platform)`.

### Final SlotCustomer Model

| Field | Type | Notes |
|-------|------|-------|
| `id` | UUID text | PK |
| `slotId` | text | FK → account_slots, ON DELETE CASCADE |
| `phoneNumber` | text | Iranian format (09xxxxxxxxx) |
| `orderReference` | text nullable | WooCommerce order ID |
| `description` | text nullable | Operator notes |
| `status` | enum | `ACTIVE`, `INACTIVE`, `REFUNDED`, `TRANSFERRED`, `CANCELLED` |
| `createdAt` / `updatedAt` | timestamp | Auto-managed |

### Multi-Customer Slot Rule

**Multiple ACTIVE customers per slot are explicitly allowed by design.**

- Z3 shared-capacity slots support concurrent subscribers.
- A `sold` slot may have multiple ACTIVE customer rows.
- A slot being in `sold` status does NOT block new customer assignments.
- The only hard blocks are: account is `disabled`, or slot is `disabled`.
- The `activeCustomersDisplay` field concatenates active phone numbers: `"09xxx & 09yyy"`.

### Why Only-One-Active-Customer Was Rejected

The employer proposal explicitly states that one slot can have multiple customers simultaneously, with phone numbers shown separated by "&" in the UI. Enforcing a unique partial index on `(slot_id, status='ACTIVE')` would break Z3 shared-capacity operations. No such constraint exists in the DB or service layer.

### inventoryNumber Uniqueness Rule

`inventoryNumber` is protected by a **composite unique index** on `(game_id, inventory_number)`. This means:
- Two accounts in different games may share the same `inventoryNumber` (e.g. both can be Account #1).
- Within a single game, `inventoryNumber` is guaranteed unique.
- The application layer auto-assigns the next value via `AccountRepository.nextInventoryNumber(gameId)`.

The DB column was previously protected only by a regular index. Phase 1.5-Fix1 upgraded this to `uniqueIndex`.

### platformType Rule

`platformType` is nullable — existing accounts without a type are `null`. Supported values:
- `PS5_ONLY` — account can only run on PS5.
- `PS4_PS5` — account is backward-compatible with both generations.

Enum values use uppercase to match existing domain-specific enum conventions (`slot_type: Z2/Z3`, `platform: PS4/PS5`, `ownership_status: ACTIVE/INACTIVE/...`).

`platformType` affects future slot auto-generation logic but that feature is not implemented in this phase.

### OpenAPI Alignment

Changes made in Phase 1.5-Fix1:

| Schema | Change |
|--------|--------|
| `SlotCustomer` | Replaced `isActive: boolean` with `status: enum (ACTIVE, INACTIVE, REFUNDED, TRANSFERRED, CANCELLED)`. Added `updatedAt`. |
| `AccountSlot` | Added `activeCustomers: SlotCustomer[]` (multi-owner array) and `activeCustomersDisplay: string`. Kept `activeCustomer` as nullable backward-compat alias → `activeCustomers[0]`. |
| `AccountDetail` | Added `inventoryNumber`, `emailPassword`, `familyManagementEmail`, `familyManagementPassword`, `backupCodes`, `birthDate`, `platformType`. Kept `accountNumber` as backward-compat alias. |
| New schemas | `CreateAccountRequest`, `UpdateAccountRequest`, `CreateSlotRequest`, `UpdateSlotRequest`, `AssignCustomerRequest`, `UpdateCustomerStatusRequest` |
| New routes | `POST /accounts`, `PATCH /accounts/:id`, `POST /accounts/:accountId/slots`, `PATCH /slots/:slotId`, `POST /slots/:slotId/release`, `POST /slots/:slotId/customers`, `PATCH /customers/:customerId/status` |

### Generated Type Alignment

After OpenAPI changes, `pnpm --filter @workspace/api-spec run codegen` was run. Generated files regenerated in `lib/api-client-react/src/generated/` and `lib/api-zod/src/generated/`. Key changes:
- `SlotCustomer` now has `status: SlotCustomerStatus` instead of `isActive: boolean`.
- `AccountSlot` now includes `activeCustomers: SlotCustomer[]` and `activeCustomersDisplay: string`.
- `AccountDetail` now includes all credential fields and `platformType`.

---

## Phase 1.5-Fix2 — Pre-DB Push Safety & Empty Data Diagnosis

### Root Cause of Empty Data

The database had never been provisioned. All tables were missing (`relation "games" does not exist`, `relation "admins" does not exist`, etc.). The app was functionally complete but the schema had never been pushed to PostgreSQL.

### API / DB / Frontend Diagnosis Result

| Layer | Finding |
|-------|---------|
| DB tables | None existed — schema was never pushed |
| API | All endpoints returned 500 ("relation does not exist") |
| Frontend | Auth-bypass meant the UI opened, but every data fetch failed silently |
| Frontend field usage | Backward-compat aliases (`accountNumber`, `activeCustomer`) still in use — no stale field issues |
| Generated client | Aligned with OpenAPI after Fix1 codegen — no mismatch |

### Actions Taken

**DB Push Required & Executed**
- Preflight ran and confirmed: no existing data, no duplicate `inventoryNumber` conflicts
- `pnpm --filter @workspace/db push` applied the full schema (all enums, tables, indexes)
- Post-push state: 7 tables created, all preflight checks pass

**Seed Required & Executed**
- Guard added (see below): seed now requires `ALLOW_DESTRUCTIVE_SEED=true`
- `ALLOW_DESTRUCTIVE_SEED=true pnpm --filter @workspace/scripts run seed` seeded 5 games, 1 admin, 54 accounts, 114 slots, 94 customers, 3 activity log entries

**post-merge Command Corrected**
- `scripts/post-merge.sh`: `pnpm --filter db push` → `pnpm --filter @workspace/db push`
- The wrong filter would silently fail on future merges

### DB Preflight Checks (`scripts/src/db-preflight.ts`)

Run: `pnpm --filter @workspace/scripts run db-preflight`

Four read-only checks:
1. **Schema existence** — verifies all 7 required tables are present
2. **Duplicate inventoryNumber** — queries `GROUP BY game_id, inventory_number HAVING COUNT(*) > 1`; aborts on any duplicates (would block the unique index push)
3. **slot_customers.status nullability** — verifies no NULL status rows (incompatible with NOT NULL enum constraint)
4. **slot_customers.updated_at presence** — verifies no NULL updated_at after column addition

Also prints row counts for all domain tables as an informational summary.

### Destructive Seed Guard

`scripts/src/seed.ts` now checks at the start of `main()`:

```typescript
if (process.env.ALLOW_DESTRUCTIVE_SEED !== "true") {
  // print warning, process.exit(1)
}
```

The seed TRUNCATEs all domain tables. Running it without the guard is now impossible. Safe invocation:
```
ALLOW_DESTRUCTIVE_SEED=true pnpm --filter @workspace/scripts run seed
```

### platformType Required for New Accounts

`platformType` is now required in `createAccountSchema` and in the OpenAPI `CreateAccountRequest.required` list. The DB column remains nullable for backward compatibility with existing rows.

Auto-computation in seed: if `platformType` is not explicitly set per account in `AccountDef`, the seed computes it from slot platforms — `PS4_PS5` when any PS4 slot exists, `PS5_ONLY` when all slots are PS5.

### OpenAPI Hygiene Fixes

- `PATCH /customers/{customerId}/status`: Added `409` response ("Customer is already in a terminal state — TERMINAL_STATE")
- `CreateAccountRequest.required`: Added `platformType`
- No duplicate YAML keys found in AdminProfile or elsewhere
- Codegen rerun after changes (`pnpm --filter @workspace/api-spec run codegen`)

### Account inventoryNumber Race Handling

`POST /accounts` now catches unique constraint violations on `(gameId, inventoryNumber)` and returns `409 INVENTORY_NUMBER_CONFLICT` instead of an unhandled 500. The `nextInventoryNumber + insert` pattern is inherently racy under concurrency — this is documented as a future improvement (replace with a DB sequence or serializable transaction).

### Remaining Future Risks

- **inventoryNumber race**: Under concurrent POST /accounts calls for the same game, two processes could read the same max value and both attempt to insert the same `inventoryNumber`. The unique index prevents corruption; the 409 handler surfaces it cleanly. Proper fix: use `NEXTVAL(sequence)` or a serializable transaction.
- **Seed is destructive**: Any accidental `ALLOW_DESTRUCTIVE_SEED=true` on a staging/prod DB would truncate all data. The guard prevents this but the env var must be kept out of production config.
- **Schema push on prod**: `post-merge.sh` runs `drizzle push` which is non-interactive and non-transactional. If a push fails mid-way, the DB can be in a partial state. Migrate to versioned Drizzle migrations for production use.
- **No admin password hashing**: Seed admin password is SHA-256 only, not bcrypt. Authentication module (Phase 3) must replace this before production.

### Remaining Future Work

- **DB migration**: Schema changes (new `platform_type` enum, composite unique index on `(game_id, inventory_number)`, `updated_at` on `slot_customers`) must be applied to the production database via `drizzle push` or a migration script. The `scripts/` package contains `post-merge.sh` for this.
- **Slot auto-generation**: `platformType` will drive automatic slot creation (PS5_ONLY → no PS4 slots, PS4_PS5 → both). Not implemented in this phase.
- **Orders Queue (Phase 2)**: Use `customerService.assignCustomer(slotId, { phoneNumber, orderReference })` to register a new owner. `orderReference` maps to WooCommerce order ID.

---

## Contracts for Upcoming Modules

### Orders Module (Phase 2)
- Use `customerService.assignCustomer(slotId, { phoneNumber, orderReference })` to register a new owner
- `orderReference` maps to WooCommerce order ID
- `slot.status` transitions: `available → reserved` (order placed) → `sold` (payment confirmed)

### WooCommerce Webhook Sync (Phase 2)
- On `order.completed`: call `assignCustomer` + `slotService.transitionStatus(slotId, 'sold')`
- On `order.refunded`: call `customerService.deactivateCustomer(customerId, 'REFUNDED')`
- On `order.cancelled`: call `customerService.deactivateCustomer(customerId, 'CANCELLED')`

### Ticketing Module (Phase 3)
- Fetch account credentials via `accountService.getHydratedAccount(accountId)`
- `emailPassword` and `familyManagementPassword` fields are now available for ticket-based operations
- `backupCodes` JSONB array for 2FA recovery flows

---

## Phase 2 — Accounts Workspace Employer UI Alignment

**Scope: UI only.** No schema, migration, seed, WooCommerce, Orders, Auth, or CRUD backend changes were made in this phase.

### Goal
Rebuild `artifacts/play-syncer/src/pages/accounts-workspace.tsx` to match the employer's exact spec for a Telegram Saved Messages-style vertical account feed, replacing the previous inline card markup with reusable, typed components.

### New Files
- `artifacts/play-syncer/src/lib/accountFormat.ts` — pure formatting helpers: `formatBackupCodes` (pipe-joins `backupCodes[]`), `formatSlotLabel` (e.g. `Z2 5`), `formatCustomersInline` (`phone (#order) & phone2 (#order2)`), `formatEnteredDate` (`YYYY.MM.DD`), `slotStatusIcon`/`slotStatusLabel` (✅/❌ mapping from slot status).
- `artifacts/play-syncer/src/components/accounts/AccountCard.tsx` — the card unit and its sub-pieces: `AccordionPanel` (shared animated collapse), `AccountStatusBadge`, `PlatformTypeBadge`, `CredentialRow` (single Label: value line with optional eye-toggle secret masking), `SlotLines`, `AccountDetailsAccordion` ("مشاهده اطلاعات اکانت"), `AccountHistoryAccordion` ("تاریخچه فعالیت‌ها"), `AccountCard`, `AccountCardSkeleton`.

### Format Decisions (per spec)
- **Identity**: operator-facing identity is the human `accountNumber` (rendered `اکانت #N` in the header and as `Name`), never the internal UUID `id`.
- **Name/User/Pass/Backup block**: rendered English/LTR/monospace inside a bordered panel. `Name` = `{game.title} {accountNumber}`, `User` = `email`, `Pass` = `password` (masked by default, eye-icon toggles reveal), `Backup` = `backupCodes.join(" | ")` (em dash `—` when empty/null).
- **Slot lines**: below a dashed separator, one line per slot: `Z{slotType} {platform}: ✅` when available, or `Z{slotType} {platform}: ❌ phone (#order) & phone2 (#order2)` when occupied — built from `activeCustomers[]` (plural), not the single-value `activeCustomer` fallback, so multiple concurrent owners on one slot are all shown.
- **Details accordion** ("مشاهده اطلاعات اکانت"): Email, Email Password (masked, toggleable), Online ID, Entered Date (from `birthDate`, `YYYY.MM.DD`), Family Management email/password (masked, toggleable), Backup Codes, Platform Type, notes, created/updated timestamps.
- **History accordion** ("تاریخچه فعالیت‌ها"): merges per-slot `historicalCustomers` (past owners) with `account.histories` (admin action log) into one timeline sorted by date; Persian empty state `سوابقی ثبت نشده است` when both are empty.

### Permission Gating (deferred to Phase 3)
No permission/role system exists in the app today (only a read-only `admin.role` display in the profile page; the `POST/PATCH/DELETE /api/accounts` backend routes are unguarded). Per spec, Add/Edit/Delete controls are rendered but disabled with a Persian tooltip ("نیازمند سطح دسترسی — در فاز عملیات فعال می‌شود") and a `TODO(Phase 3 — Operations)` comment at each call site:
- Page header "افزودن اکانت" (add) button.
- Per-card header edit (pencil) button.
- Details-accordion "حذف کامل اکانت" (delete) button.

These are intentionally inert — no click handlers are wired — until an admin permission model is implemented.

### Validation
- `pnpm run typecheck` (root, builds workspace libs first) passes cleanly across all packages.
- Manually verified in the running preview against multiple games/accounts: masked/revealed Pass and Email Password fields, pipe-joined Backup codes, mixed available (✅) and occupied (❌, multi-customer) slot lines, empty-history Persian message, and disabled Add/Edit/Delete affordances with tooltips.
- `platformType` available for routing to PS4-compatible or PS5-only fulfillment paths

---

## Phase 2-Fix2 + Phase 3 MVP — Exact Format Fixes + Real Manual Operations

**Scope: UI only.** No WooCommerce, Orders, Auth/OTP/SMS, schema, or migration changes. No new backend endpoints were added (Part G of the spec — "Backend/OpenAPI changes" — is a documented no-op; all required mutations already existed as generated react-query hooks).

### A. Exact Display Format Fixes (Fix2)
- `Name` now renders as `{gameTitle} [#{accountNumber}]` (bracketed number) via `formatAccountName()` in `accountFormat.ts`, replacing the previous unbracketed `{title} {number}` string.
- A literal separator line (`CREDENTIAL_SEPARATOR = "- - - - - - - - - - - - - - - - - - -"`) is now rendered between `Backup:` and the slot lines, matching the employer's plain-text template exactly (previously a dashed CSS border stood in for it).
- Slot lines now always show `activeCustomers[]` content whenever the array is non-empty, regardless of `slot.status` — the old `isOccupied` gate (`status === "sold" || "reserved"`) hid customer data on slots in other states (e.g. `disabled`) even when customers were attached. This was a genuine display bug relative to the spec's "always show customers if present" rule.
- Slots are now rendered in a stable, deterministic order via `sortSlots()` — `Z2 PS5, Z2 PS5, Z2 PS4, Z3 PS5, Z3 PS4` — instead of whatever order the API happened to return, with `createdAt` then `id` as tiebreakers for duplicate `(slotType, platform)` pairs.
- Details accordion field order now matches the spec's required English sequence exactly: `Email`, `Email Password`, `Online ID`, `Entered Date`, `Family Management`, then optional `Family Management Password`, followed by a secondary block (`Backup Codes`, `Platform Type`, `Status`) and demoted DB metadata (`createdAt`/`updatedAt`, relabeled "تاریخ ثبت در سیستم" to avoid confusion with `Entered Date`).
- `Entered Date` is explicitly sourced from `account.birthDate` (never `createdAt`) — this was already correct in Phase 2 and is unchanged, just re-verified against the new field ordering.

### B. Real Manual Operations (Phase 3 MVP)
Four new components replace the disabled/TODO placeholders from Phase 2:

- **`AddAccountDialog.tsx`** — full form (react-hook-form + zod) for `email`, `password`, `emailPassword`, `onlineId`, `familyManagementEmail`/`Password`, `backupCodes` (freeform textarea parsed into an array), `birthDate`, `notes`, `platformType`. On submit: calls `useCreateAccount`, then sequentially calls `useCreateSlot` for each entry in `defaultSlotsForPlatformType(platformType)` (4 slots for `PS4_PS5`, 3 for `PS5_ONLY`). Partial slot-creation failures are surfaced as a toast rather than silently swallowed or rolled back (no backend transaction/rollback endpoint exists for this).
- **`EditAccountDialog.tsx`** — prefilled edit form for all account fields including `status`. `platformType` is intentionally rendered as a disabled, read-only field with an explanatory tooltip — changing it after slots exist would desync the slot set from `defaultSlotsForPlatformType`, and no backend logic exists to reconcile that; blocking it here is a deliberate MVP guardrail, not an oversight.
- **`DeleteDisableDialog.tsx`** — the spec's "Delete/Disable" flow. **No hard-delete endpoint exists on the backend for accounts.** This dialog always performs the safe, reversible operation (`PATCH /api/accounts/:id { status: "disabled" }`), never a real delete, and requires the admin to type an exact confirmation string (`حذف #{accountNumber}`) before the button enables. The dialog's copy explicitly tells the admin this is a disable, not a destructive delete, and that history is preserved.
- **`SlotOperations.tsx`** — per-slot dialog for changing slot status (`available`/`reserved`/`sold`/`disabled`) and managing customers: lists all `activeCustomers` with a per-customer status dropdown (`INACTIVE`/`REFUNDED`/`TRANSFERRED`/`CANCELLED` via `useUpdateCustomerStatus`), plus an "افزودن مشتری" sub-dialog to assign a new customer (`useAssignCustomer`). Multiple concurrent active customers per slot are explicitly allowed — no one-customer-per-slot enforcement is applied client-side, matching the current backend model.

### C. Permission-Aware Capability Gating
`lib/permissions.ts` adds `useAccountCapabilities()`, mapping the existing `useGetAdminMe()` response (`role: SUPER_ADMIN | ADMIN`, `isActive`) to a capability set: `canAddAccount`, `canEditAccount`, `canManageSlots`, `canManageCustomers`, `canDisableAccount` (any active admin), and `canHardDeleteAccount` (reserved for `SUPER_ADMIN`, unused today since no hard-delete endpoint exists). This is explicitly **not** a real permission system — there is no per-admin grant table — and is documented as a TODO for a future Staff Management phase. All new dialogs/buttons are gated through this hook instead of being hardcoded `disabled`.

### D. Files Changed/Added
- `lib/accountFormat.ts` — added `CREDENTIAL_SEPARATOR`, `formatAccountName()`, `sortSlots()`, `defaultSlotsForPlatformType()`.
- `lib/permissions.ts` — new.
- `components/accounts/AddAccountDialog.tsx`, `EditAccountDialog.tsx`, `DeleteDisableDialog.tsx`, `SlotOperations.tsx` — new.
- `components/accounts/AccountCard.tsx` — rewritten to use the above (bracketed name, literal separator, sorted slots, always-visible active customers, corrected accordion field order, wired-in dialogs instead of disabled buttons).
- `pages/accounts-workspace.tsx` — "افزودن اکانت" button now renders `AddAccountDialog` when `canAddAccount` is true, otherwise a disabled button with tooltip.

### E. Validation
- `pnpm run typecheck` (root) passes cleanly across all workspace packages.
- Manually verified in the running preview: bracketed `Name` format, literal separator line, always-visible slot customers, corrected slot ordering, corrected accordion field order, Add Account flow (account + default slots), Edit Account flow, Disable flow with typed confirmation, and per-slot customer management — all functioning against the live backend with no schema/endpoint changes required.
