#!/usr/bin/env node
/**
 * Phase 13 Complete CMS Forensic Audit & Regression Test Suite
 *
 * Verifies:
 * 1. Shared block validation parity for blocksHi:
 *    - Rejects javascript: URLs, invalid contact emails, unsupported block types,
 *      retired faq_item, malformed entries, and empty steps/lists in blocksHi.
 *    - Strips unexpected/arbitrary client properties (no `...b` spread).
 *    - Accepts valid Hindi content and optional empty/omitted blocksHi.
 * 2. handleAdminCmsRefresh loads and forwards Owner Facts to liveHealth.
 * 3. FAQ & Help Article reorder:
 *    - Rejects malformed/path-traversal IDs with 400.
 *    - Skips missing IDs without creating orphan stub docs.
 *    - Clamps sortOrder to [0, 9999] on existing docs.
 * 4. FAQ & Help single-doc update/delete + CMS restore versionId reject path-traversal IDs.
 * 5. FAQ bulkAction rejects >100 IDs and malformed IDs, and handles per-item failures cleanly.
 * 6. handleAdminCmsAutoSeed blocks includeSeoDrafts when includeStarterCollections === false
 *    and leaves faq, contact, complaint, faqs, and help_articles untouched.
 * 7. handleAdminRestoreCmsVersion rejects corrupted snapshots and keeps live cms_pages untouched.
 * 8. All 9 CMS pages public API privacy (no drafts, no internalReviewNotes, no reviewStatus,
 *    no actor UIDs/emails, no unconfirmed legal email).
 * 9. Editor & UI safeguards static checks (no reset on parent refresh, lang prop in preview,
 *    pending draft badge, history action labels, double-submit guards, localized Help CTAs,
 *    scoped CmsPagesManager restore handlers).
 * 10. All Cloudflare admin endpoints enforce requireWebmasterAuth.
 */

const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");

let passed = 0;
let failed = 0;

function check(cond, label, detail = "") {
  if (cond) {
    passed++;
    console.log(`  PASS: ${label}`);
  } else {
    failed++;
    console.error(`  FAIL: ${label}${detail ? ` :: ${detail}` : ""}`);
  }
}

async function bundleAndLoad(entryRelPath) {
  const result = await esbuild.build({
    entryPoints: [path.join(appRoot, entryRelPath)],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    logLevel: "silent",
  });
  const mod = { exports: {} };
  const abs = path.join(appRoot, entryRelPath);
  const fn = new Function(
    "exports",
    "require",
    "module",
    "__filename",
    "__dirname",
    result.outputFiles[0].text
  );
  fn(mod.exports, require, mod, abs, path.dirname(abs));
  return mod.exports;
}

function createMemoryStorage() {
  const docs = new Map();
  const auditLogs = [];
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  return {
    docs,
    auditLogs,
    async getDoc(docPath) {
      return docs.has(docPath) ? clone(docs.get(docPath)) : null;
    },
    async setDoc(docPath, data, merge) {
      if (merge && docs.has(docPath)) {
        docs.set(docPath, { ...clone(docs.get(docPath)), ...clone(data) });
      } else {
        docs.set(docPath, clone(data));
      }
    },
    async deleteDoc(docPath) {
      docs.delete(docPath);
    },
    async listCollection(colPath, maxItems = 500) {
      const prefix = colPath.endsWith("/") ? colPath : `${colPath}/`;
      const out = [];
      for (const [k, v] of docs.entries()) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        if (rest.includes("/")) continue;
        out.push({ id: rest, ...clone(v) });
        if (out.length >= maxItems) break;
      }
      return out;
    },
    async addAuditLog(entry) {
      auditLogs.push(clone(entry));
    },
    async getMeta() {
      return null;
    },
    async setMeta() {},
  };
}

const ACTOR = { uid: "wm_phase13", email: "webmaster@linkcloud.invalid" };

async function run() {
  console.log("=== Phase 13 Complete CMS Forensic Audit Suite ===\n");

  const schema = await bundleAndLoad("src/lib/cms-schema.ts");
  const core = await bundleAndLoad("src/server/cms-core.ts");
  const legal = await bundleAndLoad("src/lib/legal-content.ts");

  const baseValidPage = () => ({
    slug: "about",
    title: "About LinkCloud",
    subtitle: "Community Discovery Directory",
    description: "Learn how LinkCloud organizes public community listings safely.",
    blocks: [
      { id: "b1", type: "heading", level: 2, text: "Platform Overview" },
      {
        id: "b2",
        type: "paragraph",
        text: "LinkCloud is a curated directory for discovering public community groups across categories.",
      },
    ],
  });

  // 1. blocksHi strict validation & property allowlist
  console.log("[1] blocksHi Validation Parity & Property Allowlist");
  {
    const jsUrl = schema.validateAndNormalizeCmsPageInput({
      ...baseValidPage(),
      blocksHi: [{ id: "h1", type: "link", label: "लिंक", url: "javascript:alert(1)" }],
    });
    check(!jsUrl.valid && Boolean(jsUrl.fieldErrors?.["blocksHi.0"]), "blocksHi rejects javascript: URL");

    const badEmail = schema.validateAndNormalizeCmsPageInput({
      ...baseValidPage(),
      blocksHi: [{ id: "h2", type: "contact_info", contactEmail: "not-an-email" }],
    });
    check(!badEmail.valid && Boolean(badEmail.fieldErrors?.["blocksHi.0"]), "blocksHi rejects invalid contactEmail");

    const unsupported = schema.validateAndNormalizeCmsPageInput({
      ...baseValidPage(),
      blocksHi: [{ id: "h3", type: "raw_html", text: "<script>bad()</script>" }],
    });
    check(!unsupported.valid && Boolean(unsupported.fieldErrors?.["blocksHi.0"]), "blocksHi rejects unsupported block type");

    const retiredFaq = schema.validateAndNormalizeCmsPageInput({
      ...baseValidPage(),
      blocksHi: [{ id: "h4", type: "faq_item", question: "Q", answer: "A" }],
    });
    check(!retiredFaq.valid && Boolean(retiredFaq.fieldErrors?.["blocksHi.0"]), "blocksHi rejects retired faq_item block");

    const emptySteps = schema.validateAndNormalizeCmsPageInput({
      ...baseValidPage(),
      blocksHi: [{ id: "h5", type: "steps", steps: [{ title: "Only title", description: "" }] }],
    });
    check(!emptySteps.valid && Boolean(emptySteps.fieldErrors?.["blocksHi.0"]), "blocksHi rejects incomplete step entry");

    const nonArray = schema.validateAndNormalizeCmsPageInput({
      ...baseValidPage(),
      blocksHi: "invalid",
    });
    check(!nonArray.valid && Boolean(nonArray.fieldErrors?.blocksHi), "blocksHi rejects non-array value");

    const extraProp = schema.validateAndNormalizeCmsPageInput({
      ...baseValidPage(),
      blocksHi: [
        {
          id: "h6",
          type: "paragraph",
          text: "यह एक मान्य हिंदी पैराग्राफ है।",
          injectedAdminFlag: true,
          __proto__: { polluted: true },
        },
      ],
    });
    check(
      extraProp.valid &&
        extraProp.normalized?.blocksHi?.[0] &&
        !("injectedAdminFlag" in extraProp.normalized.blocksHi[0]),
      "blocksHi strips arbitrary unknown client properties"
    );

    const omittedHi = schema.validateAndNormalizeCmsPageInput({
      ...baseValidPage(),
      blocksHi: [],
    });
    check(omittedHi.valid && omittedHi.normalized?.blocksHi === undefined, "Empty blocksHi remains optional");
  }

  // 2. Refresh preserves Owner Facts in Live Content Health
  console.log("\n[2] handleAdminCmsRefresh Owner Facts Propagation");
  {
    const storage = createMemoryStorage();
    await storage.setDoc(
      legal.LEGAL_OWNER_FACTS_DOC_PATH,
      {
        operatorName: "Test Operator",
        legalContactEmail: "owner@verified-org.org",
        contactEmailConfirmed: true,
        jurisdiction: "New Delhi, India",
        minimumAge: "18 years",
        breachNotification: "Prompt notification as required by law",
        effectiveDates: { privacy: "2026-01-15" },
      },
      false
    );
    await storage.setDoc(
      "cms_drafts/privacy",
      {
        slug: "privacy",
        route: "/privacy",
        title: "Privacy Policy",
        subtitle: "Data Practices",
        description: "How LinkCloud processes visitor information and protects privacy.",
        blocks: [
          {
            id: "p1",
            type: "paragraph",
            heading: "1. Operator",
            text: "Operated by {{operatorName}}. Contact {{contactEmail}}. Effective {{effectiveDate}}.",
          },
        ],
        blocksHi: [
          {
            id: "p1h",
            type: "paragraph",
            heading: "1. संचालक",
            text: "संचालक: {{operatorName}}। संपर्क: {{contactEmail}}। प्रभावी तिथि: {{effectiveDate}}।",
          },
        ],
        status: "draft",
        enabled: true,
        publicVisible: true,
        footerVisible: true,
        navVisible: false,
        displayOrder: 5,
        version: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        lastUpdated: "2026-01-01T00:00:00.000Z",
      },
      false
    );

    const refreshed = await core.handleAdminCmsRefresh(storage, ACTOR);
    const privacy = refreshed.body.pages.find((p) => p.slug === "privacy");
    check(
      refreshed.status === 200 &&
        privacy?.liveHealth &&
        privacy.liveHealth.missingOwnerFacts.length === 0,
      "handleAdminCmsRefresh loads Owner Facts so resolved tokens are not falsely reported missing",
      JSON.stringify(privacy?.liveHealth?.missingOwnerFacts)
    );
  }

  // 3. Reorder prevents orphan docs & rejects invalid IDs
  console.log("\n[3] FAQ & Help Reorder Hardening");
  {
    const storage = createMemoryStorage();
    await storage.setDoc("faqs/faq_real", {
      id: "faq_real",
      question: "Real question?",
      answer: "Real answer.",
      category: "General",
      sortOrder: 1,
      enabled: true,
      status: "draft",
    });
    await storage.setDoc("help_articles/help_real", {
      id: "help_real",
      title: "Real article",
      content: "Real article content body for help center.",
      category: "Getting Started",
      audience: "public",
      language: "en",
      sortOrder: 1,
      enabled: true,
      status: "draft",
    });

    const badFaqReorder = await core.handleAdminUpdateFaq(storage, ACTOR, {
      reorder: [{ id: "../settings/site", sortOrder: 2 }],
    });
    check(badFaqReorder.status === 400, "FAQ reorder rejects path-traversal ID with 400");

    const faqReorderRes = await core.handleAdminUpdateFaq(storage, ACTOR, {
      reorder: [
        { id: "faq_real", sortOrder: 50000 },
        { id: "faq_ghost_missing", sortOrder: 2 },
      ],
    });
    const ghostFaq = await storage.getDoc("faqs/faq_ghost_missing");
    const realFaq = await storage.getDoc("faqs/faq_real");
    check(
      faqReorderRes.status === 200 &&
        ghostFaq === null &&
        realFaq?.sortOrder === 9999 &&
        Array.isArray(faqReorderRes.body.skippedIds) &&
        faqReorderRes.body.skippedIds.includes("faq_ghost_missing"),
      "FAQ reorder skips missing ID (no orphan stub) and clamps sortOrder to 9999"
    );

    const badHelpReorder = await core.handleAdminUpdateHelpArticle(storage, ACTOR, {
      reorder: [{ id: "bad/id", sortOrder: 2 }],
    });
    check(badHelpReorder.status === 400, "Help reorder rejects path-traversal ID with 400");

    const helpReorderRes = await core.handleAdminUpdateHelpArticle(storage, ACTOR, {
      reorder: [
        { id: "help_real", sortOrder: -5 },
        { id: "help_ghost_missing", sortOrder: 3 },
      ],
    });
    const ghostHelp = await storage.getDoc("help_articles/help_ghost_missing");
    const realHelp = await storage.getDoc("help_articles/help_real");
    check(
      helpReorderRes.status === 200 &&
        ghostHelp === null &&
        realHelp?.sortOrder === 0 &&
        Array.isArray(helpReorderRes.body.skippedIds) &&
        helpReorderRes.body.skippedIds.includes("help_ghost_missing"),
      "Help reorder skips missing ID (no orphan stub) and clamps negative sortOrder to 0"
    );
  }

  // 4. Single-doc ID validation & FAQ bulk limits
  console.log("\n[4] ID Format Validation & FAQ Bulk Limits");
  {
    const storage = createMemoryStorage();
    check(
      (await core.handleAdminRestoreCmsVersion(storage, ACTOR, {
        slug: "about",
        versionId: "../cms_drafts/privacy",
        confirmRestore: true,
      })).status === 400,
      "Restore version rejects path-traversal versionId with 400"
    );
    check(
      (await core.handleAdminUpdateFaq(storage, ACTOR, { id: "a/b" })).status === 400,
      "FAQ update rejects slash in ID with 400"
    );
    check(
      (await core.handleAdminDeleteFaq(storage, ACTOR, "../faqs/x")).status === 400,
      "FAQ delete rejects path-traversal ID with 400"
    );
    check(
      (await core.handleAdminUpdateHelpArticle(storage, ACTOR, { id: "bad id" })).status === 400,
      "Help update rejects whitespace in ID with 400"
    );
    check(
      (await core.handleAdminDeleteHelpArticle(storage, ACTOR, "a/b")).status === 400,
      "Help delete rejects slash in ID with 400"
    );

    const tooManyFaqIds = Array.from({ length: 101 }, (_, i) => `faq_${i}`);
    const faqBulkCap = await core.handleAdminUpdateFaq(storage, ACTOR, {
      bulkAction: { ids: tooManyFaqIds, action: "enable" },
    });
    check(faqBulkCap.status === 400, "FAQ bulkAction rejects > 100 IDs with 400");

    const faqBulkBadId = await core.handleAdminUpdateFaq(storage, ACTOR, {
      bulkAction: { ids: ["valid_1", "../bad"], action: "disable" },
    });
    check(faqBulkBadId.status === 400, "FAQ bulkAction rejects invalid ID format with 400");

    // Partial failure resilience when storage.setDoc throws on one item
    const flakyStorage = createMemoryStorage();
    await flakyStorage.setDoc("faqs/f1", { id: "f1", question: "Q1?", answer: "A1.", enabled: true, status: "draft" });
    await flakyStorage.setDoc("faqs/f2", { id: "f2", question: "Q2?", answer: "A2.", enabled: true, status: "draft" });
    const origSetDoc = flakyStorage.setDoc.bind(flakyStorage);
    flakyStorage.setDoc = async (docPath, data, merge) => {
      if (docPath === "faqs/f1") throw new Error("Simulated write failure");
      return origSetDoc(docPath, data, merge);
    };
    const flakyRes = await core.handleAdminUpdateFaq(flakyStorage, ACTOR, {
      bulkAction: { ids: ["f1", "f2"], action: "disable" },
    });
    check(
      flakyRes.status === 200 &&
        flakyRes.body.success === false &&
        flakyRes.body.updatedCount === 1 &&
        Array.isArray(flakyRes.body.failedIds) &&
        flakyRes.body.failedIds.includes("f1"),
      "FAQ bulkAction reports partial failure per item instead of crashing the batch"
    );
  }

  // 5. Global restore guard against includeSeoDrafts
  console.log("\n[5] Scoped Global Restore Safety");
  {
    const storage = createMemoryStorage();
    const res = await core.handleAdminCmsAutoSeed(storage, ACTOR, {
      dryRun: false,
      targetSlugs: ["about", "help", "privacy", "terms", "dmca", "disclaimer"],
      includeStarterCollections: false,
      includeSeoDrafts: true,
    });
    const faqs = await storage.listCollection("faqs", 50);
    const helpArts = await storage.listCollection("help_articles", 50);
    const faqPage = await storage.getDoc("cms_drafts/faq");
    const contactPage = await storage.getDoc("cms_drafts/contact");
    const complaintPage = await storage.getDoc("cms_drafts/complaint");
    const livePrivacy = await storage.getDoc("cms_pages/privacy");
    check(
      res.status === 200 &&
        res.body.createdCount === 6 &&
        faqs.length === 0 &&
        helpArts.length === 0 &&
        faqPage === null &&
        contactPage === null &&
        complaintPage === null &&
        livePrivacy === null,
      "Scoped restore ignores includeSeoDrafts, writes only 6 draft core pages, and never publishes legal pages"
    );
    const res2 = await core.handleAdminCmsAutoSeed(storage, ACTOR, {
      dryRun: false,
      targetSlugs: ["about", "help", "privacy", "terms", "dmca", "disclaimer"],
      includeStarterCollections: false,
    });
    check(
      res2.body.createdCount === 0 && res2.body.skippedCount === 6,
      "Scoped restore is idempotent on repeat run"
    );
  }

  // 6. Restore version snapshot validation & live isolation
  console.log("\n[6] Restore Version Snapshot Validation & Live Isolation");
  {
    const storage = createMemoryStorage();
    const liveDoc = {
      ...baseValidPage(),
      status: "published",
      version: 3,
      title: "Live Published Title",
      enabled: true,
      publicVisible: true,
      footerVisible: true,
      navVisible: false,
      displayOrder: 1,
    };
    await storage.setDoc("cms_pages/about", liveDoc);
    await storage.setDoc("cms_pages/about/versions/v_bad", {
      versionId: "v_bad",
      slug: "about",
      version: 1,
      statusAtSnapshot: "draft",
      action: "draft_saved",
      snapshot: { slug: "about", title: "x", description: "bad", blocks: [] },
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    await storage.setDoc("cms_pages/about/versions/v_good", {
      versionId: "v_good",
      slug: "about",
      version: 2,
      statusAtSnapshot: "draft",
      action: "draft_saved",
      snapshot: { ...baseValidPage(), title: "Good Historical Draft", version: 2 },
      createdAt: "2026-01-02T00:00:00.000Z",
    });

    const badRestore = await core.handleAdminRestoreCmsVersion(storage, ACTOR, {
      slug: "about",
      versionId: "v_bad",
      confirmRestore: true,
    });
    check(badRestore.status === 400, "Restore rejects corrupted snapshot with 400");

    const goodRestore = await core.handleAdminRestoreCmsVersion(storage, ACTOR, {
      slug: "about",
      versionId: "v_good",
      confirmRestore: true,
    });
    const liveAfter = await storage.getDoc("cms_pages/about");
    const draftAfter = await storage.getDoc("cms_drafts/about");
    check(
      goodRestore.status === 200 &&
        liveAfter?.title === "Live Published Title" &&
        draftAfter?.title === "Good Historical Draft" &&
        typeof draftAfter?.createdAt === "string",
      "Restore updates draft only, preserves live published page, and keeps createdAt"
    );
  }

  // 7. Public privacy across all 9 CMS pages
  console.log("\n[7] All 9 CMS Pages Public API Privacy");
  {
    const storage = createMemoryStorage();
    for (const slug of schema.CMS_PAGE_SLUGS) {
      await storage.setDoc(`cms_drafts/${slug}`, {
        ...baseValidPage(),
        slug,
        title: `SECRET_DRAFT_${slug}`,
        status: "draft",
      });
    }
    const pubPrivacy = await core.handlePublicGetCmsPage(storage, "privacy");
    check(pubPrivacy.status === 200 && pubPrivacy.body.published === false && pubPrivacy.body.page === null, "Draft-only legal page is never exposed publicly");

    await storage.setDoc("cms_pages/privacy", {
      ...baseValidPage(),
      slug: "privacy",
      status: "published",
      reviewStatus: "owner_review_required",
      internalReviewNotes: ["INTERNAL_SECRET_NOTE"],
      updatedByUid: "uid_secret",
      updatedByEmail: "admin@secret.invalid",
      lastPublishedByUid: "uid_pub_secret",
      lastPublishedByEmail: "pub@secret.invalid",
      blocks: [
        {
          id: "c1",
          type: "contact_info",
          contactEmail: "unconfirmed@example.com",
          contactNote: "Placeholder note",
        },
        {
          id: "p1",
          type: "paragraph",
          text: "We process minimal data needed to run the public directory. Requires owner review before publishing.",
        },
      ],
    });
    const livePub = await core.handlePublicGetCmsPage(storage, "privacy");
    const serialized = JSON.stringify(livePub.body);
    check(
      livePub.body.published === true &&
        !serialized.includes("INTERNAL_SECRET_NOTE") &&
        !serialized.includes("owner_review_required") &&
        !serialized.includes("uid_secret") &&
        !serialized.includes("admin@secret.invalid") &&
        !serialized.includes("unconfirmed@example.com") &&
        !serialized.toLowerCase().includes("requires owner review"),
      "Public page strips private review fields, actor emails/UIDs, unconfirmed placeholder email, and internal notices"
    );
  }

  // 8. Editor UI & Help Center localization static checks
  console.log("\n[8] Editor Safeguards & Localization Static Checks");
  {
    const editorSrc = fs.readFileSync(
      path.join(appRoot, "src/components/cms/CmsPageEditorModal.tsx"),
      "utf8"
    );
    const managerSrc = fs.readFileSync(
      path.join(appRoot, "src/components/cms/CmsPagesManager.tsx"),
      "utf8"
    );
    const viewSrc = fs.readFileSync(
      path.join(appRoot, "src/components/cms/PublishedCmsPageView.tsx"),
      "utf8"
    );
    const helpSrc = fs.readFileSync(
      path.join(appRoot, "src/pages/help.tsx"),
      "utf8"
    );

    check(editorSrc.includes("initializedKeyRef"), "CmsPageEditorModal guards against refresh-induced state resets");
    check(editorSrc.includes('lang={isHi ? "hi" : "en"}'), "CmsPageEditorModal passes lang prop to Hindi Preview renderer");
    check(editorSrc.includes("Draft pending"), "CmsPageEditorModal surfaces Draft pending indicator");
    check(editorSrc.includes("Deleted (Archived)") && editorSrc.includes("Legacy Archive"), "CmsPageEditorModal labels deleted and legacy history entries accurately");
    check(editorSrc.includes("Compare with Current Live"), "CmsPageEditorModal shows Live comparison summary in History tab");
    check(
      (editorSrc.match(/if \(publishing \|\| saving\) return;/g) || []).length >= 4,
      "CmsPageEditorModal guards publish/unpublish/delete/restore against double-submit"
    );
    check(
      managerSrc.includes("CORE_RESTORE_SLUGS") && managerSrc.includes("includeStarterCollections: false"),
      "CmsPagesManager scopes internal seed handlers to the 6 core pages"
    );
    check(viewSrc.includes("अस्थायी रूप से अनुपलब्ध है"), "PublishedCmsPageView localizes disabled state for Hindi");
    check(
      helpSrc.includes("कम्युनिटी देखें") && helpSrc.includes("वेबमास्टर डेस्क से संपर्क करें"),
      "Help Center page localizes bottom & empty-state CTAs for Hindi"
    );
  }

  // 9. Cloudflare Function auth guard check
  console.log("\n[9] Cloudflare Admin Endpoint Auth Checks");
  {
    const cfAdminDir = path.join(appRoot, "functions/api/admin");
    const cmsFiles = [
      "cms/pages.ts",
      "cms/page.ts",
      "cms/draft.ts",
      "cms/publish.ts",
      "cms/unpublish.ts",
      "cms/versions.ts",
      "cms/restore.ts",
      "cms/seed.ts",
      "cms/refresh.ts",
      "cms/owner-facts.ts",
      "faqs.ts",
      "help-articles.ts",
      "announcements.ts",
    ];
    let missingAuth = [];
    for (const rel of cmsFiles) {
      const full = path.join(cfAdminDir, rel);
      if (!fs.existsSync(full)) {
        missingAuth.push(`${rel} (missing file)`);
        continue;
      }
      const content = fs.readFileSync(full, "utf8");
      if (!content.includes("requireWebmasterAuth")) {
        missingAuth.push(rel);
      }
    }
    check(
      missingAuth.length === 0,
      `All ${cmsFiles.length} Cloudflare CMS/FAQ/Help/Announcement admin endpoints enforce requireWebmasterAuth`,
      missingAuth.join(", ")
    );
  }

  console.log(`\nPhase 13 Suite Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
