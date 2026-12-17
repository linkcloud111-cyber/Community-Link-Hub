#!/usr/bin/env node
/**
 * Phase L1: Single Policy Module & Zero-Literal Static Guard (T-L1-01, T-L1-02)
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

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      walkFiles(full, exts, out);
    } else if (exts.some((e) => entry.name.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

async function main() {
  console.log("=== L1 POLICY & ZERO-LITERAL GUARD ===");
  const policy = loadTs("src/lib/auth-policy.ts");

  // T-L1-01: Policy values & pure helpers
  check(policy.TOKEN_TTL_MINUTES === 5 && policy.TOKEN_TTL_MS === 300000, "T-L1-01a: TOKEN_TTL_MINUTES=5, TOKEN_TTL_MS=300000");
  check(policy.EMAIL_ACTION_LINK_TTL_MS === undefined, "T-L1-01b: Legacy EMAIL_ACTION_LINK_TTL_MS removed");
  check(
    policy.FIREBASE_NATIVE_LINK_VALIDITY_TEXT === "valid for a limited time and works once",
    "T-L1-01c: Exact FIREBASE_NATIVE_LINK_VALIDITY_TEXT"
  );
  check(
    policy.UNVERIFIED_CLEANUP_HOURS === 4 &&
      policy.UNVERIFIED_CLEANUP_MS === 14400000 &&
      policy.UNVERIFIED_VERIFY_NOTICE ===
        "Please verify within 4 hours. Unverified accounts are removed automatically after 4 hours.",
    "T-L1-01d: 4-hour cleanup & exact UNVERIFIED_VERIFY_NOTICE"
  );
  check(
    policy.RESEND_COOLDOWN_SEC === 60 &&
      policy.RESEND_COOLDOWN_MS === 60000 &&
      policy.HOURLY_RATE_LIMIT_MAX === 5 &&
      policy.HOURLY_RATE_LIMIT_WINDOW_MS === 3600000,
    "T-L1-01e: Resend cooldown 60s & hourly cap 5/hr"
  );
  check(
    policy.LOGIN_LOCKOUT_MAX_FAILS === 5 &&
      policy.LOGIN_LOCKOUT_WINDOW_MINUTES === 15 &&
      policy.LOGIN_LOCKOUT_DURATION_MINUTES === 15 &&
      policy.OTP_LENGTH === 6 &&
      policy.OTP_MAX_ATTEMPTS === 5 &&
      policy.PASSWORD_MIN_LENGTH === 8 &&
      policy.PASSWORD_RESET_RECENT_WINDOW_MINUTES === 2,
    "T-L1-01f: Lockout, OTP, password & reset-window constants"
  );
  check(
    policy.MIN_ACCOUNT_AGE_YEARS === 18 &&
      policy.MAX_ACCOUNT_AGE_YEARS === 120 &&
      policy.DELETION_REJECT_COOLDOWN_DAYS === 7 &&
      policy.DELETION_REASON_MAX_LENGTH === 200 &&
      policy.MODERATION_REASON_MIN_LENGTH === 10 &&
      policy.MAIL_MAX_ATTEMPTS === 3 &&
      policy.MAIL_RETRY_INTERVAL_MINUTES === 15 &&
      policy.EMAIL_SUBJECT_MAX_LENGTH === 150 &&
      policy.EMAIL_BODY_MAX_LENGTH === 6000 &&
      policy.EMAIL_CHANGE_RECONCILE_DELAY_MS === 30000,
    "T-L1-01g: Age, deletion, moderation, mail & reconcile constants"
  );
  check(
    policy.SUSPENSION_DURATION_OPTIONS.map((o) => o.value).join(",") === "24h,7d,30d,90d" &&
      policy.MODERATION_POLICIES.length === 3,
    "T-L1-01h: Suspension options & moderation policies match spec"
  );

  // Pure helper checks
  check(
    policy.validateAdultDob("1880-01-01").valid === false &&
      policy.validateAdultDob("1900-01-01").valid === false &&
      policy.validateAdultDob("1995-05-15").valid === true,
    "T-L1-01i: validateAdultDob enforces MAX_ACCOUNT_AGE_YEARS=120"
  );
  check(
    policy.validateStrongPassword("Aaaa!234").valid === false &&
      policy.validateStrongPassword("MyUser!2026", { username: "myuser" }).valid === false &&
      policy.getPasswordStrength("").label === "Not set" &&
      policy.getPasswordStrength("abc").label === "Weak" &&
      policy.getPasswordStrength("Aaaa!234").label === "Medium" &&
      policy.getPasswordStrength("K9#mP2$vL8").label === "Strong",
    "T-L1-01j: Password strength meter & repeated-char/username checks"
  );
  const cand = policy.generateUsernameCandidate("Rahul Sharma");
  check(policy.USERNAME_REGEX.test(cand) && cand.startsWith("rahulsharma"), "T-L1-01k: generateUsernameCandidate matches genUser");
  check(
    policy.getSmartIdentifierMeta("+91 98765 43210").mode === "mobile" &&
      policy.getSmartIdentifierMeta("+91 98765 43210").isValidMobile === true &&
      policy.getSmartIdentifierMeta("rahul@gmail.com").mode === "email" &&
      policy.getSmartIdentifierMeta("rahul1234").mode === "username" &&
      policy.getSmartIdentifierMeta("").mode === "empty",
    "T-L1-01l: getSmartIdentifierMeta detects mobile/email/username/empty"
  );
  check(
    policy.formatDurationMmSs(299) === "04:59" &&
      policy.formatDurationMmSs(0) === "00:00",
    "T-L1-01m: formatDurationMmSs formats mm:ss"
  );
  const banMsg = policy.formatBlockedAccountMessage("banned", { decisionId: "DEC-1", appealReference: "APL-1" });
  const suspMsg = policy.formatBlockedAccountMessage("suspended", { suspendedUntil: "2027-01-01T00:00:00Z", suspensionDuration: "7d", reason: "Spam" });
  const delMsg = policy.formatBlockedAccountMessage("deleted");
  const lockMsg = policy.formatBlockedAccountMessage("locked", { retryAfterSec: 900 });
  check(
    banMsg.title === "Account permanently banned" &&
      banMsg.message.includes("Reference ID DEC-1. Appeal reference APL-1.") &&
      suspMsg.title === "Account temporarily suspended" &&
      suspMsg.message.includes("(7 days)") &&
      delMsg.title === "Account deleted" &&
      lockMsg.message.includes("15:00"),
    "T-L1-01n: formatBlockedAccountMessage matches exact demo copy"
  );
  check(
    policy.computeProfileCompletion({ displayName: "A", username: "a1234", email: "a@gmail.com", emailVerified: true }).filled === 3 &&
      policy.computeProfileCompletion({}).total === 9,
    "T-L1-01o: computeProfileCompletion counts out of 9"
  );

  // T-L1-02: Zero-literal static guard on auth-domain files outside auth-policy.ts
  const authFiles = walkFiles(path.join(appRoot, "src"), [".ts", ".tsx"])
    .concat(walkFiles(path.join(appRoot, "functions"), [".ts", ".tsx"]))
    .filter((f) => {
      const rel = path.relative(appRoot, f);
      if (rel === "src/lib/auth-policy.ts") return false;
      // Ignore non-auth modules with their own unrelated cache/CDN/telemetry/report windows
      if (/seo-endpoints|sitemap|telemetry-api|visitor-hit|search-query|media-core|useSiteStats|groups\/submit|groups-reports-api|_middleware|check-registration|report-modal|group-validation/.test(rel)) {
        return false;
      }
      return true;
    });

  const forbiddenPatterns = [
    { name: "EMAIL_ACTION_LINK_TTL_*", re: /\bEMAIL_ACTION_LINK_TTL_(MS|MINUTES)\b/ },
    { name: "EMAIL_CHANGE_TTL_MS duplicate", re: /\bexport\s+const\s+EMAIL_CHANGE_TTL_MS\b/ },
    { name: "EMAIL_RESEND_COOLDOWN_MS duplicate", re: /\bexport\s+const\s+EMAIL_RESEND_COOLDOWN_MS\b/ },
    { name: "setCooldown(60)", re: /\bsetCooldown\(\s*60\s*\)/ },
    { name: "3600000 literal", re: /\b3600000\b|\b3_600_000\b/ },
    { name: "15 * 60 * 1000 literal", re: /\b15\s*\*\s*60\s*\*\s*1000\b/ },
    { name: "5 * 60 * 1000 literal", re: /\b5\s*\*\s*60\s*\*\s*1000\b/ },
    { name: "7 * 24 * 60 * 60 * 1000 literal", re: /\b7\s*\*\s*24\s*\*\s*60\s*\*\s*60\s*\*\s*1000\b/ },
    { name: "10 * 60 * 1000 literal", re: /\b10\s*\*\s*60\s*\*\s*1000\b/ },
  ];

  const violations = [];
  for (const file of authFiles) {
    const content = fs.readFileSync(file, "utf8");
    const rel = path.relative(appRoot, file);
    for (const pat of forbiddenPatterns) {
      if (pat.re.test(content)) {
        violations.push(`${rel}: ${pat.name}`);
      }
    }
  }
  check(violations.length === 0, "T-L1-02a: No duplicate auth policy literals outside auth-policy.ts", violations.join("; "));

  // T-L1-02b: No minute/hour numbers attached to Firebase-native verify-email or reset-password links
  const nativeLinkFiles = [
    "src/pages/verify-email.tsx",
    "src/pages/login.tsx",
    "src/pages/register.tsx",
    "src/pages/acctmgmt.tsx",
    "src/components/dashboard/tabs/SettingsTab.tsx",
    "src/lib/email-design.ts",
    "src/lib/firebase-action-handler.ts",
  ];
  const nativeViolations = [];
  for (const rel of nativeLinkFiles) {
    const full = path.join(appRoot, rel);
    if (!fs.existsSync(full)) continue;
    const text = fs.readFileSync(full, "utf8");
    // Strip comments and check lines referencing reset link / verification link (not email change)
    for (const line of text.split("\n")) {
      if (/email change|verifyAndChangeEmail|isEmailChange|newEmail/i.test(line)) continue;
      if (/(reset|verification)\s+(link|email)/i.test(line) && /\b(5|10|15|30|60|1|24)\s*(min|minute|minutes|hour|hours)\b/i.test(line)) {
        nativeViolations.push(`${rel}: ${line.trim().slice(0, 120)}`);
      }
    }
  }
  check(
    nativeViolations.length === 0,
    "T-L1-02b: Zero minute/hour lifetimes on Firebase-native verify/reset links",
    nativeViolations.join("; ")
  );

  console.log(`\nL1 Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
