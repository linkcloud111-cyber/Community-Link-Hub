/**
 * H2 & H3 Verification Suite: Crawlable sr-only Pre-Hydration Shell,
 * Single-Source Hero Copy & Stats, Neutral Skeletons, and Zero Bootstrap PII Leakage.
 *
 * Mocked local network only. Zero live Firebase/Cloudflare/external calls.
 */
const fs = require("fs");
const http = require("http");
const path = require("path");
const esbuild = require("esbuild");
const { chromium } = require("playwright-core");

console.log("=== LINKCLOUD H2/H3 PRE-HYDRATION SHELL & SINGLE-SOURCE HERO SUITE ===");

const REPO_ROOT = path.resolve(__dirname, "..");
const APP_ROOT = path.join(REPO_ROOT, "artifacts/linkcloud");
const DIST_DIR = path.join(APP_ROOT, "dist");
const EXEC_PATH = [
  "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
].find((p) => fs.existsSync(p));

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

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

function makeRichStorage() {
  const platforms = Array.from({ length: 12 }, (_, i) => ({
    id: `plat_${i + 1}`,
    name: `Platform ${i + 1}`,
    slug: `platform-${i + 1}`,
    enabled: i < 10,
    status: i < 10 ? "active" : "disabled",
    displayOrder: i + 1,
    icon: "globe",
  }));
  const categories = Array.from({ length: 27 }, (_, i) => ({
    id: `cat_${i + 1}`,
    name: `Category ${i + 1}`,
    slug: `category-${i + 1}`,
    enabled: true,
    status: "active",
    displayOrder: i + 1,
    groupCount: 1,
    icon: "folder",
  }));
  const states = Array.from({ length: 36 }, (_, i) => ({
    id: `st_${i + 1}`,
    name: `State ${i + 1}`,
    slug: `state-${i + 1}`,
    enabled: true,
    status: "active",
    displayOrder: i + 1,
  }));
  const now = Date.now();
  const groups = Array.from({ length: 4 }, (_, i) => ({
    id: `grp_${i + 1}`,
    name: `Community ${i + 1}`,
    description: `Verified public community number ${i + 1}.`,
    platform: "Platform 1",
    categoryId: "cat_1",
    categoryName: "Category 1",
    state: "State 1",
    language: "English",
    joinUrl: `https://t.me/community_${i + 1}`,
    status: "approved",
    hidden: false,
    linkStatus: "active",
    featured: i < 2,
    trending: i >= 1,
    memberCount: 100 + i * 10,
    joinCount: 50 + i * 5,
    createdAt: new Date(now - i * 1000).toISOString(),
    submittedByEmail: "owner@private.test",
    submittedBy: "uid_secret_owner",
    submittedByName: "Private Owner",
  }));
  const faqs = [
    { id: "faq_1", question: "How does verification work?", answer: "Moderators review links before publishing.", enabled: true, status: "published", displayOrder: 1 },
  ];
  const settings = {
    siteName: "LinkCloud",
    siteTagline: "Custom Live Badge",
    heroTitle: "Custom Live Headline",
    heroSubtitle: "Verified group links across {states} states & UTs, {categories} categories and {platforms} platforms.",
    themePolicy: { mode: "system", locked: false },
    supportEmail: "secret@private.test",
    officialContactEmail: "office@private.test",
    blockedSubmissionEmails: ["blocked@private.test"],
    cloudinarySettings: { cloudName: "mycloud", apiKey: "secret-key-xyz" },
    emailQuotaSettings: { dailyLimit: 200 },
    footerDescription: "Custom live footer summary.",
    copyrightText: "© 2026 LinkCloud Custom.",
    heroSectionEnabled: true,
    featuredGroupsEnabled: true,
    popularGroupsEnabled: true,
    latestGroupsEnabled: true,
    popularCategoriesEnabled: true,
    popularPlatformsEnabled: true,
    faqSectionEnabled: true,
    footerEnabled: true,
  };
  return {
    async getDoc(p) {
      if (p === "settings/site") return settings;
      return null;
    },
    async listCollection(c) {
      if (c === "platforms") return platforms;
      if (c === "categories") return categories;
      if (c === "states") return states;
      if (c === "faqs") return faqs;
      if (c === "groups") return groups;
      return [];
    },
    async queryApprovedGroups() {
      return groups;
    },
    async queryDisabledLocations() {
      return { states: [], districts: [], cities: [] };
    },
  };
}

async function main() {
  const tmpMw = path.join(REPO_ROOT, `.tmp-h2h3-mw-${Date.now()}.cjs`);
  const tmpFmt = path.join(REPO_ROOT, `.tmp-h2h3-fmt-${Date.now()}.cjs`);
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
    await esbuild.build({
      entryPoints: [path.join(APP_ROOT, "src/lib/format.ts")],
      outfile: tmpFmt,
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node20",
    });
    const mw = require(tmpMw);
    const fmt = require(tmpFmt);
    const baseHtml = fs.readFileSync(path.join(DIST_DIR, "index.html"), "utf8");
    const makeEnv = () => ({
      ASSETS: {
        async fetch() {
          return new Response(baseHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
        },
      },
    });
    const nextFn = async () => new Response("NEXT", { status: 200 });

    // Render edge HTML with rich data (10 enabled / 2 disabled platforms, 27 cats, 36 states, 4 groups)
    const richRes = await mw.handleEdgeMiddlewareRequest(
      new Request("https://community-link-hub.pages.dev/", { headers: { Accept: "text/html" } }),
      makeEnv(),
      nextFn,
      makeRichStorage()
    );
    const richHtml = await richRes.text();

    // Render edge HTML with empty taxonomy/states (counts must be omitted, never fabricated)
    const emptyStatsStorage = makeRichStorage();
    const origList = emptyStatsStorage.listCollection.bind(emptyStatsStorage);
    emptyStatsStorage.listCollection = async (c) => (c === "platforms" || c === "states" || c === "categories" ? [] : origList(c));
    const emptyStatsRes = await mw.handleEdgeMiddlewareRequest(
      new Request("https://community-link-hub.pages.dev/", { headers: { Accept: "text/html" } }),
      makeEnv(),
      nextFn,
      emptyStatsStorage
    );
    const emptyStatsHtml = await emptyStatsRes.text();

    // Render edge HTML when settings/site has legacy hardcoded "28 states, 50+" subtitle
    const legacySubStorage = makeRichStorage();
    const origGet = legacySubStorage.getDoc.bind(legacySubStorage);
    legacySubStorage.getDoc = async (p) => {
      if (p === "settings/site") {
        const s = await origGet(p);
        return { ...s, heroSubtitle: "Browse verified WhatsApp groups across 28 states, 50+ categories, and multiple platforms." };
      }
      return origGet(p);
    };
    const legacySubRes = await mw.handleEdgeMiddlewareRequest(
      new Request("https://community-link-hub.pages.dev/", { headers: { Accept: "text/html" } }),
      makeEnv(),
      nextFn,
      legacySubStorage
    );
    const legacySubHtml = await legacySubRes.text();

    // Start local server serving either richHtml, emptyStatsHtml, legacySubHtml, or raw baseHtml
    server = http.createServer((req, res) => {
      const u = new URL(req.url || "/", "http://127.0.0.1");
      if (u.pathname === "/rich") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(richHtml);
      }
      if (u.pathname === "/empty-stats") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(emptyStatsHtml);
      }
      if (u.pathname === "/legacy-sub") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(legacySubHtml);
      }
      if (u.pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(u.searchParams.get("mode") === "rich" ? richHtml : baseHtml);
      }
      const fp = path.join(DIST_DIR, u.pathname);
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
        res.writeHead(200, { "Content-Type": MIME_TYPES[path.extname(fp)] || "application/octet-stream" });
        return fs.createReadStream(fp).pipe(res);
      }
      res.writeHead(404);
      res.end("Not Found");
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    browser = await chromium.launch({
      headless: true,
      ...(EXEC_PATH ? { executablePath: EXEC_PATH } : {}),
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    // H2-1: javaScriptEnabled: false inspection of sr-only pre-hydration fallback shell
    let ssrHero = null;
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/rich`, { waitUntil: "domcontentloaded" });
      ssrHero = await page.evaluate(() => {
        const el = document.querySelector('[data-lc-ssr-fallback="1"]');
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        const cs = window.getComputedStyle(el);
        return {
          w: rect.width,
          h: rect.height,
          display: cs.display,
          visibility: cs.visibility,
          clip: cs.clip,
          h1: (el.querySelector("h1")?.textContent || "").trim(),
          p: (el.querySelector("p")?.textContent || "").trim(),
          hasGroupsLink: Boolean(el.querySelector('a[href="/groups"]')),
          fullText: (el.textContent || "").trim(),
        };
      });
      check(
        Boolean(ssrHero) &&
          ssrHero.w <= 1 &&
          ssrHero.h <= 1 &&
          ssrHero.display !== "none" &&
          ssrHero.visibility !== "hidden" &&
          ssrHero.clip.includes("rect(0px, 0px, 0px, 0px)") &&
          ssrHero.hasGroupsLink &&
          ssrHero.h1 === "Custom Live Headline" &&
          ssrHero.p.includes("36 states & UTs, 27 categories and 10 platforms") &&
          !ssrHero.fullText.includes("28 states") &&
          !ssrHero.fullText.includes("50+") &&
          !ssrHero.fullText.includes("12 platforms"),
        "H2-1: Pre-hydration shell (JS off) is sr-only (<=1x1, not display:none), crawlable, contains custom H1 & real 10-platform count, zero legacy 28/50+/12",
        JSON.stringify(ssrHero)
      );

      // H2-2: Empty taxonomy/states omits counts (neutral sentence)
      await page.goto(`${baseUrl}/empty-stats`, { waitUntil: "domcontentloaded" });
      const emptyP = await page.evaluate(() => (document.querySelector('[data-lc-ssr-fallback="1"] p')?.textContent || "").trim());
      check(
        emptyP === fmt.NEUTRAL_HERO_SUBTITLE && !/\d/.test(emptyP),
        "H2-2: Pre-hydration shell omits numeric counts when taxonomy/states are missing",
        emptyP
      );

      // H2-3: Legacy "28 states, 50+" in DB is replaced with real live counts (36/27/10)
      await page.goto(`${baseUrl}/legacy-sub`, { waitUntil: "domcontentloaded" });
      const legP = await page.evaluate(() => (document.querySelector('[data-lc-ssr-fallback="1"] p')?.textContent || "").trim());
      check(
        !legP.includes("28 states") && !legP.includes("50+") && legP.includes("10 platforms"),
        "H2-3: Legacy '28 states, 50+' subtitle in settings is rewritten to real live counts",
        legP
      );
      await ctx.close();
    }

    // H3-1: Bootstrap JSON leaks ZERO secret/PII fields
    {
      const bootMatch = richHtml.match(/<script[^>]*id="lc-initial-state"[^>]*>([\s\S]*?)<\/script>/i);
      const rawJson = bootMatch ? bootMatch[1] : "";
      const forbidden = [
        "secret@private.test",
        "office@private.test",
        "owner@private.test",
        "blocked@private.test",
        "uid_secret_owner",
        "Private Owner",
        "cloudinarySettings",
        "secret-key-xyz",
        "emailQuotaSettings",
        "blockedSubmissionEmails",
      ];
      const leaked = forbidden.filter((tok) => rawJson.includes(tok));
      check(
        rawJson.length > 0 && leaked.length === 0,
        "H3-1: #lc-initial-state bootstrap leaks zero secrets, contact PII, or submitter PII",
        leaked.length ? `leaked=${JSON.stringify(leaked)}` : undefined
      );
    }

    // H3-2: Cold load (no edge snapshot, no localStorage, API/Firestore aborted) shows neutral skeletons, never default headline or wrong counts
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light" });
      await ctx.addInitScript(() => {
        window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
          apiKey: "mock-local-test-api-key-only-00000",
          authDomain: "linkcloud-test-mock.firebaseapp.com",
          projectId: "linkcloud-test-mock",
        };
        localStorage.clear();
      });
      await ctx.route("**/*", (route) => {
        const u = route.request().url();
        if (u.startsWith(`${baseUrl}/api/`)) return route.abort();
        if (u.startsWith(baseUrl)) return route.continue();
        return route.abort();
      });
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("main", { timeout: 8000 });
      await page.waitForTimeout(350);
      const cold = await page.evaluate(() => {
        const mainText = document.querySelector("main")?.innerText || "";
        const h1Count = document.querySelectorAll("h1").length;
        const heroSkeletons = document.querySelectorAll("main .skeleton-shimmer").length;
        const footerSkeletons = document.querySelectorAll("footer .skeleton-shimmer").length;
        const footerText = document.querySelector("footer")?.innerText || "";
        return {
          h1Count,
          heroSkeletons,
          footerSkeletons,
          hasDefaultHeadline:
            mainText.includes("Discover & Join Indian Communities") ||
            mainText.includes("Discover & Join India's Best Communities"),
          has12Platforms: mainText.includes("12 platforms"),
          has28States: mainText.includes("28 states"),
          hasDefaultCopyright: footerText.includes("Built for Indian Communities"),
        };
      });
      check(
        cold.h1Count === 1 &&
          cold.heroSkeletons >= 3 &&
          !cold.hasDefaultHeadline &&
          !cold.has12Platforms &&
          !cold.has28States &&
          cold.footerSkeletons >= 1 &&
          !cold.hasDefaultCopyright,
        "H3-2: Cold load (no edge, no cache, network aborted) keeps h1Count=1 and shows neutral skeletons instead of default headline/12/28/footer copy",
        JSON.stringify(cold)
      );
      await ctx.close();
    }

    // H3-3: Hydrated rich edge load matches SSR shell byte-for-byte, renders 10 enabled platforms (never 12), shows groups immediately (0 skeletons)
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
      await ctx.addInitScript(() => {
        window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
          apiKey: "mock-local-test-api-key-only-00000",
          authDomain: "linkcloud-test-mock.firebaseapp.com",
          projectId: "linkcloud-test-mock",
        };
        localStorage.clear();
      });
      await ctx.route("**/*", (route) => {
        const u = route.request().url();
        if (u.startsWith(`${baseUrl}/api/`)) {
          return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ pages: [], faqs: [], announcements: [] }) });
        }
        if (u.startsWith(baseUrl)) return route.continue();
        return route.abort();
      });
      const page = await ctx.newPage();
      await page.goto(`${baseUrl}/?mode=rich`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("main h1", { timeout: 8000 });
      await page.waitForTimeout(350);
      const live = await page.evaluate(() => {
        const main = document.querySelector("main");
        const h1 = (main?.querySelector("h1")?.textContent || "").trim();
        const heroP = (main?.querySelector("section p")?.textContent || "").trim();
        const mainText = main?.innerText || "";
        const footerText = document.querySelector("footer")?.innerText || "";
        const skeletonCount = document.querySelectorAll("main .skeleton-shimmer, footer .skeleton-shimmer").length;
        const platformLinks = new Set(
          Array.from(main?.querySelectorAll('a[href^="/platform/"]') || []).map((a) => a.getAttribute("href"))
        );
        const groupLinks = new Set(
          Array.from(main?.querySelectorAll('a[href^="/groups/"]') || []).map((a) => a.getAttribute("href"))
        );
        const fallbackLeftover = document.querySelectorAll("[data-lc-ssr-fallback]").length;
        return {
          h1,
          heroP,
          hasBadge: mainText.includes("Custom Live Badge"),
          has10: mainText.includes("10 platforms"),
          has12: mainText.includes("12 platforms"),
          has28: mainText.includes("28 states"),
          hasDisabledPlatform11: platformLinks.has("/platform/platform-11"),
          enabledPlatformCount: platformLinks.size,
          groupCardCount: groupLinks.size,
          skeletonCount,
          fallbackLeftover,
          hasCustomFooter: footerText.includes("Custom live footer summary.") && footerText.includes("© 2026 LinkCloud Custom."),
        };
      });
      check(
        live.fallbackLeftover === 0 &&
          live.h1 === ssrHero.h1 &&
          live.heroP === ssrHero.p &&
          live.hasBadge &&
          live.has10 &&
          !live.has12 &&
          !live.has28 &&
          !live.hasDisabledPlatform11 &&
          live.enabledPlatformCount === 10 &&
          live.groupCardCount === 4 &&
          live.skeletonCount === 0 &&
          live.hasCustomFooter,
        "H3-3: Hydrated home matches SSR H1 & subtitle byte-for-byte, shows 10 enabled platforms (never 12), 4 group cards, 0 skeletons, and custom footer",
        JSON.stringify({ live, ssrH1: ssrHero.h1, ssrP: ssrHero.p })
      );
      await ctx.close();
    }
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise((r) => server.close(r));
    if (fs.existsSync(tmpMw)) fs.unlinkSync(tmpMw);
    if (fs.existsSync(tmpFmt)) fs.unlinkSync(tmpFmt);
  }

  console.log(`\nH2/H3 Pre-Hydration & Hero Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
