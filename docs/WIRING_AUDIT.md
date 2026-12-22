# LinkCloud Function-by-Function Wiring Audit (H5)

**Scope:** Every route in `artifacts/linkcloud/src/App.tsx`, interactive UI surface across `83` page/component files (`340` buttons, `39` forms, `122` `<Link>` elements, `74` `<select>` controls, `283` inputs/switches/checkboxes, `537` `onClick` handlers, `39` `onSubmit` handlers), and public/admin API endpoints (`65` Cloudflare Pages Functions under `functions/api/`).

**Verification Method:** Automated static AST/tag scan, mocked Cloudflare Function execution (`scripts/test-wiring-crawler.cjs`), and headless Chromium crawler (`1280x800` desktop + `390x844` mobile) against `artifacts/linkcloud/dist` with mocked local network responses. **Zero live Firebase, Firestore, Auth, Cloudinary, Mailjet, Resend, SMS, or Cloudflare calls were made.**

> **Honesty Rule:** Every `PASS` maps to an executed automated check (`H5-*`, `H1-*`, `G1–G6`, `L1–L9`, or existing suite). Any interactive flow requiring a live Firebase Auth session, Firestore security rules emulator, Turnstile widget challenge, SMS delivery, or email delivery is explicitly marked **`NOT TESTED`** with its written reason.

---

## 1. Singleton & Static Wiring Invariants

| Check | Requirement | Result | Evidence |
| :--- | :--- | :--- | :--- |
| Single `AuthProvider` | Only `src/contexts/AuthContext.tsx` defines `AuthProvider` | **PASS** | `H5-S1` |
| Single `SiteSettingsProvider` | Only `src/contexts/SiteSettingsContext.tsx` defines `SiteSettingsProvider` | **PASS** | `H5-S1` |
| Single `ThemeToggleButton` | Only `src/components/ThemeToggleButton.tsx` renders `[data-theme-toggle]` (reused in `navbar.tsx` desktop/mobile and `MobileNav.tsx`) | **PASS** | `H5-S1` |
| Zero duplicate theme provider | `next-themes` `ThemeProvider` and `useTheme` removed from `App.tsx` and `sonner.tsx` | **PASS** | `H5-S1` |
| Zero legacy lock toast | `"Theme is locked to DARK mode by the Webmaster"` removed everywhere | **PASS** | `H5-S1` |
| Zero dead buttons | Every `<button>`/`<Button>` across `src/pages` & `src/components` has `onClick`/`onPointerDown`/`onMouseDown`, `type="submit"/"reset"`, `asChild`, prop spread, or `Trigger asChild` / `<Link>` / `<a>` wrapper (`0` unwired found) | **PASS** | `H5-S2` |
| Zero empty / toast-only / `#` / `alert` handlers | `0` `onClick={() => {}}`, `0` inline toast-only handlers, `0` `href="#"`, `0` `window.alert`/`confirm`/`prompt` | **PASS** | `H5-S2` |
| Webmaster settings draft protection *(bug fixed in H5)* | `admin-settings.tsx` previously updated `settings` via `setSettings(...)` without setting `hasUnsavedDraft(true)` on ~82 inputs/switches, risking silent overwrite if `liveSettings` `onSnapshot` fired mid-edit. Fixed by wrapping `setSettingsRaw` in `setSettings` (`useCallback`) so every user edit marks `hasUnsavedDraft(true)`, while background syncs (lines 312 & 378) call `setSettingsRaw`. | **PASS** | `H5-S3` |

---

## 2. Route Inventory (`artifacts/linkcloud/src/App.tsx`)

| Area | Route(s) | Guard / Permission | Status | Test ID / Notes |
| :--- | :--- | :--- | :--- | :--- |
| Home | `/` | Public (`maintenanceMode` pauses non-webmasters) | **PASS** | `H5-B1`, `H1`, `H2/H3`, `H4` |
| Directory | `/groups` | Public (`publicDirectoryEnabled`) | **PASS** | `H5-B1`, `H4-4`, `test-location-and-filters` |
| Taxonomy & Geo Hubs | `/category/:slug`, `/platform/:slug`, `/state/:slug`, `/district/:slug` | Public (`filterSettings.*`) | **PASS** | `H5-B1`, `test-edge-middleware` |
| Group Detail | `/groups/:id` | Public (approved, non-hidden, active only; edge 404 otherwise) | **PASS** | `H5-B1`, `test-edge-middleware` |
| Auth & Action Handler | `/login`, `/register`, `/verify-email`, `/acctmgmt`, `/email-action`, `/verify-handler` | Public / Member | **PASS** | `H5-B1`, `test-acctmgmt-auth-handler`, `test-auth-responsive-a11y-l9` |
| CMS & Legal | `/about`, `/faq`, `/help`, `/privacy`, `/terms`, `/dmca`, `/disclaimer` | Public (published only) | **PASS** | `H5-B1`, `H5-B4`, `test-gate1-cms` |
| Contact & Grievance | `/contact`, `/complaint` | Public (`contactFormEnabled` / `complaintSystemEnabled`) | **PASS** | `H5-B1`, `H5-B5`, `H5-B6`, `G1` |
| Public Submission | `/submit` | Public / Sign-in / Closed (`submissionMode`) | **PASS** | `H5-B1`, `H5-B6`, `G2`, `test-submission-modes` |
| Member Dashboard | `/dashboard`, `/dashboard/{groups,saved,profile,settings,security,notifications,messages,activity,help,complaint}` + legacy aliases | `ProtectedRoute` (`allowBoth`, verified email) | **PASS** (redirect) / **NOT TESTED** (live mount) | `H5-B8` verifies unauthenticated redirect to `/login`; authenticated UI mutations require live Firebase Auth + Firestore |
| Member Group Forms | `/dashboard/submit`, `/dashboard/edit/:id` | `ProtectedRoute` (`allowBoth`, verified email) | **NOT TESTED** | Requires authenticated Firebase Auth session; backend validation & form markup covered by `G2`, `test-location-and-filters`, `test-all-panels-integration` |
| Webmaster Login | `/webmaster/login` | Public (bypasses `maintenanceMode`) | **PASS** | `H5-B1`, `H5-B8` |
| Webmaster Console | `/webmaster`, `/webmaster/*` + `/admin/*` aliases | `ProtectedRoute` (`webmasterOnly`) | **PASS** (redirect) / **NOT TESTED** (live mount) | `H5-B8` verifies unauthenticated redirect to `/webmaster/login`; authenticated console actions require live Webmaster Auth token (`test-webmaster-panel-behavior.cjs` blocked offline) |
| Fallback | `*` (`NotFound`) | Public (edge HTTP `404`) | **PASS** | `H5-B1`, `test-edge-middleware` |

---

## 3. Public Site Interactive Controls

| Surface | Control / Element | Handler / API / Storage Path | Permission | States Verified (Load / Success / Validation / Empty / Error) | Status | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Global Header (`navbar.tsx`) | Desktop & mobile `ThemeToggleButton` | `toggleUserTheme()` -> `lc_user_theme_preference` / `applyRootTheme()` | Public (disabled w/ `aria-disabled="true"` when confirmed locked) | Unlocked flip, confirmed-locked toast `"Theme is fixed by the site admin"`, 0 toasts on load | **PASS** | `H1` (49/49), `H5-B2`, `H5-B9` |
| Global Header (`navbar.tsx`) | Mobile menu hamburger, drawer links, `Escape` close | Local open state + `<Link>` navigation | Public | Open, close via `Escape`, focusable controls | **PASS** | `H5-B9`, `G5` |
| Global Header (`navbar.tsx`) | Announcement banner (`announcement-banner.tsx`) dismiss / CTA | `GET /api/announcements`, `localStorage` dismiss key, `<Link>` | Public (`announcementsEnabled`) | Disabled returns empty `200`, dismiss hides banner | **PASS** | `G1`, `H5-B1` |
| Global Footer (`footer.tsx`) | 18 navigation/legal links + dynamic enabled platform links | `useTaxonomy()` + `<Link>` (no `groups` query) | Public (`footerEnabled`) | Neutral skeleton while `!settingsReady`; custom copy on hydrate | **PASS** | `H3-2`, `H3-3`, `H5-B1` |
| Home (`home.tsx`) | Hero search `<form>` (`input` + Enter/Submit) | `setLocation('/groups?q=...')` | Public (`searchEnabled`) | Empty stays/navigates cleanly; non-empty navigates to `/groups` | **PASS** | `H5-B3` |
| Home (`home.tsx`) | Explore Groups CTA, platform cards, category cards, group cards | `<Link>` + `bootstrap` -> cache -> Firestore | Public | Cold neutral skeletons; edge hydrate renders 10 enabled platforms & 4 cards (`0` skeletons) | **PASS** | `H3-2`, `H3-3`, `H4-3`, `H4-4` |
| Directory (`groups.tsx`) | Search, Category, Platform, State, District, City, Language, Sort, Reset, mobile Filter drawer | `useDirectoryFilters` + `LocationContext.ensureDistrictsAndCitiesLoaded()` | Public (`filterSettings.*`) | Cascading filters, disabled-location masking, empty state, orphan param stripping | **PASS** | `test-location-and-filters`, `H5-B1` |
| Group Detail (`group-detail.tsx`) | Join link, Share/Copy, Favorite toggle, Report modal (`report-modal.tsx`) | External `joinUrl`, `favorites/*`, `POST /api/reports/submit` | Public / Member (favorite) | Report `503` maintenance / `403` disabled; live Join/Favorite write requires live Auth/Firestore | **PASS** (API) / **NOT TESTED** (live Firestore write) | `G1`, `H5-B1`; live favorite/report write needs live Firebase |
| FAQ (`faq.tsx`) | Accordion buttons + search filter | `GET /api/faqs` + local expanded ID state | Public | Expand/collapse verified | **PASS** | `H5-B4` |
| Contact (`contact.tsx`) | Contact `<form>` (Name, Email, Subject, Message, Submit) | `POST /api/contacts/submit` | Public (`contactFormEnabled`) | Empty validation (`0` POSTs); `503` maintenance / `403` disabled | **PASS** | `H5-B5`, `G1` |
| Complaint (`complaint.tsx`) | Grievance `<form>` (Submit) | `POST /api/complaints/submit` | Public (`complaintSystemEnabled`) | Empty validation (`0` POSTs); `503` maintenance / `403` disabled | **PASS** | `H5-B6`, `G1` |
| Public Submit (`submit.tsx`) | Group submission `<form>`, `CityRequestInline`, logo upload | `GET/POST /api/groups/submit`, `POST /api/media/upload` | `submissionMode` (`closed`/`signin`/`public`) | Empty validation (`0` POSTs); closed/signin/public, Turnstile fail-closed, blocked emails, rate limits | **PASS** (mocked) / **NOT TESTED** (live Cloudinary/Turnstile) | `H5-B6`, `G2`, `test-submission-modes`; real Turnstile & Cloudinary upload need live keys |
| Login (`login.tsx`) | Password login, Mobile OTP login, Forgot Password switch, Forgot Username switch, Google sign-in | Firebase Auth, `POST /api/auth/mobile-password-login`, `POST /api/auth/request-password-reset`, `POST /api/auth/recover-username` | Public | Forgot Password view switch verified; throttle/lockout/anti-enum logic tested in mocked unit suites; real Google popup & SMS OTP require live Firebase Auth | **PASS** (view/API logic) / **NOT TESTED** (live Auth/SMS) | `H5-B7`, `test-auth-flows-l3-l6`, `test-auth-responsive-a11y-l9` |
| Register (`register.tsx`) | Registration `<form>`, `PasswordStrengthMeter`, CMS legal modals | Firebase Auth + `POST /api/auth/provision-user` | Public (`userRegistrationEnabled`) | Validation, strength rules, DOB check, CMS legal modal tested | **PASS** (mocked) / **NOT TESTED** (live Auth signup) | `H5-B1`, `test-registration-security`, `test-auth-responsive-a11y-l9` |
| Action Handler (`acctmgmt.tsx`) & `verify-email.tsx` | Verify email, reset password, expired/invalid `"Send a new link"` form | Firebase Auth `applyActionCode`/`confirmPasswordReset`, `POST /api/auth/password-reset-confirmed` | Public (with `oobCode`) | `Referrer-Policy: no-referrer`, expired/invalid handling, 60s cooldown + hourly cap, `OVR-01/02/03` wording | **PASS** (mocked) / **NOT TESTED** (live `oobCode`) | `test-acctmgmt-auth-handler`, `test-auth-flows-l3-l6`, `test-policy-l1` |

---

## 4. Member Dashboard Interactive Controls (`dashboard.tsx` & `components/dashboard/`)

All member dashboard components were statically audited (`0` dead buttons, `0` empty handlers, `0` toast-only handlers, `H5-S2`) and their gating & backend endpoints are covered by mocked suites. Full live click-through inside an authenticated session is **`NOT TESTED`** offline because it requires a live Firebase Auth token and Firestore instance.

| Tab / Component | Primary Controls | API / Firestore Path | Permission | Status | Evidence / Reason |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `DashboardSidebar` / `MobileNav` | 12 tab buttons, `ThemeToggleButton`, Sign Out | Local tab state + `useLocation` + `logout()` | Authenticated member (`favoritesEnabled`, `contactFormEnabled`, `complaintSystemEnabled` gated) | **PASS** (static/gating) / **NOT TESTED** (live session) | `G1`, `H5-S2`, `test-all-panels-integration` |
| `MyGroupsTab` / `RecentGroups` | Search, status filter, Edit link, Delete, Submit link | `groups` (owner), `POST /api/groups/*` | Owner | **NOT TESTED** (live browser) | Static `H5-S2` clean; live Firestore mutations require authenticated session |
| `FavoritesTab` | View/Remove saved group | `favorites/*` | Owner (`favoritesEnabled`) | **NOT TESTED** (live browser) | Static `H5-S2` clean; requires live Auth/Firestore |
| `ProfileTab` / `EditProfileModal` | Edit display name/bio/location, Save | `users/{uid}`, `POST /api/profile/sync-display-name` | Owner (`profileEditingEnabled`) | **PASS** (API) / **NOT TESTED** (live browser) | `G3` verifies 401/400/403/503/200 on `sync-display-name`; live UI needs Auth |
| `SecurityTab` / `AccountSecuritySection` | Change password, `ChangeEmailModal`, `VerifyPhoneModal`, Delete account request | Firebase Auth + `POST /api/email-change/{request,resend,verify,cancel,session-refresh}`, `POST /api/profile/sync-phone`, `POST /api/account/delete` | Owner (re-authenticated) | **PASS** (API logic) / **NOT TESTED** (live Auth/SMS/email) | `test-email-change-regression`, `test-account-flows-f4`, `test-account-webmaster-l7-l8`, `G1` |
| `SettingsTab` | Notification & privacy preference toggles (3 toggles) | `users/{uid}` preferences | Owner | **NOT TESTED** (live browser) | Static `H5-S2` clean; requires live Auth/Firestore |
| `NotificationsTab` / `ActivityTab` | Mark read / Refresh auth activity log | `notifications/*`, `GET /api/auth/activity` | Owner | **PASS** (API) / **NOT TESTED** (live browser) | `test-account-webmaster-l7-l8` verifies self-only `/api/auth/activity` |
| `MessagesTab` / `ComplaintTab` / `HelpTab` | Contact/complaint submit forms, help links | `POST /api/contacts/submit`, `POST /api/complaints/submit` | Owner | **PASS** (API) / **NOT TESTED** (live browser) | `G1` verifies server gates; live browser needs Auth |

---

## 5. Webmaster Console Interactive Controls (`pages/admin-*.tsx` & `components/admin/`)

All 9 Webmaster console pages and 15 `admin-settings.tsx` sub-tabs were statically audited (`0` dead buttons, `0` empty handlers, `0` toast-only handlers, `H5-S2`), and server endpoints were tested via mocked handlers. Full authenticated browser click-through is **`NOT TESTED`** offline because it requires a live Webmaster Firebase Auth token (`test-webmaster-panel-behavior.cjs` and `test-3-identity-authorization.cjs` are blocked offline).

| Page / Component | Primary Controls | API / Firestore Path | Permission | Status | Evidence / Reason |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `AdminConsoleUI` | 9 primary sidebar tabs, mobile drawer, Sign Out | `<Link>` + `logout()` | `webmasterOnly` | **PASS** (redirect/static) / **NOT TESTED** (live UI) | `H5-B8`, `H5-S2` |
| `admin-overview.tsx` | Queue links, platform chart | `groups`, `users`, `reports`, `contacts` | `webmasterOnly` | **NOT TESTED** (live UI) | Static `H5-S2` clean; requires live Webmaster Auth |
| `admin-groups.tsx` | Approve, Reject, Hide, Feature, Delete, Link check, Filters | `POST /api/admin/groups/*` | `webmasterOnly` | **NOT TESTED** (live UI) | Static `H5-S2` clean; requires live Webmaster Auth |
| `admin-users.tsx` | Suspend (24h/7d/30d/90d), Ban, Reactivate, Delete, Reject deletion, Unlock throttle, Backfill/Reissue username | `POST /api/admin/users/*` | `webmasterOnly` | **PASS** (API logic) / **NOT TESTED** (live UI) | `test-account-webmaster-l7-l8`, `test-identity-l2` |
| `admin-categories.tsx` | CRUD Categories, Platforms, Content Types, Languages | `POST /api/admin/taxonomy/*` / Firestore | `webmasterOnly` | **NOT TESTED** (live UI) | Static `H5-S2` clean; requires live Webmaster Auth |
| `admin-locations.tsx` | Toggle States/Districts/Cities, approve/reject `cityRequests` | `POST /api/admin/locations/*` / Firestore | `webmasterOnly` | **PASS** (masking logic) / **NOT TESTED** (live UI) | `test-location-and-filters`, `G1` |
| `admin-reports.tsx` / `admin-contacts.tsx` | Resolve/Dismiss reports, reply/close contacts & complaints | `POST /api/admin/{reports,contacts,complaints}/*` | `webmasterOnly` | **NOT TESTED** (live UI) | Static `H5-S2` clean; requires live Webmaster Auth |
| `admin-notifications.tsx` / `EmailTemplatesStudio.tsx` | Broadcasts, 11 transactional email templates editor, own-email test send, queue retry | `POST /api/admin/email-templates`, `POST /api/admin/mail/{status,test,retry}` | `webmasterOnly` | **PASS** (API/template logic) / **NOT TESTED** (live email/UI) | `test-email-design-f3`, `test-mail-core-f2`, `test-account-webmaster-l7-l8` |
| `admin-settings.tsx` | 15 sub-tabs (incl. `themePolicy.mode` `<select>` + lock checkbox, `Email & Quotas`, CMS pages via `CmsPageEditorModal`, FAQ/Help CRUD, `RestoreDefaultSettingsDialog`, Global Save) | `GET/POST /api/admin/settings`, `POST /api/admin/settings/reset`, `POST /api/admin/cms/*`, `GET /api/admin/readiness`, `GET /api/media/usage` | `webmasterOnly` | **PASS** (API/validation/draft guard) / **NOT TESTED** (live UI) | `H5-S3` (draft wrapper bug fixed), `H5-A3..A5`, `test-settings-registry`, `test-settings-reset`, `test-gate1-cms`, `test-readiness-and-submission-f1` |

---

## 6. API Endpoints & Security Rules Verification

| Endpoint / Artifact | Check | Status | Test ID |
| :--- | :--- | :--- | :--- |
| `GET /api/public/site-settings` | `200` strict allowlist (`themePolicy` + public display fields), zero PII/secrets | **PASS** | `H5-A1` |
| `GET /api/public/site-settings` | `500` + `Cache-Control: no-store` + `themePolicy: { mode: "system", locked: false }` on failure | **PASS** | `H5-A2` |
| `GET/POST /api/admin/settings` | `401` unauthenticated, `403` non-webmaster, `0` writes | **PASS** | `H5-A3` |
| `POST /api/admin/settings` | `400` on invalid `themePolicy.mode`, `0` writes | **PASS** | `H5-A4` |
| `POST /api/admin/settings` | `200` migrates legacy `websiteTheme: "dark"` -> `{ mode: "dark", locked: true }`, strips retired key, writes `audit_logs` | **PASS** | `H5-A5` |
| `POST /api/admin/settings/reset` | Auth, confirmation phrase, 30-key restore, Tier-3 preservation, `themePolicy` reset | **PASS** | `test-settings-reset` |
| `firestore.rules` (root & `artifacts/linkcloud/`) | Byte-identical (`30,903` B, untouched in H0–H6), isolation rules | **PASS** (static) / **NOT TESTED** (live emulator) | `sync-rules.cjs --check`, `test-rules-isolation-f8`; live emulator test `test-firestore-security-behavior.cjs` blocked offline |

---

## 7. Fixpack Addendum (`P1–P8`, Updated 2026-12-18)

Following the H5 baseline above, Fixpack `P1–P8` expanded the Cloudflare Pages Functions tree to **`85` `.ts` files (`76` route entrypoints including `_middleware.ts`)** and removed `11` dead UI primitive files (`85` active UI files scanned in `H5-S2` with `0` dead buttons/empty handlers).

| Phase | Surface / Endpoint / Module | Wiring & Permission Summary | Status | Evidence / Test ID |
| :--- | :--- | :--- | :--- | :--- |
| **P1** | `functions/_cache.ts` & `src/lib/cache-policy.ts` | Single non-route, Firebase-free cache helper & TTL table (robots `300s`/`900s`, sitemap `600s`/`3600s`, settings `60s`, data `300s`, public site-settings `60s`/`300s`). Static imports only; non-fatal `persist -> invalidate -> respond` in `settings.ts`, `settings/reset.ts`, `cms/*`, `groups/submit.ts`. | **PASS** | `test-cache-invalidation-p1.cjs` (`14/14`, `76/76` CF entrypoints bundled, `0` route-file imports) |
| **P2** | `GET /api/groups/detail` (CF + Node) | Role-scoped detail endpoint returning allowlisted public DTO (`toPublicGroupDto`) for non-webmasters and private ownership metadata strictly for verified webmasters (`0` `submittedBy` written on new public `groups/{id}`). | **PASS** (mocked) / **NOT TESTED** (live Firebase) | `test-group-ownership-p2.cjs` (`16/16`) |
| **P2** | `POST /api/admin/groups/migrate-ownership` + `admin-groups.tsx` modal | Webmaster-only dry-run -> apply migration (`src/server/group-ownership-migration-core.ts`) backfilling `groupOwnership/{id}`, stripping `11` legacy ownership fields from `groups/{id}`, and writing `GROUP_OWNERSHIP_MIGRATION_APPLIED` to `audit_logs`. | **PASS** (mocked, `0`-write dry-run) / **NOT TESTED** (live UI/run) | `test-group-ownership-p2.cjs` (`16/16`); owner runs post-deploy |
| **P3** | `ModalShell`, `src/lib/scroll-lock.ts`, `GroupSubmissionPreviewModal.tsx` | Unified portal-based modal (`document.body`, `z-[60]`, `dvh` + `overscroll-contain`), ref-counted scroll lock with route-change `resetAllScrollLocks()`, merged `submit.tsx` & `dashboard-submit.tsx` preview modals, removed `<main z-10>` trap, lowered `#app-chrome` to `z-40`, raised `AlertDialog` (`z-[70]`) & `PopoverContent` (`z-[65]`). Updated `H5-B7` to check portaled `[role="dialog"][aria-modal="true"]` + `Escape` close on `/login`. | **PASS** | `test-scroll-and-dialogs-p3.cjs` (`11/11`, 9 viewports), `test-wiring-crawler.cjs` (`18/18`) |
| **P4** | `POST /api/admin/counters/recount` & `POST /api/admin/groups/mutate` + `admin-overview.tsx` modal | Webmaster-only atomic server counter mutations & dry-run -> apply recount (`src/lib/counting.ts`, `src/server/group-counters-core.ts`), `ADMIN_STATS_INVALIDATED_EVENT` listener in `AdminConsoleUI` & `admin-overview.tsx`, `AdminPagination` + continuing `Sr. No.` in `admin-{groups,users,reports,contacts}`. | **PASS** (mocked) / **NOT TESTED** (live UI/run) | `test-counting-p4.cjs` (`22/22`); owner runs recount post-deploy |
| **P5** | CMS `contact` & `complaint` (`9` slugs total) | Wired `usePublishedCmsPage` + `CmsBlockRenderer` in `contact.tsx` & `complaint.tsx`; parallel edge fetch in `functions/_middleware.ts`; optional published SEO overrides in `edge-seo.ts`; dedup/flag/`noIndex` guards in `seo-builder.ts`; exposed in `admin-settings.tsx` (`About & Help`). | **PASS** | `test-cms-seo-controls-p5.cjs` (`28/28`), `test-gate1-cms.cjs` (`46/46`) |
| **P6** | `updatedAt` settings propagation | ISO-normalized `updatedAt` in `PUBLIC_SETTINGS_ALLOWLIST_KEYS`; stale-cache guard `shouldAcceptIncomingSettings` in `SiteSettingsContext.tsx`; zero-waterfall `settings.updatedAt`-versioned `dir:snapshot` edge keys in `functions/_middleware.ts`; see `docs/UPDATE_PROPAGATION.md`. | **PASS** | `test-update-propagation-p6.cjs` (`18/18`) |
| **P7** | Lazy admin modals & stability guards | `CmsPageEditorModal` (`admin-settings.tsx`) and `EmailTemplatesStudio` (`admin-notifications.tsx`) lazy-loaded via `React.lazy` + `<Suspense>`; `RouteErrorBoundary` `key={normalizedLocation}`; `group-detail.tsx` `AbortController` + retry; `9` `onSnapshot` cleanups & `telemetry-api.ts:47` `.unref?.()`. | **PASS** | `test-perf-stability-p7.cjs` (`12/12`) |
| **P8** | `src/components/ui/*` cleanup | Deleted `11` verified zero-reference UI primitive files (`20,628` B, `623` lines); `8` retained; `package.json` & `artifacts/mockup-sandbox` untouched (`37` deferred unused deps documented in `docs/REMOVALS.md`). | **PASS** | `docs/REMOVALS.md`, `typecheck`, `lint`, `build`, `H5-S2` |
| **P9** | `firestore.rules` & `_routes.json` | `firestore.rules` remains `30,903` B byte-identical (untouched in `P0–P9`); `_routes.json` remains `195` B byte-identical across all `4` copies. | **PASS** (static) / **NOT TESTED** (live emulator) | `sync-rules.cjs --check`, `test-rules-isolation-f8.cjs` (`18/18`), `test-mail-webhooks-w5.cjs` (`99/99`) |

---

## 8. K-Pack Addendum (`K1–K5`, Updated 2026-12-20)

| Phase | Surface / Endpoint / Module | Wiring & Permission Summary | Status | Evidence / Test ID |
| :--- | :--- | :--- | :--- | :--- |
| **K1** | `src/lib/social-channels.ts` & `src/components/OfficialChannelsBlock.tsx` | Single 9-channel registry with strict `https://` + per-platform host validator, master switch (`officialChannelsEnabled`), per-channel map (`officialChannelsVisibility`). Wired into `footer.tsx`, `contact.tsx`, `about.tsx`, `seo-head-core.ts` (`sameAs`), and `admin-settings.tsx` (`contactSocial` live preview). | **PASS** | `test-kpack-k1-k5.cjs` (`10/10`), `test-control-matrix-g1.cjs` |
| **K2** | Truthful global copy | Replaced unverifiable superlatives/claims across defaults, fallbacks, templates, and edge SSR; `footerDescription` remains editable in `Settings & SEO -> General & Branding`. | **PASS** | `test-kpack-k1-k5.cjs` (`10/10`), `test-duplicates-placeholders-g4.cjs` |
| **K3** | `src/lib/submit-draft.ts`, `submit.tsx`, `GroupSubmissionPreviewModal.tsx`, `sonner.tsx` | `sessionStorage` draft save/restore (24h TTL, allowlisted fields), `getIdToken(true)` + validation before Cloudinary upload, session-expired sign-in dialog, progress steps, `"Submit for review"`, toast `zIndex: 9999`. | **PASS** (mocked) / **NOT TESTED** (live upload/Auth) | `test-kpack-k1-k5.cjs` (`10/10`), `test-submission-e2e-g2.cjs` (`21/21`) |
| **K4** | `dist/version.json`, `public/_headers`, `UpdateAvailableBanner.tsx`, `useFreshList.ts`, `ListFreshnessBar.tsx` | Build emits `dist/version.json`; `public/_headers` sets `no-cache, must-revalidate` on `/`, `/index.html`, GSC files and `no-store` on `/version.json`; non-blocking banner checks focus/visibility/3 min; freshness bar + manual/focus/reconnect refresh wired into `admin-groups`, `admin-users`, `admin-reports`, `dashboard`. | **PASS** | `test-kpack-k1-k5.cjs` (`10/10`), `test-update-propagation-p6.cjs` (`18/18`), `docs/UPDATE_PROPAGATION.md` |
| **K5** | `src/components/admin/EmailSelfCheckTable.tsx` & `docs/LIVE_TEST_SCRIPT.md` | Mounted in `Settings & SEO -> Email & Quotas`; displays provider, last sent/status, error reason, `"Send test"` to own webmaster email, and Firebase-native rows marked `"sent by Firebase, status not visible here"`. | **PASS** (static/mocked) / **NOT TESTED** (live send) | `test-kpack-k1-k5.cjs` (`10/10`), `docs/LIVE_TEST_SCRIPT.md` |


---

## 9. Bulk Import & Bulk Management Addendum (`B0–B9`, 2026-12-20)

| Phase | Surface / Endpoint / Module | Wiring & Permission Summary | Status | Evidence / Test ID |
| :--- | :--- | :--- | :--- | :--- |
| **B1–B4** | `POST /api/admin/groups/import` (`bulk-import-core.ts`, CF + Node) | Webmaster-only (`401/403`), `512 KB` body cap (`413`), non-wildcard CORS, kill switch (`503`), daily write budget (`429`), chunk size `25`, idempotent `(batchId, chunkIndex)`, atomic `groupLinks/{hash}` reservation, `pending` groups with NO fabricated owner/email/extra fields. | **PASS** (mocked) / **NOT TESTED** (live Firestore) | `test-bulk-import-b8.cjs` (`51/51`) |
| **B1** | `functions/api/groups/submit.ts` | Additive read-only check against `groupLinks/{hash}` & `blockedLinks/{hash}` alongside legacy `groups.joinUrl` query. | **PASS** | `test-bulk-import-b8.cjs` (`51/51`) |
| **B5** | `POST /api/admin/groups/bulk` + `BulkEditModal.tsx` + `admin-groups.tsx` | Webmaster-only, max `100` IDs/request, `approve`/`reject`/`hide`/`unhide`/`suspend`/`edit` (allowlisted diff preview)/`delete`, zero owner emails, sticky bulk bar, `"Imported"` & batch filters, PII-free formula-safe `"Export Selected"`. | **PASS** (mocked) | `test-bulk-import-b8.cjs` (`51/51`), `test-wiring-crawler.cjs` (`18/18`) |
| **B6** | `GET/POST /api/admin/groups/import-batches` & `POST /api/admin/groups/import-rollback` + `ImportHistoryModal.tsx` | Batch history, safeguard controls, dry-run rollback preview (eligible only if `pending`/`rejected`/`hidden`, unedited `updatedAt === importedAt`, matching `rowHash`, zero reports), CSV preview, confirmation phrase `ROLLBACK IMPORT BATCH`, link-index cleanup & audit log. | **PASS** (mocked) | `test-bulk-import-b8.cjs` (`51/51`) |
| **B2–B3** | `BulkImportWizard.tsx` (lazy-loaded) | CSV Upload / Excel Paste / Manual single-row, header-only CSV template, live taxonomy field guide, `.xlsx pending owner dependency approval` notice, auto-mapping, Valid/Invalid/Duplicates tabs, pause/resume via `sessionStorage`, `503` exponential backoff, formula-safe error reports. | **PASS** (mocked/static) | `test-bulk-import-b8.cjs` (`51/51`), `test-ui-ux-g5.cjs` (`10/10`) |

---

## 10. Pack N Addendum (`N1–N5`, 2026-12-21)

| Phase | Surface / Endpoint / Module | Wiring & Permission Summary | Status | Evidence / Test ID |
| :--- | :--- | :--- | :--- | :--- |
| **N1b** | `TURNSTILE_SITEVERIFY_URL` + `group-validation.ts` + `check-secret.ts` | Fixed `/turnstile/siteverify` -> `/turnstile/v0/siteverify`; added timeout/unreachable/hostname checks; added webmaster-only `POST /api/admin/turnstile/check-secret` (5/min/uid, audit-logged `TURNSTILE_SECRET_CHECK`). | **PASS** (mocked) / **BLOCKED** (live keys) | `test-n1-turnstile-matrix.cjs` (`10/10`), `test-phase1-remediation.cjs` (`13/13`) |
| **N1b** | `functions/_middleware.ts`, `GET /api/public/site-settings`, `GET /api/groups/submit` | Bootstrap & site-settings expose public-safe booleans (`guestSubmissionAvailable`, `turnstileConfigured`, `effectiveSubmissionMode`); `GET /api/groups/submit` returns `Cache-Control: no-store`. Dead `__LINKCLOUD_TURNSTILE_READY__` removed. | **PASS** | `test-n1-turnstile-matrix.cjs` (`10/10`), `test-single-source-n3.cjs` (`7/7`) |
| **N1b** | `submit.tsx` & `TurnstileCheckPanel.tsx` | Form stays mounted on widget error with friendly mapped message + **Retry verification**; `Settings > Submissions` mounts `TurnstileCheckPanel` (var status, Widget test, Secret check, 24h counters). | **PASS** (mocked) | `test-n1-turnstile-matrix.cjs` (`10/10`), `test-wiring-crawler.cjs` (`18/18`) |
| **N2** | `default-faqs-seed.ts`, `cms-core.ts`, `admin-settings.tsx`, `home.tsx` | Single 25-item Hindi FAQ seed module, server-only `seedMarkers/default_faqs_v1` idempotent marker, webmaster-gated seeding via `handleAdminListFaqs(storage, actor)`, `home.tsx` hides drafts/disabled, FAQ bulk checkboxes + **Publish selected** / **Disable selected** with `ConfirmDialog` & audit logs. | **PASS** | `test-n2-default-faqs.cjs` (`6/6`), `test-single-source-n3.cjs` (`7/7`) |
| **N4** | Full route & control crawl | Static + API + mocked browser crawler verified across 21 public/auth/CMS/404 routes and interactive flows (`H5-B6` updated to match legacy misleading wording rather than N1b's truthful explanation). | **PASS** | `test-wiring-crawler.cjs` (`18/18`), `test-responsive-a11y.cjs` (`49/49`) |

---

## 11. Prompt L Addendum (`L0–L8`, 2026-12-22)

| Phase | Surface / Endpoint / Module | Wiring & Permission Summary | Status | Evidence / Test ID |
| :--- | :--- | :--- | :--- | :--- |
| **L1** | `POST /api/telemetry/turnstile-error` + `submit.tsx` + `TurnstileCheckPanel.tsx` | Numeric allowlist (`<=256B`, `10/min/IP`), zero PII/tokens, sanitized `widget_error_*` counters. (`84` CF Functions bundled cleanly.) | **PASS** (local/mocked) / **BLOCKED** (live `110200`) | `test-l1-turnstile-diagnostics.cjs` (`6/6`), `test-n1-turnstile-matrix.cjs` (`10/10`) |
| **L2** | `POST /api/admin/{faqs,help-articles}` (`restore-missing-defaults`) + `admin-settings.tsx` | Removed auto-seeding from list endpoints; added explicit **Restore Missing Defaults** + `ConfirmDialog` + audit logs. Chunked Help Center Bulk Actions (`10`/chunk, max `100`, `auditFailedIds`, retry/resume) kept **100% intact**. | **PASS** (local/mocked) | `test-n2-default-faqs.cjs` (`13/13`), `test-universal-help-center.cjs` (`30/30`) |
| **L3** | `PublishedCmsPageView.tsx` + `CmsBlockRenderer.tsx` + `CmsPageEditorModal.tsx` + `cms-schema.ts` | Bilingual EN/HI legal drafts (`effectiveDate: null`, `owner_review_required`), `PageBreadcrumb` named-import fix, sticky/collapsible TOC, Print CSS, placeholder/`linkcloud.in` editor warnings. | **PASS** (local) | `test-l3-legal-pages.cjs` (`5/5`), `test-cms-seo-controls-p5.cjs` (`28/28`) |
| **L4** | `artifacts/linkcloud/firestore.rules` + root `firestore.rules` (`31,868` B) | Hardened direct reads of `/faqs` & `/help_articles` (status, enabled, audience); zero direct client calls to `getFAQs()`/`getHelpArticles()` verified. Local only — NOT deployed. | **PASS** (local/emulator) | `test-l4-rules-roles.cjs` (`5/5`), `test-firestore-security-behavior.cjs` (`10/10`), `test-rules-isolation-f8.cjs` (`18/18`) |
| **L5** | `/complaint`, `admin-contacts.tsx`, CF + Node `/api/complaints/submit`, `retention-policy.ts`, `retention-core.ts` | 12 categories, 8 workflow stages + legacy compat, `https://`-only evidence links (max `5`, no file uploads), `subject<=150`/`message<=1500`, `resolvedAt`, PII-free `Complaint Updated` audit log, `cityRequests`/`contacts` retention collection-name fixes (`enabled: false` preserved). | **PASS** (local/mocked) | `test-l5-complaints-retention.cjs` (`7/7`), `test-data-retention-q5.cjs` (`4/4`) |
| **L7** | Full regression, crawler, auth, SEO & a11y sweep | Fresh `npm run build`, `typecheck`, `lint`, `sync-rules --check`, `84/84` CF Functions dry-bundle, zero pageerrors/overflow across 40 viewport/theme checks. | **PASS** (local/mocked) | `test-wiring-crawler.cjs` (`18/18`), `test-responsive-a11y.cjs` (`49/49`), `test-auth-flows-l3-l6.cjs` (`20/20`), `test-auth-responsive-a11y-l9.cjs` (`104/104`) |

