/**
 * LinkCloud — G6 Data Safety, Rules Parity & Audit-Log Coverage Suite
 * Verifies firestore.rules byte parity, rule coverage for every documented collection,
 * audit_logs coverage on existing-document mutation endpoints, and docs/DATA_CHANGES.md
 * completeness (dry-run, apply, rollback).
 */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

console.log("=== LINKCLOUD G6 DATA SAFETY & AUDIT LOG SUITE ===");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");

let passed = 0;
let failed = 0;
function check(cond, msg, detail) {
  if (cond) {
    console.log(`[PASS] ${msg}`);
    passed++;
  } else {
    console.error(`[FAIL] ${msg}${detail ? ` -> ${detail}` : ""}`);
    failed++;
  }
}

// 1. sync-rules.cjs --check parity
let rulesSyncOk = false;
let rulesSyncErr = "";
try {
  execFileSync(process.execPath, [path.join(repoRoot, "scripts/sync-rules.cjs"), "--check"], {
    cwd: repoRoot,
    stdio: "pipe",
  });
  rulesSyncOk = true;
} catch (err) {
  rulesSyncErr = err.stderr?.toString() || err.message;
}
check(rulesSyncOk, "firestore.rules root and artifacts/linkcloud copies are byte-identical", rulesSyncErr);

// 2. Every required collection has an explicit match block in firestore.rules
const rules = fs.readFileSync(path.join(repoRoot, "firestore.rules"), "utf8");
const REQUIRED_COLLECTIONS = [
  "users",
  "groups",
  "groupOwnership",
  "favorites",
  "notifications",
  "reports",
  "complaints",
  "contacts",
  "categories",
  "platforms",
  "contentTypes",
  "languages",
  "states",
  "districts",
  "cities",
  "cityRequests",
  "deletionRequests",
  "emailChangeRequests",
  "accountUidRegistry",
  "usernameRegistry",
  "emailIndex",
  "mobileIndex",
  "deletedAccounts",
  "pendingRegistrations",
  "audit_logs",
  "auth_event_logs",
  "mail_logs",
  "emailQuota",
  "emailIdempotency",
  "emailTemplates",
  "authThrottle",
  "mediaState",
  "submissionRateLimits",
  "settings",
  "announcements",
  "faqs",
  "help_articles",
  "search_logs",
  "visitor_stats",
  "webmaster",
];
const missingRuleCols = REQUIRED_COLLECTIONS.filter(
  (col) => !new RegExp(`match\\s+/${col}/`).test(rules)
);
check(
  missingRuleCols.length === 0,
  `All ${REQUIRED_COLLECTIONS.length} collections have explicit match blocks in firestore.rules`,
  missingRuleCols.join(", ")
);
check(!rules.includes("match /cms_pages"), "Retired cms_pages match block remains absent from firestore.rules");

// 3. Existing-document mutation CF endpoints write audit_logs (directly or via delegated core helper)
const AUDIT_REQUIRED_ENDPOINTS = [
  { file: "functions/api/admin/settings.ts", pattern: /audit_logs/ },
  { file: "functions/api/admin/settings/reset.ts", pattern: /audit_logs/ },
  { file: "functions/api/admin/announcements.ts", pattern: /audit_logs/ },
  { file: "functions/api/admin/_cms-cf.ts", pattern: /audit_logs/ },
  { file: "functions/api/admin/users/update.ts", pattern: /audit_logs/ },
  { file: "functions/api/admin/users/status.ts", pattern: /audit_logs/ },
  { file: "functions/api/admin/users/delete.ts", pattern: /audit_logs/ },
  { file: "functions/api/admin/users/reject-deletion.ts", pattern: /audit_logs/ },
  { file: "functions/api/admin/users/unlock-throttle.ts", pattern: /audit_logs/ },
  { file: "functions/api/admin/cleanup-unverified.ts", pattern: /audit_logs/ },
  { file: "functions/api/admin/email-templates.ts", pattern: /saveManagedEmailTemplate|resetManagedEmailTemplate/ },
  { file: "functions/api/profile/sync-display-name.ts", pattern: /audit_logs/ },
  { file: "functions/api/profile/sync-phone.ts", pattern: /audit_logs/ },
  { file: "functions/api/email-change/verify.ts", pattern: /audit_logs/ },
  { file: "functions/api/auth/delete-account.ts", pattern: /audit_logs/ },
  { file: "functions/api/auth/password-reset-confirmed.ts", pattern: /audit_logs/ },
  { file: "functions/api/media/delete.ts", pattern: /deleteMediaAssetAuthorized/ },
];
const missingAudit = AUDIT_REQUIRED_ENDPOINTS.filter(({ file, pattern }) => {
  const s = fs.readFileSync(path.join(appRoot, file), "utf8");
  return !pattern.test(s);
}).map((x) => x.file);
check(
  missingAudit.length === 0,
  `All ${AUDIT_REQUIRED_ENDPOINTS.length} existing-doc mutation CF endpoints emit audit_logs (directly or via audited core helper)`,
  missingAudit.join(", ")
);

// Verify the two delegated core helpers truly emit audit_logs
const mailCoreSrc = fs.readFileSync(path.join(appRoot, "src/lib/mail-core.ts"), "utf8");
const mediaCoreSrc = fs.readFileSync(path.join(appRoot, "src/server/media-core.ts"), "utf8");
check(
  mailCoreSrc.includes('"audit_logs"') || mailCoreSrc.includes("'audit_logs'"),
  "mail-core.ts template save/reset helpers write audit_logs"
);
check(
  mediaCoreSrc.includes('"audit_logs"') || mediaCoreSrc.includes("'audit_logs'"),
  "media-core.ts deleteMediaAssetAuthorized writes audit_logs"
);

// 4. Verify docs/DATA_CHANGES.md exists and documents dry-run, apply, rollback, and all key collections
const dataDocPath = path.join(repoRoot, "docs/DATA_CHANGES.md");
check(fs.existsSync(dataDocPath), "docs/DATA_CHANGES.md exists");
if (fs.existsSync(dataDocPath)) {
  const doc = fs.readFileSync(dataDocPath, "utf8");
  const requiredTerms = [
    "usernameRegistry",
    "authThrottle",
    "emailQuota",
    "emailIdempotency",
    "emailTemplates",
    "mediaState",
    "cityRequests",
    "emailChangeRequests",
    "auth_event_logs",
    "emailProvider",
    "emailQuotaSettings",
    "dry-run",
    "apply",
    "rollback",
    "audit_logs",
    "sync-display-name",
    "EMAIL_CHANGE_VERIFIED",
  ];
  const missingTerms = requiredTerms.filter((t) => !doc.toLowerCase().includes(t.toLowerCase()));
  check(
    missingTerms.length === 0,
    `docs/DATA_CHANGES.md covers all ${requiredTerms.length} required collections, fields, and safety terms`,
    missingTerms.join(", ")
  );
}

// 5. Verify username backfill supports dry-run before apply
const backfillPath = path.join(appRoot, "functions/api/admin/users/backfill-usernames.ts");
const usernameCorePath = path.join(appRoot, "src/server/username-core.ts");
const hasDryRun =
  (fs.existsSync(backfillPath) && /dryRun/i.test(fs.readFileSync(backfillPath, "utf8"))) ||
  (fs.existsSync(usernameCorePath) && /dryRun/i.test(fs.readFileSync(usernameCorePath, "utf8")));
check(hasDryRun, "Username backfill explicitly supports dryRun mode before apply");

// 6. Verify cleanup-unverified endpoint reads CRON_SECRET without requiring CLEANUP_CRON_SECRET
const cleanupSrc = fs.readFileSync(path.join(appRoot, "functions/api/admin/cleanup-unverified.ts"), "utf8");
check(
  cleanupSrc.includes("env.CRON_SECRET") && cleanupSrc.includes("audit_logs"),
  "cleanup-unverified.ts accepts existing CRON_SECRET and writes audit_logs"
);

console.log(`\nG6 SUMMARY: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
