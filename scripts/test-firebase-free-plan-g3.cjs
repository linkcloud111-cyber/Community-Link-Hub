/**
 * LinkCloud — G3 Firebase Free-Plan (Spark) & No-Hardcoded-Config Suite
 * Verifies:
 *  - Zero hardcoded Firebase credentials/project IDs in firebase.ts and auth.ts
 *  - Clean Vite build with unset VITE_FIREBASE_* omits API keys/sender IDs/storageBucket
 *  - Strict build (REQUIRE_FIREBASE_ENV=1) fails loudly listing missing VITE_FIREBASE_* keys
 *  - Browser without local mock config on clean build renders "Configuration Required" alert
 *    and sends ZERO requests to googleapis.com / firebaseio.com
 *  - Zero unbounded getDocs / onSnapshot calls in firestore.ts, LocationContext, TaxonomyContext
 *  - getLocationGroupCount uses getCountFromServer (not full collection getDocs)
 *  - LocationContext removes redundant cities onSnapshot & uses 30-min district cache TTL
 *  - POST /api/profile/sync-display-name enforces auth, validation, status, maintenanceMode,
 *    profileEditingEnabled, calls Identity Toolkit accounts:update, updates users/{uid},
 *    and records audit_logs + auth_event_logs
 *  - provision-user.ts & provision-phone-user.ts pass displayName on signUp
 *  - docs/FIREBASE_FREE_PLAN.md exists with required sections & verification marker
 */
const fs = require("fs");
const http = require("http");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const esbuild = require("esbuild");
const { chromium } = require("playwright-core");

console.log("=== LINKCLOUD G3 FIREBASE FREE-PLAN & CONFIG SAFETY SUITE ===");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");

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

const CHROME_CANDIDATES = [
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);
const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

function startDirServer(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const p = (req.url || "/").split("?")[0];
      let fp = path.join(dir, p === "/" ? "index.html" : p);
      if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) fp = path.join(dir, "index.html");
      res.writeHead(200, { "Content-Type": MIME[path.extname(fp)] || "application/octet-stream" });
      fs.createReadStream(fp).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

async function run() {
  const tmpNoEnvOut = path.join(repoRoot, ".tmp-g3-dist-noenv");
  const tmpBundle = path.join(repoRoot, `.tmp-g3-sync-name-${Date.now()}.cjs`);
  const origFetch = globalThis.fetch;

  try {
    // 1. Source hygiene in firebase.ts & auth.ts
    const fbSrc = fs.readFileSync(path.join(appRoot, "src/lib/firebase.ts"), "utf8");
    const authSrc = fs.readFileSync(path.join(appRoot, "src/lib/auth.ts"), "utf8");
    check(
      !/AIzaSy|193107942566|linkcloud-5bb2f|firebasestorage\.app/.test(fbSrc),
      "firebase.ts contains zero hardcoded API keys, sender IDs, project IDs, or storageBucket"
    );
    check(
      !authSrc.includes("linkcloud-5bb2f") && authSrc.includes("getConfiguredFirebaseAuthDomain"),
      "auth.ts contains zero hardcoded linkcloud-5bb2f fallback and reads getConfiguredFirebaseAuthDomain"
    );

    // 2. Strict build guard (REQUIRE_FIREBASE_ENV=1 without VITE_FIREBASE_*) fails loudly
    const cleanEnv = { ...process.env };
    for (const k of Object.keys(cleanEnv)) {
      if (k.startsWith("VITE_FIREBASE_") || k === "ALLOW_MISSING_FIREBASE_ENV" || k === "CF_PAGES" || k === "CI") {
        delete cleanEnv[k];
      }
    }
    const viteBin = path.join(appRoot, "node_modules/.bin/vite");
    const strictRes = spawnSync(
      viteBin,
      ["build", "--config", path.join(appRoot, "vite.config.ts"), "--outDir", tmpNoEnvOut],
      { cwd: appRoot, env: { ...cleanEnv, REQUIRE_FIREBASE_ENV: "1" }, encoding: "utf8", timeout: 60000 }
    );
    const strictOut = `${strictRes.stdout || ""}\n${strictRes.stderr || ""}`;
    check(
      strictRes.status !== 0 &&
        strictOut.includes("VITE_FIREBASE_API_KEY") &&
        strictOut.includes("VITE_FIREBASE_AUTH_DOMAIN") &&
        strictOut.includes("VITE_FIREBASE_PROJECT_ID"),
      "Strict Vite build (REQUIRE_FIREBASE_ENV=1) fails loudly listing missing VITE_FIREBASE_* keys",
      strictOut.slice(-400)
    );

    // 3. Local sandbox build with unset VITE_FIREBASE_* emits zero Firebase keys
    fs.rmSync(tmpNoEnvOut, { recursive: true, force: true });
    execFileSync(
      viteBin,
      ["build", "--config", path.join(appRoot, "vite.config.ts"), "--outDir", tmpNoEnvOut, "--emptyOutDir"],
      { cwd: appRoot, env: cleanEnv, stdio: "pipe", timeout: 120000 }
    );
    const jsAssets = fs
      .readdirSync(path.join(tmpNoEnvOut, "assets"))
      .filter((f) => f.endsWith(".js"));
    const leakedAssets = [];
    for (const f of jsAssets) {
      const s = fs.readFileSync(path.join(tmpNoEnvOut, "assets", f), "utf8");
      if (/AIzaSy[A-Za-z0-9_-]{10,}|193107942566|firebasestorage\.app/.test(s)) {
        leakedAssets.push(f);
      }
      // linkcloud-5bb2f is only allowed in acctmgmt's TRUSTED_ACTION_ORIGINS allowlist
      if (s.includes("linkcloud-5bb2f") && !f.startsWith("acctmgmt-")) {
        leakedAssets.push(`${f} (linkcloud-5bb2f)`);
      }
    }
    check(
      leakedAssets.length === 0,
      `Clean build without VITE_FIREBASE_* leaks zero keys/project IDs across ${jsAssets.length} JS chunks`,
      leakedAssets.join(", ")
    );

    // 4. Playwright without local test config renders Configuration Required alert & makes 0 external requests
    if (executablePath) {
      const { server, port } = await startDirServer(tmpNoEnvOut);
      const browser = await chromium.launch({
        executablePath,
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
      });
      const externalReqs = [];
      let alertText = "";
      try {
        const ctx = await browser.newContext();
        await ctx.route("**/*", (route) => {
          const u = route.request().url();
          if (u.startsWith(`http://127.0.0.1:${port}`) || u.startsWith("data:")) return route.continue();
          externalReqs.push(u);
          return route.abort();
        });
        const page = await ctx.newPage();
        await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded", timeout: 15000 });
        await page.waitForSelector('[role="alert"]', { timeout: 8000 });
        alertText = await page.locator('[role="alert"]').innerText();
        await page.waitForTimeout(300);
        await ctx.close();
      } finally {
        await browser.close();
        server.close();
      }
      const fbReqs = externalReqs.filter((u) =>
        /(?:firestore|identitytoolkit|securetoken|firebase(?:installations|remoteconfig|storage)?)\.googleapis\.com|firebaseio\.com|firebaseapp\.com/i.test(u)
      );
      check(
        alertText.includes("Configuration Required") && alertText.includes("VITE_FIREBASE_API_KEY"),
        "Unconfigured bundle renders MissingFirebaseConfigScreen with missing variable names",
        alertText.slice(0, 160)
      );
      check(
        fbReqs.length === 0,
        "Unconfigured bundle sends ZERO network requests to Firebase / Google APIs",
        fbReqs.join(", ")
      );
    } else {
      check(false, "Chromium executable available for unconfigured-bundle runtime probe");
    }

    // 5. Bounded query & listener checks
    const unbounded = [];
    for (const rel of [
      "src/lib/firestore.ts",
      "src/contexts/LocationContext.tsx",
      "src/contexts/TaxonomyContext.tsx",
    ]) {
      const lines = fs.readFileSync(path.join(appRoot, rel), "utf8").split("\n");
      lines.forEach((l, i) => {
        if (!/\b(getDocs|onSnapshot|collectionGroup)\s*\(/.test(l)) return;
        const ctx = lines.slice(Math.max(0, i - 14), i + 5).join(" ");
        const ahead = lines.slice(i, i + 3).join(" ");
        if (/onSnapshot\s*\(\s*(doc\(|userDocRef|ref,|settingsRef|metaRef|docRef|dRef|settingsDoc)/.test(ahead)) return;
        if (!/\blimit\s*\(/.test(ctx)) unbounded.push(`${rel}:${i + 1}`);
      });
    }
    check(
      unbounded.length === 0,
      "Zero unbounded getDocs/onSnapshot/collectionGroup queries in firestore.ts, LocationContext, TaxonomyContext",
      unbounded.join(", ")
    );

    const firestoreSrc = fs.readFileSync(path.join(appRoot, "src/lib/firestore.ts"), "utf8");
    const locCountIdx = firestoreSrc.indexOf("export async function getGroupsCountForLocation");
    const locCountBody = firestoreSrc.slice(locCountIdx, locCountIdx + 1200);
    check(
      locCountIdx !== -1 && locCountBody.includes("getCountFromServer"),
      "getGroupsCountForLocation uses getCountFromServer aggregation instead of reading every group document"
    );

    const locCtxSrc = fs.readFileSync(path.join(appRoot, "src/contexts/LocationContext.tsx"), "utf8");
    check(
      locCtxSrc.includes("30 * 60 * 1000") &&
        locCtxSrc.includes("locations_meta") &&
        !/onSnapshot\s*\([^)]*collection\s*\(\s*db\s*,\s*["']cities["']/.test(locCtxSrc),
      "LocationContext uses 30-min district cache TTL and avoids redundant unbounded cities onSnapshot"
    );

    // 6. displayName sync on registration
    const provUser = fs.readFileSync(path.join(appRoot, "functions/api/auth/provision-user.ts"), "utf8");
    const provPhone = fs.readFileSync(path.join(appRoot, "functions/api/auth/provision-phone-user.ts"), "utf8");
    check(
      provUser.includes("displayName:") && provPhone.includes("displayName:"),
      "provision-user.ts and provision-phone-user.ts both supply displayName to Identity Toolkit signUp"
    );
    const dashSrc = fs.readFileSync(path.join(appRoot, "src/pages/dashboard.tsx"), "utf8");
    check(
      dashSrc.includes("/api/profile/sync-display-name"),
      "dashboard.tsx calls POST /api/profile/sync-display-name when member updates displayName"
    );

    // 7. Behavioral test of functions/api/profile/sync-display-name.ts
    const dbState = new Map();
    const writes = [];
    const idtkCalls = [];
    globalThis.__G3_MOCK__ = {
      async verifyFirebaseIdToken(token) {
        if (token === "a.b.good") return { uid: "u1", email: "member@gmail.com" };
        if (token === "a.b.wm") return { uid: "wm1", email: "wm@gmail.com" };
        throw new Error("bad token");
      },
      async getGoogleAccessToken() {
        return "mock-google-token";
      },
      async firestoreGetDoc(docPath) {
        return dbState.has(docPath) ? JSON.parse(JSON.stringify(dbState.get(docPath))) : null;
      },
      async firestoreSetDoc(docPath, data, _env, merge) {
        writes.push({ docPath, data, merge });
        const prev = merge && dbState.has(docPath) ? dbState.get(docPath) : {};
        dbState.set(docPath, { ...prev, ...data });
      },
    };
    await esbuild.build({
      entryPoints: [path.join(appRoot, "functions/api/profile/sync-display-name.ts")],
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node22",
      outfile: tmpBundle,
      plugins: [
        {
          name: "g3-mock",
          setup(build) {
            build.onResolve({ filter: /email-change\/_firebase-admin$/ }, () => ({
              path: "mock-admin",
              namespace: "g3",
            }));
            build.onResolve({ filter: /email-change\/_firestore$/ }, () => ({
              path: "mock-fs",
              namespace: "g3",
            }));
            build.onLoad({ filter: /.*/, namespace: "g3" }, (args) => {
              if (args.path === "mock-admin") {
                return { contents: "module.exports = globalThis.__G3_MOCK__;" };
              }
              return { contents: "module.exports = globalThis.__G3_MOCK__;" };
            });
          },
        },
      ],
    });
    const handler = require(tmpBundle);
    const fakeEnv = {
      FIREBASE_SERVICE_ACCOUNT_KEY: JSON.stringify({
        project_id: "linkcloud-test-mock",
        client_email: "svc@linkcloud-test-mock.iam.gserviceaccount.com",
        private_key: "-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----\n",
      }),
      WEBMASTER_UID: "wm1",
    };
    const mkReq = (token, body) =>
      new Request("https://community-link-hub.pages.dev/api/profile/sync-display-name", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });

    // Unauth -> 401
    let r = await handler.onRequestPost({ request: mkReq("", { displayName: "Aarav Sharma" }), env: fakeEnv });
    check(r.status === 401, "sync-display-name rejects missing token with 401");

    // Invalid name -> 400
    r = await handler.onRequestPost({ request: mkReq("a.b.good", { displayName: "A" }), env: fakeEnv });
    check(r.status === 400, "sync-display-name rejects invalid short name with 400");

    // Suspended -> 403
    dbState.set("users/u1", { displayName: "Old Name", status: "suspended", role: "user" });
    r = await handler.onRequestPost({ request: mkReq("a.b.good", { displayName: "Aarav Sharma" }), env: fakeEnv });
    check(r.status === 403, "sync-display-name rejects suspended user with 403");

    // Maintenance mode -> 503 for normal user
    dbState.set("users/u1", { displayName: "Old Name", status: "active", role: "user" });
    dbState.set("settings/site", { maintenanceMode: true, profileEditingEnabled: true });
    r = await handler.onRequestPost({ request: mkReq("a.b.good", { displayName: "Aarav Sharma" }), env: fakeEnv });
    check(r.status === 503, "sync-display-name rejects non-webmaster during maintenanceMode with 503");

    // profileEditingEnabled=false -> 403
    dbState.set("settings/site", { maintenanceMode: false, profileEditingEnabled: false });
    r = await handler.onRequestPost({ request: mkReq("a.b.good", { displayName: "Aarav Sharma" }), env: fakeEnv });
    check(r.status === 403, "sync-display-name rejects non-webmaster when profileEditingEnabled=false with 403");

    // Success -> calls Identity Toolkit accounts:update, updates users/u1, writes audit_logs + auth_event_logs
    dbState.set("settings/site", { maintenanceMode: false, profileEditingEnabled: true });
    globalThis.fetch = async (url, init) => {
      idtkCalls.push({ url: String(url), body: JSON.parse(String(init?.body || "{}")) });
      return new Response(JSON.stringify({ localId: "u1", displayName: "Aarav Sharma" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    writes.length = 0;
    r = await handler.onRequestPost({ request: mkReq("a.b.good", { displayName: "Aarav Sharma" }), env: fakeEnv });
    const okJson = await r.json();
    check(
      r.status === 200 &&
        okJson.authSynced === true &&
        okJson.displayName === "AARAV SHARMA" &&
        idtkCalls.length === 1 &&
        idtkCalls[0].url.includes("identitytoolkit.googleapis.com/v1/accounts:update") &&
        idtkCalls[0].body.displayName === "AARAV SHARMA" &&
        writes.some((w) => w.docPath === "users/u1" && w.data.displayName === "AARAV SHARMA") &&
        writes.some((w) => w.docPath.startsWith("audit_logs/") && w.data.action === "USER_DISPLAY_NAME_UPDATED") &&
        writes.some((w) => w.docPath.startsWith("auth_event_logs/") && w.data.event === "DISPLAY_NAME_UPDATED"),
      "sync-display-name updates Firebase Auth displayName, Firestore users/{uid}, audit_logs, and auth_event_logs",
      JSON.stringify({ status: r.status, okJson, idtkCalls, writes: writes.map((w) => ({ p: w.docPath, k: w.data.action || w.data.event || w.data.displayName })) })
    );

    // 8. docs/FIREBASE_FREE_PLAN.md exists with required verification marker
    const docPath = path.join(repoRoot, "docs/FIREBASE_FREE_PLAN.md");
    check(fs.existsSync(docPath), "docs/FIREBASE_FREE_PLAN.md exists");
    if (fs.existsSync(docPath)) {
      const doc = fs.readFileSync(docPath, "utf8");
      check(
        doc.includes("verify in the Firebase Console Usage tab") &&
          doc.includes("Spark") &&
          doc.includes("getCountFromServer") &&
          doc.includes("VITE_FIREBASE_API_KEY") &&
          doc.includes("sync-display-name"),
        "docs/FIREBASE_FREE_PLAN.md documents Spark limits marker, getCountFromServer, env vars, and displayName sync"
      );
    }
  } finally {
    globalThis.fetch = origFetch;
    delete globalThis.__G3_MOCK__;
    fs.rmSync(tmpNoEnvOut, { recursive: true, force: true });
    fs.rmSync(tmpBundle, { force: true });
  }

  console.log(`\nG3 SUMMARY: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("G3 suite crashed:", err);
  process.exit(1);
});
