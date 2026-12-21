# LinkCloud Homepage Indexing Readiness (`Z1` / `Z9`)

**Canonical Origin:** `https://community-link-hub.pages.dev`  
**Date:** 2026-12-20  
**Scope:** Evidence-based audit of technical signals, honest content gaps, and explicit indexing status buckets. No fabricated dates, ratings, statistics, reviews, or doorway pages.

---

## 1. Status Buckets

| Bucket | Status | Owner / Source | Details |
| :--- | :--- | :--- | :--- |
| **A. Technical (fixed locally)** | **PASS (local mocked verification)** | Codebase (`dist/` + CF Functions) | Single `<h1>`, unique `<title>` / `<meta name="description">`, exact canonical parity (`https://community-link-hub.pages.dev/`), `index, follow`, real `<a href>` links to `/groups`, `/category/*`, `/platform/*`, `/groups/:id`, `/about`, `/faq`, `/help`, `/contact`, sitemap with authentic `lastmod` only, `/llms.txt` (`200 text/plain`), real `404` for missing static files (no ARD manifest), `google5e0c132c682138aa.html` + `google-site-verification` meta tag (`GOOGLE_SITE_VERIFICATION` env fallback), security headers + Report-Only CSP. |
| **B. Sitemap submitted** | **BLOCKED (owner-only)** | Google Search Console | Must submit `https://community-link-hub.pages.dev/sitemap.xml` after deploy. |
| **C. Indexing requested** | **BLOCKED (owner-only)** | Google Search Console | Must run URL Inspection -> Test Live URL -> Request Indexing on `/`. |
| **D. Indexed** | **BLOCKED (Google only)** | Google Search Console | Verify in Page Indexing report after Google recrawls. Local work cannot claim indexing. |

---

## 2. Verified Homepage Technical Signals (`Z1`)

- **H1:** Exactly one `<h1>` on `/`; loading `sr-only` fallback in `artifacts/linkcloud/src/pages/home.tsx` uses `heroCopy.headline || settings?.siteName || "LinkCloud"` so the heading remains descriptive even during initial hydration.
- **Canonical & robots:** `<link rel="canonical" href="https://community-link-hub.pages.dev/">` matches `sitemap.xml` trailing-slash parity; `<meta name="robots" content="index, follow">`.
- **Internal crawlable links:** Rendered via real `<a href>` elements to `/groups`, category hubs (`/category/:slug`), platform hubs (`/platform/:slug`), approved group pages (`/groups/:id`), and informational pages (`/about`, `/faq`, `/help`, `/contact`).
- **Sitemap quality:** Authentic `lastmod` timestamps only (no synthetic today-dates); thin taxonomy hubs (`< MIN_INDEXABLE_GROUPS = 3`), drafts, `noindex` pages, pending/hidden groups, and utility/auth paths excluded.
- **Verification methods:**
  - Primary HTML file: `google5e0c132c682138aa.html` (exact single-line format, excluded for both `.html` and extensionless paths in `_routes.json`, passed through by `functions/_middleware.ts`).
  - Meta tag backup: `settings.googleSiteVerification` (protected Tier 3 key in `reset-manifest.ts`) with optional `GOOGLE_SITE_VERIFICATION` Cloudflare Pages env fallback when the setting is blank.
- **Agent discovery & missing files:** `/llms.txt` provides a concise truthful summary of public routes (no ARD manifest created or advertised); missing non-HTML static files such as `/.well-known/ard.json` and `/ai-catalog.json` return genuine `HTTP 404 text/plain` (`X-Content-Type-Options: nosniff`, `Cache-Control: no-store`) instead of SPA `200 index.html`.

---

## 3. Honest Content Gaps (Editorial / Owner Action)

Google's `"Crawled - currently not indexed"` status can also reflect thin or repetitive early directory content rather than a crawl defect. Recommended real, non-fabricated improvements:

1. **Curated real listings:** Approve authentic, active communities across core categories and platforms so key taxonomy hubs naturally reach `MIN_INDEXABLE_GROUPS = 3` (never invent placeholder groups or counts).
2. **Unique listing descriptions:** Encourage submitters and editors to write clear, specific summaries (topic, language, region, audience) instead of single-line titles or repeated boilerplate.
3. **Regional & language depth:** Add genuine state/district coverage only where active communities exist (avoid empty doorway pages).
4. **Live announcement hygiene:** Confirm no `"Website Under Maintenance"` banner is left active in Webmaster Console -> Broadcasts after launch.
5. **Published About / FAQ / Help copy:** Review seeded draft CMS/FAQ/help articles and publish only verified, neutral, factual copy with real contact details.
