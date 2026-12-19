# LinkCloud Fixpack 2 Triage (`docs/FIXPACK2_TRIAGE.md`)

**Date:** 2026-12-19  
**Scope:** Items `Q1–Q8` reproduced with exact `file:line` evidence before modifying application code. Bulk import is explicitly out of scope.  
**Inputs:** `docs/STATUS_REPORT.md`, workspace baseline verification (`npm run typecheck`, `npm --workspace=@workspace/linkcloud run typecheck`, `compile_applet`, `lint_applet`, `sync-rules.cjs --check`, `56/56` offline & mocked-browser suites PASS).

---

## Q0 Baseline Checkpoint

| Check | Result | Evidence |
| :--- | :--- | :--- |
| `git status` | NO `.git` directory | Container snapshot omits `.git`; commits cannot run locally (recorded in `PROGRESS.md` & `docs/LIMITATIONS.md`). |
| Root & Workspace `typecheck` | PASS (`0` errors) | Verified at Status Report baseline. |
| Production Build (`compile_applet`) | PASS | `60` assets (`3,164,300` B: `1,667,814` B preloaded, `1,496,486` B async) + `9` root files. |
| CF Functions dry-bundle | PASS | `76/76` entrypoints bundled (`85` `.ts` files). |
| `firestore.rules` parity | PASS | `30,903` B byte-identical across root and `artifacts/linkcloud`. |
| Offline & Mocked-Browser Suites | `56/56` PASS | `5` live/port-3000 suites remain owner-only BLOCKED. |

---

## Q1 — Submission Availability Message

**Reported symptom:** Visitors see `"Visitor quick-submit is temporarily unavailable right now. Please sign in to submit your community."`

**Verified `file:line` evidence:**
- `artifacts/linkcloud/functions/api/groups/submit.ts:120` — Emits `"Visitor quick-submit is temporarily unavailable right now. Please sign in to your account to submit your community."` when Turnstile secret is absent (also lines `219, 233, 297` for unavailable/unconfigured branches).
- `artifacts/linkcloud/src/pages/submit.tsx:629,706,750` — Renders `"Visitor quick-submit is temporarily paused"` when Turnstile/readiness is unavailable while still showing public submission surface/CTA.
- `artifacts/linkcloud/src/contexts/SiteSettingsContext.tsx:455-468` — `useSubmissionMode()` only returns 3 states (`closed | signin | public`) and does not combine server readiness (`turnstileConfigured`) into a single 4-state availability contract (`closed | signin | public-ready | public-unconfigured`).
- `artifacts/linkcloud/src/pages/admin-settings.tsx:313,2531,2544,2729,2739,2776,2815,5959,5979` — Tracks `turnstileConfigured` independently; no red readiness banner or one-time-per-day webmaster notification when `submissionMode === "public"` and `!turnstileConfigured`.
- Additional consumers of `useSubmissionMode`: `src/pages/faq.tsx:24,27`, `src/pages/about.tsx:6,8`, `src/pages/dashboard-submit.tsx:50,419`, `src/components/dashboard/RecentGroups.tsx:14`, `src/components/footer.tsx:32`.

**Root cause:** No single 4-state submission availability resolver or copy table combining `SiteSettings.submissionMode` with runtime readiness booleans.

---

## Q2 — Repeated Notifications (`"Email Change Cancelled"` & Others)

**Reported symptom:** `"Email Change Cancelled"` and similar notifications duplicate on reloads, repeated cancels, or retries.

**Verified `file:line` evidence:**
- `artifacts/linkcloud/functions/api/email-change/cancel.ts:99-110` — Writes `notifications/notif_${uid}_${now}` unconditionally on every `POST /api/email-change/cancel` without checking if the request was already cancelled or using create-if-absent semantics.
- `artifacts/linkcloud/src/server/dev-email-change.ts:894-901` — Calls `firestore.collection("notifications").add(...)` unconditionally on cancel.
- Non-deterministic notification writers to standardize: `src/lib/firestore.ts:2374,3317,3336,4017`, `src/lib/mail-core.ts:340`, `src/server/admin-api.ts:568,1289,1829`, `src/server/dev-email-change.ts:291,619,894`, `src/server/groups-reports-api.ts:110`, `src/server/auth-api.ts:2098,2574`, `functions/api/admin/users/reject-deletion.ts:104`, `functions/api/admin/users/status.ts:256`, `functions/api/admin/cleanup-unverified.ts:384`, `functions/api/email-change/request.ts:241`, `functions/api/email-change/verify.ts:315`, `functions/api/auth/security-event.ts:340`, `functions/api/profile/sync-phone.ts:246`, `functions/api/groups/submit.ts:171`.
- `artifacts/linkcloud/src/lib/firestore.ts:2385-2398` — `markAllNotificationsRead` exists, **but no `clearReadNotifications` helper exists**.
- No webmaster dry-run → apply notification deduplication tool exists.
- *(Note: `src/lib/firebase-action-handler.ts:968,1392` are UI screen headings only, not notification writes — protected file stays untouched.)*

**Root cause:** Timestamped/random notification document IDs + missing transition checks / create-if-absent semantics.

---

## Q3 — One Person Display-Name Resolver & Live Data

**Reported symptom:** Stale copied names (`submittedByName`, etc.) diverge from renamed or deleted user profiles; extra per-row reads or stale counts.

**Verified `file:line` evidence:**
- `artifacts/linkcloud/src/lib/firestore.ts:446,456,773-815,5494,5534` — `resolveGroupSubmitterInfo` falls back to stale `group.submittedByName` / `ownership.submittedByName`.
- `artifacts/linkcloud/src/pages/admin-groups.tsx:327` (CSV), `692` (search), `976,1026,1187` (renders `group.submittedByName` / `"Public Visitor"` / `"User"`).
- `artifacts/linkcloud/src/pages/group-detail.tsx:530,533` — Renders `ownershipDetails.submittedByName` (webmaster-only).
- Writers storing stale name copies: `src/pages/submit.tsx:466`, `src/pages/dashboard-submit.tsx:388`, `src/server/groups-reports-api.ts:690,1507`, `src/lib/group-validation.ts:1332`.
- No shared batched, short-cached display-name resolver exists across admin lists, audit/activity logs, notifications, emails, or exports.

**Root cause:** Lack of a single batched person resolver returning current user profile names (or `"Deleted user"` + stored reason for webmasters).

---

## Q4 — Mobile Admin Row Actions & Ambiguous Icons

**Reported symptom:** Too many icon-only buttons inline on mobile rows, risking overflow/clipping, undersized touch targets (`36x36px`), and confusing red X icons on approved groups.

**Verified `file:line` evidence:**
- `artifacts/linkcloud/src/components/admin/AdminConsoleUI.tsx:105` — `icon: "h-9 w-9 p-0"` (`36×36px`, below `44px` minimum touch target).
- `artifacts/linkcloud/src/pages/admin-groups.tsx:1035-1134` — Renders up to **9** inline `size="icon"` buttons in one row (`Eye`, `Edit3`, `CheckCircle2`, `XCircle`, `MessageSquare`, `Star`, `Pin`, `EyeOff`, `Trash2`). No `"More"` menu; `Trash2` click calls `handleDelete` instead of routing through unified labeled action config.
- `artifacts/linkcloud/src/pages/admin-users.tsx:1230-1290` — Renders inline action buttons directly on each row.
- `artifacts/linkcloud/src/pages/admin-reports.tsx:438-460` — Inline action buttons; no shared `AdminRowActions` component across all 7 admin lists (`groups`, `users`, `reports`, `contacts`/complaints, `locations`, `categories`).

**Root cause:** No shared `AdminRowActions` component capping primary inline buttons to 3 with a labeled `"More"` menu, `44px` touch targets, and confirmation dialogs for destructive actions.

---

## Q5 — Data Retention, Storage Hygiene & Legacy Collections

**Reported symptom:** No configurable retention policy UI or batched cleanup engine for expiring operational logs, and legacy duplicate collection names remain undocumented/unconsolidated.

**Verified `file:line` evidence:**
- `artifacts/linkcloud/workers/cleanup-scheduler/src/index.ts` — Scheduled cleanup worker runs every 15 minutes (`*/15 * * * *`) calling `CLEANUP_ENDPOINT_URL` (`functions/api/admin/cleanup-unverified.ts`), but handles unverified accounts only.
- `artifacts/linkcloud/src/pages/admin-settings.tsx` — No `Settings > System > Data retention` panel.
- Duplicate/legacy collection references found:
  - `audit_logs` (36 files, canonical) vs `auditLogs` (React state in `admin-settings.tsx:416,5234,5241` + check legacy docs).
  - `auth_event_logs` (7 files, canonical) vs `auth_logs` (`src/lib/auth-logger.ts:338`).
  - `emailChanges` (15 files), `emailChangeRequests` (13 files), `email_history` (7 files), `emailIdempotency` (`src/lib/mail-core.ts:848`).
- No per-collection retention defaults, legal-hold skip, dry-run preview, or budgeted lazy cleanup trigger on webmaster console open.

**Root cause:** Operational log collections grow indefinitely without a configurable Spark-safe retention policy or consolidated canonical readers.

---

## Q6 — Webmaster Audit Log, Member Activity & UX Feedback Standard

**Reported symptom:** Webmaster audit log lacks filtering, before→after clarity, formula-safe CSV export, and a documented/verified UX feedback standard.

**Verified `file:line` evidence:**
- `artifacts/linkcloud/src/pages/admin-settings.tsx:5227-5300` — Renders raw `auditLogs` rows with no actor/action/date filters, no `before → after` display, and no CSV export.
- CSV exports exist in `admin-groups.tsx:293-327`, `admin-reports.tsx:178`, `admin-users.tsx:783` — `admin-groups.tsx:327` quotes values with `.replace(/"/g, '""')` but **does NOT neutralize leading formula characters** (`=`, `+`, `-`, `@`, `\t`, `\r`).
- `artifacts/linkcloud/src/components/dashboard/tabs/ActivityTab.tsx:141-196` — Mixes server security events with non-security items (recent group submissions & general notifications).
- No `docs/UX_FEEDBACK.md` exists yet.

**Root cause:** Missing shared CSV formula-escape helper, plain-language filterable audit UI, security-focused member activity scope, and documented UX feedback contract.

---

## Q7 — Home Critical Path & Dependency Plan

**Reported symptom:** Public home route `/` preloads `1,667,814` B uncompressed.

**Verified `file:line` evidence (baseline `dist`):**
- `vendor-firebase-firestore` `436.4 KB` — Pulled into `/` synchronously by `LocationContext.tsx:10`, `SiteSettingsContext.tsx:2,4`, `TaxonomyContext.tsx:2,5` (which imports pure helper `slugify` from `@/lib/firestore`!), `AuthContext.tsx:4`, and `home.tsx:10`.
- `index` `404.1 KB`, `vendor-react` `240.3 KB`, `index.css` `159.0 KB` (Tailwind v4 compiled from `10.1 KB` source), `vendor-framer` `123.7 KB` (imported synchronously by `home.tsx:51` and `components/group-card.tsx:19`).
- `vendor-firebase-auth` `91.6 KB`, `vendor-core` `90.5 KB`, `app-static-data` `37.1 KB`, `vendor-firebase-core` `28.0 KB`, `vendor-icons` `18.0 KB`.
- `docs/DEPENDENCY_PLAN.md` exists (`5,155` B) and needs syncing with the `37` unused dependencies recorded in `docs/REMOVALS.md` §4 (no `package.json`/lockfile edits allowed).

**Root cause:** Pure helpers live inside `firestore.ts` pulling the full Firestore SDK onto `/`; `framer-motion` is imported directly on the home route and `GroupCard`.

---

## Q8 — Status Report Findings (`SEC-03`, `SEC-04`, `SEC-05`/`01`, `CFG-01`, `CFG-02`, `CMS-01`/`02`, `A11Y-01`, `LOG-01`)

| ID | Exact `file:line` Evidence | Planned Fix |
| :--- | :--- | :--- |
| **SEC-03** | `artifacts/linkcloud/src/lib/webmaster-config.ts:94,99` reads `import.meta.env.VITE_WEBMASTER_UID` (baked into client bundle). | Stop reading `VITE_WEBMASTER_UID` inside `isClientConfiguredWebmasterUid()` (always return `false`; leaves protected `src/lib/auth.ts` untouched). Scan `dist` to confirm absent. |
| **SEC-04** | `artifacts/linkcloud/src/lib/webmaster-config.ts:22-23` defines hardcoded `TRANSITIONAL_WEBMASTER_UID_FALLBACK` and `TRANSITIONAL_BOOTSTRAP_ACCOUNT_UID_FALLBACK`. | Remove hardcoded personal UIDs/account IDs completely; keep env-only `WEBMASTER_UID` / `BOOTSTRAP_ACCOUNT_UID` resolution and `/webmaster/{uid}` + claims checks. |
| **SEC-05 & SEC-01** | `artifacts/linkcloud/src/lib/firestore.ts:475,5009` keeps client `submittedBy` legacy fallback queries. | Add migration status indicator in `admin-groups.tsx` + feature-flagged gate (`useLegacySubmittedByFallback`) to drop fallback when `0` legacy docs remain. |
| **CFG-01** | No `firestore.indexes.json` or `docs/FIRESTORE_INDEXES.md` in repo. | Create `firestore.indexes.json` and `docs/FIRESTORE_INDEXES.md` documenting every composite query index. |
| **CFG-02** | `16` env keys read in code absent from `docs/OWNER_SETUP.md`. | Document active env keys (removing retired `VITE_WEBMASTER_UID` & `ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK`) with source location and required/optional status. |
| **CMS-01 & CMS-02** | `src/components/footer.tsx:72`, `src/lib/default-site-settings.ts:46,53,115,117` contain unverifiable `"verified"` / `"best"` claims. | Replace with truthful `"moderated"` / factual phrasing and update matching SEO assertions honestly. |
| **A11Y-01** | `src/pages/admin-groups.tsx:1249-1250`, `src/pages/admin-reports.tsx:441-442` use `target="_blank" rel="noreferrer"`. | Change to `rel="noopener noreferrer"` (and scan all `target="_blank"` anchors). |
| **LOG-01** | `functions/api/email-change/verify.ts:188`, `src/server/dev-email-change.ts:631`, `src/server/auth-api.ts:451` log raw UIDs via `console.log`. | Remove raw UID values from console logs (keep non-PII event markers only). |
