# LinkCloud Known Limitations & Blocked-Offline Items (G8)

Items that cannot be executed or guaranteed under the local-only, ₹0 Spark-plan, zero-dependency-change release constraints.

---

## 1. Blocked in Local Sandbox (Owner-Only Live Verification Required)

1. **Live Firebase Auth & Firestore:** No live reads, writes, rule deployments, composite-index creations, or Firebase Console template edits were executed. The 3 live-Firebase suites (`scripts/test-3-identity-authorization.cjs`, `scripts/test-firestore-security-behavior.cjs`, `scripts/test-webmaster-panel-behavior.cjs`) were intentionally skipped offline.
2. **Live HTTP Port-3000 Integration Probes:** `scripts/test-phase1-remediation.cjs` and `scripts/test-telemetry-behavior.cjs` target a running local server on `http://localhost:3000` wired to Firestore/Admin SDK and were skipped offline.
3. **Live Transactional Email & Webhooks (Resend / Mailjet):** No real emails were sent and no live webhooks were triggered. Live Resend Svix signature acceptance, live Mailjet event delivery, whether the Mailjet dashboard's event URL field accepts Basic auth vs `?token=` (both are implemented and tested offline), provider-side open/click tracking toggles (keep **off** for security emails), inbox placement, SPF/DKIM/DMARC alignment, and live bounce/suppression handling are **not** verified here.
4. **Live Firebase-Native Email Delivery & Link Expiry:** Native verification and password-reset emails remain on Firebase Auth (custom SMTP off). Their exact link expiry is controlled by Firebase and cannot be customized; per owner override, UI copy states `"valid for a limited time and works once"`.
5. **Live SMS OTP (Firebase Phone Auth):** No real SMS messages were sent. On the Spark plan, Phone Auth is capped at ~10 SMS/day shared across login and mobile-change OTP (**verify in the Firebase Console Usage tab**); higher volume requires Blaze or toggling `mobileOtpLoginEnabled` off.
6. **Live Cloudinary Signed Uploads & Preset Removal:** No files were uploaded or deleted on Cloudinary; disabling legacy unsigned upload presets requires owner action in the Cloudinary dashboard.
7. **Live Cloudflare Pages Deploy, DNS, Turnstile & Cron Worker:** No deployment, DNS edit, Cloudflare cache purge, live Turnstile challenge, or live `*/15 * * * *` Worker invocation was executed.
8. **Google Search Console, Indexing & Ranking:** No sitemap submission, live URL inspection, indexing status, or search ranking is verified or guaranteed.
9. **Manual Visual / Screen-Reader Review:** `docs/UI_QA.md` and `scripts/test-ui-ux-g5.cjs` report automated headless Chromium DOM/CSS metrics only (overflow, errors, theme classes, body contrast, image load). No human visual inspection or physical-device / NVDA / VoiceOver testing was performed.

---

## 2. Environment & Platform Constraints Observed

1. **No `.git` Directory in Workspace Snapshot:** `git status` reported `fatal: not a git repository`. Therefore per-phase `git commit` commands could not run inside this container; full phase evidence is tracked in `PROGRESS.md` and `AUDIT_REPORT_4.md`. Commit directly from your local repository before deploying.
2. **Host-Injected Build Env Vars during `compile_applet`:** The AI Studio build runner supplies `VITE_FIREBASE_*` environment variables when running Vite, whereas `run_command` shells leave them unset. `firebase.ts` contains zero hardcoded fallbacks; `scripts/test-firebase-free-plan-g3.cjs` verifies both a clean unset-env build (zero leaked keys) and the fatal `REQUIRE_FIREBASE_ENV=1` build guard.
3. **Documented Project-ID References (Non-Client-Init):**
   - `artifacts/linkcloud/src/lib/firebase-action-handler.ts` retains `https://linkcloud-5bb2f.firebaseapp.com` inside `TRUSTED_ACTION_ORIGINS` so `/acctmgmt` accepts Firebase continue URLs (asserted by `scripts/test-acctmgmt-auth-handler.cjs`).
   - Server-only helpers (`src/server/{admin-api,auth-api,seo-endpoints}.ts`, `functions/api/email-change/{_firebase-admin,_firestore}.ts`, `functions/api/auth/{request-password-reset,mobile-password-login}.ts`) keep non-client-bundled defaults for local/server test compatibility.
4. **No `firestore.indexes.json` File:** Currently all multi-clause queries use equality filters that Firestore auto-merges. If a query prompts for a composite index during Preview, create it via the Firebase Console link provided in the error.
5. **Legacy `groups` `allow list` Hidden Field (`SEC-02`):** `allow get` blocks hidden groups and new groups write `hidden: false`, while `allow list` remains `status == 'approved'` so legacy groups missing `hidden` are not hidden on cutover. Tightening steps (dry-run -> backfill -> rule update) are documented in `docs/DATA_CHANGES.md` §4.3.
6. **External Font Loading in Strict Offline Mode:** `Plus Jakarta Sans` and `JetBrains Mono` are loaded from Google Fonts in `index.html` with system fallbacks in `src/index.css`; offline browsers render clean fallback sans/mono fonts without errors.
7. **Skipped Demo Spec Items:** Any login-demo item requiring paid SMS/custom tokens/fake data remains documented with its reason in `docs/LOGIN_SPEC_MATRIX.md`.
8. **Legacy `groups/{id}` Ownership Fields Until Migration (P2):** Firestore Security Rules cannot hide individual fields inside a readable document. New submissions never write ownership keys onto `groups/{id}`, and all server/client public DTOs strip them via `toPublicGroupDto`. Pre-existing legacy `groups/{id}` documents that still store any of the 11 keys (`submittedBy`, `submittedByName`, `submittedByEmail`, `submittedByPhone`, `submitterUid`, `userId`, `ownerId`, `ownerUid`, `authorName`, `authorAccountUid`, `authorFirebaseUid`) remain readable via direct Firestore client reads until the owner runs **Webmaster Console -> Groups -> Ownership Migration** (dry-run then apply; see `docs/DATA_CHANGES.md` §4.5).
9. **Cloudflare Cache API Per-POP Scoping (P6):** `caches.default` and isolate `Map` caches are local to the Cloudflare POP handling each request. Cache invalidation clears the active isolate and POP immediately, while other POPs converge via bounded TTL expiry and `settings.updatedAt`-versioned cache keys. See `docs/UPDATE_PROPAGATION.md` for the full TTL and max-staleness matrix.
10. **No Cookie-Consent Banner Required (P5):** Verified zero `document.cookie` calls and zero third-party analytics/ad scripts across `src/`, `functions/`, and `index.html`. Only strictly essential browser storage is used (Firebase Auth persistence, theme preference, cached public settings/bootstrap, dismissed announcements). If third-party analytics or ad scripts are added later, a consent mechanism and cookie policy must be introduced before enabling them.

