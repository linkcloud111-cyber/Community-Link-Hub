const fs = require("fs");
const http = require("http");
const path = require("path");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD EDGE SEO MIDDLEWARE & REAL 404 VERIFICATION SUITE ===");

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

function makeMockStorage(overrides = {}) {
  const defaultSettings = {
    siteName: "LinkCloud",
    siteTagline: "India's Community Hub",
    siteDescription: "Discover moderated WhatsApp, Telegram, Discord, and regional communities across India.",
    canonicalUrl: "https://community-link-hub.pages.dev",
    allowIndexing: true,
    maintenanceMode: false,
    publicDirectoryEnabled: true,
    contactFormEnabled: true,
    complaintSystemEnabled: true,
    googleSiteVerification: "gsc-test-token-123",
  };

  const categories = [
    { id: "cat_tech", slug: "technology", name: "Technology", enabled: true },
    { id: "cat_jobs", slug: "jobs", name: "Jobs & Careers", enabled: true },
    { id: "cat_dis", slug: "hidden-cat", name: "Disabled Category", enabled: false },
  ];

  const platforms = [
    { id: "plat_tg", slug: "telegram", name: "Telegram", enabled: true, displayOrder: 1 },
    { id: "plat_wa", slug: "whatsapp", name: "WhatsApp", enabled: true, displayOrder: 2 },
    { id: "plat_dc", slug: "discord", name: "Discord", enabled: false, displayOrder: 3 },
  ];

  const states = [
    { id: "st_ka", slug: "karnataka", name: "Karnataka", enabled: true, displayOrder: 1 },
    { id: "st_mh", slug: "maharashtra", name: "Maharashtra", enabled: true, displayOrder: 2 },
  ];

  const districts = [
    { id: "dist_blr", slug: "bengaluru-urban", name: "Bengaluru Urban", stateId: "st_ka", stateName: "Karnataka", enabled: true },
  ];

  const groups = [
    {
      id: "grp_approved_1",
      name: "India Developers Network",
      platform: "Telegram",
      categoryId: "cat_tech",
      categoryName: "Technology",
      language: "English",
      state: "Karnataka",
      district: "Bengaluru Urban",
      description: "Active community for software engineers across India.\n\nNo spam allowed.",
      rules: "Stay respectful and share helpful developer resources.",
      status: "approved",
      hidden: false,
      linkStatus: "active",
      logoUrl: "https://cdn.example.com/grp1.png",
    },
    {
      id: "grp_approved_2",
      name: "Python India Hub",
      platform: "Telegram",
      categoryId: "cat_tech",
      categoryName: "Technology",
      language: "English",
      state: "Karnataka",
      district: "Bengaluru Urban",
      description: "Python developers group in India.",
      status: "approved",
      hidden: false,
      linkStatus: "active",
    },
    {
      id: "grp_pending_1",
      name: "Pending Group",
      platform: "WhatsApp",
      status: "pending",
      hidden: false,
      linkStatus: "active",
    },
    {
      id: "grp_hidden_1",
      name: "Hidden Group",
      platform: "WhatsApp",
      status: "approved",
      hidden: true,
      linkStatus: "active",
    },
    {
      id: "grp_inactive_1",
      name: "Inactive Group",
      platform: "Discord",
      status: "approved",
      hidden: false,
      linkStatus: "inactive",
    },
    {
      id: "grp_xss_1",
      name: 'Group </script><script>alert(1)</script> & "Quotes"',
      platform: "Telegram",
      categoryId: "cat_tech",
      categoryName: "Technology",
      state: "Karnataka",
      district: "Bengaluru Urban",
      description: 'Test </script> payload in description',
      status: "approved",
      hidden: false,
      linkStatus: "active",
    },
    {
      id: "grp_jobs_1",
      name: "India Tech Jobs 1",
      platform: "WhatsApp",
      categoryId: "cat_jobs",
      categoryName: "Jobs & Careers",
      status: "approved",
      hidden: false,
      linkStatus: "active",
    },
  ];

  const cmsPages = {
    about: {
      slug: "about",
      status: "published",
      enabled: true,
      publicVisible: true,
      title: "About LinkCloud",
      subtitle: "Community Directory Overview",
      description: "Learn how LinkCloud moderates public Indian messaging groups.",
      blocks: [
        { id: "b1", type: "paragraph", heading: "Mission", text: "Helping visitors discover moderated communities." },
      ],
      seo: { seoTitle: "About LinkCloud — Official Directory", seoDescription: "How LinkCloud curates public communities." },
    },
    privacy: {
      slug: "privacy",
      status: "draft",
      enabled: true,
      publicVisible: true,
      title: "Draft Privacy Policy",
      description: "Internal unreviewed legal draft text.",
      blocks: [{ id: "p1", type: "paragraph", text: "SECRET DRAFT COPY" }],
    },
    faq: {
      slug: "faq",
      status: "published",
      enabled: true,
      publicVisible: true,
      title: "Frequently Asked Questions",
      description: "Answers about using LinkCloud safely.",
      blocks: [],
    },
  };

  const faqs = [
    { id: "f1", question: "Is LinkCloud free?", answer: "Yes, browsing and submitting is free.", enabled: true, status: "published" },
    { id: "f2", question: "Draft Question?", answer: "Should not appear publicly.", enabled: true, status: "draft" },
  ];

  return {
    async getDoc(docPath) {
      if (overrides.getDoc) return overrides.getDoc(docPath);
      if (docPath === "settings/site") return defaultSettings;
      if (docPath.startsWith("groups/")) {
        const id = decodeURIComponent(docPath.slice("groups/".length));
        return groups.find((g) => g.id === id) || null;
      }
      if (docPath.startsWith("cms_pages/")) {
        const slug = docPath.slice("cms_pages/".length);
        return cmsPages[slug] || null;
      }
      return null;
    },
    async listCollection(col) {
      if (overrides.listCollection) return overrides.listCollection(col);
      if (col === "categories") return categories;
      if (col === "platforms") return platforms;
      if (col === "states") return states;
      if (col === "districts") return districts;
      if (col === "faqs") return faqs;
      if (col === "groups") return groups.filter((g) => g.status === "approved");
      return [];
    },
    async queryApprovedGroups() {
      if (overrides.queryApprovedGroups) return overrides.queryApprovedGroups();
      return groups.filter((g) => g.status === "approved");
    },
    async queryDisabledLocations() {
      if (overrides.queryDisabledLocations) return overrides.queryDisabledLocations();
      return { states: [], districts: [], cities: [] };
    },
  };
}

async function run() {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const tmpFiles = [];

  try {
    // 1. Static source verification: NO HTMLRewriter used anywhere
    const mwSrc = fs.readFileSync(path.join(appRoot, "functions/_middleware.ts"), "utf8");
    const edgeSeoSrc = fs.readFileSync(path.join(appRoot, "src/lib/edge-seo.ts"), "utf8");
    check(
      !mwSrc.includes("HTMLRewriter") && !edgeSeoSrc.includes("HTMLRewriter"),
      "1. Edge SSR uses pure string-based isomorphic injector (zero HTMLRewriter dependency)"
    );

    // 2. Bundle functions/_middleware.ts and dist/index.html fixture
    const mwTmp = path.join(repoRoot, `.tmp-edge-mw-${Date.now()}.cjs`);
    tmpFiles.push(mwTmp);
    await esbuild.build({
      entryPoints: [path.join(appRoot, "functions/_middleware.ts")],
      outfile: mwTmp,
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node20",
    });
    const mw = require(mwTmp);

    const baseIndexHtml = fs.readFileSync(path.join(appRoot, "dist/index.html"), "utf8");
    const makeEnv = () => ({
      ASSETS: {
        async fetch(req) {
          const u = typeof req === "string" ? req : req.url;
          if (u.endsWith("/index.html")) {
            return new Response(baseIndexHtml, {
              status: 200,
              headers: { "Content-Type": "text/html; charset=utf-8" },
            });
          }
          return new Response("Not Found", { status: 404 });
        },
      },
    });
    const nextPassthrough = async () =>
      new Response("NEXT_CALLED", { status: 200, headers: { "X-Passed-Through": "1" } });

    const mockStorage = makeMockStorage();

    // 3. Home `/` edge SSR HTML: H1, canonical, GSC meta, JSON-LD, category + approved group links, zero unapproved/linkcloud.in
    {
      const res = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/", { headers: { Accept: "text/html" } }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const html = await res.text();
      const bootMatch = html.match(/<script[^>]*id="lc-initial-state"[^>]*>([\s\S]*?)<\/script>/i);
      const bootJson = bootMatch ? JSON.parse(bootMatch[1]) : null;
      const fallbackTag = html.match(/<[^>]*data-lc-ssr-fallback="1"[^>]*>/i)?.[0] || "";
      check(
        res.status === 200 &&
          html.includes("<title>") &&
          (html.match(/<title\b/gi) || []).length === 1 &&
          (html.match(/<link\b[^>]*rel=["']canonical["']/gi) || []).length === 1 &&
          html.includes('href="https://community-link-hub.pages.dev/"') &&
          html.includes('name="google-site-verification" content="gsc-test-token-123"') &&
          html.includes('id="linkcloud-global-jsonld"') &&
          html.includes("<h1>") &&
          html.includes("/groups/grp_approved_1") &&
          html.includes('href="/category/technology"') &&
          html.includes('href="/platform/telegram"') &&
          !html.includes("/groups?category=") &&
          !html.includes("grp_hidden_1") &&
          !html.includes("grp_pending_1") &&
          !html.includes("grp_inactive_1") &&
          !html.includes("linkcloud.in") &&
          !html.includes("28 states") &&
          fallbackTag.includes("clip:rect(0,0,0,0)") &&
          !fallbackTag.includes("display:none") &&
          Boolean(bootJson && bootJson.hasSettings === true && bootJson.themePolicy?.mode === "system" && bootJson.themePolicy?.locked === false),
        "2. GET / returns HTTP 200 with canonical, GSC meta, JSON-LD, sr-only H1 fallback, #lc-initial-state bootstrap (system unlocked), clean links, and zero pending/hidden/linkcloud.in/28 states",
        `boot=${Boolean(bootJson)} hasSettings=${bootJson?.hasSettings} policy=${JSON.stringify(bootJson?.themePolicy)} fallback=${fallbackTag.slice(0, 140)}`
      );
    }

    // 4. Approved Group Detail `/groups/grp_approved_1`: HTTP 200, group title, single-line description, WebPage+BreadcrumbList JSON-LD
    {
      const res = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/groups/grp_approved_1", {
          headers: { Accept: "text/html" },
        }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const html = await res.text();
      check(
        res.status === 200 &&
          html.includes("India Developers Network - Join Telegram") &&
          html.includes('href="https://community-link-hub.pages.dev/groups/grp_approved_1"') &&
          html.includes('"@type":"WebPage"') &&
          html.includes('"@type":"BreadcrumbList"') &&
          !html.includes("SocialMediaPosting") &&
          html.includes("<h1>India Developers Network</h1>"),
        "3. GET /groups/grp_approved_1 returns HTTP 200 with group-specific SEO metadata, H1, and WebPage + BreadcrumbList schema"
      );
    }

    // 5. Real HTTP 404 for unknown routes AND missing/pending/hidden/inactive groups
    {
      const urls = [
        "https://community-link-hub.pages.dev/non-existent-route-404",
        "https://community-link-hub.pages.dev/groups/does-not-exist",
        "https://community-link-hub.pages.dev/groups/grp_pending_1",
        "https://community-link-hub.pages.dev/groups/grp_hidden_1",
        "https://community-link-hub.pages.dev/groups/grp_inactive_1",
      ];
      const results = await Promise.all(
        urls.map(async (u) => {
          const r = await mw.handleEdgeMiddlewareRequest(
            new Request(u, { headers: { Accept: "text/html" } }),
            makeEnv(),
            nextPassthrough,
            mockStorage
          );
          const body = await r.text();
          return {
            url: u,
            status: r.status,
            xRobots: r.headers.get("X-Robots-Tag"),
            metaRobots: /name="robots"\s+content="([^"]+)"/i.exec(body)?.[1],
          };
        })
      );
      const allValid404 = results.every(
        (r) =>
          r.status === 404 &&
          r.xRobots === "noindex, nofollow" &&
          r.metaRobots === "noindex, nofollow"
      );
      check(
        allValid404,
        "4. Unknown paths and missing/pending/hidden/inactive /groups/:id return real HTTP 404 + X-Robots-Tag: noindex, nofollow",
        allValid404 ? undefined : JSON.stringify(results)
      );
    }

    // 6. Private routes + PARTB-02 Referrer-Policy: no-referrer on /acctmgmt
    {
      const dashRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/dashboard", { headers: { Accept: "text/html" } }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const dashBody = await dashRes.text();

      const acctRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/acctmgmt?mode=verifyEmail&oobCode=secret", {
          headers: { Accept: "text/html" },
        }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const acctBody = await acctRes.text();

      check(
        dashRes.status === 200 &&
          dashRes.headers.get("X-Robots-Tag") === "noindex, nofollow" &&
          dashRes.headers.get("Cache-Control") === "no-store" &&
          dashBody.includes('content="noindex, nofollow"') &&
          acctRes.status === 200 &&
          acctRes.headers.get("Referrer-Policy") === "no-referrer" &&
          acctRes.headers.get("X-Robots-Tag") === "noindex, nofollow" &&
          acctBody.includes('<meta name="referrer" content="no-referrer"'),
        "5. Private routes enforce noindex/no-store and /acctmgmt enforces Referrer-Policy: no-referrer + meta referrer"
      );
    }

    // 7. CMS /about published, /faq FAQPage schema (excluding drafts), /privacy unpublished draft withheld
    {
      const aboutRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/about", { headers: { Accept: "text/html" } }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const aboutHtml = await aboutRes.text();

      const faqRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/faq", { headers: { Accept: "text/html" } }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const faqHtml = await faqRes.text();

      const privRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/privacy", { headers: { Accept: "text/html" } }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const privHtml = await privRes.text();

      check(
        aboutRes.status === 200 &&
          aboutHtml.includes("About LinkCloud — Official Directory") &&
          aboutHtml.includes('content="index, follow"') &&
          faqRes.status === 200 &&
          faqHtml.includes('"@type":"FAQPage"') &&
          faqHtml.includes("Is LinkCloud free?") &&
          !faqHtml.includes("Draft Question?") &&
          privRes.status === 200 &&
          privHtml.includes('content="noindex, nofollow"') &&
          !privHtml.includes("SECRET DRAFT COPY"),
        "6. CMS edge SSR serves published SEO/FAQPage without draft leakage and sets noindex on unpublished CMS pages"
      );
    }

    // 8. Script XSS escaping inside JSON-LD & HTML attributes + HEAD empty body + Bypass passthrough
    {
      const xssRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/groups/grp_xss_1", {
          headers: { Accept: "text/html" },
        }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const xssHtml = await xssRes.text();

      const headRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/", {
          method: "HEAD",
          headers: { Accept: "text/html" },
        }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const headText = await headRes.text();

      const bypassUrls = [
        "https://community-link-hub.pages.dev/api/groups/submit",
        "https://community-link-hub.pages.dev/sitemap.xml",
        "https://community-link-hub.pages.dev/robots.txt",
        "https://community-link-hub.pages.dev/assets/index-123.js",
        "https://community-link-hub.pages.dev/favicon.svg",
      ];
      const bypassOk = (
        await Promise.all(
          bypassUrls.map(async (u) => {
            const r = await mw.handleEdgeMiddlewareRequest(
              new Request(u, { headers: { Accept: "text/html" } }),
              makeEnv(),
              nextPassthrough,
              mockStorage
            );
            return r.headers.get("X-Passed-Through") === "1";
          })
        )
      ).every(Boolean);

      check(
        xssRes.status === 200 &&
          !xssHtml.includes("</script><script>alert(1)</script>") &&
          xssHtml.includes("\\u003c/script\\u003e") &&
          headRes.status === 200 &&
          headText === "" &&
          bypassOk,
        "7. JSON-LD escapes </script> cleanly, HEAD returns empty body with 200 headers, and /api|/sitemap.xml|/robots.txt|static bypass cleanly"
      );
    }

    // 9. Fail-open guarantee on Firestore 429 / 504 outages (never 500, never false 404 on /groups/:id error)
    {
      const failingStorage = makeMockStorage({
        async getDoc() {
          throw new Error("429 RESOURCE_EXHAUSTED");
        },
        async listCollection() {
          throw new Error("504 TIMEOUT");
        },
        async queryApprovedGroups() {
          throw new Error("504 TIMEOUT");
        },
        async queryDisabledLocations() {
          throw new Error("504 TIMEOUT");
        },
      });

      const homeFailOpen = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/", { headers: { Accept: "text/html" } }),
        makeEnv(),
        nextPassthrough,
        failingStorage
      );
      const groupFailOpen = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/groups/grp_approved_1", {
          headers: { Accept: "text/html" },
        }),
        makeEnv(),
        nextPassthrough,
        failingStorage
      );

      const failHtml = await homeFailOpen.text();
      const failBootMatch = failHtml.match(/<script[^>]*id="lc-initial-state"[^>]*>([\s\S]*?)<\/script>/i);
      const failBoot = failBootMatch ? JSON.parse(failBootMatch[1]) : null;
      check(
        homeFailOpen.status === 200 &&
          groupFailOpen.status === 200 &&
          homeFailOpen.headers.get("Cache-Control") === "no-store" &&
          Boolean(failBoot && failBoot.hasSettings === false && failBoot.themePolicy?.mode === "system" && failBoot.themePolicy?.locked === false),
        "8. Middleware fails open with HTTP 200 SPA shell, no-store, and system/unlocked themePolicy when Firestore throws 429/504 (never returns 500 or false 404 or dark)",
        `status=${homeFailOpen.status}/${groupFailOpen.status} cc=${homeFailOpen.headers.get("Cache-Control")} boot=${JSON.stringify(failBoot?.themePolicy)} hasSettings=${failBoot?.hasSettings}`
      );
    }

    // 10. S4 Clean taxonomy landing routes + MIN_INDEXABLE_GROUPS=3 + /groups?category= canonicalization
    {
      const techRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/category/technology", {
          headers: { Accept: "text/html" },
        }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const techHtml = await techRes.text();

      const platRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/platform/telegram", {
          headers: { Accept: "text/html" },
        }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const platHtml = await platRes.text();

      const stateRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/state/karnataka", {
          headers: { Accept: "text/html" },
        }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const stateHtml = await stateRes.text();

      const distRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/district/bengaluru-urban", {
          headers: { Accept: "text/html" },
        }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const distHtml = await distRes.text();

      const thinJobsRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/category/jobs", {
          headers: { Accept: "text/html" },
        }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const thinJobsHtml = await thinJobsRes.text();

      const disCatRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/category/hidden-cat", {
          headers: { Accept: "text/html" },
        }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );

      const legacyQueryRes = await mw.handleEdgeMiddlewareRequest(
        new Request("https://community-link-hub.pages.dev/groups?category=technology", {
          headers: { Accept: "text/html" },
        }),
        makeEnv(),
        nextPassthrough,
        mockStorage
      );
      const legacyQueryHtml = await legacyQueryRes.text();

      check(
        techRes.status === 200 &&
          techHtml.includes('content="index, follow"') &&
          techHtml.includes('href="https://community-link-hub.pages.dev/category/technology"') &&
          techHtml.includes('"@type":"CollectionPage"') &&
          techHtml.includes('"@type":"ItemList"') &&
          platRes.status === 200 &&
          platHtml.includes('content="index, follow"') &&
          stateRes.status === 200 &&
          stateHtml.includes('content="index, follow"') &&
          distRes.status === 200 &&
          distHtml.includes('content="index, follow"') &&
          thinJobsRes.status === 200 &&
          thinJobsHtml.includes('content="noindex, follow"') &&
          thinJobsRes.headers.get("X-Robots-Tag") === "noindex, follow" &&
          disCatRes.status === 404 &&
          legacyQueryRes.status === 200 &&
          legacyQueryHtml.includes('content="noindex, follow"') &&
          legacyQueryHtml.includes('href="https://community-link-hub.pages.dev/category/technology"'),
        "10. S4 clean taxonomy routes (>=3 groups indexable w/ CollectionPage+ItemList, <3 noindex,follow, disabled 404, /groups?category= canonicalizes to /category/:slug)"
      );
    }

    // 10. Headless Chromium mount verification with edge-injected dist/index.html & zero live Firebase calls
    {
      let chromium;
      try {
        ({ chromium } = require("playwright-core"));
      } catch {
        chromium = null;
      }

      if (chromium) {
        const res = await mw.handleEdgeMiddlewareRequest(
          new Request("https://community-link-hub.pages.dev/", { headers: { Accept: "text/html" } }),
          makeEnv(),
          nextPassthrough,
          mockStorage
        );
        const ssrHtml = await res.text();
        const distDir = path.join(appRoot, "dist");
        const MIME_TYPES = {
          ".html": "text/html; charset=utf-8",
          ".js": "application/javascript; charset=utf-8",
          ".css": "text/css; charset=utf-8",
          ".svg": "image/svg+xml",
          ".png": "image/png",
          ".json": "application/json; charset=utf-8",
        };

        const server = http.createServer((req, resHttp) => {
          const urlPath = (req.url || "/").split("?")[0];
          if (urlPath === "/") {
            resHttp.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            resHttp.end(ssrHtml);
            return;
          }
          const fp = path.join(distDir, urlPath);
          if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
            const ext = path.extname(fp).toLowerCase();
            resHttp.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
            fs.createReadStream(fp).pipe(resHttp);
            return;
          }
          resHttp.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          resHttp.end(ssrHtml);
        });

        await new Promise((r) => server.listen(0, "127.0.0.1", r));
        const port = server.address().port;
        const execPath = [
          "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
          "/usr/bin/chromium",
          "/usr/bin/chromium-browser",
          "/usr/bin/google-chrome",
        ].find((p) => fs.existsSync(p));
        const browser = await chromium.launch({
          headless: true,
          ...(execPath ? { executablePath: execPath } : {}),
          args: ["--no-sandbox", "--disable-setuid-sandbox"],
        });
        try {
          const context = await browser.newContext();
          await context.addInitScript(() => {
            window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
              apiKey: "mock-local-test-api-key-only-00000",
              authDomain: "linkcloud-test-mock.firebaseapp.com",
              projectId: "linkcloud-test-mock",
            };
          });
          await context.route("**/*", (route) => {
            const u = route.request().url();
            if (u.startsWith(`http://127.0.0.1:${port}`)) {
              return route.continue();
            }
            if (u.includes("firestore.googleapis.com") || u.includes("identitytoolkit")) {
              return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
            }
            return route.abort();
          });
          const page = await context.newPage();
          const consoleErrors = [];
          page.on("pageerror", (e) => consoleErrors.push(e.message));
          page.on("console", (msg) => {
            if (msg.type() === "error" && msg.text().toLowerCase().includes("hydration")) {
              consoleErrors.push(msg.text());
            }
          });
          await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "domcontentloaded" });
          await page.waitForTimeout(1800);

          const postMountH1Count = await page.locator("h1").count();
          const ssrFallbackLeftover = await page.locator("[data-lc-ssr-fallback]").count();
          check(
            postMountH1Count >= 1 && ssrFallbackLeftover === 0 && consoleErrors.length === 0,
            "9. Chromium React mount cleanly replaces edge SSR fallback inside #root with zero hydration errors",
            consoleErrors.length ? consoleErrors.join(" | ") : `h1=${postMountH1Count}, fallback=${ssrFallbackLeftover}`
          );
        } finally {
          await browser.close();
          await new Promise((r) => server.close(r));
        }
      } else {
        console.log("[SKIP] playwright-core not installed; skipping Chromium mount verification");
      }
    }
  } finally {
    for (const f of tmpFiles) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }

  console.log(`\nEdge Middleware Test Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
