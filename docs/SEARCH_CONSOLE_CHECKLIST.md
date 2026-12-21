# LinkCloud Google Search Console & Post-Deploy SEO Checklist

> **Canonical Production Origin:** `https://community-link-hub.pages.dev`  
> **Scope:** Run **Phase A (Preview)** before promoting to Production, complete **Phase B (Live Operational Prerequisites)** in external consoles, then execute **Phase C (Production & Google Search Console)**. Never emit or test `linkcloud.in`.

---

## Ownership Verification File & Backup Meta Tag (NEVER DELETE)

- **Primary method (HTML file):** Keep `google5e0c132c682138aa.html` in `artifacts/linkcloud/public/` (mirrored to `public/`), exclude **both** `/google5e0c132c682138aa.html` and extensionless `/google5e0c132c682138aa` in `_routes.json`, and pass through `^/google[0-9a-f]{16}(?:\.html)?$` in `functions/_middleware.ts`.
  - **Cloudflare Pages 308 redirect behavior:** Cloudflare Pages automatically strips `.html` extensions with an HTTP **`308`** redirect from `/google5e0c132c682138aa.html` to extensionless `/google5e0c132c682138aa`. Google's verifier follows the redirect and expects HTTP **`200`** with the exact single-line content `google-site-verification: google5e0c132c682138aa.html` on the extensionless URL (no SPA shell / no `404`). Both paths must stay excluded in `_routes.json` and bypassed by `_middleware.ts`.
  - **Do not delete or rename** this file; Search Console re-checks ownership periodically. The Vite build guard (`gscVerificationGuardPlugin` in `vite.config.ts`) and `scripts/verify-gsc-files.cjs` fail builds loudly if any `google*.html` file is missing from `dist/`, altered, missing either `_routes.json` exclusion, missing middleware pass-through, or missing this redirect note.
- **Backup method (HTML meta tag — optional):** Keep a second verification method active by copying the token **only** from Google Search Console → *Settings → Ownership verification → HTML tag* into **Webmaster Console → Settings & SEO → Google Site Verification** (`settings.googleSiteVerification`), or set the optional Cloudflare Pages environment variable `GOOGLE_SITE_VERIFICATION` as a fallback when the setting is blank (no token is hardcoded in source). Both edge SSR (`functions/_middleware.ts`) and client head management automatically inject `<meta name="google-site-verification" content="..." />`.

---

## Phase A — Cloudflare Pages Preview Verification (Before Production Cutover)

Test against your Cloudflare Pages Preview URL (`https://<PREVIEW_HASH>.community-link-hub.pages.dev`) first so any missing env var (`FIREBASE_SERVICE_ACCOUNT_KEY`, `FIREBASE_PROJECT_ID`, `APP_URL`, `VITE_APP_URL`) or routing mismatch is caught before touching live traffic.

0. **Google Search Console HTML Verification File (2-hop check):**
   - `curl -iL "https://<PREVIEW_HOST>/google5e0c132c682138aa.html"` returns an initial `HTTP 308` redirect to `/google5e0c132c682138aa`, followed by `HTTP 200`, `Content-Type: text/html; charset=utf-8`, zero `X-Robots-Tag`, and exact single-line body:
     `google-site-verification: google5e0c132c682138aa.html` (no `<!DOCTYPE html>` or app shell).

1. **Dynamic `/sitemap.xml` (`SEO-01`, `SEO-03`):**
   - `curl -i "https://<PREVIEW_HOST>/sitemap.xml"` returns `HTTP 200`, `Content-Type: application/xml; charset=utf-8`.
   - XML includes `https://community-link-hub.pages.dev/` (trailing slash), `/groups`, published CMS/FAQ/help URLs, indexable taxonomy hubs (`>= MIN_INDEXABLE_GROUPS` = `3` approved active groups), and approved active `/groups/:id` pages.
   - Confirm zero `<url>` entries point to `linkcloud.in`, and zero synthetic today-date `<lastmod>` values appear when a document lacks an authentic timestamp.
2. **`/robots.txt` Parity (`SEO-04`):**
   - `curl -i "https://<PREVIEW_HOST>/robots.txt"` returns `HTTP 200`, `Content-Type: text/plain; charset=utf-8`.
   - Confirm private/utility `Disallow:` rules (`/submit`, `/login`, `/register`, `/acctmgmt`, `/verify-email`, `/verify-handler`, `/email-action`, `/dashboard`, `/webmaster`, `/admin`, `/api`, `/profile`, `/favorites`, `/notifications`, `/settings`, `/account-security`, etc.) and `Sitemap: https://community-link-hub.pages.dev/sitemap.xml`.
3. **Edge SSR HTML on Public Routes (`SEO-02`, `SEO-08`, `SEO-09`, `SEO-10`):**
   - Fetch raw HTML without running JavaScript (`curl -sS "https://<PREVIEW_HOST>/"`, `/groups`, `/help`, `/faq`, `/category/<slug>`, `/groups/<approvedId>`):
     - Exactly **one** `<h1>` in initial HTML (`fallbackHtml`) and meaningful semantic navigation/links inside `#root`.
     - Unique `<title>` and `<meta name="description">`.
     - `<link rel="canonical" href="https://community-link-hub.pages.dev/">` on homepage (exact trailing-slash parity with sitemap and `BreadcrumbList`).
     - Open Graph & Twitter meta tags including `og:image` (`https://community-link-hub.pages.dev/og-default.png` by default).
     - Viewport meta does **not** lock pinch-zoom (`maximum-scale=1` absent).
     - Valid `<script type="application/ld+json">` matching unified Page Builders (`Organization` + `WebSite` with `SearchAction` + `BreadcrumbList` + conditional `FAQPage` / `CollectionPage` + `ItemList` / `WebPage`).
4. **Real HTTP `404` & `noindex` Utility Routes (`SEO-04`, `SEO-05`):**
   - `curl -i "https://<PREVIEW_HOST>/nonexistent-test-url-404"` returns `HTTP 404` with `X-Robots-Tag: noindex, nofollow`.
   - `curl -i "https://<PREVIEW_HOST>/groups/nonexistent-group-id"` and disabled taxonomy slugs return `HTTP 404` + `noindex, nofollow`.
   - Thin taxonomy hubs (`< 3` groups) and `/groups?sort=...` filter URLs return `200` with `<meta name="robots" content="noindex, follow">` (filter URLs canonicalize to `/groups` or matching `/category/:slug`, `/platform/:slug`, `/state/:slug`, `/district/:slug`).
5. **Auth Action Security & Token Hygiene (`PARTB-01`, `PARTB-02`):**
   - `curl -I "https://<PREVIEW_HOST>/acctmgmt?mode=verifyEmail&oobCode=TEST"` returns `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, and `<meta name="referrer" content="no-referrer">`.
   - In browser devtools on Preview: `/verify-email?oobCode=TEST` forwards directly to `/acctmgmt`, displays explicit confirmation UI (never auto-consuming on mount), and strips `oobCode`, `token`, `reqId`, and `apiKey` from the address bar via `history.replaceState`.

---

## Phase B — Live Operational Console Actions (Owner Required)

Code fixes cannot alter live external SaaS state. Confirm these items in your live consoles:

1. **Announcements Banner (`SEO-06`):**
   - In Webmaster Console -> **Broadcasts / Announcements**, deactivate or replace any live `"Website Under Maintenance"` announcement banner if the site is actually live (keep `data-nosnippet` intact so banners never replace Google search snippets).
2. **Active Community Inventory & Optional Draft Content (`SEO-07`):**
   - Approve real active communities across priority categories/platforms so key taxonomy hubs reach `MIN_INDEXABLE_GROUPS = 3` naturally (never fabricate groups, counts, or ratings).
   - Non-affiliated English and Hindi/Hinglish guide/FAQ templates (`includeSeoDrafts`) are seeded strictly as `status: "draft"`; review and publish only after editorial verification.
3. **Cloudflare Pages Production Environment Variables:**
   - Confirm `FIREBASE_SERVICE_ACCOUNT_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `APP_URL=https://community-link-hub.pages.dev`, and `VITE_APP_URL=https://community-link-hub.pages.dev` are set in Production.
   - Note: Existing `CRON_SECRET` authenticates scheduled cleanup; a separate `CLEANUP_CRON_SECRET` is optional and not required.
4. **Firebase Console Email Action URL (`PARTB-03`):**
   - Open **Firebase Console -> Authentication -> Templates** and confirm the customized Email Action URL points to:
     `https://community-link-hub.pages.dev/acctmgmt`
   - Confirm **Authorized Domains** includes `community-link-hub.pages.dev`.

---

## Phase C — Production Cutover & Google Search Console Submission

1. **Production Verification (`https://community-link-hub.pages.dev`):**
   - Repeat the Phase A `curl` checks against `https://community-link-hub.pages.dev/sitemap.xml`, `/robots.txt`, `/`, `/groups`, `/nonexistent-test-url-404`, and `/acctmgmt`.
2. **Resubmit Sitemap in Google Search Console:**
   - Open Google Search Console for `https://community-link-hub.pages.dev` -> **Indexing -> Sitemaps**.
   - Enter `sitemap.xml` and click **Submit**. Verify status updates to **Success** with discovered URL counts and zero `"Temporary processing error"`.
3. **Inspect Live Homepage & Key Hubs:**
   - Use **URL Inspection** on `https://community-link-hub.pages.dev/` -> click **Test Live URL**:
     - Confirm *Page fetch*: Successful, *Indexing allowed*: Yes, *User-declared canonical*: `https://community-link-hub.pages.dev/`, and rendered HTML + structured data show full page copy (no maintenance banner dominating snippets).
     - Click **Request Indexing**.
   - Repeat **Test Live URL** + **Request Indexing** for `/groups`, `/help`, `/faq`, and top populated `/category/:slug` and `/platform/:slug` hubs.
4. **Monitor Coverage & Excluded Routes:**
   - Confirm utility/auth routes (`/login`, `/register`, `/submit`, `/acctmgmt`) and parameter filter URLs (`/groups?platform=...`) remain intentionally `noindex` so crawl budget concentrates on canonical pages.
