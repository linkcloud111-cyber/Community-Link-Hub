#!/usr/bin/env node
/**
 * X0–X4 TDD Suite:
 *  - X0: Models BOTH Cloudflare Pages hops (.html -> 308 -> extensionless -> _routes.json -> _middleware.ts -> ASSETS)
 *  - X1: Shared bypass pattern ^/google[0-9a-f]{16}(\.html)?$ (other unknown extensionless paths stay real 404)
 *  - X2: All 4 copies of _routes.json exclude BOTH .html and extensionless verification paths identically
 *  - X3: verify-gsc-files.cjs checks both excludes, regex pass-through, exact dist body, and redirect docs (+ negative tests)
 *  - X4: Live person resolver (rename & delete, live email, deleted reason) & consistency across ALL webmaster screens + modal fields/copy/scroll
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD GSC 308 REDIRECT & GROUP OVERVIEW MODAL SUITE (X0–X4) ===");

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

const TOKEN_BASE = "google5e0c132c682138aa";
const TOKEN_HTML = `${TOKEN_BASE}.html`;
const EXPECTED_LINE = `google-site-verification: ${TOKEN_HTML}`;

function matchesCfPattern(pattern, pathname) {
  if (pattern === "/*") return true;
  if (pattern.endsWith("/*")) {
    return pathname.startsWith(pattern.slice(0, -1));
  }
  return pathname === pattern;
}

function shouldInvokeCfFunction(routesCfg, pathname) {
  if (routesCfg.exclude.some((p) => matchesCfPattern(p, pathname))) return false;
  return routesCfg.include.some((p) => matchesCfPattern(p, pathname));
}

/**
 * Models Cloudflare Pages asset routing:
 *  - Static *.html (except /index.html) responds 308 Permanent Redirect -> extensionless path
 *  - Extensionless /google5e0c132c682138aa serves the exact static file content
 *  - /index.html serves the built SPA shell
 */
function createMockPagesPlatform(baseIndexHtml, staticTokenContent) {
  const assetsFetch = async (req) => {
    const u = new URL(typeof req === "string" ? req : req.url);
    if (u.pathname === `/${TOKEN_HTML}`) {
      return new Response(null, {
        status: 308,
        headers: { Location: `/${TOKEN_BASE}` },
      });
    }
    if (u.pathname === `/${TOKEN_BASE}`) {
      return new Response(staticTokenContent, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }
    if (u.pathname === "/index.html") {
      return new Response(baseIndexHtml, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }
    return new Response("Not Found", { status: 404 });
  };

  return { ASSETS: { fetch: assetsFetch } };
}

async function run() {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const tmpFiles = [];

  try {
    const bundleCjs = (entry, label) => {
      const out = path.join(repoRoot, `.tmp-x0-${label}-${Date.now()}.cjs`);
      tmpFiles.push(out);
      esbuild.buildSync({
        entryPoints: [entry],
        outfile: out,
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node20",
      });
      return require(out);
    };

    const mw = bundleCjs(path.join(appRoot, "functions/_middleware.ts"), "mw");
    const edgeSeo = bundleCjs(path.join(appRoot, "src/lib/edge-seo.ts"), "edge");
    const personResolver = bundleCjs(path.join(appRoot, "src/lib/person-resolver.ts"), "person");

    const baseIndexHtml = fs.readFileSync(path.join(appRoot, "dist/index.html"), "utf8");
    const tokenContent = fs.readFileSync(path.join(appRoot, "dist", TOKEN_HTML), "utf8");
    const routesPaths = [
      path.join(appRoot, "public/_routes.json"),
      path.join(repoRoot, "public/_routes.json"),
      path.join(appRoot, "dist/_routes.json"),
      path.join(repoRoot, "dist/_routes.json"),
    ];
    const rawRoutes = routesPaths.map((p) => (fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null));
    const routesCfg = JSON.parse(rawRoutes[0]);
    const mockEnv = createMockPagesPlatform(baseIndexHtml, tokenContent);
    const mockStorage = {
      async getDoc(p) {
        if (p === "settings/site") {
          return { siteName: "LinkCloud", canonicalUrl: "https://community-link-hub.pages.dev", allowIndexing: true, maintenanceMode: false };
        }
        return null;
      },
      async listCollection() { return []; },
    };

    // ── X0: Two-hop Cloudflare Pages simulation (.html -> 308 -> extensionless) ──
    const hop1 = await mockEnv.ASSETS.fetch(new Request(`https://community-link-hub.pages.dev/${TOKEN_HTML}`));
    const hop1Loc = hop1.headers.get("Location");
    const hop2Path = hop1Loc || `/${TOKEN_BASE}`;
    const hop2Url = `https://community-link-hub.pages.dev${hop2Path}`;
    const invokedFnOnHop2 = shouldInvokeCfFunction(routesCfg, hop2Path);

    let hop2Res;
    if (invokedFnOnHop2) {
      hop2Res = await mw.handleEdgeMiddlewareRequest(
        new Request(hop2Url, { headers: { Accept: "text/html" } }),
        mockEnv,
        () => mockEnv.ASSETS.fetch(new Request(hop2Url)),
        mockStorage
      );
    } else {
      hop2Res = await mockEnv.ASSETS.fetch(new Request(hop2Url));
    }
    const hop2Body = await hop2Res.text();
    check(
      hop1.status === 308 &&
        hop1Loc === `/${TOKEN_BASE}` &&
        hop2Res.status === 200 &&
        hop2Body.trim() === EXPECTED_LINE &&
        !hop2Body.includes("<!doctype") &&
        !hop2Body.includes('<div id="root"'),
      `X0: Two-hop Pages flow (/${TOKEN_HTML} -> 308 -> ${hop2Path}) serves HTTP 200 exact Google verification line (no 404 shell)`,
      `hop1=${hop1.status} loc=${hop1Loc} | hop2InvokedFn=${invokedFnOnHop2} hop2Status=${hop2Res.status} body=${JSON.stringify(hop2Body.slice(0, 70))}`
    );

    // ── X1: Middleware direct test even if _routes.json were bypassed/invoked ──
    const hop2MwDirect = await mw.handleEdgeMiddlewareRequest(
      new Request(hop2Url, { headers: { Accept: "text/html" } }),
      mockEnv,
      () => mockEnv.ASSETS.fetch(new Request(hop2Url)),
      mockStorage
    );
    const hop2MwDirectBody = await hop2MwDirect.text();
    const x1PatternChecks = [
      edgeSeo.shouldBypassEdgeMiddleware(`/${TOKEN_BASE}`) === true,
      edgeSeo.shouldBypassEdgeMiddleware(`/${TOKEN_HTML}`) === true,
      edgeSeo.shouldBypassEdgeMiddleware("/google0123456789abcdef") === true,
      edgeSeo.shouldBypassEdgeMiddleware("/google0123456789abcdef.html") === true,
      edgeSeo.shouldBypassEdgeMiddleware("/google5e0c132c682138aa-extra") === false,
      edgeSeo.shouldBypassEdgeMiddleware("/google5e0c132c682138aa/extra") === false,
      edgeSeo.shouldBypassEdgeMiddleware("/some-unknown-page") === false,
    ];
    const unknownExtRes = await mw.handleEdgeMiddlewareRequest(
      new Request("https://community-link-hub.pages.dev/some-unknown-page", { headers: { Accept: "text/html" } }),
      mockEnv,
      () => mockEnv.ASSETS.fetch(new Request("https://community-link-hub.pages.dev/index.html")),
      mockStorage
    );
    check(
      x1PatternChecks.every(Boolean) &&
        hop2MwDirect.status === 200 &&
        hop2MwDirectBody.trim() === EXPECTED_LINE &&
        unknownExtRes.status === 404 &&
        unknownExtRes.headers.get("X-Robots-Tag") === "noindex, nofollow",
      "X1: Middleware passes through ^/google[0-9a-f]{16}(\\.html)?$ via next() and keeps other unknown extensionless paths real 404",
      `patterns=${JSON.stringify(x1PatternChecks)} directStatus=${hop2MwDirect.status} unknownStatus=${unknownExtRes.status}`
    );

    // ── X2: All 4 _routes.json copies match byte-for-byte and exclude BOTH paths ──
    const allRoutesMatch = rawRoutes.every((r) => typeof r === "string" && r === rawRoutes[0]);
    const hasHtmlExclude = routesCfg.exclude.includes(`/${TOKEN_HTML}`);
    const hasExtlessExclude = routesCfg.exclude.includes(`/${TOKEN_BASE}`);
    check(
      allRoutesMatch && hasHtmlExclude && hasExtlessExclude,
      `X2: All 4 _routes.json copies match byte-for-byte and exclude both /${TOKEN_HTML} and /${TOKEN_BASE}`,
      `match=${allRoutesMatch} html=${hasHtmlExclude} extless=${hasExtlessExclude} exclude=${JSON.stringify(routesCfg.exclude)}`
    );

    // ── X3: Extended build guard asserts both excludes, bypass, exact dist file, and redirect docs ──
    const { verifyGscFilesInDirs } = require(path.join(repoRoot, "scripts/verify-gsc-files.cjs"));
    let x3Ok = false;
    let x3Detail = "";
    try {
      const realRes = verifyGscFilesInDirs(
        path.join(appRoot, "public"),
        path.join(appRoot, "dist"),
        {
          routesJsonPaths: routesPaths,
          edgeSeoPath: path.join(appRoot, "src/lib/edge-seo.ts"),
          checklistPath: path.join(repoRoot, "docs/SEARCH_CONSOLE_CHECKLIST.md"),
        }
      );
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lc-x3-guard-"));
      try {
        const pubDir = path.join(tmpDir, "public");
        const dstDir = path.join(tmpDir, "dist");
        fs.mkdirSync(pubDir, { recursive: true });
        fs.mkdirSync(dstDir, { recursive: true });
        fs.writeFileSync(path.join(pubDir, TOKEN_HTML), `${EXPECTED_LINE}\n`, "utf8");
        fs.writeFileSync(path.join(dstDir, TOKEN_HTML), `${EXPECTED_LINE}\n`, "utf8");
        const badRoutes = path.join(tmpDir, "_routes.json");
        fs.writeFileSync(badRoutes, JSON.stringify({ version: 1, include: ["/*"], exclude: [`/${TOKEN_HTML}`] }), "utf8");
        const badDoc = path.join(tmpDir, "CHECKLIST.md");
        fs.writeFileSync(badDoc, "No mention of anything.", "utf8");
        let threwMissingExtless = false;
        try {
          verifyGscFilesInDirs(pubDir, dstDir, {
            routesJsonPaths: [badRoutes],
            edgeSeoPath: path.join(appRoot, "src/lib/edge-seo.ts"),
            checklistPath: path.join(repoRoot, "docs/SEARCH_CONSOLE_CHECKLIST.md"),
          });
        } catch {
          threwMissingExtless = true;
        }
        let threwMissingDoc = false;
        const goodRoutes = path.join(tmpDir, "_routes-good.json");
        fs.writeFileSync(goodRoutes, JSON.stringify({ version: 1, include: ["/*"], exclude: [`/${TOKEN_HTML}`, `/${TOKEN_BASE}`] }), "utf8");
        try {
          verifyGscFilesInDirs(pubDir, dstDir, {
            routesJsonPaths: [goodRoutes],
            edgeSeoPath: path.join(appRoot, "src/lib/edge-seo.ts"),
            checklistPath: badDoc,
          });
        } catch {
          threwMissingDoc = true;
        }
        x3Ok = Boolean(realRes.verified.length === 1 && realRes.checkedRoutes && realRes.checkedDocs && threwMissingExtless && threwMissingDoc);
        x3Detail = `checkedRoutes=${realRes.checkedRoutes} checkedDocs=${realRes.checkedDocs} threwMissingExtless=${threwMissingExtless} threwMissingDoc=${threwMissingDoc}`;
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    } catch (err) {
      x3Detail = err.message;
    }
    check(
      x3Ok,
      "X3: verify-gsc-files.cjs validates both _routes.json exclusions, middleware pass-through, exact dist file, and checklist redirect explanation (+ negative tests)",
      x3Detail
    );

    // ── X4a: Person resolver behavior on rename and delete (live record wins, never stale copy) ──
    const staleGroup = {
      id: "grp_1",
      submittedBy: "uid_ajit",
      submittedByName: "AJIT",
      submittedByEmail: "old-ajit@example.com",
      submitterType: "user",
    };
    const renamedUsersMap = new Map([
      ["uid_ajit", { uid: "uid_ajit", displayName: "Ajit Kumar Sharma", email: "ajit.sharma@example.com", status: "active" }],
    ]);
    const deletedMetaMap = new Map([
      ["uid_ajit", { reason: "Self-requested account deletion" }],
    ]);
    const afterRename = personResolver.resolvePersonFromMaps({
      uid: staleGroup.submittedBy,
      isVisitor: false,
      fallbackName: staleGroup.submittedByName,
      fallbackEmail: staleGroup.submittedByEmail,
      usersByUid: renamedUsersMap,
      viewerIsWebmaster: true,
    });
    const afterDeleteWebmaster = personResolver.resolvePersonFromMaps({
      uid: staleGroup.submittedBy,
      isVisitor: false,
      fallbackName: staleGroup.submittedByName,
      fallbackEmail: staleGroup.submittedByEmail,
      usersByUid: new Map(),
      deletedByUid: deletedMetaMap,
      viewerIsWebmaster: true,
    });
    const afterDeletePublic = personResolver.resolvePersonFromMaps({
      uid: staleGroup.submittedBy,
      isVisitor: false,
      fallbackName: staleGroup.submittedByName,
      fallbackEmail: staleGroup.submittedByEmail,
      usersByUid: new Map(),
      deletedByUid: deletedMetaMap,
      viewerIsWebmaster: false,
    });
    check(
      afterRename.label === "Ajit Kumar Sharma" &&
        afterRename.email === "ajit.sharma@example.com" &&
        afterRename.status === "active" &&
        afterDeleteWebmaster.label === "Deleted user" &&
        afterDeleteWebmaster.email === undefined &&
        afterDeleteWebmaster.status === "deleted" &&
        afterDeleteWebmaster.deletedReason === "Self-requested account deletion" &&
        afterDeletePublic.label === "Deleted user" &&
        afterDeletePublic.deletedReason === undefined,
      "X4a: person-resolver returns live full name + live email on rename and 'Deleted user' + webmaster-only reason on delete (never stale copy)",
      `rename=${JSON.stringify(afterRename)} delWM=${JSON.stringify(afterDeleteWebmaster)}`
    );

    // ── X4b: Admin Group Overview modal & all webmaster screens use shared resolver + full live metadata + copy buttons ──
    const adminGroupsSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-groups.tsx"), "utf8");
    const groupDetailSrc = fs.readFileSync(path.join(appRoot, "src/pages/group-detail.tsx"), "utf8");
    const modalStart = adminGroupsSrc.indexOf('title="Group Overview"');
    const modalEnd = adminGroupsSrc.indexOf("</AdminModal>", modalStart);
    const modalBlock = modalStart !== -1 && modalEnd !== -1 ? adminGroupsSrc.slice(modalStart, modalEnd) : "";

    const modalChecks = {
      usesResolver: modalBlock.includes("resolvePersonFromMaps") || modalBlock.includes("modalResolvedSubmitter"),
      noRawStaleName: !modalBlock.includes("viewGroup.submittedByName"),
      noRawStaleEmail: !modalBlock.includes("viewGroup.submittedByEmail"),
      showsDeletedReason: modalBlock.includes("deletedReason"),
      hasCopyUid: modalBlock.includes("Copy UID") || modalBlock.includes("copy-uid"),
      hasCopyJoinUrl: modalBlock.includes("Copy URL") || modalBlock.includes("Copy Link") || modalBlock.includes("copy-join-url"),
      showsStatus: modalBlock.includes("Group Status") || modalBlock.includes("Status:"),
      showsCreatedAndUpdated: modalBlock.includes("Created:") && modalBlock.includes("Updated:"),
      showsCategory: modalBlock.includes("Category:") || modalBlock.includes("categoryName"),
      showsTags: modalBlock.includes("Tags"),
      showsRules: modalBlock.includes("Rules"),
      showsMinAge: modalBlock.includes("Minimum Age") || modalBlock.includes("minimumAge"),
      showsReportCount: modalBlock.includes("Reports") || modalBlock.includes("reportCount"),
      usesScrollableAdminModal: adminGroupsSrc.includes("<AdminModal") && adminGroupsSrc.includes('title="Group Overview"'),
      csvUsesLiveEmail: adminGroupsSrc.includes("resolvedSubmitter.email"),
      inspectorUsesResolver: adminGroupsSrc.slice(adminGroupsSrc.indexOf('title="Submitter Identity & History"')).includes("resolvePersonFromMaps"),
      groupDetailLoadsLiveUser: groupDetailSrc.includes("getUserProfile(") && groupDetailSrc.includes("usersByUid"),
    };
    const allModalOk = Object.values(modalChecks).every(Boolean);
    check(
      allModalOk,
      "X4b: Group Overview modal, CSV export, Submitter Inspector, and Group Detail Ownership card all use live person-resolver + required fields & copy buttons",
      Object.entries(modalChecks).filter(([, v]) => !v).map(([k]) => k).join(", ")
    );
  } finally {
    for (const f of tmpFiles) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }

  console.log(`\nX0–X4 Verification Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
