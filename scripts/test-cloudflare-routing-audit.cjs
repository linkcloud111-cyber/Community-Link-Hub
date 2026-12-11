const fs = require("fs");
const http = require("http");
const path = require("path");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD CLOUDFLARE ROUTING, FUNCTIONS & BUILD PRESERVATION AUDIT ===");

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

function walkFiles(dir, baseDir = dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, baseDir));
    } else {
      results.push({
        fullPath: full,
        relPath: path.relative(baseDir, full).replace(/\\/g, "/"),
      });
    }
  }
  return results;
}

function functionFileToRoute(relPath) {
  // e.g. "api/groups/submit.ts" -> "/api/groups/submit"
  // e.g. "sitemap.xml.ts" -> "/sitemap.xml"
  const noExt = relPath.replace(/\.(ts|js|tsx|jsx)$/, "");
  if (noExt === "index") return "/";
  if (noExt.endsWith("/index")) return "/" + noExt.slice(0, -"/index".length);
  return "/" + noExt;
}

function isInternalUnderscoreModule(relPath) {
  return relPath.split("/").some((seg) => seg.startsWith("_"));
}

/**
 * Validates Cloudflare Pages _routes.json specification:
 * - version === 1
 * - include: non-empty array of valid "/" prefixed patterns
 * - exclude: array of valid "/" prefixed patterns
 * - total rules <= 100, no duplicates, no redundant overlaps within same list
 */
function validateCfRoutesSchema(obj) {
  if (!obj || typeof obj !== "object") return "Not an object";
  if (obj.version !== 1) return `Invalid version: ${obj.version}`;
  if (!Array.isArray(obj.include) || obj.include.length === 0) return "include must be a non-empty array";
  if (!Array.isArray(obj.exclude)) return "exclude must be an array";
  const total = obj.include.length + obj.exclude.length;
  if (total > 100) return `Too many rules: ${total} > 100`;
  const all = [...obj.include, ...obj.exclude];
  for (const p of all) {
    if (typeof p !== "string" || !p.startsWith("/")) return `Pattern missing leading '/': ${p}`;
    if (p.includes("?")) return `Pattern must not include query string: ${p}`;
    // Cloudflare wildcard "*" is only valid as trailing "/*" or standalone "/*"
    const starIdx = p.indexOf("*");
    if (starIdx !== -1 && starIdx !== p.length - 1) {
      return `Invalid wildcard position in pattern: ${p}`;
    }
  }
  if (new Set(obj.include).size !== obj.include.length) return "Duplicate include patterns";
  if (new Set(obj.exclude).size !== obj.exclude.length) return "Duplicate exclude patterns";
  return null;
}

function matchesCfPattern(pattern, pathname) {
  if (pattern === "/*") return true;
  if (pattern.endsWith("/*")) {
    const prefix = pattern.slice(0, -1); // keeps trailing "/" e.g. "/api/"
    return pathname.startsWith(prefix);
  }
  return pathname === pattern;
}

function shouldInvokeCfFunction(routesConfig, pathname) {
  const excluded = routesConfig.exclude.some((p) => matchesCfPattern(p, pathname));
  if (excluded) return false;
  return routesConfig.include.some((p) => matchesCfPattern(p, pathname));
}

function startStaticSpaServer(distDir) {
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
        // Cloudflare Pages SPA fallback (when no 404.html exists)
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

async function runAudit() {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const appPublicRoutesPath = path.join(appRoot, "public/_routes.json");
  const rootPublicRoutesPath = path.join(repoRoot, "public/_routes.json");
  const appDistDir = path.join(appRoot, "dist");
  const rootDistDir = path.join(repoRoot, "dist");
  const functionsDir = path.join(appRoot, "functions");

  // 1. _routes.json existence, exact parity & Cloudflare Pages schema validity
  const routesFiles = [
    appPublicRoutesPath,
    rootPublicRoutesPath,
    path.join(appDistDir, "_routes.json"),
    path.join(rootDistDir, "_routes.json"),
  ];
  const rawContents = routesFiles.map((p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null));
  const allExist = rawContents.every((c) => typeof c === "string");
  const allIdentical = allExist && rawContents.every((c) => c === rawContents[0]);
  let parsedRoutes = null;
  let schemaErr = "Missing file";
  if (allExist) {
    try {
      parsedRoutes = JSON.parse(rawContents[0]);
      schemaErr = validateCfRoutesSchema(parsedRoutes);
    } catch (e) {
      schemaErr = e.message;
    }
  }
  check(
    allExist && allIdentical && schemaErr === null,
    "1. All four _routes.json files (root/applet public + dist) exist, match byte-for-byte, and pass Cloudflare Pages schema",
    schemaErr || undefined
  );

  // 2. Enumerate all Functions in artifacts/linkcloud/functions/ and verify bundling + handler exports
  const allFnFiles = walkFiles(functionsDir).sort((a, b) => a.relPath.localeCompare(b.relPath));
  const internalHelpers = allFnFiles.filter((f) => isInternalUnderscoreModule(f.relPath));
  const routeableFns = allFnFiles.filter((f) => !isInternalUnderscoreModule(f.relPath) && /\.(ts|js)$/.test(f.relPath));
  const fnRoutes = routeableFns.map((f) => ({
    ...f,
    route: functionFileToRoute(f.relPath),
  }));

  const hasEdgeMiddleware = fs.existsSync(path.join(functionsDir, "_middleware.ts"));
  check(
    routeableFns.length >= 39 && internalHelpers.length >= 6 && hasEdgeMiddleware,
    `2. Enumerated all Cloudflare Pages Functions (${routeableFns.length} routeable endpoints, ${internalHelpers.length} internal _modules, _middleware.ts present)`
  );

  // Check routing status of every Function endpoint against _routes.json
  const apiFnRoutes = fnRoutes.filter((f) => f.route.startsWith("/api/"));
  const nonApiFnRoutes = fnRoutes.filter((f) => !f.route.startsWith("/api/"));

  const allApiIncluded = apiFnRoutes.every((f) => shouldInvokeCfFunction(parsedRoutes, f.route) === true);
  const sitemapIncluded = shouldInvokeCfFunction(parsedRoutes, "/sitemap.xml") === true;
  const robotsIncluded = shouldInvokeCfFunction(parsedRoutes, "/robots.txt") === true;
  const unexpectedNonApi = nonApiFnRoutes.filter((f) => f.route !== "/sitemap.xml" && f.route !== "/robots.txt");

  check(
    allApiIncluded && apiFnRoutes.length >= 41,
    `3. All ${apiFnRoutes.length} /api/* Cloudflare Function routes match _routes.json include patterns (zero accidentally excluded)`,
    allApiIncluded ? undefined : "Some /api/* Function route failed _routes.json match"
  );
  check(
    sitemapIncluded && robotsIncluded && unexpectedNonApi.length === 0,
    "4. Both /sitemap.xml and /robots.txt route to Functions and zero unrouted non-/api Functions exist",
    unexpectedNonApi.length ? `Unexpected non-API functions: ${unexpectedNonApi.map((u) => u.route).join(", ")}` : undefined
  );

  // 5. Bundle EVERY single routeable Function + _middleware.ts via esbuild to guarantee zero broken imports/types/runtime exports
  const VALID_CF_EXPORTS = [
    "onRequest",
    "onRequestGet",
    "onRequestPost",
    "onRequestPut",
    "onRequestPatch",
    "onRequestDelete",
    "onRequestHead",
    "onRequestOptions",
  ];
  const tmpOutDir = path.join(repoRoot, `.tmp-cf-fn-audit-${Date.now()}`);
  let bundleFailures = [];
  let missingExportFailures = [];
  const fnEntryPoints = [...routeableFns.map((f) => f.fullPath)];
  if (hasEdgeMiddleware) {
    fnEntryPoints.push(path.join(functionsDir, "_middleware.ts"));
  }
  try {
    fs.mkdirSync(tmpOutDir, { recursive: true });
    await esbuild.build({
      entryPoints: fnEntryPoints,
      outdir: tmpOutDir,
      outbase: functionsDir,
      bundle: true,
      platform: "neutral",
      format: "esm",
      target: "es2022",
      mainFields: ["module", "main"],
    });
    for (const f of fnRoutes) {
      const outJs = path.join(tmpOutDir, f.relPath.replace(/\.ts$/, ".js"));
      if (!fs.existsSync(outJs)) {
        bundleFailures.push(f.relPath);
        continue;
      }
      const code = fs.readFileSync(outJs, "utf8");
      const hasHandler = VALID_CF_EXPORTS.some((ex) => new RegExp(`\\b${ex}\\b`).test(code));
      if (!hasHandler) missingExportFailures.push(f.relPath);
    }
    if (hasEdgeMiddleware) {
      const mwOut = path.join(tmpOutDir, "_middleware.js");
      if (!fs.existsSync(mwOut)) {
        bundleFailures.push("_middleware.ts");
      } else {
        const mwCode = fs.readFileSync(mwOut, "utf8");
        if (!/\bonRequest\b/.test(mwCode)) missingExportFailures.push("_middleware.ts");
      }
    }
  } catch (err) {
    bundleFailures.push(err.message);
  } finally {
    if (fs.existsSync(tmpOutDir)) fs.rmSync(tmpOutDir, { recursive: true, force: true });
  }
  check(
    bundleFailures.length === 0 && missingExportFailures.length === 0,
    `5. All ${fnRoutes.length} Cloudflare Function endpoints + _middleware.ts bundle cleanly and export valid onRequest* handlers`,
    [...bundleFailures, ...missingExportFailures].join("; ") || undefined
  );

  // 6. Client fetch('/api/...') -> Cloudflare Function & Vite Dev Middleware parity check
  const srcFiles = walkFiles(path.join(appRoot, "src")).filter((f) => /\.(ts|tsx)$/.test(f.relPath));
  const clientApiSet = new Set();
  for (const sf of srcFiles) {
    const content = fs.readFileSync(sf.fullPath, "utf8");
    const matches = content.matchAll(/fetch\s*\(\s*["'`](\/api\/[^"'`?$]+)/g);
    for (const m of matches) {
      clientApiSet.add(m[1]);
    }
  }
  const viteCfg = fs.readFileSync(path.join(appRoot, "vite.config.ts"), "utf8");
  const fnRouteSet = new Set(fnRoutes.map((f) => f.route));
  const missingCfForClient = [];
  const missingViteForClient = [];
  const excludedByRoutesForClient = [];
  for (const apiPath of [...clientApiSet].sort()) {
    if (!fnRouteSet.has(apiPath)) missingCfForClient.push(apiPath);
    if (!viteCfg.includes(`'${apiPath}'`) && !viteCfg.includes(`"${apiPath}"`)) missingViteForClient.push(apiPath);
    if (!shouldInvokeCfFunction(parsedRoutes, apiPath)) excludedByRoutesForClient.push(apiPath);
  }
  check(
    clientApiSet.size > 0 &&
      missingCfForClient.length === 0 &&
      missingViteForClient.length === 0 &&
      excludedByRoutesForClient.length === 0,
    `6. All ${clientApiSet.size} client fetch("/api/*") routes have parity in Functions, Vite dev middleware, and _routes.json`,
    [
      missingCfForClient.length ? `missing CF: ${missingCfForClient.join(",")}` : "",
      missingViteForClient.length ? `missing Vite: ${missingViteForClient.join(",")}` : "",
      excludedByRoutesForClient.length ? `excluded: ${excludedByRoutesForClient.join(",")}` : "",
    ]
      .filter(Boolean)
      .join(" | ") || undefined
  );

  // 7. Enumerate ALL SPA routes from App.tsx and confirm HTML routes invoke _middleware.ts while static assets bypass Functions
  const appTsx = fs.readFileSync(path.join(appRoot, "src/App.tsx"), "utf8");
  const spaRoutes = [...appTsx.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]);
  const unroutedSpa = spaRoutes.filter((r) => {
    const concrete = r.replace(":id", "sample-id").replace(":slug", "sample-slug");
    return !shouldInvokeCfFunction(parsedRoutes, concrete);
  });
  const staticAssetsBypass = ["/assets/index.js", "/favicon.svg", "/og-default.png", "/health.json"].every(
    (p) => shouldInvokeCfFunction(parsedRoutes, p) === false
  );
  check(
    spaRoutes.length >= 74 && unroutedSpa.length === 0 && staticAssetsBypass,
    `7. All ${spaRoutes.length} SPA routes route through _middleware.ts and static assets bypass Functions under _routes.json`,
    unroutedSpa.length ? `Bypassed SPA routes: ${unroutedSpa.join(", ")}` : undefined
  );

  // 8. Build output parity, public asset copy, zero 404.html SPA conflict, zero stale sitemap or linkcloud.in
  const appDistFiles = walkFiles(appDistDir).map((f) => f.relPath).sort();
  const rootDistFiles = walkFiles(rootDistDir).map((f) => f.relPath).sort();
  const distExactMatch = JSON.stringify(appDistFiles) === JSON.stringify(rootDistFiles);
  const requiredStatic = ["index.html", "robots.txt", "_routes.json", "favicon.svg", "health", "health.json", "_health", "__health"];
  const hasRequiredStatic = requiredStatic.every((f) => appDistFiles.includes(f));
  const hasJsAndCss =
    appDistFiles.some((f) => f.startsWith("assets/") && f.endsWith(".js")) &&
    appDistFiles.some((f) => f.startsWith("assets/") && f.endsWith(".css"));
  const noStaleSitemap = !appDistFiles.includes("sitemap.xml") && !fs.existsSync(path.join(appRoot, "public/sitemap.xml"));
  const no404Conflict = !appDistFiles.includes("404.html");
  const distIndexHtml = fs.readFileSync(path.join(rootDistDir, "index.html"), "utf8");
  const distRobotsTxt = fs.readFileSync(path.join(rootDistDir, "robots.txt"), "utf8");
  const noWrongDomainInDist = !distIndexHtml.includes("linkcloud.in") && !distRobotsTxt.includes("linkcloud.in");

  check(
    distExactMatch && hasRequiredStatic && hasJsAndCss && noStaleSitemap && no404Conflict && noWrongDomainInDist,
    "8. Build outputs (artifacts/linkcloud/dist & dist) match identically with all static assets, SPA fallback, and zero stale sitemap/linkcloud.in"
  );

  // 9. Static dist HTTP server test: /robots.txt, /favicon.svg, /health.json, /about & /groups/demo-1 SPA fallback
  const { server, port } = await startStaticSpaServer(rootDistDir);
  try {
    const robotsGet = await fetch(`http://127.0.0.1:${port}/robots.txt`);
    const robotsHead = await fetch(`http://127.0.0.1:${port}/robots.txt`, { method: "HEAD" });
    const robotsBody = await robotsGet.text();
    const spaAbout = await fetch(`http://127.0.0.1:${port}/about`);
    const spaGroup = await fetch(`http://127.0.0.1:${port}/groups/demo-123`);
    const healthRes = await fetch(`http://127.0.0.1:${port}/health.json`);
    const healthJson = await healthRes.json();

    check(
      robotsGet.status === 200 &&
        robotsHead.status === 200 &&
        String(robotsGet.headers.get("content-type") || "").startsWith("text/plain") &&
        robotsBody.includes("Allow: /") &&
        robotsBody.includes("Sitemap: https://community-link-hub.pages.dev/sitemap.xml") &&
        spaAbout.status === 200 &&
        String(spaAbout.headers.get("content-type") || "").startsWith("text/html") &&
        spaGroup.status === 200 &&
        healthRes.status === 200 &&
        healthJson.status === "healthy",
      "9. Local static dist server serves /robots.txt (200 GET/HEAD text/plain), /health.json, and SPA fallback routes cleanly"
    );
  } finally {
    await new Promise((r) => server.close(r));
  }

  // 10. Verify root workspace does NOT accidentally define conflicting root/functions/ directory
  check(
    !fs.existsSync(path.join(repoRoot, "functions")),
    "10. Single authoritative Cloudflare Functions tree (artifacts/linkcloud/functions/); no conflicting root functions/ directory"
  );

  console.log(`\nCloudflare Routing & Preservation Audit Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

runAudit().catch((err) => {
  console.error("Fatal audit error:", err);
  process.exit(1);
});
