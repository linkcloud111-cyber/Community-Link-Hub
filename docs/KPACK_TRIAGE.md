# LinkCloud K-Pack Triage (`docs/KPACK_TRIAGE.md`)

**Date:** 2026-12-20  
**Mode:** Strictly local-only; zero live Firebase/email/Cloudflare calls; zero dependency or `firestore.rules` changes.  
**Git Status:** `fatal: not a git repository (or any of the parent directories): .git` (container snapshot omits `.git`).  
**Baseline:** Prior phase (`X0–X5`) verified: `compile_applet` PASS, `lint_applet` PASS, root & workspace `typecheck` PASS, `sync-rules.cjs --check` PASS (`30,903` B), `64/64` offline & mocked-browser suites PASS.

---

## K1 — Official Channels Switch

### Reproduced Issues (`file:line`)
1. **Duplicate channel lists with no shared module or visibility switches:**
   - `artifacts/linkcloud/src/components/footer.tsx:78-89` builds a hardcoded 10-item `socialLinks` array (including speculative `(settings as { discordUrl?: string }).discordUrl` not present in `SiteSettings` or Settings UI).
   - `artifacts/linkcloud/src/lib/seo-head-core.ts:442-453` duplicates the same 10 URLs inline for JSON-LD `Organization.sameAs`.
   - `artifacts/linkcloud/src/pages/contact.tsx` and `artifacts/linkcloud/src/pages/about.tsx` do not consume a shared official channels list at all.
2. **Missing master switch and per-channel switches:**
   - `artifacts/linkcloud/src/lib/types.ts:444-454`, `default-site-settings.ts:92-101`, `settings-validation.ts:62-74`, `public-bootstrap.ts:88-96`, `reset-manifest.ts:723-732`, and `admin-settings.tsx:1840-1910` define 9 URL keys (`whatsappUrl`, `telegramUrl`, `youtubeUrl`, `instagramUrl`, `facebookUrl`, `linkedinUrl`, `twitterUrl`, `redditUrl`, `githubUrl`) with zero master toggle (`officialChannelsEnabled`) and zero per-channel toggles (`officialChannelsVisibility`).
3. **Weak URL validation (`http://` and wrong-platform URLs allowed):**
   - `artifacts/linkcloud/src/lib/contact-utils.ts:61-73` (`cleanPublicUrl`) accepts both `http:` and `https:` and does not check that a channel URL belongs to the expected platform host (e.g., `whatsapp.com`/`wa.me` for WhatsApp, `t.me`/`telegram.me` for Telegram, etc.).
   - No live preview of visible Official Channels exists in `admin-settings.tsx`.

### Planned Minimal Fix
- Create single module `artifacts/linkcloud/src/lib/social-channels.ts` defining the 9 official channels, strict `https://` + per-platform host validator (rejects `#`, `http://`, placeholders, empty values, wrong hosts), and `resolveOfficialChannels(settings)`.
- Add `officialChannelsEnabled?: boolean` (default `true`, safe because all URLs default blank) and `officialChannelsVisibility?: Partial<Record<OfficialChannelKey, boolean>>` (defaults all `true`) across `types.ts`, `default-site-settings.ts`, `settings-validation.ts`, `public-bootstrap.ts`, and `reset-manifest.ts`.
- Create reusable `OfficialChannelsBlock.tsx` used in `footer.tsx`, `contact.tsx`, `about.tsx`, and Settings live preview; reuse `resolveOfficialChannels()` in `seo-head-core.ts` for JSON-LD `sameAs`.
- Add master switch, per-channel toggles, inline URL validation hints, and live preview in `admin-settings.tsx`.

---

## K2 — Truthful Global Copy

### Reproduced Issues (`file:line`)
1. `artifacts/linkcloud/src/components/dashboard/RecentGroups.tsx:98` — `"Share your Telegram channels, WhatsApp groups, or Discord servers with thousands of verified community seekers."` (`thousands` + `verified`).
2. `artifacts/linkcloud/src/lib/format.ts:97` — `` `Verified group links across ${statesStr} states & UTs, ${categoriesStr} categories and ${platformsStr} platforms.` `` (`Verified` claim for unreviewed copy).
3. `artifacts/linkcloud/src/lib/edge-seo.ts:766` — `subtitle: isPureCategoryPage ? ... : "Verified Directory"`.
4. `artifacts/linkcloud/src/lib/edge-seo.ts:982` — `subtitle: group.categoryName || "Verified Community"`.
5. `artifacts/linkcloud/src/pages/groups.tsx:214` — `"Verified Directory"`.
6. `artifacts/linkcloud/src/pages/group-detail.tsx:127` — `"Verified Community"`.
7. `artifacts/linkcloud/src/pages/home.tsx:226` — `"Discover & Join Verified Communities"`.
8. `artifacts/linkcloud/src/pages/home.tsx:372` — `label: "Verified Communities"`.
9. `artifacts/linkcloud/src/pages/home.tsx:623` — `"Handpicked high-engagement verified groups"`.
10. `artifacts/linkcloud/src/pages/home.tsx:820` — `"Freshly verified links added to the directory"`.
11. `artifacts/linkcloud/src/pages/register.tsx:120` — `"submit and manage verified community group listings."`.
12. `artifacts/linkcloud/src/pages/submit.tsx:75` — `"Submit a verified community invite link for moderation..."`.
13. `artifacts/linkcloud/src/lib/cms-schema.ts:621` & `:666` — `"verified support address"`, `"Submit verified public invite URLs"`. *(Note: `cms-schema.ts:102` is in `KNOWN_LEGACY_PLACEHOLDERS` to detect old placeholder text in Firestore, NOT rendered copy.)*
14. `artifacts/linkcloud/src/components/navbar.tsx:244` — fallback `"Verified Member"` when displayName is missing.
15. **Editable Footer Description:** Already bound to single key `settings.footerDescription` (`admin-settings.tsx:1488-1500`, `footer.tsx:71-73`, `default-site-settings.ts:58-59`). If live footer shows `"India's leading verified platform..."`, it resides in live Firestore `settings/site.footerDescription` (owner must update via Webmaster Settings after deploy).

### Planned Minimal Fix
- Replace every unverifiable claim across the files above with neutral factual copy (`moderated`, `public`, `approved`, `reviewed`, `listed`, `community seekers`).
- Add `scripts/test-kpack-k1-k5.cjs` scanner covering defaults, fallbacks, templates, `index.html`, and `edge-seo.ts` for forbidden claim words (`leading`, `#1`, `number one`, `thousands`, `millions`, `largest`, `trusted by`, and unreviewed `verified` community/group/link/directory/platform phrases).

---

## K3 — Visitor Submit Flow

### Reproduced Issues (`file:line`)
1. **Numeric prefix on final button:** `artifacts/linkcloud/src/pages/submit.tsx:1467` renders `submitLabel="17. Final Submit"`. (Also `16. Preview & Confirm Submission` on line `1433`.)
2. **Slow failure & wrong ordering on final submit:** `submit.tsx:407-505` runs `uploadMediaToCloudinary(pendingLogoFile)` (network upload) BEFORE verifying an active auth session token or refreshing/validating credentials and server readiness. If the session expired mid-form, it uploads the logo first, then fails at `createGroup` after several seconds with a generic error toast instead of checking auth first.
3. **No draft preservation or mid-submit session-expired dialog:** `submit.tsx` stores zero draft data in `sessionStorage` and redirects immediately at line `182` (`setWouterLocation("/login?redirect=%2Fsubmit")`) when `!user`, losing any entered fields if a session expires mid-submit.
4. **No visible submission progress steps:** `GroupSubmissionPreviewModal.tsx:86` shows only a flat `"Submitting..."` spinner with no step status (`Checking account`, `Uploading logo`, `Saving community`).
5. **Sign-in gate before form:** When `submissionMode === "signin" && !user`, lines `633-660` show a sign-in gate cleanly, and `useEffect` redirects to `/login?redirect=%2Fsubmit`, **but** if `settings.submissionMode` flips from `public` to `signin` or session expires while open, the form should immediately preserve the draft in `sessionStorage` and show a clear sign-in dialog returning via safe `redirect` validation.
6. **Top-layer toast & preview modal z-index/scroll:** `sonner.tsx` relies on Sonner's default positioning without explicit `z-index` above `ModalShell` (`z-[60]`) and mobile `env(safe-area-inset-top)` offset.

### Planned Minimal Fix
- Create `artifacts/linkcloud/src/lib/submit-draft.ts` (`sessionStorage`, form content only — never passwords/tokens/files, 24-hour TTL, cleared on successful submit or expiry).
- Update `submit.tsx`:
  - Show sign-in gate cleanly before the form when `signin` mode and signed out.
  - Check auth/token validity & form validation BEFORE any Cloudinary upload, duplicate check, or slow API call.
  - Show explicit progress steps (`Checking account & details`, `Uploading logo`, `Saving community for review`) inside `GroupSubmissionPreviewModal`.
  - If auth expires mid-submit, save draft to `sessionStorage`, show an explicit "Session Expired — Sign in to continue" dialog keeping all form fields, and return to `/submit` through existing safe redirect validation to restore the draft automatically.
  - Replace `"17. Final Submit"` with `"Submit for review"` (and `"16. Preview & Confirm Submission"` -> `"Preview & Confirm Submission"`).
- Update `sonner.tsx` with explicit top-layer `style={{ zIndex: 9999 }}` and `offset`/`mobileOffset` respecting safe-area insets.

---

## K4 — Always Current Information

### Reproduced Issues (`file:line`)
1. **No deploy version file or client update banner:** `artifacts/linkcloud/public/` has no `version.json`, Vite build emits no version artifact, and `App.tsx` does not compare build versions on focus/interval or prompt `"Update available. Refresh"`.
2. **No `public/_headers` file:** `artifacts/linkcloud/public/_headers` is absent, so `index.html` and `version.json` do not explicitly declare `Cache-Control: no-cache, must-revalidate` at the Cloudflare static asset layer.
3. **Admin & member lists lack universal `"Last updated"` + focus/reconnect auto-refresh:** `admin-groups.tsx`, `admin-users.tsx`, `admin-reports.tsx`, and `dashboard.tsx` lack a unified hook/bar for `Last updated`, manual refresh, window focus refresh, and `online` reconnect refresh.
4. **`docs/UPDATE_PROPAGATION.md`:** Does not yet document `version.json`, `index.html` revalidation header, `_headers`, or client list focus/reconnect refresh policy.

### Planned Minimal Fix
- Add Vite build plugin in `artifacts/linkcloud/vite.config.ts` generating `version.json` (`{ version, builtAt }`) in `dist/` (and inject `VITE_BUILD_VERSION` / `__LC_BUILD_VERSION__` constant at build time).
- Add `artifacts/linkcloud/public/_headers` (mirrored to `public/_headers`) setting `Cache-Control: no-cache, must-revalidate` for `/index.html`, `/`, and `/version.json`, and `no-store` for `/api/*` defaults (while Functions set explicit TTLs).
- Add `artifacts/linkcloud/src/components/UpdateAvailableBanner.tsx` (polls `/version.json` with `cache: "no-store"` on window focus + every 3 minutes; shows non-blocking `"Update available. Refresh"` banner; never auto-reloads while any form input is dirty or focused).
- Add `artifacts/linkcloud/src/hooks/useFreshList.ts` + `ListFreshnessBar.tsx` showing `"Last updated <time>"`, manual Refresh button, and automatic refresh on `focus` and `online`, wired into `admin-groups.tsx`, `admin-users.tsx`, `admin-reports.tsx`, and `dashboard.tsx`.
- Update `docs/UPDATE_PROPAGATION.md` with every TTL, `_headers`, `version.json`, and list refresh rule.

---

## K5 — Email Visibility & Live Test Script

### Reproduced Issues (`file:line`)
1. **No `"Email self-check"` table in `Settings > Email`:** `artifacts/linkcloud/src/pages/admin-settings.tsx:3940-4104` displays provider selection (`Resend`, `Mailjet`, `Off`) and quota caps, plus a link to `/webmaster/notifications`, but has no per-template self-check table showing provider (`Firebase native` vs `custom`), last sent time & status from `mailLogs` (`accepted`, `delivered`, `bounced`, `failed`, `skipped`), latest error reason, or per-row `"Send test"` action.
2. **Missing owner walkthrough script:** `docs/LIVE_TEST_SCRIPT.md` does not exist.

### Planned Minimal Fix
- Create `artifacts/linkcloud/src/components/admin/EmailSelfCheckTable.tsx` mounted in `Settings > Email` (`admin-settings.tsx`), reading `fetchAdminMailStatus()`, listing Firebase-native emails (`verify-email`, `password-reset`) explicitly as `"Sent by Firebase — status not visible here"` and all 11 managed custom templates (`DEFAULT_EMAIL_TEMPLATE_DEFS`) with provider, last sent timestamp, status badge (`accepted`, `delivered`, `bounced`, `failed`, `skipped`, `never sent`), latest error reason, and `"Send test"` button calling existing `sendAdminTestEmail(key)` (with live refresh after send).
- Create comprehensive `docs/LIVE_TEST_SCRIPT.md` covering every role (visitor, member, webmaster), device (mobile, desktop), and flow with exact clicks, expected screen, expected email + provider, inbox/spam check instructions, and what diagnostic info to send back on failure.
