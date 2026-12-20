# LinkCloud Bulk Group Import & Bulk Management Plan (B0)

**Status:** Approved for local implementation (`B0–B9`)  
**Scope:** Webmaster Console (`Groups` tab) only — reuses existing Webmaster auth (`requireWebmasterAuth`) and server authorization; zero new role system, zero new dependencies, zero deploy or live calls.

---

## 1. Compatibility Audit (Existing Codebase)

| Surface | Existing Implementation | Reuse / Integration Strategy |
| :--- | :--- | :--- |
| **Group Schema** (`src/lib/types.ts`, `src/lib/group-validation.ts`) | `PUBLIC_GROUP_ALLOWLIST_KEYS` (36 keys) and `GROUP_OWNERSHIP_FIELD_KEYS` (11 keys). `buildSubmissionDocuments()` keeps ownership off `groups/{id}` (stored in `groupOwnership/{id}`). | Imported groups are written strictly with the standard pending group shape (`status: "pending"`, `submitterType: "visitor"`, `hidden: false`, `featured: false`, `pinned: false`, `trending: false`, zero counts, `linkStatus: "active"`). **No new fields are added to public `groups/{id}` documents.** No fabricated owner, consent, CAPTCHA, or verification is stored. |
| **Statuses** (`src/lib/types.ts`, `src/lib/counting.ts`) | `pending`, `approved`, `rejected`, plus `suspended` in `counting.ts` / `group-counters-core.ts` and `hidden: boolean`. | Imports always enter as `status: "pending"`. Bulk management supports `approve`, `reject`, `hide`, `unhide`, `suspend`, `edit` (allowlisted fields with diff preview), and formula-safe export. |
| **Validators** (`src/lib/group-validation.ts`, `src/lib/settings-validation.ts`) | `validateServerGroupSubmissionPayload(rawBody, limits)`, `validateInviteLink(url, platform, customPattern)`, `parseAndValidateTags()`, `getGroupLimits(settings)`, `isSafePublicUrl(url, allowRelative)`, `MIN_GROUP_DESCRIPTION_LENGTH = 20`. | Extracted/reused identically inside `src/lib/bulk-import-validator.ts` on both client preview and server chunk execution. Server re-validates every single row from scratch. |
| **Allowed `minimumAge` Values** (`src/pages/submit.tsx:58`, `dashboard-submit.tsx:45`) | `["All Ages", "13+", "16+", "18+", "21+"]` | Single exported constant `ALLOWED_MINIMUM_AGE_OPTIONS` in `src/lib/bulk-import-policy.ts`. Any other value is rejected (blank defaults to `"All Ages"`). |
| **Invite-Link Normalization & Duplicate Index** | **Gap found in B0:** No `groupLinks` / `blockedLinks` collection or `normalizeInviteLink` helper exists yet. Today `functions/api/groups/submit.ts:475` queries `groups.joinUrl` directly. | Create single pure module `src/lib/link-index.ts` providing `normalizeInviteLink()` + `computeInviteLinkHash()` (SHA-256 hex) + collection constants `groupLinks` and `blockedLinks`. Bulk import atomically reserves `groupLinks/{hash}` via `createDocIfAbsent` (`currentDocument.exists=false`) and checks `groupLinks`, `blockedLinks`, and existing `groups.joinUrl`. Single submission (`submit.ts`) adds a read-only check against `groupLinks` and `blockedLinks`. |
| **Taxonomy & Location Resolvers** (`src/lib/default-taxonomies.ts`, `src/lib/india-data.ts`, `src/server/locations-core.ts`) | Firestore collections `categories`, `platforms`, `contentTypes`, `languages`, `states`, `districts`, `cities` (with fallback defaults `DEFAULT_CATEGORIES`, `DEFAULT_PLATFORMS`, `INDIA_STATES`). | Match enabled items strictly by ID/name/slug (case-insensitive, trimmed). Disabled taxonomy/state/district entries are rejected. For `State -> District -> City`: unknown state or district is **invalid** with fuzzy suggestions; known state + district with unknown city becomes a **custom city** (flagged in preview & `groupImportMeta`, optionally queued via existing `cityRequests` pattern without blocking import). |
| **Moderation Actions & Emails** (`src/lib/firestore.ts:901,938`, `src/server/group-counters-core.ts:349`) | Client `approveGroup` / `rejectGroup` send owner notifications/emails when `submittedBy` or `submittedByEmail` exists. Server `runAdminGroupMutateCore` updates status, applies counter deltas, and writes `audit_logs` with zero owner emails. | Bulk management calls our server endpoint (`POST /api/admin/groups/bulk`), reusing `runAdminGroupMutateCore` delta math (`computeGroupCounterDeltas` + `applyCounterDeltasNonNegative`). Imported groups have **no owner and no email**, so zero owner notifications or emails are ever triggered. |
| **Counters** (`src/lib/counting.ts`, `src/server/group-counters-core.ts`) | `GROUP_STATE_TRANSITION_TABLE` already defines `import`, `rollback`, and `bulk`. `applyCounterDeltasNonNegative` clamps every counter >= 0. | Reuse `computeGroupCounterDeltas`, `mergeCounterDeltaMaps`, and `applyCounterDeltasNonNegative` on chunk import, bulk moderation, and rollback. |
| **Existing CSV Export** (`src/lib/csv.ts`, `src/pages/admin-groups.tsx:382`) | `escapeCsvCell()` neutralizes `^[=+\-@\t\r]` and RFC-4180 escapes quotes. Existing `handleExportCSV` exports `Submitter Name` / `Submitter Email`. | Bulk export-selected and error/rollback CSV reports strictly reuse `escapeCsvCell` / `buildCsvDocument` and **exclude all submitter PII** (`submittedBy`, `submittedByName`, `submittedByEmail`, `submittedByPhone`). |
| **Groups Tab UI** (`src/pages/admin-groups.tsx`) | `AdminShell`, `AdminCard`, `AdminFilterPills`, `AdminRow`, `AdminBadge`, `AdminModal`, `AdminPagination`, `AdminRowActions`, `ListFreshnessBar`. Currently `2,645` lines. | Keep new wizard, history/rollback modal, and bulk edit modal in separate **lazy-loaded** components under `src/components/admin/`. Add `"Imported"` and batch filters, sticky bulk action bar, and `"Bulk Import"` / `"Import History"` header buttons. |
| **Security Rules** (`firestore.rules`) | `30,903` bytes, global `match /{document=**}` default-deny at line `110`. | **No changes to `firestore.rules` required.** All 4 new server-only collections (`importBatches`, `groupImportMeta`, `groupLinks`, `blockedLinks`) and `settings/bulkImport` are automatically blocked for all client SDKs. |
| **Node Dev + CF Functions Parity** (`vite.config.ts`, `functions/api/`) | Shared core modules called by thin CF Pages Function routes and thin Node dev handlers mounted in `vite.config.ts`. | Follow exact same pattern: `src/server/bulk-import-core.ts` + 4 thin CF routes + 4 thin Node routes mounted in `vite.config.ts`. |

---

## 2. Additive Server-Only Data Model (B1)

No new field on `groups/{groupId}`. All collections below are server-only (blocked to all client SDKs by `match /{document=**}` default-deny):

1. **`importBatches/{batchId}`**
   - `id`, `status` (`"in_progress" | "paused" | "completed" | "completed_with_errors" | "rolled_back" | "partial_rollback"`), `fileName`, `sourceType` (`"csv" | "paste" | "manual"`), `createdBy`, `createdAt`, `updatedAt`, `totalRows`, `processedRows`, `counts: { created, duplicates, skipped, failed, rolledBack }`, `completedChunks: number[]`, `chunkSize`, `summary`, `rollbackAt?`, `rollbackBy?`.
2. **`groupImportMeta/{groupId}`**
   - `groupId`, `batchId`, `importedAt` (ISO string matching initial `groups/{groupId}.updatedAt`), `rowHash` (SHA-256 hex of canonical normalized row), `normalizedLinkHash`, `chunkIndex`, `rowNumber`, `isCustomCity`, `sourceType`, `rolledBackAt?`.
3. **`groupLinks/{linkHash}`** (canonical invite-link duplicate index)
   - `linkHash`, `normalizedUrl`, `groupId`, `source` (`"import" | "submission"`), `batchId?`, `createdAt`.
4. **`blockedLinks/{linkHash}`** (server-only blocklist of disallowed invite links)
   - `linkHash`, `normalizedUrl`, `reason`, `blockedAt`, `blockedBy`.
5. **`settings/bulkImport`** (dedicated server-only config — keeps public `DEFAULT_SITE_SETTINGS` untouched at `99` keys)
   - `enabled: boolean` (default `true`; also respects env kill switch `BULK_IMPORT_DISABLED=true`), `dailyWriteBudget: number` (default `8000`; Spark warning at `20,000` shared daily writes).
6. **`counters/bulk_import_daily`** (lightweight per-UTC-day write counter)
   - `date: "YYYY-MM-DD"`, `writesUsed: number`, `updatedAt`.

---

## 3. Blockers Check & Design Decisions

- **Hard blockers found:** **None.**
- **`.xlsx` support decision (B2):** To keep zero new dependencies and avoid fragile custom ZIP/XML inflate code in the browser, ship **CSV (RFC-4180, BOM, `,`/`;`/`\t`, embedded newlines, Hindi/UTF-8)**, **Excel copy-paste box**, and **manual single-row entry**, and explicitly display **".xlsx pending owner dependency approval"** in the UI (rejecting `.xlsx` / `.xlsm` uploads cleanly with instructions to save as UTF-8 CSV).
- **Spark quota safety:** Single policy module (`src/lib/bulk-import-policy.ts`) enforces `5 MB`, `2,000` rows, chunk size `25`, concurrency `1`, configurable daily write budget warning (`20,000` writes/day shared with the whole site), and automatic backoff on `503` without retrying row-level validation errors.
- **No fabricated ownership/consent:** `groupOwnership/{groupId}` is NOT written with fake user/consent/CAPTCHA data; `groups/{groupId}` carries `submitterType: "visitor"` and `status: "pending"` until approved by Webmaster.
- **Prototype-pollution & formula safety:** Every parsed/incoming row strips `__proto__`, `constructor`, `prototype`, strips HTML tags and control characters, and neutralizes `^[=+\-@\t\r]` on all CSV exports.

---

## 4. Risks & Mitigations

| Risk | Mitigation |
| :--- | :--- |
| Exceeding Firestore Spark 20k writes/day limit | Chunk size `25`, concurrency `1`, daily write budget gate (`settings/bulkImport.dailyWriteBudget`, default `8,000`), visible Spark warning before importing. |
| Duplicate links slipping in across concurrent chunks or existing groups | Atomic `createDocIfAbsent` on `groupLinks/{linkHash}` + in-file dedup + legacy `groups.joinUrl` check + `blockedLinks/{linkHash}` check. |
| Accidental rollback of live/approved/edited/reported groups | Dry-run preview first; strict server enforcement: eligible ONLY if `status` in `pending|rejected|hidden` (never `approved`), `updatedAt === groupImportMeta.importedAt`, `rowHash` matches current canonical fields, and `reportCount === 0` with zero `reports` docs. |
| Owner emails accidentally fired for imported groups | Bulk actions run on server (`POST /api/admin/groups/bulk`) which never sends emails when no owner exists. |
| Formula injection or XSS via malicious spreadsheet cells | Strip HTML/control chars on parse & server validate; neutralize `=`, `+`, `-`, `@`, `\t`, `\r` in every exported CSV cell. |
| Non-webmaster access to import/bulk/rollback APIs | Reuse `requireWebmasterAuth` (401/403) + origin-allowlist CORS (`buildCorsHeaders`) + body/row caps on every endpoint. |

---

## 5. Implementation Status (`B0–B9` Complete — Local Verified)

- **Shared pure modules:** `src/lib/bulk-import-policy.ts`, `src/lib/link-index.ts`, `src/lib/bulk-import-parser.ts`, `src/lib/bulk-import-validator.ts`, `src/lib/bulk-import-client.ts`.
- **Server engine & dual adapters:** `src/server/bulk-import-core.ts`, `src/server/bulk-import-api.ts` (Node dev routes in `vite.config.ts`), plus 4 CF Pages Function routes (`functions/api/admin/groups/import.ts`, `bulk.ts`, `import-batches.ts`, `import-rollback.ts`), and read-only `groupLinks`/`blockedLinks` check in `functions/api/groups/submit.ts`.
- **Lazy-loaded UI components:** `src/components/admin/BulkImportWizard.tsx`, `src/components/admin/BulkEditModal.tsx`, `src/components/admin/ImportHistoryModal.tsx`, wired into `src/pages/admin-groups.tsx`.
- **Security rules:** `firestore.rules` unchanged (`30,903` B byte-identical; default-deny catch-all at line `110` blocks all new server-only collections).
- **Verified checks:** `test-bulk-import-b8.cjs` (`51/51`), `test-wiring-crawler.cjs` (`18/18`), `test-responsive-a11y.cjs` (`49/49`), `test-responsive-matrix-f7.cjs` (`92/92`), `test-ui-ux-g5.cjs` (`10/10`), `test-theme-policy-h1.cjs` (`49/49`), `test-scroll-and-dialogs-p3.cjs` (`11/11`), `verify-gsc-files.cjs`, `sync-rules.cjs --check` (`30,903` B).
- **Owner-only (`BLOCKED` offline):** live Firestore import/bulk/rollback tests, setting optional `BULK_IMPORT_DISABLED=true` kill switch in Cloudflare Pages, and approving any future `.xlsx` dependency if native Excel upload is desired.
