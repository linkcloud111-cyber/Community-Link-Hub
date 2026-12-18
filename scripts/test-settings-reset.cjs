/**
 * LINKCLOUD — OFFLINE SETTINGS FACTORY RESET TEST SUITE
 *
 * Verifies:
 * 1. Authorization (unauthenticated, expired token, non-webmaster, spoofed role, bad phrase, unknown group/key)
 * 2. Field-level Tier 2 reset + opt-in submissionMode ("signin") across CF Function & Node Admin API
 * 3. Zero Data Deletion & Byte-Identical Preservation of all Tier 3 fields & user/group/CMS/taxonomy/location/log collections
 * 4. Partial-write failure, settings write error, audit-write failure, idempotent retry (same operationId), double-submit guard
 * 5. Frontend UI invariants, single Restore button, allowlisted-only localStorage cleanup, zero storage.clear()
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD SETTINGS RESET OFFLINE TEST SUITE ===");

let passed = 0;
let failed = 0;

function check(condition, message, detail) {
  if (condition) {
    console.log(`[PASS] ${message}`);
    passed++;
  } else {
    console.error(`[FAIL] ${message}${detail ? ` -> ${detail}` : ""}`);
    failed++;
  }
}

function clone(val) {
  return JSON.parse(JSON.stringify(val));
}

function makeProtectedFixtures() {
  return {
    "webmaster/wm_uid": {
      uid: "wm_uid",
      role: "webmaster",
      active: true,
      email: "wm@linkcloud.example",
    },
    "users/member_1": {
      uid: "member_1",
      role: "user",
      status: "active",
      displayName: "ASHA VERMA",
      email: "asha@example.com",
      phone: "+919876543210",
      showPhonePublicly: true,
    },
    "groups/grp_101": {
      id: "grp_101",
      name: "Kerala Developers Hub",
      status: "approved",
      submittedBy: "member_1",
      viewsCount: 42,
      joinCount: 15,
    },
    "groupOwnership/grp_101": {
      groupId: "grp_101",
      submittedBy: "member_1",
      submitterType: "user",
    },
    "cms_pages/privacy": {
      slug: "privacy",
      status: "published",
      title: "Privacy Policy",
      version: 3,
    },
    "cms_drafts/privacy": {
      slug: "privacy",
      title: "Privacy Policy Draft",
    },
    "faqs/faq_1": {
      id: "faq_1",
      question: "How do I submit a group?",
      answer: "Open Submit page.",
      enabled: true,
    },
    "help_articles/help_1": {
      id: "help_1",
      title: "Getting Started",
      content: "Guide body",
      enabled: true,
    },
    "announcements/ann_1": {
      id: "ann_1",
      title: "Holiday Notice",
      message: "Welcome to LinkCloud",
      enabled: true,
    },
    "categories/cat_tech": { id: "cat_tech", name: "Technology", enabled: true },
    "platforms/plat_wa": { id: "plat_wa", name: "WhatsApp", enabled: true },
    "states/st_kl": { id: "st_kl", name: "Kerala", enabled: true },
    "districts/dist_ekm": { id: "dist_ekm", name: "Ernakulam", enabled: true },
    "cities/city_kochi": { id: "city_kochi", name: "Kochi", enabled: true },
    "reports/rep_1": { id: "rep_1", groupId: "grp_101", status: "pending" },
    "contacts/con_1": { id: "con_1", email: "user@example.com", status: "unread" },
    "complaints/cmp_1": { id: "cmp_1", email: "user@example.com", status: "pending" },
    "notifications/notif_1": { id: "notif_1", userId: "member_1", read: false },
    "favorites/fav_1": { id: "fav_1", userId: "member_1", groupId: "grp_101" },
    "mail_logs/mail_1": { id: "mail_1", event: "group_approved", status: "sent" },
    "auth_event_logs/ae_1": { id: "ae_1", event: "login", outcome: "success" },
    "audit_logs/existing_log_1": { id: "existing_log_1", action: "Group Approved", details: "Pre-existing log" },
    "settings/locations_meta": { updatedAt: "2026-12-01T10:00:00.000Z" },
    "settings/site": {
      // Customized Tier 2 values that SHOULD reset
      siteName: "Custom Brand Name",
      siteTagline: "Custom Tagline",
      siteDescription: "Custom Description",
      headerTitle: "CUSTOM",
      logoUrl: "https://cdn.example.com/custom-logo.png",
      faviconUrl: "https://cdn.example.com/custom-fav.ico",
      primaryColor: "#ff0055",
      themePolicy: { mode: "light", locked: true },
      heroTitle: "Custom Hero Title",
      heroSubtitle: "Custom Hero Subtitle",
      searchPlaceholder: "Custom search...",
      heroButtonText: "Custom CTA",
      heroButtonLink: "/custom",
      footerDescription: "Custom footer description",
      copyrightText: "Custom copyright",
      heroSectionEnabled: false,
      featuredGroupsEnabled: false,
      latestGroupsEnabled: false,
      popularGroupsEnabled: false,
      popularCategoriesEnabled: false,
      popularPlatformsEnabled: false,
      statisticsSectionEnabled: false,
      faqSectionEnabled: false,
      footerEnabled: false,
      metaTitle: "Custom Meta Title",
      metaDescription: "Custom Meta Description",
      metaKeywords: "custom,keywords",
      ogTitle: "Custom OG Title",
      ogDescription: "Custom OG Description",
      ogImage: "https://cdn.example.com/og.png",
      twitterCardTitle: "Custom Twitter Title",
      twitterCardDescription: "Custom Twitter Desc",
      twitterCardImage: "https://cdn.example.com/tw.png",
      filterSettings: {
        categoryFilterEnabled: false,
        platformFilterEnabled: false,
        contentTypeFilterEnabled: false,
        languageFilterEnabled: false,
        stateFilterEnabled: false,
        districtFilterEnabled: false,
        cityFilterEnabled: false,
        linkStatusFilterEnabled: false,
        featuredFilterEnabled: false,
        popularFilterEnabled: false,
        newestFilterEnabled: false,
        verifiedFilterEnabled: true, // retired legacy nested key to clean on filterSettings reset
      },
      userRegistrationEnabled: false,
      googleLoginEnabled: false,
      emailLoginEnabled: false,
      mobileOtpLoginEnabled: false,
      favoritesEnabled: false,
      reportSystemEnabled: false,
      complaintSystemEnabled: false,
      contactFormEnabled: false,
      announcementsEnabled: false,
      searchEnabled: false,
      publicDirectoryEnabled: false,
      profileEditingEnabled: false,
      showGroupLocation: false,
      autoApproveGroups: true,
      requireGroupLogo: true,
      maintenanceMode: true,
      maintenanceMessage: "Custom maintenance message",
      groupNameMaxLength: 55,
      groupTaglineMaxLength: 80,
      groupDescriptionMaxLength: 250,
      groupRulesMaxLength: 400,
      maxTagsPerGroup: 3,

      // Opt-in field (preserved unless includeSubmissionMode === true)
      submissionMode: "public",

      // Tier 3 Protected fields (MUST NEVER BE OVERWRITTEN OR DELETED)
      blockedSubmissionEmails: ["tempmail.com", "spammer@evil.org"],
      submissionsClosedMessage: "Submissions closed for annual audit.",
      canonicalUrl: "https://community-link-hub.pages.dev",
      allowIndexing: false,
      googleSiteVerification: "gsc_verify_token_12345",
      structuredDataJson: '{"@context":"https://schema.org","@type":"Organization","name":"CustomOrg"}',
      officialContactEmail: "office@custom.org",
      supportEmail: "support@custom.org",
      supportMobile: "+919876543210",
      whatsappContactNumber: "+919811112222",
      businessAddress: "42 MG Road",
      city: "Bengaluru",
      district: "Bengaluru Urban",
      state: "Karnataka",
      pinCode: "560001",
      country: "India",
      officialWebsiteUrl: "https://custom.org",
      officeHours: "Mon-Fri 10AM-6PM IST",
      showContactEmail: false,
      showSupportEmail: false,
      showPhoneNumber: false,
      showWhatsAppContact: false,
      showAddress: false,
      showOfficialWebsite: false,
      showOfficeHours: false,
      showCompleteContactSection: false,
      showContactInFooter: false,
      showContactOnContactPage: false,
      whatsappUrl: "https://whatsapp.com/channel/custom",
      telegramUrl: "https://t.me/custom",
      youtubeUrl: "https://youtube.com/@custom",
      instagramUrl: "https://instagram.com/custom",
      facebookUrl: "https://facebook.com/custom",
      linkedinUrl: "https://linkedin.com/company/custom",
      twitterUrl: "https://x.com/custom",
      redditUrl: "https://reddit.com/r/custom",
      githubUrl: "https://github.com/custom",
      cloudinarySettings: {
        enabled: true,
        cloudName: "my-prod-cloud",
        uploadPreset: "unsigned_prod_preset",
        apiKey: "99887766",
        assetFolder: "custom/logos",
        maxFileSizeMb: 4,
        allowedFormats: ["png", "webp"],
      },
    },
  };
}

function createMockDb(initialStore) {
  const store = clone(initialStore);
  const ops = {
    siteWrites: 0,
    auditWrites: 0,
    siteDeletions: 0,
    otherMutations: [],
    lastUpdateMaskKeys: null,
    faultMode: null, // "drop_primaryColor" | "fail_site_write" | "fail_audit_write"
  };

  function assertProtectedCollectionsUntouched(snapshotBefore) {
    for (const [docPath, prevVal] of Object.entries(snapshotBefore)) {
      if (docPath === "settings/site") continue;
      if (docPath.startsWith("audit_logs/")) {
        if (JSON.stringify(store[docPath]) !== JSON.stringify(prevVal)) {
          return `Pre-existing audit log altered: ${docPath}`;
        }
        continue;
      }
      if (JSON.stringify(store[docPath]) !== JSON.stringify(prevVal)) {
        return `Protected document altered: ${docPath}`;
      }
    }
    return null;
  }

  return { store, ops, assertProtectedCollectionsUntouched };
}

async function buildCloudflareResetHandler(mockState) {
  const appRoot = path.resolve(__dirname, "../artifacts/linkcloud");
  const built = await esbuild.build({
    entryPoints: [path.join(appRoot, "functions/api/admin/settings/reset.ts")],
    bundle: true,
    write: false,
    platform: "neutral",
    format: "cjs",
    plugins: [
      {
        name: "mock-cf-reset-deps",
        setup(build) {
          build.onResolve({ filter: /email-change\/_common$/ }, () => ({
            path: "mock-common",
            namespace: "mc",
          }));
          build.onLoad({ filter: /.*/, namespace: "mc" }, () => ({
            contents: `
              exports.jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), {
                status,
                headers: { "Content-Type": "application/json" }
              });
              exports.errorResponse = (error, status = 400, extra = {}) => new Response(JSON.stringify({ error, ...extra }), {
                status,
                headers: { "Content-Type": "application/json" }
              });
            `,
            loader: "js",
          }));

          build.onResolve({ filter: /email-change\/_firestore$/ }, () => ({
            path: "mock-firestore",
            namespace: "mf",
          }));
          build.onLoad({ filter: /.*/, namespace: "mf" }, () => ({
            contents: `
              exports.firestoreGetDoc = async (docPath) => {
                const raw = globalThis.__mock.store[docPath];
                return raw ? JSON.parse(JSON.stringify(raw)) : null;
              };
              exports.firestoreSetDoc = async (docPath, data, _env, merge) => {
                if (docPath === "settings/site") {
                  if (globalThis.__mock.ops.faultMode === "fail_site_write") {
                    throw new Error("Simulated Firestore write failure on settings/site");
                  }
                  if (!merge) {
                    throw new Error("WHOLE_DOC_OVERWRITE_FORBIDDEN");
                  }
                  globalThis.__mock.ops.siteWrites++;
                  globalThis.__mock.ops.lastUpdateMaskKeys = Object.keys(data);
                  const current = globalThis.__mock.store[docPath] || {};
                  const next = { ...current };
                  for (const [k, v] of Object.entries(data)) {
                    if (globalThis.__mock.ops.faultMode === "drop_primaryColor" && k === "primaryColor") {
                      continue;
                    }
                    next[k] = JSON.parse(JSON.stringify(v));
                  }
                  globalThis.__mock.store[docPath] = next;
                  return;
                }
                if (docPath.startsWith("audit_logs/")) {
                  if (globalThis.__mock.ops.faultMode === "fail_audit_write" && docPath.startsWith("audit_logs/reset_")) {
                    throw new Error("Simulated Firestore write failure on audit_logs");
                  }
                  globalThis.__mock.ops.auditWrites++;
                  globalThis.__mock.store[docPath] = JSON.parse(JSON.stringify(data));
                  return;
                }
                globalThis.__mock.ops.otherMutations.push(docPath);
                throw new Error("UNAUTHORIZED_COLLECTION_WRITE:" + docPath);
              };
            `,
            loader: "js",
          }));

          build.onResolve({ filter: /_admin-common$/ }, () => ({
            path: "mock-admin-common",
            namespace: "mac",
          }));
          build.onLoad({ filter: /.*/, namespace: "mac" }, () => ({
            contents: `
              exports.handleAdminFirestoreError = (err, fallback) => new Response(JSON.stringify({ error: err?.message || fallback }), {
                status: 500,
                headers: { "Content-Type": "application/json" }
              });
              exports.requireWebmasterAuth = async (request) => {
                const auth = request.headers.get("Authorization") || "";
                if (!auth.startsWith("Bearer ")) {
                  return { valid: false, response: new Response(JSON.stringify({ error: "Missing Bearer token" }), { status: 401 }) };
                }
                const tok = auth.slice(7).trim();
                if (tok === "expired.user.tok" || tok === "invalid.user.tok") {
                  return { valid: false, response: new Response(JSON.stringify({ error: "Invalid or expired token" }), { status: 401 }) };
                }
                if (tok === "member.user.tok") {
                  return { valid: false, response: new Response(JSON.stringify({ error: "Forbidden: Webmaster authority required" }), { status: 403 }) };
                }
                if (tok === "webmaster.wm.tok") {
                  return { valid: true, uid: "wm_uid", email: "wm@linkcloud.example" };
                }
                return { valid: false, response: new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }) };
              };
            `,
            loader: "js",
          }));

          build.onResolve({ filter: /functions\/_cache$|\.\.\/_cache$/ }, () => ({
            path: "mock-cf-cache",
            namespace: "mcache",
          }));
          build.onLoad({ filter: /.*/, namespace: "mcache" }, () => ({
            contents: `
              exports.invalidateCfSettingsCaches = async () => {
                globalThis.__mock.cachePurged++;
                globalThis.__mock.robotsInvalidated++;
              };
              exports.purgeCfSitemapEdgeCache = async () => { globalThis.__mock.cachePurged++; };
              exports.invalidateCfRobotsCache = () => { globalThis.__mock.robotsInvalidated++; };
            `,
            loader: "js",
          }));
        },
      },
    ],
  });

  const sandbox = {
    module: { exports: {} },
    exports: {},
    Request,
    Response,
    Headers,
    URL,
    Date,
    Math,
    JSON,
    console,
    setTimeout,
    clearTimeout,
    globalThis: null,
    __mock: mockState,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(built.outputFiles[0].text, sandbox);
  return sandbox.module.exports.onRequestPost;
}

async function buildNodeResetHandler(mockState) {
  const appRoot = path.resolve(__dirname, "../artifacts/linkcloud");
  const built = await esbuild.build({
    entryPoints: [path.join(appRoot, "src/server/admin-api.ts")],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    plugins: [
      {
        name: "mock-node-admin-deps",
        setup(build) {
          build.onResolve({ filter: /^firebase-admin\/app$/ }, () => ({ path: "fa-app", namespace: "fa" }));
          build.onResolve({ filter: /^firebase-admin\/auth$/ }, () => ({ path: "fa-auth", namespace: "fa" }));
          build.onResolve({ filter: /^firebase-admin\/firestore$/ }, () => ({ path: "fa-fs", namespace: "fa" }));
          build.onResolve({ filter: /seo-endpoints$/ }, () => ({ path: "seo-ep", namespace: "fa" }));
          build.onLoad({ filter: /.*/, namespace: "fa" }, (args) => {
            if (args.path === "fa-app") {
              return {
                contents: `
                  exports.getApps = () => [{ name: "mock-admin" }];
                  exports.initializeApp = () => ({ name: "mock-admin" });
                  exports.cert = () => ({});
                `,
                loader: "js",
              };
            }
            if (args.path === "fa-auth") {
              return {
                contents: `
                  exports.getAuth = () => ({
                    verifyIdToken: async (tok) => {
                      if (tok === "webmaster.wm.tok") return { uid: "wm_uid", email: "wm@linkcloud.example" };
                      if (tok === "member.user.tok") return { uid: "member_1", email: "asha@example.com" };
                      throw new Error("auth/id-token-expired");
                    }
                  });
                `,
                loader: "js",
              };
            }
            if (args.path === "fa-fs") {
              return {
                contents: `
                  exports.FieldValue = {
                    delete: () => ({ __lcDeleteField: true }),
                    serverTimestamp: () => new Date().toISOString(),
                    increment: (n) => n,
                  };
                  exports.getFirestore = () => ({
                    collection: (colName) => ({
                      doc: (docId) => ({
                        get: async () => {
                          const docPath = colName + "/" + docId;
                          const val = globalThis.__mock.store[docPath];
                          return {
                            exists: Boolean(val),
                            data: () => (val ? JSON.parse(JSON.stringify(val)) : undefined),
                          };
                        },
                        set: async (data, opts) => {
                          const docPath = colName + "/" + docId;
                          if (docPath === "settings/site") {
                            if (globalThis.__mock.ops.faultMode === "fail_site_write") {
                              throw new Error("Simulated Admin SDK write error");
                            }
                            if (!opts || !Array.isArray(opts.mergeFields)) {
                              throw new Error("NODE_HANDLER_MUST_USE_MERGE_FIELDS");
                            }
                            globalThis.__mock.ops.siteWrites++;
                            globalThis.__mock.ops.lastUpdateMaskKeys = [...opts.mergeFields];
                            const current = globalThis.__mock.store[docPath] || {};
                            const next = { ...current };
                            for (const f of opts.mergeFields) {
                              if (globalThis.__mock.ops.faultMode === "drop_primaryColor" && f === "primaryColor") {
                                continue;
                              }
                              next[f] = JSON.parse(JSON.stringify(data[f]));
                            }
                            globalThis.__mock.store[docPath] = next;
                            return;
                          }
                          if (docPath.startsWith("audit_logs/")) {
                            globalThis.__mock.ops.auditWrites++;
                            globalThis.__mock.store[docPath] = JSON.parse(JSON.stringify(data));
                            return;
                          }
                          throw new Error("UNAUTHORIZED_COLLECTION_WRITE:" + docPath);
                        },
                      }),
                      add: async (data) => {
                        const docId = "auto_" + (++globalThis.__mock.ops.auditWrites);
                        globalThis.__mock.store[colName + "/" + docId] = JSON.parse(JSON.stringify(data));
                        return { id: docId };
                      },
                    }),
                  });
                `,
                loader: "js",
              };
            }
            if (args.path === "seo-ep") {
              return {
                contents: `exports.invalidateNodeSeoCaches = () => { globalThis.__mock.nodeSeoInvalidated++; };`,
                loader: "js",
              };
            }
            return null;
          });
        },
      },
    ],
  });

  const { EventEmitter } = require("events");
  const sandbox = {
    module: { exports: {} },
    exports: {},
    require,
    process,
    Buffer,
    URL,
    Date,
    Math,
    JSON,
    console,
    setTimeout,
    clearTimeout,
    globalThis: null,
    __mock: mockState,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(built.outputFiles[0].text, sandbox);
  const handler = sandbox.module.exports.handleAdminSettingsResetRequest;

  return async function invokeNode({ method = "POST", headers = {}, body = {} }) {
    const req = new EventEmitter();
    req.method = method;
    req.url = "/api/admin/settings/reset";
    req.headers = {};
    for (const [k, v] of Object.entries(headers)) {
      req.headers[k.toLowerCase()] = v;
    }
    const resState = { statusCode: 200, headers: {}, bodyText: "" };
    const res = {
      statusCode: 200,
      setHeader(k, v) { resState.headers[k.toLowerCase()] = v; },
      end(chunk) {
        resState.statusCode = res.statusCode;
        resState.bodyText = chunk ? String(chunk) : "";
      },
    };
    const p = handler(req, res);
    setImmediate(() => {
      if (body !== undefined) {
        req.emit("data", typeof body === "string" ? body : JSON.stringify(body));
      }
      req.emit("end");
    });
    await p;
    return {
      status: resState.statusCode,
      json: async () => (resState.bodyText ? JSON.parse(resState.bodyText) : {}),
    };
  };
}

async function run() {
  const {
    DEFAULT_FILTER_SETTINGS,
    DEFAULT_SITE_SETTINGS,
  } = await (async () => {
    const appRoot = path.resolve(__dirname, "../artifacts/linkcloud");
    const tmp = await esbuild.build({
      entryPoints: [path.join(appRoot, "src/lib/default-site-settings.ts")],
      bundle: true,
      write: false,
      platform: "node",
      format: "cjs",
    });
    const m = { exports: {} };
    vm.runInNewContext(tmp.outputFiles[0].text, { module: m, exports: m.exports });
    return m.exports;
  })();

  const DEFAULT_GROUPS = [
    "identity_branding",
    "hero_footer",
    "homepage_sections",
    "directory_filters",
    "submission_limits",
  ];
  const ALL_GROUPS = [
    ...DEFAULT_GROUPS,
    "seo_defaults",
    "feature_toggles",
  ];

  // ─── 1. Authorization & Validation Tests (CF + Node) ──────────────────────
  const fixtures1 = makeProtectedFixtures();
  const mock1 = createMockDb(fixtures1);
  mock1.cachePurged = 0;
  mock1.robotsInvalidated = 0;
  mock1.nodeSeoInvalidated = 0;

  const cfReset = await buildCloudflareResetHandler(mock1);
  const nodeReset = await buildNodeResetHandler(mock1);

  const postCf = (body, token) =>
    cfReset({
      request: new Request("https://local.test/api/admin/settings/reset", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
      env: {},
    });

  const validBody = (overrides = {}) => ({
    groups: DEFAULT_GROUPS,
    includeSubmissionMode: false,
    confirmationPhrase: "RESTORE DEFAULT SETTINGS",
    operationId: "op_1733530000_ab12cd34",
    ...overrides,
  });

  // Unauthenticated
  const unauthCf = await postCf(validBody(), null);
  const unauthNode = await nodeReset({ body: validBody() });
  check(unauthCf.status === 401 && unauthNode.status === 401, "Unauthenticated request returns 401 on CF and Node");

  // Expired/invalid token
  const expiredCf = await postCf(validBody(), "expired.user.tok");
  const expiredNode = await nodeReset({ headers: { Authorization: "Bearer expired.user.tok" }, body: validBody() });
  check(expiredCf.status === 401 && expiredNode.status === 401, "Expired/invalid token returns 401 on CF and Node");

  // Non-webmaster member
  const memberCf = await postCf(validBody(), "member.user.tok");
  const memberNode = await nodeReset({ headers: { Authorization: "Bearer member.user.tok" }, body: validBody() });
  check(memberCf.status === 403 && memberNode.status === 403, "Non-webmaster user returns 403 on CF and Node");

  // Non-POST method on Node
  const getMethodNode = await nodeReset({ method: "GET", headers: { Authorization: "Bearer webmaster.wm.tok" } });
  check(getMethodNode.status === 405, "GET method rejected with 405 Method Not Allowed");

  // Spoofed role/uid/forbidden keys
  const spoofCf = await postCf(validBody({ role: "webmaster", uid: "wm_uid", wipeAll: true }), "webmaster.wm.tok");
  check(spoofCf.status === 400, "Spoofed identity/forbidden fields rejected with 400");

  // Wrong confirmation phrase (case-sensitive)
  const badPhraseCf = await postCf(validBody({ confirmationPhrase: "restore default settings" }), "webmaster.wm.tok");
  const emptyPhraseNode = await nodeReset({
    headers: { Authorization: "Bearer webmaster.wm.tok" },
    body: validBody({ confirmationPhrase: "" }),
  });
  check(badPhraseCf.status === 400 && emptyPhraseNode.status === 400, "Wrong or empty confirmation phrase rejected with 400");

  // Unknown group / Tier 3 field attempt / empty selection
  const unknownGroupCf = await postCf(validBody({ groups: ["blockedSubmissionEmails"] }), "webmaster.wm.tok");
  const emptySelCf = await postCf(validBody({ groups: [], includeSubmissionMode: false }), "webmaster.wm.tok");
  check(unknownGroupCf.status === 400 && emptySelCf.status === 400, "Unknown/Tier-3 group and empty selection rejected with 400");

  check(
    mock1.ops.siteWrites === 0 && mock1.ops.auditWrites === 0,
    "Zero Firestore mutations executed across all unauthorized/invalid requests"
  );

  // ─── 2. Behavior & Byte-Identical Tier-3 Preservation (Default 30-Key Reset; Opt-Ins & 46 Tier-3 UNCHANGED) ──
  const resDefaultReset = await postCf(validBody(), "webmaster.wm.tok");
  const bodyDefaultReset = await resDefaultReset.json();
  const afterSite2 = mock1.store["settings/site"];

  check(
    resDefaultReset.status === 200 &&
      bodyDefaultReset.success === true &&
      bodyDefaultReset.status === "completed" &&
      bodyDefaultReset.restoredKeys.length === 30 &&
      afterSite2.siteName === DEFAULT_SITE_SETTINGS.siteName &&
      afterSite2.primaryColor === DEFAULT_SITE_SETTINGS.primaryColor &&
      JSON.stringify(afterSite2.themePolicy) === JSON.stringify(DEFAULT_SITE_SETTINGS.themePolicy) &&
      afterSite2.heroSectionEnabled === true &&
      afterSite2.groupNameMaxLength === DEFAULT_SITE_SETTINGS.groupNameMaxLength &&
      afterSite2.maxTagsPerGroup === DEFAULT_SITE_SETTINGS.maxTagsPerGroup &&
      JSON.stringify(afterSite2.filterSettings) === JSON.stringify(DEFAULT_FILTER_SETTINGS) &&
      afterSite2.filterSettings.verifiedFilterEnabled === undefined &&
      afterSite2.metaTitle === "Custom Meta Title" &&
      afterSite2.favoritesEnabled === false &&
      afterSite2.showGroupLocation === false &&
      afterSite2.submissionMode === "public" &&
      mock1.cachePurged === 1 &&
      mock1.robotsInvalidated === 1,
    "Default reset restores 30 keys cleanly, strips filterSettings legacy keys, invalidates caches, and leaves seo_defaults/feature_toggles/submissionMode unchanged"
  );

  // Check byte-identical Tier 3 preservation on settings/site (all 46 keys!) AND all 23 collections
  const origSite = fixtures1["settings/site"];
  const tier3KeysToCheck = [
    "userRegistrationEnabled",
    "googleLoginEnabled",
    "emailLoginEnabled",
    "mobileOtpLoginEnabled",
    "autoApproveGroups",
    "requireGroupLogo",
    "maintenanceMode",
    "maintenanceMessage",
    "blockedSubmissionEmails",
    "submissionsClosedMessage",
    "canonicalUrl",
    "allowIndexing",
    "googleSiteVerification",
    "structuredDataJson",
    "officialContactEmail",
    "supportEmail",
    "supportMobile",
    "whatsappContactNumber",
    "businessAddress",
    "city",
    "district",
    "state",
    "pinCode",
    "country",
    "officialWebsiteUrl",
    "officeHours",
    "showContactEmail",
    "showSupportEmail",
    "showPhoneNumber",
    "showWhatsAppContact",
    "showAddress",
    "showOfficialWebsite",
    "showOfficeHours",
    "showCompleteContactSection",
    "showContactInFooter",
    "showContactOnContactPage",
    "whatsappUrl",
    "telegramUrl",
    "youtubeUrl",
    "instagramUrl",
    "facebookUrl",
    "linkedinUrl",
    "twitterUrl",
    "redditUrl",
    "githubUrl",
    "cloudinarySettings",
  ];
  const alteredTier3 = tier3KeysToCheck.filter(
    (k) => JSON.stringify(afterSite2[k]) !== JSON.stringify(origSite[k])
  );
  const collectionDiff = mock1.assertProtectedCollectionsUntouched(fixtures1);
  check(
    tier3KeysToCheck.length === 46 && alteredTier3.length === 0 && collectionDiff === null,
    "Byte-identical preservation of all 46 Tier 3 fields (incl. auth/registration/maintenance/moderation switches, blockedSubmissionEmails, canonicalUrl, GSC token, contacts, cloudinary) and 23 collections",
    alteredTier3.length ? `altered: ${alteredTier3.join(",")}` : collectionDiff
  );

  // Check audit log entry structure & zero sensitive tokens
  const auditDoc = mock1.store["audit_logs/reset_op_1733530000_ab12cd34"];
  const auditStr = JSON.stringify(auditDoc || {});
  check(
    auditDoc &&
      auditDoc.action === "Settings Restored" &&
      auditDoc.adminUid === "wm_uid" &&
      auditDoc.operationId === "op_1733530000_ab12cd34" &&
      auditDoc.status === "completed" &&
      auditDoc.verificationResult?.passed === true &&
      auditDoc.restoredKeys.length === 30 &&
      auditDoc.skippedKeys.includes("blockedSubmissionEmails") &&
      auditDoc.skippedKeys.includes("maintenanceMode") &&
      auditDoc.skippedKeys.includes("userRegistrationEnabled") &&
      auditDoc.skippedKeys.includes("autoApproveGroups") &&
      auditDoc.skippedKeys.includes("metaTitle") &&
      auditDoc.skippedKeys.includes("favoritesEnabled") &&
      auditDoc.skippedKeys.includes("submissionMode") &&
      !auditStr.includes("webmaster.wm.tok") &&
      !auditStr.includes("password"),
    "Tamper-proof audit_logs entry written with operationId, uid, counts, verificationResult, and zero secrets"
  );

  // ─── 3. Idempotent Replay Test (Same operationId) ─────────────────────────
  const writesBeforeReplay = mock1.ops.siteWrites;
  const auditsBeforeReplay = mock1.ops.auditWrites;
  const replayRes = await postCf(validBody(), "webmaster.wm.tok");
  const replayJson = await replayRes.json();
  check(
    replayRes.status === 200 &&
      replayJson.success === true &&
      replayJson.idempotentReplay === true &&
      replayJson.restoredKeys.length === 30 &&
      mock1.ops.siteWrites === writesBeforeReplay &&
      mock1.ops.auditWrites === auditsBeforeReplay,
    "Idempotent replay with identical operationId returns stored completed summary with ZERO extra DB writes"
  );

  // ─── 4. Opt-In Groups (seo_defaults + feature_toggles) + Opt-In Submission Mode via Node Handler ──
  const optInRes = await nodeReset({
    headers: { Authorization: "Bearer webmaster.wm.tok" },
    body: validBody({
      groups: ALL_GROUPS,
      includeSubmissionMode: true,
      operationId: "op_1733530001_submode01",
    }),
  });
  const optInJson = await optInRes.json();
  const alteredTier3AfterAll = tier3KeysToCheck.filter(
    (k) => JSON.stringify(mock1.store["settings/site"][k]) !== JSON.stringify(origSite[k])
  );
  check(
    optInRes.status === 200 &&
      optInJson.success === true &&
      optInJson.restoredKeys.length === 49 &&
      mock1.store["settings/site"].metaTitle === DEFAULT_SITE_SETTINGS.metaTitle &&
      mock1.store["settings/site"].favoritesEnabled === DEFAULT_SITE_SETTINGS.favoritesEnabled &&
      mock1.store["settings/site"].showGroupLocation === DEFAULT_SITE_SETTINGS.showGroupLocation &&
      mock1.store["settings/site"].submissionMode === "signin" &&
      alteredTier3AfterAll.length === 0 &&
      mock1.nodeSeoInvalidated === 1,
    "Node handler with all opt-ins (seo_defaults + feature_toggles + includeSubmissionMode=true) restores 49 keys while keeping all 46 Tier 3 fields untouched"
  );

  // ─── 5. Partial-Write Failure + Safe Idempotent Retry ──────────────────────
  const fixtures2 = makeProtectedFixtures();
  const mock2 = createMockDb(fixtures2);
  mock2.cachePurged = 0;
  mock2.robotsInvalidated = 0;
  mock2.nodeSeoInvalidated = 0;
  const cfReset2 = await buildCloudflareResetHandler(mock2);

  mock2.ops.faultMode = "drop_primaryColor";
  const partialOpId = "op_1733530002_retry01";
  const partialRes = await cfReset2({
    request: new Request("https://local.test/api/admin/settings/reset", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer webmaster.wm.tok",
      },
      body: JSON.stringify(validBody({ groups: ["identity_branding"], operationId: partialOpId })),
    }),
    env: {},
  });
  const partialJson = await partialRes.json();
  check(
    partialRes.status === 500 &&
      partialJson.success === false &&
      partialJson.status === "partial_failure" &&
      partialJson.failedKeys.includes("primaryColor") &&
      partialJson.restoredKeys.includes("siteName") &&
      !mock2.store[`audit_logs/reset_${partialOpId}`],
    "Partial write failure is detected by re-read verification, never reports success, and allows retry on same operationId"
  );

  // Retry same operationId after fault clears -> completes!
  mock2.ops.faultMode = null;
  const retryRes = await cfReset2({
    request: new Request("https://local.test/api/admin/settings/reset", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer webmaster.wm.tok",
      },
      body: JSON.stringify(validBody({ groups: ["identity_branding"], operationId: partialOpId })),
    }),
    env: {},
  });
  const retryJson = await retryRes.json();
  check(
    retryRes.status === 200 &&
      retryJson.success === true &&
      retryJson.status === "completed" &&
      retryJson.failedKeys.length === 0 &&
      mock2.store["settings/site"].primaryColor === DEFAULT_SITE_SETTINGS.primaryColor &&
      mock2.store[`audit_logs/reset_${partialOpId}`]?.status === "completed",
    "Retrying partial failure with same operationId completes restoration and anchors completion audit log"
  );

  // ─── 6. Site Write Failure & Audit-Log Write Failure Never Fake Success ───
  mock2.ops.faultMode = "fail_site_write";
  const failWriteRes = await cfReset2({
    request: new Request("https://local.test/api/admin/settings/reset", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer webmaster.wm.tok",
      },
      body: JSON.stringify(validBody({ groups: ["hero_footer"], operationId: "op_1733530003_wfail01" })),
    }),
    env: {},
  });
  check(failWriteRes.status === 500, "Firestore write failure returns 500 and never reports success");

  mock2.ops.faultMode = "fail_audit_write";
  const auditFailOpId = "op_1733530004_afail01";
  const auditFailRes = await cfReset2({
    request: new Request("https://local.test/api/admin/settings/reset", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer webmaster.wm.tok",
      },
      body: JSON.stringify(validBody({ groups: ["hero_footer"], operationId: auditFailOpId })),
    }),
    env: {},
  });
  const auditFailJson = await auditFailRes.json();
  check(
    auditFailRes.status === 500 &&
      auditFailJson.success === false &&
      auditFailJson.status === "audit_failed" &&
      auditFailJson.auditWritten === false,
    "Audit-log persistence failure returns 500 status='audit_failed' (never silently masked as success)"
  );

  // ─── 7. UI & Browser Storage Allowlist Invariants ─────────────────────────
  const adminSettingsSrc = fs.readFileSync(
    path.resolve(__dirname, "../artifacts/linkcloud/src/pages/admin-settings.tsx"),
    "utf8"
  );
  const dialogSrc = fs.readFileSync(
    path.resolve(__dirname, "../artifacts/linkcloud/src/components/admin/RestoreDefaultSettingsDialog.tsx"),
    "utf8"
  );
  const restoreBtnMatches = adminSettingsSrc.match(/Restore Default Settings/g) || [];
  const hasClearCall =
    adminSettingsSrc.includes("localStorage.clear") ||
    adminSettingsSrc.includes("sessionStorage.clear") ||
    dialogSrc.includes("localStorage.clear") ||
    dialogSrc.includes("sessionStorage.clear");

  // Simulate allowlisted storage cleanup execution
  const mockStorageMap = new Map([
    ["lc_user_theme_preference", "light"],
    ["saved_email", "wm@linkcloud.example"],
    ["remember_me_email", "wm@linkcloud.example"],
    ["lc_group_draft_u1", '{"name":"Unfinished Group"}'],
    ["dismissed_announcement_ann_1", "1"],
    ["lc_session_districts_v1", '[{"id":"d1"}]'],
  ]);
  const manifestMod = await (async () => {
    const appRoot = path.resolve(__dirname, "../artifacts/linkcloud");
    const tmp = await esbuild.build({
      entryPoints: [path.join(appRoot, "src/lib/reset-manifest.ts")],
      bundle: true,
      write: false,
      platform: "node",
      format: "cjs",
    });
    const m = { exports: {} };
    vm.runInNewContext(tmp.outputFiles[0].text, { module: m, exports: m.exports });
    return m.exports;
  })();

  for (const k of manifestMod.TIER1_ALLOWLISTED_STORAGE_KEYS) {
    mockStorageMap.delete(k);
  }

  const seoDef = manifestMod.RESET_GROUP_DEFINITIONS.find((g) => g.id === "seo_defaults");
  const featDef = manifestMod.RESET_GROUP_DEFINITIONS.find((g) => g.id === "feature_toggles");
  const idDef = manifestMod.RESET_GROUP_DEFINITIONS.find((g) => g.id === "identity_branding");

  check(
    restoreBtnMatches.length === 1 &&
      !hasClearCall &&
      dialogSrc.includes("Restore all Webmaster settings to default?") &&
      manifestMod.SUBMISSION_MODE_OPT_IN_META.label ===
        "Also reset group submission mode to Sign-in required" &&
      dialogSrc.includes("SUBMISSION_MODE_OPT_IN_META.label") &&
      dialogSrc.includes("useState(false)") &&
      dialogSrc.includes("submitLockRef") &&
      dialogSrc.includes("g.defaultSelected") &&
      dialogSrc.includes("group.warning") &&
      idDef?.warning === "Your uploaded logo or favicon will be replaced by the default" &&
      seoDef?.defaultSelected === false &&
      seoDef?.warning === "This changes the title, description and share images that search engines and social apps show." &&
      featDef?.defaultSelected === false &&
      Boolean(featDef?.warning?.includes("visitors can use right now")) &&
      !mockStorageMap.has("lc_user_theme_preference") &&
      mockStorageMap.get("saved_email") === "wm@linkcloud.example" &&
      mockStorageMap.get("lc_group_draft_u1") === '{"name":"Unfinished Group"}' &&
      mockStorageMap.get("dismissed_announcement_ann_1") === "1" &&
      mockStorageMap.get("lc_session_districts_v1") === '[{"id":"d1"}]',
    "UI renders 1 Restore Default Settings button, keeps seo_defaults/feature_toggles/submissionMode unchecked by default with warnings, guards double-submit, never calls storage.clear(), and removes only allowlisted browser keys"
  );

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("Fatal test error:", err);
  process.exit(1);
});
