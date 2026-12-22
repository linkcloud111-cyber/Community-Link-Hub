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
