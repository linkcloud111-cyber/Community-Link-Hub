#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { buildSync } = require("esbuild");

const ROOT = path.resolve(__dirname, "..");

function bundleModule(entryRelative, prefix) {
  const out = path.join(ROOT, `.tmp-${prefix}-${process.pid}.cjs`);
  buildSync({
    entryPoints: [path.join(ROOT, entryRelative)],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: out,
    logLevel: "silent",
    define: {
      "import.meta.env": "{}",
    },
  });
  return out;
}

async function main() {
  let passed = 0;
  function check(cond, label) {
    assert(cond, label);
    passed++;
    console.log(`[PASS] ${label}`);
  }

  const mapPath = path.join(ROOT, "docs", "SEO_KEYWORD_MAP.md");
  assert(fs.existsSync(mapPath), "docs/SEO_KEYWORD_MAP.md exists");
  const mapContent = fs.readFileSync(mapPath, "utf8");
  check(
    mapContent.includes("https://community-link-hub.pages.dev") &&
      !mapContent.toLowerCase().includes("https://linkcloud.in") &&
      ["/", "/groups", "/category/:slug", "/platform/:slug", "/state/:slug", "/district/:slug", "/about", "/faq", "/help", "/contact", "/complaint"].every(
        (r) => mapContent.includes(`\`${r}\``)
      ) &&
      mapContent.includes("Hindi") &&
      mapContent.includes("Hinglish") &&
      mapContent.includes("MIN_INDEXABLE_GROUPS"),
    "1. SEO_KEYWORD_MAP.md covers all canonical public routes cleanly with EN + HI/Hinglish intent and zero linkcloud.in leaks"
  );

  const tmpCmsSchema = bundleModule("artifacts/linkcloud/src/lib/cms-schema.ts", "s5-schema");
  const tmpCmsCore = bundleModule("artifacts/linkcloud/src/server/cms-core.ts", "s5-core");
  const tmpSeoBuilder = bundleModule("artifacts/linkcloud/src/lib/seo-builder.ts", "s5-seo");

  try {
    const schema = require(tmpCmsSchema);
    const core = require(tmpCmsCore);
    const seo = require(tmpSeoBuilder);

    const guides = schema.buildSeoGuideHelpDrafts();
    const bilingualFaqs = schema.buildSeoBilingualFaqDrafts();

    check(
      guides.length === 5 &&
        guides.every(
          (g) =>
            g.status === "draft" &&
            schema.validateHelpArticlePayload(g, 5).valid &&
            !/\bthousands\b|\bmillions\b|<script/i.test(`${g.title} ${g.content} ${g.steps.join(" ")}`)
        ) &&
        guides.some((g) => /Hindi|Hinglish|सुरक्षित/i.test(g.title + g.content)) &&
        guides.some((g) => /not affiliated/i.test(g.content) || /संबद्ध नहीं/i.test(g.content)),
      "2. Five non-affiliated Help Center guide drafts validate cleanly, stay status='draft', and include EN + HI/Hinglish coverage"
    );

    check(
      bilingualFaqs.length >= 4 &&
        bilingualFaqs.every((f) => f.status === "draft") &&
        bilingualFaqs.every((f, idx) => schema.validateFaqPayload(f, bilingualFaqs.slice(0, idx)).valid) &&
        bilingualFaqs.some((f) => /not affiliated/i.test(f.answer)) &&
        bilingualFaqs.some((f) => /भागीदार नहीं|पब्लिक ग्रुप/i.test(f.question + f.answer)) &&
        bilingualFaqs.some((f) => /Agar koi group|upayog|upyog/i.test(f.question + f.answer)),
      "3. Bilingual EN + HI/Hinglish FAQ drafts validate cleanly with status='draft' and non-affiliated disclaimer"
    );

    // Seed with includeSeoDrafts: true into mock storage and verify zero public or sitemap leak
    const store = new Map();
    const mockStorage = {
      async getDoc(p) {
        return store.has(p) ? JSON.parse(JSON.stringify(store.get(p))) : null;
      },
      async setDoc(p, data, merge) {
        const prev = store.get(p) || {};
        store.set(p, merge ? { ...prev, ...JSON.parse(JSON.stringify(data)) } : JSON.parse(JSON.stringify(data)));
      },
      async deleteDoc(p) {
        store.delete(p);
      },
      async listCollection(col) {
        const prefix = col.endsWith("/") ? col : `${col}/`;
        const out = [];
        for (const [k, v] of store.entries()) {
          if (k.startsWith(prefix) && !k.slice(prefix.length).includes("/")) {
            out.push({ id: k.slice(prefix.length), ...JSON.parse(JSON.stringify(v)) });
          }
        }
        return out;
      },
      async addAuditLog() {},
    };

    const seedRes = await core.handleAdminCmsAutoSeed(
      mockStorage,
      { uid: "wm", email: "wm@test.invalid" },
      { dryRun: false, includeSeoDrafts: true }
    );
    const pubFaqs = await core.handlePublicGetFaqs(mockStorage);
    const pubHelp = await core.handlePublicGetHelpArticles(mockStorage);
    const allFaqs = await mockStorage.listCollection("faqs");
    const allHelp = await mockStorage.listCollection("help_articles");
    const sitemapRes = await seo.buildDynamicSitemapResult(mockStorage, {
      envOrigin: "https://community-link-hub.pages.dev",
    });

    check(
      seedRes.status === 200 &&
        allFaqs.length === 6 + bilingualFaqs.length &&
        allHelp.length === 5 + guides.length &&
        allFaqs.every((f) => f.status === "draft") &&
        allHelp.every((h) => h.status === "draft") &&
        pubFaqs.body.faqs.length === 0 &&
        pubHelp.body.articles.length === 0 &&
        !sitemapRes.xml.includes("help_seo_guide") &&
        !sitemapRes.xml.includes("/about"),
      "4. Draft-only S5 FAQs & guides remain isolated from public APIs and sitemap.xml until published"
    );
  } finally {
    for (const f of [tmpCmsSchema, tmpCmsCore, tmpSeoBuilder]) {
      try { fs.unlinkSync(f); } catch {}
    }
  }

  console.log(`\nS5 Keyword Map & Drafts Summary: ${passed} passed, 0 failed`);
}

main().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
