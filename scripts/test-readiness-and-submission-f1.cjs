#!/usr/bin/env node
/**
 * Phase F1: Offline Server Readiness & CORS Parity Verification Suite
 */
const fs = require("fs");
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

function walk(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, acc);
    else if (entry.name.endsWith(".ts")) acc.push(full);
  }
  return acc;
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

console.log("=== F1 READINESS & SUBMISSION VERIFICATION ===");

const { evaluateServerReadiness } = loadTs("src/lib/readiness.ts");

// 1. Empty env returns structured report with false booleans
const emptyReport = evaluateServerReadiness({});
check(
  emptyReport && typeof emptyReport === "object" && !JSON.stringify(emptyReport).includes("undefined"),
  "evaluateServerReadiness({}) returns valid structured object without literal 'undefined'"
);

// 2. Populated env marks readiness without echoing any secret values
const SENTINEL = "SUPER_SECRET_SENTINEL_VALUE_999";
const fullReport = evaluateServerReadiness({
  FIREBASE_SERVICE_ACCOUNT_KEY: `{"private_key":"${SENTINEL}","client_email":"sa@test.iam.gserviceaccount.com"}`,
  FIREBASE_PROJECT_ID: "linkcloud-test",
  FIREBASE_WEB_API_KEY: `${SENTINEL}_web`,
  TURNSTILE_SITE_KEY: "0x4test",
  TURNSTILE_SECRET_KEY: `${SENTINEL}_ts`,
  RESEND_API_KEY: `re_${SENTINEL}`,
  RESEND_FROM_EMAIL: "LinkCloud <noreply@example.com>",
  RESEND_WEBHOOK_SECRET: `whsec_${SENTINEL}_rwh`,
  MAILJET_API_KEY: `${SENTINEL}_mjk`,
  MAILJET_API_SECRET: `${SENTINEL}_mjs`,
  MAILJET_FROM_EMAIL: "noreply@example.com",
  MAILJET_WEBHOOK_SECRET: `${SENTINEL}_mjwh`,
  CLOUDINARY_CLOUD_NAME: "demo-cloud",
  CLOUDINARY_API_KEY: "123456",
  CLOUDINARY_API_SECRET: `${SENTINEL}_cld`,
  CRON_SECRET: `${SENTINEL}_cron`,
  APP_URL: "https://community-link-hub.pages.dev",
});
const serialized = JSON.stringify(fullReport);
check(!serialized.includes(SENTINEL), "evaluateServerReadiness never leaks raw secret values in output");
check(serialized !== JSON.stringify(emptyReport), "evaluateServerReadiness reflects configured bindings");
check(
  emptyReport.email.resendWebhookSecretConfigured === false &&
    emptyReport.email.mailjetWebhookSecretConfigured === false &&
    fullReport.email.resendWebhookSecretConfigured === true &&
    fullReport.email.mailjetWebhookSecretConfigured === true,
  "evaluateServerReadiness reports boolean status for both Resend and Mailjet webhook secrets"
);

// 3. No single-arg jsonResponse/errorResponse calls without (request, env) in CF API handlers
const fnFiles = walk(path.join(appRoot, "functions/api")).filter((f) => !path.basename(f).startsWith("_"));
const badCors = [];
for (const file of fnFiles) {
  const src = fs.readFileSync(file, "utf8");
  const lines = src.split("\n");
  lines.forEach((line, idx) => {
    if (/\b(?:jsonResponse|errorResponse)\s*\([^)]*\)/.test(line)) {
      if (!line.includes("request") && !line.includes("ctx") && !line.includes("function ")) {
        badCors.push(`${path.relative(appRoot, file)}:${idx + 1}`);
      }
    }
    if (/\bcfCmsOptions\s*\(\s*\)/.test(line)) {
      badCors.push(`${path.relative(appRoot, file)}:${idx + 1}`);
    }
  });
}
check(badCors.length === 0, "CF Functions pass request context to CORS response helpers", badCors.slice(0, 8).join(", "));

// 4. Readiness endpoint exists and requires webmaster auth
const readinessFn = fs.readFileSync(path.join(appRoot, "functions/api/admin/readiness.ts"), "utf8");
check(
  readinessFn.includes("evaluateServerReadiness") &&
    /requireWebmasterAuth|verifyWebmasterToken|verifyAdmin/.test(readinessFn),
  "GET /api/admin/readiness is protected by Webmaster authentication"
);

// 5. Public submission route checks Turnstile fail-closed
const submitFn = fs.readFileSync(path.join(appRoot, "functions/api/groups/submit.ts"), "utf8");
check(
  submitFn.includes("TURNSTILE_SECRET_KEY") && submitFn.includes("turnstile"),
  "POST /api/groups/submit enforces Turnstile verification when configured"
);

console.log(`\nF1 Summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
