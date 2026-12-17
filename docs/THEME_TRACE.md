# LinkCloud Theme Trace & Consolidation Record (H1)

**Date:** 2026-12-17  
**Canonical Policy:** `themePolicy: { mode: "system" | "light" | "dark", locked: boolean }`  
**Canonical Default:** `{ mode: "system", locked: false }`  
**Single Source Module:** `artifacts/linkcloud/src/lib/theme-policy.ts`

---

## 1. Pre-Fix Theme Inventory (Every Key, Default, Storage, Provider, Script, Middleware, CSS & Control)

| Layer | File / Location | Key / Symbol | Pre-Fix Value / Behavior | Defect / Root Cause |
| :--- | :--- | :--- | :--- | :--- |
| TypeScript Schema | `artifacts/linkcloud/src/lib/types.ts:409` | `SiteSettings.websiteTheme` | `"light" \| "dark" \| "system"` (no `locked` flag) | Could not distinguish unlocked `"dark"`/`"light"` from locked `"dark"`/`"light"`. |
| Blueprint Schema | `artifacts/linkcloud/firebase-blueprint.json:188` | `websiteTheme` | enum `["light", "dark", "system"]` | Same single string without `locked`. |
| Canonical Defaults | `artifacts/linkcloud/src/lib/default-site-settings.ts:59` | `DEFAULT_SITE_SETTINGS.websiteTheme` | **`"dark"`** | **Root Cause #1A:** First visit with empty cache started in `"dark"` even when live setting was `"system"`. |
| Legacy Migration | `artifacts/linkcloud/src/lib/default-site-settings.ts:276-277` | `input.websiteTheme \|\| input.theme` | `"theme"` already in `RETIRED_SETTINGS_KEYS` (`:193`); fell back to `"dark"` | Migrated string only; defaulted to `"dark"`. |
| Settings Validation | `artifacts/linkcloud/src/lib/settings-validation.ts:555-559` | `sanitized.theme` -> `sanitized.websiteTheme` | Copied legacy `theme` to `websiteTheme` and deleted `theme` | Did not validate or canonicalize `{ mode, locked }`. |
| Reset Manifest | `artifacts/linkcloud/src/lib/reset-manifest.ts:66,88,246-254` | `websiteTheme`, `isWebsiteTheme` | Tier 2 reset to `"dark"`; description said `"Website Theme (Dark)"` | Resetting defaults forced dark locked mode. |
| React Context Default | `artifacts/linkcloud/src/contexts/SiteSettingsContext.tsx:91-92` | `effectiveTheme`, `isThemeLockedByAdmin` | **`"dark"`**, **`true`** | **Root Cause #1B:** Default context value was dark + locked. |
| React Context SSR Pref | `artifacts/linkcloud/src/contexts/SiteSettingsContext.tsx:119-124` | `systemPrefersDark` | `true` when `window.matchMedia` unavailable | Biased toward dark instead of light fallback. |
| Lock Derivation | `artifacts/linkcloud/src/contexts/SiteSettingsContext.tsx:247-248` | `rawWebsiteTheme`, `isThemeLockedByAdmin` | `(settings.websiteTheme \|\| "dark").toLowerCase(); rawWebsiteTheme !== "system"` | **Root Cause #1C:** Any non-`"system"` value (including `"dark"` default during cold load!) was treated as **locked by admin**. |
| `localStorage` (settings cache) | `SiteSettingsContext.tsx:103,145,176,192,210`; `firestore.ts:3703`; `reset-manifest.ts:159` | `lc_cached_site_settings` | Full JSON of `SiteSettings` (held `websiteTheme`) | Not read before first paint; only parsed inside React `useState` after JS downloaded. Prior to G9 guard, empty `fromCache` snapshot reset it to `DEFAULT_SITE_SETTINGS` (`"dark"`). |
| `localStorage` (user pref) | `SiteSettingsContext.tsx:75,80,197,238,240`; `reset-manifest.ts:156,164` | `lc_user_theme_preference` | `"light" \| "dark"` (removed when `null`) | Ignored when `rawWebsiteTheme !== "system"`; not read before first paint. |
| Competing Provider | `artifacts/linkcloud/src/App.tsx:5,553` + `src/components/ui/sonner.tsx:2,9` | `next-themes` `ThemeProvider` / `useTheme` | `<ThemeProvider attribute="class" forcedTheme={effectiveTheme} enableSystem={false}>` | Duplicate theme controller alongside `SiteSettingsProvider`; only `sonner.tsx` imported `useTheme` even though `App.tsx:560` already passed `theme={effectiveTheme}` to `<Toaster>`. |
| HTML Shell | `artifacts/linkcloud/index.html` | *(none)* | No inline pre-paint script, no critical CSS, no `<meta name="theme-color">` | **Root Cause #1D:** Browser painted light `:root` (or UA white) before JS loaded, then switched to `html.dark` after React mounted, then switched back to `html.light` when Firestore `settings/site` resolved. |
| Global CSS | `artifacts/linkcloud/src/index.css:3,99-110,165-176` | `@custom-variant dark`, `:root`, `.dark` | `:root` `--background: 210 40% 98%` (`#f8fafc`), `--foreground: 222 47% 11%` (`#0f172a`); `.dark` `--background: 220 49% 8%` (`#0a111e`), `--foreground: 210 40% 96%` (`#f1f5f9`) | External stylesheet; no critical inline dark/light background rule before CSS parsed. |
| Edge Middleware | `artifacts/linkcloud/functions/_middleware.ts:224-235,351-356` | `readCachedJson("settings:site", ...)` | Fetched `settings/site` (5-min cache) for SEO only; never injected theme policy into HTML | **Root Cause #1E:** HTML shell had no knowledge of live policy until client Firestore handshake completed (~10s on mobile). |
| DOM Sync | `artifacts/linkcloud/src/contexts/SiteSettingsContext.tsx:272-280` | `root.classList.add/remove`, `root.style.colorScheme` | Two separate calls (`add` then `remove`); no `<meta name="theme-color">` update | Fired two `class` mutations on switch; Android browser bar color stayed stale. |
| Toggle Button #1 (Desktop) | `artifacts/linkcloud/src/components/navbar.tsx:175-208` | Inline `<button>` | Toast `"Theme is locked to DARK mode by the Webmaster."` on tap; not `disabled` (`opacity-75 cursor-not-allowed`) | **Root Cause #1F:** Duplicated 3×; fired toast using unconfirmed default/stale-cache locked state; did not use `"Theme is fixed by the site admin"`. |
| Toggle Button #2 (Mobile) | `artifacts/linkcloud/src/components/navbar.tsx:502-535` | Inline `<button>` | Identical duplicate of Desktop toggle | Same as #1F. |
| Toggle Button #3 (Dashboard Mobile) | `artifacts/linkcloud/src/components/dashboard/MobileNav.tsx:77-110` | Inline `<button>` | Identical duplicate of Desktop toggle | Same as #1F. |
| Webmaster Settings UI | `artifacts/linkcloud/src/pages/admin-settings.tsx:1317-1332` | `Website Theme` `<select>` | Bound to `settings.websiteTheme` (`dark`, `light`, `system`); **missing** `setHasUnsavedDraft(true)` and **missing** lock checkbox | Could not set unlocked dark/light or toggle lock separately; missed dirty-draft tracking. |
| Member Dashboard Settings | `artifacts/linkcloud/src/components/dashboard/tabs/SettingsTab.tsx` | *(none)* | No theme control (verified; earlier `CONTROL_MATRIX.md` line 45 note was stale) | No duplicate control here; doc note corrected. |
| Email Templates | `artifacts/linkcloud/src/lib/email-design.ts:1171` | `@media (prefers-color-scheme: dark)` | Standalone email CSS inside rendered HTML email | Independent email client styling; left intact. |

*(Confirmed via repo-wide grep: zero `toast.*` calls exist inside `SiteSettingsContext.tsx` or on mount. The only locked-theme toast calls were the 3 toggle button `onClick` handlers, which fired `"Theme is locked to DARK mode by the Webmaster."` when tapped while `isThemeLockedByAdmin` was stuck `true` from the `"dark"` default during initial load.)*

---

## 2. Target Consolidated Architecture

1. **Single Policy Contract (`src/lib/theme-policy.ts`):**
   - `ThemeMode = "system" | "light" | "dark"`
   - `ThemePolicy = { mode: ThemeMode; locked: boolean }`
   - `DEFAULT_THEME_POLICY = { mode: "system", locked: false }`
   - `normalizeThemePolicy(raw)`: reads canonical `themePolicy` (if valid), else migrates legacy `websiteTheme` / `theme` (`"system"` -> `{ mode: "system", locked: false }`; `"light"`/`"dark"` -> `{ mode, locked: typeof themeLocked === "boolean" ? themeLocked : true }` to preserve prior forced admin choices unless explicitly unlocked, falling back to `{ mode: "system", locked: false }` when absent or invalid).
   - `resolveEffectiveTheme(policy, userPref, systemPrefersDark)`:
     - If `policy.locked`: returns `policy.mode === "system" ? (systemPrefersDark ? "dark" : "light") : policy.mode`.
     - If `!policy.locked`: if `userPref` is `"light"` or `"dark"`, returns `userPref`; else returns `policy.mode === "system" ? (systemPrefersDark ? "dark" : "light") : policy.mode`.
   - `applyRootThemeClass(root, effectiveTheme)`: uses `classList.replace` (or skips when unchanged) so toggling or settling produces at most **1** DOM `class` attribute mutation, and updates `colorScheme` + `<meta name="theme-color">`.
   - Exact palette constants matching `src/index.css`: `light` `#f8fafc` / `#0f172a`, `dark` `#0a111e` / `#f1f5f9`.
2. **Single Settings Key (`settings/site`):**
   - Replace `websiteTheme` with `themePolicy` (`SiteSettings`, `DEFAULT_SITE_SETTINGS`, `reset-manifest.ts`, `settings-validation.ts`, `admin-settings.tsx`, `firebase-blueprint.json`, `docs/CONTROL_MATRIX.md`). Total `DEFAULT_SITE_SETTINGS` key count remains `97`.
   - Add `"websiteTheme"` (and `"themeLocked"`) to `RETIRED_SETTINGS_KEYS` in `default-site-settings.ts`; stripped on save in `validateAdminSettingsPayload` after migrating into `themePolicy`.
3. **Storage Keys:**
   - `lc_theme_policy_v1` (`localStorage`): compact cached `ThemePolicy` JSON (`{"mode":"...","locked":false}`), updated silently when edge/live settings arrive.
   - `lc_cached_site_settings` (`localStorage`): cached normalized `SiteSettings` (also read by pre-paint script as fallback if `lc_theme_policy_v1` is absent).
   - `lc_user_theme_preference` (`localStorage`): visitor override `"light" | "dark"` (only honored when `!policy.locked`; retained in Tier 1 reset allowlist).
4. **Pre-Paint Precedence (`artifacts/linkcloud/index.html`):**
   1. Edge-injected `<script id="lc-initial-state" type="application/json">` (`themePolicy`, only when settings read succeeded or explicitly defaulted to `system`).
   2. Cached `lc_theme_policy_v1` in `localStorage` (else legacy `lc_cached_site_settings`).
   3. Default `{ mode: "system", locked: false }`.
   - Combined with `lc_user_theme_preference` (when unlocked) and `window.matchMedia("(prefers-color-scheme: dark)").matches`.
   - Accompanied by tiny critical inline `<style>` and `<meta name="theme-color">`.
5. **Edge Injection & Failure Safety (`functions/_middleware.ts` + `functions/api/public/site-settings.ts`):**
   - Middleware injects `themePolicy` from cached `settings/site` read; any failure falls back to `{ mode: "system", locked: false }` (never `"dark"`).
   - Failed `settings/site` reads are NOT cached for 5 minutes.
6. **Single Provider & Single Toggle Component:**
   - `SiteSettingsProvider` is the sole theme provider (`next-themes` `ThemeProvider` removed from `App.tsx`; `sonner.tsx` falls back to `useSiteSettings().effectiveTheme`).
   - Tracks `isThemePolicyConfirmed` (`true` once settings came from `edge` or `live`; `false` on `default` or `cache`).
   - Live settings update `lc_theme_policy_v1` + `lc_cached_site_settings` and apply silently — **never fires a toast on load or update**.
   - Single `ThemeToggleButton` (`src/components/ThemeToggleButton.tsx`) replaces all 3 duplicated buttons (`navbar.tsx` ×2, `dashboard/MobileNav.tsx` ×1). When `isThemeLockedByAdmin && isThemePolicyConfirmed`, sets `aria-disabled="true"`, `aria-label="Theme is fixed by the site admin"`, `title="Theme is fixed by the site admin"`, and shows `toast.info("Theme is fixed by the site admin")` **only when tapped** without changing theme.
