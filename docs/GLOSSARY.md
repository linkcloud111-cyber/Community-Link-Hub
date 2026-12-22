# LinkCloud — Canonical Glossary & Single Source of Truth

This document defines **one canonical name, key, collection, and component** for every concept in LinkCloud. New code MUST use only the canonical identifiers below. Legacy aliases listed in the migration column are read safely for one release inside normalization helpers and stripped on write.

---

## 1. Site Settings (`settings/site` via `useSiteSettings()`)

Every React page and component MUST read global site configuration exclusively through `useSiteSettings()` (`src/contexts/SiteSettingsContext.tsx`), which provides real-time Firestore `onSnapshot` synchronization, `localStorage` caching, `loading`, `error`, `effectiveTheme`, and `refreshSettings()`. Non-React service modules (`src/lib/auth.ts`, `src/lib/firestore.ts`) use internal helper `getSiteSettings()`.

### 1.1 Website Identity & Branding
| Concept | Canonical Key | Type | Retired / Migrated Legacy Aliases |
| :--- | :--- | :--- | :--- |
| Website Name | `siteName` | `string` | — |
| Site Tagline | `siteTagline` | `string` | — |
| Site Description | `siteDescription` | `string` | — |
| Navbar Header Title | `headerTitle` | `string` | — |
| Brand Logo URL | `logoUrl` | `string` | `siteLogo`, `footerLogo` |
| Favicon URL | `faviconUrl` | `string` | `favicon` |
| Primary Brand Color | `primaryColor` | `string` (Hex `#RRGGBB`) | — |
| Website Theme Mode | `websiteTheme` | `"light" \| "dark" \| "system"` | `theme` |
| Maintenance Mode | `maintenanceMode` | `boolean` | — |
| Maintenance Notice | `maintenanceMessage` | `string` | — |
| Hero Title | `heroTitle` | `string` | — |
| Hero Subtitle | `heroSubtitle` | `string` | — |
| Search Placeholder | `searchPlaceholder` | `string` | — |
| Hero CTA Text | `heroButtonText` | `string` | — |
| Hero CTA Link | `heroButtonLink` | `string` | — |
| Footer Description | `footerDescription` | `string` | — |
| Copyright Notice | `copyrightText` | `string` | — |

### 1.2 Homepage Section Toggles
`heroSectionEnabled`, `featuredGroupsEnabled`, `latestGroupsEnabled`, `popularGroupsEnabled`, `popularCategoriesEnabled`, `popularPlatformsEnabled`, `statisticsSectionEnabled`, `faqSectionEnabled`, `footerEnabled`

### 1.3 Contact & Social Information
| Concept | Canonical Key | Retired Legacy Aliases |
| :--- | :--- | :--- |
| Official Contact Email | `officialContactEmail` | — |
| Support Email | `supportEmail` | `contactEmail` |
| Support Mobile | `supportMobile` | — (normalized E.164 `+91XXXXXXXXXX`) |
| WhatsApp Contact Number | `whatsappContactNumber` | — (normalized E.164 `+91XXXXXXXXXX`) |
| Street / Office Address | `businessAddress` | — |
| City / District / State / PIN / Country | `city`, `district`, `state`, `pinCode`, `country` | — |
| Official Website URL | `officialWebsiteUrl` | — |
| Office Hours | `officeHours` | — |
| Visibility Switches | `showCompleteContactSection`, `showContactOnContactPage`, `showContactInFooter`, `showContactEmail`, `showSupportEmail`, `showPhoneNumber`, `showWhatsAppContact`, `showAddress`, `showOfficialWebsite`, `showOfficeHours` | — |
| Official Social URLs | `whatsappUrl`, `telegramUrl`, `youtubeUrl`, `instagramUrl`, `facebookUrl`, `linkedinUrl`, `twitterUrl`, `redditUrl`, `githubUrl` | — |

### 1.4 SEO Metadata
`metaTitle`, `metaDescription`, `metaKeywords`, `canonicalUrl`, `ogTitle`, `ogDescription`, `ogImage`, `twitterCardTitle`, `twitterCardDescription`, `twitterCardImage`, `structuredDataJson`, `allowIndexing`, `googleSiteVerification`

### 1.5 System & Feature Toggles & Limits
| Concept | Canonical Key | Retired / Migrated Legacy Aliases |
| :--- | :--- | :--- |
| Community Submission Mode | `submissionMode` (`"closed" \| "signin" \| "public"`, default `"signin"`) | *(read-only migration fallback: `allowPublicSubmissions`, `submissionsEnabled`)* |
| Submissions Closed Notice | `submissionsClosedMessage` | — |
| Blocked Submission Emails / Domains | `blockedSubmissionEmails` (`string[]`) | — |
| Auto-Approve New Groups | `autoApproveGroups` | `requireApproval` (inverted), `requireGroupApproval` |
| Require Group Logo | `requireGroupLogo` | — |
| Group Input Limits | `groupNameMaxLength`, `groupTaglineMaxLength`, `groupDescriptionMaxLength`, `groupRulesMaxLength`, `maxTagsPerGroup` | `groupMaxTags` |
| Auth & Registration | `userRegistrationEnabled`, `googleLoginEnabled`, `emailLoginEnabled`, `mobileOtpLoginEnabled` | — |
| Feature / Community Modules | `favoritesEnabled`, `reportSystemEnabled`, `complaintSystemEnabled`, `contactFormEnabled`, `announcementsEnabled`, `searchEnabled`, `publicDirectoryEnabled`, `profileEditingEnabled` | `enableGroupDirectory`, `enableContactPage`, `enableComplaintPage` |
| Group Location Privacy Switch | `showGroupLocation` (`boolean`, default `true`) | — |
| Directory Filter Toggles (`filterSettings.*`) | `categoryFilterEnabled`, `platformFilterEnabled`, `contentTypeFilterEnabled`, `languageFilterEnabled`, `stateFilterEnabled`, `districtFilterEnabled`, `cityFilterEnabled`, `linkStatusFilterEnabled`, `featuredFilterEnabled`, `popularFilterEnabled`, `newestFilterEnabled` | `verifiedFilterEnabled`, `approvalStatusFilterEnabled` |
| Cloudinary Media Settings (`cloudinarySettings`) | `cloudinarySettings.{enabled, cloudName, uploadPreset, apiKey, assetFolder, maxFileSizeMb, allowedFormats}` | `cloudinaryCloudName`, `cloudinaryUploadPreset` |

---

## 2. Firestore Collections

| Concept | Canonical Collection Path | Retired / Legacy Alias |
| :--- | :--- | :--- |
| Groups | `groups/{groupId}` | — |
| Group Submitter Ownership | `groupOwnership/{groupId}` | — |
| User Profiles | `users/{uid}` | — |
| Webmaster Roles | `webmaster/{uid}` | — |
| Site Settings | `settings/site` | — |
| Locations Cache Sync Marker | `settings/locations_meta` | — |
| Email Lookup Index | `emailIndex/{emailLower}` | — |
| Mobile Lookup Index | `mobileIndex/{digitsOrCanonical}` | — |
| Taxonomy Collections | `categories`, `platforms`, `contentTypes`, `languages` | — |
| Locations | `states`, `districts`, `cities` | — |
| Safety & Support | `reports`, `contacts`, `complaints` | — |
| Account Operations | `deletionRequests`, `emailChangeRequests` | — |
| Engagement | `favorites`, `notifications` | — |
| Editorial Content | `announcements`, `cms_pages`, `cms_drafts`, `faqs`, `help_articles` | `settings/staticPages` |
| Search Telemetry | `search_analytics` | — |
| Admin Audit Trail | `audit_logs` | `auditLogs` *(retired for writes; legacy read-only archival view only)* |
| Auth Security Logs | `auth_event_logs` | `auth_logs` *(retired for writes; merged into `auth_event_logs`)* |
| Transactional Mail Audit Log | `mail_logs` | — |
| Submission Rate-Limit Buckets | `submissionRateLimits/{key}` | — |

---

## 3. Canonical Document Fields & Formats

- **Group Owner UID:** `submittedBy` (retires `submitterUid` and `userId`; backward-compatible reader helper `getGroupOwnerUid()` kept for legacy documents).
- **Submitter Type:** `submitterType: "visitor" | "user"` (`"visitor"` stores `submittedByName` / `submittedByEmail` strictly in private `groupOwnership/{groupId}`, never on public `groups/{groupId}`).
- **Indian Mobile Number (`PhoneInput`):**
  - Stored / API format: canonical E.164 `"+91XXXXXXXXXX"` (`^[6-9]\d{9}$` digits).
  - UI display format: `"+91 XXXXX XXXXX"`.
  - Public Group Phone Opt-In: `users.showPhonePublicly` (`boolean`, requires `phoneVerified === true`) -> synced to `groups.publicContactPhone` (never exposing `submittedByPhone`).
- **Full Name (`FullNameInput`):**
  - Supports Unicode letters (`\p{L}`) and combining marks (`\p{M}`) alongside Latin ASCII uppercased (`FIRST LAST`), collapsed whitespace, trimmed, allowing only `.` and `'`.
- **Canonical Group Link Status (`linkStatus`):**
  - Stored / TypeScript union: lowercase `"active" | "inactive" | "unknown"` (never write capitalized `"Active"`; legacy values normalized via `.toLowerCase()`).
- **Public Group Redaction (`sanitizePublicGroup`):**
  - `src/lib/firestore.ts` strips private submitter metadata (`submittedByEmail`, `submittedByName`, `submittedByPhone`) from public group reads while keeping `publicContactPhone` when explicitly opted in.
- **Legacy Tag Normalization & Trimming:**
  - `normalizeLegacyTagsArray` and `trimTagsInputToMax` (`src/lib/group-validation.ts`, `"Auto-trim to max tags"` action in `dashboard-edit.tsx` / `admin-groups.tsx`) normalize dirty/oversized legacy `tags` arrays cleanly on read and editing.
- **Webmaster Identity Resolution (`src/lib/webmaster-config.ts`):**
  - Authoritative checks: `webmaster/{uid}` (`role: "webmaster"`, `active: true`), Firebase Custom Claims (`role === "webmaster"`), `users/{uid}` (`role === "webmaster"`, `status === "active"`), and server `WEBMASTER_UID` / `BOOTSTRAP_ACCOUNT_UID` env vars (`ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK` is opt-in only and defaults to `false`).

---

## 4. Canonical Shared UI Components, Hooks & Routes

- **Site Settings Provider & Hooks:** `SiteSettingsProvider`, `useSiteSettings`, and `useSubmissionMode` (`src/contexts/SiteSettingsContext.tsx`)
- **Directory Filter Hook & Location Helpers:** `useDirectoryFilters` (`src/hooks/useDirectoryFilters.ts`), `formatLocation`, `formatPublicGroupLocation`, `computeDirectoryAvailableLocations`, and `isLocationOptionDisabled` (`src/lib/location-utils.ts`)
- **Group Location Display Component:** `GroupLocationLine` (`src/components/group-location-line.tsx`) — single renderer enforcing `showGroupLocation`, directory location filter switches, and disabled-location masking; forms list all locations (`states` + `includeDisabled = true`) while public directory views use `activeStates`.
- **Admin Shell Chrome & Tab Bar:** `AdminShell`, `AdminTabBar`, `AdminCard`, `AdminRow`, `AdminFilterPills`, `AdminField`, `AdminActionButton` (`src/components/admin/AdminConsoleUI.tsx`) — retires `src/components/admin-nav.tsx`.
- **Admin Settings Deep-Link & Maintenance Anchor:** `/webmaster/settings?tab=general|appearance|homepage|hero-footer|contact|seo|integrations|system` + `#webmaster-maintenance`
- **Change Email Modal:** `ChangeEmailModal` (`src/components/dashboard/ChangeEmailModal.tsx`) — retires `src/components/profile/ChangeEmailModal.tsx` and `src/services/emailChangeService.ts`.
- **Phone Input:** `PhoneInput` (`src/components/ui/phone-input.tsx`)
- **Full Name Input:** `FullNameInput` (`src/components/ui/full-name-input.tsx`)
- **Admin Routes (`ADMIN_SHELL_PATHS`):** All `/webmaster/*` and `/admin/*` pages, including `/webmaster/my-groups`, render inside `AdminShell` without duplicate public `AppChrome`/`Footer`.

---

## 5. Webmaster Settings Reset (`Restore Default Settings`)

- **Manifest Module (Single Source of Truth):** `src/lib/reset-manifest.ts` (`SETTINGS_RESET_MANIFEST`, `RESET_GROUP_DEFINITIONS`, `TIER3_PROTECTED_SITE_SETTINGS_KEYS`, `TIER1_ALLOWLISTED_STORAGE_KEYS`, `RESET_CONFIRMATION_PHRASE`)
- **Reset API Endpoint:** `POST /api/admin/settings/reset` (Cloudflare Pages Function `functions/api/admin/settings/reset.ts` + Node dev server `handleAdminSettingsResetRequest` in `src/server/admin-api.ts`)
- **Default-Checked Tier 2 Groups (`30` keys):** `identity_branding` (`8`), `hero_footer` (`7`), `homepage_sections` (`9`), `directory_filters` (`filterSettings`), `submission_limits` (`5`)
- **Opt-In Groups (Unchecked by Default):** `seo_defaults` (`9` keys), `feature_toggles` (`8` keys), plus standalone `submissionMode` (`"signin"`) when `includeSubmissionMode: true`
- **Tier 3 Protected Fields (`46` keys):** Auth/registration/login switches (`userRegistrationEnabled`, `googleLoginEnabled`, `emailLoginEnabled`, `mobileOtpLoginEnabled`), maintenance (`maintenanceMode`, `maintenanceMessage`), moderation switches (`autoApproveGroups`, `requireGroupLogo`, `blockedSubmissionEmails`, `submissionsClosedMessage`), domain/indexing SEO (`canonicalUrl`, `allowIndexing`, `googleSiteVerification`, `structuredDataJson`), all `22` contact/visibility keys, all `9` social URLs, and `cloudinarySettings`
- **Confirmation Phrase:** `"RESTORE DEFAULT SETTINGS"`
- **Idempotency Token:** `operationId` (`op_<timestamp>_<random>`) anchored on completion at `audit_logs/reset_<operationId>`
- **Audit Action Labels:** `"Settings Restored"` (completed) and `"Settings Reset Failed"` (partial/failed attempt) in canonical `audit_logs`

---

## 6. Public SEO, Edge SSR, Taxonomy & Auth Action Concepts

- **Edge SEO Middleware (`functions/_middleware.ts` + `src/lib/edge-seo.ts`):** Pure string-based Cloudflare Pages Edge SSR layer invoking `buildEdgeSeoForRequest` and `injectEdgeSeoIntoHtml` (using Edge REST reads via `FIREBASE_SERVICE_ACCOUNT_KEY` + cache snapshot `dir:snapshot:v3`). Emits per-route `<title>`, `<meta name="description">`, `<link rel="canonical">`, Open Graph/Twitter tags (`og-default.png` default), unified `<script type="application/ld+json">`, `#root` fallback HTML with single `<h1>`, and real HTTP `404` + `X-Robots-Tag: noindex, nofollow` on missing/unknown routes. Never requires `HTMLRewriter`.
- **Canonical Production Host (`CANONICAL_DEFAULT_ORIGIN`):** `"https://community-link-hub.pages.dev"` (or a verified custom origin from `settings/site.canonicalUrl`; legacy `linkcloud.in` is banned). Root canonical always carries trailing `/` (`https://community-link-hub.pages.dev/`).
- **Indexable Taxonomy Hubs (`DirectoryLanding` at `/category/:slug`, `/platform/:slug`, `/state/:slug`, `/district/:slug`):** Clean parameterless landing routes sharing `DirectoryLanding` (`src/pages/directory-landing.tsx`) and `MIN_INDEXABLE_GROUPS = 3`. Hubs with `>= 3` active approved groups are `index, follow` and listed in `/sitemap.xml`; hubs with `0–2` groups are `noindex, follow`; disabled or unknown hubs render not-found (`404` at edge). Legacy query routes like `/groups?category=...` canonicalize to their matching clean hub.
- **Unified JSON-LD Schema Builders (`src/lib/seo-head-core.ts`):**
  - `toSchemaIsoDate` — real ISO timestamp helper (returns `undefined` if missing; never synthesizes `new Date()`).
  - `buildHomePageJsonLd` — `BreadcrumbList` + conditional `FAQPage` (shared by `home.tsx` and Edge SSR).
  - `buildCollectionPageJsonLd` — `CollectionPage` + `ItemList` + `BreadcrumbList` (shared by `groups.tsx`, `directory-landing.tsx`, and Edge SSR).
  - `buildGroupDetailJsonLd` — sanitized `WebPage` (`about`, `primaryImageOfPage`, real `datePublished`/`dateModified`) + 4-step `BreadcrumbList` ending at `/groups/:id` via `/category/:slug`.
  - `buildBreadcrumbJsonLd` — shared multi-step breadcrumb builder (used across static/help/FAQ/directory/detail routes).
- **Keyword Program & Draft-Only Content Builders (`docs/SEO_KEYWORD_MAP.md`, `src/lib/cms-schema.ts`, `src/server/cms-core.ts`):**
  - 1:1 keyword-to-route mapping (`EN` + `Hindi/Hinglish` non-affiliated directory intents).
  - `buildSeoGuideHelpDrafts` (5 `help_articles` drafts) and `buildSeoBilingualFaqDrafts` (4 `faqs` drafts) seeded strictly with `status: "draft"` only when `includeSeoDrafts: true` is passed to `handleAdminCmsAutoSeed`.
- **Auth Action Handler (`AcctMgmtPage` at `/acctmgmt`, aliases `/verify-handler`, `/email-action`):**
  - Single-entrypoint Firebase/custom email action processor enforcing `Referrer-Policy: no-referrer` + `<meta name="referrer" content="no-referrer">`, address-bar scrubbing of `oobCode`/`token`/`reqId`/`apiKey` via `history.replaceState`, and read-only inspection (`inspectAccountAction`) before explicit confirmation.
  - `VerifyEmailPage` (`/verify-email`) forwards any `?oobCode=`, `?token=`, `?reqId=`, or action `mode` directly to `/acctmgmt` without premature `applyActionCode`.

---

## 7. Identity, Email Infrastructure, Signed Media & Location Requests (F1–F8)

- **User ID (`accountUid`):** Single canonical identifier reused as the user's `"username"` (e.g., `linkcloud101+`), allocated via `counters/userSequence` and indexed in `accountUidRegistry/{accountUid}`. Accepted directly alongside Gmail and `+91` mobile at sign-in and supported by the anti-enumeration Forgot User ID flow (`/api/auth/recover-username`). No second `username` field exists.
- **Shared Auth Policy (`src/lib/auth-policy.ts`):** Single source of truth for TTLs and limits: `5m` link/OTP TTL (`EMAIL_ACTION_LINK_TTL_MS`), `60s` resend cooldown (`RESEND_COOLDOWN_MS`), `5` failed password attempts in `15m` -> `15m` account lock, `5/hr` cap per action prefix, `4h` unverified account cleanup grace period (`UNVERIFIED_CLEANUP_MS`), `7d` deletion-rejection cooldown, `90d` suspension preset, strict Gmail validation, dot-stripped `canonicalGmailKey`, strong password check, and `18+` DOB check.
- **Durable Auth Throttle (`authThrottle` collection, `src/lib/auth-throttle.ts`):** Server-only Firestore collection storing per-account lockout counters and hourly rate-limit buckets across isolates and restarts (`allow read, write: if false`).
- **Unified Mail Core (`src/lib/mail-core.ts`):** Single transactional mail engine supporting strict single-provider routing (`emailProvider`: `"resend" | "mailjet" | "off"`, zero silent fallback). Firebase Auth's native sign-up verification and password reset emails remain separate (custom SMTP OFF).
- **Email Quotas & Idempotency (`emailQuota`, `emailIdempotency`):** Server-only Firestore collections tracking daily/monthly provider send counters (with `70%` / `85%` / `90%` alerts), the Webmaster daily test email cap (`3/day`), and deterministic idempotency keys (`allow read, write: if false`).
- **Managed Email Templates (`emailTemplates` collection, `src/lib/email-design.ts`):** Webmaster-only collection storing overrides for the `11` editable account lifecycle templates (`reg`, `email`, `mobile`, `reset`, `username`, `del`, `pwupd`, `delrej`, `susp`, `ban`, `react`), validated against the `46`-variable allowlist, `150`/`6000`-char limits, balanced `{{}}`, and zero `<script>` tags. Static HTML/TXT previews are generated offline into `docs/email-preview/` via `scripts/render-email-previews.cjs`.
- **Signed Cloudinary Media Flow (`src/server/media-core.ts`, `/api/media/{sign,delete,usage}`):** Strictly `₹0` Cloudinary-only media pipeline (Firebase Storage removed completely). Files stay as local Blob previews until form submit, then obtain a short-lived server-signed SHA-1 upload token (`1 MB` avatar / `2 MB` group logo) and upload directly from the browser to Cloudinary. Old assets are tracked by `publicId` and destroyed on replace, remove, group deletion, or user deletion.
- **`turnstileGrant` & `mediaState` Collection:** Server-only Firestore collection (`allow read, write: if false`) caching Cloudinary Admin API usage (`15m` TTL), `24h` quota warning deduplication markers, and single-use IP-bound Turnstile upload grants (`turnstileGrant`) issued for public visitor group submissions.
- **`uploadsPaused` (Emergency Upload Pause):** Boolean kill switch in `settings/site.cloudinarySettings` (managed in `Settings & SEO -> Cloudinary`) that immediately rejects new `/api/media/sign` requests and auto-flips to `true` when Cloudinary monthly credit usage hits `90%`.
- **Custom City Requests (`cityRequests` collection, `CityRequestInline`):** Server-created (`allow create: if false`) queue populated exclusively via rate-limited `POST /api/locations/request-city` (`8/hr` member / `5/hr` IP, deduplicated per `State > District > City`). Webmasters approve (creating or enabling the city) or reject (with reason) inside `Webmaster -> Locations -> City Requests`.
- **Group Card Location (`settings/site.showGroupLocation`):** Single Webmaster toggle controlling public visibility of location lines on group cards, group detail pages, and Edge SSR `group_detail` fallback HTML (`src/lib/edge-seo.ts`).

---

## 8. Pack N Additions (Turnstile Diagnostics & FAQ Seed Marker)
- **`TURNSTILE_SITEVERIFY_URL` (`src/lib/submission-availability.ts`):** Single shared constant for Cloudflare's official verification endpoint `https://challenges.cloudflare.com/turnstile/v0/siteverify` (reused by `group-validation.ts` and `functions/api/admin/turnstile/check-secret.ts`; fixes the legacy URL missing `/v0/`).
- **`mail_state/turnstile_diagnostics`:** Server-only Firestore document (`allow read, write: if false`) storing sanitized 24-hour rolling outcome counters from server-side Turnstile `v0/siteverify` checks (never stores tokens, IPs, secrets, or PII). Surfaced via `/api/admin/readiness` inside `TurnstileCheckPanel`.
- **`seedMarkers/default_faqs_v1`:** Server-only metadata marker (`allow read, write: if false`) tracking initial seed completion and latest auto-recreation metadata (`lastRecreatedAt`, `lastRecreatedIds`, `lastRecreatedCount`). On every verified-webmaster `Settings > FAQs` load, `seedDefaultFaqsIfNeeded` checks all 25 stable default IDs (`default-faq-001`..`default-faq-025`), atomically recreates any missing default as `draft` + `enabled: true`, logs `FAQ Default Auto-Seed Recreated` to `audit_logs`, and never touches existing or custom FAQs.


