#!/usr/bin/env node
/**
 * One-time Webmaster Configuration & Custom Claims Verification/Migration Script
 *
 * SAFE BY DEFAULT (DRY-RUN):
 *   Does NOT touch live Firebase Auth or Firestore unless invoked explicitly with
 *   `--apply` AND valid Firebase Admin credentials (`FIREBASE_SERVICE_ACCOUNT_KEY`).
 *
 * What `--apply` does:
 *   1. Reads `WEBMASTER_UID` (and optional `BOOTSTRAP_ACCOUNT_UID`) from process.env.
 *   2. Ensures `/webmaster/{uid}` exists with `{ role: 'webmaster', active: true }`.
 *   3. Sets Firebase Auth custom claims `{ role: 'webmaster', accountUid }` on the target user.
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");

function runDryCheck() {
  const configPath = path.join(appRoot, "src/lib/webmaster-config.ts");
  assert(fs.existsSync(configPath), "webmaster-config.ts must exist");
  const configSrc = fs.readFileSync(configPath, "utf8");
  assert(
    configSrc.includes("resolveServerWebmasterUid") &&
      configSrc.includes("isClientConfiguredWebmasterUid") &&
      configSrc.includes("SYSTEM_WEBMASTER_ACTOR"),
    "webmaster-config.ts must expose expected centralization helpers"
  );

  const clientDirs = [
    path.join(appRoot, "src/contexts"),
    path.join(appRoot, "src/pages"),
    path.join(appRoot, "src/components"),
    path.join(appRoot, "src/lib"),
  ];
  const badLiterals = ["webmaster@localhost.invalid"];
  for (const dir of clientDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir, { withFileTypes: true })) {
      if (file.isDirectory()) continue;
      if (file.name === "webmaster-config.ts") continue;
      const content = fs.readFileSync(path.join(dir, file.name), "utf8");
      for (const bad of badLiterals) {
        assert(!content.includes(bad), `Forbidden dummy actor '${bad}' found in ${file.name}`);
      }
      if (!file.name.endsWith(".ts") && !file.name.endsWith(".tsx")) continue;
      assert(
        !content.includes("OXGYTyWBcdYNcHkWyXPbOvVlV2h1") && !content.includes("linkcloud334520"),
        `Hardcoded personal webmaster ID found in client file src/.../${file.name}`
      );
    }
  }

  console.log("[migrate-webmaster-config] Dry-run verification PASSED.");
  console.log(
    "To apply custom claims & /webmaster/{uid} in production, set FIREBASE_SERVICE_ACCOUNT_KEY + WEBMASTER_UID and run with --apply."
  );
}

async function applyLiveMigration() {
  const uid = (process.env.WEBMASTER_UID || "").trim();
  const accountUid = (process.env.BOOTSTRAP_ACCOUNT_UID || "").trim() || "linkcloud334520";
  if (!uid) {
    console.error("ERROR: WEBMASTER_UID env var is required with --apply.");
    process.exit(1);
  }
  const { getFirebaseAdminApp } = require(path.join(appRoot, "src/server/admin-api"));
  const { getAuth } = require("firebase-admin/auth");
  const { getFirestore } = require("firebase-admin/firestore");

  const app = getFirebaseAdminApp();
  if (!app) {
    console.error("ERROR: Firebase Admin SDK could not initialize. Set FIREBASE_SERVICE_ACCOUNT_KEY.");
    process.exit(1);
  }

  const auth = getAuth(app);
  const db = getFirestore(app);
  await db.collection("webmaster").doc(uid).set(
    {
      uid,
      role: "webmaster",
      active: true,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
  await auth.setCustomUserClaims(uid, { role: "webmaster", accountUid });
  console.log(`[migrate-webmaster-config] Updated /webmaster/${uid} and set custom claims (role=webmaster).`);
}

if (process.argv.includes("--apply")) {
  applyLiveMigration().catch((err) => {
    console.error("[migrate-webmaster-config] Failed:", err);
    process.exit(1);
  });
} else {
  runDryCheck();
}
