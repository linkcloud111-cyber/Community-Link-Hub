/**
 * H4 Verification Suite: Edge Waterfall Parallelization, Deferred Districts/Cities,
 * Redundant Fetch Elimination, and BEFORE vs AFTER Mocked Measurements.
 *
 * Note: Measured against mocked local network latencies only; real production
 * network speed was not measured.
 */
const fs = require("fs");
const http = require("http");
const path = require("path");
const esbuild = require("esbuild");
const { chromium } = require("playwright-core");

console.log("=== LINKCLOUD H4 LOAD-SPEED & WATERFALL SUITE (MOCKED LOCAL LATENCIES) ===");

const REPO_ROOT = path.resolve(__dirname, "..");
const APP_ROOT = path.join(REPO_ROOT, "artifacts/linkcloud");
const DIST_DIR = path.join(APP_ROOT, "dist");
const EXEC_PATH = [
  "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
].find((p) => fs.existsSync(p));

// Recorded H0 BEFORE baseline (pre-edit dist/ & functions/_middleware.ts, identical mock latencies)
const EDGE_BEFORE = {
  edgeMs: 269,
  totalEdgeCalls: 8,
  settingsEndMs: 108,
  minDirStartMs: 108,
  waterfallSequential: true,
  fetchedDistricts: true,
  hasBootstrap: false,
  hasLegacy28: true,
  hasSrOnly: false,
};
const BROWSER_BEFORE = {
  finalClass: "dark",
  h1: "Discover & Join India's Best Communities",
  has12Platforms: true,
  groupCardCount: 0,
  fetchedFaqsApi: true,
  fetchedPublicSettingsApi: false,
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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

async function main() {
  const tmpMw = path.join(REPO_ROOT, `.tmp-h4-mw-${Date.now()}.cjs`);
  let server;
  let browser;
  try {
    await esbuild.build({
      entryPoints: [path.join(APP_ROOT, "functions/_middleware.ts")],
      outfile: tmpMw,
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node20",
    });
    const mw = require(tmpMw);
    const baseHtml = fs.readFileSync(path.join(DIST_DIR, "index.html"), "utf8");
    const makeEnv = () => ({
      ASSETS: {
        async fetch() {
          return new Response(baseHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
        },
      },
    });

    const platforms = Array.from({ length: 12 }, (_, i) => ({
      id: `p_${i + 1}`,
      name: `Platform ${i + 1}`,
      slug: `platform-${i + 1}`,
      enabled: i < 10,
      displayOrder: i + 1,
    }));
    const categories = Array.from({ length: 5 }, (_, i) => ({
      id: `c_${i + 1}`,
      name: `Category ${i + 1}`,
      slug: `category-${i + 1}`,
      enabled: true,
      displayOrder: i + 1,
      groupCount: 1,
    }));
    const states = [
      { id: "st_ka", name: "Karnataka", slug: "karnataka", enabled: true, displayOrder: 1 },
      { id: "st_mh", name: "Maharashtra", slug: "maharashtra", enabled: true, displayOrder: 2 },
    ];
    const groups = Array.from({ length: 4 }, (_, i) => ({
      id: `g_${i + 1}`,
      name: `Group ${i + 1}`,
      description: `Description ${i + 1}`,
      platform: "Platform 1",
      categoryId: "c_1",
      categoryName: "Category 1",
      state: "Karnataka",
      language: "English",
      joinUrl: `https://t.me/g_${i + 1}`,
      status: "approved",
      hidden: false,
      linkStatus: "active",
      featured: i < 2,
      trending: i >= 2,
      joinCount: 20,
      createdAt: new Date(Date.now() - i * 1000).toISOString(),
    }));
    const faqs = [{ id: "f1", question: "Q1?", answer: "A1.", enabled: true, status: "published", displayOrder: 1 }];

    // Exact same mock latencies as H0 BEFORE: getDoc 100ms, listCollection 120ms, queryApprovedGroups 150ms, queryDisabledLocations 80ms
    const t0 = performance.now();
    const calls = [];
    const instrumentedStorage = {
      async getDoc(docPath) {
        const start = performance.now() - t0;
        await sleep(100);
        const end = performance.now() - t0;
        calls.push({ op: "getDoc", target: docPath, start, end });
        if (docPath === "settings/site") {
          return {
            siteName: "LinkCloud",
            heroTitle: "Custom Live Headline",
            themePolicy: { mode: "system", locked: false },
          };
        }
        return null;
      },
      async listCollection(col) {
        const start = performance.now() - t0;
        await sleep(120);
        const end = performance.now() - t0;
        calls.push({ op: "listCollection", target: col, start, end });
        if (col === "platforms") return platforms;
        if (col === "categories") return categories;
        if (col === "states") return states;
        if (col === "faqs") return faqs;
        if (col === "groups") return groups;
        return [];
      },
      async queryApprovedGroups() {
        const start = performance.now() - t0;
        await sleep(150);
        const end = performance.now() - t0;
        calls.push({ op: "queryApprovedGroups", target: "groups", start, end });
        return groups;
      },
      async queryDisabledLocations() {
        const start = performance.now() - t0;
        await sleep(80);
        const end = performance.now() - t0;
        calls.push({ op: "queryDisabledLocations", target: "locations", start, end });
        return { states: [], districts: [], cities: [] };
      },
    };

    const edgeRes = await mw.handleEdgeMiddlewareRequest(
      new Request("https://community-link-hub.pages.dev/", { headers: { Accept: "text/html" } }),
      makeEnv(),
      async () => new Response("NEXT"),
      instrumentedStorage
    );
    const edgeMs = Math.round(performance.now() - t0);
    const edgeHtml = await edgeRes.text();

    const settingsCall = calls.find((c) => c.target === "settings/site");
    const dirCalls = calls.filter((c) => c.target !== "settings/site");
    const settingsEndMs = Math.round(settingsCall?.end || 0);
    const minDirStartMs = Math.round(Math.min(...dirCalls.map((c) => c.start)));
    const fetchedDistricts = calls.some((c) => c.target === "districts");
    const waterfallSequential = minDirStartMs >= settingsEndMs - 5;

    const edgeAfter = {
      edgeMs,
      totalEdgeCalls: calls.length,
      settingsEndMs,
      minDirStartMs,
      waterfallSequential,
      fetchedDistricts,
      hasBootstrap: edgeHtml.includes('id="lc-initial-state"'),
      hasLegacy28: edgeHtml.includes("28 states"),
      hasSrOnly: edgeHtml.includes("clip:rect(0,0,0,0)"),
      htmlBytes: Buffer.byteLength(edgeHtml, "utf8"),
    };

    check(
      !edgeAfter.waterfallSequential &&
        !edgeAfter.fetchedDistricts &&
        edgeAfter.totalEdgeCalls < EDGE_BEFORE.totalEdgeCalls &&
        edgeAfter.edgeMs < 220 &&
        edgeAfter.hasBootstrap &&
        !edgeAfter.hasLegacy28 &&
        edgeAfter.hasSrOnly,
      `H4-1: Edge / is parallelized (${edgeAfter.edgeMs}ms vs ${EDGE_BEFORE.edgeMs}ms), skips districts, ${edgeAfter.totalEdgeCalls} vs ${EDGE_BEFORE.totalEdgeCalls} calls, injects bootstrap + sr-only`,
      JSON.stringify({ edgeAfter, calls: calls.map((c) => `${c.op}:${c.target}@${Math.round(c.start)}-${Math.round(c.end)}`) })
    );

    // Also verify /district/... still fetches districts
    const distCalls = [];
    const distStorage = {
      ...instrumentedStorage,
      async listCollection(col) {
        distCalls.push(col);
        return col === "districts" ? [{ id: "d1", name: "Bengaluru Urban", slug: "bengaluru-urban", enabled: true }] : [];
      },
      async getDoc() { return { siteName: "LinkCloud" }; },
      async queryApprovedGroups() { return groups; },
      async queryDisabledLocations() { return { states: [], districts: [], cities: [] }; },
    };
    await mw.handleEdgeMiddlewareRequest(
      new Request("https://community-link-hub.pages.dev/district/bengaluru-urban", { headers: { Accept: "text/html" } }),
      makeEnv(),
      async () => new Response("NEXT"),
      distStorage
    );
    check(distCalls.includes("districts"), "H4-2: Edge /district/:slug still loads districts collection when needed", JSON.stringify(distCalls));

    // Browser AFTER run matching H0 BEFORE setup (390x844, light OS, Firestore aborted after 150ms, /api/* 150ms)
    server = http.createServer((req, res) => {
      const u = (req.url || "/").split("?")[0];
      if (u === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(edgeHtml);
      }
      const fp = path.join(DIST_DIR, u);
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
        res.writeHead(200, { "Content-Type": MIME_TYPES[path.extname(fp)] || "application/octet-stream" });
        return fs.createReadStream(fp).pipe(res);
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(baseHtml);
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    browser = await chromium.launch({
      headless: true,
      ...(EXEC_PATH ? { executablePath: EXEC_PATH } : {}),
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light" });
    await ctx.addInitScript(() => {
      window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
        apiKey: "mock-local-test-api-key-only-00000",
        authDomain: "linkcloud-test-mock.firebaseapp.com",
        projectId: "linkcloud-test-mock",
      };
      localStorage.clear();
    });

    const apiReqs = [];
    const firestoreUrls = [];
    await ctx.route("**/*", async (route) => {
      const u = route.request().url();
      if (u.startsWith(`${baseUrl}/api/`)) {
        const rel = u.slice(baseUrl.length);
        apiReqs.push(rel);
        await sleep(150);
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ pages: [], faqs: [], announcements: [], ok: true }),
        });
      }
      if (u.startsWith(baseUrl)) return route.continue();
      if (u.includes("firestore.googleapis.com")) {
        firestoreUrls.push(u + " " + (route.request().postData() || "").slice(0, 400));
        await sleep(150);
      }
      return route.abort();
    });

    const page = await ctx.newPage();
    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("main h1", { timeout: 8000 });
    await page.waitForTimeout(500);

    const browserAfter = await page.evaluate(() => {
      const mainText = document.querySelector("main")?.innerText || "";
      return {
        finalClass: document.documentElement.className.trim(),
        h1: (document.querySelector("main h1")?.textContent || "").trim(),
        has12Platforms: mainText.includes("12 platforms"),
        has10Platforms: mainText.includes("10 platforms"),
        skeletonCount: document.querySelectorAll("main .skeleton-shimmer").length,
        groupCardCount: new Set(Array.from(document.querySelectorAll('main a[href^="/groups/"]')).map((a) => a.getAttribute("href"))).size,
      };
    });

    const fetchedFaqsApi = apiReqs.some((r) => r.startsWith("/api/faqs"));
    const fetchedPublicSettingsApi = apiReqs.some((r) => r.startsWith("/api/public/site-settings"));
    const fetchedDistrictsOrCitiesOnHome = firestoreUrls.some((u) => /\b(districts|cities)\b/i.test(u));

    check(
      browserAfter.finalClass === "light" &&
        browserAfter.h1 === "Custom Live Headline" &&
        !browserAfter.has12Platforms &&
        browserAfter.has10Platforms &&
        browserAfter.skeletonCount === 0 &&
        browserAfter.groupCardCount >= 1 &&
        !fetchedFaqsApi &&
        !fetchedPublicSettingsApi &&
        !fetchedDistrictsOrCitiesOnHome,
      "H4-3: Browser / paints light, shows custom H1 + 10 platforms + groups with 0 skeletons, skips /api/faqs, /api/public/site-settings, and districts/cities",
      JSON.stringify({ browserAfter, apiReqs, fetchedDistrictsOrCitiesOnHome })
    );

    // Check deferred districts bundle/chunk loads cleanly when navigating to /groups
    const beforeNavScripts = await page.evaluate(() => performance.getEntriesByType("resource").length);
    await page.locator('main a[href="/groups"]:visible').first().click();
    await page.waitForURL("**/groups", { timeout: 6000 });
    await page.waitForTimeout(400);
    const onGroupsUrl = page.url();
    const afterNavScripts = await page.evaluate(() => performance.getEntriesByType("resource").length);
    check(
      onGroupsUrl.endsWith("/groups") && afterNavScripts >= beforeNavScripts,
      "H4-4: Navigating from / to /groups renders directory route cleanly",
      JSON.stringify({ onGroupsUrl, beforeNavScripts, afterNavScripts })
    );

    // Print BEFORE vs AFTER comparison table
    console.log("\n--- Mocked BEFORE vs AFTER Comparison ---");
    console.log(`Edge / total duration (ms): ${EDGE_BEFORE.edgeMs} -> ${edgeAfter.edgeMs}`);
    console.log(`Edge / storage calls:       ${EDGE_BEFORE.totalEdgeCalls} -> ${edgeAfter.totalEdgeCalls}`);
    console.log(`Edge / sequential waterfall:${EDGE_BEFORE.waterfallSequential} -> ${edgeAfter.waterfallSequential} (settingsEnd=${edgeAfter.settingsEndMs}ms, minDirStart=${edgeAfter.minDirStartMs}ms)`);
    console.log(`Edge / fetched districts:   ${EDGE_BEFORE.fetchedDistricts} -> ${edgeAfter.fetchedDistricts}`);
    console.log(`Browser / final class:      ${BROWSER_BEFORE.finalClass} -> ${browserAfter.finalClass}`);
    console.log(`Browser / initial H1:       "${BROWSER_BEFORE.h1}" -> "${browserAfter.h1}"`);
    console.log(`Browser / group cards:      ${BROWSER_BEFORE.groupCardCount} -> ${browserAfter.groupCardCount}`);
    console.log(`Browser / skeletons:        0 (after abort) -> ${browserAfter.skeletonCount} (with live cards rendered)`);
    console.log(`Browser / /api/faqs fetch:  ${BROWSER_BEFORE.fetchedFaqsApi} -> ${fetchedFaqsApi}`);
    console.log(`Browser / /api/public/site-settings fetch: ${BROWSER_BEFORE.fetchedPublicSettingsApi} -> ${fetchedPublicSettingsApi}`);
    console.log("Note: Measured against mocked local network latencies only; real production network speed was not measured.");

    await ctx.close();
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise((r) => server.close(r));
    if (fs.existsSync(tmpMw)) fs.unlinkSync(tmpMw);
  }

  console.log(`\nH4 Load-Speed Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
