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
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}\n        ${err.message}`);
  }
}

console.log("=== L3 Bilingual Legal Pages & Print Suite ===");

const schema = loadTs("artifacts/linkcloud/src/lib/cms-schema.ts");

check("L3-1: All 4 legal templates stay DRAFT, effectiveDate=null, owner_review_required, with Hindi blocksHi", () => {
  for (const slug of ["privacy", "terms", "dmca", "disclaimer"]) {
    const tpl = schema.buildDefaultCmsSeedTemplate(slug, "");
    assert.strictEqual(tpl.status, "draft", `${slug} must stay draft`);
    assert.strictEqual(tpl.isLegalPage, true, `${slug} must be legal page`);
    assert.strictEqual(tpl.effectiveDate, null, `${slug} must not invent effectiveDate`);
    assert.strictEqual(tpl.reviewStatus, "owner_review_required", `${slug} must require owner review`);
    assert.ok(tpl.titleHi && /[\u0900-\u097F]/.test(tpl.titleHi), `${slug} missing Devanagari titleHi`);
    assert.ok(Array.isArray(tpl.blocksHi) && tpl.blocksHi.length >= 3, `${slug} missing Hindi blocksHi`);
    const joined = JSON.stringify(tpl);
    assert.ok(joined.includes("OWNER REVIEW REQUIRED"), `${slug} must mark unverified facts OWNER REVIEW REQUIRED`);
    assert.ok(!/linkcloud\.in/i.test(joined), `${slug} must not reference inactive legacy domain`);
  }
});

check("L3-2: Privacy draft discloses real stack, exact localStorage keys, server logs & disabled retention defaults", () => {
  const privacy = schema.buildDefaultCmsSeedTemplate("privacy", "");
  const text = JSON.stringify(privacy);
  for (const needle of [
    "Firebase",
    "Cloudflare",
    "Turnstile",
    "Mailjet",
    "Resend",
    "Cloudinary",
    "Google Fonts",
    "saved_email",
    "lc_user_theme_preference",
    "lc_cached_home_feed_v1",
    "linkcloud_submit_draft",
    "submissionRateLimits",
    "audit_logs",
    "auth_event_logs",
    "mail_logs",
    "DISABLED by default",
  ]) {
    assert.ok(text.includes(needle), `Privacy draft missing real fact: ${needle}`);
  }
});

check("L3-3: DMCA & Disclaimer avoid fake US agent claim and blanket liability waivers", () => {
  const dmcaText = JSON.stringify(schema.buildDefaultCmsSeedTemplate("dmca", ""));
  assert.ok(dmcaText.includes("Copyright Act, 1957"), "DMCA must reference Indian Copyright Act 1957");
  assert.ok(dmcaText.includes("NOT claim to have a registered US Copyright Office DMCA designated agent"));
  assert.ok(dmcaText.includes("Counter-Notice"));
  assert.ok(dmcaText.includes("Repeat Infringer"));

  const discText = JSON.stringify(schema.buildDefaultCmsSeedTemplate("disclaimer", ""));
  assert.ok(discText.includes("OTP"), "Disclaimer must include scam awareness");
  assert.ok(discText.includes("cannot legally be excluded"), "Disclaimer must avoid blanket liability waiver");
});

check("L3-4: validateAndNormalizeCmsPageInput preserves Hindi fields & detectUnverifiedClaims catches legacy/placeholder issues", () => {
  const privacy = schema.buildDefaultCmsSeedTemplate("privacy", "");
  const res = schema.validateAndNormalizeCmsPageInput(privacy);
  assert.strictEqual(res.valid, true, res.error || "Expected valid privacy draft");
  assert.ok(res.normalized.titleHi, "Normalized doc must preserve titleHi");
  assert.ok(Array.isArray(res.normalized.blocksHi) && res.normalized.blocksHi.length > 0, "Must preserve blocksHi");
  assert.strictEqual(res.normalized.reviewStatus, "owner_review_required");

  const warnings = schema.detectUnverifiedClaims({
    description: "Contact support@linkcloud.in or test@example.com — OWNER REVIEW REQUIRED",
    blocks: [],
  });
  assert.ok(warnings.some((w) => w.includes("linkcloud.in")), "Must warn on legacy domain");
  assert.ok(warnings.some((w) => w.includes("@example")), "Must warn on placeholder email");
  assert.ok(warnings.some((w) => w.includes("OWNER REVIEW REQUIRED")), "Must warn on unresolved marker");
});

check("L3-5: PublishedCmsPageView has breadcrumb, EN/HI switcher, TOC, Print button & index.css @media print", () => {
  const view = read("artifacts/linkcloud/src/components/cms/PublishedCmsPageView.tsx");
  assert.ok(view.includes("PageBreadcrumb"), "Missing breadcrumb");
  assert.ok(view.includes("window.print()"), "Missing Print action");
  assert.ok(view.includes("हिन्दी"), "Missing Hindi toggle");
  assert.ok(view.includes("On this page"), "Missing TOC");
  assert.ok(view.includes("RELATED_LEGAL_LINKS"), "Missing related policy links");

  const css = read("artifacts/linkcloud/src/index.css");
  assert.ok(css.includes("@media print"), "Missing @media print stylesheet");

  const editor = read("artifacts/linkcloud/src/components/cms/CmsPageEditorModal.tsx");
  assert.ok(editor.includes("linkcloud\\.in"), "Editor must warn on legacy linkcloud.in supportEmail");

  assert.ok(fs.existsSync(path.join(ROOT, "docs/LEGAL_REVIEW_CHECKLIST.md")));
  assert.ok(fs.existsSync(path.join(ROOT, "docs/LEGAL_MATRIX.md")));
});

console.log(`\nL3 Summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
