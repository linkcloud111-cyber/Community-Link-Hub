#!/usr/bin/env node
/**
 * Master Audit Phase D Regression & Safeguard Tests (LOCAL ONLY)
 * Verifies:
 *   - SEC-P0-01: settings/{settingId} allows public read ONLY for 'site' and 'locations_meta' (blocks legal_owner_facts & bulkImport)
 *   - SEC-P1-02: groupOwnership/{groupId} prevents non-webmaster owner reassigning submittedBy or deleting approved ownership
 *   - SEC-P1-03: group-card, group-detail, admin-reports, admin-groups validate joinUrl with isSafePublicUrl(..., false)
 *   - SEC-P1-04: ProtectedRoute redirects non-webmaster hitting webmasterOnly route even when profile is null
 *   - SEC-P2-01: cors-config rejects arbitrary localhost Origin on production requestUrl
 *   - SEC-P2-02: audit_logs rule bounds action/details strings and requires actorUid == request.auth.uid for non-webmasters
 *   - ENV-P2-01: .env.example documents active env vars and retires stale entries
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { transformSync } = require("esbuild");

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

console.log("=== Master Audit Phase D Safeguard Suite ===");

const appRules = read("artifacts/linkcloud/firestore.rules");
const rootRules = read("firestore.rules");

check("RULES-PARITY: root and artifacts/linkcloud/firestore.rules are byte-identical", () => {
  assert.strictEqual(rootRules, appRules, "Run node scripts/sync-rules.cjs");
});

check("SEC-P0-01: settings/{settingId} restricts public read to site & locations_meta only", () => {
  const m = appRules.match(/match \/settings\/\{settingId\}\s*\{([\s\S]*?)\}/);
  assert.ok(m, "Missing match /settings/{settingId}");
  const block = m[1];
  assert.ok(!/allow read:\s*if\s*true\s*;/.test(block), "settings/{settingId} must NOT allow unconditional public read");
  assert.ok(block.includes("settingId in ['site', 'locations_meta']"), "Must allow public read only for site & locations_meta");
  assert.ok(block.includes("isWebmaster()"), "Must allow webmaster read for private settings docs");
});

check("SEC-P1-02: groupOwnership locks submittedBy immutability and pending-only non-webmaster delete", () => {
  const m = appRules.match(/match \/groupOwnership\/\{groupId\}\s*\{([\s\S]*?)\}/);
  assert.ok(m, "Missing match /groupOwnership/{groupId}");
  const block = m[1];
  assert.ok(!/allow update,\s*delete:/.test(block), "update and delete must be separated so approved ownership cannot be deleted");
  assert.ok(block.includes("incoming().submittedBy == resource.data.submittedBy"), "Owner update must not reassign submittedBy");
  assert.ok(block.includes("status == 'pending'"), "Non-webmaster delete must be restricted to pending or missing groups");
});

check("SEC-P2-02: audit_logs non-webmaster create validates action/details bounds & actorUid", () => {
  const m = appRules.match(/match \/audit_logs\/\{logId\}\s*\{([\s\S]*?)\}/);
  assert.ok(m, "Missing match /audit_logs/{logId}");
  const block = m[1];
  assert.ok(block.includes("incoming().action is string"), "Must validate action is string");
  assert.ok(block.includes("incoming().action.size() <= 120"), "Must bound action size");
  assert.ok(block.includes("incoming().details is string"), "Must validate details is string");
  assert.ok(block.includes("incoming().details.size() <= 2000"), "Must bound details size");
  assert.ok(!block.includes("incoming().get('adminUid', '') == request.auth.uid"), "Non-webmaster must match actorUid, not forge adminUid alone");
});

check("SEC-P1-03a: group-card.tsx guards window.open(group.joinUrl) with isSafePublicUrl", () => {
  const src = read("artifacts/linkcloud/src/components/group-card.tsx");
  assert.ok(src.includes("isSafePublicUrl"), "group-card.tsx must import/use isSafePublicUrl");
  const fnMatch = src.match(/const handleJoin = [\s\S]*?window\.open\(group\.joinUrl,/);
  assert.ok(fnMatch && fnMatch[0].includes("isSafePublicUrl(group.joinUrl, false)"), "handleJoin must call isSafePublicUrl(group.joinUrl, false) before window.open");
});

check("SEC-P1-03b: group-detail.tsx guards window.open(group.joinUrl) with isSafePublicUrl", () => {
  const src = read("artifacts/linkcloud/src/pages/group-detail.tsx");
  assert.ok(src.includes("isSafePublicUrl"), "group-detail.tsx must import/use isSafePublicUrl");
  const fnMatch = src.match(/const handleJoin = [\s\S]*?window\.open\(group\.joinUrl,/);
  assert.ok(fnMatch && fnMatch[0].includes("isSafePublicUrl(group.joinUrl, false)"), "handleJoin must call isSafePublicUrl(group.joinUrl, false) before window.open");
});

check("SEC-P1-03c: admin-reports.tsx guards <a href={g.joinUrl}> with isSafePublicUrl", () => {
  const src = read("artifacts/linkcloud/src/pages/admin-reports.tsx");
  assert.ok(src.includes("isSafePublicUrl"), "admin-reports.tsx must import/use isSafePublicUrl");
  assert.ok(!/href=\{g\.joinUrl\}/.test(src) || /isSafePublicUrl\(g\.joinUrl,\s*false\)/.test(src), "g.joinUrl href must be validated");
});

check("SEC-P1-03d: admin-groups.tsx guards <a href={liveViewGroup.joinUrl}> with isSafePublicUrl", () => {
  const src = read("artifacts/linkcloud/src/pages/admin-groups.tsx");
  assert.ok(src.includes("isSafePublicUrl"), "admin-groups.tsx must import/use isSafePublicUrl");
  assert.ok(!/href=\{liveViewGroup\.joinUrl\}/.test(src) || /isSafePublicUrl\(liveViewGroup\.joinUrl,\s*false\)/.test(src), "liveViewGroup.joinUrl href must be validated");
});

check("SEC-P1-04: App.tsx ProtectedRoute redirects non-webmaster even when profile is null", () => {
  const src = read("artifacts/linkcloud/src/App.tsx");
  const m = src.match(/else if \(webmasterOnly && !isWebmaster\)\s*\{([\s\S]*?)\}/);
  assert.ok(m, "Missing webmasterOnly && !isWebmaster branch");
  assert.ok(!m[1].includes("if (profile)"), "Must NOT gate non-webmaster redirect on if (profile)");
  assert.ok(m[1].includes("setLocation('/login')"), "Must redirect to /login");
});

check("SEC-P2-01: cors-config rejects arbitrary localhost Origin on production requestUrl", () => {
  const tsSrc = read("artifacts/linkcloud/src/lib/cors-config.ts");
  const js = transformSync(tsSrc, { loader: "ts", format: "cjs", target: "node20" }).code;
  const mod = { exports: {} };
  new Function("module", "exports", "process", "URL", js)(mod, mod.exports, { env: {} }, URL);
  const prodAllowed = mod.exports.resolveAllowedCorsOrigin(
    "http://localhost:8080",
    { APP_URL: "https://community-link-hub.pages.dev" },
    "https://community-link-hub.pages.dev/api/groups/detail"
  );
  assert.strictEqual(prodAllowed, "https://community-link-hub.pages.dev", `Expected prod canonical origin, got ${prodAllowed}`);

  const devAllowed = mod.exports.resolveAllowedCorsOrigin(
    "http://localhost:5173",
    {},
    "http://localhost:3000/api/groups/detail"
  );
  assert.strictEqual(devAllowed, "http://localhost:5173", `Expected loopback allowed on local dev requestUrl, got ${devAllowed}`);
});

check("ENV-P2-01: .env.example documents active vars without retired misleading vars", () => {
  const envEx = read(".env.example");
  assert.ok(envEx.includes("GOOGLE_SITE_VERIFICATION="), "Missing GOOGLE_SITE_VERIFICATION=");
  assert.ok(envEx.includes("CLEANUP_ENDPOINT_URL="), "Missing CLEANUP_ENDPOINT_URL=");
  assert.ok(!/^VITE_WEBMASTER_UID=/m.test(envEx), "Retired VITE_WEBMASTER_UID= should be commented or removed");
  assert.ok(!/^ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK=/m.test(envEx), "Retired ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK= should be commented or removed");
});

console.log(`\nMaster Audit Phase D Summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
