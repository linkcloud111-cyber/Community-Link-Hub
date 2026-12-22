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

    const res = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.articles.length, 24, "Expected 24 installed articles after first admin load");
    assert.ok(storage.docs.has(seedMod.DEFAULT_HELP_SEED_MARKER_PATH), "Seed marker must be created");
  });

  // 2. Single deleted default article automatically restored
  await check("2. Single deleted default article automatically restored with original ID, default content & restoredAt", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);

    const targetId = "default-help-003";
    const expected = seedMod.DEFAULT_HELP_ARTICLES.find((a) => a.id === targetId);
    const delRes = await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, targetId);
    assert.strictEqual(delRes.status, 200);
    assert.ok(!storage.docs.has(`help_articles/${targetId}`));

    const listRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.strictEqual(listRes.status, 200);
    const restored = listRes.body.articles.find((a) => a.id === targetId);
    assert.ok(restored, "Deleted default article must be recreated");
    assert.strictEqual(restored.title, expected.title);
    assert.strictEqual(restored.content, expected.content);
    assert.strictEqual(restored.audience, expected.audience);
    assert.strictEqual(restored.status, "draft");
    assert.strictEqual(restored.enabled, true);
    assert.ok(restored.restoredAt, "restoredAt timestamp must be recorded");
    assert.strictEqual(restored.lastRestoredBy, WEBMASTER_ACTOR.uid);
  });

  // 3. Multiple deleted default articles all restored
  await check("3. Multiple deleted default articles are all automatically restored", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);

    const toDelete = ["default-help-001", "default-help-010", "default-help-019"];
    for (const id of toDelete) {
      await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, id);
    }
    assert.strictEqual(storage.docs.size - 1, 21, "Expected 21 articles + 1 marker before restore");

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
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);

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

    // Trigger another seed/restore by deleting a different default article
    await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, "default-help-004");
    const listRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    const edited = listRes.body.articles.find((a) => a.id === "default-help-002");
    assert.strictEqual(edited.title, "Custom Edited Browse Guide");
    assert.strictEqual(edited.content, "Webmaster customized instructions.");
    assert.strictEqual(edited.status, "published");
    assert.strictEqual(edited.audience, "member");
    assert.strictEqual(edited.createdAt, originalCreatedAt);
  });

  // 5. Existing Disabled default articles remain Disabled
  await check("5. Existing Disabled default articles remain Disabled after auto-seed reload", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);

    const upd = await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      id: "default-help-005",
      enabled: false,
      status: "published",
    });
    assert.strictEqual(upd.status, 200);
    assert.strictEqual(upd.body.article.enabled, false);

    // Delete another article to ensure auto-restore executes while #005 is disabled
    await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, "default-help-006");
    const listRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    const disabledItem = listRes.body.articles.find((a) => a.id === "default-help-005");
    assert.strictEqual(disabledItem.enabled, false, "Auto-seed must NEVER re-enable a Disabled article");
    assert.strictEqual(disabledItem.status, "published");
  });

  // 6. Custom articles remain untouched
  await check("6. Custom articles remain untouched and are never recreated after deletion", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);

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

    const listRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    assert.ok(listRes.body.articles.find((a) => a.id === keepId), "Kept custom article must remain");
    assert.ok(!listRes.body.articles.find((a) => a.id === dropId), "Deleted custom article must NOT be recreated");
    assert.strictEqual(listRes.body.articles.length, 25);
  });

  // 7. Restored articles are Draft + Enabled
  await check("7. Restored articles are always Draft + Enabled even if previously Published + Disabled", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);

    await core.handleAdminUpdateHelpArticle(storage, WEBMASTER_ACTOR, {
      id: "default-help-007",
      status: "published",
      enabled: false,
    });
    await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, "default-help-007");

    const listRes = await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
    const restored = listRes.body.articles.find((a) => a.id === "default-help-007");
    assert.strictEqual(restored.status, "draft");
    assert.strictEqual(restored.enabled, true);
  });

  // 8. No automatic publication
  await check("8. Initial install and restored articles are never automatically published", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();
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
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);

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
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);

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
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);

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
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);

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

    // Unauthorized caller (no actor) must NOT trigger seeding
    const emptyStorage = makeMemoryCmsStorage();
    await core.handleAdminListHelpArticles(emptyStorage, undefined);
    assert.strictEqual(emptyStorage.docs.size, 0, "Unauthenticated/missing actor must not seed");
    const seedDirect = await core.seedDefaultHelpArticlesIfNeeded(emptyStorage, { uid: "", email: "" });
    assert.strictEqual(seedDirect.createdCount, 0, "Empty actor uid must not seed");

    // Verify CF & Node route handlers fail closed and prevent caching of authenticated responses
    const cfPublic = read("artifacts/linkcloud/functions/api/help-articles.ts");
    assert.ok(cfPublic.includes("resolveOptionalHelpViewerRole"), "CF public route must verify optional Bearer token");
    assert.ok(cfPublic.includes("private, no-store"), "CF public route must set private, no-store when auth header present");
    assert.ok(cfPublic.includes("Vary"), "CF public route must set Vary: Authorization");

    const cfAdmin = read("artifacts/linkcloud/functions/api/admin/help-articles.ts");
    assert.ok(cfAdmin.includes("requireWebmasterAuth"), "CF admin route must require Webmaster auth");
    assert.ok(cfAdmin.includes("resolveWebmasterActorEmail"), "CF admin route must pass actor to handleAdminListHelpArticles");

    const cfAuth = read("artifacts/linkcloud/functions/api/admin/_admin-common.ts");
    assert.ok(cfAuth.includes('if (!authHeader.startsWith("Bearer ")) return "public"'), "CF auth helper must fail closed to public");

    const nodeApi = read("artifacts/linkcloud/src/server/cms-api.ts");
    assert.ok(nodeApi.includes("resolveNodeHelpViewerRole"), "Node API must verify optional Bearer token");
    assert.ok(nodeApi.includes("private, no-store"), "Node API must set private, no-store when auth header present");
    assert.ok(nodeApi.includes("handleAdminListHelpArticles(ctx.storage, ctx.actor)"), "Node admin API must pass actor");
  });

  // 13. Concurrent requests cannot create duplicates
  await check("13. Concurrent requests across distinct adapter instances create no duplicates or duplicate audit logs", async () => {
    const core = loadFreshCmsCore();
    const sharedDocs = new Map();
    const sharedAudit = [];
    const s1 = makeMemoryCmsStorage({ docs: sharedDocs, auditLogs: sharedAudit });
    const s2 = makeMemoryCmsStorage({ docs: sharedDocs, auditLogs: sharedAudit });
    const s3 = makeMemoryCmsStorage({ docs: sharedDocs, auditLogs: sharedAudit });

    await Promise.all([
      core.handleAdminListHelpArticles(s1, WEBMASTER_ACTOR),
      core.handleAdminListHelpArticles(s2, WEBMASTER_ACTOR),
      core.handleAdminListHelpArticles(s3, WEBMASTER_ACTOR),
    ]);

    const articleKeys = Array.from(sharedDocs.keys()).filter((k) => k.startsWith("help_articles/"));
    assert.strictEqual(articleKeys.length, 24, `Expected exactly 24 unique articles, got ${articleKeys.length}`);
    const seedAudits = sharedAudit.filter((l) => l.action === "Help Article Default Seed");
    assert.strictEqual(seedAudits.length, 1, `Expected 1 initial seed audit log, got ${seedAudits.length}`);
  });

  // 14. Granular audit logging
  await check("14. Audit logs record Created, Updated, Enabled, Disabled, Published, Returned to Draft, Deleted & Auto-Restored with actor UID, ID & UTC timestamp", async () => {
    const core = loadFreshCmsCore();
    const storage = makeMemoryCmsStorage();

    // Initial install -> Help Article Default Seed
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);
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
    // Delete default + Auto-Restore
    await core.handleAdminDeleteHelpArticle(storage, WEBMASTER_ACTOR, "default-help-009");
    await core.handleAdminListHelpArticles(storage, WEBMASTER_ACTOR);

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
      "Help Article Default Auto-Seed Restored",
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
    assert.ok(adminUi.includes("no manual seed button"), "admin-settings.tsx must explain auto-seed/auto-restore without manual seed button");
    assert.ok(adminUi.includes("formatIstTimestamp"), "admin-settings.tsx must show IST timestamps");
  });

  console.log(`\nResult: ${passed} passed, ${failed} failed (total ${passed + failed})`);
  process.exit(failed > 0 ? 1 : 0);
})();
