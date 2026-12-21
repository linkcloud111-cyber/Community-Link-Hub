# LinkCloud Pack T — Triage Report (T0)

Date: 2026-12-21
Workspace: `/app/applet` (no `.git` directory present; `git status` reported `fatal: not a git repository`).

## Baseline Checkpoint

- `git status`: `fatal: not a git repository (or any of the parent directories): .git` (cannot create git commits in this workspace).
- `npm run typecheck && npm --workspace=@workspace/linkcloud run typecheck`: PASS (exit 0).
- `compile_applet`: PASS (`Build succeeded - the applet is compiled`).
- `firestore.rules`: unchanged (no rules edits required; `mail_state/provider_health` is covered by default-deny).

---

## T1 — Submission Mode: Selected vs Effective

- `artifacts/linkcloud/src/lib/submission-availability.ts:64-72`: `resolveSubmissionAvailability(mode, turnstileReady)` maps `closed`, `signin`, `public-ready`, and `public-unconfigured`, **but** does not expose a single descriptor containing `{ selectedMode, effectiveMode, reason, summary, needsAttention }`.
- `artifacts/linkcloud/src/lib/submission-availability.ts:89`: `shouldShowPublicSubmitCta` hides the Submit CTA for guests when `public-unconfigured`, whereas `signin` shows a neutral sign-in CTA (`/login?redirect=%2Fsubmit`). For guests, `public-unconfigured` should match `signin` neutrally (no error wording) because effective mode IS `signin`.
- `artifacts/linkcloud/src/pages/admin-settings.tsx:2782-2871`: Shows only `Active: {activeModeMeta.label}` (selected mode), disables the `public` radio when `!turnstileConfigured` (`line 2841`), and lacks the `"Selected: ... Effective now: ... Reason: ..."` readout and anchor link to the Environment Readiness Checklist.
- `artifacts/linkcloud/src/pages/submit.tsx:201,226,692,716,746`: Mixes raw `submissionMode` comparisons with `resolveSubmissionAvailability(...)`. Public UI should derive strictly from effective mode (`submissionAvailability`).
- `artifacts/linkcloud/src/pages/home.tsx:581`: CTA rendering should rely strictly on the effective-mode helper shared with navbar and footer.

## T2 — Provider Blocked Handling (`provider_blocked`)

- `artifacts/linkcloud/src/lib/mail-core.ts:567,658,663`: Classifies only `429 || >= 500` as retryable; `401`, `403`, and blocked/suspended account messages become generic `"provider_error"` with:
  - NO terminal `provider_blocked` classification (must NEVER retry).
  - NO persisted sanitized `providerHealth` document (`mail_state/provider_health`).
  - NO once-per-24h webmaster notification.
  - NO pre-dispatch check skipping optional templates with `provider_blocked` or failing essential flows with `503`.
  - NO clearing of `providerHealth` when a test email succeeds.
- `artifacts/linkcloud/src/lib/types.ts:638-651`: `MailLogStatus` has no `"skipped_blocked"` status for UI display clarity (optional templates skipped while provider is blocked).
- `artifacts/linkcloud/src/server/dev-email-change.ts:369-381`: **BUG** — when `!mailResult.sent` (and `!allowDevLink`), logs a warning and STILL returns `200 { success: true, message: "Verification email sent..." }`.
- `artifacts/linkcloud/functions/api/email-change/request.ts:211-238` and `resend.ts:194-221`: Return `503` for `not_configured` / `provider_off` / `skipped_quota`, but fall through to `500` for `provider_blocked` instead of friendly `503`.
- `artifacts/linkcloud/src/pages/admin-settings.tsx:4023-4026`: Switching `emailProvider` (Resend / Mailjet / Off) mutates settings immediately with no `ConfirmDialog`.
- `artifacts/linkcloud/functions/api/admin/settings.ts:90-100` and `artifacts/linkcloud/src/server/admin-api.ts:2161`: Write a generic `"Settings Changed"` audit log without explicitly logging the `emailProvider` transition (`from -> to`).
- `artifacts/linkcloud/functions/api/admin/readiness.ts:24-29` and `artifacts/linkcloud/src/server/admin-api.ts:1436-1445`: Return `evaluateServerReadiness(env)` only; omit `providerHealth` (and `verification` for T5).
- `artifacts/linkcloud/src/pages/admin-settings.tsx:2679-2685,3977-4063`: Neither the Environment Readiness Checklist nor `Settings > Email` displays a red `provider_blocked` banner with next steps.
- `artifacts/linkcloud/src/components/admin/EmailSelfCheckTable.tsx:75-87` and `artifacts/linkcloud/src/pages/admin-notifications.tsx:75-84`: Do not display `provider_blocked` / `skipped_blocked` badges explicitly.

## T3 — Truthful Stored Copy Warning & `metaKeywords`

- `artifacts/linkcloud/src/lib/seo-head-core.ts:340-342,378`: **BUG** — falls back to a hardcoded site-wide keyword string (`"WhatsApp groups, Telegram channels, Discord servers, India group links"`) and emits `<meta name="keywords">` on every page even when `settings.metaKeywords` is empty.
- `artifacts/linkcloud/src/lib/default-site-settings.ts:124-125`: Pre-fills `metaKeywords` with a hardcoded string instead of `""`.
- `artifacts/linkcloud/src/pages/admin-settings.tsx`: Has no non-blocking `"Content check"` scanner warning about unverifiable claim words (`#1`, `leading`, `best`, `thousands`, `verified`, `guaranteed`, `top-rated`, `official`) in stored title/description fields, nor a warning when `metaKeywords` is non-empty.

## T4 — Listing Labels & Duplicate Brand Suffix

- `artifacts/linkcloud/src/pages/home.tsx:296-302,739`: Sorts categories by `groupCount desc`, **does not filter out `groupCount === 0`**, and displays empty alphabetical categories under `"Explore Top Categories"`.
- `artifacts/linkcloud/src/lib/edge-seo.ts:622,650`: Renders `rawActiveCategories.slice(0, 12)` unsorted and unfiltered by real approved group counts under `"Popular Categories"`.
- `artifacts/linkcloud/src/lib/edge-seo.ts:947,960`: Renders `activeCategories.slice(0, 10)` unsorted and unfiltered by real approved group counts under `"Explore Active Categories"`.
- `artifacts/linkcloud/src/pages/directory-landing.tsx:370-385`: Renders `activeCategories.slice(0, 10)` unsorted and unfiltered by real approved group counts under `"Other Active Categories"` / `"Explore Active Categories & Platforms"`.
- `artifacts/linkcloud/src/pages/directory-landing.tsx:245-247` and `artifacts/linkcloud/src/lib/edge-seo.ts:930-932`: Pass `title: "${entityLabel} Communities & Groups"` + `subtitle: "${siteName} Directory"`, which `seo-head-core.ts:366` turns into `"WhatsApp Communities & Groups — LinkCloud Directory | LinkCloud"` (duplicate brand suffix).

## T5 — Verification Readiness

- `artifacts/linkcloud/src/pages/admin-settings.tsx:2333-2346`: Shows a plain unmasked input for `googleSiteVerification` with no saved/masked status indicator and no edge-emission readiness readout (`settings` / `env` / `none`).
- `artifacts/linkcloud/src/lib/readiness.ts`: Does not provide a `maskVerificationToken` or `evaluateVerificationReadiness` helper exposing whether the edge emits the tag without leaking raw env/stored tokens.
- `artifacts/linkcloud/src/lib/reset-manifest.ts:698`: `"googleSiteVerification"` is already included in `TIER3_PROTECTED_SITE_SETTINGS_KEYS` (verify with test).
- `artifacts/linkcloud/src/lib/edge-seo.ts:327,377-381` and `artifacts/linkcloud/src/lib/page-meta.ts:152`: Both strip/deduplicate `"google-site-verification"` (verify exact count === 1 with test).
