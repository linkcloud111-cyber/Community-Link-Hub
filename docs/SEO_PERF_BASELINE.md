# LinkCloud — SEO, Performance, Accessibility & Security Headers Baseline (Z0)

**Date:** 2026-12-20  
**Environment:** Local headless Chromium (`playwright-core`) against `artifacts/linkcloud/dist` with mocked external network (Firebase, Google Fonts, Cloudinary aborted/stubbed; zero live calls).  
**Git Status:** No `.git` directory exists in this workspace (file-system only).  
**Note:** These are local mocked-run measurements only — NOT live PageSpeed Insights, Lighthouse, axe, or Google Search Console results.

## 1. Baseline Bundle & Asset Sizes (`artifacts/linkcloud/dist/assets`)

Total assets directory: **3.2 MB** uncompressed. Largest chunks:

| Chunk | Size (uncompressed) |
|---|---:|
| `vendor-firebase-firestore-*.js` | 437 KB |
| `index-*.js` | 416 KB |
| `vendor-recharts-*.js` | 366 KB |
| `vendor-react-*.js` | 241 KB |
| `dashboard-*.js` | 233 KB |
| `admin-settings-*.js` | 165 KB |
| `index-*.css` | 162 KB |
| `vendor-framer-*.js` | 120 KB |
| `vendor-firebase-auth-*.js` | 92 KB |
| `vendor-core-*.js` | 91 KB |

## 2. Per-Route Baseline (Desktop 1280×800 & Mobile 390×844 on `/`)

| Route | Reqs | JS (KB) | CSS (KB) | H1 | Heading Skips | Landmarks (`header`/`nav`/`main`/`footer`) | Unlabeled Inputs | Overflow-X |
|---|---:|---:|---:|---|---|---|---|---|
| `/` | 16 | 1,358 | 162 | `LinkCloud` | none | 0 / 1 / 1 / 1 | 0 | false |
| `/groups` | 17 | 1,387 | 162 | `Public Community Directory` | `h1->h3` | 0 / 2 / 1 / 1 | 0 | false |
| `/about` | 18 | 1,370 | 162 | `About LinkCloud` | none | 0 / 1 / 1 / 1 | 0 | false |
| `/faq` | 18 | 1,373 | 162 | `Frequently Asked Questions` | `h1->h3` | 0 / 1 / 1 / 1 | 1 (search input) | false |
| `/help` | — | — | — | `How Can We Help You?` | `h1->h3` | 0 / 1 / 1 / 1 | 1 (search input) | false |
| `/contact` | 22 | 1,540 | 165 | `Contact Webmaster` | none | 0 / 2 / 1 / 1 | 3 (email, subject, message) | false |
| `/submit` | 21 | 1,602 | 165 | `Welcome Back` (redirects to `/login`) | none | 0 / 1 / 1 / 1 | 0 | false |
| `/login` | 16 | 1,428 | 165 | `Welcome Back` | none | 0 / 1 / 1 / 1 | 0 | false |

Mobile 390×844 on `/`: `scrollWidth=390`, `innerWidth=390`, `overflowX=false`, `h1Count=1`.

## 3. Reproduced Owner Findings

1. **Render-blocking Google Fonts (`index.html:23`):** Blocking `<link rel="stylesheet">` loading 8 font weights (`JetBrains Mono` 400;500;600 + `Plus Jakarta Sans` 400;500;600;700;800).
2. **Cloudinary delivery sizing (`src/lib/cloudinary.ts:68,208`):** `getOptimizedCloudinaryUrl` hardcodes `c_limit,w_800` (and `512` for avatars) and skips URLs containing `/c_limit`. No `c_fill`, `h_`, `2x` display sizing, `srcset`, or `sizes` support across cards/avatars/header/footer.
3. **Eager Firebase Auth initialization (`src/lib/firebase.ts:161`):** Top-level `initializeAuth(...)` runs even for anonymous first-time visitors with no stored session.
4. **Non-composited skeleton animation (`src/index.css:265`):** `.skeleton-shimmer` animates `background-position` instead of compositor-friendly `transform`.
5. **Agent discovery & missing static files (`public/_routes.json`, `functions/_middleware.ts:124`, `src/lib/edge-seo.ts:155`):** `/llms.txt` does not exist; missing static files with extensions (`/.well-known/ard.json`, `/ai-catalog.json`) bypass edge middleware via `STATIC_ASSET_EXT_RE` and fall back to SPA `200 index.html` on Cloudflare Pages.
6. **Missing HTTP security headers (`public/_headers`, `src/lib/edge-seo.ts`):** `_headers` sets only `Cache-Control`. Missing `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, and `Content-Security-Policy-Report-Only`.
7. **Accessibility issues found:**
   - Missing `<header>` landmark (`0` on every page; navbar uses `<nav>` only).
   - Heading hierarchy skips (`h1->h3`) on `/groups`, `/faq`, `/help`.
   - Unlabeled form inputs on `/faq` (1), `/help` (1), and `/contact` (3).
   - Contrast below 4.5:1 on white foreground tokens: light `--success` (`3.4:1`), light `--destructive` (`4.2:1`), light `--info` (`4.1:1`), dark `--destructive` (`3.76:1`).
   - Duplicate `<a href>` destinations with differing visible labels on navigation vs footer/CTA (`/` as `LinkCloud` vs `Home`, `/groups` as `Directory` vs `Browse Communities`, etc.).
8. **Console errors in mocked offline run:** All 4 `net::ERR_FAILED` messages came from intentionally aborted external requests (`fonts.googleapis.com`, `firestore.googleapis.com`, `google.com/images/cleardot.gif`). Zero JS exceptions or React warnings.

## 4. Pre-Existing Failing Suite Investigation (`scripts/test-phase1-remediation.cjs`)

Previously `10/13` PASSED. Investigation proved all 3 failures were stale expectations or a dead-code limiter bug — NOT security regressions:
- **#2 (SIMULATED_HANDLER):** VM sandbox omitted `AbortController`/`setTimeout`/`clearTimeout` (causing `fetchWithTimeout` to throw silently inside `.catch(() => null)`), and expected the old `"Invalid mobile number or password."` string instead of the unified anti-enumeration message `"Invalid credentials. Please check your User ID, Gmail, or mobile number and password."` (and asserted `uid`/`accountUid` undefined even though successful login intentionally returns `uid`/`accountUid` without `email`/`phone`).
- **#3 (LOCAL_HTTP):** Sent `"12345"` expecting `400`, which is now a valid username candidate under unified login (`detectLoginIdentifier`); updated to `"5123456789"` (invalid mobile). Also discovered `mobilePhoneIpRateLimitMap` was declared in `src/server/auth-api.ts:1063` but never enforced; enforced it (`MOBILE_PHONE_MAX = 10` per IP+identifier window).
- **#4 (STATIC):** Expected old message `"Invalid mobile number or password."` and direct `loginWithMobilePassword` call in `login.tsx` (which now calls `loginWithIdentifierPassword`, which `loginWithMobilePassword` delegates to).

## 5. After-Fix Measurements (Z9 Local Mocked-Network Rebuild)

Re-measured against the rebuilt `artifacts/linkcloud/dist` in headless Chromium (`playwright-core`) with mocked external network (Firebase, Google Fonts, Cloudinary aborted/stubbed; zero live calls; NOT PageSpeed Insights, Lighthouse, or axe):

| Route | Reqs | JS (KB) | CSS (KB) | Heading Skips | Landmarks (`header`/`nav`/`main`/`footer`) | Unlabeled Inputs | Overflow-X | Auth Iframes |
|---|---:|---:|---:|---|---|---:|---|---:|
| `/` | 16 | 1,360 | 162 | none | 1 / 1 / 1 / 1 | 0 | false | 0 |
| `/groups` | 17 | 1,389 | 162 | none | 1 / 2 / 1 / 1 | 0 | false | 0 |
| `/about` | 18 | 1,372 | 162 | none | 1 / 1 / 1 / 1 | 0 | false | 0 |
| `/faq` | 18 | 1,374 | 162 | none | 1 / 1 / 1 / 1 | 0 | false | 0 |
| `/help` | 18 | 1,374 | 162 | none | 1 / 1 / 1 / 1 | 0 | false | 0 |
| `/contact` | 22 | 1,506 (-34 KB) | 162 (-3 KB) | none | 1 / 2 / 1 / 1 | 0 | false | 0 |
| `/submit` | 21 | 1,566 (-36 KB) | 162 (-3 KB) | none | 1 / 1 / 1 / 1 | 0 | false | 0 |
| `/login` | 16 | 1,396 (-32 KB) | 162 (-3 KB) | none | 1 / 1 / 1 / 1 | 0 | false | 0 |

### Before -> After Delta Summary
- **`<header>` landmark:** `0 -> 1` on all 8 routes.
- **Heading skips (`h1->h3`):** `3` routes -> `0` on all 8 routes.
- **Unlabeled inputs:** `5 -> 0` (`/faq` 1->0, `/help` 1->0, `/contact` 3->0).
- **Color contrast (static CSS token math vs white):** light `--destructive`, `--success`, `--info`, and dark `--destructive` all tightened to `>= 4.5:1`.
- **Route bundle delta (uncompressed):** `/contact` JS `-34 KB` / CSS `-3 KB`, `/submit` JS `-36 KB` / CSS `-3 KB`, `/login` JS `-32 KB` / CSS `-3 KB`.
- **Eager auth iframe:** `authIframeCount = 0` on all 8 routes (omitted eager `popupRedirectResolver` on anonymous non-auth routes; kept `browserPopupRedirectResolver` on `signInWithPopup`).
- **Google Fonts:** Trimmed from 8 to 5 weights and switched to non-blocking `rel="preload" as="style"` + `onload` swap + `<noscript>` fallback.
- **Cloudinary sizing:** Group cards now request `56×56` (1x) / `112×112` (2x) via `buildResponsiveCloudinaryImageProps` (`c_fill`, `g_auto`, `q_auto`, `f_auto`) instead of `800×800`; detail logo `112×112` (`fetchPriority="high"`), suggestions `36×36`, navbar logo `32×32`, navbar avatar `28×28`, footer logo `20×20`.
- **Skeleton shimmer:** Replaced non-composited `background-position` animation with GPU-composited `::after` `transform: translateX(...)` (honoring `prefers-reduced-motion`).
- **Security headers & agent discovery:** Synced `public/_headers` + `artifacts/linkcloud/public/_headers` from `src/lib/security-headers.ts` (Report-Only CSP only); added `/llms.txt` (`Allow: /llms.txt`, excluded in `_routes.json`); real `404` for missing non-HTML static files (no ARD manifest).

