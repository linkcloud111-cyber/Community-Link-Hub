/**
 * LinkCloud — B8 Bulk Group Import & Bulk Management Comprehensive Test Suite (TDD)
 * Covers:
 *  - Policy constants, Spark daily write warning, header-only CSV template
 *  - Invite-link normalization & SHA-256 hash index (link-index.ts)
 *  - CSV / Paste / Manual / .xlsx-.xlsm parser matrix (BOM, quotes, newlines, ,/;/\t, Hindi)
 *  - Header alias auto-mapping, validator parity w/ submission, taxonomy & location matching, fuzzy suggestions
 *  - HTML/control-char stripping, formula injection neutralization, prototype-pollution protection
 *  - Server import engine (kill switch, daily write budget, atomic link reservation, idempotent chunks, zero fabricated owner/fields)
 *  - Bulk management (max 100 IDs, approve/reject/hide/unhide/suspend/edit diff preview, zero owner emails, PII-free export)
 *  - History & rollback dry-run/apply (never approved/edited/reported, deletes link index & counters)
 *  - CF Function route auth (401/403), CORS allowlist, oversized 413, malformed JSON 400
 *  - Firestore rules default-deny isolation check (byte-identical 30,903 B)
 *  - 2,000-row parse + validate performance check
 */
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD B0-B8 BULK IMPORT & MANAGEMENT SUITE ===");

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

const tmpFiles = [];
function createCfMockPlugin(globalKey) {
  return {
    name: `mock-${globalKey}`,
    setup(build) {
      build.onResolve({ filter: /email-change\/_firestore$/ }, () => ({ path: "fs", namespace: "m" }));
      build.onResolve({ filter: /email-change\/_firebase-admin$/ }, () => ({ path: "fa", namespace: "m" }));
      build.onResolve({ filter: /_admin-common$/ }, () => ({ path: "ac", namespace: "m" }));
      build.onResolve({ filter: /_cache$/ }, () => ({ path: "cache", namespace: "m" }));
      build.onLoad({ filter: /.*/, namespace: "m" }, (args) => {
        if (args.path === "cache") {
          return {
            contents:
              "module.exports = { invalidateCfDirectoryCaches: async () => {}, purgeCfSitemapEdgeCache: async () => {} };",
          };
        }
        return { contents: `module.exports = globalThis.${globalKey}.${args.path};` };
      });
    },
  };
}

async function bundleMod(relPath, tag, globalKey) {
  const full = path.join(appRoot, relPath);
  if (!fs.existsSync(full)) return null;
  const out = path.join(repoRoot, `.tmp-b8-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.cjs`);
  tmpFiles.push(out);
  await esbuild.build({
    entryPoints: [full],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    outfile: out,
    plugins: globalKey ? [createCfMockPlugin(globalKey)] : [],
  });
  return require(out);
}

function makeInMemoryStore() {
  const docs = new Map();
  const auditLogs = [];
  const emailsSent = [];
  const store = {
    docs,
    auditLogs,
    emailsSent,
    async getDoc(p) {
      return docs.has(p) ? JSON.parse(JSON.stringify(docs.get(p))) : null;
    },
    async setDoc(p, d, merge = false) {
      const prev = merge && docs.has(p) ? docs.get(p) : {};
      const id = p.split("/").pop();
      docs.set(p, { ...JSON.parse(JSON.stringify(prev)), ...JSON.parse(JSON.stringify(d)), id });
    },
    async setDocMerge(p, d) {
      await store.setDoc(p, d, true);
    },
    async createDocIfAbsent(p, d) {
      if (docs.has(p)) return false;
      const id = p.split("/").pop();
      docs.set(p, { ...JSON.parse(JSON.stringify(d)), id });
      return true;
    },
    async deleteDoc(p) {
      docs.delete(p);
    },
    async listCollection(col, maxDocs = 5000) {
      const out = [];
      for (const [k, v] of docs.entries()) {
        if (k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes("/")) {
          out.push(JSON.parse(JSON.stringify({ id: k.slice(col.length + 1), ...v })));
          if (out.length >= maxDocs) break;
        }
      }
      return out;
    },
    async queryField(col, field, val, maxDocs = 100) {
      const out = [];
      for (const [k, v] of docs.entries()) {
        if (k.startsWith(`${col}/`) && !k.slice(col.length + 1).includes("/") && v[field] === val) {
          out.push(JSON.parse(JSON.stringify({ id: k.slice(col.length + 1), ...v })));
          if (out.length >= maxDocs) break;
        }
      }
      return out;
    },
    async writeAuditLog(docId, data) {
      auditLogs.push({ id: docId, ...data });
      docs.set(`audit_logs/${docId}`, data);
    },
    async invalidateCaches() {},
  };
  return store;
}

async function run() {
  try {
    const policy = await bundleMod("src/lib/bulk-import-policy.ts", "policy");
    const linkIdx = await bundleMod("src/lib/link-index.ts", "linkidx");
    const parser = await bundleMod("src/lib/bulk-import-parser.ts", "parser");
    const validator = await bundleMod("src/lib/bulk-import-validator.ts", "validator");
    const core = await bundleMod("src/server/bulk-import-core.ts", "core");
    const csv = await bundleMod("src/lib/csv.ts", "csv");

    check(Boolean(policy), "bulk-import-policy.ts module exists and bundles");
    check(Boolean(linkIdx), "link-index.ts module exists and bundles");
    check(Boolean(parser), "bulk-import-parser.ts module exists and bundles");
    check(Boolean(validator), "bulk-import-validator.ts module exists and bundles");
    check(Boolean(core), "bulk-import-core.ts module exists and bundles");

    if (!policy || !linkIdx || !parser || !validator || !core) {
      console.log(`\nB8 SUMMARY (TDD BASELINE): ${passed} passed, ${failed} failed`);
      process.exit(failed > 0 ? 1 : 0);
    }

    // 1. Policy checks
    check(
      policy.BULK_IMPORT_LIMITS.maxFileSizeBytes === 5 * 1024 * 1024 &&
        policy.BULK_IMPORT_LIMITS.maxRows === 2000 &&
        policy.BULK_IMPORT_LIMITS.chunkSize === 25 &&
        policy.BULK_IMPORT_LIMITS.concurrency === 1 &&
        policy.BULK_IMPORT_LIMITS.maxBulkActionIds === 100 &&
        policy.BULK_IMPORT_LIMITS.sparkDailyWriteLimit === 20000,
      "Policy constants match approved limits (5MB, 2000 rows, chunk 25, conc 1, 100 ids, 20k Spark)"
    );
    const tpl = policy.buildHeaderOnlyCsvTemplate();
    const tplLines = tpl.trim().split(/\r?\n/);
    check(tplLines.length === 1 && tplLines[0].includes("name") && tplLines[0].includes("joinUrl"), "Template CSV is strictly header-only (zero fake sample rows)");

    // 2. Link normalization & hash index
    const n1 = linkIdx.normalizeInviteLink("HTTPS://www.chat.whatsapp.com/ABC123xyz/?utm_source=fb&fbclid=999");
    const n2 = linkIdx.normalizeInviteLink("https://chat.whatsapp.com/ABC123xyz/");
    const h1 = await linkIdx.computeInviteLinkHash(n1);
    const h2 = await linkIdx.computeInviteLinkHash(n2);
    check(n1 === n2 && h1 === h2 && /^[0-9a-f]{64}$/.test(h1), "Invite-link normalization strips www, trailing slash, tracking params and produces deterministic SHA-256");

    const tg1 = linkIdx.normalizeInviteLink("http://telegram.me/IndiaDevGroup?ref=1");
    const tg2 = linkIdx.normalizeInviteLink("https://t.me/indiadevgroup");
    check(tg1 === tg2, "Telegram links normalize telegram.me/http to canonical https://t.me/...");

    // 3. Parser matrix
    const bomCsv = '\uFEFFname;platform;category;state;district;city;language;description;tags;joinUrl\n"पुणे टेक, ग्रुप";WhatsApp;Technology;Maharashtra;Pune;Pune;Hindi;"Line 1\nLine 2 description for community.";"tech,pune";https://chat.whatsapp.com/PuneTech1\n';
    const parsedBom = parser.parseTabularText(bomCsv);
    check(
      parsedBom.delimiter === ";" &&
        parsedBom.rows.length === 1 &&
        parsedBom.rows[0].name === "पुणे टेक, ग्रुप" &&
        parsedBom.rows[0].description.includes("Line 1\nLine 2"),
      "CSV parser handles BOM, semicolon delimiter, quoted comma, embedded newline, and Hindi Devanagari text"
    );

    const tsvPaste = "Group Name\tPlatform\tCategory\tState\tDistrict\tCity\tDescription\tTags\tInvite Link\nDelhi Coders\tTelegram\tTechnology\tDelhi\tNew Delhi\tNew Delhi\tA public coding discussion group for developers.\tcoding,delhi\thttps://t.me/delhicoders";
    const parsedPaste = parser.parseTabularText(tsvPaste);
    check(parsedPaste.delimiter === "\t" && parsedPaste.rows.length === 1 && parsedPaste.headers.length === 9, "Excel copy-paste TSV parses cleanly");

    const xlsxCheck = parser.validateImportFileMeta("groups.xlsx", 1024);
    const xlsmCheck = parser.validateImportFileMeta("macro.xlsm", 1024);
    const bigCheck = parser.validateImportFileMeta("huge.csv", 6 * 1024 * 1024);
    check(
      !xlsxCheck.ok && xlsxCheck.error.includes(".xlsx pending owner dependency approval"),
      ".xlsx rejected cleanly with '.xlsx pending owner dependency approval' notice"
    );
    check(!xlsmCheck.ok && /macro|\.xlsm/i.test(xlsmCheck.error), ".xlsm macro workbook is strictly rejected");
    check(!bigCheck.ok, "Files over 5 MB are rejected");

    const manualRow = parser.buildManualRow({
      name: "Manual Test Group",
      platform: "WhatsApp",
      category: "Education",
      state: "Maharashtra",
      district: "Pune",
      city: "Pune",
      language: "English",
      description: "A study community created through manual single-row entry.",
      tags: "study,pune",
      joinUrl: "https://chat.whatsapp.com/ManualStudy1",
    });
    check(manualRow.name === "Manual Test Group" && manualRow.joinUrl === "https://chat.whatsapp.com/ManualStudy1", "Manual single-row builder enters same pipeline");

    // 4. Header auto-mapping & prototype pollution stripping
    const mapped = policy.autoMapHeaders(["Group Name", "Invite Link", "Category", "State", "District", "City", "__proto__", "constructor"]);
    check(
      mapped["Group Name"] === "name" &&
        mapped["Invite Link"] === "joinUrl" &&
        !mapped["__proto__"] &&
        !mapped["constructor"],
      "Header auto-mapping resolves aliases and drops prototype-pollution keys"
    );

    // 5. Validator parity, taxonomy, location (custom city + fuzzy suggestions), HTML/control stripping, duplicates
    const refData = {
      categories: [
        { id: "technology", name: "Technology", enabled: true },
        { id: "disabled-cat", name: "Disabled Cat", enabled: false },
      ],
      platforms: [
        { id: "whatsapp", name: "WhatsApp", enabled: true, status: "active" },
        { id: "telegram", name: "Telegram", enabled: true, status: "active" },
      ],
      contentTypes: [{ id: "general", name: "General Discussion", enabled: true, status: "active" }],
      languages: [
        { id: "hindi", name: "Hindi", enabled: true, status: "active" },
        { id: "english", name: "English", enabled: true, status: "active" },
      ],
      states: [{ id: "maharashtra", name: "Maharashtra", enabled: true }],
      districts: [{ id: "mh-pune", name: "Pune", stateName: "Maharashtra", enabled: true }],
      cities: [{ id: "mh-pune-pune", name: "Pune", stateName: "Maharashtra", districtName: "Pune", enabled: true }],
      limits: {
        nameMaxLength: 100,
        taglineMaxLength: 120,
        descriptionMinLength: 20,
        descriptionMaxLength: 500,
        rulesMaxLength: 1000,
        maxTags: 10,
        requireGroupLogo: false,
        autoApproveGroups: false,
      },
    };

    const validRes = await validator.validateBulkRow(
      {
        name: "<b>Pune Devs</b>\x00",
        platform: "whatsapp",
        category: "Technology",
        state: "Maharashtra",
        district: "Pune",
        city: "Hinjewadi Town", // unknown city -> custom city allowed
        language: "English",
        minimumAge: "18+",
        description: "<script>alert(1)</script>Developer community based around Pune IT hubs.",
        tags: "tech, devs",
        joinUrl: "https://chat.whatsapp.com/ValidPune01",
        logoUrl: "https://cdn.linkcloud.test/logo.png",
      },
      refData
    );
    check(
      validRes.valid &&
        validRes.isCustomCity === true &&
        validRes.data.name === "Pune Devs" &&
        !validRes.data.description.includes("<script>") &&
        validRes.data.categoryId === "technology" &&
        /^[0-9a-f]{64}$/.test(validRes.rowHash),
      "Validator strips HTML/control chars, resolves taxonomy, flags unknown city as custom city, and computes rowHash"
    );

    const badStateRes = await validator.validateBulkRow(
      {
        name: "Bad State Group",
        platform: "WhatsApp",
        category: "Technology",
        state: "Maharastra", // typo for fuzzy suggestion
        district: "Pune",
        city: "Pune",
        description: "Testing fuzzy state suggestions when state is misspelled.",
        tags: "test",
        joinUrl: "https://chat.whatsapp.com/BadState01",
      },
      refData
    );
    check(
      !badStateRes.valid && badStateRes.errors.some((e) => e.includes("Maharashtra")),
      "Unknown/misspelled state fails with fuzzy suggestion 'Maharashtra'"
    );

    const badAgeRes = await validator.validateBulkRow(
      {
        name: "Bad Age Group",
        platform: "WhatsApp",
        category: "Technology",
        state: "Maharashtra",
        district: "Pune",
        city: "Pune",
        minimumAge: "99+",
        description: "Testing strict minimumAge allowlist rejection on import.",
        tags: "test",
        joinUrl: "https://chat.whatsapp.com/BadAge01",
      },
      refData
    );
    check(!badAgeRes.valid, "Invalid minimumAge outside allowed options is rejected");

    const disabledCatRes = await validator.validateBulkRow(
      {
        name: "Disabled Cat Group",
        platform: "WhatsApp",
        category: "Disabled Cat",
        state: "Maharashtra",
        district: "Pune",
        city: "Pune",
        description: "Testing rejection when category is disabled in taxonomy.",
        tags: "test",
        joinUrl: "https://chat.whatsapp.com/DisabledCat01",
      },
      refData
    );
    check(!disabledCatRes.valid, "Disabled taxonomy item is rejected");

    const badLogoRes = await validator.validateBulkRow(
      {
        name: "Bad Logo Group",
        platform: "WhatsApp",
        category: "Technology",
        state: "Maharashtra",
        district: "Pune",
        city: "Pune",
        logoUrl: "javascript:alert(1)",
        description: "Testing safe public Logo URL validation on bulk import.",
        tags: "test",
        joinUrl: "https://chat.whatsapp.com/BadLogo01",
      },
      refData
    );
    check(!badLogoRes.valid, "Unsafe javascript: logoUrl is rejected");

    const preview = await validator.validateBulkRowsBatch(
      [
        { name: "Group One", platform: "WhatsApp", category: "Technology", state: "Maharashtra", district: "Pune", city: "Pune", description: "First valid community description for duplicate test.", tags: "one", joinUrl: "https://chat.whatsapp.com/DupLink01" },
        { name: "Group Two", platform: "WhatsApp", category: "Technology", state: "Maharashtra", district: "Pune", city: "Pune", description: "Second row duplicating first row invite link.", tags: "two", joinUrl: "https://www.chat.whatsapp.com/DupLink01?utm_source=x" },
      ],
      refData
    );
    check(preview.validRows.length === 1 && preview.duplicateRows.length === 1, "In-file normalized duplicate detection catches second row");

    // 6. Server import engine
    const store = makeInMemoryStore();
    await store.setDoc("categories/technology", { name: "Technology", enabled: true, groupCount: 0 });
    await store.setDoc("platforms/whatsapp", { name: "WhatsApp", enabled: true, status: "active", groupCount: 0 });
    await store.setDoc("states/maharashtra", { name: "Maharashtra", enabled: true, groupCount: 0 });
    await store.setDoc("districts/mh-pune", { name: "Pune", stateName: "Maharashtra", enabled: true, groupCount: 0 });
    await store.setDoc("cities/mh-pune-pune", { name: "Pune", stateName: "Maharashtra", districtName: "Pune", enabled: true, groupCount: 0 });
    const blockedUrl = "https://chat.whatsapp.com/Blocked999";
    const blockedHash = await linkIdx.computeInviteLinkHash(linkIdx.normalizeInviteLink(blockedUrl));
    await store.setDoc(`blockedLinks/${blockedHash}`, { linkHash: blockedHash, reason: "Spam" });

    // Kill switch via settings/bulkImport
    await store.setDoc("settings/bulkImport", { enabled: false, dailyWriteBudget: 8000 });
    const killedRes = await core.runBulkImportChunkCore(store, { uid: "wm1", email: "wm@gmail.com" }, {
      batchId: "batch_test_1",
      chunkIndex: 0,
      totalRows: 1,
      rows: [{ name: "Test", platform: "WhatsApp", category: "Technology", state: "Maharashtra", district: "Pune", city: "Pune", description: "Long enough description for a community listing.", tags: "t", joinUrl: "https://chat.whatsapp.com/KillTest1" }],
    }, {});
    check(killedRes.status === 503, "Kill switch (settings/bulkImport.enabled=false) blocks import with 503");

    await store.setDoc("settings/bulkImport", { enabled: true, dailyWriteBudget: 8000 });
    const chunkPayload = {
      batchId: "batch_test_1",
      fileName: "test.csv",
      sourceType: "csv",
      chunkIndex: 0,
      totalRows: 3,
      rows: [
        { name: "Imported Valid A", platform: "WhatsApp", category: "Technology", state: "Maharashtra", district: "Pune", city: "Pune", description: "First imported community description for Pune residents.", tags: "pune,tech", joinUrl: "https://chat.whatsapp.com/ImpValidA" },
        { name: "Imported Blocked", platform: "WhatsApp", category: "Technology", state: "Maharashtra", district: "Pune", city: "Pune", description: "Blocked invite link should be rejected as duplicate/blocked.", tags: "pune", joinUrl: blockedUrl },
        { name: "Imported Valid B", platform: "WhatsApp", category: "Technology", state: "Maharashtra", district: "Pune", city: "Hinjewadi", description: "Second imported community with custom city name.", tags: "pune", joinUrl: "https://chat.whatsapp.com/ImpValidB" },
      ],
    };
    const imp1 = await core.runBulkImportChunkCore(store, { uid: "wm1", email: "wm@gmail.com" }, chunkPayload, {});
    check(
      imp1.status === 200 &&
        imp1.body.counts.created === 2 &&
        imp1.body.counts.duplicates === 1,
      "Import chunk creates 2 pending groups and skips 1 blocked link",
      JSON.stringify(imp1.body)
    );

    const importedGroups = await store.listCollection("groups");
    const sampleGrp = importedGroups[0];
    check(
      sampleGrp &&
        sampleGrp.status === "pending" &&
        !sampleGrp.submittedBy &&
        !sampleGrp.submittedByEmail &&
        !("batchId" in sampleGrp) &&
        !("rowHash" in sampleGrp) &&
        !("importMeta" in sampleGrp),
      "Public group doc has NO fabricated owner, NO email, and NO new import fields"
    );

    // Idempotent retry of same chunk
    const imp2 = await core.runBulkImportChunkCore(store, { uid: "wm1", email: "wm@gmail.com" }, chunkPayload, {});
    const afterRetryGroups = await store.listCollection("groups");
    check(
      imp2.status === 200 && imp2.body.idempotentSkip === true && afterRetryGroups.length === 2,
      "Re-sending identical (batchId, chunkIndex) is idempotent and creates 0 duplicate docs"
    );

    // Daily write budget check (valid config budget >= 100)
    await store.setDoc("settings/bulkImport", { enabled: true, dailyWriteBudget: 100 });
    await store.setDoc("counters/bulk_import_daily", { date: new Date().toISOString().slice(0, 10), writesUsed: 98 });
    const budgetRes = await core.runBulkImportChunkCore(store, { uid: "wm1", email: "wm@gmail.com" }, {
      batchId: "batch_budget",
      chunkIndex: 0,
      totalRows: 1,
      rows: [{ name: "Over Budget", platform: "WhatsApp", category: "Technology", state: "Maharashtra", district: "Pune", city: "Pune", description: "Should be blocked by daily write budget safeguard.", tags: "t", joinUrl: "https://chat.whatsapp.com/Budget01" }],
    }, {});
    check(budgetRes.status === 429, "Daily write budget blocks chunk with 429 when exceeded", JSON.stringify(budgetRes));
    await store.setDoc("settings/bulkImport", { enabled: true, dailyWriteBudget: 8000 });

    // 7. Bulk Management
    const [gA, gB] = importedGroups;
    const tooManyIds = Array.from({ length: 101 }, (_, i) => `g_${i}`);
    const overCap = await core.runBulkGroupsActionCore(store, { uid: "wm1", email: "wm@gmail.com" }, {
      action: "approve",
      groupIds: tooManyIds,
    });
    check(overCap.status === 400, "Bulk action enforces max 100 groupIds per request");

    const editDry = await core.runBulkGroupsActionCore(store, { uid: "wm1", email: "wm@gmail.com" }, {
      action: "edit",
      mode: "dry-run",
      groupIds: [gA.id],
      updates: { language: "English", __proto__: { hacked: true }, status: "approved" },
    });
    check(
      editDry.status === 200 &&
        editDry.body.mode === "dry-run" &&
        editDry.body.preview[0].changes.language &&
        !editDry.body.preview[0].changes.status,
      "Bulk edit dry-run previews allowlisted changes only and ignores disallowed fields",
      JSON.stringify(editDry.body)
    );

    const bulkApp = await core.runBulkGroupsActionCore(store, { uid: "wm1", email: "wm@gmail.com" }, {
      action: "approve",
      groupIds: [gA.id],
    });
    const summaryAfterApp = await store.getDoc("counters/groups_summary");
    check(
      bulkApp.status === 200 &&
        bulkApp.body.updatedIds.length === 1 &&
        store.emailsSent.length === 0 &&
        summaryAfterApp.approved === 1 &&
        summaryAfterApp.pending === 1,
      "Bulk approve updates status & counters with ZERO owner emails"
    );

    // 8. Rollback dry-run & apply (gA is approved -> ineligible; gB is pending, unedited, no reports -> eligible)
    const rbDry = await core.runBulkImportRollbackCore(store, { uid: "wm1", email: "wm@gmail.com" }, {
      batchId: "batch_test_1",
      mode: "dry-run",
    });
    check(
      rbDry.status === 200 &&
        rbDry.body.eligibleCount === 1 &&
        rbDry.body.ineligibleCount === 1 &&
        rbDry.body.eligible[0].groupId === gB.id &&
        rbDry.body.ineligible[0].groupId === gA.id &&
        /approved/i.test(rbDry.body.ineligible[0].reason),
      "Rollback dry-run marks approved group ineligible and unedited pending group eligible"
    );

    const rbBadPhrase = await core.runBulkImportRollbackCore(store, { uid: "wm1", email: "wm@gmail.com" }, {
      batchId: "batch_test_1",
      mode: "apply",
      confirmationPhrase: "WRONG",
    });
    check(rbBadPhrase.status === 400, "Rollback apply rejects missing/wrong confirmation phrase");

    const rbApply = await core.runBulkImportRollbackCore(store, { uid: "wm1", email: "wm@gmail.com" }, {
      batchId: "batch_test_1",
      mode: "apply",
      confirmationPhrase: policy.ROLLBACK_BATCH_CONFIRMATION_PHRASE,
    });
    const remainingGroups = await store.listCollection("groups");
    const linksAfterRb = await store.listCollection("groupLinks");
    check(
      rbApply.status === 200 &&
        rbApply.body.deletedCount === 1 &&
        remainingGroups.length === 1 &&
        remainingGroups[0].id === gA.id &&
        linksAfterRb.length === 1,
      "Rollback apply deletes only eligible group + its link-index entry and preserves approved group",
      JSON.stringify({ status: rbApply.status, deletedCount: rbApply.body.deletedCount, rem: remainingGroups.map((g) => g.id), gA: gA.id, links: linksAfterRb.length })
    );

    // 9. Formula-safe export helper check
    const formulaCell = csv.escapeCsvCell("=CMD|' /C calc'!A0");
    check(formulaCell.startsWith("\"'="), "Formula injection cell starting with = is neutralized");

    // 10. CF route auth (401/403) & CORS allowlist & oversized body 413
    globalThis.__B8_CF__ = {
      fs: {
        firestoreGetDoc: async () => null,
        firestoreSetDoc: async () => {},
        firestoreCreateDocIfAbsent: async () => true,
        firestoreDeleteDoc: async () => {},
        firestoreListCollection: async () => [],
        firestoreRunQueryField: async () => [],
      },
      fa: {
        getServiceAccount: () => ({ project_id: "mock" }),
        verifyFirebaseIdToken: async () => ({ uid: "u1", email: "u@gmail.com" }),
      },
      ac: {
        requireWebmasterAuth: async (req) => {
          const auth = req.headers.get("Authorization") || "";
          if (!auth) return { valid: false, response: new Response("401", { status: 401 }) };
          if (auth.includes("member")) return { valid: false, response: new Response("403", { status: 403 }) };
          return { valid: true, uid: "wm1", email: "wm@gmail.com" };
        },
        handleAdminFirestoreError: (_e, r) => new Response(JSON.stringify({ error: r }), { status: 500 }),
      },
    };
    const cfImport = await bundleMod("functions/api/admin/groups/import.ts", "cfimp", "__B8_CF__");
    const cfBulk = await bundleMod("functions/api/admin/groups/bulk.ts", "cfblk", "__B8_CF__");
    const cfBatches = await bundleMod("functions/api/admin/groups/import-batches.ts", "cfbat", "__B8_CF__");
    const cfRb = await bundleMod("functions/api/admin/groups/import-rollback.ts", "cfrb", "__B8_CF__");
    check(Boolean(cfImport && cfBulk && cfBatches && cfRb), "All 4 CF Function bulk import routes exist and bundle");
    if (cfImport && cfBulk && cfBatches && cfRb) {
      for (const [label, mod, method] of [
        ["import", cfImport, "onRequestPost"],
        ["bulk", cfBulk, "onRequestPost"],
        ["import-batches", cfBatches, "onRequestGet"],
        ["import-rollback", cfRb, "onRequestPost"],
      ]) {
        const r401 = await mod[method]({
          request: new Request(`https://community-link-hub.pages.dev/api/admin/groups/${label}`, { method: method === "onRequestGet" ? "GET" : "POST" }),
          env: {},
        });
        const r403 = await mod[method]({
          request: new Request(`https://community-link-hub.pages.dev/api/admin/groups/${label}`, {
            method: method === "onRequestGet" ? "GET" : "POST",
            headers: { Authorization: "Bearer member.tok.sig" },
          }),
          env: {},
        });
        check(r401.status === 401 && r403.status === 403, `CF /api/admin/groups/${label} rejects anon (401) & non-webmaster (403)`);
      }
      const hugeRes = await cfImport.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/admin/groups/import", {
          method: "POST",
          headers: { Authorization: "Bearer wm.tok.sig", "Content-Type": "application/json", Origin: "https://evil.invalid" },
          body: JSON.stringify({ data: "x".repeat(600 * 1024) }),
        }),
        env: {},
      });
      check(
        hugeRes.status === 413 && hugeRes.headers.get("Access-Control-Allow-Origin") !== "*",
        "CF /api/admin/groups/import rejects oversized chunk (413) with non-wildcard CORS"
      );
      const badJsonRes = await cfImport.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/admin/groups/import", {
          method: "POST",
          headers: { Authorization: "Bearer wm.tok.sig", "Content-Type": "application/json" },
          body: "{not-json",
        }),
        env: {},
      });
      check(badJsonRes.status === 400, "CF /api/admin/groups/import rejects malformed JSON (400)");
    }

    // 11. Firestore rules isolation check (W6: content assertions replace stale 30,903 B size check after L4 hardening)
    const rulesBuf = fs.readFileSync(path.join(appRoot, "firestore.rules"));
    const rulesTxt = rulesBuf.toString("utf8");
    const newCols = ["importBatches", "groupImportMeta", "groupLinks", "blockedLinks"];
    check(
      rulesBuf.length > 10000 &&
        rulesTxt.includes("match /{document=**}") &&
        rulesTxt.includes("allow read, write: if false;") &&
        newCols.every((c) => !rulesTxt.includes(`match /${c}/`)),
      `firestore.rules (${rulesBuf.length} B) retains default-deny and blocks all client access to server-only bulk-import collections`
    );

    // 12. 2,000-row parse + validate perf benchmark
    const startMs = Date.now();
    const lines2k = ["name,platform,category,state,district,city,description,tags,joinUrl"];
    for (let i = 0; i < 2000; i++) {
      lines2k.push(`"Group ${i}",WhatsApp,Technology,Maharashtra,Pune,Pune,"Community description number ${i} for testing scale.","tech,pune",https://chat.whatsapp.com/Scale${i}`);
    }
    const parsed2k = parser.parseTabularText(lines2k.join("\n"));
    const elapsedMs = Date.now() - startMs;
    check(parsed2k.rows.length === 2000 && elapsedMs < 3000, `2,000-row CSV parse completes under 3s (${elapsedMs}ms)`);

    // 13. UI, lazy-loading, PII-free selected export, submit.ts link-index, and Node dev wiring checks
    const adminGroupsSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-groups.tsx"), "utf8");
    const submitCfSrc = fs.readFileSync(path.join(appRoot, "functions/api/groups/submit.ts"), "utf8");
    const viteCfgSrc = fs.readFileSync(path.join(appRoot, "vite.config.ts"), "utf8");
    const uiFiles = [
      "src/components/admin/BulkImportWizard.tsx",
      "src/components/admin/BulkEditModal.tsx",
      "src/components/admin/ImportHistoryModal.tsx",
    ];
    for (const rel of uiFiles) {
      const content = fs.readFileSync(path.join(appRoot, rel), "utf8");
      const noHex = !/#[0-9a-fA-F]{3,8}\b/.test(content);
      const noDialogs = !/\bwindow\.(alert|confirm|prompt)\b/.test(content);
      const noHashHref = !/href=["']#["']/.test(content);
      const noTodo = !/\b(TODO|FIXME|example\.com)\b/i.test(content);
      check(noHex && noDialogs && noHashHref && noTodo, `${rel} passes hygiene checks (semantic tokens, no alert/confirm/# href/TODO)`);
    }
    check(
      adminGroupsSrc.includes("lazy(() => import(\"@/components/admin/BulkImportWizard\"))") &&
        adminGroupsSrc.includes("lazy(() => import(\"@/components/admin/BulkEditModal\"))") &&
        adminGroupsSrc.includes("lazy(() => import(\"@/components/admin/ImportHistoryModal\"))") &&
        !adminGroupsSrc.includes("bulkApproveGroups"),
      "admin-groups.tsx lazy-loads all 3 bulk modals and routes bulk actions through server API only"
    );
    const exportSelectedBlock = adminGroupsSrc.slice(
      adminGroupsSrc.indexOf("handleExportSelectedCSV"),
      adminGroupsSrc.indexOf("executeBulkAction")
    );
    check(
      exportSelectedBlock.includes("buildCsvDocument") &&
        !/Submitter (Name|Email)/i.test(exportSelectedBlock),
      "Export Selected CSV is formula-safe and omits submitter PII"
    );
    check(
      submitCfSrc.includes("GROUP_LINKS_COLLECTION") && submitCfSrc.includes("BLOCKED_LINKS_COLLECTION"),
      "Single submission CF endpoint checks groupLinks & blockedLinks index (read-only)"
    );
    check(
      viteCfgSrc.includes("bulk-import-api.ts") &&
        viteCfgSrc.includes("/api/admin/groups/import") &&
        viteCfgSrc.includes("/api/admin/groups/bulk") &&
        viteCfgSrc.includes("/api/admin/groups/import-batches") &&
        viteCfgSrc.includes("/api/admin/groups/import-rollback"),
      "vite.config.ts mounts all 4 /api/admin/groups/* Node dev routes"
    );

    // 14. Wizard responsive / built dist chunk check (code-split lazy chunk exists)
    const distAssetsDir = path.join(appRoot, "dist/assets");
    if (fs.existsSync(distAssetsDir)) {
      const assetFiles = fs.readdirSync(distAssetsDir);
      const hasLazyWizardChunk = assetFiles.some((f) => /BulkImportWizard.*\.js$/.test(f));
      const hasLazyHistoryChunk = assetFiles.some((f) => /ImportHistoryModal.*\.js$/.test(f));
      const hasLazyEditChunk = assetFiles.some((f) => /BulkEditModal.*\.js$/.test(f));
      check(
        hasLazyWizardChunk && hasLazyHistoryChunk && hasLazyEditChunk,
        "Production build emits separate lazy chunks for BulkImportWizard, BulkEditModal, and ImportHistoryModal"
      );
    }
  } finally {
    delete globalThis.__B8_CF__;
    for (const f of tmpFiles) fs.rmSync(f, { force: true });
  }

  console.log(`\nB8 SUMMARY: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("B8 suite crashed:", err);
  process.exit(1);
});
