#!/usr/bin/env node
/**
 * Phase F4: Offline Account Policy & Durable Throttle Verification Suite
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

function createMemoryThrottleStore() {
  const map = new Map();
  return {
    map,
    async getDoc(p) {
      return map.has(p) ? { ...map.get(p) } : null;
    },
    async setDoc(p, data, merge = true) {
      const prev = merge && map.has(p) ? map.get(p) : {};
      map.set(p, { ...prev, ...data });
    },
    async deleteDoc(p) {
      map.delete(p);
    },
  };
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

async function main() {
  console.log("=== F4 ACCOUNT POLICY & THROTTLE VERIFICATION ===");
  const policy = loadTs("src/lib/auth-policy.ts");
  const throttle = loadTs("src/lib/auth-throttle.ts");

  // 1. Canonical policy constants
  check(
    policy.TOKEN_TTL_MS === 5 * 60 * 1000 && policy.EMAIL_ACTION_LINK_TTL_MS === undefined,
    "Own token/OTP TTL is 5 minutes (TOKEN_TTL_MS) and no Firebase-native link TTL constant exists"
  );
  check(policy.RESEND_COOLDOWN_MS === 60 * 1000, "Resend cooldown is 60 seconds");
  check(policy.LOGIN_LOCKOUT_MAX_FAILS === 5, "Login lockout threshold is 5 failed attempts");
  check(policy.LOGIN_LOCKOUT_WINDOW_MS === 15 * 60 * 1000, "Login lockout window is 15 minutes");
  check(policy.LOGIN_LOCKOUT_DURATION_MS === 15 * 60 * 1000, "Login lockout duration is 15 minutes");
  check(policy.HOURLY_RATE_LIMIT_MAX === 5, "Hourly rate limit max is 5 requests/hr");
  check(policy.UNVERIFIED_CLEANUP_MS === 4 * 60 * 60 * 1000, "Unverified cleanup grace period is 4 hours");
  check(policy.DELETION_REJECT_COOLDOWN_MS === 7 * 24 * 60 * 60 * 1000, "Deletion reject cooldown is 7 days");
  check(
    policy.SUSPENSION_PRESETS.some((p) => String(typeof p === "string" ? p : p.value || p.id || "").includes("90")),
    "Suspension presets include 90d option"
  );
  check(policy.DEFAULT_APP_URL === "https://community-link-hub.pages.dev", "DEFAULT_APP_URL matches canonical host");

  // 2. Gmail dot canonicalization & strict validation
  check(
    policy.canonicalGmailKey("R.a.h.u.l@Gmail.COM") === "rahul@gmail.com",
    "canonicalGmailKey strips dots from @gmail.com local part and lowercases"
  );
  check(
    policy.validateStrictGmail("valid.user@gmail.com").valid === true &&
      policy.validateStrictGmail("user@yahoo.com").valid === false &&
      policy.validateStrictGmail("a..b@gmail.com").valid === false &&
      policy.validateStrictGmail("ab@gmail.com").valid === false &&
      policy.validateStrictGmail("user+tag@gmail.com").valid === false,
    "validateStrictGmail enforces Gmail-only domain, length >= 6, no consecutive dots, no + alias"
  );

  // 3. Password validation
  check(
    policy.validateStrongPassword("StrongPass!2026", { name: "RAHUL SHARMA", email: "rahul.sharma@gmail.com" }).valid === true &&
      policy.validateStrongPassword("password").valid === false &&
      policy.validateStrongPassword("12345678").valid === false &&
      policy.validateStrongPassword("short1!").valid === false,
    "validateStrongPassword accepts strong passwords and rejects weak/short passwords"
  );

  // 4. Adult DOB check (18+)
  check(
    policy.validateAdultDob("1995-05-15").valid === true &&
      policy.validateAdultDob("2018-01-01").valid === false,
    "validateAdultDob enforces 18+ minimum age"
  );

  // 5. Login identifier detection (email, mobile, accountUid username, invalid)
  check(
    policy.detectLoginIdentifier("alice.smith@gmail.com").kind === "email" &&
      policy.detectLoginIdentifier("9876543210").kind === "mobile" &&
      policy.detectLoginIdentifier("+91 98765 43210").kind === "mobile" &&
      policy.detectLoginIdentifier("linkcloud101").kind === "username" &&
      policy.detectLoginIdentifier("").kind === "invalid",
    "detectLoginIdentifier accurately routes email, +91 mobile, linkcloud User ID, and empty input"
  );

  // 6. Durable login lockout: 4 fails unlocked, 5th locks for 15m, clear unlocks
  const store = createMemoryThrottleStore();
  const baseNow = Date.UTC(2026, 10, 20, 12, 0, 0);
  for (let i = 1; i <= 4; i++) {
    const r = await throttle.recordLoginFailure(store, "uid_test_1", baseNow + i * 1000);
    if (r.locked) throw new Error(`Locked prematurely on attempt ${i}`);
  }
  const fifth = await throttle.recordLoginFailure(store, "uid_test_1", baseNow + 5000);
  const midCheck = await throttle.checkLoginLockout(store, "uid_test_1", baseNow + 60_000);
  const afterExpiry = await throttle.checkLoginLockout(store, "uid_test_1", baseNow + 16 * 60_000);
  await throttle.clearLoginLockout(store, "uid_test_1");
  const afterClear = await throttle.checkLoginLockout(store, "uid_test_1", baseNow + 60_000);
  check(
    fifth.locked === true && midCheck.locked === true && afterExpiry.locked === false && afterClear.locked === false,
    "Durable login lockout engages on 5th failure, lasts 15 minutes, and clears cleanly"
  );

  // 7. Durable hourly rate limit: 5 allowed, 6th blocked, resets after 1 hour
  for (let i = 1; i <= 5; i++) {
    const res = await throttle.checkAndConsumeHourlyRate(store, "chg", "uid_test_1", { nowMs: baseNow + i * 1000 });
    if (!res.allowed) throw new Error(`Rate limited prematurely on request ${i}`);
  }
  const sixth = await throttle.checkAndConsumeHourlyRate(store, "chg", "uid_test_1", { nowMs: baseNow + 6000 });
  const nextHour = await throttle.checkAndConsumeHourlyRate(store, "chg", "uid_test_1", { nowMs: baseNow + 61 * 60_000 });
  check(
    sixth.allowed === false && nextHour.allowed === true,
    "Durable hourly rate limit allows 5/hr, blocks 6th, and recovers after 1 hour"
  );

  console.log(`\nF4 Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
