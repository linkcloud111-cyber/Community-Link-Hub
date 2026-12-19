# LinkCloud Owner Setup — Quick Checklist

Short reference checklist for owner-only actions requiring live accounts. For exact expected results, verification commands, and rollback procedures, see **`docs/GO_LIVE_RUNBOOK.md`**.

**Canonical origin:** `https://community-link-hub.pages.dev`  
**Firebase Auth Action URL:** `https://community-link-hub.pages.dev/acctmgmt`  
**Firebase project:** `linkcloud-5bb2f`

> Never commit or paste secret values into git, Firestore, or client `VITE_*` variables.

---

## 1. Cloudflare Pages Env Vars (Preview + Production)

- [ ] **Client Firebase (required — build fails if missing on CF Pages):** `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`
- [ ] **Server Firebase & URLs:** `FIREBASE_SERVICE_ACCOUNT_KEY` *(Secret)*, `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `WEBMASTER_UID`, `BOOTSTRAP_ACCOUNT_UID`, `APP_URL`, `SITE_URL`, `VITE_APP_URL` (all `https://community-link-hub.pages.dev`)
- [ ] **Cron & Dev Guard:** `CRON_SECRET` *(Secret — reuse existing 64-char secret; no `CLEANUP_CRON_SECRET` needed)*, `ALLOW_DEV_VERIFICATION_LINK=false` *(or omit)*
- [ ] **Cloudinary (₹0 Free):** `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` *(Secret, server-only)*
- [ ] **Turnstile:** `TURNSTILE_SITE_KEY`, `VITE_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` *(Secret)*
- [ ] **Email (only the active provider — `resend` or `mailjet`, no auto-fallback):**
  - Resend: `RESEND_API_KEY` *(Secret)*, `RESEND_FROM_EMAIL`, `RESEND_WEBHOOK_SECRET` *(Secret)*
  - Mailjet: `MAILJET_API_KEY` *(Secret)*, `MAILJET_API_SECRET` *(Secret)*, `MAILJET_FROM_EMAIL`, `MAILJET_FROM_NAME` *(opt.)*, `MAILJET_WEBHOOK_SECRET` *(Secret)*
  - Optional: `MAIL_FROM`
- [ ] **Optional / Runtime Env Vars (no action required unless needed):**
  - `VITE_CLOUDINARY_CLOUD_NAME` *(optional client display hint; uploads stay server-signed)*
  - `CLEANUP_CRON_SECRET` *(legacy alias of `CRON_SECRET` — reuse `CRON_SECRET`)*
  - `GOOGLE_APPLICATION_CREDENTIALS`, `K_SERVICE`, `NODE_ENV` *(standard Node/local-dev runtime variables)*
  - `BASE_URL`, `ASSETS` *(provided automatically by Vite / Cloudflare Pages runtime)*
  - *(Retired client-side UID and transitional fallback flags were removed in Q8 — do not set.)*

## 2. Firebase Console & Rules (Separate Deploy Step)

- [ ] Confirm **Spark (₹0)** plan and check quotas in the **Firebase Console Usage tab** (Phone Auth SMS is capped at ~10 SMS/day on Spark; toggle `mobileOtpLoginEnabled` off if needed).
- [ ] Add `community-link-hub.pages.dev` under **Authentication -> Settings -> Authorized domains**.
- [ ] Set **Authentication -> Templates** action URL to `https://community-link-hub.pages.dev/acctmgmt` and keep **custom SMTP OFF**.
  - **Verify email:** say link is `valid for a limited time and works once` + `Please verify within 4 hours. Unverified accounts are removed automatically after 4 hours.` (no minute/hour link lifetime).
  - **Password reset:** say link is `valid for a limited time and works once` (no minute/hour link lifetime).
- [ ] Verify and deploy rules *(unchanged in W0–W6 and P0–P9 at `30,903` bytes — `mail_events` and `mail_suppressions` are already blocked for all client SDKs by the default-deny catch-all rule; skip re-deploy only if this exact revision is already live)*:
  ```bash
  node scripts/sync-rules.cjs --check
  firebase deploy --only firestore:rules --project linkcloud-5bb2f
  ```

## 3. Third-Party Consoles

- [ ] **Cloudinary:** confirm Free plan (25 credits/mo), thresholds `70%` / `85%` / `90%`, and disable/remove any legacy unsigned upload preset after Preview upload verification.
- [ ] **Resend webhook** *(if Resend is active)*: **Webhooks -> Add endpoint** -> `https://community-link-hub.pages.dev/api/webhooks/resend` -> select `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, `email.failed` -> paste the Signing Secret into `RESEND_WEBHOOK_SECRET`.
- [ ] **Mailjet webhook** *(if Mailjet is active)*: **Account -> Event notifications** -> `https://community-link-hub.pages.dev/api/webhooks/mailjet` using either `Authorization: Basic` (username `mailjet`, password = `MAILJET_WEBHOOK_SECRET`) **or** `?token=<MAILJET_WEBHOOK_SECRET>` (use whichever format the Mailjet dashboard accepts; cannot be verified offline; never log the token or full URL) -> select `sent`, `bounce`, `blocked`, `spam`, `unsub` (keep `open` and `click` tracking **off** for security emails; `sent` displays as `"accepted by recipient server"`). *(Legacy `/api/email/webhook` remains an alias only.)*
- [ ] **Cleanup Worker:** confirm `artifacts/linkcloud/workers/cleanup-scheduler/wrangler.toml` (`*/15 * * * *`) is deployed with the same `CRON_SECRET`.

## 4. Launch Checks & Cutover

- [ ] Deploy to **Preview** first; verify `/robots.txt`, `/sitemap.xml`, `/acctmgmt` (`Referrer-Policy: no-referrer`), `/submit` (`noindex`), 404 status, `/api/admin/readiness`, auth flows, display-name edit, signed upload, and 1 test email (max `3/day`).
- [ ] Confirm **Maintenance Mode** (`Settings & SEO -> System & Features`) is **OFF**, **no maintenance announcement** is active (`Broadcasts`), **Allow Indexing** is **ON**, and desired **Submission Mode** (`signin` / `public` / `closed`).
- [ ] Choose active provider in **Settings & SEO -> Email & Quotas**, confirm the active provider's **Secret configured** badge in **Delivery Webhooks**, and send 1 test email; verify the last event & 24h counts update and expand **Timeline** on **Notifications -> Transactional Mail Log** (check **Email Suppression List** to inspect/remove entries).
- [ ] Promote to **Production**, run **Users -> Username Backfill** (**Dry Run** first, then **Apply**), and follow `docs/SEARCH_CONSOLE_CHECKLIST.md`.
- [ ] Run **Webmaster Console -> Groups -> Ownership Migration** (**Dry Run** first, verify counts, then **Apply**) to backfill `groupOwnership/{id}` and remove legacy ownership fields from pre-existing public `groups/{id}` documents (`docs/DATA_CHANGES.md` §4.5).
- [ ] Run **Webmaster Console -> Overview -> Recount Counters** (**Dry Run** first, verify diff, then **Apply**) to align maintained taxonomy, location, user, and overview counters (`docs/DATA_CHANGES.md` §4.6).
- [ ] Run **PageSpeed Insights** (`https://pagespeed.web.dev/`) on `https://community-link-hub.pages.dev` after deploy (real scores cannot be measured offline).
- [ ] *(Optional later maintenance)* Review the `37` deferred unused npm dependencies in `docs/REMOVALS.md` §4 when dependency edits are approved.
- [ ] Run the live-boundary suites from your workstation (`test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-webmaster-panel-behavior.cjs`, plus optional `test-phase1-remediation.cjs` and `test-telemetry-behavior.cjs`).
