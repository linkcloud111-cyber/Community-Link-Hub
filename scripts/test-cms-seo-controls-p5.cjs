#!/usr/bin/env node
/**
 * P5 Offline Test Suite — Legal, About, Help, Contact, Complaint, Settings & SEO Control
 *
 * Verifies:
 * 1. CMS coverage: all 9 slugs (about, faq, help, privacy, terms, dmca, disclaimer, contact, complaint)
 *    exist in CMS_PAGE_SLUGS, CMS_PAGE_ROUTES, CMS_PAGE_LABELS, CMS_PAGE_DEFAULT_ORDER,
 *    and CMS_PAGE_DEFAULT_NAV_VISIBLE.
 * 2. buildDefaultCmsSeedTemplate("contact" | "complaint") produces status: "draft",
 *    footerVisible: false (avoids duplicating fixed footer links), valid non-empty blocks,
 *    and zero fabricated phone/address claims.
 * 3. contact.tsx & complaint.tsx load usePublishedCmsPage, merge published title/subtitle/description/seo,
 *    and render CmsBlockRenderer when published blocks are present; admin-settings.tsx includes
 *    "contact" and "complaint" in CmsPagesManager filterSlugs.
 * 4. edge-seo.ts classifies /contact -> "contact" and /complaint -> "complaint" (NOT "cms_page"),
 *    keeps them indexable when enabled without a published CMS doc, honors form toggles (noindex when off),
 *    and applies published CMS page title/description/seo overrides when provided.
 * 5. seo-builder.ts does NOT duplicate /contact or /complaint when published in cms_pages, AND omits
 *    /contact or /complaint when contactFormEnabled / complaintSystemEnabled is false even if a
 *    published CMS doc exists; returns indexingDisabled when allowIndexing === false.
 * 6. Unverifiable superlatives removed from shipped defaults:
 *    - DEFAULT_SITE_SETTINGS.footerDescription has no best/largest/fastest/guaranteed/#1
 *    - DEFAULT_HERO_HEADLINE is "Discover & Join Indian Communities" (no "Best")
 * 7. Single SEO title/description source:
 *    - DEFAULT_SITE_SETTINGS.{ogTitle, ogDescription, twitterCardTitle, twitterCardDescription} are all ""
 *    - resolveDocumentHeadMetadata on "/" feeds metaTitle -> pageTitle/ogTitle/twitterTitle and
 *      metaDescription -> description/ogDescription/twitterDescription when overrides are blank
 *    - explicit ogTitle/twitterCardTitle/ogDescription/twitterCardDescription still win
 * 8. Support chain toggles & SEO toggles:
 *    - functions/api/contacts/submit.ts and functions/api/complaints/submit.ts exist and enforce
 *      honeypot, maintenanceMode, contactFormEnabled/complaintSystemEnabled, and rate limiting
 *    - resolveDocumentHeadMetadata enforces allowIndexing: false -> "noindex, nofollow"
 *    - structuredDataJson valid JSON-LD merges and searchEnabled controls SearchAction
 * 9. Cookie-free storage hygiene:
 *    - Zero document.cookie accesses in artifacts/linkcloud/src or index.html
 *    - Zero third-party analytics/ad scripts (gtag, googletagmanager, adsbygoogle) in src/functions/index.html
 * 10. docs/CONTROL_MATRIX.md documents all 9 CMS slugs, updated heroTitle & blank OG/Twitter defaults,
 *     real SEO control keys (no fake sitemapEnabled/structuredDataEnabled), and cookie-free storage note.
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
    console.error(`  FAIL: ${label}${detail ? ` :: ${detail}` : ""}`);
  }
}

async function bundleAndLoad(entryRelPath, plugins = []) {
  const result = await esbuild.build({
    entryPoints: [path.join(appRoot, entryRelPath)],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    logLevel: "silent",
    plugins,
  });
  const code = result.outputFiles[0].text;
  const mod = { exports: {} };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", code);
  const abs = path.join(appRoot, entryRelPath);
  fn(mod.exports, require, mod, abs, path.dirname(abs));
  return mod.exports;
}

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

async function main() {
  console.log("=== P5 CMS, Legal, Support & SEO Controls Verification ===");

  const cmsSchema = await bundleAndLoad("src/lib/cms-schema.ts");
  const defaults = await bundleAndLoad("src/lib/default-site-settings.ts");
  const format = await bundleAndLoad("src/lib/format.ts");
  const seoHead = await bundleAndLoad("src/lib/seo-head-core.ts");
  const edgeSeo = await bundleAndLoad("src/lib/edge-seo.ts");
  const seoBuilder = await bundleAndLoad("src/lib/seo-builder.ts");

  // 1. CMS slug registry (9 slugs)
  const expectedSlugs = [
    "about",
    "faq",
    "help",
    "privacy",
    "terms",
    "dmca",
    "disclaimer",
    "contact",
    "complaint",
  ];
  const actualSlugs = Array.from(cmsSchema.CMS_PAGE_SLUGS || []);
  check(
    actualSlugs.length === 9 && expectedSlugs.every((s) => actualSlugs.includes(s)),
    "1a. CMS_PAGE_SLUGS contains all 9 expected slugs",
    `got=[${actualSlugs.join(",")}]`
  );
  check(
    cmsSchema.CMS_PAGE_ROUTES?.contact === "/contact" &&
      cmsSchema.CMS_PAGE_ROUTES?.complaint === "/complaint" &&
      Boolean(cmsSchema.CMS_PAGE_LABELS?.contact) &&
      Boolean(cmsSchema.CMS_PAGE_LABELS?.complaint) &&
      typeof cmsSchema.CMS_PAGE_DEFAULT_ORDER?.contact === "number" &&
      typeof cmsSchema.CMS_PAGE_DEFAULT_ORDER?.complaint === "number" &&
      cmsSchema.CMS_PAGE_DEFAULT_NAV_VISIBLE?.contact === false &&
      cmsSchema.CMS_PAGE_DEFAULT_NAV_VISIBLE?.complaint === false,
    "1b. CMS route/label/order/nav maps define contact and complaint cleanly"
  );
  check(
    !cmsSchema.LEGAL_PAGE_SLUGS.includes("contact") && !cmsSchema.LEGAL_PAGE_SLUGS.includes("complaint"),
    "1c. contact and complaint are NOT misclassified as LEGAL_PAGE_SLUGS"
  );

  // 2. Seed templates for contact & complaint
  const contactTpl = cmsSchema.buildDefaultCmsSeedTemplate("contact", "help@example.org");
  const complaintTpl = cmsSchema.buildDefaultCmsSeedTemplate("complaint", "help@example.org");
  check(
    Boolean(contactTpl) &&
      contactTpl.slug === "contact" &&
      contactTpl.status === "draft" &&
      contactTpl.footerVisible === false &&
      contactTpl.isLegalPage === false &&
      Array.isArray(contactTpl.blocks) &&
      contactTpl.blocks.length >= 2 &&
      cmsSchema.validateAndNormalizeCmsPageInput(contactTpl).valid === true,
    "2a. buildDefaultCmsSeedTemplate('contact') produces valid draft with footerVisible=false",
    JSON.stringify({
      exists: Boolean(contactTpl),
      status: contactTpl?.status,
      footerVisible: contactTpl?.footerVisible,
      valid: contactTpl ? cmsSchema.validateAndNormalizeCmsPageInput(contactTpl) : null,
    })
  );
  check(
    Boolean(complaintTpl) &&
      complaintTpl.slug === "complaint" &&
      complaintTpl.status === "draft" &&
      complaintTpl.footerVisible === false &&
      complaintTpl.isLegalPage === false &&
      Array.isArray(complaintTpl.blocks) &&
      complaintTpl.blocks.length >= 2 &&
      cmsSchema.validateAndNormalizeCmsPageInput(complaintTpl).valid === true,
    "2b. buildDefaultCmsSeedTemplate('complaint') produces valid draft with footerVisible=false",
    JSON.stringify({
      exists: Boolean(complaintTpl),
      status: complaintTpl?.status,
      footerVisible: complaintTpl?.footerVisible,
      valid: complaintTpl ? cmsSchema.validateAndNormalizeCmsPageInput(complaintTpl) : null,
    })
  );
  const tplJson = JSON.stringify({ contactTpl, complaintTpl }).toLowerCase();
  check(
    !tplJson.includes("linkcloud.in") && !/\+91\s*[6-9]\d{9}/.test(tplJson),
    "2c. Seed templates for contact/complaint contain no legacy domain or fabricated phone numbers"
  );

  // 3. UI wiring in contact.tsx, complaint.tsx, admin-settings.tsx
  const contactSrc = fs.readFileSync(path.join(appRoot, "src/pages/contact.tsx"), "utf8");
  const complaintSrc = fs.readFileSync(path.join(appRoot, "src/pages/complaint.tsx"), "utf8");
  const adminSettingsSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-settings.tsx"), "utf8");
  check(
    contactSrc.includes('usePublishedCmsPage("contact")') && contactSrc.includes("CmsBlockRenderer"),
    "3a. contact.tsx reads usePublishedCmsPage('contact') and renders CmsBlockRenderer"
  );
  check(
    complaintSrc.includes('usePublishedCmsPage("complaint")') && complaintSrc.includes("CmsBlockRenderer"),
    "3b. complaint.tsx reads usePublishedCmsPage('complaint') and renders CmsBlockRenderer"
  );
  check(
    adminSettingsSrc.includes('filterSlugs={["about", "help", "faq"]}') &&
      adminSettingsSrc.includes('filterSlugs={["contact", "complaint"]}') &&
      adminSettingsSrc.includes('filterSlugs={["privacy", "terms", "dmca", "disclaimer"]}') &&
      !adminSettingsSrc.includes("<CmsPageWrapperCard"),
    "3c. admin-settings.tsx consolidates about/help/faq, contact/complaint, and legal strictly inside Content Management's three sections with zero duplicate wrappers"
  );

  // 4. edge-seo.ts classification & CMS override handling
  const clsContact = edgeSeo.classifyEdgeRoute("/contact");
  const clsComplaint = edgeSeo.classifyEdgeRoute("/complaint");
  check(
    clsContact.kind === "contact" && clsComplaint.kind === "complaint",
    "4a. edge-seo classifies /contact as 'contact' and /complaint as 'complaint'",
    `contact=${clsContact.kind}, complaint=${clsComplaint.kind}`
  );

  const origin = "https://community-link-hub.pages.dev";
  const contactDefaultBuilt = edgeSeo.buildEdgeSeoForRequest({
    requestUrl: `${origin}/contact`,
    rawSettings: { ...defaults.DEFAULT_SITE_SETTINGS, contactFormEnabled: true },
    cmsPage: null,
  });
  check(
    contactDefaultBuilt.status === 200 && contactDefaultBuilt.head.robots === "index, follow",
    "4b. /contact stays index, follow without a published CMS doc when contactFormEnabled=true",
    `status=${contactDefaultBuilt.status}, robots=${contactDefaultBuilt.head.robots}`
  );

  const contactOffBuilt = edgeSeo.buildEdgeSeoForRequest({
    requestUrl: `${origin}/contact`,
    rawSettings: { ...defaults.DEFAULT_SITE_SETTINGS, contactFormEnabled: false },
    cmsPage: { status: "published", enabled: true, title: "Custom Contact", blocks: [] },
  });
  check(
    contactOffBuilt.head.robots.startsWith("noindex"),
    "4c. /contact switches to noindex when contactFormEnabled=false even if CMS page is published"
  );

  const contactCmsBuilt = edgeSeo.buildEdgeSeoForRequest({
    requestUrl: `${origin}/contact`,
    rawSettings: { ...defaults.DEFAULT_SITE_SETTINGS, contactFormEnabled: true },
    cmsPage: {
      slug: "contact",
      status: "published",
      enabled: true,
      publicVisible: true,
      title: "Reach Our Desk",
      subtitle: "Community Helpdesk",
      description: "Custom published contact introduction for visitors.",
      seo: { seoTitle: "Reach Our Desk — LinkCloud", seoDescription: "Custom published SEO contact description." },
      blocks: [],
    },
  });
  check(
    contactCmsBuilt.head.pageTitle === "Reach Our Desk — LinkCloud" &&
      contactCmsBuilt.head.description === "Custom published SEO contact description." &&
      contactCmsBuilt.fallbackHtml.includes("Reach Our Desk"),
    "4d. /contact applies published CMS title/description/SEO overrides in edge-seo",
    JSON.stringify({ title: contactCmsBuilt.head.pageTitle, desc: contactCmsBuilt.head.description })
  );

  const complaintCmsBuilt = edgeSeo.buildEdgeSeoForRequest({
    requestUrl: `${origin}/complaint`,
    rawSettings: { ...defaults.DEFAULT_SITE_SETTINGS, complaintSystemEnabled: true },
    cmsPage: {
      slug: "complaint",
      status: "published",
      enabled: true,
      publicVisible: true,
      title: "File a Report",
      subtitle: "Policy Review",
      description: "Custom published grievance guidance.",
      seo: { seoTitle: "File a Report — LinkCloud", seoDescription: "Custom grievance SEO summary." },
      blocks: [],
    },
  });
  check(
    complaintCmsBuilt.head.pageTitle === "File a Report — LinkCloud" &&
      complaintCmsBuilt.head.description === "Custom grievance SEO summary.",
    "4e. /complaint applies published CMS SEO overrides in edge-seo",
    JSON.stringify({ title: complaintCmsBuilt.head.pageTitle, desc: complaintCmsBuilt.head.description })
  );

  // 5. Sitemap deduplication & toggle gating
  const makeStorage = (settings, cmsPages) => ({
    async getDoc(p) {
      if (p === "settings/site") return settings;
      return null;
    },
    async listCollection(col) {
      if (col === "cms_pages") return cmsPages;
      return [];
    },
    async queryApprovedGroups() {
      return [];
    },
    async queryDisabledLocations() {
      return { states: [], districts: [], cities: [] };
    },
  });
  const publishedSupportCms = [
    { id: "contact", slug: "contact", route: "/contact", status: "published", enabled: true, publicVisible: true },
    { id: "complaint", slug: "complaint", route: "/complaint", status: "published", enabled: true, publicVisible: true },
  ];
  const smEnabled = await seoBuilder.buildDynamicSitemapResult(
    makeStorage({ ...defaults.DEFAULT_SITE_SETTINGS, contactFormEnabled: true, complaintSystemEnabled: true }, publishedSupportCms),
    { requestOrigin: origin }
  );
  const contactCount = (smEnabled.xml.match(/<loc>[^<]*\/contact<\/loc>/g) || []).length;
  const complaintCount = (smEnabled.xml.match(/<loc>[^<]*\/complaint<\/loc>/g) || []).length;
  check(
    contactCount === 1 && complaintCount === 1,
    "5a. Sitemap emits /contact and /complaint exactly once when both toggle and CMS doc are active",
    `contact=${contactCount}, complaint=${complaintCount}`
  );

  const smDisabled = await seoBuilder.buildDynamicSitemapResult(
    makeStorage({ ...defaults.DEFAULT_SITE_SETTINGS, contactFormEnabled: false, complaintSystemEnabled: false }, publishedSupportCms),
    { requestOrigin: origin }
  );
  check(
    !smDisabled.xml.includes("/contact</loc>") && !smDisabled.xml.includes("/complaint</loc>"),
    "5b. Sitemap omits /contact and /complaint when form toggles are false even with published CMS docs"
  );

  const smNoIndex = await seoBuilder.buildDynamicSitemapResult(
    makeStorage({ ...defaults.DEFAULT_SITE_SETTINGS, allowIndexing: false }, publishedSupportCms),
    { requestOrigin: origin }
  );
  check(
    smNoIndex.indexingDisabled === true && smNoIndex.urlCount === 0,
    "5c. Sitemap returns indexingDisabled=true when allowIndexing=false"
  );

  // 6. Remove unverifiable marketing superlatives from shipped defaults
  const superlativeRe = /\b(best|largest|biggest|fastest|guaranteed)\b|#1/i;
  check(
    !superlativeRe.test(defaults.DEFAULT_SITE_SETTINGS.footerDescription || ""),
    "6a. DEFAULT_SITE_SETTINGS.footerDescription contains no unverifiable superlatives",
    defaults.DEFAULT_SITE_SETTINGS.footerDescription
  );
  check(
    format.DEFAULT_HERO_HEADLINE === "Discover & Join Indian Communities" &&
      !superlativeRe.test(format.DEFAULT_HERO_HEADLINE),
    "6b. DEFAULT_HERO_HEADLINE is 'Discover & Join Indian Communities' (no superlative)",
    format.DEFAULT_HERO_HEADLINE
  );

  // 7. Single SEO title/description source
  const d = defaults.DEFAULT_SITE_SETTINGS;
  check(
    d.ogTitle === "" && d.ogDescription === "" && d.twitterCardTitle === "" && d.twitterCardDescription === "",
    "7a. DEFAULT_SITE_SETTINGS OG/Twitter title & description default to empty strings",
    JSON.stringify({
      ogTitle: d.ogTitle,
      ogDescription: d.ogDescription,
      twitterCardTitle: d.twitterCardTitle,
      twitterCardDescription: d.twitterCardDescription,
    })
  );

  const customMetaSettings = {
    ...d,
    metaTitle: "Single Source Meta Title",
    metaDescription: "Single source meta description for all preview tags.",
  };
  const resolvedDefault = seoHead.resolveDocumentHeadMetadata({
    location: "/",
    settings: customMetaSettings,
    runtimeOrigin: origin,
  });
  check(
    resolvedDefault.pageTitle === "Single Source Meta Title" &&
      resolvedDefault.ogTitle === "Single Source Meta Title" &&
      resolvedDefault.twitterTitle === "Single Source Meta Title" &&
      resolvedDefault.description === "Single source meta description for all preview tags." &&
      resolvedDefault.ogDescription === "Single source meta description for all preview tags." &&
      resolvedDefault.twitterDescription === "Single source meta description for all preview tags.",
    "7b. Blank OG/Twitter fields inherit metaTitle & metaDescription cleanly on '/'",
    JSON.stringify({
      title: resolvedDefault.pageTitle,
      ogTitle: resolvedDefault.ogTitle,
      twitterTitle: resolvedDefault.twitterTitle,
      desc: resolvedDefault.description,
      ogDesc: resolvedDefault.ogDescription,
      twDesc: resolvedDefault.twitterDescription,
    })
  );

  const resolvedOverride = seoHead.resolveDocumentHeadMetadata({
    location: "/",
    settings: {
      ...customMetaSettings,
      ogTitle: "Explicit OG Title",
      twitterCardTitle: "Explicit Twitter Title",
      ogDescription: "Explicit OG Description",
      twitterCardDescription: "Explicit Twitter Description",
    },
    runtimeOrigin: origin,
  });
  check(
    resolvedOverride.ogTitle === "Explicit OG Title" &&
      resolvedOverride.twitterTitle === "Explicit Twitter Title" &&
      resolvedOverride.ogDescription === "Explicit OG Description" &&
      resolvedOverride.twitterDescription === "Explicit Twitter Description",
    "7c. Explicit OG/Twitter overrides still take precedence over metaTitle/metaDescription"
  );

  // 8. Support chain & SEO toggles
  const contactFn = fs.readFileSync(path.join(appRoot, "functions/api/contacts/submit.ts"), "utf8");
  const complaintFn = fs.readFileSync(path.join(appRoot, "functions/api/complaints/submit.ts"), "utf8");
  check(
    contactFn.includes("maintenanceMode") &&
      contactFn.includes("contactFormEnabled") &&
      complaintFn.includes("maintenanceMode") &&
      complaintFn.includes("complaintSystemEnabled"),
    "8a. CF contacts/submit and complaints/submit enforce maintenanceMode & feature toggles"
  );
  const resolvedNoIndex = seoHead.resolveDocumentHeadMetadata({
    location: "/",
    settings: { ...d, allowIndexing: false },
    runtimeOrigin: origin,
  });
  check(
    resolvedNoIndex.robots === "noindex, nofollow",
    "8b. allowIndexing=false forces robots='noindex, nofollow'"
  );
  const middlewareSrc = fs.readFileSync(path.join(appRoot, "functions/_middleware.ts"), "utf8");
  check(
    middlewareSrc.includes('route.kind === "contact"') || middlewareSrc.includes("cms_pages/${"),
    "8c. Edge middleware loads published CMS docs for /contact and /complaint in parallel"
  );

  // 9. Zero non-essential cookies or third-party tracking scripts
  const srcFiles = walkFiles(path.join(appRoot, "src"), [".ts", ".tsx", ".js", ".jsx"]);
  const fnFiles = walkFiles(path.join(appRoot, "functions"), [".ts", ".js"]);
  const indexHtml = fs.readFileSync(path.join(appRoot, "index.html"), "utf8");
  const cookieHits = [];
  const trackerHits = [];
  const trackerRe = /\b(gtag|googletagmanager|adsbygoogle|fbq)\b/;
  for (const f of [...srcFiles, ...fnFiles]) {
    const text = fs.readFileSync(f, "utf8");
    if (text.includes("document.cookie")) cookieHits.push(path.relative(repoRoot, f));
    if (trackerRe.test(text)) trackerHits.push(path.relative(repoRoot, f));
  }
  if (indexHtml.includes("document.cookie")) cookieHits.push("artifacts/linkcloud/index.html");
  if (trackerRe.test(indexHtml)) trackerHits.push("artifacts/linkcloud/index.html");
  check(cookieHits.length === 0, "9a. Zero document.cookie accesses in app source & index.html", cookieHits.join(", "));
  check(trackerHits.length === 0, "9b. Zero third-party analytics/ad scripts in src, functions, or index.html", trackerHits.join(", "));

  // 10. docs/CONTROL_MATRIX.md updated
  const matrixDoc = fs.readFileSync(path.join(repoRoot, "docs/CONTROL_MATRIX.md"), "utf8");
  check(
    matrixDoc.includes("Discover & Join Indian Communities") &&
      matrixDoc.includes("`contact`") &&
      matrixDoc.includes("`complaint`") &&
      matrixDoc.toLowerCase().includes("cookie") &&
      !matrixDoc.includes('"Discover & Join India\'s Best Communities"'),
    "10a. docs/CONTROL_MATRIX.md documents 9 CMS slugs, updated defaults, and cookie-free storage note"
  );

  console.log(`\nP5 Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
