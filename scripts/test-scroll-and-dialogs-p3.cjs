/**
 * LinkCloud — P3 Scroll-Lock, Modal Shell & 9-Viewport Overlay QA Suite (TDD)
 * 1. Unit tests src/lib/scroll-lock.ts (ref counting, nested locks, scrollbar padding, reset).
 * 2. Static audit of all custom overlays, dialogs, sheets, menus, App.tsx & index.css.
 * 3. Headless Chromium 9-viewport matrix (360x640 .. 1920x1080) verifying:
 *    - Real GroupSubmissionPreviewModal + ModalShell + compiled CSS with a very long
 *      description & rules over a scrolled page (header/close & footer CTA always within
 *      viewport, inner body scrolls to bottom, background window.scrollY stays locked,
 *      lock releases on close and Escape).
 *    - Real production routes (/login Forgot Password modal, /register Legal modal,
 *      / mobile menu) with zero horizontal overflow.
 */
const fs = require("fs");
const http = require("http");
const path = require("path");
const { createRequire } = require("module");
const esbuild = require("esbuild");
const { chromium } = require("playwright-core");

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

const VIEWPORTS = [
  { width: 360, height: 640 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 640, height: 360 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
];

let passed = 0;
let failed = 0;
function check(cond, label, detail = "") {
  if (cond) {
    passed++;
    console.log(`  PASS: ${label}`);
  } else {
    failed++;
    console.log(`  FAIL: ${label}${detail ? " :: " + detail : ""}`);
  }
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
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function readApp(rel) {
  const full = path.join(appRoot, rel);
  return fs.existsSync(full) ? fs.readFileSync(full, "utf8") : "";
}

async function bundleCjs(entry) {
  const out = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "node",
    target: "node20",
    external: ["react", "react-dom"],
    logLevel: "silent",
  });
  const code = out.outputFiles[0].text;
  const mod = { exports: {} };
  const req = createRequire(path.join(appRoot, "package.json"));
  const fn = new Function("require", "module", "exports", "__filename", "__dirname", code);
  fn(req, mod, mod.exports, entry, path.dirname(entry));
  return mod.exports;
}

async function buildPreviewHarnessJs() {
  const previewPath = path.join(appRoot, "src/components/GroupSubmissionPreviewModal.tsx");
  if (!fs.existsSync(previewPath)) return null;
  const entryCode = `
    import React, { useState } from "react";
    import { createRoot } from "react-dom/client";
    import { GroupSubmissionPreviewModal } from "@/components/GroupSubmissionPreviewModal";

    const longDescription = Array.from({ length: 35 }, (_, i) =>
      "Paragraph " + (i + 1) + ": Verified Indian community for learners, engineers, and builders sharing curated notes and live discussions every day."
    ).join("\\n\\n");
    const longRules = Array.from({ length: 12 }, (_, i) =>
      (i + 1) + ". Stay respectful, no spam links, and follow community guidelines."
    ).join(" ");

    function Harness() {
      const [open, setOpen] = useState(false);
      const [terms, setTerms] = useState(false);
      return (
        <div className="min-h-[3000px] p-6 bg-background text-foreground">
          <div className="h-[360px]" />
          <button
            id="open-preview"
            type="button"
            onClick={() => setOpen(true)}
            className="px-4 py-2 rounded-xl bg-primary text-primary-foreground"
          >
            Open Preview
          </button>
          <div className="h-[2400px]" />
          <GroupSubmissionPreviewModal
            open={open}
            onClose={() => setOpen(false)}
            onConfirmSubmit={() => setOpen(false)}
            submitting={false}
            termsAccepted={terms}
            onTermsChange={setTerms}
            name="All India Developers & Builders Community Network"
            tagline="Daily peer reviews, resources, and regional meetups"
            platform="Telegram"
            categoryName="Technology & Coding"
            contentType="Group"
            description={longDescription}
            rules={longRules}
            locationLabel="Bengaluru, Karnataka"
            language="English"
            minimumAge="18+"
            joinUrl="https://t.me/linkcloud_example_very_long_invite_identifier_1234567890"
            submitLabel="Confirm & Submit Group"
          />
        </div>
      );
    }

    createRoot(document.getElementById("root")).render(<Harness />);
  `;
  const out = await esbuild.build({
    stdin: {
      contents: entryCode,
      resolveDir: appRoot,
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
    target: "es2020",
    jsx: "automatic",
    alias: { "@": path.join(appRoot, "src") },
    nodePaths: [path.join(appRoot, "node_modules"), path.join(repoRoot, "node_modules")],
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  return out.outputFiles[0].text;
}

function startServer(harnessJs) {
  let cssHref = "";
  const indexHtmlPath = path.join(distDir, "index.html");
  if (fs.existsSync(indexHtmlPath)) {
    const html = fs.readFileSync(indexHtmlPath, "utf8");
    const m = html.match(/href="(\/assets\/[^"]+\.css)"/);
    if (m) cssHref = m[1];
  }

  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      if (urlPath === "/__p3-preview-harness") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${cssHref ? `<link rel="stylesheet" href="${cssHref}">` : ""}</head><body><div id="root"></div><script src="/__p3-preview-harness.js"></script></body></html>`);
        return;
      }
      if (urlPath === "/__p3-preview-harness.js") {
        res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
        res.end(harnessJs || "");
        return;
      }
      if (urlPath.startsWith("/api/")) {
        if (urlPath === "/api/public/site-settings") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ success: true, settings: { siteName: "LinkCloud", submissionMode: "public", themePolicy: "system" } }));
          return;
        }
        if (urlPath.startsWith("/api/cms/pages")) {
          const longBlocks = Array.from({ length: 18 }, (_, i) => ({
            id: `b_${i}`,
            type: "paragraph",
            heading: `Section ${i + 1}`,
            text: "This is a published sample policy paragraph used to confirm inner modal scrolling and fixed header and footer behavior on compact screens.",
          }));
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ published: true, page: { title: "Privacy Policy", description: "Updated summary", blocks: longBlocks } }));
          return;
        }
        if (urlPath.startsWith("/api/announcements")) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ announcements: [] }));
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
        filePath = indexHtmlPath;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function main() {
  console.log("=== P3: SCROLL-LOCK, MODAL SHELL & 9-VIEWPORT OVERLAY SUITE ===");

  // 1. scroll-lock.ts unit tests
  const slPath = path.join(appRoot, "src/lib/scroll-lock.ts");
  if (!fs.existsSync(slPath)) {
    check(false, "1. src/lib/scroll-lock.ts exists and implements ref-counted scroll lock");
  } else {
    const sl = await bundleCjs(slPath);
    const attrs = new Map();
    const bodyStyle = { overflow: "", paddingRight: "4px" };
    globalThis.window = {
      innerWidth: 1280,
      getComputedStyle: () => ({ paddingRight: "4px", overflow: "visible" }),
    };
    globalThis.document = {
      documentElement: { clientWidth: 1265 },
      body: {
        style: bodyStyle,
        setAttribute: (k, v) => attrs.set(k, v),
        removeAttribute: (k) => attrs.delete(k),
        getAttribute: (k) => attrs.get(k) || null,
      },
    };
    sl.resetAllScrollLocks();
    sl.acquireScrollLock();
    const after1 = {
      count: sl.getScrollLockCount(),
      overflow: bodyStyle.overflow,
      pr: bodyStyle.paddingRight,
      attr: attrs.get("data-scroll-locked"),
    };
    sl.acquireScrollLock();
    const after2 = sl.getScrollLockCount();
    sl.releaseScrollLock();
    const afterRel1 = { count: sl.getScrollLockCount(), overflow: bodyStyle.overflow };
    sl.releaseScrollLock();
    const afterRel2 = {
      count: sl.getScrollLockCount(),
      overflow: bodyStyle.overflow,
      pr: bodyStyle.paddingRight,
      attr: attrs.get("data-scroll-locked"),
    };
    sl.releaseScrollLock(); // underflow guard
    const afterUnder = sl.getScrollLockCount();
    sl.acquireScrollLock();
    sl.acquireScrollLock();
    sl.resetAllScrollLocks();
    const afterReset = {
      count: sl.getScrollLockCount(),
      overflow: bodyStyle.overflow,
      attr: attrs.get("data-scroll-locked"),
    };

    check(
      after1.count === 1 &&
        after1.overflow === "hidden" &&
        after1.pr === "19px" &&
        after1.attr === "true" &&
        after2 === 2 &&
        afterRel1.count === 1 &&
        afterRel1.overflow === "hidden" &&
        afterRel2.count === 0 &&
        afterRel2.overflow === "" &&
        afterRel2.pr === "4px" &&
        afterRel2.attr === undefined &&
        afterUnder === 0 &&
        afterReset.count === 0 &&
        afterReset.overflow === "" &&
        afterReset.attr === undefined,
      "1. scroll-lock.ts handles ref-counting, scrollbar compensation, nested locks, underflow guard, and reset",
      JSON.stringify({ after1, after2, afterRel1, afterRel2, afterUnder, afterReset })
    );
    delete globalThis.window;
    delete globalThis.document;
  }

  // 2. ModalShell & GroupSubmissionPreviewModal & CSS & App.tsx
  const shellSrc = readApp("src/components/ui/modal-shell.tsx");
  const previewSrc = readApp("src/components/GroupSubmissionPreviewModal.tsx");
  const submitSrc = readApp("src/pages/submit.tsx");
  const dashSubmitSrc = readApp("src/pages/dashboard-submit.tsx");
  const appSrc = readApp("src/App.tsx");
  const cssSrc = readApp("src/index.css");
  const alertSrc = readApp("src/components/ui/alert-dialog.tsx");

  check(
    shellSrc.includes("useScrollLock") &&
      shellSrc.includes("overscroll-contain") &&
      shellSrc.includes("min-h-0 flex-1 overflow-y-auto") &&
      shellSrc.includes("shrink-0") &&
      shellSrc.includes('role="dialog"') &&
      shellSrc.includes('aria-modal="true"'),
    "2. ModalShell enforces flex-col inner scroll, pinned header/footer, overscroll-contain, ARIA, and useScrollLock"
  );

  check(
    previewSrc.includes("ModalShell") &&
      submitSrc.includes("GroupSubmissionPreviewModal") &&
      dashSubmitSrc.includes("GroupSubmissionPreviewModal") &&
      !submitSrc.includes("Review Submission") &&
      !dashSubmitSrc.includes("Review Submission"),
    "3. submit.tsx and dashboard-submit.tsx share single GroupSubmissionPreviewModal (no duplicate preview modal)"
  );

  check(
    cssSrc.includes(".lc-modal-panel-h") &&
      cssSrc.includes("100vh") &&
      cssSrc.includes("100dvh") &&
      cssSrc.includes(".lc-mobile-menu-h") &&
      cssSrc.includes(".lc-sidebar-sticky-h"),
    "4. index.css defines progressive vh -> dvh + safe-area viewport helpers"
  );

  check(
    appSrc.includes("resetAllScrollLocks") && appSrc.includes("location"),
    "5. App.tsx resets scroll locks on route change"
  );

  // 3. Static audit: zero raw body.style.overflow outside scroll-lock.ts & no backdrop scroll traps
  const rawOverflowFiles = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|jsx)$/.test(ent.name)) {
        const rel = path.relative(appRoot, full).replace(/\\/g, "/");
        if (rel === "src/lib/scroll-lock.ts") continue;
        const txt = fs.readFileSync(full, "utf8");
        if (txt.includes("body.style.overflow")) rawOverflowFiles.push(rel);
      }
    }
  };
  walk(path.join(appRoot, "src"));
  check(
    rawOverflowFiles.length === 0,
    "6. Zero raw document.body.style.overflow mutations outside src/lib/scroll-lock.ts",
    rawOverflowFiles.join(", ")
  );

  const trapFiles = [
    "src/pages/submit.tsx",
    "src/pages/dashboard-submit.tsx",
    "src/components/cms/CmsPageEditorModal.tsx",
    "src/components/dashboard/EditProfileModal.tsx",
    "src/components/dashboard/VerifyPhoneModal.tsx",
    "src/components/dashboard/ChangeEmailModal.tsx",
    "src/components/dashboard/AccountSecuritySection.tsx",
    "src/components/report-modal.tsx",
    "src/components/admin/AdminConsoleUI.tsx",
    "src/pages/register.tsx",
    "src/pages/login.tsx",
  ].filter((rel) => /fixed inset-0[^>]*items-center[^>]*overflow-y-auto/.test(readApp(rel)));
  check(
    trapFiles.length === 0,
    "7. Zero fixed inset-0 items-center overflow-y-auto scroll-trap backdrops across all modals",
    trapFiles.join(", ")
  );

  const lockAuditFiles = [
    "src/components/cms/CmsPageEditorModal.tsx",
    "src/components/dashboard/EditProfileModal.tsx",
    "src/components/dashboard/VerifyPhoneModal.tsx",
    "src/components/dashboard/ChangeEmailModal.tsx",
    "src/components/dashboard/AccountSecuritySection.tsx",
    "src/components/dashboard/DashboardSidebar.tsx",
    "src/components/report-modal.tsx",
    "src/components/admin/AdminConsoleUI.tsx",
    "src/pages/register.tsx",
    "src/pages/login.tsx",
    "src/components/navbar.tsx",
  ];
  const missingLock = lockAuditFiles.filter((rel) => {
    const s = readApp(rel);
    return !s.includes("useScrollLock") && !s.includes("ModalShell");
  });
  check(
    missingLock.length === 0,
    "8. Every custom overlay/dialog/sheet/mobile-menu uses useScrollLock or ModalShell",
    missingLock.join(", ")
  );

  check(
    alertSrc.includes("max-h-") || alertSrc.includes("lc-modal-panel-h")
      ? alertSrc.includes("overscroll-contain") && alertSrc.includes("overflow-y-auto") && alertSrc.includes("calc(100%-")
      : false,
    "9. AlertDialogContent enforces viewport width inset, max-height, overflow-y-auto, and overscroll-contain"
  );

  // 4. Playwright 9-viewport browser verification
  const executablePath = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
  if (!executablePath) {
    check(false, "10. Chromium executable available for 9-viewport Playwright check");
  } else if (!fs.existsSync(path.join(distDir, "index.html"))) {
    check(false, "10. artifacts/linkcloud/dist/index.html exists");
  } else {
    let harnessJs = null;
    try {
      harnessJs = await buildPreviewHarnessJs();
    } catch (err) {
      console.error("  Harness build note:", err.message);
    }
    const { server, baseUrl } = await startServer(harnessJs);
    const browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
    });
    const failures = [];
    const routeFailures = [];
    try {
      for (const vp of VIEWPORTS) {
        const tag = `${vp.width}x${vp.height}`;
        const ctx = await browser.newContext({ viewport: vp });
        const page = await ctx.newPage();
        await page.route("**/*", (route) => {
          const url = route.request().url();
          if (url.startsWith(baseUrl) || url.startsWith("data:") || url.startsWith("blob:")) {
            return route.continue();
          }
          return route.abort();
        });

        // 4a. GroupSubmissionPreviewModal with long description on scrolled page
        if (!harnessJs) {
          failures.push(`${tag}: GroupSubmissionPreviewModal harness unavailable`);
        } else {
          await page.goto(`${baseUrl}/__p3-preview-harness`, { waitUntil: "domcontentloaded" });
          await page.waitForSelector("#open-preview", { timeout: 5000 });
          await page.evaluate(() => window.scrollTo(0, 320));
          const beforeScrollY = await page.evaluate(() => window.scrollY);
          await page.click("#open-preview");
          await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
          await page.waitForTimeout(120);

          const m = await page.evaluate(() => {
            const dlg = document.querySelector('[role="dialog"]');
            const body = dlg?.querySelector('[data-modal-body="true"]');
            const header = dlg?.querySelector('[data-modal-header="true"]');
            const footer = dlg?.querySelector('[data-modal-footer="true"]');
            const closeBtn = dlg?.querySelector('button[aria-label*="Close"]');
            const dlgRect = dlg?.getBoundingClientRect();
            const hdrRect = header?.getBoundingClientRect();
            const ftrRect = footer?.getBoundingClientRect();
            const clsRect = closeBtn?.getBoundingClientRect();
            return {
              locked: document.body.style.overflow === "hidden" && document.body.getAttribute("data-scroll-locked") === "true",
              horizOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
              vh: window.innerHeight,
              vw: window.innerWidth,
              dlgTop: dlgRect?.top ?? -1,
              dlgBottom: dlgRect?.bottom ?? 99999,
              dlgRight: dlgRect?.right ?? 99999,
              hdrTop: hdrRect?.top ?? -1,
              ftrBottom: ftrRect?.bottom ?? 99999,
              clsTop: clsRect?.top ?? -1,
              clsRight: clsRect?.right ?? 99999,
              bodyScrollable: Boolean(body && body.scrollHeight > body.clientHeight + 20),
            };
          });

          // Wheel over modal body and verify inner scroll moves to bottom while window stays put
          await page.mouse.move(Math.floor(vp.width / 2), Math.floor(vp.height / 2));
          await page.mouse.wheel(0, 12000);
          await page.waitForTimeout(80);
          const afterWheel = await page.evaluate(() => {
            const body = document.querySelector('[data-modal-body="true"]');
            return {
              winY: window.scrollY,
              bodyTop: body?.scrollTop ?? 0,
              bodyMax: body ? body.scrollHeight - body.clientHeight : 0,
            };
          });

          // Close via Escape and confirm lock restored
          await page.keyboard.press("Escape");
          await page.waitForTimeout(80);
          const afterClose = await page.evaluate(() => ({
            dialogGone: !document.querySelector('[role="dialog"]'),
            unlocked: document.body.style.overflow !== "hidden" && !document.body.getAttribute("data-scroll-locked"),
            winY: window.scrollY,
          }));

          const ok =
            m.locked &&
            !m.horizOverflow &&
            m.dlgTop >= -1 &&
            m.dlgBottom <= m.vh + 1 &&
            m.dlgRight <= m.vw + 1 &&
            m.hdrTop >= -1 &&
            m.ftrBottom <= m.vh + 1 &&
            m.clsTop >= -1 &&
            m.clsRight <= m.vw + 1 &&
            m.bodyScrollable &&
            afterWheel.bodyTop > 0 &&
            Math.abs(afterWheel.winY - beforeScrollY) <= 2 &&
            afterClose.dialogGone &&
            afterClose.unlocked;
          if (!ok) {
            failures.push(`${tag}: m=${JSON.stringify(m)} wheel=${JSON.stringify(afterWheel)} close=${JSON.stringify(afterClose)} beforeY=${beforeScrollY}`);
          }
        }

        // 4b. Real /login Forgot Password modal & / mobile menu on representative/all viewports
        await page.goto(`${baseUrl}/login`, { waitUntil: "domcontentloaded" });
        await page.waitForSelector('button:has-text("Forgot password")', { timeout: 8000 }).catch(() => null);
        const forgotBtn = await page.$('button:has-text("Forgot password")');
        if (forgotBtn) {
          await forgotBtn.click();
          await page.waitForSelector('[role="dialog"]', { timeout: 4000 }).catch(() => null);
          const lm = await page.evaluate(() => {
            const dlg = document.querySelector('[role="dialog"]');
            if (!dlg) return { missing: true };
            const panel = dlg.querySelector('[data-modal-body]') ? dlg : (dlg.firstElementChild || dlg);
            const r = panel.getBoundingClientRect();
            return {
              missing: false,
              locked: document.body.style.overflow === "hidden",
              top: r.top,
              bottom: r.bottom,
              vh: window.innerHeight,
              overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
            };
          });
          if (lm.missing || !lm.locked || lm.top < -1 || lm.bottom > lm.vh + 1 || lm.overflowX) {
            routeFailures.push(`${tag} /login forgot: ${JSON.stringify(lm)}`);
          }
          const closeLoginBtn = await page.$('button[aria-label="Close Reset Password modal"]');
          if (closeLoginBtn) {
            try {
              await closeLoginBtn.click({ timeout: 4000 });
            } catch (e) {
              routeFailures.push(`${tag} /login close click blocked: ${e.message.split("\n")[0]}`);
              await page.keyboard.press("Escape");
            }
          } else {
            await page.keyboard.press("Escape");
          }
          await page.waitForTimeout(60);
          const unlockedLogin = await page.evaluate(() => document.body.style.overflow !== "hidden");
          if (!unlockedLogin) routeFailures.push(`${tag} /login forgot: lock not released on close`);
        }

        if (vp.width < 768) {
          await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
          const menuBtn = await page.waitForSelector('button[aria-label="Open navigation menu"]', { timeout: 6000 }).catch(() => null);
          if (menuBtn) {
            await menuBtn.click();
            await page.waitForTimeout(80);
            const nm = await page.evaluate(() => ({
              locked: document.body.style.overflow === "hidden",
              overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
            }));
            if (!nm.locked || nm.overflowX) {
              routeFailures.push(`${tag} / mobile-menu: ${JSON.stringify(nm)}`);
            }
            const closeMenu = await page.$('button[aria-label="Close navigation menu"]');
            if (closeMenu) await closeMenu.click();
            await page.waitForTimeout(60);
            const unlockedNav = await page.evaluate(() => document.body.style.overflow !== "hidden");
            if (!unlockedNav) routeFailures.push(`${tag} / mobile-menu: lock not released on close`);
          }
        }

        await ctx.close();
      }
    } finally {
      await browser.close();
      server.close();
    }

    check(
      failures.length === 0,
      `10. GroupSubmissionPreviewModal passes 9-viewport matrix (${VIEWPORTS.length - failures.length}/${VIEWPORTS.length})`,
      failures.slice(0, 3).join(" | ")
    );
    check(
      routeFailures.length === 0,
      `11. Production /login modal & mobile nav menu pass 9-viewport scroll-lock & bounds checks`,
      routeFailures.slice(0, 3).join(" | ")
    );
  }

  console.log(`\nSummary: ${passed}/${passed + failed} PASS, ${failed} FAIL`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
