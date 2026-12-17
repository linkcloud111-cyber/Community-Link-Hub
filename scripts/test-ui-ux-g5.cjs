/**
 * LinkCloud — G5 Responsive & Theme Parity (Light + Dark) Automated UI Suite
 * Serves artifacts/linkcloud/dist locally over 127.0.0.1 with mocked Firebase config
 * and blocks all external network requests. Checks viewports 360x800 through 1920x1080
 * in BOTH light and dark themes across key public and auth routes.
 *
 * NOTE: Automated DOM/CSS checks only — does NOT perform manual visual inspection.
 */
const fs = require("fs");
const http = require("http");
const path = require("path");
const { chromium } = require("playwright-core");

console.log("=== LINKCLOUD G5 RESPONSIVE & LIGHT/DARK UI/UX SUITE ===");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");
const distDir = path.join(appRoot, "dist");

const CHROME_CANDIDATES = [
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
].filter(Boolean);

const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!executablePath) {
  console.error("[FAIL] No Chromium headless executable found.");
  process.exit(1);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".woff2": "font/woff2",
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      if (urlPath.startsWith("/api/")) {
        if (urlPath.startsWith("/api/announcements")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ announcements: [] }));
          return;
        }
        if (urlPath.startsWith("/api/cms/pages")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ published: false, page: null }));
          return;
        }
        if (urlPath.startsWith("/api/faqs")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ faqs: [] }));
          return;
        }
        if (urlPath.startsWith("/api/help-articles")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ articles: [] }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true }));
        return;
      }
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
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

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

async function run() {
  // Static design-system checks
  const indexHtml = fs.readFileSync(path.join(appRoot, "index.html"), "utf8");
  check(
    indexHtml.includes("viewport-fit=cover") &&
      !/user-scalable\s*=\s*no/i.test(indexHtml) &&
      !/maximum-scale\s*=\s*1(\.0)?(\D|$)/i.test(indexHtml),
    "index.html includes viewport-fit=cover and preserves pinch-zoom"
  );
  check(
    indexHtml.includes("Plus+Jakarta+Sans") && indexHtml.includes("JetBrains+Mono"),
    "index.html loads Plus Jakarta Sans and JetBrains Mono fonts"
  );
  const indexCss = fs.readFileSync(path.join(appRoot, "src/index.css"), "utf8");
  check(
    indexCss.includes("@custom-variant dark") &&
      indexCss.includes(":focus-visible") &&
      indexCss.includes("prefers-reduced-motion: reduce") &&
      indexCss.includes("text-wrap: balance") &&
      indexCss.includes("safe-area-inset-") &&
      indexCss.includes("--toast-") &&
      indexCss.includes("--success") &&
      indexCss.includes("--warning") &&
      indexCss.includes("--info"),
    "src/index.css defines dark variant, focus-visible, reduced-motion, balance, safe-area, and semantic tokens"
  );

  // Image dimensions in public/
  const ogBuf = fs.readFileSync(path.join(appRoot, "public/og-default.png"));
  const ogW = ogBuf.readUInt32BE(16);
  const ogH = ogBuf.readUInt32BE(20);
  check(ogW === 1200 && ogH === 630, `public/og-default.png is ${ogW}x${ogH} (expected 1200x630)`);

  const VIEWPORTS = [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 412, height: 915 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ];
  const ROUTES = ["/", "/groups", "/login", "/register", "/submit", "/about", "/faq", "/contact"];
  const THEMES = ["light", "dark"];

  const { server, port } = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });

  const overflowFailures = [];
  const pageErrors = [];
  const themeFailures = [];
  const contrastFailures = [];
  const brokenImages = [];
  const externalLeaks = [];
  let totalChecks = 0;

  try {
    for (const theme of THEMES) {
      const context = await browser.newContext({ viewport: VIEWPORTS[0], colorScheme: theme });
      await context.addInitScript((t) => {
        window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
          apiKey: "mock-local-test-api-key-only-00000",
          authDomain: "linkcloud-test-mock.firebaseapp.com",
          projectId: "linkcloud-test-mock",
        };
        try {
          localStorage.setItem("lc_user_theme_preference", t);
          localStorage.setItem(
            "lc_cached_site_settings",
            JSON.stringify({
              siteName: "LinkCloud",
              themePolicy: { mode: t, locked: false },
              submissionMode: "public",
              userRegistrationEnabled: true,
              contactFormEnabled: true,
              complaintSystemEnabled: true,
              publicDirectoryEnabled: true,
              searchEnabled: true,
              emailLoginEnabled: true,
              googleLoginEnabled: true,
              mobileOtpLoginEnabled: true,
              maintenanceMode: false,
              announcementsEnabled: true,
            })
          );
        } catch {}
      }, theme);

      await context.route("**/*", (route) => {
        const u = route.request().url();
        if (u.startsWith(baseUrl) || u.startsWith("data:") || u.startsWith("blob:")) {
          return route.continue();
        }
        if (u.includes("linkcloud-5bb2f")) {
          externalLeaks.push(u);
        }
        // Abort external network requests cleanly so offline cached site settings stay authoritative
        return route.abort();
      });

      const page = await context.newPage();
      let currentVp = `${VIEWPORTS[0].width}x${VIEWPORTS[0].height}`;
      page.on("pageerror", (err) => pageErrors.push(`${theme} ${currentVp}: ${err.message}`));

      for (const vp of VIEWPORTS) {
        currentVp = `${vp.width}x${vp.height}`;
        await page.setViewportSize(vp);
        for (const r of ROUTES) {
          totalChecks++;
          await page.goto(`${baseUrl}${r}`, { waitUntil: "domcontentloaded", timeout: 15000 });
          await page.waitForSelector("main, form, header, h1", { timeout: 6000 }).catch(() => {});
          await page.waitForTimeout(80);

          const probe = await page.evaluate((expectedTheme) => {
            const docEl = document.documentElement;
            const body = document.body;
            const scrollW = Math.max(docEl.scrollWidth, body ? body.scrollWidth : 0);
            const innerW = window.innerWidth;
            const hasThemeClass = docEl.classList.contains(expectedTheme);
            const htmlClass = docEl.className;
            const bodyStyle = body ? getComputedStyle(body) : null;
            const bg = bodyStyle ? bodyStyle.backgroundColor : "";
            const fg = bodyStyle ? bodyStyle.color : "";
            const parseRgb = (str) => {
              const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
              return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
            };
            const relLum = (rgb) => {
              if (!rgb) return null;
              const lin = rgb.map((c) => {
                const v = c / 255;
                return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
              });
              return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
            };
            const bgL = relLum(parseRgb(bg));
            const fgL = relLum(parseRgb(fg));
            const contrast =
              bgL !== null && fgL !== null
                ? (Math.max(bgL, fgL) + 0.05) / (Math.min(bgL, fgL) + 0.05)
                : null;
            const badImgs = Array.from(document.querySelectorAll("img"))
              .filter((img) => img.complete && img.naturalWidth === 0)
              .map((img) => img.getAttribute("src") || "(empty)");
            const missingConfig = (document.body?.innerText || "").includes("Configuration Required");
            return { scrollW, innerW, hasThemeClass, htmlClass, bg, fg, bgL, contrast, badImgs, missingConfig };
          }, theme);

          if (probe.scrollW > probe.innerW + 1) {
            overflowFailures.push(`${theme} ${currentVp} ${r}: scrollW=${probe.scrollW} > innerW=${probe.innerW}`);
          }
          const lumOk =
            probe.bgL === null || (theme === "light" ? probe.bgL > 0.5 : probe.bgL < 0.25);
          if (!probe.hasThemeClass || !lumOk || probe.missingConfig) {
            themeFailures.push(
              `${theme} ${currentVp} ${r}: class="${probe.htmlClass}" bg=${probe.bg} bgL=${probe.bgL?.toFixed?.(2)} missingCfg=${probe.missingConfig}`
            );
          }
          if (probe.contrast !== null && probe.contrast < 4.5) {
            contrastFailures.push(`${theme} ${currentVp} ${r}: body contrast=${probe.contrast.toFixed(2)} (${probe.fg} on ${probe.bg})`);
          }
          if (probe.badImgs.length > 0) {
            brokenImages.push(`${theme} ${currentVp} ${r}: ${probe.badImgs.join(",")}`);
          }
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }

  check(overflowFailures.length === 0, `Zero horizontal overflow across ${totalChecks} viewport/theme/route combos`, overflowFailures.slice(0, 10).join("; "));
  check(pageErrors.length === 0, `Zero uncaught pageerror exceptions across ${totalChecks} combos`, pageErrors.slice(0, 10).join("; "));
  check(themeFailures.length === 0, `Theme class (html.light / html.dark) applied on all ${totalChecks} combos without config-missing screen`, themeFailures.slice(0, 10).join("; "));
  check(contrastFailures.length === 0, `Body text vs background contrast >= 4.5:1 on all ${totalChecks} combos`, contrastFailures.slice(0, 10).join("; "));
  check(brokenImages.length === 0, `Zero broken <img> elements across ${totalChecks} combos`, brokenImages.slice(0, 10).join("; "));
  check(externalLeaks.length === 0, "Zero network requests targeted live linkcloud-5bb2f project", externalLeaks.join(", "));

  console.log(`MATRIX_JSON=${JSON.stringify({ viewports: VIEWPORTS.length, routes: ROUTES.length, themes: THEMES.length, totalChecks, overflowFailures: overflowFailures.length, pageErrors: pageErrors.length, themeFailures: themeFailures.length, contrastFailures: contrastFailures.length, brokenImages: brokenImages.length, externalLeaks: externalLeaks.length, passed, failed })}`);
  console.log(`\nG5 SUMMARY: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("G5 suite crashed:", err);
  process.exit(1);
});
