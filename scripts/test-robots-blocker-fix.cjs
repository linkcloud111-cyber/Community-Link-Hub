const fs = require("fs");
const http = require("http");
const path = require("path");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD ROBOTS.TXT 503 ROOT-CAUSE FIX & INDEXING REGRESSION SUITE ===");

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

function createMockReqRes(method = "GET", url = "/robots.txt", host = "community-link-hub.pages.dev") {
  const headers = { host, "x-forwarded-proto": "https" };
  let body = "";
  const resHeaders = {};
  const res = {
    statusCode: 200,
    finished: false,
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

function startStaticDistServer(distDir) {
  const MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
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
      if (req.method === "HEAD") {
        res.end();
      } else {
        fs.createReadStream(filePath).pipe(res);
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

async function runTests() {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const tmpFiles = [];

  try {
    const nodeSeoOut = path.join(repoRoot, `.tmp-robots-node-${Date.now()}.cjs`);
    const cfRobotsOut = path.join(repoRoot, `.tmp-robots-cf-${Date.now()}.cjs`);
    const cfSitemapOut = path.join(repoRoot, `.tmp-sitemap-cf-${Date.now()}.cjs`);
    tmpFiles.push(nodeSeoOut, cfRobotsOut, cfSitemapOut);

    await Promise.all([
      esbuild.build({
        entryPoints: [path.join(appRoot, "src/server/seo-endpoints.ts")],
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node22",
        outfile: nodeSeoOut,
        external: ["firebase-admin/*"],
      }),
      esbuild.build({
        entryPoints: [path.join(appRoot, "functions/robots.txt.ts")],
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node22",
        outfile: cfRobotsOut,
      }),
      esbuild.build({
        entryPoints: [path.join(appRoot, "functions/sitemap.xml.ts")],
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node22",
        outfile: cfSitemapOut,
      }),
    ]);

    const nodeSeo = require(nodeSeoOut);
    const cfRobots = require(cfRobotsOut);
    const cfSitemap = require(cfSitemapOut);

    // 1, 2, 3, 7: Node & Cloudflare /robots.txt return 200, text/plain, valid directives, public routes allowed
    {
      const { req, res, readResult } = createMockReqRes("GET", "/robots.txt", "community-link-hub.pages.dev");
      await nodeSeo.handleDynamicRobotsRequest(req, res);
      const nr = readResult();

      const cfRes = await cfRobots.onRequestGet({
        request: new Request("https://community-link-hub.pages.dev/robots.txt"),
        env: {},
      });
      const cfBody = await cfRes.text();

      const cfHeadRes = await cfRobots.onRequestHead({
        request: new Request("https://community-link-hub.pages.dev/robots.txt", { method: "HEAD" }),
        env: {},
      });

      const validDirectives = (txt) =>
        txt.includes("User-agent: *") &&
        txt.includes("Allow: /") &&
        txt.includes("Disallow: /webmaster") &&
        txt.includes("Disallow: /admin") &&
        txt.includes("Disallow: /dashboard") &&
        txt.includes("Sitemap: https://community-link-hub.pages.dev/sitemap.xml") &&
        !txt.includes("Disallow: /\n") &&
        !txt.includes("Disallow: /groups") &&
        !txt.includes("linkcloud.in") &&
        !txt.includes("BEGIN PRIVATE KEY");

      check(
        nr.status === 200 && cfRes.status === 200 && cfHeadRes.status === 200,
        "1. /robots.txt returns HTTP 200 locally across Node GET, Cloudflare onRequestGet, and HEAD"
      );
      check(
        String(nr.headers["content-type"] || "").startsWith("text/plain") &&
          String(cfRes.headers.get("content-type") || "").startsWith("text/plain"),
        "2. /robots.txt returns Content-Type: text/plain"
      );
      check(
        validDirectives(nr.body) && validDirectives(cfBody),
        "3 & 7. Valid User-agent, Allow: /, private Disallows, verified canonical Sitemap directive, zero public-route disallow or secrets"
      );
    }

    // 4, 5, 6: Zero Firebase/Firestore calls, immune to missing credentials & Firestore 429/503 outage
    {
      let firestoreCalls = 0;
      const poisonStorage = {
        async getDoc() {
          firestoreCalls++;
          const err = new Error("429 RESOURCE_EXHAUSTED: Quota exceeded");
          err.status = 429;
          throw err;
        },
        async listCollection() {
          firestoreCalls++;
          const err = new Error("503 Service Unavailable");
          err.status = 503;
          throw err;
        },
      };

      const origFetch = globalThis.fetch;
      let networkFetchCalls = 0;
      globalThis.fetch = async () => {
        networkFetchCalls++;
        throw new Error("Network blocked in robots test");
      };

      try {
        const origKey = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
        const origCreds = process.env.GOOGLE_APPLICATION_CREDENTIALS;
        delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
        delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

        const { req, res, readResult } = createMockReqRes("GET", "/robots.txt");
        await nodeSeo.handleDynamicRobotsRequest(req, res, poisonStorage);
        const nr = readResult();

        const cfRes = await cfRobots.handleCfRobotsRequest(
          new Request("https://community-link-hub.pages.dev/robots.txt"),
          {},
          poisonStorage
        );
        const cfTxt = await cfRes.text();

        const cfSource = fs.readFileSync(path.join(appRoot, "functions/robots.txt.ts"), "utf8");
        const staticZeroFsImports = !cfSource.includes("_firestore") && !cfSource.includes("firebase");

        if (origKey !== undefined) process.env.FIREBASE_SERVICE_ACCOUNT_KEY = origKey;
        if (origCreds !== undefined) process.env.GOOGLE_APPLICATION_CREDENTIALS = origCreds;

        check(
          firestoreCalls === 0 && networkFetchCalls === 0 && staticZeroFsImports,
          "4. Firebase/Firestore/fetch are NEVER called or imported by /robots.txt"
        );
        check(
          nr.status === 200 && cfRes.status === 200 && cfTxt.includes("Allow: /"),
          "5 & 6. Missing Firebase credentials and simulated Firestore 429/503 outages never break /robots.txt (stays 200 OK)"
        );
      } finally {
        globalThis.fetch = origFetch;
      }
    }

    // 8. Sitemap tested independently (valid XML on good data, 503 on Firestore 429/outage while robots.txt stays 200)
    {
      nodeSeo.resetNodeSeoCachesForTests();
      cfSitemap.resetCfSitemapCacheForTests();

      const okStorage = {
        async getDoc() {
          return {
            canonicalUrl: "https://linkcloud.in",
            allowIndexing: true,
            publicDirectoryEnabled: true,
          };
        },
        async listCollection(col) {
          if (col === "cms_pages") {
            return [
              { id: "about", slug: "about", route: "/about", status: "published", enabled: true, publicVisible: true },
              { id: "privacy", slug: "privacy", route: "/privacy", status: "draft", enabled: true, publicVisible: true },
              { id: "hidden", slug: "hidden", route: "/hidden", status: "published", enabled: true, publicVisible: false },
            ];
          }
          if (col === "categories") {
            return [
              { id: "cat1", slug: "tech", name: "Tech", enabled: true },
              { id: "cat_empty", slug: "empty", name: "Empty", enabled: true },
            ];
          }
          return [];
        },
        async queryApprovedGroups() {
          return [
            { id: "grp_live_1", status: "approved", hidden: false, linkStatus: "active", categoryId: "cat1" },
            { id: "grp_pending", status: "pending", hidden: false, linkStatus: "active", categoryId: "cat1" },
          ];
        },
        async queryDisabledLocations() {
          return { states: [], districts: [], cities: [] };
        },
      };

      const smOk = await cfSitemap.handleCfSitemapRequest(
        new Request("https://community-link-hub.pages.dev/sitemap.xml"),
        {},
        okStorage
      );
      const smXml = await smOk.text();

      cfSitemap.resetCfSitemapCacheForTests();
      const smFail = await cfSitemap.handleCfSitemapRequest(
        new Request("https://community-link-hub.pages.dev/sitemap.xml"),
        {},
        {
          async getDoc() {
            throw new Error("429 RESOURCE_EXHAUSTED");
          },
          async listCollection() {
            throw new Error("429 RESOURCE_EXHAUSTED");
          },
        }
      );

      // Even after sitemap fails with 503, robots.txt succeeds independently with 200
      const robotsAfterSitemapFail = await cfRobots.onRequestGet({
        request: new Request("https://community-link-hub.pages.dev/robots.txt"),
        env: {},
      });

      check(
        smOk.status === 200 &&
          String(smOk.headers.get("content-type") || "").includes("application/xml") &&
          smXml.startsWith("<?xml version=\"1.0\" encoding=\"UTF-8\"?>") &&
          smXml.includes("<loc>https://community-link-hub.pages.dev/</loc>") &&
          smXml.includes("<loc>https://community-link-hub.pages.dev/about</loc>") &&
          smXml.includes("<loc>https://community-link-hub.pages.dev/groups/grp_live_1</loc>") &&
          !smXml.includes("/privacy") &&
          !smXml.includes("/hidden") &&
          !smXml.includes("grp_pending") &&
          !smXml.includes("cat_empty") &&
          !smXml.includes("linkcloud.in") &&
          smFail.status === 503 &&
          smFail.headers.get("retry-after") === "300" &&
          robotsAfterSitemapFail.status === 200,
        "8. /sitemap.xml independently produces canonical valid XML excluding draft/private/empty items, maps 429->503 cleanly, and never breaks /robots.txt"
      );
    }

    // 9 & 10: Verify _routes.json, Vite build output (artifacts/linkcloud/dist & dist), and real static HTTP serve
    {
      const appRoutes = JSON.parse(fs.readFileSync(path.join(appRoot, "public/_routes.json"), "utf8"));
      const rootRoutes = JSON.parse(fs.readFileSync(path.join(repoRoot, "public/_routes.json"), "utf8"));
      const appDistRoutesPath = path.join(appRoot, "dist/_routes.json");
      const rootDistRoutesPath = path.join(repoRoot, "dist/_routes.json");
      const appDistRobotsPath = path.join(appRoot, "dist/robots.txt");
      const rootDistRobotsPath = path.join(repoRoot, "dist/robots.txt");
      const srcRobots = fs.readFileSync(path.join(appRoot, "public/robots.txt"), "utf8");

      const routesValid =
        appRoutes.version === 1 &&
        Array.isArray(appRoutes.include) &&
        Array.isArray(appRoutes.exclude) &&
        appRoutes.include.includes("/*") &&
        appRoutes.exclude.includes("/assets/*") &&
        !appRoutes.exclude.includes("/api/*") &&
        !appRoutes.exclude.includes("/sitemap.xml") &&
        !appRoutes.exclude.includes("/robots.txt") &&
        JSON.stringify(appRoutes) === JSON.stringify(rootRoutes);

      const distPresent =
        fs.existsSync(appDistRoutesPath) &&
        fs.existsSync(rootDistRoutesPath) &&
        fs.existsSync(appDistRobotsPath) &&
        fs.existsSync(rootDistRobotsPath) &&
        fs.readFileSync(appDistRobotsPath, "utf8") === srcRobots &&
        fs.readFileSync(rootDistRobotsPath, "utf8") === srcRobots &&
        !fs.existsSync(path.join(rootDistRobotsPath, "../sitemap.xml"));

      let httpStaticOk = false;
      const { server, port } = await startStaticDistServer(path.join(repoRoot, "dist"));
      try {
        const res = await fetch(`http://127.0.0.1:${port}/robots.txt`);
        const text = await res.text();
        httpStaticOk =
          res.status === 200 &&
          String(res.headers.get("content-type") || "").startsWith("text/plain") &&
          text === srcRobots;
      } finally {
        await new Promise((r) => server.close(r));
      }

      check(
        routesValid,
        "9. Cloudflare _routes.json routes /api/*, /sitemap.xml, and /robots.txt to stateless Functions cleanly"
      );
      check(
        distPresent && httpStaticOk,
        "10. Build outputs (artifacts/linkcloud/dist & dist) contain identical robots.txt + _routes.json and serve HTTP 200 text/plain"
      );
    }

    // 11. Existing SEO/security guardrails intact
    {
      const viteCfg = fs.readFileSync(path.join(appRoot, "vite.config.ts"), "utf8");
      const adminSettingsHandler = fs.readFileSync(path.join(appRoot, "functions/api/admin/settings.ts"), "utf8");
      check(
        viteCfg.includes("handleDynamicRobotsRequest") &&
          viteCfg.includes("handleDynamicSitemapRequest") &&
          adminSettingsHandler.includes("requireWebmasterAuth"),
        "11. Dev middleware & Cloudflare admin/API security guards remain intact"
      );
    }
  } finally {
    for (const f of tmpFiles) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }

  console.log(`\nRobots Blocker Regression Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Fatal test error:", err);
  process.exit(1);
});
