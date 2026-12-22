# Pack N Triage & Checkpoint (`docs/ONE_TRIAGE.md`)

**Date:** 2026-12-21  
**Mode:** Local workspace only (no deploy, no live Firebase/Cloudflare/email calls, no dependency changes, no secrets printed).

---

## Checkpoint (`N0`)

- **`git status`:** `fatal: not a git repository (or any of the parent directories): .git` (container snapshot omits `.git`; checkpoints tracked in `PROGRESS.md`).
- **Pre-change baseline (from Pack T final run):** root + workspace `typecheck` PASS, `compile_applet` PASS, `lint_applet` PASS, `sync-rules --check` PASS (`30,903` B unchanged), `sync-headers --check` PASS, `verify-gsc-files` PASS.
- **`dist/` check:** Neither `/dist` nor `/artifacts/linkcloud/dist` exists on disk prior to Pack N build.

---

## Exact `file:line` Reproductions

### N1 — Public Visitor Submission & Turnstile
1. **Wrong `siteverify` URL (`CODE BUG`):** `artifacts/linkcloud/src/lib/group-validation.ts:1245` calls `https://challenges.cloudflare.com/turnstile/siteverify` (missing `/v0/`).
2. **No error-code / timeout / hostname classification:** `artifacts/linkcloud/src/lib/group-validation.ts:1251–1268` collapses HTTP errors, timeouts, and CF `error-codes` into generic `serviceUnavailable` or generic failure without 24h counters.
3. **Client guesses readiness from build-time env & dead global:** `artifacts/linkcloud/src/contexts/SiteSettingsContext.tsx:472–475` reads `import.meta.env.VITE_TURNSTILE_SITE_KEY` and `window.__LINKCLOUD_TURNSTILE_READY__` (never assigned anywhere).
4. **Public bootstrap & `/api/public/site-settings` omit submission booleans:** `artifacts/linkcloud/src/lib/public-bootstrap.ts:182–204`, `artifacts/linkcloud/functions/api/public/site-settings.ts:25–45`, `artifacts/linkcloud/functions/_middleware.ts:429–437`.
5. **Cached config response & incomplete key check:** `artifacts/linkcloud/functions/api/groups/submit.ts:113` sends `Cache-Control: public, max-age=60`; line `355` checks only `!turnstileCfg.secretKey` (not `!turnstileCfg.siteKey`).
6. **Widget error destroys form & renders misleading heading:** `artifacts/linkcloud/src/pages/submit.tsx:753–769` + `artifacts/linkcloud/src/lib/submission-availability.ts:50–61`.
7. **Missing `Turnstile check` panel & secret-check endpoint:** `artifacts/linkcloud/src/pages/admin-settings.tsx:2771–3000` has readiness booleans only; no **Widget test**, **Secret check**, 24h counters, or explicit var names (`TURNSTILE_SITE_KEY`, `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`).

*Full forensic report:* `docs/TURNSTILE_AUDIT.md`.

### N2 — 25 Default Hindi FAQs
- Inspected during N2 audit before creating `docs/FAQ_SEED_PLAN.md` and `src/lib/default-faqs-seed.ts`. Must be server-side, idempotent create-if-absent with server-only marker (`seedMarkers/default_faqs_v1`), `default-faq-001`..`default-faq-025`, all starting `Draft` + `Enabled`, zero forbidden claims (`guarantee`, `100%`, `instant`, `verified owner`, `within 24 hours`), only existing routes.

### N3 — Duplicate & Single-Source Sweep
- Will generate `docs/SINGLE_SOURCE_REGISTRY.md` and `scripts/test-single-source-n3.cjs` scanning settings keys/aliases, Firestore collections, routes/aliases, near-duplicate components/hooks, constants/TTLs/limits/regexes/color tokens, notification types, email template keys, status enums, env vars (code vs docs), and duplicate user-facing copy.

### N4 — Full Wiring Sweep
- Existing crawler: `scripts/test-wiring-crawler.cjs` (`18/18` in Z8). Will extend to cover all `docs/CONTROL_MATRIX.md` controls and every webmaster tab, verifying handlers, endpoints, permissions, states, and cache propagation (`docs/UPDATE_PROPAGATION.md`).

### N5 — Regression & `test-mail-webhooks-w5` (`98/99`)
- Prior Pack T run reported `98/99` on `scripts/test-mail-webhooks-w5.cjs` due to a baseline hash mismatch on `artifacts/linkcloud/src/lib/auth.ts` (expected from prior Z4 lazy `popupRedirectResolver` edit). Will inspect `auth.ts` completely before deciding whether to refresh the baseline hash.
