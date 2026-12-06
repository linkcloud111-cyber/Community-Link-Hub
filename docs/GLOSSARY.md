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
| Public Group Submissions Master Switch | `allowPublicSubmissions` *(canonical)* | `groupSubmissionEnabled`, `submissionsEnabled` |
| Submissions Closed Notice | `submissionsClosedMessage` | — |
| Auto-Approve New Groups | `autoApproveGroups` | `requireApproval` (inverted), `requireGroupApproval` |
| Require Group Logo | `requireGroupLogo` | — |
| Group Input Limits | `groupNameMaxLength`, `groupTaglineMaxLength`, `groupDescriptionMaxLength`, `groupRulesMaxLength`, `maxTagsPerGroup` | `groupMaxTags` |
| Auth & Registration | `userRegistrationEnabled`, `googleLoginEnabled`, `emailLoginEnabled`, `mobileOtpLoginEnabled` | — |
| Community Modules | `favoritesEnabled`, `reportSystemEnabled`, `complaintSystemEnabled`, `contactFormEnabled`, `announcementsEnabled`, `searchEnabled`, `publicDirectoryEnabled`, `profileEditingEnabled` | `enableGroupDirectory`, `enableContactPage`, `enableComplaintPage` |
| Directory Filter Toggles (`filterSettings.*`) | `categoryFilterEnabled`, `platformFilterEnabled`, `contentTypeFilterEnabled`, `languageFilterEnabled`, `stateFilterEnabled`, `districtFilterEnabled`, `cityFilterEnabled`, `linkStatusFilterEnabled`, `featuredFilterEnabled`, `popularFilterEnabled`, `newestFilterEnabled` | — |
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
| Admin Audit Trail | `audit_logs` | `auditLogs` |
| Auth Security Logs | `auth_event_logs` | `auth_logs` |
| Transactional Mail Audit Log | `mail_logs` | — |

---

## 3. Canonical Document Fields & Formats

- **Group Owner UID:** `submittedBy` (retires `submitterUid` and `userId`; backward-compatible reader helper `getGroupOwnerUid()` kept for legacy documents).
- **Indian Mobile Number (`PhoneInput`):**
  - Stored / API format: canonical E.164 `"+91XXXXXXXXXX"` (`^[6-9]\d{9}$` digits).
  - UI display format: `"+91 XXXXX XXXXX"`.
  - Public Group Phone Opt-In: `users.showPhonePublicly` (`boolean`, requires `phoneVerified === true`) -> synced to `groups.publicContactPhone` (never exposing `submittedByPhone`).
- **Full Name (`FullNameInput`):**
  - Stored & displayed in `UPPERCASE` (`FIRST LAST`, collapsed whitespace, trimmed).

---

## 4. Canonical Shared UI Components & Routes

- **Site Settings Provider & Hook:** `SiteSettingsProvider` & `useSiteSettings` (`src/contexts/SiteSettingsContext.tsx`)
- **Admin Shell Chrome & Tab Bar:** `AdminShell`, `AdminTabBar`, `AdminCard`, `AdminRow`, `AdminFilterPills`, `AdminField`, `AdminActionButton` (`src/components/admin/AdminConsoleUI.tsx`) — retires `src/components/admin-nav.tsx`.
- **Change Email Modal:** `ChangeEmailModal` (`src/components/dashboard/ChangeEmailModal.tsx`) — retires `src/components/profile/ChangeEmailModal.tsx` and `src/services/emailChangeService.ts`.
- **Phone Input:** `PhoneInput` (`src/components/ui/phone-input.tsx`)
- **Full Name Input:** `FullNameInput` (`src/components/ui/full-name-input.tsx`)
- **Admin Routes (`ADMIN_SHELL_PATHS`):** All `/webmaster/*` and `/admin/*` pages, including `/webmaster/my-groups`, render inside `AdminShell` without duplicate public `AppChrome`/`Footer`.
