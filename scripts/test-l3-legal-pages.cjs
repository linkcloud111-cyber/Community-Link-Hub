#!/usr/bin/env node
/**
 * L3 Bilingual Legal Pages, Print Styles & Editor Warning Test Suite
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

const esbuild = require("esbuild");

function loadTs(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const tmpFile = path.join(ROOT, `.tmp-l3-mod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.cjs`);
  try {
    esbuild.buildSync({
      entryPoints: [fullPath],
      outfile: tmpFile,
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node20",
    });
    return require(tmpFile);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
}

let passed = 0;
let failed = 0;
const pendingChecks = [];
function check(name, fn) {
  const run = (async () => {
    try {
      await fn();
      passed++;
      console.log(`  PASS  ${name}`);
    } catch (err) {
      failed++;
      console.error(`  FAIL  ${name}\n        ${err.message}`);
    }
  })();
  pendingChecks.push(run);
}

console.log("=== L3 Bilingual Legal Pages & Print Suite ===");

const schema = loadTs("artifacts/linkcloud/src/lib/cms-schema.ts");

check("L3-1: All 4 legal templates stay DRAFT, effectiveDate=null, owner_review_required, with clean public copy & private internalReviewNotes", () => {
  const forbiddenPublicPhrases = [
    "owner review required",
    "draft legal notice",
    "draft legal agreement",
    "draft privacy policy",
    "draft disclaimer",
    "draft copyright",
    "not legal advice",
    "qualified legal counsel",
    "requires owner review",
    "draft:",
  ];

  for (const slug of ["privacy", "terms", "dmca", "disclaimer"]) {
    const tpl = schema.buildDefaultCmsSeedTemplate(slug, "");
    assert.strictEqual(tpl.status, "draft", `${slug} must stay draft`);
    assert.strictEqual(tpl.isLegalPage, true, `${slug} must be legal page`);
    assert.strictEqual(tpl.effectiveDate, null, `${slug} must not invent effectiveDate`);
    assert.strictEqual(tpl.reviewStatus, "owner_review_required", `${slug} must require owner review`);
    assert.ok(
      Array.isArray(tpl.internalReviewNotes) && tpl.internalReviewNotes.length >= 2,
      `${slug} must keep owner verification reminders in private internalReviewNotes`
    );
    assert.ok(tpl.titleHi && /[\u0900-\u097F]/.test(tpl.titleHi), `${slug} missing Devanagari titleHi`);
    assert.ok(Array.isArray(tpl.blocksHi) && tpl.blocksHi.length >= 3, `${slug} missing Hindi blocksHi`);

    const publicSurface = JSON.stringify({
      title: tpl.title,
      subtitle: tpl.subtitle,
      description: tpl.description,
      blocks: tpl.blocks,
      titleHi: tpl.titleHi,
      subtitleHi: tpl.subtitleHi,
      descriptionHi: tpl.descriptionHi,
      blocksHi: tpl.blocksHi,
      seo: tpl.seo,
    }).toLowerCase();

    for (const phrase of forbiddenPublicPhrases) {
      assert.ok(
        !publicSurface.includes(phrase),
        `${slug} public content must NOT expose internal phrase: "${phrase}"`
      );
    }
    assert.ok(!/linkcloud\.in/i.test(publicSurface), `${slug} must not reference inactive legacy domain`);
  }
});

check("L3-2: Privacy policy discloses real verified stack, exact localStorage keys, cookies, server logs, retention defaults & deletion flow", () => {
  const privacy = schema.buildDefaultCmsSeedTemplate("privacy", "");
  const text = JSON.stringify({
    description: privacy.description,
    blocks: privacy.blocks,
    blocksHi: privacy.blocksHi,
  });
  for (const needle of [
    "Firebase",
    "Cloudflare",
    "Turnstile",
    "Mailjet",
    "Resend",
    "Cloudinary",
    "does not use Firebase Storage",
    "Google Fonts",
    "first-party advertising or tracking cookies",
    "saved_email",
    "lc_user_theme_preference",
    "lc_cached_home_feed_v1",
    "lc_cached_taxonomy_v1",
    "lc_dismissed_announcement_*",
    "email_verify_expires",
    "linkcloud_submit_draft",
    "submissionRateLimits",
    "audit_logs",
    "auth_event_logs",
    "mail_logs",
    "DISABLED by default",
    "anonymized",
    "deletedAccounts",
  ]) {
    if (needle === "does not use Firebase Storage") {
      // W3: Template expresses the exact same verified fact as "Firebase Storage is not used."
      assert.ok(
        text.includes(needle) || text.includes("Firebase Storage is not used"),
        `Privacy policy missing real fact: ${needle}`
      );
      continue;
    }
    if (needle === "first-party advertising or tracking cookies") {
      // W3: Template expresses the exact same verified fact as "does not set custom advertising, behavioral profiling, or cross-site tracking cookies."
      assert.ok(
        text.includes(needle) || text.includes("does not set custom advertising, behavioral profiling, or cross-site tracking cookies"),
        `Privacy policy missing real fact: ${needle}`
      );
      continue;
    }
    if (needle === "DISABLED by default") {
      assert.ok(
        text.toLowerCase().includes("disabled by default"),
        `Privacy policy missing real fact: ${needle}`
      );
      continue;
    }
    assert.ok(text.includes(needle), `Privacy policy missing real fact: ${needle}`);
  }
});

check("L3-3: DMCA & Disclaimer avoid fake US agent claim and blanket liability waivers, and Terms covers governing law & disputes", () => {
  const dmcaText = JSON.stringify(schema.buildDefaultCmsSeedTemplate("dmca", "").blocks);
  assert.ok(dmcaText.includes("Copyright Act, 1957"), "DMCA must reference Indian Copyright Act 1957");
  assert.ok(
    dmcaText.includes("does not claim statutory certification or registration as a US Copyright Office designated agent") ||
      dmcaText.includes("does not claim to maintain a registered US DMCA designated agent"),
    "DMCA must disclaim US Copyright Office designated agent registration"
  );
  assert.ok(dmcaText.includes("Counter-Notice"));
  assert.ok(dmcaText.includes("Repeat Infringer"));

  const discText = JSON.stringify(schema.buildDefaultCmsSeedTemplate("disclaimer", "").blocks);
  assert.ok(discText.includes("OTP"), "Disclaimer must include scam awareness");
  assert.ok(discText.includes("cannot legally be excluded"), "Disclaimer must avoid blanket liability waiver");

  const termsText = JSON.stringify(schema.buildDefaultCmsSeedTemplate("terms", "").blocks);
  assert.ok(termsText.includes("Governing Law") || termsText.includes("Governing Jurisdiction"), "Terms must include governing law / jurisdiction");
  assert.ok(termsText.includes("Dispute Resolution") || termsText.includes("Disputes and Governing Jurisdiction"), "Terms must include dispute resolution");
  assert.ok(
    termsText.includes("laws of India") ||
      termsText.includes("India") ||
      termsText.includes("{{jurisdiction}}"),
    "Terms must include governing jurisdiction via verified copy or {{jurisdiction}} Owner Facts token"
  );
});

check("L3-4: validateAndNormalizeCmsPageInput preserves Hindi & private fields; public CMS projection strips reviewStatus & internalReviewNotes", async () => {
  const privacy = schema.buildDefaultCmsSeedTemplate("privacy", "");
  const res = schema.validateAndNormalizeCmsPageInput(privacy);
  assert.strictEqual(res.valid, true, res.error || "Expected valid privacy draft");
  assert.ok(res.normalized.titleHi, "Normalized doc must preserve titleHi");
  assert.ok(Array.isArray(res.normalized.blocksHi) && res.normalized.blocksHi.length > 0, "Must preserve blocksHi");
  assert.strictEqual(res.normalized.reviewStatus, "owner_review_required");
  assert.ok(Array.isArray(res.normalized.internalReviewNotes) && res.normalized.internalReviewNotes.length > 0);

  const warnings = schema.detectUnverifiedClaims({
    description: "Contact support@linkcloud.in or test@example.com — OWNER REVIEW REQUIRED",
    blocks: [],
  });
  assert.ok(warnings.some((w) => w.includes("linkcloud.in")), "Must warn on legacy domain");
  assert.ok(warnings.some((w) => w.includes("@example")), "Must warn on placeholder email");
  assert.ok(warnings.some((w) => w.includes("OWNER REVIEW REQUIRED")), "Must warn on unresolved marker");

  const esbuild = require("esbuild");
  const out = await esbuild.build({
    entryPoints: [path.join(ROOT, "artifacts/linkcloud/src/server/cms-core.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
  });
  const cmsCoreMod = { exports: {} };
  new Function("require", "module", "exports", out.outputFiles[0].text)(require, cmsCoreMod, cmsCoreMod.exports);

  const pubDoc = {
    ...privacy,
    status: "published",
    // W3 draft templates default to publicVisible: false; published fixture sets publicVisible: true.
    publicVisible: true,
    lastPublishedAt: "2026-12-22T00:00:00.000Z",
    effectiveDate: "2026-12-22",
  };
  const fakeStorage = {
    getDoc: async (p) => (p === "cms_pages/privacy" ? pubDoc : null),
    setDoc: async () => {},
    deleteDoc: async () => {},
    listCollection: async () => [],
    addAuditLog: async () => {},
  };
  const pubRes = await cmsCoreMod.exports.handlePublicGetCmsPage(fakeStorage, "privacy");
  assert.strictEqual(pubRes.status, 200);
  assert.strictEqual(pubRes.body.published, true);
  assert.strictEqual(pubRes.body.page.reviewStatus, undefined, "Public API must strip reviewStatus");
  assert.strictEqual(pubRes.body.page.internalReviewNotes, undefined, "Public API must strip internalReviewNotes");
  assert.strictEqual(pubRes.body.page.titleHi, privacy.titleHi, "Public API must preserve titleHi");
  assert.ok(Array.isArray(pubRes.body.page.blocksHi), "Public API must preserve blocksHi");
  assert.strictEqual(pubRes.body.page.effectiveDate, "2026-12-22", "Public API must expose genuine effectiveDate");
});

check("L3-5: PublishedCmsPageView removes public OWNER REVIEW REQUIRED badge, fixes link anchors, has bilingual switcher & print CSS, and keeps review UI in Webmaster Editor", () => {
  const view = read("artifacts/linkcloud/src/components/cms/PublishedCmsPageView.tsx");
  assert.ok(view.includes("PageBreadcrumb"), "Missing breadcrumb");
  assert.ok(view.includes("window.print()"), "Missing Print action");
  assert.ok(view.includes("हिन्दी"), "Missing Hindi toggle");
  assert.ok(view.includes("On this page"), "Missing TOC");
  assert.ok(view.includes("RELATED_LEGAL_LINKS"), "Missing related policy links");
  assert.ok(!view.includes("OWNER REVIEW REQUIRED"), "Public view must NEVER render OWNER REVIEW REQUIRED");
  assert.ok(!view.includes("reviewStatus"), "Public view must NEVER branch on reviewStatus");

  const renderer = read("artifacts/linkcloud/src/components/cms/CmsBlockRenderer.tsx");
  assert.ok(
    /if \(block\.type === "link"\)[\s\S]{0,600}id=\{anchorId\}/.test(renderer) &&
      renderer.includes("buildCmsBlockAnchorsAndToc"),
    "CmsBlockRenderer link block must expose id={anchorId} from buildCmsBlockAnchorsAndToc so TOC anchors do not break"
  );

  const css = read("artifacts/linkcloud/src/index.css");
  assert.ok(css.includes("@media print"), "Missing @media print stylesheet");

  const editor = read("artifacts/linkcloud/src/components/cms/CmsPageEditorModal.tsx");
  assert.ok(editor.includes("linkcloud\\.in"), "Editor must warn on legacy linkcloud.in supportEmail");
  assert.ok(editor.includes("Internal Owner Review"), "Editor must host Internal Owner Review panel");
  assert.ok(editor.includes("internalReviewNotes"), "Editor must display internalReviewNotes");

  assert.ok(fs.existsSync(path.join(ROOT, "docs/LEGAL_REVIEW_CHECKLIST.md")));
  assert.ok(fs.existsSync(path.join(ROOT, "docs/LEGAL_MATRIX.md")));
});

check("L3-6: Expanded EN/HI draft & unverified-claim detection catches all internal phrases and gives zero warnings on clean templates", () => {
  for (const slug of ["privacy", "terms", "dmca", "disclaimer"]) {
    const tpl = schema.buildDefaultCmsSeedTemplate(slug, "");
    assert.strictEqual(
      schema.hasUnreviewedLegalDraftCopy(tpl),
      false,
      `${slug} clean template must NOT trigger hasUnreviewedLegalDraftCopy`
    );
    assert.deepStrictEqual(
      schema.detectUnverifiedClaims(tpl),
      [],
      `${slug} clean template must produce zero warnings`
    );
  }

  const samples = [
    { title: "Draft Legal Notice", blocks: [] },
    { subtitle: "Draft Legal Agreement", blocks: [] },
    { description: "Draft Privacy Policy awaiting edits", blocks: [] },
    { description: "This page is a Draft Disclaimer", blocks: [] },
    { blocks: [{ id: "1", type: "notice", heading: "Draft Copyright Procedure", text: "TBD" }] },
    { blocks: [{ id: "1", type: "paragraph", text: "This text is not legal advice." }] },
    { blocks: [{ id: "1", type: "bullet_list", items: ["Item requiring OWNER REVIEW REQUIRED"] }] },
    { titleHi: "ड्राफ्ट गोपनीयता नीति", blocks: [] },
    { blocksHi: [{ id: "1", type: "notice", heading: "समीक्षा", text: "मालिक की समीक्षा आवश्यक है" }] },
    { subtitle: "Requires Owner Review Before Publishing", blocks: [] },
    { blocks: [{ id: "1", type: "paragraph", text: "Draft: internal copy" }] },
  ];
  for (const sample of samples) {
    assert.strictEqual(
      schema.hasUnreviewedLegalDraftCopy(sample),
      true,
      `Expected draft detection on: ${JSON.stringify(sample)}`
    );
    const w = schema.detectUnverifiedClaims(sample);
    assert.ok(w.length > 0, `Expected warning from detectUnverifiedClaims on: ${JSON.stringify(sample)}`);
  }

  // Narrow defensive editorial filter NEVER hides genuine policy content
  assert.strictEqual(
    schema.isInternalDraftEditorialNoticeBlock({
      id: "n1",
      type: "notice",
      heading: "Draft Legal Notice",
      text: "OWNER REVIEW REQUIRED before publishing.",
    }),
    true
  );
  assert.strictEqual(
    schema.isInternalDraftEditorialNoticeBlock({
      id: "n2",
      type: "notice",
      heading: "Platform Independence",
      text: "LinkCloud is an independent directory not affiliated with WhatsApp or Telegram.",
    }),
    false
  );
  assert.strictEqual(
    schema.isInternalDraftEditorialNoticeBlock({
      id: "p1",
      type: "paragraph",
      heading: "1. Scope",
      text: "OWNER REVIEW REQUIRED mentioned inside a paragraph must NOT hide the paragraph.",
    }),
    false
  );
  assert.strictEqual(schema.isInternalDraftEditorialSubtitle("Draft Legal Notice"), true);
  assert.strictEqual(schema.isInternalDraftEditorialSubtitle("User Agreement & Platform Rules"), false);
});

check("L3-7: handleAdminGetCmsPages separates live v12 draft-notice warnings from clean pending v13 draft, and public API strips internal metadata for all 4 legal slugs", async () => {
  const esbuild = require("esbuild");
  const out = await esbuild.build({
    entryPoints: [path.join(ROOT, "artifacts/linkcloud/src/server/cms-core.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
  });
  const cmsCoreMod = { exports: {} };
  new Function("require", "module", "exports", out.outputFiles[0].text)(require, cmsCoreMod, cmsCoreMod.exports);

  const cleanPrivacy = schema.buildDefaultCmsSeedTemplate("privacy", "");
  const liveV12 = {
    ...cleanPrivacy,
    version: 12,
    status: "published",
    publicVisible: true,
    subtitle: "Draft Legal Notice",
    reviewStatus: "owner_review_required",
    effectiveDate: null,
    lastPublishedAt: "2026-12-01T00:00:00.000Z",
    updatedByUid: "uid-secret-1",
    updatedByEmail: "owner@secret.invalid",
    lastPublishedByUid: "uid-secret-1",
    lastPublishedByEmail: "owner@secret.invalid",
    blocks: [
      {
        id: "draft_notice",
        type: "notice",
        heading: "Draft Legal Notice",
        tone: "warning",
        text: "OWNER REVIEW REQUIRED before publishing.",
      },
      ...cleanPrivacy.blocks,
    ],
  };
  const draftV13 = {
    ...cleanPrivacy,
    version: 13,
    status: "draft",
    reviewStatus: "reviewed",
    effectiveDate: null,
  };

  const store = new Map([
    ["cms_pages/privacy", liveV12],
    ["cms_drafts/privacy", draftV13],
  ]);
  for (const slug of ["terms", "dmca", "disclaimer"]) {
    const tpl = schema.buildDefaultCmsSeedTemplate(slug, "");
    store.set(`cms_pages/${slug}`, {
      ...tpl,
      version: 11,
      status: "published",
      publicVisible: true,
      lastPublishedAt: "2026-12-01T00:00:00.000Z",
      effectiveDate: "2026-12-01",
      updatedByUid: "uid-secret-2",
      updatedByEmail: "owner2@secret.invalid",
      lastPublishedByUid: "uid-secret-2",
      lastPublishedByEmail: "owner2@secret.invalid",
    });
  }

  const fakeStorage = {
    getDoc: async (p) => store.get(p) || null,
    setDoc: async (p, d) => { store.set(p, d); },
    deleteDoc: async (p) => { store.delete(p); },
    listCollection: async () => [],
    addAuditLog: async () => {},
  };

  const overviewRes = await cmsCoreMod.exports.handleAdminGetCmsPages(fakeStorage, "privacy");
  assert.strictEqual(overviewRes.status, 200);
  const pg = overviewRes.body.page;
  assert.strictEqual(pg.published.version, 12);
  assert.strictEqual(pg.draft.version, 13);
  assert.strictEqual(pg.publishedHasDraftNotice, true, "Live v12 must be flagged");
  assert.strictEqual(pg.draftHasDraftNotice, false, "Clean pending v13 draft must NOT be flagged");
  assert.ok(pg.publishedWarnings.length >= 1, "Live v12 must expose publishedWarnings");
  assert.strictEqual(pg.draftWarnings.length, 0, "Clean v13 draft must have zero draftWarnings");
  assert.strictEqual(pg.publishedReviewStatus, "owner_review_required");
  assert.strictEqual(pg.draftReviewStatus, "reviewed");
  assert.strictEqual(pg.publishedEffectiveDate, null);

  for (const slug of ["privacy", "terms", "dmca", "disclaimer"]) {
    const pub = await cmsCoreMod.exports.handlePublicGetCmsPage(fakeStorage, slug);
    assert.strictEqual(pub.status, 200);
    assert.strictEqual(pub.body.published, true);
    for (const secretKey of [
      "reviewStatus",
      "internalReviewNotes",
      "updatedByUid",
      "updatedByEmail",
      "lastPublishedByUid",
      "lastPublishedByEmail",
    ]) {
      assert.strictEqual(
        pub.body.page[secretKey],
        undefined,
        `Public API for /${slug} must strip ${secretKey}`
      );
    }
    assert.ok(pub.body.page.titleHi, `/${slug} must project titleHi`);
    assert.ok(Array.isArray(pub.body.page.blocksHi), `/${slug} must project blocksHi`);
  }
});

check("L3-8: Webmaster UI separates live vs draft diagnostics, supports bilingual preview & clean template draft loading, and public API disables stale caching", () => {
  const manager = read("artifacts/linkcloud/src/components/cms/CmsPagesManager.tsx");
  assert.ok(manager.includes("publishedHasDraftNotice"), "Manager must check publishedHasDraftNotice");
  assert.ok(manager.includes("Public warnings:"), "Manager must separate Public warnings");
  assert.ok(manager.includes("Draft warnings:"), "Manager must separate Draft warnings");
  assert.ok(manager.includes("Effective:"), "Manager must display Effective date status");
  assert.ok(manager.includes("EN + HI"), "Manager must display bilingual coverage");

  const editor = read("artifacts/linkcloud/src/components/cms/CmsPageEditorModal.tsx");
  assert.ok(editor.includes("previewLang"), "Editor must support EN/HI Live Preview");
  assert.ok(editor.includes("load_clean_template"), "Editor must support Load Clean Template into Draft confirmation");
  assert.ok(editor.includes("Currently Live Published Copy"), "Editor must distinguish Live warnings from Draft warnings");

  const view = read("artifacts/linkcloud/src/components/cms/PublishedCmsPageView.tsx");
  // W1: Public view now uses shared sanitizeAndResolvePublicCmsPage (wraps editorial block/subtitle stripping)
  assert.ok(
    view.includes("sanitizeAndResolvePublicCmsPage"),
    "Public view must defensively run sanitizeAndResolvePublicCmsPage"
  );

  const pagesFn = read("artifacts/linkcloud/functions/api/cms/pages.ts");
  assert.ok(pagesFn.includes('"Cache-Control": "no-store"'), "Public CMS endpoint must disable stale caching");
});

Promise.all(pendingChecks).then(() => {
  console.log(`\nL3 Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
});
