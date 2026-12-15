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
  - Webhooks update `mail_logs/{id}` delivery lifecycle (`sent -> delivered / bounced / blocked / spam / deferred`) via `/api/email/webhook`.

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
