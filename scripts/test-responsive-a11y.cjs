const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { chromium } = require("playwright-core");

console.log("=== LINKCLOUD RESPONSIVE & ACCESSIBILITY BROWSER AUDIT (P7) ===");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

function startDistServer(distDir) {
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
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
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

const VIEWPORTS = [
  { name: "mobile-360", width: 360, height: 800, isMobile: true },
  { name: "mobile-390", width: 390, height: 844, isMobile: true },
  { name: "tablet-768", width: 768, height: 1024, isMobile: false },
  { name: "desktop-1280", width: 1280, height: 800, isMobile: false },
];

const ROUTES = ["/", "/groups", "/submit", "/contact", "/login", "/webmaster/login"];
const THEMES = ["light", "dark"];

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
  const distDir = path.resolve(__dirname, "../artifacts/linkcloud/dist");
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
  const findings = [];

  try {
    for (const theme of THEMES) {
      for (const vp of VIEWPORTS) {
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          colorScheme: theme,
        });
        const page = await context.newPage();
        page.on("pageerror", (err) => pageErrors.push(`${theme}/${vp.name}: ${err.message}`));

        // Keep browser test 100% offline — intercept API/Firebase/external network calls cleanly
        await page.route("**/*", async (route) => {
          const url = route.request().url();
          if (url.startsWith(baseUrl)) {
            if (url.includes("/api/groups/submit")) {
              await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({ success: true, turnstileEnabled: false, turnstileSiteKey: "" }),
              });
              return;
            }
            if (url.includes("/api/announcements")) {
              await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({ success: true, announcements: [] }),
              });
              return;
            }
            if (url.includes("/api/")) {
              await route.fulfill({
                status: 200,
                contentType: "application/json",
                body: JSON.stringify({ success: true }),
              });
              return;
            }
            await route.continue();
            return;
          }
          // Abort external requests (Firestore/Auth/Fonts/Turnstile CDN) gracefully
          await route.abort();
        });

        await page.addInitScript((targetTheme) => {
          window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
            apiKey: "mock-local-test-api-key-only-00000",
            authDomain: "linkcloud-test-mock.firebaseapp.com",
            projectId: "linkcloud-test-mock",
          };
          try {
            localStorage.setItem("lc_user_theme_preference", targetTheme);
            localStorage.setItem(
              "lc_cached_site_settings",
              JSON.stringify({
                siteName: "LinkCloud",
                submissionMode: "public",
                contactFormEnabled: true,
                publicDirectoryEnabled: true,
                searchEnabled: true,
                themePolicy: { mode: targetTheme, locked: false },
              })
            );
          } catch {}
        }, theme);

        for (const routePath of ROUTES) {
          await page.goto(`${baseUrl}${routePath}`, { waitUntil: "domcontentloaded" });
          await page.waitForSelector("main, form, header, nav", { timeout: 8000 }).catch(() => {});
          await page.waitForTimeout(350);

          const audit = await page.evaluate((isMobileVp) => {
            const docEl = document.documentElement;
            const root = document.getElementById("root");
            const rootText = (root?.innerText || "").trim();
            const scrollWidth = docEl.scrollWidth;
            const innerWidth = window.innerWidth;
            const hasOverflow = scrollWidth > innerWidth + 1;

            const hasMain = Boolean(document.querySelector("main, [role='main']"));
            const hasHeaderOrNav = Boolean(document.querySelector("header, nav, [role='navigation']"));

            // Check broken visible <img> elements
            const imgs = Array.from(document.querySelectorAll("img"));
            const brokenImgs = imgs
              .filter((img) => {
                const style = window.getComputedStyle(img);
                return style.display !== "none" && style.visibility !== "hidden" && img.complete && img.naturalWidth === 0;
              })
              .map((img) => img.getAttribute("src") || "(no src)");

            // Check form inputs without accessible label / placeholder / aria-label
            const inputs = Array.from(document.querySelectorAll("input, select, textarea"));
            const unlabeledInputs = [];
            for (const el of inputs) {
              const style = window.getComputedStyle(el);
              if (el.type === "hidden" || style.display === "none" || style.visibility === "hidden") continue;
              const tabIdx = el.getAttribute("tabindex");
              if (tabIdx === "-1") continue; // honeypot
              const id = el.getAttribute("id");
              const hasForLabel = id ? Boolean(document.querySelector(`label[for="${CSS.escape(id)}"]`)) : false;
              const wrappedByLabel = Boolean(el.closest("label"));
              const ariaLabel = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.getAttribute("title");
              const placeholder = el.getAttribute("placeholder");
              if (!hasForLabel && !wrappedByLabel && !ariaLabel && !placeholder) {
                unlabeledInputs.push(el.tagName + (el.name ? `[name=${el.name}]` : ""));
              }
            }

            // Check interactive buttons / primary links without accessible name, and mobile touch targets
            const interactive = Array.from(document.querySelectorAll("button, a[href]"));
            const unnamedControls = [];
            const smallMobileTargets = [];

            for (const el of interactive) {
              const style = window.getComputedStyle(el);
              if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
              const rect = el.getBoundingClientRect();
              if (rect.width === 0 || rect.height === 0) continue;

              const text = (el.textContent || "").trim();
              const ariaLabel = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.getAttribute("title");
              const hasImgAlt = Array.from(el.querySelectorAll("img")).some((i) => (i.getAttribute("alt") || "").trim().length > 0);
              if (!text && !ariaLabel && !hasImgAlt) {
                unnamedControls.push(`${el.tagName}.${String(el.className || "").slice(0, 40)}`);
              }

              // Primary button / nav / action touch target audit on mobile viewports (excluding inline prose links)
              if (isMobileVp && el.tagName === "BUTTON") {
                if (rect.height < 40 || rect.width < 40) {
                  smallMobileTargets.push(
                    `button(${text.slice(0, 24) || ariaLabel || "icon"}: ${Math.round(rect.width)}x${Math.round(rect.height)})`
                  );
                }
              }
            }

            // Basic dark/light theme application check
            const htmlHasDark = docEl.classList.contains("dark");
            const bodyBg = window.getComputedStyle(document.body).backgroundColor;
            const bodyColor = window.getComputedStyle(document.body).color;

            return {
              rendered: rootText.length > 20,
              scrollWidth,
              innerWidth,
              hasOverflow,
              hasMain,
              hasHeaderOrNav,
              brokenImgs,
              unlabeledInputs,
              unnamedControls,
              smallMobileTargets,
              htmlHasDark,
              bodyBg,
              bodyColor,
            };
          }, vp.isMobile);

          if (audit.hasOverflow) {
            findings.push(`Overflow on ${theme}/${vp.name} ${routePath}: scrollWidth=${audit.scrollWidth} > ${audit.innerWidth}`);
          }
          if (audit.smallMobileTargets.length > 0) {
            findings.push(`Small mobile buttons on ${theme}/${vp.name} ${routePath}: ${audit.smallMobileTargets.join(", ")}`);
          }
          if (audit.unlabeledInputs.length > 0) {
            findings.push(`Unlabeled inputs on ${theme}/${vp.name} ${routePath}: ${audit.unlabeledInputs.join(", ")}`);
          }
          if (audit.unnamedControls.length > 0) {
            findings.push(`Unnamed controls on ${theme}/${vp.name} ${routePath}: ${audit.unnamedControls.join(", ")}`);
          }

          const isChromeRoute = routePath !== "/webmaster/login";
          check(
            audit.rendered &&
              !audit.hasOverflow &&
              audit.hasMain &&
              (!isChromeRoute || audit.hasHeaderOrNav) &&
              audit.brokenImgs.length === 0 &&
              audit.unlabeledInputs.length === 0 &&
              audit.unnamedControls.length === 0,
            `${theme.toUpperCase()} ${vp.name} ${routePath}: rendered=${audit.rendered}, overflow=${audit.scrollWidth}/${audit.innerWidth}, main=${audit.hasMain}, brokenImgs=${audit.brokenImgs.length}, smallBtns=${audit.smallMobileTargets.length}`,
            audit.hasOverflow || audit.unlabeledInputs.length || audit.unnamedControls.length || audit.brokenImgs.length
              ? JSON.stringify(audit)
              : undefined
          );
        }

        await context.close();
      }
    }

    check(pageErrors.length === 0, `Zero uncaught pageerrors across all 40 viewport/theme/route matrix checks`, pageErrors.join(" | "));
  } finally {
    await browser.close();
    server.close();
  }

  if (findings.length > 0) {
    console.log("\n=== DETAILED RESPONSIVE / A11Y FINDINGS ===");
    for (const f of findings) console.log(" -", f);
  }

  console.log(`\nResponsive & A11y Audit Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Responsive & A11y audit fatal error:", err);
  process.exit(1);
});
