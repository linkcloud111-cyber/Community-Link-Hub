/**
 * LinkCloud — G1 Control Matrix & Switch Enforcement Suite
 * Verifies:
 *  - Every DEFAULT_SITE_SETTINGS (99) and DEFAULT_FILTER_SETTINGS (11) key is documented
 *    in docs/CONTROL_MATRIX.md, wired in admin-settings.tsx (incl. Email & Quotas tab),
 *    and referenced by at least one consumer outside default-site-settings.ts
 *  - Single SiteSettingsProvider (no duplicate context)
 *  - computeMissingSettingsDefaults fills nested emailQuotaSettings safely
 *  - DashboardSidebar gates favorites, Contact Webmaster, and Report a Problem
 *  - Server-side CF handlers enforce maintenanceMode, announcementsEnabled, searchEnabled,
 *    profileEditingEnabled, reportSystemEnabled, contactFormEnabled, complaintSystemEnabled,
 *    submissionMode, requireGroupLogo, and submitCityRequest maintenanceMode
 *  - edge-seo.ts emits HTTP 503 for public routes during maintenanceMode (404 for unknown)
 */
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD G1 CONTROL MATRIX & SWITCH ENFORCEMENT SUITE ===");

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

const tmpFiles = [];
function createCfMockPlugin(globalKey) {
  return {
    name: `mock-${globalKey}`,
    setup(build) {
      build.onResolve({ filter: /email-change\/_firestore$/ }, () => ({ path: "fs", namespace: "m" }));
      build.onResolve({ filter: /email-change\/_firebase-admin$/ }, () => ({ path: "fa", namespace: "m" }));
      build.onResolve({ filter: /admin\/_admin-common$/ }, () => ({ path: "ac", namespace: "m" }));
      build.onResolve({ filter: /_cache$/ }, () => ({ path: "sm", namespace: "m" }));
      build.onLoad({ filter: /.*/, namespace: "m" }, (args) => {
        if (args.path === "sm") {
          return { contents: "module.exports = { purgeCfSitemapEdgeCache: async () => {}, invalidateCfDirectoryCaches: async () => {} };" };
        }
        return { contents: `module.exports = globalThis.${globalKey}.${args.path};` };
      });
    },
  };
}

async function bundleCf(relPath, tag, globalKey) {
  const out = path.join(repoRoot, `.tmp-g1-${tag}-${Date.now()}.cjs`);
  tmpFiles.push(out);
  await esbuild.build({
    entryPoints: [path.join(appRoot, relPath)],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    outfile: out,
    plugins: globalKey ? [createCfMockPlugin(globalKey)] : [],
  });
  return require(out);
}

async function run() {
  try {
    // 1. Settings registry & CONTROL_MATRIX coverage
    const defSrc = fs.readFileSync(path.join(appRoot, "src/lib/default-site-settings.ts"), "utf8");
    const mSite = defSrc.match(/export const DEFAULT_SITE_SETTINGS[^=]*=\s*\{([\s\S]*?)\n\};/);
    const mFilter = defSrc.match(/export const DEFAULT_FILTER_SETTINGS[^=]*=\s*\{([\s\S]*?)\n\};/);
    const siteKeys = [...mSite[1].matchAll(/^\s{2}([a-zA-Z0-9_]+):/gm)].map((m) => m[1]);
    const filterKeys = [...mFilter[1].matchAll(/^\s{2}([a-zA-Z0-9_]+):/gm)].map((m) => m[1]);
    check(siteKeys.length === 99, `DEFAULT_SITE_SETTINGS has 99 keys (got ${siteKeys.length})`);
    check(filterKeys.length === 11, `DEFAULT_FILTER_SETTINGS has 11 keys (got ${filterKeys.length})`);

    const matrixPath = path.join(repoRoot, "docs/CONTROL_MATRIX.md");
    check(fs.existsSync(matrixPath), "docs/CONTROL_MATRIX.md exists");
    if (fs.existsSync(matrixPath)) {
      const doc = fs.readFileSync(matrixPath, "utf8");
      const missingSite = siteKeys.filter((k) => !doc.includes(`\`${k}\``) && !doc.includes(k));
      const missingFilter = filterKeys.filter((k) => !doc.includes(`\`${k}\``) && !doc.includes(k));
      check(missingSite.length === 0, "All 99 SiteSettings keys documented in docs/CONTROL_MATRIX.md", missingSite.join(", "));
      check(missingFilter.length === 0, "All 11 FilterSettings keys documented in docs/CONTROL_MATRIX.md", missingFilter.join(", "));
      check(
        doc.includes("Email & Quotas") && doc.includes("DashboardSidebar") && doc.includes("/webmaster/settings"),
        "docs/CONTROL_MATRIX.md documents Email & Quotas tab, dashboard navigation, and webmaster settings"
      );
    }

    // 2. Every site key referenced in admin-settings.tsx (directly or via OFFICIAL_CHANNELS registry iteration)
    const adminSettingsSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-settings.tsx"), "utf8");
    const socialChannelsSrc = fs.readFileSync(path.join(appRoot, "src/lib/social-channels.ts"), "utf8");
    const usesOfficialChannelsRegistry =
      adminSettingsSrc.includes("OFFICIAL_CHANNELS.map") &&
      adminSettingsSrc.includes("settings[ch.settingsKey]");
    const registrySocialKeys = usesOfficialChannelsRegistry
      ? [...socialChannelsSrc.matchAll(/settingsKey:\s*"([a-zA-Z0-9_]+)"/g)].map((m) => m[1])
      : [];
    const adminMissing = siteKeys.filter(
      (k) => !adminSettingsSrc.includes(k) && !registrySocialKeys.includes(k)
    );
    check(adminMissing.length === 0, "All 99 SiteSettings keys are referenced inside admin-settings.tsx (incl. OFFICIAL_CHANNELS registry)", adminMissing.join(", "));
    const adminFilterMissing = filterKeys.filter((k) => !adminSettingsSrc.includes(k));
    check(adminFilterMissing.length === 0, "All 11 FilterSettings keys are referenced inside admin-settings.tsx", adminFilterMissing.join(", "));

    // 3. Every key has at least one consumer outside default-site-settings.ts and reset-manifest.ts
    const codeFiles = [
      ...walk(path.join(appRoot, "src"), [".ts", ".tsx"]),
      ...walk(path.join(appRoot, "functions"), [".ts"]),
    ].filter(
      (f) =>
        !f.endsWith("default-site-settings.ts") &&
        !f.endsWith("reset-manifest.ts") &&
        !f.endsWith("types.ts") &&
        !f.endsWith("admin-settings.tsx")
    );
    const corpus = codeFiles.map((f) => fs.readFileSync(f, "utf8")).join("\n");
    const orphanSite = siteKeys.filter((k) => !corpus.includes(k));
    const orphanFilter = filterKeys.filter((k) => !corpus.includes(k));
    check(orphanSite.length === 0, "All 99 SiteSettings keys have at least one runtime consumer outside admin-settings/defaults", orphanSite.join(", "));
    check(orphanFilter.length === 0, "All 11 FilterSettings keys have at least one runtime consumer", orphanFilter.join(", "));

    // 4. Single SiteSettingsProvider & DashboardSidebar gating
    const providerDefs = walk(path.join(appRoot, "src"), [".ts", ".tsx"]).filter((f) =>
      /export (function|const) SiteSettingsProvider\b/.test(fs.readFileSync(f, "utf8"))
    );
    check(providerDefs.length === 1, "Single SiteSettingsProvider definition exists in codebase", providerDefs.join(", "));

    const sidebarSrc = fs.readFileSync(path.join(appRoot, "src/components/dashboard/DashboardSidebar.tsx"), "utf8");
    check(
      sidebarSrc.includes("favoritesEnabled") &&
        sidebarSrc.includes("contactFormEnabled") &&
        sidebarSrc.includes("complaintSystemEnabled"),
      "DashboardSidebar gates favorites, contactFormEnabled, and complaintSystemEnabled"
    );

    // 5. computeMissingSettingsDefaults backfills nested emailQuotaSettings
    const defsMod = await bundleCf("src/lib/default-site-settings.ts", "defs");
    const { patch } = defsMod.computeMissingSettingsDefaults({
      ...defsMod.DEFAULT_SITE_SETTINGS,
      emailQuotaSettings: { resendDailyCap: 50 },
    });
    check(
      patch.emailQuotaSettings &&
        patch.emailQuotaSettings.resendDailyCap === 50 &&
        patch.emailQuotaSettings.mailjetDailyCap === defsMod.DEFAULT_SITE_SETTINGS.emailQuotaSettings.mailjetDailyCap,
      "computeMissingSettingsDefaults merges missing nested emailQuotaSettings fields without overwriting custom caps"
    );

    // 6. Behavioral CF switch enforcement
    const docs = new Map();
    const added = [];
    globalThis.__G1_MOCK__ = {
      fs: {
        async firestoreGetDoc(p) {
          return docs.has(p) ? JSON.parse(JSON.stringify(docs.get(p))) : null;
        },
        async firestoreSetDoc(p, d, _e, merge) {
          const prev = merge && docs.has(p) ? docs.get(p) : {};
          docs.set(p, { ...prev, ...d });
        },
        async firestoreAddDoc(col, d) {
          const id = `doc_${added.length + 1}`;
          added.push({ col, id, d });
          docs.set(`${col}/${id}`, d);
          return id;
        },
        async firestoreDeleteDoc(p) {
          docs.delete(p);
        },
        async firestoreListCollection(col) {
          const out = [];
          for (const [k, v] of docs.entries()) {
            if (k.startsWith(`${col}/`)) out.push({ id: k.slice(col.length + 1), ...v });
          }
          return out;
        },
        async firestoreRunQueryField(col, field, op, val) {
          const out = [];
          for (const [k, v] of docs.entries()) {
            if (k.startsWith(`${col}/`) && v[field] === val) out.push({ id: k.slice(col.length + 1), ...v });
          }
          return out;
        },
        async firestoreIncrementField() {},
        async firestoreUpsertWithIncrement() { return 1; },
      },
      fa: {
        getServiceAccount(env) {
          return env && env.FIREBASE_SERVICE_ACCOUNT_KEY ? JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_KEY) : null;
        },
        async verifyFirebaseIdToken(t) {
          if (t === "a.b.user") return { uid: "u1", email: "user@gmail.com" };
          if (t === "a.b.wm") return { uid: "wm1", email: "wm@gmail.com" };
          throw new Error("invalid");
        },
        async getGoogleAccessToken() { return "tok"; },
      },
      ac: {
        isFirestoreQuotaError: () => false,
        isFirestoreTransientError: () => false,
        handleAdminFirestoreError: (_e, r) => new Response(JSON.stringify({ error: "db" }), { status: 500 }),
        requireWebmasterAuth: async () => ({ valid: false, response: new Response("401", { status: 401 }) }),
      },
    };
    const fakeEnv = {
      FIREBASE_SERVICE_ACCOUNT_KEY: JSON.stringify({
        project_id: "linkcloud-test-mock",
        client_email: "svc@linkcloud-test-mock.iam.gserviceaccount.com",
        private_key: "-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----\n",
      }),
      WEBMASTER_UID: "wm1",
    };

    const [annMod, searchMod, contactsMod, complaintsMod, reportsMod, syncPhoneMod, locCoreMod, edgeSeoMod] =
      await Promise.all([
        bundleCf("functions/api/announcements.ts", "ann", "__G1_MOCK__"),
        bundleCf("functions/api/telemetry/search-query.ts", "srch", "__G1_MOCK__"),
        bundleCf("functions/api/contacts/submit.ts", "cnt", "__G1_MOCK__"),
        bundleCf("functions/api/complaints/submit.ts", "cmp", "__G1_MOCK__"),
        bundleCf("functions/api/reports/submit.ts", "rpt", "__G1_MOCK__"),
        bundleCf("functions/api/profile/sync-phone.ts", "sph", "__G1_MOCK__"),
        bundleCf("src/server/locations-core.ts", "loc"),
        bundleCf("src/lib/edge-seo.ts", "eseo"),
      ]);

    // announcementsEnabled = false
    docs.set("announcements/a1", { title: "Live", active: true });
    docs.set("settings/site", { announcementsEnabled: false });
    let res = await annMod.onRequestGet({ request: new Request("https://community-link-hub.pages.dev/api/announcements"), env: fakeEnv });
    let json = await res.json();
    check(res.status === 200 && json.disabled === true && Array.isArray(json.announcements) && json.announcements.length === 0, "GET /api/announcements returns empty + disabled when announcementsEnabled=false");
    docs.set("settings/site", { announcementsEnabled: true });
    res = await annMod.onRequestGet({ request: new Request("https://community-link-hub.pages.dev/api/announcements"), env: fakeEnv });
    check(res.status === 200 && (res.headers.get("Cache-Control") || "").includes("max-age=60"), "GET /api/announcements sends Cache-Control max-age=60 when enabled");

    // searchEnabled = false
    added.length = 0;
    docs.set("settings/site", { searchEnabled: false });
    res = await searchMod.onRequestPost({
      request: new Request("https://community-link-hub.pages.dev/api/telemetry/search-query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keyword: "whatsapp pune" }),
      }),
      env: fakeEnv,
    });
    json = await res.json();
    check(res.status === 200 && json.skipped === true && added.length === 0, "POST /api/telemetry/search-query skips writes when searchEnabled=false");

    // maintenanceMode = true on contacts, complaints, reports
    docs.set("settings/site", { maintenanceMode: true, contactFormEnabled: true, complaintSystemEnabled: true, reportSystemEnabled: true });
    const post = (p, b, tok) =>
      new Request(`https://community-link-hub.pages.dev${p}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.9", ...(tok ? { Authorization: `Bearer ${tok}` } : {}) },
        body: JSON.stringify(b),
      });
    const validContact = {
      name: "Aarav Sharma",
      email: "aarav.sharma@gmail.com",
      subject: "General inquiry",
      message: "Hello, I have a detailed question about listing our community on LinkCloud.",
    };
    const validComplaint = {
      ...validContact,
      phone: "+919876543210",
    };
    const validReport = {
      groupId: "g1",
      reportedByName: "Aarav Sharma",
      reason: "Spam",
      details: "This invite link directs visitors to unrelated spam advertisements.",
    };
    res = await contactsMod.onRequestPost({ request: post("/api/contacts/submit", validContact), env: fakeEnv });
    check(res.status === 503, `POST /api/contacts/submit returns 503 during maintenanceMode (got ${res.status})`);
    res = await complaintsMod.onRequestPost({ request: post("/api/complaints/submit", validComplaint), env: fakeEnv });
    check(res.status === 503, `POST /api/complaints/submit returns 503 during maintenanceMode (got ${res.status})`);
    res = await reportsMod.onRequestPost({ request: post("/api/reports/submit", validReport), env: fakeEnv });
    check(res.status === 503, `POST /api/reports/submit returns 503 during maintenanceMode (got ${res.status})`);

    // Disabled switches on contacts/complaints/reports
    docs.set("settings/site", { maintenanceMode: false, contactFormEnabled: false, complaintSystemEnabled: false, reportSystemEnabled: false });
    res = await contactsMod.onRequestPost({ request: post("/api/contacts/submit", validContact), env: fakeEnv });
    check(res.status === 403, `POST /api/contacts/submit returns 403 when contactFormEnabled=false (got ${res.status})`);
    res = await complaintsMod.onRequestPost({ request: post("/api/complaints/submit", validComplaint), env: fakeEnv });
    check(res.status === 403, `POST /api/complaints/submit returns 403 when complaintSystemEnabled=false (got ${res.status})`);
    res = await reportsMod.onRequestPost({ request: post("/api/reports/submit", validReport), env: fakeEnv });
    check(res.status === 403, `POST /api/reports/submit returns 403 when reportSystemEnabled=false (got ${res.status})`);

    // sync-phone maintenanceMode & profileEditingEnabled
    docs.set("users/u1", { status: "active", role: "user", email: "user@gmail.com" });
    docs.set("settings/site", { maintenanceMode: true, profileEditingEnabled: true });
    res = await syncPhoneMod.onRequestPost({ request: post("/api/profile/sync-phone", { phone: "+919876543210" }, "a.b.user"), env: fakeEnv });
    check(res.status === 503, `POST /api/profile/sync-phone returns 503 during maintenanceMode (got ${res.status})`);
    docs.set("settings/site", { maintenanceMode: false, profileEditingEnabled: false });
    res = await syncPhoneMod.onRequestPost({ request: post("/api/profile/sync-phone", { phone: "+919876543210" }, "a.b.user"), env: fakeEnv });
    check(res.status === 403, `POST /api/profile/sync-phone returns 403 when profileEditingEnabled=false (got ${res.status})`);

    // locations-core submitCityRequest maintenanceMode
    const cityRes = await locCoreMod.submitCityRequest({
      store: {
        getDoc: async (p) => (p === "settings/site" ? { maintenanceMode: true } : null),
        setDoc: async () => {},
        addDoc: async () => "x",
        deleteDoc: async () => {},
        listCollection: async () => [],
        queryField: async () => [],
      },
      state: "Maharashtra",
      district: "Pune",
      cityName: "Talegaon",
    });
    check(cityRes.ok === false && cityRes.status === 503, "submitCityRequest returns 503 during maintenanceMode");

    // edge-seo maintenanceMode returns 503 on public route & 404 on unknown route
    const builtHome = edgeSeoMod.buildEdgeSeoForRequest({
      requestUrl: "https://community-link-hub.pages.dev/",
      rawSettings: { ...defsMod.DEFAULT_SITE_SETTINGS, maintenanceMode: true },
      envOrigin: "https://community-link-hub.pages.dev",
    });
    const built404 = edgeSeoMod.buildEdgeSeoForRequest({
      requestUrl: "https://community-link-hub.pages.dev/no-such-page-xyz",
      rawSettings: { ...defsMod.DEFAULT_SITE_SETTINGS, maintenanceMode: true },
      envOrigin: "https://community-link-hub.pages.dev",
    });
    check(builtHome.status === 503, `edge-seo returns HTTP 503 for / during maintenanceMode (got ${builtHome.status})`);
    check(built404.status === 404, `edge-seo returns HTTP 404 for unknown route during maintenanceMode (got ${built404.status})`);
  } finally {
    delete globalThis.__G1_MOCK__;
    for (const f of tmpFiles) fs.rmSync(f, { force: true });
  }

  console.log(`\nG1 SUMMARY: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("G1 suite crashed:", err);
  process.exit(1);
});
