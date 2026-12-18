# LinkCloud Fixpack Triage (`P0–P9`)

**Generated:** 2026-12-18 (Phase P0 checkpoint, prior to any P1–P8 code edits)  
**Canonical Origin:** `https://community-link-hub.pages.dev`  
**Firebase Project:** `linkcloud-5bb2f`  
**Auth Action URL:** `https://community-link-hub.pages.dev/acctmgmt`  
**Environment Mode:** Local workspace only (no live deploy, no Firebase writes, no DNS/Cloudflare/email/SMS calls, no `package.json` dependency edits).

---

## P0 Baseline Checkpoint

| Check | Result | Notes |
| :--- | :--- | :--- |
| `git status` | **BLOCKED (no `.git`)** | Container snapshot omits `.git` (`fatal: not a git repository`). Cannot run `git commit`; tracked honestly in `PROGRESS.md` and `docs/LIMITATIONS.md`. |
| `npm run typecheck` (`tsc --build`) | **PASS** | `0` errors. |
| `npm --workspace=@workspace/linkcloud run typecheck` | **PASS** | `0` errors. |
| Baseline build (`compile_applet` / `npm run build`) | **PASS** | Current `artifacts/linkcloud/dist` & `dist` cleanly built right before P0. |
| Prior suites (W6 baseline) | **PASS** | `49/49` offline & mocked-browser suites PASS (`5` live/port-3000 suites skipped offline). |
| `firestore.rules` parity | **PASS** | `30,903` bytes byte-identical across root & `artifacts/linkcloud`. |

### Baseline Public Bundle (`artifacts/linkcloud/dist/index.html` preloads — BEFORE P7)
- `index-*.js`: `394K`
- `vendor-react-*.js`: `240K`
- `vendor-core-*.js`: `91K`
- `vendor-firebase-core-*.js`: `29K`
- `vendor-firebase-firestore-*.js`: `437K`
- `vendor-firebase-auth-*.js`: `92K`
- `vendor-framer-*.js`: `124K`
- `app-static-data-*.js`: `38K`
- `index-*.css`: `165K`
- Admin-only chunks (`admin-*`, `vendor-recharts` `366K`, `vendor-ui` `48K`, `mail-webhook-core` `31K`): already NOT preloaded in `dist/index.html`.
- Eager admin-modal imports inside admin pages: `admin-settings.tsx:58` (`CmsPageEditorModal`, bundle `179K`), `admin-notifications.tsx:39` (`EmailTemplatesStudio`).

---

## Item-by-Item Reproduction & Exact `file:line` Evidence

### P1 — `invalidateCfRobotsCache is not a function` & Edge Cache Invalidation
- **Root cause (route-file imports + dynamic imports):**
  - `artifacts/linkcloud/functions/api/admin/settings.ts:104-105` calls `await import("../../sitemap.xml")` and `await import("../../robots.txt")`.
  - `artifacts/linkcloud/functions/api/admin/settings/reset.ts:131-132` calls `await import("../../../sitemap.xml")` and `await import("../../../robots.txt")`.
  - Static route-file imports also exist in `functions/api/admin/cms/{draft,page,publish,unpublish}.ts:6` and `functions/api/groups/submit.ts:47` (all importing `purgeCfSitemapEdgeCache` from `sitemap.xml`).
  - Under Cloudflare Pages/Wrangler bundling, `functions/*.ts` without a leading `_` are compiled as route handlers (and `.xml`/`.txt` basenames in dynamic imports do not expose arbitrary named helper exports reliably), so `invalidateCfRobotsCache` resolves as `undefined` at runtime and throws `TypeError: invalidateCfRobotsCache is not a function`.
- **Cascading 500-after-write bug:**
  - `artifacts/linkcloud/functions/api/admin/settings.ts:104-116` has **no inner `try/catch`**. `settings/site` (`line 84`) and `audit_logs` (`line 88`) are already committed before line 106 throws, causing `handleAdminFirestoreError` (`line 115`) to return HTTP `500` even though the save succeeded.
  - `settings/reset.ts:130-137` wraps in `try/catch` and silently swallows errors without logging.
- **Why existing tests missed it:**
  - `scripts/test-settings-reset.cjs:372-392`, `test-submission-modes.cjs:267,291`, `test-phase1-remediation.cjs:576,597`, `test-submission-e2e-g2.cjs:49,51`, `test-group-validation-security.cjs:486,508`, and `test-control-matrix-g1.cjs:55,58` stubbed `sitemap.xml` and `robots.txt` via esbuild `onResolve`.
- **Additional TTL / invalidation gaps:**
  - `functions/robots.txt.ts:45` and `src/server/seo-endpoints.ts:368` use `Cache-Control: public, max-age=3600, stale-while-revalidate=86400` (1 hour / 24 hours).
  - `functions/_middleware.ts:33,40,73,233,273,339,373` caches `settings:site:v2`, `dir:snapshot:home:v4`, `dir:snapshot:v4`, `loc:disabled:v1`, and `cms:page:${slug}` in an isolate `Map` + `caches.default` for `5 min`, with zero invalidation hooks from `settings.ts`, `settings/reset.ts`, `cms/*.ts`, or `groups/submit.ts`.
  - `functions/api/public/site-settings.ts:41` caches `public, max-age=60, stale-while-revalidate=300` without being purged on settings save.
- **Existing constraint to preserve:** `scripts/test-robots-blocker-fix.cjs:209-222` requires `functions/robots.txt.ts` to have zero `_firestore`/`firebase` references and zero Firestore/fetch calls. Shared `functions/_cache.ts` and `src/lib/cache-policy.ts` must remain 100% Firebase-free.

### P2 — Submission & Ownership Details Security Exposure
- **UI leak:** `artifacts/linkcloud/src/pages/group-detail.tsx:294-296, 455-490` uses `const canSeePrivateDetails = isOwner || isWebmasterUser;`, rendering `"Submission & Ownership Details"`, `Submitted By Name`, `Submitter Email`, `Submitter UID`, and `"Owner Access"` badge on the public group detail page for non-webmaster group owners.
- **Public document write leak:** `artifacts/linkcloud/src/lib/group-validation.ts:1212` writes `submittedBy: safeSubmittedBy` (raw Firebase UID) directly onto publicly readable `groups/{groupId}`.
- **Public getter allowlist gap:** `artifacts/linkcloud/src/lib/firestore.ts:145-153` (`sanitizePublicGroup`) returns the unsanitized document when `currentUid && getGroupOwnerUid(group) === currentUid` and only blocklists 4 keys (`submittedByName`, `submittedByEmail`, `submittedBy`, `submitterUid`), omitting `submittedByPhone`, `userId`, `ownerId`, and `ownerUid`. Also `fetchApprovedGroupsBundle` caches raw docs.
- **Readers relying on `groups.submittedBy`:**
  - `functions/api/admin/users/delete.ts:122`
  - `functions/api/auth/delete-account.ts:87`
  - `src/server/admin-api.ts:987`
  - `src/server/auth-api.ts:1677`
  - `src/server/media-core.ts:540`
  - `src/lib/firestore.ts:5009`
  - `src/pages/group-detail.tsx` & `src/pages/dashboard-edit.tsx`
- **No ownership migration tool:** No dry-run/apply tool exists yet to migrate legacy ownership fields off `groups/{id}` into `groupOwnership/{id}`.
- **Firestore rules note:** `firestore.rules:218-268` already authorizes `isGroupOwner(groupId)` via `groupOwnership/{groupId}`. Firestore Security Rules cannot hide individual fields inside a readable document; therefore legacy fields (`submittedBy`, `submittedByName`, `submittedByEmail`, `submittedByPhone`, `submitterUid`, `userId`, `ownerId`, `ownerUid`) on pre-existing `groups/{id}` docs remain readable via direct Firestore client reads until the owner runs the dry-run -> apply migration.

### P3 — Group Submission Preview & Overlay Scrolling
- **Exact preview modal trap (duplicated in two files):**
  - `artifacts/linkcloud/src/pages/submit.tsx:1435-1436`
  - `artifacts/linkcloud/src/pages/dashboard-submit.tsx:1172-1173`
  - Both use `fixed inset-0 z-50 ... flex items-center justify-center p-4 overflow-y-auto` wrapping an unconstrained child with no `max-h`, no inner `overflow-y-auto`, no `overscroll-contain`, and no body scroll lock. Tall previews clip the top header/close button and bleed scroll to `document.body`.
- **No shared scroll-lock manager:** Only `components/dashboard/DashboardSidebar.tsx:56-69` mutates `document.body.style.overflow = "hidden"` directly (not reference-counted, no scrollbar-width compensation, no route-change cleanup).
- **Other affected overlays/menus:**
  - `components/report-modal.tsx:126-128`: no `max-h`, no inner scroll, no scroll lock.
  - `pages/login.tsx:1146, 1261, 1362`: 3 modals with no `max-h`, no inner scroll, no scroll lock.
  - `components/dashboard/EditProfileModal.tsx:412`: `items-center overflow-y-auto` + `my-8`, no `max-h`, no inner scroll, no scroll lock.
  - `components/dashboard/VerifyPhoneModal.tsx:294` & `ChangeEmailModal.tsx:808` & `AccountSecuritySection.tsx:573, 743`: `max-h-[92vh] overflow-y-auto` on whole box (header/footer scroll away, no `dvh`/safe-area, no `overscroll-contain`, no scroll lock).
  - `components/cms/CmsPageEditorModal.tsx:330`: `items-center overflow-y-auto` + `max-h-[94vh]`, no scroll lock.
  - `components/admin/AdminConsoleUI.tsx:528` (mobile sheet `max-h-[80vh]`) & `965` (`AdminModal` `max-h-[90vh]`): no `dvh`, whole-box scroll, no scroll lock.
  - `pages/register.tsx:48`: no `dvh`/safe-area, no `overscroll-contain`, no scroll lock.
  - `components/ui/alert-dialog.tsx:36`: no `max-h`, no `overflow-y-auto`, no horizontal inset `w-[calc(100%-2rem)]`.
  - `components/dashboard/DashboardSidebar.tsx:296`: `h-[calc(100vh-6rem)]` instead of `dvh` fallback.
  - `components/navbar.tsx:481`: `max-h-[calc(100vh-var(--chrome-h,56px))]` without `dvh` / `overscroll-contain`.

### P4 — Numbers, Counting, Formatting & Pagination
- **Unmaintained counters:**
  - `categories/{id}.groupCount`: initialized to `0` (`default-taxonomies.ts`, `firestore.ts:2017`), never updated on moderation/edit/delete, yet displayed in `groups.tsx:557` and `home.tsx:772`.
  - `users/{uid}.groupCount`: initialized to `0` on provisioning, never incremented/decremented.
  - `platforms`, `states`, `districts`, `cities`: no maintained `groupCount` on state transitions.
- **No single counting module or recount tool:** Direct client mutations (`approveGroup`, `rejectGroup`, `deleteGroup`, `toggleGroupHide`, `updateGroup`, `bulk*`) in `firestore.ts` do not maintain taxonomy/location/user/stats counters atomically.
- **`computeAdminStats` (`firestore.ts:3512-3571`):**
  - Mixes `getCountFromServer` with a capped `limit(1000)` scan for `featured`, `hidden`, `activeLinks`, `inactiveLinks`, breakdowns, `totalJoins`, and `totalViews`.
  - Conflates views with visitors: `totalVisitors = realVisitorHits > 0 ? realVisitorHits : totalViews`.
  - Falls back to `DEFAULT_*.length` when collection counts are `0`.
- **Formatting bugs (`src/lib/format.ts:16-21`):**
  - `formatIndianNumber` returns `String(value)` for `NaN`/`Infinity` instead of `"0"`.
  - No non-negative clamp helper (`formatSafeCount`) and no compact Indian formatter (`formatCompactIndianNumber`).
  - Raw `.toLocaleString()` in `admin-settings.tsx:3848, 3872` and inline `Intl.NumberFormat("en-IN")` in `group-detail.tsx:575, 584`.
- **Admin table pagination & serial numbers:** `admin-groups.tsx`, `admin-users.tsx`, `admin-reports.tsx`, `admin-contacts.tsx` lack pagination controls and continuing `Sr. No.` (`(page - 1) * pageSize + index + 1`).
- **Immediate refresh after webmaster actions:** No unified event/hook notifying `AdminShell` badges and `admin-overview` to refresh right after mutations.

### P5 — Legal, About, Help, Settings & SEO Control
- **CMS coverage:** `about`, `privacy`, `terms`, `disclaimer`, `dmca`, `faq`, `help` are CMS-backed (`src/lib/cms-schema.ts:14-22`). `contact.tsx` and `complaint.tsx` do not load CMS-managed intro/copy/per-page SEO overrides yet.
- **Unverifiable marketing claims in shipped defaults:**
  - `default-site-settings.ts:59`: `footerDescription` contains `"India's best online communities"`.
  - `format.ts:13`: `DEFAULT_HERO_HEADLINE` is `"Discover & Join India's Best Communities"` (also asserted in `test-prehydration-and-hero-h2-h3.cjs:369` & `test-load-speed-h4.cjs:40` — review and update honestly).
- **Duplicate SEO title/description defaults:**
  - `default-site-settings.ts:115-128` ships 3 distinct hardcoded strings for `metaTitle`/`ogTitle`/`twitterCardTitle` and `metaDescription`/`ogDescription`/`twitterCardDescription` instead of defaulting OG/Twitter to `""` so `metaTitle`/`metaDescription` feed all three from one source unless overridden.
- **Support chain (`contacts/submit.ts`, `complaints/submit.ts`):** Both validate payloads, check honeypot, enforce maintenance & feature-flag toggles, and enforce per-IP rate limits. Verify full end-to-end chain (Help, FAQ, Contact, Complaint) + `sitemapEnabled` / `structuredDataEnabled` toggles + update `docs/CONTROL_MATRIX.md`.

### P6 — Update Propagation
- `PUBLIC_SETTINGS_ALLOWLIST_KEYS` (`src/lib/public-bootstrap.ts:24-97`) omits `updatedAt`, so the client (`SiteSettingsContext.tsx:143-153, 258-269`) cannot compare version timestamps against `lc_cached_site_settings` or key downstream edge snapshots by `settings.updatedAt`.
- `functions/_middleware.ts` caches `settings:site:v2` for 5 minutes and uses unversioned `dir:snapshot:home:v4` / `dir:snapshot:v4` keys.
- No `docs/UPDATE_PROPAGATION.md` exists yet.

### P7 — Performance & Stability
- `admin-settings.tsx:58` eagerly imports `CmsPageEditorModal`; `admin-notifications.tsx:39` eagerly imports `EmailTemplatesStudio`.
- `App.tsx:431` `<RouteErrorBoundary>` does not pass `key={location}`, so navigating to another route after a crash does not reset the boundary.
- `group-detail.tsx:142-186` lacks a cancellation/abort guard and an inline retry action on load failure.
- `src/server/telemetry-api.ts:39` starts a periodic `setInterval` without `.unref?.()`.
- 8 `onSnapshot` listeners (`SiteSettingsContext:285`, `TaxonomyContext:191,234,276,313`, `AuthContext:548`, `LocationContext:379,422`, `firestore:3828`) and timers require cleanup verification via mount/unmount test.
- `docs/FIREBASE_FREE_PLAN.md` needs per-page-view read estimates and mocked before/after numbers (never claiming live PageSpeed/CWV scores).

### P8 — Cleanup & Dead Code
- Candidate unused `components/ui/*` files (10 total — verify zero references across repo & tests before removal): `dialog.tsx`, `input.tsx`, `label.tsx`, `separator.tsx`, `sheet.tsx`, `skeleton.tsx`, `textarea.tsx`, `toast.tsx`, `toggle.tsx`, `tooltip.tsx`.
- Duplicate Group Submission Preview modal in `submit.tsx` and `dashboard-submit.tsx` (merged in P3 into `GroupSubmissionPreviewModal.tsx`).
- Unused npm dependencies in `package.json`: documented in `docs/REMOVALS.md` only (NOT removed per hard limit: no dependency changes).

---

## Protected Untouched Files (Enforced by `test-mail-webhooks-w5.cjs` SHA-256)
1. `artifacts/linkcloud/src/lib/auth.ts`
2. `artifacts/linkcloud/functions/api/auth/request-password-reset.ts`
3. `artifacts/linkcloud/src/pages/verify-email.tsx`
4. `artifacts/linkcloud/src/pages/acctmgmt.tsx`
5. `artifacts/linkcloud/src/lib/firebase-action-handler.ts`
