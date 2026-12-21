/**
 * LINKCLOUD — Z0–Z7 TECHNICAL SEO, PERFORMANCE, ACCESSIBILITY & SECURITY HEADERS SUITE
 *
 * Offline mocked verification only (zero live network, zero live Firebase/GSC/PageSpeed calls).
 * Note: Accessibility checks here are static token/contrast math + DOM checks (NOT axe/Lighthouse).
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const esbuild = require("esbuild");

const REPO_ROOT = path.resolve(__dirname, "..");
const APP_ROOT = path.join(REPO_ROOT, "artifacts/linkcloud");

function loadTs(relPath, extraGlobals = {}) {
  const fullPath = path.resolve(APP_ROOT, relPath);
  const res = esbuild.buildSync({
    entryPoints: [fullPath],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    loader: { ".json": "json" },
  });
  const mod = { exports: {} };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    require,
    console,
    process,
    Buffer,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    Response,
    Request,
    Headers,
    fetch: () => Promise.reject(new Error("offline test sandbox")),
    AbortController,
    setTimeout,
    clearTimeout,
    Date,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Math,
    ...extraGlobals,
  };
  vm.runInNewContext(res.outputFiles[0].text, sandbox, { filename: fullPath });
  return mod.exports;
}

// HSL -> RGB -> relative luminance -> WCAG contrast ratio
function hslToRgb(h, s, l) {
  s /= 100;
  l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [255 * f(0), 255 * f(8), 255 * f(4)];
}
function relLum([r, g, b]) {
  const c = [r, g, b].map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrastRatio(hslA, hslB) {
  const l1 = relLum(hslToRgb(...hslA));
  const l2 = relLum(hslToRgb(...hslB));
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}
function extractTokenHsl(cssBlock, token) {
  const m = cssBlock.match(new RegExp(`--${token}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`));
  if (!m) throw new Error(`Token --${token} not found`);
  return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])];
}

let total = 0;
let passed = 0;
async function test(name, fn) {
  total++;
  try {
    await fn();
    passed++;
    console.log(`[PASS] #${total} ${name}`);
  } catch (err) {
    console.error(`[FAIL] #${total} ${name}: ${err.message}`);
  }
}

async function main() {
  console.log("==================================================================");
  console.log("  LINKCLOUD — Z1–Z7 SEO, PERF, A11Y & SECURITY HEADERS SUITE     ");
  console.log("==================================================================");

  const edgeSeo = loadTs("src/lib/edge-seo.ts");
  const headCore = loadTs("src/lib/seo-head-core.ts");
  const seoBuilder = loadTs("src/lib/seo-builder.ts");
  const cloudinary = loadTs("src/lib/cloudinary.ts");
  const secHeaders = loadTs("src/lib/security-headers.ts");
  const resetManifest = loadTs("src/lib/reset-manifest.ts");
  const middleware = loadTs("functions/_middleware.ts");
  const indexHtml = fs.readFileSync(path.join(APP_ROOT, "index.html"), "utf8");
  const indexCss = fs.readFileSync(path.join(APP_ROOT, "src/index.css"), "utf8");

  const mockCategories = [
    { id: "tech", slug: "technology", name: "Technology", enabled: true },
    { id: "jobs", slug: "jobs", name: "Jobs & Careers", enabled: true },
  ];
  const mockPlatforms = [
    { id: "wa", slug: "whatsapp", name: "WhatsApp", enabled: true },
    { id: "tg", slug: "telegram", name: "Telegram", enabled: true },
  ];
  const mockStates = [
    { id: "mh", slug: "maharashtra", name: "Maharashtra", enabled: true },
  ];
  const mockGroups = [
    {
      id: "grp1",
      name: "Pune Builders",
      platform: "WhatsApp",
      categoryId: "tech",
      categoryName: "Technology",
      state: "Maharashtra",
      status: "approved",
      hidden: false,
      description: "Moderated community for software builders in Pune.",
      updatedAt: "2026-12-01T10:00:00.000Z",
    },
    {
      id: "grp2",
      name: "Mumbai Careers",
      platform: "Telegram",
      categoryId: "jobs",
      categoryName: "Jobs & Careers",
      state: "Maharashtra",
      status: "approved",
      hidden: false,
      description: "Job alerts and career discussions across Mumbai.",
      updatedAt: "2026-12-02T10:00:00.000Z",
    },
  ];
  const mockFaqs = [
    { question: "How do I submit a group?", answer: "Sign in and open the Submit Group page.", enabled: true },
  ];

  // Z1: Homepage Indexing Signals
  await test("Z1.1: Homepage edge HTML emits 1 H1, unique title/description/canonical, index,follow & real internal links", () => {
    const built = edgeSeo.buildEdgeSeoForRequest({
      requestUrl: "https://community-link-hub.pages.dev/",
      categories: mockCategories,
      platforms: mockPlatforms,
      states: mockStates,
      recentGroups: mockGroups,
      faqs: mockFaqs,
    });
    assert.strictEqual(built.status, 200);
    assert.strictEqual(built.head.robots, "index, follow");
    assert.strictEqual(built.head.canonicalUrl, "https://community-link-hub.pages.dev/");
    const html = edgeSeo.injectEdgeSeoIntoHtml(indexHtml, { head: built.head, fallbackHtml: built.fallbackHtml });
    assert.strictEqual((html.match(/<title\b/gi) || []).length, 1, "Expected exactly 1 <title>");
    assert.strictEqual((html.match(/<link\b[^>]*rel="canonical"/gi) || []).length, 1, "Expected exactly 1 canonical");
    assert.strictEqual((html.match(/<h1\b/gi) || []).length, 1, "Expected exactly 1 <h1> in fallback HTML");
    assert(html.includes('href="/groups"'), "Missing /groups link");
    assert(html.includes('href="/category/technology"'), "Missing category link");
    assert(html.includes('href="/platform/whatsapp"'), "Missing platform link");
    assert(html.includes('href="/groups/grp1"'), "Missing group detail link");
    assert(html.includes('href="/about"') && html.includes('href="/faq"') && html.includes('href="/help"') && html.includes('href="/contact"'));
  });

  await test("Z1.2: Sitemap uses canonical host, excludes private routes & uses real lastmod only", async () => {
    const storage = {
      getDoc: async (p) => (p === "settings/site" ? { allowIndexing: true } : null),
      listCollection: async (col) => {
        if (col === "categories") return mockCategories;
        if (col === "platforms") return mockPlatforms;
        if (col === "states") return mockStates;
        if (col === "cms_pages") return [{ id: "about", slug: "about", status: "published", enabled: true, publicVisible: true, updatedAt: "2026-11-15T00:00:00Z" }];
        return [];
      },
      queryApprovedGroups: async () => [
        ...mockGroups,
        { id: "grpNoDate", name: "No Date Group", platform: "WhatsApp", status: "approved", hidden: false },
      ],
      queryDisabledLocations: async () => ({ states: [], districts: [], cities: [] }),
    };
    const res = await seoBuilder.buildDynamicSitemapResult(storage, { requestUrl: "https://community-link-hub.pages.dev/sitemap.xml" });
    assert(res.xml.includes("<loc>https://community-link-hub.pages.dev/</loc>"));
    assert(res.xml.includes("<loc>https://community-link-hub.pages.dev/groups/grp1</loc>"));
    assert(res.xml.includes("<lastmod>2026-12-01</lastmod>"));
    assert(!res.xml.includes("/login") && !res.xml.includes("/webmaster") && !res.xml.includes("/submit"));
    const noDateBlock = res.xml.match(/<url>\s*<loc>[^<]*grpNoDate<\/loc>[\s\S]*?<\/url>/);
    assert(noDateBlock && !noDateBlock[0].includes("<lastmod>"), "Must not fabricate lastmod when document has no timestamp");
  });

  // Z2: Google Site Verification Meta Tag
  await test("Z2.1: google-site-verification emitted exactly once from setting, never duplicated or altered", () => {
    const dirtyBase = indexHtml.replace(
      "</head>",
      '    <meta name="google-site-verification" content="old-stale-value" />\n  </head>'
    );
    const built = edgeSeo.buildEdgeSeoForRequest({
      requestUrl: "https://community-link-hub.pages.dev/",
      rawSettings: { googleSiteVerification: "sample-token-from-setting-123" },
      envGoogleSiteVerification: "env-fallback-456",
    });
    assert.strictEqual(built.head.googleSiteVerification, "sample-token-from-setting-123");
    const html = edgeSeo.injectEdgeSeoIntoHtml(dirtyBase, { head: built.head, fallbackHtml: built.fallbackHtml });
    const matches = html.match(/<meta\b[^>]*name="google-site-verification"[^>]*>/gi) || [];
    assert.strictEqual(matches.length, 1, `Expected 1 verification meta tag, got ${matches.length}`);
    assert(matches[0].includes('content="sample-token-from-setting-123"'));
  });

  await test("Z2.2: env GOOGLE_SITE_VERIFICATION used as fallback when setting empty; absent emits zero tags", () => {
    const withEnv = edgeSeo.buildEdgeSeoForRequest({
      requestUrl: "https://community-link-hub.pages.dev/",
      rawSettings: { googleSiteVerification: "" },
      envGoogleSiteVerification: "env-only-token-789",
    });
    const htmlEnv = edgeSeo.injectEdgeSeoIntoHtml(indexHtml, { head: withEnv.head });
    assert.strictEqual((htmlEnv.match(/name="google-site-verification"/gi) || []).length, 1);
    assert(htmlEnv.includes('content="env-only-token-789"'));

    const empty = edgeSeo.buildEdgeSeoForRequest({
      requestUrl: "https://community-link-hub.pages.dev/",
      rawSettings: { googleSiteVerification: "" },
    });
    const htmlEmpty = edgeSeo.injectEdgeSeoIntoHtml(indexHtml, { head: empty.head });
    assert.strictEqual((htmlEmpty.match(/name="google-site-verification"/gi) || []).length, 0);
  });

  await test("Z2.3: googleSiteVerification is protected from Restore Default reset", () => {
    assert(
      Array.isArray(resetManifest.TIER3_PROTECTED_SITE_SETTINGS_KEYS) &&
        resetManifest.TIER3_PROTECTED_SITE_SETTINGS_KEYS.includes("googleSiteVerification"),
      "googleSiteVerification must be in TIER3_PROTECTED_SITE_SETTINGS_KEYS"
    );
    assert.strictEqual(resetManifest.isProtectedTier3Field("googleSiteVerification"), true);
  });

  // Z3: /llms.txt & Real 404 for Missing Static Files (NO ARD)
  await test("Z3.1: /llms.txt exists, is truthful Markdown, links key pages & has zero ARD references", () => {
    const appLlms = fs.readFileSync(path.join(APP_ROOT, "public/llms.txt"), "utf8");
    const rootLlms = fs.readFileSync(path.join(REPO_ROOT, "public/llms.txt"), "utf8");
    assert.strictEqual(appLlms, rootLlms, "Root and app llms.txt must match");
    assert(appLlms.startsWith("# LinkCloud"));
    for (const p of ["/groups", "/submit", "/about", "/faq", "/help", "/contact", "/sitemap.xml"]) {
      assert(appLlms.includes(p), `llms.txt missing ${p}`);
    }
    assert(!/ard\.json|agentmap|rel=["']ard["']|guaranteed|#1|100% verified/i.test(appLlms), "llms.txt contains forbidden ARD or unverifiable claim");
    assert(!/ard\.json|agentmap|rel=["']ard["']/i.test(indexHtml), "index.html must not advertise ARD manifest");
  });

  await test("Z3.2: _routes.json excludes /llms.txt and robots.txt allows /llms.txt", () => {
    const appRoutes = JSON.parse(fs.readFileSync(path.join(APP_ROOT, "public/_routes.json"), "utf8"));
    const rootRoutes = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "public/_routes.json"), "utf8"));
    assert.deepStrictEqual(appRoutes, rootRoutes);
    assert(appRoutes.exclude.includes("/llms.txt"), "_routes.json must exclude /llms.txt");
    const robotsStatic = fs.readFileSync(path.join(APP_ROOT, "public/robots.txt"), "utf8");
    const robotsGen = seoBuilder.buildStaticRobotsResult({ requestUrl: "https://community-link-hub.pages.dev/robots.txt" }).txt;
    assert(robotsStatic.includes("Allow: /llms.txt"));
    assert(robotsGen.includes("Allow: /llms.txt"));
  });

  await test("Z3.3: Edge middleware returns real 404 text/plain for missing static files (incl. /.well-known/ard.json) even under SPA HTML fallback", async () => {
    const fakeAssets = {
      fetch: async (req) => {
        const p = new URL(typeof req === "string" ? req : req.url).pathname;
        if (p === "/llms.txt") {
          return new Response("# LinkCloud\n", { status: 200, headers: { "Content-Type": "text/plain" } });
        }
        if (p === "/index.html") {
          return new Response(indexHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
        }
        // Simulate Cloudflare Pages SPA fallback returning 200 index.html for missing static files!
        return new Response(indexHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
      },
    };
    const fakeStorage = {
      getDoc: async () => null,
      listCollection: async () => [],
      queryApprovedGroups: async () => [],
      queryDisabledLocations: async () => ({ states: [], districts: [], cities: [] }),
    };

    for (const missing of ["/.well-known/ard.json", "/ai-catalog.json", "/does-not-exist.txt", "/missing.xml"]) {
      const res = await middleware.handleEdgeMiddlewareRequest(
        new Request(`https://community-link-hub.pages.dev${missing}`),
        { ASSETS: fakeAssets },
        async () => new Response(indexHtml, { status: 200, headers: { "Content-Type": "text/html" } }),
        fakeStorage
      );
      assert.strictEqual(res.status, 404, `Expected 404 for ${missing}, got ${res.status}`);
      assert((res.headers.get("Content-Type") || "").includes("text/plain"), `Expected text/plain 404 for ${missing}`);
      assert(!(await res.text()).includes("<html"), `Must not return SPA HTML for ${missing}`);
    }

    const llmsRes = await middleware.handleEdgeMiddlewareRequest(
      new Request("https://community-link-hub.pages.dev/llms.txt"),
      { ASSETS: fakeAssets },
      async () => new Response("nope", { status: 404 }),
      fakeStorage
    );
    assert.strictEqual(llmsRes.status, 200);
    assert((llmsRes.headers.get("Content-Type") || "").includes("text/plain"));
  });

  // Z4: Performance
  await test("Z4.1: Cloudinary helper rewrites existing c_limit transforms to exact 1x/2x display size with c_fill, f_auto, q_auto", () => {
    const oldUrl = "https://res.cloudinary.com/demo/image/upload/c_limit,w_800,q_auto,f_auto/v1700000000/linkcloud/logos/sample.jpg";
    const props = cloudinary.buildResponsiveCloudinaryImageProps(oldUrl, 56, 56, { sizes: "56px" });
    assert.strictEqual(props.width, 56);
    assert.strictEqual(props.height, 56);
    assert(props.src.includes("c_fill,w_112,h_112,g_auto,q_auto,f_auto/v1700000000/linkcloud/logos/sample.jpg"), `Unexpected src: ${props.src}`);
    assert(props.srcSet.includes("c_fill,w_56,h_56,g_auto,q_auto,f_auto/"), "Missing 1x srcset");
    assert(props.srcSet.includes("c_fill,w_112,h_112,g_auto,q_auto,f_auto/"), "Missing 2x srcset");
    assert.strictEqual(props.sizes, "56px");

    const external = "https://example.org/logo.png";
    assert.strictEqual(cloudinary.buildResponsiveCloudinaryImageProps(external, 56, 56).src, external);
  });

  await test("Z4.2: Google Fonts non-blocking preload+swap, reduced weights & composited shimmer animation", () => {
    assert(indexHtml.includes('rel="preload" as="style"'), "Google Fonts must use preload");
    assert(indexHtml.includes("display=swap"), "Google Fonts must use display=swap");
    assert(indexHtml.includes("<noscript>"), "Google Fonts needs noscript fallback");
    assert(!indexHtml.includes(":wght@400;500;600;700;800"), "Should trim unused font weights");
    assert(!indexCss.includes("background-position: -200% 0"), "Shimmer must not animate background-position");
    assert(indexCss.includes("transform: translateX(-100%)") && indexCss.includes("prefers-reduced-motion: reduce"));
  });

  await test("Z4.3: Firebase Auth defers eager popupRedirectResolver on anonymous public routes", () => {
    const fbSrc = fs.readFileSync(path.join(APP_ROOT, "src/lib/firebase.ts"), "utf8");
    const authSrc = fs.readFileSync(path.join(APP_ROOT, "src/lib/auth.ts"), "utf8");
    assert(fbSrc.includes("hasStoredSession") && fbSrc.includes("shouldAttachEagerResolver"));
    assert(authSrc.includes("signInWithPopup(auth, googleProvider, browserPopupRedirectResolver)"));
  });

  // Z5: Contrast Ratios
  await test("Z5.1: Light & dark semantic tokens pass WCAG AA (>=4.5:1) contrast checks", () => {
    const lightBlock = indexCss.slice(indexCss.indexOf(":root {"), indexCss.indexOf(".dark {"));
    const darkBlock = indexCss.slice(indexCss.indexOf(".dark {"), indexCss.indexOf("@layer base"));
    const checks = [
      ["light fg/bg", extractTokenHsl(lightBlock, "foreground"), extractTokenHsl(lightBlock, "background"), 4.5],
      ["light muted-fg/bg", extractTokenHsl(lightBlock, "muted-foreground"), extractTokenHsl(lightBlock, "background"), 4.5],
      ["light primary-fg/primary", extractTokenHsl(lightBlock, "primary-foreground"), extractTokenHsl(lightBlock, "primary"), 4.5],
      ["light destructive-fg/destructive", extractTokenHsl(lightBlock, "destructive-foreground"), extractTokenHsl(lightBlock, "destructive"), 4.5],
      ["light success-fg/success", extractTokenHsl(lightBlock, "success-foreground"), extractTokenHsl(lightBlock, "success"), 4.5],
      ["light info-fg/info", extractTokenHsl(lightBlock, "info-foreground"), extractTokenHsl(lightBlock, "info"), 4.5],
      ["dark fg/bg", extractTokenHsl(darkBlock, "foreground"), extractTokenHsl(darkBlock, "background"), 4.5],
      ["dark muted-fg/bg", extractTokenHsl(darkBlock, "muted-foreground"), extractTokenHsl(darkBlock, "background"), 4.5],
      ["dark destructive-fg/destructive", extractTokenHsl(darkBlock, "destructive-foreground"), extractTokenHsl(darkBlock, "destructive"), 4.5],
    ];
    for (const [label, a, b, min] of checks) {
      const ratio = contrastRatio(a, b);
      assert(ratio >= min, `${label} contrast ${ratio.toFixed(2)}:1 < ${min}:1`);
    }
  });

  // Z6: Security Headers
  await test("Z6.1: Edge documents emit unified security headers & Report-Only CSP (no enforced CSP, no fake HSTS preload)", () => {
    const home = edgeSeo.buildEdgeSeoForRequest({ requestUrl: "https://community-link-hub.pages.dev/" });
    assert.strictEqual(home.headers["X-Content-Type-Options"], "nosniff");
    assert.strictEqual(home.headers["X-Frame-Options"], "SAMEORIGIN");
    assert.strictEqual(home.headers["Referrer-Policy"], "strict-origin-when-cross-origin");
    assert.strictEqual(home.headers["Cross-Origin-Opener-Policy"], "same-origin-allow-popups");
    assert(home.headers["Permissions-Policy"]);
    assert(home.headers["Content-Security-Policy-Report-Only"]);
    assert.strictEqual(home.headers["Content-Security-Policy"], undefined, "Must ship Report-Only CSP only");
    assert.strictEqual(home.headers["Strict-Transport-Security"], undefined, "Do not duplicate/claim HSTS preload on pages.dev");

    const acct = edgeSeo.buildEdgeSeoForRequest({ requestUrl: "https://community-link-hub.pages.dev/acctmgmt" });
    assert.strictEqual(acct.headers["Referrer-Policy"], "no-referrer");

    const renderedHeaders = secHeaders.renderCloudflareHeadersFile();
    assert.strictEqual(fs.readFileSync(path.join(APP_ROOT, "public/_headers"), "utf8"), renderedHeaders);
    assert.strictEqual(fs.readFileSync(path.join(REPO_ROOT, "public/_headers"), "utf8"), renderedHeaders);
  });

  // Z7: Structured Data Validation
  await test("Z7.1: All JSON-LD blocks are valid schema.org JSON with zero invented ratings/reviews/business claims", () => {
    const routes = [
      { requestUrl: "https://community-link-hub.pages.dev/", categories: mockCategories, platforms: mockPlatforms, states: mockStates, recentGroups: mockGroups, faqs: mockFaqs },
      { requestUrl: "https://community-link-hub.pages.dev/groups", categories: mockCategories, platforms: mockPlatforms, states: mockStates, recentGroups: mockGroups },
      { requestUrl: "https://community-link-hub.pages.dev/groups/grp1", categories: mockCategories, group: mockGroups[0] },
      { requestUrl: "https://community-link-hub.pages.dev/faq", cmsPage: { slug: "faq", status: "published", enabled: true, publicVisible: true, title: "FAQ" }, faqs: mockFaqs },
      { requestUrl: "https://community-link-hub.pages.dev/contact" },
    ];
    for (const r of routes) {
      const built = edgeSeo.buildEdgeSeoForRequest(r);
      const html = edgeSeo.injectEdgeSeoIntoHtml(indexHtml, { head: built.head, fallbackHtml: built.fallbackHtml });
      const ldMatches = Array.from(html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi));
      assert(ldMatches.length >= 1, `Expected JSON-LD on ${r.requestUrl}`);
      for (const m of ldMatches) {
        const parsed = JSON.parse(m[1]);
        assert.strictEqual(parsed["@context"], "https://schema.org");
        const raw = m[1];
        assert(!/AggregateRating|ratingValue|reviewCount|LocalBusiness|"Review"/i.test(raw), `Invented schema found on ${r.requestUrl}`);
      }
    }
  });

  console.log("\n==================================================================");
  console.log(`Z1–Z7 SUITE: ${passed}/${total} PASSED (${total - passed} FAILED)`);
  console.log("==================================================================");
  if (passed !== total) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
