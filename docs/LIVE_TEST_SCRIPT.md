# LinkCloud Live Test Script (`docs/LIVE_TEST_SCRIPT.md`)

**Audience:** Site Owner (post-deploy verification checklist)  
**Canonical Site:** `https://community-link-hub.pages.dev`  
**Devices:** Test on both **Mobile** (Android Chrome / iOS Safari) and **Desktop** (Chrome / Edge).

> **Important Email Provider Key**
> - **Firebase native:** Email Verification Link, Password Reset Link (`sent by Firebase, status not visible here` in Settings > Email). Always check **Inbox + Spam/Junk + Promotions** for `noreply@...firebaseapp.com` (or your configured Firebase sender).
> - **Custom relay (Resend or Mailjet):** Welcome/registration, email-change notices, mobile-change notices, password-updated alerts, username reminders, account deletion notices, moderation alerts. Visible in **Webmaster > Settings > Email > Email self-check** and **Webmaster > Notifications**.

If any step fails, send back:
1. Step number & role (`Visitor` / `Member` / `Webmaster`) + device (`Mobile` / `Desktop`).
2. Screenshot of the exact screen / error toast (with passwords/tokens hidden).
3. Approximate UTC/IST timestamp and affected email/group ID (no secrets).
4. Any matching row from **Settings > Email > Email self-check** or **Browser Console** red error text.

---

## A. Visitor Tests (Signed Out — Mobile & Desktop)

| # | Flow | Exact Clicks | Expected Screen | Expected Email & Provider | Spam / Inbox Check |
| :--- | :--- | :--- | :--- | :--- | :--- |
| A1 | Public Browse & Footer Copy | Open `/`, scroll to footer | No unverifiable claims ("leading", "#1", "thousands"); footer description matches Settings > General > Footer Description | None | N/A |
| A2 | Official Channels Switch (Hidden) | In Settings turn **Official Channels** OFF, save, reload `/`, `/contact`, `/about` on visitor device | Entire Official Channels block disappears from Footer, Contact, About, and JSON-LD `sameAs` | None | N/A |
| A3 | Official Channels Switch (Selective) | Enable master switch, enable only Telegram with valid `https://t.me/...`, leave others off/invalid | Only Telegram icon renders; blank/`#`/`http://`/wrong-host links never appear | None | N/A |
| A4 | Visitor Submit Gate (`signin` mode) | Set submission mode to **Sign-in required**. Visit `/submit` signed out | Sign-in gate / redirect to `/login?redirect=%2Fsubmit` appears **before** the form | None | N/A |
| A5 | Visitor Submit (`public-unconfigured` mode) | Set mode to **Public** without Turnstile keys | Red readiness warning appears in Webmaster Settings; visitor `/submit` hides quick-submit form and shows sign-in option | None | N/A |
| A6 | Visitor Submit (`public-ready` mode) | With valid Turnstile keys, open `/submit`, fill all fields, click **Preview & Confirm Submission**, confirm checkbox, click **Submit for review** | Progress steps show (`Checking` → `Uploading` → `Saving`), then **"Submitted for Review"** pending screen. No `17.` prefix on button | Pending notice if configured (**Custom relay**) | Check Inbox + Spam |
| A7 | Location Switches | Disable a state/district in Webmaster > Locations, reload `/groups` and `/submit` | Disabled option marked/filtered consistently across directory and submit dropdowns | None | N/A |
| A8 | Sign-Up & Email Verify | Click **Create Account** (`/register`), complete form with a real Gmail address | Account created, verification prompt shown | **Email Verification Link** (**Firebase native**) | Check Inbox, Spam & Promotions for Firebase sender |
| A9 | Forgot Password & Reset | Open `/login` → **Forgot Password** → enter Gmail | Confirmation screen shown without revealing whether account exists | **Password Reset Link** (**Firebase native**) | Check Inbox + Spam |
| A10 | Forgot Username | Open `/login` → **Forgot Username** → enter registered Gmail | Neutral confirmation message | **Username reminder** (**Custom relay**) | Check Inbox + Spam |

---

## B. Member Tests (Signed In — Mobile & Desktop)

| # | Flow | Exact Clicks | Expected Screen | Expected Email & Provider | Spam / Inbox Check |
| :--- | :--- | :--- | :--- | :--- | :--- |
| B1 | Sign-In by Gmail / Password | `/login` → Email & Password | Redirects to `/dashboard` (or `redirect=` target) | None | N/A |
| B2 | Sign-In by Google (Gmail) | `/login` → **Continue with Google** | Signs into Google account and loads `/dashboard` | None | N/A |
| B3 | Sign-In by Username | `/login` → Username + Password | Signs into matching member account | None | N/A |
| B4 | Sign-In by Mobile & OTP | `/login` → **Mobile OTP** → enter `+91` mobile → complete reCAPTCHA & OTP | SMS arrives, OTP signs member in | SMS (Firebase Auth) | Check SMS / blocked messages |
| B5 | Member Group Submit + Draft Restore | Open `/submit`, fill group details, expire session (or sign out in second tab), click **Submit for review** | Auth checked **before** logo upload; dialog says **"Sign in to finish submitting"**; draft restored automatically after signing back in; cleared after successful submit | Submission receipt (**Custom relay**, if enabled) | Check Inbox + Spam |
| B6 | Member List Freshness | In `/dashboard`, inspect **"Last updated"** + click **Refresh**, switch tab away & back | Timestamp updates after mutations, focus, reconnect, and manual Refresh | None | N/A |
| B7 | Notifications | Open `/dashboard` → **Notifications** → **Mark all read** / **Clear read** | Counts drop immediately; zero duplicate `"Email Change Cancelled"` entries | None | N/A |
| B8 | Change Email | `/dashboard` → **Security** → **Change Email** → enter new Gmail | Pending status shown; old address stays active until new email link clicked | Confirmation link (**Custom relay / Firebase flow**) | Check **new** Gmail Inbox + Spam + **old** Gmail alert |
| B9 | Change Mobile | `/dashboard` → **Security** → **Change Mobile** → verify OTP | Phone updated cleanly across profile | **Mobile changed notice** (**Custom relay**) | Check Inbox + Spam |
| B10 | Change Password | `/dashboard` → **Security** → **Change Password** | Success toast; sign in again with new password | **Password updated notice** (**Custom relay**) | Check Inbox + Spam |
| B11 | Group Photo / Logo Edit | `/dashboard` → **My Groups** → **Edit** → upload valid JPG/PNG/WEBP (<= 2 MB) | Preview updates and saves cleanly after approval/edit | None | N/A |
| B12 | Account Delete Request | `/dashboard` → **Security** → **Request Account Deletion** | Pending request recorded cleanly | **Deletion request notice** (**Custom relay**) | Check Inbox + Spam |

---

## C. Webmaster Tests (Signed In as Webmaster — Desktop & Mobile)

| # | Flow | Exact Clicks | Expected Screen | Expected Email & Provider | Spam / Inbox Check |
| :--- | :--- | :--- | :--- | :--- | :--- |
| C1 | Group Approval / Reject / Overview | `/webmaster/groups` → open **Overview** modal on a submitted group → check **Last updated** & **Refresh** → Approve/Reject | Overview shows live submitter name, email, status (or `"Deleted user"` + reason), copy UID/Join URL buttons, created/updated times, tags, rules, min age, report count. Action refreshes table immediately | Approval/rejection notice (**Custom relay**) | Check submitter Inbox + Spam |
| C2 | Webmaster Users & Reports Freshness | Open `/webmaster/users` and `/webmaster/reports`; perform an action; switch tabs & return | **"Last updated"** updates after every action, focus, reconnect, and manual Refresh | Security notice for suspend/ban/reactivate (**Custom relay**) | Check affected member Inbox + Spam |
| C3 | Site Logo & Footer Description Edit | `/webmaster/settings` → **General** → update **Footer Description** & upload site logo → **Save Global Settings** | Open `/` on visitor device within 60 s (same POP immediately): updated logo and footer description appear with no flash | None | N/A |
| C4 | Official Channels Master + Per-Channel Preview | `/webmaster/settings` → **Contact** → toggle master switch and individual channels, paste invalid URL (`http://` or `example.com`) and valid `https://` URL | Invalid URLs show warning / are blocked on save; live preview matches Footer, Contact, About, and JSON-LD `sameAs` | None | N/A |
| C5 | Email Self-Check Table | `/webmaster/settings` → **Email** → inspect **Email self-check** table → click **Send test** on a custom template | Firebase-native rows say `"sent by Firebase, status not visible here"`. Custom row sends test to your own webmaster inbox and updates status (`accepted` / `delivered` / `bounced` / `failed` / `skipped`) | Selected custom template (**Custom relay**) | Check webmaster Inbox + Spam |
| C6 | Deploy Update Banner | Keep a tab open across a new Cloudflare Pages deploy, then focus the tab (or wait 3 min) | Non-blocking **"Update available. Refresh"** bar appears without wiping an open form | None | N/A |
| C7 | GSC 2-Hop Check | Open `https://community-link-hub.pages.dev/google5e0c132c682138aa.html` | Redirects `308` → `/google5e0c132c682138aa`, returns HTTP `200` with exact line `google-site-verification: google5e0c132c682138aa.html` | None | N/A |

---

## Pack T Live Owner Checks (After Deployment)

1. **Selected vs Effective Submission Mode (T1):** Open **Settings > System & Submissions**. Confirm the readout shows **Selected**, **Effective now**, and (if Turnstile keys are absent) the reason plus the link jumping to `#environment-readiness-checklist`. Verify `/submit`, navbar, footer, and home CTA stay neutral for guests with no error wording.
2. **Email Provider Blocked (`provider_blocked`) (T2):** If a provider ever returns `401`/`403` or a blocked/suspended message, verify the red banner appears in **Settings > Email & Quotas** and the **Environment Readiness Checklist**, optional mail logs `skipped_blocked` (`provider_blocked`), email-change returns a friendly `503` (never fake `200`), switching provider opens a confirmation dialog and logs `EMAIL_PROVIDER_CHANGED` in **Audit Log**, and sending a successful test email clears the banner.
3. **Content Check & `metaKeywords` (T3):** In **Settings > General** and **Settings > SEO**, review any non-blocking **Content check** suggestions (nothing is auto-edited). When `metaKeywords` is empty, inspect page source to confirm zero `<meta name="keywords">` tag is emitted.
4. **Category Rankings & Hub Titles (T4):** On `/` and hub pages (`/platform/...`, `/category/...`), confirm only categories with `>= 1` approved group are listed (ranked descending; empty section hidden when none) and `<title>` mentions the brand name at most once.
5. **Google Verification Readiness (T5):** In **Settings > SEO**, confirm saved token is masked (first 4 characters + `••••`), edge emission source reads `settings` / `env` / `none`, and page source contains exactly one `<meta name="google-site-verification">` tag.

---

## Pack N Live Owner Checks (After Deployment & Turnstile Env Setup)

1. **Public Submission 4-State Matrix (N1b):**
   - `submissionMode = "signin"`: `/submit` requires sign-in (guests see sign-in gate).
   - `submissionMode = "closed"`: `/submit` and `POST /api/groups/submit` return closed state (`403`).
   - `submissionMode = "public"` with Turnstile keys **missing**: `/submit` shows `"Guest Submissions Unavailable"` (never misleading `"Sign In to Submit"` heading) and offers sign-in fallback; `GET /api/groups/submit` returns `Cache-Control: no-store`.
   - `submissionMode = "public"` with **all 3 Turnstile keys set and redeployed**: guest sees Turnstile widget, form stays mounted on any widget error with friendly message + **Retry verification** button, and a valid guest test submission lands as `pending` with zero fabricated owner.
2. **Turnstile Check Panel (`Settings > Submissions`):** Confirm variable status flags match Cloudflare Pages config, run **Widget test** (verifies widget renders and token is discarded), run **Secret check** (expects accepted status; `invalid-input-secret` indicates wrong key), and verify 24-hour outcome counters update after a test run.
3. **25 Default Hindi FAQs (`Settings > FAQs`) (N2 / Auto-Seed):** Open the FAQ tab as webmaster once to trigger seeding of `default-faq-001`..`default-faq-025` as **Draft** + **Enabled**. Confirm none appear on `/` or `/faq` while Draft. Select 1–2 reviewed items, click **Publish selected**, confirm the confirmation dialog counts match and the items appear on `/faq` and `/`. Delete one default FAQ and reopen **Settings > FAQs** to verify it is **automatically recreated** with its original ID and default content as **Draft** + **Enabled** (with an `FAQ Default Auto-Seed Recreated` entry in **Audit Log**), while edited defaults and custom FAQs remain untouched.
