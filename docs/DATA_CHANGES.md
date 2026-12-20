# LinkCloud Data Changes, Rules & Backfill Safety (G6)

Inventory of every schema field, collection, `firestore.rules` block, audit-log guarantee, and backfill procedure for LinkCloud.

**Rules files (byte-identical, 30,903 bytes):**
- `/firestore.rules`
- `/artifacts/linkcloud/firestore.rules`
- Verify parity before deploy: `node scripts/sync-rules.cjs --check`

---

## 1. Settings Fields Added / Exposed (`settings/site`)

| Field | Type | Default | Storage Path | Audit Logged? |
| :--- | :--- | :--- | :--- | :--- |
| `emailProvider` | `"resend" \| "mailjet" \| "off"` | `"resend"` | `settings/site` | Yes (`POST /api/admin/settings` -> `audit_logs`) |
| `emailQuotaSettings` | `{ resendDailyCap, resendMonthlyCap, mailjetDailyCap, mailjetMonthlyCap, safetyReservePercent }` | `{ 100, 3000, 200, 6000, 90 }` | `settings/site` | Yes (`POST /api/admin/settings` -> `audit_logs`); nested defaults filled lazily by `computeMissingSettingsDefaults` |
| `submissionMode` | `"closed" \| "signin" \| "public"` | `"signin"` | `settings/site` | Yes |
| `submissionsClosedMessage` | `string` | `""` | `settings/site` | Yes |
| `blockedSubmissionEmails` | `string[]` | `[]` | `settings/site` | Yes |
| `cloudinarySettings` | `object` (non-secret thresholds & pause flag) | `enabled: false`, `70/85/90%` | `settings/site` | Yes (`CLOUDINARY_API_SECRET` is never stored in Firestore) |

*Note:* Retired legacy keys (`RETIRED_SETTINGS_KEYS` in `default-site-settings.ts`) are stripped automatically on read/save without touching unrelated fields.

---

## 2. Collections & `firestore.rules` Coverage

All 40 collections below have explicit `match /<collection>/...` blocks in `firestore.rules` (the retired `cms_pages` block stays absent):

- **Core & Identity:** `webmaster`, `users` (incl. subcollections `email_history`, `emailChanges`), `accountUidRegistry`, `usernameRegistry`, `emailIndex`, `mobileIndex`, `deletedAccounts`, `pendingRegistrations`, `deletionRequests`, `emailChangeRequests`
- **Directory & Moderation:** `groups`, `groupOwnership`, `favorites`, `notifications`, `reports`, `complaints`, `contacts`
- **Taxonomy & Locations:** `categories`, `platforms`, `contentTypes`, `languages`, `states`, `districts`, `cities`, `cityRequests`
- **CMS & Config:** `settings`, `announcements`, `faqs`, `help_articles`
- **Email, Media & Safety (server-only client writes denied):** `mail_logs`, `emailQuota`, `emailIdempotency`, `emailTemplates`, `authThrottle`, `mediaState`, `submissionRateLimits`
- **Logs & Analytics (Webmaster-read only):** `audit_logs`, `auth_event_logs`, `search_logs`, `visitor_stats`

*(Also present in `firestore.rules` for legacy/internal paths: `counters`, `legacyIdentityMap`, `auditLogs`, `auth_logs`.)*

---

## 3. Audit-Log Coverage on Existing-Document Mutations

Every server endpoint that mutates an existing document emits an `audit_logs` record (directly or through its audited core helper):

| Endpoint / Helper | Mutated Document(s) | Audit Action / Helper |
| :--- | :--- | :--- |
| `POST /api/admin/settings` | `settings/site` | `audit_logs` entry |
| `POST /api/admin/settings/reset` | `settings/site` (allowlisted only) | `audit_logs` entry with `skippedKeys` & `operationId` |
| `POST/PUT/DELETE /api/admin/announcements` | `announcements/*` | `audit_logs` entry |
| `functions/api/admin/_cms-cf.ts` | `settings/cms_*` | `audit_logs` entry |
| `POST /api/admin/users/update` | `users/{uid}` | `audit_logs` entry |
| `POST /api/admin/users/status` | `users/{uid}` | `audit_logs` entry (reason >= 10 chars) |
| `POST /api/admin/users/delete` | `users/{uid}`, `deletedAccounts/*`, indexes | `audit_logs` entry |
| `POST /api/admin/users/reject-deletion` | `deletionRequests/*` | `audit_logs` entry |
| `POST /api/admin/users/unlock-throttle` | `authThrottle/*` | `audit_logs` entry |
| `POST /api/admin/cleanup-unverified` | expired unverified `users/*`, `usernameRegistry/*`, expired suspensions, `email_queue/*` | `audit_logs` entry (uses existing `CRON_SECRET`) |
| `POST /api/admin/groups/migrate-ownership` | `groupOwnership/{id}`, strips legacy ownership keys from `groups/{id}` | via `runGroupOwnershipMigrationCore` (`GROUP_OWNERSHIP_MIGRATION_APPLIED`) -> `audit_logs` |
| `POST /api/admin/groups/mutate` | `groups/{id}`, `groupOwnership/{id}` (on delete), `counters/groups_summary`, taxonomy/location/user `groupCount` | via `runAdminGroupMutateCore` (`ADMIN_GROUP_MUTATION`) -> `audit_logs` |
| `POST /api/admin/counters/recount` | `counters/groups_summary`, drifted `categories`/`platforms`/`states`/`districts`/`cities`/`users` `groupCount` | via `runAdminCountersRecountCore` (`COUNTER_RECOUNT_APPLIED`) -> `audit_logs` |
| `POST/PUT/DELETE /api/admin/email-templates` | `emailTemplates/*` | via `saveManagedEmailTemplate` / `resetManagedEmailTemplate` in `mail-core.ts` -> `audit_logs` |
| `POST /api/profile/sync-display-name` *(added in G3)* | Firebase Auth + `users/{uid}` | `USER_DISPLAY_NAME_UPDATED` -> `audit_logs` + `auth_event_logs` |
| `POST /api/profile/sync-phone` | `users/{uid}`, `mobileIndex/*` | `audit_logs` entry |
| `POST /api/email-change/verify` *(hardened in G6)* | Firebase Auth + `users/{uid}` + `emailIndex/*` + `emailChangeRequests/*` | `EMAIL_CHANGE_VERIFIED` (masked emails, no tokens) -> `audit_logs` |
| `POST /api/auth/delete-account` | `users/{uid}`, `deletedAccounts/*` | `audit_logs` entry |
| `POST /api/auth/password-reset-confirmed` | `users/{uid}` metadata | `audit_logs` entry |
| `POST /api/media/delete` | `mediaState/*` + Cloudinary asset | via `deleteMediaAssetAuthorized` in `media-core.ts` -> `audit_logs` |

*Append-only / ephemeral bucket endpoints* (`groups/submit` creates new docs, `contacts/submit`, `complaints/submit`, `reports/submit`, `locations/request-city`, `telemetry/search-query`, `media/sign`, `email-change/request|resend|cancel|session-refresh`, `auth/mobile-password-login`) do not overwrite existing business documents; `groups/submit` and `auth/provision-user` also log to `audit_logs` / `mail_logs`.

---

## 4. Backfills & Migrations (Dry-Run -> Apply -> Rollback)

### 4.1 `@username` Backfill for Existing Accounts

- **Where:** **Webmaster Console -> Users -> Username Backfill** (endpoint supports `dryRun: true | false` via `src/server/username-core.ts`).
- **Dry-run:** Click **Dry Run** first. Confirm counts of accounts needing a username, already assigned, and deleted/skipped. **Zero documents are modified during dry-run.**
- **Apply:** Click **Apply** once counts match expectations. Each updated user receives a unique `username` and a `usernameRegistry/{username}` entry, plus an `audit_logs` entry. Existing `accountUid` values stay intact as a sign-in fallback.
- **Rollback:** Identify affected UIDs from the `audit_logs` entries written during the run, delete only the newly created `usernameRegistry/{username}` docs, and unset `username` on those `users/{uid}` docs (never touch `accountUid`).

### 4.2 Webmaster Config Migration (`scripts/migrate-webmaster-config.cjs`)

- **Dry-run:** Run with default/dry-run inspection before applying (requires local Firebase Admin credentials on the owner's workstation; **do not run in this sandbox**).
- **Rollback:** Restore the prior `webmaster/{uid}` document snapshot from the pre-migration backup.

### 4.3 Optional Future Tightening: `groups` `allow list` Hidden Filter (`SEC-02`)

Currently `groups` `allow get` blocks hidden groups (`hidden != true`), all new groups write `hidden: false`, and public UI feeds filter `g.hidden !== true`. `allow list` intentionally stays `resource.data.status == 'approved'` so legacy groups missing `hidden` do not disappear on cutover.

- **Dry-run:** Count `groups` where `hidden` is undefined.
- **Apply:** Backfill `hidden: false` on those docs (writing one `audit_logs` batch summary), add composite index `(status ASC, hidden ASC)` if prompted, add `where("hidden", "==", false)` in `fetchApprovedGroupsBundle`, tighten `allow list` in `artifacts/linkcloud/firestore.rules`, run `node scripts/sync-rules.cjs`, and deploy rules.
- **Rollback:** Revert `allow list` rule and query clause, sync, and redeploy `firestore.rules`.

### 4.4 `settings/site` Missing Defaults

- No standalone script required. On the next Webmaster save (or initial read normalization), `computeMissingSettingsDefaults` fills missing keys — including nested `emailQuotaSettings` — without overwriting existing saved values.
- **Rollback:** Restore prior values from the `audit_logs` diff or re-save the previous configuration in **Settings & SEO**.

### 4.5 Legacy Group Ownership Field Migration (`groups/{id}` -> `groupOwnership/{id}`)

Firestore Security Rules cannot hide individual fields inside a readable document. New submissions no longer write `submittedBy` or any other ownership key onto publicly readable `groups/{id}` documents (and public APIs/client DTOs strip them via `toPublicGroupDto`). However, **any pre-existing legacy `groups/{id}` document still containing the 11 fields below remains readable via direct Firestore client reads until the owner executes this migration**:

`submittedBy`, `submittedByName`, `submittedByEmail`, `submittedByPhone`, `submitterUid`, `userId`, `ownerId`, `ownerUid`, `authorName`, `authorAccountUid`, `authorFirebaseUid`.

- **Where:** **Webmaster Console -> Groups -> Ownership Migration** (calls `POST /api/admin/groups/migrate-ownership`, backed by `src/server/group-ownership-migration-core.ts`).
- **Dry-run:** Click **Run Dry Run** first. Review `scannedCount`, `groupsNeedingMigration`, `missingOwnershipDocsToBackfill`, per-field counts, and sample group IDs (zero raw emails or UIDs are returned, and **zero documents are written**).
- **Apply:** Type the exact confirmation phrase `MIGRATE GROUP OWNERSHIP` and click **Apply Migration**. For each candidate group, the server **first** backfills `groupOwnership/{id}` (preserving existing ownership values if already present), **then** deletes the 11 legacy keys from `groups/{id}` (using Firestore REST `updateMask` field removal on Cloudflare or `FieldValue.delete()` on Node), records `GROUP_OWNERSHIP_MIGRATION_APPLIED` in `audit_logs`, and invalidates directory caches. If `truncated: true`, run again until `groupsNeedingMigration === 0`.
- **Rollback:** Because `groupOwnership/{id}` is written before any field is removed, the owner can restore `submittedBy` (and any needed fields) from `groupOwnership/{id}` or a pre-migration Firestore export. (Do not re-add PII fields back onto public `groups/{id}` unless reverting to an older release.)

### 4.6 Directory Counter Recount & Reconciliation (`counters/groups_summary` & `groupCount`)

All lifecycle counter transitions use `src/lib/counting.ts` (`GROUP_STATE_TRANSITION_TABLE`, `computeGroupCounterDeltas`) and non-negative clamping (`clampNonNegative`). Existing pre-Fixpack documents may have drifted or `0` stored `groupCount` values until reconciled.

- **Where:** **Webmaster Console -> Overview -> Recount Counters** (calls `POST /api/admin/counters/recount`, backed by `src/server/group-counters-core.ts`).
- **Dry-run:** Click **Run Dry Run** first. Inspect `scannedGroups`, `totalDrifted`, and `countsByCollection` (`categories`, `platforms`, `states`, `districts`, `cities`, `users`). **Zero documents are written during dry-run**, and raw user emails are never included in the response.
- **Apply:** Type the exact confirmation phrase `APPLY COUNTER RECOUNT` and click **Apply Recount**. Only drifted documents (including negative or non-finite stored counters) are updated to their exact recomputed non-negative counts (`>= 0`), `COUNTER_RECOUNT_APPLIED` is recorded in `audit_logs`, directory edge caches are invalidated, and Overview stats refresh immediately.
- **Rollback:** Counter values are strictly derived from live `groups` + `groupOwnership` documents and can be re-derived safely at any time by re-running the recount (or restored from a pre-apply Firestore export if needed).

---

## 5. Verification

Run `node scripts/test-data-safety-g6.cjs` and `node scripts/sync-rules.cjs --check`.

---

## 6. Bulk Group Import Additive Server-Only Model (`B1–B6`, 2026-12-20)

Zero changes to `firestore.rules` (`30,903` B byte-identical; covered by default-deny `match /{document=**}`). Zero new fields added to public `groups/{id}` documents.

- **New server-only collections/docs:** `importBatches/{batchId}`, `groupImportMeta/{groupId}`, `groupLinks/{linkHash}`, `blockedLinks/{linkHash}`, `settings/bulkImport`, `counters/bulk_import_daily`.
- **Audit logs emitted:** `BULK_GROUP_IMPORT_COMPLETED`, `BULK_GROUP_ACTION`, `BULK_GROUP_IMPORT_ROLLBACK` -> `audit_logs`.
- **Rollback safety:** **Webmaster Console -> Groups -> Import History -> Rollback Preview** (dry-run CSV preview first, then type `ROLLBACK IMPORT BATCH`). Eligible ONLY if `status` is `pending`/`rejected`/`hidden` (never `approved`), `updatedAt === importedAt`, matching `rowHash`, and zero reports attached.
- **Verification:** `node scripts/test-bulk-import-b8.cjs` (`51/51`) and `node scripts/sync-rules.cjs --check`.
