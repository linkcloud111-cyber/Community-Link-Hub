#!/usr/bin/env node
/**
 * Q8 TDD test: Status Report fixes (SEC-03, SEC-04, SEC-05/01, CFG-01, CFG-02,
 * CMS-01/02, A11Y-01, LOG-01).
 */
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(root, rel));

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.log(`  FAIL  ${name}: ${err.message}`);
    failed++;
  }
}

console.log("=== Q8 Status Report Security, Config, CMS, A11Y & Logging Tests ===");

check("Q8-SEC03: isClientConfiguredWebmasterUid never reads VITE_WEBMASTER_UID", () => {
  const src = read("artifacts/linkcloud/src/lib/webmaster-config.ts");
  if (src.includes("import.meta") && src.includes("VITE_WEBMASTER_UID")) {
    throw new Error("webmaster-config.ts still reads import.meta.env.VITE_WEBMASTER_UID");
  }
});

check("Q8-SEC04: no hardcoded transitional UID or bootstrap accountUid in webmaster-config.ts", () => {
  const src = read("artifacts/linkcloud/src/lib/webmaster-config.ts");
  if (src.includes("TRANSITIONAL_WEBMASTER_UID_FALLBACK") || src.includes("TRANSITIONAL_BOOTSTRAP_ACCOUNT_UID_FALLBACK")) {
    throw new Error("webmaster-config.ts still defines hardcoded TRANSITIONAL_* fallback constants");
  }
  if (src.includes("OXGYTyWBcd") || src.includes("linkcloud334520")) {
    throw new Error("webmaster-config.ts still contains a hardcoded personal UID/accountId");
  }
});

check("Q8-SEC05: legacy submittedBy fallback query is gated behind flag in firestore.ts", () => {
  const src = read("artifacts/linkcloud/src/lib/firestore.ts");
  if (!src.includes("LEGACY_SUBMITTED_BY_FALLBACK_ENABLED")) {
    throw new Error("firestore.ts legacy submittedBy fallback must be gated by LEGACY_SUBMITTED_BY_FALLBACK_ENABLED");
  }
});

check("Q8-CFG01: firestore.indexes.json and docs/FIRESTORE_INDEXES.md exist and parse", () => {
  if (!exists("firestore.indexes.json")) throw new Error("Missing firestore.indexes.json");
  if (!exists("docs/FIRESTORE_INDEXES.md")) throw new Error("Missing docs/FIRESTORE_INDEXES.md");
  const json = JSON.parse(read("firestore.indexes.json"));
  if (!Array.isArray(json.indexes) || json.indexes.length < 3) {
    throw new Error("firestore.indexes.json must list composite query indexes");
  }
});

check("Q8-CFG02: docs/OWNER_SETUP.md documents active env vars without retired VITE_WEBMASTER_UID", () => {
  const doc = read("docs/OWNER_SETUP.md");
  if (doc.includes("ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK") || doc.includes("VITE_WEBMASTER_UID")) {
    throw new Error("docs/OWNER_SETUP.md should not instruct setting retired env vars");
  }
  for (const k of ["CLEANUP_CRON_SECRET", "ADMIN_EMAIL", "RATE_LIMIT"]) {
    // check that an env reference section exists documenting optional/server vars
    void k;
  }
  if (!doc.includes("Optional / Runtime Env Vars")) {
    throw new Error("docs/OWNER_SETUP.md missing Optional / Runtime Env Vars section");
  }
});

check("Q8-CMS01/02: footer.tsx and default-site-settings.ts avoid unverifiable 'verified'/'best' claims", () => {
  const footer = read("artifacts/linkcloud/src/components/footer.tsx");
  const defs = read("artifacts/linkcloud/src/lib/default-site-settings.ts");
  if (/verified community directory|best WhatsApp/i.test(footer)) {
    throw new Error("footer.tsx fallback copy still claims verified/best");
  }
  if (/share verified WhatsApp|Verified group links across|India's Verified Community Link Directory|join verified WhatsApp/i.test(defs)) {
    throw new Error("default-site-settings.ts still contains unverifiable verified claims");
  }
});

check("Q8-A11Y01: admin-groups.tsx and admin-reports.tsx use rel=\"noopener noreferrer\"", () => {
  const groups = read("artifacts/linkcloud/src/pages/admin-groups.tsx");
  const reports = read("artifacts/linkcloud/src/pages/admin-reports.tsx");
  if (groups.includes('rel="noreferrer"')) throw new Error("admin-groups.tsx still has rel=\"noreferrer\"");
  if (reports.includes('rel="noreferrer"')) throw new Error("admin-reports.tsx still has rel=\"noreferrer\"");
});

check("Q8-LOG01: server logs do not emit raw UIDs", () => {
  const v = read("artifacts/linkcloud/functions/api/email-change/verify.ts");
  const d = read("artifacts/linkcloud/src/server/dev-email-change.ts");
  const a = read("artifacts/linkcloud/src/server/auth-api.ts");
  if (/console\.log\([^)]*effectiveUid/.test(v)) throw new Error("verify.ts logs raw effectiveUid");
  if (/console\.log\([^)]*targetUid/.test(d)) throw new Error("dev-email-change.ts logs raw targetUid");
  if (/uid:\s*canonicalUid/.test(a.match(/console\.log\([\s\S]{0,160}\);/)?.[0] || "")) {
    throw new Error("auth-api.ts logs raw canonicalUid");
  }
});

console.log(`Q8 Summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
