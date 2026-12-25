import { CMS_PAGE_LABELS, CMS_PAGE_SLUGS } from "./cms-schema";
import { normalizeSiteSettings, DEFAULT_FILTER_SETTINGS } from "./default-site-settings";
import { resolveHeroCopy } from "./format";
import {
  buildCmsBlockAnchorsAndToc,
  sanitizeAndResolvePublicCmsPage,
  type LegalOwnerFacts,
} from "./legal-content";
import {
  PUBLIC_BOOTSTRAP_ELEMENT_ID,
  PUBLIC_BOOTSTRAP_SLOT_MARKER,
  type PublicBootstrapSnapshot,
} from "./public-bootstrap";
import {
  DEFAULT_PLATFORMS,
  DEFAULT_LOCATION_STATES,
  DEFAULT_LOCATION_DISTRICTS,
} from "./default-taxonomies";
import {
  buildLocationDisabledSets,
  groupMatchesCategory,
  groupMatchesDistrict,
  groupMatchesPlatform,
  groupMatchesState,
  isApprovedPublicActiveGroup,
  isTaxonomyLandingIndexable,
  rankActiveCategoriesByGroupCount,
  resolveDynamicSeoOrigin,
  slugifySeoSegment,
} from "./seo-builder";
import {
  buildBreadcrumbJsonLd,
  buildCollectionPageJsonLd,
  buildFaqPageJsonLd,
  buildGroupDetailJsonLd,
  buildHomePageJsonLd,
  cleanStructuredText,
  isPrivateRoute,
  normalizeMetaDescription,
  resolveDocumentHeadMetadata,
  type ResolvedDocumentHead,
  type SEOProps,
} from "./seo-head-core";
import { formatPublicGroupLocation } from "./location-utils";
import { buildDocumentSecurityHeaders } from "./security-headers";
import type { CmsPageSlug, SiteSettings } from "./types";

export type TaxonomyLandingKind = "category" | "platform" | "state" | "district";

export type EdgeRouteKind =
  | "home"
  | "directory"
  | "category_landing"
  | "platform_landing"
  | "state_landing"
  | "district_landing"
  | "group_detail"
  | "cms_page"
  | "contact"
  | "complaint"
  | "private"
  | "not_found";

export interface EdgeRouteClassification {
  kind: EdgeRouteKind;
  cleanPath: string;
  id?: string;
  slug?: CmsPageSlug;
  taxonomyKind?: TaxonomyLandingKind;
  taxonomySlug?: string;
}

const STATIC_ASSET_EXT_RE =
  /\.(?:js|mjs|cjs|css|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|otf|json|xml|txt|html?|pdf|webm|mp4)$/i;

const NON_HTML_STATIC_EXT_RE =
  /\.(?:js|mjs|cjs|css|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|eot|otf|json|xml|txt|pdf|webm|mp4)$/i;

export const GOOGLE_VERIFICATION_FILE_RE = /^\/google[0-9a-f]{16}(?:\.html)?$/i;

const PRIVATE_EXACT_PATHS = new Set<string>([
  "/webmaster",
  "/webmaster/login",
  "/webmaster/dashboard",
  "/webmaster/groups",
  "/webmaster/submissions",
  "/webmaster/users",
  "/webmaster/categories",
  "/webmaster/taxonomy",
  "/webmaster/locations",
  "/webmaster/reports",
  "/webmaster/links",
  "/webmaster/contacts",
  "/webmaster/complaints",
  "/webmaster/grievances",
  "/webmaster/notifications",
  "/webmaster/settings",
  "/webmaster/announcements",
  "/webmaster/security",
  "/webmaster/change-password",
  "/webmaster/my-groups",
  "/admin",
  "/admin/dashboard",
  "/admin/groups",
  "/admin/users",
  "/admin/categories",
  "/admin/locations",
  "/admin/reports",
  "/admin/contacts",
  "/admin/notifications",
  "/admin/settings",
  "/admin/security",
  "/dashboard",
  "/dashboard/groups",
  "/dashboard/saved",
  "/dashboard/profile",
  "/dashboard/settings",
  "/dashboard/security",
  "/dashboard/notifications",
  "/dashboard/messages",
  "/dashboard/activity",
  "/dashboard/help",
  "/dashboard/complaint",
  "/dashboard/submit",
  "/submit",
  "/login",
  "/register",
  "/verify-email",
  "/acctmgmt",
  "/verify-handler",
  "/email-action",
  "/reset-password",
  "/my-groups",
  "/profile",
  "/settings",
  "/submitted-groups",
  "/my-submitted-groups",
  "/my-profile",
  "/profile-settings",
  "/change-password",
  "/account-security",
  "/favorites",
  "/notifications",
]);

const SENSITIVE_REFERRER_PATHS = new Set<string>([
  "/acctmgmt",
  "/verify-handler",
  "/email-action",
]);

export function normalizeEdgePathname(rawPathname: string): string {
  const pathOnly = (rawPathname || "/").split("?")[0].split("#")[0] || "/";
  if (pathOnly.length > 1) {
    return pathOnly.replace(/\/+$/, "") || "/";
  }
  return "/";
}

export function isSensitiveReferrerPath(pathname: string): boolean {
  const clean = normalizeEdgePathname(pathname);
  return SENSITIVE_REFERRER_PATHS.has(clean);
}

export function isNonHtmlStaticFilePath(pathname: string): boolean {
  const clean = normalizeEdgePathname(pathname);
  if (
    clean.startsWith("/api/") ||
    clean === "/api" ||
    clean.startsWith("/assets/") ||
    clean === "/sitemap.xml" ||
    clean === "/robots.txt" ||
    clean === "/favicon.svg" ||
    clean === "/og-default.png" ||
    clean === "/health" ||
    clean === "/health.json" ||
    clean === "/_health" ||
    clean === "/__health" ||
    GOOGLE_VERIFICATION_FILE_RE.test(clean)
  ) {
    return false;
  }
  return NON_HTML_STATIC_EXT_RE.test(clean);
}

export function shouldBypassEdgeMiddleware(pathname: string): boolean {
  const clean = normalizeEdgePathname(pathname);
  if (
    clean.startsWith("/api/") ||
    clean === "/api" ||
    clean.startsWith("/assets/") ||
    clean === "/sitemap.xml" ||
    clean === "/robots.txt" ||
    clean === "/llms.txt" ||
    clean === "/favicon.svg" ||
    clean === "/og-default.png" ||
    clean === "/health" ||
    clean === "/health.json" ||
    clean === "/_health" ||
    clean === "/__health"
  ) {
    return true;
  }
  if (GOOGLE_VERIFICATION_FILE_RE.test(clean)) {
    return true;
  }
  return STATIC_ASSET_EXT_RE.test(clean);
}

export function classifyEdgeRoute(pathname: string): EdgeRouteClassification {
  const cleanPath = normalizeEdgePathname(pathname);

  if (cleanPath === "/") {
    return { kind: "home", cleanPath };
  }
  if (cleanPath === "/groups") {
    return { kind: "directory", cleanPath };
  }

  const taxonomyPrefixes: Array<{ prefix: string; kind: EdgeRouteKind; taxonomyKind: TaxonomyLandingKind }> = [
    { prefix: "/category/", kind: "category_landing", taxonomyKind: "category" },
    { prefix: "/platform/", kind: "platform_landing", taxonomyKind: "platform" },
    { prefix: "/state/", kind: "state_landing", taxonomyKind: "state" },
    { prefix: "/district/", kind: "district_landing", taxonomyKind: "district" },
  ];
  for (const item of taxonomyPrefixes) {
    if (cleanPath.startsWith(item.prefix)) {
      const rest = cleanPath.slice(item.prefix.length);
      if (rest && !rest.includes("/")) {
        try {
          return {
            kind: item.kind,
            cleanPath,
            taxonomyKind: item.taxonomyKind,
            taxonomySlug: decodeURIComponent(rest),
          };
        } catch {
          return {
            kind: item.kind,
            cleanPath,
            taxonomyKind: item.taxonomyKind,
            taxonomySlug: rest,
          };
        }
      }
      return { kind: "not_found", cleanPath };
    }
  }

  if (cleanPath.startsWith("/groups/")) {
    const rest = cleanPath.slice("/groups/".length);
    if (rest && !rest.includes("/")) {
      try {
        return { kind: "group_detail", cleanPath, id: decodeURIComponent(rest) };
      } catch {
        return { kind: "group_detail", cleanPath, id: rest };
      }
    }
    return { kind: "not_found", cleanPath };
  }

  if (cleanPath === "/contact") {
    return { kind: "contact", cleanPath };
  }
  if (cleanPath === "/complaint") {
    return { kind: "complaint", cleanPath };
  }

  const slugCandidate = cleanPath.slice(1) as CmsPageSlug;
  if ((CMS_PAGE_SLUGS as readonly string[]).includes(slugCandidate)) {
    return { kind: "cms_page", cleanPath, slug: slugCandidate };
  }

  if (
    PRIVATE_EXACT_PATHS.has(cleanPath) ||
    cleanPath.startsWith("/dashboard/edit/") ||
    isPrivateRoute(cleanPath)
  ) {
    return { kind: "private", cleanPath };
  }

  return { kind: "not_found", cleanPath };
}

export function escapeHtmlText(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function escapeHtmlAttr(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function safeJsonLdStringify(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function stripMatchingTag(html: string, pattern: RegExp): string {
  return html.replace(pattern, "");
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function injectEdgeSeoIntoHtml(
  baseHtml: string,
  options: {
    head: ResolvedDocumentHead;
    fallbackHtml?: string;
    referrerPolicy?: string;
    bootstrap?: PublicBootstrapSnapshot | null;
  }
): string {
  const { head, fallbackHtml = "", referrerPolicy, bootstrap } = options;

  // Strip existing managed tags so we emit one clean canonical set
  let out = baseHtml;
  out = stripMatchingTag(out, /<title\b[^>]*>[\s\S]*?<\/title>\s*/gi);
  out = stripMatchingTag(out, /<link\b[^>]*rel=["']canonical["'][^>]*\/?>\s*/gi);

  const managedMetaNames = [
    "description",
    "keywords",
    "robots",
    "google-site-verification",
    "referrer",
    "twitter:card",
    "twitter:title",
    "twitter:description",
    "twitter:image",
  ];
  for (const name of managedMetaNames) {
    out = stripMatchingTag(
      out,
      new RegExp(`<meta\\b[^>]*\\bname=["']${escapeRegExp(name)}["'][^>]*\\/?>\\s*`, "gi")
    );
  }

  const managedMetaProps = [
    "og:title",
    "og:description",
    "og:url",
    "og:type",
    "og:site_name",
    "og:image",
  ];
  for (const prop of managedMetaProps) {
    out = stripMatchingTag(
      out,
      new RegExp(`<meta\\b[^>]*\\bproperty=["']${escapeRegExp(prop)}["'][^>]*\\/?>\\s*`, "gi")
    );
  }

  out = stripMatchingTag(
    out,
    new RegExp(
      `<script\\b[^>]*\\bid=["'](?:linkcloud-global-jsonld|lc-webmaster-jsonld|page-jsonld|${escapeRegExp(
        PUBLIC_BOOTSTRAP_ELEMENT_ID
      )})["'][^>]*>[\\s\\S]*?<\\/script>\\s*`,
      "gi"
    )
  );

  const headTags: string[] = [
    `<title>${escapeHtmlText(head.pageTitle)}</title>`,
    `<meta name="description" content="${escapeHtmlAttr(head.description)}" />`,
  ];
  if (head.keywords) {
    headTags.push(`<meta name="keywords" content="${escapeHtmlAttr(head.keywords)}" />`);
  }
  headTags.push(`<meta name="robots" content="${escapeHtmlAttr(head.robots)}" />`);
  if (referrerPolicy) {
    headTags.push(`<meta name="referrer" content="${escapeHtmlAttr(referrerPolicy)}" />`);
  }
  if (head.googleSiteVerification) {
    headTags.push(
      `<meta name="google-site-verification" content="${escapeHtmlAttr(head.googleSiteVerification)}" />`
    );
  }
  headTags.push(
    `<link rel="canonical" href="${escapeHtmlAttr(head.canonicalUrl)}" />`,
    `<meta property="og:title" content="${escapeHtmlAttr(head.ogTitle)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(head.ogDescription)}" />`,
    `<meta property="og:type" content="${escapeHtmlAttr(head.ogType)}" />`,
    `<meta property="og:site_name" content="${escapeHtmlAttr(head.ogSiteName)}" />`,
    `<meta property="og:url" content="${escapeHtmlAttr(head.ogUrl)}" />`
  );
  if (head.ogImage) {
    headTags.push(`<meta property="og:image" content="${escapeHtmlAttr(head.ogImage)}" />`);
  }
  headTags.push(
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(head.twitterTitle)}" />`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(head.twitterDescription)}" />`
  );
  if (head.twitterImage) {
    headTags.push(`<meta name="twitter:image" content="${escapeHtmlAttr(head.twitterImage)}" />`);
  }

  headTags.push(
    `<script id="linkcloud-global-jsonld" type="application/ld+json">${safeJsonLdStringify(
      head.globalJsonLd
    )}</script>`
  );
  if (head.pageJsonLd) {
    headTags.push(
      `<script id="page-jsonld" type="application/ld+json">${safeJsonLdStringify(
        head.pageJsonLd
      )}</script>`
    );
  }

  const headBlock = `    ${headTags.join("\n    ")}\n  `;
  const viewportRe = /(<meta\b[^>]*name=["']viewport["'][^>]*\/?>)/i;
  if (viewportRe.test(out)) {
    out = out.replace(viewportRe, (match) => `${match}\n${headBlock.trimEnd()}`);
  } else {
    out = out.replace(/<\/head>/i, () => `${headBlock}</head>`);
  }

  const bootstrapTag = bootstrap
    ? `<script id="${PUBLIC_BOOTSTRAP_ELEMENT_ID}" type="application/json">${safeJsonLdStringify(
        bootstrap
      )}</script>`
    : "";
  if (out.includes(PUBLIC_BOOTSTRAP_SLOT_MARKER)) {
    out = out.replace(PUBLIC_BOOTSTRAP_SLOT_MARKER, () => bootstrapTag);
  } else if (bootstrapTag) {
    const themeInitRe = /(<script\b[^>]*\bid=["']lc-theme-init["'][^>]*>)/i;
    if (themeInitRe.test(out)) {
      out = out.replace(themeInitRe, (match) => `${bootstrapTag}\n    ${match}`);
    } else {
      out = out.replace(/<\/head>/i, () => `    ${bootstrapTag}\n  </head>`);
    }
  }

  if (fallbackHtml) {
    out = out.replace(
      /<div\b([^>]*\bid=["']root["'][^>]*)>[\s\S]*?<\/div>/i,
      (_match, attrs) => `<div${attrs}>${fallbackHtml}</div>`
    );
  }

  return out;
}

export interface EdgeSeoContextInput {
  requestUrl: string;
  hostHeader?: string | null;
  forwardedProto?: string | null;
  envOrigin?: string | null;
  envGoogleSiteVerification?: string | null;
  rawSettings?: Record<string, any> | null;
  categories?: Array<{ id: string; [key: string]: any }>;
  platforms?: Array<{ id: string; [key: string]: any }>;
  states?: Array<{ id: string; [key: string]: any }>;
  districts?: Array<{ id: string; [key: string]: any }>;
  recentGroups?: Array<{ id: string; [key: string]: any }>;
  group?: { id: string; [key: string]: any } | null;
  cmsPage?: Record<string, any> | null;
  ownerFacts?: Partial<LegalOwnerFacts> | null;
  faqs?: Array<{ question?: string; answer?: string; enabled?: boolean; status?: string }>;
  disabledLocations?: {
    states?: Array<{ id: string; [key: string]: any }>;
    districts?: Array<{ id: string; [key: string]: any }>;
    cities?: Array<{ id: string; [key: string]: any }>;
  };
}

export interface EdgeSeoBuildResult {
  status: number;
  route: EdgeRouteClassification;
  head: ResolvedDocumentHead;
  fallbackHtml: string;
  headers: Record<string, string>;
  referrerPolicy?: string;
}

function renderNavFooterLinks(siteName: string): string {
  return [
    `<nav aria-label="Primary directory navigation" class="mt-6 pt-4 border-t border-slate-200 text-sm">`,
    `<ul class="flex flex-wrap gap-4">`,
    `<li><a href="/">Home</a></li>`,
    `<li><a href="/groups">Browse Communities</a></li>`,
    `<li><a href="/about">About ${escapeHtmlText(siteName)}</a></li>`,
    `<li><a href="/faq">FAQ</a></li>`,
    `<li><a href="/help">Help Center</a></li>`,
    `<li><a href="/contact">Contact</a></li>`,
    `</ul>`,
    `</nav>`,
  ].join("");
}

const SR_ONLY_FALLBACK_STYLE =
  "position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border:0;";

function renderFallbackShell(innerHtml: string): string {
  return `<main data-lc-ssr-fallback="1" style="${SR_ONLY_FALLBACK_STYLE}">${innerHtml}</main>`;
}

export function buildEdgeSeoForRequest(input: EdgeSeoContextInput): EdgeSeoBuildResult {
  const parsedUrl = new URL(input.requestUrl);
  const route = classifyEdgeRoute(parsedUrl.pathname);
  const settings = normalizeSiteSettings(input.rawSettings || undefined) as Partial<SiteSettings>;
  const siteName = settings.siteName?.trim() || "LinkCloud";
  const canonicalBase = resolveDynamicSeoOrigin({
    canonicalUrl: settings.canonicalUrl,
    envOrigin: input.envOrigin,
    requestUrl: input.requestUrl,
    hostHeader: input.hostHeader,
    forwardedProto: input.forwardedProto,
  });

  const { disabledStateSet, disabledDistrictSet, disabledCitySet } = buildLocationDisabledSets(
    input.disabledLocations
  );

  const filterSettings = {
    ...DEFAULT_FILTER_SETTINGS,
    ...(settings.filterSettings || {}),
  };

  const allCategories = input.categories || [];
  const activeCategories = allCategories.filter(
    (c) => c && c.enabled !== false && c.status !== "disabled" && (c.name || c.slug || c.id)
  );
  const allPlatforms =
    input.platforms && input.platforms.length > 0 ? input.platforms : DEFAULT_PLATFORMS;
  const activePlatforms = allPlatforms.filter(
    (p) => p && p.enabled !== false && p.status !== "disabled" && (p.name || p.slug || p.id)
  );
  const allStates =
    input.states && input.states.length > 0 ? input.states : DEFAULT_LOCATION_STATES;
  const allDistricts =
    input.districts && input.districts.length >= 50
      ? input.districts
      : (() => {
          const map = new Map<string, any>();
          for (const d of DEFAULT_LOCATION_DISTRICTS) {
            map.set(`${d.stateName}:${d.name}`.toLowerCase(), d);
          }
          for (const d of input.districts || []) {
            if (d?.name) {
              map.set(`${d.stateName || ""}:${d.name}`.toLowerCase(), d);
            }
          }
          return Array.from(map.values());
        })();

  const activeGroups = (input.recentGroups || []).filter((g) =>
    isApprovedPublicActiveGroup(g, disabledStateSet, disabledDistrictSet, disabledCitySet)
  );

  let status = 200;
  let pageSeo: SEOProps = {};
  let fallbackHtml = "";

  const isMaintenanceBypass = isSensitiveReferrerPath(route.cleanPath) || route.cleanPath.startsWith("/webmaster") || route.cleanPath.startsWith("/admin");

  if (settings.maintenanceMode && !isMaintenanceBypass) {
    status = route.kind === "not_found" ? 404 : 503;
    pageSeo = {
      title: "Under Maintenance",
      description:
        normalizeMetaDescription(settings.maintenanceMessage, 155) ||
        `${siteName} is temporarily unavailable during scheduled maintenance.`,
      canonicalPath: route.cleanPath,
      noIndex: true,
      noFollow: true,
    };
    fallbackHtml = renderFallbackShell(
      `<h1>Under Maintenance</h1><p>${escapeHtmlText(
        settings.maintenanceMessage?.trim() ||
          `${siteName} is currently undergoing scheduled maintenance.`
      )}</p>`
    );
  } else if (route.kind === "home") {
    const rawActiveCategories = (input.categories || []).filter(
      (c) => c && c.enabled !== false && c.status !== "disabled" && (c.name || c.slug || c.id)
    );
    const rawActivePlatforms = (input.platforms || []).filter(
      (p) => p && p.enabled !== false && p.status !== "disabled" && (p.name || p.slug || p.id)
    );
    const rawActiveStates = (input.states || []).filter(
      (s) =>
        s &&
        s.enabled !== false &&
        s.status !== "disabled" &&
        (s.name || s.slug || s.id) &&
        !disabledStateSet.has(String(s.name || "").trim().toLowerCase())
    );
    const hasCompleteLiveCounts = Boolean(
      Array.isArray(input.categories) &&
        input.categories.length > 0 &&
        Array.isArray(input.platforms) &&
        input.platforms.length > 0 &&
        Array.isArray(input.states) &&
        input.states.length > 0
    );
    const heroCopy = resolveHeroCopy({
      heroTitle: settings.heroTitle,
      heroSubtitle: settings.heroSubtitle,
      siteTagline: settings.siteTagline,
      stats: hasCompleteLiveCounts
        ? {
            states: rawActiveStates.length,
            categories: rawActiveCategories.length,
            platforms: rawActivePlatforms.length,
          }
        : null,
    });
    const publishedHomeFaqs =
      settings.faqSectionEnabled === false
        ? []
        : (input.faqs || []).filter((f) => f.enabled !== false && f.status !== "draft");
    pageSeo = {
      canonicalPath: "/",
      jsonLd: buildHomePageJsonLd(canonicalBase, publishedHomeFaqs),
    };

    const rankedHomeCategories = rankActiveCategoriesByGroupCount(
      rawActiveCategories,
      activeGroups,
      { disabledStateSet, disabledDistrictSet, disabledCitySet, limit: 12 }
    );
    const catLinks = rankedHomeCategories.map(({ category: cat }) => {
      const catSlug = slugifySeoSegment(cat.slug || cat.name || cat.id || "");
      const label = String(cat.name || catSlug);
      return `<li><a href="/category/${encodeURIComponent(catSlug)}">${escapeHtmlText(label)}</a></li>`;
    });

    const platformLinks = rawActivePlatforms.slice(0, 10).map((plat) => {
      const platSlug = slugifySeoSegment(plat.slug || plat.name || plat.id || "");
      const label = String(plat.name || platSlug);
      return `<li><a href="/platform/${encodeURIComponent(platSlug)}">${escapeHtmlText(label)}</a></li>`;
    });

    const groupLinks = activeGroups.slice(0, 12).map((g) => {
      const meta = [g.platform, g.categoryName].filter(Boolean).join(" · ");
      return `<li><a href="/groups/${encodeURIComponent(g.id)}">${escapeHtmlText(
        g.name || g.id
      )}</a>${meta ? ` <span>(${escapeHtmlText(meta)})</span>` : ""}</li>`;
    });

    fallbackHtml = renderFallbackShell(
      [
        `<h1>${escapeHtmlText(heroCopy.headline)}</h1>`,
        `<p>${escapeHtmlText(heroCopy.subtitle)}</p>`,
        `<p><a href="/groups">Explore All Communities</a></p>`,
        platformLinks.length > 0
          ? `<section><h2>Supported Platforms</h2><ul>${platformLinks.join("")}</ul></section>`
          : "",
        catLinks.length > 0
          ? `<section><h2>Categories with Active Groups</h2><ul>${catLinks.join("")}</ul></section>`
          : "",
        groupLinks.length > 0
          ? `<section><h2>Featured &amp; Recent Communities</h2><ul>${groupLinks.join("")}</ul></section>`
          : "",
        renderNavFooterLinks(siteName),
      ]
        .filter(Boolean)
        .join("")
    );
  } else if (route.kind === "directory") {
    const q = (parsedUrl.searchParams.get("q") || "").trim();
    const catParam = (parsedUrl.searchParams.get("category") || "").trim();
    const platformParam = (parsedUrl.searchParams.get("platform") || "").trim();
    const contentTypeParam = (parsedUrl.searchParams.get("contentType") || "").trim();
    const languageParam = (parsedUrl.searchParams.get("language") || "").trim();
    const stateParam = (parsedUrl.searchParams.get("state") || "").trim();
    const districtParam = (parsedUrl.searchParams.get("district") || "").trim();
    const cityParam = (parsedUrl.searchParams.get("city") || "").trim();
    const linkStatusParam = (parsedUrl.searchParams.get("linkStatus") || "").trim();
    const featuredParam = parsedUrl.searchParams.get("featured") === "true";
    const tabParam = (parsedUrl.searchParams.get("tab") || "all").trim();

    const matchedCategory = catParam
      ? activeCategories.find(
          (c) =>
            String(c.id || "").toLowerCase() === catParam.toLowerCase() ||
            String(c.slug || "").toLowerCase() === catParam.toLowerCase() ||
            String(c.name || "").toLowerCase() === catParam.toLowerCase()
        )
      : undefined;

    const matchedPlatform = platformParam
      ? activePlatforms.find(
          (p) =>
            String(p.id || "").toLowerCase() === platformParam.toLowerCase() ||
            String(p.slug || "").toLowerCase() === platformParam.toLowerCase() ||
            String(p.name || "").toLowerCase() === platformParam.toLowerCase()
        )
      : undefined;

    const isPureCategoryPage = Boolean(
      catParam &&
        !q &&
        !platformParam &&
        !contentTypeParam &&
        !languageParam &&
        !stateParam &&
        !districtParam &&
        !cityParam &&
        !linkStatusParam &&
        !featuredParam &&
        tabParam === "all"
    );

    const isPurePlatformPage = Boolean(
      platformParam &&
        !catParam &&
        !q &&
        !contentTypeParam &&
        !languageParam &&
        !stateParam &&
        !districtParam &&
        !cityParam &&
        !linkStatusParam &&
        !featuredParam &&
        tabParam === "all"
    );

    const hasAnyFilterParam = Boolean(
      q ||
        catParam ||
        platformParam ||
        contentTypeParam ||
        languageParam ||
        stateParam ||
        districtParam ||
        cityParam ||
        linkStatusParam ||
        featuredParam ||
        tabParam !== "all" ||
        parsedUrl.searchParams.has("sort")
    );

    const categoryDisplayName = matchedCategory?.name || catParam;
    const categorySlug = slugifySeoSegment(
      matchedCategory?.slug || matchedCategory?.name || matchedCategory?.id || catParam
    );
    const platformSlug = slugifySeoSegment(
      matchedPlatform?.slug || matchedPlatform?.name || matchedPlatform?.id || platformParam
    );
    const isUnknownCategory = Boolean(isPureCategoryPage && activeCategories.length > 0 && !matchedCategory);
    const matchingGroups = isPureCategoryPage && matchedCategory
      ? activeGroups.filter((g) => groupMatchesCategory(g, matchedCategory))
      : isPurePlatformPage && matchedPlatform
      ? activeGroups.filter((g) => groupMatchesPlatform(g, matchedPlatform))
      : activeGroups;
    const directoryDisabled = settings.publicDirectoryEnabled === false;
    const shouldNoIndex = Boolean(
      directoryDisabled ||
        hasAnyFilterParam ||
        isUnknownCategory ||
        matchingGroups.length === 0
    );

    const title = q
      ? `Search "${q}" — Indian Communities`
      : isPureCategoryPage
      ? `${categoryDisplayName} Communities & Groups`
      : isPurePlatformPage
      ? `${matchedPlatform?.name || platformParam} Communities & Groups`
      : "Browse Indian Communities & Groups";
    const description = isPureCategoryPage
      ? `Discover active Indian ${categoryDisplayName} WhatsApp groups, Telegram channels, and Discord communities moderated on ${siteName}.`
      : isPurePlatformPage
      ? `Browse verified Indian ${matchedPlatform?.name || platformParam} groups and active community invite links on ${siteName}.`
      : `Explore active Indian WhatsApp groups, Telegram channels, Discord servers, and regional communities on ${siteName}.`;
    const canonicalPath =
      isPureCategoryPage && !isUnknownCategory && categorySlug && filterSettings.categoryFilterEnabled !== false
        ? `/category/${encodeURIComponent(categorySlug)}`
        : isPurePlatformPage && platformSlug && filterSettings.platformFilterEnabled !== false
        ? `/platform/${encodeURIComponent(platformSlug)}`
        : "/groups";

    const jsonLd = !shouldNoIndex
      ? buildCollectionPageJsonLd({
          canonicalBase,
          pagePath: "/groups",
          pageName: title,
          description,
          breadcrumbs: [
            { name: "Home", path: "/" },
            { name: "Communities", path: "/groups" },
          ],
          items: matchingGroups,
        })
      : undefined;

    pageSeo = {
      title,
      subtitle: isPureCategoryPage ? `${categoryDisplayName} Directory` : "Community Directory",
      description,
      canonicalPath,
      noIndex: shouldNoIndex,
      noFollow: directoryDisabled || Boolean(q) || isUnknownCategory,
      jsonLd,
    };

    const groupLinks = matchingGroups.slice(0, 20).map((g) => {
      const meta = [g.platform, g.categoryName].filter(Boolean).join(" · ");
      return `<li><a href="/groups/${encodeURIComponent(g.id)}">${escapeHtmlText(
        g.name || g.id
      )}</a>${meta ? ` <span>(${escapeHtmlText(meta)})</span>` : ""}</li>`;
    });

    fallbackHtml = renderFallbackShell(
      [
        `<h1>${escapeHtmlText(title)}</h1>`,
        `<p>${escapeHtmlText(description)}</p>`,
        groupLinks.length > 0
          ? `<ul>${groupLinks.join("")}</ul>`
          : `<p>Browse public categories or return to the homepage.</p>`,
        renderNavFooterLinks(siteName),
      ].join("")
    );
  } else if (
    (route.kind === "category_landing" ||
      route.kind === "platform_landing" ||
      route.kind === "state_landing" ||
      route.kind === "district_landing") &&
    route.taxonomyKind &&
    route.taxonomySlug
  ) {
    const tKind = route.taxonomyKind;
    const rawSlug = route.taxonomySlug;
    const targetLower = rawSlug.toLowerCase();
    const targetSeg = slugifySeoSegment(rawSlug);
    const directoryDisabled = settings.publicDirectoryEnabled === false;

    const filterEnabledForKind =
      tKind === "category"
        ? filterSettings.categoryFilterEnabled !== false
        : tKind === "platform"
        ? filterSettings.platformFilterEnabled !== false
        : tKind === "state"
        ? filterSettings.stateFilterEnabled !== false
        : filterSettings.districtFilterEnabled !== false;

    const pool =
      tKind === "category"
        ? allCategories
        : tKind === "platform"
        ? allPlatforms
        : tKind === "state"
        ? allStates
        : allDistricts;

    const matchedEntity = pool.find(
      (item) =>
        String(item.slug || "").toLowerCase() === targetLower ||
        String(item.id || "").toLowerCase() === targetLower ||
        slugifySeoSegment(String(item.name || "")) === targetSeg
    );

    const entityEnabled = Boolean(
      matchedEntity &&
        matchedEntity.enabled !== false &&
        matchedEntity.status !== "disabled" &&
        (tKind !== "state" || !disabledStateSet.has(String(matchedEntity.name || "").trim().toLowerCase())) &&
        (tKind !== "district" ||
          (!disabledStateSet.has(String(matchedEntity.stateName || "").trim().toLowerCase()) &&
            !disabledDistrictSet.has(
              `${String(matchedEntity.stateName || "").trim()}:${String(matchedEntity.name || "").trim()}`.toLowerCase()
            )))
    );

    if (directoryDisabled || !filterEnabledForKind || !matchedEntity || !entityEnabled) {
      status = 404;
      pageSeo = {
        title: "Collection Not Found",
        description: "The requested directory collection could not be found or is disabled.",
        canonicalPath: route.cleanPath,
        noIndex: true,
        noFollow: true,
      };
      fallbackHtml = renderFallbackShell(
        `<h1>Collection Not Found</h1><p>This directory collection is unavailable or disabled.</p><p><a href="/groups">Browse Active Communities</a></p>${renderNavFooterLinks(
          siteName
        )}`
      );
    } else {
      const matchingGroups = activeGroups.filter((g) => {
        if (tKind === "category") return groupMatchesCategory(g, matchedEntity);
        if (tKind === "platform") return groupMatchesPlatform(g, matchedEntity);
        if (tKind === "state") return groupMatchesState(g, matchedEntity);
        return groupMatchesDistrict(g, matchedEntity);
      });

      const resolvedSlug =
        slugifySeoSegment(String(matchedEntity.slug || matchedEntity.name || matchedEntity.id || rawSlug)) ||
        rawSlug;
      const canonicalPath = `/${tKind}/${encodeURIComponent(resolvedSlug)}`;
      const entityLabel =
        tKind === "district" && matchedEntity.stateName
          ? `${matchedEntity.name}, ${matchedEntity.stateName}`
          : String(matchedEntity.name || rawSlug);

      const indexable = isTaxonomyLandingIndexable({
        approvedActiveGroupCount: matchingGroups.length,
        filterEnabled: filterEnabledForKind,
        directoryEnabled: !directoryDisabled,
        entityEnabled,
      });

      const title =
        tKind === "category"
          ? `${entityLabel} Groups & Communities`
          : tKind === "platform"
          ? `${entityLabel} Communities & Groups`
          : `${entityLabel} Regional Communities & Groups`;
      const description = normalizeMetaDescription(
        `Explore moderated ${entityLabel} communities and public invite links across India on ${siteName}.`,
        155
      );

      const jsonLd = indexable
        ? buildCollectionPageJsonLd({
            canonicalBase,
            pagePath: canonicalPath,
            pageName: title,
            description,
            breadcrumbs: [
              { name: "Home", path: "/" },
              { name: "Communities", path: "/groups" },
              { name: entityLabel, path: canonicalPath },
            ],
            items: matchingGroups,
          })
        : undefined;

      pageSeo = {
        title,
        description,
        canonicalPath,
        noIndex: !indexable,
        noFollow: false,
        jsonLd,
      };

      const groupLinks = matchingGroups.slice(0, 20).map((g) => {
        const meta = [g.platform, g.categoryName].filter(Boolean).join(" · ");
        return `<li><a href="/groups/${encodeURIComponent(g.id)}">${escapeHtmlText(
          g.name || g.id
        )}</a>${meta ? ` <span>(${escapeHtmlText(meta)})</span>` : ""}</li>`;
      });

      const rankedRelatedCats = rankActiveCategoriesByGroupCount(
        activeCategories,
        activeGroups,
        { disabledStateSet, disabledDistrictSet, disabledCitySet, limit: 10 }
      );
      const relatedCatLinks = rankedRelatedCats.map(({ category: cat }) => {
        const cSlug = slugifySeoSegment(cat.slug || cat.name || cat.id || "");
        return `<li><a href="/category/${encodeURIComponent(cSlug)}">${escapeHtmlText(cat.name || cSlug)}</a></li>`;
      });

      fallbackHtml = renderFallbackShell(
        [
          `<h1>${escapeHtmlText(title)}</h1>`,
          `<p>${escapeHtmlText(description)}</p>`,
          groupLinks.length > 0
            ? `<ul>${groupLinks.join("")}</ul>`
            : `<p>Not enough active communities are currently listed in this collection.</p>`,
          relatedCatLinks.length > 0
            ? `<section><h2>Categories with Active Groups</h2><ul>${relatedCatLinks.join("")}</ul></section>`
            : "",
          renderNavFooterLinks(siteName),
        ]
          .filter(Boolean)
          .join("")
      );
    }
  } else if (route.kind === "group_detail") {
    const group = input.group;
    const directoryDisabled = settings.publicDirectoryEnabled === false;
    const isValidPublicGroup =
      !directoryDisabled &&
      Boolean(group) &&
      isApprovedPublicActiveGroup(group!, disabledStateSet, disabledDistrictSet, disabledCitySet);

    if (!isValidPublicGroup || !group) {
      status = 404;
      pageSeo = {
        title: "Community Not Found",
        description: "The requested community listing could not be found or is unavailable.",
        canonicalPath: route.cleanPath,
        noIndex: true,
        noFollow: true,
      };
      fallbackHtml = renderFallbackShell(
        `<h1>Community Not Found</h1><p>This community link is unavailable, unpublished, or has been removed.</p><p><a href="/groups">Browse Active Communities</a></p>${renderNavFooterLinks(
          siteName
        )}`
      );
    } else {
      const cleanDesc =
        cleanStructuredText(group.description, 300) ||
        `Join this moderated ${group.platform || "community"} group in ${
          group.categoryName || "LinkCloud"
        }.`;
      const matchedCat = activeCategories.find(
        (c) =>
          c.id === group.categoryId ||
          String(c.name || "").toLowerCase() === String(group.categoryName || "").toLowerCase()
      );
      const categorySlug = slugifySeoSegment(
        matchedCat?.slug || matchedCat?.name || group.categorySlug || group.categoryName || group.categoryId || ""
      );
      pageSeo = {
        title: `${group.name} - Join ${group.platform || "Community"}`,
        subtitle: group.categoryName || "Community Listing",
        description: normalizeMetaDescription(cleanDesc, 155),
        canonicalPath: `/groups/${encodeURIComponent(group.id)}`,
        ogImage: typeof group.logoUrl === "string" ? group.logoUrl : undefined,
        jsonLd: buildGroupDetailJsonLd({
          canonicalBase,
          siteName,
          group: {
            id: group.id,
            name: group.name,
            platform: group.platform,
            categoryName: group.categoryName,
            categorySlug,
            description: cleanDesc,
            logoUrl: group.logoUrl,
            createdAt: group.createdAt,
            updatedAt: group.updatedAt,
          },
        }),
      };

      const visibleStateLabel = formatPublicGroupLocation(
        { state: group.state },
        {
          showGroupLocation:
            settings.showGroupLocation !== false &&
            (group as any).showGroupLocation !== false,
          filterSettings,
        },
        {
          isStateEnabled: (st) => !disabledStateSet.has(st.trim().toLowerCase()),
          isDistrictEnabled: () => true,
          isCityEnabled: () => true,
        }
      );
      const metaParts = [
        group.platform,
        group.categoryName,
        group.language,
        visibleStateLabel,
      ].filter(Boolean);
      fallbackHtml = renderFallbackShell(
        [
          `<h1>${escapeHtmlText(group.name || "Community Group")}</h1>`,
          metaParts.length > 0
            ? `<p>${escapeHtmlText(metaParts.join(" · "))}</p>`
            : "",
          `<p>${escapeHtmlText(cleanDesc)}</p>`,
          group.rules
            ? `<section><h2>Community Rules</h2><p>${escapeHtmlText(group.rules)}</p></section>`
            : "",
          `<p><a href="/groups">Browse More Communities</a></p>`,
          renderNavFooterLinks(siteName),
        ]
          .filter(Boolean)
          .join("")
      );
    }
  } else if (route.kind === "cms_page" && route.slug) {
    const slug = route.slug;
    const defaultLabel = CMS_PAGE_LABELS[slug] || siteName;
    const rawPage = input.cmsPage;
    const isPublished =
      Boolean(rawPage) &&
      rawPage!.status === "published" &&
      rawPage!.enabled !== false &&
      rawPage!.publicVisible !== false;
    const page: Record<string, any> | null =
      isPublished && rawPage
        ? sanitizeAndResolvePublicCmsPage(
            { ...(rawPage as Record<string, any>), slug },
            input.ownerFacts
          )
        : null;
    const isExplicitNoIndex = !isPublished || Boolean(page?.seo?.noIndex);

    const publishedFaqs =
      slug === "faq"
        ? (input.faqs || []).filter((f) => f.enabled !== false && f.status !== "draft")
        : [];

    const nodes: Record<string, any>[] = [];
    if (!isExplicitNoIndex) {
      const bc = buildBreadcrumbJsonLd(canonicalBase, [
        { name: "Home", path: "/" },
        { name: page?.title || defaultLabel, path: route.cleanPath },
      ]);
      if (bc) {
        const { "@context": _c, ...rest } = bc;
        nodes.push(rest);
      }
      if (slug === "faq") {
        const faqNode = buildFaqPageJsonLd(publishedFaqs);
        if (faqNode) {
          const { "@context": _c, ...rest } = faqNode;
          nodes.push(rest);
        }
      }
    }

    const title = isPublished ? page?.seo?.seoTitle || page?.title || defaultLabel : defaultLabel;
    const description = isPublished
      ? page?.seo?.seoDescription ||
        page?.description ||
        `${defaultLabel} — ${siteName} Community Directory`
      : `${defaultLabel} — ${siteName} Community Directory`;

    pageSeo = {
      title,
      subtitle: isPublished ? page?.subtitle || undefined : undefined,
      description,
      keywords: isPublished ? page?.seo?.seoKeywords : undefined,
      canonicalPath: route.cleanPath,
      canonicalUrl: isPublished ? page?.seo?.canonicalUrl : undefined,
      ogTitle: isPublished ? page?.seo?.ogTitle : undefined,
      ogDescription: isPublished ? page?.seo?.ogDescription : undefined,
      ogImage: isPublished ? page?.seo?.ogImage : undefined,
      noIndex: isExplicitNoIndex,
      jsonLd: nodes.length > 0 ? { "@context": "https://schema.org", "@graph": nodes } : undefined,
    };

    const blockParagraphs: string[] = [];
    if (isPublished && Array.isArray(page?.blocks)) {
      const { anchorIds } = buildCmsBlockAnchorsAndToc(page!.blocks);
      page!.blocks.slice(0, 24).forEach((blk: any, i: number) => {
        const anchorId = anchorIds[i] || `section-${i + 1}`;
        if (blk.type === "heading") {
          const tag = blk.level === 3 ? "h3" : "h2";
          blockParagraphs.push(
            `<${tag} id="${escapeHtmlText(anchorId)}">${escapeHtmlText(blk.text || blk.heading || "")}</${tag}>`
          );
          return;
        }
        if (blk.heading) {
          blockParagraphs.push(
            `<h2 id="${escapeHtmlText(anchorId)}">${escapeHtmlText(blk.heading)}</h2>`
          );
        }
        if (blk.text) blockParagraphs.push(`<p>${escapeHtmlText(blk.text)}</p>`);
        if (Array.isArray(blk.items) && blk.items.length > 0) {
          const tag = blk.type === "numbered_list" ? "ol" : "ul";
          blockParagraphs.push(
            `<${tag}>${blk.items.map((it: string) => `<li>${escapeHtmlText(it)}</li>`).join("")}</${tag}>`
          );
        }
        if (Array.isArray(blk.steps) && blk.steps.length > 0) {
          blockParagraphs.push(
            `<ol>${blk.steps
              .map(
                (st: any) =>
                  `<li><strong>${escapeHtmlText(st?.title || "")}</strong>: ${escapeHtmlText(
                    st?.description || ""
                  )}</li>`
              )
              .join("")}</ol>`
          );
        }
      });
    }
    const faqHtml =
      slug === "faq" && publishedFaqs.length > 0
        ? `<section>${publishedFaqs
            .slice(0, 20)
            .map(
              (f) =>
                `<div><h2>${escapeHtmlText(f.question || "")}</h2><p>${escapeHtmlText(
                  f.answer || ""
                )}</p></div>`
            )
            .join("")}</section>`
        : "";

    fallbackHtml = renderFallbackShell(
      [
        `<h1>${escapeHtmlText(isPublished ? page?.title || defaultLabel : defaultLabel)}</h1>`,
        `<p>${escapeHtmlText(description)}</p>`,
        ...blockParagraphs,
        faqHtml,
        renderNavFooterLinks(siteName),
      ]
        .filter(Boolean)
        .join("")
    );
  } else if (route.kind === "contact") {
    const page = input.cmsPage;
    const hasPublishedCms =
      Boolean(page) &&
      page!.status === "published" &&
      page!.enabled !== false &&
      page!.publicVisible !== false;
    const isNoIndex = settings.contactFormEnabled === false || Boolean(hasPublishedCms && page?.seo?.noIndex);
    const resolvedTitle = hasPublishedCms
      ? page?.seo?.seoTitle || page?.title || "Contact Webmaster"
      : "Contact Webmaster";
    const resolvedHeading = hasPublishedCms && page?.title ? page.title : `Contact ${siteName}`;
    const resolvedDesc = hasPublishedCms
      ? page?.seo?.seoDescription ||
        page?.description ||
        `Contact the ${siteName} Webmaster team for directory support, community listing inquiries, or assistance.`
      : `Contact the ${siteName} Webmaster team for directory support, community listing inquiries, or assistance.`;
    pageSeo = {
      title: resolvedTitle,
      subtitle: hasPublishedCms && page?.subtitle ? page.subtitle : "Support & Inquiries",
      description: resolvedDesc,
      keywords: hasPublishedCms ? page?.seo?.seoKeywords : undefined,
      canonicalPath: "/contact",
      canonicalUrl: hasPublishedCms ? page?.seo?.canonicalUrl : undefined,
      ogTitle: hasPublishedCms ? page?.seo?.ogTitle : undefined,
      ogDescription: hasPublishedCms ? page?.seo?.ogDescription : undefined,
      ogImage: hasPublishedCms ? page?.seo?.ogImage : undefined,
      noIndex: isNoIndex,
      jsonLd: !isNoIndex
        ? buildBreadcrumbJsonLd(canonicalBase, [
            { name: "Home", path: "/" },
            { name: hasPublishedCms && page?.title ? page.title : "Contact Webmaster", path: "/contact" },
          ])
        : undefined,
    };
    fallbackHtml = renderFallbackShell(
      `<h1>${escapeHtmlText(resolvedHeading)}</h1><p>${escapeHtmlText(
        pageSeo.description || ""
      )}</p>${renderNavFooterLinks(siteName)}`
    );
  } else if (route.kind === "complaint") {
    const page = input.cmsPage;
    const hasPublishedCms =
      Boolean(page) &&
      page!.status === "published" &&
      page!.enabled !== false &&
      page!.publicVisible !== false;
    const isNoIndex = settings.complaintSystemEnabled === false || Boolean(hasPublishedCms && page?.seo?.noIndex);
    const resolvedTitle = hasPublishedCms
      ? page?.seo?.seoTitle || page?.title || "Submit a Grievance"
      : "Submit a Grievance";
    const resolvedHeading = hasPublishedCms && page?.title ? page.title : "Submit a Grievance";
    const resolvedDesc = hasPublishedCms
      ? page?.seo?.seoDescription ||
        page?.description ||
        `Submit a public grievance, broken invite alert, or policy complaint to the ${siteName} review team.`
      : `Submit a public grievance, broken invite alert, or policy complaint to the ${siteName} review team.`;
    pageSeo = {
      title: resolvedTitle,
      subtitle: hasPublishedCms && page?.subtitle ? page.subtitle : "Public Grievance Desk",
      description: resolvedDesc,
      keywords: hasPublishedCms ? page?.seo?.seoKeywords : undefined,
      canonicalPath: "/complaint",
      canonicalUrl: hasPublishedCms ? page?.seo?.canonicalUrl : undefined,
      ogTitle: hasPublishedCms ? page?.seo?.ogTitle : undefined,
      ogDescription: hasPublishedCms ? page?.seo?.ogDescription : undefined,
      ogImage: hasPublishedCms ? page?.seo?.ogImage : undefined,
      noIndex: isNoIndex,
      jsonLd: !isNoIndex
        ? buildBreadcrumbJsonLd(canonicalBase, [
            { name: "Home", path: "/" },
            { name: hasPublishedCms && page?.title ? page.title : "Submit a Grievance", path: "/complaint" },
          ])
        : undefined,
    };
    fallbackHtml = renderFallbackShell(
      `<h1>${escapeHtmlText(resolvedHeading)}</h1><p>${escapeHtmlText(
        pageSeo.description || ""
      )}</p>${renderNavFooterLinks(siteName)}`
    );
  } else if (route.kind === "private") {
    pageSeo = {
      title: `${siteName} Account`,
      description: `Private account and management portal on ${siteName}.`,
      canonicalPath: route.cleanPath,
      noIndex: true,
      noFollow: true,
    };
    fallbackHtml = "";
  } else {
    status = 404;
    pageSeo = {
      title: "404 Page Not Found",
      description: "The requested page could not be found.",
      canonicalPath: route.cleanPath,
      noIndex: true,
      noFollow: true,
    };
    fallbackHtml = renderFallbackShell(
      `<h1>Page Not Found</h1><p>The page you are looking for may have been moved, unpublished, or does not exist.</p><p><a href="/">Back to Home</a> · <a href="/groups">Explore Communities</a></p>`
    );
  }

  const head = resolveDocumentHeadMetadata({
    location: route.cleanPath,
    settings,
    page: pageSeo,
    runtimeOrigin: canonicalBase,
    envOrigin: input.envOrigin || undefined,
    envGoogleSiteVerification: input.envGoogleSiteVerification || undefined,
  });

  const sensitiveReferrer = isSensitiveReferrerPath(route.cleanPath);
  const headers: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    Vary: "Accept",
    ...buildDocumentSecurityHeaders({ sensitiveReferrer }),
  };

  if (status === 404 || route.kind === "private" || head.robots !== "index, follow") {
    if (status === 404 || route.kind === "private") {
      headers["X-Robots-Tag"] = "noindex, nofollow";
      headers["Cache-Control"] = "no-store";
    } else {
      headers["X-Robots-Tag"] = head.robots;
      headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=300";
    }
  } else {
    headers["Cache-Control"] = "public, max-age=120, stale-while-revalidate=600";
  }

  let referrerPolicy: string | undefined;
  if (sensitiveReferrer) {
    referrerPolicy = "no-referrer";
    headers["Referrer-Policy"] = "no-referrer";
  }

  return {
    status,
    route,
    head,
    fallbackHtml,
    headers,
    referrerPolicy,
  };
}
