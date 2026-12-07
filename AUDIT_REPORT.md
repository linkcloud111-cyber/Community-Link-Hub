# LinkCloud — Read-Only Forensic Audit Report

**Audit Date:** 2026-12-04  
**Mode:** Strict Read-Only Forensic Codebase Audit (Zero source, config, rules, or database mutations)  
**Target Codebase:** `/app/applet/artifacts/linkcloud` (`https://community-link-hub.pages.dev/`)

---

## STEP 0 — Baseline & Verification Summary

- **Git Baseline Commit:** `a81e1bb6334b0e9b7bfa47a5652bd102af56f637` (`baseline-before-audit` on `master`)  
  *(Note: On workspace container resume `.git` was absent and re-initialized cleanly with `safe.directory /app/applet`; baseline files match `/audit/baseline/` byte-for-byte.)*
- **Backup Verification (`diff -u`):**
  - `diff -u audit/baseline/root.firestore.rules firestore.rules` → **0 differences** (25,165 bytes)
  - `diff -u audit/baseline/linkcloud.firestore.rules artifacts/linkcloud/firestore.rules` → **0 differences** (25,276 bytes)
- **`git status --short`:** Clean working tree across all tracked files. Only untracked audit artifacts exist (`audit/`, `.tmp-*-1796383243153.cjs` left by `test-gap-closure-sitemap-cms.cjs` when aborting on missing `dist/`, and `AUDIT_REPORT.md`).
- **Typecheck & Offline Test Execution:**
  - `npm --prefix artifacts/linkcloud run typecheck` → **PASS** (`exit 0`)
  - `test-core-features-regression.cjs` → **14 passed, 0 failed**
  - `test-email-change-regression.cjs` → **14 passed, 0 failed**
  - `test-group-validation-security.cjs` → **16 passed, 0 failed**
  - `test-integrations-behavior.cjs` → **15 passed, 0 failed**
  - `test-settings-behavior.cjs` → **25 passed, 0 failed**
  - `test-settings-seo-dedup.cjs` → **24 passed, 0 failed**
  - `test-telemetry-behavior.cjs` → **7 passed, 0 failed**
  - `test-gate1-cms.cjs` → **46 passed, 0 failed**
  - `test-all-panels-integration.cjs` → **31 passed, 1 failed** (Check #29: expected failure due to root `firestore.rules` vs `artifacts/linkcloud/firestore.rules` rules divergence)
  - `test-robots-blocker-fix.cjs` → **9 passed, 0 failed** (after `dist/` build present)
  - `test-cloudflare-routing-audit.cjs` → **10 passed, 0 failed**
  - `test-browser-seo.cjs` → **6 passed, 0 failed**
  - `test-acctmgmt-auth-handler.cjs` → **14 passed, 0 failed**
  - `test-gap-closure-sitemap-cms.cjs` → **42 passed, 0 failed**
  - Live-DB / Auth-mutating / Dev-server suites (`test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-webmaster-panel-behavior.cjs`, `test-phase1-remediation.cjs`, `test-registration-security.cjs`, `forensic-verification-suite.cjs`, `verify-visitor-hit.cjs`, `canary-live-test.cjs`) → **NOT RUN** under production/database freeze.

---

## Master Summary Table

| ID | Severity | Area | File:line | Evidence | Recommended fix | Regression risk |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **AUD-01** | **Critical** | Security & Session Enforcement | `src/contexts/AuthContext.tsx:179-183`, `src/App.tsx:168-234`, `firestore.rules:114-273` | `AuthContext` only `console.warn`s on `suspended`/`banned`/`deleted` profiles without calling `signOut()`. `ProtectedRoute` ignores `profile.status`. `firestore.rules` does not check `users/{uid}.status` on direct writes (`groups`, `favorites`, `reports`, `users` update). | Call `signOut()` + redirect in `AuthContext`/`ProtectedRoute` when `profile.status` is restricted; enforce `!status in ['suspended','banned','deleted']` in `firestore.rules` helper `isActiveUser()`. | Low — affects only restricted users. |
| **AUD-02** | **Critical** | Rules & Blueprint Drift | `firestore.rules:66-81,199`, `artifacts/linkcloud/firestore.rules:66-82,200`, `firebase-blueprint.json` | Root `firestore.rules` limits `name<=100`, `description<=500`, `rules<=1000`, `tags<=10`, and lacks `tagline`, while `artifacts/linkcloud/firestore.rules` allows `150/200/2000/2000/25`. Blueprints also diverge heavily on `SiteSettings` keys (`showEmail`, `groupMaxTags`, etc.). | Sync root `firestore.rules` & `firebase-blueprint.json` from `artifacts/linkcloud/` when explicitly authorized to unfreeze rules. | Medium — changes deployed DB limits. |
| **AUD-03** | **Critical** | Client Notification Spoofing | `firestore.rules:279` | `match /notifications/{notificationId}` permits any signed-in user to create docs (`incoming().userId == request.auth.uid`), enabling fake system/approval notifications. | Restrict `/notifications` `create` to `isWebmaster()` or server Admin SDK only. | Low — verify no client flow self-creates notifications directly. |
| **AUD-04** | **High** | Admin User Profile Edit Bypass | `src/pages/admin-users.tsx:426-441`, `firestore.rules:414-417` | `handleSaveUserEdit` writes directly via client `updateUserProfile` bypassing `formatFullName`, `validateIndianMobile`, and cannot update `mobileIndex/{phone}` (`allow write: if false`), breaking mobile-password login and duplicate checks. | Route admin user edits through a server `/api/admin/users/update` endpoint using Admin SDK to validate & sync `mobileIndex`. | Medium — touches login lookup index. |
| **AUD-05** | **High** | Hardcoded Privileged UIDs & Legacy IDs | `src/contexts/AuthContext.tsx:647`, `src/lib/auth.ts:501,625`, `src/server/auth-api.ts:453,599,635,641,647,1064,1178`, `functions/api/auth/provision-phone-user.ts:82,109,115,121`, `functions/api/groups/submit.ts:78` | Canonical UID `"OXGYTyWBcdYNcHkWyXPbOvVlV2h1"` and account ID `"linkcloud334520"` are hardcoded across 17 client/server/CF lines; `"webmaster@localhost.invalid"` fallback is used in audit actors. | Externalize canonical root UID to server env (`WEBMASTER_UID`) and rely strictly on `/webmaster/{uid}` & custom claims; avoid hardcoded personal UIDs in frontend bundle. | Medium — test webmaster auth across dev & CF. |
| **AUD-06** | **High** | Stale Location Caches | `src/contexts/LocationContext.tsx:36-184,255` | `states` uses live `onSnapshot` (`:203`), but `districts` and `cities` use one-shot reads cached in `sessionStorage` (`lc_session_districts_v1`, `lc_session_cities_v1`). Admin location edits stay stale for visitors until tab restart. | Bump or clear session cache keys via a Firestore timestamp/version or switch to `onSnapshot` / targeted invalidation. | Low — slightly higher Firestore reads if real-time. |
| **AUD-07** | **High** | Dead User Notification & Privacy Toggles | `src/components/dashboard/tabs/SettingsTab.tsx:52-54,108-110,385,404,434` | `emailAlerts`, `groupApprovalAlerts`, and `showPhonePublicly` are saved to `users/{uid}` in Firestore, but **zero** files in `src/` or `functions/` ever read them (no notification emails sent, phone never shown publicly). | Either wire Resend group-status emails + privacy logic or remove misleading toggles from `SettingsTab.tsx`. | Low — clarifies user expectations. |
| **AUD-08** | **High** | Anonymous Counter Tampering & Unauth Contact/Complaint Abuse | `firestore.rules:225-245,303-330` | Any unauthenticated client can increment `viewsCount`, `joinCount`, or `reportCount` by `+1` directly on approved `groups`; anonymous users can spam `/complaints` and `/contacts` without rate limiting. | Move `reportCount` increment strictly server-side (`/api/reports/submit` already writes reports) and add App Check / server-side rate-limited routes for contacts & complaints. | Medium — affects public form submission path. |
| **AUD-09** | **High** | Missing Admin Console Features & Broken Layout Route | `src/App.tsx:236-266,381`, `src/pages/admin-users.tsx`, `src/pages/admin-groups.tsx:605-658` | `/webmaster/my-groups` is omitted from `ADMIN_SHELL_PATHS`, rendering duplicate public `AppChrome` + `Footer` around the admin shell. `admin-users.tsx` has no Role promotion/demotion UI. `admin-groups.tsx` bulk actions omit `Unhide` and `Unfeature`. | Add `/webmaster/my-groups` to `ADMIN_SHELL_PATHS`; add `Unhide`/`Unfeature` bulk options; decide intentionally on explicit Webmaster role management. | Low — pure UI/routing fixes. |
| **AUD-10** | **High** | Dev Email Link Disclosure & Zero Transactional Email Coverage | `src/server/dev-email-change.ts:296`, `functions/api/email-change/_resend.ts:14-38` | Only email-change uses Resend. When `RESEND_API_KEY` is unset in dev server, `/api/email-change/*` returns `devVerificationLink` in HTTP JSON. Moderation, deletion, contact replies, and `emailAlerts` have zero email sending. | Gate `devVerificationLink` strictly on `NODE_ENV !== 'production'` + feature flag; build shared Resend mailer for moderation/deletion alerts respecting `emailAlerts`/`groupApprovalAlerts`. | Low — additive server logic. |
| **AUD-11** | **High** | Phone Formatting & `mobileIndex` Inconsistency | `src/components/dashboard/VerifyPhoneModal.tsx:202`, `src/components/dashboard/EditProfileModal.tsx:360`, `src/pages/contact.tsx:125`, `src/pages/complaint.tsx:95` | `VerifyPhoneModal` saves spaced `"+91 9876543210"`, `EditProfileModal` saves compact `"+919876543210"`, `contact`/`complaint` save bare `"9876543210"`. `EditProfileModal`/`VerifyPhoneModal` cannot update `mobileIndex`. | Normalize all profile phones to E.164 `"+91XXXXXXXXXX"` via a server endpoint that atomically updates `mobileIndex`. | Medium — check mobile login lookup normalization. |
| **AUD-12** | **Medium** | Contact Address Silent Hiding & Missing Field Toggles | `src/lib/contact-utils.ts:3-53,79-104`, `src/components/footer.tsx:53-62`, `src/pages/contact.tsx:70-80`, `src/pages/admin-settings.tsx:1323-1350` | `buildFormattedAddress` hides `"India"` alone if `[businessAddress, city, district, state, pinCode]` are empty or match `PLACEHOLDER_TEXT_VALUES` (e.g., `"Connaught Place"`, `"test"`), with no Webmaster warning. `officialWebsiteUrl` & `officeHours` lack individual visibility switches. | Show inline preview/warning in `admin-settings.tsx` when address fields fail placeholder checks or lack street/city/state; add visibility toggles for website URL & office hours. | Low — UI-only enhancement. |
| **AUD-13** | **Medium** | Submission CTA Leakage & Group Validation Gaps | `src/pages/about.tsx:14-17`, `src/pages/help.tsx:257`, `src/pages/faq.tsx:226`, `src/pages/admin-groups.tsx:420` | `about.tsx`, `help.tsx`, and `faq.tsx` link to `/submit` even when `groupSubmissionEnabled === false` (though `/submit` itself blocks non-webmasters at `:370`). `admin-groups.tsx:420` calls `validateInviteLink` without the custom `activePlatform?.invitePattern` 3rd argument. | Guard CTA links in `about`, `help`, `faq` with `groupSubmissionEnabled === true \|\| isWebmaster`; pass `invitePattern` in `admin-groups.tsx:420`. | Low. |
| **AUD-14** | **Medium** | Navbar Theme Control No-Op, Phone OTP Display & Mobile Nav Hiding | `src/components/navbar.tsx:35,110,158-165,432-439,487` | `useTheme()` is destructured unused; theme icon button only shows a toast even when `websiteTheme === "system"`; mobile menu `:487` displays `{user.email}` (blank for Phone OTP users); `:110` hides Navbar `< lg` on dashboard routes. | Allow local user toggle when `websiteTheme === "system"` or remove dead `useTheme()` import; display `user.email \|\| profile?.phone \|\| profile?.displayName`; review dashboard mobile chrome. | Low. |
| **AUD-15** | **Medium** | Dead Legacy Keys, Duplicate Code & Unused UI Modules | `src/lib/default-site-settings.ts:21,29,37,277`, `src/lib/seo-builder.ts:250`, `src/components/admin-nav.tsx`, `src/components/profile/ChangeEmailModal.tsx`, `src/services/emailChangeService.ts`, `src/components/ui/*` | `allowPublicSubmissions` is hardcoded `false`; `footerLogo` and `homepageBanner` are unused; `seo-builder.ts:250` reads legacy `enableGroupDirectory`; 43 files (incl. 40 of 56 unused shadcn UI primitives + `admin-nav.tsx`, `emailChangeService.ts`, `profile/ChangeEmailModal.tsx`) have 0 imports; `src/` contains 309 `console.*` calls. | Remove dead wrappers/unused UI components, drop legacy settings aliases after migration, and clean noisy `console.log` statements. | Low. |

---

## Section A — Settings Sync Map

All Webmaster settings live primarily in Firestore `settings/site` (written via `POST /api/admin/settings`, validated by `validateAdminSettingsPayload` in `src/lib/settings-validation.ts`, and consumed via `SiteSettingsContext` `onSnapshot` at `src/contexts/SiteSettingsContext.tsx:129-147` plus `localStorage` key `lc_cached_site_settings` & `"lc-site-settings-updated"` window event at `:152-174`). Dedicated collections handle **Announcements**, **CMS Pages**, **FAQs**, and **Help Articles**.

### A.1 `settings/site` Fields (Admin Sub-Tabs: `general`, `homepage`, `contactSocial`, `seo`, `system`, `filters`, `cloudinary`, plus Schema/Legacy Keys)

| Firestore Key | Sub-Tab (`admin-settings.tsx`) | Written Where | Read Where (Public / Admin) | Live (`onSnapshot`)? | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `siteName` | `general` (`:974`) | `POST /api/admin/settings` | `navbar.tsx:121,129`, `footer.tsx:46,69`, `page-meta.ts`, `seo-builder.ts`, `group-detail.tsx:102` | Yes (`onSnapshot`) | **WORKING** |
| `siteTagline` | `general` (`:988`) | `POST /api/admin/settings` | `home.tsx:229`, `page-meta.ts`, `seo-builder.ts` | Yes | **WORKING** |
| `siteDescription` | *No Admin UI* | `DEFAULT_SITE_SETTINGS` (`:21`) / `missingSettingsPatch` | `page-meta.ts:134` (fallback only when `metaDescription` empty) | Yes | **NOT CONSUMED (No UI)** |
| `headerTitle` | *No Admin UI* (default `"LinkCloud"`) | `DEFAULT_SITE_SETTINGS` (`:23`) | `navbar.tsx:121,129` (takes precedence over `siteName`) | Yes | **HARDCODED OVERRIDE** (`headerTitle` defaults to `"LinkCloud"`, masking `siteName` changes in Navbar unless updated in DB) |
| `siteLogo` / `logoUrl` | `general` (`:1002`) | `admin-settings.tsx:474,1004` → `/api/admin/settings` | `navbar.tsx:118`, `footer.tsx:95` | Yes | **DUPLICATE KEY (Synchronized)** |
| `favicon` / `faviconUrl` | `general` (`:1016`) | `admin-settings.tsx:475,1018` → `/api/admin/settings` | `page-meta.ts` (`useGlobalSEO` updates `<link rel="icon">`) | Yes | **DUPLICATE KEY (Synchronized)** |
| `websiteTheme` / `theme` | `general` (`:1030`) | `admin-settings.tsx:1032` → `/api/admin/settings` | `SiteSettingsContext` (`effectiveTheme`), `App.tsx:428-430`, `navbar.tsx:160,434` | Yes | **DUPLICATE KEY (Synchronized)** |
| `primaryColor` | *No Admin UI* | `DEFAULT_SITE_SETTINGS` (`:28`) | Nowhere in `src/` | N/A | **NOT CONSUMED** |
| `homepageBanner` | *No Admin UI* | `DEFAULT_SITE_SETTINGS` (`:29`) | Nowhere in `src/` | N/A | **NOT CONSUMED** |
| `heroTitle` | `general` (`:1054`) | `POST /api/admin/settings` | `home.tsx:233` | Yes | **WORKING** |
| `heroSubtitle` | `general` (`:1067`) | `POST /api/admin/settings` | `home.tsx:189` (`formatHeroSubtitleText`) | Yes | **WORKING** |
| `heroButtonText` | `general` (`:1082`) | `POST /api/admin/settings` | `home.tsx:333,346` | Yes | **WORKING** |
| `heroButtonLink` | `general` (`:1094`) | `POST /api/admin/settings` | `home.tsx:343` | Yes | **WORKING** |
| `searchPlaceholder` | *No Admin UI* | `DEFAULT_SITE_SETTINGS` (`:33`) | `groups.tsx:589`, `home.tsx:258` | Yes | **NOT CONSUMED (No UI)** |
| `footerLogo` | *No Admin UI* | `DEFAULT_SITE_SETTINGS` (`:37`) | Nowhere (`footer.tsx:95` uses `logoUrl \|\| siteLogo`) | N/A | **NOT CONSUMED** |
| `footerDescription` | `general` (`:1108`) | `POST /api/admin/settings` | `footer.tsx:66` | Yes | **WORKING** |
| `copyrightText` | `general` (`:1122`) | `POST /api/admin/settings` | `footer.tsx:69` | Yes | **WORKING** |
| `heroSectionEnabled` | `homepage` (`:1148`) | `POST /api/admin/settings` | `home.tsx:219` | Yes | **WORKING** |
| `featuredGroupsEnabled` | `homepage` (`:1159`) | `POST /api/admin/settings` | `home.tsx` | Yes | **WORKING** |
| `latestGroupsEnabled` | `homepage` (`:1170`) | `POST /api/admin/settings` | `home.tsx:533` | Yes | **WORKING** |
| `popularGroupsEnabled` | `homepage` (`:1181`) | `POST /api/admin/settings` | `home.tsx` | Yes | **WORKING** |
| `popularCategoriesEnabled` | `homepage` (`:1192`) | `POST /api/admin/settings` | `home.tsx` | Yes | **WORKING** |
| `popularPlatformsEnabled` | `homepage` (`:1204`) | `POST /api/admin/settings` | `home.tsx` | Yes | **WORKING** |
| `statisticsSectionEnabled` | `homepage` (`:1215`) | `POST /api/admin/settings` | `home.tsx:566` | Yes | **WORKING** |
| `faqSectionEnabled` | `homepage` (`:1227`) | `POST /api/admin/settings` | `home.tsx:609` | Yes | **WORKING** |
| `footerEnabled` | `homepage` (`:1238`) | `POST /api/admin/settings` | `footer.tsx:42` | Yes | **WORKING** |
| `officialContactEmail` | `contactSocial` (`:1264`) | `POST /api/admin/settings` | `footer.tsx:47,58`, `contact.tsx:63,75,94` | Yes | **WORKING** |
| `supportEmail` / `contactEmail` | `contactSocial` (`:1278`) | `POST /api/admin/settings` | `footer.tsx:48,59`, `contact.tsx:64,76,93`, `complaint.tsx:112` | Yes | **DUPLICATE KEY (Synchronized in `normalizeSiteSettings:170-185`)** |
| `supportMobile` | `contactSocial` (`:1295`) | `POST /api/admin/settings` | `footer.tsx:49,60`, `contact.tsx:65,77` | Yes | **WORKING** (filtered via `cleanContactValue`) |
| `whatsappContactNumber` | `contactSocial` (`:1308`) | `POST /api/admin/settings` | `footer.tsx:50,61`, `contact.tsx:66,78` | Yes | **WORKING** (filtered via `cleanContactValue`) |
| `officialWebsiteUrl` | `contactSocial` (`:1324`) | `POST /api/admin/settings` | `footer.tsx:52`, `contact.tsx:67` | Yes | **WORKING** (no per-field toggle) |
| `officeHours` | `contactSocial` (`:1337`) | `POST /api/admin/settings` | `contact.tsx:68` | Yes | **WORKING** (no per-field toggle; not shown in Footer) |
| `businessAddress`, `city`, `district`, `state`, `pinCode`, `country` | `contactSocial` (`:1352-1436`) | `POST /api/admin/settings` | `buildFormattedAddress()` → `footer.tsx:53`, `contact.tsx:70` | Yes | **WORKING (Strict Placeholder/Empty Gating — see Sec. B)** |
| `whatsappUrl`, `telegramUrl`, `youtubeUrl`, `instagramUrl`, `facebookUrl`, `linkedinUrl`, `twitterUrl`, `redditUrl`, `githubUrl` | `contactSocial` (`:1447-1509`) | `POST /api/admin/settings` | `footer.tsx:73-82`, `contact.tsx` (via `cleanPublicUrl`) | Yes | **WORKING** |
| `showCompleteContactSection` | `contactSocial` (`:1522`) | `POST /api/admin/settings` | `footer.tsx:56`, `contact.tsx:73` | Yes | **WORKING** |
| `showContactOnContactPage` | `contactSocial` (`:1534`) | `POST /api/admin/settings` | `contact.tsx:74` | Yes | **WORKING** |
| `showContactInFooter` | `contactSocial` (`:1546`) | `POST /api/admin/settings` | `footer.tsx:57` | Yes | **WORKING** |
| `showContactEmail` | `contactSocial` (`:1557`) | `POST /api/admin/settings` | `footer.tsx:58`, `contact.tsx:75` | Yes | **WORKING** |
| `showSupportEmail` | `contactSocial` (`:1568`) | `POST /api/admin/settings` | `footer.tsx:59`, `contact.tsx:76`, `complaint.tsx:113` | Yes | **WORKING** |
| `showPhoneNumber` | `contactSocial` (`:1579`) | `POST /api/admin/settings` | `footer.tsx:60`, `contact.tsx:77` | Yes | **WORKING** |
| `showWhatsAppContact` | `contactSocial` (`:1590`) | `POST /api/admin/settings` | `footer.tsx:61`, `contact.tsx:78` | Yes | **WORKING** |
| `showAddress` | `contactSocial` (`:1601`) | `POST /api/admin/settings` | `footer.tsx:62`, `contact.tsx:79` | Yes | **WORKING** |
| `metaTitle`, `metaDescription`, `metaKeywords` | `seo` (`:1662-1703`) | `POST /api/admin/settings` | `page-meta.ts` (`useGlobalSEO` / `usePageSEO`) | Yes | **WORKING** |
| `canonicalUrl` | `seo` (`:1705`) | `POST /api/admin/settings` | `seo-builder.ts:217`, `page-meta.ts`, `group-detail.tsx:64`, `functions/sitemap.xml.ts` | Yes (runtime + 60s CF edge cache) | **WORKING** |
| `googleSiteVerification` | `seo` (`:1745`) | `POST /api/admin/settings` | `page-meta.ts` (`meta[name="google-site-verification"]`) | Yes | **WORKING** |
| `ogTitle`, `ogDescription`, `ogImage`, `twitterCardTitle`, `twitterCardDescription`, `twitterCardImage` | `seo` (`:1761-1850`) | `POST /api/admin/settings` | `page-meta.ts` | Yes | **WORKING** |
| `allowIndexing` | `seo` (`:1878`) | `POST /api/admin/settings` | `page-meta.ts` (`noindex`), `seo-builder.ts:232` (`robots`/`sitemap`) | Yes | **WORKING** |
| `structuredDataJson` | `seo` (`:1890`) | `POST /api/admin/settings` | `page-meta.ts` (`WebSite` JSON-LD) | Yes | **WORKING** |
| `userRegistrationEnabled` | `system` (`:1918`) | `POST /api/admin/settings` | `register.tsx`, `footer.tsx:241`, `firestore.rules:116`, `/api/auth/check-registration` | Yes | **WORKING** |
| `googleLoginEnabled`, `emailLoginEnabled`, `mobileOtpLoginEnabled` | `system` (`:1929-1961`) | `POST /api/admin/settings` | `login.tsx`, `register.tsx` | Yes | **WORKING** |
| `groupSubmissionEnabled` | `system` (`:1962`) | `POST /api/admin/settings` | `navbar.tsx:67`, `footer.tsx:227`, `submit.tsx:370`, `dashboard-submit.tsx:411`, `firestore.ts:545`, `firestore.rules:46`, `/api/groups/submit:96` | Yes | **WORKING** |
| `allowPublicSubmissions` | *No Admin UI* | `normalizeSiteSettings:277` forces `false` | Type/schema & `default-site-settings.ts:123` only | N/A | **HARDCODED OVERRIDE / LEGACY DEAD KEY** |
| `favoritesEnabled` | `system` (`:1986`) | `POST /api/admin/settings` | `group-card.tsx`, `group-detail.tsx:186`, `navbar.tsx:315`, `firestore.rules:271` | Yes | **WORKING** |
| `reportSystemEnabled` | `system` (`:1997`) | `POST /api/admin/settings` | `group-detail.tsx`, `report-modal.tsx`, `firestore.rules:286`, `/api/reports/submit` | Yes | **WORKING** |
| `complaintSystemEnabled` | `system` (`:2008`) | `POST /api/admin/settings` | `complaint.tsx:32,71,111`, `footer.tsx:294`, `seo-builder.ts:254`, `firestore.rules:306` | Yes | **WORKING** |
| `contactFormEnabled` | `system` (`:2019`) | `POST /api/admin/settings` | `contact.tsx:36,101,267`, `navbar.tsx:85`, `footer.tsx:287`, `seo-builder.ts:252`, `firestore.rules:321` | Yes | **WORKING** |
| `announcementsEnabled` | `system` (`:2030`) | `POST /api/admin/settings` | `announcement-banner.tsx:237` | Yes | **WORKING** |
| `searchEnabled` | `system` (`:2042`) | `POST /api/admin/settings` | `home.tsx`, `groups.tsx:185,579` | Yes | **WORKING** |
| `publicDirectoryEnabled` | `system` (`:2053`) | `POST /api/admin/settings` | `home.tsx`, `groups.tsx:245,298,481`, `group-detail.tsx:135`, `seo-builder.ts:250` | Yes | **WORKING** |
| `enableGroupDirectory` / `enableContactPage` / `enableComplaintPage` | *No Admin UI* | None | `seo-builder.ts:250,252,254` (legacy fallback `!== false`) | N/A | **DUPLICATE LEGACY KEYS** |
| `profileEditingEnabled` | `system` (`:2065`) | `POST /api/admin/settings` | `ProfileTab.tsx`, `EditProfileModal.tsx`, `dashboard.tsx` | Yes | **WORKING** |
| `autoApproveGroups` / `requireApproval` | `system` (`:2077`) | `admin-settings.tsx:2081-2088` → `/api/admin/settings` | `submit.tsx:262,278`, `dashboard-submit.tsx`, `/api/groups/submit:136` | Yes | **DUPLICATE KEY (Synchronized)** (`firestore.rules:199` still forces `'pending'` on direct client `groups` create) |
| `requireGroupLogo` | `system` (`:2092`) | `POST /api/admin/settings` | `submit.tsx:179`, `dashboard-submit.tsx`, `firestore.ts:571`, `group-validation.ts` | Yes | **WORKING** |
| `maintenanceMode`, `maintenanceMessage` | `system` (`:2103-2142`) | `POST /api/admin/settings` | `home.tsx:206`, `App.tsx`, `seo-builder.ts:232` | Yes | **WORKING** |
| `groupNameMaxLength`, `groupTaglineMaxLength`, `groupDescriptionMaxLength`, `groupRulesMaxLength`, `maxTagsPerGroup` | `system` (`:2157-2234`) | `POST /api/admin/settings` | `submit.tsx`, `dashboard-submit.tsx`, `dashboard-edit.tsx`, `admin-groups.tsx`, `firestore.ts:549`, `/api/groups/submit:101` | Yes | **WORKING** (Note root `firestore.rules:66-81` is narrower: `100/none/500/1000/10`) |
| `filterSettings.*` (11 booleans) | `filters` (`:2249-2459`) | `POST /api/admin/settings` | `home.tsx`, `groups.tsx:132`, `footer.tsx:355` | Yes | **WORKING** |
| `cloudinaryCloudName`, `cloudinaryUploadPreset`, `cloudinarySettings.{enabled,cloudName,uploadPreset,apiKey,assetFolder,maxFileSizeMb,allowedFormats}` | `cloudinary` (`:2473-2630`) | `POST /api/admin/settings` | `submit.tsx:142-144`, `dashboard-submit.tsx`, `EditProfileModal.tsx` → `uploadToCloudinary` | Yes | **DUPLICATE KEY (Synchronized)** |

### A.2 Non-`settings/site` Managed Modules & User-Level Preferences

| Entity / Key | Managed Where | Written Where | Read Where | Live (`onSnapshot`)? | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Announcements (`/announcements/{id}`) | `announcements` (`:2642`) | `/api/admin/announcements` | `announcement-banner.tsx` (`/api/announcements` + fallback `getActiveAnnouncements()`) | **No** (fetches on mount / listener event) | **WORKING** (stale up to reload in other open tabs unless event fired) |
| CMS Pages (`/cms_pages/{slug}`: `about`, `help`, `faq`, `privacy`, `terms`, `dmca`, `disclaimer`) | `aboutHelp` (`:3197`), `legal` (`:3516`) | `/api/admin/cms/{draft,publish,unpublish,restore,seed}` | `navbar.tsx:38`, `footer.tsx`, `about.tsx`, `help.tsx`, `faq.tsx`, legal pages, `sitemap.xml` | **No** (`cms-client.ts` cache + API fetch) | **WORKING** (`invalidateCmsPublicCache` clears same-tab cache) |
| Help Articles (`/help_articles/{id}`) | `aboutHelp` (`:3226`) | `/api/admin/help-articles` | `help.tsx` (`/api/help-articles` / Firestore) | **No** | **WORKING** |
| FAQs (`/faqs/{id}`) | `faq` (`:3368`) | `/api/admin/faqs` | `home.tsx`, `faq.tsx` | **No** | **WORKING** |
| User prefs (`users/{uid}.emailAlerts`, `.groupApprovalAlerts`, `.showPhonePublicly`) | User Dashboard `SettingsTab.tsx:385,404,434` | `updateUserProfile` (`SettingsTab.tsx:108-110`) | Read **only** inside `SettingsTab.tsx:71-73`; **never consumed** anywhere else | Yes (user profile `onSnapshot`) | **NOT CONSUMED** |

---

## Section B — Contact & Social Address Root-Cause Trace

When an administrator saves an office/business address in **Settings & SEO → Contact & Social** (`admin-settings.tsx:1352-1437`), why can it still fail to appear in the public **Footer** (`footer.tsx:53-62`) and **Contact** page (`contact.tsx:70-80`)?

1. **Exact Read/Render Pipeline:**
   - Save path: `admin-settings.tsx:1352-1437` collects `businessAddress`, `city`, `district`, `state`, `pinCode`, `country`, plus 8 boolean visibility switches (`admin-settings.tsx:1522-1612`), and sends them to `POST /api/admin/settings` (`validateAdminSettingsPayload` at `settings-validation.ts:380-430`).
   - Normalize path: `normalizeSiteSettings()` (`default-site-settings.ts:254-269`) trims each string and defaults `country` to `"India"` when `input.country` is not a string (`:259`), and keeps all 8 visibility flags `!== false` (`:262-269`).
   - Display gate in **Footer** (`footer.tsx:53-62`):
     - `formattedAddress = buildFormattedAddress(settings)`
     - `showFooterContacts = settings?.showCompleteContactSection !== false && settings?.showContactInFooter !== false`
     - `canShowAddress = showFooterContacts && settings?.showAddress !== false && Boolean(formattedAddress)`
   - Display gate in **Contact Page** (`contact.tsx:70-80`):
     - `formattedAddress = buildFormattedAddress(settings)`
     - `showContactSection = settings?.showCompleteContactSection !== false && settings?.showContactOnContactPage !== false`
     - `canShowAddress = showContactSection && settings?.showAddress !== false && Boolean(formattedAddress)`
2. **Primary Root Causes of Missing Address:**
   - **Country-only / Incomplete-field suppression (`contact-utils.ts:79-104`):** `buildFormattedAddress()` ONLY inspects `[businessAddress, city, district, state, pinCode]`. If an admin clears those 5 fields or only leaves `"India"` in `country`, `specificParts.length === 0`, so `buildFormattedAddress` **intentionally returns `""`** (line `94-96`) so a standalone `"India"` badge is not shown.
   - **Aggressive `PLACEHOLDER_TEXT_VALUES` substring filter (`contact-utils.ts:3-53`):** Each part is passed through `cleanContactValue()` → `isPlaceholderContactValue()`. Any value matching or containing `"connaught place"`, `"yourdomain.com"`, `"example.com"`, `"placeholder"`, `"n/a"`, `"na"`, `"none"`, `"tbd"`, `"coming soon"`, `"sample"`, `"test"`, `"null"`, or `"undefined"` returns `""`. **Note:** If a real address contains `"test"` as a full value or `"connaught place"` (a real Delhi address), it is silently stripped in public UI with **zero validation error or warning in `admin-settings.tsx`** when saving!
   - **AND-chained Master + Surface + Field Switches:** If ANY of `showCompleteContactSection`, `showAddress`, or `showContactInFooter` / `showContactOnContactPage` was toggled `false` in `settings/site`, the address stays hidden even when populated.
   - **No Cache Bug for Address Strings:** `handleSaveSettings()` calls `clearSiteSettingsCache()` (`admin-settings.tsx:516`) and `SiteSettingsContext` uses `onSnapshot` (`SiteSettingsContext.tsx:129`), so saved values propagate live once non-placeholder & unmasked by switches. (`officialWebsiteUrl` and `officeHours` in `contactSocial` also lack per-field switches—only gated by `officialWebsiteUrl`/`officeHours` being non-empty & non-placeholder plus section visibility.)

---

## Section C — Switch & Button Inventory (All 9 Admin Console Pages)

### C.1 Overview (`admin-overview.tsx`)
| Label | File:line | Handler | Writes What | Public Effect | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `Live Firestore Sync` (badge) | `admin-overview.tsx:93-96` | None (static span, `pointer-events-none`) | Nothing | None | **OK (Informational indicator)** |
| `Refresh Data` | `admin-overview.tsx:100` | `() => loadStats(true)` | Reads Firestore/API stats | None (admin display) | **REAL** |
| `Retry` (error banner & KPI cards) | `admin-overview.tsx:116,136..290` | `handleRetry` → `loadStats(true)` | Reads stats | None | **REAL** |
| Queue cards (`Pending Group Approvals`, `Pending Abuse Reports`, `Unread Contact Messages`) | `admin-overview.tsx:297,315,333` | Wouter `<Link>` | Navigates to respective admin tab | None | **REAL** |

### C.2 Groups Moderation (`admin-groups.tsx`)
| Label | File:line | Handler | Writes What | Public Effect | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `Export CSV` | `admin-groups.tsx:548` | `handleExportCSV` | Downloads CSV locally | None | **REAL** |
| `Select All` / row checkboxes | `admin-groups.tsx:590,678` | `toggleSelectAll` / `toggleSelect` | Local selection state | None | **REAL** |
| Bulk `Approve`, `Reject`, `Hide`, `Feature`, `Delete`, `Clear` | `admin-groups.tsx:614-653,1486` | `openBulkModal` → `executeBulkAction` | Updates `groups/{id}` (`status`, `hidden`, `featured`, or deletes doc) | Publishes/unpublishes/highlights groups on Home & Directory | **REAL** *(Gap: no Bulk `Unhide` or `Unfeature` buttons)* |
| Row `Inspect Submitter` | `admin-groups.tsx:728,878` | `handleInspectSubmitter` | Reads `users/{uid}` + `groups` | None | **REAL** |
| Row `View`, `Edit`, `Request Changes` | `admin-groups.tsx:747,755,788` | `setViewGroup`, `setEditGroup`, `handleRequestChanges` | `handleRequestChanges` writes `groups/{id}` (`status:'rejected'`, `allowResubmit:true`); `handleSaveGroupEdit` updates `groups/{id}` | Updates live group card/detail | **REAL** *(Bug at `:420`: `validateInviteLink` omits custom `invitePattern`)* |
| Row `Approve`, `Reject`, `Feature`, `Pin`, `Hide`, `Delete` | `admin-groups.tsx:768-825` | `handleApprove`, `handleReject`, `handleToggleFeature`, `handleTogglePin`, `handleToggleHide`, `handleDelete` | Mutates `groups/{id}` + audit log | Changes visibility/badges/order on public Home & Directory | **REAL** |
| Modal `Toggle Link Status` | `admin-groups.tsx:916` | `handleToggleLinkStatus` | Updates `groups/{id}.linkStatus` (`active`/`inactive`) | Disables/enables Join button publicly | **REAL** |

### C.3 Users (`admin-users.tsx`)
| Label | File:line | Handler | Writes What | Public Effect | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `Refresh Data` | `admin-users.tsx:632` | `loadData` | Reloads `users` & `deletionRequests` | None | **REAL** |
| `Export CSV` | `admin-users.tsx:639` | `handleExportCSV` | Downloads CSV of filtered users | None | **REAL** |
| `Reset Filters` / `Clear Filters` | `admin-users.tsx:760,782` | `resetFilters` | Local state | None | **REAL** |
| `Verify` (row) | `admin-users.tsx:892` | `handleVerifyUserFully` | Sets `users/{uid}.emailVerified=true`, `phoneVerified=true` | Bypasses verification gate for user | **REAL** (Firestore only; Firebase Auth `emailVerified` untouched) |
| `Suspend` / `Unsuspend` / `Ban` / `Unban` | `admin-users.tsx:907,920,933,946,1707,1767` | `handleSetUserStatus` → `POST /api/admin/users/status` | Updates Firestore `users/{uid}.status` + Firebase Auth `disabled` + revokes tokens | Disables user login & API calls | **REAL** *(Gap: live client session before expiry not signed out in `AuthContext`)* |
| `View` (Inspector) + `Toggle Email/Phone Verify` | `admin-users.tsx:959,1106,1123` | `handleInspectUser`, `handleToggleEmailVerify`, `handleTogglePhoneVerify` | Toggles `emailVerified` / `phoneVerified` in `users/{uid}` | Lets user past ProtectedRoute | **REAL** |
| `Edit` (`Save Changes`) | `admin-users.tsx:969,1354` | `handleSaveUserEdit` | Client `updateUserProfile` (`displayName`, `phone`, `dob`, `address`, `state`, `district`, `city`, `bio`) | Updates user profile | **REAL (Partial — bypasses name/phone formatting & cannot update `mobileIndex`)** |
| `Delete` (`Confirm Permanent Deletion`) | `admin-users.tsx:981,1589` | `executeDeleteUserPermanently` → `deleteUserAccountAdmin` | Purges `users/{uid}`, favorites, notifications, deletions, Firebase Auth user | Permanently removes account | **REAL** |
| `Approve Deletion` / `Reject Request` | `admin-users.tsx:1041,1050,1649,1828` | `executeApproveDeletion` / `executeRejectDeletion` | Deletes user/Auth or sets `deletionRequests/{id}.status='rejected'` + 7-day cooldown | Purges user or unlocks dashboard w/ notification | **REAL** |

### C.4 Taxonomy & Categories (`admin-categories.tsx`)
| Label | File:line | Handler | Writes What | Public Effect | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `Seed Defaults` | `admin-categories.tsx:859` | `handleSeedDefaults` | Seeds `categories`, `platforms`, `contentTypes`, `languages` | Populates public filters & submit dropdowns | **REAL** |
| Form `Save`/`Reset` + `Auto Resolve` + `Show Advanced` | `admin-categories.tsx:942-1649` | `handleTriggerAutoResolve`, form submits | Creates/updates taxonomy doc + icon resolution | Updates badges/icons across Home, Directory, Group cards | **REAL** |
| Row `Toggle Status`, `Edit`, `Delete/Reassign` | `admin-categories.tsx:1822-2273` | `toggle*Status`, `startEdit*`, `handleConfirmDeleteOrReassign` | Toggles `active`, edits, or deletes/reassigns groups | Shows/hides taxonomy options & filters publicly | **REAL** |

### C.5 Locations (`admin-locations.tsx`)
| Label | File:line | Handler | Writes What | Public Effect | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `Sync Defaults` | `admin-locations.tsx:392` | `handleSyncDefaults` | Seeds states/districts/cities in Firestore | Populates India location filters | **REAL** |
| `Add` / `Edit` / `Toggle` / `Delete` State, District, City | `admin-locations.tsx:400-937` | `handleAdd*`, `handleSaveEdit*`, `handleToggle*`, `handleConfirmDelete` | Updates `states`, `districts`, `cities` collections | **States live (`onSnapshot`); Districts/Cities STALE** in visitor tabs (`sessionStorage` cache) | **REAL (Stale cache for District/City)** |

### C.6 Reports & Link Health (`admin-reports.tsx`)
| Label | File:line | Handler | Writes What | Public Effect | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `Export CSV` | `admin-reports.tsx:193` | `handleExportReportsCSV` | Local CSV export | None | **REAL** |
| Report `Mark Reviewed` / `Dismiss` / `Delete` | `admin-reports.tsx:300,310,320` | `handleStatus`, `handleDelete` | Updates/deletes `reports/{id}` | None publicly | **REAL** |
| Broken Link `Toggle Link Health` / `Hide Group` | `admin-reports.tsx:376,385` | `handleToggleLinkHealth`, `handleToggleHideGroup` | Updates `groups/{id}.linkStatus` / `.hidden` | Blocks join button or hides group from public directory | **REAL** |

### C.7 Contacts & Complaints (`admin-contacts.tsx`)
| Label | File:line | Handler | Writes What | Public Effect | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `Refresh Data` | `admin-contacts.tsx:148` | `loadData` | Reloads `contacts` & `complaints` | None | **REAL** |
| Contact `Mark Read` / `Mark Replied` / `Delete` | `admin-contacts.tsx:252,263,280` | `handleStatusMsg`, `handleDeleteMsg` | Updates `contacts/{id}.status` or deletes doc | None (NO email sent on "Mark Replied" — status label only) | **REAL (DB only; no email reply)** |
| Complaint `Delete` (+ status controls) | `admin-contacts.tsx:395` | `handleDeleteComp` | Deletes/updates `complaints/{id}` | None | **REAL** |

### C.8 Notifications (`admin-notifications.tsx`)
| Label | File:line | Handler | Writes What | Public Effect | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `Refresh Data`, `Broadcast / Create` form, `Delete` | `admin-notifications.tsx:120,263` | `loadData`, send notification handler, `handleDeleteNotification` | Writes/deletes `/notifications/{id}` | Appears in User Dashboard Notifications & unread badge (`notifications` snapshot) | **REAL** |

### C.9 Settings & SEO (`admin-settings.tsx` — 14 sub-tabs)
| Label / Group | File:line | Handler | Writes What | Public Effect | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `Save Global Settings` (top/bottom on 7 settings sub-tabs) | `admin-settings.tsx:464,945` | `handleSaveSettings` → `POST /api/admin/settings` | Writes validated `settings/site` + clears cache | Updates public site immediately via `onSnapshot` | **REAL** |
| `homepage` 9 `ToggleCard`s | `admin-settings.tsx:1148-1248` | `setSettings(...)` (saved on form submit) | Updates `heroSectionEnabled`..`footerEnabled` | Toggles Home sections & Footer | **REAL** |
| `contactSocial` 8 visibility `ToggleCard`s | `admin-settings.tsx:1522-1612` | `setSettings(...)` (saved on submit) | `showCompleteContactSection`..`showAddress` | Toggles Footer & Contact page contact blocks | **REAL** |
| `seo` `Use official origin` + `Allow Search Engine Indexing` | `admin-settings.tsx:1729,1878` | `setSettings(...)` | Sets `canonicalUrl` / `allowIndexing` | Updates canonical meta, robots meta, sitemap | **REAL** |
| `system` 16 `ToggleCard`s (`userRegistrationEnabled`..`maintenanceMode`) | `admin-settings.tsx:1918-2114` | `setSettings(...)` | Updates feature flags & limits in `settings/site` | Enforces registration, login methods, submissions, maintenance, limits | **REAL** (`autoApproveGroups` overridden by client rules if direct SDK used) |
| `filters` 11 `ToggleCard`s | `admin-settings.tsx:2249-2459` | `setSettings(...)` | `filterSettings.*` | Shows/hides Home/Directory filters | **REAL** |
| `cloudinary` `Enable Cloudinary Media Uploads` | `admin-settings.tsx:2473-2525` | `setSettings(...)` | `cloudinarySettings.enabled` | Routes uploads via Cloudinary vs Firebase Storage | **REAL** |
| `announcements` (`New Announcement`, `Enable/Disable`, `Edit`, `Delete`) | `admin-settings.tsx:2649-2780` | `/api/admin/announcements` handlers | Mutates `/announcements/{id}` | Shows/hides top `AnnouncementBanner` on reload | **REAL** |
| `security` (`Copy UID`, `Update Webmaster Password`, `Dispatch Password Reset Link`) | `admin-settings.tsx:2860,3101,3145` | `clipboard`, `handleChangeWebmasterPassword`, `handleSendWebmasterPasswordReset` | Firebase Auth password update / email reset (`/acctmgmt`) | Updates Webmaster credentials | **REAL** |
| `aboutHelp` / `legal` (`CmsPagesManager`: Refresh, Seed Preview/Execute, Edit Page, Save Draft, Publish, Unpublish, Restore) | `admin-settings.tsx:3197,3516`, `CmsPagesManager.tsx:150-314`, `CmsPageEditorModal.tsx:363-1190` | `/api/admin/cms/*` | Mutates `/cms_pages/{slug}` + versions | Updates Navbar, Footer, About/Help/FAQ/Legal pages & Sitemap | **REAL** |
| `aboutHelp` Help Articles (`Add`, `Up/Down`, `Enable`, `Edit`, `Delete`) | `admin-settings.tsx:3232-3357` | `/api/admin/help-articles` | Mutates `/help_articles/{id}` | Updates `/help` guide list | **REAL** |
| `faq` (`Add FAQ Item`, `Up/Down`, `Enable`, `Edit`, `Delete`, `Preview`) | `admin-settings.tsx:3382-3504,3799` | `/api/admin/faqs` | Mutates `/faqs/{id}` | Updates Home FAQ & `/faq` page | **REAL** |
| `analytics` (`Retry`) | `admin-settings.tsx:3554,3575` | `loadSearchAnalytics` | Reads `/search_analytics` | None | **REAL** |

---

## Section D — Public Group Submission Gating

- **Toggle Inventory:**
  - **Active Authoritative Switch:** `settings.groupSubmissionEnabled` (default `false` in `default-site-settings.ts:124`, toggled in `admin-settings.tsx:1962-1973`).
  - **Legacy Dead Switch:** `settings.allowPublicSubmissions` — hardcoded `false` in `normalizeSiteSettings` (`default-site-settings.ts:277`) and never settable in Admin UI. Guest/unauthenticated submission is permanently disabled across both UI (`submit.tsx:341-367`, `dashboard-submit.tsx`) and API/rules.
- **Every Reachable UI & Backend Entry Point:**
  1. **Navbar Top Links & Submit Button (`navbar.tsx:66-68,83,179`):** Gated by `isWebmaster || settings?.groupSubmissionEnabled === true`.
  2. **Navbar Dropdown & Mobile Menu (`navbar.tsx:304,356,554,606`):** Non-webmaster users gated by `groupSubmissionEnabled === true || isWebmaster`; Webmaster sees `/submit` unconditionally (`:304,:554`).
  3. **Footer Quick Link (`footer.tsx:227`):** Gated by `groupSubmissionEnabled === true || isWebmaster`.
  4. **Dashboard Sidebar, Quick Actions, RecentGroups, MyGroupsTab (`DashboardSidebar.tsx:218`, `QuickActionsAndAlerts.tsx:37`, `RecentGroups.tsx:16`, `MyGroupsTab.tsx:39`):** Gated by `groupSubmissionEnabled === true || isWebmaster`.
  5. **Info Pages (`about.tsx:14-17`, `help.tsx:257`, `faq.tsx:226`) — UNGATED CTA LEAK:** Render a `"Submit Your Community"` / `/submit` link unconditionally even when `groupSubmissionEnabled === false`.
  6. **Routes `/submit` (`submit.tsx:370`) & `/dashboard/submit` (`dashboard-submit.tsx:411`):** Fail closed for non-webmasters when `groupSubmissionEnabled !== true`, displaying `"Submissions Temporarily Paused"`.
  7. **Client Service `createGroup` (`firestore.ts:545`) & Server Endpoint `POST /api/groups/submit` (`functions/api/groups/submit.ts:95-99`, `src/server/groups-reports-api.ts:166-171`):** Enforce `groupSubmissionEnabled === true || isWebmaster` **AND** block `suspended`/`banned`/`deleted` users.
  8. **Firestore Rules (`firestore.rules:44-47,194-208`):** Require `isWebmaster() || (isSignedIn() && submissionsGloballyEnabled())`, **BUT** lack suspended/banned user status checks.

---

## Section E — Users Tab Operations (`admin-users.tsx`)

| Operation | Handler (`admin-users.tsx`) | Transport | Auth + Firestore Effect | Gaps Found |
| :--- | :--- | :--- | :--- | :--- |
| **Suspend / Unsuspend / Ban / Unban** | `handleSetUserStatus` (`:160-223`) | `POST /api/admin/users/status` (`functions/api/admin/users/status.ts` / `admin-api.ts`) | Updates `users/{uid}.status` + sets Firebase Auth `disabled` + calls `revokeRefreshTokens(uid)`. Blocks self. | **Gap:** Existing logged-in browser tabs are NOT actively signed out when `AuthContext` receives `status: suspended/banned` (`AuthContext.tsx:179`), remaining inside dashboard UI until ID token expires or server rejects writes. |
| **Edit Profile** | `handleSaveUserEdit` (`:426-490`) | **Direct Client Firestore** (`updateUserProfile`) | Overwrites `displayName`, `phone`, `dob`, `address`, `state`, `district`, `city`, `bio`. | **Gap (AUD-04):** Bypasses `formatFullName` & `validateIndianMobile`; cannot update `mobileIndex/{phone}` (`allow write: if false`); never checks `phoneVerified`. |
| **Verify / Toggle Email & Phone** | `handleVerifyUserFully` (`:225`), `handleToggleEmailVerify` (`:256`), `handleTogglePhoneVerify` (`:284`) | Direct Client Firestore (`toggleUserEmailVerified` / `PhoneVerified`) | Toggles `emailVerified` & `phoneVerified` booleans in `users/{uid}`. | Only mutates Firestore flags, NOT Firebase Auth `emailVerified` or `phoneNumber` claims; leaves `pendingRegistrations` untouched. |
| **Role Management (Promote/Demote)** | **NONE** | N/A | Displays `Webmaster` / `User` badge (`:856-860`), zero buttons/selects to change `role`. | Intentionally single-webmaster locked, though `role` is visible only in badge. |
| **Permanent Delete** | `executeDeleteUserPermanently` (`:312-343`) | `deleteUserAccountAdmin` → `/api/admin/users/delete` | Deletes user Firestore doc, favorites, notifications, deletionRequests, tombstone, & Firebase Auth user. Blocks self (`:316`). | Auth-submitted groups remain unless separately purged; `emailIndex` / `mobileIndex` cleanup should remain synced. |
| **Deletion Approve / Reject** | `executeApproveDeletion` (`:345-378`), `executeRejectDeletion` (`:380-424`) | API delete (approve) / Firestore update + notification + 7-day cooldown (reject) | Approves purge or notifies user of rejection (`rejectReasonInput` required). | Reject notification written to Firestore only; **no email dispatched** to user. |

---

## Section F — Email Infrastructure

- **Active Endpoints (`src/server/dev-email-change.ts`, `functions/api/email-change/*.ts`):**
  - `POST /api/email-change/request` — validates ID token + password/session, checks `emailIndex`, enforces 30s resend cooldown (`EMAIL_RESEND_COOLDOWN_MS`), creates HMAC-signed token in `emailChangeRequests`, sends HTML email via Resend.
  - `POST /api/email-change/resend` — supersedes prior active request version (`v+1`) and dispatches fresh verification link.
  - `POST /api/email-change/verify` — verifies token, updates Firebase Auth email via Admin SDK + Firestore `users/{uid}` + `emailIndex`, logs to `email_history`.
  - `POST /api/email-change/cancel` & `POST /api/email-change/session-refresh`.
- **Provider & Config:**
  - Direct `fetch("https://api.resend.com/emails")` in `functions/api/email-change/_resend.ts:19` and `src/server/dev-email-change.ts:271`.
  - Env vars: `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (fallback: `"LinkCloud Security <noreply@resend.dev>"`).
- **Critical Gaps:**
  1. **Dev Verification Link Exposure (`src/server/dev-email-change.ts:296`):** When `RESEND_API_KEY` is missing in Node server, `/api/email-change/*` returns `{ devVerificationLink: verificationLink }` in the JSON response (safe only if Node server is strictly local dev; Cloudflare `_resend.ts:15` throws 500 if key missing).
  2. **Zero Transactional Emails Outside Email-Change:** Password reset (`sendPasswordResetLink` → `/acctmgmt?mode=resetPassword`) & registration email verification rely on Firebase Auth native emails. **No Resend/backend emails exist anywhere** for group submission receipt, group approval/rejection, user suspension/ban, deletion request approval/rejection, or contact form "Mark Replied".
  3. **Dead `emailAlerts` / `groupApprovalAlerts` Toggles:** Saved by users in `SettingsTab.tsx:108-109` (`users/{uid}`) but never read by any server or client email code.

---

## Section G — Phone Fields Inventory

| Surface | File:line | Stored Format | Validator Used | Updates `mobileIndex`? | Discrepancy |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Registration / Auth Provisioning | `src/lib/utils.ts:145`, `src/server/auth-api.ts:191` | `+91XXXXXXXXXX` (compact) | `validateIndianMobile` | Yes (Server Admin SDK) | Canonical format |
| Edit Profile Modal | `src/components/dashboard/EditProfileModal.tsx:360` | `+91XXXXXXXXXX` (`phoneCheck.formatted`) | `validateIndianMobile` | **NO** (client `updateUserProfile`) | Changes profile `phone` cleanly, leaves stale `mobileIndex` if Auth login uses mobile |
| Verify / Link Phone Modal | `src/components/dashboard/VerifyPhoneModal.tsx:202` | **`+91 XXXXXXXXXX` (with space!)** | `validateNewMobile` | **NO** (client `updateUserProfile`) | **Format discrepancy:** saves space between `+91` and 10 digits unlike compact `+91XXXXXXXXXX` |
| Webmaster Edit User Modal | `src/pages/admin-users.tsx:434,1380` | **Raw string (unformatted)** | **None** | **NO** (client `updateUserProfile`) | Bypasses validation & formatting completely |
| Contact Us Form | `src/pages/contact.tsx:125,358` | `XXXXXXXXXX` (10 digits) | `validateIndianMobile` | N/A | Clean 10-digit storage |
| Complaint / Grievance Form | `src/pages/complaint.tsx:95,252` | `XXXXXXXXXX` (10 digits) | `validateIndianMobile` | N/A | Clean 10-digit storage |
| Admin Contact Settings | `src/pages/admin-settings.tsx:1297,1310` | Freeform string | `settings-validation.ts` length + URL checks | N/A | Filtered at display time by `isPlaceholderContactValue()` |

---

## Section H — Name Fields Inventory

| Surface | File:line | Formatter / Validator | Bypasses / Inconsistencies |
| :--- | :--- | :--- | :--- |
| Registration (`register.tsx` / `registerWithEmail`) | `src/lib/utils.ts:17-22,92-105` | `formatFullName` (Title Case) + `validateFullName` (ASCII letters & spaces only, >=3 letters) | Strict ASCII check blocks valid non-ASCII/hyphenated/apostrophe names |
| Edit Profile Modal (`EditProfileModal.tsx`) | `src/components/dashboard/EditProfileModal.tsx:320,357` | `validateFullName` + `formatFullName` | Matches registration |
| Server Registration Provision (`auth-api.ts:160`) | `src/server/auth-api.ts:160` | Trims raw string only | Does NOT enforce `formatFullName` Title Case or `validateFullName` regex |
| Admin Edit User (`admin-users.tsx:433`) | `src/pages/admin-users.tsx:433` | **None** (`editUser.displayName` written raw) | Bypasses both Title Case and length/character rules |
| Contact & Complaint Forms (`contact.tsx`, `complaint.tsx:75`) | `src/pages/contact.tsx`, `src/pages/complaint.tsx:216` | Non-empty trim, max 100 chars | Allows symbols/numbers without `validateFullName` |
| Abuse Report Modal (`report-modal.tsx`) | `src/components/report-modal.tsx` | Trim, 2..100 chars (`firestore.rules:290`) | Raw string, no Title Case |

---

## Section I — Dummy / Demo / Fake / Placeholder / Hardcoded Sweep

1. **Harmless Input Placeholders & Autofill Sinks (`input`/`textarea` hints & defensive blocklists):**
   - `admin-settings.tsx:1011,1025,1274,1288,1304,1317,1333` (`yourdomain.com`, `+91 98765 43210` inside `placeholder="..."`)
   - `submit.tsx:667,773`, `contact.tsx:342,359`, `complaint.tsx:81,235,253`, `register.tsx:282,400` (`"John Doe"`, `"name@example.com"`, `"9876543210"`, `"Connaught Place"`)
   - `components/dashboard/ChangeEmailModal.tsx:1019,1028` (`fake_user_autofill_sink`, `fake_pass_autofill_sink` hidden browser-autofill decoys)
   - `lib/contact-utils.ts:3-50`, `lib/group-validation.ts:59` (`PLACEHOLDER_TEXT_VALUES` / `"Fake Group"` blocklist definitions)
   - `components/ui/input-otp.tsx:35` (`hasFakeCaret` shadcn cursor prop)
2. **Fake Data Shown to Users:**
   - **None verified** in active public views — `useSiteStats`, `AdminOverview`, `home.tsx`, and `groups.tsx` read live Firestore metrics/collections; `contact-utils.ts` actively strips accidental placeholder strings. *(Note: unconfigured `admin-settings` defaults fallback to generic LinkCloud copyright `"© 2026 LinkCloud..."` and `"India"` in country field.)*
3. **Hardcoded Values That Should Come from Settings / Env:**
   - Canonical Webmaster UID `"OXGYTyWBcdYNcHkWyXPbOvVlV2h1"` hardcoded in **17 places** across `AuthContext.tsx:647`, `auth.ts:501,625`, `server/auth-api.ts`, `server/groups-reports-api.ts:149`, and `functions/api/*`.
   - Hardcoded account UID `"linkcloud334520"` in `server/auth-api.ts:641,647` & `functions/api/auth/provision-phone-user.ts:115,121`.
   - Hardcoded fallback actor `"webmaster@localhost.invalid"` in `admin-users.tsx` & `firestore.ts`.
   - Hardcoded copy `"Everything you need to know about LinkCloud India"` (`home.tsx:615`) and `"LinkCloud is currently undergoing scheduled system upgrades..."` (`home.tsx:206`, `default-site-settings.ts:45` fallback if `maintenanceMessage` cleared).
   - `default-site-settings.ts:277` hardcodes `allowPublicSubmissions: false` even if legacy Firestore docs hold it.

---

## Section J — Duplicates, Naming Inconsistencies & Proposed Canonical Glossary

| Inconsistent / Duplicate Pair | Locations | Proposed Canonical Name |
| :--- | :--- | :--- |
| `siteLogo` vs `logoUrl` | `default-site-settings.ts:24-25`, `navbar.tsx:118`, `footer.tsx:95` | `logoUrl` |
| `favicon` vs `faviconUrl` | `default-site-settings.ts:26-27`, `admin-settings.tsx:475` | `faviconUrl` |
| `websiteTheme` vs `theme` | `default-site-settings.ts:41-42`, `navbar.tsx:160` | `websiteTheme` |
| `supportEmail` vs `contactEmail` | `default-site-settings.ts:48-50`, `contact.tsx:64`, `footer.tsx:48` | `supportEmail` |
| `cloudinaryCloudName` / `cloudinaryUploadPreset` vs `cloudinarySettings.{cloudName,uploadPreset}` | `default-site-settings.ts:150-160`, `submit.tsx:142-144` | `cloudinarySettings.{cloudName,uploadPreset,enabled}` |
| `autoApproveGroups` vs inverted `requireApproval` vs blueprint `requireGroupApproval` | `default-site-settings.ts:125-126`, `admin-settings.tsx:2086`, `firebase-blueprint.json` | `autoApproveGroups` |
| `groupSubmissionEnabled` vs `allowPublicSubmissions` | `default-site-settings.ts:123-124` | `groupSubmissionEnabled` |
| `publicDirectoryEnabled` vs `enableGroupDirectory`; `contactFormEnabled` vs `enableContactPage`; `complaintSystemEnabled` vs `enableComplaintPage` | `seo-builder.ts:250-254` | `publicDirectoryEnabled`, `contactFormEnabled`, `complaintSystemEnabled` |
| `submittedBy` vs `submitterUid` vs `userId` (on groups) | `firestore.rules:56-57,189-191`, `group-detail.tsx:132` | `submittedBy` |
| `audit_logs` vs `auditLogs`; `auth_logs` vs `auth_event_logs` | `firestore.rules:434-492`, `admin-settings.tsx:3633-3637` | `audit_logs`, `auth_event_logs` |
| `ChangeEmailModal.tsx` in `components/dashboard/` vs barrel in `components/profile/` | `components/profile/ChangeEmailModal.tsx:1` | Keep only `components/dashboard/ChangeEmailModal.tsx` |
| `maxTagsPerGroup` vs blueprint `groupMaxTags` | `default-site-settings.ts:132`, `firebase-blueprint.json` | `maxTagsPerGroup` |

---

## Section K — Webmaster-to-Public Effect Map

| Webmaster Action | Target Public Page(s) | Updates? | Real-Time (`onSnapshot`)? |
| :--- | :--- | :--- | :--- |
| Edit General / Hero / Footer / Theme / SEO (`admin-settings.tsx` → Save) | Home, Directory, Navbar, Footer, `<head>` SEO | **Yes** | **Yes** (`SiteSettingsContext` `onSnapshot`) |
| Edit Contact & Social + 8 visibility toggles | Footer, `/contact`, `/complaint` (fallback support email) | **Yes** (subject to `cleanContactValue` rules) | **Yes** |
| Toggle Feature Modules (`system` tab) & Filters (`filters` tab) | Home, Directory, Login/Register, Submit, Report, Complaint, Contact | **Yes** | **Yes** |
| Approve / Reject / Feature / Pin / Hide / Edit Group (`admin-groups.tsx`) | Home, `/groups`, `/groups/:id`, `sitemap.xml` | **Yes** | **No** (Directory/Home query on load; CF sitemap caches 60s) |
| Suspend / Ban / Delete User (`admin-users.tsx`) | Login, API endpoints, active sessions | **Partial** (login & server APIs immediately; open client sessions wait for signOut/token expiry) | **No** (no auto-signOut listener in `AuthContext`) |
| Toggle Category / Platform / ContentType / Language (`admin-categories.tsx`) | Home, Directory filters, Submit dropdowns, Cards | **Yes** | **Yes** (Taxonomy `onSnapshot`) |
| Add / Edit / Toggle State (`admin-locations.tsx`) | Directory, Submit, Edit Profile location selectors | **Yes** | **Yes** (`states` `onSnapshot`) |
| Add / Edit / Toggle District or City (`admin-locations.tsx`) | Directory, Submit, Edit Profile location selectors | **Delayed** | **NO** (stale `sessionStorage` cache until tab closed) |
| Publish / Unpublish CMS Page (`about`, `help`, `faq`, Legal) | Navbar, Footer, `/about`, `/help`, `/faq`, Legal routes, `sitemap.xml` | **Yes** | **No** (fetches `/api/cms/pages` or Firestore on navigation/reload) |
| Create / Toggle Announcement (`announcements` tab) | Top `AnnouncementBanner` on all public routes | **Yes** | **No** (loads on mount / same-tab event) |
| Update Help Articles / FAQs | `/help`, `/faq`, Home FAQ accordion | **Yes** | **No** (loads on page mount) |

---

## Section L — Security & Rules Audit

1. **Exact Rules Diff (`firestore.rules` vs `artifacts/linkcloud/firestore.rules`):**
   - `firestore.rules` (`-`, 25,165 bytes) vs `artifacts/linkcloud/firestore.rules` (`+`, 25,276 bytes) differs at lines `66-81` and `199-200`:
     - `name`: `<= 100` (root) vs `<= 150` (applet)
     - `tagline`: **absent** (root) vs `tagline <= 200` (applet)
     - `description`: `<= 500` (root) vs `<= 2000` (applet)
     - `rules`: `<= 1000` (root) vs `<= 2000` (applet)
     - `tags`: `<= 10` (root) vs `<= 25` (applet)
   - If the root `firestore.rules` is what is deployed in production, any Webmaster setting `groupNameMaxLength > 100`, `description > 500`, `rules > 1000`, `tags > 10`, or including `tagline` will pass UI validation and **fail direct Firestore client rules** (though `/api/groups/submit` uses Admin SDK, bypassing rules).
2. **Suspended / Banned Enforcement Gaps:**
   - **Client Router & Auth State:** `AuthContext.tsx:179-183` logs `console.warn` only; `ProtectedRoute` (`App.tsx:168-234`) checks login & email verification but **never checks `profile.status`**.
   - **Sign-In Check Bug (`auth.ts:721`):** `signInWebmasterGoogle()` checks `status === "suspended" || status === "inactive"`, omitting `"banned"` and `"deleted"` (though `"banned"` isn't expected for webmaster, it's inconsistent with `:368-378`).
   - **Firestore Rules (`firestore.rules`):** Zero rules inspect `get(/databases/$(database)/documents/users/$(request.auth.uid)).data.status` before allowing `users` self-update, `groups` create/update, `favorites` create/delete, `reports` create, or `deletionRequests` create. If a token is not yet expired/revoked when banned, raw Firestore SDK writes remain permitted.
3. **Client-Only / Permissive Rule Gaps:**
   - **`/notifications/{id}` create (`firestore.rules:279`):** Allows any signed-in user to create arbitrary notifications targeting their own UID.
   - **`/groups/{id}` public increment (`firestore.rules:225-245`):** Unauthenticated users can increment `viewsCount`, `joinCount`, or `reportCount` unconditionally via raw Firestore SDK.
   - **`/complaints` & `/contacts` (`firestore.rules:303-330`):** Unauthenticated create allowed with no server rate-limit if bypassed via SDK; `allow read` grants read to any signed-in user whose `token.email == existing().email` (safe only if email is verified—note Firebase allows custom tokens or unverified emails unless `email_verified == true` is checked!).
   - **`/emailChangeRequests/{id}` (`firestore.rules:352,380-391`):** Allows unauthenticated `get` by ID and unauthenticated update transitioning `pending -> verified/expired` as defense-in-depth fallback; verify this is still strictly required now that `/api/email-change/verify` runs via Admin SDK.
   - **`admin-users.tsx` Edit:** Writes via client SDK (`updateUserProfile`), failing to sync server-only `mobileIndex`.

---

## Section M — Code Quality & UI Hygiene

- **Layout Bug (`App.tsx:236-266,381`):** `/webmaster/my-groups` is registered as an admin route (`App.tsx:381`) using `AdminShell`, but `/webmaster/my-groups` is missing from `ADMIN_SHELL_PATHS` (`:236-266`), causing double chrome (outer public `AppChrome` + `Footer` wrapped around `AdminShell`).
- **Navbar Defects (`src/components/navbar.tsx`):**
  - Line `35`: `const { theme, setTheme } = useTheme();` is completely unused. Theme button (`:158-165,432-439`) never switches theme even when Webmaster selects `websiteTheme: "system"`.
  - Line `110`: `className={... ${isDashboardRoute ? "hidden lg:block" : ""}}` hides the top Navbar below `lg` on dashboard routes.
  - Line `487`: Mobile drawer renders `Signed in as {user.email}`, which is blank for Phone-OTP-only accounts (`profile?.phone` / `displayName` omitted).
- **Dead / Orphaned Files (0 imports across `src/`):**
  - `src/components/admin-nav.tsx` (10 lines, superseded by `AdminTabBar`)
  - `src/components/profile/ChangeEmailModal.tsx` (2-line re-export barrel)
  - `src/services/emailChangeService.ts`
  - **40 of 56 shadcn/UI files** in `src/components/ui/` have 0 imports (`accordion`, `aspect-ratio`, `avatar`, `badge`, `breadcrumb`, `button-group`, `calendar`, `card`, `carousel`, `chart`, `checkbox`, `collapsible`, `command`, `context-menu`, `drawer`, `dropdown-menu`, `empty`, `field`, `form`, `hover-card`, `input-group`, `input-otp`, `item`, `kbd`, `menubar`, `navigation-menu`, `pagination`, `progress`, `radio-group`, `resizable`, `scroll-area`, `select`, `sidebar`, `slider`, `spinner`, `switch`, `table`, `tabs`, `toaster`, `toggle-group`).
- **Diagnostics & Escape Hatches (`src/`):**
  - **309 `console.(log|warn|error|info|debug)` calls** across `src/` (highest: `firestore.ts`: 110, `auth.ts`: 66, `admin-api.ts`: 25, `AuthContext.tsx`: 13, `dev-email-change.ts`: 13, `auth-api.ts`: 12, `admin-users.tsx`: 11).
  - **58 `as any` casts** and **2 `window.open(...)` calls** (`group-card.tsx:59`, `group-detail.tsx:176`, both using `"_blank", "noopener,noreferrer"`). **0 `@ts-ignore` / `@ts-expect-error`.**
- **Test Debt:** `test-all-panels-integration.cjs` Check #29 fails intentionally due to frozen `firestore.rules`; the 5 `dist/`-dependent SEO/routing/CMS/auth-handler suites all pass cleanly (`9/9`, `10/10`, `6/6`, `14/14`, `42/42`) once `dist/` is built.

---

## Final Acceptance Status (2026-12-06)

**Mode:** Offline Source & Local Rules Remediation Complete Under Strict Production Freeze  
**Production Freeze Compliance:** Zero Cloudflare deploys executed, zero Firebase Rules deploys executed, zero live Firestore/Firebase Auth mutations or reads executed, zero live emails sent.

### Phase Completion Table (A–J)

| Phase | Scope | Status | Commit / Evidence |
| :--- | :--- | :--- | :--- |
| **A** | Canonical `SiteSettings` / `FilterSettings` Single Source of Truth, Legacy Key Migration & `docs/GLOSSARY.md` | **DONE** | `0f06348`, `scripts/test-settings-registry.cjs` (`10/10`) |
| **B** | Group Submission Toggles, Moderation Bounds (`150/200/2000/2000/25`), CTA Guards & Validation Parity | **DONE** | `0f06348`, `scripts/test-group-validation-security.cjs` (`16/16`) |
| **C** | Real-Time Session Enforcement, Auto-SignOut on Restricted Status (`suspended`/`banned`/`deleted`), Hardened `firestore.rules` | **DONE** (Local source & rules; deploy **BLOCKED — production freeze**) | `0f06348`, `scripts/sync-rules.cjs --check` (`29299` bytes identical) |
| **D** | Server Admin User Edit (`/api/admin/users/update`) + `mobileIndex` Sync + `Webmaster` Role Management + `/webmaster/my-groups` Shell Fix | **DONE** | `0f06348`, `scripts/test-all-panels-integration.cjs` (`32/32`) |
| **E** | Transactional Email Pipeline (`RESEND_API_KEY`, Forced vs Optional Alerts, `/mail_logs`) & `devVerificationLink` Prod Gating | **DONE** (Mocked/offline tested; live Resend send **BLOCKED — production freeze**) | `0f06348`, `scripts/test-settings-registry.cjs`, `scripts/test-email-change-regression.cjs` (`14/14`) |
| **F** | Live Location Sync (`settings/locations_meta`), `showPhonePublicly` Opt-In & Public Phone Contact Rules (`publicContactPhone`) | **DONE** | `bb92295`, `scripts/sync-rules.cjs --check` |
| **G** | Unlocked Local User Theme Toggle (`websiteTheme === "system"`), Unified `MobileNav` Theme, Drawer Focus Management & Masked Phone Display | **DONE** | `94f9859` |
| **H** | Dead Fallback Removal (`seo-builder.ts`), Noisy Log Cleanup & Removal of 43 Verified Orphan Files | **DONE** | `ef5a3d4` |
| **I** | Responsive `360px` (`overflow-x: clip`), Balanced Hero Typography, Keyboard Filter Chip Buttons & ARIA Accordion Polish | **DONE** | `c27c428` |
| **J** | Settings Registry Tests, Full Offline Test Sweep, Dual Production `dist/` Build + Sync, `compile_applet` + `lint_applet` & Final Report | **DONE** | `test-cloudflare-routing-audit.cjs` (`10/10`), `forensic-verification-suite.cjs` (`70/70`), `compile_applet` + `lint_applet` PASS |

### Remediation Ledger (`AUD-01` .. `AUD-15`)

| ID | Local Code & Rules Status | Production Verification Status | Evidence |
| :--- | :--- | :--- | :--- |
| **AUD-01** | **PASS (Local)** | **BLOCKED — production freeze** (rules & app deploy pending) | `AuthContext.tsx` live `onSnapshot` auto-`signOut()`, `ProtectedRoute` status guard, `firestore.rules` `isActiveUser()` check |
| **AUD-02** | **PASS (Local)** | **BLOCKED — production freeze** (`firebase deploy --only firestore:rules` pending) | `sync-rules.cjs --check` confirms root `firestore.rules` & `artifacts/linkcloud/firestore.rules` byte-identical (`29,299` bytes) |
| **AUD-03** | **PASS (Local)** | **BLOCKED — production freeze** | Client `/notifications` writes locked to `isWebmaster()` in local `firestore.rules` |
| **AUD-04** | **PASS (Local)** | **BLOCKED — production freeze** | `/api/admin/users/update` (Node & CF) validates Full Name/Indian Mobile & atomically syncs `mobileIndex` |
| **AUD-05** | **PASS (Local)** | **BLOCKED — production freeze** | Centralized `webmaster-config.ts` with `WEBMASTER_UID` env support across `src/` & `functions/` |
| **AUD-06** | **PASS (Local)** | **BLOCKED — production freeze** | `settings/locations_meta` invalidates `LocationContext` district/city session caches on Admin CRUD |
| **AUD-07** | **PASS (Local)** | **BLOCKED — production freeze** | `emailAlerts`, `groupApprovalAlerts` enforced in `notify-user.ts`; `showPhonePublicly` wired to `SettingsTab` & `group-detail.tsx` |
| **AUD-08** | **PASS (Local)** | **BLOCKED — production freeze** | Local `firestore.rules` + `/api/reports/submit` & public endpoints hardened |
| **AUD-09** | **PASS (Local)** | **BLOCKED — production freeze** | `/webmaster/my-groups` added to `ADMIN_SHELL_PATHS`; `Unhide`/`Unfeature` bulk actions & Webmaster role UI implemented |
| **AUD-10** | **PASS (Local)** | **BLOCKED — production freeze** (live Resend send not executed) | `email-templates.ts` + `notify-user.ts` mocked offline (`10/10`); `devVerificationLink` strictly dev-only |
| **AUD-11** | **PASS (Local)** | **BLOCKED — production freeze** | `utils.ts` E.164 `+91XXXXXXXXXX` + display `+91 XXXXX XXXXX` normalization verified (`test-settings-registry.cjs`) |
| **AUD-12** | **PASS (Local)** | **BLOCKED — production freeze** | `contact-utils.ts` + `admin-settings.tsx` inline preview/warning + per-field toggles (`showOfficialWebsite`, `showOfficeHours`) |
| **AUD-13** | **PASS (Local)** | **BLOCKED — production freeze** | `about`, `help`, `faq` CTA links gated via `isPublicSubmissionsAllowed()`; `admin-groups.tsx` passes `invitePattern` |
| **AUD-14** | **PASS (Local)** | **BLOCKED — production freeze** | `SiteSettingsContext` `toggleUserTheme()` when unlocked, `MobileNav` unified, phone OTP formatted in drawer & login |
| **AUD-15** | **PASS (Local)** | **BLOCKED — production freeze** | `seo-builder.ts` uses `normalizeSiteSettings`, retired keys stripped, 43 orphan files removed, `console.log` noise cleaned |

### Offline Verification Run Ledger (2026-12-06)

- `npm --prefix artifacts/linkcloud run typecheck` → **PASS** (`0` errors)
- `npm --prefix artifacts/linkcloud run build` + `dist/` sync → **PASS**
- `compile_applet` + `lint_applet` (`tsc --build`) → **PASS**
- `node scripts/sync-rules.cjs --check` → **PASS** (`29299` bytes identical)
- `node scripts/test-settings-registry.cjs` → **10 passed, 0 failed**
- `node scripts/test-settings-seo-dedup.cjs` → **24 passed, 0 failed**
- `node scripts/test-settings-behavior.cjs` → **25 passed, 0 failed**
- `node scripts/test-integrations-behavior.cjs` → **15 passed, 0 failed**
- `node scripts/test-email-change-regression.cjs` → **14 passed, 0 failed**
- `node scripts/test-all-panels-integration.cjs` → **32 passed, 0 failed**
- `node scripts/test-group-validation-security.cjs` → **16 passed, 0 failed**
- `node scripts/test-robots-blocker-fix.cjs` → **9 passed, 0 failed**
- `node scripts/test-gate1-cms.cjs` → **46 passed, 0 failed**
- `node scripts/test-gap-closure-sitemap-cms.cjs` → **42 passed, 0 failed** (including headless Chromium)
- `node scripts/test-acctmgmt-auth-handler.cjs` → **14 passed, 0 failed** (including headless Chromium)
- `node scripts/test-core-features-regression.cjs` → **14 passed, 0 failed**
- `node scripts/test-cloudflare-routing-audit.cjs` → **10 passed, 0 failed**
- `node scripts/test-browser-seo.cjs` → **6 passed, 0 failed** (headless Chromium)
- `node scripts/test-telemetry-behavior.cjs` → **7 passed, 0 failed**
- `node scripts/forensic-verification-suite.cjs` → **70 passed, 0 failed**
- **Skipped Under Strict Production Freeze:** `test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-webmaster-panel-behavior.cjs`, `test-phase1-remediation.cjs` (live HTTP checks), `test-registration-security.cjs` (live HTTP checks), `verify-visitor-hit.cjs`

### Deleted Orphan Files (43 Files — Commit `ef5a3d4`)

- `artifacts/linkcloud/src/components/admin-nav.tsx`
- `artifacts/linkcloud/src/components/profile/ChangeEmailModal.tsx`
- `artifacts/linkcloud/src/services/emailChangeService.ts`
- **40 unused UI primitives (`artifacts/linkcloud/src/components/ui/`):** `accordion.tsx`, `aspect-ratio.tsx`, `avatar.tsx`, `badge.tsx`, `breadcrumb.tsx`, `button-group.tsx`, `calendar.tsx`, `card.tsx`, `carousel.tsx`, `chart.tsx`, `checkbox.tsx`, `collapsible.tsx`, `command.tsx`, `context-menu.tsx`, `drawer.tsx`, `dropdown-menu.tsx`, `empty.tsx`, `field.tsx`, `form.tsx`, `hover-card.tsx`, `input-group.tsx`, `input-otp.tsx`, `item.tsx`, `kbd.tsx`, `menubar.tsx`, `navigation-menu.tsx`, `pagination.tsx`, `progress.tsx`, `radio-group.tsx`, `resizable.tsx`, `scroll-area.tsx`, `select.tsx`, `sidebar.tsx`, `slider.tsx`, `spinner.tsx`, `switch.tsx`, `table.tsx`, `tabs.tsx`, `toaster.tsx`, `toggle-group.tsx`

### Needs Manual Action By Owner

1. **Deploy Updated Security Rules:** Review local `firestore.rules` (now synced across root & `artifacts/linkcloud/firestore.rules`) and deploy manually via Firebase CLI (`firebase deploy --only firestore:rules`).
2. **Verify Environment Variables (Cloudflare Pages & Server):** Ensure `WEBMASTER_UID` (optional override matching `webmaster-config`), `RESEND_API_KEY`, and `RESEND_FROM_EMAIL` / `MAIL_FROM` are configured in Cloudflare Pages production environment secrets (note: `RESEND_API_KEY` enables moderation/contact/announcement transactional email delivery in `/api/admin/notify-user`).
3. **Deploy Built Application:** Deploy from `artifacts/linkcloud` (`npm --prefix artifacts/linkcloud run build` / `npx wrangler pages deploy artifacts/linkcloud/dist`) to Cloudflare Pages when ready to unfreeze production.
4. **Post-Deploy Live Smoke Verification:** After unfreezing and deploying, run live E2E checks against staging/production (`test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `/robots.txt`, `/sitemap.xml`, test `notify-user` delivery, and `/webmaster/*` Webmaster role verification).

---

## Submission Modes (P1–P9) & Second Forensic Gap Pass (2026-12-07)

**Mode:** Offline Source, Local Rules & Headless Browser Verification Under Strict Production Freeze  
**Production Freeze Compliance:** Zero Cloudflare deploys executed, zero Firebase Rules deploys executed, zero live Firestore/Firebase Auth mutations or reads executed, zero real emails sent.

### Phase Completion Table (P1–P9)

| Phase | Scope | Status | Verdict / Evidence |
| :--- | :--- | :--- | :--- |
| **P1** | Canonical `submissionMode` (`"closed" \| "signin" \| "public"`, default `"signin"`), `resolveSubmissionMode()`, `blockedSubmissionEmails`, `docs/GLOSSARY.md` & Webmaster 3-mode Settings UI | **DONE** | **PASS (Local)** — `default-site-settings.ts`, `settings-validation.ts`, `admin-settings.tsx`, `docs/GLOSSARY.md` |
| **P2** | `useSubmissionMode()` wiring across public/dashboard UI (`navbar`, `footer`, `home`, `about`, `help`, `faq`, `QuickActionsAndAlerts`, `RecentGroups`, `MyGroupsTab`, `DashboardSidebar`, `dashboard-submit`) & `/submit` `noindex`/sitemap exclusions | **DONE** | **PASS (Local)** — `SiteSettingsContext.tsx`, `seo-builder.ts` |
| **P3** | Public `/submit` visitor flow, Unicode `FullNameInput` (`/^[\p{L}\p{M}\s.']+$/u`), CF & Node `/api/groups/submit` parity, Turnstile, honeypot, IP `5/10m` & Email `3/24h` `submissionRateLimits`, `groupOwnership` PII isolation, `"group_submitted"` ack email + `/mail_logs`, local `firestore.rules` | **DONE** | **PASS (Local)** / **BLOCKED (Live deploy & Turnstile keys pending)** — `submit.tsx`, `functions/api/groups/submit.ts`, `src/server/groups-reports-api.ts` |
| **P4** | Webmaster visitor review queue (`Visitor submissions` tab, `"Visitor"` badge, Copy Email & `"Block email"` + ConfirmDialog), `getAllGroupsAdmin()` `groupOwnership` join, visitor moderation email routing & `groupOwnership` delete cleanup | **DONE** | **PASS (Local)** — `src/lib/firestore.ts`, `src/pages/admin-groups.tsx` |
| **P5** | Second forensic gap pass: hardened `isWebmaster()` active checks & `submissionsGloballyEnabled()` in `firestore.rules`; HTTP `503` `{ reason: "not_configured" }` on missing `RESEND_API_KEY` in `email-change/*`; unsaved-draft guard on System tab toggles in `admin-settings.tsx`; null-safe `.docs` guards in Node `groups-reports-api.ts`; full grep confirming zero remaining legacy `allowPublicSubmissions` UI/API references | **DONE** | **PASS (Local)** — `firestore.rules` (`30,105` bytes identical), all existing offline suites pass |
| **P6** | Comprehensive offline submission-modes verification suite (`scripts/test-submission-modes.cjs`) | **DONE** | **PASS (Local)** — `13 passed, 0 failed` |
| **P7** | Headless Chromium responsive & accessibility audit across `360x800`, `390x844`, `768x1024`, `1280x800` in Light & Dark modes (`/`, `/groups`, `/submit`, `/contact`, `/login`, `/webmaster/login`); fixed `aria-label` + mobile touch targets in `login.tsx`/`register.tsx`/`webmaster-login.tsx` & `<main>` landmark in `webmaster-login.tsx` | **DONE** | **PASS (Local)** — `scripts/test-responsive-a11y.cjs` (`49 passed, 0 failed`, 0 overflow, 0 broken images, 0 pageerrors) |
| **P8** | Update `/AUDIT_REPORT.md` with P1–P9 verdicts, verification ledger, rules parity & manual owner checklist | **DONE** | **PASS (Local)** — `/AUDIT_REPORT.md` |
| **P9** | Final verification (`typecheck`, dual `build` + `dist/` sync, `sync-rules.cjs --check`, 18 offline suites, `compile_applet` + `lint_applet`) | **DONE** | **PASS (Local)** — All 18 offline suites + build/typecheck/lint exit `0` |

### Offline Verification Run Ledger (2026-12-07)

- `npm run typecheck` & `npm --prefix artifacts/linkcloud run typecheck` → **PASS** (`exit 0`)
- `npm run build` (dual `artifacts/linkcloud/dist` + root `dist/` + `generate-sitemap.cjs`) → **PASS** (`exit 0`)
- `node scripts/sync-rules.cjs --check` → **PASS** (`30,105` bytes identical across root `firestore.rules` and `artifacts/linkcloud/firestore.rules`)
- `node scripts/test-submission-modes.cjs` → **PASS** (`13 passed, 0 failed`)
- `node scripts/test-responsive-a11y.cjs` → **PASS** (`49 passed, 0 failed`, headless Chromium)
- `node scripts/test-settings-registry.cjs` → **PASS** (`10 passed, 0 failed`)
- `node scripts/test-settings-behavior.cjs` → **PASS** (`23 passed, 0 failed`)
- `node scripts/test-settings-seo-dedup.cjs` → **PASS** (`24 passed, 0 failed`)
- `node scripts/test-integrations-behavior.cjs` → **PASS** (`15 passed, 0 failed`)
- `node scripts/test-email-change-regression.cjs` → **PASS** (`14 passed, 0 failed`)
- `node scripts/test-all-panels-integration.cjs` → **PASS** (`32 passed, 0 failed`)
- `node scripts/test-group-validation-security.cjs` → **PASS** (`16 passed, 0 failed`)
- `node scripts/test-robots-blocker-fix.cjs` → **PASS** (`9 passed, 0 failed`)
- `node scripts/test-gate1-cms.cjs` → **PASS** (`46 passed, 0 failed`)
- `node scripts/test-gap-closure-sitemap-cms.cjs` → **PASS** (`42 passed, 0 failed`, headless Chromium)
- `node scripts/test-acctmgmt-auth-handler.cjs` → **PASS** (`14 passed, 0 failed`, headless Chromium)
- `node scripts/test-core-features-regression.cjs` → **PASS** (`14 passed, 0 failed`)
- `node scripts/test-cloudflare-routing-audit.cjs` → **PASS** (`10 passed, 0 failed`)
- `node scripts/test-browser-seo.cjs` → **PASS** (`6 passed, 0 failed`, headless Chromium)
- `node scripts/test-telemetry-behavior.cjs` → **PASS** (`7 passed, 0 failed`)
- `node scripts/forensic-verification-suite.cjs` → **PASS** (`70 passed, 0 failed`)
- **Blocked / Not Executed Under Production Freeze:** Live Firebase Auth/Firestore scripts (`test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-webmaster-panel-behavior.cjs`, `test-phase1-remediation.cjs`, `test-registration-security.cjs`, `verify-visitor-hit.cjs`), live Cloudflare deploy, live `firestore.rules` deploy, live Resend emails.

### Needs Manual Action By Owner

1. **Configure Cloudflare Turnstile Keys:** Create a Turnstile widget for `community-link-hub.pages.dev` and configure `TURNSTILE_SITE_KEY`, `VITE_TURNSTILE_SITE_KEY`, and `TURNSTILE_SECRET_KEY` in Cloudflare Pages environment variables/secrets (and `.env` for local testing if using Public Mode).
2. **Add Cloudflare WAF Rate-Limiting Rule:** Configure a Cloudflare WAF rate-limiting rule on `POST /api/groups/submit` (e.g., max 5–10 requests / 10 minutes per IP) as edge defense-in-depth alongside Firestore `submissionRateLimits`.
3. **Verify Resend & Identity Env Vars:** Confirm `RESEND_API_KEY`, `RESEND_FROM_EMAIL` (with verified sending domain), `WEBMASTER_UID`, and Firebase Admin service account secrets (`FIREBASE_SERVICE_ACCOUNT_JSON` / `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`) are set in Cloudflare Pages.
4. **Verify & Deploy Security Rules:** Verify your active Webmaster `/webmaster/{uid}` document has `role: "webmaster"` and `active: true` (not `false`) and your `/users/{uid}` has `status: "active"`, then run `firebase deploy --only firestore:rules`.
5. **Deploy Application & Run Live Smoke Check:** Deploy the production build to Cloudflare Pages, then test switching `submissionMode` (`"closed"` -> `"signin"` -> `"public"`) in **Settings → System**, submit a test visitor group in `"public"` mode, verify moderation + acknowledgment email delivery in `/mail_logs`, and inspect `groupOwnership/{id}` PII isolation in Firebase Console.

---

## Restore Default Settings — Settings-Only Factory Reset (2026-12-07)

**Mode:** Offline Implementation, Security & Behavioral Verification Under Strict Production Freeze  
**Zero Data Deletion Guarantee:** Never deletes collections, never overwrites the whole `settings/site` document (`merge: false`), never calls `localStorage.clear()` or `sessionStorage.clear()`, and preserves all 38 Tier 3 settings fields plus all 23 data/CMS/user/group/taxonomy/location/log collections byte-for-byte.

### Status Summary (`PASS / FAIL / BLOCKED / NOT TESTED`)

| Area | Status | Notes |
| :--- | :--- | :--- |
| **Inventory & Single Allowlist Manifest (`reset-manifest.ts`)** | **PASS (Local)** | All 94 `SiteSettings` keys classified with 100% coverage & 0 overlap (`test-settings-registry.cjs`: 12/12) |
| **Webmaster-Only Auth & Fail-Closed API Validation** | **PASS (Local)** | `401`/`403`/`405`/`400` verified across Cloudflare Function & Node dev middleware; Bearer `401` enforced before `503` on `/api/groups/submit` & `/api/reports/submit` |
| **Field-Level Reset + Post-Write Re-Read Verification** | **PASS (Local)** | Default reset restores 30 Tier 2 keys (5 groups); opt-in groups (`seo_defaults` 9, `feature_toggles` 8, `submissionMode` 1) restore up to 48 total; strips legacy filter keys; re-reads every key |
| **Idempotency & Immutable `audit_logs`** | **PASS (Local)** | Deterministic completion anchor `audit_logs/reset_{operationId}`, zero-write replay, HTTP `500` `audit_failed` on audit failure |
| **Tier 3 & Collection Byte-Identical Preservation** | **PASS (Local)** | All 46 Tier 3 keys (auth/registration/maintenance/moderation switches, `blockedSubmissionEmails`, `canonicalUrl`, GSC token, contacts, socials, Cloudinary) & 24 collections untouched |
| **Webmaster Maintenance UI & Browser Storage Allowlist** | **PASS (Local)** | Single `"Restore Default Settings"` button (`admin-settings.tsx` System tab); `seo_defaults`, `feature_toggles`, and `submissionMode` unchecked by default with warnings; `identity_branding` displays upload-replacement warning; typed phrase confirmation; only `lc_user_theme_preference` removed |
| **Submission Limits Rules & Server Parity** | **PASS (Local)** | Defaults (`100/120/500/1000/10`, `MAX_TAG_LENGTH=30`) verified strictly within both `firestore.rules` (`150/200/2000/2000/25`) and `group-validation.ts` (`test-settings-registry.cjs` Section 3C) |
| **Duplicate Key Removal (`groupSubmissionEnabled`)** | **PASS (Local)** | Removed `groupSubmissionEnabled` from both `firestore.rules` files (`29,963` bytes), `docs/GLOSSARY.md`, `test-gate1-cms.cjs`, `test-group-validation-security.cjs`, `test-settings-registry.cjs`, `test-webmaster-panel-behavior.cjs`; only read-only legacy migration fallback retained in `resolveSubmissionMode` / `normalizeSiteSettings` / `validateAdminSettingsPayload` |
| **Security Suite (`test-registration-security.cjs`)** | **PASS (Local)** | Fixed real regression in `auth-api.ts:1465` (`console.error` used `err?.message ||`); suite passes `13/13` |
| **Phase 1 Remediation (`test-phase1-remediation.cjs`)** | **PASS (Local, 13/13)** | Updated outdated `#7 Groups #1` (which predated anonymous P3 visitor submissions) to current `submissionMode` contract across live HTTP forged-Bearer (`401`) + Node & CF handlers: `(a)` `signin` noAuth/forged=`401`, `(b)` `public` Turnstile-mocked visitor=`pending` + privileged fields stripped, `(c)` settings unreachable=`503`, `(d)` `closed`=`403` |
| **Full Offline Regression & Build / Typecheck / Lint** | **PASS (Local)** | `test-settings-reset.cjs` (18/18), `test-phase1-remediation.cjs` (13/13), `test-registration-security.cjs` (13/13), 18 other offline/browser suites, `compile_applet`, `lint_applet`, `typecheck`, dual `npm run build`, and `sync-rules.cjs --check` pass |
| **Live Firebase Auth / Firestore / Cloudflare Deploy** | **BLOCKED / NOT TESTED** | Intentionally not executed under local-only production freeze (steps documented in `/DEPLOY_CHECKLIST.md`) |

### 9-Tab Inventory & Final Tier Classification (`94` `SiteSettings` Keys + `1` Browser Key, `0 UNRESOLVED`)

- **Console Coverage (9 Tabs):** `Overview`, `Groups`, `Users`, `Taxonomy`, `Locations`, `Reports & Links`, `Inbox & Grievances`, `Broadcasts`, `Settings & SEO` (14 sub-tabs).
- **Tier 1 — Browser Storage Allowlist (`1` key):** `lc_user_theme_preference` (cleared via `localStorage.removeItem`, never `.clear()`). Auth/draft/dismissed/session keys (`saved_email`, `remember_me_email`, `lc_group_draft_*`, `dismissed_announcement_*`, `lc_session_*`) remain untouched.
- **Tier 2 — Resettable Default-Checked Groups on `settings/site` (`30` keys across `5` groups):**
  1. `identity_branding` (`8`): `siteName`, `siteTagline`, `siteDescription`, `headerTitle`, `logoUrl`, `faviconUrl`, `primaryColor`, `websiteTheme` *(warning shown next to checkbox: `"Your uploaded logo or favicon will be replaced by the default"`)*
  2. `hero_footer` (`7`): `heroTitle`, `heroSubtitle`, `searchPlaceholder`, `heroButtonText`, `heroButtonLink`, `footerDescription`, `copyrightText`
  3. `homepage_sections` (`9`): `heroSectionEnabled`, `featuredGroupsEnabled`, `latestGroupsEnabled`, `popularGroupsEnabled`, `popularCategoriesEnabled`, `popularPlatformsEnabled`, `statisticsSectionEnabled`, `faqSectionEnabled`, `footerEnabled`
  4. `directory_filters` (`1` nested map w/ `11` switches): `filterSettings` (replaced as top-level map field to strip retired nested keys)
  5. `submission_limits` (`5`): `groupNameMaxLength` (`100` <= `150`), `groupTaglineMaxLength` (`120` <= `200`), `groupDescriptionMaxLength` (`500` <= `2000`), `groupRulesMaxLength` (`1000` <= `2000`), `maxTagsPerGroup` (`10` <= `25`)
- **Tier 2 — Opt-In Groups UNCHECKED by Default on `settings/site` (`17` keys across `2` groups + `1` standalone key):**
  1. `seo_defaults` (`9`, UNCHECKED by default; warning: `"This changes the title, description and share images that search engines and social apps show."`): `metaTitle`, `metaDescription`, `metaKeywords`, `ogTitle`, `ogDescription`, `ogImage`, `twitterCardTitle`, `twitterCardDescription`, `twitterCardImage`
  2. `feature_toggles` (`8`, UNCHECKED by default; warning: `"This changes what visitors can use right now..."`): `favoritesEnabled`, `reportSystemEnabled`, `complaintSystemEnabled`, `contactFormEnabled`, `announcementsEnabled`, `searchEnabled`, `publicDirectoryEnabled`, `profileEditingEnabled`
  3. `submissionMode` (`1`, UNCHECKED by default; `"Also reset group submission mode to Sign-in required"` -> `"signin"`)
- **Tier 3 — Protected / Never Reset (`46` keys on `settings/site` + all `24` operational collections):**
  - Auth, Registration, Moderation & Production Availability (`8`): `userRegistrationEnabled`, `googleLoginEnabled`, `emailLoginEnabled`, `mobileOtpLoginEnabled`, `autoApproveGroups`, `requireGroupLogo`, `maintenanceMode`, `maintenanceMessage`
  - Submission Notice & Moderation Blocklist (`2`): `blockedSubmissionEmails`, `submissionsClosedMessage`
  - Canonical, Indexing & Ownership Verification SEO (`4`): `canonicalUrl`, `allowIndexing`, `googleSiteVerification`, `structuredDataJson`
  - Contact & Granular Visibility (`22`): `officialContactEmail`, `supportEmail`, `supportMobile`, `whatsappContactNumber`, `businessAddress`, `city`, `district`, `state`, `pinCode`, `country`, `officialWebsiteUrl`, `officeHours`, `showContactEmail`, `showSupportEmail`, `showPhoneNumber`, `showWhatsAppContact`, `showAddress`, `showOfficialWebsite`, `showOfficeHours`, `showCompleteContactSection`, `showContactInFooter`, `showContactOnContactPage`
  - Social URLs (`9`): `whatsappUrl`, `telegramUrl`, `youtubeUrl`, `instagramUrl`, `facebookUrl`, `linkedinUrl`, `twitterUrl`, `redditUrl`, `githubUrl`
  - Media integration metadata (`1`): `cloudinarySettings`
  - Collections & docs never touched: `users`, `webmaster`, `groups`, `groupOwnership`, `submissions`, `submissionRateLimits`, `reports`, `grievances`, `contactMessages`, `notifications`, `announcements`, `categories`, `platforms`, `locations`, `settings/locations_meta`, `cms_pages`, `cms_page_versions`, `cms_faqs`, `cms_help_articles`, `emailIndex`, `mobileIndex`, `emailChangeRequests`, `audit_logs`, `mail_logs`

### Modified & Created Files (Reset + Final Readiness Pass)

- **Reset & Corrections:** `artifacts/linkcloud/src/lib/reset-manifest.ts`, `artifacts/linkcloud/functions/api/admin/settings/reset.ts`, `artifacts/linkcloud/src/components/admin/RestoreDefaultSettingsDialog.tsx`, `artifacts/linkcloud/src/pages/admin-settings.tsx`, `artifacts/linkcloud/src/server/admin-api.ts`, `artifacts/linkcloud/src/lib/types.ts`, `artifacts/linkcloud/vite.config.ts`, `docs/GLOSSARY.md`
- **Duplicate Key, Placeholder & Auth-Before-503 Fixes:** `firestore.rules`, `artifacts/linkcloud/firestore.rules`, `artifacts/linkcloud/src/server/auth-api.ts`, `artifacts/linkcloud/src/server/groups-reports-api.ts`, `artifacts/linkcloud/functions/api/groups/submit.ts`, `artifacts/linkcloud/src/pages/submit.tsx`, `artifacts/linkcloud/src/pages/dashboard-submit.tsx`, `artifacts/linkcloud/src/pages/dashboard-edit.tsx`
- **Deployment Checklist & Test Suites:** `/DEPLOY_CHECKLIST.md`, `scripts/test-settings-reset.cjs`, `scripts/test-settings-registry.cjs`, `scripts/test-phase1-remediation.cjs`, `scripts/test-cloudflare-routing-audit.cjs`, `scripts/test-gate1-cms.cjs`, `scripts/test-group-validation-security.cjs`, `scripts/test-webmaster-panel-behavior.cjs`

### Offline Verification Run Ledger (`Final Readiness` Pass)

- `node scripts/test-settings-reset.cjs` → **PASS** (`18 passed, 0 failed`)
- `node scripts/test-settings-registry.cjs` → **PASS** (`12 passed, 0 failed`)
- `node scripts/test-registration-security.cjs` → **PASS** (`13 passed, 0 failed`)
- `node scripts/test-phase1-remediation.cjs` → **PASS** (`13 passed, 0 failed`)
- `node scripts/test-cloudflare-routing-audit.cjs` → **PASS** (`10 passed, 0 failed`, all `43` CF Functions verified)
- `node scripts/test-submission-modes.cjs` → **PASS** (`13 passed, 0 failed`)
- `node scripts/test-settings-behavior.cjs` → **PASS** (`23 passed, 0 failed`)
- `node scripts/test-settings-seo-dedup.cjs` → **PASS** (`24 passed, 0 failed`)
- `node scripts/test-core-features-regression.cjs` → **PASS** (`14 passed, 0 failed`)
- `node scripts/test-group-validation-security.cjs` → **PASS** (`16 passed, 0 failed`)
- `node scripts/test-integrations-behavior.cjs` → **PASS** (`15 passed, 0 failed`)
- `node scripts/test-gate1-cms.cjs` → **PASS** (`46 passed, 0 failed`)
- `node scripts/test-robots-blocker-fix.cjs` → **PASS** (`9 passed, 0 failed`)
- `node scripts/test-browser-seo.cjs` → **PASS** (`6 passed, 0 failed`, headless Chromium)
- `node scripts/test-acctmgmt-auth-handler.cjs` → **PASS** (`14 passed, 0 failed`, headless Chromium)
- `node scripts/test-gap-closure-sitemap-cms.cjs` → **PASS** (`42 passed, 0 failed`, headless Chromium)
- `node scripts/test-responsive-a11y.cjs` → **PASS** (`49 passed, 0 failed`, headless Chromium)
- `node scripts/test-all-panels-integration.cjs` → **PASS** (`32 passed, 0 failed`)
- `node scripts/test-email-change-regression.cjs` → **PASS** (`14 passed, 0 failed`)
- `node scripts/test-telemetry-behavior.cjs` → **PASS** (`7 passed, 0 failed`)
- `node scripts/forensic-verification-suite.cjs` → **PASS** (`70 passed, 0 failed`)
- `npm run typecheck && npm run build && node scripts/sync-rules.cjs --check` → **PASS** (`0` errors, dual `dist/` parity, `29,963`-byte rules parity)




