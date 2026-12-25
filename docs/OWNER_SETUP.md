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
- [ ] **K1 Official Channels:** In **Settings & SEO -> Contact & Social**, confirm the **Show Official Channels Block** master switch, per-channel toggles, and real `https://` URLs (leave unused channels blank so they stay hidden).
- [ ] **K2 Live `footerDescription`:** Check **Settings & SEO -> General & Branding -> Footer Description** in live Firestore; replace any saved phrase like `"India's leading verified..."` with neutral factual copy and save.
- [ ] **K4 Freshness & Headers:** After deploy, confirm `/version.json` returns `Cache-Control: no-store`, `/` returns `no-cache, must-revalidate`, and `/assets/*` returns `immutable`.
- [ ] **K5 Email Self-Check & QA Run:** Use **Settings & SEO -> Email & Quotas -> Email self-check** to send 1 test email to your own webmaster inbox, then execute **`docs/LIVE_TEST_SCRIPT.md`** across Visitor / Member / Webmaster on mobile and desktop.


---

## Bulk Group Import (Optional Owner Controls)
- [ ] **Optional emergency kill switch:** Set `BULK_IMPORT_DISABLED=true` in Cloudflare Pages Environment Variables only if you ever need to force-disable `/api/admin/groups/import` at the edge (otherwise toggle it live in **Webmaster Console -> Groups -> Import History**).
- [ ] **Verify Spark write budget:** In **Webmaster Console -> Groups -> Import History**, confirm **Daily Write Budget** stays conservative (default `8,000` writes/day; Spark shares `20,000` writes/day across the entire site).
- [ ] **Live smoke check:** Import 1–2 test pending listings via **Groups -> Bulk Import** (CSV upload or paste), confirm they appear under the **Imported** filter as `pending` with no owner email, test **Rollback Preview** -> **Apply Rollback**, and confirm they disappear cleanly.
- [ ] **`.xlsx` uploads:** Currently rejected cleanly with `".xlsx pending owner dependency approval"`. Export spreadsheets as UTF-8 `.csv` or paste directly from Excel/Google Sheets.

---

## SEO, Performance & Security Headers (`Z0–Z9` — Optional Owner Controls)
- [ ] **Optional `GOOGLE_SITE_VERIFICATION` env var:** If you want a backup HTML meta-tag verification fallback without editing Firestore settings, set `GOOGLE_SITE_VERIFICATION` in Cloudflare Pages Environment Variables (variable name only; paste your own token from Search Console — leave unset to rely solely on `google5e0c132c682138aa.html` or `settings.googleSiteVerification`).
- [ ] **Report-Only CSP review before enforcement:** `Content-Security-Policy-Report-Only` is deployed in observe-only mode (`src/lib/security-headers.ts` -> `scripts/sync-headers.cjs`). After deploy, monitor browser console CSP reports across public routes, auth popups, Turnstile, and Cloudinary uploads before deciding whether to promote it to enforcing `Content-Security-Policy`.


---

## Pack T Additions (Submission Mode Clarity, `provider_blocked`, Truthful Copy & Verification Readiness)

- **Selected vs Effective Submission Mode:** When **Public visitor** is selected without Turnstile keys configured (`TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`), the server fails closed and effective mode is **Sign-in required**. `Settings > System & Submissions` now shows both values and links to `#environment-readiness-checklist`. Public submissions start automatically once both Turnstile keys are configured.
- **Email Provider Blocked (`provider_blocked`):** HTTP `401`, `403`, or suspended/blocked provider responses are classified as terminal (never retried) and saved to the server-only document `mail_state/provider_health`. A red banner appears in **Settings > Email & Quotas** and the **Environment Readiness Checklist**. Contact the provider's support, or switch provider (requires confirmation and writes `EMAIL_PROVIDER_CHANGED` to `audit_logs`); **Firebase verify and reset emails are not affected.** A successful test email clears the blocked state.
- **Google Site Verification Readiness:** `Settings > SEO` displays whether `googleSiteVerification` is saved (masked after the first 4 characters) and whether the edge currently emits the tag (`settings`, `env` via `GOOGLE_SITE_VERIFICATION`, or `none`). Never exposes raw tokens.
- **Legacy `metaKeywords` & Content Check:** `metaKeywords` defaults to `""`, and `<meta name="keywords">` is omitted whenever empty. A non-blocking **Content check** banner in Settings flags unverifiable superlatives (`#1`, `leading`, `best`, `thousands`, `verified`, `guaranteed`, `top-rated`, `official`) and non-empty `metaKeywords` without auto-editing saved values.

---

## Pack N Additions (Turnstile Keys, Secret Check & 25 Default Hindi FAQs)

- **Required Cloudflare Turnstile Environment Variables (names only — never paste secrets into client code or chat):**
  - `TURNSTILE_SITE_KEY` (**plain text**) — Turnstile site key read by Cloudflare Pages Functions and readiness checks.
  - `VITE_TURNSTILE_SITE_KEY` (**plain text**) — same site key baked into the client bundle by Vite at build time (**requires a full redeploy** after saving or changing).
  - `TURNSTILE_SECRET_KEY` (**encrypted Secret**) — server-only secret used to call `https://challenges.cloudflare.com/turnstile/v0/siteverify`.
- **Verify Turnstile After Deploy:** In **Webmaster > Settings > Submissions > Turnstile check**, confirm all 3 variables show configured, run **Widget test** (discards the token after verifying render), then run **Secret check** (`POST /api/admin/turnstile/check-secret`, confirms Cloudflare accepts the secret without exposing it). Review the last 24-hour sanitized outcome counters after testing a real guest submission.
- **Default Hindi FAQs (`default-faq-001`..`default-faq-025`):** Opening **Settings > FAQs** as a verified webmaster seeds 25 Hindi Devanagari FAQs once (guarded by server-only marker `seedMarkers/default_faqs_v1`) as **Draft** + **Enabled**. Drafts are never shown publicly. *(Updated in L2: deleted defaults are no longer automatically recreated on reload — use the explicit **Restore Missing Defaults** button with confirmation instead.)*

---

## Prompt L Additions (`L0–L8` — Explicit Restore, Legal Drafts, Rules Hardening & Operations)

- **1. Turnstile Live Hostname (External Blocker — Error `110200`):** In the Cloudflare Turnstile dashboard, add **`community-link-hub.pages.dev`** (and preview hostname if used) to the allowed hostnames for the site key, confirm `TURNSTILE_SITE_KEY`, `VITE_TURNSTILE_SITE_KEY`, and `TURNSTILE_SECRET_KEY`, and **redeploy**.
- **2. Mailjet Ticket `4390104` (External Blocker):** Follow up on Mailjet account block or configure an approved replacement provider/domain in **Settings > Email & Quotas**.
- **3. Deploy Hardened Firestore Rules (Local Only Until Approved):** `artifacts/linkcloud/firestore.rules` (synced to root `firestore.rules`, **`31,868` B**) now restricts `/faqs` and `/help_articles` direct reads by `status`, `enabled`, and `audience`. Run `node scripts/sync-rules.cjs --check` and deploy only after owner review.
- **4. Legal Review & Missing Owner Metadata (Required Before Publishing):** All 4 legal pages (`/privacy`, `/terms`, `/dmca`, `/disclaimer`) remain **DRAFT** with `effectiveDate: null` and `reviewStatus: "owner_review_required"`. Supply real legal entity name, active contact/grievance email (replacing any `@example.*` or legacy `linkcloud.in`), governing jurisdiction, effective dates, age rules, and breach notification guidance after qualified counsel review (`docs/LEGAL_REVIEW_CHECKLIST.md`).
- **5. Explicit Restore Missing Defaults (`L2`):** Deleting default FAQs or Help Center articles keeps them deleted across reloads. To restore deleted defaults (as **Draft + Enabled** without overwriting edited/custom items), click **Restore Missing Defaults** in **Settings > FAQs** or **Settings > Help Center** and confirm.
- **6. Manual Backup Routine (`L6`):** Firebase Spark (free) has **no** automated managed Firestore backups or PITR. Follow `docs/BACKUP_AND_RECOVERY.md` for manual periodic exports.
- **7. `xlsx` Dependency Decision:** Bulk import currently supports CSV / Excel Paste / Manual entry; `.xlsx` file parsing remains pending owner dependency approval.



## W-Pack Addendum (Legal Owner Facts & Local-Only Status)
- **8. Configure Legal Owner Facts (`W2`):** In **Webmaster → Legal Pages → Owner Facts (Single Source for Legal Pages)** (stored privately in `settings/legal_owner_facts`), enter verified `operatorName`, active monitored `legalContactEmail` (and check the confirmation box — legacy `@linkcloud.in` and placeholders are blocked), optional `grievanceContact`, confirmed `jurisdiction`, `minimumAge`, `breachNotification`, and per-page `effectiveDates` **only upon owner approval**. Leaving any field blank safely omits only the sentence referencing it on public pages.
- **9. Review Read-Only Live Content Health (`W7`):** Before replacing any live published legal copy, inspect **Live Content Health (Read-Only)** inside **Webmaster → Legal Pages** to compare raw stored revisions vs sanitized public API output, EN/HI TOC counts, and missing Owner Facts. No legal page is auto-published or auto-edited.
- **10. ESLint Decision (Optional):** No ESLint package was installed in this run (no dependency changes permitted). Decide separately whether to add ESLint later.

## X1–X6 Addendum (Bilingual EN/HI Content & Coverage Tools)
- **11. Dry-Run FAQ Translation Backfill (`X3`):** After deploying, open **Webmaster → Settings & SEO → FAQ Management** and run **Fill Missing Translations** in **Dry Run** mode first to inspect eligible unedited seeded defaults before confirming **Apply**. Custom and edited FAQs are never overwritten.
- **12. Review Coverage Filters (`X4`):** Use the `All Languages / Missing Hindi / Missing English / EN + HI Complete` filters across **Content Management**, **FAQ Management**, and **Help Center Article Management**, and check `missingEnFields` / `missingHiFields` in **Live Content Health** before publishing any draft.

