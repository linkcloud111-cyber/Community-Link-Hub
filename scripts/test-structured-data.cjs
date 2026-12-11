#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { buildSync } = require("esbuild");

const ROOT = path.resolve(__dirname, "..");

function bundleModule(entryRelative, prefix) {
  const out = path.join(ROOT, `.tmp-${prefix}-${process.pid}.cjs`);
  buildSync({
    entryPoints: [path.join(ROOT, entryRelative)],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: out,
    logLevel: "silent",
    define: {
      "import.meta.env": "{}",
    },
  });
  return out;
}

function extractJsonLdScripts(html) {
  const scripts = [];
  const re = /<script\b([^>]*)type=["']application\/ld\+json["']([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(html)) !== null) {
    const attrs = `${match[1]} ${match[2]}`;
    const idMatch = attrs.match(/\bid=["']([^"']+)["']/i);
    const raw = match[3];
    assert(!raw.includes("</script>"), "JSON-LD raw script must escape closing script tags");
    assert(!/[\r\n]/.test(raw), "JSON-LD raw script must not contain raw newlines");
    const parsed = JSON.parse(raw);
    scripts.push({ id: idMatch ? idMatch[1] : "", parsed, raw });
  }
  return scripts;
}

function flattenNodes(parsed) {
  assert(parsed && typeof parsed === "object", "JSON-LD must be an object");
  assert.strictEqual(parsed["@context"], "https://schema.org", "@context must be https://schema.org");
  if (Array.isArray(parsed["@graph"])) {
    assert(parsed["@graph"].length > 0, "@graph must not be empty");
    return parsed["@graph"];
  }
  return [parsed];
}

function assertValidBreadcrumb(node) {
  assert.strictEqual(node["@type"], "BreadcrumbList");
  assert(Array.isArray(node.itemListElement) && node.itemListElement.length >= 1, "BreadcrumbList requires items");
  node.itemListElement.forEach((item, idx) => {
    assert.strictEqual(item["@type"], "ListItem");
    assert.strictEqual(item.position, idx + 1, "Breadcrumb positions must be sequential");
    assert(typeof item.name === "string" && item.name.trim().length > 0, "Breadcrumb name non-empty");
    if (item.item) {
      assert(item.item.startsWith("https://community-link-hub.pages.dev/"), `Canonical item URL: ${item.item}`);
      assert(!item.item.includes("linkcloud.in"), "Breadcrumb must never leak linkcloud.in");
    }
  });
}

function assertValidFaqPage(node) {
  assert.strictEqual(node["@type"], "FAQPage");
  assert(Array.isArray(node.mainEntity) && node.mainEntity.length > 0, "FAQPage must never have empty mainEntity");
  for (const q of node.mainEntity) {
    assert.strictEqual(q["@type"], "Question");
    assert(typeof q.name === "string" && q.name.trim().length > 0, "FAQ question must be non-empty");
    assert(q.acceptedAnswer && q.acceptedAnswer["@type"] === "Answer", "FAQ Answer type required");
    assert(
      typeof q.acceptedAnswer.text === "string" && q.acceptedAnswer.text.trim().length > 0,
      "FAQ Answer text must be non-empty"
    );
  }
}

function assertValidCollectionPage(node) {
  assert.strictEqual(node["@type"], "CollectionPage");
  assert(typeof node.name === "string" && node.name.trim().length > 0, "CollectionPage name required");
  assert(node.url.startsWith("https://community-link-hub.pages.dev/"), "CollectionPage url must be canonical");
  assert(node.mainEntity && node.mainEntity["@type"] === "ItemList", "CollectionPage should include ItemList when populated");
  assert(
    Array.isArray(node.mainEntity.itemListElement) &&
      node.mainEntity.itemListElement.length > 0 &&
      node.mainEntity.numberOfItems === node.mainEntity.itemListElement.length,
    "ItemList numberOfItems must match non-empty itemListElement"
  );
  node.mainEntity.itemListElement.forEach((item, idx) => {
    assert.strictEqual(item["@type"], "ListItem");
    assert.strictEqual(item.position, idx + 1);
    assert(item.url.startsWith("https://community-link-hub.pages.dev/groups/"));
  });
}

async function main() {
  let passed = 0;
  function check(cond, label) {
    assert(cond, label);
    passed++;
    console.log(`[PASS] ${label}`);
  }

  const tmpEdge = bundleModule("artifacts/linkcloud/src/lib/edge-seo.ts", "s6-edge");
  const tmpHead = bundleModule("artifacts/linkcloud/src/lib/seo-head-core.ts", "s6-head");

  try {
    const edgeSeo = require(tmpEdge);
    const headCore = require(tmpHead);

    const baseHtml = fs.readFileSync(path.join(ROOT, "artifacts/linkcloud/index.html"), "utf8");
    const categories = [
      { id: "tech", slug: "tech", name: "Tech & Coding", enabled: true },
      { id: "thin", slug: "thin", name: "Thin Category", enabled: true },
    ];
    const platforms = [{ id: "whatsapp", slug: "whatsapp", name: "WhatsApp", enabled: true }];
    const states = [{ id: "mh", slug: "maharashtra", name: "Maharashtra", enabled: true }];
    const districts = [
      { id: "mum", slug: "mumbai-city", name: "Mumbai City", stateName: "Maharashtra", enabled: true },
    ];
    const groups = [1, 2, 3].map((n) => ({
      id: `grp_${n}`,
      name: `Tech Builders ${n}\n</script><script>alert(1)</script>`,
      platform: "WhatsApp",
      categoryId: "tech",
      categoryName: "Tech & Coding",
      state: "Maharashtra",
      district: "Mumbai City",
      description: `Line one description\n\nLine two for group ${n}.`,
      logoUrl: "/og-default.png",
      status: "approved",
      hidden: false,
      linkStatus: "active",
      createdAt: "2026-10-01T10:00:00.000Z",
      updatedAt: "2026-11-15T12:00:00.000Z",
    }));
    const faqs = [
      { question: "How to browse LinkCloud?", answer: "Visit /groups to filter active public links.", enabled: true, status: "published" },
      { question: "Draft hidden FAQ?", answer: "Should never appear publicly.", enabled: true, status: "draft" },
    ];
    const poisonedSettings = {
      siteName: "LinkCloud",
      canonicalUrl: "https://linkcloud.in",
      searchEnabled: true,
      faqSectionEnabled: true,
      structuredDataJson: JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "WebSite", name: "LinkCloud Override", url: "https://linkcloud.in" },
          { notAType: "invalid-typeless-node" },
        ],
      }),
    };

    const render = (reqPath, extras = {}) => {
      const built = edgeSeo.buildEdgeSeoForRequest({
        requestUrl: `https://community-link-hub.pages.dev${reqPath}`,
        envOrigin: "https://community-link-hub.pages.dev",
        rawSettings: poisonedSettings,
        categories,
        platforms,
        states,
        districts,
        recentGroups: groups,
        ...extras,
      });
      return {
        built,
        html: edgeSeo.injectEdgeSeoIntoHtml(baseHtml, {
          head: built.head,
          fallbackHtml: built.fallbackHtml,
        }),
      };
    };

    // 1. Global JSON-LD hardening
    const homePublished = render("/", { faqs });
    const homeScripts = extractJsonLdScripts(homePublished.html);
    const homeGlobal = homeScripts.find((s) => s.id === "linkcloud-global-jsonld");
    const globalNodes = flattenNodes(homeGlobal.parsed);
    const orgNode = globalNodes.find((n) => n["@type"] === "Organization");
    const siteNode = globalNodes.find((n) => n["@type"] === "WebSite");
    const typeless = globalNodes.find((n) => !n["@type"]);
    check(
      Boolean(orgNode && orgNode.url === "https://community-link-hub.pages.dev/") &&
        Boolean(siteNode && siteNode.url === "https://community-link-hub.pages.dev/") &&
        siteNode.potentialAction?.["@type"] === "SearchAction" &&
        siteNode.potentialAction?.target === "https://community-link-hub.pages.dev/groups?q={search_term_string}" &&
        !typeless &&
        !homeGlobal.raw.includes("linkcloud.in"),
      "1. Global JSON-LD enforces Organization + WebSite SearchAction, rejects linkcloud.in overrides & typeless nodes"
    );

    // 2. Home JSON-LD (with published FAQs vs empty FAQs)
    const homePageScript = homeScripts.find((s) => s.id === "page-jsonld");
    const homePageNodes = flattenNodes(homePageScript.parsed);
    assertValidBreadcrumb(homePageNodes.find((n) => n["@type"] === "BreadcrumbList"));
    assertValidFaqPage(homePageNodes.find((n) => n["@type"] === "FAQPage"));
    const homeFaqNode = homePageNodes.find((n) => n["@type"] === "FAQPage");
    const homeNoFaq = render("/", { faqs: [{ question: "Draft", answer: "Only draft", enabled: true, status: "draft" }] });
    const homeNoFaqScripts = extractJsonLdScripts(homeNoFaq.html).find((s) => s.id === "page-jsonld");
    const homeNoFaqNodes = flattenNodes(homeNoFaqScripts.parsed);
    check(
      homeFaqNode.mainEntity.length === 1 &&
        !homePageScript.raw.includes("Draft hidden FAQ") &&
        !homeNoFaqNodes.some((n) => n["@type"] === "FAQPage") &&
        homeNoFaqNodes.some((n) => n["@type"] === "BreadcrumbList"),
      "2. Homepage emits BreadcrumbList + conditional FAQPage (published FAQs only, never empty)"
    );

    // 3. Collection routes (/groups + category/platform/state/district)
    for (const p of ["/groups", "/category/tech", "/platform/whatsapp", "/state/maharashtra", "/district/mumbai-city"]) {
      const res = render(p);
      const scripts = extractJsonLdScripts(res.html);
      const pageScript = scripts.find((s) => s.id === "page-jsonld");
      const nodes = flattenNodes(pageScript.parsed);
      assertValidCollectionPage(nodes.find((n) => n["@type"] === "CollectionPage"));
      assertValidBreadcrumb(nodes.find((n) => n["@type"] === "BreadcrumbList"));
    }
    check(
      true,
      "3. All indexable collection hubs (/groups, /category/:slug, /platform/:slug, /state/:slug, /district/:slug) emit valid CollectionPage + ItemList + BreadcrumbList"
    );

    // 4. Thin/noindex/404 routes omit page-jsonld
    for (const p of ["/category/thin", "/groups?sort=popular", "/nonexistent-404"]) {
      const res = render(p);
      const scripts = extractJsonLdScripts(res.html);
      assert(!scripts.some((s) => s.id === "page-jsonld"), `Unindexable route ${p} must omit page-jsonld`);
    }
    check(true, "4. Thin, parameterized, and 404 routes cleanly omit page-jsonld");

    // 5. Group Detail JSON-LD
    const grpRes = render("/groups/grp_1", { group: groups[0] });
    const grpScripts = extractJsonLdScripts(grpRes.html);
    const grpPage = grpScripts.find((s) => s.id === "page-jsonld");
    const grpNodes = flattenNodes(grpPage.parsed);
    const webPage = grpNodes.find((n) => n["@type"] === "WebPage");
    const grpBc = grpNodes.find((n) => n["@type"] === "BreadcrumbList");
    assertValidBreadcrumb(grpBc);
    check(
      Boolean(webPage) &&
        !grpRes.html.includes("SocialMediaPosting") &&
        webPage.url === "https://community-link-hub.pages.dev/groups/grp_1" &&
        webPage.datePublished === "2026-10-01T10:00:00.000Z" &&
        webPage.dateModified === "2026-11-15T12:00:00.000Z" &&
        webPage.about?.name === "Tech & Coding" &&
        webPage.primaryImageOfPage?.url === "https://community-link-hub.pages.dev/og-default.png" &&
        !webPage.description.includes("\n") &&
        grpBc.itemListElement.length === 4 &&
        grpBc.itemListElement[2].item === "https://community-link-hub.pages.dev/category/tech",
      "5. Group Detail emits sanitized WebPage + 4-step BreadcrumbList (with category hub, dates, image, about, no SocialMediaPosting)"
    );

    // 6. CMS Pages (/faq, /help, /about) + Utility (/contact, /complaint)
    const faqRes = render("/faq", {
      cmsPage: { slug: "faq", title: "Frequently Asked Questions", status: "published", enabled: true, publicVisible: true },
      faqs,
    });
    const faqNodes = flattenNodes(extractJsonLdScripts(faqRes.html).find((s) => s.id === "page-jsonld").parsed);
    assertValidBreadcrumb(faqNodes.find((n) => n["@type"] === "BreadcrumbList"));
    assertValidFaqPage(faqNodes.find((n) => n["@type"] === "FAQPage"));

    for (const [routePath, extra] of [
      ["/help", { cmsPage: { slug: "help", title: "Help Center", status: "published", enabled: true, publicVisible: true } }],
      ["/about", { cmsPage: { slug: "about", title: "About LinkCloud", status: "published", enabled: true, publicVisible: true } }],
      ["/contact", {}],
      ["/complaint", {}],
    ]) {
      const res = render(routePath, extra);
      const nodes = flattenNodes(extractJsonLdScripts(res.html).find((s) => s.id === "page-jsonld").parsed);
      assertValidBreadcrumb(nodes.find((n) => n["@type"] === "BreadcrumbList"));
    }
    check(true, "6. /faq emits BreadcrumbList + FAQPage; /help, /about, /contact, /complaint emit valid BreadcrumbList");

    // 7. Source parity check: verify client pages call shared builders
    const parityFiles = [
      ["artifacts/linkcloud/src/pages/home.tsx", "buildHomePageJsonLd"],
      ["artifacts/linkcloud/src/pages/groups.tsx", "buildCollectionPageJsonLd"],
      ["artifacts/linkcloud/src/pages/directory-landing.tsx", "buildCollectionPageJsonLd"],
      ["artifacts/linkcloud/src/pages/group-detail.tsx", "buildGroupDetailJsonLd"],
      ["artifacts/linkcloud/src/pages/help.tsx", "buildBreadcrumbJsonLd"],
    ];
    for (const [rel, fnName] of parityFiles) {
      const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
      assert(src.includes(fnName), `${rel} must call unified builder ${fnName}`);
    }
    // Deep equality check between builder output and Edge SSR pageJsonLd
    const expectedHome = headCore.buildHomePageJsonLd("https://community-link-hub.pages.dev", [faqs[0]]);
    assert.deepStrictEqual(homePublished.built.head.pageJsonLd, expectedHome);
    check(true, "7. React client pages & Edge SSR share identical JSON-LD builders with deep output parity");
  } finally {
    for (const f of [tmpEdge, tmpHead]) {
      try { fs.unlinkSync(f); } catch {}
    }
  }

  console.log(`\nS6 Structured Data Verification Summary: ${passed} passed, 0 failed`);
}

main().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
