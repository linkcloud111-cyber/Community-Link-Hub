#!/usr/bin/env node
"use strict";

/**
 * Phase L2 Verification Suite — Immutable Username Identity, Atomic Registry & Backfill
 * 100% offline using in-memory UsernameStoreAdapter and esbuild bundle.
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

function createMemoryUsernameStore(initialUsers = {}, initialRegistry = {}) {
  const users = new Map(Object.entries(initialUsers).map(([k, v]) => [k, { ...v }]));
  const registry = new Map(Object.entries(initialRegistry).map(([k, v]) => [k, { ...v }]));
  const audits = [];
  let reserveAttempts = 0;
  let forceCollisionsRemaining = 0;
  let writes = 0;

  const adapter = {
    async tryReserve(username, entry) {
      reserveAttempts++;
      if (forceCollisionsRemaining > 0) {
        forceCollisionsRemaining--;
        return "exists";
      }
      if (registry.has(username)) return "exists";
      registry.set(username, { ...entry });
      writes++;
      return "reserved";
    },
    async getRegistry(username) {
      const hit = registry.get(username);
      return hit ? { ...hit } : null;
    },
    async updateRegistry(username, patch) {
      const prev = registry.get(username) || { username };
      registry.set(username, { ...prev, ...patch });
      writes++;
    },
    async deleteRegistry(username) {
      registry.delete(username);
      writes++;
    },
    async getUser(uid) {
      const hit = users.get(uid);
      return hit ? { ...hit } : null;
    },
    async updateUser(uid, patch) {
      const prev = users.get(uid) || {};
      users.set(uid, { ...prev, ...patch });
      writes++;
    },
    async listUsers(limit = 500) {
      return Array.from(users.entries())
        .slice(0, limit)
        .map(([id, data]) => ({ id, data: { ...data } }));
    },
    async writeAuditLog(action, targetUid, actorUid, details) {
      audits.push({ action, targetUid, actorUid, details });
      writes++;
    },
  };

  return {
    adapter,
    users,
    registry,
    audits,
    getReserveAttempts: () => reserveAttempts,
    setForceCollisions: (n) => {
      forceCollisionsRemaining = n;
    },
    getWrites: () => writes,
    resetWrites: () => {
      writes = 0;
    },
  };
}

async function main() {
  console.log("=== L2 IMMUTABLE USERNAME IDENTITY & BACKFILL SUITE ===");
  const usernameCore = loadTs("src/server/username-core.ts");
  const policy = loadTs("src/lib/auth-policy.ts");

  // 1. reserveUniqueUsername collision handling
  const store1 = createMemoryUsernameStore();
  store1.setForceCollisions(4);
  const reserved = await usernameCore.reserveUniqueUsername(
    store1.adapter,
    "Aarav Sharma",
    "uid_1",
    "LC10001"
  );
  check(
    policy.isValidUsername(reserved) && store1.getReserveAttempts() === 5,
    "T-L2-01: reserveUniqueUsername retries through 4 collisions and reserves valid username",
    `got=${reserved}, attempts=${store1.getReserveAttempts()}`
  );
  const regEntry = store1.registry.get(reserved);
  check(
    regEntry && regEntry.uid === "uid_1" && regEntry.accountUid === "LC10001" && regEntry.status === "active",
    "T-L2-02: usernameRegistry entry records uid, accountUid, and active status"
  );

  // 2. reserveUniqueUsername handles non-ASCII / numeric-only / short names
  const reservedNumeric = await usernameCore.reserveUniqueUsername(
    store1.adapter,
    "9999 !!!",
    "uid_2",
    "LC10002"
  );
  check(
    policy.isValidUsername(reservedNumeric) && reservedNumeric !== reserved,
    "T-L2-03: reserveUniqueUsername sanitizes numeric/punctuation names into valid unique handle",
    `got=${reservedNumeric}`
  );

  // 3. ensureUserUsername assigns once and is idempotent on repeat
  const store2 = createMemoryUsernameStore({
    uid_new: { displayName: "Priya Nair", email: "priyanair@gmail.com", accountUid: "LC20001", status: "active" },
  });
  const first = await usernameCore.ensureUserUsername(store2.adapter, "uid_new");
  const second = await usernameCore.ensureUserUsername(store2.adapter, "uid_new");
  check(
    first.created === true &&
      policy.isValidUsername(first.username) &&
      second.created === false &&
      second.username === first.username,
    "T-L2-04: ensureUserUsername creates username once and is idempotent on repeat calls",
    `first=${JSON.stringify(first)} second=${JSON.stringify(second)}`
  );

  // 4. ensureUserUsername preserves existing username and does not overwrite
  const store3 = createMemoryUsernameStore(
    { uid_existing: { displayName: "Rohan", username: "rohan_42", accountUid: "LC30001" } },
    { rohan_42: { username: "rohan_42", uid: "uid_existing", accountUid: "LC30001", status: "active", createdAt: new Date().toISOString() } }
  );
  const kept = await usernameCore.ensureUserUsername(store3.adapter, "uid_existing");
  check(
    kept.created === false && kept.username === "rohan_42",
    "T-L2-05: ensureUserUsername preserves pre-existing username"
  );

  // 5. reissueUsername assigns new handle, releases old handle, writes audit log
  const reissued = await usernameCore.reissueUsername(store3.adapter, {
    uid: "uid_existing",
    actorUid: "wm_1",
    actorEmail: "webmaster@example.com",
    reason: "Policy cleanup",
  });
  const oldReg = store3.registry.get("rohan_42");
  const newReg = store3.registry.get(reissued.username);
  check(
    reissued.oldUsername === "rohan_42" &&
      policy.isValidUsername(reissued.username) &&
      reissued.username !== "rohan_42",
    "T-L2-06: reissueUsername produces distinct valid replacement username",
    JSON.stringify(reissued)
  );
  check(
    (!oldReg || oldReg.status === "released") &&
      newReg &&
      newReg.uid === "uid_existing" &&
      newReg.status === "active",
    "T-L2-07: reissueUsername releases old usernameRegistry entry and activates new one"
  );
  check(
    store3.users.get("uid_existing").username === reissued.username &&
      store3.audits.length === 1 &&
      store3.audits[0].targetUid === "uid_existing" &&
      store3.audits[0].actorUid === "wm_1",
    "T-L2-08: reissueUsername updates user doc and appends audit log entry"
  );

  // 6. backfillUsernames dry-run performs zero writes and counts accurately
  const store4 = createMemoryUsernameStore({
    u_a: { displayName: "Ananya Das", accountUid: "LCA", status: "active" },
    u_b: { displayName: "Vikram Rao", accountUid: "LCB", status: "active", username: "vikram_7" },
    u_c: { displayName: "Deleted User", accountUid: "LCC", status: "deleted" },
    u_d: { displayName: "Meera Sen", accountUid: "LCD", status: "suspended" },
  });
  store4.resetWrites();
  const dry = await usernameCore.backfillUsernames(store4.adapter, {
    dryRun: true,
    actorUid: "wm_1",
    actorEmail: "wm@example.com",
  });
  check(
    dry.dryRun === true &&
      dry.scanned === 4 &&
      dry.alreadyAssigned === 1 &&
      dry.skippedDeleted === 1 &&
      dry.missing === 2 &&
      dry.updated === 0 &&
      store4.getWrites() === 0,
    "T-L2-09: backfillUsernames dry-run computes exact counts with zero writes",
    `${JSON.stringify(dry)} writes=${store4.getWrites()}`
  );

  // 7. backfillUsernames apply assigns unique usernames only to missing non-deleted users
  const applied = await usernameCore.backfillUsernames(store4.adapter, {
    dryRun: false,
    actorUid: "wm_1",
    actorEmail: "wm@example.com",
  });
  const uaName = store4.users.get("u_a").username;
  const udName = store4.users.get("u_d").username;
  check(
    applied.dryRun === false &&
      applied.updated === 2 &&
      applied.failed === 0 &&
      policy.isValidUsername(uaName) &&
      policy.isValidUsername(udName) &&
      uaName !== udName &&
      store4.users.get("u_b").username === "vikram_7" &&
      !store4.users.get("u_c").username,
    "T-L2-10: backfillUsernames apply assigns unique usernames, preserves existing, skips deleted",
    JSON.stringify(applied)
  );

  // 8. Re-running backfill is idempotent
  const rerun = await usernameCore.backfillUsernames(store4.adapter, {
    dryRun: false,
    actorUid: "wm_1",
    actorEmail: "wm@example.com",
  });
  check(
    rerun.missing === 0 && rerun.updated === 0 && rerun.alreadyAssigned === 3,
    "T-L2-11: backfillUsernames second run is idempotent"
  );

  // 9. firestore.rules parity, username immutability & usernameRegistry lockdown
  const rootRules = fs.readFileSync(path.join(repoRoot, "firestore.rules"), "utf8");
  const appRules = fs.readFileSync(path.join(appRoot, "firestore.rules"), "utf8");
  check(rootRules === appRules, "T-L2-12: Root and artifacts/linkcloud firestore.rules are byte-identical");
  check(
    /match \/usernameRegistry\/\{[^}]+\}/.test(appRules) &&
      appRules.includes("isWebmaster()"),
    "T-L2-13: firestore.rules declares match /usernameRegistry/{...} restricted to webmaster reads"
  );
  const regBlockMatch = appRules.match(/match \/usernameRegistry\/\{[^}]+\}\s*\{[\s\S]*?\n\s{4}\}/);
  const regBlock = regBlockMatch ? regBlockMatch[0] : "";
  check(
    regBlock.includes("allow write: if false") ||
      (regBlock.includes("allow create: if false") &&
        regBlock.includes("allow update: if false") &&
        regBlock.includes("allow delete: if false")),
    "T-L2-14: firestore.rules denies all client writes to usernameRegistry"
  );
  check(
    appRules.includes("'username'") && appRules.includes("accountUid"),
    "T-L2-15: firestore.rules protects immutable username alongside accountUid"
  );

  // 10. All 7 new API routes exist in CF Functions and are mounted in vite.config.ts
  const viteSrc = fs.readFileSync(path.join(appRoot, "vite.config.ts"), "utf8");
  const expectedRoutes = [
    ["/api/auth/ensure-username", "functions/api/auth/ensure-username.ts"],
    ["/api/auth/request-password-reset", "functions/api/auth/request-password-reset.ts"],
    ["/api/auth/password-reset-confirmed", "functions/api/auth/password-reset-confirmed.ts"],
    ["/api/auth/activity", "functions/api/auth/activity.ts"],
    ["/api/admin/users/backfill-usernames", "functions/api/admin/users/backfill-usernames.ts"],
    ["/api/admin/users/reissue-username", "functions/api/admin/users/reissue-username.ts"],
    ["/api/admin/users/unlock-throttle", "functions/api/admin/users/unlock-throttle.ts"],
  ];
  const missingCf = expectedRoutes.filter(([, f]) => !fs.existsSync(path.join(appRoot, f))).map(([, f]) => f);
  const missingVite = expectedRoutes.filter(([r]) => !viteSrc.includes(r)).map(([r]) => r);
  check(
    missingCf.length === 0 && missingVite.length === 0,
    "T-L2-16: All 7 new auth/admin endpoints exist in CF Functions and are mounted in vite.config.ts",
    `missingCf=${missingCf.join(",")} missingVite=${missingVite.join(",")}`
  );

  console.log(`\nSUMMARY: ${passed}/${passed + failed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
