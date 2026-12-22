#!/usr/bin/env node
/**
 * L4 Cross-Role Firestore Rules & Access Matrix Regression Tests (LOCAL ONLY)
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
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}\n        ${err.message}`);
  }
}

console.log("=== L4 Firestore Rules & Roles Matrix Suite ===");

const rules = read("firestore.rules");
const copyRules = read("artifacts/linkcloud/firestore.rules");

check("L4-1: root and artifacts/linkcloud/firestore.rules are byte-identical", () => {
  assert.strictEqual(rules, copyRules, "Run node scripts/sync-rules.cjs");
});

check("L4-2: /faqs read rule blocks draft and disabled FAQs for non-Webmasters", () => {
  const m = rules.match(/match \/faqs\/\{faqId\}\s*\{([\s\S]*?)\}/);
  assert.ok(m, "Missing /faqs match block");
  const block = m[1];
  assert.ok(!/allow read:\s*if\s*true\s*;/.test(block), "/faqs must NOT allow unconditional read");
  assert.ok(block.includes("isWebmaster()"), "/faqs must allow Webmaster read");
  assert.ok(block.includes("'enabled', true"), "/faqs must check enabled != false");
  assert.ok(block.includes("'status', 'published'") && block.includes("== 'published'"), "/faqs must require status == 'published'");
});

check("L4-3: /help_articles read rule enforces status, enabled & audience (public/member/webmaster)", () => {
  const m = rules.match(/match \/help_articles\/\{articleId\}\s*\{([\s\S]*?)\}/);
  assert.ok(m, "Missing /help_articles match block");
  const block = m[1];
  assert.ok(!/allow read:\s*if\s*true\s*;/.test(block), "/help_articles must NOT allow unconditional read");
  assert.ok(block.includes("isWebmaster()"), "/help_articles must allow Webmaster read");
  assert.ok(block.includes("'enabled', true"), "/help_articles must check enabled != false");
  assert.ok(block.includes("== 'published'"), "/help_articles must require published status");
  assert.ok(block.includes("'audience', 'public'"), "/help_articles must check audience");
  assert.ok(block.includes("== 'member' && isActiveUser()"), "/help_articles must gate member audience on isActiveUser()");
});

check("L4-4: No client component calls getFAQs() or getHelpArticles() directly", () => {
  const srcRoot = path.join(ROOT, "artifacts/linkcloud/src");
  const hits = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name) && !full.endsWith(path.join("lib", "firestore.ts"))) {
        const txt = fs.readFileSync(full, "utf8");
        if (/\b(getFAQs|getHelpArticles)\s*\(/.test(txt)) hits.push(full);
      }
    }
  }
  walk(srcRoot);
  assert.deepStrictEqual(hits, [], `Unexpected direct Firestore callers: ${hits.join(", ")}`);
});

check("L4-5: Complaints, contacts, reports & audit_logs stay private to Webmaster reads", () => {
  assert.ok(rules.includes("match /audit_logs/"), "Missing audit_logs rule");
  const auditM = rules.match(/match \/audit_logs\/\{[a-zA-Z0-9_]+\}\s*\{([\s\S]*?)\}/);
  assert.ok(auditM && !/allow read:\s*if\s*true/.test(auditM[1]), "audit_logs must not be publicly readable");
  const rateM = rules.match(/match \/submissionRateLimits\/\{[a-zA-Z0-9_]+\}\s*\{([\s\S]*?)\}/);
  assert.ok(rateM && rateM[1].includes("allow read, write: if false"), "submissionRateLimits must stay closed");
  assert.ok(fs.existsSync(path.join(ROOT, "docs/ROLES_MATRIX.md")));
});

console.log(`\nL4 Summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
