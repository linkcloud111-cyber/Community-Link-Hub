#!/usr/bin/env node
/**
 * Phase F8: Offline Firestore Security Rules & Isolation Verification Suite
 * Verifies SEC-01, SEC-02, SEC-03, F2-F6 new collection boundaries, and root/app rule parity.
 * Strictly offline (zero live Firebase calls).
 */
const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");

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

function extractMatchBlock(rules, header) {
  const idx = rules.indexOf(header);
  if (idx === -1) return "";
  const openIdx = rules.indexOf("{", idx + header.length);
  if (openIdx === -1) return "";
  let depth = 0;
  for (let i = openIdx; i < rules.length; i++) {
    if (rules[i] === "{") depth++;
    else if (rules[i] === "}") {
      depth--;
      if (depth === 0) return rules.slice(idx, i + 1);
    }
  }
  return "";
}

console.log("=== F8 FIRESTORE RULES & ISOLATION VERIFICATION ===");

const appRules = fs.readFileSync(path.join(appRoot, "firestore.rules"), "utf8");
const rootRules = fs.readFileSync(path.join(repoRoot, "firestore.rules"), "utf8");

// 1. Byte-for-byte parity & basic brace/syntax integrity
check(
  appRules === rootRules && appRules.length > 1000,
  "Root and artifacts/linkcloud firestore.rules are byte-identical"
);

let braceBalance = 0;
let minBalance = 0;
for (const ch of appRules) {
  if (ch === "{") braceBalance++;
  if (ch === "}") braceBalance--;
  if (braceBalance < minBalance) minBalance = braceBalance;
}
check(
  appRules.startsWith("rules_version = '2';") && braceBalance === 0 && minBalance === 0,
  "firestore.rules uses rules_version = '2' and has balanced braces",
  `balance=${braceBalance}, min=${minBalance}`
);

// 2. Default-deny catch-all
const defaultDeny = extractMatchBlock(appRules, "match /{document=**}");
check(
  defaultDeny.includes("allow read, write: if false;"),
  "Global default-deny catch-all match /{document=**} is intact"
);

// 3. SEC-01: emailChangeRequests owner-only read & zero client writes
const ecrBlock = extractMatchBlock(appRules, "match /emailChangeRequests/{requestId}");
check(
  ecrBlock.length > 0 &&
    !/allow get:\s*if isValidId\(requestId\);/.test(ecrBlock) &&
    ecrBlock.includes("resource.data.userId == request.auth.uid") &&
    ecrBlock.includes("isWebmaster()") &&
    ecrBlock.includes("allow create, update, delete: if false;"),
  "SEC-01: emailChangeRequests restricts get/list to owner or Webmaster and denies all client writes"
);

// 4. SEC-01: auth_event_logs requires signed-in matching uid (or Webmaster) & forbids secrets
const aelBlock = extractMatchBlock(appRules, "match /auth_event_logs/{logId}");
check(
  aelBlock.includes("allow read: if isWebmaster();") &&
    aelBlock.includes("isSignedIn() && incoming().get('uid', '') == request.auth.uid") &&
    aelBlock.includes("!('password' in incoming())") &&
    aelBlock.includes("!('token' in incoming())") &&
    aelBlock.includes("!('oobCode' in incoming())") &&
    aelBlock.includes("allow update, delete: if false;"),
  "SEC-01: auth_event_logs requires authenticated uid match on create, rejects credential keys, immutable"
);

// 5. Client auth-logger skips direct addDoc when signed out
const authLoggerSrc = fs.readFileSync(path.join(appRoot, "src/lib/auth-logger.ts"), "utf8");
check(
  authLoggerSrc.includes("const currentUid = auth?.currentUser?.uid || null;") &&
    authLoggerSrc.includes("if (!currentUid)") &&
    authLoggerSrc.includes("uid: currentUid,"),
  "SEC-01: auth-logger.ts skips direct Firestore writes when unauthenticated and binds uid to currentUser"
);

// 6. Client auth.ts no longer issues direct writes to emailChangeRequests
const authSrc = fs.readFileSync(path.join(appRoot, "src/lib/auth.ts"), "utf8");
check(
  !/setDoc\(\s*doc\(\s*db\s*,\s*["']emailChangeRequests["']/.test(authSrc),
  "SEC-01: auth.ts contains zero direct setDoc(doc(db, 'emailChangeRequests', ...)) calls"
);

// 7. SEC-02: groups allow get hidden check, group-validation default, & explicit cms_pages deny
const groupsBlock = extractMatchBlock(appRules, "match /groups/{groupId}");
const groupValSrc = fs.readFileSync(path.join(appRoot, "src/lib/group-validation.ts"), "utf8");
const fsClientSrc = fs.readFileSync(path.join(appRoot, "src/lib/firestore.ts"), "utf8");
check(
  groupsBlock.includes("existing().get('hidden', false) != true") &&
    groupValSrc.includes("hidden: false") &&
    fsClientSrc.includes("docs.filter((g) => g.hidden !== true)"),
  "SEC-02: groups allow get enforces hidden != true, new groups write hidden: false, and client feeds filter hidden"
);
check(
  !appRules.includes("match /cms_pages") && defaultDeny.includes("allow read, write: if false;"),
  "SEC-02: cms_pages stays omitted so global default-deny catch-all blocks all direct client access"
);

// 8. F2-F6 new server-only collections
for (const col of ["emailQuota", "emailIdempotency", "authThrottle", "mediaState"]) {
  const block = extractMatchBlock(appRules, `match /${col}/{docId}`);
  check(
    block.includes("allow read, write: if false;"),
    `Server-only collection /${col} explicitly denies all client reads and writes`
  );
}

// 9. F3 emailTemplates Webmaster-only
const tplBlock = extractMatchBlock(appRules, "match /emailTemplates/{templateId}");
check(
  tplBlock.includes("allow read, write: if isWebmaster();"),
  "F3: /emailTemplates is restricted strictly to Webmaster read/write"
);

// 10. F6 cityRequests server-created, Webmaster-reviewed
const cityReqBlock = extractMatchBlock(appRules, "match /cityRequests/{requestId}");
check(
  cityReqBlock.includes("allow read, update, delete: if isWebmaster();") &&
    cityReqBlock.includes("allow create: if false;"),
  "F6: /cityRequests denies direct client create and restricts read/update/delete to Webmaster"
);

// 11. Core existing collections preserved (no accidental weakening)
check(
  extractMatchBlock(appRules, "match /users/{userId}").includes("allow list: if isWebmaster();") &&
    extractMatchBlock(appRules, "match /mail_logs/{logId}").includes("allow write: if false;") &&
    extractMatchBlock(appRules, "match /audit_logs/{logId}").includes("allow update, delete: if false;") &&
    extractMatchBlock(appRules, "match /webmaster/{webmasterId}").includes("allow write: if false;") &&
    extractMatchBlock(appRules, "match /emailIndex/{email}").includes("allow read: if isWebmaster();") &&
    extractMatchBlock(appRules, "match /mobileIndex/{phone}").includes("allow read: if isWebmaster();"),
  "Core identity, audit, mail_logs, and index isolation rules remain intact"
);

// 12. SEC-03: No raw email or verification link/token logging in verify.ts & dev-email-change.ts
const verifySrc = fs.readFileSync(path.join(appRoot, "functions/api/email-change/verify.ts"), "utf8");
const devEcSrc = fs.readFileSync(path.join(appRoot, "src/server/dev-email-change.ts"), "utf8");
const consoleLines = [...verifySrc.split("\n"), ...devEcSrc.split("\n")].filter((l) =>
  /console\.(log|warn|error|info|debug)\s*\(/.test(l)
);
const leakyLines = consoleLines.filter(
  (l) =>
    /verificationLink|verifyUrl|rawToken|token=/.test(l) ||
    (/\$\{newEmail\}/.test(l) && !l.includes("maskEmailAddress"))
);
check(
  leakyLines.length === 0 &&
    verifySrc.includes("maskEmailAddress(newEmail)") &&
    devEcSrc.includes("maskEmailAddress(newEmail)"),
  "SEC-03: verify.ts and dev-email-change.ts mask emails in logs and never log verification links/tokens",
  leakyLines.join(" | ")
);

// 13. Zero legacy domain or hardcoded UID strings inside firestore.rules
check(
  !appRules.includes("linkcloud.in") && !/request\.auth\.uid\s*==\s*['"][A-Za-z0-9]{20,}['"]/.test(appRules),
  "firestore.rules contains no hardcoded fallback UIDs or legacy linkcloud.in references"
);

console.log(`\nF8 Rules & Isolation Summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
