# LinkCloud — Complete Functional Wiring Audit

**Date:** 2026-12-22  
**Target:** `https://community-link-hub.pages.dev` (local repository verification only)  
**Production Freeze:** Active — zero deployments, zero live Firebase/Firestore writes, zero Security Rules deploys, zero DNS changes, zero paid dependencies.

---

## 1. Status Legend

| Status | Meaning |
| --- | --- |
| **PASS (LOCAL/MOCK)** | Code wiring verified AND execution verified via local Node/esbuild/Playwright/unit suites against local or mocked services. |
| **FAIL (STALE TEST)** | A pre-existing automated test script asserts an older baseline constant superseded by an approved phase (not a runtime wiring regression). |
| **NOT TESTED (LIVE)** | Live production round-trip blocked/deferred under Production Freeze or awaiting external provider action. |
| **GAP (OPEN)** | Validated architectural gap or unrefactored path intentionally preserved without unapproved redesign. |

---

## 2. Singletons & Structural Integrity

| Check | Result | Evidence |
| --- | --- | --- |
| Single client Firebase instance (`initializeApp`) | **PASS (LOCAL/MOCK)** | Exactly 1 call: `artifacts/linkcloud/src/lib/firebase.ts:156` |
| Single server Admin SDK instance (`initializeApp`) | **PASS (LOCAL/MOCK)** | Exactly 1 call: `artifacts/linkcloud/src/server/admin-api.ts:91` |
| Single `AuthContext` / `AuthProvider` | **PASS (LOCAL/MOCK)** | Exactly 1 provider: `artifacts/linkcloud/src/contexts/AuthContext.tsx` |
| No duplicate `firebase/storage` usage | **PASS (LOCAL/MOCK)** | 0 `firebase/storage` / `getStorage(` imports (Cloudinary free tier used instead) |
| Single authoritative Cloudflare Functions tree | **PASS (LOCAL/MOCK)** | `test-cloudflare-routing-audit.cjs` 10/10 PASS (`artifacts/linkcloud/functions/`) |
| Cloudflare ↔ Node dev API parity | **PASS (LOCAL/MOCK)** | **81 / 81** CF API routes present in `vite.config.ts` (`Missing: 0`); all **84** CF Functions entrypoints bundle cleanly (`test-cache-invalidation-p1.cjs` 14/14 PASS) |
| `firestore.rules` parity (root ↔ app) | **PASS (LOCAL/MOCK)** | `node scripts/sync-rules.cjs --check` OK (`31,868` bytes identical; local-only L4 hardening, not deployed) |
| Dead UI scan (`onClick={() => {}}`, `alert/confirm/prompt`, `TODO/FIXME`) | **PASS (LOCAL/MOCK)** | Zero dead noop handlers, zero browser alert/confirm/prompt calls, zero unimplemented TODO stubs |

---

## 3. Wiring Bugs Found & Fixed Locally (This Audit)

1. **Missing Node dev-server handler for `POST /api/telemetry/turnstile-error`** (`artifacts/linkcloud/src/server/telemetry-api.ts`, `artifacts/linkcloud/vite.config.ts`): Added `handleTelemetryTurnstileError` matching Cloudflare `functions/api/telemetry/turnstile-error.ts` (`10/min/IP` rate limit, `<=256B`, single-key numeric `{ code }` allowlist, `Cache-Control: no-store`, zero PII/tokens) and mounted it in `vite.config.ts`. Executed directly via Node harness: **8/8 PASS** (405, 204, 400 extra field, 400 non-numeric, 413 oversized, 400 malformed JSON, 429 rate limit, 200 mocked Firestore write to `mail_state/turnstile_diagnostics`).
2. **Complaints & Grievances sub-routes opened wrong tab** (`artifacts/linkcloud/src/pages/admin-contacts.tsx`): Synced `activeTab` with `useLocation()` so `/webmaster/complaints` and `/webmaster/grievances` open the **Official Complaints** tab directly instead of Contact Messages.
3. **Link Health sub-route opened wrong tab** (`artifacts/linkcloud/src/pages/admin-reports.tsx`): Synced `tab` with `useLocation()` so `/webmaster/links` opens the **Link Health** tab directly instead of Reports.
4. **Legacy `/admin/security` route alias opened wrong tab** (`artifacts/linkcloud/src/pages/admin-settings.tsx`): Added `p.includes("/admin/security")` alongside `/webmaster/security` so it opens the **Security** tab.
5. **Member Dashboard Complaint form schema mismatch / HTTP 400 risk** (`artifacts/linkcloud/src/components/dashboard/tabs/ComplaintTab.tsx`, `artifacts/linkcloud/src/pages/dashboard.tsx`): Previously `handleSubmitComplaint` prepended `[${type}] ` to `subject` (risking `>150` char HTTP 400) and dropped `category` (defaulting all dashboard complaints to `"Other"`). Aligned `ComplaintTab.tsx` to the 12 `COMPLAINT_CATEGORIES`, added optional `listingRef` (`<=300`), optional `https://`-only `evidenceLinks` (max 5, `<=500`), readable `getComplaintStatusLabel`, removed the unverified `"Under Indian IT Rules 2021"` claim, and passed structured fields cleanly from `dashboard.tsx`.
6. **Silent FAQ load error in Member Help tab** (`artifacts/linkcloud/src/components/dashboard/tabs/HelpTab.tsx`): Replaced `.catch(() => setFaqs([]))` with explicit `loadError` (`role="alert"`) and a **Retry** button.

---

## 4. Module-by-Module Functional Wiring Matrix

| Module / Feature | Primary Routes / Files | Wiring & Verification Status | Notes / Evidence |
| --- | --- | --- | --- |
| Public Directory, Search, Filters, Location Hierarchy | `/`, `/groups`, `/category/:slug`, `location-f6` | **PASS (LOCAL/MOCK)** | `test-wiring-crawler.cjs` (18/18), `test-responsive-a11y.cjs` (49/49), `test-location-f6.cjs` (10/10), `test-telemetry-behavior.cjs` (7/7), `test-control-matrix-g1.cjs` (27/27) |
| Group Submission (Visitor / Member / Webmaster) & Turnstile Diagnostics | `/submit`, `/api/groups/submit`, `/api/telemetry/turnstile-error` | **PASS (LOCAL/MOCK)** | `test-submission-e2e-g2.cjs` (21/21), `test-submission-availability-q1.cjs` (7/7), `test-l1-turnstile-diagnostics.cjs` (6/6), `test-n1-turnstile-matrix.cjs` (10/10), `test-single-source-n3.cjs` (7/7), Node `handleTelemetryTurnstileError` (8/8). Live Turnstile widget blocked externally (`110200`). |
| Auth, Registration, Password Reset, `/acctmgmt`, Session Guards | `/login`, `/signup`, `/acctmgmt`, `AuthContext.tsx`, `auth.ts` | **PASS (LOCAL/MOCK)** | `test-3-identity-authorization.cjs` (36/36), `test-account-flows-f4.cjs` (17/17), `test-acctmgmt-auth-handler.cjs` (15/15), `test-auth-flows-l3-l6.cjs` (20/20), `test-auth-responsive-a11y-l9.cjs` (104/104), `test-registration-security.cjs` (13/13) |
| Email Change Request / Resend / Cancel / Verify | `ChangeEmailModal`, `/api/email-change/*`, `dev-email-change.ts` | **PASS (LOCAL/MOCK)** | `test-email-change-regression.cjs` (14/14) |
| Member Dashboard Tabs (Overview, My Groups, Edit, Messages, Complaint, Help) | `/dashboard`, `/dashboard/edit/:id`, `ComplaintTab.tsx`, `HelpTab.tsx` | **PASS (LOCAL/MOCK)** | `test-group-ownership-p2.cjs` (16/16), `test-l5-complaints-retention.cjs` (7/7), `test-all-panels-integration.cjs` (32/32). ComplaintTab & HelpTab gaps fixed in this audit. |
| Universal Help Center & Default FAQs (incl. Restore Missing Defaults) | `/help`, `/webmaster/help`, `/api/admin/help/*`, `/api/admin/faqs/*` | **PASS (LOCAL/MOCK)** | `test-universal-help-center.cjs` (30/30, incl. 10-per-chunk bulk actions, max 100, idempotent audit IDs, `auditFailedIds`, retry/resume), `test-n2-default-faqs.cjs` (13/13) |
| CMS & Bilingual Legal Pages (EN/HI drafts, TOC, Print, Breadcrumbs) | `/privacy`, `/terms`, `/dmca`, `/disclaimer`, `PublishedCmsPageView.tsx` | **PASS (LOCAL/MOCK)** | `test-l3-legal-pages.cjs` (5/5), `test-cms-seo-controls-p5.cjs` (28/28), `test-seo-keyword-drafts.cjs` (4/4). Legal text remains draft pending lawyer review. |
| Contact, Official Complaints, Copyright & Retention | `/contact`, `/complaint`, `/api/complaints/*`, `admin-contacts.tsx` | **PASS (LOCAL/MOCK)** | `test-l5-complaints-retention.cjs` (7/7), `test-data-retention-q5.cjs` (4/4), `admin-contacts.tsx` route-tab sync fixed. |
| Webmaster Overview, Groups, Users, Categories, Locations, Reports, Notifications | `/webmaster/*`, `admin-*.tsx` | **PASS (LOCAL/MOCK)** | `test-webmaster-panel-behavior.cjs` (39/39), `test-all-panels-integration.cjs` (32/32), `test-counting-p4.cjs` (22/22), `test-admin-row-actions-q4.cjs` (4/4), `test-notifications-dedup-q2.cjs` (7/7), `test-person-resolver-q3.cjs` (6/6), `admin-reports.tsx` `/webmaster/links` tab sync fixed. |
| Webmaster Settings, Registry, Reset & SEO Controls | `/webmaster/settings`, `/webmaster/security`, `/admin/security` | **PASS (LOCAL/MOCK)** | `test-settings-behavior.cjs` (23/23), `test-settings-registry.cjs` (12/12), `test-settings-reset.cjs` (18/18), `test-tpack-t1-t5.cjs` (19/19), `admin-settings.tsx` `/admin/security` alias fixed. |
| Bulk Group Import, Edit, History & Rollback | `BulkImportWizard`, `BulkEditModal`, `ImportHistoryModal`, `/api/admin/groups/*` | **PASS (LOCAL/MOCK) / 1 STALE TEST** | 50/51 PASS in `test-bulk-import-b8.cjs`; only the hardcoded `30,903` B `firestore.rules` byte-size assertion failed because L4 hardened rules locally to `31,868` B. |
| Mail Core, Webhooks & Cloudinary Media | `mail-core`, `mail-webhooks`, `media-f5` | **PASS (LOCAL/MOCK)** | `test-mail-core-f2.cjs` (8/8), `test-mail-webhooks-w5.cjs` (99/99), `test-media-f5.cjs` (13/13) |
| Firestore Rules Isolation & RBAC (Local) | `firestore.rules` (`31,868` B) | **PASS (LOCAL/MOCK)** | `test-firestore-security-behavior.cjs` (10/10), `test-rules-isolation-f8.cjs` (18/18), `test-l4-rules-roles.cjs` (5/5), `sync-rules.cjs --check` OK |
| Build, Typecheck & Lint | `compile_applet`, `lint_applet` | **PASS (LOCAL/MOCK)** | `compile_applet` succeeded; `lint_applet` (`tsc --build`) succeeded; root & workspace typechecks passed |
| Live Production End-to-End (Auth, Firestore, Cloudinary, Email, Turnstile, Deployed Rules) | `https://community-link-hub.pages.dev` | **NOT TESTED (LIVE)** | Blocked by Production Freeze and external provider actions listed in Section 6. |

---

## 5. Stale Baseline Test Assertions (No Runtime Regression)

Running 39 automated test scripts uncovered **3 scripts** with stale pre-update assertions (left unmodified during this audit to avoid weakening tests silently):

1. `scripts/test-bulk-import-b8.cjs` (50/51 PASS): Line 596 asserts `firestore.rules` is `30,903` bytes; approved L4 local hardening increased it to `31,868` bytes while preserving default-deny isolation for server-only collections.
2. `scripts/test-core-features-regression.cjs` (13/14 PASS): Item 10 (line 311) asserts `faqs.length === 6 && helps.length === 5`; approved N2 & Universal Help Center implementations expanded default FAQs and Help Articles beyond 6 and 5.
3. `scripts/test-submission-modes.cjs` (10/14 PASS): Line 432 deletes `process.env.TURNSTILE_SITE_KEY`, then tests `3d–3g` only restore `TURNSTILE_SECRET_KEY`. Production handlers intentionally fail closed (`503`) when `TURNSTILE_SITE_KEY` is missing (N1 security hardening).

---

## 6. Remaining Open Gaps & External Live Blockers

### Architectural / Code Notes (Non-Blocking, Open)
- **`admin-groups.tsx` direct Firestore mutations (`GAP (OPEN)`):** Single-row `approveGroup`, `rejectGroup`, `deleteGroup`, `updateGroupInviteLink`, and `updateGroup` in `admin-groups.tsx` still invoke client `src/lib/firestore.ts` directly instead of the server-side `POST /api/admin/groups/mutate` endpoint (which exists on both Cloudflare & Node and handles atomic counter deltas). Preserved untouched per no-unapproved-refactor constraint; recommended for a dedicated follow-up phase.
- **Unreferenced CF endpoints confirmed intentional:**
  - `/api/admin/cleanup-unverified` — invoked by Cloudflare Cron Trigger (`workers/cleanup-scheduler/wrangler.toml`).
  - `/api/admin/groups/mutate` — exercised by `test-counting-p4.cjs` (see note above).
  - `/api/admin/notifications/dedup` — manual Webmaster maintenance endpoint documented in `docs/GO_LIVE_RUNBOOK.md`.
  - `/api/auth/check-registration` — exercised by `test-registration-security.cjs`.
- **Internal / helper / test exports** in `cms-client.ts` (`invalidateExplorePagesCache`, `fetchPublishedCmsPage`, `fetchPublishedExplorePages`, `createHelpBulkIdempotencyKey`) and `auth.ts` (`getAppBaseUrl`, `safeVerifyBeforeUpdateEmail`, `safeSendEmailVerification`, `safeSendPasswordResetEmail`, `isSessionExpired`, `refreshUser`, `loginWithMobilePassword`, `getEmailChangeRequestById`, `invalidateUserPendingEmailRequests`, `syncEmailToLocalStorage`) were retained to preserve existing module contracts and test imports.

### External Live Blockers (`NOT TESTED (LIVE)` — Production Freeze Active)
- **Cloudflare Turnstile error `110200`:** Hostname `community-link-hub.pages.dev` must be verified/added in the Cloudflare Turnstile dashboard.
- **Mailjet ticket `4390104`:** Live transactional email delivery remains blocked pending provider resolution.
- **Hardened `firestore.rules` (`31,868` B):** Local-only; awaits explicit owner approval before deploying to Firebase.
- **Live Firebase Auth / Firestore / Cloudinary round-trips:** Not executed under Production Freeze.
- **Legal review:** The 4 bilingual EN/HI legal CMS pages remain drafts pending qualified legal counsel review.
- **`xlsx` dependency decision:** Still pending owner review (tracked in `docs/DEPENDENCY_PLAN.md`).
