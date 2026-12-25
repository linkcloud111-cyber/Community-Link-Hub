# LinkCloud Audit Report 4 (`N0`–`N7`)

**Date:** 2026-12-21  
**Canonical Host:** `https://community-link-hub.pages.dev`  
**Mode:** Local workspace only (no live deploy, no live Cloudflare/Firebase/email/Turnstile calls, zero secret values printed)  
**Git Status:** `fatal: not a git repository (or any of the parent directories): .git` (no `.git` directory in workspace snapshot)

---

## 1. Executive Verdict — Public Visitor Submission & Turnstile (`N1a`)

**Verdict:** **BOTH `CODE` AND `CONFIGURATION`**.

### Critical Root Causes Found & Fixed
1. **Broken Turnstile verification URL (`CODE`):** `artifacts/linkcloud/src/lib/group-validation.ts:1245` posted to `https://challenges.cloudflare.com/turnstile/siteverify` (missing **`/v0/`**) instead of the official `https://challenges.cloudflare.com/turnstile/v0/siteverify`. Shared constant `TURNSTILE_SITEVERIFY_URL` is now defined once in `src/lib/submission-availability.ts` and reused across `group-validation.ts` and `functions/api/admin/turnstile/check-secret.ts`.
2. **Dead client readiness global & cache (`CODE`):** `SiteSettingsContext.tsx` checked a dead `window.__LINKCLOUD_TURNSTILE_READY__` flag while `GET /api/groups/submit` lacked `Cache-Control: no-store`. Server bootstrap (`functions/_middleware.ts`, `public-bootstrap.ts`) and `/api/public/site-settings` now expose public-safe booleans (`guestSubmissionAvailable`, `turnstileConfigured`, `effectiveSubmissionMode`), and `GET /api/groups/submit` emits `Cache-Control: no-store`.
3. **Widget-error form unmount (`CODE`):** `src/pages/submit.tsx` previously replaced the entire form on Turnstile widget errors. It now keeps the form mounted, auto-resets on expiry, displays a friendly mapped error banner with a **Retry verification** button, and offers a sign-in link.
4. **Misleading unconfigured state copy (`CODE`):** Updated `public-unconfigured` heading to `"Guest Submissions Unavailable"` with clear configuration-issue messaging instead of a misleading sign-in-only heading.
5. **Diagnostics & webmaster self-check (`CONFIGURATION` visibility):** Added server-only 24-hour outcome counters (`mail_state/turnstile_diagnostics`), webmaster-only `POST /api/admin/turnstile/check-secret` (5/min/uid, audit-logged `TURNSTILE_SECRET_CHECK`, sends deliberately invalid dummy token and checks `invalid-input-response` vs `invalid-input-secret`), and `src/components/admin/TurnstileCheckPanel.tsx` in **Settings > Submissions**.

---

## 2. Default Hindi FAQs (`N2`)

- **Plan:** `docs/FAQ_SEED_PLAN.md` (25 Hindi Devanagari FAQs covering directory usage, submissions, privacy, and honest safety disclaimers; Q16 avoids fixed review times, Q21/Q22 state no safety guarantee or owner verification, Q23 matches Privacy Policy and links `/privacy`).
- **Single source:** `artifacts/linkcloud/src/lib/default-faqs-seed.ts` (`default-faq-001`..`default-faq-025`, `seedKey`, `seedVersion: 1`, all `status: "draft"`, `enabled: true`).
- **Auto-seed & auto-recreate:** `seedDefaultFaqsIfNeeded` in `src/server/cms-core.ts` checks all 25 stable default IDs on verified-webmaster `handleAdminListFaqs(storage, actor)` loads (guarded by `!actor?.uid`, module-level concurrency coalescing, and atomic `createDocIfAbsent` on CF & Node). Any missing/deleted default FAQ is automatically recreated as `Draft` + `Enabled` with its original stable ID and default content and logged in `audit_logs` (`FAQ Default Auto-Seed Recreated`). Existing edited FAQs and custom FAQs are never touched.
- **Public visibility:** `src/pages/home.tsx:901` now filters `f.enabled !== false && f.status !== "draft"` so drafts and disabled items stay hidden across all surfaces.
- **Bulk controls:** Multi-select checkboxes, **Select all**, **Publish selected**, and **Disable selected** (with `ConfirmDialog` counts and audit logs) added to the FAQ tab in `src/pages/admin-settings.tsx` and backed by `bulkAction` in `handleAdminUpdateFaq`.

---

## 3. Single-Source & Invariant Checks (`N3`)

- `DEFAULT_SITE_SETTINGS` remains at **exact 99 keys** (zero new keys added).
- `firestore.rules` unchanged and byte-identical (`30,903` B across root and `artifacts/linkcloud`); default-deny blocks all client access to server-only `mail_state/turnstile_diagnostics` and `seedMarkers/default_faqs_v1`.
- Active writers never write to legacy `auditLogs` or `auth_logs`.
- All 3 Turnstile env var names (`TURNSTILE_SITE_KEY`, `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`) documented in `.env.example` and `TurnstileCheckPanel.tsx`.
- Full registry documented in `docs/SINGLE_SOURCE_REGISTRY.md`.

---

## 4. Verification Summary (`N4`–`N5`, Local & Mocked)

| Suite / Check | Result | Notes |
| :--- | :--- | :--- |
| `scripts/test-n1-turnstile-matrix.cjs` | **10/10 PASS** | Matrix, `/v0/siteverify`, bootstrap booleans, widget error recovery, Secret check, panel |
| `scripts/test-n2-default-faqs.cjs` | **6/6 PASS** | 25 Hindi FAQs, marker idempotency, 4-way visibility, bulk actions, actor gating |
| `scripts/test-single-source-n3.cjs` | **7/7 PASS** | No broken URL, no dead global, 99 keys, 3 env names, single seed module |
| `scripts/test-wiring-crawler.cjs` | **18/18 PASS** | Updated H5-B6 regex to ban legacy misleading wording while allowing N1b's truthful copy |
| `scripts/test-mail-webhooks-w5.cjs` | **99/99 PASS** | CF Functions dry-bundle **`83/83`**; refreshed `auth.ts` baseline hash after confirming zero email-provider changes (prior Z4 `browserPopupRedirectResolver` only) |
| `scripts/test-phase1-remediation.cjs` | **13/13 PASS** | Updated Turnstile mock from broken URL to `/v0/siteverify` and supplied `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` |
| `scripts/test-submission-availability-q1.cjs` | **7/7 PASS** | Availability copy and readiness banners |
| `scripts/test-tpack-t1-t5.cjs` | **19/19 PASS** | Selected vs effective mode, `provider_blocked`, content check, rankings, verification |
| `scripts/test-z-seo-perf-a11y.cjs` | **14/14 PASS** | SEO, perf, a11y, JSON-LD |
| `scripts/test-responsive-a11y.cjs` | **49/49 PASS** | Multi-viewport & theme matrix |
| `scripts/test-gsc-verification-v7.cjs` | **9/9 PASS** | After root `npm run build` populated `dist/` |
| `scripts/test-gsc-redirect-and-modal-x0.cjs` | **6/6 PASS** | 2-hop Pages redirect & live person resolver |
| `scripts/test-robots-blocker-fix.cjs` | **9/9 PASS** | `robots.txt` & `sitemap.xml` resilience |
| `scripts/test-bulk-import-b8.cjs` | **51/51 PASS** | Bulk import & management |
| `scripts/test-cache-invalidation-p1.cjs` | **14/14 PASS** | `83` CF Functions entrypoints bundle cleanly |
| `sync-rules.cjs --check` | **PASS** | `30,903` B byte-identical |
| `sync-headers.cjs --check` | **PASS** | Root & app `_headers` match |
| `verify-gsc-files.cjs` | **PASS** | `google5e0c132c682138aa.html` verified |
| `npm run typecheck` (root + workspace) | **PASS** | Exit 0 |
| `npm run build` (root + `dist/` copy) | **PASS** | Exit 0 (`dist/index.html` & `dist/google5e0c132c682138aa.html` present) |

---

## 5. Ordered Owner-Only Live Steps (`BLOCKED` Offline)

1. **Deploy** the updated build and Cloudflare Pages Functions to production.
2. **Set the 3 Turnstile environment variables** in Cloudflare Pages (**Production** and **Preview** if used):
   - `TURNSTILE_SITE_KEY` (plain text — site key from Cloudflare Turnstile dashboard)
   - `VITE_TURNSTILE_SITE_KEY` (plain text — same site key; requires **redeploy** because Vite bakes `VITE_*` at build time)
   - `TURNSTILE_SECRET_KEY` (encrypted **Secret** — never paste into client code or chat)
3. **Redeploy** Cloudflare Pages after saving `VITE_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`.
4. **Verify Turnstile in Webmaster Console:** Open **Settings > Submissions > Turnstile check**, run **Widget test** (confirms widget renders and issues a token), then run **Secret check** (confirms Cloudflare accepts `TURNSTILE_SECRET_KEY`). Watch the 24-hour outcome counters after a real guest test submission.
5. **Review & publish Hindi FAQs:** Open **Settings > FAQs** (the first webmaster visit seeds `default-faq-001`..`default-faq-025` as **Draft** + **Enabled**). Review Hindi phrasing and legal/privacy notes (*not legal advice*), then select items and click **Publish selected**.
6. **Live smoke & external checks:** Run the Pack N checks in `docs/LIVE_TEST_SCRIPT.md`, verify the GSC 2-hop file check & Search Console status, and confirm PageSpeed / email delivery in production.

---

## 6. Prompt L Addendum (`L0–L8`, 2026-12-22 — Local Only, Zero Deploys)

### Summary of Changes
- **L0:** Created `docs/PROJECT_HISTORY.md` and `docs/PROJECT_RECONCILIATION.md`. Documented absent `.git` snapshot honestly (zero commits claimed).
- **L1:** Completed Turnstile widget error diagnostics (`110200`–`600x`, public rate-limited `POST /api/telemetry/turnstile-error`, `submit.tsx` `error-callback`, `TurnstileCheckPanel`).
- **L2:** Replaced automatic default resurrection on reload with explicit Webmaster-only **Restore Missing Defaults** buttons + `ConfirmDialog` for FAQs and Help Center (Draft + Enabled only; never overwrites custom/edited items). Wrote `docs/SEED_PATTERN.md`. Preserved chunked Help Center Bulk Actions (`10`/chunk, max `100`, deterministic `auditId`, `auditFailedIds`, retry/resume) **100% intact**.
- **L3:** Upgraded all 4 legal templates (`/privacy`, `/terms`, `/dmca`, `/disclaimer`) to bilingual EN/HI **DRAFT**s (`effectiveDate: null`, `reviewStatus: "owner_review_required"`), added breadcrumb, EN/HI toggle, sticky/collapsible TOC, Print button & `@media print` CSS, and editor warnings for `linkcloud.in`/placeholders. Fixed `PageBreadcrumb` named import in `PublishedCmsPageView.tsx` (caught by `tsc`). Created `docs/LEGAL_REVIEW_CHECKLIST.md` & `docs/LEGAL_MATRIX.md`.
- **L4:** Verified zero client components call `getFAQs()`/`getHelpArticles()` directly; hardened `/faqs` & `/help_articles` read rules locally in `artifacts/linkcloud/firestore.rules` (synced byte-identically to root `firestore.rules`, **`31,868` B** — **NOT deployed**). Created `docs/ROLES_MATRIX.md`.
- **L5:** Upgraded complaint/copyright workflow (12 categories, 8 workflow stages + legacy compat, strict `https://` evidence links max `5`, listing ID/URL, `subject<=150`/`message<=1500`, reviewer notes, action taken, `resolvedAt`, PII-free `Complaint Updated` audit log, no file uploads, removed unverified 48-hour SLA). Fixed `retention-policy.ts` collection-name bugs (`customCityRequests`→`cityRequests`, `contactMessages`→`contacts`) while keeping `contacts`, `complaints`, and `reports` `enabled: false`; added `rejected_with_reason` to `retention-core.ts`.
- **L6:** Created `docs/RISK_REGISTER.md`, `docs/INCIDENT_RESPONSE.md`, `docs/BACKUP_AND_RECOVERY.md`, `docs/DATA_RETENTION.md`, and `docs/ANNUAL_REVIEW_CHECKLIST.md`.

### Final Verification Matrix (`L7`–`L8`)

| Check / Suite | Scope | Evidence | Result |
| :--- | :--- | :--- | :--- |
| `scripts/test-l1-turnstile-diagnostics.cjs` | LOCAL/MOCK | Turnstile widget error map & telemetry | **6/6 PASS** |
| `scripts/test-n1-turnstile-matrix.cjs` | LOCAL/MOCK | Turnstile server/UI matrix | **10/10 PASS** |
| `scripts/test-n2-default-faqs.cjs` | LOCAL/MOCK | Explicit restore & FAQ bulk | **13/13 PASS** |
| `scripts/test-universal-help-center.cjs` | LOCAL/MOCK | Explicit restore + chunked bulk intact | **30/30 PASS** |
| `scripts/test-l3-legal-pages.cjs` | LOCAL | Bilingual EN/HI drafts, warnings, print CSS | **5/5 PASS** |
| `scripts/test-l4-rules-roles.cjs` | LOCAL | Rules parity, FAQ/Help hardening, no direct readers | **5/5 PASS** |
| `scripts/test-l5-complaints-retention.cjs` | LOCAL/MOCK | 12 categories, 8 stages, https URLs, retention fixes | **7/7 PASS** |
| `scripts/test-single-source-n3.cjs` | LOCAL | 99-key contract, single sources | **7/7 PASS** |
| `scripts/test-cache-invalidation-p1.cjs` | LOCAL | Cache & `84/84` CF Functions dry-bundle | **14/14 PASS** |
| `scripts/test-data-retention-q5.cjs` | LOCAL/MOCK | Retention dry-run, legalHold, `500` cap | **4/4 PASS** |
| `scripts/test-firestore-security-behavior.cjs` | LOCAL (emulator) | Firestore rules behavior | **10/10 PASS** |
| `scripts/test-rules-isolation-f8.cjs` | LOCAL | Isolation & default-deny rules | **18/18 PASS** |
| `scripts/test-auth-flows-l3-l6.cjs` | LOCAL/MOCK | Auth flows, lockouts, rate limits | **20/20 PASS** |
| `scripts/test-auth-responsive-a11y-l9.cjs` | LOCAL (browser) | Auth responsive/a11y matrix | **104/104 PASS** |
| `scripts/test-cms-seo-controls-p5.cjs` | LOCAL | 9 CMS slugs, SEO & cookie hygiene | **28/28 PASS** |
| `scripts/test-seo-keyword-drafts.cjs` | LOCAL | S5 SEO drafts reconciled | **4/4 PASS** |
| `scripts/test-wiring-crawler.cjs` | LOCAL (browser) | 21 routes + interactive controls | **18/18 PASS** |
| `scripts/test-responsive-a11y.cjs` | LOCAL (browser) | 40 viewport/theme checks, 0 overflow/errors | **49/49 PASS** |
| `node scripts/sync-rules.cjs --check` | LOCAL | `31,868` B byte-identical | **PASS** |
| `npm run typecheck` (root + workspace) | LOCAL | Exit 0 | **PASS** |
| `npm run build` + `compile_applet` + `lint_applet` | LOCAL | Exit 0 | **PASS** |
| Live Cloudflare/Firebase/Mail/Turnstile checks | LIVE | External blockers below | **BLOCKED** |

### External Blockers & Owner Decisions Required
1. **Turnstile hostname `110200`:** Add `community-link-hub.pages.dev` in Cloudflare Turnstile dashboard + confirm 3 env vars + redeploy.
2. **Mailjet ticket `4390104`:** Resolve account block or configure approved replacement provider.
3. **Legal counsel review & owner metadata:** Supply entity name, active grievance/contact email, jurisdiction, effective dates, age rules, and breach notice guidance before publishing the 4 legal drafts.
4. **Deploy approval:** Local build and hardened `firestore.rules` have **not** been deployed.
5. **`xlsx` dependency approval:** Pending owner decision before adding any spreadsheet parser dependency.



---

## W-Pack Addendum (Local-Only Legal Pages & Test-Suite Remediation)
- **Public sanitizer (`W1`):** Fixed `BUG-02` in `cms-core.ts`, `edge-seo.ts`, and `PublishedCmsPageView.tsx` using shared `src/lib/legal-content.ts` (also fixed raw Hindi field spread leak caught by `test-wpack-legal.cjs`).
- **Owner Facts & Live Health (`W2/W7`):** Added private `settings/legal_owner_facts` + `GET/PUT/PATCH /api/admin/cms/owner-facts` (`85/85` CF Functions bundle cleanly) + `LegalOwnerFactsPanel.tsx` + shared `computeLegalPageLiveHealth`.
- **Expanded bilingual drafts & TOC (`W3/W4/W5`):** `src/lib/legal-templates.ts` (`privacy` 15, `terms` 20, `dmca` 11, `disclaimer` 14 sections, EN/HI parity, all `draft` with `effectiveDate: null`), unique Unicode/Devanagari anchor IDs (`buildCmsBlockAnchorsAndToc`), `.lc-devanagari` typography, and `CmsPageEditorModal` Preview parity.
- **W6 fixes & honest gating:** Fixed `_middleware.ts` bypass order, `LocationContext.tsx:435` empty error callback, neutral `home.tsx:467` loading `<h1>`, `example.com` hints in complaint forms, `/turnstile/v0/siteverify` mock URL in `test-submission-modes.cjs`, and gated all 3 live Firestore suites behind `ALLOW_LIVE_FIRESTORE_TESTS=1`.
- **Still Owner-Only (`BLOCKED`):** Live deploy, live Firestore rules deploy (`31,868` B unchanged), Owner Facts confirmation & legal counsel review before publishing any legal page, Turnstile `110200` / Mailjet `4390104`, and optional ESLint / `xlsx` dependency decisions.

---

## 7. X0–X6 Addendum (Bilingual EN/HI Coverage, Clean Templates, Bilingual FAQs & Coverage Filters — Local Only)

- **Baseline & Edge Ordering (`X0`):** Documented the 13 manually-edited files and stale baseline in `docs/X0_STATE.md`. Fixed `isNonHtmlStaticFilePath` ordering ahead of `shouldBypassEdgeMiddleware` in `functions/_middleware.ts` & `src/lib/edge-seo.ts` (`test-z-seo-perf-a11y.cjs` `14/14`, `test-edge-middleware.cjs` `10/10`).
- **Complete Bilingual Parity (`X1`):** Added single-source coverage/localization helper `src/lib/i18n-coverage.ts`. Completed EN+HI parity across all **9 CMS templates** (`about` 7/7, `faq` 4/4, `help` 4/4, `contact` 2/2, `complaint` 2/2, `privacy` 15/15, `terms` 20/20, `dmca` 11/11, `disclaimer` 14/14; incl. `seoTitleHi`/`seoDescriptionHi`/`seoKeywordsHi`), all **25 default FAQs**, all **24 default Help articles** (incl. `categoryHi`), `not-found.tsx`, `navbar.tsx` sign-out toast, and `PublishedCmsPageView.tsx` localized SEO. Full matrix in `docs/HINDI_COVERAGE.md`.
- **Clean EN/HI Template Loader (`X2`):** Enabled `Load Clean EN/HI Template` for all 9 CMS slugs in `CmsPageEditorModal.tsx` (draft-only confirm dialog; `reviewStatus: "owner_review_required"` and `effectiveDate: null` reset strictly scoped to `prev.isLegalPage`; 6-slug global Restore Defaults scope preserved).
- **Bilingual FAQ Model & Safe Backfill (`X3`):** Added optional `questionEn`/`answerEn`/`categoryEn`/`questionHi`/`answerHi`/`categoryHi` fields in `src/lib/types.ts` (backward-compatible legacy `question`/`answer`/`category`), complete EN+HI across 25 defaults (`DEFAULT_FAQ_SEED_VERSION = 1` preserved for `seedMarkers/default_faqs_v1`, `DEFAULT_FAQ_BILINGUAL_REVISION = 2`), dry-run + apply `handleAdminFillMissingFaqTranslations` in `src/server/cms-core.ts` routed via `action === "fill-missing-translations"` behind CF/Node auth guards (unedited seeded items only, audit-logged, CF count remains **85**), EN|HI editor tabs in `admin-settings.tsx`, and localized rendering/search/JSON-LD/SEO in `src/pages/faq.tsx` and `src/pages/home.tsx`.
- **Coverage Indicators & English-Only Webmaster Chrome (`X4`):** Added per-record `EN`/`HI` chips, summary missing counts, and coverage filter (`All Languages / Missing Hindi / Missing English / EN + HI Complete`) in `CmsPagesManager.tsx` and `admin-settings.tsx` (FAQ Management & Help Center Article Management), plus `missingEnFields`/`missingHiFields`/`hasTranslationGaps` in `computeLegalPageLiveHealth` displayed in `LegalOwnerFactsPanel.tsx`. Removed Devanagari placeholders/chrome from Webmaster UI (`FAQ_CATEGORY_MAP_EN_TO_HI.General` / `HELP_CATEGORY_LABELS_HI.General`).
- **Editorial Polish & Mobile Checks (`X5`):** Aligned `default-faq-021` `questionEn` (`"guarantee"` → `"ensure"`), normalized `contact` title (`"Contact Us"` / `"संपर्क करें"`), and verified **0 horizontal overflows** across 10 key public routes × 3 mobile widths (`360px`, `390px`, `430px`) in BOTH EN and HI via headless Chromium (`scripts/test-bilingual-x1-x4.cjs`).
- **Verification Summary (`X6`):**
  - **PASS:** Root + workspace `typecheck`, `npm run lint`, `npm run build`, `sync-rules --check` (`31,868` B identical), `sync-headers --check`, `verify-gsc-files.cjs`, `test-bilingual-x1-x4` (**24/24**), `test-content-management-relocation` (**20/20**), `test-n2-default-faqs` (**13/13**), `test-universal-help-center` (**30/30**), `test-wpack-legal` (**33/33**), `test-l3-legal-pages` (**8/8**), `test-cms-phase13-audit` (**37/37**), `test-cms-seo-controls-p5` (**28/28**), `test-single-source-n3` (**7/7**), `test-cache-invalidation-p1` (**14/14**, `85/85` CF Functions), `test-edge-middleware` (**10/10**), `test-z-seo-perf-a11y` (**14/14**), `test-cloudflare-routing-audit` (**10/10**), `test-wiring-crawler` (**18/18**), `test-responsive-a11y` (**49/49**), `test-responsive-matrix-f7` (**92/92**).
  - **PRE-EXISTING STALE BASELINE (unchanged from X0):** `test-gap-closure-sitemap-cms.cjs` (**27 passed, 16 failed**).
  - **BLOCKED Offline (live-gated behind `ALLOW_LIVE_FIRESTORE_TESTS=1`):** `test-firestore-security-behavior.cjs`, `test-3-identity-authorization.cjs`, `test-webmaster-panel-behavior.cjs`.
  - **Zero deploys, zero live Firestore reads/writes, zero content published; `.git` absent.**

