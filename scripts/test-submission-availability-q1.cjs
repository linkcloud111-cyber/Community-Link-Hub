#!/usr/bin/env node
/**
 * Q1 Test Suite: Single 4-state Submission Availability & Copy Table
 * Run: node scripts/test-submission-availability-q1.cjs
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}: ${err.message}`);
    failed++;
  }
}

console.log("=== Q1 Submission Availability Tests ===");

const modPath = path.join(ROOT, "artifacts/linkcloud/src/lib/submission-availability.ts");

check("Q1-1: single submission-availability.ts module exists", () => {
  assert(fs.existsSync(modPath), "Missing src/lib/submission-availability.ts");
});

check("Q1-2: defines all 4 states and single copy table", () => {
  const src = read("artifacts/linkcloud/src/lib/submission-availability.ts");
  for (const state of ["closed", "signin", "public-ready", "public-unconfigured"]) {
    assert(src.includes(`"${state}"`), `Missing state ${state}`);
  }
  assert(src.includes("SUBMISSION_AVAILABILITY_COPY"), "Missing SUBMISSION_AVAILABILITY_COPY");
  assert(src.includes("resolveSubmissionAvailability"), "Missing resolveSubmissionAvailability");
  assert(src.includes("shouldRenderVisitorQuickSubmitForm"), "Missing shouldRenderVisitorQuickSubmitForm");
  assert(src.includes("buildTurnstileUnconfiguredAlertId"), "Missing buildTurnstileUnconfiguredAlertId");
});

check("Q1-3: behavioral unit test of resolver & copy (no 'temporarily unavailable' wording)", () => {
  assert(fs.existsSync(modPath), "Module missing");
  const ts = require("typescript");
  const compiled = ts.transpileModule(fs.readFileSync(modPath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function("exports", "module", "require", compiled);
  fn(mod.exports, mod, () => ({}));
  const {
    resolveSubmissionAvailability,
    shouldRenderVisitorQuickSubmitForm,
    shouldShowPublicSubmitCta,
    SUBMISSION_AVAILABILITY_COPY,
    buildTurnstileUnconfiguredAlertId,
  } = mod.exports;

  assert.strictEqual(resolveSubmissionAvailability("closed", true), "closed");
  assert.strictEqual(resolveSubmissionAvailability("closed", false), "closed");
  assert.strictEqual(resolveSubmissionAvailability("signin", true), "signin");
  assert.strictEqual(resolveSubmissionAvailability("signin", false), "signin");
  assert.strictEqual(resolveSubmissionAvailability("public", true), "public-ready");
  assert.strictEqual(resolveSubmissionAvailability("public", false), "public-unconfigured");
  assert.strictEqual(resolveSubmissionAvailability("public", null), "public-unconfigured");

  assert.strictEqual(shouldRenderVisitorQuickSubmitForm("public-ready", false), true);
  assert.strictEqual(shouldRenderVisitorQuickSubmitForm("public-unconfigured", false), false);
  assert.strictEqual(shouldRenderVisitorQuickSubmitForm("signin", false), false);
  assert.strictEqual(shouldRenderVisitorQuickSubmitForm("closed", false), false);

  assert.strictEqual(shouldShowPublicSubmitCta("public-ready", false, false), true);
  assert.strictEqual(shouldShowPublicSubmitCta("public-unconfigured", false, false), false);
  assert.strictEqual(shouldShowPublicSubmitCta("public-unconfigured", true, false), true);
  assert.strictEqual(shouldShowPublicSubmitCta("public-unconfigured", false, true), true);
  assert.strictEqual(shouldShowPublicSubmitCta("closed", false, false), false);

  const allCopy = JSON.stringify(SUBMISSION_AVAILABILITY_COPY).toLowerCase();
  assert(!allCopy.includes("visitor quick-submit is temporarily unavailable"), "Banned copy present");
  assert(!allCopy.includes("visitor quick-submit is temporarily paused"), "Banned copy present");

  const d1 = buildTurnstileUnconfiguredAlertId(Date.UTC(2026, 11, 19, 1, 0, 0));
  const d2 = buildTurnstileUnconfiguredAlertId(Date.UTC(2026, 11, 19, 23, 59, 0));
  const d3 = buildTurnstileUnconfiguredAlertId(Date.UTC(2026, 11, 20, 0, 1, 0));
  assert.strictEqual(d1, d2, "Same UTC day should produce identical deterministic alert ID");
  assert.notStrictEqual(d1, d3, "Different UTC days should produce distinct alert IDs");
});

check("Q1-4: /submit page never renders visitor quick-submit form or paused banner in public-unconfigured", () => {
  const src = read("artifacts/linkcloud/src/pages/submit.tsx");
  assert(!src.includes("Visitor quick-submit is temporarily paused"), "Old paused banner still present in submit.tsx");
  assert(src.includes("public-unconfigured"), "submit.tsx must handle public-unconfigured state");
  assert(src.includes("SUBMISSION_AVAILABILITY_COPY"), "submit.tsx must read copy from SUBMISSION_AVAILABILITY_COPY");
});

check("Q1-5: server handlers (CF + Node) drop old message & use shared copy + deterministic 1/day alert", () => {
  const cf = read("artifacts/linkcloud/functions/api/groups/submit.ts");
  const node = read("artifacts/linkcloud/src/server/groups-reports-api.ts");
  assert(!cf.includes("Visitor quick-submit is temporarily unavailable right now"), "CF still has old literal");
  assert(!node.includes("Visitor quick-submit is temporarily unavailable right now"), "Node still has old literal");
  assert(cf.includes("SUBMISSION_AVAILABILITY_COPY"), "CF must use SUBMISSION_AVAILABILITY_COPY");
  assert(node.includes("SUBMISSION_AVAILABILITY_COPY"), "Node must use SUBMISSION_AVAILABILITY_COPY");
  assert(cf.includes("buildTurnstileUnconfiguredAlertId"), "CF must use deterministic 1/day alert ID");
  assert(node.includes("buildTurnstileUnconfiguredAlertId"), "Node must use deterministic 1/day alert ID");
  assert(cf.includes("503"), "CF fail-closed 503 preserved");
  assert(node.includes("503"), "Node fail-closed 503 preserved");
});

check("Q1-6: navbar, footer, and home CTA respect public-unconfigured state", () => {
  const nav = read("artifacts/linkcloud/src/components/navbar.tsx");
  const footer = read("artifacts/linkcloud/src/components/footer.tsx");
  const home = read("artifacts/linkcloud/src/pages/home.tsx");
  assert(nav.includes("shouldShowPublicSubmitCta") || nav.includes("availability"), "navbar must check availability");
  assert(footer.includes("shouldShowPublicSubmitCta") || footer.includes("availability"), "footer must check availability");
  assert(home.includes("public-unconfigured") || home.includes("getSubmissionNavTarget"), "home must handle public-unconfigured CTA");
});

check("Q1-7: admin-settings shows red readiness banner when public mode & Turnstile unconfigured", () => {
  const src = read("artifacts/linkcloud/src/pages/admin-settings.tsx");
  assert(src.includes("SUBMISSION_AVAILABILITY_COPY"), "admin-settings must import SUBMISSION_AVAILABILITY_COPY");
  assert(src.includes("webmasterBannerTitle"), "admin-settings must render red webmaster banner title");
});

console.log(`\nQ1 Summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
