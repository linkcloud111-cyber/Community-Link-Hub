#!/usr/bin/env node
/**
 * P6 Offline Test Suite — Update Propagation & Cache Versioning
 *
 * Verifies:
 * 1. PUBLIC_SETTINGS_ALLOWLIST_KEYS includes "updatedAt" while still excluding secrets/PII.
 * 2. pickPublicSiteSettings normalizes updatedAt (ISO string, epoch ms, Firestore Timestamp) to ISO string.
 * 3. shouldAcceptIncomingSettings:
 *    - accepts incoming when cached lacks updatedAt
 *    - accepts newer or equal incoming updatedAt
 *    - rejects strictly older incoming updatedAt (prevents stale POP revert)
 *    - accepts incoming when incoming lacks updatedAt and cached lacks updatedAt
 * 4. SiteSettingsContext uses shouldAcceptIncomingSettings and normalizeSettingsVersion across
 *    bootstrap merge, /api/public/site-settings fetch, cross-tab storage sync, and localStorage persist.
 * 5. Real Cloudflare POST /api/admin/settings save path updates updatedAt and invokes invalidateCfSettingsCaches
 *    (non-fatal when cache.delete rejects).
 * 6. Cloudflare _middleware.ts versions dir:snapshot edge cache keys using settings.updatedAt WITHOUT
 *    introducing a sequential fetch waterfall (settings & directory reads start in parallel on cold cache),
 *    and refreshes a cached directory snapshot when settings.updatedAt advances on a subsequent request.
 * 7. docs/UPDATE_PROPAGATION.md documents every TTL constant from src/lib/cache-policy.ts,
 *    the editable-item propagation matrix, and Cloudflare per-POP Cache API scoping.
 * 8. Node GET /api/public/site-settings uses CACHE_CONTROL_HEADERS.PUBLIC_SETTINGS.
 */

const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");

let esbuild;
try {
  esbuild = require(path.join(appRoot, "node_modules/esbuild"));
} catch {
  esbuild = require("esbuild");
}

let passed = 0;
let failed = 0;

function check(cond, label, detail = "") {
  if (cond) {
    passed++;
    console.log(`  PASS: ${label}`);
  } else {
    failed++;
    console.error(`  FAIL: ${label}${detail ? ` :: ${detail}` : ""}`);
  }
}

async function bundleAndLoad(entryRelPath, plugins = []) {
  const result = await esbuild.build({
    entryPoints: [path.join(appRoot, entryRelPath)],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    logLevel: "silent",
    plugins,
  });
  const code = result.outputFiles[0].text;
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", code);
  const abs = path.join(appRoot, entryRelPath);
  fn(mod.exports, require, mod, abs, path.dirname(abs));
  return mod.exports;
}

function makeMockEdgeCache() {
  const store = new Map();
  const keysPut = [];
  const keysDeleted = [];
  let failDeletes = false;
  return {
    store,
    keysPut,
    keysDeleted,
    setFailDeletes(v) {
      failDeletes = v;
    },
    async match(req) {
      const url = typeof req === "string" ? req : req.url;
      const entry = store.get(url);
      if (!entry) return undefined;
      return new Response(entry.body, { status: entry.status, headers: entry.headers });
    },
    async put(req, res) {
      const url = typeof req === "string" ? req : req.url;
      keysPut.push(url);
      const body = await res.clone().text();
      store.set(url, { body, status: res.status, headers: Object.fromEntries(res.headers.entries()) });
    },
    async delete(req) {
      const url = typeof req === "string" ? req : req.url;
      keysDeleted.push(url);
      if (failDeletes) throw new Error("Simulated edge delete error");
      return store.delete(url);
    },
  };
}

async function main() {
  console.log("=== P6 Update Propagation & Cache Versioning Verification ===");

  const bootstrap = await bundleAndLoad("src/lib/public-bootstrap.ts");
  const cachePolicy = await bundleAndLoad("src/lib/cache-policy.ts");

  // 1. PUBLIC_SETTINGS_ALLOWLIST_KEYS includes updatedAt & excludes secrets/PII
  const keys = Array.from(bootstrap.PUBLIC_SETTINGS_ALLOWLIST_KEYS || []);
  check(keys.includes("updatedAt"), "1a. PUBLIC_SETTINGS_ALLOWLIST_KEYS includes 'updatedAt'");
  const forbidden = [
    "supportEmail",
    "officialContactEmail",
    "supportMobile",
    "blockedSubmissionEmails",
    "cloudinarySettings",
    "emailQuotaSettings",
    "updatedByEmail",
    "updatedByUid",
  ];
  check(
    forbidden.every((k) => !keys.includes(k)),
    "1b. PUBLIC_SETTINGS_ALLOWLIST_KEYS still excludes all private/PII/admin fields"
  );

  // 2. pickPublicSiteSettings normalizes updatedAt
  const iso = "2026-12-18T10:15:30.000Z";
  const pickedIso = bootstrap.pickPublicSiteSettings({
    siteName: "LinkCloud",
    updatedAt: iso,
    supportEmail: "secret@example.org",
    updatedByEmail: "admin@example.org",
  });
  const pickedTs = bootstrap.pickPublicSiteSettings({
    siteName: "LinkCloud",
    updatedAt: { toMillis: () => Date.parse(iso), seconds: Math.floor(Date.parse(iso) / 1000) },
  });
  const pickedPlainTs = bootstrap.pickPublicSiteSettings({
    siteName: "LinkCloud",
    updatedAt: { seconds: Math.floor(Date.parse(iso) / 1000), nanoseconds: 0 },
  });
  const pickedNone = bootstrap.pickPublicSiteSettings({ siteName: "LinkCloud" });
  check(
    pickedIso?.updatedAt === iso &&
      pickedIso?.supportEmail === undefined &&
      pickedIso?.updatedByEmail === undefined &&
      pickedTs?.updatedAt === iso &&
      pickedPlainTs?.updatedAt === iso &&
      pickedNone?.updatedAt === undefined,
    "2a. pickPublicSiteSettings normalizes ISO/Timestamp updatedAt and strips PII",
    JSON.stringify({
      iso: pickedIso?.updatedAt,
      ts: pickedTs?.updatedAt,
      plain: pickedPlainTs?.updatedAt,
      none: pickedNone?.updatedAt,
    })
  );

  // 3. shouldAcceptIncomingSettings
  const hasHelper =
    typeof bootstrap.shouldAcceptIncomingSettings === "function" &&
    typeof bootstrap.normalizeSettingsVersion === "function";
  check(hasHelper, "3a. Exports shouldAcceptIncomingSettings and normalizeSettingsVersion");
  if (hasHelper) {
    const t1 = "2026-12-18T10:00:00.000Z";
    const t2 = "2026-12-18T10:05:00.000Z";
    check(
      bootstrap.shouldAcceptIncomingSettings(null, { updatedAt: t1 }) === true &&
        bootstrap.shouldAcceptIncomingSettings({}, { updatedAt: t1 }) === true &&
        bootstrap.shouldAcceptIncomingSettings({ updatedAt: t1 }, { updatedAt: t2 }) === true &&
        bootstrap.shouldAcceptIncomingSettings({ updatedAt: t1 }, { updatedAt: t1 }) === true &&
        bootstrap.shouldAcceptIncomingSettings({ updatedAt: t2 }, { updatedAt: t1 }) === false &&
        bootstrap.shouldAcceptIncomingSettings({ updatedAt: t2 }, {}) === false &&
        bootstrap.shouldAcceptIncomingSettings({}, {}) === true,
      "3b. shouldAcceptIncomingSettings accepts newer/equal/unversioned-target and rejects older/downgraded"
    );
  }

  // 4. SiteSettingsContext integration
  const ctxSrc = fs.readFileSync(path.join(appRoot, "src/contexts/SiteSettingsContext.tsx"), "utf8");
  const acceptCalls = (ctxSrc.match(/shouldAcceptIncomingSettings\(/g) || []).length;
  check(
    ctxSrc.includes("shouldAcceptIncomingSettings") &&
      ctxSrc.includes("normalizeSettingsVersion") &&
      acceptCalls >= 3,
    "4a. SiteSettingsContext guards bootstrap, HTTP fetch, and storage sync with shouldAcceptIncomingSettings",
    `calls=${acceptCalls}`
  );

  // 5. Real CF POST /api/admin/settings updates updatedAt and invalidates caches (non-fatal)
  const mockEdge = makeMockEdgeCache();
  globalThis.caches = { default: mockEdge };
  const writes = [];
  const settingsStubPlugin = {
    name: "p6-settings-stubs",
    setup(build) {
      build.onResolve({ filter: /_admin-common$/ }, () => ({ path: "ac", namespace: "p6" }));
      build.onLoad({ filter: /.*/, namespace: "p6" }, (args) => {
        if (args.path === "ac") {
          return {
            contents: `
              exports.requireWebmasterAuth = async () => ({ valid: true, uid: "wm-1", email: "wm@example.org" });
              exports.handleAdminFirestoreError = (err, msg) => new Response(JSON.stringify({ error: msg }), { status: 500 });
            `,
            loader: "js",
          };
        }
        return {
          contents: `
            exports.firestoreGetDoc = async () => null;
            exports.firestoreSetDoc = async (docPath, data) => { globalThis.__p6Writes.push({ docPath, data }); };
          `,
          loader: "js",
        };
      });
      build.onResolve({ filter: /_firestore$/ }, () => ({ path: "fs", namespace: "p6" }));
    },
  };
  globalThis.__p6Writes = writes;
  const adminSettingsFn = await bundleAndLoad("functions/api/admin/settings.ts", [settingsStubPlugin]);
  mockEdge.setFailDeletes(false);
  const origin = "https://community-link-hub.pages.dev";
  const req1 = new Request(`${origin}/api/admin/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ siteName: "LinkCloud Live", heroTitle: "Updated Headline" }),
  });
  const res1 = await adminSettingsFn.onRequestPost({ request: req1, env: {} });
  const body1 = await res1.json();
  const settingsWrite = writes.find((w) => w.docPath === "settings/site");
  check(
    res1.status === 200 &&
      typeof body1.updatedAt === "string" &&
      settingsWrite?.data?.updatedAt === body1.updatedAt &&
      mockEdge.keysDeleted.some((u) => u.includes(encodeURIComponent(cachePolicy.EDGE_CACHE_KEYS.SETTINGS_SITE))) &&
      mockEdge.keysDeleted.some((u) => u.endsWith("/api/public/site-settings")),
    "5a. POST /api/admin/settings writes updatedAt and purges settings edge keys + /api/public/site-settings"
  );

  // Even if edge delete throws, save still returns 200
  mockEdge.setFailDeletes(true);
  const req2 = new Request(`${origin}/api/admin/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ siteName: "LinkCloud Live 2" }),
  });
  const res2 = await adminSettingsFn.onRequestPost({ request: req2, env: {} });
  check(res2.status === 200, "5b. POST /api/admin/settings remains HTTP 200 when edge cache delete throws");
  mockEdge.setFailDeletes(false);
  delete globalThis.__p6Writes;

  // 6. Middleware versioned dir:snapshot key + zero sequential waterfall + version-bump refresh
  const mwSrc = fs.readFileSync(path.join(appRoot, "functions/_middleware.ts"), "utf8");
  check(
    mwSrc.includes("dirSnapshotHomeVersioned") && mwSrc.includes("dirSnapshotVersioned"),
    "6a. functions/_middleware.ts uses dirSnapshotHomeVersioned / dirSnapshotVersioned"
  );

  const mwEdge = makeMockEdgeCache();
  globalThis.caches = { default: mwEdge };
  const timings = [];
  let t0 = Date.now();
  let currentSettings = { siteName: "LinkCloud", heroTitle: "V1 Title", updatedAt: "2026-12-18T12:00:00.000Z" };
  let currentCats = [{ id: "c1", name: "Tech", slug: "tech", enabled: true, status: "active" }];
  let dirFetchCount = 0;

  const mwPlugin = {
    name: "p6-mw-stubs",
    setup(build) {
      build.onResolve({ filter: /_firestore$/ }, () => ({ path: "mwfs", namespace: "p6mw" }));
      build.onLoad({ filter: /.*/, namespace: "p6mw" }, () => ({
        contents: `
          const h = () => globalThis.__p6MwState;
          const delay = (ms) => new Promise((r) => setTimeout(r, ms));
          exports.firestoreGetDoc = async (p) => {
            const st = h();
            const start = Date.now() - st.t0;
            await delay(40);
            const end = Date.now() - st.t0;
            st.timings.push({ kind: "get", p, start, end });
            if (p === "settings/site") return st.getSettings();
            return null;
          };
          exports.firestoreListCollection = async (col) => {
            const st = h();
            const start = Date.now() - st.t0;
            if (col === "categories") st.incDir();
            await delay(30);
            const end = Date.now() - st.t0;
            st.timings.push({ kind: "list", col, start, end });
            if (col === "categories") return st.getCats();
            if (col === "platforms") return [{ id: "p1", name: "WhatsApp", slug: "whatsapp", enabled: true }];
            if (col === "states") return [{ id: "s1", name: "Delhi", slug: "delhi", enabled: true }];
            return [];
          };
          exports.firestoreRunQueryField = async () => [];
        `,
        loader: "js",
      }));
    },
  };
  globalThis.__p6MwState = {
    get t0() { return t0; },
    timings,
    getSettings: () => currentSettings,
    getCats: () => currentCats,
    incDir: () => { dirFetchCount++; },
  };

  const mw = await bundleAndLoad("functions/_middleware.ts", [mwPlugin]);
  const cfCache = await bundleAndLoad("functions/_cache.ts");
  mw.resetEdgeMiddlewareCachesForTests();

  const shellHtml = `<!doctype html><html><head><title>LinkCloud</title><!--LC_BOOTSTRAP_SLOT--></head><body><div id="root"></div></body></html>`;
  const fakeEnv = {
    ASSETS: {
      fetch: async () => new Response(shellHtml, { status: 200, headers: { "Content-Type": "text/html" } }),
    },
  };
  const nextFn = async () => new Response(shellHtml, { status: 200, headers: { "Content-Type": "text/html" } });

  // Cold request #1
  t0 = Date.now();
  const mwRes1 = await mw.handleEdgeMiddlewareRequest(
    new Request(`${origin}/`, { headers: { Accept: "text/html" } }),
    fakeEnv,
    nextFn
  );
  const html1 = await mwRes1.text();
  const settingsTiming = timings.find((t) => t.p === "settings/site");
  const catTiming = timings.find((t) => t.col === "categories");
  check(
    mwRes1.status === 200 &&
      settingsTiming &&
      catTiming &&
      catTiming.start < settingsTiming.end &&
      dirFetchCount === 1,
    "6b. Cold middleware request fetches settings and directory snapshot in parallel (no sequential waterfall)",
    JSON.stringify({ settingsTiming, catTiming, dirFetchCount })
  );
  check(
    html1.includes("2026-12-18T12:00:00.000Z") && html1.includes("Tech"),
    "6c. Cold middleware HTML bootstrap embeds updatedAt and directory snapshot"
  );

  // Check versioned key was written to edge cache
  const hasVersionedV1 = mwEdge.keysPut.some((u) =>
    u.includes(encodeURIComponent("dir:snapshot:home:v4:2026-12-18T12:00:00.000Z"))
  );
  check(hasVersionedV1, "6d. Edge cache stores directory snapshot under versioned updatedAt key", mwEdge.keysPut.join(" | "));

  // Warm request #2 -> zero additional directory fetch
  const mwRes2 = await mw.handleEdgeMiddlewareRequest(
    new Request(`${origin}/`, { headers: { Accept: "text/html" } }),
    fakeEnv,
    nextFn
  );
  check(mwRes2.status === 200 && dirFetchCount === 1, "6e. Warm request hits cached versioned snapshot (no extra read)", `dirFetchCount=${dirFetchCount}`);

  // Simulate remote POP: settings/site cache expired (60s) while old dir:snapshot (300s) is still in cache,
  // and settings.updatedAt advanced to V2 with an updated category list!
  currentSettings = { siteName: "LinkCloud", heroTitle: "V2 Title", updatedAt: "2026-12-18T12:02:00.000Z" };
  currentCats = [{ id: "c1", name: "TechUpdated", slug: "tech", enabled: true, status: "active" }];
  // Expire only settings:site:v2 in both edge cache and middleware's bundled isolate cache
  await mwEdge.delete(cachePolicy.buildEdgeCacheInternalUrl(cachePolicy.EDGE_CACHE_KEYS.SETTINGS_SITE));
  // Clear middleware isolate cache so it pulls settings V2 from Firestore while old dir:snapshot V1 remains in edge cache
  mw.resetEdgeMiddlewareCachesForTests();
  // Also seed unversioned/V1 key in mwEdge (already there from request #1)
  const mwRes3 = await mw.handleEdgeMiddlewareRequest(
    new Request(`${origin}/`, { headers: { Accept: "text/html" } }),
    fakeEnv,
    nextFn
  );
  const html3 = await mwRes3.text();
  check(
    mwRes3.status === 200 &&
      dirFetchCount === 2 &&
      html3.includes("2026-12-18T12:02:00.000Z") &&
      html3.includes("TechUpdated"),
    "6f. Advancing settings.updatedAt refreshes cached directory snapshot without waiting for 300s TTL",
    JSON.stringify({ dirFetchCount, hasV2: html3.includes("12:02:00"), hasTechUpdated: html3.includes("TechUpdated") })
  );
  delete globalThis.__p6MwState;

  // 7. docs/UPDATE_PROPAGATION.md
  const propDocPath = path.join(repoRoot, "docs/UPDATE_PROPAGATION.md");
  const propExists = fs.existsSync(propDocPath);
  check(propExists, "7a. docs/UPDATE_PROPAGATION.md exists");
  if (propExists) {
    const doc = fs.readFileSync(propDocPath, "utf8");
    const ttlValues = Object.entries(cachePolicy.CACHE_TTL_SECONDS).map(([k, v]) => ({ k, v: String(v) }));
    const missingTtls = ttlValues.filter(({ k, v }) => !doc.includes(k) || !doc.includes(v));
    check(
      missingTtls.length === 0,
      "7b. docs/UPDATE_PROPAGATION.md documents every CACHE_TTL_SECONDS key and value",
      missingTtls.map((x) => `${x.k}=${x.v}`).join(", ")
    );
    check(
      doc.includes("caches.default") &&
        doc.toLowerCase().includes("pop") &&
        doc.includes("updatedAt") &&
        doc.includes("/api/public/site-settings") &&
        doc.includes("robots.txt") &&
        doc.includes("sitemap.xml"),
      "7c. docs/UPDATE_PROPAGATION.md covers per-POP scoping, updatedAt versioning, and all core resources"
    );
  }

  // 8. Node handler uses shared CACHE_CONTROL_HEADERS.PUBLIC_SETTINGS
  const nodeAdminSrc = fs.readFileSync(path.join(appRoot, "src/server/admin-api.ts"), "utf8");
  const pubIdx = nodeAdminSrc.indexOf("handlePublicSiteSettingsGetRequest");
  const pubSlice = pubIdx >= 0 ? nodeAdminSrc.slice(pubIdx, pubIdx + 2000) : "";
  check(
    pubSlice.includes("CACHE_CONTROL_HEADERS.PUBLIC_SETTINGS"),
    "8a. Node handlePublicSiteSettingsGetRequest uses CACHE_CONTROL_HEADERS.PUBLIC_SETTINGS"
  );

  void cfCache;
  console.log(`\nP6 Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
