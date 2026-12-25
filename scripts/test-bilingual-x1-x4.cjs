/**
 * Comprehensive X1–X5 Bilingual Coverage, Clean Templates, FAQ Translation Fill,
 * Webmaster Coverage UI & Mobile Responsive Verification Suite.
 *
 * Strictly offline & mocked (zero live Firestore reads/writes, zero deploys).
 */
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const esbuild = require("esbuild");
const { chromium } = require("playwright-core");

const ROOT = path.resolve(__dirname, "..");
const APP_DIR = path.join(ROOT, "artifacts", "linkcloud");
const DIST_DIR = path.join(ROOT, "dist");

let passed = 0;
let failed = 0;

function check(cond, label, detail = "") {
  if (cond) {
    console.log(`  PASS: ${label}`);
    passed++;
  } else {
    console.error(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
}

async function asyncCheck(label, fn) {
  try {
    await fn();
    console.log(`  PASS: ${label}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${label} — ${err?.message || err}`);
    failed++;
  }
}

function loadTs(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const out = path.join(
    "/tmp",
    `lc_x1x4_${relPath.replace(/[^a-z0-9]/gi, "_")}_${process.pid}.cjs`
  );
  esbuild.buildSync({
    entryPoints: [fullPath],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: out,
    logLevel: "silent",
    external: ["firebase-admin", "esbuild"],
  });
  delete require.cache[require.resolve(out)];
  return require(out);
}

function makeMemoryStorage(initialDocs = {}) {
  const docs = new Map();
  for (const [k, v] of Object.entries(initialDocs)) {
    docs.set(k, JSON.parse(JSON.stringify(v)));
  }
  const auditLogs = [];
  return {
    _docs: docs,
    _auditLogs: auditLogs,
    async getDoc(docPath) {
      const val = docs.get(docPath);
      return val ? JSON.parse(JSON.stringify(val)) : null;
    },
    async setDoc(docPath, data, opts = false) {
      const shouldMerge = opts === true || Boolean(opts && opts.merge);
      if (shouldMerge && docs.has(docPath)) {
        docs.set(docPath, {
          ...docs.get(docPath),
          ...JSON.parse(JSON.stringify(data)),
        });
      } else {
        docs.set(docPath, JSON.parse(JSON.stringify(data)));
      }
    },
    async createDoc(docPath, data) {
      if (docs.has(docPath)) {
        const err = new Error(`Document already exists: ${docPath}`);
        err.code = "already-exists";
        throw err;
      }
      docs.set(docPath, JSON.parse(JSON.stringify(data)));
    },
    async deleteDoc(docPath) {
      docs.delete(docPath);
    },
    async listDocs(colPath) {
      const prefix = colPath.replace(/\/+$/, "") + "/";
      const out = [];
      for (const [k, v] of docs.entries()) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        if (rest.includes("/")) continue;
        out.push({ id: rest, data: JSON.parse(JSON.stringify(v)) });
      }
      return out;
    },
    async listCollection(colPath) {
      const prefix = colPath.replace(/\/+$/, "") + "/";
      const out = [];
      for (const [k, v] of docs.entries()) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        if (rest.includes("/")) continue;
        out.push({ id: rest, ...JSON.parse(JSON.stringify(v)) });
      }
      return out;
    },
    async addAuditLog(entry) {
      auditLogs.push(JSON.parse(JSON.stringify(entry)));
    },
    async invalidatePublicCache() {},
  };
}

function findChromiumExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function startDistServer(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || "/").split("?")[0];
      let filePath = path.join(dir, reqPath === "/" ? "index.html" : reqPath);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(dir, "index.html");
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, port: server.address().port });
    });
  });
}

async function run() {
  console.log("=== LinkCloud X1–X5 Bilingual Coverage & Quality Suite ===");

  const schema = loadTs("artifacts/linkcloud/src/lib/cms-schema.ts");
  const cov = loadTs("artifacts/linkcloud/src/lib/i18n-coverage.ts");
  const faqsSeed = loadTs("artifacts/linkcloud/src/lib/default-faqs-seed.ts");
  const helpSeed = loadTs("artifacts/linkcloud/src/lib/default-help-articles-seed.ts");
  const cmsCore = loadTs("artifacts/linkcloud/src/server/cms-core.ts");
  const legalContent = loadTs("artifacts/linkcloud/src/lib/legal-content.ts");

  const allSlugs = [
    "about",
    "faq",
    "help",
    "contact",
    "complaint",
    "privacy",
    "terms",
    "dmca",
    "disclaimer",
  ];

  // ── X1: 9 CMS Templates Complete Bilingual Parity ──
  console.log("\n[X1] CMS Templates (9/9)");
  for (const slug of allSlugs) {
    const tpl = schema.buildDefaultCmsSeedTemplate(slug, "");
    const pageCov = cov.getCmsPageTranslationCoverage(tpl);
    const blockCov = cov.getCmsBlockTranslationCoverage(tpl.blocks, tpl.blocksHi);
    const enHeadings = (tpl.blocks || []).filter((b) => b.heading?.trim()).length;
    const hiHeadings = (tpl.blocksHi || []).filter((b) => b.heading?.trim()).length;
    check(
      pageCov.hasEn &&
        pageCov.hasHi &&
        pageCov.missingEnFields.length === 0 &&
        pageCov.missingHiFields.length === 0 &&
        pageCov.identicalFields.length === 0 &&
        blockCov.missingHiHeadings === 0 &&
        blockCov.emptyHiBlocks === 0 &&
        enHeadings === hiHeadings &&
        Boolean(tpl.seo?.seoTitleHi?.trim()) &&
        Boolean(tpl.seo?.seoDescriptionHi?.trim()),
      `X1 CMS /${slug}: EN+HI title/desc/SEO, ${enHeadings}/${hiHeadings} heading parity, 0 empty HI blocks, 0 identical HI===EN`,
      JSON.stringify({ pageCov, blockCov, enHeadings, hiHeadings })
    );
  }

  // ── X1: 25 Default FAQs & 24 Default Help Articles ──
  console.log("\n[X1/X3] Default FAQs (25) & Help Articles (24)");
  const forbiddenFaqClaims = /\b(guarantee|100%|instant|verified owner|within 24 hours|24 घंटे|100%|गारंटी|तुरंत|सत्यापित मालिक)\b/i;
  let faqOk = faqsSeed.DEFAULT_HINDI_FAQS.length === 25;
  const faqIssues = [];
  for (const f of faqsSeed.DEFAULT_HINDI_FAQS) {
    const c = cov.getFaqTranslationCoverage(f);
    if (!c.hasEn || !c.hasHi || c.missingEnFields.length || c.missingHiFields.length || c.identicalFields.length) {
      faqOk = false;
      faqIssues.push(`${f.id}: ${JSON.stringify(c)}`);
    }
    if (!cov.hasDevanagari(f.questionHi) || !cov.hasDevanagari(f.answerHi) || !cov.hasDevanagari(f.categoryHi)) {
      faqOk = false;
      faqIssues.push(`${f.id}: missing Devanagari`);
    }
    const blob = `${f.questionEn} ${f.answerEn} ${f.questionHi} ${f.answerHi}`;
    if (forbiddenFaqClaims.test(blob)) {
      faqOk = false;
      faqIssues.push(`${f.id}: forbidden claim ${blob.match(forbiddenFaqClaims)?.[0]}`);
    }
    if (f.status !== "draft" || f.enabled !== true) {
      faqOk = false;
      faqIssues.push(`${f.id}: must stay draft+enabled`);
    }
  }
  check(
    faqOk,
    "X3: All 25 default FAQs have complete EN+HI fields, Devanagari HI, draft+enabled defaults, and 0 forbidden claims",
    faqIssues.join("; ")
  );

  let helpOk = helpSeed.DEFAULT_HELP_ARTICLES.length === 24;
  const helpIssues = [];
  for (const a of helpSeed.DEFAULT_HELP_ARTICLES) {
    const c = cov.getHelpArticleTranslationCoverage(a);
    if (!c.hasEn || !c.hasHi || c.missingEnFields.length || c.missingHiFields.length || c.identicalFields.length) {
      helpOk = false;
      helpIssues.push(`${a.id}: ${JSON.stringify(c)}`);
    }
    if (!a.categoryHi || !cov.hasDevanagari(a.categoryHi)) {
      helpOk = false;
      helpIssues.push(`${a.id}: missing Devanagari categoryHi`);
    }
    if ((a.steps || []).length !== (a.stepsHi || []).length) {
      helpOk = false;
      helpIssues.push(`${a.id}: steps count mismatch`);
    }
    if ((a.troubleshooting || []).length !== (a.troubleshootingHi || []).length) {
      helpOk = false;
      helpIssues.push(`${a.id}: troubleshooting count mismatch`);
    }
  }
  check(
    helpOk,
    "X1: All 24 default Help articles have EN+HI parity including categoryHi, stepsHi, and troubleshootingHi",
    helpIssues.join("; ")
  );

  // ── X1: i18n-coverage allowlist sanity ──
  check(
    cov.isAllowlistedLatinTerm("LinkCloud") &&
      cov.isAllowlistedLatinTerm("DMCA / SEO") &&
      !cov.isIdenticalUntranslatedHindi("LinkCloud", "LinkCloud") &&
      cov.isIdenticalUntranslatedHindi("Submit a community group", "Submit a community group"),
    "X1: Allowlist permits brand/tech Latin terms while flagging untranslated English sentences"
  );

  // ── X2: Clean Template Button Open for All 9 Slugs (Draft-only) ──
  console.log("\n[X2] Clean Template UI Wiring");
  const editorSrc = fs.readFileSync(
    path.join(APP_DIR, "src/components/cms/CmsPageEditorModal.tsx"),
    "utf8"
  );
  check(
    editorSrc.includes("Load Clean EN/HI Template") &&
      !editorSrc.match(/form\.isLegalPage\s*&&\s*\(\s*<button[^>]*load_clean_template/) &&
      editorSrc.includes('seoTitleHi') &&
      editorSrc.includes('seoDescriptionHi') &&
      editorSrc.includes('seoKeywordsHi'),
    "X2: Load Clean EN/HI Template is enabled for all 9 CMS pages (draft-only confirm dialog) and Hindi SEO fields are exposed"
  );

  // ── X3: handleAdminFillMissingFaqTranslations Safety (Dry-Run vs Apply) ──
  console.log("\n[X3] FAQ Fill Missing Translations Dry-Run & Apply Safety");
  const legacyFaq1 = faqsSeed.DEFAULT_HINDI_FAQS[0]; // default-faq-001 (unedited legacy Hindi-only)
  const legacyFaq2 = faqsSeed.DEFAULT_HINDI_FAQS[1]; // default-faq-002 (EDITED by Webmaster)
  const legacyFaq3 = faqsSeed.DEFAULT_HINDI_FAQS[2]; // default-faq-003 (already bilingual)
  const store = makeMemoryStorage({
    [`faqs/${legacyFaq1.id}`]: {
      id: legacyFaq1.id,
      seedKey: legacyFaq1.seedKey,
      question: legacyFaq1.questionHi,
      answer: legacyFaq1.answerHi,
      category: legacyFaq1.category,
      sortOrder: 1,
      enabled: false,
      status: "published",
    },
    [`faqs/${legacyFaq2.id}`]: {
      id: legacyFaq2.id,
      seedKey: legacyFaq2.seedKey,
      question: "मेरा संपादित कस्टम सवाल?",
      answer: legacyFaq2.answerHi,
      category: legacyFaq2.category,
      sortOrder: 2,
      enabled: true,
      status: "published",
    },
    [`faqs/${legacyFaq3.id}`]: {
      ...legacyFaq3,
      status: "draft",
      enabled: true,
    },
    "faqs/custom-faq-999": {
      id: "custom-faq-999",
      question: "Custom question?",
      answer: "Custom answer.",
      category: "Custom",
      sortOrder: 99,
      enabled: true,
      status: "published",
    },
  });
  const actor = { uid: "wm-test", email: "owner@example.org" };

  await asyncCheck("X3: Dry-run writes 0 changes and classifies unedited / edited / complete / custom accurately", async () => {
    const resp = await cmsCore.handleAdminFillMissingFaqTranslations(store, actor, { dryRun: true });
    assert.strictEqual(resp.status, 200);
    const res = resp.body;
    assert.strictEqual(res.dryRun, true);
    assert.deepStrictEqual(res.eligibleIds, [legacyFaq1.id]);
    assert.deepStrictEqual(res.skippedEditedIds, [legacyFaq2.id]);
    assert.deepStrictEqual(res.alreadyCompleteIds, [legacyFaq3.id]);
    assert.deepStrictEqual(res.skippedCustomIds, ["custom-faq-999"]);
    assert.strictEqual(res.updatedCount, 0);
    assert.strictEqual(store._auditLogs.length, 0);
    const untouched = await store.getDoc(`faqs/${legacyFaq1.id}`);
    assert.strictEqual(untouched.questionEn, undefined, "Dry-run must not mutate Firestore");
  });

  await asyncCheck("X3: Apply fills ONLY unedited seeded FAQ, preserves status/enabled/edited/custom, logs audit entry", async () => {
    const resp = await cmsCore.handleAdminFillMissingFaqTranslations(store, actor, { dryRun: false });
    assert.strictEqual(resp.status, 200);
    const res = resp.body;
    assert.strictEqual(res.dryRun, false);
    assert.deepStrictEqual(res.updatedIds, [legacyFaq1.id]);
    const updated1 = await store.getDoc(`faqs/${legacyFaq1.id}`);
    assert.strictEqual(updated1.questionEn, legacyFaq1.questionEn);
    assert.strictEqual(updated1.answerEn, legacyFaq1.answerEn);
    assert.strictEqual(updated1.status, "published", "Must preserve status");
    assert.strictEqual(updated1.enabled, false, "Must preserve enabled");
    const edited2 = await store.getDoc(`faqs/${legacyFaq2.id}`);
    assert.strictEqual(edited2.questionEn, undefined, "Must never touch edited default FAQ");
    assert.strictEqual(edited2.question, "मेरा संपादित कस्टम सवाल?");
    const custom = await store.getDoc("faqs/custom-faq-999");
    assert.strictEqual(custom.questionHi, undefined, "Must never touch custom FAQ");
    assert.strictEqual(store._auditLogs.length, 1);
    assert.strictEqual(store._auditLogs[0].action, "FAQ Translations Filled");
  });

  await asyncCheck("X3: Auth guards exist on both CF Functions and Node API for fill-missing-translations", async () => {
    const cfSrc = fs.readFileSync(path.join(APP_DIR, "functions/api/admin/faqs.ts"), "utf8");
    const nodeSrc = fs.readFileSync(path.join(APP_DIR, "src/server/cms-api.ts"), "utf8");
    assert(cfSrc.includes("requireWebmasterAuth") && cfSrc.includes("fill-missing-translations"));
    assert(nodeSrc.includes("verifyWebmaster") && nodeSrc.includes("fill-missing-translations"));
  });

  // ── X4: Webmaster Coverage Indicators & Live Content Health ──
  console.log("\n[X4] Coverage Chips, Filters & Live Content Health");
  const managerSrc = fs.readFileSync(path.join(APP_DIR, "src/components/cms/CmsPagesManager.tsx"), "utf8");
  const adminSrc = fs.readFileSync(path.join(APP_DIR, "src/pages/admin-settings.tsx"), "utf8");
  const healthSrc = fs.readFileSync(path.join(APP_DIR, "src/components/cms/LegalOwnerFactsPanel.tsx"), "utf8");
  check(
    managerSrc.includes("getCmsPageTranslationCoverage") &&
      managerSrc.includes('value="missing_hi"') &&
      managerSrc.includes('value="missing_en"'),
    "X4: CmsPagesManager renders EN/HI coverage chips and Missing Hindi/English filter"
  );
  check(
    adminSrc.includes("getFaqTranslationCoverage") &&
      adminSrc.includes("getHelpArticleTranslationCoverage") &&
      adminSrc.includes("adminFillMissingFaqTranslations") &&
      adminSrc.includes("faqEditLang") &&
      adminSrc.includes("categoryHi"),
    "X4: admin-settings.tsx exposes coverage chips/filters, FAQ EN|HI editor tabs, Help categoryHi, and Fill Missing Translations"
  );
  check(
    healthSrc.includes("missingHiFields") && healthSrc.includes("missingEnFields"),
    "X4: LegalOwnerFactsPanel Live Content Health displays missing EN/HI translation fields"
  );
  const privacyTpl = schema.buildDefaultCmsSeedTemplate("privacy", "");
  const partialPrivacy = { ...privacyTpl, titleHi: "", blocksHi: [] };
  const healthPartial = legalContent.computeLegalPageLiveHealth(
    "privacy",
    partialPrivacy,
    null,
    legalContent.DEFAULT_LEGAL_OWNER_FACTS
  );
  check(
    healthPartial.hasTranslationGaps === true &&
      healthPartial.missingHiFields.includes("titleHi") &&
      (healthPartial.missingHiFields.includes("blocksHi") ||
        healthPartial.missingHiFields.includes("blocksHi.headings")),
    "X4: computeLegalPageLiveHealth flags missing Hindi fields accurately",
    JSON.stringify(healthPartial.missingHiFields)
  );

  // ── X5: Playwright Mobile Overflow Check (360, 390, 430 in EN & HI) ──
  console.log("\n[X5] Rendered Mobile Widths (360, 390, 430) — EN & HI");
  const routes = [
    "/",
    "/about",
    "/faq",
    "/help",
    "/contact",
    "/complaint",
    "/privacy",
    "/terms",
    "/dmca",
    "/disclaimer",
  ];
  const { server, port } = await startDistServer(DIST_DIR);
  const baseUrl = `http://127.0.0.1:${port}`;
  const executablePath = findChromiumExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  try {
    const publishedPagesMap = {};
    for (const slug of allSlugs) {
      publishedPagesMap[slug] = {
        ...schema.buildDefaultCmsSeedTemplate(slug, ""),
        status: "published",
        version: 1,
        enabled: true,
        publicVisible: true,
        footerVisible: true,
        lastPublishedAt: new Date().toISOString(),
      };
    }

    for (const lang of ["en", "hi"]) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      await ctx.addInitScript((l) => {
        window.__LINKCLOUD_TEST_FIREBASE_CONFIG__ = {
          apiKey: "mock-local-test-api-key-only-00000",
          authDomain: "linkcloud-test-mock.firebaseapp.com",
          projectId: "linkcloud-test-mock",
        };
        try {
          window.localStorage.setItem("lc_visitor_lang", l);
        } catch {}
      }, lang);
      await ctx.route("**/api/**", async (route) => {
        const url = route.request().url();
        if (url.includes("/api/faqs")) {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              faqs: faqsSeed.DEFAULT_HINDI_FAQS.slice(0, 6).map((f) => ({
                ...f,
                status: "published",
              })),
            }),
          });
        }
        if (url.includes("/api/help-articles")) {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              viewerRole: "public",
              articles: helpSeed.DEFAULT_HELP_ARTICLES.slice(0, 6).map((a) => ({
                ...a,
                status: "published",
              })),
            }),
          });
        }
        if (url.includes("/api/cms/pages")) {
          const u = new URL(url);
          const slug = u.searchParams.get("slug");
          if (slug && publishedPagesMap[slug]) {
            return route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({
                published: true,
                disabled: false,
                page: publishedPagesMap[slug],
              }),
            });
          }
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ pages: Object.values(publishedPagesMap) }),
          });
        }
        if (url.includes("/api/public/settings")) {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ settings: { siteName: "LinkCloud", faqSectionEnabled: true } }),
          });
        }
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ok: true }),
        });
      });

      const page = await ctx.newPage();
      const overflowFailures = [];
      for (const vpWidth of [360, 390, 430]) {
        await page.setViewportSize({ width: vpWidth, height: 844 });
        for (const r of routes) {
          await page.goto(`${baseUrl}${r}`, { waitUntil: "domcontentloaded" });
          await page.waitForTimeout(180);
          const m = await page.evaluate(() => ({
            sw: document.documentElement.scrollWidth,
            iw: window.innerWidth,
          }));
          if (m.sw > m.iw) {
            overflowFailures.push(`${r}@${vpWidth}: ${m.sw}>${m.iw}`);
          }
        }
      }
      check(
        overflowFailures.length === 0,
        `X5 (${lang.toUpperCase()}): Zero horizontal overflow across 10 routes × 3 mobile widths (360/390/430px)`,
        overflowFailures.join(", ")
      );

      // Verify /faq renders visitor's active language
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${baseUrl}/faq`, { waitUntil: "domcontentloaded" });
      const expectedFirstQ =
        lang === "hi"
          ? faqsSeed.DEFAULT_HINDI_FAQS[0].questionHi
          : faqsSeed.DEFAULT_HINDI_FAQS[0].questionEn;
      try {
        await page.waitForFunction(
          (q) => document.body.innerText.includes(q),
          expectedFirstQ,
          { timeout: 5000 }
        );
      } catch {}
      const faqText = await page.evaluate(() => document.body.innerText);
      const htmlLang = await page.evaluate(() => document.documentElement.lang);
      check(
        faqText.includes(expectedFirstQ) && htmlLang === lang,
        `X3 (${lang.toUpperCase()}): /faq renders localized FAQ copy in visitor language (html lang=${htmlLang})`,
        faqText.slice(0, 220).replace(/\n/g, " | ")
      );
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.close();
  }

  console.log(`\nX1–X5 Bilingual Suite Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
