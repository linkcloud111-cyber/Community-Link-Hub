# LinkCloud Outbound Email Matrix (`docs/EMAIL_MATRIX.md`)

**Canonical Host:** `https://community-link-hub.pages.dev`  
**Firebase Auth Action URL:** `https://community-link-hub.pages.dev/acctmgmt`

---

## 1. Provider Architecture & Zero Automatic Fallback (`D2`)

- **Firebase Native Auth Emails (Keep Untouched):**
  - Sign-up email verification (`sendEmailVerification`) and forgotten password reset (`sendPasswordResetEmail`) continue using Firebase Authentication's built-in mailer (`custom SMTP OFF`).
- **Unified Application Mailer (`src/lib/mail-core.ts`):**
  - Controlled by `settings/site.emailProvider`: `"resend"` (default) | `"mailjet"` | `"off"`.
  - **Strict single-provider routing:** Each send calls ONLY the active provider. Never falls back automatically from Resend to Mailjet or vice versa on failure. Failed sends are enqueued in `email_queue/{id}` for >= 15 minute scheduled retry (`EMAIL_MAX_ATTEMPTS = 3`).
  - Provider switches via Webmaster Settings require explicit confirmation and write an immutable `EMAIL_PROVIDER_SWITCHED` audit entry.
  - Webhooks update `mail_logs/{id}` delivery lifecycle via the canonical endpoints `/api/webhooks/resend` and `/api/webhooks/mailjet` (backed by one shared module `src/lib/mail-webhook-core.ts`), with `/api/email/webhook` retained only as a documented backward-compatible alias.

---

## 2. Mail Event Matrix

| Event / Key | Preference Rule | Provider Path | Template Source | Trigger |
| :--- | :--- | :--- | :--- | :--- |
| Sign-up Verify Email / Password Reset | Forced (Auth) | Firebase Native Mailer | Firebase Auth Action URL (`/acctmgmt`) | Firebase Auth SDK |
| `reg` | Optional (Welcome) | `mail-core.ts` | `emailTemplates/reg` -> default | Account / Verification welcome |
| `email` (`email_change_verification` & dual confirm) | Forced (Security) | `mail-core.ts` | `emailTemplates/email` + verification template | Email change request & completion |
| `mobile` | Forced (Security) | `mail-core.ts` | `emailTemplates/mobile` | Verified `+91` phone change |
| `reset` | Forced (Security) | `mail-core.ts` | `emailTemplates/reset` | Password reset completion |
| `username` | Forced (Recovery) | `mail-core.ts` | `emailTemplates/username` | `/api/auth/recover-username` |
| `pwupd` | Forced (Security) | `mail-core.ts` | `emailTemplates/pwupd` | Password updated |
| `del` (`account_deleted` / `deletion_approved`) | Forced (Account) | `mail-core.ts` | `emailTemplates/del` | Deletion completed |
| `delrej` (`deletion_rejected`) | Forced (Account) | `mail-core.ts` | `emailTemplates/delrej` | Webmaster rejects deletion request |
| `susp` (`suspension`) | Forced (Moderation) | `mail-core.ts` | `emailTemplates/susp` | Webmaster suspends account |
| `ban` | Forced (Moderation) | `mail-core.ts` | `emailTemplates/ban` | Webmaster bans account |
| `react` (`reactivation`) | Forced (Account) | `mail-core.ts` | `emailTemplates/react` | Webmaster / auto-expiry reactivation |
| `group_submitted` | Optional (`emailAlerts`) | `mail-core.ts` | `buildTransactionalEmail` | Visitor/member submits group |
| `group_approved` | Optional (`emailAlerts` + `groupApprovalAlerts`) | `mail-core.ts` | `buildTransactionalEmail` | Group approved |
| `group_rejected` / `group_changes_requested` / `group_deleted` | Forced / Optional per event | `mail-core.ts` | `buildTransactionalEmail` | Webmaster moderation |
| `turnstile_unavailable_alert` | Forced (Webmaster Ops, 24h cooldown) | `mail-core.ts` | `buildTurnstileUnavailableAlertEmail` | Visitor submit mode active while Turnstile unconfigured |
| Quota 70% / 85% / 90% / 100% Alerts | Forced (Webmaster Ops) | `mail-core.ts` | `emitQuotaThresholdAlert` | `email_quotas/*` threshold crossed |

---

## 3. Inbound Delivery Webhooks, Idempotency & Suppressions (`W1–W4`)

### 3.1 Endpoints & Routing
- **Canonical Resend URL:** `https://community-link-hub.pages.dev/api/webhooks/resend` (`functions/api/webhooks/resend.ts`)
- **Canonical Mailjet URL:** `https://community-link-hub.pages.dev/api/webhooks/mailjet` (`functions/api/webhooks/mailjet.ts`)
- **Legacy Alias URL:** `https://community-link-hub.pages.dev/api/email/webhook` (`functions/api/email/webhook.ts`) — detects the provider from headers/auth (or `?provider=`) and delegates to the same `src/lib/mail-webhook-core.ts` core. Configure provider dashboards with the canonical URLs above.
- **`_routes.json`:** Already uses `"include": ["/*"]` with only `/assets/*`, `/favicon.svg`, `/og-default.png`, and `/health*` excluded, so all webhook and admin API routes invoke Cloudflare Pages Functions automatically (and `functions/_middleware.ts` bypasses all `/api/*` paths). Adding `/api/webhooks/*` alongside `/*` is intentionally avoided because Cloudflare Pages rejects redundant overlapping `include` rules.
- **HTTP Contract:** `POST` only (all other methods, including `OPTIONS`, return `405` with `Allow: POST`); max body `256 KB` (`413`); invalid JSON or schema (`400`); every authentication failure returns `401 {"error":"Unauthorized"}` with zero detail; `200` for processed, duplicate, orphan, or ignored events; `503` only on transient storage errors. **Zero CORS headers** are emitted on any webhook response.

### 3.2 Authentication & Event Mapping
- **Resend (`RESEND_WEBHOOK_SECRET`):** Manual Svix verification using Web Crypto HMAC-SHA256 over `${svix-id}.${svix-timestamp}.${rawBody}` (verified on exact raw bytes before JSON parsing; base64-decoded secret after stripping `whsec_`; 5-minute replay tolerance past/future; constant-time match against any space-separated `v1,<base64>` signature).
  - `email.sent` -> `accepted`
  - `email.delivered` -> `delivered`
  - `email.delivery_delayed` -> keeps `accepted` (advances `queued -> accepted`), sets `delayed: true`
  - `email.bounced` -> `bounced` (`hardBounce: true` unless `bounce.type` is `transient`/`soft` or `hard_bounce === false`)
  - `email.complained` -> preserves status, sets `complained: true` + `complaint` suppression
  - `email.failed` -> `failed`
  - Any other event type -> `200`, recorded in `mail_events` with `ignored: true`
- **Mailjet (`MAILJET_WEBHOOK_SECRET`):** Accepts either a JSON array or a single JSON object. Authenticated in constant time via either:
  1. `Authorization: Basic` with username `mailjet` and password = `MAILJET_WEBHOOK_SECRET`, **or**
  2. Query parameter `?token=<MAILJET_WEBHOOK_SECRET>`.
  - Use whichever format the Mailjet dashboard event URL field accepts (cannot be verified offline). **Never log query tokens, credentials, or full webhook URLs.**
  - `sent` -> `delivered` (explicitly labeled **`"accepted by recipient server"`**)
  - `bounce` -> `bounced` (preserves `hard_bounce` flag)
  - `blocked` -> `blocked`
  - `spam` -> preserves status, sets `complained: true` + `complaint` suppression
  - `unsub` -> preserves status, sets `unsubscribed: true` + `unsubscribe` suppression
  - `open` & `click` -> increment `eventCounts` counters only; never alter status, reason, or flags (**keep open and click tracking OFF for security emails**)
  - Any other event type -> `200`, recorded with `ignored: true`

### 3.3 Matching, Idempotency & Status Precedence
- **Matching:** `sendMail` stores `providerMessageId`, sends Resend tag `[{ name: "log_id", value: mailLogId }]`, and sends Mailjet `CustomID = mailLogId`. Webhooks match by tag/`CustomID`, `providerMessageId`, or legacy `resendId`. Unmatched events return `200` and are saved in `mail_events` with `orphan: true`.
- **Idempotency:** Deterministic key `sha256(provider | type | providerMessageId | provider timestamp | recipient)` created atomically via Firestore REST `currentDocument: { exists: false }` (Node Admin: `doc().create()`). Duplicates return `200 { "duplicate": true, ... }` without modifying `mail_logs`. Transient mutation errors roll back the marker and return `503` so provider retries succeed.
- **Status Precedence (never downgrade):** `queued < accepted < delivered`; `bounced`, `blocked`, and `failed` are terminal (never transition out, and late `delivered` never stamps `deliveredAt`). `mail_logs` records `status`, `statusLabel`, `deliveredAt`, `bouncedAt`, sanitized `reason` (recipient emails and secret/token key-value pairs stripped), `lastEventAt`, and `eventCounts`.

### 3.4 Suppressions & Server-Only Collections
- `mail_events` and `mail_suppressions` are **server-only** (covered by the default-deny `match /{document=**} { allow read, write: if false; }` rule in `firestore.rules`; zero raw email addresses are stored — only SHA-256 hashes and masked forms).
- **Send-time enforcement (`sendMail`):**
  - `hard_bounce` (`scope: "all"`): skips **all** transactional emails (including forced security templates) and logs `skipped_suppressed` (clearing `email_queue` on retry). Never downgrades to `complaint`/`unsubscribe`.
  - `complaint` / `unsubscribe` (`scope: "optional"`): skips **optional** templates only (`skipped_suppressed`); forced security emails still send.
- **Webmaster Management APIs:** `GET /api/admin/mail/status` (per-provider webhook secret booleans, last event, 24h counts), `GET /api/admin/readiness` (`resendWebhookSecretConfigured` & `mailjetWebhookSecretConfigured` booleans), `GET /api/admin/mail/events?mailLogId=...` (timeline), `GET/DELETE /api/admin/mail/suppressions` (removals write `MAIL_SUPPRESSION_REMOVED` to `audit_logs`).
