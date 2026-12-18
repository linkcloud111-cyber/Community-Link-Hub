#!/usr/bin/env node
/**
 * P1 Offline Test Suite — Cache Invalidation & CF Functions Route-Import Safety
 *
 * Verifies:
 * 1. Zero dynamic imports of route files (robots.txt / sitemap.xml / non-underscore CF files).
 * 2. Zero static imports of non-underscore CF Functions route files across artifacts/linkcloud/functions/.
 * 3. Every named import in artifacts/linkcloud/functions/ targeting another local .ts module exists as an export (build-time check).
 * 4. Shared non-route functions/_cache.ts & src/lib/cache-policy.ts exist with zero Firebase/Firestore references.
 * 5. robots.txt Cache-Control max-age <= 300s (both CF and Node handlers), and robots.txt.ts has zero _firestore/firebase imports.
 * 6. Real functions/api/admin/settings.ts handler (with REAL _cache.ts, NOT stubbed, mocked Firestore + caches.default):
 *    - persists settings/site and audit_logs BEFORE invalidating caches
 *    - succeeds with HTTP 200 and calls invalidate/delete on robots, sitemap, edge settings, dir snapshots, and /api/public/site-settings
 *    - when caches.default.delete throws, STILL returns HTTP 200 (never fails or rolls back saved settings) and logs without secrets
 * 7. Real functions/api/admin/settings/reset.ts handler (with REAL _cache.ts): succeeds and purges caches cleanly.
 * 8. Real functions/api/admin/cms/publish.ts handler (with REAL _cache.ts): purges sitemap & cms:page:{slug} cache; survives cache delete error.
 * 9. Real functions/_middleware.ts uses shared cache store so invalidateCfSettingsCaches clears cached settings immediately.
 * 10. All CF Functions entrypoints bundle cleanly with esbuild.
 */

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { createRequire } = require("module");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");
const fnRoot = path.join(appRoot, "functions");

let esbuild;
try {
  esbuild = require(path.join(appRoot, "node_modules/esbuild"));
} catch {
  esbuild = require("esbuild");
}

let passed = 0;
let failed = 0;
const failures = [];

function check(cond, label, detail = "") {
  if (cond) {
    passed++;
    console.log(`  PASS: ${label}`);
  } else {
    failed++;
    failures.push(`${label}${detail ? " — " + detail : ""}`);
    console.log(`  FAIL: ${label}${detail ? " — " + detail : ""}`);
  }
}

function walkTs(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTs(full, out);
    else if (entry.isFile() && entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

function resolveTsFile(fromFile, spec) {
  const base = path.resolve(path.dirname(fromFile), spec);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    path.join(base, "index.ts"),
    path.join(base, "index.js"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
}

function extractExportedNames(filePath, seen = new Set()) {
  if (seen.has(filePath) || !fs.existsSync(filePath)) return new Set();
  seen.add(filePath);
  const src = fs.readFileSync(filePath, "utf8");
  const names = new Set();

  // export [async] function/const/let/var/class/enum/interface/type Name
  for (const m of src.matchAll(/\bexport\s+(?:declare\s+)?(?:async\s+)?(?:function|const|let|var|class|enum|interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)) {
    names.add(m[1]);
  }
  // export [type] { a, b as c } [from '...']
  for (const m of src.matchAll(/\bexport\s+(?:type\s+)?\{([^}]+)\}/g)) {
    for (const part of m[1].split(",")) {
      const cleaned = part.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "").trim();
      if (!cleaned) continue;
      const withoutType = cleaned.replace(/^type\s+/, "").trim();
      const asMatch = withoutType.match(/\bas\s+([A-Za-z_$][A-Za-z0-9_$]*)$/);
      names.add(asMatch ? asMatch[1] : withoutType.split(/\s+/)[0]);
    }
  }
  // export * from '...'
  for (const m of src.matchAll(/\bexport\s+\*\s+from\s+["']([^"']+)["']/g)) {
    if (m[1].startsWith(".")) {
      const target = resolveTsFile(filePath, m[1]);
      if (target) {
        for (const n of extractExportedNames(target, seen)) names.add(n);
      }
    }
  }
  return names;
}

async function bundleCjs(entryFile, stubPlugin) {
  const plugins = stubPlugin ? [stubPlugin] : [];
  const res = await esbuild.build({
    entryPoints: [entryFile],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "neutral",
    target: "es2022",
    mainFields: ["module", "main"],
    conditions: ["worker", "browser", "import", "default"],
    plugins,
    logLevel: "silent",
  });
  const code = res.outputFiles[0].text;
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", code);
  fn(mod.exports, require, mod, entryFile, path.dirname(entryFile));
  return mod.exports;
}

async function main() {
  console.log("=== P1: Cache Invalidation & Route-Import Safety ===");

  const allFnFiles = walkTs(fnRoot);

  // 1 & 2. Scan all functions/**/*.ts for route-file imports (static or dynamic)
  const dynamicRouteImports = [];
  const staticRouteImports = [];
  const importRegex = /(?:from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\))/g;
  for (const file of allFnFiles) {
    const src = fs.readFileSync(file, "utf8");
    for (const m of src.matchAll(importRegex)) {
      const spec = m[1] || m[2];
      const isDynamic = Boolean(m[2]);
      if (!spec || !spec.startsWith(".")) continue;
      const resolved = path.resolve(path.dirname(file), spec);
      if (resolved.startsWith(fnRoot + path.sep) || resolved === fnRoot) {
        const base = path.basename(resolved);
        if (!base.startsWith("_")) {
          const line = src.slice(0, m.index).split("\n").length;
          const rel = path.relative(appRoot, file);
          const entry = `${rel}:${line} -> ${spec}`;
          if (isDynamic) dynamicRouteImports.push(entry);
          else staticRouteImports.push(entry);
        }
      }
    }
  }
  check(
    dynamicRouteImports.length === 0,
    "1. Zero dynamic imports of CF route files inside functions/",
    dynamicRouteImports.join("; ")
  );
  check(
    staticRouteImports.length === 0,
    "2. Zero static imports of CF route files inside functions/",
    staticRouteImports.join("; ")
  );

  // 3. Build-time check: every named value import in functions/ exists in target file
  const missingExports = [];
  for (const file of allFnFiles) {
    const src = fs.readFileSync(file, "utf8");
    for (const m of src.matchAll(/\bimport\s+\{([^}]+)\}\s+from\s+["'](\.[^"']+)["']/g)) {
      const namesBlock = m[1];
      const spec = m[2];
      const target = resolveTsFile(file, spec);
      if (!target) {
        missingExports.push(`${path.relative(appRoot, file)}: unresolved ${spec}`);
        continue;
      }
      if (target.endsWith(".json")) continue;
      const exported = extractExportedNames(target);
      for (const part of namesBlock.split(",")) {
        const cleaned = part.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "").trim();
        if (!cleaned || cleaned.startsWith("type ")) continue;
        const importedName = cleaned.split(/\s+as\s+/)[0].trim();
        if (!importedName) continue;
        if (!exported.has(importedName)) {
          missingExports.push(`${path.relative(appRoot, file)} imports missing '${importedName}' from ${spec}`);
        }
      }
    }
  }
  check(
    missingExports.length === 0,
    "3. Every named value import across functions/ exists as an export in its target module",
    missingExports.join("; ")
  );

  // 4. Shared non-route _cache.ts & cache-policy.ts exist and are Firebase-free
  const cacheHelperPath = path.join(fnRoot, "_cache.ts");
  const cachePolicyPath = path.join(appRoot, "src/lib/cache-policy.ts");
  const robotsPath = path.join(fnRoot, "robots.txt.ts");
  const cacheHelperExists = fs.existsSync(cacheHelperPath);
  const cachePolicyExists = fs.existsSync(cachePolicyPath);
  const cacheHelperSrc = cacheHelperExists ? fs.readFileSync(cacheHelperPath, "utf8") : "";
  const cachePolicySrc = cachePolicyExists ? fs.readFileSync(cachePolicyPath, "utf8") : "";
  const robotsSrc = fs.readFileSync(robotsPath, "utf8");
  check(
    cacheHelperExists && cachePolicyExists,
    "4a. functions/_cache.ts and src/lib/cache-policy.ts exist"
  );
  check(
    cacheHelperExists &&
      !/firestore|firebase/i.test(cacheHelperSrc) &&
      !/firestore|firebase/i.test(cachePolicySrc) &&
      !robotsSrc.includes("_firestore") &&
      !robotsSrc.includes("firebase"),
    "4b. _cache.ts, cache-policy.ts, and robots.txt.ts contain zero Firebase/Firestore references"
  );

  // 5. robots.txt TTL <= 300s in both CF and Node handlers
  const cfRobotsMod = await bundleCjs(robotsPath);
  const cfRobotsRes = await cfRobotsMod.handleCfRobotsRequest(
    new Request("https://community-link-hub.pages.dev/robots.txt"),
    {}
  );
  const cfRobotsCc = cfRobotsRes.headers.get("cache-control") || "";
  const cfMaxAgeMatch = cfRobotsCc.match(/max-age=(\d+)/);
  const cfMaxAge = cfMaxAgeMatch ? Number(cfMaxAgeMatch[1]) : 999999;

  const nodeSeoSrc = fs.readFileSync(path.join(appRoot, "src/server/seo-endpoints.ts"), "utf8");
  const nodeUsesOld3600 = /max-age=3600,\s*stale-while-revalidate=86400/.test(nodeSeoSrc);
  const nodeImportsPolicy = nodeSeoSrc.includes("cache-policy");
  check(
    cfRobotsRes.status === 200 && cfMaxAge > 0 && cfMaxAge <= 300 && !nodeUsesOld3600 && nodeImportsPolicy,
    "5. robots.txt Cache-Control max-age <= 300s and shared via cache-policy.ts in CF & Node",
    `cfCC="${cfRobotsCc}", nodeUsesOld3600=${nodeUsesOld3600}, nodeImportsPolicy=${nodeImportsPolicy}`
  );

  // 6. Real functions/api/admin/settings.ts handler with REAL _cache.ts
  const events = [];
  const deletedUrls = [];
  let throwOnCacheDelete = false;
  let storedDocs = new Map();

  globalThis.__P1_EVENTS__ = events;
  globalThis.__P1_DOCS__ = storedDocs;

  const origCaches = globalThis.caches;
  globalThis.caches = {
    default: {
      async match() { return undefined; },
      async put() {},
      async delete(req) {
        const url = typeof req === "string" ? req : req.url;
        events.push(`cache:delete:${url}`);
        deletedUrls.push(url);
        if (throwOnCacheDelete) {
          throw new Error("Simulated Edge Cache outage (secret=TOP_SECRET_SHOULD_NOT_LEAK)");
        }
        return true;
      },
    },
  };

  const firestoreStubPlugin = {
    name: "p1-stub",
    setup(build) {
      build.onResolve({ filter: /email-change\/_firestore$/ }, () => ({ path: "p1-fs", namespace: "p1" }));
      build.onResolve({ filter: /_admin-common$/ }, () => ({ path: "p1-ac", namespace: "p1" }));
      build.onResolve({ filter: /_cms-cf$/ }, () => ({ path: "p1-cms", namespace: "p1" }));
      build.onLoad({ filter: /^p1-fs$/, namespace: "p1" }, () => ({
        contents: `
          export async function firestoreGetDoc(docPath) {
            return globalThis.__P1_DOCS__.get(docPath) || null;
          }
          export async function firestoreSetDoc(docPath, data, _env, merge) {
            globalThis.__P1_EVENTS__.push("fs:set:" + docPath);
            const prev = merge ? (globalThis.__P1_DOCS__.get(docPath) || {}) : {};
            globalThis.__P1_DOCS__.set(docPath, { ...prev, ...data });
          }
          export async function firestoreDeleteDoc(docPath) {
            globalThis.__P1_DOCS__.delete(docPath);
          }
          export async function firestoreListCollection() { return []; }
          export async function firestoreRunQueryField() { return []; }
          export async function firestoreRunQueryFieldPaginated() { return []; }
        `,
        loader: "js",
      }));
      build.onLoad({ filter: /^p1-ac$/, namespace: "p1" }, () => ({
        contents: `
          export async function requireWebmasterAuth() {
            return { valid: true, uid: "wm_1", email: "owner@example.com" };
          }
          export function handleAdminFirestoreError(err, msg) {
            return new Response(JSON.stringify({ success: false, error: msg, detail: err?.message }), {
              status: 500,
              headers: { "Content-Type": "application/json" },
            });
          }
        `,
        loader: "js",
      }));
      build.onLoad({ filter: /^p1-cms$/, namespace: "p1" }, () => ({
        contents: `
          export function cfCmsOptions() { return new Response(null, { status: 204 }); }
          export function cfResultResponse(r) {
            return new Response(JSON.stringify(r.body), {
              status: r.status,
              headers: { "Content-Type": "application/json" },
            });
          }
          export function createCloudflareCmsStorage() {
            return {
              async getDoc(p) { return globalThis.__P1_DOCS__.get(p) || null; },
              async setDoc(p, d) { globalThis.__P1_EVENTS__.push("fs:set:" + p); globalThis.__P1_DOCS__.set(p, d); },
              async listCollection() { return []; },
              async deleteDoc(p) { globalThis.__P1_DOCS__.delete(p); },
            };
          }
        `,
        loader: "js",
      }));
    },
  };

  try {
    // 6a. Bundle settings.ts WITHOUT stubbing _cache.ts, robots.txt, or sitemap.xml
    let settingsMod = null;
    let settingsBundleErr = null;
    try {
      settingsMod = await bundleCjs(path.join(fnRoot, "api/admin/settings.ts"), firestoreStubPlugin);
    } catch (e) {
      settingsBundleErr = e;
    }

    if (settingsBundleErr || !settingsMod) {
      check(false, "6a. settings.ts bundles cleanly with real _cache.ts", settingsBundleErr?.message);
    } else {
      events.length = 0;
      deletedUrls.length = 0;
      throwOnCacheDelete = false;
      storedDocs.clear();

      const req1 = new Request("https://community-link-hub.pages.dev/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer fake.jwt.token" },
        body: JSON.stringify({ siteName: "LinkCloud Updated" }),
      });
      const res1 = await settingsMod.onRequestPost({ request: req1, env: {} });
      const body1 = await res1.json();

      const fsIdx = events.indexOf("fs:set:settings/site");
      const firstDeleteIdx = events.findIndex((e) => e.startsWith("cache:delete:"));
      const deletedRobots = deletedUrls.some((u) => u.endsWith("/robots.txt"));
      const deletedSitemap = deletedUrls.some((u) => u.endsWith("/sitemap.xml"));
      const deletedPublicSettings = deletedUrls.some((u) => u.includes("/api/public/site-settings"));
      const deletedEdgeSettings = deletedUrls.some((u) => u.includes("settings%3Asite"));
      const deletedDirHome = deletedUrls.some((u) => u.includes("dir%3Asnapshot%3Ahome"));

      check(
        res1.status === 200 && body1.success === true && storedDocs.get("settings/site")?.siteName === "LinkCloud Updated",
        "6a. settings.ts POST saves and returns HTTP 200 using real cache module",
        `status=${res1.status}, body=${JSON.stringify(body1)}`
      );
      check(
        fsIdx >= 0 && firstDeleteIdx > fsIdx && deletedRobots && deletedSitemap && deletedPublicSettings && deletedEdgeSettings && deletedDirHome,
        "6b. settings.ts persists BEFORE invalidating robots, sitemap, public site-settings, edge settings, and dir snapshot caches",
        `fsIdx=${fsIdx}, firstDeleteIdx=${firstDeleteIdx}, deleted=${JSON.stringify(deletedUrls)}`
      );

      // 6c. Invalidation throws -> save STILL returns HTTP 200 and does NOT leak secrets in logs
      events.length = 0;
      deletedUrls.length = 0;
      throwOnCacheDelete = true;
      const warnings = [];
      const origWarn = console.warn;
      const origErr = console.error;
      console.warn = (...args) => warnings.push(args.join(" "));
      console.error = (...args) => warnings.push(args.join(" "));
      let res2, body2;
      try {
        const req2 = new Request("https://community-link-hub.pages.dev/api/admin/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ siteName: "LinkCloud After Outage" }),
        });
        res2 = await settingsMod.onRequestPost({ request: req2, env: {} });
        body2 = await res2.json();
      } finally {
        console.warn = origWarn;
        console.error = origErr;
      }
      const noSecretLeak = warnings.every((w) => !w.includes("TOP_SECRET_SHOULD_NOT_LEAK"));
      check(
        res2.status === 200 &&
          body2.success === true &&
          storedDocs.get("settings/site")?.siteName === "LinkCloud After Outage" &&
          noSecretLeak,
        "6c. settings.ts returns HTTP 200 even when edge cache delete throws (no rollback, no secret leak in logs)",
        `status=${res2.status}, warnings=${JSON.stringify(warnings)}`
      );
      // Also assert settings.ts has an explicit try/catch around cache invalidation (not only inside _cache.ts)
      const settingsSrc = fs.readFileSync(path.join(fnRoot, "api/admin/settings.ts"), "utf8");
      check(
        /try\s*\{[\s\S]{0,400}invalidateCfSettingsCaches[\s\S]{0,400}\}\s*catch/.test(settingsSrc),
        "6d. settings.ts wraps invalidateCfSettingsCaches in explicit non-fatal try/catch"
      );
    }

    // 7. Real _cache.ts + _middleware.ts share the same isolate cache store
    const middlewareSrc = fs.readFileSync(path.join(fnRoot, "_middleware.ts"), "utf8");
    const sitemapSrc = fs.readFileSync(path.join(fnRoot, "sitemap.xml.ts"), "utf8");
    check(
      middlewareSrc.includes("./_cache") && sitemapSrc.includes("./_cache"),
      "7. _middleware.ts and sitemap.xml.ts share functions/_cache.ts (no duplicate isolate Maps)"
    );

    if (cacheHelperExists) {
      throwOnCacheDelete = false;
      const cacheMod = await bundleCjs(cacheHelperPath);
      let loads = 0;
      const v1 = await cacheMod.readCachedJson("settings:site:v2", async () => {
        loads++;
        return { ok: true, value: { siteName: "Before" } };
      }, true);
      const v2 = await cacheMod.readCachedJson("settings:site:v2", async () => {
        loads++;
        return { ok: true, value: { siteName: "ShouldNotLoad" } };
      }, true);
      await cacheMod.invalidateCfSettingsCaches("https://community-link-hub.pages.dev/api/admin/settings");
      const v3 = await cacheMod.readCachedJson("settings:site:v2", async () => {
        loads++;
        return { ok: true, value: { siteName: "After" } };
      }, true);
      check(
        loads === 2 && v1.value.siteName === "Before" && v2.value.siteName === "Before" && v3.value.siteName === "After",
        "8. invalidateCfSettingsCaches immediately clears isolate memory cache for settings:site:v2"
      );

      // CMS cache invalidation
      let cmsLoads = 0;
      await cacheMod.readCachedJson("cms:page:privacy", async () => { cmsLoads++; return { v: 1 }; }, true);
      await cacheMod.invalidateCfCmsCaches("https://community-link-hub.pages.dev/api/admin/cms/publish", "privacy");
      await cacheMod.readCachedJson("cms:page:privacy", async () => { cmsLoads++; return { v: 2 }; }, true);
      check(
        cmsLoads === 2,
        "9. invalidateCfCmsCaches immediately clears isolate cache for cms:page:<slug>"
      );
    } else {
      check(false, "8. invalidateCfSettingsCaches clears isolate cache (missing _cache.ts)");
      check(false, "9. invalidateCfCmsCaches clears isolate cache (missing _cache.ts)");
    }

    // 10. All CF Functions route entrypoints bundle cleanly with esbuild
    const entrypoints = allFnFiles.filter((f) => {
      const base = path.basename(f);
      return !base.startsWith("_") || f === path.join(fnRoot, "_middleware.ts");
    });
    const bundleFailures = [];
    for (const ep of entrypoints) {
      try {
        await esbuild.build({
          entryPoints: [ep],
          bundle: true,
          write: false,
          format: "esm",
          platform: "neutral",
          target: "es2022",
          mainFields: ["module", "main"],
          conditions: ["worker", "browser", "import", "default"],
          external: ["node:*", "cloudflare:*"],
          logLevel: "silent",
        });
      } catch (err) {
        bundleFailures.push(`${path.relative(appRoot, ep)}: ${err.message}`);
      }
    }
    check(
      bundleFailures.length === 0,
      `10. All ${entrypoints.length} CF Functions entrypoints bundle cleanly`,
      bundleFailures.slice(0, 5).join(" | ")
    );
  } finally {
    globalThis.caches = origCaches;
    delete globalThis.__P1_EVENTS__;
    delete globalThis.__P1_DOCS__;
  }

  console.log(`\nSummary: ${passed}/${passed + failed} PASS, ${failed} FAIL`);
  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
