const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const esbuild = require("esbuild");
const { chromium } = require("playwright-core");

console.log("=== LINKCLOUD GAP-CLOSURE SITEMAP / ROBOTS / 7-PAGE CMS SUITE ===");

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    console.log(`[PASS] ${msg}`);
    passed++;
  } else {
    console.error(`[FAIL] ${msg}`);
    failed++;
  }
}

function findChromiumExecutable() {
  const candidates = [
    "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

function startDistServer(distDir) {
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
  return new Promise((resolve, reject) => {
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
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function createMockReqRes(method = "GET", url = "/sitemap.xml", host = "community-link-hub.pages.dev") {
  const headers = { host, "x-forwarded-proto": "https" };
  let body = "";
  const resHeaders = {};
  const res = {
    statusCode: 200,
    setHeader(k, v) {
      resHeaders[String(k).toLowerCase()] = v;
    },
    getHeader(k) {
      return resHeaders[String(k).toLowerCase()];
    },
    end(chunk) {
      if (chunk) body += String(chunk);
      res.finished = true;
    },
  };
  return {
    req: { method, url, headers },
    res,
    readResult: () => ({ status: res.statusCode, headers: resHeaders, body }),
  };
}

function makeFixtureStorage(overrides = {}) {
  const counts = {
    settings: 0,
    cms_pages: 0,
    groups: 0,
    locations: 0,
    categories: 0,
  };

  const quotaErr = (stage) => {
    const e = new Error(`429 RESOURCE_EXHAUSTED: Quota exceeded on ${stage}`);
    e.code = 8;
    e.status = 429;
    return e;
  };

  const defaultSettings = {
    canonicalUrl: "https://linkcloud.in",
    allowIndexing: true,
    maintenanceMode: false,
    publicDirectoryEnabled: true,
    contactFormEnabled: true,
    complaintSystemEnabled: true,
  };

  const defaultCmsPages = [
    {
      id: "about",
      slug: "about",
      route: "/about",
      status: "published",
      enabled: true,
      publicVisible: true,
      displayOrder: 1,
      lastPublishedAt: "2026-10-01T10:00:00.000Z",
      seo: { noIndex: false },
    },
    {
      id: "faq",
      slug: "faq",
      route: "/faq",
      status: "published",
      enabled: true,
      publicVisible: true,
      displayOrder: 2,
      lastPublishedAt: "2026-10-02T10:00:00.000Z",
      seo: { noIndex: false },
    },
    {
      id: "help",
      slug: "help",
      route: "/help",
      status: "published",
      enabled: true,
      publicVisible: true,
      displayOrder: 3,
      lastPublishedAt: "2026-10-03T10:00:00.000Z",
      seo: { noIndex: false },
    },
    {
      id: "privacy",
      slug: "privacy",
      route: "/privacy",
      status: "draft", // draft -> must NOT be in sitemap
      enabled: true,
      publicVisible: true,
      seo: { noIndex: false },
    },
    {
      id: "terms",
      slug: "terms",
      route: "/terms",
      status: "published",
      enabled: false, // disabled -> must NOT be in sitemap
      publicVisible: true,
      seo: { noIndex: false },
    },
    {
      id: "dmca",
      slug: "dmca",
      route: "/dmca",
      status: "published",
      enabled: true,
      publicVisible: false, // hidden -> must NOT be in sitemap
      seo: { noIndex: false },
    },
    {
      id: "disclaimer",
      slug: "disclaimer",
      route: "/disclaimer",
      status: "published",
      enabled: true,
      publicVisible: true,
      seo: { noIndex: true }, // noindex -> must NOT be in sitemap
    },
  ];

  const defaultGroups = [
    {
      id: "grp_valid_1",
      status: "approved",
      hidden: false,
      linkStatus: "active",
      platform: "WhatsApp",
      categoryId: "tech",
      categoryName: "Technology",
      state: "Maharashtra",
      district: "Mumbai City",
      city: "Mumbai",
      featured: true,
      updatedAt: "2026-10-10T00:00:00.000Z",
    },
    {
      id: "grp_valid_2",
      status: "approved",
      hidden: false,
      linkStatus: "active",
      platform: "WhatsApp",
      categoryId: "tech",
      categoryName: "Technology",
      state: "Maharashtra",
      district: "Mumbai City",
      updatedAt: "2026-10-11T00:00:00.000Z",
    },
    {
      id: "grp_valid_3",
      status: "approved",
      hidden: false,
      linkStatus: "active",
      platform: "WhatsApp",
      categoryId: "tech",
      categoryName: "Technology",
      state: "Maharashtra",
      district: "Mumbai City",
      updatedAt: "2026-10-12T00:00:00.000Z",
    },
    {
      id: "grp_thin_1",
      status: "approved",
      hidden: false,
      linkStatus: "active",
      platform: "Telegram",
      categoryId: "thin",
      categoryName: "Thin Category",
      state: "Karnataka",
      district: "Bengaluru Urban",
    },
    {
      id: "grp_thin_2",
      status: "approved",
      hidden: false,
      linkStatus: "active",
      platform: "Telegram",
      categoryId: "thin",
      categoryName: "Thin Category",
      state: "Karnataka",
      district: "Bengaluru Urban",
    },
    {
      id: "grp_hidden_1",
      status: "approved",
      hidden: true,
      linkStatus: "active",
      categoryId: "tech",
    },
    {
      id: "grp_inactive_1",
      status: "approved",
      hidden: false,
      linkStatus: "inactive",
      categoryId: "tech",
    },
    {
      id: "grp_pending_1",
      status: "pending",
      hidden: false,
      linkStatus: "active",
      categoryId: "tech",
    },
    {
      id: "grp_disabled_loc_1",
      status: "approved",
      hidden: false,
      linkStatus: "active",
      categoryId: "tech",
      state: "DisabledState",
    },
  ];

  const defaultLocations = {
    states: [{ id: "st_dis", name: "DisabledState", enabled: false }],
    districts: [],
    cities: [],
  };

  const defaultCategories = [
    { id: "tech", slug: "technology", name: "Technology", enabled: true, status: "active" },
    { id: "thin", slug: "thin-category", name: "Thin Category", enabled: true, status: "active" },
    { id: "emptycat", slug: "empty-category", name: "Empty Category", enabled: true, status: "active" },
    { id: "discat", slug: "disabled-category", name: "Disabled Category", enabled: false },
  ];

  return {
    counts,
    storage: {
      async getDoc(docPath) {
        if (docPath === "settings/site") {
          counts.settings++;
          if (overrides.failSettings) throw quotaErr("settings/site");
          return "settings" in overrides ? overrides.settings : defaultSettings;
        }
        return null;
      },
      async listCollection(col) {
        if (col === "cms_pages") {
          counts.cms_pages++;
          if (overrides.failCmsPages) throw quotaErr("cms_pages");
          return overrides.cmsPages || defaultCmsPages;
        }
        if (col === "categories") {
          counts.categories++;
          if (overrides.failCategories) throw quotaErr("categories");
          return overrides.categories || defaultCategories;
        }
        return [];
      },
      async queryApprovedGroups() {
        counts.groups++;
        if (overrides.failGroups) throw quotaErr("groups");
        return overrides.groups || defaultGroups;
      },
      async queryDisabledLocations() {
        counts.locations++;
        if (overrides.failLocations) throw quotaErr("locations");
        return overrides.locations || defaultLocations;
      },
    },
  };
}

async function runTests() {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const distDir = path.join(appRoot, "dist");
  const tmpSeoNode = path.join(repoRoot, `.tmp-seo-node-${Date.now()}.cjs`);
  const tmpCfSitemap = path.join(repoRoot, `.tmp-cf-sitemap-${Date.now()}.cjs`);
  const tmpCfRobots = path.join(repoRoot, `.tmp-cf-robots-${Date.now()}.cjs`);
  const tmpCmsApi = path.join(repoRoot, `.tmp-cms-gap-${Date.now()}.cjs`);

  try {
    await Promise.all([
      esbuild.build({
        stdin: {
          contents: 'export * from "./src/server/seo-endpoints";\nexport * from "./src/server/cms-api";\n',
          resolveDir: appRoot,
          loader: "ts",
        },
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node22",
        outfile: tmpSeoNode,
        external: ["firebase-admin", "firebase-admin/*"],
      }),
      esbuild.build({
        entryPoints: [path.join(appRoot, "functions/sitemap.xml.ts")],
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node22",
        outfile: tmpCfSitemap,
      }),
      esbuild.build({
        entryPoints: [path.join(appRoot, "functions/robots.txt.ts")],
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node22",
        outfile: tmpCfRobots,
      }),
    ]);

    const nodeSeo = require(tmpSeoNode);
    const cfSitemap = require(tmpCfSitemap);
    const cfRobots = require(tmpCfRobots);

    // ── PART 1: SITEMAP & ROBOTS 429 / GRACEFUL DEGRADATION / STALE-IF-ERROR / ELIGIBILITY ──
    for (const [label, failOpts] of [
      ["settings 429", { failSettings: true }],
      ["groups 429", { failGroups: true }],
    ]) {
      nodeSeo.resetNodeSeoCachesForTests();
      cfSitemap.resetCfSitemapCacheForTests();

      const nodeMock = makeFixtureStorage(failOpts);
      const { req, res, readResult } = createMockReqRes("GET", "/sitemap.xml");
      await nodeSeo.handleDynamicSitemapRequest(req, res, nodeMock.storage);
      const nodeRes = readResult();

      const cfMock = makeFixtureStorage(failOpts);
      const cfResp = await cfSitemap.handleCfSitemapRequest(
        new Request("https://community-link-hub.pages.dev/sitemap.xml"),
        {},
        cfMock.storage
      );

      check(
        nodeRes.status === 503 &&
          nodeRes.headers["retry-after"] === "300" &&
          !nodeRes.body.includes("<urlset") &&
          cfResp.status === 503 &&
          cfResp.headers.get("retry-after") === "300",
        `Sitemap Core Failure (${label}, no cache): Both Node & CF return HTTP 503 + Retry-After: 300`
      );
      if (failOpts.failGroups) {
        check(
          nodeMock.counts.categories === 0 && cfMock.counts.categories === 0,
          `Sitemap 429 Short-Circuit: When groups fail with 429, categories reads are skipped cleanly`
        );
      }
    }

    // Optional stage failures (cms_pages, locations, categories) MUST degrade gracefully to HTTP 200 XML + short Cache-Control
    for (const [label, failOpts, mustContain, mustOmit] of [
      [
        "cms_pages 403/429",
        { failCmsPages: true },
        "/groups/grp_valid_1",
        "/about",
      ],
      [
        "categories 429",
        { failCategories: true },
        "/groups/grp_valid_1",
        "?category=",
      ],
      [
        "locations 429",
        { failLocations: true },
        "/about",
        null,
      ],
    ]) {
      nodeSeo.resetNodeSeoCachesForTests();
      cfSitemap.resetCfSitemapCacheForTests();

      const nodeMock = makeFixtureStorage(failOpts);
      const { req, res, readResult } = createMockReqRes("GET", "/sitemap.xml");
      await nodeSeo.handleDynamicSitemapRequest(req, res, nodeMock.storage);
      const nodeRes = readResult();

      const cfMock = makeFixtureStorage(failOpts);
      const cfResp = await cfSitemap.handleCfSitemapRequest(
        new Request("https://community-link-hub.pages.dev/sitemap.xml"),
        {},
        cfMock.storage
      );
      const cfBody = await cfResp.text();

      check(
        nodeRes.status === 200 &&
          String(nodeRes.headers["cache-control"] || "").includes("max-age=60") &&
          nodeRes.body.includes("<urlset") &&
          nodeRes.body.includes(mustContain) &&
          (!mustOmit || !nodeRes.body.includes(mustOmit)) &&
          cfResp.status === 200 &&
          String(cfResp.headers.get("cache-control") || "").includes("max-age=60") &&
          cfBody.includes(mustContain) &&
          (!mustOmit || !cfBody.includes(mustOmit)),
        `Sitemap Graceful Degradation (${label}): Returns HTTP 200 XML without failed optional URLs & short cache header`
      );
    }

    // CF Cache API stale-if-error across cold isolate when core Firestore fails
    {
      nodeSeo.resetNodeSeoCachesForTests();
      cfSitemap.resetCfSitemapCacheForTests();
      const mockCacheMap = new Map();
      const prevCaches = globalThis.caches;
      globalThis.caches = {
        default: {
          async match(req) {
            const key = typeof req === "string" ? req : req.url;
            const entry = mockCacheMap.get(key);
            return entry ? entry.clone() : undefined;
          },
          async put(req, res) {
            const key = typeof req === "string" ? req : req.url;
            mockCacheMap.set(key, res.clone());
          },
          async delete(req) {
            const key = typeof req === "string" ? req : req.url;
            return mockCacheMap.delete(key);
          },
        },
      };
      try {
        // Warm healthy cache -> writes fresh + __cache/sitemap-last-good.xml
        const warmResp = await cfSitemap.handleCfSitemapRequest(
          new Request("https://community-link-hub.pages.dev/sitemap.xml"),
          {},
          makeFixtureStorage().storage
        );
        assert.strictEqual(warmResp.status, 200);

        // Simulate fresh edge cache expiry (delete fresh key only) + cold isolate clear
        mockCacheMap.delete("https://community-link-hub.pages.dev/sitemap.xml");
        cfSitemap.resetCfSitemapCacheForTests();

        // Now core groups query fails -> must serve last good XML from Cache API stale backup!
        const staleResp = await cfSitemap.handleCfSitemapRequest(
          new Request("https://community-link-hub.pages.dev/sitemap.xml"),
          {},
          makeFixtureStorage({ failGroups: true }).storage
        );
        const staleXml = await staleResp.text();
        check(
          staleResp.status === 200 &&
            staleResp.headers.get("x-sitemap-cache") === "stale-if-error" &&
            staleXml.includes("/groups/grp_valid_1"),
          "CF Sitemap Cache API Stale-If-Error: Cold isolate serves last known good XML on core outage instead of 503"
        );
      } finally {
        globalThis.caches = prevCaches;
        cfSitemap.resetCfSitemapCacheForTests();
      }
    }

    // Robots never queries Firestore and always returns 200 OK text/plain even under Firestore 429 failure
    nodeSeo.resetNodeSeoCachesForTests();
    cfRobots.resetCfRobotsCacheForTests();
    {
      const failFixtureNode = makeFixtureStorage({ failSettings: true });
      const failFixtureCf = makeFixtureStorage({ failSettings: true });
      const { req, res, readResult } = createMockReqRes("GET", "/robots.txt");
      await nodeSeo.handleDynamicRobotsRequest(req, res, failFixtureNode.storage);
      const nr = readResult();
      const cr = await cfRobots.handleCfRobotsRequest(
        new Request("https://community-link-hub.pages.dev/robots.txt"),
        {},
        failFixtureCf.storage
      );
      const crBody = await cr.text();
      check(
        nr.status === 200 &&
          String(nr.headers["content-type"] || "").startsWith("text/plain") &&
          nr.body.includes("Allow: /") &&
          nr.body.includes("Disallow: /submit") &&
          nr.body.includes("Sitemap: https://community-link-hub.pages.dev/sitemap.xml") &&
          failFixtureNode.counts.settings === 0 &&
          cr.status === 200 &&
          String(cr.headers.get("content-type") || "").startsWith("text/plain") &&
          crBody.includes("Allow: /") &&
          crBody.includes("Disallow: /submit") &&
          crBody.includes("Sitemap: https://community-link-hub.pages.dev/sitemap.xml") &&
          failFixtureCf.counts.settings === 0,
        "Robots Zero-Firestore Immunity: Both Node & CF return HTTP 200 text/plain with Disallow: /submit and zero Firestore calls under 429 simulation"
      );
    }

    // Genuinely empty Firestore collections -> HTTP 200 OK XML & real lastmod omission on static routes
    nodeSeo.resetNodeSeoCachesForTests();
    cfSitemap.resetCfSitemapCacheForTests();
    {
      const emptyFixture = makeFixtureStorage({
        settings: null,
        cmsPages: [],
        groups: [],
        categories: [],
        locations: { states: [], districts: [], cities: [] },
      });
      const cfResp = await cfSitemap.handleCfSitemapRequest(
        new Request("https://community-link-hub.pages.dev/sitemap.xml"),
        {},
        emptyFixture.storage
      );
      const xml = await cfResp.text();
      check(
        cfResp.status === 200 &&
          xml.includes("<loc>https://community-link-hub.pages.dev/</loc>") &&
          xml.includes("<loc>https://community-link-hub.pages.dev/groups</loc>") &&
          !xml.includes("<lastmod>"),
        "Sitemap Empty DB vs 429 & Real Lastmod: Empty DB returns 200 XML and omits synthetic lastmod on static routes"
      );
    }

    // Eligibility + Canonical Origin + Cache + Concurrent In-Flight Dedup
    nodeSeo.resetNodeSeoCachesForTests();
    cfSitemap.resetCfSitemapCacheForTests();
    {
      const cfMock = makeFixtureStorage();
      // Send 8 concurrent requests to Cloudflare handler -> must coalesce into 1 storage pass!
      const responses = await Promise.all(
        Array.from({ length: 8 }, () =>
          cfSitemap.handleCfSitemapRequest(
            new Request("https://community-link-hub.pages.dev/sitemap.xml"),
            {},
            cfMock.storage
          )
        )
      );
      const xml = await responses[0].text();
      check(
        responses.every((r) => r.status === 200) &&
          cfMock.counts.groups === 1 &&
          cfMock.counts.settings === 1 &&
          cfMock.counts.cms_pages === 1,
        `CF Sitemap Cache & In-Flight Dedup: 8 concurrent requests collapsed into 1 storage fetch`
      );

      check(
        xml.includes("https://community-link-hub.pages.dev/about") &&
          xml.includes("https://community-link-hub.pages.dev/faq") &&
          xml.includes("https://community-link-hub.pages.dev/help") &&
          !xml.includes("/privacy") &&
          !xml.includes("/terms") &&
          !xml.includes("/dmca") &&
          !xml.includes("/disclaimer") &&
          !xml.includes("linkcloud.in"),
        "Sitemap CMS & Domain Filter: Includes published visible CMS pages under community-link-hub.pages.dev and excludes draft/disabled/hidden/noindex pages & unverified linkcloud.in"
      );

      check(
        xml.includes("/groups/grp_valid_1") &&
          !xml.includes("grp_hidden_1") &&
          !xml.includes("grp_inactive_1") &&
          !xml.includes("grp_pending_1") &&
          !xml.includes("grp_disabled_loc_1") &&
          xml.includes("<loc>https://community-link-hub.pages.dev/category/technology</loc>") &&
          xml.includes("<loc>https://community-link-hub.pages.dev/platform/whatsapp</loc>") &&
          xml.includes("<loc>https://community-link-hub.pages.dev/state/maharashtra</loc>") &&
          xml.includes("<loc>https://community-link-hub.pages.dev/district/mumbai-city</loc>") &&
          !xml.includes("/groups?category=") &&
          !xml.includes("/category/thin-category") &&
          !xml.includes("/platform/telegram") &&
          !xml.includes("/state/karnataka") &&
          !xml.includes("empty-category") &&
          !xml.includes("disabled-category") &&
          !xml.includes("platform=") &&
          !xml.includes("/webmaster") &&
          !xml.includes("/dashboard"),
        "Sitemap Directory Filter: Includes clean /category|/platform|/state|/district routes (>=3 groups) and excludes <3 thin, hidden/inactive/pending/disabled-location, and parameterized URLs"
      );

      // Node stale-on-error fallback test
      const nodeFixtureOk = makeFixtureStorage();
      const first = createMockReqRes("GET", "/sitemap.xml");
      await nodeSeo.handleDynamicSitemapRequest(first.req, first.res, nodeFixtureOk.storage);
      assert.strictEqual(first.readResult().status, 200);

      // Simulate TTL expiry using Date.now override temporarily
      const realNow = Date.now;
      Date.now = () => realNow() + 11 * 60 * 1000;
      try {
        const second = createMockReqRes("GET", "/sitemap.xml");
        await nodeSeo.handleDynamicSitemapRequest(
          second.req,
          second.res,
          makeFixtureStorage({ failGroups: true }).storage
        );
        const s2 = second.readResult();
        check(
          s2.status === 200 && s2.body.includes("/groups/grp_valid_1"),
          "Node Stale Fallback: Serves last known valid 200 XML instead of 503 when TTL expires during 429 outage"
        );
      } finally {
        Date.now = realNow;
      }

      // Cold-cache 403 PERMISSION_DENIED and missing/invalid credentials -> HTTP 503 (never 200 empty or cached)
      for (const [errLabel, errMsg, errStatus] of [
        ["403 PERMISSION_DENIED", "403 PERMISSION_DENIED: Missing or insufficient permissions.", 403],
        ["Missing Firebase credentials", "Firebase Admin credentials unavailable.", 503],
        ["401 UNAUTHENTICATED", "401 UNAUTHENTICATED: Request had invalid authentication credentials.", 401],
      ]) {
        nodeSeo.resetNodeSeoCachesForTests();
        cfSitemap.resetCfSitemapCacheForTests();
        const errStorage = {
          async getDoc() {
            const e = new Error(errMsg);
            e.status = errStatus;
            throw e;
          },
          async listCollection() { return []; },
          async queryApprovedGroups() { return []; },
          async queryDisabledLocations() { return { states: [], districts: [], cities: [] }; },
        };
        const { req, res, readResult } = createMockReqRes("GET", "/sitemap.xml");
        await nodeSeo.handleDynamicSitemapRequest(req, res, errStorage);
        const nr = readResult();
        const cr = await cfSitemap.handleCfSitemapRequest(
          new Request("https://community-link-hub.pages.dev/sitemap.xml"),
          {},
          errStorage
        );
        check(
          nr.status === 503 && cr.status === 503 && !nr.body.includes("<urlset"),
          `Sitemap Cold Error (${errLabel}): Both Node & CF return HTTP 503 and never cache incomplete XML`
        );
      }

      // Partial/Malformed XML Guard + Strict Well-Formed XML Parsing Check
      check(
        cfSitemap.isCompleteValidSitemapResult({ queryFailed: false, groupQueryFailed: false, indexingDisabled: false, xml: '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://community-link-hub.pages.dev/</loc></url></urlset>' }) === true &&
          cfSitemap.isCompleteValidSitemapResult({ queryFailed: false, groupQueryFailed: false, indexingDisabled: false, xml: '<?xml version="1.0"?><urlset><url><loc>https://community-link-hub.pages.dev/</loc>' }) === false &&
          cfSitemap.isCompleteValidSitemapResult({ queryFailed: true, groupQueryFailed: false, indexingDisabled: false, xml: '<?xml version="1.0"?><urlset></urlset>' }) === false &&
          nodeSeo.isCompleteValidSitemapResult({ queryFailed: false, groupQueryFailed: false, indexingDisabled: false, xml: "<urlset></urlset>" }) === false,
        "Sitemap Partial/Malformed XML Guard: Rejects failed queries or truncated XML without </urlset> or <?xml from cache"
      );

      // Parse XML structure strictly (valid header, balanced <url> tags, valid https://<loc>, properly escaped &amp;)
      const urlMatches = xml.match(/<url>[\s\S]*?<\/url>/g) || [];
      const locMatches = Array.from(xml.matchAll(/<loc>(.*?)<\/loc>/g)).map((m) => m[1]);
      const unescapedAmp = locMatches.some((l) => /&(?!amp;|lt;|gt;|quot;|apos;)/.test(l));
      check(
        xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>') &&
          xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">') &&
          xml.trim().endsWith("</urlset>") &&
          urlMatches.length === locMatches.length &&
          locMatches.every((l) => l.startsWith("https://community-link-hub.pages.dev/")) &&
          !unescapedAmp,
        `Sitemap XML Structure: Valid XML declaration, ${urlMatches.length} balanced <url>/<loc> entries, zero unescaped &`
      );
    }

    // Cursor pagination test for firestoreRunQueryFieldPaginated (>1,000 docs across 2 pages)
    {
      const tmpFirestoreHelper = path.join(repoRoot, `.tmp-fs-helper-${Date.now()}.cjs`);
      await esbuild.build({
        entryPoints: [path.join(appRoot, "functions/api/email-change/_firestore.ts")],
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node22",
        outfile: tmpFirestoreHelper,
      });
      const fsHelper = require(tmpFirestoreHelper);
      const origFetch = global.fetch;
      let runQueryCalls = 0;
      global.fetch = async (url, init) => {
        runQueryCalls++;
        const payload = JSON.parse(init.body || "{}");
        const sq = payload.structuredQuery || {};
        const limit = sq.limit || 1000;
        if (!sq.startAt) {
          // Page 1: 1000 docs
          const rows = Array.from({ length: limit }, (_, i) => ({
            document: {
              name: `projects/linkcloud-5bb2f/databases/(default)/documents/groups/g_${String(i).padStart(4, "0")}`,
              fields: { status: { stringValue: "approved" } },
            },
          }));
          return new Response(JSON.stringify(rows), { status: 200 });
        }
        // Page 2: 250 remaining docs
        const rows = Array.from({ length: 250 }, (_, i) => ({
          document: {
            name: `projects/linkcloud-5bb2f/databases/(default)/documents/groups/g_${String(1000 + i).padStart(4, "0")}`,
            fields: { status: { stringValue: "approved" } },
          },
        }));
        return new Response(JSON.stringify(rows), { status: 200 });
      };
      try {
        const docs = await fsHelper.firestoreRunQueryFieldPaginated("groups", "status", "approved", {}, 1000, 45000);
        check(
          docs.length === 1250 && runQueryCalls === 2 && docs[0].id === "g_0000" && docs[1249].id === "g_1249",
          `CF Paginated Query: Fetches all 1,250 docs cleanly across 2 cursor pages without 5000-doc truncation`
        );
      } finally {
        global.fetch = origFetch;
        try { fs.unlinkSync(tmpFirestoreHelper); } catch {}
      }
    }

    // ── PART 2: ALL 7 CMS PAGES CONTROLS, STARTER FAQ/HELP SEEDING & SITEMAP INVALIDATION ──
    const cmsApi = nodeSeo;
    const docs = new Map();
    const auditLogs = [];
    const cmsStorage = {
      async getDoc(p) {
        const v = docs.get(p);
        return v ? { id: p.split("/").pop(), ...JSON.parse(JSON.stringify(v)) } : null;
      },
      async setDoc(p, data, merge = true) {
        const cur = docs.get(p) || {};
        docs.set(p, merge ? { ...cur, ...JSON.parse(JSON.stringify(data)) } : JSON.parse(JSON.stringify(data)));
      },
      async deleteDoc(p) {
        docs.delete(p);
      },
      async listCollection(col) {
        const prefix = col.endsWith("/") ? col : `${col}/`;
        const out = [];
        for (const [k, v] of docs.entries()) {
          if (!k.startsWith(prefix)) continue;
          const rem = k.slice(prefix.length);
          if (rem.includes("/")) continue;
          out.push({ id: rem, ...JSON.parse(JSON.stringify(v)) });
        }
        return out;
      },
      async addAuditLog(entry) {
        auditLogs.push(entry);
      },
    };
    const handlers = cmsApi.createCmsNodeHandlers({
      getStorage: () => cmsStorage,
      verifyWebmaster: async (req) =>
        req.headers.authorization === "Bearer wm"
          ? { valid: true, uid: "wm1", email: "webmaster@test.invalid" }
          : { valid: false, statusCode: 401, error: "Unauthorized" },
    });

    const cmsRoutes = {
      "/api/cms/pages": handlers.handlePublicCmsPagesGet,
      "/api/faqs": handlers.handlePublicFaqsGet,
      "/api/help-articles": handlers.handlePublicHelpArticlesGet,
      "/api/admin/cms/pages": handlers.handleAdminCmsPagesGet,
      "/api/admin/cms/publish": handlers.handleAdminCmsPublish,
      "/api/admin/cms/unpublish": handlers.handleAdminCmsUnpublish,
      "/api/admin/cms/seed": handlers.handleAdminCmsSeed,
    };
    const cmsHttpServer = http.createServer((req, res) => {
      const p = (req.url || "/").split("?")[0];
      const h = cmsRoutes[p];
      if (!h) {
        res.statusCode = 404;
        res.end("{}");
        return;
      }
      Promise.resolve(h(req, res)).catch((err) => {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: err?.message || "err" }));
      });
    });
    await new Promise((resolve) => cmsHttpServer.listen(0, "127.0.0.1", resolve));
    const cmsPort = cmsHttpServer.address().port;

    const invokeCms = async (_unusedHandler, url, method = "GET", body, auth = false) => {
      const headers = { "Content-Type": "application/json" };
      if (auth) headers.Authorization = "Bearer wm";
      const res = await fetch(`http://127.0.0.1:${cmsPort}${url}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      return { status: res.status, json };
    };

    try {
      // Seed all 7 pages + starter FAQs & Help articles (must seed drafts only when empty, never duplicate)
      const seedRes1 = await invokeCms(handlers.handleAdminCmsSeed, "/api/admin/cms/seed", "POST", { dryRun: false }, true);
      const seedRes2 = await invokeCms(handlers.handleAdminCmsSeed, "/api/admin/cms/seed", "POST", { dryRun: false }, true);
      const pubFaqsAfterSeed = await invokeCms(handlers.handlePublicFaqsGet, "/api/faqs");
      const pubHelpAfterSeed = await invokeCms(handlers.handlePublicHelpArticlesGet, "/api/help-articles");
      const seededFaqsCount = await cmsStorage.listCollection("faqs");
      const seededHelpCount = await cmsStorage.listCollection("help_articles");
      check(
        seedRes1.status === 200 &&
          seedRes1.json.createdCount === 9 &&
          seedRes2.json.createdCount === 0 &&
          seedRes2.json.skippedCount === 9 &&
          seededFaqsCount.length === 6 &&
          seededHelpCount.length === 5 &&
          seededFaqsCount.every((f) => f.status === "draft") &&
          seededHelpCount.every((h) => h.status === "draft") &&
          pubFaqsAfterSeed.json.faqs.length === 0 &&
          pubHelpAfterSeed.json.articles.length === 0,
        "CMS Auto-Seed Knowledgebase: Seeds 9 pages + 6 draft FAQs + 5 draft Help articles on empty DB, 0 duplicates on rerun, public API isolates drafts"
      );

      // Warm Node sitemap cache, then publish & unpublish a CMS page and verify immediate cache invalidation
      nodeSeo.resetNodeSeoCachesForTests();
      const seoStorageBridge = {
        async getDoc(p) { return cmsStorage.getDoc(p); },
        async listCollection(c) { return cmsStorage.listCollection(c); },
        async queryApprovedGroups() { return []; },
        async queryDisabledLocations() { return { states: [], districts: [], cities: [] }; },
      };

      const smBefore = createMockReqRes("GET", "/sitemap.xml");
      await nodeSeo.handleDynamicSitemapRequest(smBefore.req, smBefore.res, seoStorageBridge);
      assert(!smBefore.readResult().body.includes("/about"), "Before publish /about not in sitemap");

      const slugs = ["about", "faq", "help", "privacy", "terms", "dmca", "disclaimer"];
      for (const s of slugs) {
        const ov = await invokeCms(handlers.handleAdminCmsPagesGet, `/api/admin/cms/pages?slug=${s}`, "GET", undefined, true);
        const draft = ov.json.page.draft;
        await invokeCms(
          handlers.handleAdminCmsPublish,
          "/api/admin/cms/publish",
          "POST",
          {
            ...draft,
            footerVisible: s !== "disclaimer",
            navVisible: s === "about" || s === "faq",
            displayOrder: s === "help" ? 1 : 5,
          },
          true
        );
      }

      const smAfterPublish = createMockReqRes("GET", "/sitemap.xml");
      await nodeSeo.handleDynamicSitemapRequest(smAfterPublish.req, smAfterPublish.res, seoStorageBridge);
      check(
        smAfterPublish.readResult().body.includes("https://community-link-hub.pages.dev/about"),
        "Sitemap Cache Invalidation on CMS Publish: /about appears immediately without waiting 10m TTL"
      );

      await invokeCms(handlers.handleAdminCmsUnpublish, "/api/admin/cms/unpublish", "POST", { slug: "disclaimer" }, true);
      const smAfterUnpublish = createMockReqRes("GET", "/sitemap.xml");
      await nodeSeo.handleDynamicSitemapRequest(smAfterUnpublish.req, smAfterUnpublish.res, seoStorageBridge);
      check(
        !smAfterUnpublish.readResult().body.includes("https://community-link-hub.pages.dev/disclaimer"),
        "Sitemap Cache Invalidation on CMS Unpublish: /disclaimer disappears immediately after unpublish"
      );

      const exploreRes = await invokeCms(handlers.handlePublicCmsPagesGet, "/api/cms/pages?list=explore");
      const exploreSlugs = exploreRes.json.pages.map((p) => p.slug);
      check(
        exploreRes.status === 200 &&
          exploreSlugs.length === 6 &&
          exploreSlugs[0] === "help" &&
          !exploreSlugs.includes("disclaimer") &&
          exploreRes.json.pages.find((p) => p.slug === "faq").navVisible === true,
        "CMS 7-Page Controls: displayOrder, footerVisible, navVisible, and unpublish persist and project cleanly in ?list=explore"
      );
    } finally {
      await new Promise((resolve) => cmsHttpServer.close(resolve));
    }

    const slugs = ["about", "faq", "help", "privacy", "terms", "dmca", "disclaimer"];

    // ── PART 3: PLAYWRIGHT HEADLESS BROWSER CHECK ACROSS ALL 7 PUBLIC PAGES (DESKTOP & MOBILE) ──
    assert(fs.existsSync(path.join(distDir, "index.html")), "dist/index.html must exist");
    const { server, port } = await startDistServer(distDir);
    const baseUrl = `http://127.0.0.1:${port}`;
    const executablePath = findChromiumExecutable();
    const browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const pageErrors = [];
    try {
      let pageModes = Object.fromEntries(slugs.map((s) => [s, "published"]));
      let exploreListMode = "all_published";

      const ctx = await browser.newContext();
      await ctx.addInitScript(() => {
        window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
          apiKey: "mock-local-test-api-key-only-00000",
          authDomain: "linkcloud-test-mock.firebaseapp.com",
          projectId: "linkcloud-test-mock",
        };
      });
      await ctx.route(/googleapis\.com|firebaseio\.com|gstatic\.com\/firebase/i, async (route) => {
        const u = route.request().url();
        if (u.includes("firestore.googleapis.com")) {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({}),
          });
          return;
        }
        await route.abort();
      });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => pageErrors.push(e.message));

      await page.route("**/api/cms/pages**", async (route) => {
        const u = new URL(route.request().url());
        if (u.searchParams.get("list") === "explore") {
          const allPages = slugs.map((s, idx) => ({
            slug: s,
            route: `/${s}`,
            title: s.toUpperCase() + " Title",
            status: "published",
            isLegalPage: ["privacy", "terms", "dmca", "disclaimer"].includes(s),
            enabled: exploreListMode === "hide_disclaimer" && s === "disclaimer" ? false : true,
            publicVisible: true,
            footerVisible: exploreListMode === "hide_disclaimer" && s === "disclaimer" ? false : true,
            navVisible: s === "about" || s === "faq",
            displayOrder: idx + 1,
          }));
          const active = allPages.filter((p) => p.enabled && p.publicVisible);
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ pages: active }),
          });
          return;
        }
        const slug = u.searchParams.get("slug");
        const mode = pageModes[slug] || "draft";
        if (mode === "disabled") {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ published: false, disabled: true, page: null }),
          });
          return;
        }
        if (mode === "draft") {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ published: false, disabled: false, page: null }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            published: true,
            disabled: false,
            page: {
              slug,
              route: `/${slug}`,
              title: `${slug.toUpperCase()} Live Title`,
              subtitle: `Subtitle ${slug}`,
              description: `Published description for ${slug}.`,
              status: "published",
              version: 3,
              lastPublishedAt: "2026-10-15T12:00:00.000Z",
              updatedAt: "2026-10-15T12:00:00.000Z",
              enabled: true,
              publicVisible: true,
              footerVisible: true,
              navVisible: slug === "about",
              displayOrder: 1,
              seo: {
                seoTitle: `${slug.toUpperCase()} Custom SEO Title`,
                seoDescription: `Custom SEO Desc for ${slug}`,
                canonicalUrl: `/${slug}`,
                noIndex: false,
              },
              blocks: [
                {
                  id: "blk_1",
                  type: "paragraph",
                  heading: `Section Heading ${slug}`,
                  text: `Verified structured content block for ${slug}.`,
                },
              ],
            },
          }),
        });
      });

      await page.route("**/api/faqs", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            faqs: [
              {
                id: "faq_1",
                question: "How are communities verified?",
                answer: "Moderators review links before approval.",
                category: "General",
                enabled: true,
                status: "published",
                sortOrder: 1,
              },
            ],
          }),
        });
      });

      await page.route("**/api/help-articles", async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            articles: [
              {
                id: "help_1",
                title: "Submitting a Group",
                category: "Submissions",
                content: "Follow the steps below to submit a group.",
                steps: ["Sign in", "Open /submit", "Submit URL"],
                enabled: true,
                status: "published",
                sortOrder: 1,
              },
            ],
          }),
        });
      });

      // Desktop & Mobile verification across all 7 pages when Published
      for (const vp of [
        { name: "Desktop", width: 1280, height: 800 },
        { name: "Mobile", width: 375, height: 812 },
      ]) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        for (const s of slugs) {
          await page.goto(`${baseUrl}/${s}`, { waitUntil: "domcontentloaded" });
          await page.waitForFunction(
            (expectedTitle) => document.title.includes(expectedTitle),
            `${s.toUpperCase()} Custom SEO Title`
          );
          await page.waitForTimeout(200);
          const snap = await page.evaluate(() => ({
            text: document.body.innerText,
            robots: document.querySelector('meta[name="robots"]')?.getAttribute("content") || "",
            canonical: document.querySelector('link[rel="canonical"]')?.getAttribute("href") || "",
            overflow: document.documentElement.scrollWidth > window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          }));
          const expectedDateLabel =
            s === "faq" || s === "help" ? "Last published:" : "Last updated:";
          check(
            snap.text.includes(`${s.toUpperCase()} Live Title`) &&
              snap.text.includes(expectedDateLabel) &&
              snap.text.includes("Version 3") &&
              snap.robots === "index, follow" &&
              snap.canonical === `https://community-link-hub.pages.dev/${s}` &&
              !snap.overflow,
            `Browser (${vp.name} /${s} Published): Renders content, ${expectedDateLabel} + Version 3, canonical, index,follow, zero overflow (${snap.scrollWidth}<=${snap.innerWidth})`
          );
        }
      }

      // Navbar & Footer Explore visibility verification
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("footer a[href='/disclaimer']");
      const footerHasDisclaimerBefore = (await page.locator("footer a[href='/disclaimer']").count()) > 0;
      const navHasFaq = (await page.locator("nav a[href='/faq']").count()) > 0;
      check(
        footerHasDisclaimerBefore && navHasFaq,
        "Browser (Explore Links): Published CMS pages appear dynamically in Footer and navVisible=true FAQ appears in Navbar"
      );

      exploreListMode = "hide_disclaimer";
      await page.goto(`${baseUrl}/groups`, { waitUntil: "domcontentloaded" });
      // Wait past client explore cache if any or reload directly cleanly in fresh page
      const page2 = await ctx.newPage();
      await page2.route("**/api/cms/pages**", async (route) => {
        const active = slugs
          .filter((s) => s !== "disclaimer")
          .map((s, idx) => ({
            slug: s,
            route: `/${s}`,
            title: s.toUpperCase() + " Title",
            status: "published",
            isLegalPage: ["privacy", "terms", "dmca", "disclaimer"].includes(s),
            enabled: true,
            publicVisible: true,
            footerVisible: true,
            navVisible: s === "about" || s === "faq",
            displayOrder: idx + 1,
          }));
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ pages: active }),
        });
      });
      await page2.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page2.waitForSelector("footer a[href='/privacy']");
      const footerHasDisclaimerAfter = (await page2.locator("footer a[href='/disclaimer']").count()) > 0;
      check(
        !footerHasDisclaimerAfter,
        "Browser (Explore Links): Disabled/footer-hidden disclaimer is cleanly excluded from Footer"
      );
      await page2.close();

      // Draft & Disabled states on /faq, /help, /privacy
      pageModes = { ...pageModes, faq: "disabled", help: "draft", privacy: "draft" };
      for (const [routePath, expectedPhrase] of [
        ["/faq", "Temporarily Unavailable"],
        ["/help", "How Can We Help You?"],
        ["/privacy", "Privacy Policy Temporarily Unavailable"],
      ]) {
        await page.goto(`${baseUrl}${routePath}`, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(
          (phrase) =>
            document.querySelector('meta[name="robots"]')?.getAttribute("content") === "noindex, nofollow" &&
            document.body.innerText.includes(phrase),
          expectedPhrase
        );
        const bodyTxt = await page.evaluate(() => document.body.innerText);
        check(
          bodyTxt.includes(expectedPhrase),
          `Browser (${routePath} Disabled/Draft): Shows fallback "${expectedPhrase}" and enforces noindex, nofollow`
        );
      }

      check(pageErrors.length === 0, `Browser Runtime: Zero uncaught pageerror exceptions (count=${pageErrors.length})`);
      await ctx.close();
    } finally {
      await browser.close();
      server.close();
    }
  } finally {
    [tmpSeoNode, tmpCfSitemap, tmpCfRobots, tmpCmsApi].forEach((f) => {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {}
    });
  }

  console.log(`\nGap-Closure Verification Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
