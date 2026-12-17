# LinkCloud Owner-Only Setup & Cutover Guide

This guide covers actions that require your live Cloudflare, Firebase, Cloudinary, Resend/Mailjet, and Google Search Console accounts. **Never commit or paste secret values into git or client `VITE_*` variables.**

Canonical production origin: `https://community-link-hub.pages.dev`  
Firebase Auth Action URL: `https://community-link-hub.pages.dev/acctmgmt`

---

## 1. Cloudflare Pages Environment Variables & Secrets (Preview + Production)

Configure in **Cloudflare Dashboard -> Workers & Pages -> `community-link-hub` -> Settings -> Environment variables**:

### Required Core & Auth
- `FIREBASE_SERVICE_ACCOUNT_KEY` *(Secret)*
- `FIREBASE_PROJECT_ID` *(Plaintext)*
- `FIREBASE_WEB_API_KEY` *(Secret/Plaintext)*
- `WEBMASTER_UID`, `BOOTSTRAP_ACCOUNT_UID`
- `APP_URL=https://community-link-hub.pages.dev`
- `SITE_URL=https://community-link-hub.pages.dev`
- `VITE_APP_URL=https://community-link-hub.pages.dev`
- `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`
- `CRON_SECRET` *(Secret — reuse your existing 64-char secret shared with the Cleanup Scheduler Worker; no separate `CLEANUP_CRON_SECRET` is needed)*
- `ALLOW_DEV_VERIFICATION_LINK=false` *(or omit entirely; production Functions do not read it)*

### Cloudinary Signed Media (Server-Only, ₹0 Free Tier)
- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET` *(Secret — server-only; never put in `VITE_*` or Firestore)*

### Transactional Email (Configure Only the Provider You Select)
LinkCloud sends through **one** active provider chosen in **Webmaster Console -> Settings & SEO -> Email** (`resend`, `mailjet`, or `off`) with **zero silent fallback**. Keep Firebase Auth custom SMTP **OFF** so native sign-up verification and password reset emails stay on Firebase.

- **If using Resend:**
  - `RESEND_API_KEY` *(Secret)*
  - `RESEND_FROM_EMAIL` *(verified domain sender, e.g. `LinkCloud <noreply@your-domain>`)*
  - `RESEND_WEBHOOK_SECRET` *(Secret — enables verified delivery/bounce updates in `mail_logs`)*
- **If using Mailjet:**
  - `MAILJET_API_KEY` *(Secret)*
  - `MAILJET_API_SECRET` *(Secret)*
  - `MAILJET_FROM_EMAIL` *(verified sender address)*
  - `MAILJET_FROM_NAME` *(optional, defaults to `LinkCloud`)*
  - `MAILJET_WEBHOOK_SECRET` *(Secret — enables verified webhook updates)*
- `MAIL_FROM` *(optional fallback sender name/address)*

### Cloudflare Turnstile
- `TURNSTILE_SITE_KEY`, `VITE_TURNSTILE_SITE_KEY`
- `TURNSTILE_SECRET_KEY` *(Secret)*

---

## 2. Cloudinary Console (₹0 Budget Lock & Unsigned Preset Retirement)

1. Confirm the account is on the **Free** plan (**25 monthly credits**) with no automatic upgrade or payment card attached.
2. In **Settings -> Access Keys**, copy Cloud Name, API Key, and API Secret into Cloudflare Pages server secrets above.
3. After deploying the signed upload build and verifying an avatar upload + replace + delete in Preview:
   - Open **Webmaster Console -> Settings & SEO -> Cloudinary** and verify all three readiness badges (`Cloud Name`, `Server API Key`, `Server Signing Secret`) show configured, and confirm the usage meter loads cleanly.
   - Confirm quota thresholds stay at `70%` / `85%` (warnings) and `90%` (automatic `uploadsPaused` kill switch).
   - In **Cloudinary Dashboard -> Settings -> Upload -> Upload presets**, **disable or remove** any legacy unsigned upload preset so nobody can upload directly without a server signature.

---

## 3. Email Provider Webhooks

Point your active provider's webhook endpoint to:
- `https://community-link-hub.pages.dev/api/email/webhook`
  - **Resend:** subscribe to `email.delivered`, `email.bounced`, `email.complained`, `email.delivery_delayed`, and copy the signing secret into `RESEND_WEBHOOK_SECRET`.
  - **Mailjet:** subscribe to `sent`, `bounce`, `blocked`, `spam`, and append/configure the shared token matching `MAILJET_WEBHOOK_SECRET`.
- After deploying, send one test email from **Webmaster Console -> Settings & SEO -> Email** (or **Broadcasts -> Email Templates**). Daily Webmaster test emails are capped at `3/day`.

---

## 4. Firebase Console & `firestore.rules` Deployment

1. Confirm **Authentication -> Settings -> Authorized domains** includes `community-link-hub.pages.dev`.
2. Confirm **Authentication -> Templates** action URL is `https://community-link-hub.pages.dev/acctmgmt` and **SMTP settings remain OFF**. Update the two Firebase-native template bodies so they never state a fixed minute or hour lifetime for the link itself (Firebase controls native link expiry):
   - **Email address verification:** state that the link is **`valid for a limited time and works once`**, and include the exact notice: **`Please verify within 4 hours. Unverified accounts are removed automatically after 4 hours.`**
   - **Password reset:** state that the link is **`valid for a limited time and works once`**.
3. Deploy the hardened, synced rules (locks `emailChangeRequests` writes/anonymous reads, protects immutable `username` alongside `accountUid`, restricts `usernameRegistry/{username}` to Webmaster reads with all client writes denied, requires authenticated `uid` on `auth_event_logs`, and locks `emailQuota`, `emailIdempotency`, `authThrottle`, `mediaState`, `emailTemplates`, and `cityRequests`):
   ```bash
   node scripts/sync-rules.cjs --check
   firebase deploy --only firestore:rules --project linkcloud-5bb2f
   ```

### Firebase Phone Auth SMS Quota & Billing
- Mobile sign-in OTP and mobile number update OTP use **Firebase Phone Auth**.
- On the free **Spark** plan, Firebase includes up to **10 SMS/day** shared across all phone OTP flows. Upgrade to **Blaze** (pay-as-you-go) if higher daily volume is required; you can also toggle mobile OTP sign-in off anytime in **Webmaster Console -> Settings & SEO**.

### Optional Follow-Up for `SEC-02` (`groups` `allow list` Hidden Filter)
`groups` `allow get` already blocks hidden groups (`existing().get('hidden', false) != true`), all new groups write `hidden: false`, and public client feeds filter `g.hidden !== true`. `groups` `allow list` was intentionally left as `resource.data.status == 'approved'` so live legacy groups missing a `hidden` field do not vanish on cutover. Once you are ready to tighten `allow list` as well:
1. Run a one-time server/admin script to backfill `hidden: false` on every `groups/*` document where `hidden` is currently undefined.
2. Create the composite index `(status ASC, hidden ASC)` on `groups` if Firestore prompts for it.
3. Update `fetchApprovedGroupsBundle` (`artifacts/linkcloud/src/lib/firestore.ts`) to include `where("hidden", "==", false)` alongside `where("status", "==", "approved")`, then change `groups` `allow list` in `artifacts/linkcloud/firestore.rules` to `resource.data.status == 'approved' && resource.data.hidden == false`, sync with `node scripts/sync-rules.cjs`, and redeploy rules.

---

## 5. Preview-First Cutover, Live Suites & Google Search Console

1. Deploy first to a **Cloudflare Pages Preview** URL and verify:
   - `/robots.txt` (`200 text/plain`) and `/sitemap.xml` (`200 application/xml`, clean canonical URLs & real `<lastmod>` dates, zero `?category=` query URLs).
   - `/`, `/groups`, `/category/*`, `/nonexistent-test-url-404` (`404`), and `/acctmgmt` (`Referrer-Policy: no-referrer`).
   - `/api/admin/readiness` (signed in as Webmaster) reports all expected `true` readiness flags and shows the Firebase Phone Auth SMS quota notice.
   - Sign in with `@username` (or legacy `accountUid`), Gmail, and `+91` mobile; test Forgot Password, Forgot Username, expired `/acctmgmt` inline `"Send a new link"` form, the dashboard **Activity** tab, custom city request in `/submit`, and signed avatar/logo upload.
2. Confirm **Webmaster Console -> Broadcasts** has no unintended `"Website Under Maintenance"` banner (`SEO-06`).
3. Promote to **Production**, purge Cloudflare edge cache if needed, then follow `docs/SEARCH_CONSOLE_CHECKLIST.md` to resubmit `sitemap.xml` and request indexing in Google Search Console.
4. **Backfill `@username` for existing accounts:** Open **Webmaster Console -> Users -> Username Backfill**, run **Dry Run** first to review the counts (accounts needing a username, already assigned, deleted/skipped), then click **Apply**. Existing `accountUid` values remain visible as `UID: <accountUid>` and continue to work as a sign-in fallback.
5. **Cleanup Scheduler Worker (free Cloudflare Cron Trigger, `*/15 * * * *`):** Confirm the worker at `artifacts/linkcloud/workers/cleanup-scheduler/wrangler.toml` is deployed and invokes `/api/admin/cleanup-unverified` using your **existing `CRON_SECRET`** (shared with Cloudflare Pages Production; no `CLEANUP_CRON_SECRET` needed). Every 15 minutes it handles:
   - Deleting unverified accounts older than 4 hours (including `usernameRegistry` entries).
   - Auto-reactivating expired suspensions (with `AUTO-<id>` reference and `react` email).
   - Reconciling email-change requests stuck in `processing` longer than 30 seconds.
   - Processing queued email retries spaced at least 15 minutes apart (up to 3 total attempts; manual **Retry now** is available in **Webmaster Console -> Broadcasts**).
6. Run the 3 live-Firebase boundary suites (plus the local port-3000 Phase 1 HTTP probe suite if desired) against the deployed project from your workstation:
   ```bash
   node scripts/test-3-identity-authorization.cjs
   node scripts/test-firestore-security-behavior.cjs
   node scripts/test-webmaster-panel-behavior.cjs
   # Optional with local dev server pointed at a test environment:
   node scripts/test-phase1-remediation.cjs
   ```
