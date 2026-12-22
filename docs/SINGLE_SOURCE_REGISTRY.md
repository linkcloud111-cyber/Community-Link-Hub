# Single-Source Registry (`docs/SINGLE_SOURCE_REGISTRY.md`)

**Date:** 2026-12-21  
**Automated Gate:** `node scripts/test-single-source-n3.cjs`

---

## 1. Settings Keys & Legacy Aliases
- **Canonical module:** `artifacts/linkcloud/src/lib/default-site-settings.ts` (`DEFAULT_SITE_SETTINGS`, invariant count: **99 keys**).
- **Allowlist for public bootstrap & `/api/public/site-settings`:** `PUBLIC_SETTINGS_ALLOWLIST_KEYS` in `artifacts/linkcloud/src/lib/public-bootstrap.ts`.
- **Submission availability & Turnstile server state:** `artifacts/linkcloud/src/lib/submission-availability.ts` (`resolveSubmissionAvailability`, `describeSubmissionModeState`, `resolveServerSubmissionState`, `SUBMISSION_AVAILABILITY_COPY`, `TURNSTILE_SITEVERIFY_URL`, `TURNSTILE_DIAGNOSTICS_DOC_PATH`).
- **Removed dead global:** `window.__LINKCLOUD_TURNSTILE_READY__` (removed from `SiteSettingsContext.tsx` in N1b).
- **No new `SiteSettings` keys added in Pack N:** Turnstile 24h counters live in `mail_state/turnstile_diagnostics`; Hindi FAQ seed marker lives in `seedMarkers/default_faqs_v1`.

## 2. Firestore Collections (Canonical vs Legacy Exceptions)
| Domain | Canonical Collection / Path | Legacy Alias(es) Kept for Read/Cleanup Compatibility | Migration / Removal Note |
| :--- | :--- | :--- | :--- |
| Audit logs | `audit_logs` | `auditLogs` (retention/cleanup only) | All active writers use `audit_logs`. Legacy cleanup tracked in `src/lib/retention-policy.ts:30`. |
| Auth event logs | `auth_event_logs` | `auth_logs` (retention/cleanup only) | All active writers use `auth_event_logs`. Legacy cleanup tracked in `src/lib/retention-policy.ts:31`. |
| Email change requests | `emailChangeRequests` (top-level), `users/{uid}/emailChanges/active` (active slot), `users/{uid}/email_history` (immutable history) | — | Intentional 3-tier schema; retention documented in `src/lib/retention-policy.ts:32`. |
| Site settings | `settings/site` | — | Single doc; protected Tier-3 fields guarded by `src/lib/reset-manifest.ts`. |
| Email provider health | `mail_state/provider_health` | — | Server-only (`default-deny` in `firestore.rules`). |
| Turnstile 24h diagnostics | `mail_state/turnstile_diagnostics` | — | Server-only (`default-deny` in `firestore.rules`); stores sanitized outcome counts only. |
| Default FAQ seed marker | `seedMarkers/default_faqs_v1` | — | Server-only (`default-deny` in `firestore.rules`); prevents recreating deleted seeded FAQs. |
| FAQs | `faqs` | — | Single collection; seeded from `src/lib/default-faqs-seed.ts`. |

*Note on live stored data:* Existing legacy `auditLogs` / `auth_logs` docs can be inspected via the existing Webmaster Migration Dry-Run tool (`POST /api/admin/migration/dry-run`); never executed automatically or live by this agent.

## 3. Canonical Constants, Helpers & Security Config
- **Turnstile Siteverify URL:** `TURNSTILE_SITEVERIFY_URL` (`https://challenges.cloudflare.com/turnstile/v0/siteverify`) in `src/lib/submission-availability.ts`. Used by `check-secret.ts` (CF), `admin-api.ts` (Node), and matched by `group-validation.ts`.
- **Security Headers:** `src/lib/security-headers.ts` synced via `scripts/sync-headers.cjs` to both `public/_headers` copies.
- **Firestore Rules:** `firestore.rules` synced via `scripts/sync-rules.cjs` (`30,903` B unchanged).
- **Default Hindi FAQs:** `src/lib/default-faqs-seed.ts` (25 items, `default-faq-001`..`default-faq-025`, `Draft`+`Enabled`).
- **Content Claims Scanner:** `src/lib/content-check.ts`.
- **Verification Readiness Masking:** `src/lib/readiness.ts`.
- **Category Real-Count Ranking:** `rankActiveCategoriesByGroupCount` in `src/lib/seo-builder.ts`.
- **Cache Policy & TTLs:** `src/lib/cache-policy.ts`.

## 4. Environment Variable Names (Code vs Docs — Names Only)
| Variable Name | Scope | Purpose | Documented In |
| :--- | :--- | :--- | :--- |
| `TURNSTILE_SITE_KEY` | Runtime (Plain text) | Server Turnstile readiness & widget site key | `.env.example`, `docs/OWNER_SETUP.md`, `TurnstileCheckPanel` |
| `VITE_TURNSTILE_SITE_KEY` | Build-time (Plain text) | Vite bundle fallback site key (**redeploy required**) | `.env.example`, `docs/OWNER_SETUP.md`, `TurnstileCheckPanel` |
| `TURNSTILE_SECRET_KEY` | Runtime (Secret) | Server `v0/siteverify` verification | `.env.example`, `docs/OWNER_SETUP.md`, `TurnstileCheckPanel` |
| `GOOGLE_SITE_VERIFICATION` | Runtime (Plain text) | Edge meta tag fallback when settings field empty | `docs/OWNER_SETUP.md` |
| `RESEND_*`, `MAILJET_*`, `MAIL_FROM` | Runtime (Secret/Plain) | Transactional email relay & webhooks | `.env.example`, `docs/OWNER_SETUP.md` |
| `CLOUDINARY_*` | Runtime (Secret/Plain) | Signed logo uploads | `.env.example`, `docs/OWNER_SETUP.md` |
| `FIREBASE_SERVICE_ACCOUNT_KEY`, `FIREBASE_WEB_API_KEY`, `WEBMASTER_UID`, `CRON_SECRET` | Runtime (Secret/Plain) | Server Admin auth, REST auth, webmaster auth, cleanup cron | `.env.example`, `docs/OWNER_SETUP.md` |

## 5. Status Enums & Notification Types
- **Email provider states:** `resend | mailjet | off` (`src/lib/default-site-settings.ts`); health states `healthy | provider_blocked`; log status includes `skipped_blocked` (`src/lib/types.ts`).
- **Submission modes:** `closed | signin | public` -> 4 availability states `closed | signin | public-ready | public-unconfigured` (`src/lib/submission-availability.ts`).
- **FAQ states:** `status: "draft" | "published"`, `enabled: boolean`. Public visibility strictly requires `enabled !== false && status !== "draft"`.
