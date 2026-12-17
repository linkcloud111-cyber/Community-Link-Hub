/**
 * LINKCLOUD — SETTINGS REGISTRY, INPUT VALIDATION & EMAIL POLICY TEST SUITE
 *
 * Offline verification of:
 * 1. SiteSettings / FilterSettings interface <-> DEFAULT_SITE_SETTINGS parity
 * 2. Legacy key migration & retired key stripping in normalizeSiteSettings & validateAdminSettingsPayload
 * 3. Every canonical SiteSettings key consumed by admin & public surfaces
 * 4. Pure input helpers (Full Name uppercase normalization, Indian Mobile E.164 & display formatting)
 * 5. Moderation >= 10-char reason guards & Transactional Email forced/optional preference rules
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const vm = require("vm");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD SETTINGS REGISTRY & PURE HELPERS VERIFICATION SUITE ===");

let passed = 0;
let failed = 0;

function check(condition, message) {
  if (condition) {
    console.log(`[PASS] ${message}`);
    passed++;
  } else {
    console.error(`[FAIL] ${message}`);
    failed++;
  }
}

function extractInterfaceKeys(sourceText, interfaceName) {
  const startMatch = sourceText.match(new RegExp(`export\\s+interface\\s+${interfaceName}\\s*\\{`));
  if (!startMatch) {
    throw new Error(`Interface ${interfaceName} not found`);
  }
  const openBraceIdx = startMatch.index + startMatch[0].length - 1;
  let depth = 0;
  let endIdx = -1;
  for (let i = openBraceIdx; i < sourceText.length; i++) {
    const ch = sourceText[i];
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        endIdx = i;
        break;
      }
    }
  }
  if (endIdx < 0) {
    throw new Error(`Closing brace for ${interfaceName} not found`);
  }
  const body = sourceText.slice(openBraceIdx + 1, endIdx);
  const keys = [];
  let braceDepth = 0;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//") || line.startsWith("/*") || line.startsWith("*")) {
      continue;
    }
    if (braceDepth === 0) {
      const m = line.match(/^([A-Za-z0-9_]+)\??:/);
      if (m) keys.push(m[1]);
    }
    for (const ch of line) {
      if (ch === "{") braceDepth++;
      else if (ch === "}") braceDepth = Math.max(0, braceDepth - 1);
    }
  }
  return keys;
}

function loadTsModule(repoAppRoot, relPath, external = []) {
  const tmpOut = path.join(
    os.tmpdir(),
    `lc-reg-${path.basename(relPath, ".ts")}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.cjs`
  );
  esbuild.buildSync({
    entryPoints: [path.join(repoAppRoot, relPath)],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: tmpOut,
    external,
    logLevel: "silent",
  });
  try {
    return require(tmpOut);
  } finally {
    try {
      fs.unlinkSync(tmpOut);
    } catch {}
  }
}

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

async function main() {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");

  const typesSrc = fs.readFileSync(path.join(appRoot, "src/lib/types.ts"), "utf8");
  const defaultsMod = loadTsModule(appRoot, "src/lib/default-site-settings.ts");
  const validationMod = loadTsModule(appRoot, "src/lib/settings-validation.ts");
  const utilsMod = loadTsModule(appRoot, "src/lib/utils.ts");
  const emailMod = loadTsModule(appRoot, "src/lib/email-templates.ts");

  // 1. Interface <-> DEFAULT_SITE_SETTINGS & DEFAULT_FILTER_SETTINGS Parity
  const siteSettingsKeys = extractInterfaceKeys(typesSrc, "SiteSettings").filter((k) => k !== "updatedAt");
  const filterSettingsKeys = extractInterfaceKeys(typesSrc, "FilterSettings");
  const defaultKeys = Object.keys(defaultsMod.DEFAULT_SITE_SETTINGS);
  const defaultFilterKeys = Object.keys(defaultsMod.DEFAULT_FILTER_SETTINGS);

  const missingInDefaults = siteSettingsKeys.filter((k) => !defaultKeys.includes(k));
  const extraInDefaults = defaultKeys.filter((k) => !siteSettingsKeys.includes(k));
  check(
    missingInDefaults.length === 0 && extraInDefaults.length === 0,
    `SiteSettings keys (${siteSettingsKeys.length}) match DEFAULT_SITE_SETTINGS 1:1 (missing=${JSON.stringify(missingInDefaults)}, extra=${JSON.stringify(extraInDefaults)})`
  );

  const missingFilterDefaults = filterSettingsKeys.filter((k) => !defaultFilterKeys.includes(k));
  const extraFilterDefaults = defaultFilterKeys.filter((k) => !filterSettingsKeys.includes(k));
  check(
    missingFilterDefaults.length === 0 && extraFilterDefaults.length === 0,
    `FilterSettings keys (${filterSettingsKeys.length}) match DEFAULT_FILTER_SETTINGS 1:1`
  );

  // 2. Retired Duplicate Key Stripping & Legacy Read Migration
  const retiredKeys = [
    "siteLogo",
    "favicon",
    "homepageBanner",
    "footerLogo",
    "theme",
    "contactEmail",
    "allowPublicSubmissions",
    "submissionsEnabled",
    "requireApproval",
    "cloudinaryCloudName",
    "cloudinaryUploadPreset",
    "enableGroupDirectory",
    "enableContactPage",
    "enableComplaintPage",
    "websiteTheme",
    "themeLocked",
  ];

  const legacyInput = {
    siteLogo: "https://cdn.example.com/logo.png",
    favicon: "/favicon-custom.ico",
    homepageBanner: "legacy-banner",
    footerLogo: "legacy-footer-logo",
    theme: "light",
    contactEmail: "help@example.com",
    allowPublicSubmissions: false,
    submissionsEnabled: false,
    requireApproval: false,
    cloudinaryCloudName: "demo-cloud",
    cloudinaryUploadPreset: "demo-preset",
    enableGroupDirectory: false,
    enableContactPage: false,
    enableComplaintPage: false,
    blockedSubmissionEmails: ["TEMPMAIL.COM ", "spam@example.com"],
  };

  const normalized = defaultsMod.normalizeSiteSettings(legacyInput);
  const normalizedTrue = defaultsMod.normalizeSiteSettings({ allowPublicSubmissions: true });
  const leakedNormalized = retiredKeys.filter((k) => Object.prototype.hasOwnProperty.call(normalized, k));
  check(
    leakedNormalized.length === 0 &&
      normalized.logoUrl === "https://cdn.example.com/logo.png" &&
      normalized.faviconUrl === "/favicon-custom.ico" &&
      normalized.themePolicy?.mode === "light" &&
      normalized.themePolicy?.locked === true &&
      normalized.supportEmail === "help@example.com" &&
      normalized.submissionMode === "closed" &&
      normalizedTrue.submissionMode === "signin" &&
      Array.isArray(normalized.blockedSubmissionEmails) &&
      normalized.blockedSubmissionEmails[0] === "tempmail.com" &&
      normalized.autoApproveGroups === true &&
      normalized.publicDirectoryEnabled === false &&
      normalized.contactFormEnabled === false &&
      normalized.complaintSystemEnabled === false &&
      normalized.cloudinarySettings.cloudName === "demo-cloud" &&
      normalized.cloudinarySettings.uploadPreset === "demo-preset",
    "normalizeSiteSettings migrates legacy aliases (including allowPublicSubmissions -> closed/signin) and emits zero retired keys"
  );

  const validated = validationMod.validateAdminSettingsPayload(legacyInput);
  const validatedTrue = validationMod.validateAdminSettingsPayload({ allowPublicSubmissions: true });
  const leakedValidated = validated.sanitized
    ? retiredKeys.filter((k) => Object.prototype.hasOwnProperty.call(validated.sanitized, k))
    : ["VALIDATION_FAILED"];
  check(
    validated.valid === true &&
      leakedValidated.length === 0 &&
      validated.sanitized.logoUrl === "https://cdn.example.com/logo.png" &&
      validated.sanitized.faviconUrl === "/favicon-custom.ico" &&
      validated.sanitized.themePolicy?.mode === "light" &&
      validated.sanitized.themePolicy?.locked === true &&
      validated.sanitized.supportEmail === "help@example.com" &&
      validated.sanitized.submissionMode === "closed" &&
      validatedTrue.sanitized?.submissionMode === "signin" &&
      Array.isArray(validated.sanitized.blockedSubmissionEmails) &&
      validated.sanitized.blockedSubmissionEmails[0] === "tempmail.com" &&
      validated.sanitized.autoApproveGroups === true &&
      validated.sanitized.publicDirectoryEnabled === false &&
      validated.sanitized.contactFormEnabled === false &&
      validated.sanitized.complaintSystemEnabled === false,
    "validateAdminSettingsPayload strips retired keys on save and canonicalizes submissionMode"
  );

  // 3. Every SiteSettings key & FilterSettings key referenced in codebase consumers
  const sourceFiles = [
    ...walkFiles(path.join(appRoot, "src"), [".ts", ".tsx"]),
    ...walkFiles(path.join(appRoot, "functions"), [".ts"]),
  ];
  const combinedSource = sourceFiles
    .filter((f) => !f.endsWith("types.ts") && !f.endsWith("default-site-settings.ts"))
    .map((f) => fs.readFileSync(f, "utf8"))
    .join("\n");

  const unconsumedSiteKeys = siteSettingsKeys.filter((k) => !combinedSource.includes(k));
  const unconsumedFilterKeys = filterSettingsKeys.filter((k) => !combinedSource.includes(k));
  check(
    unconsumedSiteKeys.length === 0 && unconsumedFilterKeys.length === 0,
    `All SiteSettings (${siteSettingsKeys.length}) & FilterSettings (${filterSettingsKeys.length}) keys are actively referenced outside type/default definitions`
  );

  // 3B. Reset Manifest Completeness, Default Parity, Opt-In & Zero Tier-3 Overlap
  const manifestMod = loadTsModule(appRoot, "src/lib/reset-manifest.ts");
  const groupValMod = loadTsModule(appRoot, "src/lib/group-validation.ts");
  const manifestSiteEntries = manifestMod.SETTINGS_RESET_MANIFEST.filter(
    (e) => e.storagePath === "settings/site"
  );
  const manifestSiteKeys = manifestSiteEntries.map((e) => e.key);
  const tier3Keys = manifestMod.TIER3_PROTECTED_SITE_SETTINGS_KEYS;

  const overlapKeys = manifestSiteKeys.filter((k) => tier3Keys.includes(k));
  const combinedClassified = new Set([...manifestSiteKeys, ...tier3Keys]);
  const unclassifiedSiteKeys = siteSettingsKeys.filter((k) => !combinedClassified.has(k));
  const unknownManifestKeys = manifestSiteKeys.filter((k) => !siteSettingsKeys.includes(k));
  const mismatchedDefaultKeys = manifestSiteEntries
    .filter(
      (e) =>
        !manifestMod.deepEqualManifestValue(
          e.defaultValue,
          defaultsMod.DEFAULT_SITE_SETTINGS[e.key]
        ) || !e.validator(e.defaultValue)
    )
    .map((e) => e.key);
  const unconsumedManifestKeys = manifestSiteKeys.filter(
    (k) => !combinedSource.includes(k)
  );
  const submissionModeIncludedByDefault = manifestSiteEntries.some(
    (e) => e.key === "submissionMode" && e.tier !== "opt_in_submission_mode"
  );

  const riskyTier3Required = [
    "maintenanceMode",
    "maintenanceMessage",
    "userRegistrationEnabled",
    "googleLoginEnabled",
    "emailLoginEnabled",
    "mobileOtpLoginEnabled",
    "autoApproveGroups",
    "requireGroupLogo",
    "blockedSubmissionEmails",
    "submissionsClosedMessage",
    "cloudinarySettings",
    "canonicalUrl",
    "googleSiteVerification",
    "allowIndexing",
    "supportEmail",
  ];
  const allRiskyProtected = riskyTier3Required.every((k) => tier3Keys.includes(k));

  const seoGroupDef = manifestMod.RESET_GROUP_DEFINITIONS.find((g) => g.id === "seo_defaults");
  const featureGroupDef = manifestMod.RESET_GROUP_DEFINITIONS.find((g) => g.id === "feature_toggles");
  const identityGroupDef = manifestMod.RESET_GROUP_DEFINITIONS.find((g) => g.id === "identity_branding");

  check(
    overlapKeys.length === 0 &&
      unclassifiedSiteKeys.length === 0 &&
      unknownManifestKeys.length === 0 &&
      mismatchedDefaultKeys.length === 0 &&
      unconsumedManifestKeys.length === 0 &&
      !submissionModeIncludedByDefault &&
      allRiskyProtected &&
      seoGroupDef?.defaultSelected === false &&
      Boolean(seoGroupDef?.warning?.includes("search engines and social apps")) &&
      featureGroupDef?.defaultSelected === false &&
      Boolean(featureGroupDef?.warning?.includes("visitors can use right now")) &&
      identityGroupDef?.warning === "Your uploaded logo or favicon will be replaced by the default",
    `Reset manifest classifies 100% of SiteSettings (${manifestSiteKeys.length} resettable/opt-in + ${tier3Keys.length} Tier 3 protected), protects risky auth/maintenance/moderation keys, and marks seo_defaults + feature_toggles opt-in`
  );

  // 3C. Submission Limit Defaults Within Firestore Rules & Server Validation Caps
  const rootRulesSrc = fs.readFileSync(path.resolve(__dirname, "../firestore.rules"), "utf8");
  const appRulesSrc = fs.readFileSync(path.join(appRoot, "firestore.rules"), "utf8");
  const rulesMatchedCaps =
    rootRulesSrc === appRulesSrc &&
    rootRulesSrc.includes("incoming().name.size() <= 150") &&
    rootRulesSrc.includes("incoming().tagline.size() <= 200") &&
    rootRulesSrc.includes("incoming().description.size() <= 2000") &&
    rootRulesSrc.includes("incoming().rules.size() <= 2000") &&
    rootRulesSrc.includes("incoming().tags.size() <= 25");

  const ds = defaultsMod.DEFAULT_SITE_SETTINGS;
  const limitsWithinRulesAndServer =
    rulesMatchedCaps &&
    ds.groupNameMaxLength >= 30 &&
    ds.groupNameMaxLength <= 150 &&
    ds.groupNameMaxLength <= groupValMod.MAX_GROUP_NAME_UPPER &&
    ds.groupTaglineMaxLength >= 30 &&
    ds.groupTaglineMaxLength <= 200 &&
    ds.groupTaglineMaxLength <= groupValMod.MAX_GROUP_TAGLINE_UPPER &&
    ds.groupDescriptionMaxLength >= 100 &&
    ds.groupDescriptionMaxLength <= 2000 &&
    ds.groupDescriptionMaxLength <= groupValMod.MAX_GROUP_DESCRIPTION_UPPER &&
    ds.groupRulesMaxLength >= 100 &&
    ds.groupRulesMaxLength <= 2000 &&
    ds.groupRulesMaxLength <= groupValMod.MAX_GROUP_RULES_UPPER &&
    ds.maxTagsPerGroup >= 1 &&
    ds.maxTagsPerGroup <= 25 &&
    ds.maxTagsPerGroup <= groupValMod.MAX_GROUP_TAGS_UPPER &&
    groupValMod.MAX_TAG_LENGTH === 30;

  check(
    limitsWithinRulesAndServer,
    `Submission limit defaults (${ds.groupNameMaxLength}/${ds.groupTaglineMaxLength}/${ds.groupDescriptionMaxLength}/${ds.groupRulesMaxLength}/${ds.maxTagsPerGroup}, tagLen=${groupValMod.MAX_TAG_LENGTH}) are strictly within both firestore.rules (150/200/2000/2000/25) and server validation caps`
  );

  // 4. Full Name & Indian Mobile Number Normalization / Display Helpers
  check(
    utilsMod.normalizeFullNameInput("  rahul   k.  sharma123!") === "RAHUL K. SHARMA" &&
      utilsMod.finalizeFullNameInput("  rahul   k.  sharma123! ") === "RAHUL K. SHARMA" &&
      utilsMod.validateFullName("asha r. verma").formatted === "ASHA R. VERMA" &&
      utilsMod.validateFullName("asha r. verma").valid === true &&
      utilsMod.validateFullName("a").valid === false &&
      utilsMod.validateFullName("Rahul123").valid === false,
    "Full Name helpers enforce uppercase normalization, collapse whitespace, and reject digits/too-short strings"
  );

  check(
    utilsMod.validateIndianMobile("9876543210").formatted === "+919876543210" &&
      utilsMod.formatIndianMobileE164("0091 98765 43210") === "+919876543210" &&
      utilsMod.formatIndianMobileE164("+91 98765-43210") === "+919876543210" &&
      utilsMod.formatIndianMobileDisplay("+919876543210") === "+91 98765 43210" &&
      utilsMod.normalizeIndianPhoneOnRead("9876543210") === "+919876543210" &&
      utilsMod.validateIndianMobile("5876543210").valid === false &&
      utilsMod.validateIndianMobile("98765").valid === false,
    "Indian Mobile helpers normalize E.164 (+91XXXXXXXXXX), display (+91 XXXXX XXXXX), and reject invalid prefixes/lengths"
  );

  // 5. Moderation >= 10-char Enforcement & Forced vs Optional Email Policy
  const firestoreSrc = fs.readFileSync(path.join(appRoot, "src/lib/firestore.ts"), "utf8");
  const adminApiSrc = fs.readFileSync(path.join(appRoot, "src/server/admin-api.ts"), "utf8");
  const cfStatusSrc = fs.readFileSync(
    path.join(appRoot, "functions/api/admin/users/status.ts"),
    "utf8"
  );
  check(
    firestoreSrc.includes("cleanReason.length < 10") &&
      adminApiSrc.includes("A moderation reason of at least 10 characters is required.") &&
      cfStatusSrc.includes("A moderation reason of at least 10 characters is required."),
    "Moderation reason >= 10 characters enforced consistently in client store, Node dev API, and Cloudflare Functions"
  );

  const forcedBuilt = emailMod.buildTransactionalEmail({
    event: "suspension",
    recipientName: "Test <script>alert(1)</script>",
    reason: "Repeated policy violation across multiple submissions",
    suspendedUntil: "2026-12-31T00:00:00.000Z",
  });
  const optionalBuilt = emailMod.buildTransactionalEmail({
    event: "group_approved",
    recipientName: "Asha",
    groupName: "Kerala Dev Hub",
  });

  check(
    forcedBuilt.isForced === true &&
      !forcedBuilt.html.includes("<script>") &&
      forcedBuilt.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;") &&
      optionalBuilt.isForced === false &&
      emailMod.maskEmailAddress("asha.verma@gmail.com") === "a***a@gmail.com" &&
      emailMod.FORCED_EMAIL_EVENTS.includes("account_deleted") &&
      emailMod.OPTIONAL_EMAIL_EVENTS.includes("contact_reply"),
    "Email templates enforce forced/optional classification, HTML XSS escaping, and masked recipient logging"
  );

  // Test Cloudflare notify-user opt-out rule logic using esbuild with mocked CF imports
  const notifyBundle = await esbuild.build({
    entryPoints: [path.join(appRoot, "functions/api/admin/notify-user.ts")],
    bundle: true,
    write: false,
    platform: "neutral",
    format: "cjs",
    plugins: [
      {
        name: "mock-cf-mail",
        setup(build) {
          build.onResolve({ filter: /_common$/ }, () => ({ path: "mock-common", namespace: "m" }));
          build.onLoad({ filter: /.*/, namespace: "m" }, (args) => {
            if (args.path === "mock-common") {
              return {
                contents: `
                  exports.jsonResponse = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json" } });
                  exports.errorResponse = (m, s = 400, e = {}) => new Response(JSON.stringify({ error: m, ...e }), { status: s, headers: { "Content-Type": "application/json" } });
                `,
                loader: "js",
              };
            }
            return null;
          });
          build.onResolve({ filter: /_firestore$/ }, () => ({ path: "mock-fs", namespace: "mf" }));
          build.onLoad({ filter: /.*/, namespace: "mf" }, () => ({
            contents: `
              exports.firestoreAddDoc = async (col, doc) => { globalThis.__mailLogs.push({ col, doc }); return { id: "log_1" }; };
              exports.firestoreGetDoc = async (p) => globalThis.__users[p] || null;
              exports.firestoreSetDoc = async (p, d, _env, merge) => {
                globalThis.__users[p] = merge && globalThis.__users[p] ? { ...globalThis.__users[p], ...d } : d;
                if (String(p).startsWith("mail_logs/")) {
                  const idx = globalThis.__mailLogs.findIndex((x) => x.path === p);
                  if (idx >= 0) globalThis.__mailLogs[idx].doc = globalThis.__users[p];
                  else globalThis.__mailLogs.push({ path: p, col: "mail_logs", doc: globalThis.__users[p] });
                }
              };
              exports.firestoreDeleteDoc = async (p) => { delete globalThis.__users[p]; };
              exports.firestoreRunQueryField = async () => [];
              exports.firestoreRunQuery = async () => [];
              exports.firestorePatchDoc = async (p, d) => {
                globalThis.__users[p] = { ...(globalThis.__users[p] || {}), ...d };
              };
            `,
            loader: "js",
          }));
          build.onResolve({ filter: /_admin-common$/ }, () => ({ path: "mock-ac", namespace: "ma" }));
          build.onLoad({ filter: /.*/, namespace: "ma" }, () => ({
            contents: `
              exports.requireWebmasterAuth = async () => ({ valid: true, uid: "wm_uid", email: "linkcloud111@gmail.com" });
            `,
            loader: "js",
          }));
        },
      },
    ],
  });

  const mailLogs = [];
  const sentFetches = [];
  const sandbox = {
    module: { exports: {} },
    exports: {},
    Request,
    Response,
    Headers,
    URL,
    AbortController,
    TextEncoder,
    TextDecoder,
    crypto,
    btoa,
    Date,
    Math,
    JSON,
    console,
    setTimeout,
    clearTimeout,
    globalThis: null,
    fetch: async (url, init) => {
      sentFetches.push({ url: String(url), body: init && init.body ? JSON.parse(init.body) : null });
      return new Response(JSON.stringify({ id: "resend_msg_123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.__mailLogs = mailLogs;
  sandbox.__users = {
    "users/optout_user": {
      email: "user@gmail.com",
      displayName: "OPT USER",
      emailAlerts: false,
      groupApprovalAlerts: false,
    },
  };
  vm.runInNewContext(notifyBundle.outputFiles[0].text, sandbox);
  const { onRequest } = sandbox.module.exports;

  const optRes = await onRequest({
    request: new Request("https://local/api/admin/notify-user", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "group_approved", uid: "optout_user", groupName: "Alpha" }),
    }),
    env: { RESEND_API_KEY: "re_test_mock_key" },
  });
  const optData = await optRes.json();

  const forcedRes = await onRequest({
    request: new Request("https://local/api/admin/notify-user", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "suspension",
        uid: "optout_user",
        reason: "Severe community policy breach",
      }),
    }),
    env: { RESEND_API_KEY: "re_test_mock_key" },
  });
  const forcedData = await forcedRes.json();

  check(
    optData.skipped === true &&
      optData.reason === "user_opted_out_email_alerts" &&
      forcedData.sent === true &&
      forcedData.isForced === true &&
      sentFetches.length === 1 &&
      sentFetches[0].url === "https://api.resend.com/emails" &&
      mailLogs.some(
        (l) =>
          (l.doc.status === "accepted" || l.doc.status === "sent") &&
          l.doc.recipientMasked === "u***r@gmail.com"
      ),
    "notify-user respects opt-out for optional events and delivers forced security notices via mocked Resend + masked mail_logs"
  );

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
