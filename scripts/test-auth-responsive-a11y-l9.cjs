#!/usr/bin/env node
"use strict";

/**
 * Phase L9 Verification Suite — Auth Responsive, A11y & Interactive Offline Smoke
 * Serves artifacts/linkcloud/dist over 127.0.0.1 and aborts ALL external requests.
 */

const fs = require("fs");
const http = require("http");
const path = require("path");
const { chromium } = require("playwright-core");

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
  { name: "390x844", width: 390, height: 844, isMobile: true },
  { name: "768x1024", width: 768, height: 1024, isMobile: false },
  { name: "1024x768", width: 1024, height: 768, isMobile: false },
  { name: "1440x900", width: 1440, height: 900, isMobile: false },
];

const AUTH_ROUTES = [
  "/login",
  "/register",
  "/verify-email",
  "/acctmgmt",
];

let passed = 0;
let failed = 0;
const pageErrors = [];

function check(cond, label, detail = "") {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error(`[FAIL] ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function setupOfflineContext(browser, baseUrl, viewport, extraInitFn) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  page.on("pageerror", (err) => pageErrors.push(`${viewport.width}x${viewport.height}: ${err.message}`));

  await page.route("**/*", async (route) => {
    const url = route.request().url();
    if (url.startsWith(baseUrl)) {
      if (url.includes("/api/auth/request-password-reset") || url.includes("/api/auth/recover-username")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            message: "If a matching verified account exists, an email has been sent.",
          }),
        });
      }
      if (url.includes("/api/cms/")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            page: {
              slug: "privacy",
              title: "Privacy Policy",
              blocks: [{ id: "b1", type: "paragraph", text: "LinkCloud privacy overview." }],
            },
            items: [],
            pages: [],
          }),
        });
      }
      if (url.includes("/api/")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ success: true, items: [], announcements: [] }),
        });
      }
      return route.continue();
    }
    if (url.startsWith("https://identitytoolkit.googleapis.com/")) {
      return route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: 400, message: "EXPIRED_OOB_CODE" } }),
      });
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
  if (extraInitFn) {
    await page.addInitScript(extraInitFn);
  }
  return { context, page };
}

async function main() {
  console.log("=== L9 AUTH RESPONSIVE, A11Y & INTERACTIVE OFFLINE SUITE ===");
  const distDir = path.resolve(__dirname, "../artifacts/linkcloud/dist");
  if (!fs.existsSync(path.join(distDir, "index.html"))) {
    throw new Error(`Missing built dist at ${distDir}. Run build first.`);
  }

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
      const { context, page } = await setupOfflineContext(browser, baseUrl, {
        width: vp.width,
        height: vp.height,
      });

      for (const routePath of AUTH_ROUTES) {
        await page.goto(`${baseUrl}${routePath}`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector("main, form, h1, header", { timeout: 6000 }).catch(() => {});
        await page.waitForTimeout(250);

        const audit = await page.evaluate((isMobile) => {
          const scrollWidth = document.documentElement.scrollWidth;
          const innerWidth = window.innerWidth;
          const overflow = scrollWidth > innerWidth + 1;
          const text = document.body?.innerText || "";

          const unlabeledInputs = Array.from(document.querySelectorAll("main input, main textarea, main select"))
            .filter((el) => {
              const type = (el.getAttribute("type") || "").toLowerCase();
              if (type === "hidden" || el.getAttribute("aria-hidden") === "true" || el.tabIndex === -1) return false;
              const s = getComputedStyle(el);
              if (s.display === "none" || s.visibility === "hidden" || s.opacity === "0") return false;
              const r = el.getBoundingClientRect();
              if (r.width <= 1 || r.height <= 1) return false;
              const hasLabel =
                (el.labels && el.labels.length > 0) ||
                Boolean((el.getAttribute("aria-label") || "").trim()) ||
                Boolean((el.getAttribute("aria-labelledby") || "").trim()) ||
                Boolean(el.closest("label"));
              return !hasLabel;
            })
            .map((el) => el.id || el.name || el.getAttribute("placeholder") || el.tagName);

          const undersizedMobileControls = isMobile
            ? Array.from(document.querySelectorAll("main input:not([type=checkbox]):not([type=radio]):not([type=hidden]), main button[type=submit]"))
                .filter((el) => {
                  if (el.getAttribute("aria-hidden") === "true" || el.tabIndex === -1) return false;
                  const s = getComputedStyle(el);
                  if (s.display === "none" || s.visibility === "hidden") return false;
                  const r = el.getBoundingClientRect();
                  if (r.width <= 1 || r.height <= 1) return false;
                  return r.height < 42;
                })
                .map((el) => `${el.id || el.tagName}:${Math.round(el.getBoundingClientRect().height)}px`)
            : [];

          return {
            scrollWidth,
            innerWidth,
            overflow,
            hasLegacyDomain: /linkcloud\.in/i.test(text),
            hasDemoText: /Demo text/i.test(text),
            hasFiveMinText: /5\s*-?\s*minute/i.test(text),
            unlabeledInputs,
            undersizedMobileControls,
          };
        }, vp.isMobile);

        check(
          !audit.overflow,
          `${vp.name} ${routePath}: zero horizontal overflow`,
          `scrollWidth=${audit.scrollWidth} innerWidth=${audit.innerWidth}`
        );
        check(!audit.hasLegacyDomain, `${vp.name} ${routePath}: no legacy linkcloud.in text`);
        check(!audit.hasDemoText, `${vp.name} ${routePath}: no placeholder 'Demo text'`);
        check(
          audit.unlabeledInputs.length === 0,
          `${vp.name} ${routePath}: all visible form fields have accessible labels`,
          audit.unlabeledInputs.join(", ")
        );
        if (vp.isMobile) {
          check(
            audit.undersizedMobileControls.length === 0,
            `${vp.name} ${routePath}: inputs & submit buttons meet mobile touch height`,
            audit.undersizedMobileControls.join(", ")
          );
        }
        if (routePath === "/verify-email" || routePath === "/acctmgmt") {
          check(!audit.hasFiveMinText, `${vp.name} ${routePath}: no '5 minutes' wording on Firebase-native page`);
        }
      }
      await context.close();
      console.log(`[PASS] ${vp.name} matrix completed (${AUTH_ROUTES.length} routes)`);
    }

    // Interactive checks at mobile 390x844
    const { context: mCtx, page: mPage } = await setupOfflineContext(
      browser,
      baseUrl,
      { width: 390, height: 844 },
      () => {
        try {
          sessionStorage.setItem(
            "linkcloud_blocked_banner",
            JSON.stringify({
              status: "suspended",
              title: "Account Suspended",
              message: "Suspended for testing",
              reason: "Policy review in progress",
              decisionId: "DEC-TEST-1",
            })
          );
        } catch {}
      }
    );

    await mPage.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
    await mPage.waitForSelector("#login-identifier", { timeout: 6000 });
    await mPage.waitForTimeout(250);

    const loginChecks = await mPage.evaluate(() => {
      const idInput = document.getElementById("login-identifier");
      const pwInput = document.querySelector('input[type="password"]');
      const bannerCleared = sessionStorage.getItem("linkcloud_blocked_banner") === null;
      const bodyText = document.body.innerText || "";
      return {
        idAutoComplete: idInput?.getAttribute("autocomplete") || "",
        pwAutoComplete: pwInput?.getAttribute("autocomplete") || "",
        bannerCleared,
        showsSuspended: /suspended/i.test(bodyText),
      };
    });
    check(
      Boolean(loginChecks.idAutoComplete) && loginChecks.pwAutoComplete === "current-password",
      "L9-INT-01: /login identifier and password inputs expose autocomplete attributes",
      JSON.stringify(loginChecks)
    );
    check(
      loginChecks.bannerCleared && loginChecks.showsSuspended,
      "L9-INT-02: /login renders suspended banner from sessionStorage and clears it",
      JSON.stringify(loginChecks)
    );

    // Type Gmail and check Forgot Password modal opens cleanly
    await mPage.fill("#login-identifier", "rahulkumar@gmail.com");
    await mPage.waitForTimeout(100);
    const forgotPwBtn = mPage.getByRole("button", { name: /forgot password/i }).first();
    if ((await forgotPwBtn.count()) > 0) {
      await forgotPwBtn.click();
      await mPage.waitForSelector("#forgot-password-email", { timeout: 4000 });
      const modalOverflow = await mPage.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1
      );
      check(modalOverflow, "L9-INT-03: Forgot Password modal opens with zero overflow at 390px");
      await mPage.keyboard.press("Escape").catch(() => {});
      const closeBtn = mPage.locator('[role="dialog"] button[aria-label*="Close" i]').first();
      if ((await closeBtn.count()) > 0 && (await closeBtn.isVisible())) {
        await closeBtn.click();
      }
    } else {
      check(false, "L9-INT-03: Forgot Password button not found on /login");
    }

    // Expired resetPassword on /acctmgmt shows Send a new link form
    await mPage.goto(`${baseUrl}/acctmgmt?mode=resetPassword&oobCode=expired-test-code`, {
      waitUntil: "domcontentloaded",
    });
    await mPage.waitForSelector("#acctmgmt-reset-request-email", { timeout: 8000 }).catch(() => {});
    const acctExpired = await mPage.evaluate(() => {
      const text = document.body.innerText || "";
      return {
        hasEmailInput: Boolean(document.getElementById("acctmgmt-reset-request-email")),
        hasSendNewLink: /send a new link/i.test(text),
        hasFiveMin: /5\s*-?\s*minute/i.test(text),
        overflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
      };
    });
    check(
      acctExpired.hasEmailInput && acctExpired.hasSendNewLink && !acctExpired.hasFiveMin && acctExpired.overflow,
      "L9-INT-04: /acctmgmt expired resetPassword renders inline 'Send a new link' form with zero '5 minutes' or overflow",
      JSON.stringify(acctExpired)
    );

    // /register: autocomplete & password strength meter
    await mPage.goto(`${baseUrl}/register`, { waitUntil: "domcontentloaded" });
    await mPage.waitForSelector('input[autocomplete="new-password"]', { timeout: 6000 });
    const regChecks = await mPage.evaluate(() => ({
      hasEmailAc: Boolean(document.querySelector('input[autocomplete="email"]')),
      hasNewPwAc: Boolean(document.querySelector('input[autocomplete="new-password"]')),
      hasBdayAc: Boolean(document.querySelector('input[autocomplete="bday"]')),
    }));
    check(
      regChecks.hasEmailAc && regChecks.hasNewPwAc && regChecks.hasBdayAc,
      "L9-INT-05: /register inputs include email, new-password, and bday autocomplete attributes",
      JSON.stringify(regChecks)
    );

    await mCtx.close();

    check(
      pageErrors.length === 0,
      "L9-ERR-00: Zero uncaught pageerror exceptions across all auth viewports and flows",
      pageErrors.join(" | ")
    );
  } finally {
    await browser.close();
    server.close();
  }

  console.log(`\nSUMMARY: ${passed}/${passed + failed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
