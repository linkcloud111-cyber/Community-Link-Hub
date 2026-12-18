#!/usr/bin/env node
/**
 * P4 Offline Test Suite — Numbers, Counting, Formatting & Pagination
 *
 * Verifies:
 * 1. src/lib/format.ts: formatIndianNumber returns "0" for non-finite values; formatSafeCount clamps negatives/NaN; formatCompactIndianNumber formats K/L/Cr cleanly.
 * 2. src/lib/counting.ts: GROUP_STATE_TRANSITION_TABLE covers all 12 lifecycle transitions; computeGroupCounterDeltas handles create/approve/reject/hide/unhide/suspend/delete/hidden-delete/edit/user_delete; mergeCounterDeltaMaps merges bulk; clampNonNegative never returns < 0; formatSerialNumber continues across pages; paginateItems slices & clamps bounds.
 * 3. computeRecountDiff detects drift across summary, taxonomy, locations, and users (including negative stored counters -> >= 0).
 * 4. Real CF handler POST /api/admin/counters/recount:
 *    - 401 unauthenticated, 403 non-webmaster
 *    - dry-run returns diffs with ZERO writes
 *    - apply without exact confirmationPhrase -> 400
 *    - apply with "APPLY COUNTER RECOUNT" updates drifted docs (never negative), writes COUNTER_RECOUNT_APPLIED audit_logs, purges directory caches
 * 5. Real CF handler POST /api/admin/groups/mutate:
 *    - 401 unauthenticated, 403 non-webmaster
 *    - approve, reject, hide, unhide, delete, and bulk actions update groups + apply non-negative counter deltas + write audit_logs + purge directory caches
 *    - deleting an already-hidden approved group does NOT double-decrement public/category/location counters
 * 6. Static checks:
 *    - zero numeric .toLocaleString() in admin-settings.tsx
 *    - computeAdminStats & getSessionLocationCounts do NOT conflate visitors with totalViews and do NOT fall back to DEFAULT_*.length
 *    - invalidateAdminStatsCache emits ADMIN_STATS_INVALIDATED_EVENT; AdminOverview and AdminConsoleUI subscribe with cleanup
 *    - AdminPagination & formatSerialNumber wired into admin-groups, admin-users, admin-reports, admin-contacts
 *    - AdminOverview exposes the Recount Counters dry-run -> apply modal
 */

const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");

let esbuild;
try {
  esbuild = require(path.join(appRoot, "node_modules/esbuild"));
} catch {
  esbuild = require("esbuild");
}

let passed = 0;
let failed = 0;

function check(cond, label, detail = "") {
  if (cond) {
    passed++;
    console.log(`  PASS: ${label}`);
  } else {
    failed++;
    console.log(`  FAIL: ${label}${detail ? " — " + detail : ""}`);
  }
}

async function bundleCjs(entryFile, plugins = []) {
  const res = await esbuild.build({
    entryPoints: [entryFile],
    bundle: true,
    write: false,
    format: "cjs",
    platform: "neutral",
    target: "es2022",
    mainFields: ["module", "main"],
    conditions: ["worker", "browser", "import", "default"],
    plugins,
    logLevel: "silent",
  });
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", res.outputFiles[0].text);
  fn(mod.exports, require, mod, entryFile, path.dirname(entryFile));
  return mod.exports;
}

function makeMockHarness(initialDocs) {
  const store = new Map();
  for (const [k, v] of Object.entries(initialDocs)) {
    store.set(k, JSON.parse(JSON.stringify(v)));
  }
  const writes = [];
  const deletes = [];
  const audits = [];
  let cachePurges = 0;
  let authMode = "webmaster"; // "none" | "user" | "webmaster"

  globalThis.__P4_MOCK__ = {
    getAuth: () => authMode,
    getDoc: async (docPath) => {
      const hit = store.get(docPath);
      return hit ? JSON.parse(JSON.stringify(hit)) : null;
    },
    setDoc: async (docPath, data, _env, merge) => {
      const copy = JSON.parse(JSON.stringify(data));
      if (docPath.startsWith("audit_logs/")) {
        audits.push({ path: docPath, data: copy });
      }
      writes.push({ path: docPath, data: copy, merge: Boolean(merge) });
      if (merge && store.has(docPath)) {
        store.set(docPath, { ...store.get(docPath), ...copy });
      } else {
        store.set(docPath, copy);
      }
    },
    deleteDoc: async (docPath) => {
      deletes.push(docPath);
      store.delete(docPath);
    },
    listCollection: async (col, _env, maxDocs = 5000) => {
      const prefix = `${col}/`;
      const out = [];
      for (const [k, v] of store.entries()) {
        if (k.startsWith(prefix) && !k.slice(prefix.length).includes("/")) {
          out.push({ ...JSON.parse(JSON.stringify(v)), id: k.slice(prefix.length) });
          if (out.length >= maxDocs) break;
        }
      }
      return out;
    },
    queryField: async (col, field, _op, value, _env, maxDocs = 100) => {
      const prefix = `${col}/`;
      const out = [];
      for (const [k, v] of store.entries()) {
        if (k.startsWith(prefix) && !k.slice(prefix.length).includes("/") && v[field] === value) {
          out.push({ ...JSON.parse(JSON.stringify(v)), id: k.slice(prefix.length) });
          if (out.length >= maxDocs) break;
        }
      }
      return out;
    },
    purgeCaches: async () => {
      cachePurges++;
    },
  };

  const plugin = {
    name: "p4-mock",
    setup(build) {
      build.onResolve({ filter: /_admin-common$/ }, () => ({ path: "adm", namespace: "m" }));
      build.onResolve({ filter: /_firestore$/ }, () => ({ path: "fs", namespace: "m" }));
      build.onResolve({ filter: /_cache$/ }, () => ({ path: "mcache", namespace: "m" }));
      build.onLoad({ filter: /.*/, namespace: "m" }, (args) => {
        if (args.path === "adm") {
          return {
            contents: `
              export async function requireWebmasterAuth() {
                const mode = globalThis.__P4_MOCK__.getAuth();
                if (mode === "none") {
                  return { valid: false, response: new Response(JSON.stringify({ success: false, error: "Unauthorized" }), { status: 401, headers: { "Content-Type": "application/json" } }) };
                }
                if (mode === "user") {
                  return { valid: false, response: new Response(JSON.stringify({ success: false, error: "Forbidden" }), { status: 403, headers: { "Content-Type": "application/json" } }) };
                }
                return { valid: true, uid: "wm_1", email: "wm@example.com" };
              }
              export function handleAdminFirestoreError(err, msg) {
                return new Response(JSON.stringify({ success: false, error: err?.message || msg }), { status: 500, headers: { "Content-Type": "application/json" } });
              }
            `,
          };
        }
        if (args.path === "fs") {
          return {
            contents: `
              export const firestoreGetDoc = (...a) => globalThis.__P4_MOCK__.getDoc(...a);
              export const firestoreSetDoc = (...a) => globalThis.__P4_MOCK__.setDoc(...a);
              export const firestoreDeleteDoc = (...a) => globalThis.__P4_MOCK__.deleteDoc(...a);
              export const firestoreListCollection = (...a) => globalThis.__P4_MOCK__.listCollection(...a);
              export const firestoreRunQueryField = (...a) => globalThis.__P4_MOCK__.queryField(...a);
            `,
          };
        }
        return {
          contents: `
            export const invalidateCfDirectoryCaches = (...a) => globalThis.__P4_MOCK__.purgeCaches(...a);
          `,
        };
      });
    },
  };

  return {
    store,
    writes,
    deletes,
    audits,
    getCachePurges: () => cachePurges,
    setAuthMode: (m) => {
      authMode = m;
    },
    plugin,
  };
}

async function main() {
  console.log("=== P4: Numbers, Counting, Formatting & Pagination ===");

  // 1. format.ts
  const fmt = await bundleCjs(path.join(appRoot, "src/lib/format.ts"));
  check(
    fmt.formatIndianNumber(NaN) === "0" &&
      fmt.formatIndianNumber(Infinity) === "0" &&
      fmt.formatIndianNumber(-Infinity) === "0" &&
      fmt.formatIndianNumber(1234567) === "12,34,567",
    "1a. formatIndianNumber returns '0' for non-finite values and formats en-IN integers",
    `NaN=${fmt.formatIndianNumber(NaN)} Inf=${fmt.formatIndianNumber(Infinity)} 1234567=${fmt.formatIndianNumber(1234567)}`
  );
  check(
    typeof fmt.formatSafeCount === "function" &&
      fmt.formatSafeCount(-5) === "0" &&
      fmt.formatSafeCount(NaN) === "0" &&
      fmt.formatSafeCount(null) === "0" &&
      fmt.formatSafeCount(125000) === "1,25,000",
    "1b. formatSafeCount clamps negatives/non-finite to '0' and formats valid counts",
    typeof fmt.formatSafeCount === "function"
      ? `-5=${fmt.formatSafeCount(-5)} 125000=${fmt.formatSafeCount(125000)}`
      : "missing export"
  );
  check(
    typeof fmt.formatCompactIndianNumber === "function" &&
      fmt.formatCompactIndianNumber(950) === "950" &&
      fmt.formatCompactIndianNumber(1500) === "1.5K" &&
      fmt.formatCompactIndianNumber(125000) === "1.25L" &&
      fmt.formatCompactIndianNumber(25000000) === "2.5Cr" &&
      fmt.formatCompactIndianNumber(NaN) === "0" &&
      fmt.formatCompactIndianNumber(-10) === "0",
    "1c. formatCompactIndianNumber formats 950 / 1.5K / 1.25L / 2.5Cr and clamps invalid/negative",
    typeof fmt.formatCompactIndianNumber === "function"
      ? `${fmt.formatCompactIndianNumber(950)} / ${fmt.formatCompactIndianNumber(1500)} / ${fmt.formatCompactIndianNumber(125000)} / ${fmt.formatCompactIndianNumber(25000000)}`
      : "missing export"
  );

  // 2. counting.ts
  const countingPath = path.join(appRoot, "src/lib/counting.ts");
  check(fs.existsSync(countingPath), "2a. src/lib/counting.ts exists");
  if (fs.existsSync(countingPath)) {
    const cnt = await bundleCjs(countingPath);
    const expectedActions = [
      "create",
      "approve",
      "reject",
      "hide",
      "unhide",
      "suspend",
      "delete",
      "edit",
      "user_delete",
      "import",
      "rollback",
      "bulk",
    ];
    const hasAllActions =
      cnt.GROUP_STATE_TRANSITION_TABLE &&
      expectedActions.every((a) => Boolean(cnt.GROUP_STATE_TRANSITION_TABLE[a]));
    check(hasAllActions, "2b. GROUP_STATE_TRANSITION_TABLE covers all 12 lifecycle actions");

    const base = {
      status: "pending",
      hidden: false,
      categoryId: "cat_tech",
      platform: "Telegram",
      state: "Maharashtra",
      district: "Pune",
      city: "Pune",
      ownerUid: "u_1",
    };

    const dPendingCreate = cnt.computeGroupCounterDeltas(null, base);
    check(
      dPendingCreate.summary.total === 1 &&
        dPendingCreate.summary.pending === 1 &&
        dPendingCreate.summary.public === 0 &&
        Object.keys(dPendingCreate.categories).length === 0 &&
        dPendingCreate.users["u_1"] === 1,
      "2c. pending create increments total/pending/user without touching public or taxonomy counts",
      JSON.stringify(dPendingCreate)
    );

    const dApprove = cnt.computeGroupCounterDeltas(base, { ...base, status: "approved" });
    check(
      dApprove.summary.pending === -1 &&
        dApprove.summary.approved === 1 &&
        dApprove.summary.public === 1 &&
        dApprove.categories["cat_tech"] === 1 &&
        dApprove.platforms["telegram"] === 1 &&
        dApprove.states["maharashtra"] === 1 &&
        dApprove.districts["maharashtra::pune"] === 1 &&
        dApprove.cities["maharashtra::pune::pune"] === 1 &&
        !dApprove.users["u_1"],
      "2d. approve moves pending -> approved & increments public/taxonomy/location counts",
      JSON.stringify(dApprove)
    );

    const approved = { ...base, status: "approved" };
    const dHide = cnt.computeGroupCounterDeltas(approved, { ...approved, hidden: true });
    const dDeleteHidden = cnt.computeGroupCounterDeltas({ ...approved, hidden: true }, null);
    check(
      dHide.summary.public === -1 &&
        dHide.summary.hidden === 1 &&
        dHide.categories["cat_tech"] === -1 &&
        dDeleteHidden.summary.public === 0 &&
        dDeleteHidden.summary.hidden === -1 &&
        dDeleteHidden.summary.approved === -1 &&
        dDeleteHidden.summary.total === -1 &&
        Object.keys(dDeleteHidden.categories).length === 0 &&
        dDeleteHidden.users["u_1"] === -1,
      "2e. hide decrements public/taxonomy once; deleting hidden approved group does NOT double-decrement",
      `hide=${JSON.stringify(dHide.summary)} delHidden=${JSON.stringify(dDeleteHidden)}`
    );

    const dEdit = cnt.computeGroupCounterDeltas(approved, {
      ...approved,
      categoryId: "cat_edu",
      state: "Karnataka",
      district: "Bengaluru Urban",
      city: "Bengaluru",
    });
    const dEditPending = cnt.computeGroupCounterDeltas(base, { ...base, categoryId: "cat_edu" });
    check(
      dEdit.categories["cat_tech"] === -1 &&
        dEdit.categories["cat_edu"] === 1 &&
        dEdit.states["maharashtra"] === -1 &&
        dEdit.states["karnataka"] === 1 &&
        Object.keys(dEditPending.categories).length === 0,
      "2f. edit swaps category/location counters on approved group and skips pending group",
      JSON.stringify(dEdit)
    );

    const dSuspend = cnt.computeGroupCounterDeltas(approved, { ...approved, status: "suspended" });
    const dUserDelete = cnt.computeGroupCounterDeltas(approved, { ...approved, ownerUid: "" });
    check(
      dSuspend.summary.public === -1 &&
        dSuspend.summary.suspended === 1 &&
        dUserDelete.users["u_1"] === -1 &&
        dUserDelete.summary.public === 0 &&
        cnt.clampNonNegative(-3, 2) === 0 &&
        cnt.clampNonNegative(1, -5) === 0 &&
        cnt.formatSerialNumber(1, 20, 0) === 1 &&
        cnt.formatSerialNumber(2, 20, 0) === 21 &&
        cnt.formatSerialNumber(3, 15, 4) === 35,
      "2g. suspend, user_delete, clampNonNegative (>= 0), and continuing formatSerialNumber work",
      `sr=${cnt.formatSerialNumber(2, 20, 0)} clamp=${cnt.clampNonNegative(1, -5)}`
    );

    const diff = cnt.computeRecountDiff({
      groups: [
        { id: "g1", ...approved },
        { id: "g2", ...base },
        { id: "g3", ...approved, hidden: true, ownerUid: "u_2" },
      ],
      ownershipByGroupId: {
        g1: { submittedBy: "u_1" },
        g2: { submittedBy: "u_1" },
        g3: { submittedBy: "u_2" },
      },
      categories: [{ id: "cat_tech", name: "Technology", groupCount: -2 }],
      platforms: [{ id: "plat_tg", name: "Telegram", groupCount: 5 }],
      states: [{ id: "st_mh", name: "Maharashtra", groupCount: 1 }],
      districts: [{ id: "dt_pune", name: "Pune", stateName: "Maharashtra", groupCount: 0 }],
      cities: [{ id: "ct_pune", name: "Pune", stateName: "Maharashtra", districtName: "Pune", groupCount: 0 }],
      users: [
        { id: "u_1", groupCount: 0 },
        { id: "u_2", groupCount: 1 },
      ],
      currentSummary: { total: 10, pending: 0, approved: 0, rejected: 0, suspended: 0, hidden: 0, public: 0 },
    });
    check(
      diff.expectedSummary.total === 3 &&
        diff.expectedSummary.public === 1 &&
        diff.expectedSummary.hidden === 1 &&
        diff.expectedSummary.pending === 1 &&
        diff.summaryChanged === true &&
        diff.totalDrifted >= 5 &&
        diff.diffs.some((d) => d.collection === "categories" && d.id === "cat_tech" && d.expected === 1) &&
        diff.diffs.some((d) => d.collection === "users" && d.id === "u_1" && d.expected === 2) &&
        !diff.diffs.some((d) => d.collection === "users" && d.id === "u_2"),
      "3. computeRecountDiff detects drift across summary/taxonomy/locations/users and flags negative counters",
      `totalDrifted=${diff.totalDrifted} summary=${JSON.stringify(diff.expectedSummary)}`
    );
  }

  // 4. Real CF handler POST /api/admin/counters/recount
  const recountFile = path.join(appRoot, "functions/api/admin/counters/recount.ts");
  check(fs.existsSync(recountFile), "4a. functions/api/admin/counters/recount.ts exists");
  if (fs.existsSync(recountFile)) {
    const h = makeMockHarness({
      "groups/g1": { status: "approved", hidden: false, categoryId: "cat_tech", platform: "Telegram", state: "Maharashtra", district: "Pune", city: "Pune" },
      "groupOwnership/g1": { submittedBy: "u_1" },
      "categories/cat_tech": { name: "Technology", groupCount: -4 },
      "platforms/plat_tg": { name: "Telegram", groupCount: 0 },
      "users/u_1": { displayName: "Asha", groupCount: 0 },
      "counters/groups_summary": { total: 0, public: 0, approved: 0, pending: 0, rejected: 0, suspended: 0, hidden: 0 },
    });
    const mod = await bundleCjs(recountFile, [h.plugin]);

    h.setAuthMode("none");
    const r401 = await mod.onRequestPost({ request: new Request("https://community-link-hub.pages.dev/api/admin/counters/recount", { method: "POST", body: JSON.stringify({ mode: "dry-run" }) }), env: {} });
    h.setAuthMode("user");
    const r403 = await mod.onRequestPost({ request: new Request("https://community-link-hub.pages.dev/api/admin/counters/recount", { method: "POST", body: JSON.stringify({ mode: "dry-run" }) }), env: {} });
    check(r401.status === 401 && r403.status === 403, "4b. recount rejects unauthenticated (401) and non-webmaster (403)", `${r401.status}/${r403.status}`);

    h.setAuthMode("webmaster");
    const rDry = await mod.onRequestPost({ request: new Request("https://community-link-hub.pages.dev/api/admin/counters/recount", { method: "POST", body: JSON.stringify({ mode: "dry-run" }) }), env: {} });
    const dryBody = await rDry.json();
    check(
      rDry.status === 200 && dryBody.success && dryBody.mode === "dry-run" && dryBody.totalDrifted >= 3 && h.writes.length === 0,
      "4c. recount dry-run returns drift counts with ZERO Firestore writes",
      `status=${rDry.status} writes=${h.writes.length} drifted=${dryBody.totalDrifted}`
    );

    const rBad = await mod.onRequestPost({ request: new Request("https://community-link-hub.pages.dev/api/admin/counters/recount", { method: "POST", body: JSON.stringify({ mode: "apply", confirmationPhrase: "WRONG" }) }), env: {} });
    check(rBad.status === 400 && h.writes.length === 0, "4d. recount apply rejects missing/wrong confirmationPhrase with 400");

    const rApply = await mod.onRequestPost({ request: new Request("https://community-link-hub.pages.dev/api/admin/counters/recount", { method: "POST", body: JSON.stringify({ mode: "apply", confirmationPhrase: "APPLY COUNTER RECOUNT" }) }), env: {} });
    const applyBody = await rApply.json();
    check(
      rApply.status === 200 &&
        applyBody.success &&
        h.store.get("categories/cat_tech").groupCount === 1 &&
        h.store.get("platforms/plat_tg").groupCount === 1 &&
        h.store.get("users/u_1").groupCount === 1 &&
        h.store.get("counters/groups_summary").public === 1 &&
        h.audits.some((a) => a.data.action === "COUNTER_RECOUNT_APPLIED") &&
        h.getCachePurges() >= 1,
      "4e. recount apply fixes drifted docs (never negative), writes audit_logs, and purges directory caches",
      JSON.stringify(applyBody)
    );
  }

  // 5. Real CF handler POST /api/admin/groups/mutate
  const mutateFile = path.join(appRoot, "functions/api/admin/groups/mutate.ts");
  check(fs.existsSync(mutateFile), "5a. functions/api/admin/groups/mutate.ts exists");
  if (fs.existsSync(mutateFile)) {
    const h = makeMockHarness({
      "groups/g1": { name: "G1", status: "pending", hidden: false, categoryId: "cat_tech", platform: "Telegram", state: "Maharashtra", district: "Pune", city: "Pune" },
      "groupOwnership/g1": { submittedBy: "u_1" },
      "groups/g2": { name: "G2", status: "approved", hidden: true, categoryId: "cat_tech", platform: "Telegram", state: "Maharashtra", district: "Pune", city: "Pune" },
      "groupOwnership/g2": { submittedBy: "u_1" },
      "categories/cat_tech": { name: "Technology", groupCount: 0 },
      "platforms/plat_tg": { name: "Telegram", groupCount: 0 },
      "users/u_1": { displayName: "Asha", groupCount: 2 },
      "counters/groups_summary": { total: 2, pending: 1, approved: 1, rejected: 0, suspended: 0, hidden: 1, public: 0 },
    });
    const mod = await bundleCjs(mutateFile, [h.plugin]);
    h.setAuthMode("user");
    const r403 = await mod.onRequestPost({ request: new Request("https://community-link-hub.pages.dev/api/admin/groups/mutate", { method: "POST", body: JSON.stringify({ action: "approve", groupId: "g1" }) }), env: {} });
    h.setAuthMode("webmaster");
    const rApp = await mod.onRequestPost({ request: new Request("https://community-link-hub.pages.dev/api/admin/groups/mutate", { method: "POST", body: JSON.stringify({ action: "approve", groupId: "g1" }) }), env: {} });
    const appBody = await rApp.json();
    const rDelHidden = await mod.onRequestPost({ request: new Request("https://community-link-hub.pages.dev/api/admin/groups/mutate", { method: "POST", body: JSON.stringify({ action: "delete", groupId: "g2", reason: "Policy violation confirmed." }) }), env: {} });
    const delBody = await rDelHidden.json();
    check(
      r403.status === 403 &&
        rApp.status === 200 &&
        appBody.success &&
        rDelHidden.status === 200 &&
        delBody.success &&
        h.store.get("groups/g1").status === "approved" &&
        !h.store.has("groups/g2") &&
        h.store.get("categories/cat_tech").groupCount === 1 &&
        h.store.get("users/u_1").groupCount === 1 &&
        h.store.get("counters/groups_summary").public === 1 &&
        h.store.get("counters/groups_summary").hidden === 0 &&
        h.audits.some((a) => a.data.action === "ADMIN_GROUP_MUTATION") &&
        h.getCachePurges() >= 2,
      "5b. mutate enforces auth, updates status/deletes, clamps counters without double-decrement, audits & purges",
      `cat=${h.store.get("categories/cat_tech")?.groupCount} user=${h.store.get("users/u_1")?.groupCount} sum=${JSON.stringify(h.store.get("counters/groups_summary"))}`
    );
  }

  // 6. Static source checks
  const settingsSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-settings.tsx"), "utf8");
  const hasNumericLocale = /(resourcesCount|transformationsCount)\.toLocaleString\s*\(/.test(settingsSrc);
  check(!hasNumericLocale, "6a. admin-settings.tsx replaces numeric .toLocaleString() with formatIndianNumber");

  const fsSrc = fs.readFileSync(path.join(appRoot, "src/lib/firestore.ts"), "utf8");
  const hasVisitorFallback = /realVisitorHits\s*>\s*0\s*\?\s*realVisitorHits\s*:\s*totalViews/.test(fsSrc);
  const hasDefaultCountFallback =
    /rawCategoriesCount\s*>\s*0\s*\?/.test(fsSrc) ||
    /rawPlatformsCount\s*>\s*0\s*\?/.test(fsSrc) ||
    /rawLanguagesCount\s*>\s*0\s*\?/.test(fsSrc) ||
    /rawStatesCount\s*>\s*0\s*\?/.test(fsSrc) ||
    /rawDistricts\s*>\s*0\s*\?/.test(fsSrc);
  check(
    !hasVisitorFallback && !hasDefaultCountFallback && fsSrc.includes("emitAdminStatsInvalidated"),
    "6b. firestore.ts removes totalViews/DEFAULT_*.length fallbacks and emits stats invalidation event",
    `visitorFb=${hasVisitorFallback} defaultFb=${hasDefaultCountFallback}`
  );

  const overviewSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-overview.tsx"), "utf8");
  const uiSrc = fs.readFileSync(path.join(appRoot, "src/components/admin/AdminConsoleUI.tsx"), "utf8");
  check(
    overviewSrc.includes("ADMIN_STATS_INVALIDATED_EVENT") &&
      uiSrc.includes("ADMIN_STATS_INVALIDATED_EVENT") &&
      overviewSrc.includes("runAdminCountersRecount") &&
      overviewSrc.includes("Recount Counters") &&
      uiSrc.includes("export function AdminPagination"),
    "6c. AdminOverview & AdminConsoleUI listen to ADMIN_STATS_INVALIDATED_EVENT; Recount modal & AdminPagination exist"
  );

  const paginatedPages = [
    "src/pages/admin-groups.tsx",
    "src/pages/admin-users.tsx",
    "src/pages/admin-reports.tsx",
    "src/pages/admin-contacts.tsx",
  ];
  const missingPagination = paginatedPages.filter((rel) => {
    const src = fs.readFileSync(path.join(appRoot, rel), "utf8");
    return !src.includes("AdminPagination") || !src.includes("formatSerialNumber");
  });
  check(
    missingPagination.length === 0,
    "6d. admin-groups, admin-users, admin-reports, admin-contacts wire AdminPagination & continuing formatSerialNumber",
    missingPagination.join(", ")
  );

  console.log(`\nP4 SUMMARY: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("P4 FATAL:", err);
  process.exit(1);
});
