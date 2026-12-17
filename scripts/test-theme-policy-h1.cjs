/**
 * H1 Verification Suite: Canonical Theme Policy, Pre-Paint Script & 32-Combo Browser Matrix
 *
 * Tests:
 * - Unit normalization / legacy migration of `theme-policy.ts`
 * - Full 32-combo matrix:
 *     { system, light, dark unlocked, dark locked }
 *   × { OS light, OS dark }
 *   × { no_cache, stale_locked_dark, delayed_8s, request_fails }
 * - Edge-injected `hasSettings: true` beats stale `locked dark` cache on frame 0 (<= 1 class mutation)
 * - Edge-injected `hasSettings: false` with no cache falls back to OS preference (never dark)
 * - Zero toasts on load across all 32 combos
 * - Tapping `[data-theme-toggle="true"]` when confirmed `dark locked` emits exact label
 *   `"Theme is fixed by the site admin"` with `aria-disabled="true"` and keeps dark theme
 * - Tapping toggle when unlocked flips theme and persists `lc_user_theme_preference`
 * - Live OS `prefers-color-scheme` changes update immediately when `mode === "system"`
 *
 * Mocked local network only. Zero live Firebase/Cloudflare/external calls.
 */
const fs = require("fs");
const http = require("http");
const path = require("path");
const esbuild = require("esbuild");
const { chromium } = require("playwright-core");

console.log("=== LINKCLOUD H1 THEME POLICY & PRE-PAINT SUITE (32-COMBO MATRIX) ===");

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
  ".woff2": "font/woff2",
};

const POLICIES = [
  { id: "system", policy: { mode: "system", locked: false } },
  { id: "light", policy: { mode: "light", locked: false } },
  { id: "dark_unlocked", policy: { mode: "dark", locked: false } },
  { id: "dark_locked", policy: { mode: "dark", locked: true } },
];

const OS_SCHEMES = ["light", "dark"];
const STATES = ["no_cache", "stale_locked_dark", "delayed_8s", "request_fails"];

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

function expectedEffective(policy, osScheme) {
  if (policy.mode === "system") return osScheme;
  return policy.mode;
}

function startStaticServer(htmlOverrideFn) {
  const baseHtml = fs.readFileSync(path.join(DIST_DIR, "index.html"), "utf8");
  const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url || "/", "http://127.0.0.1");
    const urlPath = urlObj.pathname;
    if (urlPath === "/" || !path.extname(urlPath)) {
      const html = htmlOverrideFn ? htmlOverrideFn(urlObj, baseHtml) : baseHtml;
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return;
    }
    const fp = path.join(DIST_DIR, urlPath);
    if (fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      const ext = path.extname(fp).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(fp).pipe(res);
      return;
    }
    res.writeHead(404);
    res.end("Not Found");
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function runUnitChecks() {
  const tmpFile = path.join(REPO_ROOT, `.tmp-theme-policy-${Date.now()}.cjs`);
  try {
    await esbuild.build({
      entryPoints: [path.join(APP_ROOT, "src/lib/theme-policy.ts")],
      outfile: tmpFile,
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node20",
    });
    const mod = require(tmpFile);
    check(
      mod.DEFAULT_THEME_POLICY.mode === "system" && mod.DEFAULT_THEME_POLICY.locked === false,
      "Unit: DEFAULT_THEME_POLICY is { mode: 'system', locked: false }"
    );
    check(
      mod.THEME_LOCKED_LABEL === "Theme is fixed by the site admin",
      "Unit: THEME_LOCKED_LABEL matches exact required string"
    );
    const legDark = mod.normalizeThemePolicy({ websiteTheme: "dark" });
    const legLightUnlocked = mod.normalizeThemePolicy({ websiteTheme: "light", themeLocked: false });
    const legSys = mod.normalizeThemePolicy({ websiteTheme: "system" });
    const legInvalid = mod.normalizeThemePolicy({ websiteTheme: "neon-purple" });
    const legNull = mod.normalizeThemePolicy(null);
    check(
      legDark.mode === "dark" && legDark.locked === true &&
        legLightUnlocked.mode === "light" && legLightUnlocked.locked === false &&
        legSys.mode === "system" && legSys.locked === false &&
        legInvalid.mode === "system" && legInvalid.locked === false &&
        legNull.mode === "system" && legNull.locked === false,
      "Unit: normalizeThemePolicy migrates legacy keys and defaults invalid/null to system unlocked",
      JSON.stringify({ legDark, legLightUnlocked, legSys, legInvalid, legNull })
    );
    check(
      mod.resolveEffectiveTheme({ mode: "system", locked: false }, null, false) === "light" &&
        mod.resolveEffectiveTheme({ mode: "system", locked: false }, null, true) === "dark" &&
        mod.resolveEffectiveTheme({ mode: "system", locked: false }, "dark", false) === "dark" &&
        mod.resolveEffectiveTheme({ mode: "dark", locked: true }, "light", false) === "dark" &&
        mod.resolveEffectiveTheme({ mode: "light", locked: true }, "dark", true) === "light",
      "Unit: resolveEffectiveTheme respects locked policy, user override, and OS scheme"
    );
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
}

async function runCombo(browser, baseUrl, combo) {
  const { policySpec, osScheme, state } = combo;
  const { id: policyId, policy } = policySpec;
  const label = `${policyId} | os=${osScheme} | ${state}`;

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: osScheme,
  });

  let apiResolved = false;
  let apiResolveWaiter = null;
  const apiDone = new Promise((r) => {
    apiResolveWaiter = r;
  });
  let delayTimer = null;

  await context.addInitScript(({ seedStale }) => {
    window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
      apiKey: "mock-local-test-api-key-only-00000",
      authDomain: "linkcloud-test-mock.firebaseapp.com",
      projectId: "linkcloud-test-mock",
    };
    window.__lcClassLog = [];
    const obs = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.target === document.documentElement) {
          window.__lcClassLog.push({
            cls: document.documentElement.className,
            t: performance.now(),
          });
        }
      }
    });
    obs.observe(document, { subtree: true, attributes: true, attributeFilter: ["class"] });
    try {
      localStorage.clear();
      if (seedStale) {
        localStorage.setItem("lc_theme_policy_v1", JSON.stringify({ mode: "dark", locked: true }));
        localStorage.setItem("lc_cached_site_settings", JSON.stringify({ siteName: "LinkCloud", websiteTheme: "dark" }));
      }
    } catch {}
  }, { seedStale: state === "stale_locked_dark" });

  await context.route("**/*", async (route) => {
    const u = route.request().url();
    if (u.startsWith(`${baseUrl}/api/public/site-settings`)) {
      if (state === "request_fails") {
        apiResolved = true;
        apiResolveWaiter();
        return route.fulfill({
          status: 500,
          contentType: "application/json",
          headers: { "Cache-Control": "no-store" },
          body: JSON.stringify({ error: "Simulated outage" }),
        });
      }
      const respond = async () => {
        try {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              success: true,
              hasSettings: true,
              themePolicy: policy,
              settings: {
                siteName: "LinkCloud",
                themePolicy: policy,
                publicDirectoryEnabled: true,
                searchEnabled: true,
              },
            }),
          });
        } catch {}
        apiResolved = true;
        apiResolveWaiter();
      };
      if (state === "delayed_8s") {
        delayTimer = setTimeout(respond, 8000);
        return;
      }
      await new Promise((r) => setTimeout(r, 15));
      return respond();
    }
    if (u.startsWith(`${baseUrl}/api/`)) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ pages: [], faqs: [], announcements: [] }) });
    }
    if (u.startsWith(baseUrl) || u.startsWith("data:") || u.startsWith("blob:")) {
      return route.continue();
    }
    return route.abort();
  });

  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));

  try {
    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("header, nav", { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(200);

    const earlySnap = await page.evaluate(() => {
      const toasts = Array.from(document.querySelectorAll("[data-sonner-toast], [role='status']"))
        .map((el) => (el.textContent || "").trim())
        .filter((t) => /theme|locked|webmaster|fixed/i.test(t));
      return {
        isDark: document.documentElement.classList.contains("dark"),
        isLight: document.documentElement.classList.contains("light"),
        themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute("content") || "",
        toasts,
      };
    });

    if (state === "delayed_8s") {
      // Before the 8s response arrives, must match OS preference (never hardcoded dark when OS light)
      check(
        (osScheme === "dark" ? earlySnap.isDark && !earlySnap.isLight : earlySnap.isLight && !earlySnap.isDark) &&
          earlySnap.toasts.length === 0,
        `Combo [${label}] early frame (pre-8s) follows OS=${osScheme} with 0 toasts`,
        JSON.stringify(earlySnap)
      );
    }

    if (!apiResolved) {
      await Promise.race([apiDone, new Promise((r) => setTimeout(r, state === "delayed_8s" ? 9500 : 2000))]);
    }
    await page.waitForTimeout(300);

    const finalSnap = await page.evaluate(() => {
      const toasts = Array.from(document.querySelectorAll("[data-sonner-toast], [role='status']"))
        .map((el) => (el.textContent || "").trim())
        .filter((t) => /theme|locked|webmaster|fixed/i.test(t));
      const toggle = document.querySelector('[data-theme-toggle="true"]');
      return {
        cls: document.documentElement.className,
        isDark: document.documentElement.classList.contains("dark"),
        isLight: document.documentElement.classList.contains("light"),
        colorScheme: document.documentElement.style.colorScheme,
        themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute("content") || "",
        toasts,
        hasToggle: Boolean(toggle),
        ariaDisabled: toggle?.getAttribute("aria-disabled") || null,
        ariaLabel: toggle?.getAttribute("aria-label") || null,
        cachedPolicy: localStorage.getItem("lc_theme_policy_v1"),
      };
    });

    // Determine expected final theme:
    // - request_fails + no cache -> falls back to OS scheme (never dark)
    // - no_cache / stale_locked_dark / delayed_8s (once settled) -> live policy's effective theme
    const wantTheme = state === "request_fails" ? osScheme : expectedEffective(policy, osScheme);
    const wantColor = wantTheme === "dark" ? "#0a111e" : "#f8fafc";
    const themeOk =
      (wantTheme === "dark" ? finalSnap.isDark && !finalSnap.isLight : finalSnap.isLight && !finalSnap.isDark) &&
      finalSnap.themeColor === wantColor &&
      finalSnap.colorScheme === wantTheme;
    const noLoadToast = finalSnap.toasts.length === 0;
    const noErrors = pageErrors.length === 0;

    let lockedAttrOk = true;
    if (state !== "request_fails" && policy.locked && finalSnap.hasToggle) {
      lockedAttrOk =
        finalSnap.ariaDisabled === "true" &&
        finalSnap.ariaLabel === "Theme is fixed by the site admin";
    }

    check(
      themeOk && noLoadToast && noErrors && lockedAttrOk,
      `Combo [${label}] -> ${wantTheme}, 0 load toasts${policy.locked && state !== "request_fails" ? ", locked toggle attrs" : ""}`,
      JSON.stringify({ wantTheme, finalSnap, pageErrors })
    );
  } finally {
    if (delayTimer) clearTimeout(delayTimer);
    await context.close();
  }
}

async function runSpecialChecks(browser, baseUrl, setHtmlBuilder) {
  // A. Edge-injected snapshot beats stale `locked dark` cache on frame 0 (<= 1 class mutation)
  {
    setHtmlBuilder((urlObj, baseHtml) => {
      if (urlObj.searchParams.get("edge") === "system") {
        const snap = {
          v: 1,
          generatedAt: Date.now(),
          hasSettings: true,
          themePolicy: { mode: "system", locked: false },
          settings: { siteName: "LinkCloud", themePolicy: { mode: "system", locked: false } },
        };
        return baseHtml.replace(
          "<!--LC_BOOTSTRAP_SLOT-->",
          `<script id="lc-initial-state" type="application/json">${JSON.stringify(snap)}</script>`
        );
      }
      if (urlObj.searchParams.get("edge") === "fail") {
        const snap = {
          v: 1,
          generatedAt: Date.now(),
          hasSettings: false,
          themePolicy: { mode: "system", locked: false },
          settings: null,
        };
        return baseHtml.replace(
          "<!--LC_BOOTSTRAP_SLOT-->",
          `<script id="lc-initial-state" type="application/json">${JSON.stringify(snap)}</script>`
        );
      }
      return baseHtml;
    });

    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light" });
    await context.addInitScript(() => {
      window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
        apiKey: "mock-local-test-api-key-only-00000",
        authDomain: "linkcloud-test-mock.firebaseapp.com",
        projectId: "linkcloud-test-mock",
      };
      localStorage.setItem("lc_theme_policy_v1", JSON.stringify({ mode: "dark", locked: true }));
      localStorage.setItem("lc_cached_site_settings", JSON.stringify({ siteName: "LinkCloud", websiteTheme: "dark" }));
      window.__lcMutations = [];
      new MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.target === document.documentElement) {
            window.__lcMutations.push(document.documentElement.className);
          }
        }
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ["class"] });
    });
    let publicSettingsFetched = 0;
    await context.route("**/*", (route) => {
      const u = route.request().url();
      if (u.startsWith(`${baseUrl}/api/public/site-settings`)) {
        publicSettingsFetched++;
        return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
      }
      if (u.startsWith(`${baseUrl}/api/`)) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ pages: [], faqs: [], announcements: [] }) });
      }
      if (u.startsWith(baseUrl)) return route.continue();
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/?edge=system`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-theme-toggle="true"]:visible', { timeout: 8000 });
    await page.waitForTimeout(200);
    const res = await page.evaluate(() => ({
      cls: document.documentElement.className,
      mutations: window.__lcMutations,
      themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
      cachedPolicy: localStorage.getItem("lc_theme_policy_v1"),
      toasts: Array.from(document.querySelectorAll("[data-sonner-toast]")).map((e) => e.textContent),
    }));
    const everDark = res.mutations.some((c) => /\bdark\b/.test(c)) || /\bdark\b/.test(res.cls);
    check(
      !everDark &&
        /\blight\b/.test(res.cls) &&
        res.mutations.length <= 1 &&
        res.themeColor === "#f8fafc" &&
        res.toasts.length === 0 &&
        publicSettingsFetched === 0,
      "Special A: Edge hasSettings=true (system) beats stale locked-dark cache on frame 0 (never dark, <=1 class mutation, 0 toasts, skips redundant /api/public/site-settings)",
      JSON.stringify({ res, publicSettingsFetched })
    );

    // B. Live OS colorScheme change while mode === "system" (no user override)
    await page.emulateMedia({ colorScheme: "dark" });
    await page.waitForFunction(() => document.documentElement.classList.contains("dark"), { timeout: 2500 }).catch(() => {});
    const afterOsDark = await page.evaluate(() => ({
      isDark: document.documentElement.classList.contains("dark"),
      themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
      mqlMatches: window.matchMedia("(prefers-color-scheme: dark)").matches,
      userPref: localStorage.getItem("lc_user_theme_preference"),
    }));
    await page.emulateMedia({ colorScheme: "light" });
    await page.waitForFunction(() => document.documentElement.classList.contains("light"), { timeout: 2500 }).catch(() => {});
    const afterOsLight = await page.evaluate(() => ({
      isLight: document.documentElement.classList.contains("light"),
      themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
      toasts: Array.from(document.querySelectorAll("[data-sonner-toast]")).map((e) => e.textContent),
    }));
    check(
      afterOsDark.isDark && afterOsDark.themeColor === "#0a111e" &&
        afterOsLight.isLight && afterOsLight.themeColor === "#f8fafc" &&
        afterOsLight.toasts.length === 0,
      "Special B: OS prefers-color-scheme updates live when mode === 'system' (0 toasts)",
      JSON.stringify({ afterOsDark, afterOsLight })
    );

    // C. Clicking toggle when unlocked flips theme and saves lc_user_theme_preference
    const toggle = page.locator('[data-theme-toggle="true"]:visible').first();
    await toggle.click();
    await page.waitForTimeout(200);
    const afterClick = await page.evaluate(() => ({
      isDark: document.documentElement.classList.contains("dark"),
      userPref: localStorage.getItem("lc_user_theme_preference"),
      lockedToasts: Array.from(document.querySelectorAll("[data-sonner-toast]"))
        .map((e) => e.textContent || "")
        .filter((t) => /fixed|locked/i.test(t)),
    }));
    check(
      afterClick.isDark && afterClick.userPref === "dark" && afterClick.lockedToasts.length === 0,
      "Special C: Tapping toggle when unlocked flips theme to dark and saves lc_user_theme_preference (no locked toast)",
      JSON.stringify(afterClick)
    );
    await context.close();
  }

  // D. Edge hasSettings: false + no cache + failing API -> follows OS light (NEVER dark)
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light" });
    await context.addInitScript(() => {
      window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
        apiKey: "mock-local-test-api-key-only-00000",
        authDomain: "linkcloud-test-mock.firebaseapp.com",
        projectId: "linkcloud-test-mock",
      };
      localStorage.clear();
    });
    await context.route("**/*", (route) => {
      const u = route.request().url();
      if (u.startsWith(`${baseUrl}/api/public/site-settings`)) {
        return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
      }
      if (u.startsWith(`${baseUrl}/api/`)) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ pages: [], faqs: [], announcements: [] }) });
      }
      if (u.startsWith(baseUrl)) return route.continue();
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/?edge=fail`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(300);
    const res = await page.evaluate(() => ({
      isLight: document.documentElement.classList.contains("light"),
      isDark: document.documentElement.classList.contains("dark"),
      toasts: Array.from(document.querySelectorAll("[data-sonner-toast]")).map((e) => e.textContent),
    }));
    check(
      res.isLight && !res.isDark && res.toasts.length === 0,
      "Special D: Edge hasSettings=false + no cache + 500 API stays OS light (never dark, 0 toasts)",
      JSON.stringify(res)
    );
    await context.close();
  }

  // E. Tapping toggle when confirmed dark locked emits exact toast "Theme is fixed by the site admin"
  {
    setHtmlBuilder(null);
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
    await context.addInitScript(() => {
      window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
        apiKey: "mock-local-test-api-key-only-00000",
        authDomain: "linkcloud-test-mock.firebaseapp.com",
        projectId: "linkcloud-test-mock",
      };
      // Seed user override light to prove locked overrides visitor preference
      localStorage.setItem("lc_user_theme_preference", "light");
    });
    await context.route("**/*", (route) => {
      const u = route.request().url();
      if (u.startsWith(`${baseUrl}/api/public/site-settings`)) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            hasSettings: true,
            themePolicy: { mode: "dark", locked: true },
            settings: { siteName: "LinkCloud", themePolicy: { mode: "dark", locked: true } },
          }),
        });
      }
      if (u.startsWith(`${baseUrl}/api/`)) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ pages: [], faqs: [], announcements: [] }) });
      }
      if (u.startsWith(baseUrl)) return route.continue();
      return route.abort();
    });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-theme-toggle="true"][aria-disabled="true"]', { timeout: 6000 });
    await page.waitForTimeout(200);
    const toastsBefore = await page.locator("[data-sonner-toast]").count();
    await page.locator('[data-theme-toggle="true"]:visible').first().click({ force: true });
    await page.waitForTimeout(300);
    const afterTap = await page.evaluate(() => {
      const toggle = document.querySelector('[data-theme-toggle="true"]');
      const toasts = Array.from(document.querySelectorAll("[data-sonner-toast]")).map((e) => (e.textContent || "").trim());
      return {
        isDark: document.documentElement.classList.contains("dark"),
        ariaDisabled: toggle?.getAttribute("aria-disabled"),
        ariaLabel: toggle?.getAttribute("aria-label"),
        dataLocked: toggle?.getAttribute("data-theme-locked"),
        toasts,
      };
    });
    check(
      toastsBefore === 0 &&
        afterTap.isDark &&
        afterTap.ariaDisabled === "true" &&
        afterTap.ariaLabel === "Theme is fixed by the site admin" &&
        afterTap.dataLocked === "true" &&
        afterTap.toasts.some((t) => t.includes("Theme is fixed by the site admin")),
      "Special E: Confirmed dark locked overrides user pref, shows 0 toasts on load, and emits 'Theme is fixed by the site admin' only when tapped",
      JSON.stringify({ toastsBefore, afterTap })
    );
    await context.close();
  }
}

async function main() {
  await runUnitChecks();

  let htmlBuilder = null;
  const { server, baseUrl } = await startStaticServer((u, base) => (htmlBuilder ? htmlBuilder(u, base) : base));
  const browser = await chromium.launch({
    headless: true,
    ...(EXEC_PATH ? { executablePath: EXEC_PATH } : {}),
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  try {
    const fastCombos = [];
    const delayedCombos = [];
    for (const policySpec of POLICIES) {
      for (const osScheme of OS_SCHEMES) {
        for (const state of STATES) {
          const item = { policySpec, osScheme, state };
          if (state === "delayed_8s") delayedCombos.push(item);
          else fastCombos.push(item);
        }
      }
    }

    // Run 24 fast combos in batches of 8
    for (let i = 0; i < fastCombos.length; i += 8) {
      await Promise.all(fastCombos.slice(i, i + 8).map((c) => runCombo(browser, baseUrl, c)));
    }
    // Run all 8 delayed_8s combos concurrently (~9s total instead of 64s)
    await Promise.all(delayedCombos.map((c) => runCombo(browser, baseUrl, c)));

    // Special assertions (edge override, OS live change, unlock/lock toggle, fail-open)
    await runSpecialChecks(browser, baseUrl, (fn) => {
      htmlBuilder = fn;
    });
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }

  console.log(`\nH1 Theme Policy Summary: ${passed} passed, ${failed} failed (32 matrix combos + 8 early-frame + unit + special checks)`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
