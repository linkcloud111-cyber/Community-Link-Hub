# LinkCloud Backup & Recovery Guide (Firebase Spark Free Plan)

> **Important Spark Plan Reality Check:** The **Firebase Spark (free, ₹0) plan** does **NOT** include automated managed Firestore exports (`gcloud firestore export` requires a billed GCP bucket / Blaze plan), Point-in-Time Recovery (PITR), or scheduled daily snapshots. Do **not** assume Firebase is automatically backing up LinkCloud data.

---

## 1. What Lives Where (Recovery Inventory)

| System / Asset | Critical Data | Automated Backup Included? | Free-Tier Recovery Strategy |
| :--- | :--- | :--- | :--- |
| **Source Code & Config** | React app, CF Pages Functions, `firestore.rules`, `docs/`, `scripts/` | Only if pushed to a Git remote (note: `.git` is absent in this container snapshot) | Keep a private Git repository (e.g. GitHub) synced after every approved release + tag releases. |
| **Cloudflare Pages Env Vars** | Names & encrypted secrets (`FIREBASE_SERVICE_ACCOUNT_KEY`, Turnstile, Mail, Cloudinary) | **No** | Store encrypted copies offline in a password manager (never commit secrets to Git). |
| **Firestore Database** | `groups`, `users`, `categories`, `platforms`, `contentTypes`, `languages`, `states`, `districts`, `cities`, `settings`, `cms_pages`, `faqs`, `help_articles`, `complaints`, `contacts`, `reports`, `audit_logs` | **No (Spark plan)** | Manual periodic JSON export via local admin script/Node tool using your service account (offline only) **plus** Webmaster Console CSV/JSON exports where available. |
| **Default FAQs & Help Articles** | Seed templates (`default-faq-001`..`025`, `default-help-*`) | Yes (recreatable from code) | Use **Restore Missing Defaults** in Settings > FAQs or Settings > Help Center (`L2`). Recreates missing items as **Draft + Enabled**; never overwrites custom/edited items. |
| **Firebase Auth Users** | User accounts, verified emails, phone numbers, UIDs | **No (Spark plan)** | Export user metadata periodically with Firebase CLI (`firebase auth:export users.json --format=json`) into **encrypted offline storage** (treat as sensitive PII). |
| **Cloudinary Media** | Group logos & user avatars | **No automated backup on Free tier** | Store critical brand logo/favicon originals locally in your asset folder; re-upload if needed. |
| **Firestore Rules** | `artifacts/linkcloud/firestore.rules` (synced to root `firestore.rules`) | In source code | Versioned in source control; verify parity with `node scripts/sync-rules.cjs --check`. |

---

## 2. Recommended Manual Backup Schedule (`OWNER REVIEW REQUIRED`)

| Frequency | Action | Storage Rule |
| :--- | :--- | :--- |
| **Before any schema/rules deploy** | Export `firestore.rules`, copy current live settings/CMS pages, run `firebase auth:export` | Encrypted offline drive / password manager |
| **Monthly (minimum recommended)** | Run local read-only Firestore JSON backup for critical collections (`settings`, `cms_pages`, `faqs`, `help_articles`, `groups`, `categories`, `platforms`, `locations`, `users`) | Encrypted offline storage; delete stale unencrypted copies immediately |
| **Before any Data Retention apply** | **Always** run **Dry Run** first (`dryRun: true`) and inspect counts per collection before confirming deletion (`dryRun: false`) | Record summary counts |
| **Quarterly** | Verify one backup file opens cleanly and is readable JSON (restore drill into a **local/non-production** emulator or test project only) | Never test restore directly over production |

---

## 3. Recovery Procedures

### A. Missing Default FAQs or Help Articles
- Sign in as Webmaster → **Settings > FAQs** or **Settings > Help Center** → click **Restore Missing Defaults** → confirm dialog.
- Missing default documents are recreated as **Draft + Enabled** without overwriting existing edits or custom entries.

### B. Accidental `settings/site` Misconfiguration
- Use the **Restore Default** controls inside Webmaster Settings (Tier-3 protected keys such as `google-site-verification` are preserved) or restore the last exported `settings/site.json` snapshot.

### C. Accidental Bad `firestore.rules` Deploy
- Re-deploy the previous verified copy of `artifacts/linkcloud/firestore.rules` after running `node scripts/sync-rules.cjs --check` and the local security test suite (`test-l4-rules-roles.cjs`, `test-firestore-security-behavior.cjs`, `test-rules-isolation-f8.cjs`).

### D. Accidental Bad Cloudflare Pages Deploy
- Use Cloudflare Pages **Deployments → Rollback to previous deployment** (instant, ₹0, available in Cloudflare Pages dashboard).

### E. Full Database Loss (Disaster Recovery)
1. Enable **Maintenance Mode** (or pause DNS/Pages traffic if unreachable).
2. Confirm Firebase Auth integrity via `firebase auth:export`.
3. Restore critical JSON exports in dependency order: `settings` → taxonomies & locations → `cms_pages` / `faqs` / `help_articles` → `users` → `groups` / `groupOwnership`.
4. Verify live routes with `docs/LIVE_TEST_SCRIPT.md` before disabling Maintenance Mode.

---

## 4. Known Backup Limitations & Paid Upgrade Trigger
- **Current RPO (Recovery Point Objective):** Equals time since the owner's last manual export (there is **no** continuous backup on Spark).
- **Current RTO (Recovery Time Objective):** Best-effort manual restoration (`OWNER REVIEW REQUIRED` if business guarantees are later needed).
- If LinkCloud ever upgrades past Spark (₹0), automated GCS scheduled exports / PITR become an optional paid upgrade requiring explicit owner billing approval.
