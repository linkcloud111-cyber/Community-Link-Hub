/**
 * Keeps Cloudflare Pages `_headers` files in sync with the single source of truth
 * in `artifacts/linkcloud/src/lib/security-headers.ts`.
 *
 * Usage:
 *   node scripts/sync-headers.cjs          # write/sync _headers files
 *   node scripts/sync-headers.cjs --check  # exit 1 if out of sync
 */
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");
const vm = require("vm");

const repoRoot = path.resolve(__dirname, "..");
const srcPath = path.join(repoRoot, "artifacts/linkcloud/src/lib/security-headers.ts");
const targets = [
  path.join(repoRoot, "artifacts/linkcloud/public/_headers"),
  path.join(repoRoot, "public/_headers"),
];

const res = esbuild.buildSync({
  entryPoints: [srcPath],
  bundle: true,
  platform: "node",
  format: "cjs",
  write: false,
});
const mod = { exports: {} };
vm.runInNewContext(res.outputFiles[0].text, { module: mod, exports: mod.exports });
const expected = mod.exports.renderCloudflareHeadersFile();

const checkOnly = process.argv.includes("--check");
let outOfSync = false;

for (const target of targets) {
  const existing = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
  if (existing !== expected) {
    if (checkOnly) {
      console.error(`[sync-headers] Out of sync: ${path.relative(repoRoot, target)}`);
      outOfSync = true;
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, expected, "utf8");
      console.log(`[sync-headers] Synced ${path.relative(repoRoot, target)}`);
    }
  } else {
    console.log(`[sync-headers] OK ${path.relative(repoRoot, target)}`);
  }
}

if (outOfSync) process.exit(1);
