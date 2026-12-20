#!/usr/bin/env node
/**
 * Post-build guard for Google Search Console HTML verification files (google*.html).
 * Fails loudly if:
 *  - any google*.html in publicDir is missing from distDir,
 *  - does not match Google's exact single-line format,
 *  - differs between source and dist,
 *  - either /<file> or extensionless /<file-without-.html> is missing from _routes.json exclude,
 *  - shared edge-seo.ts bypass regex does not match both .html and extensionless paths, or
 *  - docs/SEARCH_CONSOLE_CHECKLIST.md omits the Cloudflare Pages 308 redirect explanation.
 */
const fs = require("fs");
const path = require("path");

const GOOGLE_VERIFICATION_FILENAME_RE = /^google[0-9a-f]{16}\.html$/i;

function isValidGoogleVerificationContent(filename, content) {
  if (typeof content !== "string") return false;
  const expected = `google-site-verification: ${filename}`;
  return content === expected || content === `${expected}\n` || content === `${expected}\r\n`;
}

function verifyGscFilesInDirs(publicDir, distDir, options = {}) {
  if (!fs.existsSync(publicDir)) {
    return { verified: [], checkedRoutes: false, checkedBypass: false, checkedDocs: false };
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

  let checkedRoutes = false;
  if (Array.isArray(options.routesJsonPaths) && options.routesJsonPaths.length > 0 && verified.length > 0) {
    for (const rPath of options.routesJsonPaths) {
      if (!fs.existsSync(rPath)) {
        throw new Error(`[GSC Guard] Missing _routes.json file: ${rPath}`);
      }
      const parsed = JSON.parse(fs.readFileSync(rPath, "utf8"));
      const exclude = Array.isArray(parsed?.exclude) ? parsed.exclude : [];
      for (const name of verified) {
        const htmlPath = `/${name}`;
        const extlessPath = `/${name.replace(/\.html$/i, "")}`;
        if (!exclude.includes(htmlPath)) {
          throw new Error(`[GSC Guard] ${rPath} must exclude ${htmlPath}`);
        }
        if (!exclude.includes(extlessPath)) {
          throw new Error(`[GSC Guard] ${rPath} must exclude extensionless ${extlessPath} (Cloudflare Pages 308 target)`);
        }
      }
    }
    checkedRoutes = true;
  }

  let checkedBypass = false;
  if (options.edgeSeoPath && verified.length > 0) {
    if (!fs.existsSync(options.edgeSeoPath)) {
      throw new Error(`[GSC Guard] Missing edge-seo module: ${options.edgeSeoPath}`);
    }
    const edgeSrc = fs.readFileSync(options.edgeSeoPath, "utf8");
    const m = edgeSrc.match(/GOOGLE_VERIFICATION_FILE_RE\s*=\s*(\/[^;]+\/[gimsuy]*)/);
    if (!m) {
      throw new Error(`[GSC Guard] GOOGLE_VERIFICATION_FILE_RE missing in ${options.edgeSeoPath}`);
    }
    const lit = m[1];
    const lastSlash = lit.lastIndexOf("/");
    const pattern = lit.slice(1, lastSlash);
    const flags = lit.slice(lastSlash + 1);
    const re = new RegExp(pattern, flags);
    for (const name of verified) {
      const htmlPath = `/${name}`;
      const extlessPath = `/${name.replace(/\.html$/i, "")}`;
      if (!re.test(htmlPath) || !re.test(extlessPath)) {
        throw new Error(
          `[GSC Guard] GOOGLE_VERIFICATION_FILE_RE must match both ${htmlPath} and ${extlessPath}`
        );
      }
    }
    checkedBypass = true;
  }

  let checkedDocs = false;
  if (options.checklistPath && verified.length > 0) {
    if (!fs.existsSync(options.checklistPath)) {
      throw new Error(`[GSC Guard] Missing checklist doc: ${options.checklistPath}`);
    }
    const docText = fs.readFileSync(options.checklistPath, "utf8");
    const explainsRedirect =
      /308/.test(docText) &&
      /extensionless/i.test(docText) &&
      verified.every((name) => docText.includes(`/${name.replace(/\.html$/i, "")}`));
    if (!explainsRedirect) {
      throw new Error(
        `[GSC Guard] ${options.checklistPath} must explain the Cloudflare Pages 308 .html -> extensionless redirect behavior`
      );
    }
    checkedDocs = true;
  }

  return { verified, checkedRoutes, checkedBypass, checkedDocs };
}

if (require.main === module) {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const routesJsonPaths = [
    path.join(appRoot, "public/_routes.json"),
    path.join(repoRoot, "public/_routes.json"),
    path.join(appRoot, "dist/_routes.json"),
    path.join(repoRoot, "dist/_routes.json"),
  ].filter((p) => fs.existsSync(p));
  const res = verifyGscFilesInDirs(
    path.join(appRoot, "public"),
    path.join(appRoot, "dist"),
    {
      routesJsonPaths,
      edgeSeoPath: path.join(appRoot, "src/lib/edge-seo.ts"),
      checklistPath: path.join(repoRoot, "docs/SEARCH_CONSOLE_CHECKLIST.md"),
    }
  );
  const rootDist = path.join(repoRoot, "dist");
  if (fs.existsSync(rootDist)) {
    verifyGscFilesInDirs(path.join(appRoot, "public"), rootDist);
  }
  console.log(
    `[GSC Guard] Verified ${res.verified.length} Google verification file(s) (routes=${res.checkedRoutes}, bypass=${res.checkedBypass}, docs=${res.checkedDocs}): ${res.verified.join(", ") || "none"}`
  );
}

module.exports = {
  GOOGLE_VERIFICATION_FILENAME_RE,
  isValidGoogleVerificationContent,
  verifyGscFilesInDirs,
};
