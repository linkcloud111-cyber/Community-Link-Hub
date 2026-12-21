# LinkCloud Go-Live Runbook (G8)

Ordered, owner-executed cutover procedure with exact expected results and rollback/recovery steps.  
**Canonical production origin:** `https://community-link-hub.pages.dev`  
**Firebase Auth Action URL:** `https://community-link-hub.pages.dev/acctmgmt`  
**Firebase project ID:** `linkcloud-5bb2f`

> Never commit or paste secret values into git, Firestore, chat, or client `VITE_*` variables.

---

## Phase 1 — Pre-Flight & Rules Parity (Local Workstation)

- [ ] **1.1 Verify `firestore.rules` parity:**
  ```bash
  node scripts/sync-rules.cjs --check
  ```
  - *Expected:* Exit code `0` confirming `/firestore.rules` and `/artifacts/linkcloud/firestore.rules` are byte-identical.
  - *If it fails:* Run `node scripts/sync-rules.cjs`, inspect the diff, and confirm only intended additive changes exist.
- [ ] **1.2 Confirm clean build & typecheck with real `VITE_FIREBASE_*` (CI/CF Pages enforces this automatically):**
  ```bash
  npm run typecheck
  npm --workspace=@workspace/linkcloud run typecheck
  ```
  - *Expected:* Both exit `0` with zero errors.
- [ ] **1.3 Record current production snapshot / rollback point:**
  - Note the current active Cloudflare Pages Production deployment ID so you can click **Rollback to this deployment** if anything fails.
  - Export or note current `settings/site` values in Firebase Console before applying changes.

---

## Phase 2 — Environment Variables & Secrets (Cloudflare Pages)

Open **Cloudflare Dashboard -> Workers & Pages -> `community-link-hub` -> Settings -> Environment variables** and verify all required keys in **both Preview and Production**:

- [ ] **2.1 Client Firebase keys (required at build time — builds fail if missing when `CF_PAGES=1`):**
  `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`.
- [ ] **2.2 Core & server Firebase keys:**
  `FIREBASE_SERVICE_ACCOUNT_KEY` *(Secret)*, `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `WEBMASTER_UID`, `BOOTSTRAP_ACCOUNT_UID`, `APP_URL=https://community-link-hub.pages.dev`, `SITE_URL=https://community-link-hub.pages.dev`, `VITE_APP_URL=https://community-link-hub.pages.dev`.
- [ ] **2.3 Cron & dev-link guard:**
  - `CRON_SECRET` *(Secret — reuse your existing 64-char secret shared with the Cleanup Scheduler Worker; no separate `CLEANUP_CRON_SECRET` is needed)*.
  - `ALLOW_DEV_VERIFICATION_LINK=false` *(or omit completely)*.
- [ ] **2.4 Cloudinary (server-only signing, ₹0 free tier):**
  `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` *(Secret)*.
- [ ] **2.5 Cloudflare Turnstile:**
  `TURNSTILE_SITE_KEY`, `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` *(Secret)*.
- [ ] **2.6 Transactional email (configure only the single provider you plan to activate — `resend` or `mailjet`; variable names only):**
  - Resend: `RESEND_API_KEY` *(Secret)*, `RESEND_FROM_EMAIL`, `RESEND_WEBHOOK_SECRET` *(Secret — Svix Signing Secret starting with `whsec_`)*.
  - Mailjet: `MAILJET_API_KEY` *(Secret)*, `MAILJET_API_SECRET` *(Secret)*, `MAILJET_FROM_EMAIL`, `MAILJET_FROM_NAME` *(optional)*, `MAILJET_WEBHOOK_SECRET` *(Secret — random high-entropy shared secret)*.
  - Optional: `MAIL_FROM`.
  - *If missing later:* `Settings & SEO -> Email & Quotas` displays `Env missing` badges; set `emailProvider` to `off` to pause sends cleanly without failing user actions.

---

## Phase 3 — Firebase Console & `firestore.rules` Deploy (Separate Step)

- [ ] **3.1 Confirm Spark (₹0) plan:** Firebase Console -> Usage & billing -> confirm **Spark** plan with no unexpected paid services.
- [ ] **3.2 Authorized domains:** **Authentication -> Settings -> Authorized domains** includes `community-link-hub.pages.dev` (plus your Preview subdomain if testing OAuth on Preview).
- [ ] **3.3 Auth email templates (custom SMTP stays OFF):**
  - Action URL: `https://community-link-hub.pages.dev/acctmgmt`.
  - **Email address verification:** remove any fixed minute/hour lifetime for the link itself; state that the link is **`valid for a limited time and works once`**, and include **`Please verify within 4 hours. Unverified accounts are removed automatically after 4 hours.`**
  - **Password reset:** state that the link is **`valid for a limited time and works once`**.
- [ ] **3.4 Deploy `firestore.rules` (separate owner step):**
  - *Note (W0–W6, P0–P9):* `firestore.rules` was **not modified** during the webhook or Fixpack phases (`30,903` bytes unchanged). `mail_events` and `mail_suppressions` are already denied to all client SDKs by the default-deny `match /{document=**} { allow read, write: if false; }` rule, and `isGroupOwner(groupId)` already checks `groupOwnership/{groupId}`. If this exact revision is already live, no re-deploy is required; otherwise run:
  ```bash
  firebase deploy --only firestore:rules --project linkcloud-5bb2f
  ```
  - *Expected:* `Deploy complete!` with zero errors.
  - *If a client action returns unexpected `permission-denied`:* Inspect the exact collection in `firestore.rules` and temporarily revert to the prior rule revision in Firebase Console -> Firestore -> Rules -> Version history.

---

## Phase 4 — Deploy to Preview & Smoke-Test

- [ ] **4.1 Trigger a Cloudflare Pages Preview deployment.**
  - *Expected:* Build succeeds with no `[Firebase] Missing required build environment variables` error.
  - *If build fails:* Confirm `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, and `VITE_FIREBASE_PROJECT_ID` are set for the **Preview** environment and retry.
- [ ] **4.2 Verify technical SEO & edge endpoints on Preview:**
  - `GET /robots.txt` -> HTTP `200`, `text/plain`, lists `Sitemap: https://community-link-hub.pages.dev/sitemap.xml` and disallows `/submit`, `/dashboard`, `/webmaster`, `/acctmgmt`.
  - `GET /sitemap.xml` -> HTTP `200`, `application/xml`, canonical URLs only (no `linkcloud.in`, no `?category=` query URLs).
  - `GET /nonexistent-test-url-404` -> HTTP `404`.
  - `GET /acctmgmt` -> response includes `Referrer-Policy: no-referrer` and `noindex`.
  - `GET /submit`, `/dashboard/submit`, `/dashboard/edit/test` -> `noindex`.
- [ ] **4.3 Verify readiness & Webmaster Console (signed in as Webmaster):**
  - Open **Webmaster Console -> Settings & SEO -> Cloudinary** and **Email & Quotas** -> confirm readiness badges show `Ready` (no secrets rendered), **Delivery Webhooks** shows `Secret configured` for your active provider, and the Cloudinary usage meter loads.
  - Verify `GET /api/admin/readiness` returns expected `true` flags (including `email.resendWebhookSecretConfigured` and `email.mailjetWebhookSecretConfigured`) and notes Firebase Phone Auth SMS quota (**verify in the Firebase Console Usage tab**).
- [ ] **4.4 Verify core user flows on Preview:**
  - Sign in with `@username` (or legacy `accountUid`), Gmail, and `+91` mobile (watch the Spark 10 SMS/day quota).
  - Test **Forgot Password**, **Forgot Username**, and expired `/acctmgmt` inline **"Send a new link"** form (60-second cooldown).
  - Edit display name in **Dashboard -> Profile** -> confirm Firebase Auth `displayName` updates and `audit_logs` records `USER_DISPLAY_NAME_UPDATED`.
  - Test `/submit` in `closed`, `signin`, and `public` (with live Turnstile) modes -> confirm visitor submissions stay `pending` in Webmaster queue.
  - Test signed avatar upload -> replace -> delete; confirm Cloudinary dashboard reflects the asset.
  - Send **1** Webmaster test email (limit `3/day`) -> confirm entry appears in `mail_logs` and webhook updates status after configuring §5.

---

## Phase 5 — Third-Party Console Finalization

- [ ] **5.1 Cloudinary:** Confirm **Free** plan (25 monthly credits), thresholds at `70%` / `85%` / `90%` (`uploadsPaused`), and **disable/remove any legacy unsigned upload preset** once signed uploads pass in Preview.
- [ ] **5.2 Email provider webhooks (canonical URLs; `_routes.json` already routes `/*`):**
  - *Do not change Firebase Authentication's native verification or password-reset delivery.*
  - *Legacy alias:* `https://community-link-hub.pages.dev/api/email/webhook` stays active only for backward compatibility; always configure dashboards with the canonical URLs below.
  - **Resend steps:**
    1. Open **Resend Dashboard -> Webhooks -> Add endpoint**.
    2. Set **Endpoint URL** to `https://community-link-hub.pages.dev/api/webhooks/resend`.
    3. Subscribe to all 6 events: `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed`.
    4. Copy the generated **Signing Secret** (`whsec_...`) and save it as `RESEND_WEBHOOK_SECRET` *(Secret)* in Cloudflare Pages (Preview + Production), then redeploy so Functions pick up the new variable.
  - **Mailjet steps:**
    1. Generate a strong random secret and save it as `MAILJET_WEBHOOK_SECRET` *(Secret)* in Cloudflare Pages (Preview + Production), then redeploy.
    2. Open **Mailjet Dashboard -> Account Settings -> Event notifications (webhooks)**.
    3. Set the endpoint URL to `https://community-link-hub.pages.dev/api/webhooks/mailjet` using whichever auth option Mailjet's dashboard URL field supports *(cannot be verified offline)*:
       - **Option A (`Authorization: Basic`):** `https://mailjet:<MAILJET_WEBHOOK_SECRET>@community-link-hub.pages.dev/api/webhooks/mailjet` (username must be `mailjet`, password = `MAILJET_WEBHOOK_SECRET`), **or**
       - **Option B (query token):** `https://community-link-hub.pages.dev/api/webhooks/mailjet?token=<MAILJET_WEBHOOK_SECRET>`.
       - *Security note:* Never paste, screenshot, or log the token or full URL containing the secret.
    4. Subscribe to `sent`, `bounce`, `blocked`, `spam`, and `unsub`. *(Optional `open` and `click` events increment counters only; **keep open and click tracking OFF for security emails**.)* Note that Mailjet `sent` is displayed as `delivered` (`"accepted by recipient server"`).
  - **Owner verification (in Webmaster Console — no CLI needed):**
    1. Open **Settings & SEO -> System & Features -> System Readiness** and confirm **Webhook Secrets** shows the active provider secret is set.
    2. Open **Settings & SEO -> Email & Quotas -> Delivery Webhooks** and confirm **Secret configured** is green for the active provider.
    3. Send **1** Webmaster test email (limit `3/day`).
    4. Return to **Delivery Webhooks**, click **Refresh**, and confirm **Last event** (timestamp + event type) and the **Last 24 Hours** counters increment.
    5. Open **Notifications -> Transactional Mail Log**, locate the test email, and click **Timeline** to verify the chronological event list (and confirm the `"accepted by recipient server"` label if using Mailjet).
    6. Trigger or inspect any suppressed address under **Settings & SEO -> Email & Quotas -> Email Suppression List**; removing an entry immediately re-enables sends and appends `MAIL_SUPPRESSION_REMOVED` to **Audit Logs**.
- [ ] **5.3 Cleanup Scheduler Worker (`*/15 * * * *`):**
  Confirm `artifacts/linkcloud/workers/cleanup-scheduler/wrangler.toml` is deployed and invokes `/api/admin/cleanup-unverified` using your existing `CRON_SECRET`.

---

## Phase 6 — Launch-Critical Crawlability Check & Production Promotion

- [ ] **6.1 Confirm BOTH maintenance switches are OFF before promoting:**
  - **Settings & SEO -> System & Features -> Maintenance Mode:** `OFF` (`false`). *(When `ON`, public pages return HTTP `503` + `Retry-After: 3600` and `/sitemap.xml` is suppressed.)*
  - **Broadcasts -> Announcements:** no active `"Website Under Maintenance"` banner (`SEO-06`).
  - **Settings & SEO -> SEO & Meta -> Allow Search Indexing:** `ON` (`true`).
  - **Settings & SEO -> Email & Quotas:** select active provider (`resend` / `mailjet`, or `off` if intentionally paused) and click **Save Global Settings**.
  - **Settings & SEO -> System & Features -> Submission Mode:** set desired launch mode (`signin`, `public`, or `closed`).
- [ ] **6.2 Promote Preview to Production** (or merge to production branch) and purge Cloudflare edge cache if needed.
- [ ] **6.3 Backfill `@username` (if existing users lack one):**
  Open **Webmaster Console -> Users -> Username Backfill** -> click **Dry Run** -> verify counts -> click **Apply**. *(Rollback instructions in `docs/DATA_CHANGES.md` §4.1.)*
- [ ] **6.3b Migrate legacy group ownership fields (Dry Run -> Apply):**
  Open **Webmaster Console -> Groups -> Ownership Migration** -> click **Dry Run** -> inspect the counts of `groups/{id}` documents still carrying legacy ownership fields -> enter the confirmation phrase and click **Apply**. *(Backfills `groupOwnership/{id}` before stripping legacy fields and records `GROUP_OWNERSHIP_MIGRATION_APPLIED` in `audit_logs`; details in `docs/DATA_CHANGES.md` §4.5.)*
- [ ] **6.3c Recount maintained counters (Dry Run -> Apply):**
  Open **Webmaster Console -> Overview -> Recount Counters** -> click **Dry Run** -> inspect proposed deltas for taxonomy, location, user, and overview counters -> enter the confirmation phrase (`APPLY COUNTER RECOUNT`) and click **Apply**. *(Details in `docs/DATA_CHANGES.md` §4.6.)*
- [ ] **6.4 Re-verify live production URLs:** `/`, `/groups`, `/robots.txt`, `/sitemap.xml`, `/submit`, `/acctmgmt`, `/nonexistent-test-url-404`.
- [ ] **6.4b Post-deploy PageSpeed Insights check:** Run `https://pagespeed.web.dev/` against `https://community-link-hub.pages.dev` (mobile and desktop) and record the actual live numbers; real performance scores and Core Web Vitals are not measured offline.
- [ ] **6.5 Google Search Console:** Follow `docs/SEARCH_CONSOLE_CHECKLIST.md` to submit `https://community-link-hub.pages.dev/sitemap.xml` and inspect key URLs.
- [ ] **6.6 Run live-boundary test suites from your workstation (against test credentials):**
  ```bash
  node scripts/test-3-identity-authorization.cjs
  node scripts/test-firestore-security-behavior.cjs
  node scripts/test-webmaster-panel-behavior.cjs
  # Optional against local dev server on port 3000:
  node scripts/test-phase1-remediation.cjs
  node scripts/test-telemetry-behavior.cjs
  ```
- [ ] **6.7 Monitor Firebase Console Usage tab** for the first 48 hours to confirm daily reads/writes and Phone Auth SMS stay comfortably inside Spark allowances.

---

## Emergency Rollback

1. **Application regression:** Cloudflare Pages -> `community-link-hub` -> Deployments -> select previous Production deployment -> **Rollback to this deployment**.
2. **Rules regression:** Firebase Console -> Firestore -> Rules -> Version history -> restore previous release.
3. **Email/upload incident:** Set `emailProvider` to `off` (in **Settings & SEO -> Email & Quotas**) and/or `uploadsPaused` to `ON` (in **Settings & SEO -> Cloudinary**) — no redeploy required.
4. **Submission spam incident:** Switch `submissionMode` to `signin` or `closed` (in **Settings & SEO -> System & Features**) and/or add domains to `blockedSubmissionEmails`.

---

## Fixpack 2 (`Q0–Q9`) Post-Deploy Owner Steps
1. **Optional composite indexes:** Run `firebase deploy --only firestore:indexes --project linkcloud-5bb2f` (`docs/FIRESTORE_INDEXES.md`).
2. **Submission readiness:** If `submissionMode` is `public`, confirm `TURNSTILE_SITE_KEY`, `VITE_TURNSTILE_SITE_KEY`, and `TURNSTILE_SECRET_KEY` are set so the red readiness banner clears in **Settings & SEO -> System & Features**.
3. **Notification deduplication (dry-run -> apply):** Call `POST /api/admin/notifications/dedup` with `{ dryRun: true }`, verify counts, then `{ dryRun: false, confirmationPhrase: "APPLY NOTIFICATION DEDUP" }`.
4. **Data retention hygiene:** Open **Webmaster Console -> Settings & SEO -> Audit Log / System -> Data Retention & Storage Hygiene**, click **Dry-Run Preview**, review counts, and click **Apply Cleanup** (`500` deletes/run cap, `legalHold` skipped).
5. **Retire legacy `submittedBy` query:** After **Groups -> Ownership Migration** reports `0` legacy documents remaining, flip `LEGACY_SUBMITTED_BY_FALLBACK_ENABLED` to `false` in `artifacts/linkcloud/src/lib/firestore.ts`.


---

## Bulk Group Import (`B0–B9`) Post-Deploy Owner Steps
1. Open **Webmaster Console -> Groups -> Import History** and confirm **Enable Bulk Import** is ON and **Daily Write Budget** (`8,000` default) fits your remaining Firebase Spark `20,000` writes/day allowance.
2. Run a tiny live smoke test using **Groups -> Bulk Import** (1–2 test rows as `pending`), verify they appear under **Imported** with no fabricated owner/email, verify **Export Selected** omits submitter PII, and roll back the test batch via **Import History -> Rollback Preview -> `ROLLBACK IMPORT BATCH`**.
3. If an emergency halt is ever needed without editing Firestore, set `BULK_IMPORT_DISABLED=true` in Cloudflare Pages environment variables (causes `/api/admin/groups/import` to return `503 BULK_IMPORT_DISABLED`).
4. Note: `.xlsx`/`.xlsm` uploads are intentionally rejected with `".xlsx pending owner dependency approval"` until an Excel parsing dependency is approved; use UTF-8 `.csv` or Excel/Sheets copy-paste.

---

## Technical SEO, Performance & Security Headers (`Z0–Z9`) Post-Deploy Owner Steps
Execute in order after deploying to Production (`https://community-link-hub.pages.dev`):
1. **Deploy** the rebuilt bundle and Cloudflare Pages Functions (verify `node scripts/sync-headers.cjs --check` and `node scripts/sync-rules.cjs --check` beforehand).
2. **View-source meta tag check:** Confirm `<meta name="google-site-verification" ...>` appears in raw HTML if `settings.googleSiteVerification` or `GOOGLE_SITE_VERIFICATION` is configured, and confirm `google5e0c132c682138aa.html` still passes the 2-hop `308 -> 200` check.
3. **`/llms.txt` & missing static file 404 check:**
   - `curl -i "https://community-link-hub.pages.dev/llms.txt"` -> `HTTP 200`, `Content-Type: text/plain; charset=utf-8`.
   - `curl -i "https://community-link-hub.pages.dev/.well-known/ard.json"` -> `HTTP 404`, `Content-Type: text/plain; charset=utf-8` (no SPA `200 index.html`).
4. **PageSpeed Insights (before/after):** Run `https://pagespeed.web.dev/` on both **mobile** and **desktop** for `https://community-link-hub.pages.dev/` and `/groups`; record real live LCP, CLS, INP, and Accessibility scores (offline checks cannot measure these).
5. **Review `Content-Security-Policy-Report-Only`:** Inspect browser DevTools console across `/`, `/groups`, `/login`, Google Sign-In, Turnstile, and Cloudinary uploads before considering promotion to an enforcing `Content-Security-Policy` header.
6. **Submit sitemap in Google Search Console:** Submit `https://community-link-hub.pages.dev/sitemap.xml` under **Indexing -> Sitemaps**.
7. **URL Inspection -> Request Indexing:** Run **Test Live URL** and **Request Indexing** on `/` (and key populated hubs).
8. **Monitor Page Indexing report:** Track status over subsequent crawls until Google updates indexing status (see `docs/INDEXING_READINESS.md`).

