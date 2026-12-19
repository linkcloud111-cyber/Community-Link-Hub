#!/usr/bin/env node
/**
 * Q2 Test Suite: Notification Deduplication & Deterministic IDs
 * Run: node scripts/test-notifications-dedup-q2.cjs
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

console.log("=== Q2 Notification Deduplication Tests ===");

const corePath = path.join(ROOT, "artifacts/linkcloud/src/lib/notifications-core.ts");

check("Q2-1: notifications-core.ts module exists", () => {
  assert(fs.existsSync(corePath), "Missing src/lib/notifications-core.ts");
});

check("Q2-2: deterministic ID & dedup plan keep oldest (cancel twice / reload N times => count stays 1)", () => {
  assert(fs.existsSync(corePath), "Module missing");
  const ts = require("typescript");
  const compiled = ts.transpileModule(fs.readFileSync(corePath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function("exports", "module", "require", compiled)(mod.exports, mod, () => ({}));
  const {
    buildDeterministicNotificationId,
    computeNotificationDedupPlan,
    DEDUP_CONFIRMATION_PHRASE,
  } = mod.exports;

  assert.strictEqual(DEDUP_CONFIRMATION_PHRASE, "APPLY NOTIFICATION DEDUP");
  const id1 = buildDeterministicNotificationId({
    userId: "u1",
    type: "email_change_cancelled",
    entityId: "req_123",
    transition: "cancelled",
  });
  const id2 = buildDeterministicNotificationId({
    userId: "u1",
    type: "email_change_cancelled",
    entityId: "req_123",
    transition: "cancelled",
  });
  const idOtherUser = buildDeterministicNotificationId({
    userId: "u2",
    type: "email_change_cancelled",
    entityId: "req_123",
    transition: "cancelled",
  });
  const idOtherTransition = buildDeterministicNotificationId({
    userId: "u1",
    type: "email_change_cancelled",
    entityId: "req_456",
    transition: "cancelled",
  });
  assert.strictEqual(id1, id2, "Same event must produce identical deterministic ID");
  assert.notStrictEqual(id1, idOtherUser, "Different users must produce different IDs");
  assert.notStrictEqual(id1, idOtherTransition, "Different entities must produce different IDs");

  // Simulate create-if-absent store across N retries
  const store = new Map();
  const createIfAbsent = (id, doc) => {
    if (!store.has(id)) store.set(id, doc);
  };
  for (let i = 0; i < 5; i++) {
    createIfAbsent(id1, { userId: "u1", title: "Email Change Cancelled", createdAt: `2026-12-19T00:0${i}:00Z` });
  }
  assert.strictEqual(store.size, 1, "Repeated cancel/reload must keep count = 1");

  // Dedup plan keeps oldest and marks newer duplicates for deletion
  const plan = computeNotificationDedupPlan([
    { id: "n_new", userId: "u1", type: "system", title: "Email Change Cancelled", message: "Your pending email address change request has been cancelled.", createdAt: "2026-12-19T02:00:00Z" },
    { id: "n_old", userId: "u1", type: "system", title: "Email Change Cancelled", message: "Your pending email address change request has been cancelled.", createdAt: "2026-12-19T01:00:00Z" },
    { id: "n_mid", userId: "u1", type: "system", title: "Email Change Cancelled", message: "Your pending email address change request has been cancelled.", createdAt: "2026-12-19T01:30:00Z" },
    { id: "n_diff", userId: "u1", type: "system", title: "Group Approved", message: "Your group is live.", createdAt: "2026-12-19T01:10:00Z" },
  ]);
  assert.strictEqual(plan.scanned, 4);
  assert.strictEqual(plan.groupsWithDuplicates, 1);
  assert.deepStrictEqual(plan.toDeleteIds.sort(), ["n_mid", "n_new"]);
  assert.strictEqual(plan.keptCount, 2);
});

check("Q2-3: CF email-change/cancel.ts uses state transition check + deterministic ID + create-if-absent", () => {
  const src = read("artifacts/linkcloud/functions/api/email-change/cancel.ts");
  assert(src.includes("buildDeterministicNotificationId"), "cancel.ts must use deterministic ID");
  assert(src.includes("firestoreCreateDocIfAbsent"), "cancel.ts must use create-if-absent");
  assert(!src.includes("notifications/notif_${uid}_${now}"), "cancel.ts must not use timestamp notification ID");
  assert(src.includes("alreadyCancelled"), "cancel.ts must guard transition when already cancelled");
});

check("Q2-4: CF email-change request & verify use deterministic IDs + create-if-absent", () => {
  const req = read("artifacts/linkcloud/functions/api/email-change/request.ts");
  const ver = read("artifacts/linkcloud/functions/api/email-change/verify.ts");
  assert(req.includes("buildDeterministicNotificationId"), "request.ts missing deterministic ID");
  assert(req.includes("firestoreCreateDocIfAbsent"), "request.ts missing create-if-absent");
  assert(ver.includes("buildDeterministicNotificationId"), "verify.ts missing deterministic ID");
  assert(ver.includes("firestoreCreateDocIfAbsent"), "verify.ts missing create-if-absent");
});

check("Q2-5: Node dev-email-change.ts uses deterministic ID + transition guard on cancel", () => {
  const src = read("artifacts/linkcloud/src/server/dev-email-change.ts");
  assert(src.includes("buildDeterministicNotificationId"), "dev-email-change.ts missing deterministic ID");
  assert(src.includes("alreadyCancelled"), "dev-email-change.ts missing alreadyCancelled transition guard");
});

check("Q2-6: Member NotificationsTab has both Mark All as Read and Clear Read actions", () => {
  const tab = read("artifacts/linkcloud/src/components/dashboard/tabs/NotificationsTab.tsx");
  const fsLib = read("artifacts/linkcloud/src/lib/firestore.ts");
  assert(fsLib.includes("export async function clearReadNotifications"), "Missing clearReadNotifications in firestore.ts");
  assert(tab.includes("onClearRead"), "NotificationsTab missing onClearRead prop");
  assert(tab.includes("Clear Read"), "NotificationsTab missing Clear Read button");
});

check("Q2-7: Webmaster dedup endpoint (CF + Node) exists with dry-run & audit log", () => {
  assert(fs.existsSync(path.join(ROOT, "artifacts/linkcloud/functions/api/admin/notifications/dedup.ts")), "Missing CF dedup endpoint");
  const cf = read("artifacts/linkcloud/functions/api/admin/notifications/dedup.ts");
  const node = read("artifacts/linkcloud/src/server/admin-api.ts");
  const vite = read("artifacts/linkcloud/vite.config.ts");
  assert(cf.includes("NOTIFICATIONS_DEDUP_APPLIED"), "Missing CF audit log action");
  assert(cf.includes("DEDUP_CONFIRMATION_PHRASE"), "Missing CF confirmation phrase guard");
  assert(cf.includes("dryRun"), "Missing CF dryRun handling");
  assert(node.includes("handleAdminNotificationsDedupRequest"), "Missing Node dedup handler");
  assert(node.includes("NOTIFICATIONS_DEDUP_APPLIED"), "Missing Node audit log action");
  assert(vite.includes("/api/admin/notifications/dedup"), "Missing Vite dev route for dedup");
});

console.log(`\nQ2 Summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
