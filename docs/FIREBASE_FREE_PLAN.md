# LinkCloud Firebase Free-Plan (Spark, ₹0) Guide (G3)

LinkCloud is architected to operate strictly on the **Firebase Spark (free) plan** with **zero Blaze-only dependencies** and **zero automatic paid fallback**.

> **Quota disclaimer:** Firebase and third-party free-tier allowances are subject to change — always **verify in the Firebase Console Usage tab** (and Cloudflare/Cloudinary/Resend/Mailjet dashboards) after deployment.

---

## 1. Plan Compliance Checklist

- **Cloud Functions for Firebase:** NOT used (all backend routes run as **Cloudflare Pages Functions** + one free **Cloudflare Cron Trigger Worker** `artifacts/linkcloud/workers/cleanup-scheduler`).
- **Firebase Storage:** NOT used (`firebase/storage` is never imported; `storageBucket` is omitted from client `firebase.ts`). All avatars and group logos go to **Cloudinary Free tier** (25 credits/month) via signed uploads with automatic pause at `90%`.
- **Firebase Auth Custom SMTP:** Kept **OFF** so native verification & password-reset emails remain on Firebase.
- **Firebase Extensions / BigQuery / App Hosting / Scheduled Functions:** NOT used.
- **Firebase Phone Auth (SMS OTP):** Included on Spark at up to **10 SMS/day** shared across login OTP and mobile change OTP — **verify in the Firebase Console Usage tab**. Can be turned off anytime via `mobileOtpLoginEnabled` in **Webmaster Console -> Settings & SEO -> System & Features**.

---

## 2. Hardcoded Client Config Removal & Build Guard

- `artifacts/linkcloud/src/lib/firebase.ts` contains **zero** hardcoded API keys, sender IDs, app IDs, project IDs, or `storageBucket` values.
- Required client env vars (Cloudflare Pages **Preview + Production**):
  - `VITE_FIREBASE_API_KEY`
  - `VITE_FIREBASE_AUTH_DOMAIN`
  - `VITE_FIREBASE_PROJECT_ID`
  - Optional: `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`
- **Build-time guard (`artifacts/linkcloud/vite.config.ts` -> `firebaseEnvGuardPlugin`):** When `CF_PAGES=1`, `CI=true`, or `REQUIRE_FIREBASE_ENV=1` (unless `ALLOW_MISSING_FIREBASE_ENV=1`), Vite throws a fatal build error listing missing `VITE_FIREBASE_*` variable names.
- **Runtime guard (`src/App.tsx` -> `MissingFirebaseConfigScreen`):** If a bundle is opened without `VITE_FIREBASE_*`, `initializeApp()` is **never called**, zero requests leave the browser for `googleapis.com` / `firebaseio.com`, and an accessible `role="alert"` screen (`Configuration Required`) displays only the missing variable *names* (never values).
- **Local offline testing only:** Strictly on `localhost`, `127.0.0.1`, or `[::1]`, `firebase.ts` honors `window.__LINKCLOUD_TEST_FIREBASE_CONFIG__` so Playwright suites never contact `linkcloud-5bb2f`.
- **Documented project-ID exceptions (not client Firebase init fallbacks):**
  - `src/lib/firebase-action-handler.ts`: `TRUSTED_ACTION_ORIGINS` allowlist includes `https://linkcloud-5bb2f.firebaseapp.com` so `/acctmgmt` validates official Firebase continue URLs.
  - Server-only files (`src/server/admin-api.ts`, `src/server/auth-api.ts`, `src/server/seo-endpoints.ts`, `functions/api/email-change/_firebase-admin.ts`, `functions/api/email-change/_firestore.ts`, `functions/api/auth/{request-password-reset,mobile-password-login}.ts`): read env/service account at runtime; fallback project ID string is never bundled into the client.

---

## 3. Firebase Auth `displayName` Synchronization

To ensure `%DISPLAY_NAME%` renders reliably in Firebase-native verification and password-reset emails without drift between Auth and Firestore:

- **Email registration (`functions/api/auth/provision-user.ts`):** sends `displayName` to Identity Toolkit `accounts:signUp`.
- **Phone registration (`functions/api/auth/provision-phone-user.ts`):** sends `displayName: "User <last4>"` to Identity Toolkit `accounts:signUp`.
- **Profile edits (`POST /api/profile/sync-display-name` — CF Function + Node dev parity):**
  - Verifies Firebase Bearer ID token, validates name via `validateFullName`, blocks restricted accounts (`403`), and enforces `maintenanceMode` (`503`) and `profileEditingEnabled` (`403`) for non-webmasters.
  - Calls Identity Toolkit `https://identitytoolkit.googleapis.com/v1/accounts:update` with `{ localId: uid, displayName }`.
  - Updates `users/{uid}` and logs `audit_logs` (`USER_DISPLAY_NAME_UPDATED`) + `auth_event_logs` (`DISPLAY_NAME_UPDATED`).
  - `src/pages/dashboard.tsx` calls this endpoint before calling `user.reload()` and throws on failure so Auth and Firestore never drift.

---

## 4. Query Bounding, Caching & Read-Budget Reductions

### Fixes applied (zero unbounded `getDocs` / `onSnapshot` in `firestore.ts`, `LocationContext.tsx`, `TaxonomyContext.tsx`)

- **`LocationContext.tsx`:**
  - Raised `DISTRICTS_CACHE_TTL_MS` from `2 min` (`120_000 ms`) to `30 min` (`1_800_000 ms`).
  - Bounded `states` `onSnapshot` with `limit(100)`.
  - Removed the redundant unbounded `cities` `onSnapshot` listener — `cities` now load on demand and invalidate via the single-document `settings/locations_meta` marker (updated by `touchLocationsSyncMarker()` on all 13 state/district/city mutations).
  - Fixed a duplicate reload inside `unsubMeta` via `invalidateLocationSessionCache(false)`.
- **`TaxonomyContext.tsx`:** Bounded all 4 `onSnapshot` listeners (`categories`, `platforms`, `contentTypes`, `languages`) with `limit(500)`.
- **`firestore.ts`:**
  - Converted `getGroupsCountForLocation()` from `getDocs(q).size` to `getCountFromServer(q)` (1 aggregation read per up to 1,000 index entries instead of 1 read per group document).
  - Bounded `getUserGroups`, `checkDuplicateGroup`, `resolveUserDocRef` (`limit(1)`), `getUserProfileByEmail` (`limit(1)`), `getUserProfileByPhone` (`limit(1)`), duplicate email/phone checks (`limit(5)`), `deletionRequests` (`limit(5)`/`20`), `favorites` (`limit(1)`/`20`/`500`), `getUserContactMessages` (`limit(100)`), `getUserComplaints` (`limit(100)`), `getUserNotifications` (`limit(100)`), unread notifications batch (`limit(200)`), `announcements` `onSnapshot` (`limit(50)`), `getUserEmailHistory` (`limit(50)`), `updateEmailHistoryStatus` (`limit(20)`), district/city fetches & rename cascades (`limit(500)`/`1000`/`1500`), and user phone sync on groups (`limit(500)`).
- **Edge & API caching:**
  - `/sitemap.xml`: 10-minute isolate + Cloudflare Cache API TTL, plus 24-hour `stale-if-error` fallback.
  - `/robots.txt`: static `Cache-Control: public, max-age=3600, stale-while-revalidate=86400` (zero Firestore reads).
  - `/api/announcements`: `Cache-Control: public, max-age=60` (`30s` when disabled).

### Indicative Daily Firestore Usage Estimate (at ~100 daily active visitors)

Typical Spark daily reference baseline (50,000 reads / 20,000 writes / 20,000 deletes / 1 GiB storage — **verify in the Firebase Console Usage tab**):

| Workload | Est. Reads / Day | Est. Writes / Day | Notes |
| :--- | ---: | ---: | :--- |
| Public directory loads (~100 sessions, warm sessionStorage) | ~4,000–8,000 | ~100 (visitor hit) | Taxonomy/locations cached; bounded snapshots; Edge cache absorbs bots |
| Edge SSR & `/sitemap.xml` (crawlers) | ~500–2,000 | 0 | 10-min edge cache + stale-if-error |
| Member auth & profile (~20 sessions) | ~400–800 | ~60–150 | Includes `auth_event_logs` & `audit_logs` |
| Group/contact/report submissions (~15/day) | ~200–400 | ~60–120 | Rate-limit buckets + `mail_logs` + `audit_logs` |
| Cleanup cron (`*/15 * * * *` = 96 runs/day) | ~300–600 | ~0–20 | Mostly no-op when queues are empty |
| **Estimated total** | **~5,400–11,800** | **~220–390** | Well below typical Spark daily allowance at launch traffic |

---

## 5. Multi-Clause Firestore Queries & Composite Indexes

Equality-only composite queries run directly on Firestore's automatic single-field index merge unless an inequality/range or `orderBy` on a different field is added. Current multi-clause queries in `src/lib/firestore.ts`:

| Collection | Clauses | Composite Index Needed? |
| :--- | :--- | :--- |
| `deletionRequests` | `where("uid", "==", ...)` + `where("status", "==", "pending")` | Only if Firestore prompts on inequality/orderBy |
| `favorites` | `where("userId", "==", ...)` + `where("groupId", "==", ...)` | Auto-merged equality (confirm in Preview) |
| `notifications` | `where("userId", "==", ...)` + `where("read", "==", false)` | Auto-merged equality |
| `users/{uid}/email_history` | `where("newEmail", "==", ...)` + `where("status", "==", "pending")` | Auto-merged equality |
| `cities` | `where("stateName", "==", ...)` + `where("districtName", "==", ...)` | Auto-merged equality |

No `firestore.indexes.json` file currently exists in the repository; if Firestore logs an index creation link during Preview testing (or if you later add `where("hidden", "==", false)` to `groups` queries — see `docs/DATA_CHANGES.md`), create the index from that Firebase Console link.

---

## 6. Verification

Run offline via `node scripts/test-firebase-free-plan-g3.cjs` (verified against a clean Vite build with unset `VITE_FIREBASE_*`, strict `REQUIRE_FIREBASE_ENV=1`, and headless Chromium with zero external requests).
