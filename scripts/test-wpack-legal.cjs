/**
 * W-Pack Legal Pages Comprehensive Verification Suite (Offline / Mocked)
 * Verifies W1 (Public Sanitizer across API + Edge + Client),
 *          W2 (Legal Owner Facts & Token Substitution),
 *          W3 (Bilingual EN/HI Draft Templates & Parity),
 *          W4 (Unique Stable Anchor IDs & TOC Builder),
 *          W7 (Shared Read-Only Live Content Health Inspector).
 *
 * ZERO live network or Firestore calls.
 */
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD W-PACK LEGAL PAGES VERIFICATION SUITE ===");

const REPO_ROOT = path.resolve(__dirname, "..");
const APP_ROOT = path.join(REPO_ROOT, "artifacts/linkcloud");

let passed = 0;
let failed = 0;

function check(cond, label, detail) {
  if (cond) {
    console.log(`[PASS] ${label}`);
    passed++;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` -> ${detail}` : ""}`);
    failed++;
  }
}

async function bundleMod(entryRel, tag) {
  const outFile = path.join(REPO_ROOT, `.tmp-wpack-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.cjs`);
  await esbuild.build({
    entryPoints: [path.join(APP_ROOT, entryRel)],
    outfile: outFile,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
  });
  return { mod: require(outFile), outFile };
}

function makeOldLiveLegalFixtures() {
  const specs = [
    { slug: "privacy", version: 12, title: "Privacy Policy", titleHi: "गोपनीयता नीति", lead: "Draft Privacy Policy — Requires Owner Review Before Publishing." },
    { slug: "terms", version: 11, title: "Terms & Conditions", titleHi: "नियम एवं शर्तें", lead: "Draft Legal Agreement — Requires Owner Review Before Publishing." },
    { slug: "dmca", version: 11, title: "DMCA & Copyright Takedown Policy", titleHi: "डीएमसीए और कॉपीराइट नीति", lead: "Draft Copyright Procedure — Requires Owner Review Before Publishing." },
    { slug: "disclaimer", version: 11, title: "Legal Disclaimer", titleHi: "कानूनी अस्वीकरण", lead: "Draft Disclaimer — Requires Owner Review Before Publishing." },
  ];
  const map = {};
  for (const s of specs) {
    map[s.slug] = {
      slug: s.slug,
      route: `/${s.slug}`,
      title: s.title,
      titleHi: s.titleHi,
      subtitle: "Draft Legal Notice — Requires Owner Review Before Publishing",
      subtitleHi: "ड्राफ्ट कानूनी सूचना — प्रकाशित करने से पहले मालिक की समीक्षा आवश्यक",
      description: `${s.lead} Learn how LinkCloud handles your ${s.slug} rights and platform procedures.`,
      descriptionHi: `ड्राफ्ट कानूनी सूचना। यह पृष्ठ LinkCloud की ${s.titleHi} प्रक्रियाओं को समझाता है।`,
      status: "published",
      isLegalPage: true,
      enabled: true,
      publicVisible: true,
      footerVisible: true,
      navVisible: false,
      version: s.version,
      reviewStatus: "owner_review_required",
      internalReviewNotes: [
        "OWNER REVIEW REQUIRED: Confirm designated privacy/grievance contact details before publishing.",
        "This draft is not legal advice.",
      ],
      effectiveDate: null,
      lastPublishedAt: "2026-10-01T00:00:00.000Z",
      seo: {
        seoTitle: `Draft Legal Notice: ${s.title}`,
        seoDescription: `Requires Owner Review. Official ${s.title} details for LinkCloud visitors.`,
        noIndex: false,
      },
      blocks: [
        {
          id: "b_notice",
          type: "notice",
          tone: "warning",
          heading: "Draft Legal Notice — Requires Owner Review",
          text: "Confirm designated privacy/grievance contact details before publishing. This is not legal advice.",
        },
        {
          id: "b_real_1",
          type: "paragraph",
          heading: "Genuine Policy Section",
          text: "LinkCloud stores public directory submissions in Firestore. Requires Owner Review. Visitors may browse without creating an account.",
        },
        {
          id: "b_real_list",
          type: "bullet_list",
          heading: "Key Rights",
          items: [
            "Request removal of an outdated community listing.",
            "Report abuse through the complaint portal. Draft Legal Notice.",
          ],
        },
        {
          id: "b_real_steps",
          type: "steps",
          heading: "How To Submit",
          steps: [
            { title: "Step 1", description: "Open the /complaint page and include the exact listing URL." },
            { title: "Step 2", description: "Owner review required. Provide accurate supporting details." },
          ],
        },
        {
          id: "b_contact_legacy",
          type: "contact_info",
          heading: "Contact Channel",
          contactEmail: "privacy@linkcloud.in",
          contactNote: "Confirm designated privacy/grievance contact details. Reach us via /contact.",
        },
      ],
      blocksHi: [
        {
          id: "b_notice_hi",
          type: "notice",
          tone: "warning",
          heading: "ड्राफ्ट कानूनी सूचना — मालिक की समीक्षा आवश्यक",
          text: "प्रकाशित करने से पहले गोपनीयता/शिकायत संपर्क विवरण की पुष्टि करें। यह कानूनी सलाह नहीं है।",
        },
        {
          id: "b_real_1_hi",
          type: "paragraph",
          heading: "सत्यापित नीति अनुभाग",
          text: "LinkCloud सार्वजनिक निर्देशिका प्रविष्टियाँ Firestore में सहेजता है। मालिक की समीक्षा आवश्यक है। आगंतुक बिना खाते के ब्राउज़ कर सकते हैं।",
        },
        {
          id: "b_contact_hi",
          type: "contact_info",
          heading: "संपर्क माध्यम",
          contactEmail: "support@example.com",
          contactNote: "आंतरिक समीक्षा नोट। सहायता के लिए /contact पर जाएँ।",
        },
      ],
    };
  }
  return map;
}

function makeMockDb(initialDocs = {}) {
  const store = new Map(Object.entries(initialDocs));
  return {
    store,
    async getDoc(p) {
      const val = store.get(p);
      return val ? JSON.parse(JSON.stringify(val)) : null;
    },
    async setDoc(p, data) {
      store.set(p, JSON.parse(JSON.stringify(data)));
    },
    async addDoc(col, data) {
      const id = `${col}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      store.set(`${col}/${id}`, JSON.parse(JSON.stringify({ id, ...data })));
      return { id };
    },
    async listVersions() {
      return [];
    },
    async addAuditLog(entry) {
      store.set(`audit_logs/${Date.now()}_${Math.random().toString(36).slice(2, 5)}`, entry);
    },
    async listCollection(col) {
      const out = [];
      for (const [k, v] of store.entries()) {
        if (k.startsWith(`${col}/`)) {
          out.push({ id: k.slice(col.length + 1), ...JSON.parse(JSON.stringify(v)) });
        }
      }
      return out;
    },
    async queryApprovedGroups() {
      return [];
    },
    async queryDisabledLocations() {
      return { states: [], districts: [], cities: [] };
    },
  };
}

function serializeAllText(obj) {
  return JSON.stringify(obj || {});
}

async function run() {
  const tmpFiles = [];
  try {
    const b1 = await bundleMod("src/lib/legal-content.ts", "legal-content");
    const b2 = await bundleMod("src/lib/cms-schema.ts", "cms-schema");
    const b3 = await bundleMod("src/server/cms-core.ts", "cms-core");
    const b4 = await bundleMod("src/lib/edge-seo.ts", "edge-seo");
    tmpFiles.push(b1.outFile, b2.outFile, b3.outFile, b4.outFile);

    const lc = b1.mod;
    const schema = b2.mod;
    const core = b3.mod;
    const edgeSeo = b4.mod;

    const oldFixtures = makeOldLiveLegalFixtures();
    const initialDocs = {};
    for (const [slug, doc] of Object.entries(oldFixtures)) {
      initialDocs[`cms_pages/${slug}`] = doc;
    }
    initialDocs["settings/site"] = { siteName: "LinkCloud", maintenanceMode: false };
    const db = makeMockDb(initialDocs);

    const forbiddenPhrases = [
      "draft legal notice",
      "draft legal agreement",
      "draft privacy policy",
      "draft disclaimer",
      "draft copyright",
      "requires owner review",
      "owner review required",
      "confirm designated privacy",
      "not legal advice",
      "internal review note",
      "ड्राफ्ट कानूनी सूचना",
      "ड्राफ्ट कानूनी समझौता",
      "मालिक की समीक्षा आवश्यक",
      "गोपनीयता/शिकायत संपर्क विवरण की पुष्टि",
      "कानूनी सलाह नहीं",
      "आंतरिक समीक्षा नोट",
      "reviewStatus",
      "internalReviewNotes",
    ];

    // ─── W1: API + Edge + Client Sanitizer on Old Live v11/v12 Fixtures ─────────
    for (const slug of ["privacy", "terms", "dmca", "disclaimer"]) {
      const apiRes = await core.handlePublicGetCmsPage(db, slug);
      const apiPage = apiRes.body?.page;
      const apiTxt = serializeAllText(apiPage).toLowerCase();
      const apiHits = forbiddenPhrases.filter((p) => apiTxt.includes(p.toLowerCase()));
      check(
        apiRes.status === 200 &&
          apiPage &&
          apiHits.length === 0 &&
          apiTxt.includes("genuine policy section") &&
          apiTxt.includes("visitors may browse without creating an account") &&
          apiTxt.includes("request removal of an outdated community listing") &&
          apiTxt.includes("open the /complaint page") &&
          apiTxt.includes("सत्यापित नीति अनुभाग") &&
          !apiTxt.includes("privacy@linkcloud.in") &&
          !apiTxt.includes("support@example.com"),
        `W1-API (${slug}): strips all EN/HI internal notices & private fields & legacy/placeholder emails while keeping genuine policy copy`,
        apiHits.length ? `hits=${JSON.stringify(apiHits)}` : undefined
      );

      // Edge SEO meta, OG, JSON-LD, and pre-hydration HTML
      const edgeOut = edgeSeo.buildEdgeSeoForRequest({
        requestUrl: `https://community-link-hub.pages.dev/${slug}`,
        rawSettings: { siteName: "LinkCloud" },
        cmsPage: oldFixtures[slug],
        ownerFacts: null,
      });
      const edgeBlob = JSON.stringify({
        head: edgeOut.head,
        fallbackHtml: edgeOut.fallbackHtml,
      }).toLowerCase();
      const edgeHits = forbiddenPhrases.filter((p) => edgeBlob.includes(p.toLowerCase()));
      check(
        edgeHits.length === 0 &&
          edgeOut.fallbackHtml.includes('id="genuine-policy-section"') &&
          edgeOut.fallbackHtml.includes("Genuine Policy Section"),
        `W1-EDGE (${slug}): meta/OG/JSON-LD/pre-hydration HTML clean & contains anchored genuine section`,
        edgeHits.length ? `hits=${JSON.stringify(edgeHits)}` : undefined
      );

      // Client defensive sanitizer
      const clientClean = lc.sanitizeAndResolvePublicCmsPage(oldFixtures[slug], null);
      const clientBlob = serializeAllText(clientClean).toLowerCase();
      const clientHits = forbiddenPhrases.filter((p) => clientBlob.includes(p.toLowerCase()));
      check(
        clientHits.length === 0 &&
          clientClean.subtitle === "" &&
          clientClean.blocks.some((b) => b.heading === "Genuine Policy Section"),
        `W1-CLIENT (${slug}): defensive sanitizer matches API/Edge cleanliness & clears editorial subtitle`,
        clientHits.length ? `hits=${JSON.stringify(clientHits)}` : undefined
      );
    }

    // ─── W2: Legal Owner Facts Validation & Token Resolution ───────────────────
    const wmActor = { uid: "wm_1", email: "wm@real-domain.org" };
    const badConfirmed1 = await core.handleAdminSaveLegalOwnerFacts(db, wmActor, {
      operatorName: "Test Operator",
      legalContactEmail: "support@linkcloud.in",
      contactEmailConfirmed: true,
    });
    const badConfirmed2 = await core.handleAdminSaveLegalOwnerFacts(db, wmActor, {
      legalContactEmail: "privacy@example.com",
      contactEmailConfirmed: true,
    });
    const badConfirmed3 = await core.handleAdminSaveLegalOwnerFacts(db, wmActor, {
      legalContactEmail: "not-an-email",
      contactEmailConfirmed: true,
    });
    check(
      badConfirmed1.status === 400 && badConfirmed2.status === 400 && badConfirmed3.status === 400,
      "W2-1: Owner Facts API blocks confirming legacy @linkcloud.in, placeholder @example.com, or invalid email",
      JSON.stringify([badConfirmed1.status, badConfirmed2.status, badConfirmed3.status])
    );

    const goodSave = await core.handleAdminSaveLegalOwnerFacts(db, wmActor, {
      operatorName: "LinkCloud Community Operator",
      legalContactEmail: "desk@verified-portal.in",
      contactEmailConfirmed: true,
      jurisdiction: "",
      minimumAge: "18 years",
      breachNotification: "",
      effectiveDates: { privacy: "2026-12-20", terms: null, dmca: null, disclaimer: null },
    });
    check(
      goodSave.status === 200 &&
        goodSave.body?.ownerFacts?.legalContactEmail === "desk@verified-portal.in" &&
        goodSave.body?.ownerFacts?.contactEmailConfirmed === true,
      "W2-2: Owner Facts API saves confirmed real email & partial facts to settings/legal_owner_facts"
    );

    const tokenDoc = {
      slug: "privacy",
      title: "Privacy Policy",
      description: "Service operated by {{operatorName}}. Keep this sentence.",
      blocks: [
        {
          id: "t1",
          type: "paragraph",
          heading: "Operator Details",
          text: "Operated by {{operatorName}}. Minimum age is {{minimumAge}}. Disputes fall under {{jurisdiction}}. Keep this closing sentence.",
        },
        {
          id: "t2",
          type: "contact_info",
          heading: "Legal Contact",
          contactEmail: "{{contactEmail}}",
          contactNote: "Write to {{contactEmail}} for formal privacy requests.",
        },
      ],
      blocksHi: [
        {
          id: "t1_hi",
          type: "paragraph",
          heading: "संचालक विवरण",
          text: "संचालन: {{operatorName}}। न्यूनतम आयु: {{minimumAge}}। न्यायक्षेत्र: {{jurisdiction}}। यह वाक्य सुरक्षित रहेगा।",
        },
      ],
    };
    const resolvedDoc = lc.sanitizeAndResolvePublicCmsPage(tokenDoc, goodSave.body.ownerFacts);
    check(
      resolvedDoc.blocks[0].text.includes("LinkCloud Community Operator") &&
        resolvedDoc.blocks[0].text.includes("18 years") &&
        !resolvedDoc.blocks[0].text.includes("{{jurisdiction}}") &&
        !resolvedDoc.blocks[0].text.includes("Disputes fall under") &&
        resolvedDoc.blocks[0].text.includes("Keep this closing sentence.") &&
        resolvedDoc.blocks[1].contactEmail === "desk@verified-portal.in" &&
        !resolvedDoc.blocksHi[0].text.includes("{{") &&
        resolvedDoc.blocksHi[0].text.includes("यह वाक्य सुरक्षित रहेगा।"),
      "W2-3: Token resolution fills confirmed EN/HI facts and removes ONLY sentences containing unresolved tokens",
      JSON.stringify({ en: resolvedDoc.blocks[0].text, hi: resolvedDoc.blocksHi[0].text })
    );

    // Unconfirmed email MUST hide email publicly even if stored
    const unconfirmedDoc = lc.sanitizeAndResolvePublicCmsPage(tokenDoc, {
      ...goodSave.body.ownerFacts,
      contactEmailConfirmed: false,
    });
    check(
      unconfirmedDoc.blocks[1].contactEmail === "" &&
        !unconfirmedDoc.blocks[1].contactNote.includes("desk@verified-portal.in"),
      "W2-4: Unconfirmed legal contact email stays hidden in public output"
    );

    // ─── W3: Expanded Bilingual Legal Templates & EN/HI Parity ──────────────────
    const DEVANAGARI_RE = /[\u0900-\u097F]/;
    for (const slug of ["privacy", "terms", "dmca", "disclaimer"]) {
      const tpl = schema.buildDefaultCmsSeedTemplate(slug, "");
      const enBlocks = tpl.blocks || [];
      const hiBlocks = tpl.blocksHi || [];
      const enToc = lc.buildCmsTocItems(enBlocks);
      const hiToc = lc.buildCmsTocItems(hiBlocks);

      const enClean = !lc.containsInternalEditorialPhrase(tpl.subtitle) &&
        !lc.containsInternalEditorialPhrase(tpl.description) &&
        !lc.containsInternalEditorialPhrase(JSON.stringify(enBlocks));
      const hiClean = !lc.containsInternalEditorialPhrase(tpl.subtitleHi || "") &&
        !lc.containsInternalEditorialPhrase(tpl.descriptionHi || "") &&
        !lc.containsInternalEditorialPhrase(JSON.stringify(hiBlocks));

      const hiHasDevanagariAll = hiBlocks.every((b) => {
        const text = [b.heading, b.text, ...(b.items || []), ...(b.steps || []).map((s) => `${s.title} ${s.description}`)].filter(Boolean).join(" ");
        return text.trim().length > 0 && (DEVANAGARI_RE.test(text) || b.type === "contact_info");
      });

      const hiNotCopyOfEn = hiBlocks.every((b, idx) => {
        const enB = enBlocks[idx];
        if (!enB || b.type === "contact_info") return true;
        if (b.heading && enB.heading && b.heading.trim() === enB.heading.trim()) return false;
        if (b.text && enB.text && b.text.trim() === enB.text.trim()) return false;
        return true;
      });

      check(
        tpl.status === "draft" &&
          tpl.reviewStatus === "owner_review_required" &&
          tpl.effectiveDate === null &&
          enClean &&
          hiClean &&
          enBlocks.length === hiBlocks.length &&
          enToc.length === hiToc.length &&
          enToc.length >= 10 &&
          hiHasDevanagariAll &&
          hiNotCopyOfEn,
        `W3 (${slug}): draft-locked, clean EN/HI copy, exact block/TOC parity (${enBlocks.length}/${hiBlocks.length} blocks, ${enToc.length}/${hiToc.length} TOC), Devanagari verified, zero EN copies`,
        JSON.stringify({
          status: tpl.status,
          reviewStatus: tpl.reviewStatus,
          effectiveDate: tpl.effectiveDate,
          enClean,
          hiClean,
          enLen: enBlocks.length,
          hiLen: hiBlocks.length,
          enTocLen: enToc.length,
          hiTocLen: hiToc.length,
          hiHasDevanagariAll,
          hiNotCopyOfEn,
        })
      );

      // ─── W4: Unique Stable Slug IDs & TOC Parity (EN & HI) ───────────────────
      for (const [lang, blocks] of [["en", enBlocks], ["hi", hiBlocks]]) {
        const { anchorIds, tocItems } = lc.buildCmsBlockAnchorsAndToc(blocks);
        const headingBlockCount = blocks.filter((b) => lc.getBlockHeadingText(b).length > 0).length;
        const uniqueAnchorSet = new Set(anchorIds);
        const allValid = anchorIds.every((id) => typeof id === "string" && id.trim().length > 0);
        const allTocExist = tocItems.every((item) => uniqueAnchorSet.has(item.id));
        check(
          headingBlockCount === tocItems.length &&
            tocItems.length > 0 &&
            uniqueAnchorSet.size === anchorIds.length &&
            allValid &&
            allTocExist,
          `W4 (${slug}/${lang}): heading count === TOC count (${tocItems.length}), zero duplicate/empty slug IDs, all TOC anchors match rendered IDs`
        );
      }
    }

    // ─── W7: Shared Read-Only Live Content Health Inspector ─────────────────────
    for (const slug of ["privacy", "terms", "dmca", "disclaimer"]) {
      const report = lc.computeLegalPageLiveHealth(slug, oldFixtures[slug], oldFixtures[slug], null);
      check(
        report.liveHasInternalNotice === true &&
          report.matchedInternalPhrasesLive.length >= 2 &&
          report.hasPlaceholderOrLegacyContact === true &&
          report.publicOutputCleanAfterSanitizer === true &&
          report.residualPhrasesAfterSanitizer.length === 0 &&
          report.headingCountEn === report.tocCountEn &&
          report.headingCountHi === report.tocCountHi,
        `W7 (${slug}): Live Content Health flags v${report.liveVersion} draft notices & placeholder contact while confirming sanitizer produces clean public output`,
        JSON.stringify(report)
      );
    }

    // Verify Admin Overview returns liveHealth on legal pages
    const adminOverview = await core.handleAdminGetCmsPages(db);
    const privOverview = (adminOverview.body?.pages || []).find((p) => p.slug === "privacy");
    check(
      Boolean(privOverview?.liveHealth) &&
        privOverview.liveHealth.liveHasInternalNotice === true &&
        privOverview.publishedHasDraftNotice === true &&
        privOverview.liveHealth.publicOutputCleanAfterSanitizer === true,
      "W7-API: handleAdminGetCmsPages attaches shared liveHealth report to legal pages"
    );
  } finally {
    for (const f of tmpFiles) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }

  console.log(`\nW-Pack Legal Verification Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Fatal error in test-wpack-legal.cjs:", err);
  process.exit(1);
});
