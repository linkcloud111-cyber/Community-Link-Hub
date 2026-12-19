# LinkCloud Read-Only QA & Security Status Report

**Date:** 2026-12-19  
**Mode:** Strictly read-only audit (`0` source, config, rules, dependency, setting, or data changes; only this report and build output `dist/` were generated).  
**Canonical Origin:** `https://community-link-hub.pages.dev`  
**Firebase Auth Action URL:** `https://community-link-hub.pages.dev/acctmgmt`  
**Firebase Project:** `linkcloud-5bb2f`

> **Evidence Class Legend:**  
> - **VERIFIED** — Executed command, build, or automated test in this run with exact recorded output.  
> - **CODE-READ** — Static source reading only (exact `file:line` cited; not runtime-executed here).  
> - **NOT VERIFIED** — Requires live Firebase/Cloudflare/Cloudinary/Resend/Mailjet/SMS services, real DNS, or a human/device check.

---

# PART 1 of 4 — Executive Summary, Run Header, Top 15 & Areas A–P

## 1. Run Header (VERIFIED)

| Check | Result | Real Recorded Output |
| :--- | :--- | :--- |
| `git status` | **BLOCKED (no `.git`)** | `fatal: not a git repository (or any of the parent directories): .git` |
| Root typecheck (`npm run typecheck`) | **PASS** | `tsc --build` exit `0` (`0` errors) |
| Workspace typecheck (`@workspace/linkcloud`) | **PASS** | `tsc -p tsconfig.json --noEmit` exit `0` (`0` errors) |
| Lint (`lint_applet` -> `tsc --build`) | **PASS** | Exit `0` (`0` errors; note: no ESLint script configured in `package.json`) |
| Production build (`compile_applet`) | **PASS** | Build succeeded; `60` asset files (`3,164,300` B total: `1,667,814` B preloaded, `1,496,486` B async) + `9` root files (`index.html` `7,332` B, `og-default.png` `401,691` B, `robots.txt` `614` B, `_routes.json` `195` B, `favicon.svg` `163` B, 4× health files `59` B) |
| Cloudflare Functions dry-bundle | **PASS** | `76/76` entrypoints bundled cleanly (`85` `.ts` files total incl. `_*.ts` helpers; `0` route-file imports) via `test-cache-invalidation-p1.cjs` |
| Security rules parity (`sync-rules.cjs --check`) | **PASS** | `30,903` bytes, `659` lines, `47` `match` blocks; identical across `/firestore.rules` and `/artifacts/linkcloud/firestore.rules` |
| `_routes.json` parity | **PASS** | `195` bytes identical across all `4` copies (`SHA-256` prefix `419e55e3e52a`) |
| Offline & mocked-browser suites | **PASS (56/56)** | Batch 1: `22/22`; Batch 2: `24/24`; Batch 3 (Playwright): `5/5`; Batch 4 (Playwright): `5/5`; `0` failures |
| Skipped live / port-3000 suites | **BLOCKED (5/61)** | `test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-phase1-remediation.cjs`, `test-telemetry-behavior.cjs`, `test-webmaster-panel-behavior.cjs` (require live Firebase or running `localhost:3000` server) |

## 2. Top 15 Highest-Risk Problems & Open Items

| ID | Severity | One-Line Summary |
| :--- | :--- | :--- |
| **SEC-01** | **P0** | Pre-existing legacy `groups/{id}` docs with 11 ownership keys remain readable via direct Firestore client reads until owner runs Ownership Migration (dry-run -> apply). |
| **SEC-02** | **P1** | `groups` `allow list` rule filters `status == 'approved'` without `hidden != true` until legacy docs missing `hidden` are backfilled. |
| **CFG-01** | **P1** | No `firestore.indexes.json` or `firebase.json` in repo; multi-field queries (e.g., `platform+contentType+language`, `newEmail+changedOn`) rely on Console-created composite indexes. |
| **OPS-01** | **P1** | Workspace snapshot has no `.git` directory; owner cannot commit or diff changes from this container. |
| **LIVE-01** | **P1** | Live auth, Firestore rules enforcement, email/webhook delivery, SMS OTP, Cloudinary signed upload, Turnstile, and cleanup cron are untested offline (`5` live suites skipped). |
| **SEC-03** | **P2** | `VITE_WEBMASTER_UID` (when injected at build time by the host runner) is baked into public client bundle `index-BoWZ9DNO.js` (`<REDACTED_UID>`), contradicting `webmaster-config.ts:94` comment and undocumented in `docs/OWNER_SETUP.md`. |
| **SEC-04** | **P2** | `webmaster-config.ts:22-23` retains hardcoded transitional UID/accountUid constants behind an opt-in env flag (`ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK`), undocumented in `docs/OWNER_SETUP.md`. |
| **SEC-05** | **P2** | `functions/api/email-change/verify.ts:188` and `src/server/dev-email-change.ts:631` log raw Firebase UIDs alongside masked emails (`console.log`). |
| **CNT-01** | **P2** | Existing production `groups_summary`, taxonomy, location, and user `groupCount` values may be drifted or `0` until owner runs Recount Counters (dry-run -> apply). |
| **CMS-01** | **P2** | `src/components/footer.tsx:72` still ships fallback text `"India's verified community directory. Discover and share the best..."` after `P5` removed `"best"` from `default-site-settings.ts`. |
| **CMS-02** | **P2** | `default-site-settings.ts:46,53,115,117` still describe groups as `"verified"` in default hero/SEO copy, though public submissions are moderated rather than identity-verified. |
| **PERF-01** | **P2** | Public home preloads `1.67 MB` uncompressed assets (`vendor-firebase-firestore` `436.4 KB`, `index` `404.1 KB`, `vendor-react` `240.3 KB`, `index.css` `159.0 KB`, `vendor-framer` `123.7 KB`); real mobile CWV unmeasured. |
| **CFG-02** | **P2** | `16` env var names read in code (incl. `VITE_WEBMASTER_UID`, `VITE_CLOUDINARY_CLOUD_NAME`, `CLEANUP_ENDPOINT_URL`, `ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK`) are absent from `docs/OWNER_SETUP.md`. |
| **DUP-01** | **P2** | Parallel legacy collection/field names remain (`audit_logs` vs `auditLogs`, `auth_event_logs` vs `auth_logs`, `emailChanges` vs `emailChangeRequests` vs `email_history`) plus `37` unused deps in `artifacts/linkcloud/package.json`. |
| **A11Y-01** | **P3** | `admin-groups.tsx:1249-1250` and `admin-reports.tsx:441-442` use `target="_blank" rel="noreferrer"` without `noopener` (inconsistent with 10 sibling links). |

## 3. Summary Matrix — Areas A to P

| Area | Scope | PASS | FAIL | NOT TESTED | BLOCKED | Headline Status |
| :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| **A** | Public visitor (routes, filters, search, detail, submit, CMS, 404) | 15 | 0 | 2 | 1 | Mocked/static PASS; live join/favorite writes & Turnstile need live env |
| **B** | Accounts (register, verify, login, OTP, reset, email/phone change, delete) | 12 | 0 | 2 | 3 | Policy & mocked API PASS; 5 Firebase-native files unchanged; live Auth/SMS blocked |
| **C** | Member dashboard (12 tabs, own groups, edit, photo/logo, notifications) | 4 | 0 | 8 | 0 | Static gating & API unit PASS; live authenticated tab click-through NOT TESTED |
| **D** | Webmaster console (9 tabs, 15 Settings sub-tabs, readiness, CMS) | 6 | 0 | 7 | 2 | API/mocked/redirect PASS; live Webmaster Auth console & migrations blocked |
| **E** | Email & webhooks (Resend/Mailjet, templates, quotas, suppressions) | 9 | 0 | 0 | 2 | `test-mail-webhooks-w5` `99/99` PASS; live delivery & Mailjet URL auth blocked |
| **F** | Media (Cloudinary signing, usage monitor, owner/admin CRUD) | 5 | 0 | 0 | 2 | `test-media-f5` `13/13` PASS; `0` unsigned presets; live upload & preset removal blocked |
| **G** | Location & visibility switches (District -> City, custom cities) | 6 | 0 | 0 | 0 | `test-location-f6` `10/10`, `test-location-and-filters` `8/8` PASS |
| **H** | Counting & numbering (sources, deltas, format, Sr. No., pagination) | 6 | 0 | 0 | 1 | `test-counting-p4` `22/22` PASS; live counter recount awaits owner run |
| **I** | Content management (editable vs hardcoded copy, defaults, claims) | 4 | 2 | 0 | 0 | 9 CMS slugs PASS; `footer.tsx:72` & `"verified"` defaults flagged (`CMS-01`, `CMS-02`) |
| **J** | SEO & edge (meta/OG/Twitter, robots, sitemap, JSON-LD, cache invalidation) | 11 | 0 | 0 | 2 | `invalidateCfRobotsCache` root cause fixed & verified; live GSC/indexing blocked |
| **K** | Security & privacy (ownership, rules, CORS, rate limits, secrets, logs) | 8 | 3 | 0 | 2 | Rules parity & zero-CORS webhooks PASS; `SEC-01`, `SEC-03..05` open; live emulator blocked |
| **L** | Scrolling & layout (all overlays, `dvh`, 8–9 viewports) | 8 | 0 | 1 | 0 | `test-scroll-and-dialogs-p3` `11/11` & responsive matrices PASS; manual device review NOT TESTED |
| **M** | Performance & stability (bundles, lazy chunks, cleanup, boundaries) | 7 | 0 | 1 | 1 | `P7` `12/12` PASS; `1.67 MB` preload noted (`PERF-01`); live CWV/PageSpeed blocked |
| **N** | Update propagation (caches, TTLs, `updatedAt` versioning, POP scope) | 6 | 0 | 0 | 1 | `test-update-propagation-p6` `18/18` PASS; remote POP live behavior blocked |
| **O** | Duplicates & dead code (UI cleanup, collections, unused deps, colors) | 4 | 2 | 0 | 0 | `11` dead UI files removed; `37` unused deps & legacy collection refs remain (`DUP-01`) |
| **P** | Configuration (env vars vs docs, rules parity, indexes, 3P consoles) | 3 | 2 | 0 | 2 | `sync-rules` & `_routes.json` PASS; `firestore.indexes.json` missing (`CFG-01`) & 16 unlisted envs (`CFG-02`) |

---

# PART 2 of 4 — Areas A–H Feature Status & Findings

## Area Status Highlights (A–H)

- **A — Public Visitor:** Home (`/`), directory (`/groups`), category/platform/state/district hubs, `/groups/:id`, `/about`, `/faq`, `/help`, `/privacy`, `/terms`, `/dmca`, `/disclaimer`, `/contact`, `/complaint`, `/submit` (`closed`/`signin`/`public`), and real HTTP `404` all **PASS** in mocked browser/API suites (`test-wiring-crawler` `18/18`, `test-edge-middleware` `10/10`, `test-submission-e2e-g2` `21/21`, `test-submission-modes` `14/14`, `test-control-matrix-g1` `27/27`, `test-browser-seo` `6/6`). Live Firestore join/favorite writes are **NOT TESTED**; live Turnstile challenge is **BLOCKED**.
- **B — Accounts:** Register, verify email (4-hour notice, `OVR-01`/`OVR-02` wording, no `"5 minutes"` text on Firebase-native flows), login (`@username`/Gmail/`+91`/OTP), forgot password, forgot username, `/acctmgmt` action handler, change email, change mobile, change password, deletion request, sessions, and blocked states **PASS** offline (`test-policy-l1` `17/17`, `test-identity-l2` `16/16`, `test-auth-flows-l3-l6` `20/20`, `test-acctmgmt-auth-handler` `15/15`, `test-email-change-regression` `14/14`, `test-account-flows-f4` `17/17`, `test-registration-security` `13/13`). All 5 protected Firebase-native files are SHA-256 unchanged (`test-mail-webhooks-w5` `99/99`). Live Firebase Auth, live SMS OTP (~10/day Spark cap), and live email delivery are **BLOCKED**; live Google popup flow is **NOT TESTED**.
- **C — Member Dashboard:** All 12 sidebar items (`DashboardSidebar.tsx`), feature-flag gating, `sync-display-name`, and `sync-phone` server guards **PASS** statically/unit (`G1`, `G3`, `H5-S2`, `test-all-panels-integration` `32/32`). Interactive authenticated click-through of My Groups, Favorites, Profile Photo, Group Edit/Logo, Notifications, Messages, Activity, and Settings tabs is **NOT TESTED** offline (requires live Auth session).
- **D — Webmaster Console:** All 9 primary tabs (`Overview`, `Groups`, `Users`, `Taxonomy`, `Locations`, `Reports & Links`, `Inbox & Grievances`, `Broadcasts`, `Settings & SEO`) and 15 `Settings & SEO` sub-tabs pass static dead-button scanning (`H5-S2`: `0` dead buttons across `85` UI files), unauthenticated redirect checks (`H5-B8`), and API/draft-protection tests (`H5-S3`, `test-settings-registry` `12/12`, `test-settings-reset` `18/18`, `test-account-webmaster-l7-l8` `21/21`, `test-readiness-and-submission-f1` `7/7`). Live authenticated console click-through is **NOT TESTED**; live **Ownership Migration** and **Counter Recount** executions are **BLOCKED**.
- **E — Email & Webhooks:** Single-provider routing (`resend` / `mailjet` / `off`, zero auto-fallback), 11 managed templates + quota guards, canonical `/api/webhooks/resend` (Svix Web Crypto HMAC-SHA256, ±300s window) & `/api/webhooks/mailjet` (Basic / `?token=`), legacy `/api/email/webhook` alias, atomic idempotency, forward-only status precedence, `mail_events`/`mail_suppressions` isolation, and zero CORS headers **PASS** (`test-mail-core-f2` `8/8`, `test-email-design-f3` `20/20`, `test-mail-webhooks-w5` `99/99`). Live delivery and confirming Mailjet dashboard URL auth format are **BLOCKED**.
- **F — Media:** Server-only Cloudinary signing, 1 MB avatar / 2 MB logo limits, 15-min usage cache, 70%/85%/90% thresholds (`uploadsPaused`), owner/webmaster delete auth, and `0` unsigned `upload_preset` references **PASS** (`test-media-f5` `13/13`, static scan). `0` `firebase/storage` imports. Live upload/delete and disabling any legacy unsigned Cloudinary preset are **BLOCKED**.
- **G — Location & Visibility Switches:** State -> District -> City cascade, 30-min district cache, `settings/locations_meta` invalidation marker, disabled-location masking, and custom `cityRequests` queue **PASS** (`test-location-f6` `10/10`, `test-location-and-filters` `8/8`, `G1`).
- **H — Counting & Numbering:** Single pure module `src/lib/counting.ts` (12-action `GROUP_STATE_TRANSITION_TABLE`, differential deltas preventing hidden-group double-decrements, `clampNonNegative`, `formatSerialNumber`, `paginateItems`), `formatIndianNumber` / `formatSafeCount` / `formatCompactIndianNumber`, non-fatal submit create deltas, `ADMIN_STATS_INVALIDATED_EVENT`, `AdminPagination` + continuing `Sr. No.` in `admin-{groups,users,reports,contacts}`, and dry-run -> apply `POST /api/admin/counters/recount` **PASS** (`test-counting-p4` `22/22`). Pre-Fixpack production counts await owner recount run (**BLOCKED**).

## Problem Table (Part 2 — Findings A–H)

| ID | Area | Severity | Where (`file:line`) | Symptom | Root Cause | Proposed Fix | Regression Risk | Evidence Class |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **CNT-01** | H | **P2** | `src/lib/firestore.ts:475`, `docs/DATA_CHANGES.md:111-118` | Existing production `groups_summary`, taxonomy, location, and user `groupCount` docs may show stale or `0` totals | Pre-Fixpack client mutations did not maintain counters atomically | Run Webmaster Console -> **Overview -> Recount Counters** (Dry Run -> Apply) post-deploy | Low (recomputed strictly from live `groups`/`groupOwnership`) | VERIFIED (`test-counting-p4` `22/22`), NOT VERIFIED (live data) |
| **LIVE-01** | A/B/D/E/F | **P1** | `scripts/test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-phase1-remediation.cjs`, `test-telemetry-behavior.cjs`, `test-webmaster-panel-behavior.cjs` | 5 live-integration suites & authenticated member/admin browser click-throughs not run offline | No live Firebase credentials, SMTP/API keys, Turnstile, or port-3000 server in sandbox | Run all 5 suites against test creds + perform Preview smoke test per `docs/GO_LIVE_RUNBOOK.md` | None (verification only) | NOT VERIFIED |
| **A11Y-01** | D | **P3** | `src/pages/admin-groups.tsx:1249-1250`, `src/pages/admin-reports.tsx:441-442` | External join-URL links use `target="_blank" rel="noreferrer"` without explicit `noopener` | Omitted `noopener` token (other 10 links use `rel="noopener noreferrer"`) | Change both `rel` attributes to `"noopener noreferrer"` | Very low | CODE-READ |
| **LOG-01** | B/E | **P3** | `functions/api/email-change/verify.ts:188`, `src/server/dev-email-change.ts:631`, `src/server/auth-api.ts:451` | Server `console.log` prints raw Firebase `uid` alongside masked email | Debug-style success logs | Replace raw UIDs with truncated hash or drop `console.log` in prod | Very low | CODE-READ |

---

# PART 3 of 4 — Areas I–P Detailed Findings Table

## Area Status Highlights (I–P)

- **I — Content Management:** 9 CMS slugs (`about`, `faq`, `help`, `privacy`, `terms`, `dmca`, `disclaimer`, `contact`, `complaint`) are editable via `CmsPagesManager` / `CmsPageEditorModal` (`usePublishedCmsPage` + pure-JSX `CmsBlockRenderer`, zero `dangerouslySetInnerHTML`) (**PASS** — `test-cms-seo-controls-p5` `28/28`, `test-gate1-cms` `46/46`). Two hardcoded default-copy issues remain (`CMS-01`, `CMS-02`).
- **J — SEO & Edge:** Single SEO source (`ogTitle`, `ogDescription`, `twitterCardTitle`, `twitterCardDescription` default to `""`), canonical enforcement rejecting legacy `linkcloud.in` unless hosted there, `robots.txt` (`300s/900s`), `sitemap.xml` (`600s/3600s`, dedup + toggle + `noIndex` guards), `maintenanceMode` HTTP `503` + `Retry-After: 3600`, and real `404` all **PASS** (`test-settings-seo-dedup` `26/26`, `test-structured-data` `7/7`, `test-gap-closure-sitemap-cms` `43/43`, `test-robots-blocker-fix` `9/9`, `test-edge-middleware` `10/10`, `test-cache-invalidation-p1` `14/14`). **`invalidateCfRobotsCache` exact root cause (VERIFIED):** previously `functions/api/admin/settings.ts:104-105` and `settings/reset.ts:131-132` dynamically imported sibling route files (`robots.txt.ts` / `sitemap.xml.ts`), which Cloudflare Pages compiles as route handlers without exposing named helper exports, causing `TypeError: invalidateCfRobotsCache is not a function`. **Current state:** moved into Firebase-free non-route `functions/_cache.ts:195` with static imports only, non-fatal `try/catch` (`settings.ts:106-114`), and `robots.txt.ts:8` re-exports from `./_cache`. Live GSC indexing is **BLOCKED**.
- **K — Security & Privacy:** `toPublicGroupDto` strips all 11 ownership keys; new public `groups/{id}` docs do not store `submittedBy`; `"Submission & Ownership Details"` (`group-detail.tsx:520-556`) is gated strictly by `isVerifiedWebmaster` (`"Owner Access"` text count = `0`); `0` `document.cookie` calls, `0` analytics/ad scripts, `0` wildcard CORS headers on CF/Node, `0` `eval`/`new Function`/`innerHTML`, `0` `window.alert`/`confirm`/`prompt`, `0` API secrets in `dist/assets/`. `firestore.rules` is `30,903` B (`47` `match` blocks, byte-identical). Open findings: `SEC-01`, `SEC-02`, `SEC-03`, `SEC-04`, `SEC-05`.
- **L — Scrolling & Layout:** `src/lib/scroll-lock.ts` (ref-counted + route-change `resetAllScrollLocks()`), portaled `ModalShell` (`z-[60]`, `dvh` + `overscroll-contain`), merged `GroupSubmissionPreviewModal.tsx`, `#app-chrome` at `z-40`, `AlertDialog` `z-[70]`, `PopoverContent` `z-[65]`, and 0 blocking `100vh` modal traps (**PASS** across `360x640`, `360x800`, `390x844`, `640x360`, `768x1024`, `1024x768`, `1280x800`, `1920x1080` in `test-scroll-and-dialogs-p3` `11/11`, `test-responsive-matrix-f7` `92/92`, `test-responsive-a11y` `49/49`, `test-auth-responsive-a11y-l9` `104/104`, `test-ui-ux-g5` `10/10`). Note: `AdminConsoleUI.tsx:1073` & `navbar.tsx:248` still use `max-h-[70vh]` (minor; `vh` fallback acceptable). Physical-device & screen-reader review **NOT TESTED**.
- **M — Performance & Stability:** Lazy admin modals (`admin-settings` `149.4 KB`, `admin-notifications` `15.2 KB`, `CmsPageEditorModal` `31.3 KB` async, `EmailTemplatesStudio` `10.8 KB` async; `vendor-recharts` `365.3 KB` & `vendor-ui` `47.6 KB` async); all `9` `onSnapshot` listeners have error callbacks & unsubscribe cleanup; all `17` `setInterval` sites verified (`telemetry-api.ts:47` uses `.unref?.()`); `RouteErrorBoundary` uses `key={normalizedLocation}`; `group-detail.tsx` has `AbortController` + retry; `index.html` has `preconnect` + `display=swap` (**PASS** — `test-perf-stability-p7` `12/12`, `test-load-speed-h4` `4/4`, `test-firebase-free-plan-g3` `19/19`). Preload weight noted (`PERF-01`); real PageSpeed/CWV **BLOCKED**.
- **N — Update Propagation:** ISO-normalized `updatedAt` in `PUBLIC_SETTINGS_ALLOWLIST_KEYS`, `shouldAcceptIncomingSettings` stale-cache guard in `SiteSettingsContext.tsx`, zero-waterfall `settings.updatedAt`-versioned `dir:snapshot` keys in `functions/_middleware.ts`, `CACHE_CONTROL_HEADERS.PUBLIC_SETTINGS` parity in Node & CF, and full TTL table in `docs/UPDATE_PROPAGATION.md` (**PASS** — `test-update-propagation-p6` `18/18`). Remote Cloudflare POP convergence is **BLOCKED** offline.
- **O — Duplicates & Dead Code:** `11` zero-reference `components/ui/*.tsx` files deleted in `P8` (`8` retained; `artifacts/mockup-sandbox` untouched), duplicate preview modals merged into `GroupSubmissionPreviewModal.tsx`, `0` `TODO`/`FIXME`/`HACK`/`XXX`, `0` unintended raw hex colors (`test-duplicates-placeholders-g4` `10/10`). Remaining legacy collection refs & `37` unused deps documented (`DUP-01`).
- **P — Configuration:** `46` env var names scanned across `src/`, `functions/`, `workers/`, `vite.config.ts`; `30` appear in `docs/OWNER_SETUP.md`, `16` do not (`CFG-02`). `firestore.rules` matches documented `30,903` B. Missing `firestore.indexes.json` / `firebase.json` (`CFG-01`).

## Problem Table (Part 3 — Findings I–P)

| ID | Area | Severity | Where (`file:line`) | Symptom | Root Cause | Proposed Fix | Regression Risk | Evidence Class |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | K | **P0** | `docs/DATA_CHANGES.md:100-109`, `docs/LIMITATIONS.md:32` | Legacy `groups/{id}` docs with 11 ownership keys remain readable via direct Firestore client queries | Firestore Security Rules cannot redact individual fields on a readable document | Run **Groups -> Ownership Migration** (Dry Run -> Apply) after deploy; re-run until `groupsNeedingMigration === 0` | Low (`groupOwnership/{id}` backfilled first) | VERIFIED (new writes clean via `p2` `16/16`), NOT VERIFIED (live legacy docs) |
| **SEC-02** | K | **P1** | `firestore.rules` (`groups` `allow list`), `docs/DATA_CHANGES.md:87-93` | Direct Firestore `list` queries on `groups` allow `status == 'approved'` without `hidden != true` | Legacy docs may omit the `hidden` field | Backfill `hidden: false` on legacy docs, then tighten `allow list` + deploy rules | Medium (test legacy docs before tightening) | CODE-READ (`docs/DATA_CHANGES.md:89`), NOT VERIFIED (live data) |
| **CFG-01** | P | **P1** | Repo root & `artifacts/linkcloud/` (missing `firestore.indexes.json`, `firebase.json`), `src/lib/firestore.ts:2851,2855,2856,2860,3981` | Compound `where`+`where` / `where`+`orderBy` queries have no version-controlled index manifest | No `firestore.indexes.json` committed | Export live composite indexes from Firebase Console into `firestore.indexes.json` + add `firebase.json` | Low (additive config) | VERIFIED (`ls` missing), CODE-READ (query scan) |
| **OPS-01** | P | **P1** | Workspace root (`.git` absent) | `git status` fails; cannot commit or inspect diffs inside container | Container snapshot omits `.git` | Commit verified workspace changes from owner's local clone | None | VERIFIED (`git status`) |
| **SEC-03** | K | **P2** | `src/lib/webmaster-config.ts:94,99`, `dist/assets/index-BoWZ9DNO.js` | Built public entry bundle embeds a literal `<REDACTED_UID>` inside `isClientConfiguredWebmasterUid` | Host build runner injects `VITE_WEBMASTER_UID`, contradicting line 94 comment `"Never embeds personal UIDs in frontend bundles"` | Document `VITE_WEBMASTER_UID` as optional/avoid in `OWNER_SETUP.md` or replace client check with Auth custom claim / `/webmaster/{uid}` doc read | Low (keep Auth role check authoritative) | VERIFIED (redacted match in `dist/assets/index-BoWZ9DNO.js`) |
| **SEC-04** | K | **P2** | `src/lib/webmaster-config.ts:22-23` | Hardcoded transitional `WEBMASTER_UID` & `BOOTSTRAP_ACCOUNT_UID` constants sit in a shared module imported by 5 client files | Migration safety fallback behind `ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK=true` | Move transitional server-only fallback out of client-importable module and remove after verifying `/webmaster/{uid}` & custom claims | Medium (confirm env vars set before removing) | CODE-READ (`webmaster-config.ts:22-23`); VERIFIED not in `dist` |
| **SEC-05** | K | **P2** | `src/lib/firestore.ts:475,5009` | Client queries still include `where("submittedBy", "==", uid)` fallback alongside `groupOwnership` | Backwards compatibility for unmigrated legacy groups | Remove `groups.submittedBy` fallback queries once **Ownership Migration** completes | Medium (only remove after migration) | CODE-READ |
| **CMS-01** | I | **P2** | `src/components/footer.tsx:72` | Unverifiable superlative fallback `"India's verified community directory. Discover and share the best..."` still present | Missed during `P5` cleanup of `default-site-settings.ts` & `format.ts` | Reuse `DEFAULT_SITE_SETTINGS.footerDescription` instead of duplicating fallback copy | Very low | CODE-READ + VERIFIED (`best` count=1) |
| **CMS-02** | I | **P2** | `src/lib/default-site-settings.ts:46,53,115,117` | Shipped default hero/SEO copy uses `"verified"` for all public groups | Moderation checks links/policies, not formal verification of every group | Soften defaults to neutral wording (e.g., `"moderated"` / `"curated"` or `"public"`) if desired | Low (update matching SEO tests honestly) | CODE-READ |
| **PERF-01** | M | **P2** | `artifacts/linkcloud/dist/index.html` (`PRELOAD_BYTES=1,667,814`) | Public home preloads `1.67 MB` uncompressed JS/CSS (`vendor-firebase-firestore` `436.4 KB`, `index` `404.1 KB`, `vendor-react` `240.3 KB`, `index.css` `159.0 KB`, `vendor-framer` `123.7 KB`) | Shared client entry bundles Firebase Firestore + Auth + Framer Motion upfront | Profile with real PageSpeed Insights post-deploy; consider lazy-loading Firestore/Framer off critical path if LCP warrants | Medium | VERIFIED (local uncompressed build bytes); NOT VERIFIED (CWV) |
| **CFG-02** | P | **P2** | `docs/OWNER_SETUP.md` vs code env scan | `16` env keys read in code are omitted from `OWNER_SETUP.md` (`VITE_WEBMASTER_UID`, `VITE_CLOUDINARY_CLOUD_NAME`, `CLEANUP_ENDPOINT_URL`, `ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK`, `REQUIRE_FIREBASE_ENV`, `ALLOW_MISSING_FIREBASE_ENV`, `CF_PAGES`, `CI`, `GOOGLE_APPLICATION_CREDENTIALS`, `K_SERVICE`, `DISABLE_HMR`, `BASE_PATH`, `BASE_URL`, `REPL_ID`, `NODE_ENV`, `ASSETS`) | Mix of internal build/runtime flags and undocumented optional overrides | Add a brief "Internal / Optional Env Vars" appendix to `docs/OWNER_SETUP.md` | None (docs only) | VERIFIED (automated env scan) |
| **DUP-01** | O | **P2** | `src/pages/admin-settings.tsx:416,5234`, `src/lib/auth-logger.ts:338`, `src/lib/mail-core.ts:848`, `artifacts/linkcloud/package.json` | Coexisting legacy collection refs (`auditLogs` React state vs `audit_logs`, `auth_logs` fallback vs `auth_event_logs`, `emailChanges` vs `emailChangeRequests` vs `email_history`, `emailIdempotency`) + `37` unused deps | Historical schema migrations & zero-dep-change constraint | Prune `37` unused deps in a dedicated PR (`docs/REMOVALS.md` §4); retire `auth_logs` fallback only after confirming old docs migrated | Low–Medium | VERIFIED (grep + `docs/REMOVALS.md`) |
| **DUP-02** | O | **P3** | `public/` vs `artifacts/linkcloud/public/` | Mirror copies of `__health`, `_health`, `_routes.json`, `favicon.svg`, `health`, `health.json`, `og-default.png`, `robots.txt` exist in both dirs | Root mirror for hosting/sync parity | Keep automated parity check (`_routes.json` is `195` B identical across 4 copies) | Low | VERIFIED |
| **LAY-01** | L | **P3** | `src/components/admin/AdminConsoleUI.tsx:1073`, `src/components/navbar.tsx:248` | Two containers still use `max-h-[70vh]` instead of progressive `dvh` helper | Minor mobile address-bar resize variance | Optional swap to `.lc-popover-h` / `dvh` fallback | Very low | CODE-READ |
| **DOC-01** | I | **P3** | `src/lib/cms-schema.ts:100`, `src/lib/settings-validation.ts:121,170-171`, `src/pages/admin-settings.tsx:2252` | References to `linkcloud.in` remain in code | Intentional: legacy placeholder detector (`cms-schema.ts:100`), canonical rejection allowlist (`settings-validation.ts:121`), and admin warning banner (`admin-settings.tsx:2252`) — `0` live refs in `dist` | No fix required; keep documented as intentional guards | None | VERIFIED (`DIST_legacy_linkcloud_in=0`) |

---

# PART 4 of 4 — Owner Backlog Mapping, Limitations & Ordered Owner Actions

## 1. Owner Backlog Mapping (Item by Item)

| Backlog Item | Status | Evidence | Key Files Involved |
| :--- | :--- | :--- | :--- |
| **Ownership details exposure** | **PASS (new writes & UI) / BLOCKED (legacy backfill)** | VERIFIED: `test-group-ownership-p2.cjs` `16/16` (`"Owner Access"` count = `0`; `toPublicGroupDto` strips 11 keys; `group-detail.tsx:521` checks `isVerifiedWebmaster`). Legacy docs require owner migration (**SEC-01**). | `src/lib/group-validation.ts`, `src/lib/firestore.ts`, `src/pages/group-detail.tsx`, `src/pages/admin-groups.tsx`, `functions/api/groups/detail.ts`, `functions/api/admin/groups/migrate-ownership.ts`, `src/server/group-ownership-migration-core.ts` |
| **`invalidateCfRobotsCache is not a function`** | **PASS (FIXED)** | VERIFIED: `test-cache-invalidation-p1.cjs` `14/14` (`76/76` CF entrypoints bundled, `0` route-file imports). Root cause: prior dynamic imports of route files `robots.txt.ts` / `sitemap.xml.ts`. Now defined in non-route `functions/_cache.ts:195`. | `functions/_cache.ts`, `src/lib/cache-policy.ts`, `functions/robots.txt.ts`, `functions/api/admin/settings.ts`, `functions/api/admin/settings/reset.ts` |
| **Group Submission Preview scroll** | **PASS** | VERIFIED: `test-scroll-and-dialogs-p3.cjs` `11/11` across 9 viewports (`360x640`–`1920x1080`). Duplicate modals merged into `GroupSubmissionPreviewModal.tsx` on portaled `ModalShell`. | `src/components/GroupSubmissionPreviewModal.tsx`, `src/components/ui/modal-shell.tsx`, `src/lib/scroll-lock.ts`, `src/pages/submit.tsx`, `src/pages/dashboard-submit.tsx` |
| **Site-wide scrolling** | **PASS (minor `LAY-01` polish)** | VERIFIED: `test-scroll-and-dialogs-p3.cjs` `11/11`, `test-responsive-matrix-f7.cjs` `92/92`, `test-responsive-a11y.cjs` `49/49`, `test-auth-responsive-a11y-l9.cjs` `104/104`, `test-ui-ux-g5.cjs` `10/10`. | `src/lib/scroll-lock.ts`, `src/components/ui/modal-shell.tsx`, `src/index.css`, `src/App.tsx`, `src/components/admin/AdminConsoleUI.tsx`, `src/components/navbar.tsx` |
| **Counting accuracy** | **PASS (code) / BLOCKED (live recount)** | VERIFIED: `test-counting-p4.cjs` `22/22` (12-action transition table, differential deltas, safe/compact Indian formatting, pagination + continuing `Sr. No.`). Existing prod data awaits owner recount (**CNT-01**). | `src/lib/counting.ts`, `src/lib/format.ts`, `src/server/group-counters-core.ts`, `functions/api/admin/counters/recount.ts`, `functions/api/admin/groups/mutate.ts`, `src/pages/admin-overview.tsx` |
| **Legal, About, Help, Settings & SEO control** | **PARTIAL (`CMS-01`, `CMS-02`)** | VERIFIED: `test-cms-seo-controls-p5.cjs` `28/28`, `test-gate1-cms.cjs` `46/46` (9 CMS slugs incl. `contact` & `complaint`, single meta/OG/Twitter source, `0` cookies/trackers). Hardcoded `footer.tsx:72` & `"verified"` defaults remain. | `src/lib/cms-schema.ts`, `src/lib/default-site-settings.ts`, `src/components/footer.tsx`, `src/pages/contact.tsx`, `src/pages/complaint.tsx`, `src/lib/seo-builder.ts`, `src/lib/edge-seo.ts`, `docs/CONTROL_MATRIX.md` |
| **Update propagation** | **PASS (local/mocked) / BLOCKED (remote POPs)** | VERIFIED: `test-update-propagation-p6.cjs` `18/18` (`updatedAt` in allowlist, `shouldAcceptIncomingSettings`, zero-waterfall versioned `dir:snapshot` keys, TTLs documented). | `src/lib/public-bootstrap.ts`, `src/contexts/SiteSettingsContext.tsx`, `functions/_middleware.ts`, `functions/_cache.ts`, `docs/UPDATE_PROPAGATION.md` |
| **Performance & stability** | **PASS (mocked) / BLOCKED (real CWV)** | VERIFIED: `test-perf-stability-p7.cjs` `12/12`, `test-load-speed-h4.cjs` `4/4`, `test-firebase-free-plan-g3.cjs` `19/19`; `1.67 MB` preload noted (`PERF-01`). No PageSpeed/CWV claim. | `src/pages/admin-settings.tsx`, `src/pages/admin-notifications.tsx`, `src/App.tsx`, `src/pages/group-detail.tsx`, `src/components/group-card.tsx`, `src/server/telemetry-api.ts`, `docs/FIREBASE_FREE_PLAN.md` |
| **Dead settings & duplicates** | **PARTIAL (`DUP-01`)** | VERIFIED: `11` zero-ref `components/ui/*.tsx` files deleted (`docs/REMOVALS.md`), `test-duplicates-placeholders-g4.cjs` `10/10`. `37` unused deps in `package.json` deferred; legacy collection refs remain. | `docs/REMOVALS.md`, `artifacts/linkcloud/package.json`, `artifacts/linkcloud/vite.config.ts`, `src/lib/auth-logger.ts` |

## 2. Limitations (What Could Not Be Verified & Why)

1. **No `.git` directory** in container snapshot — commit history, branch state, and diffs cannot be checked here.
2. **No live Firebase Auth/Firestore/Console access** — cannot verify deployed rules, existing composite indexes, legacy `groups` fields, live counts, Phone Auth SMS quota (~10/day Spark), or template copy.
3. **5 skipped live/port-3000 suites** — `test-3-identity-authorization.cjs`, `test-firestore-security-behavior.cjs`, `test-phase1-remediation.cjs`, `test-telemetry-behavior.cjs`, `test-webmaster-panel-behavior.cjs`.
4. **No live third-party calls** — Resend/Mailjet webhook delivery, Mailjet URL auth format (Basic vs `?token=`), open/click tracking toggle state, inbox placement, Cloudinary signed uploads & legacy unsigned preset removal, Turnstile challenges, and Cloudflare `*/15` Cron Worker invocation are untested.
5. **No live performance/SEO metrics** — no PageSpeed Insights, Lighthouse, Core Web Vitals, real-network timing, Cloudflare multi-POP cache behavior, or Google Search Console indexing claims are made.
6. **No human visual/device/screen-reader review** — browser suites verify automated DOM/CSS/layout behavior in headless Chromium only.
7. **No ESLint config** — `npm run lint` executes `tsc --build` only.

## 3. Owner-Only Actions (Recommended Order)

1. **Commit & snapshot:** Commit the workspace from your local Git clone and record the current Cloudflare Pages rollback deployment ID.
2. **Fix quick follow-ups (optional before deploy):** Replace `footer.tsx:72` fallback copy with `DEFAULT_SITE_SETTINGS.footerDescription`, review `"verified"` wording in `default-site-settings.ts`, update `rel="noreferrer"` -> `rel="noopener noreferrer"` in `admin-groups.tsx:1249-1250` & `admin-reports.tsx:441-442`, and decide whether to keep `VITE_WEBMASTER_UID` out of client builds.
3. **Sync config & indexes:** Add the `16` unlisted internal/optional env vars to `docs/OWNER_SETUP.md`, confirm all required Cloudflare Pages env vars (`Preview + Production`), and export live composite indexes to `firestore.indexes.json` (plus `firebase.json`).
4. **Firebase Console & Rules:** Confirm Spark plan, Authorized Domains, Auth template wording (`"valid for a limited time and works once"` + 4-hour verification notice, custom SMTP OFF), and deploy `firestore.rules` (`30,903` B) only if the live revision differs.
5. **Preview deploy & smoke test:** Deploy Preview, check `/robots.txt`, `/sitemap.xml`, `/acctmgmt` (`no-referrer`), `/submit` (`noindex`), `404`, `/api/admin/readiness`, Turnstile, signed Cloudinary upload, and 1 test email; confirm **Maintenance Mode OFF**, **no maintenance announcement**, and **Allow Indexing ON**.
6. **Third-party consoles:** Configure Resend (`/api/webhooks/resend`) or Mailjet (`/api/webhooks/mailjet`, keeping open/click tracking OFF), disable any legacy unsigned Cloudinary upload preset, and verify the `cleanup-scheduler` Worker (`CRON_SECRET`).
7. **Production promotion & dry-run -> apply migrations:** Promote to Production, then run in order: (a) **Users -> Username Backfill**, (b) **Groups -> Ownership Migration** (repeat if `truncated`), (c) **Overview -> Recount Counters**.
8. **Post-deploy verification:** Run the 5 live/port-3000 suites from your workstation, submit `https://community-link-hub.pages.dev/sitemap.xml` in Google Search Console, run `https://pagespeed.web.dev/` (mobile + desktop), and monitor Firebase Console Usage for 48 hours.
9. **Later cleanup:** Backfill `hidden: false` on legacy groups to tighten `allow list` (**SEC-02**), remove `submittedBy` client fallback (**SEC-05**) after migration completes, and prune the `37` unused dependencies (`docs/REMOVALS.md` §4).

---

REPORT COMPLETE, NO SOURCE CHANGED

---

## 4. Fixpack 2 (`Q0–Q9`) Addendum — Completed Locally

- **Q1–Q8:** All implemented test-first (`44/44` checks passing across `8` new `Q1–Q8` test suites):
  - **Q1:** Unified 4-state submission availability (`src/lib/submission-availability.ts`), hidden unconfigured visitor form/CTAs, red webmaster banner + 1/day alert ID.
  - **Q2:** Deterministic notification IDs + create-if-absent across email-change CF/Node writers, cancel transition guard, member **Clear Read**, webmaster dry-run -> apply dedup endpoint.
  - **Q3:** Batched 5-min TTL (`5 * MS_PER_MINUTE`) `src/lib/person-resolver.ts` (`"Deleted user"` + webmaster-only reason) and formula-safe `src/lib/csv.ts`.
  - **Q4:** Shared `AdminRowActions` (`<=3` primaries, labeled `"More"` menu, `44px` touch targets, `ConfirmDialog`) across all 7 admin lists.
  - **Q5:** Data retention policy & Spark-safe engine (`500` deletes/run cap, oldest-first, `legalHold` skip, counts-only audit log), UI panel in `admin-settings.tsx`, documented in `docs/FIREBASE_FREE_PLAN.md` §7.
  - **Q6:** Filterable plain-language Webmaster audit log (`action`, `actor`, `date`, `before → after`, formula-safe CSV export), security-only `ActivityTab.tsx`, `docs/UX_FEEDBACK.md`.
  - **Q7:** Extracted pure `src/lib/slugify.ts`, decoupled `framer-motion` from `/` (production `dist/index.html` preload **`1,667,814 B -> 1,543,238 B`**, **`-124,576 B` / `-7.5%`**), synced `37` deferred unused packages in `docs/DEPENDENCY_PLAN.md` §5.
  - **Q8:** Fixed `SEC-03`, `SEC-04`, `SEC-05`, `CFG-01` (`firestore.indexes.json` + `docs/FIRESTORE_INDEXES.md`), `CFG-02` (`docs/OWNER_SETUP.md`), `CMS-01`/`02`, `A11Y-01`, `LOG-01`.
- **Q9 Verification:** `compile_applet` + `lint_applet` PASS, root & workspace `typecheck` PASS, `sync-rules.cjs --check` PASS (`30,903` B unchanged), `dist` UID scan clean, `64/64` offline & mocked-browser suites PASS (`50/50` Node + `14/14` Playwright).
- **Remaining Owner-Only (BLOCKED offline):** Live deploy, optional `firestore.indexes.json` deploy, migrations/recount/dedup/retention dry-run -> apply runs, `5` live/port-3000 suites, `pagespeed.web.dev`, Search Console, and `git commit` (no `.git` directory).

