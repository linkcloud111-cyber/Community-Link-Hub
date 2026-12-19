#!/usr/bin/env node
/**
 * Q3 Test Suite: Batched Short-Cached Display-Name Resolver & Live Data
 * Run: node scripts/test-person-resolver-q3.cjs
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}: ${err.message}`);
    failed++;
  }
}

(async () => {
  console.log("=== Q3 Person Resolver Tests ===");

  const resolverPath = path.join(ROOT, "artifacts/linkcloud/src/lib/person-resolver.ts");

  await check("Q3-1: person-resolver.ts module exists", () => {
    assert(fs.existsSync(resolverPath), "Missing src/lib/person-resolver.ts");
  });

  await check("Q3-2: rename, delete (with reason for webmaster only), visitor & batched cache behavior", async () => {
    assert(fs.existsSync(resolverPath), "Module missing");
    const ts = require("typescript");
    const compiled = ts.transpileModule(fs.readFileSync(resolverPath, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const mod = { exports: {} };
    new Function("exports", "module", "require", compiled)(mod.exports, mod, () => ({}));
    const { resolvePersonFromMaps, createBatchedPersonResolver } = mod.exports;

    // Renamed user: live displayName ALWAYS beats stale copied submittedByName
    const renamed = resolvePersonFromMaps({
      uid: "u1",
      fallbackName: "Old Stale Name",
      usersByUid: new Map([["u1", { uid: "u1", displayName: "New Live Name", status: "active" }]]),
      viewerIsWebmaster: true,
    });
    assert.strictEqual(renamed.label, "New Live Name");
    assert.strictEqual(renamed.status, "active");

    // Deleted user: webmaster sees "Deleted user" + stored reason; non-webmaster hides reason
    const delWeb = resolvePersonFromMaps({
      uid: "u2",
      fallbackName: "Ghost Name",
      usersByUid: new Map(),
      deletedByUid: new Map([["u2", { reason: "Account removed by user request" }]]),
      viewerIsWebmaster: true,
    });
    assert.strictEqual(delWeb.label, "Deleted user");
    assert.strictEqual(delWeb.status, "deleted");
    assert.strictEqual(delWeb.deletedReason, "Account removed by user request");

    const delPub = resolvePersonFromMaps({
      uid: "u2",
      fallbackName: "Ghost Name",
      usersByUid: new Map(),
      deletedByUid: new Map([["u2", { reason: "Policy violation" }]]),
      viewerIsWebmaster: false,
    });
    assert.strictEqual(delPub.label, "Deleted user");
    assert.strictEqual(delPub.deletedReason, undefined);

    // Batched resolver: 5 rows with 2 unique UIDs => EXACTLY 1 batch fetch!
    let fetchCalls = 0;
    let lastBatchSize = 0;
    const resolver = createBatchedPersonResolver({
      ttlMs: 60000,
      fetchUsersByIds: async (ids) => {
        fetchCalls += 1;
        lastBatchSize = ids.length;
        const map = new Map();
        for (const id of ids) {
          map.set(id, { uid: id, displayName: `Live ${id}`, status: "active" });
        }
        return map;
      },
    });
    const out1 = await resolver.resolveMany(["u1", "u2", "u1", "u2", "u1"]);
    assert.strictEqual(fetchCalls, 1, "Must batch into 1 read call, never 1 per row");
    assert.strictEqual(lastBatchSize, 2, "Must deduplicate UIDs before fetching");
    assert.strictEqual(out1.get("u1").label, "Live u1");

    // Subsequent call within TTL uses cache (0 extra reads)
    await resolver.resolveMany(["u1", "u2"]);
    assert.strictEqual(fetchCalls, 1, "Cache hit must trigger 0 extra reads");

    // Invalidate triggers refresh for renamed UID only
    resolver.invalidate("u1");
    await resolver.resolveMany(["u1", "u2"]);
    assert.strictEqual(fetchCalls, 2);
    assert.strictEqual(lastBatchSize, 1);
  });

  await check("Q3-3: admin-groups.tsx uses person-resolver & formula-safe CSV export", () => {
    const src = read("artifacts/linkcloud/src/pages/admin-groups.tsx");
    assert(src.includes("resolvePersonFromMaps"), "admin-groups.tsx must use resolvePersonFromMaps");
    assert(src.includes("escapeCsvCell"), "admin-groups.tsx CSV export must use escapeCsvCell");
  });

  await check("Q3-4: src/lib/csv.ts exists and neutralizes formula injection", () => {
    const csvPath = path.join(ROOT, "artifacts/linkcloud/src/lib/csv.ts");
    assert(fs.existsSync(csvPath), "Missing src/lib/csv.ts");
    const ts = require("typescript");
    const compiled = ts.transpileModule(fs.readFileSync(csvPath, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const mod = { exports: {} };
    new Function("exports", "module", "require", compiled)(mod.exports, mod, () => ({}));
    const { escapeCsvCell } = mod.exports;
    assert.strictEqual(escapeCsvCell("=CMD|' /C calc'!A0"), `"'=CMD|' /C calc'!A0"`);
    assert.strictEqual(escapeCsvCell("+123"), `"'+123"`);
    assert.strictEqual(escapeCsvCell("-foo"), `"'-foo"`);
    assert.strictEqual(escapeCsvCell("@evil"), `"'@evil"`);
    assert.strictEqual(escapeCsvCell('He said "hi"'), `"He said ""hi"""`);
  });

  await check("Q3-5: group-detail.tsx resolves webmaster-only submitter via resolvePersonFromMaps", () => {
    const src = read("artifacts/linkcloud/src/pages/group-detail.tsx");
    assert(src.includes("resolvePersonFromMaps"), "group-detail.tsx must use resolvePersonFromMaps");
  });

  await check("Q3-6: firestore.ts resolveGroupSubmitterInfo returns 'Deleted user' when missing/deleted", () => {
    const src = read("artifacts/linkcloud/src/lib/firestore.ts");
    assert(src.includes("Deleted user"), "firestore.ts must return 'Deleted user' for deleted/missing submitters");
  });

  console.log(`\nQ3 Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
