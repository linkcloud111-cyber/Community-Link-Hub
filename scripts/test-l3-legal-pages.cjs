#!/usr/bin/env node
/**
 * L3 Bilingual Legal Pages, Print Styles & Editor Warning Test Suite
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function loadTs(relPath, customRequire) {
  const fullPath = path.join(ROOT, relPath);
  const src = fs.readFileSync(fullPath, "utf8");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", transpiled);
  fn(mod.exports, customRequire || require, mod, fullPath, path.dirname(fullPath));
  return mod.exports;
}

let passed = 0;
let failed = 0;
const pendingChecks = [];
function check(name, fn) {
  const run = (async () => {
    try {
      await fn();
      passed++;
      console.log(`  PASS  ${name}`);
    } catch (err) {
      failed++;
      console.error(`  FAIL  ${name}\n        ${err.message}`);
    }
  })();
  pendingChecks.push(run);
}

console.log("=== L3 Bilingual Legal Pages & Print Suite ===");

const schema = loadTs("artifacts/linkcloud/src/lib/cms-schema.ts");

check("L3-1: All 4 legal templates stay DRAFT, effectiveDate=null, owner_review_required, with clean public copy & private internalReviewNotes", () => {
  const forbiddenPublicPhrases = [
    "owner review required",
    "draft legal notice",
    "draft legal agreement",
    "draft privacy policy",
    "draft disclaimer",
    "draft copyright",
    "not legal advice",
    "qualified legal counsel",
    "requires owner review",
    "draft:",
  ];

  for (const slug of ["privacy", "terms", "dmca", "disclaimer"]) {
    const tpl = schema.buildDefaultCmsSeedTemplate(slug, "");
    assert.strictEqual(tpl.status, "draft", `${slug} must stay draft`);
    assert.strictEqual(tpl.isLegalPage, true, `${slug} must be legal page`);
    assert.strictEqual(tpl.effectiveDate, null, `${slug} must not invent effectiveDate`);
    assert.strictEqual(tpl.reviewStatus, "owner_review_required", `${slug} must require owner review`);
    assert.ok(
      Array.isArray(tpl.internalReviewNotes) && tpl.internalReviewNotes.length >= 2,
      `${slug} must keep owner verification reminders in private internalReviewNotes`
    );
    assert.ok(tpl.titleHi && /[\u0900-\u097F]/.test(tpl.titleHi), `${slug} missing Devanagari titleHi`);
    assert.ok(Array.isArray(tpl.blocksHi) && tpl.blocksHi.length >= 3, `${slug} missing Hindi blocksHi`);

    const publicSurface = JSON.stringify({
      title: tpl.title,
      subtitle: tpl.subtitle,
      description: tpl.description,
      blocks: tpl.blocks,
      titleHi: tpl.titleHi,
      subtitleHi: tpl.subtitleHi,
      descriptionHi: tpl.descriptionHi,
      blocksHi: tpl.blocksHi,
      seo: tpl.seo,
    }).toLowerCase();

    for (const phrase of forbiddenPublicPhrases) {
      assert.ok(
        !publicSurface.includes(phrase),
        `${slug} public content must NOT expose internal phrase: "${phrase}"`
      );
    }
    assert.ok(!/linkcloud\.in/i.test(publicSurface), `${slug} must not reference inactive legacy domain`);
  }
});

check("L3-2: Privacy policy discloses real verified stack, exact localStorage keys, cookies, server logs, retention defaults & deletion flow", () => {
  const privacy = schema.buildDefaultCmsSeedTemplate("privacy", "");
  const text = JSON.stringify({
    description: privacy.description,
    blocks: privacy.blocks,
    blocksHi: privacy.blocksHi,
  });
  for (const needle of [
    "Firebase",
    "Cloudflare",
    "Turnstile",
    "Mailjet",
    "Resend",
    "Cloudinary",
    "does not use Firebase Storage",
    "Google Fonts",
    "first-party advertising or tracking cookies",
    "saved_email",
    "lc_user_theme_preference",
    "lc_cached_home_feed_v1",
    "lc_cached_taxonomy_v1",
    "lc_dismissed_announcement_*",
    "email_verify_expires",
    "linkcloud_submit_draft",
    "submissionRateLimits",
    "audit_logs",
    "auth_event_logs",
    "mail_logs",
    "DISABLED by default",
    "anonymized",
    "deletedAccounts",
  ]) {
    assert.ok(text.includes(needle), `Privacy policy missing real fact: ${needle}`);
  }
});

check("L3-3: DMCA & Disclaimer avoid fake US agent claim and blanket liability waivers, and Terms covers governing law & disputes", () => {
  const dmcaText = JSON.stringify(schema.buildDefaultCmsSeedTemplate("dmca", "").blocks);
  assert.ok(dmcaText.includes("Copyright Act, 1957"), "DMCA must reference Indian Copyright Act 1957");
  assert.ok(dmcaText.includes("does not claim statutory certification or registration as a US Copyright Office designated agent"));
  assert.ok(dmcaText.includes("Counter-Notice"));
  assert.ok(dmcaText.includes("Repeat Infringer"));

  const discText = JSON.stringify(schema.buildDefaultCmsSeedTemplate("disclaimer", "").blocks);
  assert.ok(discText.includes("OTP"), "Disclaimer must include scam awareness");
  assert.ok(discText.includes("cannot legally be excluded"), "Disclaimer must avoid blanket liability waiver");

  const termsText = JSON.stringify(schema.buildDefaultCmsSeedTemplate("terms", "").blocks);
  assert.ok(termsText.includes("Governing Law"), "Terms must include governing law");
  assert.ok(termsText.includes("Dispute Resolution"), "Terms must include dispute resolution");
  assert.ok(termsText.includes("laws of India"), "Terms must reflect Indian jurisdiction context");
});

check("L3-4: validateAndNormalizeCmsPageInput preserves Hindi & private fields; public CMS projection strips reviewStatus & internalReviewNotes", async () => {
  const privacy = schema.buildDefaultCmsSeedTemplate("privacy", "");
  const res = schema.validateAndNormalizeCmsPageInput(privacy);
  assert.strictEqual(res.valid, true, res.error || "Expected valid privacy draft");
  assert.ok(res.normalized.titleHi, "Normalized doc must preserve titleHi");
  assert.ok(Array.isArray(res.normalized.blocksHi) && res.normalized.blocksHi.length > 0, "Must preserve blocksHi");
  assert.strictEqual(res.normalized.reviewStatus, "owner_review_required");
  assert.ok(Array.isArray(res.normalized.internalReviewNotes) && res.normalized.internalReviewNotes.length > 0);

  const warnings = schema.detectUnverifiedClaims({
    description: "Contact support@linkcloud.in or test@example.com — OWNER REVIEW REQUIRED",
    blocks: [],
  });
  assert.ok(warnings.some((w) => w.includes("linkcloud.in")), "Must warn on legacy domain");
  assert.ok(warnings.some((w) => w.includes("@example")), "Must warn on placeholder email");
  assert.ok(warnings.some((w) => w.includes("OWNER REVIEW REQUIRED")), "Must warn on unresolved marker");

  const esbuild = require("esbuild");
  const out = await esbuild.build({
    entryPoints: [path.join(ROOT, "artifacts/linkcloud/src/server/cms-core.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
  });
  const cmsCoreMod = { exports: {} };
  new Function("require", "module", "exports", out.outputFiles[0].text)(require, cmsCoreMod, cmsCoreMod.exports);

  const pubDoc = {
    ...privacy,
    status: "published",
    lastPublishedAt: "2026-12-22T00:00:00.000Z",
    effectiveDate: "2026-12-22",
  };
  const fakeStorage = {
    getDoc: async (p) => (p === "cms_pages/privacy" ? pubDoc : null),
    setDoc: async () => {},
    deleteDoc: async () => {},
    listCollection: async () => [],
    addAuditLog: async () => {},
  };
  const pubRes = await cmsCoreMod.exports.handlePublicGetCmsPage(fakeStorage, "privacy");
  assert.strictEqual(pubRes.status, 200);
  assert.strictEqual(pubRes.body.published, true);
  assert.strictEqual(pubRes.body.page.reviewStatus, undefined, "Public API must strip reviewStatus");
  assert.strictEqual(pubRes.body.page.internalReviewNotes, undefined, "Public API must strip internalReviewNotes");
  assert.strictEqual(pubRes.body.page.titleHi, privacy.titleHi, "Public API must preserve titleHi");
  assert.ok(Array.isArray(pubRes.body.page.blocksHi), "Public API must preserve blocksHi");
  assert.strictEqual(pubRes.body.page.effectiveDate, "2026-12-22", "Public API must expose genuine effectiveDate");
});

check("L3-5: PublishedCmsPageView removes public OWNER REVIEW REQUIRED badge, fixes link anchors, has bilingual switcher & print CSS, and keeps review UI in Webmaster Editor", () => {
  const view = read("artifacts/linkcloud/src/components/cms/PublishedCmsPageView.tsx");
  assert.ok(view.includes("PageBreadcrumb"), "Missing breadcrumb");
  assert.ok(view.includes("window.print()"), "Missing Print action");
  assert.ok(view.includes("हिन्दी"), "Missing Hindi toggle");
  assert.ok(view.includes("On this page"), "Missing TOC");
  assert.ok(view.includes("RELATED_LEGAL_LINKS"), "Missing related policy links");
  assert.ok(!view.includes("OWNER REVIEW REQUIRED"), "Public view must NEVER render OWNER REVIEW REQUIRED");
  assert.ok(!view.includes("reviewStatus"), "Public view must NEVER branch on reviewStatus");

  const renderer = read("artifacts/linkcloud/src/components/cms/CmsBlockRenderer.tsx");
  assert.ok(
    /if \(block\.type === "link"\)[\s\S]{0,400}id=\{key\}/.test(renderer),
    "CmsBlockRenderer link block must expose id={key} so TOC anchors do not break"
  );

  const css = read("artifacts/linkcloud/src/index.css");
  assert.ok(css.includes("@media print"), "Missing @media print stylesheet");

  const editor = read("artifacts/linkcloud/src/components/cms/CmsPageEditorModal.tsx");
  assert.ok(editor.includes("linkcloud\\.in"), "Editor must warn on legacy linkcloud.in supportEmail");
  assert.ok(editor.includes("Internal Owner Review"), "Editor must host Internal Owner Review panel");
  assert.ok(editor.includes("internalReviewNotes"), "Editor must display internalReviewNotes");

  assert.ok(fs.existsSync(path.join(ROOT, "docs/LEGAL_REVIEW_CHECKLIST.md")));
  assert.ok(fs.existsSync(path.join(ROOT, "docs/LEGAL_MATRIX.md")));
});

Promise.all(pendingChecks).then(() => {
  console.log(`\nL3 Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
});
