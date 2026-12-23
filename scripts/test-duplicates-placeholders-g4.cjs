/**
 * LinkCloud — G4 Duplicates, Raw Hex, Retired Keys & Placeholder Sweep
 * Verifies there are no unintended raw hex colors outside token/email files,
 * no placeholder strings, no unverified legacy host links, no dead duplicate
 * helpers, and no Firebase Storage imports.
 */
const fs = require("fs");
const path = require("path");

console.log("=== LINKCLOUD G4 DUPLICATES & PLACEHOLDER SWEEP ===");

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

function walk(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "dist" || e.name.startsWith(".tmp")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, exts, out);
    else if (exts.some((ext) => e.name.endsWith(ext))) out.push(p);
  }
  return out;
}

const srcFiles = walk(path.join(appRoot, "src"), [".ts", ".tsx", ".css"]);
const fnFiles = walk(path.join(appRoot, "functions"), [".ts"]);
const allCodeFiles = [...srcFiles, ...fnFiles];

// 1. Raw hex colors in src/pages and src/components (excluding documented token/email/SVG-data-URI files)
const HEX_ALLOWLIST_FILES = new Set([
  // Inline-styled email preview studio renders the single source of truth from email-design.ts
  "artifacts/linkcloud/src/components/admin/EmailTemplatesStudio.tsx",
  // Self-contained SVG data-URI preset avatars (cannot read CSS custom properties inside data:image/svg+xml)
  "artifacts/linkcloud/src/components/dashboard/EditProfileModal.tsx",
]);

const uiFiles = [
  ...walk(path.join(appRoot, "src/pages"), [".ts", ".tsx"]),
  ...walk(path.join(appRoot, "src/components"), [".ts", ".tsx"]),
];
const rawHexHits = [];
for (const abs of uiFiles) {
  const rel = path.relative(repoRoot, abs).replace(/\\/g, "/");
  if (HEX_ALLOWLIST_FILES.has(rel)) continue;
  const lines = fs.readFileSync(abs, "utf8").split("\n");
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
    const matches = line.match(/#[0-9a-fA-F]{3,8}\b/g);
    if (!matches) return;
    for (const m of matches) {
      if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(m)) continue;
      rawHexHits.push(`${rel}:${idx + 1} (${m})`);
    }
  });
}
check(
  rawHexHits.length === 0,
  `Zero unintended raw hex colors in src/pages and src/components (${uiFiles.length} files scanned)`,
  rawHexHits.slice(0, 15).join("; ")
);

// 2. Zero raw hex inside src/index.css outside @media print (must use HSL CSS custom properties for screen UI)
// W6: @media print intentionally uses crisp printer-safe hex colors (#ffffff / #111827 / #d1d5db / #4b5563).
const indexCss = fs.readFileSync(path.join(appRoot, "src/index.css"), "utf8");
const indexCssScreen = indexCss.replace(/@media\s+print\s*\{[\s\S]*$/m, "");
const cssHexHits = (indexCssScreen.match(/#[0-9a-fA-F]{3,8}\b/g) || []).filter((m) =>
  /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(m)
);
check(cssHexHits.length === 0, "Zero raw hex literals in src/index.css (outside intentional @media print)", cssHexHits.join(", "));

// 3. Placeholders / TODO / FIXME / legacy domain / hardcoded Firebase API keys
const PLACEHOLDER_ALLOWLIST = [
  // Blocked weak-password dictionary entry in auth-policy.ts
  { file: "artifacts/linkcloud/src/lib/auth-policy.ts", pattern: /"test@123"/ },
  // Legacy DMCA placeholder detector used to strip/flag unedited legacy template copy
  { file: "artifacts/linkcloud/src/lib/cms-schema.ts", pattern: /to file a copyright takedown request/i },
  // Placeholder validator helper & JSDoc documenting rejected inputs
  { file: "artifacts/linkcloud/src/lib/contact-utils.ts", pattern: /example\.com/ },
  // Env-value sanitizer rejecting "Dummy" placeholders
  { file: "artifacts/linkcloud/src/lib/firebase.ts", pattern: /trimmed\.includes\("Dummy"\)/ },
  // Canonical host guard ignoring unverified legacy linkcloud.in unless actively served there
  { file: "artifacts/linkcloud/src/lib/settings-validation.ts", pattern: /UNVERIFIED_LEGACY_HOSTS|linkcloud\.in/ },
  { file: "artifacts/linkcloud/src/lib/seo-head-core.ts", pattern: /linkcloud\.in/ },
  // Comment explaining safe audit actor email without dummy local domains
  { file: "artifacts/linkcloud/src/lib/webmaster-config.ts", pattern: /dummy local domains/ },
  // Explicit DNS warning banner in Webmaster SEO settings reminding owner linkcloud.in DNS is inactive
  { file: "artifacts/linkcloud/src/pages/admin-settings.tsx", pattern: /linkcloud\.in DNS is inactive/ },
  // Input placeholder hints for email/URL formats where explicitly allowed
  { file: "artifacts/linkcloud/src/lib/email-design.ts", pattern: /example/ },
  // W6: Explicit warning/guard messages blocking inactive legacy linkcloud.in or placeholder emails from being confirmed
  { file: "artifacts/linkcloud/src/components/cms/CmsPageEditorModal.tsx", pattern: /linkcloud\.in/ },
  { file: "artifacts/linkcloud/src/components/cms/LegalOwnerFactsPanel.tsx", pattern: /linkcloud\.in/ },
  { file: "artifacts/linkcloud/src/lib/cms-schema.ts", pattern: /linkcloud\.in/ },
  { file: "artifacts/linkcloud/src/lib/legal-content.ts", pattern: /linkcloud\.in|PLACEHOLDER_EMAIL_RE/ },
  { file: "artifacts/linkcloud/src/server/cms-core.ts", pattern: /linkcloud\.in/ },
  // W6: Comment documenting Cloudflare Turnstile secret verification probe using a deliberately invalid token
  { file: "artifacts/linkcloud/functions/api/admin/turnstile/check-secret.ts", pattern: /deliberately invalid dummy response/ },
];

const BAD_PATTERNS = [
  { name: "lorem ipsum", re: /lorem ipsum/i },
  { name: "example.com", re: /example\.com/i },
  { name: "test@", re: /test@/i },
  { name: "linkcloud.in", re: /linkcloud\.in/i },
  { name: "TODO", re: /\bTODO\b/ },
  { name: "FIXME", re: /\bFIXME\b/ },
  { name: "HACK", re: /\bHACK\b/ },
  { name: "dummy", re: /\bdummy\b/i },
  { name: "Firebase AIzaSy key", re: /AIzaSy[A-Za-z0-9_-]{10,}/ },
  { name: "firebasestorage.app", re: /firebasestorage\.app/i },
];

const placeholderHits = [];
for (const abs of allCodeFiles) {
  const rel = path.relative(repoRoot, abs).replace(/\\/g, "/");
  const lines = fs.readFileSync(abs, "utf8").split("\n");
  lines.forEach((line, idx) => {
    for (const { name, re } of BAD_PATTERNS) {
      if (!re.test(line)) continue;
      const allowed = PLACEHOLDER_ALLOWLIST.some(
        (rule) => rule.file === rel && rule.pattern.test(line)
      );
      if (!allowed) {
        placeholderHits.push(`${rel}:${idx + 1} [${name}] ${line.trim().slice(0, 80)}`);
      }
    }
  });
}
check(
  placeholderHits.length === 0,
  `Zero unallowlisted placeholders, TODOs, legacy host refs, or hardcoded keys (${allCodeFiles.length} files)`,
  placeholderHits.slice(0, 15).join("; ")
);

// 4. Dead duplicate helpers removed
const platformIconSrc = fs.readFileSync(path.join(appRoot, "src/components/platform-icon.tsx"), "utf8");
check(
  !/export const PLATFORM_COLORS|export const PLATFORM_BG_COLORS/.test(platformIconSrc),
  "Unused duplicate PLATFORM_COLORS / PLATFORM_BG_COLORS removed from platform-icon.tsx"
);
const firebaseSrc = fs.readFileSync(path.join(appRoot, "src/lib/firebase.ts"), "utf8");
check(
  !/\bcreateRecaptcha\b/.test(firebaseSrc) && /\bsetupRecaptcha\b/.test(firebaseSrc),
  "Unused duplicate createRecaptcha alias removed from firebase.ts (setupRecaptcha retained)"
);
const appSrc = fs.readFileSync(path.join(appRoot, "src/App.tsx"), "utf8");
check(
  !appSrc.includes("bg-purple-600"),
  "Error boundary button in App.tsx uses semantic primary token (no bg-purple-600)"
);
const adminOverviewSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-overview.tsx"), "utf8");
check(
  !adminOverviewSrc.includes("#888888") && adminOverviewSrc.includes("hsl(var(--muted-foreground))"),
  "Admin overview chart axes use semantic muted-foreground token (no #888888)"
);
const taxonomyVisualsSrc = fs.readFileSync(path.join(appRoot, "src/lib/taxonomy-visuals.ts"), "utf8");
const adminCatSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-categories.tsx"), "utf8");
check(
  taxonomyVisualsSrc.includes("export const DEFAULT_TAXONOMY_COLORS") &&
    adminCatSrc.includes("DEFAULT_TAXONOMY_COLORS"),
  "Taxonomy form default colors come from single DEFAULT_TAXONOMY_COLORS export"
);

// 5. Retired settings keys must not be referenced outside default-site-settings.ts
const defSrc = fs.readFileSync(path.join(appRoot, "src/lib/default-site-settings.ts"), "utf8");
const retiredMatch = defSrc.match(/RETIRED_SETTINGS_KEYS[^=]*=\s*\[([\s\S]*?)\]/);
const retiredKeys = retiredMatch
  ? [...retiredMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])
  : [];
const retiredHits = [];
for (const abs of allCodeFiles) {
  const rel = path.relative(repoRoot, abs).replace(/\\/g, "/");
  if (
    rel === "artifacts/linkcloud/src/lib/default-site-settings.ts" ||
    rel === "artifacts/linkcloud/src/lib/settings-validation.ts"
  ) {
    continue;
  }
  const s = fs.readFileSync(abs, "utf8");
  for (const rk of retiredKeys) {
    const settingsAccessRe = new RegExp(
      `\\b(?:settings|siteSettings|DEFAULT_SITE_SETTINGS|rawSettings)\\??\\.${rk}\\b`
    );
    if (settingsAccessRe.test(s)) {
      retiredHits.push(`${rel} (${rk})`);
    }
  }
}
check(
  retiredHits.length === 0,
  `Zero retired settings keys referenced outside default-site-settings.ts (${retiredKeys.length} retired keys checked)`,
  retiredHits.join("; ")
);

// 6. Zero firebase/storage imports anywhere in src or functions
const storageHits = allCodeFiles
  .filter((f) => /from\s+["']firebase\/storage["']/.test(fs.readFileSync(f, "utf8")))
  .map((f) => path.relative(repoRoot, f));
check(storageHits.length === 0, "Zero firebase/storage imports across src and functions", storageHits.join(", "));

console.log(`\nG4 SUMMARY: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
