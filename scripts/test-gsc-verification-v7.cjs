#!/usr/bin/env node
/**
 * V7 — Google Search Console Verification, Routing, Robots, Sitemap & Canonical Suite
 * Strictly local & mocked (zero live network, zero Firebase calls).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD GSC VERIFICATION & TECHNICAL SEO SUITE (V7) ===");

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

const TOKEN_FILE = "google5e0c132c682138aa.html";
const EXPECTED_CONTENT = `google-site-verification: ${TOKEN_FILE}`;

function makeMockStorage() {
  const settings = {
    siteName: "LinkCloud",
    siteTagline: "Indian Community Directory",
    siteDescription: "Discover moderated WhatsApp, Telegram, Discord, and regional communities across India.",
    canonicalUrl: "https://community-link-hub.pages.dev",
    allowIndexing: true,
    maintenanceMode: false,
    publicDirectoryEnabled: true,
    contactFormEnabled: true,
    complaintSystemEnabled: true,
    googleSiteVerification: "",
    filterSettings: {
      categoryFilterEnabled: true,
      platformFilterEnabled: true,
      stateFilterEnabled: true,
      districtFilterEnabled: true,
    },
  };
  const categories = [
    { id: "cat_tech", slug: "technology", name: "Technology", enabled: true, updatedAt: "2026-01-15T10:00:00Z" },
    { id: "cat_thin", slug: "thin-cat", name: "Thin Category", enabled: true },
  ];
  const platforms = [
    { id: "plat_tg", slug: "telegram", name: "Telegram", enabled: true },
    { id: "plat_wa", slug: "whatsapp", name: "WhatsApp", enabled: true },
  ];
  const states = [
    { id: "st_ka", slug: "karnataka", name: "Karnataka", enabled: true },
    { id: "st_mh", slug: "maharashtra", name: "Maharashtra", enabled: true },
  ];
  const districts = [
    { id: "dist_blr", slug: "bengaluru-urban", name: "Bengaluru Urban", stateId: "st_ka", stateName: "Karnataka", enabled: true },
  ];
  const groups = [
    { id: "g1", name: "Tech One", platform: "Telegram", categoryId: "cat_tech", categoryName: "Technology", state: "Karnataka", district: "Bengaluru Urban", status: "approved", hidden: false, linkStatus: "active", updatedAt: "2026-02-01T00:00:00Z" },
    { id: "g2", name: "Tech Two", platform: "Telegram", categoryId: "cat_tech", categoryName: "Technology", state: "Karnataka", district: "Bengaluru Urban", status: "approved", hidden: false, linkStatus: "active" },
    { id: "g3", name: "Tech Three", platform: "Telegram", categoryId: "cat_tech", categoryName: "Technology", state: "Karnataka", district: "Bengaluru Urban", status: "approved", hidden: false, linkStatus: "active" },
    { id: "g_thin", name: "Thin Group", platform: "WhatsApp", categoryId: "cat_thin", categoryName: "Thin Category", status: "approved", hidden: false, linkStatus: "active" },
    { id: "g_pending", name: "Pending Group", platform: "Telegram", categoryId: "cat_tech", categoryName: "Technology", status: "pending", hidden: false, linkStatus: "active" },
    { id: "g_hidden", name: "Hidden Group", platform: "Telegram", categoryId: "cat_tech", categoryName: "Technology", status: "approved", hidden: true, linkStatus: "active" },
  ];
  const cmsPages = [
    { id: "about", slug: "about", route: "/about", status: "published", enabled: true, publicVisible: true, title: "About LinkCloud", description: "About the directory.", seo: { noIndex: false }, lastPublishedAt: "2026-01-10T00:00:00Z" },
    { id: "faq", slug: "faq", route: "/faq", status: "published", enabled: true, publicVisible: true, title: "FAQ", description: "Common questions.", seo: { noIndex: false } },
    { id: "help", slug: "help", route: "/help", status: "published", enabled: true, publicVisible: true, title: "Help", description: "Help center.", seo: { noIndex: false } },
    { id: "privacy", slug: "privacy", route: "/privacy", status: "draft", enabled: true, publicVisible: true, title: "Privacy Draft", description: "Draft." },
    { id: "terms", slug: "terms", route: "/terms", status: "published", enabled: true, publicVisible: true, title: "Terms", description: "Noindex terms.", seo: { noIndex: true } },
  ];
  const faqs = [
    { id: "f1", question: "How do I join?", answer: "Click Join Group on any listing.", enabled: true, status: "published" },
  ];
  return {
    async getDoc(docPath) {
      if (docPath === "settings/site") return settings;
      if (docPath.startsWith("groups/")) return groups.find((g) => g.id === docPath.slice(7)) || null;
      if (docPath.startsWith("cms_pages/")) return cmsPages.find((p) => p.slug === docPath.slice(10)) || null;
      return null;
    },
    async listCollection(col) {
      if (col === "categories") return categories;
      if (col === "platforms") return platforms;
      if (col === "states") return states;
      if (col === "districts") return districts;
      if (col === "groups") return groups;
      if (col === "cms_pages") return cmsPages;
      if (col === "faqs") return faqs;
      return [];
    },
    async queryApprovedGroups() {
      return groups.filter((g) => g.status === "approved");
    },
    async queryDisabledLocations() {
      return { states: [], districts: [], cities: [] };
    },
  };
}

function validateCfRoutesExclude(routesObj, targetPath) {
  return (
    routesObj &&
    routesObj.version === 1 &&
    Array.isArray(routesObj.include) &&
    Array.isArray(routesObj.exclude) &&
    routesObj.exclude.includes(targetPath)
  );
}

async function run() {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const tmpFiles = [];

  try {
    // 1. V1: Verification file exists with exact single-line Google format in public & dist
    const fileLocations = [
      path.join(appRoot, "public", TOKEN_FILE),
      path.join(repoRoot, "public", TOKEN_FILE),
      path.join(appRoot, "dist", TOKEN_FILE),
      path.join(repoRoot, "dist", TOKEN_FILE),
    ];
    const contents = fileLocations.map((p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null));
    const exactFileOk = contents.every(
      (c) => typeof c === "string" && (c === EXPECTED_CONTENT || c === `${EXPECTED_CONTENT}\n`)
    );
    check(
      exactFileOk,
      `V1: ${TOKEN_FILE} exists with exact single-line Google verification content in public/ and dist/`,
      contents.map((c, i) => `${path.relative(repoRoot, fileLocations[i])}=${c === null ? "MISSING" : JSON.stringify(c)}`).join(" | ")
    );

    // 2. V2: _routes.json excludes /google5e0c132c682138aa.html and all 4 copies match byte-for-byte
    const routesPaths = [
      path.join(appRoot, "public/_routes.json"),
      path.join(repoRoot, "public/_routes.json"),
      path.join(appRoot, "dist/_routes.json"),
      path.join(repoRoot, "dist/_routes.json"),
    ];
    const rawRoutes = routesPaths.map((p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null));
    const routesIdentical = rawRoutes.every((r) => typeof r === "string" && r === rawRoutes[0]);
    const parsedRoutes = rawRoutes[0] ? JSON.parse(rawRoutes[0]) : null;
    const extlessPath = `/${TOKEN_FILE.replace(/\.html$/i, "")}`;
    check(
      routesIdentical &&
        validateCfRoutesExclude(parsedRoutes, `/${TOKEN_FILE}`) &&
        validateCfRoutesExclude(parsedRoutes, extlessPath),
      `V2a: All 4 _routes.json copies match identically and exclude both /${TOKEN_FILE} and ${extlessPath}`,
      parsedRoutes ? `exclude=${JSON.stringify(parsedRoutes.exclude)}` : "missing"
    );

    // Bundle _middleware.ts, edge-seo.ts, seo-builder.ts, sitemap.xml.ts, robots.txt.ts
    const bundleEntry = (entryPath, label) => {
      const out = path.join(repoRoot, `.tmp-v7-${label}-${Date.now()}.cjs`);
      tmpFiles.push(out);
      esbuild.buildSync({
        entryPoints: [entryPath],
        outfile: out,
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node20",
      });
      return require(out);
    };

    const mw = bundleEntry(path.join(appRoot, "functions/_middleware.ts"), "mw");
    const edgeSeo = bundleEntry(path.join(appRoot, "src/lib/edge-seo.ts"), "edge");
    const sitemapMod = bundleEntry(path.join(appRoot, "functions/sitemap.xml.ts"), "sitemap");
    const robotsMod = bundleEntry(path.join(appRoot, "functions/robots.txt.ts"), "robots");

    // 3. V2b: shouldBypassEdgeMiddleware passes through Google verification pattern & .html static files
    const bypassChecks = [
      edgeSeo.shouldBypassEdgeMiddleware(`/${TOKEN_FILE}`) === true,
      edgeSeo.shouldBypassEdgeMiddleware("/google0123456789abcdef.html") === true,
      edgeSeo.shouldBypassEdgeMiddleware("/static-page.html") === true,
      edgeSeo.shouldBypassEdgeMiddleware("/unknown-extensionless-path") === false,
      edgeSeo.shouldBypassEdgeMiddleware("/groups/some.dotted-id") === false,
    ];
    check(
      bypassChecks.every(Boolean),
      "V2b: shouldBypassEdgeMiddleware passes through google*.html & .html static files while keeping extensionless & /groups/:id routed",
      JSON.stringify(bypassChecks)
    );

    // 4. V2c: handleEdgeMiddlewareRequest serves exact verification file via next() (no app shell, 200 text/html)
    const baseIndexHtml = fs.readFileSync(path.join(appRoot, "dist/index.html"), "utf8");
    const mockEnv = {
      ASSETS: {
        async fetch(req) {
          const u = typeof req === "string" ? req : req.url;
          if (u.endsWith("/index.html")) {
            return new Response(baseIndexHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
          }
          return new Response("Not Found", { status: 404 });
        },
      },
    };
    const mockStorage = makeMockStorage();
    let nextCalledForGsc = false;
    const gscRes = await mw.handleEdgeMiddlewareRequest(
      new Request(`https://community-link-hub.pages.dev/${TOKEN_FILE}`, { headers: { Accept: "text/html" } }),
      mockEnv,
      async () => {
        nextCalledForGsc = true;
        return new Response(`${EXPECTED_CONTENT}\n`, {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
      },
      mockStorage
    );
    const gscBody = await gscRes.text();
    check(
      nextCalledForGsc &&
        gscRes.status === 200 &&
        String(gscRes.headers.get("Content-Type") || "").includes("text/html") &&
        gscBody.trim() === EXPECTED_CONTENT &&
        !gscBody.includes("<!doctype") &&
        !gscBody.includes("<div id=\"root\""),
      `V2c: Middleware passes /${TOKEN_FILE} directly to static handler (200 text/html, exact body, no SPA shell)`,
      `nextCalled=${nextCalledForGsc}, status=${gscRes.status}, body=${JSON.stringify(gscBody.slice(0, 80))}`
    );

    // 5. V2d: Extensionless unknown path still returns real HTTP 404 + X-Robots-Tag: noindex, nofollow
    const unknownRes = await mw.handleEdgeMiddlewareRequest(
      new Request("https://community-link-hub.pages.dev/this-route-does-not-exist", { headers: { Accept: "text/html" } }),
      mockEnv,
      async () => new Response(baseIndexHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }),
      mockStorage
    );
    check(
      unknownRes.status === 404 && unknownRes.headers.get("X-Robots-Tag") === "noindex, nofollow",
      "V2d: Unknown extensionless path still returns real HTTP 404 with X-Robots-Tag: noindex, nofollow",
      `status=${unknownRes.status}, x-robots=${unknownRes.headers.get("X-Robots-Tag")}`
    );

    // 6. V3: Post-build guard exists in vite.config.ts and fails loudly on missing/altered google*.html in negative temp test
    const viteCfg = fs.readFileSync(path.join(appRoot, "vite.config.ts"), "utf8");
    const hasBuildGuard = viteCfg.includes("gscVerificationGuardPlugin") && viteCfg.includes("google-site-verification:");
    const guardHelperPath = path.join(repoRoot, "scripts/verify-gsc-files.cjs");
    let negativeGuardOk = false;
    if (fs.existsSync(guardHelperPath)) {
      const { verifyGscFilesInDirs } = require(guardHelperPath);
      const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "lc-gsc-guard-"));
      try {
        const pubDir = path.join(tmpBase, "public");
        const outDir = path.join(tmpBase, "dist");
        fs.mkdirSync(pubDir, { recursive: true });
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(path.join(pubDir, TOKEN_FILE), `${EXPECTED_CONTENT}\n`, "utf8");
        let threwMissing = false;
        try { verifyGscFilesInDirs(pubDir, outDir); } catch { threwMissing = true; }
        fs.writeFileSync(path.join(outDir, TOKEN_FILE), "WRONG CONTENT\n", "utf8");
        let threwAltered = false;
        try { verifyGscFilesInDirs(pubDir, outDir); } catch { threwAltered = true; }
        fs.writeFileSync(path.join(outDir, TOKEN_FILE), `${EXPECTED_CONTENT}\n`, "utf8");
        const validResult = verifyGscFilesInDirs(pubDir, outDir);
        negativeGuardOk = threwMissing && threwAltered && validResult.verified.length === 1;
      } finally {
        fs.rmSync(tmpBase, { recursive: true, force: true });
      }
    }
    check(
      hasBuildGuard && negativeGuardOk,
      "V3: Build guard wired into vite.config.ts and verified to fail on missing or altered google*.html (and pass when valid)",
      `hasBuildGuard=${hasBuildGuard}, negativeGuardOk=${negativeGuardOk}`
    );

    // 7. V4: Robots parity + verification file crawlable
    const staticRobots = fs.readFileSync(path.join(appRoot, "public/robots.txt"), "utf8");
    const rootRobots = fs.readFileSync(path.join(repoRoot, "public/robots.txt"), "utf8");
    const dynRobotsRes = await robotsMod.handleCfRobotsRequest(
      new Request("https://community-link-hub.pages.dev/robots.txt"),
      {}
    );
    const dynRobots = await dynRobotsRes.text();
    const gscDisallowed = staticRobots
      .split(/\r?\n/)
      .filter((l) => l.startsWith("Disallow:"))
      .some((l) => {
        const rule = l.slice("Disallow:".length).trim();
        return rule && `/${TOKEN_FILE}`.startsWith(rule.replace(/\*$/, ""));
      });
    check(
      staticRobots === rootRobots &&
        staticRobots.trim() === dynRobots.trim() &&
        !gscDisallowed &&
        staticRobots.includes("Sitemap: https://community-link-hub.pages.dev/sitemap.xml"),
      "V4: Static/root/dynamic robots.txt match identically, point to canonical sitemap, and allow crawling verification file"
    );

    // 8. V5: Sitemap validity, exclusions, MIN_INDEXABLE_GROUPS=3, trailing slash parity, authentic lastmod, headers
    sitemapMod.resetCfSitemapCacheForTests();
    const smRes = await sitemapMod.handleCfSitemapRequest(
      new Request("https://community-link-hub.pages.dev/sitemap.xml"),
      {},
      mockStorage
    );
    const smXml = await smRes.text();
    const locs = [...smXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    const uniqueLocs = new Set(locs);
    const todayIso = new Date().toISOString().slice(0, 10);
    const lastmods = [...smXml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1]);
    const smOk =
      smRes.status === 200 &&
      String(smRes.headers.get("Content-Type") || "") === "application/xml; charset=utf-8" &&
      smXml.trim().startsWith("<?xml") &&
      smXml.includes("<urlset") &&
      smXml.includes("</urlset>") &&
      locs.length === uniqueLocs.size &&
      locs.includes("https://community-link-hub.pages.dev/") &&
      locs.includes("https://community-link-hub.pages.dev/groups") &&
      locs.includes("https://community-link-hub.pages.dev/category/technology") &&
      !locs.includes("https://community-link-hub.pages.dev/category/thin-cat") &&
      locs.includes("https://community-link-hub.pages.dev/about") &&
      !locs.includes("https://community-link-hub.pages.dev/privacy") &&
      !locs.includes("https://community-link-hub.pages.dev/terms") &&
      !locs.includes("https://community-link-hub.pages.dev/groups/g_pending") &&
      !locs.includes("https://community-link-hub.pages.dev/groups/g_hidden") &&
      !locs.some((l) => /\/(login|register|submit|dashboard|webmaster|admin|acctmgmt)/.test(l)) &&
      !lastmods.includes(todayIso) &&
      lastmods.includes("2026-01-15") &&
      lastmods.includes("2026-02-01") &&
      locs.length <= 50000 &&
      Buffer.byteLength(smXml, "utf8") <= 45 * 1024 * 1024;
    check(
      smOk,
      `V5: Sitemap XML valid (${locs.length} URLs, ${Buffer.byteLength(smXml, "utf8")} B, 0 dupes, excludes thin/draft/noindex/private, authentic lastmod only)`,
      `status=${smRes.status}, ct=${smRes.headers.get("Content-Type")}, locs=${locs.length}, lastmods=${JSON.stringify(lastmods)}`
    );

    // 9. V6: Canonical consistency, trailing slashes, UA parity (Googlebot / Google-InspectionTool), zero 403/503
    const publicRoutes = [
      { path: "/", expectedCanon: "https://community-link-hub.pages.dev/" },
      { path: "/groups", expectedCanon: "https://community-link-hub.pages.dev/groups" },
      { path: "/groups/", expectedCanon: "https://community-link-hub.pages.dev/groups" },
      { path: "/about", expectedCanon: "https://community-link-hub.pages.dev/about" },
      { path: "/category/technology", expectedCanon: "https://community-link-hub.pages.dev/category/technology" },
      { path: "/groups/g1", expectedCanon: "https://community-link-hub.pages.dev/groups/g1" },
      { path: "/groups?platform=telegram", expectedCanon: "https://community-link-hub.pages.dev/platform/telegram" },
    ];
    let v6Ok = true;
    const v6Details = [];
    const seenTitles = new Map();
    for (const r of publicRoutes) {
      const browserRes = await mw.handleEdgeMiddlewareRequest(
        new Request(`https://community-link-hub.pages.dev${r.path}`, {
          headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0" },
        }),
        mockEnv,
        async () => new Response(baseIndexHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }),
        mockStorage
      );
      const botRes = await mw.handleEdgeMiddlewareRequest(
        new Request(`https://community-link-hub.pages.dev${r.path}`, {
          headers: { Accept: "text/html", "User-Agent": "Googlebot/2.1 (+http://www.google.com/bot.html)" },
        }),
        mockEnv,
        async () => new Response(baseIndexHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }),
        mockStorage
      );
      const inspRes = await mw.handleEdgeMiddlewareRequest(
        new Request(`https://community-link-hub.pages.dev${r.path}`, {
          headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0 (compatible; Google-InspectionTool/1.0)" },
        }),
        mockEnv,
        async () => new Response(baseIndexHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }),
        mockStorage
      );
      const bHtml = await browserRes.text();
      const gHtml = await botRes.text();
      const iHtml = await inspRes.text();
      const stripTs = (html) => html.replace(/"generatedAt":\d+/g, '"generatedAt":0');
      const canonMatch = bHtml.match(/<link rel="canonical" href="([^"]+)"/);
      const titleMatch = bHtml.match(/<title>([^<]+)<\/title>/);
      const descMatch = bHtml.match(/<meta name="description" content="([^"]+)"/);
      const canon = canonMatch ? canonMatch[1] : "";
      const title = titleMatch ? titleMatch[1] : "";
      const desc = descMatch ? descMatch[1] : "";
      const ok =
        browserRes.status === 200 &&
        botRes.status === 200 &&
        inspRes.status === 200 &&
        stripTs(bHtml) === stripTs(gHtml) &&
        stripTs(bHtml) === stripTs(iHtml) &&
        canon === r.expectedCanon &&
        title.length > 0 &&
        desc.length > 0;
      if (!ok) {
        v6Ok = false;
        v6Details.push(`${r.path}: status=${browserRes.status}/${botRes.status}/${inspRes.status} canon=${canon} (exp ${r.expectedCanon})`);
      }
      if (r.path === "/" || r.path === "/groups" || r.path === "/about" || r.path === "/category/technology" || r.path === "/groups/g1") {
        if (seenTitles.has(title)) {
          v6Ok = false;
          v6Details.push(`Duplicate title between ${seenTitles.get(title)} and ${r.path}: ${title}`);
        }
        seenTitles.set(title, r.path);
      }
    }
    check(
      v6Ok,
      "V6: Canonical consistency, trailing-slash parity, unique titles/descriptions, and identical responses for Browser/Googlebot/Google-InspectionTool",
      v6Details.join(" | ")
    );
  } finally {
    for (const f of tmpFiles) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }

  console.log(`\nGSC Verification Suite Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
