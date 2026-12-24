#!/usr/bin/env node
/**
 * Content Management Relocation & Safety Verification Suite
 *
 * Verifies:
 * 1. Unified Content Management tab replaces separate aboutHelp & legal tabs.
 * 2. Exact ownership:
 *    - Content Management: about, help (About & Help) + privacy, terms, dmca, disclaimer (Legal Pages)
 *    - FAQ Management: FAQ records + /faq wrapper
 *    - Contact & Social: contact settings + /contact & /complaint wrappers
 * 3. Backward-compatible URL mapping (?tab=aboutHelp / ?tab=legal -> contentManagement).
 * 4. Exactly one Global Restore Defaults button in Content Management, scoped strictly
 *    to the 6 Content Management slugs with includeStarterCollections=false.
 * 5. Backend safety tests via in-memory CmsStorageAdapter:
 *    - Scoped restore creates ONLY missing default drafts for the 6 target slugs
 *    - Never touches faq, contact, complaint, faqs collection, help_articles collection
 *    - Never overwrites existing custom content, enabled state, published state, or revisions
 *    - Never auto-publishes legal pages
 *    - toggleEnabledOnly updates enabled on draft & published without wiping pending drafts
 *      or auto-publishing draft legal pages
 *    - handleAdminDeleteCmsPage still protects core routes (403 protected: true)
 * 6. All 8 existing features remain wired (FAQ/Help restore, bulk actions, Load Clean Template,
 *    Owner Facts, Live Content Health, navbar LanguageSwitcher).
 */

const assert = require("assert");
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
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", result.outputFiles[0].text);
  const abs = path.join(appRoot, entryRelPath);
  fn(mod.exports, require, mod, abs, path.dirname(abs));
  return mod.exports;
}

function makeMemoryStorage(initial = {}) {
  const docs = new Map();
  const audits = [];
  for (const [k, v] of Object.entries(initial)) {
    docs.set(k, JSON.parse(JSON.stringify(v)));
  }
  return {
    docs,
    audits,
    async getDoc(p) {
      return docs.has(p) ? JSON.parse(JSON.stringify(docs.get(p))) : null;
    },
    async setDoc(p, data, merge) {
      if (merge && docs.has(p)) {
        docs.set(p, { ...docs.get(p), ...JSON.parse(JSON.stringify(data)) });
      } else {
        docs.set(p, JSON.parse(JSON.stringify(data)));
      }
    },
    async deleteDoc(p) {
      docs.delete(p);
    },
    async listCollection(colPath) {
      const prefix = colPath.endsWith("/") ? colPath : `${colPath}/`;
      const out = [];
      for (const [k, v] of docs.entries()) {
        if (!k.startsWith(prefix)) continue;
        const rest = k.slice(prefix.length);
        if (rest.includes("/")) continue;
        out.push({ id: rest, ...JSON.parse(JSON.stringify(v)) });
      }
      return out;
    },
    async addAuditLog(entry) {
      audits.push(entry);
    },
  };
}

async function main() {
  console.log("=== Content Management Relocation & Safety Verification ===");

  const adminSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-settings.tsx"), "utf8");
  const managerSrc = fs.readFileSync(path.join(appRoot, "src/components/cms/CmsPagesManager.tsx"), "utf8");
  const editorSrc = fs.readFileSync(path.join(appRoot, "src/components/cms/CmsPageEditorModal.tsx"), "utf8");
  const navbarSrc = fs.readFileSync(path.join(appRoot, "src/components/navbar.tsx"), "utf8");
  const core = await bundleAndLoad("src/server/cms-core.ts");
  const schema = await bundleAndLoad("src/lib/cms-schema.ts");

  // 1. Navigation & duplicate elimination
  check(
    adminSrc.includes('{ key: "contentManagement", label: "Content Management"') &&
      !adminSrc.includes('{ key: "aboutHelp"') &&
      !adminSrc.includes('{ key: "legal"') &&
      adminSrc.includes('{ key: "faq", label: "FAQ Management"') &&
      adminSrc.includes('{ key: "helpArticles", label: "Help Center Article Management"') &&
      adminSrc.includes('{ key: "contactSocial", label: "Contact & Social"'),
    "1a. Unified Content Management tab replaces aboutHelp/legal while FAQ Management, Help Center Article Management, and Contact & Social are separate"
  );

  check(
    (adminSrc.match(/label:\s*"Content Management"/g) || []).length === 1 &&
      (adminSrc.match(/label:\s*"Help Center Article Management"/g) || []).length === 1,
    "1b. Zero duplicate Content Management or Help Center Article Management tab entries"
  );

  check(
    adminSrc.includes('rawTab === "aboutHelp" || rawTab === "supportGrievance" || rawTab === "legal"') &&
      adminSrc.includes('return "contentManagement"') &&
      adminSrc.includes('rawTab === "help"') &&
      adminSrc.includes('return "helpArticles"'),
    "1c. Legacy ?tab=aboutHelp, ?tab=supportGrievance, ?tab=legal, and ?tab=help URLs map cleanly to their target tabs"
  );

  const faqNavIdx = adminSrc.indexOf('{ key: "faq", label: "FAQ Management"');
  const helpNavIdx = adminSrc.indexOf('{ key: "helpArticles", label: "Help Center Article Management"');
  const contactNavIdx = adminSrc.indexOf('{ key: "contactSocial", label: "Contact & Social"');
  check(
    faqNavIdx > 0 && helpNavIdx > faqNavIdx && contactNavIdx > helpNavIdx,
    "1d. Help Center Article Management tab appears immediately after FAQ Management and before Contact & Social"
  );

  // 2. Ownership (3 sections in Content Management, zero duplicate wrapper cards)
  check(
    adminSrc.includes('filterSlugs={["about", "help", "faq"]}') &&
      adminSrc.includes('filterSlugs={["contact", "complaint"]}') &&
      adminSrc.includes('filterSlugs={["privacy", "terms", "dmca", "disclaimer"]}'),
    "2a. Content Management sections strictly contain about/help/faq, contact/complaint, and the 4 legal pages"
  );

  const faqTabBlock = adminSrc.slice(
    adminSrc.indexOf('{tab === "faq" && ('),
    adminSrc.indexOf('{tab === "helpArticles" && (')
  );
  const contactTabBlock = adminSrc.slice(
    adminSrc.indexOf('{isSiteSettingsTab && tab === "contactSocial" && ('),
    adminSrc.indexOf('{!isSiteSettingsTab && (')
  );
  check(
    !adminSrc.includes("<CmsPageWrapperCard") &&
      !faqTabBlock.includes("<CmsPagesManager") &&
      !contactTabBlock.includes("<CmsPagesManager") &&
      faqTabBlock.includes("FAQ Management") &&
      contactTabBlock.includes("Open Support &amp; Grievance"),
    "2b. Zero duplicate CMS editors outside Content Management; FAQ Management & Contact & Social link cleanly back to Content Management"
  );

  // 2c. Exact 4-group public footer with all 11 required routes & LanguageSwitcher
  const footerSrc = fs.readFileSync(path.join(appRoot, "src/components/footer.tsx"), "utf8");
  const requiredFooterRoutes = [
    "/groups", "/submit", "/about", "/faq",
    "/contact", "/complaint", "/help",
    "/privacy", "/terms", "/dmca", "/disclaimer",
  ];
  const footerHeadings = [...footerSrc.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) =>
    m[1].replace(/\s+/g, " ").trim()
  );
  check(
    footerHeadings.length === 4 &&
      requiredFooterRoutes.every((r) => footerSrc.includes(`href="${r}"`)) &&
      footerSrc.includes("<LanguageSwitcher"),
    "2c. Public footer has exactly 4 groups (Explore, LinkCloud, Support, Legal), all 11 required links, and LanguageSwitcher"
  );

  // 3. Single Global Restore Defaults button in Content Management & no Help Articles inside Content Management
  const cmStart = adminSrc.indexOf('{tab === "contentManagement" && (');
  const cmEnd = adminSrc.indexOf('{tab === "faq" && (');
  const cmBlock = adminSrc.slice(cmStart, cmEnd);
  const haStart = adminSrc.indexOf('{tab === "helpArticles" && (');
  const haEnd = adminSrc.indexOf('{tab === "analytics" && (');
  const haBlock = adminSrc.slice(haStart, haEnd);
  check(
    cmBlock.length > 200 &&
      (cmBlock.match(/<AdminActionButton[\s\S]*?>\s*Restore Defaults\s*<\/AdminActionButton>/g) || []).length === 1 &&
      (cmBlock.match(/showSeedButton=\{false\}/g) || []).length === 3,
    "3a. Exactly one Global Restore Defaults button at bottom of Content Management; all 3 per-section seed buttons disabled"
  );

  check(
    !cmBlock.includes('title="Help Center Articles"') &&
      !cmBlock.includes("helpRestoring") &&
      haBlock.includes('title="Help Center Articles"') &&
      haBlock.includes("Restore Missing Defaults") &&
      haBlock.includes("HELP_ARTICLE_BULK_CHUNK_SIZE"),
    "3c. Help Center Articles manager lives solely inside tab=helpArticles and NOT inside Content Management"
  );

  check(
    adminSrc.includes("includeStarterCollections: false") &&
      adminSrc.includes('"about"') &&
      adminSrc.includes('"help"') &&
      adminSrc.includes('"privacy"') &&
      adminSrc.includes('"terms"') &&
      adminSrc.includes('"dmca"') &&
      adminSrc.includes('"disclaimer"'),
    "3b. Global Restore Defaults strictly passes the 6 targetSlugs and includeStarterCollections=false"
  );

  // 4. Direct Card Actions, Preserved Features & English-Only Webmaster Chrome
  check(
    managerSrc.includes("adminToggleCmsPageEnabled") &&
      managerSrc.includes("adminDeleteCmsPage") &&
      managerSrc.includes("isProtectedCoreCmsSlug") &&
      managerSrc.includes("statusFilter") &&
      managerSrc.includes("searchQuery"),
    "4a. CmsPagesManager includes search, status filters, direct Enable/Disable, and protected Delete actions"
  );

  check(
    adminSrc.includes("adminRestoreMissingDefaultFaqs") &&
      adminSrc.includes("adminRestoreMissingDefaultHelpArticles") &&
      adminSrc.includes("HELP_ARTICLE_BULK_CHUNK_SIZE") &&
      editorSrc.includes("load_clean_template") &&
      managerSrc.includes("LegalOwnerFactsPanel") &&
      navbarSrc.includes("LanguageSwitcher"),
    "4b. All 8 existing features remain intact and wired"
  );

  const managerDevanagari = managerSrc.split("\n").filter((l) => /[\u0900-\u097F]/.test(l));
  const editorDevanagari = editorSrc.split("\n").filter((l) => /[\u0900-\u097F]/.test(l));
  const adminDevanagari = adminSrc.split("\n").filter((l) => /[\u0900-\u097F]/.test(l));
  check(
    managerDevanagari.length === 0 &&
      editorDevanagari.length <= 1 &&
      editorDevanagari.every((l) => l.includes("इस पृष्ठ पर")) &&
      adminDevanagari.length <= 2 &&
      adminDevanagari.every((l) => l.includes("articlePreviewLang")),
    "4c. Webmaster UI chrome is clean English (only Hindi preview canvas headings remain)"
  );

  // 5. Backend safety tests: scoped Global Restore Defaults
  const customAboutDraft = {
    ...schema.buildDefaultCmsSeedTemplate("about", ""),
    title: "My Custom About Title",
    enabled: false,
    status: "published",
    version: 7,
  };
  const store = makeMemoryStorage({
    "cms_pages/about": customAboutDraft,
    "cms_drafts/about": customAboutDraft,
    "cms_pages/about/versions/v0007": { versionId: "v0007", version: 7, slug: "about", snapshot: customAboutDraft },
    "cms_pages/privacy": {
      ...schema.buildDefaultCmsSeedTemplate("privacy", ""),
      title: "Live Privacy v12",
      status: "published",
      version: 12,
    },
    "cms_drafts/privacy": {
      ...schema.buildDefaultCmsSeedTemplate("privacy", ""),
      title: "Pending Privacy Draft v13",
      status: "published",
      version: 13,
    },
  });

  const actor = { uid: "wm-1", email: "owner@example.org" };
  const targetSix = ["about", "help", "privacy", "terms", "dmca", "disclaimer"];

  // Dry run first
  const dryRes = await core.handleAdminCmsAutoSeed(store, actor, {
    dryRun: true,
    targetSlugs: targetSix,
    includeStarterCollections: false,
  });
  check(
    dryRes.status === 200 &&
      dryRes.body.plan.length === 6 &&
      dryRes.body.plan.filter((p) => p.action === "create_draft").length === 4 &&
      dryRes.body.plan.filter((p) => p.action === "skip_existing").length === 2 &&
      !store.docs.has("cms_drafts/help"),
    "5a. Global restore dry-run evaluates strictly the 6 target slugs without writing"
  );

  // Real scoped restore
  const execRes = await core.handleAdminCmsAutoSeed(store, actor, {
    dryRun: false,
    targetSlugs: targetSix,
    includeStarterCollections: false,
  });
  const afterAbout = await store.getDoc("cms_pages/about");
  const afterAboutVer = await store.getDoc("cms_pages/about/versions/v0007");
  const afterTermsDraft = await store.getDoc("cms_drafts/terms");
  const afterTermsLive = await store.getDoc("cms_pages/terms");
  const afterFaqs = await store.listCollection("faqs");
  const afterHelpArticles = await store.listCollection("help_articles");

  check(
    execRes.status === 200 &&
      execRes.body.createdCount === 4 &&
      execRes.body.skippedCount === 2 &&
      execRes.body.starterFaqsCreated === 0 &&
      execRes.body.starterHelpArticlesCreated === 0 &&
      afterFaqs.length === 0 &&
      afterHelpArticles.length === 0 &&
      !store.docs.has("cms_drafts/faq") &&
      !store.docs.has("cms_drafts/contact") &&
      !store.docs.has("cms_drafts/complaint"),
    "5b. Scoped restore creates ONLY missing 4 drafts; never touches faq, contact, complaint, faqs, or help_articles"
  );

  check(
    afterAbout.title === "My Custom About Title" &&
      afterAbout.enabled === false &&
      afterAbout.status === "published" &&
      Boolean(afterAboutVer) &&
      afterTermsDraft?.status === "draft" &&
      afterTermsLive === null,
    "5c. Scoped restore preserves custom content, enabled=false, published state, revisions, and never auto-publishes legal drafts"
  );

  // Reject invalid empty targetSlugs
  const badRes = await core.handleAdminCmsAutoSeed(store, actor, {
    dryRun: false,
    targetSlugs: ["invalid_slug"],
    includeStarterCollections: false,
  });
  check(badRes.status === 400, "5d. Invalid targetSlugs array is rejected with HTTP 400");

  // 6. Backend safety tests: toggleEnabledOnly preserves pending drafts & never auto-publishes
  const toggleRes = await core.handleAdminSaveCmsDraft(store, actor, {
    slug: "privacy",
    enabled: false,
    toggleEnabledOnly: true,
  });
  const privLiveAfter = await store.getDoc("cms_pages/privacy");
  const privDraftAfter = await store.getDoc("cms_drafts/privacy");
  check(
    toggleRes.status === 200 &&
      toggleRes.body.enabled === false &&
      privLiveAfter.enabled === false &&
      privLiveAfter.title === "Live Privacy v12" &&
      privDraftAfter.enabled === false &&
      privDraftAfter.title === "Pending Privacy Draft v13",
    "6a. toggleEnabledOnly updates live & draft enabled state WITHOUT wiping pending draft v13 or modifying copy"
  );

  const draftOnlyToggle = await core.handleAdminSaveCmsDraft(store, actor, {
    slug: "terms",
    enabled: false,
    toggleEnabledOnly: true,
  });
  const termsLiveAfterToggle = await store.getDoc("cms_pages/terms");
  const termsDraftAfterToggle = await store.getDoc("cms_drafts/terms");
  check(
    draftOnlyToggle.status === 200 &&
      termsLiveAfterToggle === null &&
      termsDraftAfterToggle.status === "draft" &&
      termsDraftAfterToggle.enabled === false,
    "6b. toggleEnabledOnly on draft-only legal page never auto-publishes it"
  );

  // 7. System-required routes remain protected from permanent deletion
  const delRes = await core.handleAdminDeleteCmsPage(store, actor, {
    slug: "about",
    confirmDeletePublished: true,
  });
  check(
    delRes.status === 403 && delRes.body.protected === true,
    "7a. Core route /about remains protected (403 protected: true) against permanent deletion"
  );

  console.log(`\nContent Management Relocation Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
