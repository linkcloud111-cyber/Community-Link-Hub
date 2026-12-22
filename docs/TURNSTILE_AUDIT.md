# Forensic Turnstile & Public Visitor Submission Audit (`docs/TURNSTILE_AUDIT.md`)

**Date:** 2026-12-21  
**Scope:** Local static & code-path forensic audit (written BEFORE any Pack N code change). No live Cloudflare, Firebase, or network calls performed. No secret values read or printed (variable **names** only).

---

## Executive Verdict

- **Is Turnstile fully integrated?** **NO — PARTIAL WITH A CRITICAL CODE BUG.**
- **What prevents guest submissions right now?**
  1. **Critical server-side CODE defect (`group-validation.ts:1245`):** `verifyTurnstileToken` calls `https://challenges.cloudflare.com/turnstile/siteverify` — **missing `/v0/`**. Cloudflare Turnstile's official Siteverify endpoint is `https://challenges.cloudflare.com/turnstile/v0/siteverify`. Any real token verification call returns non-2xx (`404`), which `verifyTurnstileToken` converts to `{ ok: false, serviceUnavailable: true }`, returning HTTP **`503 VISITOR_VERIFICATION_UNAVAILABLE`** even when both `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are correctly bound.
  2. **Client-side guessing & dead global (`SiteSettingsContext.tsx:472–475`):** `useSubmissionMode()` computes `turnstileReady` solely from build-time `VITE_TURNSTILE_SITE_KEY` or `window.__LINKCLOUD_TURNSTILE_READY__` (never set anywhere in `src/` or `functions/`). If `VITE_TURNSTILE_SITE_KEY` is absent at Vite build time, every public CTA and nav target assumes `"public-unconfigured"` even if runtime keys exist.
  3. **Widget error unmounts form & blames sign-in (`submit.tsx:753–769`, `submission-availability.ts:50–61`):** Any widget script/render error (`turnstileStatus === "error"`) or unavailable state replaces the entire form with the misleading heading **`"Sign In to Submit"`** instead of preserving the form (on widget error) or explaining guest verification is unavailable due to a site configuration issue.
  4. **Missing runtime config / `CONFIGURATION` status:** Live Cloudflare Pages variable values cannot be inspected locally (`NOT VERIFIED` locally; owner must verify in Cloudflare Pages). `dist/` does not currently exist on disk locally.
- **Cause Classification:** **BOTH `CODE` (confirmed blocking defect in `siteverify` URL + client guessing + misleading UI) AND `CONFIGURATION` (unverified live CF bindings / build-time `VITE_TURNSTILE_SITE_KEY` + hostname allowlist).**
- **Safest Next Action:** Fix the `/v0/siteverify` URL, unify server-side effective-mode + public-safe bootstrap booleans, stop destroying the form on widget error, add sanitized 24h counters + webmaster **Turnstile check** panel (**Widget test** + **Secret check**), then run the owner-only live Cloudflare verification steps in `docs/OWNER_SETUP.md`.

---

## 10-Area Forensic Findings Table

| # | Area | Status | Evidence (`file:line`) | Findings |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Frontend widget script, render & lifecycle** | **FAIL** | `artifacts/linkcloud/src/pages/submit.tsx:264–332`, `submit.tsx:753–759` | Widget script URL is correct (`https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit`, line 311). However, `error-callback` (line 287) and `script.onerror` (line 315) set `turnstileStatus = "error"`, which triggers lines 753–759 to **unmount the entire submission form** and show `"Sign In to Submit"`. No friendly mapped message (script blocked / domain not allowed / expired auto-refresh) and no retry button. |
| **2** | **Frontend config resolution & dead globals** | **FAIL** | `artifacts/linkcloud/src/contexts/SiteSettingsContext.tsx:472–475`, `src/pages/submit.tsx:197–202`, `src/lib/public-bootstrap.ts:182–204`, `functions/api/public/site-settings.ts:25–45` | `useSubmissionMode()` checks only build-time `import.meta.env.VITE_TURNSTILE_SITE_KEY` and `window.__LINKCLOUD_TURNSTILE_READY__` (grep confirms `__LINKCLOUD_TURNSTILE_READY__` is **never assigned** anywhere in repo). Neither `public-bootstrap.ts`, `functions/_middleware.ts`, nor `/api/public/site-settings.ts` exposes public-safe `guestSubmissionAvailable` / `turnstileConfigured` booleans. |
| **3** | **Client `GET /api/groups/submit` & caching** | **WARNING** | `artifacts/linkcloud/functions/api/groups/submit.ts:101–117`, `src/server/groups-reports-api.ts:269–282` | Returns `{ success, turnstileEnabled, turnstileSiteKey }`, where `enabled = Boolean(siteKey && secretKey)`. **Issue:** `Cache-Control: public, max-age=60` (line 113) can serve stale `turnstileEnabled: false` for 60 seconds after env changes. |
| **4** | **Server `siteverify` endpoint & response handling** | **FAIL** | `artifacts/linkcloud/src/lib/group-validation.ts:1218–1272` | **CRITICAL:** Line 1245 calls `https://challenges.cloudflare.com/turnstile/siteverify` instead of `https://challenges.cloudflare.com/turnstile/v0/siteverify`. Also does NOT parse Cloudflare `error-codes` (`invalid-input-secret`, `invalid-input-response`, `timeout-or-duplicate`, etc.), does NOT validate `data.hostname`, and does NOT distinguish `AbortError` (`siteverify_timeout`) from network/HTTP errors (`siteverify_unreachable`). |
| **5** | **Server mode enforcement & fail-closed behavior** | **WARNING** | `artifacts/linkcloud/functions/api/groups/submit.ts:353–390`, `src/server/groups-reports-api.ts:442–500` | Good: checks `Authorization` Bearer token first (rejects bad token with `401`), enforces `closed` (`403`) and `signin` (`401`) server-side, never trusts forged client mode headers, keeps honeypot/validation/rate-limits/blocked-email/duplicate-link checks. **Gap:** line 355 checks only `!turnstileCfg.secretKey` (not `!turnstileCfg.siteKey`); `503` message reuses `SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].serverErrorMessage` which says `"Please sign in to your account to submit your community."` without truthfully explaining a guest verification config issue. |
| **6** | **Built bundle (`dist/`) presence of `VITE_TURNSTILE_SITE_KEY`** | **NOT VERIFIED** | Disk check: `dist/` and `artifacts/linkcloud/dist/` absent | No prebuilt bundle currently exists in the local workspace to inspect. Note: `VITE_TURNSTILE_SITE_KEY` is read at **Vite build time** (`submit.tsx:117,247`, `SiteSettingsContext.tsx:473`), whereas `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are read at **runtime** (`functions/api/groups/submit.ts:85–86`). Adding `VITE_TURNSTILE_SITE_KEY` without rebuilding/redeploying leaves the old bundle missing the key. |
| **7** | **CSP & security headers** | **PASS** | `artifacts/linkcloud/public/_headers:8,17` | `Content-Security-Policy-Report-Only` already allows `https://challenges.cloudflare.com` in `script-src`, `connect-src`, and `frame-src`. It is Report-Only (non-blocking). `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` are compatible with Turnstile. |
| **8** | **Admin readiness & mode selector UX** | **WARNING** | `artifacts/linkcloud/src/pages/admin-settings.tsx:335–337,386–390,2715–2725,2977–3000` | Readiness endpoint checks `TURNSTILE_SITE_KEY \|\| VITE_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` (`src/lib/readiness.ts:145–146`). However, `admin-settings.tsx` lacks a **Turnstile check** panel (**Widget test**, **Secret check**, 24h sanitized outcome counts), and red banner copy does not list exact environment variable **NAMES**. |
| **9** | **Sanitized diagnostics & secret hygiene** | **FAIL** | `functions/api/groups/submit.ts:132–175`, `src/server/groups-reports-api.ts:62–120` | Only a 24h alert marker (`submissionRateLimits/alert_turnstile_unavailable_24h`) exists for `missing_secret_key` / `misconfigured` / `turnstile_siteverify_unavailable`. No per-outcome 24h counters exist for `missing_site_key`, `missing_token`, `siteverify_timeout`, `siteverify_unreachable`, `invalid-input-secret`, `invalid-input-response`, `timeout-or-duplicate`, or hostname mismatch. Secret/token values are never logged or returned (good). |
| **10** | **Media upload Turnstile grant reuse** | **PASS** | `artifacts/linkcloud/src/server/media-core.ts:318–366` | Visitor logo upload verifies Turnstile with both `TURNSTILE_SECRET_KEY` and `TURNSTILE_SITE_KEY \|\| VITE_TURNSTILE_SITE_KEY`, then issues a single-use short-lived `visitorTurnstileGrant` so `/api/groups/submit` doesn't fail on a consumed token. **Note:** `media-core.ts:340` calls the same `verifyTurnstileToken` function, so fixing `/v0/siteverify` fixes both submission and visitor logo upload! |

---

## Potential Causes — Proven vs Ruled Out

| Hypothesis | Verdict | Evidence |
| :--- | :--- | :--- |
| Wrong `siteverify` URL on server | **PROVEN (CODE BUG)** | `src/lib/group-validation.ts:1245` uses `/turnstile/siteverify` instead of `/turnstile/v0/siteverify`. |
| Dead client global `__LINKCLOUD_TURNSTILE_READY__` | **PROVEN (CODE BUG)** | `SiteSettingsContext.tsx:474` reads it; zero writers in entire repo. |
| Widget error destroys form & shows "Sign In to Submit" | **PROVEN (CODE BUG)** | `submit.tsx:753–769` treats `turnstileStatus === "error"` identically to `public-unconfigured` and renders `"Sign In to Submit"`. |
| Misleading `public-unconfigured` heading & `503` message | **PROVEN (CODE BUG)** | `submission-availability.ts:50–61` uses `"Sign In to Submit"` instead of explaining a site configuration issue. |
| `GET /api/groups/submit` cached 60s | **PROVEN (WARNING)** | `functions/api/groups/submit.ts:113` sends `Cache-Control: public, max-age=60`. |
| CSP blocking `challenges.cloudflare.com` | **RULED OUT** | `public/_headers:8,17` is Report-Only AND explicitly allows `https://challenges.cloudflare.com` in `script-src`, `connect-src`, and `frame-src`. |
| Wrong Turnstile widget script URL | **RULED OUT** | `submit.tsx:311` uses the official `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit`. |
| Secret or token leaked to client | **RULED OUT** | Only boolean flags and public `siteKey` are exposed; `secretKey` and tokens are never serialized or logged. |
| Missing/misconfigured live Cloudflare env vars (`TURNSTILE_SITE_KEY`, `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`) | **NOT VERIFIED (OWNER CHECK)** | Cannot access Cloudflare Pages dashboard locally; must be verified by owner after deploying code fix. |
| Turnstile widget hostname allowlist excludes `community-link-hub.pages.dev` | **NOT VERIFIED (OWNER CHECK)** | Cannot inspect Cloudflare Turnstile dashboard locally; new **Widget test** + `error-codes` counters will surface it immediately once deployed. |
| `VITE_TURNSTILE_SITE_KEY` absent during production build | **NOT VERIFIED (OWNER CHECK)** | No prebuilt `dist/` present on disk; owner must confirm plain-text var exists before redeploy. |

---

## Variable Names Referenced (No Values Ever Logged)

- `TURNSTILE_SITE_KEY` — Plain text runtime variable (Cloudflare Pages Environment Variables).
- `VITE_TURNSTILE_SITE_KEY` — Plain text **build-time** variable (must be present when `vite build` runs; redeploy required after adding/changing).
- `TURNSTILE_SECRET_KEY` — Encrypted **Secret** runtime variable (Cloudflare Pages Secrets; never prefixed with `VITE_`).
