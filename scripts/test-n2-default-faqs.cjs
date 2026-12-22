#!/usr/bin/env node
/**
 * N2 Test Suite: 25 Default Hindi FAQs, Idempotent Server-Only Marker, 4-Way Visibility & Admin Controls
 * Run: node scripts/test-n2-default-faqs.cjs
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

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
  let failOnKey = opts.failOnKey || null;
  let failedOnce = false;
  let setWriteCount = 0;

  return {
    docs,
    auditLogs,
    getSetWriteCount() {
      return setWriteCount;
    },
    setFailOnKey(k) {
      failOnKey = k;
      failedOnce = false;
    },
    async getDoc(docPath) {
      const val = docs.get(docPath);
      return val ? JSON.parse(JSON.stringify(val)) : null;
    },
    async setDoc(docPath, data, merge) {
      if (failOnKey && docPath === failOnKey && !failedOnce) {
        failedOnce = true;
        throw new Error(`Simulated partial failure on ${docPath}`);
      }
      setWriteCount++;
      if (merge && docs.has(docPath)) {
        docs.set(docPath, { ...docs.get(docPath), ...JSON.parse(JSON.stringify(data)) });
      } else {
        docs.set(docPath, JSON.parse(JSON.stringify(data)));
      }
    },
    async createDocIfAbsent(docPath, data) {
      if (failOnKey && docPath === failOnKey && !failedOnce) {
        failedOnce = true;
        throw new Error(`Simulated partial failure on ${docPath}`);
      }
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
    async runQuery() {
      return [];
    },
  };
}

function loadCmsCore() {
  const seedMod = loadTs("artifacts/linkcloud/src/lib/default-faqs-seed.ts");
  const cmsSchema = loadTs("artifacts/linkcloud/src/lib/cms-schema.ts");
  const cmsCore = loadTs("artifacts/linkcloud/src/server/cms-core.ts", (id) => {
    if (id.includes("default-faqs-seed")) return seedMod;
    if (id.includes("cms-schema")) return cmsSchema;
    return {};
  });
  return { seedMod, cmsSchema, cmsCore };
}

async function run() {
  console.log("=== N2 Default Hindi FAQs Verification Suite ===");

  await check("N2-1: single seed module exists with 25 Hindi FAQs, sequential IDs, seedKey & Draft+Enabled defaults", () => {
    assert(exists("artifacts/linkcloud/src/lib/default-faqs-seed.ts"), "Missing default-faqs-seed.ts");
    const mod = loadTs("artifacts/linkcloud/src/lib/default-faqs-seed.ts");
    assert.strictEqual(mod.DEFAULT_FAQ_SEED_VERSION, 1);
    assert.strictEqual(mod.DEFAULT_FAQ_SEED_MARKER_PATH, "seedMarkers/default_faqs_v1");
    assert(Array.isArray(mod.DEFAULT_HINDI_FAQS));
    assert.strictEqual(mod.DEFAULT_HINDI_FAQS.length, 25);

    const devanagariRe = /[\u0900-\u097F]/;
    const forbiddenRe = /\b(guarantee|100%|instant|verified owner|within 24 hours)\b/i;
    const validRoutes = new Set([
      "/", "/groups", "/submit", "/login", "/register", "/verify-email",
      "/dashboard", "/my-groups", "/favorites", "/contact", "/complaint",
      "/dmca", "/disclaimer", "/privacy", "/terms", "/help", "/faq", "/about",
    ]);

    const ids = new Set();
    const questions = new Set();
    mod.DEFAULT_HINDI_FAQS.forEach((f, idx) => {
      const expectedId = `default-faq-${String(idx + 1).padStart(3, "0")}`;
      assert.strictEqual(f.id, expectedId, `Expected ID ${expectedId}, got ${f.id}`);
      assert(!ids.has(f.id), `Duplicate id ${f.id}`);
      ids.add(f.id);
      assert(f.seedKey && typeof f.seedKey === "string", `Missing seedKey on ${f.id}`);
      assert.strictEqual(f.seedVersion, 1, `Invalid seedVersion on ${f.id}`);
      assert.strictEqual(f.status, "draft", `${f.id} must start as draft`);
      assert.strictEqual(f.enabled, true, `${f.id} must start as enabled`);
      assert.strictEqual(f.sortOrder, idx + 1, `${f.id} sortOrder mismatch`);
      assert(devanagariRe.test(f.question), `${f.id} question must be Hindi Devanagari`);
      assert(devanagariRe.test(f.answer), `${f.id} answer must be Hindi Devanagari`);
      const qKey = f.question.trim().toLowerCase();
      assert(!questions.has(qKey), `Duplicate question on ${f.id}`);
      questions.add(qKey);

      const combined = `${f.question} ${f.answer}`;
      assert(!forbiddenRe.test(combined), `${f.id} contains forbidden word: ${combined.match(forbiddenRe)}`);

      // Validate route paths mentioned in copy
      const routeMatches = combined.match(/(^|\s)(\/[a-z][a-z0-9-]*)/gi) || [];
      for (const m of routeMatches) {
        const route = m.trim().toLowerCase();
        assert(validRoutes.has(route), `${f.id} references invalid route: ${route}`);
      }
    });

    // Q16 no fixed time
    const q16 = mod.DEFAULT_HINDI_FAQS[15].answer;
    assert(!/\b(24|48|72)\s*(hours|ghante|घंटे)/i.test(q16), "Q16 must not promise fixed review time");

    // Q23 links /privacy
    const q23 = mod.DEFAULT_HINDI_FAQS[22].answer;
    assert(q23.includes("/privacy"), "Q23 must reference /privacy");
  });

  await check("FAQ-AS-1: delete one default FAQ, reopen Settings > FAQs, verify automatic recreation with original ID & default content", async () => {
    const { seedMod, cmsCore } = loadCmsCore();
    const actor = { uid: "wm_1", email: "webmaster@example.com" };
    const store = makeMemoryCmsStorage();

    await cmsCore.handleAdminListFaqs(store, actor);
    const logsAfterInitial = store.auditLogs.length;
    assert.strictEqual((await store.listCollection("faqs")).length, 25);

    const target = seedMod.DEFAULT_HINDI_FAQS[2]; // default-faq-003
    await store.deleteDoc(`faqs/${target.id}`);
    assert.strictEqual(await store.getDoc(`faqs/${target.id}`), null);

    const res = await cmsCore.handleAdminListFaqs(store, actor);
    assert.strictEqual(res.status, 200);
    const recreated = await store.getDoc(`faqs/${target.id}`);
    assert(recreated, "Deleted default FAQ must be automatically recreated");
    assert.strictEqual(recreated.id, target.id);
    assert.strictEqual(recreated.seedKey, target.seedKey);
    assert.strictEqual(recreated.question, target.question);
    assert.strictEqual(recreated.answer, target.answer);
    assert.strictEqual(recreated.category, target.category);
    assert.strictEqual(recreated.sortOrder, target.sortOrder);
    assert.strictEqual(recreated.status, "draft");
    assert.strictEqual(recreated.enabled, true);
    assert(store.auditLogs.length === logsAfterInitial + 1, "Recreation must record an audit log");
    const recLog = store.auditLogs[store.auditLogs.length - 1];
    assert(recLog.details.includes(target.id), "Audit log must name recreated FAQ ID");
    assert(/recreat/i.test(`${recLog.action} ${recLog.details}`), "Audit log must indicate recreation");
  });

  await check("FAQ-AS-2: delete multiple default FAQs, verify all are recreated", async () => {
    const { seedMod, cmsCore } = loadCmsCore();
    const actor = { uid: "wm_1", email: "webmaster@example.com" };
    const store = makeMemoryCmsStorage();

    await cmsCore.handleAdminListFaqs(store, actor);
    const targets = [seedMod.DEFAULT_HINDI_FAQS[0], seedMod.DEFAULT_HINDI_FAQS[11], seedMod.DEFAULT_HINDI_FAQS[24]];
    for (const t of targets) {
      await store.deleteDoc(`faqs/${t.id}`);
    }
    assert.strictEqual((await store.listCollection("faqs")).length, 22);

    await cmsCore.handleAdminListFaqs(store, actor);
    assert.strictEqual((await store.listCollection("faqs")).length, 25);
    for (const t of targets) {
      const doc = await store.getDoc(`faqs/${t.id}`);
      assert(doc, `Expected ${t.id} to be recreated`);
      assert.strictEqual(doc.question, t.question);
      assert.strictEqual(doc.status, "draft");
      assert.strictEqual(doc.enabled, true);
    }
    const lastLog = store.auditLogs[store.auditLogs.length - 1];
    assert(lastLog.details.includes("3"), "Audit log must report count 3");
  });

  await check("FAQ-AS-3: run Auto-Seed twice, verify no duplicates and no redundant writes/audit logs (plus partial-failure recovery)", async () => {
    const { seedMod, cmsCore } = loadCmsCore();
    const actor = { uid: "wm_1", email: "webmaster@example.com" };
    const store = makeMemoryCmsStorage();

    // Partial failure first
    store.setFailOnKey("faqs/default-faq-005");
    await cmsCore.seedDefaultFaqsIfNeeded(store, actor);
    const markerAfterFail = await store.getDoc(seedMod.DEFAULT_FAQ_SEED_MARKER_PATH);
    assert(!markerAfterFail || markerAfterFail.completed !== true, "Marker must NOT be completed after partial failure");

    // First complete run
    store.setFailOnKey(null);
    const first = await cmsCore.seedDefaultFaqsIfNeeded(store, actor);
    assert.strictEqual(first.failedCount, 0);
    assert.strictEqual((await store.listCollection("faqs")).length, 25);
    const writesAfterFirst = store.getSetWriteCount();
    const logsAfterFirst = store.auditLogs.length;

    // Second run: zero duplicates, zero extra writes, zero extra audit logs
    const second = await cmsCore.seedDefaultFaqsIfNeeded(store, actor);
    assert.strictEqual(second.createdCount, 0);
    assert.strictEqual(second.skippedCount, 25);
    assert.strictEqual((await store.listCollection("faqs")).length, 25);
    assert.strictEqual(store.getSetWriteCount(), writesAfterFirst, "Second run must not rewrite existing docs/marker");
    assert.strictEqual(store.auditLogs.length, logsAfterFirst, "Second run must not emit extra audit log");
  });

  await check("FAQ-AS-4: existing edited default FAQs remain untouched", async () => {
    const { seedMod, cmsCore } = loadCmsCore();
    const actor = { uid: "wm_1", email: "webmaster@example.com" };
    const store = makeMemoryCmsStorage();

    await cmsCore.handleAdminListFaqs(store, actor);
    const editedId = "default-faq-004";
    await store.setDoc(`faqs/${editedId}`, {
      question: "संपादित सवाल जो नहीं बदलना चाहिए?",
      answer: "यह वेबमास्टर द्वारा संपादित उत्तर है।",
      category: "Custom Category",
      sortOrder: 42,
      status: "published",
      enabled: false,
    }, true);
    // Also delete a different default FAQ so recreation actually runs
    await store.deleteDoc("faqs/default-faq-006");

    await cmsCore.handleAdminListFaqs(store, actor);
    const edited = await store.getDoc(`faqs/${editedId}`);
    assert.strictEqual(edited.question, "संपादित सवाल जो नहीं बदलना चाहिए?");
    assert.strictEqual(edited.answer, "यह वेबमास्टर द्वारा संपादित उत्तर है।");
    assert.strictEqual(edited.category, "Custom Category");
    assert.strictEqual(edited.sortOrder, 42);
    assert.strictEqual(edited.status, "published");
    assert.strictEqual(edited.enabled, false);
    assert(await store.getDoc("faqs/default-faq-006"), "Missing default-faq-006 should still be recreated");
    assert.strictEqual((await store.getDoc("faqs/default-faq-006")).question, seedMod.DEFAULT_HINDI_FAQS[5].question);
  });

  await check("FAQ-AS-5: custom FAQs remain untouched (never recreated or overwritten)", async () => {
    const { cmsCore } = loadCmsCore();
    const actor = { uid: "wm_1", email: "webmaster@example.com" };
    const store = makeMemoryCmsStorage();

    await store.setDoc("faqs/custom_1", {
      id: "custom_1",
      question: "कस्टम सवाल?",
      answer: "यह पहले से मौजूद उत्तर है जो बदलना नहीं चाहिए।",
      category: "General",
      sortOrder: 99,
      enabled: true,
      status: "published",
    });
    await store.setDoc("faqs/custom_deleted", {
      id: "custom_deleted",
      question: "हटाया जाने वाला कस्टम सवाल?",
      answer: "यह वापस नहीं आना चाहिए।",
      category: "General",
      sortOrder: 100,
      enabled: true,
      status: "draft",
    });

    await cmsCore.handleAdminListFaqs(store, actor);
    await store.deleteDoc("faqs/custom_deleted");
    await cmsCore.handleAdminListFaqs(store, actor);

    const custom1 = await store.getDoc("faqs/custom_1");
    assert(custom1, "custom_1 must remain");
    assert.strictEqual(custom1.status, "published");
    assert.strictEqual(custom1.answer, "यह पहले से मौजूद उत्तर है जो बदलना नहीं चाहिए।");
    assert.strictEqual(await store.getDoc("faqs/custom_deleted"), null, "Deleted custom FAQ must never be recreated");
    assert.strictEqual((await store.listCollection("faqs")).length, 26);
  });

  await check("FAQ-AS-6 & FAQ-AS-7: recreated FAQs are Draft + Enabled and never automatically Published (hidden from public)", async () => {
    const { cmsCore } = loadCmsCore();
    const actor = { uid: "wm_1", email: "webmaster@example.com" };
    const store = makeMemoryCmsStorage();

    await cmsCore.handleAdminListFaqs(store, actor);
    // Publish one FAQ, then delete it -> recreation must still be Draft + Enabled, NOT Published
    await store.setDoc("faqs/default-faq-002", { status: "published", enabled: true }, true);
    await store.deleteDoc("faqs/default-faq-002");

    await cmsCore.handleAdminListFaqs(store, actor);
    const all = await store.listCollection("faqs");
    assert.strictEqual(all.length, 25);
    for (const f of all) {
      assert.strictEqual(f.status, "draft", `${f.id} must be draft, never auto-published`);
      assert.strictEqual(f.enabled, true, `${f.id} must be enabled`);
    }
    const pub = await cmsCore.handlePublicGetFaqs(store);
    assert.strictEqual(pub.body.faqs.length, 0, "Public FAQs must not include draft/recreated items");
  });

  await check("FAQ-AS-8: concurrent requests (including distinct adapter instances) cannot create duplicates", async () => {
    const { cmsCore } = loadCmsCore();
    const actor = { uid: "wm_1", email: "webmaster@example.com" };
    const sharedDocs = new Map();
    const sharedLogs = [];

    const adapterA = makeMemoryCmsStorage({ docs: sharedDocs, auditLogs: sharedLogs });
    const adapterB = makeMemoryCmsStorage({ docs: sharedDocs, auditLogs: sharedLogs });
    const adapterC = makeMemoryCmsStorage({ docs: sharedDocs, auditLogs: sharedLogs });

    await Promise.all([
      cmsCore.handleAdminListFaqs(adapterA, actor),
      cmsCore.handleAdminListFaqs(adapterB, actor),
      cmsCore.handleAdminListFaqs(adapterC, actor),
    ]);
    assert.strictEqual((await adapterA.listCollection("faqs")).length, 25);
    assert.strictEqual(sharedLogs.length, 1, `Expected 1 initial audit log across concurrent adapters, got ${sharedLogs.length}`);

    // Delete 2 defaults and trigger 3 concurrent reopen requests across distinct adapter instances
    await adapterA.deleteDoc("faqs/default-faq-007");
    await adapterB.deleteDoc("faqs/default-faq-014");
    await Promise.all([
      cmsCore.handleAdminListFaqs(adapterA, actor),
      cmsCore.handleAdminListFaqs(adapterB, actor),
      cmsCore.handleAdminListFaqs(adapterC, actor),
    ]);
    assert.strictEqual((await adapterA.listCollection("faqs")).length, 25);
    assert.strictEqual(sharedLogs.length, 2, `Expected exactly 1 recreation audit log, got ${sharedLogs.length - 1}`);
  });

  await check("FAQ-AS-9: unauthorized users cannot trigger seeding (public route, missing actor, CF/Node auth guards)", async () => {
    const { cmsCore } = loadCmsCore();
    const store = makeMemoryCmsStorage();

    // Public FAQ fetch must never seed
    const pub = await cmsCore.handlePublicGetFaqs(store);
    assert.strictEqual(pub.status, 200);
    assert.strictEqual((await store.listCollection("faqs")).length, 0);

    // Admin list without actor must never seed
    await cmsCore.handleAdminListFaqs(store);
    assert.strictEqual((await store.listCollection("faqs")).length, 0);

    // Direct seed call with empty/missing actor uid must reject/skip without writes
    const unauth = await cmsCore.seedDefaultFaqsIfNeeded(store, { uid: "", email: "" });
    assert.strictEqual(unauth.createdCount, 0);
    assert.strictEqual((await store.listCollection("faqs")).length, 0);
    assert.strictEqual(store.auditLogs.length, 0);

    // HTTP layer guards check (CF & Node)
    const cf = read("artifacts/linkcloud/functions/api/admin/faqs.ts");
    const node = read("artifacts/linkcloud/src/server/cms-api.ts");
    assert(cf.includes("requireWebmasterAuth"), "CF admin faqs must verify webmaster");
    assert(cf.includes("if (!auth.valid) return auth.response!;"), "CF must return 401/403 before calling handleAdminListFaqs");
    assert(node.includes("const ctx = await requireAdmin(req, res);"), "Node admin faqs must verify webmaster before listing/seeding");
    assert(node.includes("if (!ctx) return;"), "Node must bail out on unauthorized request");
  });

  await check("N2-3: 4-way public visibility hides Draft and Disabled FAQs everywhere", () => {
    const seedMod = loadTs("artifacts/linkcloud/src/lib/default-faqs-seed.ts");
    const cmsSchema = loadTs("artifacts/linkcloud/src/lib/cms-schema.ts");
    const cmsCore = loadTs("artifacts/linkcloud/src/server/cms-core.ts", (id) => {
      if (id.includes("default-faqs-seed")) return seedMod;
      if (id.includes("cms-schema")) return cmsSchema;
      return {};
    });

    return (async () => {
      const store = makeMemoryCmsStorage();
      await store.setDoc("faqs/f1", { question: "Q1?", answer: "Answer one valid text", enabled: true, status: "published", sortOrder: 1 });
      await store.setDoc("faqs/f2", { question: "Q2?", answer: "Answer two valid text", enabled: true, status: "draft", sortOrder: 2 });
      await store.setDoc("faqs/f3", { question: "Q3?", answer: "Answer three valid text", enabled: false, status: "published", sortOrder: 3 });
      await store.setDoc("faqs/f4", { question: "Q4?", answer: "Answer four valid text", enabled: false, status: "draft", sortOrder: 4 });

      const pub = await cmsCore.handlePublicGetFaqs(store);
      assert.strictEqual(pub.body.faqs.length, 1);
      assert.strictEqual(pub.body.faqs[0].id, "f1");

      const homeSrc = read("artifacts/linkcloud/src/pages/home.tsx");
      assert(homeSrc.includes('f.enabled !== false && f.status !== "draft"'), "home.tsx must hide draft AND disabled FAQs");
      const faqPageSrc = read("artifacts/linkcloud/src/pages/faq.tsx");
      assert(faqPageSrc.includes('f.enabled !== false && f.status !== "draft"'), "faq.tsx must hide draft AND disabled FAQs");
      const edgeSrc = read("artifacts/linkcloud/src/lib/edge-seo.ts");
      assert(edgeSrc.includes('f.enabled !== false && f.status !== "draft"'), "edge-seo.ts must hide draft AND disabled FAQs");
      const bootSrc = read("artifacts/linkcloud/src/lib/public-bootstrap.ts");
      assert(bootSrc.includes('raw.enabled === false || raw.status === "draft"'), "public-bootstrap.ts must hide draft AND disabled FAQs");
    })();
  });

  await check("N2-4: bulk Publish selected / Disable selected supported on server with audit logs & admin UI controls", () => {
    const seedMod = loadTs("artifacts/linkcloud/src/lib/default-faqs-seed.ts");
    const cmsSchema = loadTs("artifacts/linkcloud/src/lib/cms-schema.ts");
    const cmsCore = loadTs("artifacts/linkcloud/src/server/cms-core.ts", (id) => {
      if (id.includes("default-faqs-seed")) return seedMod;
      if (id.includes("cms-schema")) return cmsSchema;
      return {};
    });

    return (async () => {
      const store = makeMemoryCmsStorage();
      await store.setDoc("faqs/default-faq-001", {
        ...seedMod.DEFAULT_HINDI_FAQS[0],
      });
      await store.setDoc("faqs/default-faq-002", {
        ...seedMod.DEFAULT_HINDI_FAQS[1],
      });
      const actor = { uid: "wm_1", email: "webmaster@example.com" };

      const pubRes = await cmsCore.handleAdminUpdateFaq(store, actor, {
        bulkAction: { ids: ["default-faq-001", "default-faq-002"], action: "publish" },
      });
      assert.strictEqual(pubRes.status, 200);
      assert.strictEqual(pubRes.body.updatedCount, 2);
      assert.strictEqual((await store.getDoc("faqs/default-faq-001")).status, "published");
      assert.strictEqual((await store.getDoc("faqs/default-faq-002")).status, "published");
      assert(store.auditLogs.length >= 1, "Bulk publish must write audit log");

      const disRes = await cmsCore.handleAdminUpdateFaq(store, actor, {
        bulkAction: { ids: ["default-faq-001"], action: "disable" },
      });
      assert.strictEqual(disRes.status, 200);
      assert.strictEqual((await store.getDoc("faqs/default-faq-001")).enabled, false);
    })();
  });

  await check("N2-5: admin-settings FAQ tab includes checkboxes, Publish selected & Disable selected controls", () => {
    const src = read("artifacts/linkcloud/src/pages/admin-settings.tsx");
    assert(src.includes("Publish selected"), "Missing Publish selected button in admin-settings.tsx");
    assert(src.includes("Disable selected"), "Missing Disable selected button in admin-settings.tsx");
    assert(src.includes("selectedFaqIds"), "Missing multi-select FAQ checkbox state");
  });

  await check("N2-6: CF & Node admin FAQ GET handlers pass actor into handleAdminListFaqs (webmaster-only seeding)", () => {
    const cf = read("artifacts/linkcloud/functions/api/admin/faqs.ts");
    const node = read("artifacts/linkcloud/src/server/cms-api.ts");
    assert(cf.includes("requireWebmasterAuth"), "CF admin faqs must verify webmaster");
    assert(/handleAdminListFaqs\(\s*createCloudflareCmsStorage\(context\.env\),\s*\{/.test(cf), "CF must pass actor to trigger seed");
    assert(node.includes("handleAdminListFaqs(ctx.storage, ctx.actor)"), "Node must pass actor to trigger seed");
  });

  console.log(`\nN2 Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
