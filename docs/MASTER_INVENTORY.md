# LinkCloud Ground-Zero Master Inventory (`docs/MASTER_INVENTORY.md`)

**Generated:** 2026-12-25 (Phase A — reconstructed strictly from filesystem, zero reliance on prior AI summaries)  
**Canonical Host:** `https://community-link-hub.pages.dev`  
**Workspace Root:** `/` | **Main App:** `/artifacts/linkcloud/`  
**Git State:** `.git` absent (`ls: cannot access '.git': No such file or directory`) — no commits possible or claimed.  
**Runtime Mode:** Local only — zero live Firestore/Firebase/Cloudflare/Cloudinary/email/GSC calls; zero deploys.

---

## 1. Stack & Architecture

- **Frontend:** React 19.1.0, Vite 7.3.2, TypeScript ~5.9.3, Wouter 3.3.5, Tailwind CSS 4.1.14 (`@tailwindcss/vite`), TanStack React Query 5.90.21, Radix UI, Lucide icons, Framer Motion, Recharts, Sonner.
- **Client Backend SDK:** Firebase JS SDK 12.16.0 (Auth + Firestore).
- **Production Edge Backend:** Cloudflare Pages Functions (`artifacts/linkcloud/functions/**`, **85** bundled entrypoints verified via `test-cache-invalidation-p1.cjs`), Edge SEO middleware (`functions/_middleware.ts`), Cloudflare Worker cron trigger (`artifacts/linkcloud/workers/cleanup-scheduler/src/index.ts`, `*/15 * * * *` calling `/api/admin/cleanup-unverified`).
- **Local Dev Server:** Vite dev server on port 3000 with Node API handlers (`artifacts/linkcloud/src/server/*.ts`) using `firebase-admin` 14.2.0.
- **Media:** Signed server-side Cloudinary integration (`media-core.ts` + `/api/media/{sign,delete,usage}`).
- **Email:** Single active provider selected in `settings/site.emailProvider` (`resend` | `mailjet` | `off`, zero automatic fallback). Firebase native handles Auth verify/reset emails.
- **Anti-Abuse:** Cloudflare Turnstile (`TURNSTILE_SITE_KEY`, `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`), honeypots, durable Firestore rate limits (`authThrottle`, `submissionRateLimits`).
- **Workspaces present in root `package.json`:** `artifacts/*` (`linkcloud`, `mockup-sandbox`), `lib/*` (`api-client-react`, `api-spec`, `api-zod`, `db`), `scripts`. Note: `lib/db`, `lib/api-spec`, `lib/api-zod`, and `artifacts/mockup-sandbox` appear to be starter/template leftovers not used by LinkCloud runtime.
- **Build Env Warning (LOCAL):** Shell `NODE_ENV=development` causes `vite build` to emit `jsxDEV` and source paths (`/app/applet/...`) in `dist/assets/`. Production Cloudflare Pages builds should run with `NODE_ENV=production`.
- **Platform / Pricing / Legal Limits:** Exact Spark free-tier quotas, Cloudflare Pages limits, Cloudinary free credits, Resend/Mailjet free caps, and legal compliance requirements are **NOT VERIFIED** — *verify in the console or counsel*.

---

## 2. Routes & Pages (`artifacts/linkcloud/src/App.tsx`)

| Route(s) | Page File | Area / Role | Lazy? | Notes |
| :--- | :--- | :--- | :---: | :--- |
| `/` | `src/pages/home.tsx` | Public | No (eager) | Landing, hero, active category rankings, FAQ accordion + JSON-LD |
| `/groups` | `src/pages/groups.tsx` | Public | Yes | Directory & filters (gated by `publicDirectoryEnabled`) |
| `/category/:slug`, `/platform/:slug`, `/state/:slug`, `/district/:slug` | `src/pages/directory-landing.tsx` | Public | Yes | Filtered SEO hub pages |
| `/groups/:id` | `src/pages/group-detail.tsx` | Public | Yes | Group details, join link, report modal (ownership webmaster-only) |
| `/about`, `/faq`, `/help`, `/privacy`, `/terms`, `/dmca`, `/disclaimer` | `src/pages/{about,faq,help,privacy,terms,dmca,disclaimer}.tsx` | Public | Yes | Bilingual EN/HI CMS pages (`legal` pages remain **DRAFT**) |
| `/contact`, `/complaint` | `src/pages/{contact,complaint}.tsx` | Public | Yes | Support & grievance forms (`complaint`: 12 categories, https evidence links) |
| `/submit` | `src/pages/submit.tsx` | Public / Member | Yes | Modes: `closed`, `signin`, `public` (Turnstile required) |
| `/login`, `/register`, `/verify-email`, `/acctmgmt`, `/email-action`, `/verify-handler` | `src/pages/*.tsx` | Public / Auth | Yes | Auth portals & Firebase action link handlers (`Referrer-Policy: no-referrer` on `/acctmgmt`) |
| `/dashboard` + 10 sub-routes + 11 legacy aliases | `src/pages/dashboard.tsx` | Member (`allowBoth`) | Yes | Member dashboard (12 sidebar tabs) |
| `/dashboard/submit`, `/dashboard/edit/:id` | `src/pages/dashboard-submit.tsx`, `dashboard-edit.tsx` | Member (`allowBoth`) | Yes | Member submission & pending edit forms |
| `/webmaster/login` | `src/pages/webmaster-login.tsx` | Public entry | Yes | Separate Webmaster sign-in portal |
| `/webmaster` (+ `/dashboard`, `/groups`, `/submissions`, `/users`, `/categories`, `/taxonomy`, `/locations`, `/reports`, `/links`, `/contacts`, `/complaints`, `/grievances`, `/notifications`, `/settings`, `/announcements`, `/security`, `/change-password`, `/my-groups`) & 10 `/admin/*` aliases | `src/pages/admin-*.tsx` | Webmaster (`webmasterOnly`) | Yes | 9 primary tabs; 15+ Settings & SEO sub-tabs inside `admin-settings.tsx` |
| `*` | `src/pages/not-found.tsx` | Public | No (eager) | Localized EN/HI 404 screen |

---

## 3. Layout & Navigation Hierarchy + Element Placement Matrix

Hierarchy: `App` → `SiteSettingsProvider` → `ThemedApp` (`LanguageProvider` → `AuthProvider` → `TaxonomyProvider` → `LocationProvider`) → `Router` (`AppChrome` + `main` + `Footer` for public/member; `AdminShell` for Webmaster routes).

| Element | Type | Current Location | Correct Parent | Route | Dependencies | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Global Navbar + LanguageSwitcher | Layout | `src/components/navbar.tsx` | `AppChrome` | Non-admin routes | `AuthContext`, `LanguageContext`, `SiteSettingsContext` | **correct** |
| Global Footer (4 Groups) | Layout | `src/components/footer.tsx` | `Router` | Non-admin routes | `LanguageContext`, `OfficialChannelsBlock` | **correct** |
| UpdateAvailableBanner | Global Banner | `src/App.tsx:582` | `ThemedApp` | All | `/version.json` | **correct** |
| Content Management (9 CMS pages) | Settings Sub-Tab | `CmsPagesManager.tsx` in `admin-settings.tsx` | Settings & SEO | `/webmaster/settings` | `/api/admin/cms/*` | **correct** |
| Legal Owner Facts & Live Health | Panel | `LegalOwnerFactsPanel.tsx` | `CmsPagesManager.tsx` | `/webmaster/settings` | `/api/admin/cms/owner-facts` | **correct** (rules read exposure fixed in `SEC-P0-01`) |
| FAQ Management (25 defaults, EN/HI, Bulk, Fill Missing) | Settings Sub-Tab | `admin-settings.tsx` | Settings & SEO | `/webmaster/settings` | `/api/admin/faqs` | **correct** |
| Help Center Article Management (24 defaults, Bulk) | Settings Sub-Tab | `admin-settings.tsx` | Settings & SEO | `/webmaster/settings` | `/api/admin/help-articles` | **correct** (large monolithic file — 7,800+ lines) |
| `settings/legal_owner_facts` & `settings/bulkImport` | Firestore Docs | `settings/{settingId}` | Private server-only collection or gated doc rule | Server API | `firestore.rules:581-584` | **broken** → fixed locally in `SEC-P0-01` |
| `settings/site.blockedSubmissionEmails` | Setting Field | `settings/site` | Private server-only doc | Server submit API | `SiteSettingsContext` reads `settings/site` | **misplaced** (OWNER ACTION migration `SEC-P1-01`) |
| `window.open(group.joinUrl)` / `<a href={joinUrl}>` | Action / Link | `group-card.tsx:59`, `group-detail.tsx:274`, `admin-reports.tsx:475`, `admin-groups.tsx:1580` | Shared safe-link guard | Public & Admin | `isSafePublicUrl` | **broken** → fixed locally in `SEC-P1-03` |
| `ProtectedRoute` non-webmaster redirect | Route Guard | `src/App.tsx:326-329` | `ProtectedRoute` | `/webmaster/*` | `AuthContext` | **broken** (`profile === null` hangs blank) → fixed locally in `SEC-P1-04` |
| `lib/db`, `lib/api-spec`, `lib/api-zod`, `artifacts/mockup-sandbox` | Workspaces | Repo root | Remove or archive | None | Unused by LinkCloud | **orphaned** (OWNER DECISION) |
| Root `AUDIT_REPORT*.md` vs `docs/AUDIT_REPORT_4.md` | Docs | Root & `/docs/` | `/docs/` | None | Documentation | **duplicate** (keep historical files per policy) |
| `groupOwnership` owner `update`/`delete` | Rules | `firestore.rules:316-319` | Server or immutable owner check | All | `firestore.ts` | **broken** → tightened locally in `SEC-P1-02` |
| `audit_logs` client `create` | Rules | `firestore.rules:482-489` | Server or bounded schema check | All | `logAuditEvent` | **broken** → tightened locally in `SEC-P2-02` |

---

## 4. Components, Hooks, Contexts & Lib Utilities

- **Contexts (5):** `AuthContext`, `LanguageContext`, `LocationContext`, `SiteSettingsContext`, `TaxonomyContext`.
- **Hooks (4):** `useDashboardTabs`, `useDirectoryFilters`, `useFreshList`, `useSiteStats`.
- **Components (64 files):**
  - Admin (12): `AdminConsoleUI`, `AdminRowActions`, `AdminShell`, `BulkEditModal`, `BulkImportWizard`, `DataRetentionPanel`, `EmailSelfCheckTable`, `EmailTemplatesStudio`, `ImportHistoryModal`, `MailWebhooksPanel`, `RestoreDefaultSettingsDialog`, `TurnstileCheckPanel`.
  - Auth (2): `PasswordStrengthMeter`, `SmartIdentifierInput`.
  - CMS (6): `CmsBlockRenderer`, `CmsPageEditorModal`, `CmsPagesManager`, `CmsPageWrapperCard`, `LegalOwnerFactsPanel`, `PublishedCmsPageView`.
  - Dashboard (10 + 12 tabs): `AccountSecuritySection`, `ChangeEmailModal`, `DashboardHeader`, `DashboardSidebar`, `EditProfileModal`, `EmailVerificationHelper`, `MobileNav`, `QuickActionsAndAlerts`, `RecentGroups`, `StatCards`, `VerifyPhoneModal`; tabs: `Activity`, `Complaint`, `ConnectedAccounts`, `Favorites`, `Help`, `Messages`, `More`, `MyGroups`, `Notifications`, `Profile`, `Security`, `Settings`.
  - Shared UI (22): `announcement-banner`, `app-chrome`, `category-icon`, `character-counter`, `CityRequestInline`, `empty-state`, `footer`, `group-card`, `group-location-line`, `GroupSubmissionPreviewModal`, `LanguageSwitcher`, `ListFreshnessBar`, `navbar`, `OfficialChannelsBlock`, `page-breadcrumb`, `platform-icon`, `report-modal`, `skeleton-card`, `taxonomy-badge`, `ThemeToggleButton`, `UpdateAvailableBanner`, plus `ui/*` (`alert-dialog`, `button`, `confirm-dialog`, `full-name-input`, `modal-shell`, `phone-input`, `popover`, `sonner`).
- **Lib Utilities (58 files in `src/lib/`):** Policy/auth (`auth`, `auth-errors`, `auth-logger`, `auth-policy`, `auth-throttle`, `firebase-action-handler`, `firebase`, `webmaster-config`), data/validation (`firestore`, `types`, `group-validation`, `settings-validation`, `bulk-import-{client,parser,policy,validator}`, `link-index`, `location-utils`, `india-data`, `taxonomy-{resolver,visuals}`, `default-taxonomies`, `person-resolver`, `counting`, `csv`, `contact-utils`, `retention-policy`), settings/infra (`default-site-settings`, `reset-manifest`, `public-bootstrap`, `readiness`, `cache-policy`, `cors-config`, `security-headers`, `submission-availability`, `submit-draft`, `scroll-lock`, `theme-policy`, `slugify`, `format`, `utils`, `content-check`, `cloudinary`), CMS/i18n/SEO (`cms-client`, `cms-schema`, `default-faqs-seed`, `default-help-articles-seed`, `edge-seo`, `i18n-coverage`, `legal-content`, `legal-templates`, `page-meta`, `seo-builder`, `seo-head-core`, `social-channels`), mail/notifications (`email-design`, `email-templates`, `mail-core`, `mail-webhook-core`, `managed-email-dispatch`, `notifications-core`).
- **Node Dev Server Modules (22 files in `src/server/`):** `admin-api`, `auth-api`, `bulk-import-{api,core}`, `cms-{api,core}`, `dev-email-change`, `group-counters-core`, `group-ownership-migration-core`, `groups-reports-api`, `locations-{api,core}`, `mail-{api,store-node}`, `media-{api,core}`, `notify-api`, `retention-core`, `seo-endpoints`, `telemetry-api`, `username-{core,store-node}`.

---

## 5. API Endpoints & Cloudflare Functions (`artifacts/linkcloud/functions/**`)

**85 bundled entrypoints** (all verified in `test-cache-invalidation-p1.cjs`):
- **Middleware & SEO (3):** `_middleware.ts`, `robots.txt.ts`, `sitemap.xml.ts`.
- **Shared Helpers (5):** `_cache.ts`, `_mail-store.ts`, `_username-store.ts`, `api/admin/_admin-common.ts`, `api/admin/_cms-cf.ts`, `api/auth/_sequence.ts`, `api/email-change/{_common,_firebase-admin,_firestore}.ts`.
- **Admin Endpoints (43 — all verified calling `requireWebmasterAuth` / `verifyWebmasterToken` / `CRON_SECRET`):**
  - `announcements`, `cleanup-unverified` (CRON/Webmaster), `counters/recount`, `email-templates`, `faqs`, `help-articles`, `notify-user`, `readiness`, `retention/run`, `settings`, `settings/reset`, `stats`, `turnstile/check-secret`, `migration/dry-run`, `notifications/dedup`.
  - CMS (10): `cms/{draft,owner-facts,page,pages,publish,refresh,restore,seed,unpublish,versions}`.
  - Groups (6): `groups/{bulk,import,import-batches,import-rollback,migrate-ownership,mutate}`.
  - Mail (5): `mail/{events,retry,status,suppressions,test}`.
  - Users (7): `users/{backfill-usernames,delete,reissue-username,reject-deletion,status,unlock-throttle,update}`.
- **Auth Endpoints (12):** `activity` (GET, authed), `check-registration` (POST, rate-limited), `delete-account` (POST, authed), `ensure-username` (POST, authed), `mobile-password-login` (POST, durable lockout), `password-reset-confirmed` (POST), `provision-google-user` (POST), `provision-phone-user` (POST), `provision-user` (POST), `recover-username` (POST, anti-enum), `request-password-reset` (POST, anti-enum), `security-event` (POST, authed/rate-limited).
- **Email Change (6):** `request`, `resend`, `verify`, `cancel`, `session-refresh` (`TOKEN_TTL_MINUTES=5`, `RESEND_COOLDOWN_SEC=60`).
- **Public / Member API (10):** `announcements` (GET), `cms/pages` (GET), `faqs` (GET), `help-articles` (GET), `public/site-settings` (GET), `groups/detail` (GET, role-projected), `groups/submit` (GET/POST, Turnstile in `public` mode), `contacts/submit` (POST), `complaints/submit` (POST), `reports/submit` (POST), `locations/request-city` (POST).
- **Media (3):** `media/sign` (POST, authed/quota-gated), `media/delete` (POST, ownership/webmaster), `media/usage` (GET, webmaster-only).
- **Telemetry (3):** `search-query`, `turnstile-error`, `visitor-hit` (all rate-limited).
- **Webhooks (3):** `webhooks/resend` (Svix HMAC-SHA256), `webhooks/mailjet` (Basic / `?token=`), `email/webhook` (legacy alias).

---

## 6. Firestore Collections, Rules, Indexes & Retention

**Rules Parity:** Root `firestore.rules` & `artifacts/linkcloud/firestore.rules` byte-identical (pre-fix `31,868` B; updated locally in Phase D). **Indexes (`firestore.indexes.json`):** 6 composite indexes (`deletionRequests`, `favorites`, `notifications`, `cities`, `email_history` COLLECTION_GROUP, `groups` `[status, hidden, createdAt]`).

| Collection | Client SDK Read | Client SDK Write | Retention Rule (`retention-policy.ts`) |
| :--- | :--- | :--- | :--- |
| `webmaster` | Webmaster | Denied | Protected (`NEVER_AUTO_DELETE`) |
| `counters`, `accountUidRegistry`, `usernameRegistry`, `emailIndex`, `mobileIndex` | Webmaster | Denied | Protected / server-only |
| `legacyIdentityMap` | Self / Webmaster | Denied | Server-only |
| `users` | Self (`get`) / Webmaster (`list`) | Self (restricted) / Webmaster | Protected |
| `users/{uid}/email_history`, `emailChanges` | Self / Webmaster | Self (active) / Webmaster | Server-managed intent (see `SEC-P2-04`) |
| `groups` | Approved (`get`/`list`) / Owner / Webmaster | Active owner (`pending`) / Webmaster / counter `+1` | Protected |
| `groupOwnership` | Owner / Webmaster | Tightened locally (`SEC-P1-02`) | Protected |
| `favorites` | Owner / Webmaster | Active owner / Webmaster | — |
| `notifications` | Owner / Webmaster | Webmaster create; owner mark-read/delete | 30d read / 90d unread |
| `reports` | Webmaster | Webmaster (`create` via `/api/reports/submit`) | 180d (`enabled: false`) |
| `complaints`, `contacts` | Webmaster / verified matching email | Webmaster (`create` via API) | 180d (`enabled: false`) |
| `deletionRequests` | Owner / Webmaster | Active owner create/cancel; Webmaster | — |
| `emailChangeRequests` | Owner / Webmaster | Denied | Server-managed |
| `deletedAccounts` | Webmaster | Webmaster | Protected |
| `pendingRegistrations` | Owner / Webmaster | Denied | 4h cleanup cron |
| `audit_logs` | Webmaster | Append-only (tightened locally `SEC-P2-02`) | 180d |
| `auditLogs` (legacy), `auth_logs`, `mail_logs`, `search_logs`, `visitor_stats` | Webmaster | Denied (except `auth_logs` webmaster append) | `auth_event_logs` 30d, `mail_logs` 90d |
| `emailQuota`, `emailIdempotency`, `authThrottle`, `mediaState`, `submissionRateLimits`, `cms_pages`, `mail_state`, `groupLinks`, `blockedLinks`, `importBatches`, `groupImportMeta`, `seedMarkers`, `telemetry_raw` | Denied (default catch-all) | Denied (default catch-all) | `rateLimits` 2d, `telemetry_raw` 30d |
| `emailTemplates` | Webmaster | Webmaster | — |
| `settings/*` | Tightened locally (`SEC-P0-01`: `site`, `locations_meta` public; rest Webmaster) | Webmaster | Protected |
| `faqs` | Published + enabled / Webmaster | Webmaster | Protected |
| `help_articles` | Published + enabled + audience / Webmaster | Webmaster | Protected |
| `categories`, `platforms`, `contentTypes`, `languages`, `states`, `districts`, `cities`, `announcements` | Public | Webmaster | Protected (except `announcements`) |
| `cityRequests` | Webmaster | Denied create (via `/api/locations/request-city`) | 90d resolved |

---

## 7. Environment Variables (Code Read vs `.env.example`)

- **Matched (in both):** `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `VITE_CLOUDINARY_CLOUD_NAME`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_WEBHOOK_SECRET`, `MAILJET_API_KEY`, `MAILJET_API_SECRET`, `MAILJET_FROM_EMAIL`, `MAILJET_FROM_NAME`, `MAILJET_WEBHOOK_SECRET`, `MAIL_FROM`, `FIREBASE_SERVICE_ACCOUNT_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `APP_URL`, `SITE_URL`, `VITE_APP_URL`, `WEBMASTER_UID`, `BOOTSTRAP_ACCOUNT_UID`, `TURNSTILE_SITE_KEY`, `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `CRON_SECRET`, `ALLOW_DEV_VERIFICATION_LINK`.
- **In `.env.example` but NOT read in `src/` or `functions/` (stale/unused):** `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_CLOUDINARY_UPLOAD_PRESET`, `VITE_WEBMASTER_UID`, `ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK` (only typed in `_common.ts:32`).
- **Read in code but NOT in `.env.example`:** `CLEANUP_CRON_SECRET`, `CLEANUP_ENDPOINT_URL`, `GOOGLE_SITE_VERIFICATION`, `GOOGLE_APPLICATION_CREDENTIALS`, `K_SERVICE`. (Runtime-provided: `ASSETS`, `BASE_URL`, `NODE_ENV`.)

---

## 8. Dependencies & Advisories (`bun audit` — Read-Only)

- **`bun audit` result (LOCAL):** **65 vulnerabilities** (**4 critical, 28 high, 25 moderate, 8 low**).
  - Critical: `cross-spawn@7.0.6` (Windows cmd injection, transitive), `proxy-addr@2.0.7` (IP spoofing in unused `@workspace/api-server`), `vite@7.3.6` (dev-server RCE on exposed dev server), `websocket-driver@0.7.5` (transitive via `firebase`/`firebase-admin` RTDB).
  - High highlights: `zod@3.25.76` (memory exhaustion <4.6.6), `@grpc/grpc-js`, `fast-uri`, `re2js`, `source-map-js`, `js-yaml`, `markdown-it`, `body-parser`, `brace-expansion`.
  - **No dependency edits made** (strictly requires owner approval).
- **Unused deps in `artifacts/linkcloud/package.json` (0 hits in `src/`/`functions/`/`vite.config.ts`/`index.html`/`index.css` — 32 listed):** `@hookform/resolvers`, `@radix-ui/react-{accordion,aspect-ratio,avatar,checkbox,collapsible,context-menu,dialog,dropdown-menu,hover-card,label,menubar,navigation-menu,progress,radio-group,scroll-area,select,separator,slider,switch,tabs,toast,toggle,toggle-group,tooltip}`, `date-fns`, `embla-carousel-react`, `react-day-picker`, `react-resizable-panels`, `tw-animate-css`, `prettier` (note: `prettier` is a formatting CLI, not imported in code).
- **Note:** `firebase-admin` is in `artifacts/linkcloud/package.json` `dependencies` (used in `src/server/*`, NOT imported in client UI chunks).

---

## 9. Roles & Permission Map

| Area | Role | Permitted | Explicitly Blocked |
| :--- | :--- | :--- | :--- |
| Public Visitor | Unauthenticated | Browse approved non-hidden groups, CMS/FAQ/Help/Legal pages, `/contact`, `/complaint`, `/groups/submit` (only if `submissionMode === "public"` + Turnstile), read `settings/site` & `settings/locations_meta` | Private settings (`legal_owner_facts`, `bulkImport`), drafts, disabled FAQs/Help, `member`/`webmaster` help articles, `users`, `groupOwnership`, `audit_logs`, admin APIs |
| Signed-In Member | Verified user (`isActiveUser()`) | All visitor actions + `/dashboard/*`, submit/edit pending own groups, save favorites, read own notifications/complaints/contacts/deletionRequests, sync own phone/display name | Webmaster console & APIs (`401`/`403`), other users' docs, editing approved groups, approving/moderating, reading `audit_logs`/private settings |
| Webmaster | `webmaster/{uid}` or active `role: "webmaster"` | Full `/webmaster/*` console, moderation, bulk import/rollback, CMS/FAQ/Help/Owner Facts management, settings, user management, mail/Turnstile diagnostics, retention dry-run/run | Self-deletion, auto-publishing legal pages without owner review, inventing secrets |

---

## 10. Scripts & Test Suite Inventory (93 `.cjs` Scripts)

- **Utility/Guard Scripts (6):** `generate-sitemap.cjs`, `migrate-webmaster-config.cjs`, `render-email-previews.cjs`, `sync-headers.cjs`, `sync-rules.cjs`, `verify-gsc-files.cjs`, `verify-visitor-hit.cjs` (7 total — 86 test suites).
- **Baseline Run Results (all executed locally, 2026-12-25):**
  - **79 offline/mocked suites executed cleanly (`RC=0`)** — exact counts in `MASTER_INDEX.md` and final report.
  - **1 pre-existing stale suite (`RC=1`):** `test-gap-closure-sitemap-cms.cjs` (**27 passed, 16 failed** — stale assertions from prior CMS footer/label changes).
  - **1 flaky browser harness (`RC=124`/crash):** `test-scroll-and-dialogs-p3.cjs` (9/9 static passed, then Chromium closed at line 554).
  - **3 LIVE-gated suites (`BLOCKED` offline):** `test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-webmaster-panel-behavior.cjs` (require `ALLOW_LIVE_FIRESTORE_TESTS=1`).
