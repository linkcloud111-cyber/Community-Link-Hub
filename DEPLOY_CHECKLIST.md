# LinkCloud Production Deployment & Post-Deploy Checklist

> **Pre-Flight Local Parity Check:** Run `node scripts/sync-rules.cjs --check`, `npm run typecheck`, and `npm run build` locally before pushing. Confirm zero uncommitted changes remain.

---

## Phase 1 — Ordered Production Cutover Steps

### 1. Push Verified Branch (`git push`)
1. Confirm working tree is clean (`git status`) and both `firestore.rules` and `artifacts/linkcloud/firestore.rules` match (`node scripts/sync-rules.cjs --check`).
2. Push your release commit to the deployment branch:
   ```bash
   git push origin master
   ```

### 2. Firebase Console Documents to Create / Verify (Anti-Lockout Safety)
Before deploying rules or opening public traffic, verify these exact Firestore documents in Firebase Console (**`(default)`** database) so the Webmaster account passes both `firestore.rules` (`isWebmaster()`) and all 21 `/api/admin/*` endpoints (`requireWebmasterAuth` / `verifyWebmasterToken`):

1. **`webmaster/{WEBMASTER_FIREBASE_UID}`** *(primary rule & API check)*
   - `active`: `true` *(boolean; rules reject if `active == false`)*
   - `role`: `"webmaster"` *(string)*
2. **`users/{WEBMASTER_FIREBASE_UID}`** *(secondary rule & API check + login profile)*
   - `uid`: `"{WEBMASTER_FIREBASE_UID}"` *(string)*
   - `accountUid`: `"{BOOTSTRAP_ACCOUNT_UID}"` *(string)*
   - `role`: `"webmaster"` *(string — required exact value)*
   - `status`: `"active"` *(string — required exact value)*
   - `suspended`: `false` *(boolean)*
   - `banned`: `false` *(boolean)*
   - `email`: Webmaster Firebase Auth email
   - `phone`: Webmaster E.164 phone (required only if using mobile OTP/password lookup)
3. **`settings/site`** *(initial safe launch state)*
   - `maintenanceMode`: `true` *(keep site in maintenance until post-deploy verification finishes)*
   - `submissionMode`: `"signin"` *(keep `"signin"` until Turnstile verification passes in Step 10)*
   - `userRegistrationEnabled`: `true` *(or `false` if keeping registrations closed during cutover)*

> **Important:** Neither `/firestore.rules` nor `/artifacts/linkcloud/firestore.rules` contains any hardcoded fallback UID. If both `webmaster/{uid}` and the active `users/{uid}` webmaster document are missing, Webmaster console access and `/api/admin/*` endpoints will reject requests (`403` / Firestore `PERMISSION_DENIED`).

### 3. Cloudflare Pages Environment Variables (**Names Only — Never Commit Values**)
In **Cloudflare Dashboard -> Workers & Pages -> `community-link-hub` -> Settings -> Environment variables** (configure for both Production and Preview as appropriate):

- **Server / Functions Secrets & Auth Config:**
  - `FIREBASE_SERVICE_ACCOUNT_KEY`
  - `FIREBASE_PROJECT_ID`
  - `FIREBASE_WEB_API_KEY`
  - `WEBMASTER_UID`
  - `BOOTSTRAP_ACCOUNT_UID`
  - `CRON_SECRET` *(authenticates scheduled `cleanup-unverified` jobs; separate `CLEANUP_CRON_SECRET` is optional and not required)*
- **Canonical Origin & Routing:**
  - `APP_URL`
  - `SITE_URL`
  - `VITE_APP_URL`
- **Public Client Firebase Build Vars (`VITE_*`):**
  - `VITE_FIREBASE_API_KEY`
  - `VITE_FIREBASE_AUTH_DOMAIN`
  - `VITE_FIREBASE_PROJECT_ID`
  - `VITE_FIREBASE_STORAGE_BUCKET`
  - `VITE_FIREBASE_MESSAGING_SENDER_ID`
  - `VITE_FIREBASE_APP_ID`
  - `VITE_WEBMASTER_UID` *(optional build-time client hint)*
- **Cloudinary Build Vars (`VITE_*`):**
  - `VITE_CLOUDINARY_CLOUD_NAME`
  - `VITE_CLOUDINARY_UPLOAD_PRESET`
- **Resend Email Delivery:**
  - `RESEND_API_KEY`
  - `RESEND_FROM_EMAIL`
  - `MAIL_FROM`
- **Cloudflare Turnstile:**
  - `TURNSTILE_SITE_KEY`
  - `VITE_TURNSTILE_SITE_KEY`
  - `TURNSTILE_SECRET_KEY`

### 4. Configure Cloudflare Turnstile Keys
1. Create a Turnstile widget in **Cloudflare Dashboard -> Turnstile** bound to your production hostname(s) (`community-link-hub.pages.dev` and any custom domain).
2. Add the Site Key to `TURNSTILE_SITE_KEY` and `VITE_TURNSTILE_SITE_KEY`.
3. Add the Secret Key to `TURNSTILE_SECRET_KEY`.
4. Note: `GET /api/groups/submit` exposes `turnstileEnabled` + `turnstileSiteKey`; `POST /api/groups/submit` automatically verifies `turnstileToken` against `challenges.cloudflare.com/turnstile/siteverify` whenever `TURNSTILE_SECRET_KEY` is set.

### 5. Configure Cloudflare WAF Rate-Limiting Rule for `POST /api/groups/submit`
In **Cloudflare Dashboard -> Security -> WAF -> Rate limiting rules**, add an edge rule in front of the Function isolate limits:
- **Rule expression:** `(http.request.method eq "POST" and http.request.uri.path eq "/api/groups/submit")`
- **Characteristics:** IP Address (`ip.src`)
- **Threshold:** e.g. `5` requests per `10 minutes` (or `10` per `10 minutes` for shared NATs)
- **Mitigation action:** Block (HTTP `429`) or Managed Challenge

### 6. Resend Domain Verification & Sender Setup
1. In **Resend Dashboard -> Domains**, add your sending domain and verify the DNS records (`SPF`, `DKIM`, and `DMARC`).
2. Set `RESEND_API_KEY` in Cloudflare Pages secrets.
3. Set `RESEND_FROM_EMAIL` and `MAIL_FROM` using a verified sender identity matching your Resend domain (e.g., `LinkCloud <noreply@your-verified-domain>`).
4. Verify transactional mail delivery creates masked entries in Firestore `mail_logs` (`recipientMasked`) with zero plaintext email leakage.

### 7. Deploy Firestore Security Rules
Confirm byte-identity first, then deploy from the project directory (`artifacts/linkcloud` or root matching `firebase.json`):
```bash
node scripts/sync-rules.cjs --check
firebase deploy --only firestore:rules --project <YOUR_FIREBASE_PROJECT_ID>
```

### 8. Verify Preview First, Then Deploy to Cloudflare Pages
Trigger a fresh build & preview check before promoting to production (either via connected Git push or Wrangler CLI after `npm run build`):
```bash
npm run build
npx wrangler pages deploy artifacts/linkcloud/dist --project-name=community-link-hub
```
*(Follow `docs/SEARCH_CONSOLE_CHECKLIST.md` Phase A on Preview first: verify `/robots.txt` returns `200 text/plain`, `/sitemap.xml` returns `200 application/xml`, `functions/_middleware.ts` injects canonicals/JSON-LD/real `404`s, `public/_routes.json` routes dynamic endpoints cleanly, and `/acctmgmt` returns `Referrer-Policy: no-referrer`.)*

### 9. Turn `maintenanceMode` Off & Verify Live Announcements / Auth Action URL
1. Sign in at `/webmaster/login` using the Webmaster account while `maintenanceMode` is still `true`.
2. Navigate to **Settings & SEO -> System Toggles**, verify dashboard data loads cleanly, switch **Maintenance Mode** to **OFF**, and save.
3. In **Broadcasts / Announcements**, confirm any temporary `"Website Under Maintenance"` banner (`SEO-06`) is deactivated once live traffic opens.
4. In **Firebase Console -> Authentication -> Templates**, verify the Email Action URL is `https://community-link-hub.pages.dev/acctmgmt` (`PARTB-03`).

### 10. Keep `submissionMode` on `"signin"` Until Turnstile Works
1. Leave `submissionMode` on `"signin"` initially after cutover.
2. Temporarily test `/submit` Turnstile rendering (`GET /api/groups/submit` returns `turnstileEnabled: true` with your production `turnstileSiteKey`) before ever switching `submissionMode` to `"public"`.

---

## Phase 2 — Post-Deploy Manual Verification Checklist

- [ ] **Webmaster Login & All 9 Console Tabs:**
  - Sign in at `/webmaster/login`; verify redirect to `/webmaster/dashboard`.
  - Open and inspect all **9 top-level sections**:
    1. `Overview`
    2. `Groups`
    3. `Users`
    4. `Taxonomy`
    5. `Locations`
    6. `Reports & Links`
    7. `Inbox & Grievances`
    8. `Broadcasts`
    9. `Settings & SEO` (and sub-tabs incl. `System Toggles` and `SEO & Metadata`)
- [ ] **Suspend Test User + Check Blocked Page & Email:**
  - Suspend a non-webmaster test user with a reason (`>= 10` characters).
  - Verify `POST /api/admin/users/status` succeeds, `mail_logs` logs the forced suspension email, test user receives suspension email, and signing in / accessing protected routes renders the **Restricted / Suspended** blocked screen.
  - Reactivate the test user afterward and confirm recovery.
- [ ] **Approve & Reject a Group with Email:**
  - Approve one pending test group (confirm email alert when enabled and group appears in public directory + `/sitemap.xml`).
  - Reject one pending test group with a `>= 10`-char reason (confirm email alert with reason).
- [ ] **Verify All 3 Submission Modes (`closed`, `signin`, `public`):**
  - `closed`: Navbar/Footer/Dashboard `/submit` links hidden for visitors/members; `/submit` displays paused notice; `POST /api/groups/submit` rejects non-webmaster with `403`.
  - `signin`: Navbar/Footer/Dashboard `/submit` links point to sign-in or submit; signed-out visitor hitting `/submit` sees sign-in/register prompt (`/login?redirect=%2Fsubmit`); signed-in member can submit.
  - `public`: Signed-out visitor sees `/submit` visitor form (**Full Name** + **Email** + consent + Turnstile only; no account creation); valid submission returns `200`, creates group with `status: "pending"` and isolates email in `groupOwnership`; Webmaster Console shows **Visitor** filter and **Block Email / Domain** controls.
- [ ] **Physical Address Visibility:**
  - Save non-placeholder contact details in **Settings & SEO -> Branding / Contact** and verify exact address, phone, and email render on both the **Footer** and `/contact` page (and stay hidden when blank).
- [ ] **`+91` Phone & UPPERCASE Name Fields:**
  - Enter a 10-digit mobile number (`9...`) and spaced `+91 ...` across registration/profile/contact forms; verify canonical `+91XXXXXXXXXX` storage and display formatting.
  - Enter mixed-case Latin and Unicode (e.g., Hindi) names; verify Latin letters normalize cleanly to `UPPERCASE` while Indic scripts remain intact and digits are rejected.
- [ ] **Restore Default Settings (Staging / Test Copy ONLY):**
  - Run `"Restore Default Settings"` **ONLY on a non-production/staging copy or backup-verified test environment** (never overwrite configured production branding/toggles unless intentionally resetting).
  - Verify `seo_defaults`, `feature_toggles`, and `submissionMode` start unchecked with warnings, `identity_branding` displays upload-replacement warning, all 46 Tier 3 keys + all operational collections remain untouched, and `audit_logs` records `Settings Restored`.
- [ ] **Run the 3 Live Suites Against Deployed Project Configuration:**
  ```bash
  node scripts/test-3-identity-authorization.cjs
  node scripts/test-firestore-security-behavior.cjs
  node scripts/test-webmaster-panel-behavior.cjs
  ```
  Verify zero failures across visitor, authenticated member, and webmaster boundaries.
