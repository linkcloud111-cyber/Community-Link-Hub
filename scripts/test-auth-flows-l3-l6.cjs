#!/usr/bin/env node
"use strict";

/**
 * Phases L3-L6 Verification Suite — Lockouts, Rate Limits, Blocked Messages,
 * Owner Overrides (OVR-01/02/03), Approved Deviations (DEV-02/03/05), Auth Flows.
 * 100% offline — zero live Firebase/network requests.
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

function readApp(relPath) {
  return fs.readFileSync(path.join(appRoot, relPath), "utf8");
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

function createMemoryThrottleStore() {
  const docs = new Map();
  return {
    docs,
    store: {
      async getDoc(docPath) {
        const hit = docs.get(docPath);
        return hit ? JSON.parse(JSON.stringify(hit)) : null;
      },
      async setDoc(docPath, data, merge) {
        if (merge && docs.has(docPath)) {
          docs.set(docPath, { ...docs.get(docPath), ...JSON.parse(JSON.stringify(data)) });
        } else {
          docs.set(docPath, JSON.parse(JSON.stringify(data)));
        }
      },
      async deleteDoc(docPath) {
        docs.delete(docPath);
      },
    },
  };
}

async function main() {
  console.log("=== L3-L6 AUTH FLOWS, THROTTLE & OWNER OVERRIDE SUITE ===");
  const policy = loadTs("src/lib/auth-policy.ts");
  const throttle = loadTs("src/lib/auth-throttle.ts");
  const mailCore = loadTs("src/lib/mail-core.ts");

  // 1. Constant-time comparison helper
  check(
    mailCore.constantTimeEqualStrings("secret-abc-123", "secret-abc-123") === true &&
      mailCore.constantTimeEqualStrings("secret-abc-123", "secret-abc-124") === false &&
      mailCore.constantTimeEqualStrings("short", "much-longer-value") === false &&
      mailCore.constantTimeEqualStrings("", "nonempty") === false,
    "T-L3-01: constantTimeEqualStrings handles equal, unequal, mismatched-length, and empty strings"
  );

  // 2. IP-bucketed login lockout isolation
  const { store } = createMemoryThrottleStore();
  const baseNow = 1_760_000_000_000;
  let lastRes = null;
  for (let i = 0; i < policy.LOGIN_LOCKOUT_MAX_FAILS; i++) {
    lastRes = await throttle.recordLoginFailure(store, "user_42", baseNow + i * 1000, {
      ip: "203.0.113.10",
    });
  }
  const lockedIp1 = await throttle.checkLoginLockout(store, "user_42", baseNow + 6000, {
    ip: "203.0.113.10",
  });
  const otherIp = await throttle.checkLoginLockout(store, "user_42", baseNow + 6000, {
    ip: "198.51.100.77",
  });
  check(
    lastRes.locked === true && lockedIp1.locked === true && lockedIp1.retryAfterSec > 0,
    "T-L3-02: 5 wrong password attempts lock the offending IP+uid bucket",
    JSON.stringify(lockedIp1)
  );
  check(
    otherIp.locked === false && otherIp.failCount === 0,
    "T-L3-03: Lockout is isolated per IP bucket (different IP for same uid is unaffected)",
    JSON.stringify(otherIp)
  );

  // 3. clearLoginLockout clears all indexed IP buckets for the user
  for (let i = 0; i < policy.LOGIN_LOCKOUT_MAX_FAILS; i++) {
    await throttle.recordLoginFailure(store, "user_42", baseNow + i * 1000, {
      ip: "198.51.100.77",
    });
  }
  await throttle.clearLoginLockout(store, "user_42");
  const afterClear1 = await throttle.checkLoginLockout(store, "user_42", baseNow + 10000, {
    ip: "203.0.113.10",
  });
  const afterClear2 = await throttle.checkLoginLockout(store, "user_42", baseNow + 10000, {
    ip: "198.51.100.77",
  });
  check(
    afterClear1.locked === false && afterClear2.locked === false,
    "T-L3-04: clearLoginLockout unlocks every indexed IP bucket for the uid"
  );

  // 4. Dual IP + identifier hourly rate limit + 60s cooldown
  const { store: rateStore } = createMemoryThrottleStore();
  const r1 = await throttle.checkAndConsumeDualHourlyRate(
    rateStore,
    "rst",
    "rahul@gmail.com",
    "203.0.113.5",
    { nowMs: baseNow, cooldownMs: policy.RESEND_COOLDOWN_MS }
  );
  const rImmediate = await throttle.checkAndConsumeDualHourlyRate(
    rateStore,
    "rst",
    "rahul@gmail.com",
    "203.0.113.5",
    { nowMs: baseNow + 5000, cooldownMs: policy.RESEND_COOLDOWN_MS }
  );
  check(
    r1.allowed === true &&
      rImmediate.allowed === false &&
      rImmediate.reason === "cooldown" &&
      rImmediate.remainingSec > 0,
    "T-L3-05: Dual rate limiter allows initial request and blocks immediate repeat during cooldown",
    JSON.stringify({ r1, rImmediate })
  );
  let blockedAtCap = false;
  for (let i = 1; i <= policy.HOURLY_RATE_LIMIT_MAX; i++) {
    const step = await throttle.checkAndConsumeDualHourlyRate(
      rateStore,
      "rst",
      "rahul@gmail.com",
      "203.0.113.5",
      { nowMs: baseNow + i * (policy.RESEND_COOLDOWN_MS + 1000), cooldownMs: policy.RESEND_COOLDOWN_MS }
    );
    if (i === policy.HOURLY_RATE_LIMIT_MAX) {
      blockedAtCap = step.allowed === false && step.reason === "hourly_limit";
    }
  }
  const otherIpSameId = await throttle.checkAndConsumeDualHourlyRate(
    rateStore,
    "rst",
    "rahul@gmail.com",
    "198.51.100.88",
    { nowMs: baseNow + (policy.HOURLY_RATE_LIMIT_MAX + 1) * (policy.RESEND_COOLDOWN_MS + 1000), cooldownMs: policy.RESEND_COOLDOWN_MS }
  );
  check(
    blockedAtCap && otherIpSameId.allowed === false && otherIpSameId.scope === "identifier",
    `T-L3-06: Dual rate limiter enforces ${policy.HOURLY_RATE_LIMIT_MAX}/hr hourly cap across identifier & IP scopes`
  );

  // 5. formatBlockedAccountMessage for all 4 kinds
  const bannedMsg = policy.formatBlockedAccountMessage("banned", {
    decisionId: "DEC-2026-001",
    appealReference: "APL-2026-001",
    reason: "Severe spam abuse",
  });
  const suspMsg = policy.formatBlockedAccountMessage("suspended", {
    suspensionDuration: "7 days",
    suspendedUntil: "2026-12-25T00:00:00.000Z",
    reason: "Repeated link policy issue",
  });
  const delMsg = policy.formatBlockedAccountMessage("deleted");
  const lockMsg = policy.formatBlockedAccountMessage("locked", { retryAfterSec: 420 });
  check(
    bannedMsg.title.length > 0 &&
      bannedMsg.message.includes("DEC-2026-001") &&
      bannedMsg.message.includes("APL-2026-001") &&
      suspMsg.title.length > 0 &&
      suspMsg.message.length > 0 &&
      delMsg.title.length > 0 &&
      delMsg.message.length > 0 &&
      lockMsg.title.length > 0 &&
      lockMsg.message.length > 0,
    "T-L3-07: formatBlockedAccountMessage covers banned, suspended, deleted, and locked with metadata"
  );

  // 6. Strict Gmail canonicalization & smart identifier detection
  const validG = policy.validateStrictGmail("A.B.C.D.E.F@gmail.com");
  const plusTagG = policy.validateStrictGmail("A.B.C.D.E.F+tag@gmail.com");
  const shortG = policy.validateStrictGmail("abc@gmail.com");
  const doubleDotG = policy.validateStrictGmail("rahul..kumar@gmail.com");
  const yahooG = policy.validateStrictGmail("rahulkumar@yahoo.com");
  check(
    validG.valid === true &&
      plusTagG.valid === false &&
      policy.canonicalGmailKey("A.B.C.D.E.F@gmail.com") === "abcdef@gmail.com" &&
      policy.canonicalGmailKey("A.B.C.D.E.F+tag@gmail.com") === "abcdef@gmail.com" &&
      shortG.valid === false &&
      doubleDotG.valid === false &&
      yahooG.valid === false,
    "T-L3-08: Strict Gmail validation (6-30 chars, no .., no +tag, gmail.com only) & canonicalGmailKey"
  );

  // 7. OVR-01 / OVR-02 / OVR-03 copy and contract guards
  const verifySrc = readApp("src/pages/verify-email.tsx");
  const acctSrc = readApp("src/pages/acctmgmt.tsx");
  const loginSrc = readApp("src/pages/login.tsx");
  const handlerSrc = readApp("src/lib/firebase-action-handler.ts");
  const registerSrc = readApp("src/pages/register.tsx");
  const authCtxSrc = readApp("src/contexts/AuthContext.tsx");

  check(
    verifySrc.includes("FIREBASE_NATIVE_LINK_VALIDITY_TEXT") &&
      verifySrc.includes("UNVERIFIED_VERIFY_NOTICE") &&
      !/5\s*-?\s*minute/i.test(verifySrc),
    "T-L4-01: verify-email.tsx uses OVR-01 & OVR-02 constants with zero '5 minutes' wording"
  );
  check(
    handlerSrc.includes("FIREBASE_NATIVE_LINK_VALIDITY_TEXT") &&
      handlerSrc.includes("password-reset-confirmed") &&
      handlerSrc.includes("signOutFn") &&
      !/5\s*-?\s*minute/i.test(handlerSrc.replace(/email\s*change[\s\S]{0,120}/gi, "")),
    "T-L4-02: firebase-action-handler uses OVR-01 wording, notifies password-reset-confirmed, and signs out"
  );
  check(
    acctSrc.includes("PasswordStrengthMeter") &&
      acctSrc.includes("RESEND_COOLDOWN_SEC") &&
      acctSrc.includes("HOURLY_RATE_LIMIT_MAX") &&
      acctSrc.includes("Send a new link") &&
      acctSrc.includes("acctmgmt_reset_req_ts") &&
      acctSrc.includes("acctmgmt_verify_req_ts") &&
      !/5\s*-?\s*minute/i.test(acctSrc),
    "T-L4-03: acctmgmt.tsx has OVR-03 inline 'Send a new link' with 60s cooldown & 5/hr cap and PasswordStrengthMeter"
  );

  // 8. DEV-02 & DEV-03 on login.tsx
  check(
    !loginSrc.includes("getFailedLoginAttempts") &&
      !loginSrc.includes("recordFailedLoginAttempt") &&
      !loginSrc.includes("clearFailedLoginAttempts") &&
      loginSrc.includes("SmartIdentifierInput") &&
      loginSrc.includes("BLOCKED_BANNER_STORAGE_KEY") &&
      loginSrc.includes("auth/too-many-requests"),
    "T-L5-01: login.tsx removes fake localStorage lockout (DEV-02) and uses SmartIdentifierInput + BLOCKED_BANNER_STORAGE_KEY"
  );
  check(
    loginSrc.includes("/api/auth/request-password-reset") &&
      loginSrc.includes("/api/auth/recover-username") &&
      loginSrc.includes("FIREBASE_NATIVE_LINK_VALIDITY_TEXT") &&
      loginSrc.includes("OTP_TTL_MS") &&
      loginSrc.includes("Verify and Sign In") &&
      loginSrc.includes("Email My Sign-in Details") &&
      !/5\s*-?\s*minute/i.test(loginSrc.replace(/OTP[\s\S]{0,160}/gi, "")),
    "T-L5-02: login.tsx wires forgot-password/forgot-username anti-enumeration flows & OTP expiry countdown"
  );
  check(
    !loginSrc.includes("linkcloud.in") &&
      !registerSrc.includes("linkcloud.in") &&
      !verifySrc.includes("linkcloud.in") &&
      !acctSrc.includes("linkcloud.in"),
    "T-L5-03: Auth pages contain zero legacy linkcloud.in references"
  );

  // 9. register.tsx inline CMS legal modal (zero Demo text, no usePageSEO inside modal)
  check(
    registerSrc.includes("usePublishedCmsPage") &&
      registerSrc.includes("CmsBlockRenderer") &&
      registerSrc.includes("PasswordStrengthMeter") &&
      registerSrc.includes("MIN_ACCOUNT_AGE_YEARS") &&
      !registerSrc.includes("Demo text"),
    "T-L5-04: register.tsx uses CMS legal modal, PasswordStrengthMeter, and MIN_ACCOUNT_AGE_YEARS with no Demo text"
  );

  // 10. Backend auth endpoints & AuthContext guards
  const recoverSrc = readApp("functions/api/auth/recover-username.ts");
  const secEventSrc = readApp("functions/api/auth/security-event.ts");
  const reqResetSrc = readApp("functions/api/auth/request-password-reset.ts");
  const confirmResetSrc = readApp("functions/api/auth/password-reset-confirmed.ts");
  const nodeAuthSrc = readApp("src/server/auth-api.ts");

  check(
    recoverSrc.includes("emailVerified") && recoverSrc.includes("identifier"),
    "T-L6-01: recover-username CF function checks emailVerified and accepts identifier"
  );
  check(
    secEventSrc.includes("verify_rate_check") && secEventSrc.includes("check_suspension"),
    "T-L6-02: security-event CF function implements verify_rate_check and check_suspension"
  );
  check(
    reqResetSrc.includes("checkAndConsumeDualHourlyRate") &&
      reqResetSrc.includes("cooldownMs: RESEND_COOLDOWN_MS") &&
      confirmResetSrc.includes('key: "reset"') &&
      confirmResetSrc.includes("PASSWORD_RESET_RECENT_WINDOW_MS") &&
      confirmResetSrc.includes("validSince") &&
      confirmResetSrc.includes("clearLoginLockout") &&
      confirmResetSrc.includes("reset:${uid}:${passwordUpdatedAtMs}"),
    "T-L6-03: request-password-reset rate-limits (60s+5/hr) and password-reset-confirmed verifies 2-min window, revokes tokens, and dispatches 'reset' email"
  );
  check(
    !nodeAuthSrc.includes("err?.message ||"),
    "T-L6-04: src/server/auth-api.ts preserves zero raw 'err?.message ||' leaks"
  );
  check(
    authCtxSrc.includes("BLOCKED_BANNER_STORAGE_KEY") &&
      authCtxSrc.includes("/api/auth/ensure-username") &&
      authCtxSrc.includes("/api/email-change/cancel"),
    "T-L6-05: AuthContext persists blocked banner, ensures username, and cancels pending email change on logout/block"
  );

  console.log(`\nSUMMARY: ${passed}/${passed + failed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
