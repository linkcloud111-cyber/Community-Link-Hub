#!/usr/bin/env node
/**
 * P2 Offline Test Suite — Submission & Ownership Details Security
 *
 * Verifies:
 * 1. group-detail.tsx NEVER uses `isOwner || isWebmasterUser` for private ownership rendering and contains NO "Owner Access" badge.
 * 2. group-validation.ts exports GROUP_OWNERSHIP_FIELD_KEYS, PUBLIC_GROUP_ALLOWLIST_KEYS, and toPublicGroupDto (strict allowlist).
 * 3. toPublicGroupDto strips ALL ownership fields (submittedBy, submittedByName, submittedByEmail, submittedByPhone, submitterUid, userId, ownerId, ownerUid, authorName, authorAccountUid, authorFirebaseUid) and arbitrary unknown keys.
 * 4. buildSubmissionDocuments NEVER writes submittedBy (or any ownership key) onto groupDoc for user OR visitor submissions, while writing full ownership to ownershipDoc.
 * 5. firestore.ts sanitizePublicGroup NEVER bypasses stripping for the current owner UID, and fetchApprovedGroupsBundle does not cache unsanitized raw docs.
 * 6. Real GET /api/groups/detail CF handler returns:
 *    - public visitor (approved group): allowlisted DTO only, viewerRole="public", zero ownership keys
 *    - public visitor (pending group): 403 restricted
 *    - non-owner signed-in user (approved group): allowlisted DTO only, zero ownership keys
 *    - non-owner signed-in user (pending group): 403 restricted
 *    - verified owner (approved & pending group): allowlisted DTO + isOwner=true, viewerRole="owner", NO ownership object, NO Submitter UID/email/name
 *    - verified webmaster: allowlisted DTO + viewerRole="webmaster" + ownership object with submittedBy/name/email
 *    - invalid Bearer token: 401
 * 7. Real POST /api/admin/groups/migrate-ownership CF handler:
 *    - unauthenticated -> 401, non-webmaster -> 403
 *    - dry-run reports counts without mutating any doc or exposing raw emails
 *    - apply without exact confirmationPhrase -> 400
 *    - apply with exact confirmationPhrase backfills missing groupOwnership/{id} FIRST, deletes all legacy ownership fields from groups/{id}, writes audit_logs, and purges directory caches
 * 8. Edge HTML middleware & public bootstrap snapshot NEVER leak ownership fields even when a legacy group doc contains them.
 * 9. User deletion & media ownership handlers query groupOwnership (not only groups.submittedBy) and do not write submittedByName/submittedByEmail back onto groups/{id}.
 * 10. dashboard-edit.tsx checks ownership without relying solely on stripped group.submittedBy.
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

const OWNERSHIP_KEYS = [
  "submittedBy",
  "submittedByName",
  "submittedByEmail",
  "submittedByPhone",
  "submitterUid",
  "userId",
  "ownerId",
  "ownerUid",
  "authorName",
  "authorAccountUid",
  "authorFirebaseUid",
];

async function main() {
  console.log("=== P2: Submission & Ownership Details Security ===");

  // 1. UI source check: group-detail.tsx
  const detailSrc = fs.readFileSync(path.join(appRoot, "src/pages/group-detail.tsx"), "utf8");
  const hasOwnerBadge = /Owner Access/.test(detailSrc);
  const hasOwnerOrWmPrivate = /canSeePrivateDetails\s*=\s*isOwner\s*\|\|\s*isWebmasterUser/.test(detailSrc);
  check(
    !hasOwnerBadge && !hasOwnerOrWmPrivate,
    "1. group-detail.tsx removes 'Owner Access' badge and restricts ownership panel strictly to webmaster",
    `hasOwnerBadge=${hasOwnerBadge}, hasOwnerOrWmPrivate=${hasOwnerOrWmPrivate}`
  );

  // 2 & 3. group-validation.ts allowlist DTO
  const gv = await bundleCjs(path.join(appRoot, "src/lib/group-validation.ts"));
  const hasExports =
    Array.isArray(gv.GROUP_OWNERSHIP_FIELD_KEYS) &&
    Array.isArray(gv.PUBLIC_GROUP_ALLOWLIST_KEYS) &&
    typeof gv.toPublicGroupDto === "function";
  check(
    hasExports,
    "2. group-validation.ts exports GROUP_OWNERSHIP_FIELD_KEYS, PUBLIC_GROUP_ALLOWLIST_KEYS, and toPublicGroupDto"
  );

  if (hasExports) {
    const dirty = {
      id: "grp_1",
      name: "Pune Coders",
      platform: "Telegram",
      description: "A moderated coding community in Pune.",
      status: "approved",
      hidden: false,
      tags: ["coding"],
      joinUrl: "https://t.me/punecoders",
      submittedBy: "uid_secret_1",
      submittedByName: "Secret Person",
      submittedByEmail: "secret@example.com",
      submittedByPhone: "+919876543210",
      submitterUid: "uid_secret_1",
      userId: "uid_secret_1",
      ownerId: "uid_secret_1",
      ownerUid: "uid_secret_1",
      authorName: "Secret Person",
      authorAccountUid: "linkcloud101",
      authorFirebaseUid: "uid_secret_1",
      internalAdminNote: "flagged-secret",
      randomUnknownField: "should-not-leak",
    };
    const dto = gv.toPublicGroupDto(dirty);
    const leakedKeys = [...OWNERSHIP_KEYS, "internalAdminNote", "randomUnknownField"].filter(
      (k) => k in dto && dto[k] !== undefined
    );
    check(
      leakedKeys.length === 0 && dto.id === "grp_1" && dto.name === "Pune Coders",
      "3. toPublicGroupDto strips every ownership key and unknown key via strict allowlist",
      `leaked=${JSON.stringify(leakedKeys)}`
    );
  } else {
    check(false, "3. toPublicGroupDto strips every ownership key (missing export)");
  }

  // 4. buildSubmissionDocuments never writes ownership keys onto groupDoc
  const validated = {
    name: "Jaipur Tech",
    tagline: "Tech community",
    platform: "Telegram",
    categoryId: "tech",
    categoryName: "Technology",
    contentType: "Community",
    logoUrl: "",
    description: "Moderated local technology community in Jaipur.",
    language: "English",
    state: "Rajasthan",
    district: "Jaipur",
    city: "Jaipur",
    rules: "Be kind.",
    minimumAge: "All Ages",
    tags: ["tech"],
    joinUrl: "https://t.me/jaipurtech",
  };
  const userSub = gv.buildSubmissionDocuments({
    groupId: "g_user",
    validated,
    submitterType: "user",
    submittedByUid: "uid_member_42",
    submitterName: "Member User",
    submitterEmail: "member42@example.com",
    publicContactPhone: "",
    status: "pending",
    timestampValue: "2026-01-01T00:00:00.000Z",
  });
  const visSub = gv.buildSubmissionDocuments({
    groupId: "g_vis",
    validated,
    submitterType: "visitor",
    submittedByUid: "",
    submitterName: "Visitor User",
    submitterEmail: "visitor@example.com",
    publicContactPhone: "",
    status: "pending",
    timestampValue: "2026-01-01T00:00:00.000Z",
  });
  const userLeaked = OWNERSHIP_KEYS.filter((k) => k in userSub.groupDoc);
  const visLeaked = OWNERSHIP_KEYS.filter((k) => k in visSub.groupDoc);
  check(
    userLeaked.length === 0 &&
      visLeaked.length === 0 &&
      userSub.ownershipDoc.submittedBy === "uid_member_42" &&
      userSub.ownershipDoc.submittedByEmail === "member42@example.com" &&
      visSub.ownershipDoc.submittedByEmail === "visitor@example.com",
    "4. buildSubmissionDocuments omits all ownership keys from groupDoc and isolates them in ownershipDoc",
    `userLeaked=${JSON.stringify(userLeaked)}, visLeaked=${JSON.stringify(visLeaked)}`
  );

  // 5. firestore.ts sanitizePublicGroup
  const fsSrc = fs.readFileSync(path.join(appRoot, "src/lib/firestore.ts"), "utf8");
  const sanitizeMatch = fsSrc.match(/export function sanitizePublicGroup[\s\S]{0,600}?\n\}/);
  const sanitizeBody = sanitizeMatch ? sanitizeMatch[0] : "";
  const bypassesForOwner = /getGroupOwnerUid[\s\S]{0,60}currentUid[\s\S]{0,60}return group/.test(sanitizeBody);
  const usesAllowlist = sanitizeBody.includes("toPublicGroupDto");
  const cachesRawUnsanitized = /const result = \{ data: sortedPublic, raw: rawDocs \}/.test(fsSrc);
  check(
    !bypassesForOwner && usesAllowlist && !cachesRawUnsanitized,
    "5. sanitizePublicGroup uses toPublicGroupDto with no owner bypass, and fetchApprovedGroupsBundle caches sanitized docs only",
    `bypassesForOwner=${bypassesForOwner}, usesAllowlist=${usesAllowlist}, cachesRaw=${cachesRawUnsanitized}`
  );

  // 6. Real GET /api/groups/detail CF handler
  const detailFnPath = path.join(appRoot, "functions/api/groups/detail.ts");
  if (!fs.existsSync(detailFnPath)) {
    check(false, "6. functions/api/groups/detail.ts exists and enforces role-scoped DTOs");
  } else {
    const mockDb = new Map();
    mockDb.set("settings/site", { publicDirectoryEnabled: true });
    mockDb.set("groups/g_approved", {
      id: "g_approved",
      name: "Open Group",
      platform: "Telegram",
      description: "Public approved group.",
      status: "approved",
      hidden: false,
      submittedBy: "uid_owner_1",
      submittedByName: "Owner Name",
      submittedByEmail: "owner@example.com",
      submittedByPhone: "+919999999999",
      ownerId: "uid_owner_1",
    });
    mockDb.set("groupOwnership/g_approved", {
      groupId: "g_approved",
      submittedBy: "uid_owner_1",
      submittedByName: "Owner Name",
      submittedByEmail: "owner@example.com",
      submitterType: "user",
    });
    mockDb.set("groups/g_pending", {
      id: "g_pending",
      name: "Pending New Group",
      platform: "Telegram",
      description: "Pending group without submittedBy on group doc.",
      status: "pending",
      hidden: false,
    });
    mockDb.set("groupOwnership/g_pending", {
      groupId: "g_pending",
      submittedBy: "uid_owner_1",
      submittedByName: "Owner Name",
      submittedByEmail: "owner@example.com",
      submitterType: "user",
    });
    mockDb.set("users/uid_wm", { role: "webmaster" });
    mockDb.set("users/uid_owner_1", { role: "user" });
    mockDb.set("users/uid_other", { role: "user" });
    globalThis.__P2_DB__ = mockDb;

    const detailMod = await bundleCjs(detailFnPath, [
      {
        name: "p2-detail-stub",
        setup(build) {
          build.onResolve({ filter: /_firebase-admin$/ }, () => ({ path: "fa", namespace: "p2" }));
          build.onResolve({ filter: /_firestore$/ }, () => ({ path: "fs", namespace: "p2" }));
          build.onLoad({ filter: /^fa$/, namespace: "p2" }, () => ({
            contents: `
              export function getServiceAccount() { return { project_id: "linkcloud-5bb2f" }; }
              export async function verifyFirebaseIdToken(tok) {
                if (tok === "a.owner.c") return { uid: "uid_owner_1", email: "owner@example.com" };
                if (tok === "a.other.c") return { uid: "uid_other", email: "other@example.com" };
                if (tok === "a.wm.c") return { uid: "uid_wm", email: "wm@example.com" };
                throw new Error("bad token");
              }
            `,
            loader: "js",
          }));
          build.onLoad({ filter: /^fs$/, namespace: "p2" }, () => ({
            contents: `
              export async function firestoreGetDoc(p) { return globalThis.__P2_DB__.get(p) || null; }
            `,
            loader: "js",
          }));
        },
      },
    ]);

    const callDetail = async (id, tok) => {
      const headers = tok ? { Authorization: `Bearer ${tok}` } : {};
      const res = await detailMod.onRequestGet({
        request: new Request(`https://community-link-hub.pages.dev/api/groups/detail?id=${id}`, { headers }),
        env: {},
      });
      return { status: res.status, cc: res.headers.get("cache-control") || "", body: await res.json() };
    };

    const rPub = await callDetail("g_approved");
    const rPubPend = await callDetail("g_pending");
    const rOther = await callDetail("g_approved", "a.other.c");
    const rOtherPend = await callDetail("g_pending", "a.other.c");
    const rOwnApp = await callDetail("g_approved", "a.owner.c");
    const rOwnPend = await callDetail("g_pending", "a.owner.c");
    const rWm = await callDetail("g_pending", "a.wm.c");
    const rBad = await callDetail("g_approved", "a.invalid.c");

    const strHasNoSecret = (obj) => {
      const s = JSON.stringify(obj);
      return !s.includes("uid_owner_1") && !s.includes("owner@example.com") && !s.includes("Owner Name") && !s.includes("9999999999");
    };

    check(
      rPub.status === 200 && rPub.body.viewerRole === "public" && strHasNoSecret(rPub.body) && rPubPend.status === 403,
      "6a. /api/groups/detail strips all ownership fields for public visitor and blocks pending groups with 403",
      `pub=${rPub.status}/${rPub.body.viewerRole}, pend=${rPubPend.status}`
    );
    check(
      rOther.status === 200 && rOther.body.viewerRole === "public" && strHasNoSecret(rOther.body) && rOtherPend.status === 403,
      "6b. /api/groups/detail strips all ownership fields for non-owner signed-in users and blocks pending with 403"
    );
    check(
      rOwnApp.status === 200 &&
        rOwnApp.body.viewerRole === "owner" &&
        rOwnApp.body.isOwner === true &&
        rOwnApp.body.ownership === undefined &&
        strHasNoSecret(rOwnApp.body) &&
        rOwnPend.status === 200 &&
        rOwnPend.body.isOwner === true &&
        rOwnApp.cc.includes("no-store"),
      "6c. /api/groups/detail grants owner isOwner=true on own approved/pending group WITHOUT leaking Submitter UID/email/name/ownership object",
      `ownApp=${JSON.stringify(rOwnApp.body)}, ownPend=${rOwnPend.status}`
    );
    check(
      rWm.status === 200 &&
        rWm.body.viewerRole === "webmaster" &&
        rWm.body.ownership?.submittedBy === "uid_owner_1" &&
        rWm.body.ownership?.submittedByEmail === "owner@example.com" &&
        rBad.status === 401,
      "6d. /api/groups/detail returns ownership metadata strictly to verified webmaster and 401 on bad token",
      `wm=${JSON.stringify(rWm.body.ownership)}, bad=${rBad.status}`
    );
    delete globalThis.__P2_DB__;
  }

  // 7. Real POST /api/admin/groups/migrate-ownership CF handler
  const migFnPath = path.join(appRoot, "functions/api/admin/groups/migrate-ownership.ts");
  if (!fs.existsSync(migFnPath)) {
    check(false, "7. functions/api/admin/groups/migrate-ownership.ts exists and supports dry-run + apply");
  } else {
    const migStore = new Map();
    migStore.set("groups/g_legacy_1", {
      id: "g_legacy_1",
      name: "Legacy One",
      status: "approved",
      submittedBy: "uid_legacy_1",
      submittedByName: "Legacy Name",
      submittedByEmail: "legacy1@example.com",
      ownerId: "uid_legacy_1",
    });
    migStore.set("groups/g_clean_2", {
      id: "g_clean_2",
      name: "Clean Two",
      status: "approved",
    });
    migStore.set("groupOwnership/g_clean_2", {
      groupId: "g_clean_2",
      submittedBy: "uid_clean_2",
    });
    const migOps = [];
    globalThis.__P2_MIG__ = { store: migStore, ops: migOps, role: "none" };

    const migMod = await bundleCjs(migFnPath, [
      {
        name: "p2-mig-stub",
        setup(build) {
          build.onResolve({ filter: /_admin-common$/ }, () => ({ path: "ac", namespace: "pm" }));
          build.onResolve({ filter: /_firestore$/ }, () => ({ path: "fs", namespace: "pm" }));
          build.onResolve({ filter: /_cache$/ }, () => ({ path: "ca", namespace: "pm" }));
          build.onLoad({ filter: /^ac$/, namespace: "pm" }, () => ({
            contents: `
              export async function requireWebmasterAuth() {
                if (globalThis.__P2_MIG__.role === "wm") return { valid: true, uid: "wm_1", email: "wm@example.com" };
                if (globalThis.__P2_MIG__.role === "user") return { valid: false, response: new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 }) };
                return { valid: false, response: new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }) };
              }
              export function handleAdminFirestoreError(e, msg) {
                return new Response(JSON.stringify({ error: msg, detail: e?.message }), { status: 500 });
              }
            `,
            loader: "js",
          }));
          build.onLoad({ filter: /^fs$/, namespace: "pm" }, () => ({
            contents: `
              export async function firestoreListCollection(col) {
                const out = [];
                for (const [k, v] of globalThis.__P2_MIG__.store.entries()) {
                  if (k.startsWith(col + "/")) out.push({ ...v, id: k.slice(col.length + 1) });
                }
                return out;
              }
              export async function firestoreGetDoc(p) {
                const v = globalThis.__P2_MIG__.store.get(p);
                return v ? { ...v } : null;
              }
              export async function firestoreSetDoc(p, d, _env, merge) {
                globalThis.__P2_MIG__.ops.push("set:" + p);
                const prev = merge ? (globalThis.__P2_MIG__.store.get(p) || {}) : {};
                globalThis.__P2_MIG__.store.set(p, { ...prev, ...d });
              }
              export async function firestorePatchAndDeleteFields(p, setData, delFields) {
                globalThis.__P2_MIG__.ops.push("patchDel:" + p);
                const prev = { ...(globalThis.__P2_MIG__.store.get(p) || {}) };
                for (const k of delFields) delete prev[k];
                globalThis.__P2_MIG__.store.set(p, { ...prev, ...setData });
              }
            `,
            loader: "js",
          }));
          build.onLoad({ filter: /^ca$/, namespace: "pm" }, () => ({
            contents: `export async function invalidateCfDirectoryCaches() { globalThis.__P2_MIG__.ops.push("purge:dir"); }`,
            loader: "js",
          }));
        },
      },
    ]);

    const postMig = async (role, body) => {
      globalThis.__P2_MIG__.role = role;
      const res = await migMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/admin/groups/migrate-ownership", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
        env: {},
      });
      return { status: res.status, body: await res.json() };
    };

    const r401 = await postMig("none", { mode: "dry-run" });
    const r403 = await postMig("user", { mode: "dry-run" });
    const rDry = await postMig("wm", { mode: "dry-run" });
    const dryOpsCount = migOps.length;
    const dryStr = JSON.stringify(rDry.body);
    const rNoPhrase = await postMig("wm", { mode: "apply" });
    const rApply = await postMig("wm", { mode: "apply", confirmationPhrase: "MIGRATE GROUP OWNERSHIP" });
    const afterGroup = migStore.get("groups/g_legacy_1");
    const afterOwn = migStore.get("groupOwnership/g_legacy_1");
    const auditWritten = Array.from(migStore.keys()).some((k) => k.startsWith("audit_logs/"));
    const ownBeforePatch = migOps.indexOf("set:groupOwnership/g_legacy_1") < migOps.indexOf("patchDel:groups/g_legacy_1");

    check(r401.status === 401 && r403.status === 403, "7a. migrate-ownership rejects unauthenticated (401) and non-webmaster (403)");
    check(
      rDry.status === 200 &&
        rDry.body.mode === "dry-run" &&
        rDry.body.groupsNeedingMigration === 1 &&
        dryOpsCount === 0 &&
        !dryStr.includes("legacy1@example.com") &&
        !dryStr.includes("uid_legacy_1"),
      "7b. migrate-ownership dry-run performs zero writes and reports counts accurately without exposing raw emails or UIDs",
      `dry=${JSON.stringify(rDry.body)}, dryOpsCount=${dryOpsCount}`
    );
    check(rNoPhrase.status === 400, "7c. migrate-ownership apply rejects missing confirmationPhrase with 400");
    check(
      rApply.status === 200 &&
        rApply.body.migratedCount === 1 &&
        ownBeforePatch &&
        afterOwn?.submittedBy === "uid_legacy_1" &&
        afterOwn?.submittedByEmail === "legacy1@example.com" &&
        OWNERSHIP_KEYS.every((k) => !(k in afterGroup)) &&
        afterGroup.name === "Legacy One" &&
        auditWritten &&
        migOps.includes("purge:dir"),
      "7d. migrate-ownership apply backfills groupOwnership FIRST, deletes legacy keys from groups, writes audit_logs, and purges dir caches",
      `ops=${JSON.stringify(migOps)}, afterGroup=${JSON.stringify(afterGroup)}`
    );
    delete globalThis.__P2_MIG__;
  }

  // 8. Public bootstrap snapshot never leaks ownership keys
  const pb = await bundleCjs(path.join(appRoot, "src/lib/public-bootstrap.ts"));
  const snap = pb.buildPublicBootstrapSnapshot({
    rawSettings: { siteName: "LinkCloud" },
    categories: [],
    platforms: [],
    states: [],
    approvedGroups: [
      {
        id: "g1",
        name: "Test",
        platform: "Telegram",
        status: "approved",
        hidden: false,
        submittedBy: "uid_leak_check",
        submittedByEmail: "leak@example.com",
        submittedByName: "Leak Name",
        submittedByPhone: "+911234567890",
        ownerUid: "uid_leak_check",
      },
    ],
    faqs: [],
    includeHomeFeed: true,
  });
  const snapStr = JSON.stringify(snap);
  check(
    !snapStr.includes("uid_leak_check") && !snapStr.includes("leak@example.com") && !snapStr.includes("Leak Name"),
    "8. Public bootstrap snapshot omits all legacy ownership fields"
  );

  // 9. Deletion handlers & media-core consult groupOwnership and strip ownership fields
  const cfAdminDel = fs.readFileSync(path.join(appRoot, "functions/api/admin/users/delete.ts"), "utf8");
  const cfSelfDel = fs.readFileSync(path.join(appRoot, "functions/api/auth/delete-account.ts"), "utf8");
  const mediaCore = fs.readFileSync(path.join(appRoot, "src/server/media-core.ts"), "utf8");
  const nodeAdmin = fs.readFileSync(path.join(appRoot, "src/server/admin-api.ts"), "utf8");
  const nodeAuth = fs.readFileSync(path.join(appRoot, "src/server/auth-api.ts"), "utf8");
  const cfDelQueriesOwn =
    cfAdminDel.includes('"groupOwnership", "submittedBy"') && cfSelfDel.includes('"groupOwnership", "submittedBy"');
  const nodeDelQueriesOwn =
    nodeAdmin.includes('collection("groupOwnership").where("submittedBy"') &&
    nodeAuth.includes('collection("groupOwnership").where("submittedBy"');
  const mediaQueriesOwn = mediaCore.includes("groupOwnership/");
  const noRewritingDeletedName =
    !cfAdminDel.includes('submittedByName: "Deleted User"') &&
    !cfSelfDel.includes('submittedByName: "Deleted User"');
  check(
    cfDelQueriesOwn && nodeDelQueriesOwn && mediaQueriesOwn && noRewritingDeletedName,
    "9. User deletion (CF & Node) and media-core query groupOwnership and do not rewrite submittedByName onto groups/{id}",
    `cf=${cfDelQueriesOwn}, node=${nodeDelQueriesOwn}, media=${mediaQueriesOwn}, noRewrite=${noRewritingDeletedName}`
  );

  // 10. dashboard-edit.tsx & firestore.ts syncUserPublicPhoneOnGroups & resolveGroupSubmitterInfo
  const editSrc = fs.readFileSync(path.join(appRoot, "src/pages/dashboard-edit.tsx"), "utf8");
  const resolveChecksUid = /if\s*\(\s*\(!submittedBy\s*\|\|\s*!submittedByEmail\s*\|\|\s*!submittedByName\)/.test(fsSrc);
  const syncPhoneChecksOwn = /syncUserPublicPhoneOnGroups[\s\S]{0,600}groupOwnership/.test(fsSrc);
  check(
    (editSrc.includes("fetchGroupDetailByRole") || editSrc.includes("getUserOwnsGroup")) &&
      resolveChecksUid &&
      syncPhoneChecksOwn,
    "10. dashboard-edit.tsx, resolveGroupSubmitterInfo, and syncUserPublicPhoneOnGroups support groups without submittedBy on groups/{id}"
  );

  console.log(`\nSummary: ${passed}/${passed + failed} PASS, ${failed} FAIL`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
