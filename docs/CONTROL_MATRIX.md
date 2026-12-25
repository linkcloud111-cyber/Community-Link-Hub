# LinkCloud Control Matrix (G1)

Single-source-of-truth inventory of every route, navigation entry, member dashboard tab, Webmaster console tab, Settings & SEO sub-tab, and all **99** `DEFAULT_SITE_SETTINGS` keys + **11** `DEFAULT_FILTER_SETTINGS` keys (`settings/site`).

**Canonical origin:** `https://community-link-hub.pages.dev`  
**Single settings provider:** `SiteSettingsProvider` (`artifacts/linkcloud/src/contexts/SiteSettingsContext.tsx`)  
**Settings persistence endpoint:** `POST /api/admin/settings` (writes `settings/site` + `audit_logs`)  
**Settings restore endpoint:** `POST /api/admin/settings/reset` (manifest in `artifacts/linkcloud/src/lib/reset-manifest.ts`; requires exact confirmation phrase `RESET LINKCLOUD SETTINGS` + `operationId`)

---

## 1. Application Routes (`artifacts/linkcloud/src/App.tsx`)

| Area | Route(s) | Role | Edge SEO / Crawling | Verification |
| :--- | :--- | :--- | :--- | :--- |
| Home | `/` | Public | `index, follow` (`503` in `maintenanceMode`) | `test-edge-middleware`, `test-browser-seo`, `G5` |
| Directory | `/groups` | Public (gated by `publicDirectoryEnabled`) | `index, follow` | `test-edge-middleware`, `G5` |
| Taxonomy & Geo Hubs | `/category/:slug`, `/platform/:slug`, `/state/:slug`, `/district/:slug` | Public (gated by `filterSettings.*`) | `index, follow` if `>= MIN_INDEXABLE_GROUPS` (3); else `noindex` | `test-seo-keyword-drafts`, `test-edge-middleware` |
| Group Detail | `/groups/:id` | Public (approved & non-hidden only) | `index, follow` for approved active; `404` if missing | `test-edge-middleware`, `test-structured-data` |
| Auth & Action Handler | `/login`, `/register`, `/verify-email`, `/acctmgmt`, `/email-action`, `/verify-handler` | Public / Member | `noindex, nofollow`, `Referrer-Policy: no-referrer` on action routes | `test-acctmgmt-auth-handler`, `test-auth-responsive-a11y-l9` |
| Editorial & Legal CMS | `/about`, `/faq`, `/help`, `/privacy`, `/terms`, `/dmca`, `/disclaimer` | Public | `index, follow` when published / static | `test-gap-closure-sitemap-cms`, `test-browser-seo`, `P5` |
| Contact & Grievance | `/contact`, `/complaint` (optional CMS-editable intro/blocks/SEO via `contact` / `complaint` slugs) | Public (gated by `contactFormEnabled` / `complaintSystemEnabled`) | `index, follow` when form enabled & not CMS-`noIndex` | `test-control-matrix-g1`, `P5`, `G5` |
| Public Submission | `/submit` | Public / Member (by `submissionMode`) | `noindex, nofollow` (also disallowed in `robots.txt`) | `test-submission-modes`, `G2` |
| Member Dashboard | `/dashboard` and `/dashboard/{groups,saved,profile,settings,security,notifications,messages,activity,help,complaint}` plus legacy aliases (`/my-groups`, `/profile`, `/settings`, `/submitted-groups`, `/my-submitted-groups`, `/my-profile`, `/profile-settings`, `/change-password`, `/account-security`, `/favorites`, `/notifications`) | Authenticated verified member (or Webmaster) | `noindex, nofollow` | `test-account-flows-f4`, `test-all-panels-integration` |
| Member Group Forms | `/dashboard/submit`, `/dashboard/edit/:id` | Authenticated verified member | `noindex, nofollow` | `G2`, `test-all-panels-integration` |
| Webmaster Console | `/webmaster/login`, `/webmaster` (and `/webmaster/{dashboard,groups,submissions,users,categories,taxonomy,locations,reports,links,contacts,complaints,grievances,notifications,settings,announcements,security,change-password,my-groups}` plus `/admin/*` aliases) | Webmaster only (`webmasterOnly`) | `noindex, nofollow`; bypasses `maintenanceMode` UI | `test-account-webmaster-l7-l8`, `test-3-identity-authorization` (live) |
| Fallback | `*` (`NotFound`) | Public | HTTP `404`, `noindex, nofollow` | `test-edge-middleware`, `G1` |

---

## 2. Member Dashboard Navigation (`DashboardSidebar` — 12 Entries)

Defined in `artifacts/linkcloud/src/components/dashboard/DashboardSidebar.tsx`:

| Group | Tab Key | Label | Gate / Visibility |
| :--- | :--- | :--- | :--- |
| Main | `overview` | Overview | Always shown |
| Main | `my-groups` | My Groups | Always shown |
| Main | `favorites` | Saved Groups | Hidden when `favoritesEnabled === false` |
| Main | `notifications` | Notifications | Always shown |
| Main | `messages` | Messages | Always shown (read existing replies even if form disabled) |
| Main | `activity` | Activity | Always shown (`auth_event_logs` for `uid`) |
| Account | `profile` | Profile | Always shown (edit form gated by `profileEditingEnabled`) |
| Account | `security` | Security | Always shown (password, email change, mobile OTP, delete account) |
| Account | `settings` | Settings | Always shown (notification & privacy preferences; theme toggle lives in header via `ThemeToggleButton` / `lc_user_theme_preference`) |
| Account | `connected-accounts` | Connected Accounts | Always shown (Google link status) |
| Support | `help` | Help & Guides | Always shown |
| Support | `messages` | Contact Webmaster | Hidden when `contactFormEnabled === false` (wired in G1) |
| Support | `complaint` | Report a Problem | Hidden when `complaintSystemEnabled === false` (wired in G1) |

---

## 3. Webmaster Console Tabs (`AdminConsoleUI.tsx` — 9 Primary Tabs)

1. `overview` — Overview (`/webmaster`, stats, platform chart, recent queues)
2. `groups` — Groups (`/webmaster/groups`, moderation queue, approve/reject/hide/delete, link checks)
3. `users` — Users (`/webmaster/users`, list, suspend/ban/reactivate/delete, reject deletion, throttle unlock, username backfill dry-run/apply)
4. `categories` — Taxonomy (`/webmaster/categories`, categories, platforms, content types, languages, icon/color tokens)
5. `locations` — Locations (`/webmaster/locations`, states, districts, cities, pending `cityRequests` queue)
6. `reports` — Reports (`/webmaster/reports`, broken link & abuse reports)
7. `contacts` — Contacts & Complaints (`/webmaster/contacts`, contact messages & grievance inbox)
8. `notifications` — Broadcasts (`/webmaster/notifications`, broadcast notifications & `EmailTemplatesStudio` for managed transactional emails, queue & retry)
9. `settings` — Settings & SEO (`/webmaster/settings`, 15 sub-tabs below)

---

## 4. Settings & SEO Sub-Tabs (`admin-settings.tsx` — 15 Sub-Tabs)

| # | Sub-Tab Key | Label | Storage / API | Saves via Global Save? |
| :- | :--- | :--- | :--- | :--- |
| 1 | `general` | General & Branding | `settings/site` (`POST /api/admin/settings`) | Yes |
| 2 | `homepage` | Homepage | `settings/site` | Yes |
| 3 | `announcements` | Announcements | `announcements/*` (`POST /api/admin/announcements`) | Separate CRUD |
| 4 | `security` | Security | Auth/account security controls | Separate |
| 5 | `aboutHelp` | About & Help | `cms_pages/{about,help,faq,contact,complaint}` & `help_articles/*` | Separate CRUD |
| 6 | `faq` | FAQ | `faqs/*` | Separate CRUD |
| 7 | `contactSocial` | Contact & Social | `settings/site` | Yes |
| 8 | `legal` | Legal Pages | `settings/cms_*` (Privacy, Terms, DMCA, Disclaimer) | Separate CRUD |
| 9 | `seo` | SEO & Meta | `settings/site` | Yes |
| 10 | `system` | System & Features | `settings/site` | Yes |
| 11 | `filters` | Directory Filters | `settings/site` (`filterSettings`) | Yes |
| 12 | `analytics` | Analytics | `visitor_stats/*`, `search_logs/*` (read-only) | Read-only |
| 13 | `auditLog` | Audit Log | `audit_logs/*` (read-only) | Read-only |
| 14 | `cloudinary` | Cloudinary Media | `settings/site` (`cloudinarySettings`) + `/api/media/usage` + `/api/admin/readiness` | Yes |
| 15 | `email` | Email & Quotas *(added in G1)* | `settings/site` (`emailProvider`, `emailQuotaSettings`) + `/api/admin/readiness` | Yes |

---

## 5. All 99 `DEFAULT_SITE_SETTINGS` Keys (`settings/site`)

**Restore-default tier legend** (from `src/lib/reset-manifest.ts`):
- `Tier 2` — Resettable via `POST /api/admin/settings/reset` when its group is checked.
- `Opt-in` — Resettable only when `includeSubmissionMode: true`.
- `Tier 3 (Protected)` — Never overwritten by settings reset (must be edited explicitly).

### 5.1 General & Branding (17 keys)

| Key | Sub-Tab | Default | Reset Tier | Client / Server Effect | Test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `siteName` | `general` | `"LinkCloud"` | Tier 2 | Navbar, footer, emails, SEO titles, JSON-LD | `test-settings-registry`, `G1` |
| `siteTagline` | `general` | `"India's Community Link Directory"` | Tier 2 | Brand subtitle & metadata fallback | `test-settings-registry`, `G1` |
| `siteDescription` | `general` | *(directory description)* | Tier 2 | Meta description & footer fallback | `test-settings-registry`, `G1` |
| `headerTitle` | `general` | `""` | Tier 2 | Optional navbar display override for `siteName` | `G1` |
| `logoUrl` | `general` | `""` | Tier 2 | Header/footer/email brand mark URL | `G1` |
| `faviconUrl` | `general` | `""` | Tier 2 | Dynamic `<link rel="icon">` override | `G1` |
| `primaryColor` | `general` | `"#3b82f6"` | Tier 2 | CSS `--primary` accent injection | `test-settings-behavior`, `G1` |
| `heroTitle` | `homepage` | `"Discover & Join Indian Communities"` | Tier 2 | Home H1 headline (no unverifiable superlative) | `G1`, `P5` |
| `heroSubtitle` | `homepage` | *(dynamic `{states}/{categories}/{platforms}`)* | Tier 2 | Home hero lead copy | `G1` |
| `searchPlaceholder` | `homepage` | `"Search communities by keyword..."` | Tier 2 | Home/directory search input placeholder | `G1` |
| `heroButtonText` | `homepage` | `"Explore Groups"` | Tier 2 | Primary hero CTA text | `G1` |
| `heroButtonLink` | `homepage` | `"/groups"` | Tier 2 | Primary hero CTA target path | `G1` |
| `footerDescription` | `general` | `"Discover and join public online communities across India on WhatsApp, Telegram, Discord, and more."` | Tier 2 | Footer brand blurb (no superlative) | `G1`, `P5` |
| `copyrightText` | `general` | `"© 2026 LinkCloud. Built for Indian Communities."` | Tier 2 | Footer legal line | `G1` |
| `themePolicy` | `general` | `{ mode: "system", locked: false }` | Tier 2 | Canonical site theme policy (`system` / `light` / `dark` + `locked` flag); migrated from legacy `websiteTheme`/`theme`/`themeLocked` | `H1`, `test-settings-registry`, `G5`, `test-responsive-a11y` |
| `maintenanceMode` | `system` | `false` | Tier 3 (Protected) | Client pauses non-webmaster routes; Edge SEO returns HTTP `503` + `Retry-After: 3600` + `no-store` (404 for unknown); blocks `groups/submit`, `contacts/submit`, `complaints/submit`, `reports/submit`, `profile/sync-phone`, `profile/sync-display-name`, `locations-core` `submitCityRequest` with `503` for non-webmasters; suppresses sitemap. **Must be `false` at launch.** | `G1`, `G2`, `G3` |
| `maintenanceMessage` | `system` | *(scheduled upgrades copy)* | Tier 3 (Protected) | Displayed on maintenance screen & `503` API/Edge responses | `G1`, `G2` |

### 5.2 Contact Info & Visibility (22 keys — all Tier 3 Protected)

| Key | Sub-Tab | Default | Effect |
| :--- | :--- | :--- | :--- |
| `officialContactEmail` | `contactSocial` | `""` | Primary public contact address (hidden when blank) |
| `supportEmail` | `contactSocial` | `""` | Support/appeal email shown on blocked-account, email footer & contact pages |
| `supportMobile` | `contactSocial` | `""` | Optional phone number (hidden when blank) |
| `whatsappContactNumber` | `contactSocial` | `""` | Optional WhatsApp support number |
| `businessAddress` | `contactSocial` | `""` | Optional street address |
| `city` | `contactSocial` | `""` | Optional office city |
| `district` | `contactSocial` | `""` | Optional office district |
| `state` | `contactSocial` | `""` | Optional office state |
| `pinCode` | `contactSocial` | `""` | Optional PIN code |
| `country` | `contactSocial` | `"India"` | Default country label |
| `officialWebsiteUrl` | `contactSocial` | `""` | Optional official site URL displayed in contact card |
| `officeHours` | `contactSocial` | `""` | Optional support hours |
| `showContactEmail` | `contactSocial` | `true` | Toggles `officialContactEmail` visibility |
| `showSupportEmail` | `contactSocial` | `true` | Toggles `supportEmail` visibility |
| `showPhoneNumber` | `contactSocial` | `true` | Toggles `supportMobile` visibility |
| `showWhatsAppContact` | `contactSocial` | `true` | Toggles `whatsappContactNumber` visibility |
| `showAddress` | `contactSocial` | `true` | Toggles address block visibility |
| `showOfficialWebsite` | `contactSocial` | `true` | Toggles `officialWebsiteUrl` visibility |
| `showOfficeHours` | `contactSocial` | `true` | Toggles `officeHours` visibility |
| `showCompleteContactSection` | `contactSocial` | `true` | Master toggle for contact details card |
| `showContactInFooter` | `contactSocial` | `true` | Toggles contact info in global footer |
| `showContactOnContactPage` | `contactSocial` | `true` | Toggles contact details block on `/contact` |

### 5.3 Official Social Links & Channel Switches (11 keys — all Tier 3 Protected)

- `officialChannelsEnabled` (default `true`): Master toggle for the Official Channels block across Footer, Contact, About, JSON-LD `sameAs`, and Settings live preview (`social-channels.ts` / `OfficialChannelsBlock.tsx`).
- `officialChannelsVisibility` (default all 9 keys `true`): Per-channel visibility map (`whatsapp`, `telegram`, `youtube`, `instagram`, `facebook`, `linkedin`, `twitter`, `reddit`, `github`).
- `whatsappUrl`, `telegramUrl`, `youtubeUrl`, `instagramUrl`, `facebookUrl`, `linkedinUrl`, `twitterUrl`, `redditUrl`, `githubUrl` (default `""`): Blank by default (hidden until owner enters a valid `https://` URL matching that platform host); edited via `OFFICIAL_CHANNELS` iteration in `contactSocial`; rendered through `OfficialChannelsBlock` and JSON-LD `sameAs` only when master switch AND per-channel toggle are ON and URL validation passes.

### 5.4 Homepage Section Toggles (9 keys — all Tier 2, default `true`)

`heroSectionEnabled`, `featuredGroupsEnabled`, `latestGroupsEnabled`, `popularGroupsEnabled`, `popularCategoriesEnabled`, `popularPlatformsEnabled`, `statisticsSectionEnabled`, `faqSectionEnabled`, `footerEnabled` — edited in `homepage`; toggle the corresponding section on `/` (and `Footer` globally for `footerEnabled`).

### 5.5 Global SEO & Open Graph (13 keys)

| Key | Sub-Tab | Default | Reset Tier | Effect |
| :--- | :--- | :--- | :--- | :--- |
| `metaTitle` | `seo` | `"LinkCloud — India's Verified Community Link Directory"` | Tier 2 | Default `<title>` (client + Edge SSR) |
| `metaDescription` | `seo` | *(directory summary)* | Tier 2 | Default `<meta name="description">` |
| `metaKeywords` | `seo` | `""` | Tier 2 | Optional `<meta name="keywords">`; omitted completely when empty (Content check warns when non-empty) |
| `canonicalUrl` | `seo` | `""` | Tier 3 (Protected) | Optional verified canonical origin (legacy `linkcloud.in` rejected unless actively hosted there) |
| `ogTitle` | `seo` | `""` | Tier 2 | Optional `og:title` override; blank inherits `metaTitle` / page `<title>` |
| `ogDescription` | `seo` | `""` | Tier 2 | Optional `og:description` override; blank inherits `metaDescription` / page description |
| `ogImage` | `seo` | `""` | Tier 2 | Default `og:image` (falls back to `/og-default.png`) |
| `twitterCardTitle` | `seo` | `""` | Tier 2 | Optional `twitter:title` override; blank inherits `og:title` -> `metaTitle` |
| `twitterCardDescription` | `seo` | `""` | Tier 2 | Optional `twitter:description` override; blank inherits `og:description` -> `metaDescription` |
| `twitterCardImage` | `seo` | `""` | Tier 2 | Default `twitter:image` |
| `structuredDataJson` | `seo` | `WebSite` JSON-LD | Tier 3 (Protected) | Optional validated JSON-LD payload (there is no separate `structuredDataEnabled` boolean; `searchEnabled` toggles `SearchAction`) |
| `allowIndexing` | `seo` | `true` | Tier 3 (Protected) | When `false` (or `maintenanceMode === true`), pages emit `noindex, nofollow` and `/sitemap.xml` returns `404` (there is no separate `sitemapEnabled` boolean) |
| `googleSiteVerification` | `seo` | `""` | Tier 3 (Protected) | Emits `<meta name="google-site-verification">` when set |

### 5.6 System Master Toggles & Limits (23 keys)

| Key | Sub-Tab | Default | Reset Tier | Enforcement (Client + Server) | Test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `submissionMode` | `system` | `"signin"` | Opt-in | `"closed"` (403), `"signin"` (401 anon), `"public"` (Turnstile + rate limits) in `groups/submit.ts`, `groups-reports-api.ts`, `/submit` | `G2`, `test-submission-modes` |
| `submissionsClosedMessage` | `system` | `""` | Tier 3 (Protected) | Returned by `/api/groups/submit` (403) & displayed on `/submit` when `closed` | `G2` |
| `blockedSubmissionEmails` | `system` | `[]` | Tier 3 (Protected) | Blocks exact emails & `@domain` entries with `403` in public submissions | `G2` |
| `autoApproveGroups` | `system` | `false` | Tier 3 (Protected) | Auto-approves authenticated member submissions only; anonymous visitors ALWAYS stay `pending` | `G2` |
| `requireGroupLogo` | `system` | `false` | Tier 3 (Protected) | Requires non-empty `logoUrl` on submit (400 if missing) | `G2` |
| `groupNameMaxLength` | `system` | `100` | Tier 2 | Client + server `validateServerGroupSubmissionPayload` cap | `test-group-validation-security` |
| `groupTaglineMaxLength` | `system` | `120` | Tier 2 | Client + server cap | `test-group-validation-security` |
| `groupDescriptionMaxLength` | `system` | `500` | Tier 2 | Client + server cap | `test-group-validation-security` |
| `groupRulesMaxLength` | `system` | `1000` | Tier 2 | Client + server cap | `test-group-validation-security` |
| `maxTagsPerGroup` | `system` | `10` | Tier 2 | Client + server cap | `test-group-validation-security` |
| `userRegistrationEnabled` | `system` | `true` | Tier 3 (Protected) | Blocks `/register` & `provision-user` / `provision-phone-user` for new sign-ups (existing login still allowed) | `test-registration-security` |
| `googleLoginEnabled` | `system` | `true` | Tier 3 (Protected) | Shows/hides Google sign-in button & enforces on server | `test-auth-flows-l3-l6` |
| `emailLoginEnabled` | `system` | `true` | Tier 3 (Protected) | Shows/hides email/username password sign-in | `test-auth-flows-l3-l6` |
| `mobileOtpLoginEnabled` | `system` | `true` | Tier 3 (Protected) | Shows/hides `+91` Firebase Phone Auth OTP sign-in (10 SMS/day Spark quota) | `test-auth-flows-l3-l6` |
| `favoritesEnabled` | `system` | `true` | Tier 2 | Hides save buttons & `DashboardSidebar` Saved Groups | `G1` |
| `reportSystemEnabled` | `system` | `true` | Tier 2 | Hides report trigger; `POST /api/reports/submit` returns `403` when `false` | `G1` |
| `complaintSystemEnabled` | `system` | `true` | Tier 2 | Hides `/complaint` CTA & `DashboardSidebar` link; `POST /api/complaints/submit` returns `403` | `G1` |
| `contactFormEnabled` | `system` | `true` | Tier 2 | Hides `/contact` form & `DashboardSidebar` link; `POST /api/contacts/submit` returns `403` | `G1` |
| `announcementsEnabled` | `system` | `true` | Tier 2 | Hides `AnnouncementBanner`; `GET /api/announcements` returns `{ announcements: [], disabled: true }` | `G1` |
| `searchEnabled` | `system` | `true` | Tier 2 | Hides search UI; `POST /api/telemetry/search-query` skips `search_logs` write | `G1` |
| `publicDirectoryEnabled` | `system` | `true` | Tier 2 | Hides public directory listing | `G1` |
| `profileEditingEnabled` | `system` | `true` | Tier 2 | Disables member profile editing; `profile/sync-phone` & `profile/sync-display-name` return `403` | `G1`, `G3` |
| `showGroupLocation` | `system` | `true` | Tier 2 | Toggles location badges on group cards & detail pages | `G1` |

### 5.7 Composite & Integration Objects (4 keys)

| Key | Sub-Tab | Default | Reset Tier | Effect | Test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `filterSettings` | `filters` | 11 booleans (all `true`, see §6) | Tier 2 | Controls directory filter controls & `/category`/`/platform`/`/state`/`/district` sitemap emission | `test-location-and-filters`, `G1` |
| `cloudinarySettings` | `cloudinary` | `{ enabled: false, maxFileSizeMb: 2, allowedFormats: ["jpg","jpeg","png","webp"], uploadsPaused: false, warningThresholdPct: 70, criticalThresholdPct: 85, autoPauseThresholdPct: 90, ... }` | Tier 3 (Protected) | Non-secret Cloudinary config & quota kill-switch thresholds (`CLOUDINARY_API_SECRET` stays server-only) | `test-media-f5` |
| `emailProvider` | `email` | `"resend"` | Tier 3 (Protected) | Single active transactional relay (`"resend"` \| `"mailjet"` \| `"off"`); zero silent fallback | `test-mail-core-f2`, `G1` |
| `emailQuotaSettings` | `email` | `{ resendDailyCap: 100, resendMonthlyCap: 3000, mailjetDailyCap: 200, mailjetMonthlyCap: 6000, safetyReservePercent: 90 }` | Tier 3 (Protected) | Free-tier safety caps enforced before relay sends; nested defaults backfilled by `computeMissingSettingsDefaults` | `test-mail-core-f2`, `G1` |

---

## 6. All 11 `DEFAULT_FILTER_SETTINGS` Keys (`settings/site.filterSettings`)

All default to `true`, edited in `Settings & SEO -> Directory Filters` (`filters`), and included in `Tier 2` reset via `filterSettings`:

`categoryFilterEnabled`, `platformFilterEnabled`, `contentTypeFilterEnabled`, `languageFilterEnabled`, `stateFilterEnabled`, `districtFilterEnabled`, `cityFilterEnabled`, `linkStatusFilterEnabled`, `featuredFilterEnabled`, `popularFilterEnabled`, `newestFilterEnabled`.

---

## 7. Gaps Closed in G1

1. Wired `emailProvider` and `emailQuotaSettings` into a new **Email & Quotas** (`email`) 15th sub-tab of `admin-settings.tsx` with readiness badges (no secret values exposed) and nested backfill in `computeMissingSettingsDefaults`.
2. Gated `Contact Webmaster` (`contactFormEnabled`) and `Report a Problem` (`complaintSystemEnabled`) in `DashboardSidebar.tsx` (while keeping `Messages` visible so members can read existing replies).
3. Enforced `maintenanceMode === true` (`503`) on the server across `groups/submit`, `contacts/submit`, `complaints/submit`, `reports/submit`, `profile/sync-phone`, `profile/sync-display-name`, and `locations-core` `submitCityRequest` (both CF Functions and Node dev handlers), plus HTTP `503` + `Retry-After: 3600` in Edge SEO middleware.
4. Enforced `announcementsEnabled === false` in `GET /api/announcements` (with `Cache-Control: public, max-age=60` when enabled) and `searchEnabled === false` in `POST /api/telemetry/search-query`.
5. Confirmed `RETIRED_SETTINGS_KEYS` exist only in `default-site-settings.ts` (stripped on read/save) and zero dead switches remain.

---

## 8. Gaps Closed in P5 (CMS, SEO Defaults & Cookie Hygiene)

1. **9 CMS-editable page slugs (`src/lib/cms-schema.ts`):** Added `contact` and `complaint` alongside `about`, `faq`, `help`, `privacy`, `terms`, `dmca`, and `disclaimer`, each with honest draft seed templates (`footerVisible: false` so fixed footer links are not duplicated). Both appear in `Settings & SEO -> About & Help` (`CmsPagesManager`).
2. **Client & Edge support-page rendering:** `contact.tsx`, `complaint.tsx`, `edge-seo.ts`, and `functions/_middleware.ts` load optional published CMS copy, content blocks (`CmsBlockRenderer`), and per-page SEO overrides while keeping `/contact` and `/complaint` indexable by default when enabled and governed strictly by `contactFormEnabled` / `complaintSystemEnabled` (plus `seo.noIndex`). `seo-builder.ts` deduplicates `/contact` and `/complaint` and omits them when the form toggle is disabled or CMS `seo.noIndex === true`.
3. **Single SEO title/description source:** Defaulted `ogTitle`, `ogDescription`, `twitterCardTitle`, and `twitterCardDescription` to `""` so `metaTitle` and `metaDescription` feed `<title>`, Open Graph, and Twitter Card tags uniformly unless explicitly overridden.
4. **Unverifiable superlatives removed:** Updated `DEFAULT_HERO_HEADLINE` (`src/lib/format.ts`) to `"Discover & Join Indian Communities"` and `DEFAULT_SITE_SETTINGS.footerDescription` to `"Discover and join public online communities across India on WhatsApp, Telegram, Discord, and more."`.
5. **Cookie-free storage audit:** Verified zero `document.cookie` calls and zero third-party analytics or ad scripts (`gtag`, `googletagmanager`, `adsbygoogle`, `fbq`) in `src/`, `functions/`, and `index.html`. Only strictly essential browser storage is used (Firebase Auth persistence, user theme preference, cached public settings/bootstrap, and dismissed announcements), so no cookie-consent banner or standalone cookies policy page is required.

---

## 9. Gaps Closed in K1–K5 (Official Channels, Copy, Submit Flow, Freshness & Email Self-Check)

1. **K1 (`officialChannelsEnabled`, `officialChannelsVisibility`):** Consolidated all 9 social channels into `src/lib/social-channels.ts` with strict `https://` + per-platform host validation and shared `OfficialChannelsBlock.tsx` across `footer.tsx`, `contact.tsx`, `about.tsx`, `seo-head-core.ts` (`sameAs`), and `admin-settings.tsx` live preview. Empty or disabled blocks return `null`.
2. **K2 (Truthful copy):** Removed unverifiable marketing claims across defaults, fallbacks, templates, and edge SSR (`footerDescription` remains editable in `Settings & SEO -> General & Branding`).
3. **K3 (Visitor submit flow):** Added `sessionStorage` draft persistence (`src/lib/submit-draft.ts`, 24h TTL, allowlisted fields only), session-expired sign-in dialog returning via safe `redirect`, auth (`getIdToken(true)`) + validation before Cloudinary upload, progress steps in `GroupSubmissionPreviewModal`, `"Submit for review"` button copy, and top-layer `sonner` toast `zIndex: 9999`.
4. **K4 (Freshness & update banner):** Emitted `dist/version.json` on build, added `public/_headers` revalidation rules (`no-cache, must-revalidate` for `/`, `/index.html`, GSC files; `no-store` for `/version.json`; `immutable` for `/assets/*`), mounted `UpdateAvailableBanner` in `App.tsx`, and wired `useFreshList` + `ListFreshnessBar` on `admin-groups`, `admin-users`, `admin-reports`, and `dashboard`.
5. **K5 (`EmailSelfCheckTable`):** Added `EmailSelfCheckTable` inside `Settings & SEO -> Email & Quotas` showing provider, last sent/status, error reason, `"Send test"` to own webmaster email, and Firebase-native rows marked `"sent by Firebase, status not visible here"`. Added `docs/LIVE_TEST_SCRIPT.md`.

---

## Bulk Group Import Controls (`settings/bulkImport` — Dedicated Server-Only Doc)

Public `DEFAULT_SITE_SETTINGS` remains unchanged at **99 keys**. Bulk import safeguards live in dedicated server-only document `settings/bulkImport` (restricted to Webmaster-only reads by local hardened `firestore.rules` `match /settings/{settingId}` — **separate owner deploy required**):

| Control Key | Storage | Default | Range / Values | Purpose | Wired Endpoint & UI |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `enabled` | `settings/bulkImport` | `true` | `boolean` | Pause/resume bulk group import immediately without redeploy | `GET/POST /api/admin/groups/import-batches` -> `Webmaster > Groups > Import History` |
| `dailyWriteBudget` | `settings/bulkImport` | `8000` | `100` – `20000` | Daily UTC write cap protecting shared Firebase Spark `20,000` writes/day limit | `GET/POST /api/admin/groups/import-batches` -> `Import History` + `Bulk Import Wizard` notice |
| `BULK_IMPORT_DISABLED` | Cloudflare / Node env | unset | `"true"` / `"1"` | Emergency environment-level kill switch overriding Firestore setting | `functions/api/admin/groups/import.ts` & `src/server/bulk-import-api.ts` (`503 BULK_IMPORT_DISABLED`) |

---

## Pack N Controls (Turnstile Check Panel & FAQ Bulk Actions)

Public `DEFAULT_SITE_SETTINGS` remains unchanged at **99 keys**.

| Control | Storage / Endpoint | Auth & Limits | Purpose | UI Location |
| :--- | :--- | :--- | :--- | :--- |
| **Widget test** | Client Turnstile widget (token immediately discarded, never displayed) | Webmaster console | Verify `VITE_TURNSTILE_SITE_KEY` renders widget and issues token | `Settings > Submissions > Turnstile check` (`TurnstileCheckPanel.tsx`) |
| **Secret check** | `POST /api/admin/turnstile/check-secret` | Webmaster-only (`401`/`403`), `5/min/uid`, audit-logged `TURNSTILE_SECRET_CHECK` | Sends deliberately invalid dummy response to `v0/siteverify`; interprets `invalid-input-response` (accepted) vs `invalid-input-secret` (rejected) | `Settings > Submissions > Turnstile check` |
| **24h Turnstile outcome counts** | Server-only `mail_state/turnstile_diagnostics` (default-deny to clients) | Read via `/api/admin/readiness` (sanitized counters only) | Surface `pass`, `invalid-input-response`, `timeout-or-duplicate`, `siteverify_timeout`, `siteverify_unreachable`, `hostname_mismatch`, etc. | `Settings > Submissions > Turnstile check` |
| **FAQ bulk actions** (`Publish selected` / `Disable selected`) | `POST /api/admin/faqs` (`bulkAction`: `publish` / `unpublish` / `enable` / `disable`) | Webmaster-only (`401`/`403`), `ConfirmDialog` affected count, audit-logged | Batch publish/unpublish/enable/disable selected FAQs (including seeded `default-faq-001`..`025`) | `Settings > FAQs` (`admin-settings.tsx`) |

---

## Prompt L Controls (`L1–L5` — Diagnostics, Explicit Restore, Legal Review & Complaint Workflow)

Public `DEFAULT_SITE_SETTINGS` remains unchanged at **99 keys**.

| Control | Storage / Endpoint | Auth & Limits | Purpose | UI Location |
| :--- | :--- | :--- | :--- | :--- |
| **Turnstile widget error telemetry (`L1`)** | `POST /api/telemetry/turnstile-error` → `mail_state/turnstile_diagnostics` (`widget_error_*`) | Public, `10/min/IP`, `<=256B`, numeric allowlist only, zero tokens/PII | Records sanitized Turnstile widget errors (`110200`, `110100`, etc.) for Webmaster diagnostics | `/submit` (`error-callback`) → `TurnstileCheckPanel.tsx` |
| **Restore Missing Defaults — FAQs (`L2`)** | `POST /api/admin/faqs` (`{ action: "restore-missing-defaults" }`) | Webmaster-only (`401`/`403`), `ConfirmDialog`, audit-logged `FAQ Default Restored` | Explicitly recreates deleted default FAQs as Draft + Enabled (zero auto-resurrection) | `Settings > FAQs` |
| **Restore Missing Defaults — Help (`L2`)** | `POST /api/admin/help-articles` (`{ action: "restore-missing-defaults" }`) | Webmaster-only (`401`/`403`), `ConfirmDialog`, audit-logged `Help Article Default Restored` | Explicitly recreates deleted default Help Center articles as Draft + Enabled (zero auto-resurrection) | `Settings > Help Center` |
| **Help Center Chunked Bulk Actions (kept intact)** | `POST /api/admin/help-articles` (`bulkAction`) | Webmaster-only, sequential chunks of `10` (max `100`), deterministic `auditId`, `auditFailedIds`, HTTP `207`, retry/resume | Free-tier-safe bulk Publish / Set Draft / Enable / Disable preserving metadata | `Settings > Help Center` |
| **Legal Page Draft Warnings & Print (`L3`)** | `cms_pages/{privacy,terms,dmca,disclaimer}` (`titleHi`, `blocksHi`, `effectiveDate`, `reviewStatus`) | Webmaster CMS edit | EN/HI switcher, sticky/collapsible TOC, Print button, `OWNER REVIEW REQUIRED` badge & placeholder/`linkcloud.in` warnings | `/privacy`, `/terms`, `/dmca`, `/disclaimer` & `CmsPageEditorModal` |
| **Complaint & Copyright Workflow (`L5`)** | `POST /api/complaints/submit` → `complaints/{GRV-*}` + `audit_logs` (`Complaint Updated`) | Honeypot, IP rate limit, `https://`-only evidence links (max `5`), `subject<=150`, `message<=1500`; Webmaster-only updates | 12 categories, listing ID/URL, 8 workflow stages + legacy compat, reviewer notes, action taken, `resolvedAt` | `/complaint` & `Inbox & Grievance Console` (`admin-contacts.tsx`) |


| **Legal Owner Facts (`W2`)** | `GET/PUT/PATCH /api/admin/cms/owner-facts` → `settings/legal_owner_facts` | Webmaster-only (`401`/`403`), blocks confirming placeholder/`@linkcloud.in` email, audit-logged | Single private source for `{{operatorName}}`, `{{contactEmail}}`, `{{grievanceContact}}`, `{{jurisdiction}}`, `{{minimumAge}}`, `{{breachNotification}}`, per-page `effectiveDates` | `Webmaster > Legal Pages` (`LegalOwnerFactsPanel.tsx`) |
| **Live Content Health (`W7`)** | `computeLegalPageLiveHealth` via `handleAdminGetCmsPages` | Webmaster-only read-only inspection (never mutates raw live docs) | Shows stored live draft notices, placeholder contact risk, EN/HI TOC parity, missing Owner Facts & public sanitizer cleanliness | `Webmaster > Legal Pages` (`CmsPagesManager.tsx` & `LegalOwnerFactsPanel.tsx`) |
| **Public Legal Sanitizer & TOC (`W1/W4/W5`)** | `src/lib/legal-content.ts` shared across API, Edge, Client & Preview | Automatic read-time sanitization; strips private review fields & unresolved tokens | Zero internal EN/HI draft notices exposed publicly; Devanagari-safe unique anchor IDs, sticky/collapsible TOC, `.lc-devanagari` typography | `/privacy`, `/terms`, `/dmca`, `/disclaimer` & `CmsPageEditorModal` Preview |
| **Load Clean EN/HI Template (`X2`)** | `CmsPageEditorModal.tsx` (all 9 CMS slugs) | Webmaster CMS edit, draft-only confirm dialog (`owner_review_required` reset scoped to legal pages only) | Loads clean bilingual EN/HI starter template into editor draft without altering 6-slug global Restore Defaults scope or publishing | `Settings > Content Management` (`CmsPageEditorModal.tsx`) |
| **FAQ Fill Missing Translations (`X3`)** | `POST /api/admin/faqs` (`{ action: "fill-missing-translations", dryRun }`) | Webmaster-only (`401`/`403`), strictly unedited seeded defaults only, audit-logged | Dry-run previews and apply fills missing EN or HI fields on unedited `default-faq-*` records without overwriting edits or custom FAQs | `Settings > FAQ Management` (`admin-settings.tsx`) |
| **EN/HI Coverage Indicators & Filters (`X4`)** | `src/lib/i18n-coverage.ts` + `computeLegalPageLiveHealth` | Webmaster-only read-only coverage checks (English-only chrome) | Per-record `EN`/`HI` chips, summary missing counts, `All Languages / Missing Hindi / Missing English / EN + HI Complete` filter, and Live Content Health missing-field diagnostics | `CmsPagesManager.tsx`, `LegalOwnerFactsPanel.tsx`, `Settings > FAQ Management`, `Settings > Help Center Article Management` |

