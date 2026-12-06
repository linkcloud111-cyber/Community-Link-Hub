#!/usr/bin/env node
/**
 * Syncs canonical /artifacts/linkcloud/firestore.rules -> /firestore.rules
 * and verifies byte-for-byte parity between the two copies.
 * Supports `--check` mode (exit 1 on drift without modifying files).
 */
const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const appRulesPath = path.join(repoRoot, "artifacts/linkcloud/firestore.rules");
const rootRulesPath = path.join(repoRoot, "firestore.rules");
const appBlueprintPath = path.join(repoRoot, "artifacts/linkcloud/firebase-blueprint.json");
const rootBlueprintPath = path.join(repoRoot, "firebase-blueprint.json");

const checkOnly = process.argv.includes("--check");

const appRules = fs.readFileSync(appRulesPath, "utf8");
const rootRulesExists = fs.existsSync(rootRulesPath);
const rootRules = rootRulesExists ? fs.readFileSync(rootRulesPath, "utf8") : "";

if (!checkOnly) {
  if (rootRules !== appRules) {
    fs.writeFileSync(rootRulesPath, appRules, "utf8");
    console.log("Synced artifacts/linkcloud/firestore.rules -> firestore.rules");
  }
  if (fs.existsSync(appBlueprintPath)) {
    const appBp = fs.readFileSync(appBlueprintPath, "utf8");
    const rootBp = fs.existsSync(rootBlueprintPath) ? fs.readFileSync(rootBlueprintPath, "utf8") : "";
    if (rootBp !== appBp) {
      fs.writeFileSync(rootBlueprintPath, appBp, "utf8");
      console.log("Synced artifacts/linkcloud/firebase-blueprint.json -> firebase-blueprint.json");
    }
  }
}

const verifiedRootRules = fs.readFileSync(rootRulesPath, "utf8");
if (verifiedRootRules !== appRules) {
  console.error("ERROR: firestore.rules parity mismatch between root and artifacts/linkcloud/");
  process.exit(1);
}

if (fs.existsSync(appBlueprintPath) && fs.existsSync(rootBlueprintPath)) {
  const verifiedAppBp = fs.readFileSync(appBlueprintPath, "utf8");
  const verifiedRootBp = fs.readFileSync(rootBlueprintPath, "utf8");
  if (verifiedRootBp !== verifiedAppBp) {
    console.error("ERROR: firebase-blueprint.json parity mismatch between root and artifacts/linkcloud/");
    process.exit(1);
  }
}

console.log(
  `Rules parity OK (${Buffer.byteLength(verifiedRootRules, "utf8")} bytes identical across root and artifacts/linkcloud).`
);
