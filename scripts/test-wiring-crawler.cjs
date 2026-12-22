/**
 * H5 Verification Suite: Function-by-Function Wiring Crawler,
 * Static Singleton/Handler Hygiene, and Mocked CF API Permission Checks.
 *
 * Mocked local network only. Zero live Firebase/Cloudflare/external calls.
 */
const fs = require("fs");
const http = require("http");
const path = require("path");
const esbuild = require("esbuild");
const { chromium } = require("playwright-core");

console.log("=== LINKCLOUD H5 WIRING CRAWLER & PERMISSION SUITE ===");

const REPO_ROOT = path.resolve(__dirname, "..");
const APP_ROOT = path.join(REPO_ROOT, "artifacts/linkcloud");
const DIST_DIR = path.join(APP_ROOT, "dist");
const EXEC_PATH = [
  "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
].find((p) => fs.existsSync(p));

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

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

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "ui") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (/\.(tsx|ts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

// ─── Part B: Static Singleton & Handler Hygiene ───────────────────────────────
function runStaticHygiene() {
  const allSrc = walkFiles(path.join(APP_ROOT, "src"));
  const hits = { authCtx: [], settingsCtx: [], toggleBtn: [], nextThemes: [], legacyToast: [] };
  for (const f of allSrc) {
    const rel = path.relative(path.join(APP_ROOT, "src"), f);
    const s = fs.readFileSync(f, "utf8");
    if (/export function AuthProvider/.test(s)) hits.authCtx.push(rel);
    if (/export function SiteSettingsProvider/.test(s)) hits.settingsCtx.push(rel);
    if (/data-theme-toggle/.test(s)) hits.toggleBtn.push(rel);
    if (/from\s+["']next-themes["']/.test(s)) hits.nextThemes.push(rel);
    if (/Theme is locked to DARK mode/i.test(s)) hits.legacyToast.push(rel);
  }
  check(
    hits.authCtx.length === 1 &&
      hits.settingsCtx.length === 1 &&
      hits.toggleBtn.length === 1 &&
      hits.nextThemes.length === 0 &&
      hits.legacyToast.length === 0,
    "H5-S1: Single AuthProvider, single SiteSettingsProvider, single ThemeToggleButton, zero next-themes, zero legacy dark-lock toast",
    JSON.stringify(hits)
  );

  const uiFiles = [
    ...walkFiles(path.join(APP_ROOT, "src/pages")),
    ...walkFiles(path.join(APP_ROOT, "src/components")),
  ].sort();

  const deadBtns = [];
  const badHandlers = [];
  for (const f of uiFiles) {
    const rel = path.relative(path.join(APP_ROOT, "src"), f);
    const src = fs.readFileSync(f, "utf8");
    const lines = src.split("\n");
    lines.forEach((ln, idx) => {
      if (/window\.(alert|confirm|prompt)\s*\(/.test(ln)) badHandlers.push(`ALERT ${rel}:${idx + 1}`);
      if (/on(Click|Submit|Change)\s*=\s*\{\s*\(\s*\)\s*=>\s*\{\s*\}\s*\}/.test(ln)) badHandlers.push(`EMPTY ${rel}:${idx + 1}`);
      if (/onClick\s*=\s*\{\s*\(\s*\)\s*=>\s*toast\./.test(ln)) badHandlers.push(`TOAST_ONLY ${rel}:${idx + 1}`);
      if (/href\s*=\s*["']#["']/.test(ln)) badHandlers.push(`HREF_HASH ${rel}:${idx + 1}`);
    });
    let i = 0;
    while (i < src.length) {
      const idx = src.indexOf("<", i);
      if (idx === -1) break;
      const m = /^<(button|Button)\b/.exec(src.slice(idx));
      if (m) {
        let j = idx + m[0].length;
        let depth = 0;
        let inStr = null;
        while (j < src.length) {
          const ch = src[j];
          if (inStr) {
            if (ch === "\\") j++;
            else if (ch === inStr) inStr = null;
          } else if (ch === '"' || ch === "'" || ch === "`") inStr = ch;
          else if (ch === "{") depth++;
          else if (ch === "}") depth--;
          else if (ch === ">" && depth === 0) break;
          j++;
        }
        const tag = src.slice(idx, j + 1);
        const before = src.slice(Math.max(0, idx - 160), idx);
        const wired =
          /\bon(Click|PointerDown|MouseDown)\s*=/.test(tag) ||
          /\btype\s*=\s*["'](submit|reset)["']/.test(tag) ||
          /\basChild\b/.test(tag) ||
          /\{\.\.\./.test(tag) ||
          before.includes("asChild") ||
          (before.includes("<Link") && !before.includes("</Link>")) ||
          /<a\b[^>]*>\s*$/.test(before);
        if (!wired) {
          const line = src.slice(0, idx).split("\n").length;
          deadBtns.push(`${rel}:${line}`);
        }
        i = j + 1;
      } else {
        i = idx + 1;
      }
    }
  }
  check(
    deadBtns.length === 0 && badHandlers.length === 0,
    `H5-S2: Zero dead buttons, empty handlers, inline toast-only handlers, href="#", or window.alert/confirm/prompt across ${uiFiles.length} UI files`,
    JSON.stringify({ deadBtns, badHandlers })
  );

  // Check admin-settings.tsx draft-protection wrapper
  const asSrc = fs.readFileSync(path.join(APP_ROOT, "src/pages/admin-settings.tsx"), "utf8");
  check(
    asSrc.includes("const [settings, setSettingsRaw] = useState") &&
      asSrc.includes("setHasUnsavedDraft(true);\n    setSettingsRaw(updater);") &&
      asSrc.includes("setSettingsRaw(normalizeSiteSettings(liveSettings));"),
    "H5-S3: admin-settings.tsx wraps setSettings with setHasUnsavedDraft(true) while using setSettingsRaw for background live syncs"
  );
}

// ─── Part C: Mocked CF API Auth/Permission/Schema Checks ──────────────────────
async function runApiPermissionChecks() {
  const tmpFiles = [];
  const state = {
    docs: {
      "settings/site": {
        siteName: "LinkCloud",
        heroTitle: "API Live Headline",
        themePolicy: { mode: "system", locked: false },
        supportEmail: "private-support@example.test",
        blockedSubmissionEmails: ["spam@example.test"],
        cloudinarySettings: { apiKey: "secret-api-key" },
        emailQuotaSettings: { dailyLimit: 100 },
      },
    },
    failRead: false,
    writes: [],
  };
  globalThis.__LC_H5_MOCK__ = state;

  const mockPlugin = {
    name: "lc-h5-mock",
    setup(build) {
      build.onResolve({ filter: /_firestore$/ }, () => ({ path: "mock-firestore", namespace: "lc-mock" }));
      build.onResolve({ filter: /_admin-common$/ }, () => ({ path: "mock-admin-common", namespace: "lc-mock" }));
      build.onLoad({ filter: /^mock-firestore$/, namespace: "lc-mock" }, () => ({
        contents: `
          export async function firestoreGetDoc(docPath) {
            const st = globalThis.__LC_H5_MOCK__;
            if (st.failRead) throw new Error("Simulated Firestore 503");
            return st.docs[docPath] ? JSON.parse(JSON.stringify(st.docs[docPath])) : null;
          }
          export async function firestoreSetDoc(docPath, data, _env, merge) {
            const st = globalThis.__LC_H5_MOCK__;
            st.writes.push({ docPath, data: JSON.parse(JSON.stringify(data)), merge: Boolean(merge) });
            st.docs[docPath] = merge ? { ...(st.docs[docPath] || {}), ...data } : { ...data };
          }
          export async function firestoreListCollection() { return []; }
          export async function firestoreRunQueryField() { return []; }
          export async function firestoreRunQueryFieldPaginated() { return { docs: [], nextPageToken: null }; }
          export async function firestoreAddDoc() { return "mock_id"; }
          export async function firestoreDeleteDoc() {}
        `,
        loader: "js",
      }));
      build.onLoad({ filter: /^mock-admin-common$/, namespace: "lc-mock" }, () => ({
        contents: `
          export async function requireWebmasterAuth(request) {
            const h = request.headers.get("Authorization") || "";
            if (!h.startsWith("Bearer ")) {
              return { valid: false, response: new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { "Content-Type": "application/json" } }) };
            }
            const tok = h.slice(7).trim();
            if (tok === "webmaster-tok") return { valid: true, uid: "wm_1", email: "wm@example.test" };
            return { valid: false, response: new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: { "Content-Type": "application/json" } }) };
          }
          export function handleAdminFirestoreError(err, msg) {
            return new Response(JSON.stringify({ error: msg, detail: err?.message }), { status: 500, headers: { "Content-Type": "application/json" } });
          }
        `,
        loader: "js",
      }));
    },
  };

  try {
    const pubOut = path.join(REPO_ROOT, `.tmp-h5-pub-${Date.now()}.cjs`);
    const admOut = path.join(REPO_ROOT, `.tmp-h5-adm-${Date.now()}.cjs`);
    tmpFiles.push(pubOut, admOut);
    await esbuild.build({
      entryPoints: [path.join(APP_ROOT, "functions/api/public/site-settings.ts")],
      outfile: pubOut,
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node20",
      plugins: [mockPlugin],
    });
    await esbuild.build({
      entryPoints: [path.join(APP_ROOT, "functions/api/admin/settings.ts")],
      outfile: admOut,
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node20",
      plugins: [mockPlugin],
    });
    const pubFn = require(pubOut);
    const admFn = require(admOut);
    const env = {};

    // GET /api/public/site-settings -> 200 strict allowlist
    const rPubOk = await pubFn.onRequestGet({ request: new Request("https://community-link-hub.pages.dev/api/public/site-settings"), env });
    const pubText = await rPubOk.text();
    const pubJson = JSON.parse(pubText);
    check(
      rPubOk.status === 200 &&
        pubJson.success === true &&
        pubJson.hasSettings === true &&
        pubJson.settings.heroTitle === "API Live Headline" &&
        pubJson.themePolicy?.mode === "system" &&
        pubJson.themePolicy?.locked === false &&
        !pubText.includes("private-support@example.test") &&
        !pubText.includes("blockedSubmissionEmails") &&
        !pubText.includes("secret-api-key") &&
        !pubText.includes("emailQuotaSettings"),
      "H5-A1: GET /api/public/site-settings returns 200 allowlisted settings + themePolicy with zero secrets/PII",
      pubText.slice(0, 240)
    );

    // GET /api/public/site-settings on error -> 500 + no-store + system unlocked
    state.failRead = true;
    const rPubErr = await pubFn.onRequestGet({ request: new Request("https://community-link-hub.pages.dev/api/public/site-settings"), env });
    const pubErrJson = await rPubErr.json();
    state.failRead = false;
    check(
      rPubErr.status === 500 &&
        rPubErr.headers.get("Cache-Control") === "no-store" &&
        pubErrJson.hasSettings === false &&
        pubErrJson.themePolicy?.mode === "system" &&
        pubErrJson.themePolicy?.locked === false,
      "H5-A2: GET /api/public/site-settings returns 500 + no-store + system/unlocked on Firestore failure",
      JSON.stringify({ status: rPubErr.status, cc: rPubErr.headers.get("Cache-Control"), pubErrJson })
    );

    // Admin settings GET/POST auth guards
    const rGet401 = await admFn.onRequestGet({ request: new Request("https://community-link-hub.pages.dev/api/admin/settings"), env });
    const rPost401 = await admFn.onRequestPost({
      request: new Request("https://community-link-hub.pages.dev/api/admin/settings", { method: "POST", body: JSON.stringify({ siteName: "X" }) }),
      env,
    });
    const rPost403 = await admFn.onRequestPost({
      request: new Request("https://community-link-hub.pages.dev/api/admin/settings", {
        method: "POST",
        headers: { Authorization: "Bearer member-tok", "Content-Type": "application/json" },
        body: JSON.stringify({ siteName: "X" }),
      }),
      env,
    });
    check(
      rGet401.status === 401 && rPost401.status === 401 && rPost403.status === 403 && state.writes.length === 0,
      "H5-A3: /api/admin/settings enforces 401 unauthenticated and 403 non-webmaster with 0 writes",
      `get=${rGet401.status} post401=${rPost401.status} post403=${rPost403.status} writes=${state.writes.length}`
    );

    // Admin settings POST invalid themePolicy -> 400
    const rPost400 = await admFn.onRequestPost({
      request: new Request("https://community-link-hub.pages.dev/api/admin/settings", {
        method: "POST",
        headers: { Authorization: "Bearer webmaster-tok", "Content-Type": "application/json" },
        body: JSON.stringify({ themePolicy: { mode: "ultraviolet", locked: false } }),
      }),
      env,
    });
    check(
      rPost400.status === 400 && state.writes.length === 0,
      "H5-A4: POST /api/admin/settings rejects invalid themePolicy mode with 400 and 0 writes",
      `status=${rPost400.status} writes=${state.writes.length}`
    );

    // Admin settings POST legacy websiteTheme -> canonical themePolicy + strips websiteTheme + audit log
    const rPostLegacy = await admFn.onRequestPost({
      request: new Request("https://community-link-hub.pages.dev/api/admin/settings", {
        method: "POST",
        headers: { Authorization: "Bearer webmaster-tok", "Content-Type": "application/json" },
        body: JSON.stringify({ websiteTheme: "dark" }),
      }),
      env,
    });
    const siteWrite = state.writes.find((w) => w.docPath === "settings/site");
    const auditWrite = state.writes.find((w) => w.docPath.startsWith("audit_logs/"));
    check(
      rPostLegacy.status === 200 &&
        siteWrite?.data?.themePolicy?.mode === "dark" &&
        siteWrite?.data?.themePolicy?.locked === true &&
        !("websiteTheme" in (siteWrite?.data || {})) &&
        Boolean(auditWrite),
      "H5-A5: POST /api/admin/settings migrates legacy websiteTheme:'dark' -> canonical themePolicy:{mode:'dark',locked:true}, strips websiteTheme, writes audit_logs",
      JSON.stringify({ status: rPostLegacy.status, siteData: siteWrite?.data, hasAudit: Boolean(auditWrite) })
    );
  } finally {
    delete globalThis.__LC_H5_MOCK__;
    for (const f of tmpFiles) if (fs.existsSync(f)) fs.unlinkSync(f);
  }
}

// ─── Part A: Mocked Playwright Interactive Crawler ────────────────────────────
async function runBrowserCrawler() {
  const baseHtml = fs.readFileSync(path.join(DIST_DIR, "index.html"), "utf8");
  const server = http.createServer((req, res) => {
    const u = (req.url || "/").split("?")[0];
    if (u === "/" || !path.extname(u)) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(baseHtml);
    }
    const fp = path.join(DIST_DIR, u);
    if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      res.writeHead(200, { "Content-Type": MIME_TYPES[path.extname(fp)] || "application/octet-stream" });
      return fs.createReadStream(fp).pipe(res);
    }
    res.writeHead(404);
    res.end("Not Found");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const browser = await chromium.launch({
    headless: true,
    ...(EXEC_PATH ? { executablePath: EXEC_PATH } : {}),
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  const apiPosts = [];
  const externalLeaks = [];
  const pageErrors = [];
  const rejections = [];

  async function attachContext(viewport) {
    const ctx = await browser.newContext({ viewport, colorScheme: "light" });
    await ctx.addInitScript(() => {
      window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
        apiKey: "mock-local-test-api-key-only-00000",
        authDomain: "linkcloud-test-mock.firebaseapp.com",
        projectId: "linkcloud-test-mock",
      };
      window.__lcRejections = [];
      window.addEventListener("unhandledrejection", (e) => {
        window.__lcRejections.push(String(e.reason?.message || e.reason || "rejection"));
      });
      localStorage.setItem(
        "lc_cached_taxonomy_v1",
        JSON.stringify({
          categories: [{ id: "cat_tech", name: "Technology", slug: "technology", enabled: true, status: "active", displayOrder: 1, groupCount: 2, icon: "code", color: "", themeColor: "" }],
          platforms: [
            { id: "plat_tg", name: "Telegram", slug: "telegram", enabled: true, status: "active", displayOrder: 1, order: 1, icon: "send", color: "", themeColor: "", badgeColor: "", iconUrl: "" },
            { id: "plat_wa", name: "WhatsApp", slug: "whatsapp", enabled: true, status: "active", displayOrder: 2, order: 2, icon: "message-circle", color: "", themeColor: "", badgeColor: "", iconUrl: "" },
          ],
          contentTypes: [],
          languages: [],
          savedAt: Date.now(),
        })
      );
      localStorage.setItem(
        "lc_cached_states_v1",
        JSON.stringify({
          states: [{ id: "st_ka", name: "Karnataka", slug: "karnataka", country: "India", enabled: true, status: "active", displayOrder: 1 }],
          savedAt: Date.now(),
        })
      );
    });

    await ctx.route("**/*", (route) => {
      const req = route.request();
      const u = req.url();
      if (u.includes("linkcloud-5bb2f")) externalLeaks.push(u);
      if (u.startsWith(`${baseUrl}/api/`)) {
        const rel = new URL(u).pathname;
        if (req.method() === "POST") {
          apiPosts.push({ path: rel, body: req.postData() || "" });
        }
        if (rel === "/api/public/site-settings") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              success: true,
              hasSettings: true,
              themePolicy: { mode: "system", locked: false },
              settings: {
                siteName: "LinkCloud",
                heroTitle: "LinkCloud Crawler Home",
                themePolicy: { mode: "system", locked: false },
                submissionMode: "public",
                userRegistrationEnabled: true,
                emailLoginEnabled: true,
                googleLoginEnabled: true,
                mobileOtpLoginEnabled: true,
                contactFormEnabled: true,
                complaintSystemEnabled: true,
                publicDirectoryEnabled: true,
                searchEnabled: true,
                faqSectionEnabled: true,
                footerEnabled: true,
                heroSectionEnabled: true,
                popularCategoriesEnabled: true,
                popularPlatformsEnabled: true,
                maintenanceMode: false,
              },
            }),
          });
        }
        if (rel === "/api/faqs") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              success: true,
              faqs: [
                { id: "f1", question: "How do I join a group?", answer: "Open the group card and tap Join Community.", enabled: true, status: "published", displayOrder: 1 },
                { id: "f2", question: "Is submitting free?", answer: "Yes, submitting public links is completely free.", enabled: true, status: "published", displayOrder: 2 },
              ],
            }),
          });
        }
        if (rel === "/api/help-articles") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ articles: [] }) });
        }
        if (rel === "/api/groups/submit" && req.method() === "GET") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ submissionMode: "public", turnstileEnabled: false }) });
        }
        if (rel === "/api/groups/submit" || rel === "/api/contacts/submit" || rel === "/api/complaints/submit") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, id: "mock_123", status: "pending" }) });
        }
        if (rel === "/api/auth/request-password-reset" || rel === "/api/auth/recover-username") {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, message: "If an account matches, instructions were sent." }) });
        }
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ pages: [], announcements: [], ok: true }) });
      }
      if (u.startsWith(baseUrl) || u.startsWith("data:") || u.startsWith("blob:")) return route.continue();
      return route.abort();
    });

    const page = await ctx.newPage();
    page.on("pageerror", (e) => pageErrors.push(`${page.url()}: ${e.message}`));
    return { ctx, page };
  }

  try {
    // Desktop 1280x800 crawl
    const { ctx, page } = await attachContext({ width: 1280, height: 800 });

    const smokeRoutes = [
      "/",
      "/groups",
      "/category/technology",
      "/platform/telegram",
      "/state/karnataka",
      "/groups/missing-group-h5",
      "/about",
      "/help",
      "/privacy",
      "/terms",
      "/dmca",
      "/disclaimer",
      "/contact",
      "/complaint",
      "/submit",
      "/login",
      "/register",
      "/webmaster/login",
      "/acctmgmt?mode=verifyEmail&oobCode=invalid",
      "/verify-email",
      "/this-route-does-not-exist-h5",
    ];

    const routeFailures = [];
    for (const r of smokeRoutes) {
      await page.goto(`${baseUrl}${r}`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("main", { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(180);
      const info = await page.evaluate(() => ({
        hasRootText: (document.getElementById("root")?.innerText || "").trim().length > 20,
        hasErrorBoundary: (document.body.innerText || "").includes("Something unexpected occurred"),
        rejects: (window.__lcRejections || []).splice(0),
      }));
      if (info.rejects.length) rejections.push(...info.rejects.map((x) => `${r}: ${x}`));
      if (!info.hasRootText || info.hasErrorBoundary) {
        routeFailures.push(`${r}: ${JSON.stringify(info)}`);
      }
    }
    check(
      routeFailures.length === 0,
      `H5-B1: All ${smokeRoutes.length} public/auth/CMS/404 routes render content without ErrorBoundary fallback`,
      routeFailures.join(" | ")
    );

    // Interactive 1: Home theme toggle + search form submission
    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-theme-toggle="true"]:visible', { timeout: 6000 });
    const toggle = page.locator('[data-theme-toggle="true"]:visible').first();
    const beforeDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    await toggle.click();
    await page.waitForTimeout(120);
    const afterDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    await toggle.click();
    await page.waitForTimeout(120);
    const backDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    check(
      !beforeDark && afterDark && !backDark,
      "H5-B2: Desktop ThemeToggleButton toggles light -> dark -> light cleanly",
      `${beforeDark} -> ${afterDark} -> ${backDark}`
    );

    const searchInput = page.locator('main form input[type="search"], main form input[type="text"]').first();
    if (await searchInput.count()) {
      await searchInput.fill("python");
      await searchInput.press("Enter");
      await page.waitForURL(/\/groups/, { timeout: 4000 }).catch(() => {});
    }
    check(
      page.url().includes("/groups"),
      "H5-B3: Home hero search form submits and navigates to /groups",
      page.url()
    );

    // Interactive 2: FAQ accordion expands/collapses answer on click (item 0 defaults open, item 1 opens on click)
    await page.goto(`${baseUrl}/faq`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('main button:has-text("Is submitting free?")', { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(200);
    const faq2Btn = page.locator("main button", { hasText: "Is submitting free?" }).first();
    let faqToggled = false;
    if (await faq2Btn.count()) {
      const before = await page.evaluate(() => (document.querySelector("main")?.innerText || "").includes("completely free"));
      await faq2Btn.click();
      await page.waitForTimeout(150);
      const after = await page.evaluate(() => (document.querySelector("main")?.innerText || "").includes("completely free"));
      faqToggled = !before && after;
    }
    check(faqToggled, "H5-B4: /faq accordion button toggles second FAQ answer visibility");

    // Interactive 3: /contact empty validation blocks POST
    await page.goto(`${baseUrl}/contact`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("main form", { timeout: 6000 });
    await page.waitForTimeout(200);
    const postsBeforeContact = apiPosts.length;
    await page.locator('main form button[type="submit"]').first().click();
    await page.waitForTimeout(150);
    const postsAfterEmpty = apiPosts.length;
    check(
      postsAfterEmpty === postsBeforeContact,
      "H5-B5: /contact empty submit triggers validation and sends 0 POST requests"
    );

    // Interactive 4: /complaint empty submit sends 0 POSTs; /submit blocks empty/unchecked submit (disabled or 0 POSTs)
    await page.goto(`${baseUrl}/complaint`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("main form", { timeout: 6000 });
    const pBeforeCmp = apiPosts.length;
    const cmpBtn = page.locator('main form button[type="submit"]').first();
    if (!(await cmpBtn.isDisabled())) {
      await cmpBtn.click();
      await page.waitForTimeout(150);
    }
    const pAfterCmp = apiPosts.length;

    await page.goto(`${baseUrl}/submit`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("main", { timeout: 6000 });
    await page.waitForTimeout(200);
    const pBeforeSub = apiPosts.length;
    const subBtn = page.locator('main form button[type="submit"]').first();
    let subState = "hidden-unconfigured";
    if ((await subBtn.count()) > 0) {
      const subDisabled = await subBtn.isDisabled();
      subState = `submitBtnDisabled=${subDisabled}`;
      if (!subDisabled) {
        await subBtn.click();
        await page.waitForTimeout(150);
      }
    } else {
      const mainText = await page.locator("main").innerText();
      if (/visitor quick-submit is temporarily unavailable|^sign in to submit$/im.test(mainText)) {
        throw new Error("/submit still displays legacy misleading unavailable copy");
      }
    }
    const pAfterSub = apiPosts.length;
    check(
      pAfterCmp === pBeforeCmp && pAfterSub === pBeforeSub,
      `H5-B6: /complaint and /submit block empty submits with 0 POST requests (${subState})`
    );

    // Interactive 5: /login view switches (Forgot Password portaled ModalShell)
    await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("main form", { timeout: 6000 });
    await page.waitForTimeout(200);
    const fpBtn = page.locator("main button", { hasText: /forgot password/i }).first();
    let fpOpened = false;
    let fpClosed = false;
    if (await fpBtn.count()) {
      await fpBtn.click();
      await page.waitForSelector('[role="dialog"][aria-modal="true"]', { timeout: 3000 }).catch(() => {});
      fpOpened = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"][aria-modal="true"]');
        if (!dlg) return false;
        const rect = dlg.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && /reset password|send reset|password reset/i.test(dlg.innerText || "");
      });
      if (fpOpened) {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(150);
        fpClosed = (await page.locator('[role="dialog"][aria-modal="true"]').count()) === 0;
      }
    }
    check(
      fpOpened && fpClosed,
      "H5-B7: /login Forgot Password button opens portaled reset-password dialog and Escape closes it",
      `opened=${fpOpened} closed=${fpClosed}`
    );

    // Interactive 6: Protected routes redirect when unauthenticated
    await page.goto(`${baseUrl}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(/\/login/, { timeout: 6000 }).catch(() => {});
    const dashRedirected = new URL(page.url()).pathname === "/login";

    await page.goto(`${baseUrl}/webmaster`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(/\/webmaster\/login/, { timeout: 6000 }).catch(() => {});
    const wmRedirected = new URL(page.url()).pathname === "/webmaster/login";
    check(
      dashRedirected && wmRedirected,
      "H5-B8: Unauthenticated /dashboard -> /login and /webmaster -> /webmaster/login redirects work",
      `dash=${dashRedirected} wm=${wmRedirected} url=${page.url()}`
    );

    await ctx.close();

    // Mobile 390x844: open mobile navigation menu + toggle theme + Escape close
    const mob = await attachContext({ width: 390, height: 844 });
    await mob.page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await mob.page.waitForSelector('[data-theme-toggle="true"]:visible', { timeout: 6000 });
    const mobToggle = mob.page.locator('[data-theme-toggle="true"]:visible').first();
    await mobToggle.click();
    await mob.page.waitForTimeout(120);
    const mobDark = await mob.page.evaluate(() => document.documentElement.classList.contains("dark"));
    const menuBtn = mob.page.locator('header button[aria-label*="menu" i], nav button[aria-label*="menu" i]').first();
    let menuOpened = false;
    let menuClosed = false;
    if (await menuBtn.count()) {
      const beforeAria = await menuBtn.getAttribute("aria-expanded");
      await menuBtn.click();
      await mob.page.waitForTimeout(180);
      const afterAria = await menuBtn.getAttribute("aria-expanded");
      const hasDialogOrDrawer = (await mob.page.locator('[role="dialog"], [data-mobile-menu="true"]').count()) > 0;
      menuOpened = afterAria === "true" || hasDialogOrDrawer || afterAria !== beforeAria;
      await mob.page.keyboard.press("Escape");
      await mob.page.waitForTimeout(180);
      const afterEscAria = await menuBtn.getAttribute("aria-expanded");
      menuClosed = afterEscAria !== "true" || (await mob.page.locator('[role="dialog"]').count()) === 0;
    }
    check(
      mobDark && menuOpened && menuClosed,
      "H5-B9: Mobile 390x844 ThemeToggleButton works and mobile nav drawer opens & closes cleanly",
      JSON.stringify({ mobDark, menuOpened, menuClosed })
    );
    await mob.ctx.close();

    check(
      pageErrors.length === 0 && rejections.length === 0 && externalLeaks.length === 0,
      "H5-B10: Zero uncaught pageerrors, unhandledrejections, or live linkcloud-5bb2f leaks across entire crawl",
      JSON.stringify({ pageErrors, rejections, externalLeaks })
    );
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
}

async function main() {
  runStaticHygiene();
  await runApiPermissionChecks();
  await runBrowserCrawler();
  console.log(`\nH5 Wiring Crawler Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
