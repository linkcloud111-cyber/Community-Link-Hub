const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const esbuild = require("esbuild");
const { chromium } = require("playwright-core");

console.log("=== LINKCLOUD /ACCTMGMT FIREBASE AUTH HANDLER & SESSION INTEGRITY SUITE ===");

let passed = 0;
let failed = 0;

function check(cond, msg, detail) {
  if (cond) {
    console.log(`[PASS] ${msg}`);
    passed++;
  } else {
    console.error(`[FAIL] ${msg}${detail ? ` -> ${detail}` : ""}`);
    failed++;
  }
}

async function runTests() {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const tmpFiles = [];

  try {
    const outHandler = path.join(repoRoot, `.tmp-acctmgmt-handler-${Date.now()}.cjs`);
    const outMeta = path.join(repoRoot, `.tmp-acctmgmt-meta-${Date.now()}.cjs`);
    tmpFiles.push(outHandler, outMeta);

    await esbuild.build({
      entryPoints: [path.join(appRoot, "src/lib/firebase-action-handler.ts")],
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node22",
      outfile: outHandler,
      plugins: [
        {
          name: "stub-firebase-and-auth",
          setup(build) {
            build.onResolve(
              {
                filter:
                  /^(firebase\/auth|firebase\/firestore|\.\/firebase|\.\/auth|\.\/firestore)$/,
              },
              (args) => ({ path: args.path, namespace: "stub" })
            );
            build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
              contents: `
                export const auth = { currentUser: null };
                export const db = {};
                export const EMAIL_CHANGE_TTL_MS = 5 * 60 * 1000;
                export async function applyActionCode() {}
                export async function checkActionCode() { return {}; }
                export async function confirmPasswordReset() {}
                export async function verifyPasswordResetCode() { return ""; }
                export async function signInWithCustomToken() {}
                export async function reload() {}
                export async function commitEmailChangeInFirestore() { return { success: true, newEmail: "" }; }
                export async function logAuthEvent() {}
                export async function sendPasswordResetLink() {}
                export async function upsertUserProfile() {}
                export function collection() {}
                export function doc() {}
                export async function getDoc() { return { exists: () => false, data: () => ({}) }; }
                export async function getDocs() { return { empty: true, docs: [] }; }
                export function query() {}
                export function where() {}
              `,
              loader: "js",
            }));
          },
        },
      ],
    });

    await esbuild.build({
      entryPoints: [path.join(appRoot, "src/lib/page-meta.ts")],
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node22",
      outfile: outMeta,
      plugins: [
        {
          name: "stub-ui-deps",
          setup(build) {
            build.onResolve(
              {
                filter:
                  /^(react|wouter|\.\/firestore|@\/contexts\/SiteSettingsContext)$/,
              },
              (args) => ({ path: args.path, namespace: "stub" })
            );
            build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
              contents: `
                export function useEffect() {}
                export function useRef(v) { return { current: v }; }
                export function useLocation() { return ["/"]; }
                export async function getSiteSettings() { return null; }
                export function invalidateSiteSettingsDocCache() {}
                export function useSiteSettings() { return { settings: {} }; }
              `,
              loader: "js",
            }));
          },
        },
      ],
    });

    const h = require(outHandler);
    const meta = require(outMeta);

    // 1. Parameter Parsing Tests
    {
      const p1 = h.parseAccountActionParams(
        "?mode=resetPassword&oobCode=OOB_SAMPLE&apiKey=KEY&continueUrl=%2Flogin&lang=en"
      );
      const p2 = h.parseAccountActionParams(
        "?mode=verifyAndChangeEmail&reqId=req_1&uid=u_1&token=TOK_1"
      );
      const p3 = h.parseAccountActionParams("?mode=signIn&oobCode=XYZ");
      const p4 = h.parseAccountActionParams("");

      check(
        p1.mode === "resetPassword" &&
          p1.oobCode === "OOB_SAMPLE" &&
          p1.continueUrl === "/login" &&
          p2.mode === "verifyAndChangeEmail" &&
          p2.reqId === "req_1" &&
          p2.token === "TOK_1" &&
          p3.mode === "signIn" &&
          p4.mode === "unknown",
        "1. parseAccountActionParams extracts Firebase & LinkCloud custom parameters cleanly"
      );
    }

    // 2. continueUrl Allowlist Security Tests
    {
      const okInternal = h.validateContinueUrl("/dashboard?tab=profile", "https://community-link-hub.pages.dev");
      const okProd = h.validateContinueUrl("https://community-link-hub.pages.dev/login", "https://community-link-hub.pages.dev");
      const okFb = h.validateContinueUrl("https://linkcloud-5bb2f.firebaseapp.com/login", "https://community-link-hub.pages.dev");
      const badExternal = h.validateContinueUrl("https://evil.example/phish", "https://community-link-hub.pages.dev");
      const badProtoRel = h.validateContinueUrl("//evil.example/steal", "https://community-link-hub.pages.dev");
      const badJs = h.validateContinueUrl("javascript:alert(1)", "https://community-link-hub.pages.dev");
      const badData = h.validateContinueUrl("data:text/html,<script>1</script>", "https://community-link-hub.pages.dev");
      const badSelfLoop = h.validateContinueUrl("https://community-link-hub.pages.dev/acctmgmt?mode=verifyEmail", "https://community-link-hub.pages.dev");

      check(
        okInternal.safe &&
          okInternal.url === "/dashboard?tab=profile" &&
          okProd.safe &&
          okFb.safe &&
          !badExternal.safe &&
          !badProtoRel.safe &&
          !badJs.safe &&
          !badData.safe &&
          !badSelfLoop.safe,
        "2. validateContinueUrl enforces strict origin allowlist and blocks open redirects, XSS schemes, and /acctmgmt loops"
      );
    }

    // 3. Password Policy & Strength Evaluation Tests
    {
      const weak1 = h.evaluatePasswordPolicy("short", "short");
      const weak2 = h.evaluatePasswordPolicy("lowercase123!", "lowercase123!");
      const mismatch = h.evaluatePasswordPolicy("StrongPass@2026", "OtherPass@2026");
      const strong = h.evaluatePasswordPolicy("StrongPass@2026", "StrongPass@2026");

      check(
        !weak1.valid &&
          !weak2.valid &&
          !mismatch.valid &&
          strong.valid &&
          strong.score >= 3 &&
          strong.minLength &&
          strong.hasUpper &&
          strong.hasLower &&
          strong.hasNumber &&
          strong.hasSpecial &&
          strong.matchesConfirm,
        "3. evaluatePasswordPolicy aligns strictly with LinkCloud password requirements & confirmation matching"
      );
    }

    // 4. Error Mapping & Masking Tests
    {
      const mExp = h.mapActionError({ code: "auth/expired-action-code" }, "resetPassword");
      const mInv = h.mapActionError({ code: "auth/invalid-action-code" }, "verifyEmail");
      const mNet = h.mapActionError({ code: "auth/network-request-failed" }, "verifyEmail");
      const mRate = h.mapActionError({ code: "auth/too-many-requests" }, "resetPassword");
      const mDis = h.mapActionError({ code: "auth/user-disabled" }, "resetPassword");
      const mMasked = h.maskEmailAddress("exampleuser@gmail.com");

      check(
        mExp.screen === "expired" &&
          mInv.screen === "invalid" &&
          mNet.screen === "network_error" &&
          mRate.screen === "service_error" &&
          mDis.screen === "service_error" &&
          mMasked === "ex***r@gmail.com",
        "4. mapActionError classifies expired/invalid/network/service errors cleanly and maskEmailAddress protects PII"
      );
    }

    // 5. Unsupported Modes (unknown + signIn)
    {
      const rUnknown = await h.inspectAccountAction(h.parseAccountActionParams("?mode=invalidMode"));
      const rMissing = await h.inspectAccountAction(h.parseAccountActionParams(""));
      const rSignIn = await h.inspectAccountAction(h.parseAccountActionParams("?mode=signIn&oobCode=ABC"));

      check(
        rUnknown.screen === "unsupported" &&
          rMissing.screen === "unsupported" &&
          rSignIn.screen === "unsupported",
        "5. Unknown, missing, and unused signIn modes render clean Unsupported Action screens"
      );
    }

    // 6. resetPassword Lifecycle (Valid, Weak, Expired + Fresh Link, Invalid)
    {
      let confirmedWith = null;
      const deps = {
        verifyPasswordResetCodeFn: async (code) => {
          if (code === "EXPIRED_CODE") throw { code: "auth/expired-action-code" };
          if (code === "BAD_CODE") throw { code: "auth/invalid-action-code" };
          return "member@gmail.com";
        },
        confirmPasswordResetFn: async (code, pw) => {
          confirmedWith = { code, pw };
        },
        sendPasswordResetLinkFn: async () => {},
        logAuthEventFn: async () => {},
      };

      const inspOk = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=resetPassword&oobCode=GOOD_CODE&continueUrl=https://evil.com"),
        deps
      );
      const execWeak = await h.submitPasswordReset("GOOD_CODE", "weak", "weak", inspOk.email, inspOk.safeContinueUrl, deps);
      const execOk = await h.submitPasswordReset(
        "GOOD_CODE",
        "SecurePass#2026",
        "SecurePass#2026",
        inspOk.email,
        inspOk.safeContinueUrl,
        deps
      );
      const inspExp = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=resetPassword&oobCode=EXPIRED_CODE"),
        deps
      );
      const reqFresh = await h.requestFreshResetLink("member@gmail.com", deps);
      const inspBad = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=resetPassword&oobCode=BAD_CODE"),
        deps
      );

      check(
        inspOk.screen === "reset_form" &&
          inspOk.safeContinueUrl === null &&
          execWeak.screen === "reset_form" &&
          Boolean(execWeak.inlineError) &&
          execOk.screen === "success" &&
          confirmedWith?.code === "GOOD_CODE" &&
          inspExp.screen === "expired" &&
          reqFresh.ok === true &&
          inspBad.screen === "invalid",
        "6. resetPassword inspects -> validates policy -> confirms reset -> strips unsafe continueUrl -> handles expired/fresh-request/invalid"
      );
    }

    // 7. verifyEmail Lifecycle (Explicit Confirmation Gate, Logged-In Sync vs Logged-Out No Auto-Login, Already Verified)
    {
      let applyCount = 0;
      let signInCount = 0;
      let profileUpserted = false;
      let profileRefreshed = false;

      // 7A: Signed-out user -> NEVER auto-login, MUST require confirmation before applyActionCode
      const loggedOutDeps = {
        getCurrentUser: () => null,
        checkActionCodeFn: async () => ({ operation: "VERIFY_EMAIL", data: { email: "newuser@gmail.com" } }),
        applyActionCodeFn: async () => { applyCount++; },
        signInWithCustomTokenFn: async () => { signInCount++; },
        logAuthEventFn: async () => {},
      };
      const vInspOut = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=verifyEmail&oobCode=V_CODE_1"),
        loggedOutDeps
      );
      assert.strictEqual(applyCount, 0, "Scanner/inspection MUST NOT call applyActionCode automatically");
      const vConfOut = await h.confirmVerifiedEmailAction(vInspOut, loggedOutDeps);

      // 7B: Signed-in user -> reloads & updates Firestore profile
      let reloaded = false;
      const loggedInDeps = {
        getCurrentUser: () => ({ uid: "uid_v", email: "user@gmail.com", emailVerified: false }),
        checkActionCodeFn: async () => ({ operation: "VERIFY_EMAIL", data: { email: "user@gmail.com" } }),
        applyActionCodeFn: async () => { applyCount++; },
        reloadUserFn: async () => { reloaded = true; },
        upsertUserProfileFn: async () => { profileUpserted = true; },
        refreshProfileFn: async () => { profileRefreshed = true; },
        logAuthEventFn: async () => {},
      };
      const vInspIn = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=verifyEmail&oobCode=V_CODE_2"),
        loggedInDeps
      );
      const vConfIn = await h.confirmVerifiedEmailAction(vInspIn, loggedInDeps);

      // 7C: Already verified email graceful handling
      const alreadyDeps = {
        getCurrentUser: () => ({ uid: "uid_v", email: "user@gmail.com", emailVerified: true }),
        checkActionCodeFn: async () => { throw { code: "auth/invalid-action-code" }; },
        reloadUserFn: async () => {},
        logAuthEventFn: async () => {},
      };
      const vAlready = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=verifyEmail&oobCode=USED_CODE"),
        alreadyDeps
      );

      check(
        vInspOut.screen === "confirm_verify_email" &&
          vConfOut.screen === "success" &&
          signInCount === 0 &&
          applyCount === 2 &&
          vInspIn.screen === "confirm_verify_email" &&
          vConfIn.screen === "success" &&
          reloaded &&
          profileUpserted &&
          profileRefreshed &&
          vAlready.screen === "already_completed",
        "7. verifyEmail enforces explicit confirmation, never auto-logins logged-out users, syncs signed-in profile, and handles already verified"
      );
    }

    // 8. recoverEmail Lifecycle (Explicit Confirmation Before applyActionCode)
    {
      let appliedRecover = 0;
      const recDeps = {
        getCurrentUser: () => ({ uid: "uid_r", email: "attacker@gmail.com" }),
        checkActionCodeFn: async () => ({
          operation: "RECOVER_EMAIL",
          data: { email: "owner@gmail.com", previousEmail: "attacker@gmail.com" },
        }),
        applyActionCodeFn: async () => { appliedRecover++; },
        reloadUserFn: async () => {},
        upsertUserProfileFn: async () => {},
        refreshProfileFn: async () => {},
        logAuthEventFn: async () => {},
      };

      const rInsp = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=recoverEmail&oobCode=REC_1"),
        recDeps
      );
      assert.strictEqual(appliedRecover, 0, "recoverEmail MUST require explicit confirmation before applyActionCode");
      const rConf = await h.confirmRecoverEmailAction(rInsp, recDeps);

      check(
        rInsp.screen === "confirm_recover_email" &&
          rInsp.restoredEmail === "owner@gmail.com" &&
          rConf.screen === "success" &&
          appliedRecover === 1,
        "8. recoverEmail displays confirmation with restored email first and applies recovery only on explicit confirmation"
      );
    }

    // 9. verifyAndChangeEmail Dual Flow (Custom Resend Token + Native Firebase oobCode)
    {
      // 9A: Custom flow: inspection first -> confirmation -> POST verify + session handoff when signed in
      let verifyCalled = 0;
      let clearedUid = null;
      let customTokenSignedIn = null;
      let handoffStarted = false;
      let handoffEnded = false;

      const customDeps = {
        getCurrentUser: () => ({ uid: "uid_ec", email: "old@gmail.com" }),
        lookupEmailChangeRequestFn: async () => ({
          requestId: "req_1",
          userId: "uid_ec",
          oldEmail: "old@gmail.com",
          newEmail: "new@gmail.com",
          status: "pending",
          createdAt: Date.now(),
          expiresAt: Date.now() + 60000,
          version: 1,
          updatedAt: Date.now(),
        }),
        verifyCustomEmailChangeFn: async () => {
          verifyCalled++;
          return {
            ok: true,
            status: 200,
            data: {
              success: true,
              uid: "uid_ec",
              oldEmail: "old@gmail.com",
              newEmail: "new@gmail.com",
              customToken: "MOCK_CT",
            },
          };
        },
        clearLocalPendingKeysFn: (u) => { clearedUid = u; },
        signInWithCustomTokenFn: async (ct) => { customTokenSignedIn = ct; },
        startSessionHandoffFn: () => { handoffStarted = true; },
        endSessionHandoffFn: () => { handoffEnded = true; },
        refreshProfileFn: async () => {},
      };

      const ecInsp = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=verifyAndChangeEmail&reqId=req_1&uid=uid_ec&token=TOK"),
        customDeps
      );
      assert.strictEqual(verifyCalled, 0, "Custom verifyAndChangeEmail MUST NOT verify on load before confirmation");
      const ecConf = await h.confirmEmailChangeAction(ecInsp, customDeps);

      // 9B: Native Firebase oobCode verifyAndChangeEmail preserving existing UID
      let committedUid = null;
      let nativeApplied = false;
      const nativeDeps = {
        getCurrentUser: () => ({ uid: "uid_native_1", email: "oldnative@gmail.com" }),
        checkActionCodeFn: async () => ({
          operation: "VERIFY_AND_CHANGE_EMAIL",
          data: { email: "newnative@gmail.com", previousEmail: "oldnative@gmail.com" },
        }),
        applyActionCodeFn: async () => { nativeApplied = true; },
        reloadUserFn: async () => {},
        commitEmailChangeFn: async (uid) => {
          committedUid = uid;
          return { success: true, newEmail: "newnative@gmail.com" };
        },
        refreshProfileFn: async () => {},
      };
      const natInsp = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=verifyAndChangeEmail&oobCode=NAT_OOB"),
        nativeDeps
      );
      const natConf = await h.confirmEmailChangeAction(natInsp, nativeDeps);

      // 9C: Cancelled / Superseded / UID mismatch guards
      const cancelledInsp = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=verifyAndChangeEmail&reqId=req_c&uid=uid_ec&token=TOK"),
        {
          ...customDeps,
          lookupEmailChangeRequestFn: async () => ({
            requestId: "req_c",
            userId: "uid_ec",
            status: "cancelled",
          }),
        }
      );
      const mismatchInsp = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=verifyAndChangeEmail&reqId=req_m&uid=other_uid&token=TOK"),
        customDeps
      );

      check(
        ecInsp.screen === "confirm_email_change" &&
          ecConf.screen === "success" &&
          verifyCalled === 1 &&
          clearedUid === "uid_ec" &&
          customTokenSignedIn === "MOCK_CT" &&
          handoffStarted &&
          handoffEnded &&
          natInsp.screen === "confirm_email_change" &&
          natConf.screen === "success" &&
          nativeApplied &&
          committedUid === "uid_native_1" &&
          cancelledInsp.screen === "already_completed" &&
          mismatchInsp.screen === "invalid",
        "9. verifyAndChangeEmail handles both custom token flow & native Firebase oobCode while preserving UID and preventing premature scanner verification"
      );
    }

    // 10. Network, Service Error & SEO / Robots / Session-Loss Hardening Checks
    {
      const netInsp = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=resetPassword&oobCode=X"),
        { verifyPasswordResetCodeFn: async () => { throw { code: "auth/network-request-failed" }; } }
      );
      const svcInsp = await h.inspectAccountAction(
        h.parseAccountActionParams("?mode=resetPassword&oobCode=X"),
        { verifyPasswordResetCodeFn: async () => { throw { code: "auth/too-many-requests" }; } }
      );

      const headMeta = meta.resolveDocumentHeadMetadata({
        location: "/acctmgmt?mode=resetPassword",
        settings: { siteName: "LinkCloud", allowIndexing: true },
      });

      const appRobots = fs.readFileSync(path.join(appRoot, "public/robots.txt"), "utf8");
      const rootRobots = fs.readFileSync(path.join(repoRoot, "public/robots.txt"), "utf8");
      const distRobots = fs.readFileSync(path.join(repoRoot, "dist/robots.txt"), "utf8");
      const authCtxSrc = fs.readFileSync(path.join(appRoot, "src/contexts/AuthContext.tsx"), "utf8");
      const appTsxSrc = fs.readFileSync(path.join(appRoot, "src/App.tsx"), "utf8");

      check(
        netInsp.screen === "network_error" &&
          svcInsp.screen === "service_error" &&
          headMeta.robots === "noindex, nofollow" &&
          appRobots.includes("Disallow: /acctmgmt") &&
          rootRobots === appRobots &&
          distRobots === appRobots &&
          authCtxSrc.includes("!initialAuthResolvedRef.current") &&
          authCtxSrc.includes("linkcloud_session_handoff_ts") &&
          authCtxSrc.includes('currentPath === "/acctmgmt"') &&
          appTsxSrc.includes('<Route path="/acctmgmt" component={AcctMgmtPage} />') &&
          appTsxSrc.includes("location === '/acctmgmt'"),
        "10. Network/service errors, noindex SEO, robots.txt parity, App.tsx routing/maintenance bypass, and AuthContext session-loss fixes all verified"
      );
    }

    // 11 & 12. Real Headless Chromium E2E Browser Checks (Compiled Dist Bundle)
    {
      const distDir = path.join(appRoot, "dist");
      const chromiumBin = [
        "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/google-chrome",
      ].find((p) => fs.existsSync(p));

      assert(fs.existsSync(path.join(distDir, "index.html")), "dist/index.html must exist for browser checks");
      assert(chromiumBin, "Headless Chromium binary must be available for browser checks");

      const MIME_TYPES = {
        ".html": "text/html; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".json": "application/json; charset=utf-8",
        ".png": "image/png",
        ".txt": "text/plain; charset=utf-8",
        ".xml": "application/xml; charset=utf-8",
      };

      const server = http.createServer((req, res) => {
        const urlPath = (req.url || "/").split("?")[0];
        let filePath = path.join(distDir, urlPath === "/" ? "index.html" : urlPath);
        if (!filePath.startsWith(distDir)) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }
        if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          filePath = path.join(distDir, "index.html");
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        fs.createReadStream(filePath).pipe(res);
      });

      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      const { port } = server.address();
      const baseUrl = `http://127.0.0.1:${port}`;
      const browser = await chromium.launch({
        executablePath: chromiumBin,
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox"],
      });

      const pageErrors = [];
      try {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const page = await context.newPage();
        page.on("pageerror", (err) => pageErrors.push(err.message || String(err)));

        // Intercept Firebase Identity Toolkit calls cleanly so no external network calls occur
        await page.route("**/identitytoolkit.googleapis.com/**", async (route) => {
          const url = route.request().url();
          let body = {};
          try {
            body = JSON.parse(route.request().postData() || "{}");
          } catch {}

          if (url.includes("accounts:resetPassword")) {
            if (body.oobCode === "GOOD_RESET_OOB") {
              if (body.newPassword) {
                return route.fulfill({
                  status: 200,
                  contentType: "application/json",
                  body: JSON.stringify({ email: "member.user@gmail.com", requestType: "PASSWORD_RESET" }),
                });
              }
              return route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({ email: "member.user@gmail.com", requestType: "PASSWORD_RESET" }),
              });
            }
            return route.fulfill({
              status: 400,
              contentType: "application/json",
              body: JSON.stringify({ error: { code: 400, message: "EXPIRED_OOB_CODE" } }),
            });
          }

          if (url.includes("accounts:update")) {
            if (body.oobCode === "GOOD_VERIFY_OOB") {
              return route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({ email: "verify.user@gmail.com", emailVerified: true }),
              });
            }
            if (body.oobCode === "GOOD_RECOVER_OOB") {
              return route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({ email: "owner.restored@gmail.com" }),
              });
            }
          }

          return route.fulfill({
            status: 400,
            contentType: "application/json",
            body: JSON.stringify({ error: { code: 400, message: "INVALID_OOB_CODE" } }),
          });
        });

        // Verify /robots.txt HTTP 200
        const robotsResp = await page.request.get(`${baseUrl}/robots.txt`);
        const robotsBody = await robotsResp.text();

        // Check #11: /acctmgmt (unsupported), /acctmgmt?mode=resetPassword (missing oobCode -> invalid), aliases, SEO, robots.txt, mobile viewport
        await page.goto(`${baseUrl}/acctmgmt`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("#lc_acctmgmt_unsupported");
        await page.waitForFunction(
          () => document.querySelector('meta[name="robots"]')?.getAttribute("content") === "noindex, nofollow"
        );
        const noQuerySnap = await page.evaluate(() => ({
          h1Text: document.querySelector("h1")?.textContent || "",
          robots: document.querySelector('meta[name="robots"]')?.getAttribute("content") || "",
          overflow: document.documentElement.scrollWidth > window.innerWidth,
        }));

        await page.goto(`${baseUrl}/acctmgmt?mode=resetPassword`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("#lc_acctmgmt_invalid");
        const missingCodeH1 = await page.textContent("h1");

        await page.goto(`${baseUrl}/acctmgmt?mode=signIn&oobCode=FAKE`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("#lc_acctmgmt_unsupported");
        const unsupportedH1 = await page.textContent("h1");

        await page.goto(`${baseUrl}/verify-handler`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("#lc_acctmgmt_unsupported");
        const alias1H1 = await page.textContent("h1");

        await page.goto(`${baseUrl}/email-action`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("#lc_acctmgmt_unsupported");
        const alias2H1 = await page.textContent("h1");

        check(
          robotsResp.status() === 200 &&
            robotsBody.includes("Disallow: /acctmgmt") &&
            noQuerySnap.robots === "noindex, nofollow" &&
            !noQuerySnap.overflow &&
            noQuerySnap.h1Text.toLowerCase().includes("unsupported") &&
            (missingCodeH1 || "").toLowerCase().includes("missing") &&
            (unsupportedH1 || "").toLowerCase().includes("unsupported") &&
            (alias1H1 || "").toLowerCase().includes("unsupported") &&
            (alias2H1 || "").toLowerCase().includes("unsupported"),
          "11. Headless Chromium renders /acctmgmt, /verify-handler, /email-action, noindex metadata, HTTP 200 /robots.txt, with zero mobile overflow",
          JSON.stringify({
            robotsStatus: robotsResp.status(),
            noQuerySnap,
            missingCodeH1,
            unsupportedH1,
            alias1H1,
            alias2H1,
          })
        );

        // Check #12: Interactive mocked resetPassword & expired resetPassword in desktop & dark mode
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto(`${baseUrl}/acctmgmt?mode=resetPassword&oobCode=GOOD_RESET_OOB`, {
          waitUntil: "domcontentloaded",
        });
        await page.waitForSelector("#acctmgmt-new-password");

        const resetCheck = await page.evaluate(() => {
          document.documentElement.classList.add("dark");
          const btn = document.querySelector('button[type="submit"]');
          const rect = btn ? btn.getBoundingClientRect() : { height: 0 };
          return {
            h1: document.querySelector("h1")?.textContent || "",
            bodyText: document.body.innerText || "",
            btnHeight: rect.height,
            overflow: document.documentElement.scrollWidth > window.innerWidth,
          };
        });

        await page.fill("#acctmgmt-new-password", "StrongPass!2026");
        await page.fill("#acctmgmt-confirm-password", "StrongPass!2026");
        await page.click('button[type="submit"]');
        await page.waitForSelector("#lc_acctmgmt_success");
        const successH1 = await page.textContent("h1");

        await page.goto(`${baseUrl}/acctmgmt?mode=resetPassword&oobCode=EXPIRED_OOB`, {
          waitUntil: "domcontentloaded",
        });
        await page.waitForSelector("#acctmgmt-reset-request-email");
        const expiredH1 = await page.textContent("h1");

        check(
          resetCheck.h1.includes("Set New Password") &&
            resetCheck.bodyText.includes("me***r@gmail.com") &&
            !resetCheck.bodyText.includes("member.user@gmail.com") &&
            resetCheck.btnHeight >= 44 &&
            !resetCheck.overflow &&
            (successH1 || "").includes("Password Updated") &&
            (expiredH1 || "").includes("Expired") &&
            pageErrors.length === 0,
          "12. Headless Chromium completes interactive resetPassword, validates email masking, dark mode, >=44px controls, expired reset form, and zero pageErrors",
          JSON.stringify({
            h1: resetCheck.h1,
            hasMaskedEmail: resetCheck.bodyText.includes("me***r@gmail.com"),
            hasRawEmail: resetCheck.bodyText.includes("member.user@gmail.com"),
            btnHeight: resetCheck.btnHeight,
            overflow: resetCheck.overflow,
            successH1,
            expiredH1,
            pageErrors,
          })
        );
      } finally {
        await browser.close();
        server.close();
      }
    }
  } finally {
    for (const f of tmpFiles) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {}
    }
  }

  console.log(`\n/acctmgmt Handler Verification Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
