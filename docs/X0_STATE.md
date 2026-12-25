# X0 State Verification & Triage (`docs/X0_STATE.md`)

**Date:** 2026-12-25  
**Mode:** Local workspace only (no git history — `.git` is absent in this container snapshot; no live Firestore reads/writes; no deploys).

---

## 1. Review of the 13 Manually-Edited Files (Post-Quota Interruption)

Because `.git` is unavailable, exact diffs cannot be produced; each file was inspected in place and verified against TypeScript, build, lint, and offline/mocked-browser suites. No unexplained edit was reverted.

| File | Bytes | Lines | Observed Content / Manual Changes | Status |
| :--- | ---: | ---: | :--- | :--- |
| `artifacts/linkcloud/src/components/cms/CmsBlockRenderer.tsx` | 15,458 | 369 | Natural Hindi copy-link `aria-label` (`का लिंक कॉपी करें`) and localized `"Open link"` / `"लिंक खोलें"` fallback. | Clean |
| `artifacts/linkcloud/src/components/cms/PublishedCmsPageView.tsx` | 26,670 | 632 | Removed unused `Sparkles` import, locale-aware `formatCmsDate` (`hi-IN`/`en-IN`), clean `<p>` kicker, `text-balance` on `<h1>`, removed TOC `border-l-2`, renders `Last updated:` / `Effective:` / `Version: vN`. | Clean |
| `artifacts/linkcloud/src/components/footer.tsx` | 18,101 | 413 | Fixed 4-group footer (`EXPLORE`, `LINKCLOUD`, `SUPPORT`, `LEGAL`); tagline updated to `"Built for Indian communities"` / `"भारतीय समुदायों के लिए"`. | Clean |
| `artifacts/linkcloud/src/lib/default-faqs-seed.ts` | 22,104 | 324 | 25 Hindi FAQs (`default-faq-001`..`025`), standardized Devanagari chandrabindu (`जाँच`, `बनाएँ`). Single-language today (expanded to bilingual in **X3**). | Clean |
| `artifacts/linkcloud/src/lib/default-help-articles-seed.ts` | 84,499 | 1,030 | 24 bilingual Help Center articles, standardized `जाँच` orthography across 19 occurrences. | Clean |
| `artifacts/linkcloud/src/pages/complaint.tsx` | 28,111 | 580 | EN/HI localization for form labels, placeholders, validation/success toasts, confirmation card, copy button, and `Submit Another Grievance`. | Clean |
| `artifacts/linkcloud/src/pages/contact.tsx` | 26,421 | 562 | EN/HI localization for card labels, form labels, placeholders, toasts, closed state, confirmation card; fallback title/breadcrumb aligned to `Contact Us`. | Clean |
| `artifacts/linkcloud/src/pages/disclaimer.tsx` | 1,965 | 32 | Full EN/HI props passed to `PublishedCmsPageView`. | Clean |
| `artifacts/linkcloud/src/pages/dmca.tsx` | 2,108 | 42 | Full EN/HI props and localized `footerAction.label` passed to `PublishedCmsPageView`. | Clean |
| `artifacts/linkcloud/src/pages/faq.tsx` | 17,215 | 365 | Locale-aware `formatCmsDate`, clean `<p>` kicker, `Updated` label, `·` separator, `No questions match your search.`, `Contact Us`. | Clean |
| `artifacts/linkcloud/src/pages/help.tsx` | 30,814 | 644 | Added `HELP_AUDIENCE_LABELS_HI`, localized `aria-label`s, locale-aware date, `Updated` label, refined footer CTA (`Need more help?` / `हमसे संपर्क करें`). | Clean |
| `artifacts/linkcloud/src/pages/privacy.tsx` | 1,938 | 28 | Full EN/HI props passed to `PublishedCmsPageView`. | Clean |
| `artifacts/linkcloud/src/pages/terms.tsx` | 1,861 | 28 | Full EN/HI props passed to `PublishedCmsPageView`. | Clean |

---

## 2. Baseline Checks

- `npm run typecheck`: **PASS** (`0` errors)
- `npm --prefix artifacts/linkcloud run typecheck`: **PASS** (`0` errors)
- `npm run lint` (`tsc --build`): **PASS** (`0` errors)
- `npm run build`: **PASS** (`dist/` built cleanly; `generate-sitemap.cjs` hygiene OK)
- `node scripts/sync-rules.cjs --check`: **PASS** (`31,868` bytes identical across root & `artifacts/linkcloud`)
- `node scripts/sync-headers.cjs --check`: **PASS**
- `node scripts/verify-gsc-files.cjs`: **PASS** (`google5e0c132c682138aa.html`)
- Cloudflare Functions dry-bundle (`test-cache-invalidation-p1.cjs`): **PASS** (`85/85` entrypoints bundled cleanly, `14/14`)

---

## 3. Issues Found & Fixed in X0

| Issue | Failing Check | Fix | Verification |
| :--- | :--- | :--- | :--- |
| `shouldBypassEdgeMiddleware()` matched `.json` before `isNonHtmlStaticFilePath()` ran, returning SPA fallback `200` instead of real `404 text/plain` for missing static files like `/.well-known/ard.json`. | `scripts/test-z-seo-perf-a11y.cjs` (`#8 Z3.3`) | Moved `isNonHtmlStaticFilePath()` check ahead of `shouldBypassEdgeMiddleware()` in `artifacts/linkcloud/functions/_middleware.ts:129-160`, and added `/assets/`, `/favicon.svg`, `/og-default.png` exclusions to `isNonHtmlStaticFilePath()` in `artifacts/linkcloud/src/lib/edge-seo.ts:167-180` so valid static bypasses remain unchanged. | `test-z-seo-perf-a11y.cjs`: **14/14 PASS**; `test-edge-middleware.cjs`: **10/10 PASS**. |

---

## 4. Remaining Pre-Existing Stale Test Assertions (Tracked — Not Caused by X0)

`scripts/test-gap-closure-sitemap-cms.cjs` reported `27 passed, 16 failed` due to pre-existing test expectations that drifted from earlier approved changes (fixed in **X6** or alongside the bilingual FAQ/CMS updates without weakening real checks):
1. `CMS 7-Page Controls`: expects `exploreSlugs.length === 6` (check actual `explore` list behavior with the 9 CMS slugs / `footerVisible`).
2. `Browser (Desktop/Mobile /{slug} Published)`: expects `"Version 3"` (`PublishedCmsPageView.tsx:475` renders `Version: v3`) and `"Last published:"` (`faq.tsx`/`help.tsx` now render `"Updated"`).
3. `Browser (Explore Links)`: expects hiding `disclaimer` from CMS `explore` to remove `/disclaimer` from Footer (the fixed 4-group legal footer deliberately keeps legal links accessible).

---

## 5. Offline & Mocked-Browser Suite Summary (X0)

- **Ran:** 81 offline & mocked-browser test scripts (`test-scroll-and-dialogs-p3.cjs` passed `11/11` when rerun standalone; timed out only under sequential CPU load in the bulk loop).
- **After X0 fix:** **80 PASS**, **1 stale assertion suite** (`test-gap-closure-sitemap-cms.cjs`, `27/43`).
- **Live-Firestore Suites (Skipped / BLOCKED offline):** `test-firestore-security-behavior.cjs`, `test-3-identity-authorization.cjs`, `test-webmaster-panel-behavior.cjs` (gated behind `ALLOW_LIVE_FIRESTORE_TESTS=1`).
