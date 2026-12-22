#!/usr/bin/env node
/**
 * Universal Help Center Test Suite (15 Required Tests)
 * Run: node scripts/test-universal-help-center.cjs
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === "function") {
      return r.then(
        () => {
          console.log(`  PASS  ${name}`);
          passed++;
        },
        (err) => {
          console.error(`  FAIL  ${name}: ${err.message}`);
          failed++;
        }
      );
    }
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}: ${err.message}`);
    failed++;
  }
  return Promise.resolve();
}

function loadTs(relPath, customRequire) {
  const src = read(relPath);
  const compiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function("exports", "module", "require", compiled);
  fn(mod.exports, mod, customRequire || (() => ({})));
  return mod.exports;
}

function makeMemoryCmsStorage(opts = {}) {
  const docs = opts.docs || new Map();
  const auditLogs = opts.auditLogs || [];
  let setWriteCount = 0;

  return {
    docs,
    auditLogs,
    getSetWriteCount() {
      return setWriteCount;
    },
    async getDoc(docPath) {
      const val = docs.get(docPath);
      return val ? JSON.parse(JSON.stringify(val)) : null;
    },
    async setDoc(docPath, data, merge) {
      setWriteCount++;
      if (merge && docs.has(docPath)) {
        docs.set(docPath, { ...docs.get(docPath), ...JSON.parse(JSON.stringify(data)) });
      } else {
        docs.set(docPath, JSON.parse(JSON.stringify(data)));
      }
    },
    async createDocIfAbsent(docPath, data) {
      // Yield a tick to expose race conditions across concurrent callers
      await new Promise((r) => setTimeout(r, 2));
      if (docs.has(docPath)) return false;
      setWriteCount++;
      docs.set(docPath, JSON.parse(JSON.stringify(data)));
      return true;
    },
    async deleteDoc(docPath) {
      docs.delete(docPath);
    },
    async listCollection(col) {
      const prefix = `${col}/`;
      const out = [];
      for (const [k, v] of docs.entries()) {
        if (k.startsWith(prefix)) {
          const id = k.slice(prefix.length);
          out.push({ id, ...JSON.parse(JSON.stringify(v)) });
        }
      }
      return out;
    },
    async addAuditLog(entry) {
      auditLogs.push(entry);
    },
  };
}

const seedMod = loadTs("artifacts/linkcloud/src/lib/default-help-articles-seed.ts");
const faqSeedMod = loadTs("artifacts/linkcloud/src/lib/default-faqs-seed.ts");
const schemaMod = loadTs("artifacts/linkcloud/src/lib/cms-schema.ts");

function loadFreshCmsCore() {
  return loadTs("artifacts/linkcloud/src/server/cms-core.ts", (id) => {
    if (id.includes("default-help-articles-seed")) return seedMod;
    if (id.includes("default-faqs-seed")) return faqSeedMod;
    if (id.includes("cms-schema")) return schemaMod;
    return {};
  });
}

const WEBMASTER_ACTOR = { uid: "wm-test-01", email: "webmaster@linkcloud.in" };

(async () => {
  console.log("=== Universal Help Center Test Suite ===");

  // 1. All 24 Default Help Articles auto-installed
  await check("1. All 24 default Help Articles auto-installed with valid bilingual structure & real routes", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();

    assert.strictEqual(seedMod.DEFAULT_HELP_ARTICLES.length, 24, "Expected exactly 24 default help articles");
    const ids = new Set(seedMod.DEFAULT_HELP_ARTICLES.map((a) => a.id));
    assert.strictEqual(ids.size, 24, "All default help article IDs must be unique");

    const publicCount = seedMod.DEFAULT_HELP_ARTICLES.filter((a) => a.audience === "public").length;
    const memberCount = seedMod.DEFAULT_HELP_ARTICLES.filter((a) => a.audience === "member").length;
    const webmasterCount = seedMod.DEFAULT_HELP_ARTICLES.filter((a) => a.audience === "webmaster").length;
    assert.strictEqual(publicCount, 9, `Expected 9 public articles, got ${publicCount}`);
    assert.strictEqual(memberCount, 7, `Expected 7 member articles, got ${memberCount}`);
    assert.strictEqual(webmasterCount, 8, `Expected 8 webmaster articles, got ${webmasterCount}`);

    for (const art of seedMod.DEFAULT_HELP_ARTICLES) {
      assert.match(art.id, /^default-help-\d{3}$/, `Unexpected ID format: ${art.id}`);
      assert.strictEqual(art.status, "draft", `${art.id} must default to draft`);
      assert.strictEqual(art.enabled, true, `${art.id} must default to enabled`);
      assert.strictEqual(art.language, "bilingual", `${art.id} must be bilingual`);
      assert.ok(art.title && art.content && art.summary, `${art.id} missing EN copy`);
      assert.ok(
        /[\u0900-\u097F]/.test(art.titleHi || "") && /[\u0900-\u097F]/.test(art.contentHi || ""),
        `${art.id} must contain Devanagari Hindi content`
      );
      for (const relId of art.relatedIds || []) {
        assert.ok(ids.has(relId), `${art.id} references unknown relatedId ${relId}`);
      }
      const joined = JSON.stringify(art);
      assert.ok(!/AIza|sk_live|private_key|BEGIN PRIVATE KEY/i.test(joined), `${art.id} must contain no secrets`);
    }

    // L2: GET list never auto-seeds; explicit Webmaster restore installs all 24 default articles
    const beforeRestore = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.strictEqual(beforeRestore.status, 200);
    assert.strictEqual(beforeRestore.body.articles.length, 0);
    assert.strictEqual(beforeRestore.body.missingDefaultCount, 24);

    const restoreRes = await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    assert.strictEqual(restoreRes.status, 200);
    assert.strictEqual(restoreRes.body.createdCount, 24);

    const res = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.articles.length, 24, "Expected 24 installed articles after explicit restore");
    assert.strictEqual(res.body.missingDefaultCount, 0);
    assert.ok(storage.docs.has(seedMod.DEFAULT_HELP_SEED_MARKER_PATH), "Seed marker must be created");
  });

  // 2. Single deleted default article stays deleted on reload; restored only on explicit Webmaster restore
  await check("2. Single deleted default article stays deleted on reload and restores only on explicit action", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    const targetId = "default-help-003";
    const expected = seedMod.DEFAULT_HELP_ARTICLES.find((a) => a.id === targetId);
    const delRes = await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, targetId);
    assert.strictEqual(delRes.status, 200);
    assert.ok(!storage.docs.has(`help_articles/${targetId}`));

    // Reload must NOT auto-resurrect deleted default article
    const reloadRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.strictEqual(reloadRes.status, 200);
    assert.ok(!reloadRes.body.articles.find((a) => a.id === targetId), "Reload must NOT auto-recreate deleted article");
    assert.strictEqual(reloadRes.body.missingDefaultCount, 1);

    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    const listRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    const restored = listRes.body.articles.find((a) => a.id === targetId);
    assert.ok(restored, "Deleted default article must be recreated on explicit restore");
    assert.strictEqual(restored.title, expected.title);
    assert.strictEqual(restored.content, expected.content);
    assert.strictEqual(restored.audience, expected.audience);
    assert.strictEqual(restored.status, "draft");
    assert.strictEqual(restored.enabled, true);
    assert.ok(restored.restoredAt, "restoredAt timestamp must be recorded");
    assert.strictEqual(restored.lastRestoredBy, WEBMASTER_ACTOR.uid);
  });

  // 3. Multiple deleted default articles stay deleted on reload; restored on explicit action
  await check("3. Multiple deleted default articles stay deleted on reload and restore via explicit action", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    const toDelete = ["default-help-001", "default-help-010", "default-help-019"];
    for (const id of toDelete) {
      await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, id);
    }
    const reload = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.strictEqual(reload.body.articles.length, 21);
    assert.strictEqual(reload.body.missingDefaultCount, 3);

    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    const listRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.strictEqual(listRes.body.articles.length, 24);
    for (const id of toDelete) {
      const item = listRes.body.articles.find((a) => a.id === id);
      assert.ok(item, `${id} must be restored`);
      assert.strictEqual(item.status, "draft");
      assert.strictEqual(item.enabled, true);
      assert.ok(item.restoredAt, `${id} must record restoredAt`);
    }
  });

  // 4. Existing edited default articles remain unchanged
  await check("4. Existing edited default articles remain completely unchanged", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    const editRes = await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      id: "default-help-002",
      title: "Custom Edited Browse Guide",
      content: "Webmaster customized instructions.",
      status: "published",
      audience: "member",
      createdAt: "1999-01-01T00:00:00.000Z", // client timestamp must be ignored
    });
    assert.strictEqual(editRes.status, 200);
    const originalCreatedAt = editRes.body.article.createdAt;
    assert.notStrictEqual(originalCreatedAt, "1999-01-01T00:00:00.000Z", "Server must ignore client createdAt");

    await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, "default-help-004");
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    const listRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    const edited = listRes.body.articles.find((a) => a.id === "default-help-002");
    assert.strictEqual(edited.title, "Custom Edited Browse Guide");
    assert.strictEqual(edited.content, "Webmaster customized instructions.");
    assert.strictEqual(edited.status, "published");
    assert.strictEqual(edited.audience, "member");
    assert.strictEqual(edited.createdAt, originalCreatedAt);
  });

  // 5. Existing Disabled default articles remain Disabled
  await check("5. Existing Disabled default articles remain Disabled after explicit restore", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    const upd = await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      id: "default-help-005",
      enabled: false,
      status: "published",
    });
    assert.strictEqual(upd.status, 200);
    assert.strictEqual(upd.body.article.enabled, false);

    await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, "default-help-006");
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    const listRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    const disabledItem = listRes.body.articles.find((a) => a.id === "default-help-005");
    assert.strictEqual(disabledItem.enabled, false, "Restore must NEVER re-enable a Disabled article");
    assert.strictEqual(disabledItem.status, "published");
  });

  // 6. Custom articles remain untouched
  await check("6. Custom articles remain untouched and are never recreated after deletion", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    const createKeep = await core.handleAdminCreateHelpArticle(storage, WEBMASTER_ACTOR, {
      title: "Custom Community Policy",
      category: "Custom",
      content: "Custom article body kept by Webmaster.",
      audience: "public",
      language: "en",
      status: "draft",
      enabled: true,
    });
    assert.strictEqual(createKeep.status, 201);
    const keepId = createKeep.body.article.id;

    const createDrop = await core.handleAdminCreateHelpArticle(storage, WEBMASTER_ACTOR, {
      title: "Temporary Custom Guide",
      category: "Custom",
      content: "Will be deleted.",
      audience: "public",
      language: "en",
      status: "draft",
      enabled: true,
    });
    const dropId = createDrop.body.article.id;
    await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, dropId);

    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    const listRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.ok(listRes.body.articles.find((a) => a.id === keepId), "Kept custom article must remain");
    assert.ok(!listRes.body.articles.find((a) => a.id === dropId), "Deleted custom article must NOT be recreated");
    assert.strictEqual(listRes.body.articles.length, 25);
  });

  // 7. Restored articles are Draft + Enabled
  await check("7. Restored articles are always Draft + Enabled even if previously Published + Disabled", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      id: "default-help-007",
      status: "published",
      enabled: false,
    });
    await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, "default-help-007");

    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    const listRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    const restored = listRes.body.articles.find((a) => a.id === "default-help-007");
    assert.strictEqual(restored.status, "draft");
    assert.strictEqual(restored.enabled, true);
  });

  // 8. No automatic publication
  await check("8. Initial install and restored articles are never automatically published", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    const adminRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.ok(adminRes.body.articles.every((a) => a.status === "draft"));

    const pub = await core.handlePublicGetHelpArticles(storage, "public");
    const mem = await core.handlePublicGetHelpArticles(storage, "member");
    const wm = await core.handlePublicGetHelpArticles(storage, "webmaster");
    assert.strictEqual(pub.body.articles.length, 0);
    assert.strictEqual(mem.body.articles.length, 0);
    assert.strictEqual(wm.body.articles.length, 0);
  });

  // 9. Enable/Disable persists across reload
  await check("9. Enable/Disable toggles persist across reload", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      id: "default-help-008",
      status: "published",
      enabled: false,
    });
    const reload1 = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.strictEqual(reload1.body.articles.find((a) => a.id === "default-help-008").enabled, false);

    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      id: "default-help-008",
      enabled: true,
    });
    const reload2 = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.strictEqual(reload2.body.articles.find((a) => a.id === "default-help-008").enabled, true);
  });

  // 10. Published + Enabled visibility works correctly
  await check("10. Published + Enabled articles are visible; Published + Disabled are hidden", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      id: "default-help-001",
      status: "published",
      enabled: true,
    });
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      id: "default-help-002",
      status: "published",
      enabled: false,
    });

    const pub = await core.handlePublicGetHelpArticles(storage, "public");
    assert.deepStrictEqual(
      pub.body.articles.map((a) => a.id),
      ["default-help-001"]
    );
  });

  // 11. Draft visibility is Webmaster-only (admin CMS only)
  await check("11. Draft articles remain strictly hidden from /api/help-articles even for webmaster role", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      id: "default-help-017", // webmaster audience
      status: "draft",
      enabled: true,
    });

    const pub = await core.handlePublicGetHelpArticles(storage, "public");
    const mem = await core.handlePublicGetHelpArticles(storage, "member");
    const wm = await core.handlePublicGetHelpArticles(storage, "webmaster");
    assert.strictEqual(pub.body.articles.length, 0);
    assert.strictEqual(mem.body.articles.length, 0);
    assert.strictEqual(wm.body.articles.length, 0);

    const adminList = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.ok(adminList.body.articles.find((a) => a.id === "default-help-017"));
  });

  // 12. Public, Member, and Webmaster backend RBAC restrictions enforced
  await check("12. Public/Member/Webmaster RBAC enforced in core and both CF & Node route handlers", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    // Publish one of each audience
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: "default-help-001", status: "published", enabled: true });
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: "default-help-010", status: "published", enabled: true });
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: "default-help-017", status: "published", enabled: true });

    const pub = await core.handlePublicGetHelpArticles(storage, "public");
    const mem = await core.handlePublicGetHelpArticles(storage, "member");
    const wm = await core.handlePublicGetHelpArticles(storage, "webmaster");
    assert.strictEqual(pub.body.viewerRole, "public");
    assert.deepStrictEqual(pub.body.articles.map((a) => a.id), ["default-help-001"]);
    assert.strictEqual(mem.body.viewerRole, "member");
    assert.deepStrictEqual(mem.body.articles.map((a) => a.id), ["default-help-001", "default-help-010"]);
    assert.strictEqual(wm.body.viewerRole, "webmaster");
    assert.deepStrictEqual(wm.body.articles.map((a) => a.id), ["default-help-001", "default-help-010", "default-help-017"]);

    // Unauthorized caller (no actor) must NOT trigger restore
    const emptyStorage = makeMemoryCmsStorage();
    await core.handleAdminListHelpArticles(emptyStorage, WEBMASTER_ACTOR);
    assert.strictEqual(emptyStorage.docs.size, 0, "GET list must NEVER auto-seed");
    const restoreUnauth = await core.handleAdminRestoreMissingDefaultHelpArticles(emptyStorage, { uid: "", email: "" });
    assert.strictEqual(restoreUnauth.status, 401, "Empty actor uid must be rejected");

    // Verify CF & Node route handlers fail closed and prevent caching of authenticated responses
    const cfPublic = read("artifacts/linkcloud/functions/api/help-articles.ts");
    assert.ok(cfPublic.includes("resolveOptionalHelpViewerRole"), "CF public route must verify optional Bearer token");
    assert.ok(cfPublic.includes("private, no-store"), "CF public route must set private, no-store when auth header present");
    assert.ok(cfPublic.includes("Vary"), "CF public route must set Vary: Authorization");

    const cfAdmin = read("artifacts/linkcloud/functions/api/admin/help-articles.ts");
    assert.ok(cfAdmin.includes("requireWebmasterAuth"), "CF admin route must require Webmaster auth");
    assert.ok(cfAdmin.includes("handleAdminRestoreMissingDefaultHelpArticles"), "CF admin route must handle explicit restore");

    const cfAuth = read("artifacts/linkcloud/functions/api/admin/_admin-common.ts");
    assert.ok(cfAuth.includes('if (!authHeader.startsWith("Bearer ")) return "public"'), "CF auth helper must fail closed to public");

    const nodeApi = read("artifacts/linkcloud/src/server/cms-api.ts");
    assert.ok(nodeApi.includes("resolveNodeHelpViewerRole"), "Node API must verify optional Bearer token");
    assert.ok(nodeApi.includes("private, no-store"), "Node API must set private, no-store when auth header present");
    assert.ok(nodeApi.includes("handleAdminRestoreMissingDefaultHelpArticles"), "Node admin API must handle explicit restore");
  });

  // 13. Concurrent requests cannot create duplicates
  await check("13. Concurrent explicit restore requests across distinct adapter instances create no duplicates or duplicate audit logs", async () => {
    const core = loadFreshCmsCore();
    const sharedDocs = new Map();
    const sharedAudit = [];
    const s1 = makeMemoryCmsStorage({ docs: sharedDocs, auditLogs: sharedAudit });
    const s2 = makeMemoryCmsStorage({ docs: sharedDocs, auditLogs: sharedAudit });
    const s3 = makeMemoryCmsStorage({ docs: sharedDocs, auditLogs: sharedAudit });

    await Promise.all([
      core.handleAdminRestoreMissingDefaultHelpArticles(s1, WEBMASTER_ACTOR),
      core.handleAdminRestoreMissingDefaultHelpArticles(s2, WEBMASTER_ACTOR),
      core.handleAdminRestoreMissingDefaultHelpArticles(s3, WEBMASTER_ACTOR),
    ]);

    const articleKeys = Array.from(sharedDocs.keys()).filter((k) => k.startsWith("help_articles/"));
    assert.strictEqual(articleKeys.length, 24, `Expected exactly 24 unique articles, got ${articleKeys.length}`);
    const seedAudits = sharedAudit.filter((l) => l.action === "Help Article Default Seed");
    assert.strictEqual(seedAudits.length, 1, `Expected 1 initial seed audit log, got ${seedAudits.length}`);
  });

  // 14. Granular audit logging
  await check("14. Audit logs record Created, Updated, Enabled, Disabled, Published, Returned to Draft, Deleted & Restored with actor UID, ID & UTC timestamp", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();

    // Initial explicit install -> Help Article Default Seed
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    assert.ok(storage.auditLogs.some((l) => l.action === "Help Article Default Seed"));

    // No-op reload must NOT create redundant seed logs
    const beforeNoop = storage.auditLogs.length;
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.strictEqual(storage.auditLogs.length, beforeNoop, "No-op reload must not write duplicate audit logs");

    // Create
    const created = await core.handleAdminCreateHelpArticle(storage, WEBMASTER_ACTOR, {
      title: "Audit Test Guide",
      category: "Testing",
      content: "Body for audit test.",
      audience: "public",
      language: "en",
      status: "draft",
      enabled: true,
    });
    const newId = created.body.article.id;

    // Publish
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: newId, status: "published" });
    // Disable
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: newId, enabled: false });
    // Enable
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: newId, enabled: true });
    // Return to Draft
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: newId, status: "draft" });
    // Edit/Update
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: newId, title: "Audit Test Guide Updated" });
    // Delete custom
    await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, newId);
    // Delete default + Explicit Restore
    await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, "default-help-009");
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    const actions = storage.auditLogs.map((l) => l.action);
    for (const expectedAction of [
      "Help Article Default Seed",
      "Help Article Created",
      "Help Article Published",
      "Help Article Disabled",
      "Help Article Enabled",
      "Help Article Returned to Draft",
      "Help Article Updated",
      "Help Article Deleted",
      "Help Article Default Restored",
    ]) {
      assert.ok(actions.includes(expectedAction), `Missing audit log action: ${expectedAction}`);
    }

    for (const log of storage.auditLogs) {
      assert.strictEqual(log.actorUid, WEBMASTER_ACTOR.uid, "Audit log missing actorUid");
      assert.ok(log.target, "Audit log missing target ID");
      assert.ok(/^\d{4}-\d{2}-\d{2}T/.test(log.timestamp), "Audit log timestamp must be UTC ISO string");
    }
  });

  // 15. Search, categories, Hindi/English toggle, troubleshooting, related, IST & responsive UI
  await check("15. Search, categories, EN/HI toggle, troubleshooting, related articles, IST formatting & responsive UI checks", async () => {
    // Verify IST conversion (+05:30)
    const istStr = schemaMod.formatIstTimestamp("2026-01-15T18:30:00.000Z");
    assert.ok(istStr && istStr.includes("IST"), `Expected IST formatted string, got: ${istStr}`);
    assert.ok(istStr.includes("16 Jan 2026"), `Expected UTC 18:30 -> next day 00:00 IST, got: ${istStr}`);

    // Verify help.tsx UI capabilities
    const helpUi = read("artifacts/linkcloud/src/pages/help.tsx");
    assert.ok(helpUi.includes("fetchPublicHelpArticles(user)"), "help.tsx must pass user for RBAC fetch");
    assert.ok(helpUi.includes("selectedLang"), "help.tsx must support EN/HI language toggle");
    assert.ok(helpUi.includes("हिन्दी"), "help.tsx must render Hindi toggle label");
    assert.ok(helpUi.includes("permittedAudiences"), "help.tsx must restrict audience filter pills to permitted roles");
    assert.ok(helpUi.includes("Troubleshooting") && helpUi.includes("समस्या निवारण"), "help.tsx must render troubleshooting section");
    assert.ok(helpUi.includes("Related Articles") && helpUi.includes("संबंधित लेख"), "help.tsx must render related articles");
    assert.ok(helpUi.includes("formatIstTimestamp"), "help.tsx must format timestamps in IST");
    assert.ok(helpUi.includes("grid-cols-1 md:grid-cols-2"), "help.tsx must be mobile-responsive (1-col mobile, 2-col desktop)");

    // Verify admin-settings.tsx UI capabilities
    const adminUi = read("artifacts/linkcloud/src/pages/admin-settings.tsx");
    assert.ok(adminUi.includes("handleToggleArticleStatus"), "admin-settings.tsx must provide quick Draft/Published toggle");
    assert.ok(adminUi.includes("handleOpenPreviewArticle"), "admin-settings.tsx must provide standalone Preview button");
    assert.ok(adminUi.includes("outdatedFlag"), "admin-settings.tsx must support Outdated documentation flag");
    assert.ok(adminUi.includes("Automatic code-change detection is not enabled"), "admin-settings.tsx must honestly note manual outdated workflow");
    assert.ok(adminUi.includes("Restore Missing Defaults"), "admin-settings.tsx must provide explicit Restore Missing Defaults button");
    assert.ok(adminUi.includes("formatIstTimestamp"), "admin-settings.tsx must show IST timestamps");
  });

  // 16. Bulk Publish preserves existing enabled status & writes per-article audit logs
  await check("16. Bulk Publish preserves existing enabled status (never enables Disabled articles) and logs per article", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    // Disable default-help-002 (still draft); leave default-help-001 draft+enabled; pre-publish default-help-003
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: "default-help-002", enabled: false });
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: "default-help-003", status: "published" });
    const auditBefore = storage.auditLogs.length;

    const res = await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      bulkAction: {
        ids: ["default-help-001", "default-help-002", "default-help-003", "default-help-001"],
        action: "publish",
      },
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.requestedCount, 3, "Duplicate IDs must be deduplicated");
    assert.strictEqual(res.body.updatedCount, 2);
    assert.strictEqual(res.body.unchangedCount, 1);
    assert.deepStrictEqual(res.body.updatedIds.sort(), ["default-help-001", "default-help-002"]);
    assert.deepStrictEqual(res.body.unchangedIds, ["default-help-003"]);

    const a1 = await storage.getDoc("help_articles/default-help-001");
    const a2 = await storage.getDoc("help_articles/default-help-002");
    assert.strictEqual(a1.status, "published");
    assert.strictEqual(a1.enabled, true);
    assert.strictEqual(a2.status, "published");
    assert.strictEqual(a2.enabled, false, "Bulk publish MUST NOT re-enable a Disabled article");

    // Public viewer sees #001 and #003, NOT disabled #002
    const pub = await core.handlePublicGetHelpArticles(storage, "public");
    assert.deepStrictEqual(pub.body.articles.map((a) => a.id).sort(), ["default-help-001", "default-help-003"]);

    // Exactly 1 per-article audit log per actually changed article (no log for unchanged #003)
    const newAudits = storage.auditLogs.slice(auditBefore);
    assert.strictEqual(newAudits.length, 2, `Expected 2 per-article audit logs, got ${newAudits.length}`);
    assert.deepStrictEqual(newAudits.map((l) => l.target).sort(), ["help_articles/default-help-001", "help_articles/default-help-002"]);
    assert.ok(newAudits.every((l) => l.action === "Help Article Published" && l.actorUid === WEBMASTER_ACTOR.uid));
  });

  // 17. Bulk Unpublish, Enable, and Disable work independently
  await check("17. Bulk Set Draft, Enable, and Disable act independently with per-article audit logs", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    // Seed mixed states: #001 published+enabled, #002 published+disabled, #003 draft+enabled, #004 draft+disabled
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: "default-help-001", status: "published", enabled: true });
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: "default-help-002", status: "published", enabled: false });
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { id: "default-help-004", status: "draft", enabled: false });

    // Bulk Disable #001 & #003 -> status MUST stay unchanged
    const auditD = storage.auditLogs.length;
    const disRes = await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      bulkAction: { ids: ["default-help-001", "default-help-003"], action: "disable" },
    });
    assert.strictEqual(disRes.status, 200);
    assert.strictEqual(disRes.body.updatedCount, 2);
    assert.strictEqual((await storage.getDoc("help_articles/default-help-001")).status, "published");
    assert.strictEqual((await storage.getDoc("help_articles/default-help-001")).enabled, false);
    assert.strictEqual((await storage.getDoc("help_articles/default-help-003")).status, "draft");
    assert.strictEqual((await storage.getDoc("help_articles/default-help-003")).enabled, false);
    assert.strictEqual(storage.auditLogs.slice(auditD).length, 2);
    assert.ok(storage.auditLogs.slice(auditD).every((l) => l.action === "Help Article Disabled"));

    // Bulk Enable #002 & #004 -> status MUST stay unchanged (#004 stays draft!)
    const auditE = storage.auditLogs.length;
    const enaRes = await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      bulkAction: { ids: ["default-help-002", "default-help-004"], action: "enable" },
    });
    assert.strictEqual(enaRes.status, 200);
    assert.strictEqual(enaRes.body.updatedCount, 2);
    assert.strictEqual((await storage.getDoc("help_articles/default-help-002")).status, "published");
    assert.strictEqual((await storage.getDoc("help_articles/default-help-002")).enabled, true);
    assert.strictEqual((await storage.getDoc("help_articles/default-help-004")).status, "draft", "Enable MUST NOT auto-publish Draft");
    assert.strictEqual((await storage.getDoc("help_articles/default-help-004")).enabled, true);
    assert.strictEqual(storage.auditLogs.slice(auditE).length, 2);
    assert.ok(storage.auditLogs.slice(auditE).every((l) => l.action === "Help Article Enabled"));

    // Bulk Unpublish #001 (disabled) & #002 (enabled) -> enabled MUST stay unchanged
    const auditU = storage.auditLogs.length;
    const unpRes = await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      bulkAction: { ids: ["default-help-001", "default-help-002"], action: "unpublish" },
    });
    assert.strictEqual(unpRes.status, 200);
    assert.strictEqual(unpRes.body.updatedCount, 2);
    assert.strictEqual((await storage.getDoc("help_articles/default-help-001")).status, "draft");
    assert.strictEqual((await storage.getDoc("help_articles/default-help-001")).enabled, false);
    assert.strictEqual((await storage.getDoc("help_articles/default-help-002")).status, "draft");
    assert.strictEqual((await storage.getDoc("help_articles/default-help-002")).enabled, true);
    assert.strictEqual(storage.auditLogs.slice(auditU).length, 2);
    assert.ok(storage.auditLogs.slice(auditU).every((l) => l.action === "Help Article Returned to Draft"));
  });

  // 18. Bulk actions preserve content, Hindi fields, audience, language & seed/restore metadata
  await check("18. Bulk actions preserve all content, audience, language, seed & restore metadata", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    // Delete & explicitly restore #017 (webmaster) to obtain restoredAt + lastRestoredBy
    await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, "default-help-017");
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    const before = await storage.getDoc("help_articles/default-help-017");

    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      bulkAction: { ids: ["default-help-017"], action: "publish" },
      createdAt: "1999-01-01T00:00:00.000Z", // must be ignored
      audience: "public", // must be ignored
      title: "Injected Title", // must be ignored
    });

    const after = await storage.getDoc("help_articles/default-help-017");
    assert.strictEqual(after.status, "published");
    assert.strictEqual(after.title, before.title);
    assert.strictEqual(after.titleHi, before.titleHi);
    assert.strictEqual(after.content, before.content);
    assert.strictEqual(after.contentHi, before.contentHi);
    assert.strictEqual(after.audience, "webmaster");
    assert.strictEqual(after.language, "bilingual");
    assert.strictEqual(after.seedKey, before.seedKey);
    assert.strictEqual(after.seedVersion, before.seedVersion);
    assert.strictEqual(after.createdAt, before.createdAt);
    assert.strictEqual(after.createdBy, before.createdBy);
    assert.strictEqual(after.restoredAt, before.restoredAt);
    assert.strictEqual(after.lastRestoredBy, before.lastRestoredBy);
    assert.strictEqual(after.updatedBy, WEBMASTER_ACTOR.uid);
  });

  // 19. Strict validation & 100 unique ID cap
  await check("19. Bulk validation enforces allowlist, safe IDs, deduplication & 100 unique ID limit", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    assert.strictEqual((await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { bulkAction: null })).status, 400);
    assert.strictEqual((await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { bulkAction: [] })).status, 400);
    assert.strictEqual((await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { bulkAction: { ids: ["default-help-001"], action: "delete" } })).status, 400);
    assert.strictEqual((await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { bulkAction: { ids: [], action: "publish" } })).status, 400);
    assert.strictEqual((await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { bulkAction: { ids: "default-help-001", action: "publish" } })).status, 400);
    assert.strictEqual((await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { bulkAction: { ids: ["../seedMarkers/x"], action: "publish" } })).status, 400);
    assert.strictEqual((await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { bulkAction: { ids: ["a/b"], action: "publish" } })).status, 400);
    assert.strictEqual((await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { bulkAction: { ids: ["bad id"], action: "publish" } })).status, 400);
    assert.strictEqual((await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, { bulkAction: { ids: [123], action: "publish" } })).status, 400);

    // 101 unique IDs rejected
    const tooMany = Array.from({ length: 101 }, (_, i) => `custom-${i}`);
    const r101 = await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      bulkAction: { ids: tooMany, action: "publish" },
    });
    assert.strictEqual(r101.status, 400);

    // Exactly 100 unique IDs allowed (skipped cleanly because absent)
    const exact100 = Array.from({ length: 100 }, (_, i) => `custom-${i}`);
    const r100 = await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      bulkAction: { ids: exact100, action: "publish" },
    });
    assert.strictEqual(r100.status, 200);
    assert.strictEqual(r100.body.requestedCount, 100);
    assert.strictEqual(r100.body.skippedCount, 100);
  });

  // 20. Auth & authorization guard on bulkAction
  await check("20. Unauthorized/missing actor rejected with 403 and zero writes on bulkAction", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    const writesBefore = storage.getSetWriteCount();

    const rNoActor = await core.handleAdminUpdateHelpArticle(storage, null, {
      bulkAction: { ids: ["default-help-001"], action: "publish" },
    });
    const rEmptyUid = await core.handleAdminUpdateHelpArticle(storage, { uid: "  ", email: "" }, {
      bulkAction: { ids: ["default-help-001"], action: "publish" },
    });
    assert.strictEqual(rNoActor.status, 403);
    assert.strictEqual(rEmptyUid.status, 403);
    assert.strictEqual(storage.getSetWriteCount(), writesBefore);
  });

  // 21. Partial failures: missing IDs, read errors, write errors, all-failed 500
  await check("21. Explicit partial-failure reporting on missing IDs, read error, write error & all-failed 500", async () => {
    const core = loadFreshCmsCore();
    const base = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(base, WEBMASTER_ACTOR);

    const flakyStorage = {
      ...base,
      async getDoc(docPath) {
        if (docPath === "help_articles/default-help-002") {
          throw new Error("Simulated Firestore read failure");
        }
        return base.getDoc(docPath);
      },
      async setDoc(docPath, data, merge) {
        if (docPath === "help_articles/default-help-003") {
          throw new Error("Simulated Firestore write failure");
        }
        return base.setDoc(docPath, data, merge);
      },
    };

    const auditBefore = base.auditLogs.length;
    const partial = await core.handleAdminUpdateHelpArticle(flakyStorage, WEBMASTER_ACTOR, {
      bulkAction: {
        ids: ["default-help-001", "default-help-002", "default-help-003", "non-existent-id"],
        action: "publish",
      },
    });
    assert.strictEqual(partial.status, 207);
    assert.strictEqual(partial.body.success, false);
    assert.strictEqual(partial.body.partialFailure, true);
    assert.deepStrictEqual(partial.body.updatedIds, ["default-help-001"]);
    assert.deepStrictEqual(partial.body.skippedIds, ["non-existent-id"]);
    assert.deepStrictEqual(partial.body.failedIds.sort(), ["default-help-002", "default-help-003"]);
    assert.strictEqual(partial.body.errors.length, 2);

    // Only #001 gets a success audit log — failed #002 and #003 MUST NOT get false audit logs
    const addedAudits = base.auditLogs.slice(auditBefore);
    assert.strictEqual(addedAudits.length, 1);
    assert.strictEqual(addedAudits[0].target, "help_articles/default-help-001");

    // All-failed batch returns HTTP 500
    const allFailStorage = {
      ...base,
      async getDoc() {
        throw new Error("Simulated total outage");
      },
    };
    const r500 = await core.handleAdminUpdateHelpArticle(allFailStorage, WEBMASTER_ACTOR, {
      bulkAction: { ids: ["default-help-001"], action: "publish" },
    });
    assert.strictEqual(r500.status, 500);
    assert.strictEqual(r500.body.success, false);
    assert.strictEqual(r500.body.failedCount, 1);
  });

  // 22. Auto-Seed / Auto-Restore parity after bulk actions
  await check("22. Bulk-disabled defaults stay Disabled; deleted bulk-published default restores as Draft + Enabled", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      bulkAction: { ids: ["default-help-005"], action: "disable" },
    });
    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      bulkAction: { ids: ["default-help-006"], action: "publish" },
    });
    await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, "default-help-006");

    const reloadBeforeRestore = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.strictEqual(
      reloadBeforeRestore.body.articles.find((a) => a.id === "default-help-005").enabled,
      false,
      "Bulk-disabled article must stay Disabled on reload"
    );
    assert.ok(
      !reloadBeforeRestore.body.articles.find((a) => a.id === "default-help-006"),
      "Deleted default must stay deleted on reload until explicit restore"
    );

    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    const reload = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    const a5 = reload.body.articles.find((a) => a.id === "default-help-005");
    const a6 = reload.body.articles.find((a) => a.id === "default-help-006");
    assert.strictEqual(a5.enabled, false, "Bulk-disabled article must stay Disabled after explicit restore");
    assert.strictEqual(a6.status, "draft", "Deleted bulk-published default must restore as Draft");
    assert.strictEqual(a6.enabled, true, "Deleted default must restore as Enabled");
  });

  // 23. Help Center bulk UI wiring & untouched FAQ bulk handler
  await check("23. Admin UI wires Select chunk/all, checkboxes, 4 bulk actions, ConfirmDialog & keeps FAQ bulk untouched", async () => {
    const adminUi = read("artifacts/linkcloud/src/pages/admin-settings.tsx");
    assert.ok(adminUi.includes("selectedHelpArticleIds"), "Missing selectedHelpArticleIds state");
    assert.ok(adminUi.includes("handleConfirmHelpBulkAction"), "Missing handleConfirmHelpBulkAction");
    assert.ok(adminUi.includes("Select Help Center articles (max 10 per chunk)"), "Missing chunk header checkbox aria-label");
    assert.ok(adminUi.includes("Select Help Article ${article.id}"), "Missing row checkbox aria-label");
    assert.ok(adminUi.includes('setPendingHelpBulkAction("publish")'), "Missing bulk Publish button");
    assert.ok(adminUi.includes('setPendingHelpBulkAction("unpublish")'), "Missing bulk Set Draft button");
    assert.ok(adminUi.includes('setPendingHelpBulkAction("enable")'), "Missing bulk Enable button");
    assert.ok(adminUi.includes('setPendingHelpBulkAction("disable")'), "Missing bulk Disable button");
    assert.ok(adminUi.includes("Disabled articles remain Disabled"), "ConfirmDialog must explain independent Publish/Enabled semantics");
    assert.ok(adminUi.includes("result.failedIds.length > 0 || result.interrupted"), "UI must handle partial/interrupted failure feedback");

    // Verify existing FAQ bulk handler stays intact and untouched
    const coreSrc = read("artifacts/linkcloud/src/server/cms-core.ts");
    assert.ok(coreSrc.includes('action: "FAQ Bulk Updated"'), "Existing FAQ bulk handler must remain untouched");
    const envEx = read(".env.example");
    assert.ok(envEx.includes("VITE_WEBMASTER_UID="), ".env.example VITE_WEBMASTER_UID must remain untouched in this phase");
  });

  // Load client module for chunked runner & audit retry tests
  const clientMod = loadTs("artifacts/linkcloud/src/lib/cms-client.ts");

  function makeIdempotentAuditStorage(opts = {}) {
    const base = makeMemoryCmsStorage(opts);
    const auditById = new Map();
    const counters = { getDoc: 0, setDoc: 0, addAuditLog: 0 };
    return {
      ...base,
      auditById,
      counters,
      async getDoc(docPath) {
        counters.getDoc++;
        return base.getDoc(docPath);
      },
      async setDoc(docPath, data, merge) {
        counters.setDoc++;
        return base.setDoc(docPath, data, merge);
      },
      async addAuditLog(entry) {
        counters.addAuditLog++;
        if (entry.auditId) {
          if (auditById.has(entry.auditId)) {
            return; // atomic create-if-absent no-op (matches CF 409 / Admin SDK ALREADY_EXISTS)
          }
          auditById.set(entry.auditId, entry);
        }
        return base.addAuditLog(entry);
      },
    };
  }

  // 24. Chunk size constant & Cloudflare Pages Function maxBulkIds: 10 enforcement
  await check("24. HELP_ARTICLE_BULK_CHUNK_SIZE is 10 and CF route enforces maxBulkIds: 10 (rejects 11, accepts 10)", async () => {
    const core = loadFreshCmsCore();
    assert.strictEqual(core.HELP_ARTICLE_BULK_CHUNK_SIZE, 10);
    assert.strictEqual(core.HELP_ARTICLE_BULK_MAX_IDS, 100);
    assert.strictEqual(clientMod.HELP_ARTICLE_BULK_CHUNK_SIZE, 10);
    assert.strictEqual(clientMod.HELP_ARTICLE_BULK_MAX_IDS, 100);

    const storage = makeIdempotentAuditStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    const elevenIds = Array.from({ length: 11 }, (_, i) => `default-help-${String(i + 1).padStart(3, "0")}`);
    const r11 = await core.handleAdminUpdateHelpArticle(
      storage,
      WEBMASTER_ACTOR,
      { bulkAction: { ids: elevenIds, action: "publish" } },
      { maxBulkIds: core.HELP_ARTICLE_BULK_CHUNK_SIZE }
    );
    assert.strictEqual(r11.status, 400, "11 IDs must be rejected when maxBulkIds=10");
    assert.strictEqual(r11.body.maxBulkIds, 10);

    const tenIds = elevenIds.slice(0, 10);
    const r10 = await core.handleAdminUpdateHelpArticle(
      storage,
      WEBMASTER_ACTOR,
      { bulkAction: { ids: tenIds, action: "publish", idempotencyKey: "k_test_10" } },
      { maxBulkIds: core.HELP_ARTICLE_BULK_CHUNK_SIZE }
    );
    assert.strictEqual(r10.status, 200);
    assert.strictEqual(r10.body.updatedCount, 10);

    const cfRoute = read("artifacts/linkcloud/functions/api/admin/help-articles.ts");
    assert.ok(cfRoute.includes("HELP_ARTICLE_BULK_CHUNK_SIZE"), "CF route must import HELP_ARTICLE_BULK_CHUNK_SIZE");
    assert.ok(cfRoute.includes("maxBulkIds: HELP_ARTICLE_BULK_CHUNK_SIZE"), "CF route must enforce maxBulkIds: HELP_ARTICLE_BULK_CHUNK_SIZE");
  });

  // 25. Verified external subrequest count per chunk stays safely below CF Free 50-subrequest cap
  await check("25. Verified subrequest budget per 10-article chunk (30 Firestore + <=4 auth = 34 <= 50 CF Free limit)", async () => {
    const core = loadFreshCmsCore();
    const storage = makeIdempotentAuditStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    storage.counters.getDoc = 0;
    storage.counters.setDoc = 0;
    storage.counters.addAuditLog = 0;

    const tenIds = Array.from({ length: 10 }, (_, i) => `default-help-${String(i + 1).padStart(3, "0")}`);
    await core.handleAdminUpdateHelpArticle(
      storage,
      WEBMASTER_ACTOR,
      { bulkAction: { ids: tenIds, action: "publish", idempotencyKey: "k_budget_1" } },
      { maxBulkIds: 10 }
    );

    assert.strictEqual(storage.counters.getDoc, 10, "Expected 1 getDoc per article");
    assert.strictEqual(storage.counters.setDoc, 10, "Expected 1 setDoc per article");
    assert.strictEqual(storage.counters.addAuditLog, 10, "Expected 1 addAuditLog per article");
    const firestoreSubrequests = storage.counters.getDoc + storage.counters.setDoc + storage.counters.addAuditLog;
    const coldAuthSubrequests = 4; // oauth2 token + accounts:lookup + webmaster/{uid} + fallback users/{uid}
    assert.strictEqual(firestoreSubrequests, 30);
    assert.ok(firestoreSubrequests + coldAuthSubrequests <= 50, "Cold 10-article chunk must stay <= 50 CF Free limit");
    assert.strictEqual(firestoreSubrequests + coldAuthSubrequests, 34);

    // Verify retryAuditOnly uses even fewer subrequests (2 per article -> 20 + 4 = 24 <= 50)
    storage.counters.getDoc = 0;
    storage.counters.setDoc = 0;
    storage.counters.addAuditLog = 0;
    await core.handleAdminUpdateHelpArticle(
      storage,
      WEBMASTER_ACTOR,
      { bulkAction: { ids: tenIds, action: "publish", idempotencyKey: "k_budget_1", retryAuditOnly: true } },
      { maxBulkIds: 10 }
    );
    assert.strictEqual(storage.counters.setDoc, 0, "retryAuditOnly must NEVER call setDoc");
    assert.strictEqual(storage.counters.getDoc + storage.counters.addAuditLog, 20);
  });

  // 26. Sequential chunk processing of 25 articles (sizes [10, 10, 5]) + progress tracking
  await check("26. runHelpArticleBulkInChunks splits 25 articles into sequential [10, 10, 5] calls with live progress", async () => {
    const core = loadFreshCmsCore();
    const storage = makeIdempotentAuditStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);
    // Seed 1 extra custom article so we have 25 articles total
    storage.docs.set("help_articles/custom-help-025", {
      id: "custom-help-025",
      title: "Custom 25",
      status: "draft",
      enabled: true,
      audience: "public",
      language: "en",
    });

    const all25 = [
      ...Array.from({ length: 24 }, (_, i) => `default-help-${String(i + 1).padStart(3, "0")}`),
      "custom-help-025",
    ];
    const callSizes = [];
    const progressEvents = [];

    const summary = await clientMod.runHelpArticleBulkInChunks(null, all25, "publish", {
      baseIdempotencyKey: "seq25test",
      retryDelayMs: 0,
      onProgress: (p) => progressEvents.push(p),
      invokeChunk: async ({ ids, action, idempotencyKey }) => {
        callSizes.push(ids.length);
        assert.ok(ids.length <= 10, "Never send >10 IDs in a single chunk invocation");
        const r = await core.handleAdminUpdateHelpArticle(
          storage,
          WEBMASTER_ACTOR,
          { bulkAction: { ids, action, idempotencyKey } },
          { maxBulkIds: 10 }
        );
        return r.body;
      },
    });

    assert.deepStrictEqual(callSizes, [10, 10, 5]);
    assert.strictEqual(summary.totalChunks, 3);
    assert.strictEqual(summary.completedChunks, 3);
    assert.strictEqual(summary.interrupted, false);
    assert.strictEqual(summary.updatedIds.length, 25);
    assert.strictEqual(summary.auditFailedIds.length, 0);
    assert.strictEqual(progressEvents.length, 3);
    assert.strictEqual(progressEvents[0].processedCount, 10);
    assert.strictEqual(progressEvents[1].processedCount, 20);
    assert.strictEqual(progressEvents[2].processedCount, 25);
    assert.strictEqual(storage.auditById.size, 25, "Exactly 25 unique audit entries expected");
  });

  // 27. Network interruption & safe resume without duplicating updates or audit logs
  await check("27. Network interruption stops cleanly; resume reuses idempotencyKey with zero duplicate updates or audits", async () => {
    const core = loadFreshCmsCore();
    const storage = makeIdempotentAuditStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(storage, WEBMASTER_ACTOR);

    const all24 = Array.from({ length: 24 }, (_, i) => `default-help-${String(i + 1).padStart(3, "0")}`);
    let droppedChunk2 = false;
    const seenKeys = [];

    // Simulate response drop AFTER server already processed chunk 2 (worst-case network cut!)
    const interrupted = await clientMod.runHelpArticleBulkInChunks(null, all24, "publish", {
      baseIdempotencyKey: "drop24test",
      maxRetries: 1,
      retryDelayMs: 0,
      invokeChunk: async ({ ids, action, idempotencyKey }) => {
        seenKeys.push(idempotencyKey);
        if (ids[0] === "default-help-011" && !droppedChunk2) {
          droppedChunk2 = true;
          // Server applied chunk 2 before connection dropped
          await core.handleAdminUpdateHelpArticle(
            storage,
            WEBMASTER_ACTOR,
            { bulkAction: { ids, action, idempotencyKey } },
            { maxBulkIds: 10 }
          );
          const err = new Error("Network connection reset");
          err.status = 0;
          throw err;
        }
        // Fail again on auto-retry to test manual resume path
        if (ids[0] === "default-help-011") {
          const err = new Error("Offline");
          err.status = 0;
          throw err;
        }
        const r = await core.handleAdminUpdateHelpArticle(
          storage,
          WEBMASTER_ACTOR,
          { bulkAction: { ids, action, idempotencyKey } },
          { maxBulkIds: 10 }
        );
        return r.body;
      },
    });

    assert.strictEqual(interrupted.interrupted, true);
    assert.strictEqual(interrupted.completedChunks, 1);
    assert.strictEqual(interrupted.updatedIds.length, 10);
    assert.strictEqual(interrupted.unprocessedIds.length, 14);
    assert.strictEqual(seenKeys[1], seenKeys[2], "Auto-retry MUST reuse the exact same chunk idempotencyKey");

    const auditCountBeforeResume = storage.auditById.size;
    assert.strictEqual(auditCountBeforeResume, 20, "Chunks 1 and 2 already wrote 20 unique audits server-side");

    // Manual resume uses resumeChunkKeyMap (same idempotencyKey for chunk 2)
    const resumed = await clientMod.runHelpArticleBulkInChunks(
      null,
      interrupted.unprocessedIds,
      "publish",
      {
        idKeyMap: interrupted.resumeChunkKeyMap,
        retryDelayMs: 0,
        invokeChunk: async ({ ids, action, idempotencyKey }) => {
          const r = await core.handleAdminUpdateHelpArticle(
            storage,
            WEBMASTER_ACTOR,
            { bulkAction: { ids, action, idempotencyKey } },
            { maxBulkIds: 10 }
          );
          return r.body;
        },
      }
    );

    assert.strictEqual(resumed.interrupted, false);
    assert.strictEqual(resumed.unchangedIds.length, 10, "Chunk 2 articles already published must report unchanged");
    assert.strictEqual(resumed.updatedIds.length, 4, "Chunk 3 articles must update cleanly");
    assert.strictEqual(storage.auditById.size, 24, "Zero duplicate audit entries after resume");
    const bulkAuditLogs = storage.auditLogs.filter((a) => a.auditId && String(a.target || "").startsWith("help_articles/"));
    assert.strictEqual(bulkAuditLogs.length, 24, "Create-if-absent prevents duplicate bulk audit records");
  });

  // 28. Audit-log failure separation: updatedIds vs failedIds vs auditFailedIds
  await check("28. Audit-log write failure reports 'updated but audit logging failed' and separates auditFailedIds from failedIds", async () => {
    const core = loadFreshCmsCore();
    const base = makeIdempotentAuditStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(base, WEBMASTER_ACTOR);

    const auditFlaky = {
      ...base,
      async addAuditLog(entry) {
        if (entry.target === "help_articles/default-help-002") {
          throw new Error("Simulated audit log write outage");
        }
        return base.addAuditLog(entry);
      },
    };

    const res = await core.handleAdminUpdateHelpArticle(
      auditFlaky,
      WEBMASTER_ACTOR,
      {
        bulkAction: {
          ids: ["default-help-001", "default-help-002", "default-help-003"],
          action: "publish",
          idempotencyKey: "auditfail_01",
        },
      },
      { maxBulkIds: 10 }
    );

    assert.strictEqual(res.status, 207);
    assert.strictEqual(res.body.success, false, "Must NEVER report full success when audit logging failed");
    assert.strictEqual(res.body.auditWarning, true);
    assert.deepStrictEqual(res.body.failedIds, [], "Updated article MUST NOT appear in failedIds");
    assert.deepStrictEqual(res.body.auditFailedIds, ["default-help-002"]);
    assert.deepStrictEqual(res.body.updatedIds.sort(), [
      "default-help-001",
      "default-help-002",
      "default-help-003",
    ]);
    assert.ok(
      res.body.message.includes("updated but audit logging failed"),
      `Expected explicit audit failure wording, got: ${res.body.message}`
    );

    // Article #002 really IS published in storage
    const doc2 = await base.getDoc("help_articles/default-help-002");
    assert.strictEqual(doc2.status, "published");
    assert.strictEqual(base.auditById.size, 2, "Only #001 and #003 succeeded writing audit logs");
  });

  // 29. Audit-log retry recovers missing audit without re-writing article or duplicating existing audits
  await check("29. retryHelpArticleAuditLogs / retryAuditOnly recovers audit without re-updating article or duplicating audits", async () => {
    const core = loadFreshCmsCore();
    const base = makeIdempotentAuditStorage();
    await core.handleAdminRestoreMissingDefaultHelpArticles(base, WEBMASTER_ACTOR);

    let failAuditOnce = true;
    const flaky = {
      ...base,
      async addAuditLog(entry) {
        if (failAuditOnce && entry.target === "help_articles/default-help-002") {
          throw new Error("Transient audit outage");
        }
        return base.addAuditLog(entry);
      },
    };

    const first = await clientMod.runHelpArticleBulkInChunks(
      null,
      ["default-help-001", "default-help-002"],
      "publish",
      {
        baseIdempotencyKey: "auditretry_01",
        retryDelayMs: 0,
        invokeChunk: async ({ ids, action, idempotencyKey }) => {
          const r = await core.handleAdminUpdateHelpArticle(
            flaky,
            WEBMASTER_ACTOR,
            { bulkAction: { ids, action, idempotencyKey } },
            { maxBulkIds: 10 }
          );
          return r.body;
        },
      }
    );
    assert.deepStrictEqual(first.auditFailedIds, ["default-help-002"]);
    assert.strictEqual(base.auditById.size, 1);

    // Audit service recovers; retry BOTH #001 (already logged) and #002 (missing)
    failAuditOnce = false;
    const setDocCountBefore = base.counters.setDoc;
    const retryMap = {
      "default-help-001": first.retryAuditKeyMap["default-help-002"],
      "default-help-002": first.retryAuditKeyMap["default-help-002"],
    };

    const retried = await clientMod.retryHelpArticleAuditLogs(null, retryMap, "publish", {
      invokeChunk: async (payload) => {
        const r = await core.handleAdminUpdateHelpArticle(
          flaky,
          WEBMASTER_ACTOR,
          { bulkAction: payload },
          { maxBulkIds: 10 }
        );
        return r.body;
      },
    });

    assert.strictEqual(base.counters.setDoc, setDocCountBefore, "Retry audit MUST NEVER re-write article documents");
    assert.strictEqual(retried.auditFailedIds.length, 0);
    assert.deepStrictEqual(retried.auditRecoveredIds.sort(), ["default-help-001", "default-help-002"]);
    assert.strictEqual(base.auditById.size, 2, "Must have exactly 2 unique audit entries (no duplicate for #001)");
    const bulkAuditLogs = base.auditLogs.filter((a) => a.auditId && String(a.target || "").startsWith("help_articles/"));
    assert.strictEqual(bulkAuditLogs.length, 2, "Existing bulk audit log for #001 must NOT be duplicated");
  });

  // 30. Selection limit UX & idempotent audit adapters verification
  await check("30. Admin UI enforces 10-row selection cap, progress bar, audit warning/retry UX & idempotent adapters", async () => {
    const adminUi = read("artifacts/linkcloud/src/pages/admin-settings.tsx");
    assert.ok(adminUi.includes("HELP_ARTICLE_BULK_CHUNK_SIZE"), "UI must reference HELP_ARTICLE_BULK_CHUNK_SIZE");
    assert.ok(adminUi.includes("selectedHelpArticleIds.length >= HELP_ARTICLE_BULK_CHUNK_SIZE"), "UI must disable extra checkboxes at 10");
    assert.ok(adminUi.includes("updated but audit logging failed"), "UI must explicitly report audit logging failure");
    assert.ok(adminUi.includes("Retry failed audit logs"), "UI must expose one-click audit retry button");
    assert.ok(adminUi.includes("Resume remaining"), "UI must expose one-click resume button for interrupted/failed chunks");
    assert.ok(adminUi.includes("Processing chunk"), "UI must render live chunk progress indicator");
    assert.ok(adminUi.includes("Process all"), "UI must allow sequential chunk processing of larger batches");

    const cfAdapter = read("artifacts/linkcloud/functions/api/admin/_cms-cf.ts");
    assert.ok(cfAdapter.includes("firestoreCreateDocIfAbsent"), "CF adapter must use firestoreCreateDocIfAbsent for deterministic auditId");

    const nodeAdapter = read("artifacts/linkcloud/src/server/cms-api.ts");
    assert.ok(nodeAdapter.includes(".create(docBody)"), "Node adapter must use .create() for deterministic auditId");
    assert.ok(nodeAdapter.includes("ALREADY_EXISTS"), "Node adapter must ignore ALREADY_EXISTS on idempotent retry");
  });

  console.log(`\nResult: ${passed} passed, ${failed} failed (total ${passed + failed})`);
  process.exit(failed > 0 ? 1 : 0);
})();
