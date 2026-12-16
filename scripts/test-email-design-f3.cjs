#!/usr/bin/env node
/**
 * Phase F3: Offline Email Design System & Template Validator Verification Suite
 */
const path = require("path");
const { createRequire } = require("module");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");
const appRequire = createRequire(path.join(appRoot, "package.json"));
const esbuild = appRequire("esbuild");

function loadTs(relPath) {
  const out = esbuild.buildSync({
    entryPoints: [path.join(appRoot, relPath)],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    logLevel: "silent",
  });
  const mod = { exports: {} };
  const fn = new Function("require", "module", "exports", out.outputFiles[0].text);
  fn(appRequire, mod, mod.exports);
  return mod.exports;
}

let passed = 0;
let failed = 0;
function check(cond, label, detail = "") {
  if (cond) {
    console.log(`[PASS] ${label}`);
    passed++;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
}

console.log("=== F3 EMAIL DESIGN & TEMPLATE VALIDATION ===");

const design = loadTs("src/lib/email-design.ts");

const EXPECTED_KEYS = ["reg", "email", "mobile", "reset", "username", "del", "pwupd", "delrej", "susp", "ban", "react"];
const actualKeys = design.DEFAULT_EMAIL_TEMPLATE_DEFS.map((d) => d.key);
check(
  actualKeys.length === 11 && EXPECTED_KEYS.every((k) => actualKeys.includes(k)),
  "All 11 authoritative lifecycle email template definitions exist",
  `found=${actualKeys.join(",")}`
);

check(
  design.EMAIL_TEMPLATE_VARS.length === 46 &&
    design.EMAIL_TEMPLATE_SUBJECT_MAX_LENGTH === 150 &&
    design.EMAIL_TEMPLATE_BODY_MAX_LENGTH === 6000,
  `Template variable allowlist (${design.EMAIL_TEMPLATE_VARS.length}) & length limits (150/6000) match spec`
);

check(
  design.OFFICIAL_SITE_ORIGIN === "https://community-link-hub.pages.dev",
  "Canonical email origin is https://community-link-hub.pages.dev"
);

// Validator rejection cases
const longSubj = design.validateEmailTemplate("reg", "x".repeat(151), "Hello {{name}}");
check(!longSubj.valid, "Validator rejects subject exceeding 150 characters");

const longBody = design.validateEmailTemplate("reg", "Welcome", "x".repeat(6001));
check(!longBody.valid, "Validator rejects body exceeding 6000 characters");

const scriptBody = design.validateEmailTemplate("reg", "Welcome", "Hello <script>alert(1)</script>");
check(!scriptBody.valid, "Validator rejects <script> injection in template body");

const unbalanced = design.validateEmailTemplate("reg", "Welcome {{name", "Body text");
check(!unbalanced.valid, "Validator rejects unbalanced {{ placeholder braces");

const unknownVar = design.validateEmailTemplate("reg", "Welcome", "Hello {{does_not_exist_var}}");
check(!unknownVar.valid, "Validator rejects unknown template placeholder variable");

// Default validation & rendering across all 11 templates
const fixedTs = Date.UTC(2026, 10, 20, 10, 30, 0);
for (const def of design.DEFAULT_EMAIL_TEMPLATE_DEFS) {
  const val = design.validateEmailTemplate(def.key, def.defaultSubject, def.defaultBody);
  const rendered = design.renderManagedEmailTemplate({
    key: def.key,
    user: design.SAMPLE_EMAIL_USER,
    extra: design.SAMPLE_EMAIL_CONTEXT,
    tsMs: fixedTs,
  });
  const ok =
    val.valid &&
    rendered.ok &&
    rendered.subject.length > 0 &&
    rendered.html.includes("<!DOCTYPE html") &&
    rendered.html.includes("https://community-link-hub.pages.dev") &&
    !rendered.html.includes("linkcloud.in") &&
    !rendered.text.includes("linkcloud.in") &&
    !/\{\{[^}]+\}\}/.test(rendered.subject) &&
    !/\{\{[^}]+\}\}/.test(rendered.html) &&
    !/\{\{[^}]+\}\}/.test(rendered.text);
  check(ok, `Template '${def.key}' validates & renders clean HTML/text with zero leftover placeholders`, val.errors?.join("; ") || rendered.error || "");
}

// HTML escaping check on interpolated user data
const xssRender = design.renderManagedEmailTemplate({
  key: "reg",
  user: { ...design.SAMPLE_EMAIL_USER, name: '<img src=x onerror="alert(1)">' },
  extra: design.SAMPLE_EMAIL_CONTEXT,
  tsMs: fixedTs,
});
check(
  xssRender.ok && !xssRender.html.includes('<img src=x onerror="alert(1)">') && xssRender.html.includes("&lt;img"),
  "User-supplied placeholder values are HTML-escaped in rendered email HTML"
);

console.log(`\nF3 Summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
