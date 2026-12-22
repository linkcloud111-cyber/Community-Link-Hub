# LinkCloud Incident Response & Vulnerability Reporting Guide

> **Status:** Draft operational procedure. Unknown contact emails, legal entity names, and statutory breach-notification timelines are marked **`OWNER REVIEW REQUIRED`**. Do not claim fixed response SLAs publicly until the owner approves and staffs them.

---

## 1. Roles & Contacts

| Role | Responsibility | Contact / Channel |
| :--- | :--- | :--- |
| **Primary Webmaster / Site Owner** | Triage, containment, Cloudflare/Firebase console actions, public status notices | `OWNER REVIEW REQUIRED` |
| **Grievance / Legal Contact** | Copyright notices, counter-notices, regulatory inquiries | `OWNER REVIEW REQUIRED` (public form: `/complaint`) |
| **External Security / Bug Reports** | Receiving vulnerability disclosures safely | `OWNER REVIEW REQUIRED` (interim: `/contact` without posting exploit secrets publicly) |

---

## 2. Severity Levels

| Level | Examples | Initial Action |
| :--- | :--- | :--- |
| **SEV-1 (Critical)** | Exposed Firebase service account / API secret, unauthorized Webmaster access, active data breach or mass defacement | Immediate containment (revoke keys, enable Maintenance Mode, preserve logs) |
| **SEV-2 (High)** | Active spam/phishing wave, broken auth across all users, email provider hard-blocked on essential auth flows | Containment via Settings toggles (`maintenanceMode`, `submissionMode`, `complaintSystemEnabled`) + provider switch |
| **SEV-3 (Medium)** | Turnstile widget error `110200`, isolated broken route, single malicious listing, non-critical UI regression | Triage in Webmaster Console, pause offending listing or log defect |
| **SEV-4 (Low)** | Typo, minor layout issue, documentation drift | Queue for regular maintenance cycle |

---

## 3. Response Workflow (6 Stages)

### Stage 1: Detect & Preserve Evidence
- **Implemented Controls:**
  - `audit_logs` (append-only, immutable via Firestore rules)
  - `auth_event_logs` (append-only auth & sign-in activity)
  - `mail_state/provider_health` & `mail_state/turnstile_diagnostics`
  - Cloudflare Pages/Functions logs (verify retention window in Cloudflare dashboard)
- **Written Procedure:** Record timestamps (UTC + IST), affected routes, screenshot/export relevant log entries **without copying passwords, tokens, OTPs, or full PII into insecure channels**.

### Stage 2: Contain
- **Immediate Webmaster Console Controls (Implemented):**
  - Enable **Maintenance Mode** (`settings/site.maintenanceMode = true`) to block public writes while keeping Webmaster access.
  - Disable affected feature gates (`submissionMode`, `complaintSystemEnabled`, `contactFormEnabled`, `mobileOtpLoginEnabled`).
  - Pause/delete abusive listings or suspend abusive member accounts.
- **Credential Compromise Controls (External Console — Owner Action):**
  - **Firebase Service Account leaked:** Revoke key in GCP IAM immediately, issue new key, update Cloudflare Pages `FIREBASE_SERVICE_ACCOUNT_KEY` secret, **redeploy**.
  - **Turnstile Secret leaked:** Rotate secret in Cloudflare Turnstile dashboard, update `TURNSTILE_SECRET_KEY`, **redeploy**.
  - **Resend/Mailjet/Cloudinary secret leaked:** Rotate in provider dashboard, update Cloudflare Pages env vars, **redeploy**.
  - **Webmaster account compromised:** Revoke Firebase Auth sessions, reset password, rotate 2FA, inspect `audit_logs` & `webmaster/{uid}`.

### Stage 3: Investigate & Scope
- Determine what collections, users, or listings were touched.
- Check whether any personal data (name, email, Indian mobile number, complaint message, private evidence links) was accessed by an unauthorized party.
- Confirm whether `firestore.rules` or server endpoints need tightening.

### Stage 4: Remediate & Verify
- Patch root cause locally, run regression suites, security tests, `typecheck`, `lint`, `build`, and `node scripts/sync-rules.cjs --check`.
- Deploy fix only with owner approval.
- Verify live behavior using `docs/LIVE_TEST_SCRIPT.md`.

### Stage 5: Communicate (If Applicable)
- **Internal / Users:** Use the Webmaster **Announcements** banner or direct verified email when email delivery is healthy.
- **Regulatory / Data-Protection Breach Notification:** Exact legal applicability, supervisory authority, and notification deadlines: **`OWNER REVIEW REQUIRED`** (verify applicable Indian law — e.g. DPDP Act / CERT-In directions if applicable — with qualified legal counsel; do **not** invent a deadline here).

### Stage 6: Post-Incident Review
- Write a short factual summary: timeline, root cause, affected scope, fixes shipped, and follow-up action item added to `docs/RISK_REGISTER.md`.
- Keep legal holds (`legalHold: true`) on any records relevant to an ongoing dispute or investigation so Data Retention never deletes them.

---

## 4. Vulnerability Reporting Procedure (Draft Policy)

Until a dedicated security mailbox (`security@...`) is configured by the owner:
1. Reporters should submit **high-level details only** via `/contact` (Subject: `Security Report`) — **never** include live passwords, stolen user records, or destructive proof-of-concept payloads.
2. Owner acknowledges receipt manually (`OWNER REVIEW REQUIRED` on target acknowledgement window).
3. Reproduce privately in a local/test environment — never test exploit payloads against production user accounts.
4. Patch, verify, deploy, and notify the reporter when resolved.
5. **Safe-harbor wording & bug-bounty policy:** `OWNER REVIEW REQUIRED` (no paid bounty program exists under the ₹0 budget).
