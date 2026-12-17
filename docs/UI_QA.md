# LinkCloud Automated UI & Responsive QA Report (G5)

> **Important Scope Notice:** This report records **automated headless Chromium DOM and CSS checks only**. **No manual visual inspection, physical-device testing, or human screen-reader (NVDA / VoiceOver / TalkBack) review was performed.** Live remote images, external Google Fonts rendering, and third-party widgets (Cloudflare Turnstile, Google OAuth popups) are blocked offline and remain for owner verification after deploying to Preview.

---

## 1. Test Environment & Isolation

- **Build Target:** `artifacts/linkcloud/dist` served locally on `http://127.0.0.1:<ephemeral-port>`.
- **Browser Engine:** Playwright headless Chromium shell (`/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell`).
- **Firebase Isolation:** Mocked configuration injected via `window.__LINKCLOUD_TEST_FIREBASE_CONFIG__` (`projectId: "linkcloud-test-mock"`, loopback-only). All external network requests were aborted; API endpoints returned empty JSON stubs.
- **External Leak Verification:** `0` network requests targeted the production `linkcloud-5bb2f` Firebase project.

---

## 2. Static Design-System & Asset Checks

Verified by `scripts/test-ui-ux-g5.cjs` (all passing):

| Check | Status | Verified Detail |
| :--- | :--- | :--- |
| Viewport meta & pinch-zoom (`artifacts/linkcloud/index.html`) | **PASS** | `viewport-fit=cover` present; neither `user-scalable=no` nor `maximum-scale=1` present. |
| Typography (`artifacts/linkcloud/index.html`) | **PASS** | Loads `Plus Jakarta Sans` (weights 400–800) and `JetBrains Mono` (weights 400–600) with local CSS fallbacks. |
| Design tokens & accessibility rules (`artifacts/linkcloud/src/index.css`) | **PASS** | Defines `@custom-variant dark`, `:focus-visible` ring, global `prefers-reduced-motion: reduce`, `text-wrap: balance` on headings, `safe-area-inset-*` padding, semantic `--success` / `--warning` / `--info`, and `--toast-*` tokens (light & dark). |
| Default OpenGraph image (`artifacts/linkcloud/public/og-default.png`) | **PASS** | PNG dimensions `1200x630` (`401,691` bytes). |
| Favicon (`artifacts/linkcloud/public/favicon.svg`) | **PASS** | SVG `viewBox="0 0 180 180"` (`163` bytes). |

---

## 3. G5 Responsive & Theme Parity Matrix (`scripts/test-ui-ux-g5.cjs`)

### Coverage
- **8 Viewports:** `360x800`, `390x844`, `412x915`, `768x1024`, `1024x768`, `1280x800`, `1440x900`, `1920x1080`
- **2 Themes:** `light`, `dark` (seeded via `lc_cached_site_settings.themePolicy`, `lc_user_theme_preference`, and Playwright `colorScheme`)
- **8 Routes:** `/`, `/groups`, `/login`, `/register`, `/submit`, `/about`, `/faq`, `/contact`
- **Total Combinations Checked:** `8 × 2 × 8 = 128`

### Exact Results (`MATRIX_JSON`)
- **Suite Summary:** `10 passed, 0 failed` (exit code `0`)
- **Total Checks:** `128`
- **Horizontal Overflow Failures (`scrollWidth > innerWidth + 1`):** `0`
- **Uncaught `pageerror` Exceptions:** `0`
- **Theme Class / Luminance / Missing-Config Failures:** `0`
- **Body Text Contrast Failures (`< 4.5:1`):** `0`
- **Broken `<img>` Elements (`complete && naturalWidth === 0`):** `0`
- **External Requests to `linkcloud-5bb2f`:** `0`

### Measured Body Theme Tokens & Contrast
Observed via `getComputedStyle(document.body)` during the headless Chromium runs:

| Theme | Root Class | Body Background | Background Relative Luminance | Body Text Color | WCAG 2.x Contrast Ratio | Threshold |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Light** | `html.light` | `rgb(248, 250, 252)` | `0.9536` | `rgb(15, 23, 41)` | **17.08:1** | `>= 4.5:1` |
| **Dark** | `html.dark` | `rgb(10, 17, 30)` | `0.0056` | `rgb(241, 245, 249)` | **17.24:1** | `>= 4.5:1` |

---

## 4. Companion Automated Browser Suites (Re-Verified)

| Script | Scope | Result |
| :--- | :--- | :--- |
| `scripts/test-responsive-a11y.cjs` | 4 viewports (`360/390/768/1280`) × 2 themes (`light`/`dark`), landmarks, labels, accessible names, mobile touch targets (`>= 40x40` px) | **49 passed, 0 failed** |
| `scripts/test-responsive-matrix-f7.cjs` | 10 viewports (`360x800`–`1920x1080`) × 9 routes, single `<h1>`, `alt` attributes, labeled inputs, unnamed controls, overflow, `pageerror` | **92 passed, 0 failed** |
| `scripts/test-auth-responsive-a11y-l9.cjs` | 5 viewports (`360/390/768/1024/1440`) × 4 auth routes + offline interactive checks | **104 passed, 0 failed** |

---

## 5. Defects Caught & Resolved During G5 QA

1. **Cached Light Theme Overwritten Offline (`SiteSettingsContext.tsx`):** When Firestore was unreachable on initial load, `onSnapshot(doc(db, "settings", "site"))` emitted an empty snapshot flagged `metadata.fromCache === true`, overwriting `lc_cached_site_settings` with `DEFAULT_SITE_SETTINGS` (`websiteTheme: "dark"`). Guarded `onSnapshot` to ignore empty `fromCache` snapshots (while clearing the loading state) so cached theme and site settings remain intact until an authoritative server snapshot arrives.
2. **Unlabeled `<select>` Fields on Submission & Edit Forms:** Once `/submit` rendered its full public submission form accurately under cached `submissionMode: "public"`, `test-responsive-a11y.cjs` and `test-responsive-matrix-f7.cjs` flagged 6 unlabeled `<select>` controls. Added matching `htmlFor` and `id` attributes across:
   - `artifacts/linkcloud/src/pages/submit.tsx` (Category, Content Type, Language, State, District, City select/input, Minimum Age)
   - `artifacts/linkcloud/src/pages/dashboard-submit.tsx` (same 7 fields)
   - `artifacts/linkcloud/src/pages/dashboard-edit.tsx` (Platform plus the same 7 fields)
3. **Raw Hex & Hardcoded Color Tokens:** Replaced raw `#3b82f6` literals in `admin-settings.tsx` with `DEFAULT_SITE_SETTINGS.primaryColor`, chart axis `#888888` in `admin-overview.tsx` with `hsl(var(--muted-foreground))`, 20 taxonomy hex defaults/placeholders in `admin-categories.tsx` with `DEFAULT_TAXONOMY_COLORS`, `#000000` in `platform-icon.tsx` with `MONOCHROME_BLACK_HEX`, and `bg-purple-600` in `App.tsx` with `bg-primary text-primary-foreground`.

---

## 6. Post-Deploy Manual Checks (Owner-Only)

Because automated DOM/CSS checks cannot substitute for human inspection, the owner should perform a brief visual pass on the Cloudflare Pages Preview URL (see `docs/GO_LIVE_RUNBOOK.md`):
- Verify `Plus Jakarta Sans` and `JetBrains Mono` load cleanly in both light and dark modes.
- Visually inspect charts, modals, toast notifications, and the `/submit` form on one real phone (including notch/safe-area spacing) and one desktop monitor.
- Confirm dynamic user-uploaded images (group logos, avatars) load from Cloudinary without broken thumbnails.

---

## 7. H1–H5 Theme, Pre-Hydration, Load-Speed & Wiring Addendum

All checks below ran in headless Chromium against `artifacts/linkcloud/dist` using **mocked local network responses only** (`0` live Firebase/Cloudflare/external calls). **No real production network speed was measured, no manual visual review was performed, and no claims are made about live behavior, email delivery, or Google indexing.**

| Suite | Scope | Result |
| :--- | :--- | :--- |
| `scripts/test-theme-policy-h1.cjs` | `{system, light, dark unlocked, dark locked} × {OS light, OS dark} × {no cache, stale locked dark, delayed 8s, request fails}` (`32` combos), `8` early-frame checks, `4` unit checks, `5` special checks (frame-0 edge override of stale cache w/ `<=1` class mutation, live OS `prefers-color-scheme` switch, unlocked toggle persistence, fail-open to OS light, confirmed-locked toggle toast `"Theme is fixed by the site admin"` + `aria-disabled="true"`). `0` toasts on load across all 32 combos. | **49 passed, 0 failed** |
| `scripts/test-prehydration-and-hero-h2-h3.cjs` | `javaScriptEnabled: false` sr-only fallback (`<=1×1` px, not `display:none`, crawlable `<h1>`/`<p>`/`/groups`), legacy `28 states, 50+` rewriting, count omission when empty, `#lc-initial-state` zero PII/secret leakage, cold-load neutral skeletons (`h1Count=1`), hydrated H1/subtitle byte-for-byte parity with SSR & `10` enabled platforms of `12` (`0` skeletons, `4` cards). | **6 passed, 0 failed** |
| `scripts/test-load-speed-h4.cjs` | Identical mocked latencies (`getDoc` `100ms`, `listCollection` `120ms`, `queryApprovedGroups` `150ms`, `queryDisabledLocations` `80ms`): Edge `/` `269ms -> 168ms`, `8 -> 7` calls, sequential waterfall `true -> false`, `fetchedDistricts` `true -> false`; Browser `/` `dark -> light`, `groupCardCount` `0 -> 4`, redundant `/api/faqs` fetch `true -> false`, `/ -> /groups` navigation OK. | **4 passed, 0 failed** |
| `scripts/test-wiring-crawler.cjs` | `21` routes without ErrorBoundary, desktop & mobile theme toggle, home search navigation, `/faq` accordion toggle, empty-form validation on `/contact`/`/complaint`/`/submit`, `/login` Forgot Password view switch, `/dashboard` & `/webmaster` unauthenticated redirects, mobile drawer open/Escape close, static singleton & zero-dead-button sweep (`83` files), mocked CF API auth/permission/schema tests. `0` `pageerror`, `0` `unhandledrejection`, `0` leaks. | **18 passed, 0 failed** |

