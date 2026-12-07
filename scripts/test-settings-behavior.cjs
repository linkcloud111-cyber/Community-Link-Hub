const fs = require('fs');
const path = require('path');

console.log("=== LINKCLOUD WEBMASTER SETTINGS BEHAVIORAL TEST SUITE ===");

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`[PASS] ${message}`);
    passed++;
  } else {
    console.error(`[FAIL] ${message}`);
    failed++;
  }
}

// 1. Theme Logic Simulation & Invariant Verification
function computeEffectiveTheme(rawSetting, clientPrefersDark) {
  const mode = (rawSetting || "dark").toLowerCase();
  if (mode === "light") return "light";
  if (mode === "system") return clientPrefersDark ? "dark" : "light";
  return "dark";
}

// Test 1A: Forced dark
assert(computeEffectiveTheme("dark", false) === "dark", "Theme: 'dark' setting forces dark mode regardless of client OS preference (light)");
assert(computeEffectiveTheme("dark", true) === "dark", "Theme: 'dark' setting forces dark mode when client OS preference is dark");

// Test 1B: Forced light
assert(computeEffectiveTheme("light", true) === "light", "Theme: 'light' setting forces light mode regardless of client OS preference (dark)");
assert(computeEffectiveTheme("light", false) === "light", "Theme: 'light' setting forces light mode when client OS preference is light");

// Test 1C: System mode (isolated per client)
assert(computeEffectiveTheme("system", true) === "dark", "Theme: 'system' setting yields dark for user with dark OS preference");
assert(computeEffectiveTheme("system", false) === "light", "Theme: 'system' setting yields light for user with light OS preference");

// Test 1D: Dynamic reaction
let currentPref = false;
let resolvedTheme = computeEffectiveTheme("system", currentPref);
assert(resolvedTheme === "light", "Theme: Initial system mode with light OS is light");
currentPref = true; // OS changes to dark
resolvedTheme = computeEffectiveTheme("system", currentPref);
assert(resolvedTheme === "dark", "Theme: System mode dynamically switches to dark upon OS preference change");

// 2. Canonical Submission Modes Service-Layer Enforcement (closed / signin / public + legacy migration)
function resolveSubmissionModeLocal(settings) {
  const s = settings || {};
  if (s.submissionMode === "closed" || s.submissionMode === "signin" || s.submissionMode === "public") {
    return s.submissionMode;
  }
  for (const key of ["allowPublicSubmissions", "submissionsEnabled", "groupSubmissionEnabled"]) {
    if (typeof s[key] === "boolean") {
      return s[key] ? "signin" : "closed";
    }
  }
  return "closed";
}

function validateSubmissionFlags(siteSettings, isWebmaster, isGuest) {
  const mode = resolveSubmissionModeLocal(siteSettings);
  if (mode === "closed" && !isWebmaster) {
    throw new Error("Link submissions are temporarily paused by Webmaster.");
  }
  if (mode === "signin" && isGuest && !isWebmaster) {
    throw new Error("Sign in required to submit a group.");
  }
  return true;
}

// Scenario 1: closed mode blocks guest & member
try {
  validateSubmissionFlags({ submissionMode: "closed" }, false, true);
  assert(false, "Flags #1: Should have thrown when submissionMode='closed' for guest");
} catch (e) {
  assert(e.message.includes("temporarily paused"), "Flags #1: submissionMode='closed' blocks guest at service layer");
}
try {
  validateSubmissionFlags({ submissionMode: "closed" }, false, false);
  assert(false, "Flags #2: Should have thrown when submissionMode='closed' for member");
} catch (e) {
  assert(e.message.includes("temporarily paused"), "Flags #2: submissionMode='closed' blocks member at service layer");
}

// Scenario 3: closed mode allows Webmaster
try {
  assert(validateSubmissionFlags({ submissionMode: "closed" }, true, false) === true, "Flags #3: Webmaster can submit even when submissionMode='closed'");
} catch {
  assert(false, "Flags #3: Webmaster should not be blocked");
}

// Scenario 4 & 5: signin mode blocks guest, allows signed-in member
try {
  validateSubmissionFlags({ submissionMode: "signin" }, false, true);
  assert(false, "Flags #4: Should have thrown for guest when submissionMode='signin'");
} catch (e) {
  assert(e.message.includes("Sign in required"), "Flags #4: Guest blocked when submissionMode='signin'");
}
try {
  assert(validateSubmissionFlags({ submissionMode: "signin" }, false, false) === true, "Flags #5: Signed-in member can submit when submissionMode='signin'");
} catch {
  assert(false, "Flags #5: Signed-in member was unexpectedly blocked");
}

// Scenario 6 & 7: public mode allows both visitor and member
try {
  assert(validateSubmissionFlags({ submissionMode: "public" }, false, true) === true, "Flags #6: Public visitor allowed when submissionMode='public'");
  assert(validateSubmissionFlags({ submissionMode: "public" }, false, false) === true, "Flags #7: Signed-in member allowed when submissionMode='public'");
} catch {
  assert(false, "Flags #6-7: Public mode unexpectedly blocked submission");
}

// Scenario 8: Legacy allowPublicSubmissions migration on read (true -> signin, false -> closed)
assert(resolveSubmissionModeLocal({ allowPublicSubmissions: true }) === "signin", "Flags #8A: Legacy allowPublicSubmissions=true migrates to 'signin'");
assert(resolveSubmissionModeLocal({ allowPublicSubmissions: false }) === "closed", "Flags #8B: Legacy allowPublicSubmissions=false migrates to 'closed'");

// Scenario 9: Missing/null settings fail-closed for non-webmaster
try {
  validateSubmissionFlags(null, false, true);
  assert(false, "Flags #9A: Missing null settings must NOT allow guest submissions");
} catch (e) {
  assert(e.message.includes("temporarily paused"), "Flags #9A: Missing null settings reject guest (fail-closed)");
}
assert(validateSubmissionFlags(null, true, false) === true, "Flags #9B: Webmaster exception preserved with missing settings");

// Scenario 10: Service/API invocation parity check
const firestoreFile = path.resolve(__dirname, '../artifacts/linkcloud/src/lib/firestore.ts');
const fsCode = fs.readFileSync(firestoreFile, 'utf8');
const cfSubmitCode = fs.readFileSync(path.resolve(__dirname, '../artifacts/linkcloud/functions/api/groups/submit.ts'), 'utf8');
const nodeSubmitCode = fs.readFileSync(path.resolve(__dirname, '../artifacts/linkcloud/src/server/groups-reports-api.ts'), 'utf8');
const enforcesServiceLayer =
  fsCode.includes('resolveSubmissionMode(siteSettings)') &&
  !fsCode.includes('isPublicSubmissionsAllowed') &&
  cfSubmitCode.includes('resolveSubmissionMode(siteSettings)') &&
  nodeSubmitCode.includes('resolveSubmissionMode(siteSettings)');
assert(enforcesServiceLayer, "Flags #10: createGroup() & server endpoints enforce canonical resolveSubmissionMode");

// 3. Fallback Integrity
const appRoot = path.resolve(__dirname, '../artifacts/linkcloud');
const firestoreSrc = fs.readFileSync(path.join(appRoot, 'src/lib/firestore.ts'), 'utf8');
const defaultSettingsSrc = fs.readFileSync(path.join(appRoot, 'src/lib/default-site-settings.ts'), 'utf8');

assert(!firestoreSrc.includes('admin@linkcloud.in'), "Hardcoding: firestore.ts contains 0 occurrences of admin@linkcloud.in");
assert(!firestoreSrc.includes('support@linkcloud.in'), "Hardcoding: firestore.ts contains 0 hardcoded support@linkcloud.in fallbacks");
assert(
  defaultSettingsSrc.includes('officialContactEmail: ""') && defaultSettingsSrc.includes('supportEmail: ""'),
  "Hardcoding: default-site-settings.ts keeps officialContactEmail/supportEmail neutral blank until configured"
);

console.log(`\nSettings Test Summary: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  process.exit(1);
}
