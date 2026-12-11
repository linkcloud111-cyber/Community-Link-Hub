# LinkCloud SEO & Auth Action Remediation Progress (`PROGRESS.md`)

**Canonical Host:** `https://community-link-hub.pages.dev`  
**Mode:** Local workspace implementation (no live deploy, no Cloudflare/DNS changes, no live Firestore/Auth network calls, `firestore.rules` untouched)

---

## S1 to S9 Status Table

| Phase | Scope | Status | Verified Code & Command Evidence |
| :--- | :--- | :--- | :--- |
| **S1** | Dynamic `/sitemap.xml` reliability, service-account REST auth, timeouts, stale-if-error & `/robots.txt` parity | **DONE** | `artifacts/linkcloud/src/lib/seo-builder.ts`, `artifacts/linkcloud/functions/sitemap.xml.ts`, `artifacts/linkcloud/functions/robots.txt.ts`, `artifacts/linkcloud/public/robots.txt`, `public/robots.txt`, `artifacts/linkcloud/functions/api/email-change/_firestore.ts`, `artifacts/linkcloud/src/server/seo-endpoints.ts`. Verified via `test-gap-closure-sitemap-cms.cjs` (`43/43`), `test-robots-blocker-fix.cjs` (`9/9`). |
| **S2** | Metadata defaults, viewport pinch-zoom unlock, single `<h1>`, `og-default.png`, `data-nosnippet` banner, image dimensions & base schema | **DONE** | `artifacts/linkcloud/index.html`, `artifacts/linkcloud/public/og-default.png`, `public/og-default.png`, `artifacts/linkcloud/src/lib/seo-head-core.ts`, `artifacts/linkcloud/src/lib/page-meta.ts`, `artifacts/linkcloud/src/pages/{contact,complaint,login,register,submit,verify-email,group-detail}.tsx`, `artifacts/linkcloud/src/components/{announcement-banner,group-card,navbar,footer}.tsx`. Verified via `npm run typecheck`, `npm run build`. |
| **S3** | Isomorphic Edge SEO Middleware (`functions/_middleware.ts`), real HTTP `404`s, `Referrer-Policy`, `_routes.json` | **DONE** | `artifacts/linkcloud/src/lib/edge-seo.ts`, `artifacts/linkcloud/functions/_middleware.ts`, `artifacts/linkcloud/public/_routes.json`, `public/_routes.json`. Verified via `test-edge-middleware.cjs` (`10/10`), `test-cloudflare-routing-audit.cjs` (`10/10`). |
| **S4** | Clean indexable taxonomy hubs (`/category/:slug`, `/platform/:slug`, `/state/:slug`, `/district/:slug`) with `MIN_INDEXABLE_GROUPS = 3` & internal link cleanup | **DONE** | `artifacts/linkcloud/src/pages/directory-landing.tsx`, `artifacts/linkcloud/src/App.tsx`, `artifacts/linkcloud/src/pages/{groups,home,group-detail}.tsx`, `artifacts/linkcloud/src/components/footer.tsx`, `artifacts/linkcloud/src/lib/{seo-builder,edge-seo}.ts`. Verified via `test-edge-middleware.cjs` (`10/10`), `test-core-features-regression.cjs` (`14/14`), `test-gap-closure-sitemap-cms.cjs` (`43/43`). |
| **S5** | SEO keyword map (`docs/SEO_KEYWORD_MAP.md`) + non-affiliated EN/HI FAQ & 5 guide drafts (`status: "draft"` strictly) | **DONE** | `docs/SEO_KEYWORD_MAP.md`, `artifacts/linkcloud/src/lib/cms-schema.ts` (`buildSeoGuideHelpDrafts`, `buildSeoBilingualFaqDrafts`), `artifacts/linkcloud/src/server/cms-core.ts` (opt-in `includeSeoDrafts`), `scripts/test-seo-keyword-drafts.cjs` (`4/4` PASS), `test-gap-closure-sitemap-cms.cjs` (`43/43` PASS), `npm run typecheck` PASS. |
| **S6** | Structured data overhaul across all public routes & strict JSON-LD parser verification suite | **DONE** | `artifacts/linkcloud/src/lib/{seo-head-core,page-meta,edge-seo}.ts`, `artifacts/linkcloud/functions/_middleware.ts`, `artifacts/linkcloud/src/pages/{home,groups,directory-landing,group-detail,help}.tsx`, `scripts/test-structured-data.cjs` (`7/7` PASS), `test-edge-middleware.cjs` (`10/10` PASS), `test-settings-seo-dedup.cjs` (`26/26` PASS), `npm run typecheck` PASS. |
| **S7** | Part B Auth Action hardening (`PARTB-01`: unconditional `/verify-email?oobCode=` redirect; `PARTB-02`: `no-referrer` + URL param scrubbing) | **DONE** | `artifacts/linkcloud/src/pages/verify-email.tsx`, `artifacts/linkcloud/src/pages/acctmgmt.tsx`, `artifacts/linkcloud/src/lib/firebase-action-handler.ts`, `artifacts/linkcloud/src/lib/edge-seo.ts`, `scripts/test-acctmgmt-auth-handler.cjs` (`15/15` PASS incl. Check #15), `scripts/test-edge-middleware.cjs` (`10/10` PASS), `npm run typecheck` + `npm run build` PASS. |
| **S8** | Documentation updates (`docs/SEARCH_CONSOLE_CHECKLIST.md`, `DEPLOY_CHECKLIST.md`, `docs/GLOSSARY.md`) | **DONE** | `docs/SEARCH_CONSOLE_CHECKLIST.md`, `DEPLOY_CHECKLIST.md`, `docs/GLOSSARY.md` updated (Preview-first checks, `CRON_SECRET`, canonical SEO/Edge SSR/taxonomy/auth terms). Verified via `npm run typecheck`. |
| **S9** | Offline browser test audit, stray temp cleanup, rules parity check, full suite run, `AUDIT_REPORT_3.md` resolution ledger & final lint/compile | **DONE** | `scripts/test-browser-seo.cjs` refactored 100% offline (`6/6` PASS); `test-responsive-a11y.cjs` (`49/49`), `test-gap-closure-sitemap-cms.cjs` (`43/43`), `test-robots-blocker-fix.cjs` (`9/9`), `test-edge-middleware.cjs` (`10/10`), `test-cloudflare-routing-audit.cjs` (`10/10`), `test-core-features-regression.cjs` (`14/14`), `test-seo-keyword-drafts.cjs` (`4/4`), `test-structured-data.cjs` (`7/7`), `test-settings-seo-dedup.cjs` (`26/26`), `test-acctmgmt-auth-handler.cjs` (`15/15`) — **193/193 total checks PASS**; zero `.tmp*` left; `sync-rules.cjs --check` PASS (`30429 bytes`); `AUDIT_REPORT_3.md` updated; `npm run typecheck`, `npm run lint`, `npm run build` PASS. |

---

## Baseline Verification Log (Post-Snapshot Restore)

- `git commit`: `S1-S4 baseline checkpoint after snapshot restore`
- `npm run typecheck`: **PASS**
- `npm run build`: **PASS** (`artifacts/linkcloud/dist` & `dist/` populated)
- `node scripts/sync-rules.cjs --check`: **PASS** (`30429 bytes identical across root and artifacts/linkcloud`)
- Test suites run at baseline:
  - `node scripts/test-gap-closure-sitemap-cms.cjs`: `43 passed, 0 failed`
  - `node scripts/test-edge-middleware.cjs`: `10 passed, 0 failed`
  - `node scripts/test-robots-blocker-fix.cjs`: `9 passed, 0 failed`
  - `node scripts/test-cloudflare-routing-audit.cjs`: `10 passed, 0 failed`
  - `node scripts/test-core-features-regression.cjs`: `14 passed, 0 failed`
