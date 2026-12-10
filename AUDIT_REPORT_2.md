# LinkCloud — Comprehensive Forensic Audit & Fix Pass 2 Report

> **Update Notice (Fix Pass 2 — Local Verification Complete):** Sections A–L below preserve the baseline read-only audit (`627e02d` / `441ce35`) for traceability. Subsequent remediation commits (`26f3608` -> `5855d28` -> `abe1d00` -> `3cc97c8` -> `60b1145` -> `b2fdb05` -> Phase 7) resolved **27 of 28 findings locally** (`PASS`) with **1 dependency-upgrade finding (`J-06`) and live deploy/emulator actions honestly marked `BLOCKED`** under local-only / zero-dependency-change limits. See **Section M**, **Fix Pass 2 Master Ledger**, **Requirements R1–R10**, and **Webmaster Lockout Safety Checklist** below.

**Workspace Root:** `/app/applet` (Application Workspace: `artifacts/linkcloud`)  
**Current Verification Baseline (Phase 7 on top of `b2fdb05`):**
- `npm run typecheck` (root): **PASS** (exit `0`)
- `npm --prefix artifacts/linkcloud run typecheck`: **PASS** (exit `0`)
- `node scripts/sync-rules.cjs --check` (`firestore.rules` === `artifacts/linkcloud/firestore.rules`): **PASS** (`30,429` bytes identical)
- `npm run build`: **PASS** (root `dist/index.html` === `artifacts/linkcloud/dist/index.html`; `dist/assets/index-DHqOlt2D.js` = `441.27 kB` / `94.16 kB` gzip)
- Managed Dev Server (`vite.config.ts` `adminApiPlugin` non-blocking SSR handler load): **PASS** (`/` `200`, `/api/announcements` `200`, `/robots.txt` `200` on port `3000`)

---

## STEP 0 — Git Baseline Evidence

**`git status --short` (verified before report updates):**
```text
 M AUDIT_REPORT_2.md   (clean code baseline prior to report output; zero source changes)
```

**`git log -n 5 --oneline`:**
```text
627e02d baseline-before-audit-2
```

**Baseline Commit Hash:** `627e02db79704311c208a68af3161b007ca60110` (`627e02d`)  
**Commit Message:** `baseline-before-audit-2`

---

## Section A — Deployed vs Local Parity ("Restore Default Settings" Visibility & Bundle Drift)

### Finding A-01 (Critical) — Stale Tracked Root Bundle (`/index.html` + `/assets/*`) Despite Fresh `/dist/` Build Parity
- **Severity:** Critical
- **Status:** **FAIL**
- **Area:** Build Output Parity / Cloudflare Pages Deployment Root
- **File:Line Evidence:**
  - `/index.html:40,49` -> loads `/assets/index-BcWfnmM6.js` and `/assets/index-DHgM34za.css`
  - `/assets/` (34 pre-built JS/CSS bundles tracked in git alongside `/index.html`) -> contains retired `/assets/admin-nav-CgFaFfWe.js` and stale `/assets/admin-settings-DTBPqpKp.js`
  - `/package.json:15` -> root `"build"` runs `npm run build --workspace=@workspace/linkcloud ... && rm -rf dist && mkdir -p dist && cp -r artifacts/linkcloud/dist/. dist/ ...`
  - Disk inspection: BOTH `/dist/` AND `/artifacts/linkcloud/dist/` **EXIST** and are byte-identical (`38` files each, including `assets/admin-settings-CeuMWT4b.js` [`151,791` bytes] and `assets/index-CBaB4XIB.js` [`762,208` bytes]).
  - **Direct 13-feature bundle scan comparison (`dist/` & `artifacts/linkcloud/dist/` vs tracked `/assets/`):**
    1. `submissionMode`: **PRESENT** in `dist` (`admin-settings-CeuMWT4b.js`, `index-CBaB4XIB.js`) | **MISSING** in `/assets/`
    2. Visitor submission (`submitterType` / `visitorConsent`): **PRESENT** in `dist` (`admin-groups-DrhAfuhG.js`, `index-CBaB4XIB.js`, `submit-DK35XOF-.js`) | **MISSING** in `/assets/`
    3. `blockedSubmissionEmails`: **PRESENT** in `dist` (`admin-groups-DrhAfuhG.js`, `admin-settings-CeuMWT4b.js`, `index-CBaB4XIB.js`) | **MISSING** in `/assets/`
    4. `/api/admin/users/update`: **PRESENT** in `dist` (`index-CBaB4XIB.js`) | **MISSING** in `/assets/`
    5. `/api/admin/notify-user`: **PRESENT** in `dist` (`index-CBaB4XIB.js`) | **MISSING** in `/assets/`
    6. `/api/admin/settings/reset`: **PRESENT** in `dist` (`admin-settings-CeuMWT4b.js`) | **MISSING** in `/assets/`
    7. `RestoreDefaultSettingsDialog`: Component function identifier is minified by Vite/Rollup (0 literal identifier hits), while its compiled dialog logic (`feature_toggles`, `Resetting Settings`, `/api/admin/settings/reset`) **IS PRESENT** in `dist/assets/admin-settings-CeuMWT4b.js` | **MISSING** in `/assets/`
    8. `"Restore Default Settings"`: **PRESENT** in `dist` (`admin-settings-CeuMWT4b.js`) | **MISSING** in `/assets/`
    9. `"Webmaster Maintenance"`: **PRESENT** in `dist` (`admin-settings-CeuMWT4b.js`) | **MISSING** in `/assets/`
    10. `PhoneInput` (`Enter 10-digit Indian mobile number` / `9876543210`): **PRESENT** in `dist` (`admin-settings-CeuMWT4b.js`, `admin-users-DSs5bRDV.js`, `complaint-EN-tFxSN.js`, `contact-JvJ95yEM.js`, `index-CBaB4XIB.js`, `webmaster-login-YuCG7Rkc.js`) | Partial only in `/assets/` (omitted from `webmaster-login` & `admin-settings`)
    11. `FullNameInput` (`RAHUL SHARMA` / `normalizeFullName`): **PRESENT** in `dist` (`index-CBaB4XIB.js`, `admin-users-DSs5bRDV.js`, `submit-DK35XOF-.js`, etc.) | **MISSING** in `/assets/`
    12. Blocked-account screen (`Account Suspended` / `Account Permanently Banned`): **PRESENT** in `dist` (`index-CBaB4XIB.js`) | **PRESENT** in `/assets/` (`index-BcWfnmM6.js`)
    13. `acctmgmt` (`/acctmgmt` / `verifyAndChangeEmail` / `/api/email-change/verify`): **PRESENT** in `dist` (`index-CBaB4XIB.js`, `admin-settings-CeuMWT4b.js`, `vendor-firebase-auth-DHMwGiI8.js`) | Partial in `/assets/` (`index-BcWfnmM6.js`, `vendor-firebase-auth-CHgaIuKO.js`)
    - Security parity note: stale `/assets/index-BcWfnmM6.js` STILL embeds `"OXGYTyWBcdYNcHkWyXPbOvVlV2h1"` (`linkcloud111@gmail.com` also in `/assets/webmaster-login-BWE8dMJF.js`), whereas fresh `dist/` removes `OXGYTyWBcdYNcHkWyXPbOvVlV2h1` completely (`linkcloud111@gmail.com` remains in `webmaster-login-YuCG7Rkc.js` per `I-01`).
- **Why it is a problem:** If Cloudflare Pages builds/deploys from `/` without pointing to `dist` (or deploys `/` directly without running a build), visitors receive the stale tracked `/index.html` + `/assets/*`, which predates Submission Modes, Visitor Submissions, `FullNameInput`, User Update/Notify APIs, AND "Restore Default Settings" while still shipping the hardcoded Webmaster UID leak. Furthermore, deploying from `/` ignores `artifacts/linkcloud/functions/` unless Cloudflare Pages root/output settings match the workspace build.
- **Recommended fix:**
  1. Remove committed `/index.html` and `/assets/*` from git tracking and add them to `.gitignore`.
  2. Configure Cloudflare Pages explicitly with **Root directory:** `artifacts/linkcloud`, **Build command:** `npm run build`, **Build output directory:** `dist` (or ensure CI runs root `npm run build` and deploys `dist/` + root `functions/` consistently).
  3. **Live Cloudflare Pages build settings & live deployed HTML/bundle hash:** **NOT VERIFIED** (read-only local audit; requires checking Cloudflare Pages dashboard).
- **Regression risk:** Low if Cloudflare Pages Root/Output directory matches `artifacts/linkcloud` -> `dist`; High if any host serves `/` statically without a build step.

### Finding A-02 (Medium) — "Restore Default Settings" Gated Deep Under `"system"` Sub-Tab Without URL Sync
- **Severity:** Medium
- **Status:** **FAIL**
- **Area:** Admin Navigation / Sub-Tab Reachability
- **File:Line Evidence:**
  - `artifacts/linkcloud/src/pages/admin-settings.tsx:131-145, 2762-2815`
  - `artifacts/linkcloud/src/pages/admin-settings.tsx:2777-2787` (`<AdminActionButton ...>Restore Default Settings</AdminActionButton>` inside `"Webmaster Maintenance"` section, rendered ONLY when `tab === "system"`)
  - `artifacts/linkcloud/src/pages/admin-settings.tsx:107` & `<RestoreDefaultSettingsDialog open={restoreDialogOpen} ... />` (`components/admin/RestoreDefaultSettingsDialog.tsx`)
  - Exact live path to reach button: Sign in as Webmaster -> `/webmaster/settings` -> sub-tab **System Toggles** (`tab === "system"`) -> scroll to bottom card **Webmaster Maintenance** -> **Restore Default Settings**.
- **Why it is a problem:** There are no feature flags hiding the button in `artifacts/linkcloud/dist`, and `RestoreDefaultSettingsDialog` is directly imported and rendered. However, navigating to `/webmaster/settings` opens the default `"general"` tab, with no `?tab=system` URL query parameter or shortcut card from Console overview, making it easy to overlook even on an up-to-date deploy.
- **Recommended fix:** Sync `AdminSettings` sub-tab state with `?tab=` query param and surface a clear anchor/card label in Settings navigation.
- **Regression risk:** Low.

### Finding A-03 (Info) — Service Worker & Cache Hijack Verification
- **Severity:** Low (Informational)
- **Status:** **PASS**
- **Area:** Client Cache / Offline Worker Check
- **File:Line Evidence:**
  - Repo-wide filename search for `*sw*`, `*service-worker*`, `*manifest.json*`: **0 matches**
  - `artifacts/linkcloud/vite.config.ts:233-253`: only `react()`, `tailwindcss()`, dev `adminApiPlugin()`, optional `@replit/*` dev plugins — zero PWA/Workbox plugins.
- **Why it is a problem / Conclusion:** No browser Service Worker is starving updates. Any stale UI seen on production originates from Cloudflare Pages deploying root `/assets/` or edge HTML caching rather than an installed Service Worker.
- **Recommended fix:** None (keep cache headers on `index.html` short / `must-revalidate`).
- **Regression risk:** None.

---

## Section B — Feature Completeness Matrix

| Requirement | Implemented Where | Wired End-to-End | Tested (Directly Observed) | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Submission Modes (`closed` / `signin` / `public`)** | `default-site-settings.ts`, `SiteSettingsContext.tsx`, `submit.tsx`, `functions/api/groups/submit.ts`, `src/server/groups-reports-api.ts`, `admin-settings.tsx:2350-2501` | Yes (UI -> Firestore settings + CF/Node enforcement); fails open if Turnstile secret missing | `test-submission-modes.cjs` (13/0 PASS) | **PARTIAL** (Turnstile fail-open) |
| **Anonymous Visitor Turnstile & Rate Limits** | `group-validation.ts:900-976`, `functions/api/groups/submit.ts:45-75,212-308`, `submit.tsx` | Partial: Turnstile optional if `TURNSTILE_SECRET_KEY` unset; IP/email limits in `submissionRateLimits` | `test-submission-modes.cjs` PASS (mocked) | **FAIL** (fail-open CAPTCHA) |
| **Restore Default Settings (Settings-Only Reset)** | `reset-manifest.ts`, `RestoreDefaultSettingsDialog.tsx`, `functions/api/admin/settings/reset.ts`, `src/server/admin-api.ts`, `admin-settings.tsx:2762-2815` | Yes (Manifest -> Dialog -> `/api/admin/settings/reset` -> `audit_logs` + readback verify) | `test-settings-reset.cjs` (18/0 PASS) | **PASS** (code); **FAIL** (stale root bundle parity) |
| **Directory Filter Management (11 Switches)** | `default-site-settings.ts`, `admin-settings.tsx:2820-2960`, `groups.tsx:116-187,520-828` | Broken state: State OFF deadlocks District/City dropdowns; URL/mobile gaps | `test-settings-behavior.cjs` PASS (does not cover deadlock) | **FAIL** |
| **Location Visibility (3 Layers + Cascade)** | `LocationContext.tsx`, `firestore.ts:173-216,408-418`, `groups.tsx`, `group-card.tsx`, `group-detail.tsx` | Incomplete: `showGroupLocation` missing; disabled locations hide entire groups AND are stripped from forms; location strings duplicated | No dedicated cascade test | **FAIL** |
| **CMS Pages, Draft/Publish & Legal Notices** | `PublishedCmsPageView.tsx`, `cms-client.ts`, `src/server/cms-core.ts`, `functions/api/cms/*`, `functions/api/admin/cms/*` | Yes (Webmaster draft/publish -> public legal/info routes + SEO) | `test-gate1-cms.cjs` (46/0 PASS); `test-gap-closure-sitemap-cms.cjs` BLOCKED (browser) | **PASS** (API/static); **NOT TESTED** (browser UI) |
| **Taxonomy & Locations Admin CRUD** | `admin-categories.tsx`, `admin-locations.tsx`, `TaxonomyContext.tsx`, `LocationContext.tsx`, `firestore.ts` | Partial: Firestore CRUD + `locations_meta` invalidation work, but forms (`submit`, `dashboard-*`, `EditProfileModal`, `admin-*`) filter with `activeStates` | `test-webmaster-panel-behavior.cjs` (39/0 w/ `NODE_PATH`) | **PARTIAL** |
| **Auth, Provisioning & Email Change Flow** | `AuthContext.tsx`, `auth.ts`, `login.tsx`, `register.tsx`, `acctmgmt.tsx`, `functions/api/auth/*`, `functions/api/email-change/*` | Partial: CF `provision-*` non-atomic vs Node; `verify.ts` mutates on `GET` & re-mints token | `test-email-change-regression.cjs` PASS; `test-registration-security.cjs` BLOCKED | **FAIL** |
| **Moderation, Reports, Contacts & Complaints** | `admin-groups.tsx`, `admin-reports.tsx`, `admin-contacts.tsx`, `report-modal.tsx`, `functions/api/reports/submit.ts`, `firestore.rules` | Yes, but `reports/submit.ts` cooldown is isolate-memory only & rules open anon `contacts`/`complaints`/`reports` create | `test-group-validation-security.cjs` (16/0 PASS) | **PARTIAL** |
| **SEO (`useGlobalSEO`/`usePageSEO`), Sitemap & Robots** | `page-meta.ts`, `functions/sitemap.xml.ts`, `functions/robots.txt.ts`, `public/_routes.json`, `public/robots.txt` | Broken prod parity: `_routes.json` omits `/robots.txt`; root sitemap/static `robots.txt` drift risk | `test-settings-seo-dedup.cjs` (24/0 PASS); `test-browser-seo.cjs` BLOCKED | **FAIL** |

---

## Section C — Location Visibility Three Layers

### Finding C-01 (High) — `showGroupLocation` Setting Completely Missing Across Codebase
- **Severity:** High
- **Status:** **FAIL**
- **Area:** Location Privacy / Public Display Control
- **File:Line Evidence:**
  - Repo-wide search for `showGroupLocation` across `artifacts/linkcloud/src/`, `functions/`, `firestore.rules`: **0 matches**
  - `artifacts/linkcloud/src/lib/default-site-settings.ts` (defines contact toggles `showAddress`, `showPhoneNumber`, etc., but **no** `showGroupLocation` toggle)
- **Why it is a problem:** There is no global switch for the Webmaster to hide/show location metadata (`city, district, state`) on community listings without disabling directory filter controls or mutating location records.
- **Recommended fix:** Add `showGroupLocation: boolean` (default `true`) to `SiteSettings` / `DEFAULT_SITE_SETTINGS` and gate location UI badges on `GroupCard` and `GroupDetail`.
- **Regression risk:** Low.

### Finding C-02 (Medium) — Directory Location Filter Switches Leak Group Location on Cards, Detail & SEO
- **Severity:** Medium
- **Status:** **FAIL**
- **Area:** Three-Layer Location Visibility Consistency
- **File:Line Evidence:**
  - `artifacts/linkcloud/src/pages/groups.tsx:756-813` (hides State/District/City filter dropdowns via `filterSettings.stateFilterEnabled` / `districtFilterEnabled` / `cityFilterEnabled`)
  - `artifacts/linkcloud/src/components/group-card.tsx:98-100, 179-184` (unconditionally computes `locationParts = [group.city, group.district, group.state]` and renders `<MapPin /> {locationParts}`)
  - `artifacts/linkcloud/src/pages/group-detail.tsx:81, 277, 391-396` (unconditionally renders `locationParts` and puts `group.state` in `usePageSEO` subtitle)
- **Why it is a problem:** Even when all location filters (`stateFilterEnabled`, `districtFilterEnabled`, `cityFilterEnabled`) are turned OFF in Filter Management, every group card, detail header, and meta subtitle still displays location fields publicly.
- **Recommended fix:** Decouple clearly via Finding C-01 (`showGroupLocation`) OR respect disabled individual levels (`stateFilterEnabled` etc. if intended as visibility gates) consistently in `GroupCard`, `GroupDetail`, and `usePageSEO`.
- **Regression risk:** Low.

### Finding C-03 (High) — Disabled Locations Hide Entire Approved Groups AND Strip Options From Submission/Edit Forms
- **Severity:** High
- **Status:** **FAIL**
- **Area:** Location Taxonomy Disable Cascade (`firestore.ts` + Form Pickers vs Public Views)
- **File:Line Evidence:**
  - `artifacts/linkcloud/src/lib/firestore.ts:173-216` (`fetchApprovedGroupsBundle` builds `disabledStateSet`, `disabledDistrictSet`, `disabledCitySet` and skips/drops the **entire approved group** if its `state`, `district`, or `city` is disabled)
  - `artifacts/linkcloud/src/lib/firestore.ts:408-418` (`getGroupById` does NOT check or mask disabled locations at all — inconsistent direct URL vs directory list behavior!)
  - **Forms currently filter via `activeStates` (omitting disabled locations instead of listing ALL locations in forms while hiding disabled locations only in public views):**
    - `artifacts/linkcloud/src/pages/submit.tsx:74, 113-114, 968` (`activeStates`, `getDistrictsForState`, `getCitiesForDistrict` with default `includeDisabled = false`)
    - `artifacts/linkcloud/src/pages/dashboard-submit.tsx:131-133, 889` (`activeStates`, `includeDisabled = false`)
    - `artifacts/linkcloud/src/pages/dashboard-edit.tsx:49, 106-107, 473` (`activeStates`, `includeDisabled = false`)
    - `artifacts/linkcloud/src/components/dashboard/EditProfileModal.tsx:54, 113-115, 632` (`activeStates`, `includeDisabled = false`)
    - `artifacts/linkcloud/src/pages/admin-groups.tsx:107, 1214-1216, 1357` (`activeStates`, `includeDisabled = false`)
    - `artifacts/linkcloud/src/pages/admin-users.tsx:80, 867, 1506-1509, 1576` (uses `activeStates` for edit modal and filter dropdowns)
  - Public directory view: `artifacts/linkcloud/src/pages/groups.tsx:56, 139-140, 768` (uses `activeStates`, hiding disabled states/districts/cities in public directory filters)
- **Why it is a problem:** (1) Disabling a state/district/city in `/webmaster/locations` silently vanishes every existing approved community tagged with that location from the Home/Directory feeds while leaving `/groups/:id` reachable; (2) Using `activeStates` and default `includeDisabled = false` across `submit.tsx`, `dashboard-submit.tsx`, `dashboard-edit.tsx`, `EditProfileModal.tsx`, `admin-groups.tsx`, and `admin-users.tsx` violates the rule that **forms list ALL locations and only public views hide disabled ones**, preventing users/admins from picking or preserving disabled locations in forms.
- **Recommended fix:** Stop hiding entire approved groups in `fetchApprovedGroupsBundle` when a location is disabled (mask disabled location display in public views cleanly instead, matching `getGroupById`); expose all `states` plus `includeDisabled = true` across form components (`submit.tsx`, `dashboard-submit.tsx`, `dashboard-edit.tsx`, `EditProfileModal.tsx`, `admin-groups.tsx`, `admin-users.tsx`), while keeping `activeStates` restricted strictly to public directory views (`groups.tsx`, `useSiteStats.ts`).
- **Regression risk:** Medium — add unit/integration coverage verifying forms show all locations while public directory hides disabled locations without deleting approved groups.

### Finding C-04 (Medium) — Duplicated Manual Location Formatting Without Shared Helper Across UI
- **Severity:** Medium
- **Status:** **FAIL**
- **Area:** Location Display Consistency / Maintainability
- **File:Line Evidence:**
  - Zero shared `formatGroupLocation` / `formatLocation` helper exists for `Group` / `User` location formatting (`src/lib/contact-utils.ts:76-104` only formats `SiteSettings` business address):
  - `artifacts/linkcloud/src/components/group-card.tsx:98-100, 179-184` (`const locationParts = [group.city, group.district, group.state].filter(Boolean).join(", ")`)
  - `artifacts/linkcloud/src/pages/group-detail.tsx:81` (`subtitle: group ? \`${group.categoryName || "Community"} in ${group.state || "India"}\``) & `:277, 391-396` (`const locationParts = [group.city, group.district, group.state].filter(Boolean).join(", ")`)
  - `artifacts/linkcloud/src/pages/submit.tsx:1281` (unguarded inline interpolation `{form.city}, {form.district}, {form.state}` in preview modal)
  - `artifacts/linkcloud/src/pages/dashboard-submit.tsx:468, 1205` (unguarded `{city}, {district}, {state}`)
  - `artifacts/linkcloud/src/pages/admin-groups.tsx:1122` (`[viewGroup.city, viewGroup.district, viewGroup.state].filter(Boolean).join(", ")`) & `:1813-1815` (`[submitterProfile?.city, submitterProfile?.district, submitterProfile?.state].filter(Boolean).join(", ")`)
  - `artifacts/linkcloud/src/pages/admin-users.tsx:995-998` (reversed order `• {u.state}{u.district ? \`, ${u.district}\` : ""}`) & `:1327-1330` (reversed order `${viewUser.state}${viewUser.district ? \`, ${viewUser.district}\` : ""}${viewUser.city ? \`, ${viewUser.city}\` : ""}`)
  - `artifacts/linkcloud/src/components/dashboard/tabs/ProfileTab.tsx:240-242` (`[profile?.city, profile?.district, profile?.state, "India"].filter(Boolean).join(", ")`)
- **Why it is a problem:** Repeating raw `[city, district, state]` arrays and template strings across 7+ components causes ordering drift (`admin-users` prints State-first vs City-first elsewhere), renders stray commas when sub-fields are blank (`submit.tsx:1281`, `dashboard-submit.tsx:468,1205`), and prevents central enforcement of `showGroupLocation` or disabled-location masking.
- **Recommended fix:** Extract one canonical `formatLocation(...)` helper (with optional privacy/disabled-location masking flags) in `src/lib/location-utils.ts` and migrate all 7+ UI call sites to it.
- **Regression risk:** Low.

---

## Section D — Directory Filter Switches (All 11 Settings Keys)

Authoritative keys (`DEFAULT_FILTER_SETTINGS` in `artifacts/linkcloud/src/lib/default-site-settings.ts` & `reset-manifest.ts:514`):
1. `categoryFilterEnabled`
2. `platformFilterEnabled`
3. `contentTypeFilterEnabled`
4. `languageFilterEnabled`
5. `stateFilterEnabled`
6. `districtFilterEnabled`
7. `cityFilterEnabled`
8. `linkStatusFilterEnabled`
9. `featuredFilterEnabled`
10. `popularFilterEnabled`
11. `newestFilterEnabled`

### Finding D-01 (High) — State Filter OFF Deadlocks District & City Filters Permanently
- **Severity:** High
- **Status:** **FAIL**
- **Area:** Directory Dependent Location Filters
- **File:Line Evidence:**
  - `artifacts/linkcloud/src/pages/groups.tsx:756-774` (`stateFilterEnabled !== false` hides State `<select>`)
  - `artifacts/linkcloud/src/pages/groups.tsx:777-795` (`districtFilterEnabled !== false` renders District `<select disabled={!state}>` with `"Select State First"`)
  - `artifacts/linkcloud/src/pages/groups.tsx:798-813` (`cityFilterEnabled !== false` renders City `<select disabled={!state}>` with `"Select State First"`)
  - `artifacts/linkcloud/src/contexts/LocationContext.tsx:405-423` (`getDistrictsForState` / `getCitiesForDistrict` return `[]` if `stateName` is empty)
- **Why it is a problem:** If a Webmaster toggles `stateFilterEnabled = false` while leaving `districtFilterEnabled = true` or `cityFilterEnabled = true`, the District and City `<select>` inputs remain visible on `/groups` in a permanently disabled (`disabled={!state}`) deadlock ("Select State First") with no way for any visitor to ever select a State.
- **Recommended fix:** When `!isStateEnabled`, either cascade-hide District/City dropdowns in `groups.tsx` (and show a notice in Filter Management) OR allow selecting from `activeDistricts`/`activeCities` independently when State filter is disabled.
- **Regression risk:** Low.

### Finding D-02 (Medium) — Disabled Filters Still Leak Via URL Query Params, History Sync & Mobile Drawer
- **Severity:** Medium
- **Status:** **FAIL**
- **Area:** `groups.tsx` Filter Enforcement & URL Parity
- **File:Line Evidence:**
  - `artifacts/linkcloud/src/pages/groups.tsx:181-183`: sets `effectiveState = undefined` when `!isStateEnabled`, while `effectiveDistrict` and `effectiveCity` stay active if supplied in URL (`?district=...&city=...`) — filtering groups and rendering active filter chips (`groups.tsx:917-945`) even when State is OFF!
  - `artifacts/linkcloud/src/pages/groups.tsx:377-396`: synchronizes URL search params from raw state (`platform`, `categoryId`, `state`, `district`, `city`, etc.) rather than `effective*`, leaving ignored filter params in the browser URL when toggles are OFF.
  - `artifacts/linkcloud/src/pages/groups.tsx:648-658`: mobile `"Filters"` button renders unconditionally on `<md` viewports even if all 7 detailed dropdown filters (`category`, `contentType`, `language`, `state`, `district`, `city`, `linkStatus`) are disabled, toggling an empty bordered `<div>`.
  - `artifacts/linkcloud/src/pages/groups.tsx:129-130`: fallback literal contains orphan keys `verifiedFilterEnabled: true` and `approvalStatusFilterEnabled: true` (stripped on save by `settings-validation.ts:347-348`).
- **Recommended fix:** Use `effective*` in URL sync, clear dependent/disabled query parameters, hide the mobile `Filters` toggle button when `hasAnyDropdownFilter === false`, and remove the 2 orphan fallback keys at `groups.tsx:129-130`.
- **Regression risk:** Low.

---

## Section E — Full Wiring Map (UI Controls, Endpoints, Routes)

### 1. Critical UI Controls Audit (`REAL` / `DUMMY` / `NO-OP` / `BROKEN`)
- **Account Notification Toggles (`SettingsTab.tsx:54` `emailAlerts`, `groupApprovalAlerts`):** **REAL** — persisted to `users/{uid}` and enforced server-side in `functions/api/admin/notify-user.ts:15-29` (`isForcedEmailEvent` overrides opt-out cleanly).
- **Public Organizer Phone Toggle (`SettingsTab.tsx` + `dashboard.tsx:547` `showPhonePublicly`):** **REAL** — syncs verified phone onto owned `groups/{id}` via `/api/profile/sync-phone` + `syncUserPublicPhoneOnGroups` (`firestore.ts:5287`) and renders in `group-detail.tsx:562-575`.
- **Restore Default Settings (`admin-settings.tsx:2762-2788` -> `RestoreDefaultSettingsDialog`):** **REAL** in `artifacts/linkcloud/src/` & fresh `dist/` (`admin-settings-CeuMWT4b.js`), **MISSING** in stale tracked root `/assets/` (`A-01`).
- **District / City Directory Dropdowns when State Filter OFF (`groups.tsx:777-813`):** **BROKEN** (`disabled={!state}` deadlock, `D-01`).
- **`dashboard-submit.tsx:44` `DRAFT_KEY = "linkcloud_submit_draft"`:** **NO-OP** (dead constant shadowed by dynamic `draftKey` at line 64).
- **Root `/assets/admin-nav-CgFaFfWe.js`:** **DEAD / STALE** artifact (`0` references in `artifacts/linkcloud/src/`).

### 2. Cloudflare Pages Functions (49 Files) & Dev Express/Vite `src/server/` (9 Modules) Map
- **Public & Visitor APIs:** `/api/announcements`, `/api/cms/pages`, `/api/faqs`, `/api/help-articles`, `/api/groups/submit` (Node parity in `groups-reports-api.ts`), `/api/reports/submit` (`groups-reports-api.ts`), `/api/telemetry/visitor-hit`, `/api/telemetry/search-query` (`telemetry-api.ts`).
  - *Gap:* `functions/robots.txt.ts` is **UNREACHABLE** in CF production due to `public/_routes.json` (`K-01`).
  - *Gap:* `functions/api/telemetry/search-query.ts:80,105` lacks `encodeURIComponent` and uses read-modify-write instead of atomic increment (`K-02`).
- **Auth & Account Lifecycle APIs:** `/api/auth/check-registration`, `/api/auth/provision-user`, `/api/auth/provision-google-user`, `/api/auth/provision-phone-user`, `/api/auth/mobile-password-login`, `/api/auth/delete-account`, `/api/profile/sync-phone` (`auth-api.ts`), `/api/email-change/{request,resend,verify,session-refresh,cancel}` (`dev-email-change.ts`).
  - *Gaps:* CF `provision-user.ts` & `provision-phone-user.ts` lack atomic `runTransaction` (`K-03`); `email-change/verify.ts` mutates on `GET` + re-mints `customToken` (`J-04`).
- **Webmaster Admin APIs (All require `requireWebmasterAuth`):** `/api/admin/stats`, `/api/admin/settings` (`GET`/`POST`), `/api/admin/settings/reset`, `/api/admin/notify-user`, `/api/admin/cleanup-unverified` (also accepts `X-Cron-Secret`), `/api/admin/migration/dry-run`, `/api/admin/announcements`, `/api/admin/faqs`, `/api/admin/help-articles`, `/api/admin/cms/{pages,draft,publish,unpublish,page,versions,restore,seed,refresh}`, `/api/admin/users/{status,update,delete}` (`admin-api.ts`, `cms-api.ts`, `notify-api.ts`).
  - *Gaps:* `users/{status,update,delete}.ts` lack outer `try/catch`; `cleanup-unverified.ts` caps list at `100` and collapses `503` auth errors to `401`.
- **Cloudflare Cron Worker (`artifacts/linkcloud/workers/cleanup-scheduler/`):** Isolated worker calling `POST https://community-link-hub.pages.dev/api/admin/cleanup-unverified` every 15 minutes (`*/15 * * * *`) with `X-Cron-Secret`. **0 automated tests** cover it (`M-02`).

### 3. Client Routes (`artifacts/linkcloud/src/App.tsx:418-501`)
All public (`/` Home, `/groups`, `/groups/:id`, `/submit`, `/login`, `/register`, `/verify-email`, `/acctmgmt`, `/email-action`, `/verify-handler`, `/about`, `/faq`, `/help`, `/privacy`, `/terms`, `/dmca`, `/disclaimer`, `/contact`, `/complaint`), member-protected (`/dashboard*`, `/my-groups`, `/profile`, `/settings`, `/submitted-groups`, `/my-submitted-groups`, `/my-profile`, `/profile-settings`, `/change-password`, `/account-security`, `/favorites`, `/notifications`, `/dashboard/submit`, `/dashboard/edit/:id`), and Webmaster-protected (`/webmaster*` & `/admin*` legacy aliases) routes are mapped to explicit components plus `<Route component={NotFound} />`. No orphan route targets exist inside `src/App.tsx`.

---

## Section F — User-Side Complete Check

- **Authentication & Onboarding (`login.tsx`, `register.tsx`, `verify-email.tsx`, `acctmgmt.tsx`):**
  - Supports Email/Password, Mobile OTP/Password, and Google Sign-In, gated by `userRegistrationEnabled`, `emailLoginEnabled`, `mobileOtpLoginEnabled`, `googleLoginEnabled`.
  - Restricted account enforcement (`AuthContext.tsx:42-74,182-196` & `App.tsx:168-245,279-330`) blocks `suspended`/`banned`/`deleted` users consistently with Webmaster appeal contact.
  - Unverified provisional accounts expire cleanly via `/api/admin/cleanup-unverified` after 4 hours.
  - **Gap (`I-02`):** `login.tsx:549-579` and `webmaster-login.tsx:546-561` use raw `<input>` elements instead of `<PhoneInput>` (`src/components/ui/phone-input.tsx`), bypassing canonical formatting/validation UX documented in `docs/GLOSSARY.md`.
- **Submissions & Directory (`submit.tsx`, `groups.tsx`, `group-detail.tsx`):**
  - `submit.tsx` enforces `submissionMode` (`closed` / `signin` / `public`), dynamic character/tag limits via `getGroupLimits(settings)`, active taxonomy selectors, honeypot, and Turnstile widget when site key present (location pickers use `activeStates` per `C-03`).
  - **Gap:** `home.tsx:48`, `groups.tsx:287`, `group-detail.tsx:79`, and `PublishedCmsPageView.tsx:49` (`/privacy`, `/terms`, `/dmca`, `/disclaimer`) properly configure SEO metadata via `usePageSEO`/`usePageTitle` and `useGlobalSEO()`, while private/empty/draft states enforce `noIndex: true`.
- **Member Dashboard (`dashboard.tsx`, `dashboard-edit.tsx`, `SettingsTab.tsx`, `EditProfileModal.tsx`):**
  - **PASS** on `SettingsTab` notification opt-out & phone visibility sync; **PASS** on `EditProfileModal` `FullNameInput`/`PhoneInput` usage (aside from placeholder strings in `I-02` and `activeStates` in `C-03`).
  - **Gap (`G-01`):** `dashboard-edit.tsx:165` fails to save any legacy group that already has >`maxTags` (default `10`, e.g., `31` tags) unless the user manually deletes tags down to `<= maxTags` AND `firestore.rules:106` rejects updates with `tags.size() > 25`.

---

## Section G — Legacy Data Compatibility

### Finding G-01 (High) — Legacy Groups With >10 / >25 Tags Blocked From Editing in Both Client & Rules
- **Severity:** High
- **Status:** **FAIL**
- **Area:** Legacy Community Schema Compatibility
- **File:Line Evidence:**
  - `artifacts/linkcloud/src/lib/default-site-settings.ts` (`maxTagsPerGroup: 10`) & `reset-manifest.ts:648-655` (`isBoundedInt(1, 25)`)
  - `artifacts/linkcloud/firestore.rules:106, 238` (`incoming().tags is list && incoming().tags.size() <= 25`)
  - `artifacts/linkcloud/src/pages/dashboard-edit.tsx:165` (`parseAndValidateTags(tagsInput, { required: false, maxTags: groupLimits.maxTags })`)
  - `artifacts/linkcloud/src/pages/admin-groups.tsx` (Webmaster edit flow trims/validates tags against `groupLimits.maxTags`)
- **Why it is a problem:** Legacy groups containing e.g. `31` tags fail validation in `dashboard-edit.tsx` (above `maxTagsPerGroup: 10`) AND fail `firestore.rules:106` (`<= 25`) for member updates, blocking unrelated edits (such as fixing a broken invite URL or typo) until tags are trimmed, and can also produce messy tag arrays if non-string/whitespace entries exist in legacy docs.
- **Recommended fix:** Add defensive tag normalization on read (`Array.isArray(g.tags) ? g.tags.map(t => String(t).trim()).filter(Boolean) : []`), show an explicit non-blocking banner + `"Auto-trim to max tags"` helper button in `dashboard-edit.tsx` / `admin-groups.tsx`, and run a Webmaster dry-run/migration script on oversized legacy `tags` arrays (`<= 25`).
- **Regression risk:** Low.

### Finding G-02 (Medium) — `linkStatus: "Active"` Casing Mismatch Across Writers & Readers
- **Severity:** Medium
- **Status:** **FAIL**
- **Area:** Legacy Field Value Normalization (`linkStatus`)
- **File:Line Evidence:**
  - `artifacts/linkcloud/src/lib/group-validation.ts:1026` -> writes `linkStatus: "Active"` (capitalized)
  - `artifacts/linkcloud/src/lib/types.ts:111` -> declares `linkStatus?: "active" | "inactive"`
  - `artifacts/linkcloud/src/pages/admin-groups.tsx:585,645,839,1131,1140,1438` & `admin-reports.tsx:108,203,206` -> compare `=== "inactive"` or lowercase expectations
- **Why it is a problem:** Newly created groups via `/api/groups/submit` write `"Active"` while moderation panels assume lowercase `"active"`/`"inactive"`. Note `group-card.tsx:45` and `group-detail.tsx:167` safely use `.toLowerCase() !== "inactive"`, whereas admin moderation pages should not depend on exact case.
- **Recommended fix:** Write canonical lowercase `"active"` in `group-validation.ts:1026` and normalize `.toLowerCase()` across all admin checks.
- **Regression risk:** Low.

### Finding G-03 (Medium) — Retired Settings Keys, Dual Audit/Auth Log Collections & Legacy Data Plan
- **Severity:** Medium
- **Status:** **PARTIAL** (`settings/site` **PASS**, audit/auth logs **FAIL**)
- **Area:** Schema Evolution & Backwards Compatibility
- **File:Line Evidence:**
  - `settings/site` retired keys (`allowPublicSubmissions`, `submissionsEnabled`, `groupSubmissionEnabled`): safely normalized by `resolveSubmissionMode()` (`default-site-settings.ts`) and stripped on admin save (`settings-validation.ts:347-348,508`).
  - Dual log collections: `firestore.rules:501-516` maintains both `audit_logs` and `auditLogs`; `firestore.rules:521-559` maintains both `auth_logs` and `auth_event_logs`; `src/lib/firestore.ts:4320` reads `audit_logs` while `auth-logger.ts:309,334` still queries legacy `auth_logs`.
- **Safe Normalization & Migration Plan (No Data Loss):**
  1. Keep `resolveSubmissionMode()` legacy key mapping read-only until all live `settings/site` docs store `submissionMode`.
  2. Export & count `auditLogs` and `auth_logs` docs via server script (`/api/admin/migration/dry-run` pattern), copy missing docs idempotently into `audit_logs` and `auth_event_logs`, remove dual client queries, then lock old collections to `read: if isWebmaster(); allow write: if false;`.
  3. Normalize legacy `linkStatus` (`"Active"` -> `"active"`), trimmed `tags`, and phone `+91XXXXXXXXXX` formatting non-destructively in a dry-run backfill before enforcing strict write schemas.
- **Regression risk:** Low if read fallbacks stay in place until migration count reaches 0.

---

## Section H — Responsive & Auto-Fit Matrix (`320–1920` px, Light & Dark)

**Runtime Browser Verification Status:** **NOT TESTED** in this read-only audit turn (no local dev server or headless Chromium browser run executed against live/built views in this session; `scripts/test-responsive-a11y.cjs` exists in repo for automated verification when dev server is started).

Static code inspection results across `artifacts/linkcloud/src/`:
- **Table Horizontal Scroll Safety (PASS):** `AdminTable` (`artifacts/linkcloud/src/components/admin/AdminConsoleUI.tsx:1058-1065`) wraps `<table>` inside `<div className="overflow-x-auto max-h-[70vh] overflow-y-auto">` with sticky headers/first column. Zero unwrapped `<table>` elements found in `src/`.
- **Image Alt Text Hygiene (PASS):** `0` `<img ...>` tags missing `alt=` across all `.tsx` files.
- **Mobile Filter Drawer Issue (FAIL):** `groups.tsx:648-658` renders mobile `"Filters"` toggle button even if all 7 detailed dropdown filters are OFF (`D-02`).

### Finding H-01 (Medium) — Design Token Drift (`dark:` Overrides, `rounded-full` Pills), Missing `<button type>`, & Conditional Multiple `<h1>` Tags
- **Severity:** Medium (Low/Medium)
- **Status:** **FAIL**
- **Area:** Responsive Styling Consistency & Accessibility Hygiene
- **File:Line Evidence:**
  - `rounded-full` occurrences across `artifacts/linkcloud/src/`: **113** (`AdminConsoleUI.tsx`, `navbar.tsx`, `group-detail.tsx`, `PublishedCmsPageView.tsx:86,149`, `home.tsx:200,228`, `webmaster-login.tsx`)
  - Hardcoded `dark:` color overrides mixed with semantic CSS tokens: **1,299** across `src/` (heavy in `dashboard.tsx`, `webmaster-login.tsx`, `admin-settings.tsx`, whereas `navbar.tsx` / `register.tsx` use clean semantic tokens)
  - `<button>` tags missing explicit `type=`: **115** occurrences across `.tsx` files (including `group-detail.tsx:493,511,518,527,579`, `groups.tsx:1031`, `App.tsx:131`)
  - Multiple `<h1>` JSX nodes in single components (`submit.tsx`, `verify-email.tsx`, `dashboard-submit.tsx`, `home.tsx`, `groups.tsx`, `PublishedCmsPageView.tsx`, `faq.tsx`, `help.tsx`, `complaint.tsx`): most are mutually exclusive `if (...) return (<h1.../>)` guard branches, though should be audited in rendered DOM at `320px`, `768px`, and `1440px` once dev server is up.
- **Why it is a problem:** `<button>` without `type="button"` inside forms submits forms accidentally; `slate-* dark:*` hardcoding drifts from dynamic brand theming; remaining `rounded-full` badges conflict with the rectangular badge token system.
- **Recommended fix:** Add `type="button"` on all non-submit buttons, migrate hardcoded `slate-* dark:*` blocks to semantic CSS custom properties (`bg-card`, `text-foreground`, `border-border`), standardize badge radii, and run `scripts/test-responsive-a11y.cjs` across `320–1920px` in light/dark mode.
- **Regression risk:** Low.

---

## Section I — Dummy, Demo, Hardcoded, Duplicate, and Placeholder Checks

### Finding I-01 (Medium) — Personal Webmaster Gmail Exposed as Placeholder (`webmaster-login.tsx`)
- **Severity:** Medium
- **Status:** **FAIL**
- **Area:** Operational Privacy / Production UI Cleanliness
- **File:Line Evidence:**
  - `artifacts/linkcloud/src/pages/webmaster-login.tsx:415` -> `placeholder="linkcloud111@gmail.com"`
  - Verified compiled in `artifacts/linkcloud/dist/assets/webmaster-login-YuCG7Rkc.js`, `dist/assets/webmaster-login-YuCG7Rkc.js`, AND stale `/assets/webmaster-login-BWE8dMJF.js` (`has linkcloud111@gmail.com: true`)
- **Why it is a problem:** Exposes a real Gmail identity directly in the public client bundle and on the `/webmaster/login` route, inviting targeted phishing, credential stuffing, and social engineering.
- **Recommended fix:** Change placeholder to neutral `"Enter webmaster email"`.
- **Regression risk:** None.

### Finding I-02 (Medium) — Dummy Persona Names, Phones, `linkcloud.org` Domains & Unused Scaffold Files
- **Severity:** Medium
- **Status:** **FAIL**
- **Area:** Placeholder Hygiene & Monorepo Dead Code
- **File:Line Evidence:**
  - Dummy mobile `"9876543210"`: `src/components/ui/phone-input.tsx:56` (component default), `webmaster-login.tsx:559`, `login.tsx:574,577`, `register.tsx:381`, `contact.tsx:396`, `complaint.tsx:286`, `EditProfileModal.tsx:602`, `VerifyPhoneModal.tsx:301,326`, `admin-users.tsx:1545`, `admin-settings.tsx:1457,1470`
  - Mixed-case & uppercase persona names: `"e.g. Rahul Sharma / तुषार"` (`submit.tsx:659`), `"RAHUL SHARMA"` (`full-name-input.tsx:38`, `EditProfileModal.tsx:535`), `"JOHN DOE"` (`register.tsx:274`)
  - Non-neutral `linkcloud.org` & dummy emails/URLs: `"contact@linkcloud.org (blank if unused)"` (`admin-settings.tsx:1426`), `"support@linkcloud.org (blank if unused)"` (`admin-settings.tsx:1440`), `"spam@example.com"` (`admin-settings.tsx:2445,2461`), `"name@example.com"` (`complaint.tsx:269`, `contact.tsx:380`, `submit.tsx:671`, `EmailVerificationScreen.tsx:279`), `"https://example.com/logo.png"` (`submit.tsx:915`)
  - Raw mobile inputs bypassing `<PhoneInput>`: `login.tsx:549-579`, `webmaster-login.tsx:546-561`
  - Hardcoded fallback Webmaster UID/IDs in `artifacts/linkcloud/src/lib/webmaster-config.ts:23-24`: `TRANSITIONAL_WEBMASTER_UID_FALLBACK = "OXGYTyWBcdYNcHkWyXPbOvVlV2h1"`, `TRANSITIONAL_BOOTSTRAP_ACCOUNT_UID_FALLBACK = "linkcloud334520"`
  - Hardcoded domain in static `artifacts/linkcloud/public/robots.txt:26`: `Sitemap: https://community-link-hub.pages.dev/sitemap.xml`
  - Unused monorepo directories at root: `/lib/api-client-react`, `/lib/api-spec`, `/lib/api-zod`, `/lib/db` (template PostgreSQL/Drizzle/Orval scaffold with `0` imports from `artifacts/linkcloud`), plus unused components/hooks (`EmailVerificationScreen.tsx`, `use-mobile.ts`, `use-toast.ts`).
- **Why it is a problem:** Dummy persona names/domains/phones create inconsistent placeholder UX (`Rahul Sharma` vs `RAHUL SHARMA` vs `JOHN DOE`; unconfigured `linkcloud.org` hints), unused scaffold dirs bloat TypeScript scope (`npm run typecheck`), and static domain strings break custom-domain deployments when dynamic `robots.txt.ts` is bypassed.
- **Recommended fix:** Standardize placeholders to neutral functional prompts (e.g., `"Enter 10-digit mobile number"`, `"Enter full name"`, `"contact@yourdomain.com"`), adopt `<PhoneInput>` in `login.tsx`/`webmaster-login.tsx`, archive/remove unused `/lib/*` template packages if unneeded, and remove dead components.
- **Regression risk:** Low.

---

## Section J — Security Audit & Full Environment Variable Matrix

### Finding J-01 (Critical) — Anonymous Group Submission CAPTCHA Silently Fails Open
- **Severity:** Critical
- **Status:** **FAIL**
- **Area:** Anti-Abuse / Turnstile Enforcement (`submissionMode: "public"`)
- **File:Line Evidence:**
  - `artifacts/linkcloud/src/lib/group-validation.ts:945-948` (`if (!secret) { return { ok: true }; }`)
  - `artifacts/linkcloud/functions/api/groups/submit.ts:67-75, 244-254` (`if (turnstileCfg.secretKey)` only verifies if secret exists)
  - `artifacts/linkcloud/src/server/groups-reports-api.ts:94-104, 309-320`
  - `artifacts/linkcloud/src/pages/admin-settings.tsx:2407` (explicitly allows public mode without Turnstile keys configured)
- **Why it is a problem:** Whenever `TURNSTILE_SECRET_KEY` is missing or misbound in Cloudflare Preview/Production, `POST /api/groups/submit` accepts unauthenticated visitor submissions and sends transactional emails (`Resend`) with zero CAPTCHA verification.
- **Recommended fix:** Enforce fail-closed behavior (`503`) in production whenever `submissionMode === "public"` and `TURNSTILE_SECRET_KEY` is unconfigured.
- **Regression risk:** Medium — requires `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` configured in Cloudflare before enabling `public` mode.

### Finding J-02 (High) — Transitional Webmaster UID Bypass (`webmaster-config.ts`)
- **Severity:** High
- **Status:** **FAIL**
- **Area:** Authorization Hardening / Secret Hygiene
- **File:Line Evidence:**
  - `artifacts/linkcloud/src/lib/webmaster-config.ts:23-24, 46-77`
  - Line 76: `return uid === configured || uid === TRANSITIONAL_WEBMASTER_UID_FALLBACK;`
  - Tracked root `/assets/index-BcWfnmM6.js` still leaks `OXGYTyWBcdYNcHkWyXPbOvVlV2h1` client-side.
- **Why it is a problem:** Even when `WEBMASTER_UID` is rotated in environment variables, `isConfiguredServerWebmasterUid()` continues granting fallback identity match to the hardcoded `OXGYTyWBcdYNcHkWyXPbOvVlV2h1` constant.
- **Recommended fix:** Verify `WEBMASTER_UID`, `BOOTSTRAP_ACCOUNT_UID`, Firebase Custom Claims, and `/webmaster/{uid}` doc in production, then delete both `TRANSITIONAL_*_FALLBACK` constants and purge root `/assets/`.
- **Regression risk:** High if removed before verifying live env bindings in Cloudflare Pages.

### Finding J-03 (High) — Wildcard CORS (`*`) Across Authenticated Admin, Auth & Profile APIs
- **Severity:** High
- **Status:** **FAIL**
- **Area:** API Access Control / Cross-Origin Policy
- **File:Line Evidence:**
  - `artifacts/linkcloud/functions/api/email-change/_common.ts:25` (`"Access-Control-Allow-Origin": "*"` shared across admin, email-change, auth, groups, reports, notify-user)
  - `artifacts/linkcloud/functions/api/admin/settings/reset.ts:17` (`"Access-Control-Allow-Origin": "*"`)
  - `artifacts/linkcloud/functions/api/admin/cleanup-unverified.ts:30`
- **Why it is a problem:** Permits any arbitrary external origin to send cross-origin browser requests and inspect responses from administrative and account-mutation endpoints.
- **Recommended fix:** Validate `Origin` against an allowlist derived from `APP_URL` / `SITE_URL` (+ localhost in dev) for all authenticated/admin routes; omit `*` on admin endpoints.
- **Regression risk:** Medium (verify Preview URLs `*.pages.dev` are explicitly handled if used).

### Finding J-04 (High) — State-Mutating `GET` & Unlimited Custom-Token Re-Minting (`/api/email-change/verify`)
- **Severity:** High
- **Status:** **FAIL**
- **Area:** Token Replay & Email Verification Flow
- **File:Line Evidence:**
  - `artifacts/linkcloud/functions/api/email-change/verify.ts:25-35, 100-118`
- **Why it is a problem:** A simple `GET` request (easily pre-fetched/scanned by enterprise email security proxies) triggers irreversible Firebase Auth + Firestore email change and mints a `customToken`. Furthermore, hitting the endpoint again after completion (`status === "completed"`) re-mints and returns a fresh Firebase Auth `customToken` (`line 103`).
- **Recommended fix:** Render confirmation UI on `GET` and commit the mutation + single-use token exchange strictly inside `POST`, rejecting custom token minting once `status === "completed"`.
- **Regression risk:** Medium — requires updating `verify-email` / `acctmgmt` client call and regression test mocks.

### Finding J-05 (Medium) — Isolate-Only Report Rate Limits, Open Unauthenticated Firestore Writes & Suspended Subcollection Rule
- **Severity:** Medium
- **Status:** **FAIL**
- **Area:** Firestore Security Rules & API Abuse Resistance
- **File:Line Evidence:**
  - `artifacts/linkcloud/functions/api/reports/submit.ts:24-61, 153` (`ipReportRateMap` & `groupCooldownMap` exist only in single-worker isolate RAM; no durable Firestore `submissionRateLimits` check across PoPs)
  - `artifacts/linkcloud/firestore.rules:202-213` (`users/{userId}/email_history` & `emailChanges` allow `create, update` if `isUser(userId)` rather than `isActiveUser(userId)` -> suspended/banned users can write subcollections)
  - `artifacts/linkcloud/firestore.rules:342-355, 366-375, 386-395` (unauthenticated client `create` still open directly on `reports`, `complaints`, and `contacts` bypassing Turnstile/IP limits; `auth_logs`/`auth_event_logs` at `521-559` also allow unauthenticated client `create`)
- **Why it is a problem:** Distributed bots across Cloudflare PoPs bypass in-memory report cooldowns or submit directly to Firestore `reports`/`complaints`/`contacts` without Turnstile or server IP throttling; suspended accounts retain write access to email history subcollections.
- **Recommended fix:** Move `reports`/`complaints`/`contacts` submissions cleanly behind rate-limited `/api/*` endpoints (closing direct unauthenticated Firestore `create`), change `firestore.rules:204,211` to `isActiveUser(userId)`, and persist report rate limits when abuse volume warrants.
- **Regression risk:** Medium — verify frontend `contact.tsx`, `complaint.tsx`, and `report-modal.tsx` route through `/api/*` before tightening `firestore.rules`.

### Finding J-06 (High) — Dependency Audit (`60` Advisories / `3` Critical via `bun audit`), Hardcoded Firebase Fallback & Missing `.env.example` Keys
- **Severity:** High
- **Status:** **FAIL**
- **Area:** Supply Chain Security & Configuration Integrity
- **File:Line Evidence:**
  - Direct **`bun audit`** execution (`bun audit v1.4.5`) against `bun.lock`: **`60` vulnerabilities (`3` critical, `28` high, `22` moderate, `7` low)**. *(Note: `npm audit` earlier failed with `ENOLOCK` — and can silently mislead to `0` — solely because the monorepo commits `bun.lock` rather than `package-lock.json`.)*
    - **Critical (`3`):** `cross-spawn@7.0.6` (`GHSA-ghv9-86vm-4v8m`, Windows batch command injection; via `@workspace/linkcloud > firebase-admin`, `eslint`, `@workspace/api-spec`), `websocket-driver@0.7.5` (`GHSA-v36f-rjg3-3v46`, message corruption/DoS; via `@workspace/linkcloud > firebase` & `firebase-admin`), `proxy-addr@2.0.7` (`GHSA-jqcg-44mw-7w3h`, IP spoofing; via `@workspace/api-server > express`).
    - **High/Moderate in `@workspace/linkcloud`:** `vite@7.3.6`, `zod@3.25.76`, `re2js@2.8.6`, `@grpc/grpc-js@1.9.16/1.14.4`, `source-map-js@1.2.1`, `esbuild@0.28.2`, `minimatch@10.2.6/9.0.9`, `brace-expansion@5.0.9/2.1.4`, `glob@10.5.0`, `fast-xml-parser@5.10.1`, `postcss-selector-parser@6.0.10`.
  - `artifacts/linkcloud/src/lib/firebase.ts:39-46` & `artifacts/linkcloud/src/server/seo-endpoints.ts:239-240` (fallback hardcoded `linkcloud-5bb2f` config if `VITE_*` vars unset)
  - Missing from `/.env.example` and `/artifacts/linkcloud/.env.example`: `TURNSTILE_SITE_KEY`, `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `CRON_SECRET`, `CLEANUP_CRON_SECRET`, `FIREBASE_WEB_API_KEY`, `VITE_WEBMASTER_UID`
  - Client string literal `"TURNSTILE_SECRET_KEY"` inside helper copy at `artifacts/linkcloud/src/pages/admin-settings.tsx:2407` (compiled in `admin-settings-CeuMWT4b.js`; label only, no secret value)
- **Recommended fix:** Triage & upgrade vulnerable packages via `bun audit` (prioritizing `firebase`, `firebase-admin`, `vite`, `zod`, `esbuild` and removing unused `@workspace/api-*` workspaces), document all active env vars in `.env.example`, warn/fail on missing `VITE_FIREBASE_PROJECT_ID` in production builds, and remove server secret var names from UI helper copy.
- **Regression risk:** Medium for major dependency upgrades; Low for `.env.example` & UI copy cleanup.

### Complete Environment Variable Audit Matrix

| Variable | Source Locations (`artifacts/linkcloud/` unless noted) | Purpose | Req/Opt | Scope | CF Type | `.env.example` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `VITE_FIREBASE_API_KEY` | `src/lib/firebase.ts`, `auth-api.ts`, `mobile-password-login.ts` | Client SDK + IdentityToolkit password sign-in fallback | Req | Build + Runtime | Text | Present |
| `VITE_FIREBASE_AUTH_DOMAIN` | `src/lib/firebase.ts` | Firebase Auth domain | Req | Build | Text | Present |
| `VITE_FIREBASE_PROJECT_ID` | `src/lib/firebase.ts`, `admin-api.ts`, `_firebase-admin.ts`, `_firestore.ts` | Client & fallback server project ID | Req | Build + Runtime | Text | Present |
| `VITE_FIREBASE_STORAGE_BUCKET` | `src/lib/firebase.ts` | Storage bucket config | Req | Build | Text | Present |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `src/lib/firebase.ts` | Sender ID config | Req | Build | Text | Present |
| `VITE_FIREBASE_APP_ID` | `src/lib/firebase.ts` | Firebase Web App ID | Req | Build | Text | Present |
| `VITE_CLOUDINARY_CLOUD_NAME` | `src/lib/cloudinary.ts` | Fallback Cloudinary cloud name | Opt | Build | Text | Present |
| `VITE_CLOUDINARY_UPLOAD_PRESET` | `src/lib/cloudinary.ts` | Unsigned upload preset | Opt | Build | Text | Present |
| `VITE_APP_URL` | `src/lib/auth.ts`, `functions/api/*`, `src/server/*` | Client continue URL & origin fallback | Opt | Build + Runtime | Text | Only app |
| `VITE_TURNSTILE_SITE_KEY` | `src/pages/submit.tsx`, `functions/api/groups/submit.ts:68` | Renders Turnstile widget on `/submit` | Cond Req (`public`) | Build + Runtime | Text | **MISSING** |
| `VITE_WEBMASTER_UID` | `src/lib/webmaster-config.ts:86` | Optional build-time client UID hint | Opt | Build | Text | **MISSING** |
| `APP_URL` | `functions/api/*`, `src/server/*` | Canonical origin for emails, sitemap, redirects | Req | Runtime | Text | Present |
| `SITE_URL` | `functions/api/*`, `src/server/*` | Fallback canonical origin | Opt | Runtime | Text | Present |
| `FIREBASE_PROJECT_ID` | `functions/api/*`, `src/server/*` | Authoritative Admin/REST project ID | Req | Runtime | Text | Present |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | `functions/api/email-change/_common.ts`, `src/server/*` | Service account JSON for JWT/Admin REST | Req | Runtime | **Secret** | Present |
| `FIREBASE_WEB_API_KEY` | `functions/api/auth/mobile-password-login.ts:104`, `auth-api.ts:895` | Server IdentityToolkit API key | Opt | Runtime | Secret/Text | **MISSING** |
| `RESEND_API_KEY` | `functions/api/admin/notify-user.ts`, `email-change/_resend.ts`, `groups/submit.ts` | Resend API key | Req (mail) | Runtime | **Secret** | Present |
| `RESEND_FROM_EMAIL` | `functions/api/admin/notify-user.ts`, `email-change/_resend.ts`, `groups/submit.ts` | Verified sender email | Req (mail) | Runtime | Text | Present |
| `MAIL_FROM` | `notify-user.ts`, `groups/submit.ts` | Legacy sender fallback | Opt | Runtime | Text | Present |
| `WEBMASTER_UID` | `src/lib/webmaster-config.ts:48-49` | Authoritative Webmaster UID | Req (prod) | Runtime | Text/Secret | Present |
| `BOOTSTRAP_ACCOUNT_UID` | `src/lib/webmaster-config.ts:60-61` | Root Webmaster custom `accountUid` (not Auth UID) | Opt/Transitional | Runtime | Text | Present |
| `TURNSTILE_SITE_KEY` | `functions/api/groups/submit.ts:68` | Server awareness of Turnstile site key | Opt | Runtime | Text | **MISSING** |
| `TURNSTILE_SECRET_KEY` | `functions/api/groups/submit.ts:69` | Turnstile `siteverify` secret | Cond Req (`public`) | Runtime | **Secret** | **MISSING** |
| `CRON_SECRET` | `functions/api/admin/cleanup-unverified.ts:88`, `workers/cleanup-scheduler/src/index.ts:40` | Auth secret between Worker Cron & Pages Function | Req (cron) | Runtime | **Secret** | **MISSING** |
| `CLEANUP_CRON_SECRET` | `cleanup-unverified.ts:88`, `admin-api.ts:1081` | Fallback alias for `CRON_SECRET` | Opt | Runtime | **Secret** | **MISSING** |
| `CLEANUP_ENDPOINT_URL` | `workers/cleanup-scheduler/wrangler.toml:9`, `src/index.ts:35` | Target URL called by Cron Worker | Req (worker) | Runtime | Text | N/A (wrangler) |
| `ALLOW_DEV_VERIFICATION_LINK` | `src/server/dev-email-change.ts:276` | Exposes verification URL in dev JSON only | Opt (dev) | Runtime | Text | Only app |

---

## Section K — Data Integrity, Routing & Cloudflare Functions Reliability

### Finding K-01 (High) — Cloudflare `_routes.json` Excludes `/robots.txt` (`functions/robots.txt.ts` Dead in Prod)
- **Severity:** High
- **Status:** **FAIL**
- **Area:** Cloudflare Pages Function Routing
- **File:Line Evidence:**
  - `artifacts/linkcloud/public/_routes.json:3-7` -> `"include": ["/api/*", "/sitemap.xml"]`
  - `artifacts/linkcloud/functions/robots.txt.ts:16-19` -> file itself documents that `_routes.json` serves static `public/robots.txt` instead!
  - `artifacts/linkcloud/public/robots.txt:26` -> hardcodes `https://community-link-hub.pages.dev/sitemap.xml`
- **Why it is a problem:** `functions/robots.txt.ts` never executes on Cloudflare Pages; Preview deployments and custom domains receive the static `community-link-hub.pages.dev` `Sitemap:` line instead of dynamic runtime origin / indexing toggles (`allowIndexing === false` -> `Disallow: /`).
- **Recommended fix:** Add `"/robots.txt"` to `artifacts/linkcloud/public/_routes.json` `"include"` array so `functions/robots.txt.ts` governs `allowIndexing` and dynamic `APP_URL` in production.
- **Regression risk:** Low.

### Finding K-02 (High) — Unencoded Firestore REST Paths & Non-Atomic Counter Writes in CF Functions
- **Severity:** High
- **Status:** **FAIL**
- **Area:** Cloudflare Firestore REST Integrity
- **File:Line Evidence:**
  - `artifacts/linkcloud/functions/api/telemetry/search-query.ts:80, 105` (raw `search_logs/${cleanKeyword}` without `encodeURIComponent`, plus read-modify-write count increment)
  - `artifacts/linkcloud/functions/api/telemetry/visitor-hit.ts` (non-atomic read-modify-write counter)
  - `artifacts/linkcloud/functions/api/admin/users/update.ts:183,199,207` & `functions/api/profile/sync-phone.ts:91,109,118` (omit `encodeURIComponent` on `+91...` `mobileIndex` IDs, inconsistent with `delete.ts:131` and `provision-phone-user.ts:59`)
- **Why it is a problem:** Spaces/Unicode search keywords break REST paths; concurrent hits overwrite each other losing counts; unencoded `+` characters risk REST path ambiguity across proxies.
- **Recommended fix:** Wrap all dynamic Firestore document IDs in `encodeURIComponent(...)` and use Firestore `:commit` `fieldTransforms` `increment` for counters.
- **Regression risk:** Low.

### Finding K-03 (High) — Non-Atomic User Sequence Provisioning & Unpaginated 100-Doc Cleanup
- **Severity:** High
- **Status:** **FAIL**
- **Area:** Account Sequence Concurrency & Scheduled Cleanup Reliability
- **File:Line Evidence:**
  - `artifacts/linkcloud/functions/api/auth/provision-user.ts:104-172` & `provision-phone-user.ts:146-184` (sequential read/write on `counters/userSequence` instead of transactional preconditions like `src/server/auth-api.ts:43-101`; also `if (sa)` skips Auth parity if service account is missing)
  - `artifacts/linkcloud/functions/api/admin/cleanup-unverified.ts:117-118, 144, 161` (hard `pageSize=100` cap with zero `nextPageToken` pagination; collapses `requireWebmasterAuth` `503` into `401`)
  - `artifacts/linkcloud/functions/api/admin/users/{status,update,delete}.ts` (no outer `try/catch` + `handleAdminFirestoreError`)
- **Why it is a problem:** Concurrent CF registrations can collide on sequential `accountUid`; cleanup stalls once unverified docs exceed 100 and misreports Firestore outages as `401 Unauthorized`; user-admin routes can emit unformatted 500 errors.
- **Recommended fix:** Use Firestore REST `:commit` preconditions (`exists: false` / `updateTime`) + retry loop and fail closed (`503`) on missing SA; add cursor pagination & preserve `503` in `cleanup-unverified.ts`; wrap `users/{status,update,delete}.ts` in `try/catch`.
- **Regression risk:** Medium.

---

## Section L — Quality, Performance, Quotas, & Technical Debt

### Finding L-01 (High) — Heavy Initial Entry Bundle (`762 kB`) & 35 Unbounded `getDocs` Scans
- **Severity:** High
- **Status:** **FAIL**
- **Area:** Performance, Mobile Load Time & Firestore Read Quota Exhaustion
- **File:Line Evidence:**
  - Built bundle size (`artifacts/linkcloud/dist/assets/index-CBaB4XIB.js`): **`762,208` bytes (`762.21` kB)** (plus preloaded `vendor-*` bundles; chunk size limit at `vite.config.ts:273` is `1000` kB)
  - Direct scan found **35 unbounded `getDocs(collection(db, ...))` calls**:
    - `LocationContext.tsx:112,196` (`districts`, `cities`)
    - `firestore.ts`: lines `180-182` (`states`,`districts`,`cities`), `437-438` (`groups`,`groupOwnership`), `1208` (`users`), `2236` (`deletionRequests`), `2398` (`categories`), `2544` (`reports`), `2577` (`contacts`), `2616` (`complaints`), `2984` (`platforms`), `3081` (`contentTypes`), `3169` (`languages`), `3261` (`groups`), `3304` (`groups`), `3359` (`platforms`), `3489-3659` (`categories`,`platforms`,`contentTypes`,`languages`), `3753` (`notifications`), `3886-3898` (`groups`,`reports`,`contacts`,`complaints`,`visitor_stats` in `getAdminStats`), `4320` (`audit_logs`), `4412` (`faqs`), `4427` (`help_articles`), `4575,4578,4725` (`states`,`districts`).
- **Why it is a problem:** Downloading entire `groups`, `users`, `reports`, `contacts`, `complaints`, and `audit_logs` collections client-side multiplies Firestore document reads (`429 RESOURCE_EXHAUSTED` quota exhaustion risk) and swells initial JS payload even after route splitting.
- **Recommended fix:** Lazy-load secondary authenticated/dashboard modules out of `index` (`<500 kB`), use `/api/admin/stats` (`getCountFromServer()`) for Overview counts, and enforce `query(..., limit(N))` + cursor pagination (`startAfter`) across public and admin tables.
- **Regression risk:** Medium.

### Finding L-02 (Medium) — Excessive Runtime Console Logging (`341` Statements) & Large Monolithic Files
- **Severity:** Medium
- **Status:** **FAIL**
- **Area:** Maintainability & Production Telemetry Noise
- **File:Line Evidence:**
  - Directly counted across `artifacts/linkcloud/`:
    - `src/`: **290** (`50` `console.log`, `160` `console.warn`, `80` `console.error`)
    - `functions/`: **46** (`2` `log`, `25` `warn`, `19` `error`)
    - `workers/`: **5** (`2` `log`, `3` `error`)
    - Total: **341** `console.*` calls
  - Monolith sizes: `firestore.ts` (~5,480 lines), `admin-settings.tsx` (`5,133` lines), `admin-groups.tsx` (`1,995` lines).
- **Recommended fix:** Strip client `console.log` statements via structured logger or build config and gradually split `firestore.ts` / `admin-settings.tsx` into domain modules.
- **Regression risk:** Low.

### SEO & `noindex` Hygiene Summary (**PASS** on client `page-meta.ts` / `groups.tsx` / `group-detail.tsx`)
- `App.tsx:373` invokes `useGlobalSEO()`; private routes (`/webmaster/*`, `/admin/*`, `/dashboard*`, `/login`, `/register`, `/acctmgmt`, etc.) enforce `noindex, nofollow` in `page-meta.ts` and `acctmgmt.tsx:48-49`. Pure category `/groups?category=...` sets canonical and `index`, while filtered combinations (`state`, `city`, `sort`, empty, unknown) correctly set `noIndex: true` (`groups.tsx:244-302`). Only prod `/robots.txt` routing (`K-01`) fails.

---

## Section M — Automated Test Execution & Verification Ledger (Fix Pass 2 Re-Run)

All **28** automated suites (`20` offline/unit/contract suites + `8` local port-3000 HTTP & headless Chromium Playwright suites) were directly executed against the current remediation codebase on top of `b2fdb05`.

### Test #7 (`scripts/test-phase1-remediation.cjs`) Contract Update Note
- **Why Test #7 Was Updated:** Test #7 previously tested the pre-visitor model where every unauthenticated submission failed before checking `submissionMode`. LinkCloud now supports `"closed" | "signin" | "public"` (`settings/site.submissionMode`) including anonymous visitor submissions persisted as `"pending"` with PII isolated in `groupOwnership/{groupId}`.
- **What Test #7 (`scripts/test-phase1-remediation.cjs:431-759`) Verifies Today:**
  - `(a)` `submissionMode: "signin"`: missing `Authorization` returns `401`; forged `Bearer forged.jwt.token` returns `401` (both Node & CF + live port `3000` probe).
  - `(b)` `submissionMode: "public"` with mocked Turnstile & settings: valid visitor payload (`submitterName` + `submitterEmail` + `visitorConsent`) is accepted as `status: "pending"` under `submitterType: "visitor"` with `submittedBy: ""` and PII isolated in `groupOwnership/{groupId}`; tampered privileged fields (`approved`, `featured`, `pinned`, `hidden`, `memberCount`, `joinCount`, `reportCount`, `submittedBy`) are stripped/zeroed server-side.
  - `(c)` `settings/site` unreachable: fails closed with `503` (both Node & CF).
  - `(d)` `submissionMode: "closed"`: rejected with `403` for both anonymous visitors and signed-in members. *(Phase 7 fix: updated mock active-user Bearer string `"active-user"` -> `"active.user.token"` at lines `550, 581, 746` so Node's 3-segment JWT pre-check passes cleanly to the `"closed"` `403` branch without weakening any token check.)*

### Direct Execution Results (`28 / 28` Suites Passed — `0` Failed Locally)

| Script / Command | Status | Observed Counts / Evidence | Notes |
| :--- | :--- | :--- | :--- |
| `npm run typecheck` & `npm --prefix artifacts/linkcloud run typecheck` | **PASS** (exit 0) | 0 TypeScript errors | Verified after Phase 6 + Phase 7 edits |
| `node scripts/sync-rules.cjs --check` | **PASS** (exit 0) | `30,429` bytes identical | Root & `artifacts/linkcloud/firestore.rules` |
| `npm run build` | **PASS** (exit 0) | `dist/index.html` === `artifacts/linkcloud/dist/index.html`; `index-DHqOlt2D.js` = `441.27 kB` (`94.16 kB` gzip) | Zero chunk-size warnings; `0` stale `/assets/` leaks |
| `scripts/forensic-verification-suite.cjs` | **PASS** (exit 0) | **`70 / 70 passed`** | Full closure + parity criteria |
| `artifacts/linkcloud/scripts/forensic-verification.cjs` | **PASS** (exit 0) | **`17 / 17 passed`** (`0` failed) | False-zero exit fixed (`process.exit(1)` on failure) |
| `scripts/test-location-and-filters.cjs` | **PASS** (exit 0) | **`8 / 8 passed`** | 3-layer location visibility, all-location forms, filter deadlock fix |
| `scripts/test-settings-registry.cjs` | **PASS** (exit 0) | **`12 / 12 passed`** | Settings validation, moderation reason >=10, mocked Resend alerts |
| `scripts/test-settings-reset.cjs` | **PASS** (exit 0) | **`18 / 18 passed`** | Manifest tiers, confirmation phrase, idempotency, storage allowlist |
| `scripts/test-settings-behavior.cjs` | **PASS** (exit 0) | **`23 / 23 passed`** | Zero hardcoded contacts, `settings/site` normalization |
| `scripts/test-settings-seo-dedup.cjs` | **PASS** (exit 0) | **`24 / 24 passed`** | SEO head dedup, `noindex` rules, canonical sanitization |
| `scripts/test-submission-modes.cjs` | **PASS** (exit 0) | **`14 / 14 passed`** | `closed`/`signin`/`public`, fail-closed Turnstile, rate limits |
| `scripts/test-group-validation-security.cjs` | **PASS** (exit 0) | **`16 / 16 passed`** | Node + CF submit parity, rules limits (`150/200/2000/2000/25`) |
| `scripts/test-email-change-regression.cjs` | **PASS** (exit 0) | **`14 / 14 passed`** | 429 -> 503 mapping, `GET` vs `POST` verification parity |
| `scripts/test-gate1-cms.cjs` | **PASS** (exit 0) | **`46 / 46 passed`** | CMS draft/publish, XSS guard, zero fake FAQ/help fallbacks |
| `scripts/test-core-features-regression.cjs` | **PASS** (exit 0) | **`14 / 14 passed`** | Core 13-area E2E contract checks |
| `scripts/test-all-panels-integration.cjs` | **PASS** (exit 0) | **`32 / 32 passed`** | Panel RBAC, registration guard, Cloudinary settings |
| `scripts/test-3-identity-authorization.cjs` | **PASS** (exit 0) | **`36 / 36 passed`** | Root execution works without manual `NODE_PATH`; rules subcollections fixed |
| `scripts/test-firestore-security-behavior.cjs` | **PASS** (exit 0) | **`10 / 10 passed`** | Client SDK + rules parity checks |
| `scripts/test-webmaster-panel-behavior.cjs` | **PASS** (exit 0) | **`39 / 39 passed`** | Webmaster panel behavior & API checks |
| `scripts/test-cleanup-scheduler.cjs` | **PASS** (exit 0) | **`4 / 4 passed`** | Cron worker `CRON_SECRET` fail-closed, scheduled POST, `/health` |
| `scripts/test-telemetry-behavior.cjs` | **PASS** (exit 0) | **`7 / 7 passed`** | Search/visitor telemetry sanitization & Hindi/Unicode |
| `scripts/test-integrations-behavior.cjs` | **PASS** (exit 0) | **`15 / 15 passed`** | Cloudinary URL optimization & zero `CLOUDINARY_API_SECRET` in client |
| `scripts/verify-visitor-hit.cjs` | **PASS** (exit 0) | **`5 / 5 passed`** | Server-authoritative telemetry & `/submit` route |
| `scripts/test-phase1-remediation.cjs` *(HTTP port 3000)* | **PASS** (exit 0) | **`13 / 13 passed`** (`UNIT 3/3, SIM 1/1, HTTP 3/3, STATIC 6/6`) | Covers Test #7 `(a)-(d)` + auth/reports/tags hardening |
| `scripts/test-registration-security.cjs` *(HTTP port 3000)* | **PASS** (exit 0) | **`13 / 13 passed`** | Anti-enumeration `403`, rate limit `429`, fail-closed provisioning |
| `scripts/test-robots-blocker-fix.cjs` *(HTTP port 3000)* | **PASS** (exit 0) | **`9 / 9 passed`** | Stateless `200` `/robots.txt`, `_routes.json` parity, `/sitemap.xml` `503` isolation |
| `scripts/test-cloudflare-routing-audit.cjs` *(HTTP port 3000)* | **PASS** (exit 0) | **`10 / 10 passed`** | `43` `/api/*` + `/sitemap.xml` + `/robots.txt` vs `74` SPA routes |
| `scripts/test-acctmgmt-auth-handler.cjs` *(HTTP + Playwright)* | **PASS** (exit 0) | **`14 / 14 passed`** | Interactive password reset, `verifyEmail`, `recoverEmail`, `verifyAndChangeEmail` |
| `scripts/test-browser-seo.cjs` *(HTTP + Playwright)* | **PASS** (exit 0) | **`6 / 6 passed`** | Live DOM canonical, `noindex`, single meta tags, zero `pageerror` |
| `scripts/test-gap-closure-sitemap-cms.cjs` *(HTTP + Playwright)* | **PASS** (exit 0) | **`42 / 42 passed`** | Published/draft CMS pages, Footer/Navbar explore links, mobile 375px |
| `scripts/test-responsive-a11y.cjs` *(HTTP + Playwright)* | **PASS** (exit 0) | **`49 / 49 passed`** | `360/390/768/1280px` light/dark layout, zero overflow, zero missing image alt |
| `bun audit` dependency upgrades (`J-06`) | **BLOCKED** | `60` advisories documented in `docs/DEPENDENCY_PLAN.md` | Explicitly blocked by `"no dependency changes"` hard limit |
| Live Firebase Rules Emulator / Live Cloudflare Deploy / Live Resend | **BLOCKED** | Not executed | Forbidden by local-source-only / no-live-deploy hard limit |

---

## Webmaster Lockout Safety Checklist (Production Cutover Verification)

Before disabling `ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK` (`artifacts/linkcloud/src/lib/webmaster-config.ts:19-62`, defaults `false`), confirm every item below in Firebase Console & Cloudflare Pages:

### 1. Required Firestore Documents, Fields & Expected Values
1. **`webmaster/{YOUR_FIREBASE_AUTH_UID}`** (`functions/api/admin/_admin-common.ts:147-153`, `server/admin-api.ts:164-173`, `firestore.rules:17-18`):
   - `role`: `"webmaster"` *(string)*
   - `active`: `true` *(boolean — `active !== false` required)*
   - `uid`: `"{YOUR_FIREBASE_AUTH_UID}"` *(string, recommended)*
2. **`users/{YOUR_FIREBASE_AUTH_UID}`** (`functions/api/admin/_admin-common.ts:156-159`, `server/admin-api.ts:177-186`, `firestore.rules:21-26`):
   - `role`: `"webmaster"` *(string)*
   - `status`: `"active"` *(string — MUST equal `"active"`)*
   - `suspended`: `false` *(boolean, omitted or `false`)*
   - `banned`: `false` *(boolean, omitted or `false`)*
   - `accountUid`: matches your Webmaster `accountUid` / `BOOTSTRAP_ACCOUNT_UID` if using mobile-password bootstrap login (`auth-api.ts`)
3. **Firebase Auth Custom Claims** (`AuthContext.tsx:328`):
   - Custom token claim `{ role: "webmaster" }` (recommended alongside `webmaster/{uid}` doc so client claims match server).

### 2. Required Environment Variables (Cloudflare Pages & Worker)
| Variable | Environment | Required Value / Purpose |
| :--- | :--- | :--- |
| `WEBMASTER_UID` | Production + Preview (Runtime) | Exact Firebase Auth UID of the primary Webmaster (`src/lib/webmaster-config.ts:54-62`) |
| `BOOTSTRAP_ACCOUNT_UID` | Production + Preview (Runtime, Optional) | Root Webmaster custom `accountUid` (not Firebase Auth UID) if used |
| `ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK` | Omit or `"false"` in steady state | Only set `"true"` temporarily during Webmaster UID migration if `/webmaster/{uid}` or `WEBMASTER_UID` is missing |
| `FIREBASE_PROJECT_ID` | Production + Preview (Runtime) | Exact Firebase project ID (`linkcloud-5bb2f`) |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | Production + Preview (**Secret**) | Full service-account JSON for server ID-token verification & Firestore REST |
| `APP_URL` | Production + Preview (Runtime) | Canonical origin (`https://community-link-hub.pages.dev` or custom domain); drives CORS allowlist, sitemap, emails |
| `TURNSTILE_SITE_KEY` / `VITE_TURNSTILE_SITE_KEY` | Production + Preview | Cloudflare Turnstile site key (required if `submissionMode === "public"`) |
| `TURNSTILE_SECRET_KEY` | Production + Preview (**Secret**) | Cloudflare Turnstile verify secret (`503` fail-closed if unset under `submissionMode === "public"`) |
| `CRON_SECRET` | Production + Worker (**Secret**) | Shared secret matching `X-Cron-Secret` between `workers/cleanup-scheduler` and `/api/admin/cleanup-unverified` |
| `RESEND_API_KEY` / `RESEND_FROM_EMAIL` | Production + Preview | Resend mail secret & verified sender address (`503`/`500` handled gracefully if unset) |
| `VITE_FIREBASE_*` (6 vars) | Build + Preview | Client Firebase Web SDK configuration (`API_KEY`, `AUTH_DOMAIN`, `PROJECT_ID`, `STORAGE_BUCKET`, `MESSAGING_SENDER_ID`, `APP_ID`) |

---

## Requirements `R1..R10` Status Ledger

| Req | Requirement Summary | Status | Commit / Evidence |
| :--- | :--- | :--- | :--- |
| **`R1`** | Webmaster UID hardening (`WEBMASTER_UID`, opt-in transitional fallback off by default, zero client hardcoded UID, lockout docs) | **PASS** (code); Live doc verify **BLOCKED** | `26f3608`, `src/lib/webmaster-config.ts`, Lockout Checklist above |
| **`R2`** | Anonymous visitor `submissionMode` contract, fail-closed Turnstile, PII isolation (`groupOwnership`), Test #7 parity | **PASS** | `26f3608`, Phase 7 `test-phase1-remediation.cjs` (`13/13`), `test-submission-modes.cjs` (`14/14`) |
| **`R3`** | Restore Default Settings (`reset-manifest.ts` tiers, confirmation phrase, `audit_logs` idempotency, `?tab=system` + `#webmaster-maintenance`, root/dist parity) | **PASS** | `26f3608`, `3cc97c8`, `test-settings-reset.cjs` (`18/18`), `RESTORE_BTN_COUNT=1` |
| **`R4`** | 3-Layer location visibility (`showGroupLocation`, mask disabled locations without deleting groups, all-location form pickers, shared `formatLocation` & `GroupLocationLine`) | **PASS** | `abe1d00`, `test-location-and-filters.cjs` (`8/8`) |
| **`R5`** | Directory Filter Management (`useDirectoryFilters`, State-OFF District/City un-deadlocked, clean URL param sync, mobile empty Filter drawer hidden) | **PASS** | `abe1d00`, `test-location-and-filters.cjs` (`8/8`), `test-settings-behavior.cjs` (`23/23`) |
| **`R6`** | Legacy data compatibility (`normalizeLegacyTagsArray` + `trimTagsInputToMax` `"Auto-trim to max tags"`, canonical lowercase `linkStatus`, `auditLogs`/`auth_logs` consolidated to `audit_logs`/`auth_event_logs`) | **PASS** (code); Live data backfill **BLOCKED** | `3cc97c8`, `test-group-validation-security.cjs` (`16/16`) |
| **`R7`** | Security hardening (allowlisted CORS, `email-change/verify` `POST` mutation + single-use token, active-user rule for subcollections, API-only `reports`/`complaints`/`contacts`, `.env.example` keys, zero `bun.lock` changes) | **PASS** (code) / **BLOCKED** (`J-06` lockfile upgrades) | `26f3608`, `docs/DEPENDENCY_PLAN.md`, `test-email-change-regression.cjs` (`14/14`) |
| **`R8`** | Cloudflare parity (`/robots.txt` in `_routes.json`, `encodeURIComponent` on Firestore REST IDs, atomic sequences/counters, `cleanup-unverified` pagination, `workers/cleanup-scheduler` test, test-runner exit-code & `NODE_PATH` fixes) | **PASS** | `5855d28`, `test-robots-blocker-fix.cjs` (`9/9`), `test-cloudflare-routing-audit.cjs` (`10/10`), `test-cleanup-scheduler.cjs` (`4/4`) |
| **`R9`** | Zero dummy/PII placeholders (`linkcloud111@gmail.com` purged, neutral names/phones/domains, `<PhoneInput>` on auth/webmaster login, stale root `/index.html` + `/assets/` removed, dead components pruned) | **PASS** | `26f3608`, `3cc97c8`, `60b1145`, `grep` `dist/` = `0` hits |
| **`R10`** | Quality & performance (`index` bundle `<500 kB` at `441.27 kB`, bounded `limit()` queries across `firestore.ts`/`LocationContext`, `0` missing `<button type>`, build `pure` console hygiene, `docs/GLOSSARY.md` synced, `28/28` suites + `AUDIT_REPORT_2.md`) | **PASS** | `b2fdb05`, Phase 7 (`docs/GLOSSARY.md`, `test-responsive-a11y.cjs` `49/49`, `28/28` suites passed) |

---

## Severity-Sorted Master Summary Table (Post-Fix Pass 2 Status)

| ID | Severity | Area | Commit / Evidence | Status |
| :--- | :--- | :--- | :--- | :--- |
| `A-01` | **Critical** | Stale root `/index.html` + `/assets/` removed; `dist/` === `artifacts/linkcloud/dist/` | `26f3608`, `forensic-verification-suite.cjs` (`70/70`) | **PASS** |
| `J-01` | **Critical** | Turnstile fails closed (`503`) in `public` mode when secret unset | `26f3608`, `test-submission-modes.cjs` (`14/14`) | **PASS** |
| `C-01` | **High** | `showGroupLocation` privacy toggle added, wired & reset-safe | `abe1d00`, `test-location-and-filters.cjs` (`8/8`) | **PASS** |
| `C-03` | **High** | Approved groups preserved on disabled locations; all 6 form files expose disabled choices | `abe1d00`, `test-location-and-filters.cjs` (`8/8`) | **PASS** |
| `D-01` | **High** | State-OFF District/City filter deadlock fixed via `computeDirectoryAvailableLocations` | `abe1d00`, `test-location-and-filters.cjs` (`8/8`) | **PASS** |
| `G-01` | **High** | Legacy `tags` normalized on read + `"Auto-trim to max tags"` helper in editors | `3cc97c8`, `dashboard-edit.tsx`, `admin-groups.tsx` | **PASS** |
| `J-02` | **High** | Transitional UID fallback gated behind opt-in `ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK=true` & stripped from client dist | `src/lib/webmaster-config.ts`, `forensic-verification-suite.cjs` | **PASS** (code); Live doc verify **BLOCKED** |
| `J-03` | **High** | Wildcard `Access-Control-Allow-Origin: *` replaced by `APP_URL`-backed origin allowlist across all endpoints | `26f3608`, `grep` = `0` wildcard headers | **PASS** |
| `J-04` | **High** | `/api/email-change/verify` renders confirmation on `GET`, mutates strictly on `POST`, blocks completed token replay | `26f3608`, `test-acctmgmt-auth-handler.cjs` (`14/14`) | **PASS** |
| `J-06` | **High** | `.env.example` vars & UI secret-name copy fixed; `bun.lock` CVE upgrades (`60` advisories) documented in `docs/DEPENDENCY_PLAN.md` | `26f3608`, `docs/DEPENDENCY_PLAN.md` | **PARTIAL / BLOCKED** *(zero dependency changes allowed)* |
| `K-01` | **High** | `/robots.txt` included in `_routes.json` (root & app parity) | `5855d28`, `test-robots-blocker-fix.cjs` (`9/9`) | **PASS** |
| `K-02` | **High** | `encodeURIComponent` on REST IDs + atomic Firestore REST counter transforms | `5855d28`, `test-telemetry-behavior.cjs` (`7/7`) | **PASS** |
| `K-03` | **High** | Atomic `_sequence.ts` user provisioning, paginated `cleanup-unverified`, `try/catch` on `admin/users/*` | `5855d28`, `test-registration-security.cjs` (`13/13`) | **PASS** |
| `L-01` | **High** | Initial `index` bundle cut to **`441.27 kB`** (`94.16 kB` gzip) + bounded `limit()` queries across `firestore.ts` / `LocationContext` | `b2fdb05`, `npm run build` | **PASS** |
| `M-01` | **High** | `forensic-verification.cjs` exit code fixed (`17/17`), root `NODE_PATH` fixed (`36/36`), `dist/` parity fixed (`70/70`) | `5855d28`, all test runners exit accurately | **PASS** |
| `A-02` | **Medium** | `?tab=system` URL sync + `#webmaster-maintenance` anchor wired in `admin-settings.tsx` | `3cc97c8`, `test-settings-reset.cjs` (`18/18`) | **PASS** |
| `C-02` | **Medium** | `GroupLocationLine` + `formatPublicGroupLocation` align card/detail/SEO visibility | `abe1d00`, `test-location-and-filters.cjs` (`8/8`) | **PASS** |
| `C-04` | **Medium** | Single `formatLocation` helper used across all 7+ UI surfaces | `abe1d00`, `src/lib/location-utils.ts` | **PASS** |
| `D-02` | **Medium** | `useDirectoryFilters` syncs effective params, hides mobile empty drawer, strips orphan filter keys | `abe1d00`, `test-location-and-filters.cjs` (`8/8`) | **PASS** |
| `G-02` | **Medium** | Canonical lowercase `linkStatus` (`"active" \| "inactive" \| "unknown"`) across writers/readers | `3cc97c8`, `group-validation.ts`, `admin-groups.tsx` | **PASS** |
| `G-03` | **Medium** | `auditLogs`/`auth_logs` retired for writes; `auth-logger.ts` consolidated to `auth_event_logs` | `3cc97c8`, `firestore.rules:516`, `auth-logger.ts` | **PASS** |
| `H-01` | **Medium** | `0` unannotated `<button>` elements, badge pills normalized, Playwright `49/49` PASS across `360–1280px` light/dark *(avatar/spinner `rounded-full` kept)* | `b2fdb05`, `test-responsive-a11y.cjs` (`49/49`) | **PASS** |
| `I-01` | **Medium** | `linkcloud111@gmail.com` completely purged from `src/` and built `dist/` | `60b1145`, `grep dist/` = `0` hits | **PASS** |
| `I-02` | **Medium** | Neutralized dummy names/phones/domains, adopted `<PhoneInput>` on auth/webmaster login, pruned dead components *(root template `/lib/*` preserved untouched per scope rules)* | `3cc97c8`, `60b1145` | **PASS** |
| `J-05` | **Medium** | `email_history`/`emailChanges` require `isActiveUser()`; `reports`/`complaints`/`contacts` API-routed with durable rate buckets | `26f3608`, `firestore.rules:204,211,342-395` | **PASS** |
| `L-02` | **Medium** | Production build strips `console.log`/`info`/`debug` (`esbuild.pure`); noisy debug logs removed | `b2fdb05`, `vite.config.ts` | **PASS** |
| `M-02` | **Medium** | Added `test-cleanup-scheduler.cjs` (`4/4`) & `test-location-and-filters.cjs` (`8/8`); live Firebase Emulator suite **BLOCKED** locally | `5855d28`, `abe1d00` | **PASS** (offline) / **BLOCKED** (emulator) |
| `A-03` | **Info** | Zero Service Workers / cache hijack scripts | `vite.config.ts`, repo scan | **PASS** |

FIX PASS 2 COMPLETE (LOCAL VERIFICATION PASSED; `J-06` LOCKFILE UPGRADES & LIVE DEPLOY/EMULATOR CHECKS BLOCKED BY HARD LIMITS)
