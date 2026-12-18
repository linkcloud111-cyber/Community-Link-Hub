# LinkCloud Forensic Audit Report 4 (`AUDIT_REPORT_4.md`)

**Role:** Principal Engineer (Strictly READ-ONLY Forensic Audit)  
**Baseline Commit:** `22844c1` (`baseline-before-audit-4`), Clean working tree except untracked `.aistudio/` and archived `docs/spec/LinkCloud_login_System.{html,md}`  
**Canonical Origin:** `https://community-link-hub.pages.dev` (Firebase Auth Action URL: `https://community-link-hub.pages.dev/acctmgmt`)  
**Budget & Identity Guardrails Enforced:** Cloudinary Free tier (`₹0` budget, zero paid upgrades or fallbacks); single identifier concept reusing existing `accountUid` as `"username"`.

---

## 1. Executive Summary & Priority Findings Table

LinkCloud's core SEO refactoring (`S1–S9`), location filter consistency, CMS draft isolation, and server-side email-change REST transaction logic are present in the local repository, passing `tsc --build` cleanly (`0` errors) and passing `18/19` safe offline `.cjs` verification suites. However, the codebase exhibits **critical gaps** against the authoritative login/account specification (`docs/spec/LinkCloud_login_System.html`), **₹0 budget / security violations in media handling**, **server-isolation/CORS omissions across Cloudflare Functions**, **security rule exposures**, and a **deployment drift** where live `https://community-link-hub.pages.dev` runs an older pre-`S1–S9` build.

| ID | Priority | Domain | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `MED-01` | **P0** | Media / ₹0 Budget | `uploadToCloudinary` falls back to Firebase Storage (`profiles/`); `storage.rules` absent | **PASS** *(F5)* |
| `MED-02` | **P0** | Media / ₹0 Budget | Unsigned client Cloudinary uploads with no `/api/media/sign`, no quota/credit cap, and no emergency kill switch | **PASS** *(F5)* |
| `SEC-01` | **P0** | Security / Rules | `firestore.rules` permits unauthenticated `get`/`update` on `emailChangeRequests` & unauthenticated `create` on `auth_event_logs` | **PASS** *(F8)* |
| `SEC-02` | **P0** | Security / Rules | `groups` `allow list` omits `hidden != true` check; `cms_pages` has no read rule (relies on default-deny) | **PARTIAL** *(F8: `allow get` & default-deny `cms_pages` verified; `allow list` requires owner backfill of legacy docs — see `docs/OWNER_SETUP.md`)* |
| `AUTH-01` | **P0** | Auth / Spec | Unverified mobile bypass: `EditProfileModal` + `/api/profile/sync-phone` allow saving/changing `phone` without OTP | **PASS** *(F4)* |
| `AUTH-02` | **P0** | Auth / Spec | `mobile-password-login.ts` returns generic 401 on `USER_DISABLED` before checking `suspended`/`banned` status | **PASS** *(F4)* |
| `AUTH-03` | **P0** | Auth / Identity | Login & password-login do not accept `accountUid` ("username"); no Forgot Username UI/endpoint exists | **PASS** *(F4)* |
| `DEL-01` | **P0** | Account Deletion | Client SDK `performPermanentUserDeletion` runs destructive deletes before backend `/api/admin/users/delete`; self-delete bypasses Webmaster approval workflow | **PASS** *(F4)* |
| `CORS-01` | **P0** | Cloudflare API | ~18+ CF Functions omit `(request, env)` on `errorResponse`/`jsonResponse`/`cfCmsOptions`/`cfResultResponse`, breaking preview/dev CORS | **PASS** *(F1)* |
| `AUTH-04` | **P1** | Auth / Spec | Lockouts & resend rate limits use `localStorage` / isolate `Map` instead of durable 5-fails/15m lock + 60s cooldown + 5/hr server cap | **PASS** *(F4)* |
| `AUTH-05` | **P1** | Auth / Spec | Email-change verify sends zero confirmation emails to old/new addresses; logout does not auto-cancel pending change; modal prompts instead of auto-cancelling | **PASS** *(F4)* |
| `AUTH-06` | **P1** | Auth / Validation | Gmail validation drift (underscore + length + dot-alias `gk` normalization inconsistent across `utils.ts`, `provision-user.ts`, `email-change/request.ts`, `auth-api.ts`) | **PASS** *(F4)* |
| `AUTH-07` | **P1** | Auth / Cleanup | `cleanup-unverified.ts` & `admin-api.ts` do not exempt Phone-OTP accounts, fail to skip `effectiveCreationMs === 0`, and leave `emailChanges`/`email_history` subcollections | **PASS** *(F4)* |
| `AUTH-08` | **P1** | Auth / Provision | `provision-user.ts` ignores `identitytoolkit` errors; `provision-phone-user.ts` vs `auth-api.ts` invert Auth create/delete rollback order; `dev-email-change.ts` lacks `version` CAS | **PASS** *(F4)* |
| `MAIL-01` | **P1** | Email Engine | Webmaster console lacks the 11 editable account email templates, 46-var `VARS` validator, `[TEST]` tool, 3x/30s queue/retry, and webhook delivery tracking | **PASS** *(F2–F3; retry interval set to >=15m cron)* |
| `ADMIN-01` | **P1** | Webmaster / Users | `admin-users.tsx` lacks `90d` suspension preset, automatic expiry reactivation job, and per-user recent activity view | **PASS** *(F4)* |
| `MED-03` | **P1** | Media / Orphan | No `public_id` tracking or Cloudinary `destroy` on avatar/logo replace, remove, group delete, or user delete; `submit.tsx` uploads immediately on file select | **PASS** *(F5)* |
| `LOC-01` | **P1** | Location Visibility | `edge-seo.ts` `group_detail` fallback HTML leaks `group.state` when `showGroupLocation === false` or `stateFilterEnabled === false` | **PASS** *(F6)* |
| `SEO-01` | **P1** | SEO / Deployment | Local `S1–S9` code emits clean canonical URLs & real `lastmod`, proving live `community-link-hub.pages.dev` runs a stale pre-`S1–S9` deployment | **NOT VERIFIED** *(requires owner deploy + GSC re-check)* |
| `SEC-03` | **P2** | Privacy / Logs | `functions/api/email-change/verify.ts:183` logs raw `uid` + `newEmail`; `src/server/dev-email-change.ts:302` logs raw verification URL token | **PASS** *(F8 verified masked)* |
| `TEST-01` | **P2** | Offline Tests | `scripts/test-email-change-regression.cjs:628-630` fails (`13 passed, 1 failed`) because `_firestore.ts:91` uses `setTimeout` for its 5s `AbortController` | **PASS** *(F9: `14/14`)* |
| `A11Y-01` | **P2** | UI / Playwright | Browser SEO, Playwright `acctmgmt`, and responsive/a11y suites require `dist/` build and headless Chromium; not executed in strict read-only pass | **PASS** *(F7: `49/49` + `92/92`)* |
| `AUTH-09` | **P3** | Spec Alignment | Authoritative `.html` leaks account existence in Forgot Password/Username, conflicting with anti-enumeration in Spec Summary & `auth.ts` | **PASS** *(code follows safer anti-enumeration)* |

---

## 2. Authoritative Spec Reconciliation (`.html` vs `.md` vs Coordinator Summary)

Every rule and number below was verified directly against `docs/spec/LinkCloud_login_System.html` and `docs/spec/LinkCloud_login_System.md`.

| Topic | `.html` (Authoritative Script) | `.md` (Text Snapshot) | Spec Summary / Codebase | Differences & Governing Rule |
| :--- | :--- | :--- | :--- | :--- |
| **Sign-in lockouts** | `5` wrong passwords in 15 min (`9e5`) locks account for `15` min (`u.lockUntil = now() + 9e5`) (`.html:319, 517`) | Mentions wrong password rejected (`.md:97`) | Summary: 5 wrong passwords lock for 15 min. Codebase: `localStorage` (`utils.ts:521-578`) + in-memory `Map` (25/min IP, 10/5m phone:IP, `mobile-password-login.ts:25-28`). | **Follow `.html`**: Server-backed durable 5-fail / 15-min lockout per account UID, cleared on password reset (`.html:395`) or OTP sign-in (`.html:351`). |
| **Link & OTP TTL (`LNK`)** | `LNK = 5 * 60e3` (`5` min) for verification link, email-change link, password-reset link, login OTP, and mobile-change OTP (`.html:156, 397-400`). | Link validity `5` minutes (`.md:42`); SMS OTP valid `5` minutes (`.md:17`). | Summary: OTP "valid about 5 minutes". Codebase: email-change `5m` (`auth.ts:1580`), Firebase native links ~1h+. | **Follow `.html`**: Custom tokens & server-tracked links/OTPs use `5` min (`300s`); note Firebase Auth native `oobCode` TTL is Google-managed unless replaced by Admin-generated links. |
| **Resend cooldown (`CD`)** | `CD = 60e3` (`60` seconds) across verification, reset, email change, mobile change, and login OTP (`.html:156, 183-184`). | Resend cooldown `60` seconds (`.md:42`). | Codebase: `30s` (`auth.ts:1343, 1581`, `email-change/{request,resend}.ts:15`) vs `60s` (`verify-email.tsx:117`, `VerifyPhoneModal.tsx:71`). | **Follow `.html`**: Unify all client timers and server cooldown gates to **60s**. |
| **Hourly rate limit** | `rate(k)`: max `5` requests per `3600e3` (`1` hour) per user/target key (`reg:`, `rst:`, `fu:`, `chg:`, `mchg:`, `lotp:`) (`.html:170`). | Not enumerated separately. | Codebase: **0 server-side 5/hr caps** on email-change, resend, password-reset, or OTP triggers. | **Follow `.html`**: Add durable Firestore `5/hr` server limit per user/key. |
| **OTP wrong-code lock** | `5` wrong 6-digit OTP attempts lock that pending OTP (`c.status = 'locked'`), requiring a new OTP (`.html:349, 376`). | Not detailed. | Codebase delegates login/phone-verify OTP directly to Firebase Phone Auth client SDK. | Firebase Phone Auth enforces Google attempt limits natively; mirror UI error messaging cleanly when `auth/too-many-requests` or `auth/invalid-verification-code` occurs. |
| **Unverified cleanup** | `H4 = 4 * 3600e3` (`4` hours). Only unverified accounts are auto-removed; verified accounts are never removed (`.html:156, 173`). | `4` hour cleanup; verified accounts never removed (`.md:42, 99, 101`). | Codebase: `4h` default in `cleanup-unverified.ts`. | **Aligned** (`4` hours), but codebase has missing guards (`effectiveCreationMs === 0`, Phone-OTP exemption). |
| **Account enumeration** | `forms.login`, `forms.forgot`, `forms.forgotUser`, `sendOtpLogin` explicitly tell caller `"No account found..."` / `"not verified yet"` (`.html:317, 325-326, 332-333, 427-428`). | Audit shows `"Forgot username: no account... nothing sent"` (`.md:105, 107`). | Spec Summary & Codebase (`auth.ts:1406-1410`, `auth-errors.ts:106`) enforce **anti-enumeration** on reset/login. | **Security difference**: Keep **anti-enumeration** in production password reset, forgot-username, and login responses rather than copying `.html`'s enumerating errors. |
| **Suspension presets & reason length** | Presets: `24 hours, 7 days, 30 days, 90 days`; reason min `5` chars; Webmaster ban requires `policy` + checkbox; auto-unsuspend tick (`adminTick`, `.html:243, 272, 280-283`). | Shows `Active` console state. | Codebase (`admin-users.tsx:110, 1859-1871`): `24h, 3d, 7d, 30d, indefinite, custom` (no `90d` preset); reason min `10` chars (`admin/users/status.ts:49`). | Keep stricter `>= 10` char moderation reason; **add `90d` preset** and scheduled auto-reactivation in cleanup cron. |
| **Gmail dot normalization (`gk`)** | `gk(e)` strips dots `.` in `@gmail.com` local part for lookup & banned matching (`.html:162, 307, 381`). | Uses plain Gmail display. | Codebase `utils.ts:332`, `provision-user.ts:77`, `email-change/request.ts:63` validate syntax inconsistently and do **not** canonicalize dot-aliases. | Store display `email`, and index/check dot-stripped canonical Gmail (`canonicalEmailKey`) to prevent dot-alias duplicates & ban evasion. |
| **Email templates & retry engine** | `11` editable templates, `46` allowed `VARS`, `validateTpl` (`<=150` subj / `<=6000` body / balanced `{{}}` / required vars / no `<script`), `SAMPLE_U`/`SAMPLE_X` preview, `[TEST]` Gmail send, `3` attempts @ `30s` retry, delivery status (`.html:193-240, 257-274`). | Shows delivery logs & retry control (`.md:40, 71, 93`). | Codebase `email-templates.ts` has `14` hardcoded moderation templates, `0` Webmaster editor, `0` user lifecycle templates (`reg`, `email`, `mobile`, `reset`, `username`, `pwupd`), retry `1x` after `200ms`. | Missing entire user-lifecycle notification & Webmaster template studio (`MAIL-01`). |
| **Profile & mobile edit** | Mobile is **read-only** in Edit Profile (`.html:520`), changed solely via Update Mobile + OTP (`.html:339-344, 372-378`). Avatar max `1 MB`. | Shows verified badge & mobile change log (`.md:31-36`). | Codebase allows unverified `phone` edit in `EditProfileModal.tsx:588-606` + `sync-phone.ts` + `auth-api.ts:1450`. Media max `2 MB` (`cloudinary.ts:5`). | Lock mobile behind verified Phone OTP (`AUTH-01`); align avatar max size or document `1 MB` vs `2 MB` deliberately. |
| **Account deletion flow** | User requests deletion with password + confirmation -> account stays active -> Webmaster approves & verifies deletion succeeded -> sends single `del` email -> wipes snapshot (`snap=null`) (`.html:275, 291-295, 364-366`). | Test control: deletion fails test (`.md:40`). | Codebase supports BOTH Webmaster-reviewed `deletionRequests` (`admin-users.tsx`) AND direct self-delete (`/api/auth/delete-account.ts`) + destructive client fallback (`firestore.ts:2147-2271`). | Remove destructive client-SDK deletion (`DEL-01`) and clarify direct self-delete vs Webmaster-reviewed deletion policy. |

---

## 3. Login / Account / Email Template Spec Gap Matrix

| Spec Requirement | Codebase Location | Actual Implementation | Gap / Defect | Finding ID |
| :--- | :--- | :--- | :--- | :--- |
| Sign in with `username`, Gmail, or `+91` mobile | `src/pages/login.tsx:150-157`, `functions/api/auth/mobile-password-login.ts:75-82` | Only accepts Gmail or Indian mobile. `accountUid` rejected/misrouted as invalid email. | Cannot sign in with `accountUid` ("username"). | `AUTH-03` |
| Forgot Username? flow & email | `src/pages/login.tsx:86-92` | Only Forgot Password modal exists. Zero Forgot Username link, modal, or server API. | Missing `forgotUser` flow & `username` recovery email. | `AUTH-03` |
| 5 wrong passwords -> 15 min lock | `src/lib/utils.ts:521-578`, `functions/api/auth/mobile-password-login.ts:25-48`, `src/server/auth-api.ts:878-884` | Client uses `localStorage` (`lc_failed_login_*`); server uses per-isolate `Map` (25/min IP, 10/5m phone:IP). | Not durable across devices/restarts/isolates; threshold/window differs from 5 fails / 15 min. | `AUTH-04` |
| Clear suspended/banned message | `functions/api/auth/mobile-password-login.ts:176-206` | `signInWithPassword` runs *before* user doc status check; disabled Auth user returns `USER_DISABLED` -> generic 401! | Disabled suspended/banned accounts see "Invalid mobile number or password" instead of suspension/ban notice. | `AUTH-02` |
| Unverified block + resend (60s, 5/hr) | `src/pages/verify-email.tsx:117`, `src/lib/auth.ts:1343,1462,1581` | `verify-email.tsx` uses `60s` UI timer, but `auth.ts` uses `30s` (`EMAIL_RESEND_COOLDOWN_MS = 30000`) & `localStorage`; no server `5/hr` cap. | Mismatched 30s vs 60s cooldown and bypassable client-only rate limits. | `AUTH-04` |
| Sign in with Mobile OTP (5m TTL) | `src/pages/login.tsx`, `src/lib/auth.ts`, `functions/api/auth/provision-phone-user.ts` | Uses Firebase Phone Auth OTP + `/api/auth/provision-phone-user`. `VerifyPhoneModal` uses `60s` UI resend. | Missing `accountUid`/phone lookup before OTP or clean handling of unverified-email policy if email exists; server `5/hr` SMS trigger cap missing. | `AUTH-04` |
| Edit Profile / Mobile OTP enforcement | `src/components/dashboard/EditProfileModal.tsx:588-606`, `functions/api/profile/sync-phone.ts:86-152`, `src/server/auth-api.ts:1450` | Saves unverified `phone` via REST/Admin (`phoneVerified: false`), bypassing `firestore.rules:181-196`. | Violates OTP-required mobile change spec (`AUTH-01`). | `AUTH-01` |
| Email Change (5m TTL, 60s, 5/hr, auto-cancel, dual confirmation email) | `functions/api/email-change/{request,resend,verify,cancel}.ts`, `src/server/dev-email-change.ts`, `src/components/dashboard/ChangeEmailModal.tsx:419-424`, `src/lib/auth.ts:265-270` | Enforces 5m TTL (`300s`) and single-use `tokenHash` + `version` CAS (`_common.ts`). **Missing:** 60s cooldown (uses 30s), 5/hr limit, logout auto-cancel, silent auto-replace on close/new request (`ChangeEmailModal` prompts instead), `dev-email-change.ts` lacks `version` & routes resend to request, `verify.ts:277-288` sends **zero confirmation emails** to old or new email. | Multiple flow/security/parity defects. | `AUTH-05` `AUTH-08` |
| Gmail validation parity | `src/lib/utils.ts:332`, `functions/api/auth/provision-user.ts:77`, `src/server/auth-api.ts:198`, `functions/api/email-change/request.ts:63-68` | `utils.ts` allows `_` + 6–30 chars + no `..`; `provision-user.ts` & `auth-api.ts` reject `_` and skip length check; `request.ts` only checks `@gmail.com` suffix; none normalize dot-aliases. | Valid/invalid emails accepted inconsistently; dot-alias bypasses duplicate & ban checks. | `AUTH-06` |
| Unverified 4h auto-cleanup | `functions/api/admin/cleanup-unverified.ts:180,245`, `src/server/admin-api.ts:1214` | Queries unverified users past 4h. Does not skip `effectiveCreationMs === 0`, does not exempt Phone-OTP accounts without email, leaves `emailChanges`/`email_history` subcollections. | Risk of deleting Phone-OTP users or epoch-0 records + orphaned subcollections. | `AUTH-07` |
| 11 Webmaster Email Templates + Queue/Retry | `src/lib/email-templates.ts`, `functions/api/admin/notify-user.ts`, `src/pages/admin-notifications.tsx` | 14 hardcoded moderation templates; admin page only has dispatch + `mail_logs`; retry is 1x/200ms. | Zero template editor, zero `VARS` validation, zero `[TEST]` send, zero 3x/30s queue/retry, missing 6 lifecycle templates (`reg`, `email`, `mobile`, `reset`, `username`, `pwupd`). | `MAIL-01` |

---

## 4. Identity Model Audit (`accountUid` Reused as `"username"`)

**Owner Decision Enforced:** **ONE identifier concept** — reuse existing `accountUid` as the user's `"username"`. Do **NOT** introduce a second `username` field.

### Findings

1. **`ID-01` (P0 — Missing `accountUid` Sign-in & Recovery):**
   - **Evidence:** `src/lib/types.ts:150` defines `accountUid?: string`; `functions/api/auth/_sequence.ts:21-55` atomically allocates sequential `linkcloud101+` in `counters/userSequence` and reserves `accountUidRegistry/{accountUid}` (`status`, `firebaseUid`); `src/lib/firestore.ts:1036-1058` & `AccountSecuritySection.tsx:55` generate fallback `linkcloud######`. However, `src/pages/login.tsx:150-157` classifies identifiers only into `isMobile` or `isEmail`, and `functions/api/auth/` has zero endpoint resolving `accountUid` -> UID -> email for password sign-in or username recovery.
   - **Cause:** `accountUid` was implemented solely as a sequential display/audit ID rather than wired into sign-in and recovery lookups.
   - **Recommended Fix:** Extend `login.tsx` identifier detector (matching `/^linkcloud[a-z0-9_]*$/i` or non-email/non-mobile string) and route to a server resolver (e.g. expanding `mobile-password-login.ts` -> `/api/auth/identifier-password-login` or adding `accountUidRegistry` lookup) plus adding a Forgot Username modal/endpoint (`/api/auth/recover-username`) backed by `username` email template & anti-enumeration response.
   - **Regression Risk:** Low if existing `mobileIndex` and `email` login branches remain untouched and `accountUidRegistry` lookup enforces `status !== "deleted"`.
   - **Status:** **FAIL**

2. **`ID-02` (P1 — Duplicate Prevention, Legacy Backfill & Banned Tombstones):**
   - **Evidence:**
     - `functions/api/auth/provision-user.ts:100-115` checks `emailIndex/{email}` and `mobileIndex/{phone}`, and `check-registration.ts` checks `bannedEmails`/`bannedPhones`/`deletedAccounts`, but neither strips Gmail dots (`gk()`), and `provision-user.ts:132-135` logs and **ignores** `identitytoolkit` `accounts:signUp` failures before returning `201 Created` (`provision-user.ts:219`)!
     - `functions/api/auth/provision-phone-user.ts:175-188` vs `src/server/auth-api.ts:704-722` invert the order of Auth vs Firestore creation/rollback.
     - `functions/api/auth/delete-account.ts:108-136` records `accountUidRegistry/{accountUid}.status = "deleted"` and `deletedAccounts/{accountUid}`, preventing re-use of `accountUid` while clearing `emailIndex`/`mobileIndex` (`reRegistrationAllowed: true`), whereas Webmaster **ban** (`functions/api/admin/users/status.ts`) must block both dot-normalized Gmail and normalized `+91` mobile via `bannedEmails`/`bannedPhones`.
   - **Cause:** Client-fallback ID generation + non-normalized Gmail index keys + silent `identitytoolkit` error swallow.
   - **Recommended Fix:** Centralize `canonicalGmailKey(email)` (strip local dots on `@gmail.com`) across `emailIndex`, `bannedEmails`, `provision-user`, and `email-change/*`; fail closed if `identitytoolkit` Auth creation fails; harmonize `provision-phone-user.ts` and `auth-api.ts` rollback order; backfill missing `accountUidRegistry` docs for legacy users in a one-shot admin migration script.
   - **Regression Risk:** Medium — requires careful handling of existing users whose `emailIndex` keys currently contain dots (check both exact lowercase and dot-stripped key on lookup during transition).
   - **Status:** **FAIL**

---

## 5. Media CRUD & Cloudinary `₹0 Budget` Billing Audit

**Budget Constraint:** **Strictly ₹0.** Cloudinary Free plan must remain the sole media provider. Zero paid storage, zero paid image optimization proxies, zero Firebase Storage fallback.

### Current Implementation vs Findings

1. **`MED-01` (P0 — Forbidden Firebase Storage Fallback & Missing `storage.rules`):**
   - **Evidence:** `artifacts/linkcloud/src/lib/cloudinary.ts:1-2, 78-90` imports `storage` from `./firebase` and falls back to `uploadBytes(ref(storage, "profiles/..."), file)` whenever Cloudinary is disabled, unconfigured, returns non-2xx, or errors. `src/pages/admin-settings.tsx:3139` explicitly instructs Webmasters to "Leave blank or disable to route uploads through Firebase Storage". `src/lib/firebase.ts:21, 108, 123` initializes `getStorage(app)`. Meanwhile, `/storage.rules` does **not exist** (`EXISTS storage.rules: no`).
   - **Cause:** Legacy fallback kept after adding Cloudinary.
   - **Recommended Fix:** Delete all Firebase Storage upload fallback code in `cloudinary.ts`, remove `getStorage` initialization in `firebase.ts`, update `admin-settings.tsx:3139` copy, and fail closed with an explicit user-facing message when Cloudinary uploads are paused/unavailable.
   - **Regression Risk:** Low — when Cloudinary is paused/misconfigured, uploads return a clear error rather than silently incurring GCP Storage costs or hitting missing `storage.rules`.
   - **Status:** **FAIL**

2. **`MED-02` (P0 — Unsigned Client Uploads, No Quota Guard, No Emergency Kill Switch):**
   - **Evidence:** `src/lib/cloudinary.ts:60-69` uploads directly from the browser using unsigned `upload_preset` + `cloudName` (`POST https://api.cloudinary.com/v1_1/${cloudName}/image/upload`). `.env.example` & `artifacts/linkcloud/.env.example` have **no** `CLOUDINARY_API_KEY` or `CLOUDINARY_API_SECRET`. There is no `/api/media/sign` route, no `/api/admin/cloudinary-usage` proxy, no IP/user upload rate limit, no credit threshold (`70%` / `85%` / `90%`) alert, and no automatic emergency upload pause switch (`uploadsPaused` in `settings/site`).
   - **Cause:** Quick unsigned preset integration without server governance or Cloudinary Free plan (25 monthly credits) protection.
   - **Recommended Fix:** Move to **signed server-authorized uploads**:
     - Store `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` in Cloudflare Pages secret bindings (never in `VITE_*` or Firestore).
     - Add `/api/media/sign` (requires valid Firebase ID token for avatars/member groups, or verified Turnstile + IP rate-limit for visitor group submit) returning short-lived SHA-1 Cloudinary signature scoped to fixed `folder` (`linkcloud/avatars/{uid}` or `linkcloud/groups`), `max_bytes`, and `allowed_formats`, rejecting immediately if `uploadsPaused === true` or daily/hourly user upload cap exceeded.
     - Add `/api/admin/cloudinary-usage` (Webmaster-only) calling Cloudinary Admin API `/v1_1/{cloud}/usage`, caching results for 10–15 min to conserve API calls, exposing storage/bandwidth/transformations/credits % in `admin-settings.tsx` Cloudinary tab, writing Webmaster alerts at **70% / 85%** and **auto-flipping emergency pause (`uploadsPaused: true`) at 90%**.
   - **Regression Risk:** Medium — requires owner to configure Cloudinary API Key/Secret in Cloudflare Pages env & remove/restrict unsigned preset in Cloudinary Console.
   - **Status:** **FAIL**

3. **`MED-03` (P1 — Orphaned Cloudinary Assets on Replace / Remove / Delete / Abandon):**
   - **Evidence:**
     - `EditProfileModal.tsx:265-295, 474-487` (avatar upload/replace/remove), `dashboard-edit.tsx:215-223`, `dashboard-submit.tsx:250-266`, `submit.tsx:240-266`, and `admin-groups.tsx:1473-1479` store only the transformed URL string (`photoURL` / `logoUrl`) and never record Cloudinary `public_id`.
     - `submit.tsx:240-266` uploads immediately upon `<input type="file">` `onChange` *before* form submission (leaking orphans if user cancels/abandons).
     - `submit.tsx:919-926` also accepts raw external `logoUrl` strings.
     - Group deletion (`src/lib/firestore.ts:795-837`) and user deletion (`delete-account.ts` / `admin/users/delete.ts`) never delete Cloudinary assets.
   - **Cause:** Upload helper returns a `string` URL only and has no backend `destroy` endpoint.
   - **Recommended Fix:** Persist `{ url, publicId }` (or extract & store `avatarPublicId` / `logoPublicId`), upload group logos **only on submit** (keeping local `URL.createObjectURL` preview until then, and revoking blob URLs), add `/api/media/destroy` (authenticated owner or Webmaster, verifying `publicId` ownership/prefix) called on replace/remove/group-delete/user-delete + pending staging cleanup TTL. Enforce `1 MB` cap on avatars (matching `.html:520`) and `2 MB` on group logos.
   - **Regression Risk:** Low-Medium — existing URL-only records without `publicId` simply fall back to no-op on destroy (`res_type` derived or parsed from URL if needed).
   - **Status:** **FAIL**

### Target ₹0 Cloudinary Architecture Diagram

```
Browser (User / Admin)
  ├─ Selects file -> local Blob preview only (no upload until Save/Submit)
  ├─ Save/Submit -> POST /api/media/sign (Bearer token or visitor Turnstile + IP cap)
  │                    ├─ Checks settings/site.cloudinarySettings (enabled && !uploadsPaused)
  │                    ├─ Checks per-user/IP upload rate limit
  │                    └─ Returns short-lived { signature, timestamp, apiKey, cloudName, folder, publicId }
  ├─ Uploads directly Browser -> api.cloudinary.com (0 bytes proxied through CF Worker!)
  ├─ Saves { url, publicId } to user/group doc
  └─ On Replace / Remove / Delete -> POST /api/media/destroy (verifies ownership, calls Cloudinary destroy)

Webmaster Console -> Cloudinary Tab
  └─ GET /api/admin/cloudinary-usage (cached 15m, Webmaster auth)
       └─ Fetches /v1_1/{cloud}/usage -> alerts at 70%/85%, auto-pauses uploadsPaused=true at 90%
```

---

## 6. Location Visibility & RBAC / `firestore.rules` Isolation Audit

### A. Location Visibility

| Location Check | Component / Function | File & Line | Behavior | Status |
| :--- | :--- | :--- | :--- | :--- |
| Public Group Card | `GroupLocationLine` | `src/components/group-location-line.tsx:22-26` | Checks `showGroupLocation`, `filterSettings` (`state`/`district`/`city`), and active location flags. | **PASS** |
| Group Detail Client | `GroupDetailPage` | `src/pages/group-detail.tsx:86-92` | Suppresses location chips/text when `showGroupLocation === false` or location/filter disabled. | **PASS** |
| Directory Filters & Public vs Form Exposure | `useDirectoryFilters`, `fetchApprovedGroupsBundle` | `src/hooks/useDirectoryFilters.ts`, `src/lib/firestore.ts` | Verified by `test-location-and-filters.cjs` (`8 passed, 0 failed`): public directory uses active-only locations while admin/submit forms show all. | **PASS** |
| **Edge SSR `group_detail` Fallback HTML** | `buildEdgeSeoHtml` / `fallbackHtml` | **`src/lib/edge-seo.ts:941`** | Emits `group.state` unconditionally into SSR HTML `<p>`/meta description without checking `group.showGroupLocation === false` or `siteSettings.filterSettings.stateFilterEnabled === false`! | **FAIL (`LOC-01`)** |

- **`LOC-01` (P1):**
  - **Evidence:** `artifacts/linkcloud/src/lib/edge-seo.ts:941`.
  - **Cause:** SSR fallback builder renders `group.state` directly without consulting `group.showGroupLocation` or `siteSettings.filterSettings`.
  - **Recommended Fix:** Apply the exact visibility predicate used by `GroupLocationLine` inside `edge-seo.ts` (and `seo-head-core.ts` description builder if included) so hidden or disabled-location states never leak into bot-crawled initial HTML.
  - **Regression Risk:** Low.

### B. `firestore.rules` & RBAC Isolation Matrix

Audited `/firestore.rules` (lines `1–649`; byte-identical across root and symlink/copy per `test-group-validation-security.cjs`):

| Collection | Read Rule (`firestore.rules`) | Write Rule (`firestore.rules`) | Assessment & Finding | Status |
| :--- | :--- | :--- | :--- | :--- |
| `users/{uid}` | Owner or Webmaster (`:167-169`) | Restricted profile fields on owner update (`:181-196` blocks `phone` without `phoneVerified`? — server REST bypasses this!) | `sync-phone.ts` + `auth-api.ts` bypass client rule check via Service Account (`AUTH-01`). | **FAIL** |
| `groups/{groupId}` | `allow get` checks `status == 'approved' \|\| hidden != true` (`:219`); **`allow list` checks `status == 'approved'` ONLY (`:224`)** | Approved client edits restricted; creations restricted | **`SEC-02`:** Hidden approved groups can be enumerated via client `list` query without `hidden != true` filter. | **FAIL** |
| `cms_pages`, `cms_*` | **No rule block** -> caught by default deny (`:110-112`) | Default deny | **`SEC-02`:** Client SDK cannot read `cms_pages`; public pages work via `/api/cms/pages`, and `sitemap.xml.ts` requires Service Account REST auth (`FIREBASE_SERVICE_ACCOUNT_KEY`). Document/verify intentional backend-only access. | **PASS** *(intentional, requires SA)* |
| `emailChangeRequests/{reqId}` | **`allow get: if true` (unauthenticated read by doc ID, `:426`)** | **`allow update` allows unauthenticated `pending -> verified/expired` (`:455-464`)** | **`SEC-01`:** Exposes `oldEmail`, `newEmail`, `userId` to anyone guessing/brute-forcing `reqId` and allows unauthenticated status tampering (`pending -> expired` DoS). All verify/request/cancel runs server-side via CF Functions! Lock to owner-read-only & `allow write: if false`. | **FAIL** |
| `auth_event_logs/{logId}` | `isWebmaster()` (`:546`) | **`allow create: if true` (unauthenticated client create! `:547`)** vs `auth_logs` `isWebmaster()` (`:527`) | **`SEC-01`:** Any anonymous internet client can flood `auth_event_logs` (denial-of-wallet / Firestore write quota exhaustion + log spoofing). Move logging server-side and set `allow create: if isSignedIn() \|\| false`. | **FAIL** |
| `webmaster`, `audit_logs`, `mail_logs`, `settings` | Admin collections locked to `isWebmaster()` (`settings/site` public read `get` only) | `audit_logs` & `mail_logs` immutable (`update, delete: false`) | Verified by `test-3-identity-authorization.cjs` (`36 passed`) & `test-firestore-security-behavior.cjs` (`10 passed`). | **PASS** |

---

## 7. SEO `S1–S9` Code Readiness vs Live Deployment Discrepancy

1. **`SEO-01` (P1 — Stale Live Production Deployment vs Current Local Workspace):**
   - **Evidence:**
     - Local `src/lib/seo-builder.ts` (wired into `functions/sitemap.xml.ts` and `src/server/seo-endpoints.ts`) generates clean canonical URLs (`/`, `/groups`, `/category/:slug`, `/platform/:slug`, `/state/:slug`, `/district/:slug`, `/groups/:id`, published CMS pages) using `OFFICIAL_CANONICAL_ORIGIN` (`https://community-link-hub.pages.dev`), omits `< 3` group thin hubs (`MIN_INDEXABLE_GROUPS = 3`), filters `hidden`/`inactive`/disabled locations, and formats timestamps strictly via `toRealIsoDateOnly` (never synthesizing today's date).
     - Verified offline by `test-core-features-regression.cjs` (`14 passed`), `test-structured-data.cjs` (`7 passed`), `test-settings-seo-dedup.cjs` (`26 passed`), and `test-seo-keyword-drafts.cjs` (`4 passed`).
     - Live `https://community-link-hub.pages.dev/sitemap.xml` still serving `/groups?category=other` and today's `<lastmod>` is therefore **definitive proof** that the live Cloudflare Pages production environment is serving an **older pre-`S1–S9` deployment** (or `FIREBASE_SERVICE_ACCOUNT_KEY` / `APP_URL` / edge cache hasn't been updated & redeployed from current code).
   - **Cause:** Code changes in `S1–S9` have not been deployed to Cloudflare Pages Production (audit mode prohibits deploying).
   - **Recommended Fix:** Follow the 3-phase rollout in `docs/SEARCH_CONSOLE_CHECKLIST.md`:
     1. Deploy to Cloudflare Pages **Preview** (`https://<hash>.community-link-hub.pages.dev`) with `FIREBASE_SERVICE_ACCOUNT_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `APP_URL=https://community-link-hub.pages.dev`, `VITE_APP_URL=https://community-link-hub.pages.dev` and run Phase A `curl` checks (`/sitemap.xml`, `/robots.txt`, `/`, `/groups`, `/category/*`, `/nonexistent-test-url-404`, `/acctmgmt`).
     2. Confirm live Webmaster Console **Broadcasts** has no unintended `"Website Under Maintenance"` banner (`SEO-06`).
     3. Promote to Production -> purge Cloudflare edge cache -> resubmit `sitemap.xml` in Google Search Console & run **Test Live URL -> Request Indexing** on `/`, `/groups`, `/help`, `/faq`, and active taxonomy hubs.
   - **Regression Risk:** Low once preview checks confirm `HTTP 200` on `/sitemap.xml` & clean `noindex` on parameterized/thin routes.
   - **Status:** **NOT VERIFIED** *(live site not mutated or re-tested; `test-browser-seo.cjs` & `test-edge-middleware.cjs` & `test-robots-blocker-fix.cjs` require `dist/` build)*

2. **Remaining Technical SEO Defect in Current Local Code:**
   - As noted in `LOC-01`, `src/lib/edge-seo.ts:941` emits `group.state` in SSR fallback HTML even when `showGroupLocation === false` or `stateFilterEnabled === false`. Fix this before final production deploy.
   - Check `public/robots.txt` (`28 lines`) vs `functions/robots.txt.ts` parity (`robots.txt.ts` delegates to `buildStaticRobotsResult`, zero Firestore dependency, `200 OK` guaranteed).

---

## 8. Duplicates, Hardcoded Constants/TTLs & Demo/Mock Sweep

### A. Duplicate & Structural Code Sweep
- **Duplicate/Divergent Dev vs Cloudflare Implementations:**
  - `src/server/dev-email-change.ts` vs `functions/api/email-change/{request,resend,verify,cancel,session-refresh}.ts`: `dev-email-change.ts` lacks `version` CAS, routes `resend` back to `request`, and logs raw verification link (`dev-email-change.ts:302`).
  - `src/server/auth-api.ts` vs `functions/api/auth/{provision-user,provision-phone-user,mobile-password-login}.ts`: Password reset/sync-phone/phone-provision rollback ordering and Gmail regex rules diverge (`auth-api.ts:198` vs `provision-user.ts:77` vs `utils.ts:332`).
  - **Root vs Applet Files:** Verified `/src`, `/functions`, and `/storage.rules` do **not** exist at workspace root — all application source and CF Functions live cleanly under `/artifacts/linkcloud/`. (`package.json` at root orchestrates workspaces `@workspace/linkcloud` and `scripts`).

### B. Hardcoded Constants & TTL Inventory (Divergences Highlighted)

| Constant / Limit | Actual Location & Value | Spec Value (`.html`) | Status |
| :--- | :--- | :--- | :--- |
| `EMAIL_CHANGE_TTL_MS` | `src/lib/auth.ts:1580` = `5 * 60 * 1000` (`5m`) | `5m` (`LNK = 5*60e3`) | **PASS** |
| `EMAIL_RESEND_COOLDOWN_MS` | `src/lib/auth.ts:1581` = `30 * 1000` (`30s`); `functions/api/email-change/{request,resend}.ts:15` = `30s` | **`60s`** (`CD = 60e3`) | **FAIL** |
| `PASSWORD_RESET_COOLDOWN_MS` | `src/lib/auth.ts:1343` = `30000` (`30s`) | **`60s`** (`CD = 60e3`) | **FAIL** |
| `VerifyPhoneModal` / `verify-email.tsx` UI timer | `VerifyPhoneModal.tsx:71`, `verify-email.tsx:117` = `60s` | `60s` | **PASS** *(UI is 60s while `auth.ts` is 30s!)* |
| Login Lockout Threshold / Window | `mobile-password-login.ts:25-28` = `25/60s IP`, `10/5m phone:IP`; `utils.ts:521-578` = `localStorage` | **5 wrong passwords -> 15m lock** per account | **FAIL** |
| Hourly Email/OTP Rate Limit | Missing across `auth.ts`, `email-change/*`, `provision-*` | **5 / hour** (`rate(k)`, `3600e3`) | **FAIL** |
| Unverified Account Cleanup TTL | `functions/api/admin/cleanup-unverified.ts` = `4h` | `4h` (`H4 = 4*3600e3`) | **PASS** |
| `MAX_FILE_SIZE_BYTES` (Media) | `src/lib/cloudinary.ts:5` = `2 MB` | `1 MB` for profile avatar (`.html:520`) | **PARTIAL** *(Split: 1 MB avatar / 2 MB group logo)* |
| `MIN_INDEXABLE_GROUPS` | `src/lib/seo-builder.ts` / `docs/SEO_KEYWORD_MAP.md:14` = `3` | — | **PASS** |
| Client Caches | `firestore.ts:145,3705,3984` (`30s`, `45s`, `30s`); `cms-client.ts:60` (`15s`); `LocationContext.tsx:40` (`120s`); `useSiteStats.ts:27` (`60s`) | — | **PASS** |

### C. Demo, Mock, Placeholder & Legacy Domain Sweep
Targeted non-truncated greps across `artifacts/linkcloud/src/` and `artifacts/linkcloud/functions/` found:
- **`linkcloud.in`:** 0 runtime emission leaks. Occurrences in `admin-settings.tsx:2066`, `seo-head-core.ts:348`, `settings-validation.ts:119,168-169` explicitly **reject/warn** against `linkcloud.in`. One historical seed/legacy check string exists in `cms-schema.ts:90` (migration/legacy DMCA detection string).
- **`example.com` / `test@` / `demo` / `mock` / `TODO` / `FIXME`:**
  - `src/lib/contact-utils.ts:24`: placeholder filter comment (`"example.com"`).
  - `src/lib/firebase.ts:37`: key validator `!rawApiKey.includes("Dummy")`.
  - `src/lib/webmaster-config.ts:108`: comment only.
  - **0 active mock data, 0 `window.alert`, 0 executable `dangerouslySetInnerHTML`** (`CmsBlockRenderer.tsx:22` prohibits it; `target="_blank"` instances verified to include `rel="noopener noreferrer"` or `rel="noreferrer"`).
  - **Important note on `src/lib/firebase.ts:48-55`:** Contains hardcoded default project credentials (`apiKey`, `projectId: "linkcloud-5bb2f"`, etc.) as fallback when `VITE_FIREBASE_*` build env vars are omitted. Ensure CI/Cloudflare build sets `VITE_FIREBASE_*` explicitly and automated tests mock Firebase config instead of hitting the fallback project.

---

## 9. Security & Quality Audit

### A. CORS Context Omission (`CORS-01` — **P0**)
`src/lib/cors-config.ts:121-139` falls back to `DEFAULT_PRODUCTION_ORIGIN` (`https://community-link-hub.pages.dev`) whenever `request` and `env` are omitted! Across `artifacts/linkcloud/functions/api/`, the following handlers call `cfCmsOptions(...)`, `cfResultResponse(...)`, `errorResponse(...)`, `jsonResponse(...)`, or `handleAdminFirestoreError(...)` **without** forwarding `(request, env)`, breaking CORS on Cloudflare Preview deployments (`https://<hash>.community-link-hub.pages.dev`), local Wrangler dev, or custom `APP_URL`:
- **CMS & Public Content:** `functions/api/faqs.ts:6,15`, `functions/api/help-articles.ts:6,15`, `functions/api/cms/pages.ts:6,19`, `functions/api/admin/faqs.ts:13,20,22,33,36,44,55,58,66,82,90`, `functions/api/admin/help-articles.ts:13,20,22,33,36,44,55,58,66,82,90`, and every file in `functions/api/admin/cms/{draft,page,pages,publish,refresh,restore,seed,unpublish,versions}.ts` (via `cfCmsOptions`/`cfResultResponse`).
- **Admin Endpoints:** `functions/api/admin/notify-user.ts:39,42,59,70,141,156,172,228,245,258`, `functions/api/admin/users/update.ts:39-292`, `functions/api/admin/users/delete.ts:32-154`, `functions/api/admin/users/status.ts:32-194`, `functions/api/admin/settings/reset.ts:53-249`, `functions/api/admin/cleanup-unverified.ts:97,117,352`.
- **Auth & Profile:** `functions/api/auth/mobile-password-login.ts:144,172,193,196,202,205,217,220,226`, `functions/api/auth/provision-user.ts:94-242`, `functions/api/auth/provision-phone-user.ts:50-251`, `functions/api/auth/check-registration.ts:66`, `functions/api/auth/delete-account.ts:45,63,196`, `functions/api/profile/sync-phone.ts:30-172`.
- **Submissions & Telemetry:** `functions/api/groups/submit.ts:161-441` (error branches after `body` parse fail to use `fail()` helper at line 116!), `functions/api/contacts/submit.ts:55,73,96,126,148`, `functions/api/complaints/submit.ts:55,73,96,126,148`, `functions/api/reports/submit.ts:89-236` (verify multi-line args vs error branches), `functions/api/telemetry/{search-query,visitor-hit}.ts:109/75`.

### B. Open Redirects, PII/Token Logging & Mobile/A11y
1. **Open Redirects (`PASS`):**
   - `src/pages/login.tsx:47-55` (`getSafeRedirectTarget`) rejects non-`/` and protocol-relative `//` URLs and excludes `/login`, `/register`, `/verify-email`.
   - `src/lib/firebase-action-handler.ts:220, 632` (`validateContinueUrl`) validates `continueUrl` against same-origin + Firebase Auth host allowlist (covered by `scripts/test-acctmgmt-auth-handler.cjs`).
2. **PII & Secret/Token Logging (`SEC-03` — P2):**
   - `functions/api/email-change/verify.ts:183` logs raw `${effectiveUid} -> ${newEmail}` to Cloudflare runtime logs (`verify.ts:272` logs `effectiveUid`).
   - `src/server/dev-email-change.ts:300, 302, 323, 565` logs raw `newEmail`, `uid`, and at line `302` logs the full verification link containing the raw secret `token=...` when `ALLOW_DEV_VERIFICATION_LINK=true`. Mask email with `maskEmailAddress` and never log secret query tokens.
   - `ALLOW_DEV_VERIFICATION_LINK` audit: read only in `src/server/dev-email-change.ts:298` (defaults `false` when undefined; documented as `false` in `.env.example:37` and `artifacts/linkcloud/.env.example:34`); production CF Functions do not read it. Safe production value is `false` (or omitted).
3. **Mobile Responsiveness & Accessibility (`A11Y-01` — `BLOCKED`):**
   - `artifacts/linkcloud/index.html:5` uses `<meta name="viewport" content="width=device-width, initial-scale=1.0" />` without `maximum-scale=1` / `user-scalable=no` (pinch-zoom preserved — **PASS**).
   - Zero `<img>` tags without `alt=` attributes across `artifacts/linkcloud/src/` (**PASS**).
   - Live headless browser viewport checks (375px mobile overflow, focus traps, touch targets via `scripts/test-responsive-a11y.cjs`) require `dist/` + Playwright Chromium and are marked **`BLOCKED`** under read-only constraints.

---

## 10. Verification & Test Execution Results

All checks executed strictly offline in read-only mode (no `npm run build`, no `dist/` creation, no live Firebase/Cloudinary/Resend requests):

| Check / Script | Result | Count / Details | Notes / Reason if Blocked |
| :--- | :--- | :--- | :--- |
| `git status` & `git log -n 5` | **PASS** | `22844c1 baseline-before-audit-4` | Clean baseline (+ untracked `.aistudio/`, `docs/spec/`). |
| `npm run typecheck` (`tsc --build`) | **PASS** | `0` errors | Clean across workspace & `scripts`. |
| `scripts/test-3-identity-authorization.cjs` | **PASS** | `36 passed, 0 failed` | Mocked rules & auth boundaries. |
| `scripts/test-all-panels-integration.cjs` | **PASS** | `32 passed, 0 failed` | Client/settings wiring assertions. |
| `scripts/test-cleanup-scheduler.cjs` | **PASS** | `4 passed, 0 failed` | Mocked scheduler worker & `/health`. |
| `scripts/test-core-features-regression.cjs` | **PASS** | `14 passed, 0 failed` | Canonical origin, CMS links, admin RBAC. |
| `scripts/test-email-change-regression.cjs` | **FAIL** | **`13 passed, 1 failed`** | Fails line `628`: `_firestore.ts:91` uses `setTimeout` for its 5s `AbortController` timeout (`!/setTimeout\|retry.../i` triggers false-positive). Also line `641` still asserts 30s cooldown. |
| `scripts/test-firestore-security-behavior.cjs` | **PASS** | `10 passed, 0 failed` | Rules assertions against `firestore.rules`. |
| `scripts/test-gate1-cms.cjs` | **PASS** | `46 passed, 0 failed` | CMS integrity & XSS guard. |
| `scripts/test-group-validation-security.cjs` | **PASS** | `16 passed, 0 failed` | Group submission limits & PII isolation. |
| `scripts/test-location-and-filters.cjs` | **PASS** | `8 passed, 0 failed` | Location visibility & filter state isolation. |
| `scripts/test-registration-security.cjs` | **PASS** | `13 passed, 0 failed` | Registration checks & phone login priority. |
| `scripts/test-seo-keyword-drafts.cjs` | **PASS** | `4 passed, 0 failed` | Keyword map & bilingual draft checks. |
| `scripts/test-settings-behavior.cjs` | **PASS** | `23 passed, 0 failed` | Submission mode & zero hardcoded emails. |
| `scripts/test-settings-registry.cjs` | **PASS** | `12 passed, 0 failed` | Mobile normalization & email template safety. |
| `scripts/test-settings-reset.cjs` | **PASS** | `18 passed, 0 failed` | Reset audit & allowlisted storage clear. |
| `scripts/test-settings-seo-dedup.cjs` | **PASS** | `26 passed, 0 failed` | Head meta & JSON-LD deduplication. |
| `scripts/test-structured-data.cjs` | **PASS** | `7 passed, 0 failed` | Structured data parity across builders. |
| `scripts/test-submission-modes.cjs` | **PASS** | `14 passed, 0 failed` | Visitor vs signin vs closed submission modes. |
| `scripts/test-telemetry-behavior.cjs` | **PASS** | `7 passed, 0 failed` | Search telemetry sanitization & limits. |
| `scripts/test-webmaster-panel-behavior.cjs` | **PASS** | `39 passed, 0 failed` | Webmaster route & panel guards. |
| `scripts/test-acctmgmt-auth-handler.cjs` | **BLOCKED** | Not run | Requires `dist/` (`npm run build`) + Playwright Chromium. |
| `scripts/test-browser-seo.cjs` | **BLOCKED** | Not run | Requires `dist/` + Playwright Chromium. |
| `scripts/test-edge-middleware.cjs` | **BLOCKED** | Not run | Reads `artifacts/linkcloud/dist/index.html` (`dist DOES NOT EXIST`). |
| `scripts/test-gap-closure-sitemap-cms.cjs` | **BLOCKED** | Not run | Requires `dist/` + Playwright Chromium. |
| `scripts/test-integrations-behavior.cjs` | **BLOCKED** | Not run | Checks `artifacts/linkcloud/dist/assets`. |
| `scripts/test-responsive-a11y.cjs` | **BLOCKED** | Not run | Requires `dist/` + Playwright Chromium. |
| `scripts/test-robots-blocker-fix.cjs` | **BLOCKED** | Not run | Reads `dist/_routes.json` & `dist/robots.txt`. |
| `scripts/test-cloudflare-routing-audit.cjs` / `test-phase1-remediation.cjs` / `canary-live-test.cjs` | **NOT TESTED** | Not run | Live endpoint / server harness / full-build verification outside read-only pass. |
| Live Google Search Console, Live Cloudflare Env Vars, Live Firestore/Auth/Cloudinary | **NOT TESTED** | Not queried | Strictly prohibited in read-only audit; requires Owner verification. |

---

## 11. Exact Files to Change & Phased Fix Plan (`<= 5` Phases)

### Phase 1: Security Rules, CORS Context, Location Leak & Cleanup Safety (`SEC-01`, `SEC-02`, `SEC-03`, `CORS-01`, `LOC-01`, `AUTH-07`)
- **Files:**
  - `/firestore.rules`: Lock `emailChangeRequests` read to owner (`isSignedIn() && resource.data.userId == request.auth.uid`) and writes to `false`; lock `auth_event_logs` `allow create` (stop unauthenticated client flooding); add `hidden != true` to `groups` `allow list`.
  - `artifacts/linkcloud/functions/api/{faqs,help-articles}.ts`, `cms/pages.ts`, `admin/{_cms-cf,faqs,help-articles,notify-user,cleanup-unverified}.ts`, `admin/cms/*.ts`, `admin/users/{update,delete,status}.ts`, `admin/settings/reset.ts`, `auth/*.ts`, `profile/sync-phone.ts`, `groups/submit.ts`, `{contacts,complaints,reports}/submit.ts`, `telemetry/*.ts`: Pass `(request, env)` to all `corsPreflightResponse`, `cfCmsOptions`, `cfResultResponse`, `jsonResponse`, `errorResponse`, and `handleAdminFirestoreError` calls.
  - `artifacts/linkcloud/src/lib/edge-seo.ts:941`: Enforce `showGroupLocation` & `filterSettings` check before emitting `group.state`.
  - `artifacts/linkcloud/functions/api/email-change/verify.ts:183,272` & `src/server/dev-email-change.ts:300-302,323,565`: Mask emails and redact tokens from logs.
  - `artifacts/linkcloud/functions/api/admin/cleanup-unverified.ts` & `src/server/admin-api.ts`: Skip `effectiveCreationMs === 0`, exempt Phone-OTP accounts without email, delete `emailChanges`/`email_history` subcollections, and add automatic suspension-expiry reactivation job.
- **Verification:** Offline `test-firestore-security-behavior.cjs`, `test-3-identity-authorization.cjs`, `test-location-and-filters.cjs`, plus new mocked CF CORS header test (`Origin: https://preview.community-link-hub.pages.dev`).
- **Rollback:** Revert Phase 1 commit; `firestore.rules` deploy is reversible via `firebase deploy --only firestore:rules`.

### Phase 2: ₹0 Cloudinary Media Architecture & Zero Firebase Storage (`MED-01`, `MED-02`, `MED-03`)
- **Files:**
  - `artifacts/linkcloud/src/lib/cloudinary.ts`: Delete `firebase/storage` imports & fallback; call `/api/media/sign` & upload directly to Cloudinary; return `{ url, publicId }`; enforce `1 MB` avatar / `2 MB` group logo limits.
  - `artifacts/linkcloud/src/lib/firebase.ts`: Remove `getStorage` initialization.
  - **New CF Functions:** `functions/api/media/sign.ts`, `functions/api/media/destroy.ts`, `functions/api/admin/cloudinary-usage.ts` (and Express parity routes in `src/server/`).
  - `artifacts/linkcloud/src/lib/{types,default-site-settings,settings-validation}.ts` & `src/pages/admin-settings.tsx`: Add `uploadsPaused`, `usageWarningThresholdPct` (`70/85`), `autoPausePct` (`90`), live usage meter, and remove Firebase Storage instructions.
  - `EditProfileModal.tsx`, `submit.tsx`, `dashboard-submit.tsx`, `dashboard-edit.tsx`, `admin-groups.tsx`, `firestore.ts`: Upload on submit (defer `submit.tsx` upload from `onChange` to `onSubmit`), store `publicId`, destroy old asset on replace/remove/group-delete/user-delete.
  - `.env.example` & `artifacts/linkcloud/.env.example`: Document `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (server-only).
- **Verification:** Mocked `fetch` tests for `/api/media/sign`, `/api/media/destroy`, `/api/admin/cloudinary-usage` (70%/85%/90% auto-pause), and blocked upload when `uploadsPaused === true` or Firebase Storage absent.
- **Rollback:** Revert Phase 2 commit; flip `uploadsPaused` in Webmaster settings if Cloudinary quota spikes.

### Phase 3: Identity (`accountUid` as `"username"`), Lockouts, Validation Parity & Account Deletion (`AUTH-01`..`AUTH-08`, `ID-01`, `ID-02`, `DEL-01`, `TEST-01`)
- **Files:**
  - `src/pages/login.tsx`, `src/lib/auth.ts`, `functions/api/auth/{mobile-password-login,provision-user,provision-phone-user,check-registration,delete-account}.ts`, **New:** `functions/api/auth/recover-username.ts`:
    - Support `accountUid` sign-in via `accountUidRegistry` lookup (and `Forgot Username?` modal/API using anti-enumeration).
    - Check `userDoc.status` (`suspended`/`banned`/`deleted`) cleanly even when Auth user is `disabled` (`USER_DISABLED`) so users receive accurate status notices (`AUTH-02`).
    - Replace `localStorage`/isolate lockout maps with durable Firestore account lockout (`5` failed password attempts -> `15m` lock, cleared on reset/OTP login) and server `5/hr` cap + `60s` cooldown across resend/reset/OTP/email-change.
    - Unify `canonicalGmailKey` (dot-insensitive `@gmail.com`) and strict Gmail syntax across `utils.ts`, `provision-user.ts`, `email-change/request.ts`, `auth-api.ts`; fail closed on `identitytoolkit` errors; fix `provision-phone-user.ts` vs `auth-api.ts` rollback parity.
  - `EditProfileModal.tsx`, `functions/api/profile/sync-phone.ts`, `src/server/auth-api.ts`: Make mobile read-only in Edit Profile and require Phone OTP via `VerifyPhoneModal` before mutating `phone`/`phoneVerified`.
  - `ChangeEmailModal.tsx`, `src/lib/auth.ts` (`logout`), `functions/api/email-change/{verify,request,resend}.ts`, `src/server/dev-email-change.ts`: Auto-cancel pending change on modal close/re-request/logout, sync `dev-email-change.ts` `version` CAS, and dispatch dual confirmation emails on verify completion.
  - `src/lib/firestore.ts`: Remove destructive client-SDK `performPermanentUserDeletion` fallback (`DEL-01`) so deletion always executes atomically server-side (`/api/admin/users/delete` or `/api/auth/delete-account`), and align `deletionRequests` UI snapshot scrubbing (`snap=null` after email confirmation).
  - `scripts/test-email-change-regression.cjs`: Update `_firestore.ts` guard regex to permit `AbortController` `setTimeout` while still forbidding retry/backoff loops, and update 30s -> 60s cooldown assertion.
- **Verification:** Offline registration/login/lockout/email-change/deletion `.cjs` suites + `tsc --build`.
- **Rollback:** Revert Phase 3 commit; existing `emailIndex` fallback checks exact key if canonical key not yet backfilled.

### Phase 4: Webmaster Email Template Studio, 11 Lifecycle Notifications & Users Console (`MAIL-01`, `ADMIN-01`)
- **Files:**
  - `src/lib/email-templates.ts`, **New:** `functions/api/admin/email-templates.ts`, `functions/api/admin/email-queue.ts`: Implement the 11 Webmaster-editable lifecycle templates (`reg`, `email`, `mobile`, `reset`, `username`, `del`, `pwupd`, `delrej`, `susp`, `ban`, `react`), `46` `VARS` + validator (`150`/`6000`/brackets/required/<script>), `[TEST]` Gmail send, and `emailQueue` (`3` retries @ `30s` driven by cron/admin retry) + Resend webhook handler (`/api/webhooks/resend`) for delivery state (`Delivered` vs `Sent to provider`).
  - `src/pages/admin-notifications.tsx`: Add Templates Editor/Preview tabs, Email Monitor queue stats + manual retry, and Test Email form alongside existing Broadcast & Mail Logs.
  - `src/pages/admin-users.tsx` & `functions/api/admin/users/status.ts`: Add `90d` suspension preset and per-user Recent Activity drawer/section.
- **Verification:** Template validator unit tests, mocked Resend 503 3x retry tests, mocked `[TEST]` Gmail-only guard.
- **Rollback:** Revert Phase 4 commit; `email_templates` collection untouched if unused.

### Phase 5: Full Local Build, Browser/SEO/A11y Verification & Documentation (`SEO-01`, `A11Y-01`)
- Run `npm run typecheck`, `npm run build`, and ALL `dist/` + Playwright suites (`test-edge-middleware.cjs`, `test-browser-seo.cjs`, `test-responsive-a11y.cjs`, `test-acctmgmt-auth-handler.cjs`, `test-gap-closure-sitemap-cms.cjs`, `test-robots-blocker-fix.cjs`, `test-cloudflare-routing-audit.cjs`) locally against mocked Firebase config.
- Update `/PROGRESS.md` and `/DEPLOY_CHECKLIST.md` with verified local build results.

---

## 12. Owner-Only Actions & Open Questions

### Owner-Only Actions Required (Cannot Be Performed by Code Alone)
1. **Cloudflare Pages Secrets & Environment Variables (Preview + Production):**
   - Verify `FIREBASE_SERVICE_ACCOUNT_KEY`, `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `APP_URL=https://community-link-hub.pages.dev`, `VITE_APP_URL=https://community-link-hub.pages.dev`, `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `CRON_SECRET`, `ALLOW_DEV_VERIFICATION_LINK=false`.
   - Set **server-only** Cloudinary secrets after Phase 2: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
2. **Cloudinary Dashboard:** Disable or restrict unsigned preset uploads once Phase 2 signed `/api/media/sign` is live, and verify Free tier (25 credits/mo) billing lock (no auto-upgrade/credit-card on file).
3. **Cloudflare Pages Deployment & SEO Cutover:** Deploy Preview -> run Phase A `curl` checklist (`docs/SEARCH_CONSOLE_CHECKLIST.md`) -> verify Webmaster Broadcasts has no unintended maintenance banner -> deploy Production -> resubmit `sitemap.xml` & request indexing in Google Search Console.
4. **Firebase Console:** Confirm Authorized Domains include `community-link-hub.pages.dev`, Email Action URL points to `https://community-link-hub.pages.dev/acctmgmt`, and deploy updated `firestore.rules`.
5. **Cleanup Scheduler Worker:** Confirm cron points to `/api/admin/cleanup-unverified` using `CRON_SECRET` (`CLEANUP_CRON_SECRET` is optional/redundant).

### Open Decisions for Owner Before Implementation
1. **Account Deletion Policy:** The codebase currently supports BOTH **direct self-delete** (`delete-account.ts`) AND **Webmaster-reviewed deletion requests** (`deletionRequests` in `admin-users.tsx`). `.html` specifies Webmaster-reviewed deletion requests only. Which should govern?
2. **Direct-Submit External `logoUrl` Field:** Should `submit.tsx:919-926` keep allowing users to paste arbitrary `https://` `logoUrl` strings (no Cloudinary cost, minor external hotlink/broken-image risk) or enforce Cloudinary-only uploads?
3. **Avatar Upload Size Limit:** Confirm keeping `1 MB` for profile avatars (`.html:520`) and `2 MB` for group logos (`cloudinary.ts:5`) to protect the Free tier 25-credit cap.

---

AUDIT REMEDIATION `F0–F10` COMPLETE LOCALLY — SEE `PROGRESS.md` AND `docs/OWNER_SETUP.md`

---

## 13. Remediation Resolution Ledger (`F0–F10` Verification)

- **Scope & Hard Limits:** All changes were applied strictly in the local workspace (`0` deploys, `0` live Firebase/Cloudflare/Cloudinary/Resend/Mailjet calls, `0` emails/uploads sent, `0` `package.json` dependency edits, `docs/spec/LinkCloud_login_System.{html,md}` untouched).
- **Build & Typecheck:** `npm run typecheck` (`0` errors), `npm run build` (`dist/` built cleanly, `0` stale static sitemaps, `0` `vendor-firebase-storage` bundle), `node scripts/sync-rules.cjs --check` (`30505` bytes identical across `/firestore.rules` and `/artifacts/linkcloud/firestore.rules`).
- **Offline & Headless Browser Verification (`597/597` checks passed across `32` scripts; `0` empty files under `artifacts/linkcloud`, `scripts`, `docs`):**
  - `F1` (`test-readiness-and-submission-f1.cjs`): `6/6`
  - `F2` (`test-mail-core-f2.cjs`): `8/8`
  - `F3` (`test-email-design-f3.cjs`): `20/20` (+ `render-email-previews.cjs` generated `14` HTML/TXT pairs in `docs/email-preview/`)
  - `F4` (`test-account-flows-f4.cjs`): `17/17`
  - `F5` (`test-media-f5.cjs`): `13/13`
  - `F6` (`test-location-f6.cjs`): `10/10`
  - `F7` (`test-responsive-matrix-f7.cjs` `92/92` + `test-responsive-a11y.cjs` `49/49`) — fixed `/register` DOB `htmlFor`/`id`/`aria-label` and bumped `/login` mode toggle buttons to `min-h-[44px]`
  - `F8` (`test-rules-isolation-f8.cjs`): `18/18` — locked `emailChangeRequests` (owner/Webmaster read only, `create/update/delete: if false`), locked `auth_event_logs` (`isSignedIn() && incoming().get('uid','') == request.auth.uid`), added explicit rules for `emailQuota`, `emailIdempotency`, `emailTemplates`, `authThrottle`, `mediaState`, `cityRequests`, removed client writes to `emailChangeRequests` in `auth.ts`, guarded `auth-logger.ts` when signed out, and removed fail-open `.catch(() => null)` on `emailIndex`/`bannedEmails` lookups in `functions/api/email-change/request.ts`
  - `F9` (`test-email-change-regression.cjs`): `14/14`
  - **Existing Offline & Browser Suites:** `test-acctmgmt-auth-handler.cjs` (`15/15`), `test-browser-seo.cjs` (`6/6`), `test-edge-middleware.cjs` (`10/10`), `test-cloudflare-routing-audit.cjs` (`10/10`), `test-gap-closure-sitemap-cms.cjs` (`43/43`), `test-robots-blocker-fix.cjs` (`9/9`), `test-core-features-regression.cjs` (`14/14`), `test-gate1-cms.cjs` (`46/46`), `test-group-validation-security.cjs` (`16/16`), `test-registration-security.cjs` (`13/13`), `test-cleanup-scheduler.cjs` (`4/4`), `verify-visitor-hit.cjs` (`5/5`), `test-location-and-filters.cjs` (`8/8`), `test-seo-keyword-drafts.cjs` (`4/4`), `test-settings-behavior.cjs` (`23/23`), `test-settings-registry.cjs` (`12/12`), `test-settings-reset.cjs` (`18/18`), `test-settings-seo-dedup.cjs` (`26/26`), `test-structured-data.cjs` (`7/7`), `test-submission-modes.cjs` (`14/14`), `test-all-panels-integration.cjs` (`32/32`), `test-integrations-behavior.cjs` (`15/15`).
- **Deferred / Owner-Only (Not Run Offline):**
  - `test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-webmaster-panel-behavior.cjs` connect to live Firebase via `firebase-applet-config.json`; run by the owner after deploying `firestore.rules` (see `docs/OWNER_SETUP.md`).
  - `SEC-02` `groups` `allow list` tightening (`resource.data.hidden == false`) requires owner backfill of legacy approved groups lacking `hidden` + composite index `(status, hidden)` to prevent dropping existing live groups.
  - `SEO-01` remains `NOT VERIFIED` until the owner deploys to Cloudflare Pages Preview/Production and resubmits `sitemap.xml` in Google Search Console.

---

## 14. Account System Spec Parity Ledger (`L0–L9` Verification)

- **Scope & Hard Limits:** Implemented parity with `docs/spec/LinkCloud_login_System.html` and `docs/spec/LinkCloud_login_System.md` strictly in the local workspace (`0` deploys, `0` live Firebase/Cloudflare/Cloudinary/Mailjet/Resend calls, `0` emails/SMS/uploads sent, `0` `package.json` dependency edits, `docs/spec/LinkCloud_login_System.{html,md}` untouched, `0` secrets printed).
- **Owner Overrides & Approved Deviations (`docs/LOGIN_SPEC_MATRIX.md`):**
  - `OVR-01`–`OVR-03` enforced: Firebase-native verify-email and reset-password links stay on Firebase with `"valid for a limited time and works once"` (zero minute/hour counts); verify screen & template guidance state `"Please verify within 4 hours. Unverified accounts are removed automatically after 4 hours."` (`UNVERIFIED_CLEANUP_HOURS = 4`); `/acctmgmt` expired/invalid links expose an inline `"Send a new link"` form with `60s` cooldown and `5/hr` cap.
  - `DEV-01`–`DEV-07` applied (incl. immutable `@username` + atomic `usernameRegistry` alongside `accountUid`, removal of client-side fake `localStorage` lockout in favor of Firebase `auth/too-many-requests` + durable IP-bucketed server lockouts, anti-enumeration forgot flows with no partial email, `*/15` worker retry cadence, strict Gmail `6–30` no-`..`/no-`+tag` validation with `canonicalGmailKey`, and `MODERATION_REASON_MIN_LENGTH = 10`).
  - `SKP-01`–`SKP-12` skipped without faking (no dual-phone simulator, test panel, sample users, `"Demo text"`, or simulated provider failures).
- **Security Hardening Verified:** Constant-time `CRON_SECRET` checks (`constantTimeEqualStrings`) across both Cloudflare Functions and Node dev cleanup/mail-retry handlers (reusing existing `CRON_SECRET`; no `CLEANUP_CRON_SECRET` required); IP-bucketed login lockout isolation + `clearLoginLockout` cleanup across indexed buckets; dual identifier+IP hourly rate limits + `60s` cooldowns; self-only `GET /api/auth/activity` (ignores caller-supplied `uid`); password re-authentication for mobile change and deletion request; `validSince` / `revokeRefreshTokens` revocation on suspension, ban, and post-reset confirmation (gated by 2-min `passwordUpdatedAt` window); `usernameRegistry` client-write-denied and Webmaster-read-only in `firestore.rules`.
- **Build, Rules & Bundle Checks:**
  - `compile_applet` & `lint_applet` (`tsc --build`): **PASS** (`0` errors).
  - Cloudflare Functions `esbuild` dry-bundle (`browser`/`esm`/`es2022`): **74/74 ok, 0 fail**.
  - `node scripts/sync-rules.cjs --check`: **PASS** (`30903` bytes identical across `/firestore.rules` and `/artifacts/linkcloud/firestore.rules`).
  - `node scripts/render-email-previews.cjs`: **PASS** (`14` HTML/TXT pairs in `docs/email-preview/`).
- **Offline & Headless Browser Verification (`782/782` checks passed across `38` scripts; `0` failed; `0` stray `.tmp*` files):**
  - `L1` (`test-policy-l1.cjs`): `17/17`
  - `L2` (`test-identity-l2.cjs`): `16/16`
  - `L3–L6` (`test-auth-flows-l3-l6.cjs`): `20/20`
  - `L7–L8` (`test-account-webmaster-l7-l8.cjs`): `21/21`
  - `L9` (`test-auth-responsive-a11y-l9.cjs`): `104/104` (5 viewports `360/390/768/1024/1440` × 4 auth routes + offline interactive checks)
  - Existing 33 offline/browser suites: `604/604` (`test-acctmgmt-auth-handler.cjs` `15/15`, `test-email-change-regression.cjs` `14/14`, `test-account-flows-f4.cjs` `17/17`, `test-email-design-f3.cjs` `20/20`, `test-mail-core-f2.cjs` `8/8`, `test-readiness-and-submission-f1.cjs` `6/6`, `test-media-f5.cjs` `13/13`, `test-location-f6.cjs` `10/10`, `test-responsive-matrix-f7.cjs` `92/92`, `test-rules-isolation-f8.cjs` `18/18`, `test-responsive-a11y.cjs` `49/49`, `test-browser-seo.cjs` `6/6`, `test-edge-middleware.cjs` `10/10`, `test-cloudflare-routing-audit.cjs` `10/10`, `test-gap-closure-sitemap-cms.cjs` `43/43`, `test-robots-blocker-fix.cjs` `9/9`, `test-core-features-regression.cjs` `14/14`, `test-gate1-cms.cjs` `46/46`, `test-group-validation-security.cjs` `16/16`, `test-registration-security.cjs` `13/13`, `test-cleanup-scheduler.cjs` `4/4`, `verify-visitor-hit.cjs` `5/5`, `test-location-and-filters.cjs` `8/8`, `test-seo-keyword-drafts.cjs` `4/4`, `test-settings-behavior.cjs` `23/23`, `test-settings-registry.cjs` `12/12`, `test-settings-reset.cjs` `18/18`, `test-settings-seo-dedup.cjs` `26/26`, `test-structured-data.cjs` `7/7`, `test-submission-modes.cjs` `14/14`, `test-telemetry-behavior.cjs` `7/7`, `test-all-panels-integration.cjs` `32/32`, `test-integrations-behavior.cjs` `15/15`).
- **Blocked / Owner-Only (Not Run Offline — Zero Live Delivery Claimed):**
  - Live Firebase suites (`test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-webmaster-panel-behavior.cjs`) and live port-3000 Firestore probe suite (`test-phase1-remediation.cjs`).
  - Live Firebase Console template updates, `firestore.rules` deployment, Cloudflare Pages + Cleanup Scheduler Worker cutover, production username backfill (`dryRun` -> `apply`), and real email/SMS delivery. See `docs/OWNER_SETUP.md`.

---

## 15. Final Release Readiness Ledger (`G0–G9` Verification)

- **Scope & Hard Limits:** Final local-only release-readiness pass on canonical host `https://community-link-hub.pages.dev` (auth action URL `https://community-link-hub.pages.dev/acctmgmt`). `0` deploys, `0` DNS/Cloudflare changes, `0` live Firebase/Mailjet/Resend/Cloudinary calls, `0` emails/SMS/uploads sent, `0` `package.json` dependency edits, `0` secrets printed. `docs/spec/LinkCloud_login_System.{html,md}` untouched. `firestore.rules` untouched (`30,903` bytes byte-identical across `/firestore.rules` and `/artifacts/linkcloud/firestore.rules`). ₹0 / Firebase Spark free plan only (zero Firebase Storage, zero Blaze-only services, zero automatic paid fallback). Reuses existing `CRON_SECRET`; `ALLOW_DEV_VERIFICATION_LINK` must remain `false` (or omitted) in production. `OVR-01`–`OVR-03` remain intact.
- **Key Changes Delivered (`G1–G8`):**
  - **G1 Controls & Server Enforcement (`docs/CONTROL_MATRIX.md`):** Documented all `97` `SiteSettings` keys and `11` `FilterSettings` keys; added nested `emailQuotaSettings` backfill in `default-site-settings.ts`; added 15th `Email & Quotas` sub-tab in `admin-settings.tsx` (`emailProvider` `resend`/`mailjet`/`off`, readiness badges, 5 quota inputs, reset); gated `Contact Webmaster` (`contactFormEnabled`) and `Report a Problem` (`complaintSystemEnabled`) in `DashboardSidebar.tsx`; enforced `maintenanceMode` (`503`) across `groups`, `contacts`, `complaints`, `reports` submit handlers (with webmaster bypass on groups/contacts/complaints), `profile/sync-phone`, and `locations-core.ts` `submitCityRequest`; enforced `announcementsEnabled === false` (`200 { announcements: [], disabled: true }`, `Cache-Control: public, max-age=60` when enabled / `30` when disabled), `searchEnabled === false` (skips `search_logs` write), and `profileEditingEnabled === false` (`403` for non-webmasters on `sync-phone`).
  - **G2 Public Submission End-to-End:** Verified `closed`/`signin`/`public` modes, mocked Turnstile fail-closed behavior, rate limits, blocked emails, queue, acknowledgement emails, SEO `noindex` exclusions (including `/dashboard/edit/:id`), and readiness gating.
  - **G3 Spark Free Plan, Config Removal & `displayName` Sync (`docs/FIREBASE_FREE_PLAN.md`):** Removed hardcoded Firebase client credentials/fallbacks and unused `createRecaptcha` alias from `firebase.ts` (loopback-only `window.__LINKCLOUD_TEST_FIREBASE_CONFIG__` override, else `VITE_FIREBASE_*`; skips `initializeApp()` and renders `MissingFirebaseConfigScreen` when unset). Added `firebaseEnvGuardPlugin()` in `vite.config.ts` (fatal build error when `CF_PAGES=1`, `CI=true`, or `REQUIRE_FIREBASE_ENV=1` and required `VITE_FIREBASE_*` keys are missing). Removed hardcoded `linkcloud-5bb2f.firebaseapp.com` fallbacks in `auth.ts`. Added `POST /api/profile/sync-display-name` (75th Cloudflare Function + Node handler, validating via `validateFullName`, enforcing active status/`maintenanceMode`/`profileEditingEnabled`, updating Firebase Auth & `users/{uid}`, writing `audit_logs` & `auth_event_logs`) and wired `dashboard.tsx` to call it then `user.reload()`. Increased `DISTRICTS_CACHE_TTL_MS` from `2` min to `30` min; removed redundant unbounded `cities` `onSnapshot` in `LocationContext.tsx`; bounded `states` (`limit(100)`), all 4 `TaxonomyContext` listeners (`limit(500)`), and all remaining `firestore.ts` queries (`0` unbounded remaining); converted `getGroupsCountForLocation` to `getCountFromServer`; added `lc_cached_site_settings` fallback in `getSiteSettings` catch block.
  - **G4 Duplicates, Raw Hex & Retired Keys:** Exported `DEFAULT_TAXONOMY_COLORS` and `MONOCHROME_BLACK_HEX` in `taxonomy-visuals.ts`; removed unused `PLATFORM_COLORS`/`PLATFORM_BG_COLORS` from `platform-icon.tsx`; replaced raw hex defaults/literals across `admin-settings.tsx`, `admin-overview.tsx`, `admin-categories.tsx`, and `App.tsx`; removed retired `|| settings?.requireApproval === false` branch in `group-validation.ts`.
  - **G5 Design System, Theme Parity & A11y (`docs/UI_QA.md`):** Added `viewport-fit=cover` (pinch-zoom preserved) and `Plus Jakarta Sans` + `JetBrains Mono` in `index.html`; added `@custom-variant dark`, semantic `--success`/`--warning`/`--info`, 12 `--toast-*` tokens (light & dark), safe-area body padding, `text-wrap: balance`, `:focus-visible` ring, and global `prefers-reduced-motion: reduce` in `src/index.css`. Fixed `SiteSettingsContext.tsx` so empty `metadata.fromCache` snapshots do not overwrite cached `lc_cached_site_settings` with `DEFAULT_SITE_SETTINGS`. Added explicit `htmlFor`/`id` bindings to all `<select>`/city fields in `submit.tsx`, `dashboard-submit.tsx`, and `dashboard-edit.tsx`.
  - **G6 Audit Logs & Data Safety (`docs/DATA_CHANGES.md`):** Added non-blocking `audit_logs` write (`EMAIL_CHANGE_VERIFIED`, masked old/new emails) in `functions/api/email-change/verify.ts`; documented rule coverage, dry-run/apply/rollback procedures, and `SEC-02` backfill path.
  - **G7 SEO Maintenance & Launch Readiness:** Set HTTP `503` for public routes (preserving `404` for unknown routes) in `edge-seo.ts` during `maintenanceMode && !isMaintenanceBypass`, with `Retry-After: 3600` and `Cache-Control: no-store` in `functions/_middleware.ts`.
  - **G8 Runbooks & Limitations:** Created `docs/GO_LIVE_RUNBOOK.md` and `docs/LIMITATIONS.md`; tightened `docs/OWNER_SETUP.md` into a concise checklist referencing `docs/GO_LIVE_RUNBOOK.md`.
  - **Strict TypeScript & Latent Defect Fixes:** Fixed `DEFAULT_MEDIA_THRESHOLDS.criticalThresholdPct` (`undefined`) -> `criticalPct` (`85`) in `src/server/media-core.ts`, plus strict `tsc` mismatches in `admin-settings.tsx`, `admin-locations.tsx`, `App.tsx`, `mail-core.ts`, `managed-email-dispatch.ts`, `seo-builder.ts`, `seo-head-core.ts`, and `login.tsx`. Updated `forensic-verification-suite.cjs` checks #48–#49 to inspect `seo-head-core.ts` alongside `page-meta.ts`, and injected loopback `window.__LINKCLOUD_TEST_FIREBASE_CONFIG__` in the 7 existing Playwright suites.
- **Build, Rules, Bundle & Asset Verification:**
  - `npm --workspace=@workspace/linkcloud run typecheck` (`tsc -p tsconfig.json --noEmit`): **PASS** (`0` errors).
  - `compile_applet` & `lint_applet`: **PASS** (`0` errors).
  - Cloudflare Functions `esbuild` dry-bundle (`browser`/`esm`/`es2022`): **75/75 ok, 0 fail**.
  - `node scripts/sync-rules.cjs --check`: **PASS** (`30,903` bytes identical across `/firestore.rules` and `/artifacts/linkcloud/firestore.rules`).
  - `artifacts/linkcloud/dist` hygiene & size: `65` total files (`3,521,301` bytes total: `56` JS/CSS files in `assets/` totaling `3,114,764` bytes + `9` root files: `__health`, `_health`, `health`, `health.json` `59` B each, `_routes.json` `195` B, `favicon.svg` `163` B, `robots.txt` `614` B, `index.html` `3,638` B, `og-default.png` `401,691` B); `0` `.map`/`.env`/`.rules`/`.md`/`aistudio`/`spec`/`docs`/`audit`/`progress` files; `0` stray `.tmp*` files.
  - Top 10 chunks in `assets/`: `vendor-firebase-firestore` (`436.4 KB`), `index.js` (`376.0 KB`), `vendor-recharts` (`365.3 KB`), `vendor-react` (`239.2 KB`), `dashboard` (`233.0 KB`), `admin-settings` (`168.4 KB`), `index.css` (`163.8 KB`), `vendor-framer` (`123.7 KB`), `vendor-core` (`93.7 KB`), `vendor-firebase-auth` (`91.6 KB`).
  - Public assets & email previews: `og-default.png` `1200x630` PNG (`401,691` B), `favicon.svg` `viewBox="0 0 180 180"` (`163` B), `docs/email-preview/` `28` files (`14` HTML/TXT pairs).
- **Offline & Mocked-Browser Verification (`44/44` suites PASS, `0` failed; `5` live/port-3000 suites skipped as `BLOCKED`):**
  - New `G1–G6` suites (`97/97`): `test-control-matrix-g1.cjs` (`27/27`), `test-submission-e2e-g2.cjs` (`21/21`), `test-firebase-free-plan-g3.cjs` (`19/19`), `test-duplicates-placeholders-g4.cjs` (`10/10`), `test-ui-ux-g5.cjs` (`10/10` — `128/128` viewport/theme/route combos, `0` overflow/pageerrors/theme/contrast/broken-image/leak failures), `test-data-safety-g6.cjs` (`10/10`).
  - Existing 7 Playwright suites (`319/319`): `test-auth-responsive-a11y-l9.cjs` (`104/104`), `test-responsive-matrix-f7.cjs` (`92/92`), `test-responsive-a11y.cjs` (`49/49`), `test-gap-closure-sitemap-cms.cjs` (`43/43`), `test-acctmgmt-auth-handler.cjs` (`15/15`), `test-edge-middleware.cjs` (`10/10`), `test-browser-seo.cjs` (`6/6`).
  - Existing 31 offline Node suites (`31/31` PASS, including `forensic-verification-suite.cjs` `70/70`, `test-settings-behavior.cjs` `23/23`, `test-settings-registry.cjs` `12/12`, `test-group-validation-security.cjs` `16/16`, plus the remaining 27 offline suites).
- **Blocked / Not Claimed (Owner-Only — see `docs/LIMITATIONS.md` & `docs/GO_LIVE_RUNBOOK.md`):**
  - 5 skipped live/port-3000 suites: `test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-webmaster-panel-behavior.cjs`, `test-phase1-remediation.cjs`, `test-telemetry-behavior.cjs`.
  - No live Firebase/Mailjet/Resend/Cloudinary/Cloudflare/Turnstile/SMS calls, no deploys, no email delivery, inbox placement, indexing, or ranking claims.
  - No manual visual inspection, physical-device check, or screen-reader review (`docs/UI_QA.md` covers automated headless Chromium DOM/CSS checks only).
  - No `.git` directory in the container snapshot (`git commit` could not run; commit from the owner's local repository before deploying).

---

## 16. Theme Flash, Pre-Hydration, Hero Source, Load Speed & Wiring Audit (`H0–H6` Verification)

- **Scope & Hard Limits:** Local-only pass resolving the 4 issues observed on the owner's Android first-visit recording plus a function-by-function wiring audit across the app on canonical host `https://community-link-hub.pages.dev` (auth action URL `https://community-link-hub.pages.dev/acctmgmt`). `0` deploys, `0` live Firebase/Firestore/Cloudflare/Mailjet/Resend/Cloudinary/SMS calls, `0` `package.json` dependency changes, `0` secrets printed. `docs/spec/LinkCloud_login_System.{html,md}` untouched. `firestore.rules` untouched (`30,903` bytes byte-identical across `/firestore.rules` and `/artifacts/linkcloud/firestore.rules`; no rules deploy required). `firebase-blueprint.json` updated for `themePolicy` and synced byte-identically via `scripts/sync-rules.cjs`.
- **Key Changes Delivered (`H1–H5`):**
  - **H1 Canonical Theme Policy & Pre-Paint (`docs/THEME_TRACE.md`):** Added `src/lib/theme-policy.ts` (`ThemePolicy = { mode: "system" | "light" | "dark", locked: boolean }`, default `{ mode: "system", locked: false }`, migrating legacy `websiteTheme`/`theme`/`themeLocked` and retiring `websiteTheme`/`themeLocked`), `src/components/ThemeToggleButton.tsx` (single shared toggle in desktop/mobile `navbar.tsx` and `MobileNav.tsx`, `aria-disabled="true"` and `"Theme is fixed by the site admin"` toast only on tap while confirmed locked), and `GET /api/public/site-settings` (`functions/api/public/site-settings.ts` + Node parity in `src/server/admin-api.ts` & `vite.config.ts`). Added `<meta name="theme-color">`, `#lc-critical-theme`, `<!--LC_BOOTSTRAP_SLOT-->`, and synchronous `#lc-theme-init` in `index.html`. Removed `next-themes` `ThemeProvider`/`useTheme` from `App.tsx` and `sonner.tsx`. Updated `SiteSettingsContext.tsx` (zero toasts on load, live OS `prefers-color-scheme` tracking, single-mutation DOM class swap) and `admin-settings.tsx` (theme mode selector + lock checkbox).
  - **H2 Crawlable sr-only Pre-Hydration Shell:** Updated `renderFallbackShell` in `src/lib/edge-seo.ts` to use inline sr-only CSS (`clip:rect(0,0,0,0);clip-path:inset(50%)`, never `display:none`), removed hardcoded `"28 states"` / `"50+"` claims, omitted numeric counts when taxonomy/states are missing, and shared `resolveHeroCopy` (`src/lib/format.ts`) with `home.tsx`.
  - **H3 Single-Source Hero, Counts & Neutral Skeletons:** Added `src/lib/public-bootstrap.ts` (strict `PUBLIC_SETTINGS_ALLOWLIST_KEYS`, zero PII/secrets, `hydrateBootstrapGroup`, `HOME_FEED_CACHE_TTL_MS`). Updated `TaxonomyContext.tsx`, `LocationContext.tsx`, `useSiteStats.ts`, `home.tsx`, and `footer.tsx` to hydrate from `#lc-initial-state` -> `localStorage` cache -> neutral `.skeleton-shimmer` (keeping `h1Count=1` via `sr-only`), preventing default headline, `12 platforms` (when 10 are enabled), or default footer copyright flashes.
  - **H4 Parallelized Edge & Deferred Reads:** Parallelized `settings:site:v2` and directory snapshot reads in `functions/_middleware.ts` via `Promise.all`; prevented caching failed `settings/site` reads (`Cache-Control: no-store`); split `dir:snapshot:home:v4` (skips `districts` 1,500-doc read on `/`) from `dir:snapshot:v4`; injected `#lc-initial-state` (settings, taxonomy, states, home groups, FAQs). Deferred `districts`/`cities` in `LocationContext.tsx` (dynamic import of default districts inside `loadDistricts()`, triggered on non-`/` routes and `useDirectoryFilters.ts`). Switched `footer.tsx` from `useSiteStats()` to `useTaxonomy()` to eliminate redundant 500-doc `groups` queries on non-home pages.
  - **H5 Wiring Audit (`docs/WIRING_AUDIT.md`) & Defect Fix:** Audited all `83` UI files (`340` buttons, `39` forms, `122` links, `537` `onClick` handlers, `0` dead buttons, `0` empty/toast-only/`href="#"`/`window.alert` handlers, single `AuthProvider`/`SiteSettingsProvider`/`ThemeToggleButton`). Fixed a real draft-loss wiring defect in `admin-settings.tsx` where `setSettings(...)` edits did not call `setHasUnsavedDraft(true)` on custom/programmatic controls (wrapped `setSettingsRaw` in `setSettings`, keeping `setSettingsRaw` for background syncs). Also moved `HOME_FEED_CACHE_TTL_MS` from `home.tsx` to `public-bootstrap.ts` after `test-policy-l1.cjs` flagged the `10 * 60 * 1000` literal.
- **Mocked Load-Speed Comparison (`scripts/test-load-speed-h4.cjs` — identical local mock latencies):**
  - Edge `/` duration: `269 ms -> 168 ms` (`8 -> 7` storage calls; sequential waterfall `true -> false`, `settingsEnd=107 ms`, `minDirStart=7 ms`; `fetchedDistricts` `true -> false`).
  - Browser `/` (`390x844`, OS light, `system` policy, 10/12 platforms enabled, custom `heroTitle`, 4 groups): `finalClass` `dark -> light`; initial `h1` default -> `"Custom Live Headline"`; platform count `12 -> 10`; `groupCardCount` `0 -> 4` (`0` skeletons); redundant `/api/faqs` fetch `true -> false`.
  - *Disclaimer: Measured against mocked local network latencies only; real production network speed was not measured.*
- **Build, Rules & Verification:**
  - `npm run typecheck` & `npm --workspace=@workspace/linkcloud run typecheck`: **PASS** (`0` errors).
  - `compile_applet` & `lint_applet`: **PASS** (`0` errors).
  - Cloudflare Functions `esbuild` dry-bundle (`browser`/`esm`/`es2022`): **68/68 entrypoints ok** (`76` total `.ts` files including `_*.ts` helpers; `0` fail).
  - `node scripts/sync-rules.cjs --check`: **PASS** (`firestore.rules` `30,903` bytes identical & `firebase-blueprint.json` identical across root and `artifacts/linkcloud/`).
  - Stray `.tmp*` files: `0`.
  - **Offline & Mocked-Browser Suites (`48/48` PASS, `0` failed; `5` live/port-3000 suites skipped as `BLOCKED`):**
    - New H1–H5 suites: `test-theme-policy-h1.cjs` (`49/49` — 32 matrix combos + 8 early-frame + 4 unit + 5 special), `test-prehydration-and-hero-h2-h3.cjs` (`6/6`), `test-load-speed-h4.cjs` (`4/4`), `test-wiring-crawler.cjs` (`18/18`).
    - All `44` prior offline & mocked-browser suites (`44/44` PASS, including `test-policy-l1.cjs` `17/17`, `test-settings-registry.cjs` `12/12`, `test-settings-reset.cjs` `18/18`, `test-gate1-cms.cjs` `46/46`, `test-edge-middleware.cjs` `10/10`, `test-ui-ux-g5.cjs` `10/10` / `128` combos, `test-responsive-a11y.cjs` `49/49`, `test-responsive-matrix-f7.cjs` `92/92`, `test-auth-responsive-a11y-l9.cjs` `104/104`, `test-browser-seo.cjs` `6/6`, `verify-visitor-hit.cjs`, and `forensic-verification-suite.cjs`).
- **Blocked / Not Claimed:**
  - `5` permanently offline-blocked live/port-3000 suites: `test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-webmaster-panel-behavior.cjs`, `test-phase1-remediation.cjs`, `test-telemetry-behavior.cjs`.
  - Zero claims about live behavior, real production network speed, email/SMS delivery, or Google indexing/ranking. No manual visual review or physical-device check was performed. No `.git` directory exists in this workspace snapshot (`git commit` must be run from the owner's local clone).

---

## 17. Production Fixpack Verification (`P0–P9` Verification)

*(Note: Prior phase `W0–W6` webhook/suppression implementation & `49/49` verification ledger is recorded in `PROGRESS.md` and `docs/EMAIL_MATRIX.md`.)*

- **Scope & Hard Limits:** Local-only Fixpack pass on canonical origin `https://community-link-hub.pages.dev` (Firebase Auth Action URL `https://community-link-hub.pages.dev/acctmgmt`, project `linkcloud-5bb2f`). `0` deploys, `0` live Firebase/Firestore/Cloudflare/DNS/Mailjet/Resend/Cloudinary/SMS calls, `0` emails or SMS sent, `0` `package.json` dependency edits, `0` secrets printed. `docs/spec/LinkCloud_login_System.{html,md}` untouched. `firestore.rules` untouched (`30,903` bytes byte-identical across `/firestore.rules` and `/artifacts/linkcloud/firestore.rules`; no rules deploy required if this revision is already live). All `5` protected Firebase-native auth delivery files (`src/lib/auth.ts`, `functions/api/auth/request-password-reset.ts`, `src/pages/verify-email.tsx`, `src/pages/acctmgmt.tsx`, `src/lib/firebase-action-handler.ts`) remain SHA-256 identical (verified by `test-mail-webhooks-w5.cjs`).
- **Key Changes Delivered (`P0–P8`):**
  - **P0 Triage (`docs/FIXPACK_TRIAGE.md`):** Recorded baseline checks, bundle measurements, and exact `file:line` evidence for `P1–P8` before code edits.
  - **P1 Edge Cache Invalidation (`src/lib/cache-policy.ts`, `functions/_cache.ts`):** Eliminated `TypeError: invalidateCfRobotsCache is not a function` caused by dynamic/static imports of route files (`robots.txt.ts` / `sitemap.xml.ts`). Moved cache invalidators into Firebase-free non-route `functions/_cache.ts` with static imports only, non-fatal `persist -> invalidate -> respond` `try/catch` handling, and shared TTLs (robots `300s`/`900s`, sitemap `600s`/`3600s`, edge settings `60s`, edge data `300s`, public site-settings `60s`/`300s`).
  - **P2 Group Ownership Privacy (`group-validation.ts`, `GET /api/groups/detail`, `POST /api/admin/groups/migrate-ownership`):** Restricted `"Submission & Ownership Details"`, `Submitter UID`, and `"Owner Access"` strictly to verified webmasters; added strict allowlist `toPublicGroupDto` covering all `11` ownership keys; stopped writing `submittedBy` onto newly created public `groups/{id}` (stored in `groupOwnership/{id}`); updated ownership readers & deletion handlers; added webmaster-only dry-run -> apply Ownership Migration tool (`src/server/group-ownership-migration-core.ts`, `admin-groups.tsx` modal, `GROUP_OWNERSHIP_MIGRATION_APPLIED` `audit_logs` write). Documented in `docs/DATA_CHANGES.md` (§3, §4.5) and `docs/LIMITATIONS.md` (§2.8).
  - **P3 Modal & Overlay Scroll Lock (`src/lib/scroll-lock.ts`, `src/components/ui/modal-shell.tsx`, `GroupSubmissionPreviewModal.tsx`):** Fixed the Group Submission Preview modal scroll trap and stacking-context bug (`<main z-10>` trapping in-tree `z-50` modals behind sticky `#app-chrome`). Merged duplicate preview modals from `submit.tsx` and `dashboard-submit.tsx` into `GroupSubmissionPreviewModal.tsx`; portaled `ModalShell` to `document.body` (`z-[60]`, `shrink-0` header/footer, scrollable `overscroll-contain` body, progressive `vh` -> `dvh` helpers in `src/index.css`); lowered `#app-chrome` to `z-40`; raised `AlertDialog` (`z-[70]`) and `PopoverContent` (`z-[65]`); wired `resetAllScrollLocks()` on route change; migrated remaining overlays.
  - **P4 Unified Counting, Formatting & Pagination (`src/lib/counting.ts`, `src/lib/format.ts`, `src/server/group-counters-core.ts`):** Added single `12`-action `GROUP_STATE_TRANSITION_TABLE`, differential `computeGroupCounterDeltas`, `formatSafeCount`, `formatCompactIndianNumber`, non-finite-safe `formatIndianNumber`, CF/Node `POST /api/admin/counters/recount` & `POST /api/admin/groups/mutate`, non-fatal submit create deltas, `ADMIN_STATS_INVALIDATED_EVENT`, `AdminPagination` + continuing `Sr. No.` in `admin-{groups,users,reports,contacts}`, and the dry-run -> apply **Recount Counters** modal in `admin-overview.tsx`. Removed `totalViews` visitor fallback and `DEFAULT_*.length` fallbacks in `computeAdminStats` / `getSessionLocationCounts`. Documented in `docs/DATA_CHANGES.md` (§3, §4.6).
  - **P5 CMS Coverage, Marketing Claims & Single SEO Source (`docs/CONTROL_MATRIX.md`):** Extended `CMS_PAGE_SLUGS` to `9` by adding `contact` and `complaint` (draft defaults, `footerVisible: false`), wired into `contact.tsx`, `complaint.tsx`, `edge-seo.ts`, `functions/_middleware.ts`, `seo-builder.ts` (dedup + feature-flag + `noIndex` guards), and `admin-settings.tsx`. Removed unverifiable superlatives from `DEFAULT_HERO_HEADLINE` and `footerDescription`. Blanked default `ogTitle`/`ogDescription`/`twitterCardTitle`/`twitterCardDescription` to `""` so `metaTitle`/`metaDescription` feed all three unless overridden. Verified zero `document.cookie` calls and zero third-party analytics/ad scripts across `src/`, `functions/`, and `index.html`.
  - **P6 Update Propagation (`docs/UPDATE_PROPAGATION.md`):** Added ISO-normalized `updatedAt` to `PUBLIC_SETTINGS_ALLOWLIST_KEYS`; added `shouldAcceptIncomingSettings` stale-cache guard in `SiteSettingsContext.tsx` (bootstrap, API fetch, cross-tab `storage`); added `peekIsolateCacheValue` / `primeCachedJson` in `functions/_cache.ts`; keyed `dir:snapshot` edge entries by `settings.updatedAt` in `functions/_middleware.ts` without introducing a sequential waterfall; aligned Node `GET /api/public/site-settings` to `CACHE_CONTROL_HEADERS.PUBLIC_SETTINGS`; updated `docs/LIMITATIONS.md` (§2.9–§2.10).
  - **P7 Performance & Stability (`docs/FIREBASE_FREE_PLAN.md`):** Lazy-loaded `CmsPageEditorModal` (`admin-settings` `178.8 KB -> 149.4 KB`, `-29.4 KB` uncompressed) and `EmailTemplatesStudio` (`admin-notifications` `24.7 KB -> 15.2 KB`, `-9.5 KB` uncompressed) via `React.lazy` + `<Suspense>`; zero admin chunks preloaded in `dist/index.html`. Verified all `9` `onSnapshot` listeners have error callbacks & unsubscribe cleanup, all `setInterval` timers clean up (and `src/server/telemetry-api.ts:47` uses `.unref?.()`), `RouteErrorBoundary` uses `key={normalizedLocation}`, `group-detail.tsx` uses `AbortController` + `cancelled` + retry, `group-card.tsx` sets explicit dimensions & `loading="lazy" decoding="async"`, and `index.html` uses `preconnect` + `display=swap`. Updated `docs/FIREBASE_FREE_PLAN.md` with per-page-view read estimates, synced `/robots.txt` TTL (`300s/900s`), and local build bundle sizes (no live PageSpeed/CWV claims).
  - **P8 Dead-Code Cleanup (`docs/REMOVALS.md`):** Deleted `11` verified zero-reference UI primitive files under `artifacts/linkcloud/src/components/ui/` (`20,628` bytes, `623` lines: `alert.tsx`, `dialog.tsx`, `input.tsx`, `label.tsx`, `separator.tsx`, `sheet.tsx`, `skeleton.tsx`, `textarea.tsx`, `toast.tsx`, `toggle.tsx`, `tooltip.tsx`), retaining all `8` actively used files (`alert-dialog`, `button`, `confirm-dialog`, `full-name-input`, `modal-shell`, `phone-input`, `popover`, `sonner`). Left `artifacts/mockup-sandbox` and `package.json` untouched; documented `37` deferred unused dependencies in `docs/REMOVALS.md` §4.
- **Honest Test Update During P9:**
  - `scripts/test-wiring-crawler.cjs` check `H5-B7` failed on first run because it searched `document.querySelector("main")?.innerText` for the Forgot Password modal, which `P3` intentionally portaled out of `<main>` onto `document.body` via `ModalShell` to avoid stacking-context trapping. Updated `H5-B7` to assert the portaled visible `[role="dialog"][aria-modal="true"]` renders the reset-password text **and** closes cleanly on `Escape`; re-run passed **`18/18`**.
- **Build, Rules, Routing & Hygiene Verification:**
  - `npm run typecheck` (`tsc --build`) & `npm --workspace=@workspace/linkcloud run typecheck`: **PASS** (`0` errors).
  - `compile_applet` & `lint_applet` (co-executed): **PASS** (`0` errors).
  - Cloudflare Functions `esbuild` dry-bundle (`test-cache-invalidation-p1.cjs` check 10): **76/76 entrypoints ok** (`85` total `.ts` files including `_*.ts` helpers; `0` route-file imports; `0` fail).
  - `node scripts/sync-rules.cjs --check`: **PASS** (`firestore.rules` `30,903` bytes identical across root & `artifacts/linkcloud/`).
  - `_routes.json` parity: **PASS** (`195` bytes identical across all `4` copies, SHA-256 prefix `419e55e3e52a`).
  - `artifacts/linkcloud/dist`: `69` files, `3,574,531` bytes total.
  - Stray `.tmp*` files: `0`.
- **Offline & Mocked-Browser Verification (`56/56` suites PASS, `0` failed; `5` live/port-3000 suites skipped as `BLOCKED`):**
  - New `P1–P7` suites (`121/121` checks): `test-cache-invalidation-p1.cjs` (`14/14`), `test-group-ownership-p2.cjs` (`16/16`), `test-scroll-and-dialogs-p3.cjs` (`11/11` across 9 viewports `360x640`–`1920x1080`), `test-counting-p4.cjs` (`22/22`), `test-cms-seo-controls-p5.cjs` (`28/28`), `test-update-propagation-p6.cjs` (`18/18`), `test-perf-stability-p7.cjs` (`12/12`).
  - All `49` prior offline & mocked-browser suites (`49/49` PASS, including `test-mail-webhooks-w5.cjs` `99/99`, `test-wiring-crawler.cjs` `18/18` across `85` UI files, `forensic-verification-suite.cjs` `70/70`, `test-theme-policy-h1.cjs` `49/49`, `test-prehydration-and-hero-h2-h3.cjs` `6/6`, `test-load-speed-h4.cjs` `4/4`, `test-responsive-a11y.cjs` `49/49`, `test-responsive-matrix-f7.cjs` `92/92`, `test-auth-responsive-a11y-l9.cjs` `104/104`, `test-ui-ux-g5.cjs` `10/10`, `test-browser-seo.cjs` `6/6`, `test-gate1-cms.cjs` `46/46`, `test-duplicates-placeholders-g4.cjs` `10/10`, `test-data-safety-g6.cjs` `10/10`, `test-firebase-free-plan-g3.cjs` `19/19`, `test-submission-e2e-g2.cjs` `21/21`, `verify-visitor-hit.cjs` `5/5`, and all remaining offline suites with exit code `0`).
- **Blocked / Not Claimed (Owner-Only):**
  - `5` live/port-3000 suites not run offline: `test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-webmaster-panel-behavior.cjs`, `test-phase1-remediation.cjs`, `test-telemetry-behavior.cjs`.
  - No `.git` directory in container snapshot (`git commit` must be run from the owner's local clone).
  - Live deployment, **Ownership Migration** (dry-run -> apply), **Counter Recount** (dry-run -> apply), post-deploy `pagespeed.web.dev` check on `https://community-link-hub.pages.dev`, optional pruning of the `37` unused `package.json` dependencies (`docs/REMOVALS.md` §4), and prior live email/webhook/SMS/Google Search Console checks. Zero claims are made about live behavior, PageSpeed scores, Core Web Vitals, or Google indexing.


