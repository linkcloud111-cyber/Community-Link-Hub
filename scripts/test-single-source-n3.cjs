#!/usr/bin/env node
/**
 * N3 Test Suite: Single-Source & Duplicate Regression Gate
 * Fails on resurrected dead globals, broken Turnstile URLs, settings key drift,
 * uncanonical collection writers, or missing env var documentation.
 * Run: node scripts/test-single-source-n3.cjs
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

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (/\.(ts|tsx|js|cjs|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

console.log("=== N3 Single-Source & Duplicate Sweep Tests ===");

const sourceFiles = [
  ...walkFiles(path.join(ROOT, "artifacts/linkcloud/src")),
  ...walkFiles(path.join(ROOT, "artifacts/linkcloud/functions")),
];

check("N3-1: no broken Turnstile siteverify URL (missing /v0/) anywhere in src or functions", () => {
  for (const file of sourceFiles) {
    const content = fs.readFileSync(file, "utf8");
    assert(
      !content.includes("challenges.cloudflare.com/turnstile/siteverify"),
      `Broken URL in ${path.relative(ROOT, file)}`
    );
  }
});

check("N3-2: dead global __LINKCLOUD_TURNSTILE_READY__ does not appear anywhere in src or functions", () => {
  for (const file of sourceFiles) {
    const content = fs.readFileSync(file, "utf8");
    assert(
      !content.includes("__LINKCLOUD_TURNSTILE_READY__"),
      `Dead global found in ${path.relative(ROOT, file)}`
    );
  }
});

check("N3-3: active writers never write to legacy auditLogs or auth_logs collections", () => {
  for (const file of sourceFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, "/");
    if (rel.endsWith("retention-policy.ts")) continue; // Documents legacy cleanup aliases intentionally
    const content = fs.readFileSync(file, "utf8");
    assert(
      !/collection\([^)]*["']auditLogs["']\)/.test(content),
      `Legacy auditLogs writer/reader in ${rel}`
    );
    assert(
      !/collection\([^)]*["']auth_logs["']\)/.test(content),
      `Legacy auth_logs writer/reader in ${rel}`
    );
  }
});

check("N3-4: DEFAULT_SITE_SETTINGS preserves exact 99-key contract (no stray keys added in Pack N)", () => {
  const src = read("artifacts/linkcloud/src/lib/default-site-settings.ts");
  const match = src.match(/export const DEFAULT_SITE_SETTINGS[^=]*=\s*\{([\s\S]*?)\n\};/);
  assert(match, "Could not locate DEFAULT_SITE_SETTINGS object");
  const keys = Array.from(match[1].matchAll(/^\s{2}([a-zA-Z0-9_]+)\s*:/gm)).map((m) => m[1]);
  assert.strictEqual(keys.length, 99, `Expected 99 top-level keys in DEFAULT_SITE_SETTINGS, found ${keys.length}`);
});

check("N3-5: all 3 Turnstile env var names exist in .env.example and TurnstileCheckPanel", () => {
  const envEx = read(".env.example");
  const panel = read("artifacts/linkcloud/src/components/admin/TurnstileCheckPanel.tsx");
  for (const name of ["TURNSTILE_SITE_KEY", "VITE_TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"]) {
    assert(envEx.includes(name), `.env.example missing ${name}`);
    assert(panel.includes(name), `TurnstileCheckPanel missing ${name}`);
  }
});

check("N3-6: single-source Hindi FAQ seed & canonical marker exist without duplicate seed arrays", () => {
  const seedMatches = sourceFiles.filter((f) => fs.readFileSync(f, "utf8").includes("default-faq-001"));
  assert.strictEqual(
    seedMatches.length,
    1,
    `default-faq-001 should live in exactly 1 module, found: ${seedMatches.map((m) => path.relative(ROOT, m)).join(", ")}`
  );
  assert(fs.existsSync(path.join(ROOT, "docs/SINGLE_SOURCE_REGISTRY.md")), "Missing docs/SINGLE_SOURCE_REGISTRY.md");
});

check("N3-7: CF check-secret endpoint reuses shared TURNSTILE_SITEVERIFY_URL constant", () => {
  const cf = read("artifacts/linkcloud/functions/api/admin/turnstile/check-secret.ts");
  assert(cf.includes("fetch(TURNSTILE_SITEVERIFY_URL"), "check-secret.ts must reuse TURNSTILE_SITEVERIFY_URL");
});

console.log(`\nN3 Summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
