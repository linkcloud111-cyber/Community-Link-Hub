#!/usr/bin/env node
/**
 * Q5 Test Suite: Data Retention Policy, Legal Hold, Batch Cap & Protected Collections
 * Run: node scripts/test-data-retention-q5.cjs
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
  console.log("=== Q5 Data Retention Tests ===");

  const policyPath = path.join(ROOT, "artifacts/linkcloud/src/lib/retention-policy.ts");
  const corePath = path.join(ROOT, "artifacts/linkcloud/src/server/retention-core.ts");

  await check("Q5-1: retention-policy.ts exists with conservative defaults & protected collections list", () => {
    assert(fs.existsSync(policyPath), "Missing src/lib/retention-policy.ts");
    const ts = require("typescript");
    const compiled = ts.transpileModule(fs.readFileSync(policyPath, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const mod = { exports: {} };
    new Function("exports", "module", "require", compiled)(mod.exports, mod, () => ({}));
    const {
      DEFAULT_RETENTION_POLICY,
      NEVER_AUTO_DELETE_COLLECTIONS,
      DEFAULT_RETENTION_MAX_DELETES_PER_RUN,
      LEGACY_COLLECTION_ALIASES,
    } = mod.exports;

    assert.strictEqual(DEFAULT_RETENTION_MAX_DELETES_PER_RUN, 500);
    assert.strictEqual(DEFAULT_RETENTION_POLICY.rateLimits.days, 2);
    assert.strictEqual(DEFAULT_RETENTION_POLICY.telemetryRaw.days, 30);
    assert.strictEqual(DEFAULT_RETENTION_POLICY.authEventLogs.days, 30);
    assert.strictEqual(DEFAULT_RETENTION_POLICY.mailEvents.days, 30);
    assert.strictEqual(DEFAULT_RETENTION_POLICY.mailLogs.days, 90);
    assert.strictEqual(DEFAULT_RETENTION_POLICY.readNotifications.days, 30);
    assert.strictEqual(DEFAULT_RETENTION_POLICY.unreadNotifications.days, 90);
    assert.strictEqual(DEFAULT_RETENTION_POLICY.resolvedCityRequests.days, 90);
    assert.strictEqual(DEFAULT_RETENTION_POLICY.auditLogs.days, 180);

    // Resolved contacts/complaints/reports OFF by default
    assert.strictEqual(DEFAULT_RETENTION_POLICY.resolvedContacts.enabled, false);
    assert.strictEqual(DEFAULT_RETENTION_POLICY.resolvedComplaints.enabled, false);
    assert.strictEqual(DEFAULT_RETENTION_POLICY.resolvedReports.enabled, false);

    // Never auto-delete core business & tombstone collections
    for (const col of [
      "groups",
      "users",
      "categories",
      "platforms",
      "locations",
      "settings",
      "cms_pages",
      "accountUidRegistry",
      "deletedAccounts",
    ]) {
      assert(NEVER_AUTO_DELETE_COLLECTIONS.includes(col), `Must protect ${col}`);
    }

    assert(LEGACY_COLLECTION_ALIASES.audit_logs.includes("auditLogs"));
    assert(LEGACY_COLLECTION_ALIASES.auth_event_logs.includes("auth_logs"));
  });

  await check("Q5-2: retention-core.ts respects legalHold, dry-run zero writes, oldest-first, and 500 cap", async () => {
    assert(fs.existsSync(corePath), "Missing src/server/retention-core.ts");
    const ts = require("typescript");
    const policyCode = ts.transpileModule(fs.readFileSync(policyPath, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const policyMod = { exports: {} };
    new Function("exports", "module", "require", policyCode)(policyMod.exports, policyMod, () => ({}));

    const coreCode = ts.transpileModule(fs.readFileSync(corePath, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const coreMod = { exports: {} };
    new Function("exports", "module", "require", coreCode)(coreMod.exports, coreMod, (id) => {
      if (id.includes("retention-policy")) return policyMod.exports;
      throw new Error(`Unexpected import: ${id}`);
    });
    const { runDataRetentionCore } = coreMod.exports;

    const nowMs = Date.UTC(2026, 11, 19, 12, 0, 0);
    const oldIso = new Date(nowMs - 400 * 86400000).toISOString();
    const midIso = new Date(nowMs - 200 * 86400000).toISOString();
    const freshIso = new Date(nowMs - 1 * 86400000).toISOString();

    const collections = {
      audit_logs: [
        { id: "a_fresh", createdAt: freshIso },
        { id: "a_hold", createdAt: oldIso, legalHold: true },
        { id: "a_old", createdAt: oldIso },
        { id: "a_mid", createdAt: midIso },
      ],
      groups: [{ id: "g_ancient", createdAt: oldIso }],
      users: [{ id: "u_ancient", createdAt: oldIso }],
    };

    const deleted = [];
    const audits = [];
    const store = {
      listCollection: async (col) => [...(collections[col] || [])],
      deleteDoc: async (col, id) => {
        deleted.push(`${col}/${id}`);
      },
      writeAuditLog: async (docId, data) => {
        audits.push({ docId, data });
      },
    };

    // Dry run: zero deletes, zero audit writes
    const dry = await runDataRetentionCore(store, { uid: "wm1", email: "wm@example.com" }, { dryRun: true, nowMs });
    assert.strictEqual(dry.status, 200);
    assert.strictEqual(dry.body.dryRun, true);
    assert.strictEqual(deleted.length, 0, "Dry run must perform zero deletes");
    assert.strictEqual(audits.length, 0, "Dry run must write zero audit logs");
    assert.strictEqual(dry.body.totalEligible, 2, "Should find a_old and a_mid, skipping legalHold & fresh & groups/users");
    assert.strictEqual(dry.body.skippedLegalHold, 1);

    // Apply with cap=1: deletes oldest first (a_old) only, writes summary audit log (counts only)
    const applied = await runDataRetentionCore(store, { uid: "wm1", email: "wm@example.com" }, { dryRun: false, maxDeletes: 1, nowMs });
    assert.strictEqual(applied.status, 200);
    assert.deepStrictEqual(deleted, ["audit_logs/a_old"]);
    assert.strictEqual(audits.length, 1);
    assert.strictEqual(audits[0].data.action, "DATA_RETENTION_RUN");
  });

  await check("Q5-3: CF retention endpoint exists & Settings > System > Data retention panel renders", () => {
    assert(
      fs.existsSync(path.join(ROOT, "artifacts/linkcloud/functions/api/admin/retention/run.ts")),
      "Missing CF functions/api/admin/retention/run.ts"
    );
    assert(
      fs.existsSync(path.join(ROOT, "artifacts/linkcloud/src/components/admin/DataRetentionPanel.tsx")),
      "Missing DataRetentionPanel.tsx"
    );
    const settingsSrc = read("artifacts/linkcloud/src/pages/admin-settings.tsx");
    assert(settingsSrc.includes("DataRetentionPanel"), "admin-settings.tsx must mount DataRetentionPanel");
  });

  await check("Q5-4: docs/FIREBASE_FREE_PLAN.md documents retention defaults & Spark budget", () => {
    const doc = read("docs/FIREBASE_FREE_PLAN.md");
    assert(doc.includes("Data Retention") || doc.includes("data retention"), "Missing Data Retention section");
    assert(doc.includes("500"), "Missing 500 deletes/run cap note");
  });

  console.log(`\nQ5 Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
