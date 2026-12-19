#!/usr/bin/env node
/**
 * Post-build guard for Google Search Console HTML verification files (google*.html).
 * Fails loudly if any google*.html in publicDir is missing from distDir,
 * does not match Google's exact single-line format, or differs from source.
 */
const fs = require("fs");
const path = require("path");

const GOOGLE_VERIFICATION_FILENAME_RE = /^google[0-9a-f]{16}\.html$/i;

function isValidGoogleVerificationContent(filename, content) {
  if (typeof content !== "string") return false;
  const expected = `google-site-verification: ${filename}`;
  return content === expected || content === `${expected}\n` || content === `${expected}\r\n`;
}

function verifyGscFilesInDirs(publicDir, distDir) {
  if (!fs.existsSync(publicDir)) {
    return { verified: [] };
  }
  const entries = fs
    .readdirSync(publicDir)
    .filter((name) => /^google.*\.html$/i.test(name))
    .sort();

  const verified = [];
  for (const name of entries) {
    if (!GOOGLE_VERIFICATION_FILENAME_RE.test(name)) {
      throw new Error(
        `[GSC Guard] Unexpected Google verification filename format: ${name}`
      );
    }
    const srcPath = path.join(publicDir, name);
    const dstPath = path.join(distDir, name);
    const srcContent = fs.readFileSync(srcPath, "utf8");
    if (!isValidGoogleVerificationContent(name, srcContent)) {
      throw new Error(
        `[GSC Guard] Invalid verification file content in ${srcPath}. Expected exact single line: "google-site-verification: ${name}"`
      );
    }
    if (!fs.existsSync(dstPath)) {
      throw new Error(
        `[GSC Guard] Missing verification file in build output: ${dstPath}`
      );
    }
    const dstContent = fs.readFileSync(dstPath, "utf8");
    if (dstContent !== srcContent) {
      throw new Error(
        `[GSC Guard] Verification file mismatch between ${srcPath} and ${dstPath}`
      );
    }
    verified.push(name);
  }
  return { verified };
}

if (require.main === module) {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const appRes = verifyGscFilesInDirs(
    path.join(appRoot, "public"),
    path.join(appRoot, "dist")
  );
  const rootDist = path.join(repoRoot, "dist");
  if (fs.existsSync(rootDist)) {
    verifyGscFilesInDirs(path.join(appRoot, "public"), rootDist);
  }
  console.log(
    `[GSC Guard] Verified ${appRes.verified.length} Google verification file(s): ${appRes.verified.join(", ") || "none"}`
  );
}

module.exports = {
  GOOGLE_VERIFICATION_FILENAME_RE,
  isValidGoogleVerificationContent,
  verifyGscFilesInDirs,
};
