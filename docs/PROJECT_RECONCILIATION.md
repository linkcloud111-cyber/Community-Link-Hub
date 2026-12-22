# LinkCloud Project Reconciliation (`docs/PROJECT_RECONCILIATION.md`)

**Audit Date:** 2026-12-22 (local workspace inspection — no live calls, no deploy, no `.git` history available).  
**Legend:** `COMPLETED` (verified in code + local/mock test) · `PARTIAL` (exists with known gaps) · `PENDING` (not yet built) · `CONFLICTING` (code differs from Prompt L rule) · `UNVERIFIED / BLOCKED` (requires live external access or owner action).

| Area / Brief Item | Status | Actual Repository Evidence |
|---|---|---|
| React + Vite + TS + Firebase Spark + CF Pages Functions | **COMPLETED** | `artifacts/linkcloud/package.json`, `functions/` (83 CF endpoints bundled in `test-cache-invalidation-p1.cjs`). |
| Canonical host `community-link-hub.pages.dev` & `linkcloud.in` blocked | **COMPLETED** | `src/lib/settings-validation.ts:126` (`UNVERIFIED_LEGACY_HOSTS`), `src/lib/seo-head-core.ts:347`. |
| Single email provider (`resend` / `mailjet` / `off`), no fallback | **COMPLETED** | `src/lib/mail-core.ts`, `DEFAULT_SITE_SETTINGS.emailProvider`, `test-mail-core-f2.cjs`, `test-tpack-t1-t5.cjs`. |
| Selected vs. effective submission mode + fail-closed Turnstile | **COMPLETED** | `src/lib/submission-availability.ts` (`resolveServerSubmissionState`, `describeSubmissionModeState`). |
| Turnstile widget error code mapping & `/submit` error telemetry | **PENDING → L1** | `TurnstileCheckPanel.tsx:314–318` shows raw code; no public `/api/telemetry/turnstile-error` endpoint yet. |
| Default Hindi FAQs (25) & Bilingual Help Articles (24) | **CONFLICTING → L2** | Seed modules exist (`default-faqs-seed.ts`, `default-help-articles-seed.ts`), **but** `cms-core.ts:1708,2167` auto-recreate deleted defaults on reload instead of explicit `"Restore Missing Defaults"` button (per owner Decision #1). |
| Legacy `buildSeoBilingualFaqDrafts()` duplicate | **CONFLICTING → L2** | `src/lib/cms-schema.ts:1361–1412` still contains `faq_seo_bilingual_1..4`. |
| Universal Help Center Bulk Actions (chunked, idempotent audit, retry) | **COMPLETED (KEEP)** | `cms-core.ts:2244–2634`, `cms-client.ts`, `admin-settings.tsx`, `_cms-cf.ts`, `cms-api.ts`; `test-universal-help-center.cjs` (`30/30`). Per owner Decision #2, kept completely intact. |
| Help Center & FAQ direct Firestore read rules | **CONFLICTING → L4** | `firestore.rules:594,600` currently allow `read: if true;` bypassing `audience`, `status`, and `enabled`. Local tightening approved in Decision #3. |
| Legal pages (`/privacy`, `/terms`, `/dmca`, `/disclaimer`) | **PARTIAL → L3** | Routes + CMS CRUD/versioning exist (`PublishedCmsPageView.tsx`). Default templates (`cms-schema.ts:787–1041`) are short EN-only drafts missing CloudFlare/Turnstile/Mailjet/Google Fonts, Indian Copyright Act 1957 context, Hindi equivalents, print styles, and TOC. |
| Roles Matrix doc & cross-role tests | **PENDING → L4** | `docs/ROLES_MATRIX.md` missing. |
| Complaint & Copyright Workflow (`GRV-*`, 12 categories, 8 statuses) | **PARTIAL → L5** | `functions/api/complaints/submit.ts` generates `GRV-*` with IP limit + honeypot, lacks 12 categories, listing ID/URL, evidence links, 8-stage workflow, reviewer notes, action taken, resolution date. |
| Data Retention Engine & Collection Names | **PARTIAL → L5** | `src/lib/retention-policy.ts` defaults complaints/reports/contacts to `enabled: false`. Collection-name mismatches found: `customCityRequests` vs `cityRequests`, `contactMessages` vs `contacts`. |
| Risk & Operations docs (`RISK_REGISTER`, `INCIDENT_RESPONSE`, etc.) | **PENDING → L6** | All 5 docs missing in `docs/`. |
| Bulk import (`.csv` / paste; `.xlsx` rejected) | **COMPLETED** | `src/lib/bulk-import-policy.ts:36`, `package.json` has zero `xlsx` dep. |
| Git repository & commits | **UNVERIFIED / BLOCKED** | No `.git` directory in sandbox (`fatal: not a git repository`). Tracked via `PROGRESS.md` per Decision #6. |
| Turnstile hostname `110200` (Cloudflare dashboard) | **UNVERIFIED / BLOCKED** | Owner-only external Cloudflare dashboard action. |
| Mailjet ticket `4390104` | **UNVERIFIED / BLOCKED** | External provider support ticket. |
| Google Search Console indexing | **UNVERIFIED / BLOCKED** | Owner-only external Search Console check. |
| Live migrations & authenticated live flows | **UNVERIFIED / BLOCKED** | No live Firebase/production calls allowed in local sandbox. |
