#!/usr/bin/env node
"use strict";

/**
 * Phase F7 Verification Suite — 10-Viewport Responsive & Accessibility Matrix
 * Runs 100% offline against local artifacts/linkcloud/dist using playwright-core Chromium.
 */

const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { chromium } = require("playwright-core");

console.log("=== LINKCLOUD 10-VIEWPORT RESPONSIVE & A11Y MATRIX (F7) ===");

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
  ".woff2": "font/woff2",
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
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

function findChromiumExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

const VIEWPORTS = [
  { name: "360x800", width: 360, height: 800, isMobile: true },
  { name: "375x812", width: 375, height: 812, isMobile: true },
  { name: "390x844", width: 390, height: 844, isMobile: true },
  { name: "412x915", width: 412, height: 915, isMobile: true },
  { name: "768x1024", width: 768, height: 1024, isMobile: false },
  { name: "1024x768", width: 1024, height: 768, isMobile: false },
  { name: "1280x720", width: 1280, height: 720, isMobile: false },
  { name: "1366x768", width: 1366, height: 768, isMobile: false },
  { name: "1440x900", width: 1440, height: 900, isMobile: false },
  { name: "1920x1080", width: 1920, height: 1080, isMobile: false },
];

const ROUTES = ["/", "/groups", "/login", "/register", "/submit", "/help", "/faq", "/contact", "/acctmgmt"];

let passed = 0;
let failed = 0;
const findings = [];
const pageErrors = [];
const smallTargets = [];

function check(cond, msg, detail) {
  if (cond) {
    passed++;
  } else {
    failed++;
    const line = `[FAIL] ${msg}${detail ? ` -> ${detail}` : ""}`;
    console.error(line);
    findings.push(line);
  }
}

async function run() {
  const distDir = path.resolve(__dirname, "../artifacts/linkcloud/dist");
  const indexHtml = fs.readFileSync(path.join(distDir, "index.html"), "utf8");
  const viewportMeta = indexHtml.match(/<meta[^>]+name=["']viewport["'][^>]*>/i)?.[0] || "";
  const pinchZoomOk =
    viewportMeta.includes("width=device-width") &&
    !/user-scalable\s*=\s*(no|0)/i.test(viewportMeta) &&
    !/maximum-scale\s*=\s*1(\.0)?\b/i.test(viewportMeta);
  check(pinchZoomOk, "Pinch-zoom preserved in viewport meta", viewportMeta);

  const { server, port } = await startDistServer(distDir);
  const baseUrl = `http://127.0.0.1:${port}`;
  const executablePath = findChromiumExecutable();

  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  try {
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
      const page = await context.newPage();
      page.on("pageerror", (err) => pageErrors.push(`${vp.name}: ${err.message}`));

      await page.route("**/*", async (route) => {
        const url = route.request().url();
        if (url.startsWith(baseUrl)) {
          if (url.includes("/api/groups/submit")) {
            return route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({ success: true, turnstileEnabled: false, turnstileSiteKey: "" }),
            });
          }
          if (url.includes("/api/announcements")) {
            return route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({ success: true, announcements: [] }),
            });
          }
          if (url.includes("/api/cms/")) {
            return route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({ success: true, items: [], pages: [], faqs: [], articles: [] }),
            });
          }
          if (url.includes("/api/")) {
            return route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({ success: true }),
            });
          }
          return route.continue();
        }
        return route.abort();
      });

      await page.addInitScript(() => {
        window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
          apiKey: "mock-local-test-api-key-only-00000",
          authDomain: "linkcloud-test-mock.firebaseapp.com",
          projectId: "linkcloud-test-mock",
        };
        try {
          localStorage.setItem(
            "lc_cached_site_settings",
            JSON.stringify({
              siteName: "LinkCloud",
              submissionMode: "public",
              userRegistrationEnabled: true,
              contactFormEnabled: true,
              publicDirectoryEnabled: true,
              searchEnabled: true,
              emailLoginEnabled: true,
              googleLoginEnabled: true,
              mobileOtpLoginEnabled: true,
            })
          );
        } catch {}
      });

      let vpPassed = 0;
      for (const routePath of ROUTES) {
        await page.goto(`${baseUrl}${routePath}`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("main, form, h1, header", { timeout: 6000 }).catch(() => {});
        await page.waitForTimeout(200);

        const audit = await page.evaluate((isMobile) => {
          const scrollWidth = document.documentElement.scrollWidth;
          const innerWidth = window.innerWidth;
          const hasOverflow = scrollWidth > innerWidth + 1;
          const rootText = (document.getElementById("root")?.innerText || "").trim();
          const h1Count = document.querySelectorAll("h1").length;
          const imgsMissingAlt = Array.from(document.querySelectorAll("img"))
            .filter((img) => {
              const s = getComputedStyle(img);
              if (s.display === "none" || s.visibility === "hidden") return false;
              return !img.hasAttribute("alt");
            })
            .map((i) => i.getAttribute("src") || "(no src)");

          const unnamedButtons = Array.from(document.querySelectorAll("button, a[href]"))
            .filter((el) => {
              const s = getComputedStyle(el);
              if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0") return false;
              const r = el.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) return false;
              const txt = (el.textContent || "").trim();
              const aria = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.getAttribute("title");
              const imgAlt = Array.from(el.querySelectorAll("img")).some((i) => (i.getAttribute("alt") || "").trim().length > 0);
              return !txt && !aria && !imgAlt;
            })
            .map((el) => `${el.tagName}.${String(el.className || "").slice(0, 30)}`);

          const unlabeledInputs = Array.from(document.querySelectorAll("input, select, textarea"))
            .filter((el) => {
              const s = getComputedStyle(el);
              if (el.type === "hidden" || s.display === "none" || s.visibility === "hidden") return false;
              if (el.getAttribute("tabindex") === "-1") return false;
              const id = el.getAttribute("id");
              const hasFor = id ? Boolean(document.querySelector(`label[for="${CSS.escape(id)}"]`)) : false;
              const wrapped = Boolean(el.closest("label"));
              const aria = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.getAttribute("title");
              const ph = el.getAttribute("placeholder");
              return !hasFor && !wrapped && !aria && !ph;
            })
            .map((el) => `${el.tagName}[type=${el.type || ""}]`);

          const tinyButtons = [];
          if (isMobile) {
            for (const btn of document.querySelectorAll("button")) {
              const s = getComputedStyle(btn);
              if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0") continue;
              const r = btn.getBoundingClientRect();
              if (r.width === 0 || r.height === 0) continue;
              if (r.height < 40 || r.width < 40) {
                tinyButtons.push(
                  `${(btn.textContent || "").trim().slice(0, 22) || btn.getAttribute("aria-label") || "icon"} (${Math.round(r.width)}x${Math.round(r.height)})`
                );
              }
            }
          }

          return {
            rendered: rootText.length > 10,
            scrollWidth,
            innerWidth,
            hasOverflow,
            h1Count,
            imgsMissingAlt,
            unnamedButtons,
            unlabeledInputs,
            tinyButtons,
          };
        }, vp.isMobile);

        if (audit.tinyButtons.length > 0) {
          smallTargets.push(`${vp.name} ${routePath}: ${audit.tinyButtons.join(", ")}`);
        }

        const ok =
          audit.rendered &&
          !audit.hasOverflow &&
          audit.h1Count <= 1 &&
          audit.imgsMissingAlt.length === 0 &&
          audit.unnamedButtons.length === 0 &&
          audit.unlabeledInputs.length === 0;
        if (ok) vpPassed++;
        check(
          ok,
          `${vp.name} ${routePath}`,
          ok
            ? undefined
            : `overflow=${audit.scrollWidth}/${audit.innerWidth} h1=${audit.h1Count} noAlt=${audit.imgsMissingAlt.length} unnamed=${audit.unnamedButtons.join(",")} unlabeled=${audit.unlabeledInputs.join(",")}`
        );
      }
      console.log(`[VP ${vp.name}] ${vpPassed}/${ROUTES.length} routes passed`);
      await context.close();
    }

    check(pageErrors.length === 0, "Zero uncaught pageerrors across 90 viewport/route pairs", pageErrors.join(" | "));
  } finally {
    await browser.close();
    server.close();
  }

  if (smallTargets.length > 0) {
    console.log(`\n[INFO] Mobile buttons < 40px (${smallTargets.length} route checks):`);
    for (const line of smallTargets.slice(0, 20)) console.log("  -", line);
  }

  console.log(`\nF7 MATRIX SUMMARY: ${passed} passed, ${failed} failed (10 viewports x ${ROUTES.length} routes + viewport meta + pageerrors).`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("F7 matrix fatal error:", err);
  process.exit(1);
});
