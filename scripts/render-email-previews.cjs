#!/usr/bin/env node
/**
 * Renders HTML and plain-text email previews from the real TypeScript email design system
 * into docs/email-preview/ using deterministic sample data (zero network calls).
 */
const fs = require("fs");
const path = require("path");
const { createRequire } = require("module");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");
const outDir = path.join(repoRoot, "docs/email-preview");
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

const design = loadTs("src/lib/email-design.ts");
const templates = loadTs("src/lib/email-templates.ts");

fs.mkdirSync(outDir, { recursive: true });
const fixedTs = Date.UTC(2026, 10, 20, 10, 30, 0);
let count = 0;

function writePair(name, html, text) {
  fs.writeFileSync(path.join(outDir, `${name}.html`), html, "utf8");
  fs.writeFileSync(path.join(outDir, `${name}.txt`), text, "utf8");
  count++;
}

for (const def of design.DEFAULT_EMAIL_TEMPLATE_DEFS) {
  const res = design.renderManagedEmailTemplate({
    key: def.key,
    user: design.SAMPLE_EMAIL_USER,
    extra: design.SAMPLE_EMAIL_CONTEXT,
    tsMs: fixedTs,
  });
  if (!res.ok) throw new Error(`Failed rendering managed template ${def.key}: ${res.error}`);
  writePair(`managed-${def.key}`, res.html, res.text);
}

const ec = templates.buildEmailChangeVerificationEmail({
  verificationLink: "https://community-link-hub.pages.dev/acctmgmt?mode=verifyAndChangeEmail&reqId=sample&uid=sample&token=sample",
  newEmail: "sample.new@gmail.com",
  expiresInMinutes: 5,
  appUrl: "https://community-link-hub.pages.dev",
});
writePair("system-email-change-verify", ec.html, ec.text);

const adminTest = templates.buildAdminTestEmail({
  provider: "resend",
  actorEmail: "webmaster@gmail.com",
  appUrl: "https://community-link-hub.pages.dev",
});
writePair("system-admin-test", adminTest.html, adminTest.text);

const tsAlert = templates.buildTurnstileUnavailableAlertEmail({
  reason: "Sample preview alert: Turnstile siteverify unreachable",
  appUrl: "https://community-link-hub.pages.dev",
});
writePair("system-turnstile-alert", tsAlert.html, tsAlert.text);

console.log(`Generated ${count} email preview HTML/TXT pairs in ${path.relative(repoRoot, outDir)}/.`);
