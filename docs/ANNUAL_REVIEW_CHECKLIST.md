# LinkCloud Annual & Periodic Review Checklist

> **Purpose:** Keep security controls, free-tier budgets, legal drafts, and operational contacts accurate over time. Record the date and reviewer name when completing each cycle.

---

## Quarterly Checks (Every 3 Months)

- [ ] **Manual Backup Drill:** Export critical Firestore collections + `firebase auth:export` to encrypted offline storage and confirm one file parses cleanly as valid JSON (`docs/BACKUP_AND_RECOVERY.md`).
- [ ] **Free-Tier Usage Review:** Check usage tabs in Firebase (Spark reads/writes/deletes/SMS), Cloudflare (Pages Functions invocations/Workers), Cloudinary (25 credits/month), and active email provider (Resend/Mailjet).
- [ ] **Turnstile Health:** Confirm `TurnstileCheckPanel` shows healthy widget + secret status with zero recurring `110200`/`400020`/`110100` errors.
- [ ] **Email Provider Health:** Confirm `mail_state/provider_health` is clear (no active `provider_blocked` banner) and test delivery succeeds.
- [ ] **Complaint & Grievance Backlog:** Review open `received` / `under_review` / `more_info_required` items in Webmaster Console → Inbox & Grievance Console; verify legal holds are set on any disputed records.
- [ ] **Retention Dry Run:** Run **Data Retention Dry Run** in Settings > System; inspect counts before deciding whether to apply (max `500`/run). Keep `contacts`, `complaints`, and `reports` OFF unless legal counsel approves otherwise.
- [ ] **Broken / Abuse Listings Spot-Check:** Review user-submitted `/report` queue and paused listings.

---

## Annual Checks (Every 12 Months)

- [ ] **Legal Pages Review (`docs/LEGAL_REVIEW_CHECKLIST.md`):**
  - [ ] Legal entity name & operator details still accurate (not placeholder / `OWNER REVIEW REQUIRED`).
  - [ ] Official contact / grievance email active, monitored, and no legacy `linkcloud.in` references remain.
  - [ ] Governing jurisdiction, age rules, takedown/counter-notice text, and breach timelines reviewed by qualified counsel.
  - [ ] Bilingual EN/HI text matches on `/privacy`, `/terms`, `/dmca`, and `/disclaimer`.
  - [ ] `effectiveDate` reflects last material approved change (never fabricated).
- [ ] **Roles & Access Audit (`docs/ROLES_MATRIX.md`):**
  - [ ] Verify `webmaster/{uid}` and `VITE_WEBMASTER_UID` match intended owner only.
  - [ ] Confirm no stale admin/test accounts remain active.
  - [ ] Confirm `firestore.rules` local & deployed copies match (`node scripts/sync-rules.cjs --check`).
- [ ] **Secrets & Key Rotation:**
  - [ ] Review rotation status for `FIREBASE_SERVICE_ACCOUNT_KEY`, `TURNSTILE_SECRET_KEY`, email API keys, and Cloudinary secrets.
  - [ ] Confirm zero secrets exist in `.env.example`, client code, or repository history.
- [ ] **Dependency & Security Review:**
  - [ ] Audit `package.json` for vulnerable or unused dependencies (including any `xlsx` owner decision).
  - [ ] Run full local regression suite (`scripts/test-*.cjs`), `typecheck`, `lint`, and production build.
- [ ] **Risk Register & Incident Guide:**
  - [ ] Re-score open items in `docs/RISK_REGISTER.md`.
  - [ ] Update contacts and escalation paths in `docs/INCIDENT_RESPONSE.md`.
- [ ] **Content & Help Center Accuracy:**
  - [ ] Spot-check published FAQs and Help Center articles against actual live features; never document removed or unavailable features.
  - [ ] Verify any **Restore Missing Defaults** changes are reviewed as Draft before publishing.

---

## Sign-Off Record

| Review Cycle | Date | Reviewer | Key Findings / Open Items |
| :--- | :--- | :--- | :--- |
| Initial Baseline | `OWNER REVIEW REQUIRED` | `OWNER REVIEW REQUIRED` | Resolve Turnstile `110200`, Mailjet `4390104`, deploy hardened `firestore.rules`, legal review of 4 drafts, confirm entity/contact email |
