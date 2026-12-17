# LinkCloud Account System — Spec Parity Matrix (`LOGIN_SPEC_MATRIX.md`)

**Authoritative Sources (read-only, never modified):**
- Visual & logic source of truth: `docs/spec/LinkCloud_login_System.html`
- Requirements companion: `docs/spec/LinkCloud_login_System.md`

**Canonical Production Host:** `https://community-link-hub.pages.dev`
**Firebase Auth Action URL:** `https://community-link-hub.pages.dev/acctmgmt`

> This matrix is the acceptance checklist for phases **L0–L9**. Every screen, field, label, hint, button, message text, rule, number, state, email template (all 11 in `TPL` + 3 link mails + 2 SMS events), trigger, deviation, owner override, and skipped demo-only artifact is tracked here with its status, file reference, owning phase, and verification test ID (or `BLOCKED` reason for live-only external checks).

---

## 1. Owner Override & Approved Deviations

| ID | Category | Rule / Deviation | Demo Spec | Production Implementation (Authoritative) | Owning Phase | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **OVR-01** | Owner Override | Firebase-native verify-email & reset-password links stay (no custom verify/reset token system). Link lifetime is controlled by Firebase and cannot be changed. | Mentions `5 minutes` validity + 5-min bar on verify/reset links. | **NO number of minutes or hours** appears in any UI text, email text, or policy constant for Firebase-native verify-email or reset-password links. Exact wording: `"valid for a limited time and works once"`. The 5-minute rule applies **only** to our own tokens (email change) and codes (mobile change, OTP). | L1, L4, L5 | `T-L1-02`, `T-L4-02`, `T-L5-02` |
| **OVR-02** | Owner Override | Verification notice & 4-hour unverified account cleanup wording. | `H4 = 4 * 3600e3` (4 hours). | Verify screen and verification guidance say: `"Please verify within 4 hours. Unverified accounts are removed automatically after 4 hours."` Value comes strictly from `UNVERIFIED_CLEANUP_HOURS` / `UNVERIFIED_CLEANUP_MS` in `src/lib/auth-policy.ts` and matches the cleanup job. | L1, L4 | `T-L1-01`, `T-L4-03` |
| **OVR-03** | Owner Override | Expired, used, or invalid Firebase-native links (`auth/expired-action-code`, `auth/invalid-action-code`). | Shows expired/invalid error in Phone B with `Request a new link` button. | Clear screen on `/acctmgmt` with an inline `"Send a new link"` form enforcing the 60-second cooldown and 5/hour cap via server throttle. | L5 | `T-L5-03` |
| **DEV-01** | Deviation | Firebase-native verify-email & reset-password delivery & lifetime. | Demo simulates sending `reg` and `rst` link mails inside Phone B with 5-minute TTL. | Delivered natively by Firebase Auth (`sendEmailVerification` / `sendPasswordResetEmail` / Identity Toolkit `accounts:sendOobCode`). Note: Firebase Console email templates are configured by the owner post-deploy (cannot be modified from local code). | L4, L5 | `T-L4-02`, `T-L5-01` *(live template: BLOCKED)* |
| **DEV-02** | Deviation | Gmail + password sign-in stays on Firebase client SDK. | Demo tracks 5 wrong passwords / 15-min lock on Gmail too. | Gmail + password maps `auth/too-many-requests` to a friendly message (no fake lockout). The durable 15-minute lock (5 wrong passwords in 15 min) applies to every **server-mediated** route (username/mobile password login, OTP, forgot flows). | L3 | `T-L3-02`, `T-L3-03` |
| **DEV-03** | Deviation | Anti-enumeration wording on Forgot Password & Forgot Username. | Demo `forgotSent` shows masked email `mk(A.fe)`. | Generic response never reveals whether an account exists and displays **no partial email**. Keeps the demo's 3-step `"Check your email"` layout and 60s resend countdown. | L5, L6 | `T-L5-02`, `T-L6-01` |
| **DEV-04** | Deviation | Mail retry cadence (demo vs Cloudflare Worker cron). | Attempt 1 immediate; retries spaced `30s` (`3e4`), max 3 attempts. | Attempt 1 immediate; retries 2–3 (max 3 total) execute from the Cloudflare Cleanup Scheduler Worker (`artifacts/linkcloud/workers/cleanup-scheduler/wrangler.toml`) on `*/15 * * * *` (minimum spacing `15 minutes`, `MAIL_RETRY_INTERVAL_MINUTES = 15`). Manual `Retry now` available anytime. | L1, L8 | `T-L8-04`, `test-cleanup-scheduler` |
| **DEV-05** | Deviation | Gmail local-part underscore compatibility & `+` alias normalization. | Demo `GM = /^(?!.*\.\.)[a-z0-9][a-z0-9.]{4,28}[a-z0-9]@gmail\.com$/i` (no `_`, no `+`). | Gmail strictly forbids `_` and `+` for personal addresses; wait — check existing LinkCloud policy (`auth-policy.ts:126` allowed `_` historically). Reconciled to `auth-policy.ts` strict Gmail (6–30 chars, no leading/trailing/consecutive dots; `canonicalGmailKey` strips dots and `+tag`). Documented in `auth-policy.ts` & tests. | L1 | `T-L1-01` |
| **DEV-06** | Deviation | Moderation reason minimum length (`5` vs `10`). | Demo checks reason length `>= 5`. | LinkCloud keeps the stricter `MODERATION_REASON_MIN_LENGTH = 10` (already verified by `test-settings-registry.cjs:372-374`) across client, Node dev API, and Cloudflare Functions to avoid weakening audit accountability. | L1, L8 | `test-settings-registry` |
| **DEV-07** | Deviation | Identity reconciliation vs prior `F4`/`D1`. | Separate immutable `username` (`genUser`) **plus** Account ID. | Per owner mandate ("demo wins"), `username` is added as a separate immutable handle (atomic `usernameRegistry/{username}`), while `accountUid` remains the permanent Account ID (`UID: <accountUid>`). Legacy `accountUid` login remains accepted as a fallback behind `usernameRegistry` for existing users until backfilled. | L2 | `T-L2-01`..`T-L2-05` |

---

## 2. Policy Numbers & Validation Rules (`src/lib/auth-policy.ts`)

| ID | Category | Demo Spec Item | Value / Formula | Status | Current File:Line | Owning Phase | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **POL-01** | Policy | Unverified account auto-cleanup (`H4`) | `4` hours (`4 * 60 * 60 * 1000` ms) | **DONE** | `src/lib/auth-policy.ts:36-38` | L1 | `test-policy-l1` (`17/17`) |
| **POL-02** | Policy | Resend cooldown (`CD`) | `60` seconds (`60 * 1000` ms) | **DONE** | `src/lib/auth-policy.ts:41-42` | L1 | `test-policy-l1` (`17/17`) |
| **POL-03** | Policy | Own token & OTP validity (`LNK`) | `5` minutes (`5 * 60 * 1000` ms) — email change link, mobile change OTP, login OTP **only** | **DONE** | `src/lib/auth-policy.ts:27-28,63-64` | L1 | `test-policy-l1` (`17/17`) |
| **POL-04** | Policy | Hourly request cap (`rate(k)`) | `5` per `1` hour (`60 * 60 * 1000` ms); prefixes `reg`, `rst`, `rstc`, `fu`, `chg`, `mchg`, `lotp`, `vrf` | **DONE** | `src/lib/auth-policy.ts:43-44`, `src/lib/auth-throttle.ts:12` | L1 | `test-policy-l1`, `T-L3-06` |
| **POL-05** | Policy | Sign-in failure lockout (server-mediated) | `5` wrong passwords in `15` min -> lock `15` min (`900000` ms) | **DONE** | `src/lib/auth-policy.ts:47-51` | L1, L3 | `T-L3-02`..`T-L3-04` |
| **POL-06** | Policy | OTP code length & wrong-code lock | `6` digits; `5` wrong codes lock pending OTP | **DONE** | `src/lib/auth-policy.ts:62,65` | L1, L3 | `test-policy-l1` |
| **POL-07** | Policy | Deletion rejection cooldown | `7` days (`7 * 24 * 60 * 60 * 1000` ms) | **DONE** | `src/lib/auth-policy.ts:85-86` | L1 | `test-policy-l1`, `T-L7-11` |
| **POL-08** | Policy | Mail retry count & interval | Max `3` attempts; `15` min interval (see `DEV-04`) | **DONE** | `src/lib/auth-policy.ts:118-120` | L1 | `test-policy-l1`, `test-mail-core-f2` |
| **POL-09** | Policy | Suspension duration presets (`DURS`) | `24 hours`, `7 days`, `30 days`, `90 days` | **DONE** | `src/lib/auth-policy.ts:98-103` | L1, L8 | `test-policy-l1`, `T-L8-06` |
| **POL-10** | Policy | Moderation policies (`POL`) | `Terms of Service`, `Community Guidelines`, `Platform policies` | **DONE** | `src/lib/auth-policy.ts:90-94` | L1, L8 | `test-policy-l1`, `T-L8-06` |
| **POL-11** | Policy | Full name rule (`NM`) | 2–60 chars, Unicode letters/marks/spaces/`.'’-`, stored trimmed UPPERCASE | **DONE** | `src/lib/auth-policy.ts:76-77` | L1 | `test-policy-l1` |
| **POL-12** | Policy | Gmail rule (`GM`) & canonical key (`gk`) | `@gmail.com`, 6–30 local chars, no leading/trailing/`..` dots, no `+tag`; `gk` strips `.` & `+tag` | **DONE** | `src/lib/auth-policy.ts:187-292` | L1 | `test-policy-l1`, `T-L3-08` |
| **POL-13** | Policy | Indian mobile (`IN`), format `fmtP`, mask `mp` | `/^[6-9]\d{9}$/`; `+91 XXXXX XXXXX`; `+91 ******XXXX` | **DONE** | `src/lib/group-validation.ts`, `src/lib/utils.ts` | L1 | `test-policy-l1` |
| **POL-14** | Policy | Username regex (`UN`) & generator (`genUser`) | `/^[a-z][a-z0-9_]{3,23}$/`; lower alnum from name max 14 (or `user`), prefix `u` if leading digit, + 4 crypto-random digits | **DONE** | `src/lib/auth-policy.ts:78-81`, `src/server/username-core.ts` | L1, L2 | `T-L2-01`..`T-L2-03` |
| **POL-15** | Policy | DOB age range | Min `18`, max `120` years, not in future | **DONE** | `src/lib/auth-policy.ts:74-75` | L1 | `test-policy-l1` |
| **POL-16** | Policy | Password rules & strength meter (`lv`) | 8+ chars, upper, lower, number, special; block common & `/(.)\1{3}/i` & name/email/username >=4 substrings; 4-level meter (`Not set` 0%, `Weak` 33%, `Medium` 66%, `Strong` 100%) | **DONE** | `src/lib/auth-policy.ts`, `src/components/auth/PasswordStrengthMeter.tsx` | L1, L4 | `test-policy-l1`, `T-L5-04`, `T-L7-10` |
| **POL-17** | Policy | Password reset recent window (`passwordUpdatedAt`) | `2` minutes (`2 * 60 * 1000` ms) | **DONE** | `src/lib/auth-policy.ts:70-71` | L1, L5 | `T-L6-03` |
| **POL-18** | Policy | Template length limits & avatar max size | Subject `1..150`, body `1..6000`; avatar `1 MB` (`1048576` bytes), PNG/JPG/WebP, 6 preset colors | **DONE** | `src/lib/auth-policy.ts:121-122,135-148` | L1 | `test-policy-l1`, `test-email-design-f3` |
| **POL-19** | Policy | Email-change reconcile threshold | `30` seconds (`30 * 1000` ms) stuck in `processing` | **DONE** | `src/lib/auth-policy.ts:126-127` | L1, L7 | `test-policy-l1`, `T-L7-06` |
| **POL-20** | Policy | Duplicate literal static guard | Zero duplicate numeric policy literals outside `auth-policy.ts`; zero min/hour numbers on Firebase-native verify/reset flows | **DONE** | `scripts/test-policy-l1.cjs` | L1 | `test-policy-l1` (`17/17`) |

---

## 3. Auth Screens, Fields, Labels, Hints, Buttons & States

### 3.1 Sign In (`A.view === 'login'` -> `/login`)

| ID | Element | Demo Exact Spec | Status | Current File:Line | Owning Phase | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SCR-L-01** | Heading & subtitle | `Welcome Back` / `Sign in with your username, Gmail address or mobile number.` | **DONE** | `src/pages/login.tsx` | L3 | `T-L5-01`, `test-auth-responsive-a11y-l9` |
| **SCR-L-02** | Identifier field + smart badge | Label `Username, Gmail or mobile *`, placeholder `username, Gmail or mobile number`, `autocomplete="username"`. Live badge: `Mobile detected` (shows `+91`, `inputMode="numeric"`, strips leading `+91`/`91`, caps 10 digits), `Gmail mode` (contains `@`), `Username mode` (other). | **DONE** | `src/components/auth/SmartIdentifierInput.tsx`, `src/pages/login.tsx` | L2, L3 | `T-L5-01`, `test-auth-responsive-a11y-l9` |
| **SCR-L-03** | Password field + link | Label `Password *`, placeholder `Enter your password`, `autocomplete="current-password"`, show/hide toggle, link `Forgot Password?`. | **DONE** | `src/pages/login.tsx` | L3 | `test-auth-responsive-a11y-l9` |
| **SCR-L-04** | Primary submit button | `Sign In with Password` (disabled until both identifier & password non-empty). Gmail uses Firebase client SDK; username/mobile uses `/api/auth/mobile-password-login`. | **DONE** | `src/pages/login.tsx`, `functions/api/auth/mobile-password-login.ts` | L2, L3 | `T-L5-01`, `test-auth-responsive-a11y-l9` |
| **SCR-L-05** | Secondary OTP button | `Send Mobile OTP` — **hidden** unless mobile mode detected, disabled until valid 10-digit Indian mobile, respects `siteSettings.mobileOtpLoginEnabled`. | **DONE** | `src/pages/login.tsx` | L3 | `test-auth-responsive-a11y-l9` |
| **SCR-L-06** | Footer link | `Don’t have an account? Create Account` -> `/register`. | **DONE** | `src/pages/login.tsx` | L3 | `test-auth-responsive-a11y-l9` |
| **SCR-L-07** | Banned blocked state | `Account permanently banned` / `Your account was permanently banned after an administrative review. Reference ID <id>. Appeal reference <appeal>. To appeal, use the official LinkCloud support channel.` | **DONE** | `src/lib/auth-policy.ts`, `src/pages/login.tsx` | L3 | `T-L3-07`, `T-L5-01` |
| **SCR-L-08** | Suspended blocked state | `Account temporarily suspended` / `Your account is suspended until <date> (<dur>). Reason: <reason>. Do not create another account to bypass a suspension.` | **DONE** | `src/lib/auth-policy.ts`, `src/pages/login.tsx` | L3 | `T-L3-07`, `T-L5-01` |
| **SCR-L-09** | Deleted blocked state | `Account deleted` / `Your LinkCloud account was permanently deleted after your request was approved by the Webmaster.` | **DONE** | `src/lib/auth-policy.ts`, `src/contexts/AuthContext.tsx` | L3 | `T-L3-07`, `T-L6-05` |
| **SCR-L-10** | Locked blocked state | `Account temporarily locked` / `Too many wrong passwords. Try again in <mm:ss> or reset your password.` (keyed by identifier + IP bucket; Webmaster can unlock). | **DONE** | `src/lib/auth-throttle.ts`, `functions/api/admin/users/unlock-throttle.ts` | L3 | `T-L3-02`..`T-L3-04`, `T-L3-07` |
| **SCR-L-11** | Wrong credentials message | One generic message for unknown username/mobile or wrong password; never exposes email to client. | **DONE** | `functions/api/auth/mobile-password-login.ts`, `src/server/auth-api.ts` | L2 | `T-L6-04`, `test-registration-security` |
| **SCR-L-12** | Prompt session termination | Status listener in `AuthContext` + server `validSince` / `revokeRefreshTokens` immediately ends sessions of banned/suspended/deleted users and cancels pending email/mobile changes. | **DONE** | `src/contexts/AuthContext.tsx`, `functions/api/admin/users/status.ts`, `src/server/admin-api.ts` | L3 | `T-L6-05`, `T-L8-03` |

### 3.2 Enter OTP (`A.view === 'otpLogin'` -> `/login` OTP state)

| ID | Element | Demo Exact Spec | Status | Current File:Line | Owning Phase | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SCR-O-01** | Heading & subtitle | `Enter OTP` / `We sent a 6-digit code by SMS to +91 XXXXX XXXXX. Enter it to sign in without a password.` | **DONE** | `src/pages/login.tsx` | L3 | `T-L5-02` |
| **SCR-O-02** | OTP input | Label `6-digit OTP *`, `inputMode="numeric"`, `maxLength={6}`, `autocomplete="one-time-code"`, placeholder `123456`. | **DONE** | `src/pages/login.tsx` | L3 | `T-L5-02`, `test-auth-responsive-a11y-l9` |
| **SCR-O-03** | Expiry countdown & expired alert | `Expires in mm:ss` (`OTP_TTL_MS` = 5 min). On expiry: `OTP expired` / `The code was valid for 5 minutes. Send a new one.` | **DONE** | `src/pages/login.tsx` | L3 | `T-L5-02` |
| **SCR-O-04** | Buttons & footer | `Verify and Sign In`, `Resend OTP` (`(60s)` cooldown), footer `Use password instead`. | **DONE** | `src/pages/login.tsx` | L3 | `T-L5-02` |
| **SCR-O-05** | SMS quota / billing disclosure | Honest notice in Webmaster Readiness panel explaining Firebase Phone Auth free-tier daily SMS limit (10 SMS/day) & Blaze billing for higher volume. | **DONE** | `src/lib/readiness.ts`, `src/pages/admin-settings.tsx` | L3 | `T-L8-01`, `T-L8-08`, `test-readiness-and-submission-f1` |

### 3.3 Create Account (`A.view === 'signup'` -> `/register`)

| ID | Element | Demo Exact Spec | Status | Current File:Line | Owning Phase | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SCR-R-01** | Heading & subtitle | `Create an Account` / `Join LinkCloud to manage your account securely.` | **DONE** | `src/pages/register.tsx` | L4 | `test-auth-responsive-a11y-l9` |
| **SCR-R-02** | Full name | Label `Full name *`, `autocomplete="name"`, `autoCapitalize="characters"`, `maxLength={60}`, stored trimmed UPPERCASE. | **DONE** | `src/pages/register.tsx` | L4 | `test-auth-responsive-a11y-l9` |
| **SCR-R-03** | Date of birth | Label `Date of birth *`, hint `(min 18 yrs)`, `autocomplete="bday"`, min age `MIN_ACCOUNT_AGE_YEARS` from `auth-policy.ts`. | **DONE** | `src/pages/register.tsx` | L4 | `T-L5-04`, `test-responsive-matrix-f7` |
| **SCR-R-04** | Gmail address | Label `Gmail address *`, hint `@gmail.com only`, `autocomplete="email"`. | **DONE** | `src/pages/register.tsx` | L4 | `T-L3-08`, `test-auth-responsive-a11y-l9` |
| **SCR-R-05** | Mobile number | Label `Mobile number *`, hint `10 digits (India)`, `+91` prefix, 10 digits, `inputMode="numeric"`. | **DONE** | `src/pages/register.tsx` | L4 | `test-auth-responsive-a11y-l9` |
| **SCR-R-06** | Password + strength meter | Label `Password *`, `autocomplete="new-password"`, placeholder `Min 8 characters`, shared meter (`Strength: Not set/Weak/Medium/Strong` + 5 rule chips). | **DONE** | `src/pages/register.tsx`, `src/components/auth/PasswordStrengthMeter.tsx` | L4 | `T-L5-04`, `test-auth-responsive-a11y-l9` |
| **SCR-R-07** | Confirm password | Label `Confirm password *`, `autocomplete="new-password"`, placeholder `Repeat password`. | **DONE** | `src/pages/register.tsx` | L4 | `test-auth-responsive-a11y-l9` |
| **SCR-R-08** | Terms checkbox & CMS legal modals | `I agree to the Privacy Policy and Terms & Conditions of LinkCloud.` — gates `Create Account` button. Clicking either opens inline modal fetching **published CMS page** (`/api/cms/pages`, NO `"Demo text"`). | **DONE** | `src/pages/register.tsx` | L4 | `T-L5-04`, `test-auth-responsive-a11y-l9` |
| **SCR-R-09** | Submit & footer | `Create Account`; footer `Already have an account? Sign in`. | **DONE** | `src/pages/register.tsx` | L4 | `test-auth-responsive-a11y-l9` |
| **SCR-R-10** | Refuse banned/suspended re-registration | Server refuses registration with Gmail (exact or canonical `gk`) or mobile of a **banned OR suspended** account. | **DONE** | `functions/api/auth/provision-user.ts`, `src/server/auth-api.ts` | L3 | `test-registration-security` (`13/13`), `T-L8-03` |
| **SCR-R-11** | Atomic `username` creation | Generates unique `username` via `genUser` + atomic `usernameRegistry/{username}` (`exists=false` precondition), stores on `users/{uid}`, rolls back on failure. | **DONE** | `src/server/username-core.ts`, `functions/api/auth/provision-user.ts` | L2 | `T-L2-01`..`T-L2-05` |

### 3.4 Verify Email (`A.view === 'verify'` -> `/verify-email`)

| ID | Element | Demo Exact Spec (with `OVR-01`/`OVR-02`) | Status | Current File:Line | Owning Phase | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SCR-V-01** | Heading & subtitle | `Verify your email` / `We sent a link to <email>. Your dashboard unlocks after you confirm it.` | **DONE** | `src/pages/verify-email.tsx` | L4 | `T-L4-01`, `test-auth-responsive-a11y-l9` |
| **SCR-V-02** | 3-step tracker | `Account created` (done), `Open the link in your email` / `Email verified`, `Tap Refresh verification status`. | **DONE** | `src/pages/verify-email.tsx` | L4 | `test-auth-responsive-a11y-l9` |
| **SCR-V-03** | Validity & 4h cleanup notice (`OVR-01`, `OVR-02`) | Link is `valid for a limited time and works once` (NO minute/hour count on link, NO countdown bar!). Notice: `Please verify within 4 hours. Unverified accounts are removed automatically after 4 hours.` | **DONE** | `src/pages/verify-email.tsx`, `src/lib/auth-policy.ts` | L4 | `T-L4-01`, `test-policy-l1` |
| **SCR-V-04** | Change-email-before-verify | **Checked demo HTML (`A.view==='verify'`):** Demo does **NOT** provide a change-email-before-verify button (users log out or wait for 4h cleanup). Preserved as not included. | skipped (not in demo) | `docs/spec/LinkCloud_login_System.html` | L4 | `SKP-12` |
| **SCR-V-05** | Buttons | `Refresh verification status`, `Resend link` (`RESEND_COOLDOWN_SEC` = 60s, `5/hr` cap), `Log out`. | **DONE** | `src/pages/verify-email.tsx`, `functions/api/auth/security-event.ts` | L1, L4 | `T-L4-01`, `T-L6-02` |
| **SCR-V-06** | Welcome email trigger | `Registration Successful` (`reg`) sent **once** after email is verified (`idempotencyKey: reg:${uid}`) including immutable `username`. | **DONE** | `functions/api/auth/security-event.ts`, `src/server/auth-api.ts` | L2, L4 | `test-account-flows-f4`, `T-L7-01`..`T-L7-02` |
| **SCR-V-07** | 4h cleanup job | Scheduled `*/15 * * * *` Worker calls `/api/admin/cleanup-unverified`; deletes unverified accounts older than `UNVERIFIED_CLEANUP_MS` (`4h`) including `usernameRegistry`. | **DONE** | `functions/api/admin/cleanup-unverified.ts`, `src/server/admin-api.ts`, `workers/cleanup-scheduler/wrangler.toml` | L2, L4 | `T-L8-02`, `test-cleanup-scheduler` (`4/4`) |

### 3.5 Forgot Password, Reset & Confirmation (`forgot`, `forgotSent`, `/acctmgmt`)

| ID | Element | Demo Exact Spec (with `OVR-01`/`OVR-03`/`DEV-03`) | Status | Current File:Line | Owning Phase | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SCR-FP-01** | Reset Password screen | `Reset Password` / subtitle; smart identifier input (`Username, Gmail or mobile *`) with live hint badge; button `Send Reset Link`; footer `Forgot username? · Back to sign in`. | **DONE** | `src/pages/login.tsx`, `src/components/auth/SmartIdentifierInput.tsx` | L2, L5 | `T-L5-02`, `test-auth-responsive-a11y-l9` |
| **SCR-FP-02** | Server-throttled native reset send | Server resolves Gmail/username/mobile (never exposes email to client), enforces durable `60s` cooldown + `5/hr` cap (identifier + IP), dispatches genuine Firebase-native reset email via Identity Toolkit `accounts:sendOobCode` (`PASSWORD_RESET`). | **DONE** | `functions/api/auth/request-password-reset.ts`, `src/server/auth-api.ts` | L5 | `T-L2-16`, `T-L6-03` |
| **SCR-FP-03** | Check your email (`forgotSent`) | `Check your email`; anti-enumeration generic wording (NO partial email!); 3 steps; `valid for a limited time and works once` (NO `"5 minutes"`); `Resend link` with 60s cooldown; `Back to sign in`. | **DONE** | `src/pages/login.tsx` | L5 | `T-L5-02`, `test-auth-responsive-a11y-l9` |
| **SCR-FP-04** | Set a new password (`/acctmgmt`) | `Set a new password` / `Choose a strong password you have not used here before.`; `New password *` (`autocomplete="new-password"`) + shared strength meter + `Confirm password *`; `Update Password`. | **DONE** | `src/pages/acctmgmt.tsx`, `src/lib/firebase-action-handler.ts` | L5 | `T-L4-03`, `test-acctmgmt-auth-handler` (`15/15`) |
| **SCR-FP-05** | Expired / invalid link screen (`OVR-03`) | Clear screen for `auth/expired-action-code` and `auth/invalid-action-code` on **both** reset and verify links, with inline **`Send a new link`** form enforcing 60s cooldown + 5/hr cap. | **DONE** | `src/pages/acctmgmt.tsx` | L5 | `T-L4-03`, `test-auth-responsive-a11y-l9` |
| **SCR-FP-06** | Post-reset confirmation & session revocation | After `confirmPasswordReset`: call server endpoint that verifies `accounts:lookup` `passwordUpdatedAt` within last `2` minutes (`PASSWORD_RESET_RECENT_WINDOW_MS`), revokes all refresh tokens (`validSince`), clears lockouts, rate-limits, sends `reset` email idempotently per `(uid, passwordUpdatedAt)`. Show `sign in with your new password` message. | **DONE** | `functions/api/auth/password-reset-confirmed.ts`, `src/server/auth-api.ts`, `src/lib/firebase-action-handler.ts` | L5 | `T-L4-02`, `T-L6-03` |

### 3.6 Forgot Username (`forgotUser`, `unameSent`)

| ID | Element | Demo Exact Spec (with `DEV-03`) | Status | Current File:Line | Owning Phase | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SCR-FU-01** | Forgot Username screen | `Forgot Username` / `Enter your registered Gmail address or mobile number and we will email your sign-in details to the registered email.`; smart identifier field + badge; `Email My Sign-in Details`; `Back to sign in`. | **DONE** | `src/pages/login.tsx` | L6 | `T-L5-02`, `test-auth-responsive-a11y-l9` |
| **SCR-FU-02** | Check your email (`unameSent`) | Generic anti-enumeration success screen (no partial email leaked). | **DONE** | `src/pages/login.tsx` | L6 | `T-L5-02` |
| **SCR-FU-03** | Server endpoint | Durable per-identifier (email/mobile) **AND** per-IP `5/hr` + `60s` limits; generic success always; sends `username` template **only** to **verified AND active** accounts; includes `username` (immutable handle), `userId` (`accountUid`), masked mobile, IST recovery date/time. | **DONE** | `functions/api/auth/recover-username.ts`, `src/server/auth-api.ts` | L6 | `T-L6-01`, `T-L3-05`..`T-L3-06` |

### 3.7 Account Dashboard & Modals

| ID | Element | Demo Exact Spec | Status | Current File:Line | Owning Phase | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SCR-D-01** | Profile tab identity | Avatar, uppercase name, `USER` badge, **`Username @<username>, also a sign-in ID`**, `UID: <accountUid>` with copy button (`Account ID copied`), `Email address` (`Verified` + `Change Email`), `Mobile number` (`Verified`/`Not verified` + `Update Mobile`), `Profile details` (`X/9 complete` progress bar + `Edit Profile`). | **DONE** | `src/components/dashboard/tabs/ProfileTab.tsx` | L2 | `test-identity-l2`, `compile_applet` |
| **SCR-D-02** | Lazy username backfill | `POST /api/auth/ensure-username` (authenticated, idempotent) called on sign-in & profile load; also lazy backfill during server login if missing. | **DONE** | `functions/api/auth/ensure-username.ts`, `src/server/auth-api.ts`, `src/contexts/AuthContext.tsx` | L2 | `T-L2-04`..`T-L2-05`, `T-L2-16`, `T-L6-05` |
| **SCR-D-03** | Change Email modal | Current email + `Verified`; `New Gmail address`, `Confirm new Gmail address`, `Current password`; `Send Verification Link`. Waiting panel: `Check your Gmail`, 3 steps, **5-min countdown + `<progress>` bar**, `Keep this window open` warning, `Resend email` (60s), `Use a different email`, `Cancel request`. States: `expired`, `failed` (`address_taken`), `processing`, and **`Email Sync Pending`** offline banner. Cancel on close/sign-out/button. `email` mail sent to **BOTH** new and old addresses. | **DONE** | `src/components/dashboard/ChangeEmailModal.tsx`, `functions/api/email-change/verify.ts` | L7 | `T-L7-06`, `T-L7-08`, `test-email-change-regression` (`14/14`) |
| **SCR-D-04** | Change Mobile modal | `Update Mobile Number` / `Verify Mobile Number`; current mobile; `Mobile number *` (`+91`), `Confirm mobile number *`, `Current password *`, `Send OTP Code`. Waiting panel: 5-min countdown + `<progress>` bar, `6-digit code *` (`autocomplete="one-time-code"`), `Verify Code`, `Keep this window open`, `Resend code` (60s), `Cancel request`. Cancel on close & session end. `mobile` mail sent **only when number really changed**. | **DONE** | `src/components/dashboard/VerifyPhoneModal.tsx`, `functions/api/profile/sync-phone.ts` | L7 | `T-L7-09` |
| **SCR-D-05** | Change Password | Current password re-check, shared validator + strength meter, `pwupd` email sent **once per change** with `deviceName` & `browserName`. | **DONE** | `src/components/dashboard/tabs/SecurityTab.tsx`, `functions/api/auth/security-event.ts` | L7 | `T-L7-03`, `T-L7-04`, `T-L7-10` |
| **SCR-D-06** | Delete Account request | Current password confirmation, optional reason (max 200), confirmation checkbox (`I understand that an approved deletion is permanent.`), status card (`pending` or `rejected` with reason, next steps, 7-day cooldown). Account stays active until Webmaster decision. `del` mail ONLY after verified deletion; `delrej` on reject with reason & next steps. | **DONE** | `src/components/dashboard/AccountSecuritySection.tsx`, `functions/api/admin/users/{delete,reject-deletion}.ts` | L7 | `T-L7-11`, `T-L8-04`, `T-L8-05` |
| **SCR-D-07** | Activity tab | `Activity` / `Recent Security & Sign-In Activity` reads authenticated, self-only `GET /api/auth/activity` (`auth_event_logs`, newest first, with `deviceName`/`browserName` & outcome badge) alongside account milestones timeline. | **DONE** | `src/components/dashboard/tabs/ActivityTab.tsx`, `functions/api/auth/activity.ts`, `src/lib/auth-logger.ts` | L7 | `T-L7-07`, `T-L7-12` |
| **SCR-D-08** | Reconcile jobs (4 failure cases) | (1) Firestore write fails after Auth email update (`processing` > 30s -> reconcile from `accounts:lookup` + dual `email` mail); (2) Deletion fails -> request stays `pending`, zero `del` mail; (3) Token revoked after email change -> `/api/email-change/session-refresh`; (4) Provider failure -> `mail_logs` shows `failed` / `retry`, manual `Retry now`. | **DONE** | `functions/api/email-change/verify.ts`, `functions/api/admin/cleanup-unverified.ts`, `src/server/admin-api.ts` | L7 | `T-L7-06`, `T-L8-02`, `test-email-change-regression` |

### 3.8 Webmaster Console

| ID | Element | Demo Exact Spec | Status | Current File:Line | Owning Phase | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SCR-W-01** | Users list & identity | Shows both `@username` and `UID: <accountUid>` (search, table, inspector, CSV). | **DONE** | `src/pages/admin-users.tsx` | L2 | `T-L8-06`, `test-location-and-filters` (`8/8`) |
| **SCR-W-02** | Username backfill & reissue | Webmaster-only `POST /api/admin/users/backfill-usernames` (`dryRun` / `apply`) & `POST /api/admin/users/reissue-username` — both with `audit_logs` & UI modals. | **DONE** | `functions/api/admin/users/{backfill-usernames,reissue-username}.ts`, `src/server/admin-api.ts`, `src/pages/admin-users.tsx` | L2 | `T-L2-06`..`T-L2-11`, `T-L2-16`, `T-L8-06` |
| **SCR-W-03** | Unlock login throttle | Webmaster-only `POST /api/admin/users/unlock-throttle` (clears lock doc for uid / all indexed IP buckets) with `audit_logs` + button in Users screen. | **DONE** | `functions/api/admin/users/unlock-throttle.ts`, `src/server/admin-api.ts`, `src/pages/admin-users.tsx` | L3 | `T-L3-04`, `T-L2-16`, `T-L8-06` |
| **SCR-W-04** | Suspend modal & API | Durations `24 hours`, `7 days`, `30 days`, `90 days` + policy picker (`POL`) + reason. Revokes refresh tokens (`validSince`), cancels pending email change, writes `audit_logs`, sends `susp` email. | **DONE** | `src/pages/admin-users.tsx`, `functions/api/admin/users/status.ts`, `src/server/admin-api.ts` | L8 | `T-L8-03`, `T-L8-06`, `test-settings-registry` |
| **SCR-W-05** | Ban modal & API | Policy picker + reason + confirmation checkbox -> generates `DEC-...` decision ID & `APL-...` appeal reference; revokes refresh tokens; records `bannedEmails`/`bannedPhones`; writes `audit_logs`; sends `ban` email. | **DONE** | `src/pages/admin-users.tsx`, `functions/api/admin/users/status.ts`, `src/server/admin-api.ts` | L8 | `T-L8-03`, `T-L8-06` |
| **SCR-W-06** | Reactivate & auto-end of suspension | Manual reactivate + automatic end of suspension in **scheduled sweep AND lazy check at sign-in AND session guard (`check_suspension`)**; sends `react` email with `AUTO-<id>`. | **DONE** | `functions/api/admin/cleanup-unverified.ts`, `functions/api/auth/{mobile-password-login,security-event}.ts`, `src/contexts/AuthContext.tsx` | L8 | `T-L6-02`, `T-L8-02` |
| **SCR-W-07** | Templates studio | Per-template on/off switch (disabled logs `"Notification \"<name>\" is turned off by the Webmaster. Email not sent."` with status `disabled`); edit subject & body; required vars enforced; HTML & plain-text preview; restore default; send test to **Webmaster's own address only** (`[TEST]`). | **DONE** | `src/components/admin/EmailTemplatesStudio.tsx`, `src/lib/managed-email-dispatch.ts` | L8 | `T-L8-09`, `test-email-design-f3` |
| **SCR-W-08** | Email monitor | Displays statuses `queued`, `processing`, `retry`, `sent`, `failed`, `disabled` (plus `skipped` & webhook states), attempts count (`Attempt X/Y`), `nextRetryAt`, and per-row `Retry now` + header `Process Retry Queue` (`POST /api/admin/mail/retry`). | **DONE** | `src/pages/admin-notifications.tsx`, `src/lib/mail-core.ts`, `functions/api/admin/mail/retry.ts`, `src/server/mail-api.ts` | L8 | `T-L8-02`, `T-L8-07`, `test-mail-core-f2` |

---

## 4. All 11 Managed Email Templates (`TPL`), 3 Link Mails, Footer & 2 SMS

### 4.1 Managed Templates (`src/lib/email-design.ts`)

| ID | Key | Name | Tone / Icon | Demo CTA Button | Status / Diff vs Demo | Trigger | Owning Phase | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **EML-01** | `reg` | Registration Successful | `ok` / `check` | `Sign in to LinkCloud` | **DONE** — exact (only template with CTA -> `/login`) | Once after email verified (`reg:${uid}`) | L2, L4, L8 | `T-L7-01`, `T-L7-02`, `T-L7-05` |
| **EML-02** | `email` | Email Address Updated | `ok` / `mail` | *(none)* | **DONE** — exact (extra CTA removed) | After email change verified; sent to **BOTH** `newEmail` & `oldEmail` | L7, L8 | `T-L7-01`, `T-L7-05` |
| **EML-03** | `mobile` | Mobile Number Updated | `ok` / `phone` | *(none)* | **DONE** — exact | After mobile OTP verified **only when number really changed** | L7, L8 | `T-L7-01`, `T-L7-05` |
| **EML-04** | `reset` | Password Reset Successful | `sec` / `key` | *(none)* | **DONE** — exact (extra CTA removed) | After password reset verified (`passwordUpdatedAt` <= 2 min, idempotent) | L5, L8 | `T-L6-03`, `T-L7-01`, `T-L7-05` |
| **EML-05** | `username` | Username Recovery | `sec` / `user` | *(none)* | **DONE** — exact (extra CTA removed) | Forgot Username for verified & active account (IST time, masked mobile) | L6, L8 | `T-L6-01`, `T-L7-01`, `T-L7-05` |
| **EML-06** | `del` | Account Deleted | `neu` / `info` | *(none)* | **DONE** — exact | Only after Auth + Firestore deletion succeeds | L7, L8 | `T-L7-01`, `T-L7-05`, `T-L8-04` |
| **EML-07** | `pwupd` | Password Updated | `sec` / `shield` | *(none)* | **DONE** — exact (no CTA; `"reply directly to this email."` verified; HTML escaped) | After password change (with `deviceName`, `browserName`, once per change) | L7, L8 | `T-L7-03`, `T-L7-04`, `T-L7-05` |
| **EML-08** | `delrej` | Deletion Request Rejected | `warn` / `alert` | *(none)* | **DONE** — exact (extra CTA removed) | When Webmaster rejects deletion request (with `rejectionReason` & `nextSteps`) | L7, L8 | `T-L7-01`, `T-L7-05`, `T-L8-05` |
| **EML-09** | `susp` | Account Temporarily Suspended | `warn` / `alert` | *(none)* | **DONE** — exact (extra CTA removed) | When Webmaster suspends user | L8 | `T-L7-01`, `T-L7-05`, `T-L8-03` |
| **EML-10** | `ban` | Account Permanently Banned | `err` / `x` | *(none)* | **DONE** — exact (extra CTA removed) | When Webmaster bans user (`DEC-...`, `APL-...`) | L8 | `T-L7-01`, `T-L7-05`, `T-L8-03` |
| **EML-11** | `react` | Account Reactivated | `ok` / `check` | *(none)* | **DONE** — exact (extra CTA removed) | Manual reactivate or auto-expiry (`AUTO-<id>`) | L8 | `T-L7-01`, `T-L7-05`, `T-L8-02` |
| **EML-F** | `FOOT` | Standard 9-line footer | — | — | **DONE** — verified with `https://community-link-hub.pages.dev` & zero `linkcloud.in` | All managed emails (`14` HTML/TXT previews rendered) | L8 | `T-L7-05`, `test-email-design-f3` (`20/20`) |

### 4.2 Action Link Mails & SMS

| ID | Channel | Demo Kind / Subject | Production Delivery & Wording | Status | Current File:Line | Owning Phase | Test ID |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **LNK-01** | Email | `reg` — `Verify your LinkCloud email` | Firebase-native (`sendEmailVerification`). Template configured by owner in Firebase Console using `OVR-01` (`valid for a limited time and works once`) + `OVR-02` (`Please verify within 4 hours...`). | **BLOCKED** (owner Console step; `DEV-01`) | `src/lib/auth.ts`, `docs/OWNER_SETUP.md` | L4, L9 | `BLOCKED` (live Firebase Console) |
| **LNK-02** | Email | `rst` — `Reset your LinkCloud password` | Firebase-native (`accounts:sendOobCode` `PASSWORD_RESET` / `sendPasswordResetEmail`). Template configured by owner in Firebase Console using `OVR-01` (`valid for a limited time and works once`). | **DONE** (server dispatch) / **BLOCKED** (live template; `DEV-01`) | `functions/api/auth/request-password-reset.ts`, `docs/OWNER_SETUP.md` | L5, L9 | `T-L6-03` *(template: BLOCKED)* |
| **LNK-03** | Email | `chg` — `Confirm your new LinkCloud email` | Custom server-signed token link (`/acctmgmt?mode=verifyAndChangeEmail&...`), **5-minute single-use TTL** (`TOKEN_TTL_MINUTES`). Delivered via `mail-core.ts` (Mailjet/Resend). | **DONE** | `src/lib/email-templates.ts`, `functions/api/email-change/{request,resend}.ts` | L1, L7 | `test-email-change-regression` (`14/14`) |
| **SMS-01** | SMS | Login OTP (6-digit code) | Firebase Phone Auth (invisible reCAPTCHA). 6 digits, 5-min expiry notice on UI, 60s resend cooldown, 5/hr cap. | **DONE** (UI & guard) / **BLOCKED** (live SMS) | `src/pages/login.tsx`, `src/lib/auth.ts` | L3 | `T-L5-02` *(live SMS: BLOCKED)* |
| **SMS-02** | SMS | Mobile change / verify OTP (6-digit code) | Firebase Phone Auth (`sendPhoneLinkOTP`). 6 digits, 5-min countdown, 60s cooldown, 5/hr cap. | **DONE** (UI & guard) / **BLOCKED** (live SMS) | `src/components/dashboard/VerifyPhoneModal.tsx` | L7 | `T-L7-09` *(live SMS: BLOCKED)* |

---

## 5. Skipped Demo-Only & Impossible Items (`OVR-04`)

| ID | Demo Item | Reason Skipped (Never Faked in Production) |
| :--- | :--- | :--- |
| **SKP-01** | Dual-phone simulator & `"Phone A"` / `"Phone B"` helper tips | Demo presentation chrome only; production runs in the user's real browser + email/SMS inbox. |
| **SKP-02** | Test-control panel (`#pS`) & time-warp buttons (`+5 min`, `+4 hours`, `+15 min`, etc.) | Demo test harness; production enforces real server wall-clock timestamps. |
| **SKP-03** | Sample/seed users & prefilled test inbox/SMS data | Forbidden by hard limits ("no fake or demo data"). |
| **SKP-04** | `"Demo text"` placeholder Privacy Policy / Terms body | Replaced by published CMS pages from `/api/cms/pages`. |
| **SKP-05** | Simulated provider failure / confirmation switches | Production uses real Mailjet/Resend responses and webhook events; failures are verified in offline mocked tests only. |
| **SKP-06** | Mock browser URL bar showing `linkcloud.pages.dev` | Demo chrome; real canonical host is `https://community-link-hub.pages.dev`. |
| **SKP-07** | Client-side `localStorage` user/mail/SMS database (`S`) | Replaced by authoritative Firebase Auth + Firestore + server-side APIs. |
| **SKP-08** | Custom 5-minute TTL on Firebase-native verify-email & reset-password links | Impossible without replacing Firebase's native action link system; overridden by `OVR-01` (true Firebase wording used instead). |
| **SKP-09** | Client-side 15-minute lockout counter on Gmail + password sign-in | Impossible to enforce securely without proxying Gmail passwords; overridden by `DEV-02` (Firebase SDK `auth/too-many-requests` mapped cleanly; server-mediated routes enforce durable 15-min lock). |
| **SKP-10** | Showing partial email (`mk(A.fe)`) on Forgot Password / Forgot Username success screen | Leaks whether an account exists and partial PII; overridden by `DEV-03` (anti-enumeration wording). |
| **SKP-11** | 30-second automatic background email retry loop | Cloudflare Cron Triggers minimum granularity is 1 minute and the deployed cleanup worker uses `*/15 * * * *`; overridden by `DEV-04` (15-min spacing + manual `Retry now`). |
| **SKP-12** | Change-email-before-verify button on Verify Email screen | Not present in `docs/spec/LinkCloud_login_System.html` `verify` view. |
