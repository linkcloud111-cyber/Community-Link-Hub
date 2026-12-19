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
  - `/robots.txt`: static `Cache-Control: public, max-age=300, stale-while-revalidate=900` (zero Firestore reads; synced with `src/lib/cache-policy.ts` — see `docs/UPDATE_PROPAGATION.md`).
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

### Per-Page-View Firestore Read Estimates (Indicative)

Actual reads depend on active collection sizes (`C` categories, `P` platforms, `S` states, `G` approved groups) and cache hits.

| Route | Cold Edge + Cold Browser | Warm Edge Cache (`<= 60s/300s`) | Warm Browser Session (In-SPA Nav) |
| :--- | :--- | :--- | :--- |
| `/` (Home) | Edge: `1` (`settings/site`) + `C + P + S + G` (cap `500`) + disabled locations + FAQs (cap `100`); Client `onSnapshot` listeners attach to bounded collections (`settings/site`, `states` cap `100`, `locations_meta`, 4 taxonomies cap `500`, `announcements` cap `50`) | Edge: `0` Firestore reads (served from POP `caches.default` / isolate); Client: `settings` & home feed hydrated immediately from `#lc-initial-state` bootstrap | `0` new listener reads (reuses mounted context snapshots & session caches) |
| `/groups` (Directory) | Same edge snapshot (`dir:snapshot:v4:<ver>`, includes `districts` cap `1500`); client loads `districts` (30-min TTL) on demand | Edge: `0`; Client: `0` extra if taxonomy/districts cached | `0`–`1` (`districts` only if 30-min cache expired) |
| `/groups/:id` (Detail) | Edge: `1` (`groups/{id}`) + `settings` + disabled locations (cached); Client: `1` via role-scoped `GET /api/groups/detail` | Edge: `1` (`groups/{id}` direct read); Client: `1` | `1` (`GET /api/groups/detail`) |
| `/contact`, `/complaint` | Edge: `settings` + `1` (`cms_pages/{slug}`); Client: `1` (`GET /api/cms/pages`) | Edge: `0` (`cms:page:{slug}` cached 300s); Client: `0`–`1` | `1` (cached in client CMS helper) |
| `/about`, `/faq`, `/help`, legal CMS | Edge: `1` (`cms_pages/{slug}`) (+ `faqs` on `/faq`); Client: `1` | Edge: `0` (cached 300s); Client: `0`–`1` | `1` |
| `/dashboard` (Signed-in Member) | `1` (`users/{uid}` `onSnapshot`) + user's groups, saved favorites, notifications, messages, activity (all bounded) | N/A (private, `noindex`, uncached) | `0`–`2` on tab switch |
| `/webmaster` (Admin Console) | Aggregation counts (`getCountFromServer`) + bounded list queries (`<= 1000`); recount & ownership migration run only on explicit Webmaster action | N/A (private, `noindex`, uncached) | Refreshes on explicit mutation (`lc-admin-stats-invalidated`) or manual Refresh |

### Local Build Bundle Sizes — Before vs After P7 (Uncompressed, `artifacts/linkcloud/dist/assets`)

Measured locally from Vite production builds (`compile_applet`). No live PageSpeed, Lighthouse, or Core Web Vitals scores were measured in this offline environment — after deploying to Cloudflare Pages, run **`https://pagespeed.web.dev`** on the live URL (`https://community-link-hub.pages.dev`) to capture real-world metrics.

| Chunk | Before P7 | After P7 | Delta / Note |
| :--- | ---: | ---: | :--- |
| `admin-settings-*.js` (async admin route) | `178.8 KB` | `149.4 KB` | **`-29.4 KB` (`-16.4%`)** — `CmsPageEditorModal` split out |
| `admin-notifications-*.js` (async admin route) | `24.7 KB` | `15.2 KB` | **`-9.5 KB` (`-38.5%`)** — `EmailTemplatesStudio` split out |
| `CmsPageEditorModal-*.js` (new async modal chunk) | *(inlined)* | `31.3 KB` | Loaded only when opening the CMS editor (`editingCmsPage && <Suspense>`) |
| `EmailTemplatesStudio-*.js` (new async tab chunk) | *(inlined)* | `10.8 KB` | Loaded only when opening the Email Templates tab |
| `index-*.js` (entry preload) | `399.8 KB` | `404.1 KB` | `+4.3 KB` (reflects P4–P6 shared counting/bootstrap helpers) |
| `index-*.css` (entry preload) | `165.2 KB` | `165.2 KB` | Unchanged |
| `vendor-react-*.js` (preload) | `239.8 KB` | `240.3 KB` | `+0.5 KB` |
| `vendor-core-*.js` (preload) | `90.5 KB` | `90.5 KB` | Unchanged |
| `vendor-firebase-core-*.js` (preload) | `28.0 KB` | `28.0 KB` | Unchanged |
| `vendor-firebase-firestore-*.js` (preload) | `436.4 KB` | `436.4 KB` | Unchanged |
| `vendor-firebase-auth-*.js` (preload) | `91.6 KB` | `91.6 KB` | Unchanged |
| `vendor-framer-*.js` (preload) | `123.7 KB` | `123.7 KB` | Unchanged |
| `app-static-data-*.js` (preload) | `37.1 KB` | `37.1 KB` | Unchanged |
| `vendor-recharts-*.js` / `vendor-ui-*.js` / `admin-*.js` | Not preloaded | Not preloaded | Remain strictly async (`365.3 KB` / `47.6 KB` / route chunks) |

### Stability & Cleanup Audit (P7)
- Verified all **9** `onSnapshot` listeners (`SiteSettingsContext` ×1, `TaxonomyContext` ×4, `AuthContext` ×1, `LocationContext` ×2, `firestore.ts` announcements ×1) attach error callbacks and invoke `unsubscribe` on cleanup.
- Verified every `setInterval` across `src/` has a matching `clearInterval` on cleanup (and `src/server/telemetry-api.ts` calls `.unref?.()` so the process can exit cleanly).
- Confirmed `RouteErrorBoundary` resets on route navigation via `key={normalizedLocation}` (`src/App.tsx`) with a non-reload **Try Again** button, `group-detail.tsx` uses an `AbortController` + `cancelled` guard with retry, `group-card.tsx` specifies `width={56} height={56} loading="lazy" decoding="async"`, and `index.html` uses `preconnect` + `display=swap`.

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

---

## 7. Data Retention & Storage Hygiene (Q5)

To keep Firestore well within the **Spark 1 GiB storage** and **daily delete** allowances without risking business or user data, retention runs **only on explicit Webmaster action** (Preview Dry-Run -> Apply Cleanup) via `POST /api/admin/retention/run` (single source of truth: `src/lib/retention-policy.ts` + `src/server/retention-core.ts`, UI: **Webmaster Console -> Settings & SEO -> Audit Log / System -> Data Retention & Storage Hygiene**).

### Safety Guarantees
- **Dry-run by default:** Calling the endpoint without `dryRun: false` performs zero deletes.
- **Per-run delete cap:** Hard-capped at **`500` deletes per run** (`DEFAULT_RETENTION_MAX_DELETES_PER_RUN`).
- **Oldest-first ordering:** Candidates are sorted ascending by timestamp (`createdAt` / `timestampIso` / `timestamp` / `updatedAt`).
- **Legal-hold protection:** Any document with `legalHold: true` is always skipped and counted under `skippedLegalHold`.
- **Counts-only audit log:** Every apply run writes one `audit_logs` record (`action: "DATA_RETENTION_RUN"`) containing **counts only** (no PII, no document payloads).
- **Never-auto-delete collections:** `groups`, `groupOwnership`, `users`, `categories`, `platforms`, `contentTypes`, `languages`, `locations`, `states`, `districts`, `cities`, `settings`, `cms_pages`, `faqs`, `help_articles`, `accountUidRegistry`, `deletedAccounts`, `webmaster`.

### Conservative Default Retention Windows

| Collection / Rule | Default State | Days | Filter |
| :--- | :--- | ---: | :--- |
| `submissionRateLimits` (rate-limit & throttle buckets) | **ON** | `2` | All expired |
| `telemetry_raw` (raw telemetry events) | **ON** | `30` | All expired |
| `auth_event_logs` (auth & sign-in activity logs) | **ON** | `30` | All expired |
| `mail_events` (webhook mail events) | **ON** | `30` | All expired |
| `mail_logs` (transactional mail logs) | **ON** | `90` | All expired |
| `notifications` (read) | **ON** | `30` | `read === true` |
| `notifications` (unread) | **ON** | `90` | `read !== true` |
| `customCityRequests` (resolved) | **ON** | `90` | Resolved statuses only |
| `audit_logs` (admin audit logs) | **ON** | `180` | All expired |
| `contactMessages` (resolved) | **OFF** | `180` | Resolved statuses only |
| `complaints` (resolved) | **OFF** | `180` | Resolved statuses only |
| `reports` (resolved) | **OFF** | `180` | Resolved statuses only |

### Legacy Collection Consolidation Aliases
When scanning canonical collections, retention also scans legacy alias collections (read-only during dry-run) so historical duplicate collection names do not leak storage:
- `audit_logs` -> `auditLogs`
- `auth_event_logs` -> `auth_logs`
- `emailChangeRequests` -> `emailChanges`, `email_history`

