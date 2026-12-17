import { cleanPublicUrl } from "./contact-utils";
import {
  isUnverifiedLegacyDomain,
  OFFICIAL_CANONICAL_ORIGIN,
  resolveActiveCanonicalOrigin,
  resolveCanonicalUrl,
  resolveSeoImageUrl,
} from "./settings-validation";
import type { SiteSettings } from "./types";

export const DEFAULT_OG_IMAGE_PATH = "/og-default.png";

/**
 * Collapses newlines/tabs/repeated whitespace into single spaces and truncates cleanly
 * at a word boundary around maxLength characters (default 155 for meta descriptions).
 */
export function normalizeMetaDescription(raw?: string | null, maxLength = 155): string {
  const collapsed = (raw || "").replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  if (collapsed.length <= maxLength) return collapsed;

  const budget = Math.max(20, maxLength - 1);
  const sliced = collapsed.slice(0, budget);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace >= Math.floor(budget * 0.6) ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[,:;.\-\s]+$/, "")}…`;
}

/**
 * Normalizes text for JSON-LD structured data fields (removes raw newlines/control characters).
 */
export function cleanStructuredText(raw?: string | null, maxLength = 300): string {
  return normalizeMetaDescription(raw, maxLength);
}

export function buildBreadcrumbJsonLd(
  canonicalBase: string,
  items: Array<{ name: string; path?: string }>
): Record<string, any> | undefined {
  const cleanItems = items.filter((item) => item.name?.trim());
  if (cleanItems.length === 0) return undefined;
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: cleanItems.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: cleanStructuredText(item.name, 120),
      ...(item.path
        ? { item: resolveCanonicalUrl(item.path, canonicalBase, "/") }
        : {}),
    })),
  };
}

export function buildFaqPageJsonLd(
  faqs: Array<{ question?: string | null; answer?: string | null }>
): Record<string, any> | undefined {
  const entities = faqs
    .map((f) => ({
      question: cleanStructuredText(f.question, 220),
      answer: cleanStructuredText(f.answer, 800),
    }))
    .filter((f) => f.question && f.answer)
    .slice(0, 25)
    .map((f) => ({
      "@type": "Question",
      name: f.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: f.answer,
      },
    }));

  if (entities.length === 0) return undefined;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: entities,
  };
}

export function toSchemaIsoDate(value: unknown): string | undefined {
  if (!value) return undefined;
  try {
    if (typeof (value as any)?.toDate === "function") {
      const d = (value as any).toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : undefined;
    }
    if (typeof value === "object" && value !== null) {
      const secs = (value as any).seconds ?? (value as any)._seconds;
      if (typeof secs === "number" && Number.isFinite(secs)) {
        const d = new Date(secs * 1000);
        return !Number.isNaN(d.getTime()) ? d.toISOString() : undefined;
      }
    }
    if (typeof value === "string" || typeof value === "number" || value instanceof Date) {
      const d = new Date(value);
      return !Number.isNaN(d.getTime()) ? d.toISOString() : undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function buildHomePageJsonLd(
  canonicalBase: string,
  faqs: Array<{ question?: string | null; answer?: string | null }> = []
): Record<string, any> | undefined {
  const nodes: Record<string, any>[] = [];
  const breadcrumb = buildBreadcrumbJsonLd(canonicalBase, [{ name: "Home", path: "/" }]);
  if (breadcrumb) {
    const { "@context": _ctx, ...rest } = breadcrumb;
    nodes.push(rest);
  }
  const faqNode = buildFaqPageJsonLd(faqs);
  if (faqNode) {
    const { "@context": _ctx, ...rest } = faqNode;
    nodes.push(rest);
  }
  return nodes.length > 0 ? { "@context": "https://schema.org", "@graph": nodes } : undefined;
}

export function buildCollectionPageJsonLd(params: {
  canonicalBase: string;
  pagePath: string;
  pageName: string;
  description: string;
  breadcrumbs: Array<{ name: string; path?: string }>;
  items: Array<{ id: string; name?: string | null }>;
}): Record<string, any> | undefined {
  const pageUrl = resolveCanonicalUrl(params.pagePath, params.canonicalBase, params.pagePath);
  const listItems = params.items
    .filter((g) => Boolean(g?.id))
    .slice(0, 20)
    .map((g, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: cleanStructuredText(g.name || g.id, 140),
      url: `${params.canonicalBase}/groups/${encodeURIComponent(g.id)}`,
    }));

  const collectionNode: Record<string, any> = {
    "@type": "CollectionPage",
    "@id": `${pageUrl}#collection`,
    name: cleanStructuredText(params.pageName, 140),
    description: cleanStructuredText(params.description, 300),
    url: pageUrl,
    inLanguage: "en-IN",
    isPartOf: { "@id": `${params.canonicalBase}/#website` },
    ...(listItems.length > 0
      ? {
          mainEntity: {
            "@type": "ItemList",
            numberOfItems: listItems.length,
            itemListElement: listItems,
          },
        }
      : {}),
  };

  const nodes: Record<string, any>[] = [collectionNode];
  const breadcrumb = buildBreadcrumbJsonLd(params.canonicalBase, params.breadcrumbs);
  if (breadcrumb) {
    const { "@context": _ctx, ...bcRest } = breadcrumb;
    nodes.push(bcRest);
  }
  return { "@context": "https://schema.org", "@graph": nodes };
}

export function buildGroupDetailJsonLd(params: {
  canonicalBase: string;
  siteName: string;
  group: {
    id: string;
    name?: string | null;
    platform?: string | null;
    categoryName?: string | null;
    categorySlug?: string | null;
    description?: string | null;
    logoUrl?: string | null;
    createdAt?: any;
    updatedAt?: any;
  };
}): Record<string, any> {
  const { canonicalBase, siteName, group } = params;
  const groupUrl = `${canonicalBase}/groups/${encodeURIComponent(group.id)}`;
  const cleanGroupName = cleanStructuredText(group.name || "Community Group", 120);
  const cleanDesc = cleanStructuredText(group.description, 300);
  const safeLogoUrl = resolveSeoImageUrl(group.logoUrl ?? undefined, canonicalBase);
  const publishedIso = toSchemaIsoDate(group.createdAt);
  const modifiedIso = toSchemaIsoDate(group.updatedAt) || publishedIso;

  const webPageNode: Record<string, any> = {
    "@type": "WebPage",
    "@id": `${groupUrl}#webpage`,
    name: cleanStructuredText(
      group.platform ? `${cleanGroupName} (${group.platform})` : `${cleanGroupName} — ${siteName}`,
      140
    ),
    ...(cleanDesc ? { description: cleanDesc } : {}),
    url: groupUrl,
    inLanguage: "en-IN",
    isPartOf: { "@id": `${canonicalBase}/#website` },
    ...(safeLogoUrl ? { primaryImageOfPage: { "@type": "ImageObject", url: safeLogoUrl } } : {}),
    ...(publishedIso ? { datePublished: publishedIso } : {}),
    ...(modifiedIso ? { dateModified: modifiedIso } : {}),
    ...(group.categoryName
      ? { about: { "@type": "Thing", name: cleanStructuredText(group.categoryName, 100) } }
      : {}),
    publisher: {
      "@type": "Organization",
      "@id": `${canonicalBase}/#organization`,
      name: cleanStructuredText(siteName, 100),
      url: `${canonicalBase}/`,
    },
  };

  const breadcrumbItems: Array<{ name: string; path: string }> = [
    { name: "Home", path: "/" },
    { name: "Communities", path: "/groups" },
  ];
  if (group.categoryName && group.categorySlug) {
    breadcrumbItems.push({
      name: cleanStructuredText(group.categoryName, 100),
      path: `/category/${encodeURIComponent(group.categorySlug)}`,
    });
  }
  breadcrumbItems.push({
    name: cleanGroupName,
    path: `/groups/${encodeURIComponent(group.id)}`,
  });

  const breadcrumb = buildBreadcrumbJsonLd(canonicalBase, breadcrumbItems);
  const nodes: Record<string, any>[] = [webPageNode];
  if (breadcrumb) {
    const { "@context": _ctx, ...bcRest } = breadcrumb;
    nodes.push(bcRest);
  }
  return { "@context": "https://schema.org", "@graph": nodes };
}

export interface SEOProps {
  title?: string;
  subtitle?: string;
  description?: string;
  keywords?: string;
  canonicalPath?: string;
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogType?: "website" | "article";
  twitterTitle?: string;
  twitterDescription?: string;
  noIndex?: boolean;
  noFollow?: boolean;
  jsonLd?: Record<string, any>;
}

/**
 * List of private or transactional routes that must ALWAYS have noindex, nofollow
 */
export const PRIVATE_ROUTE_PREFIXES = [
  "/webmaster",
  "/admin",
  "/dashboard",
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
] as const;

export function isPrivateRoute(path: string): boolean {
  const rawPath = (path || "/").split("?")[0].split("#")[0] || "/";
  const cleanPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
  return PRIVATE_ROUTE_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
  );
}

export interface ResolvedDocumentHead {
  pageTitle: string;
  description: string;
  keywords: string;
  robots: "index, follow" | "noindex, follow" | "noindex, nofollow";
  canonicalUrl: string;
  ogTitle: string;
  ogDescription: string;
  ogUrl: string;
  ogType: "website" | "article";
  ogSiteName: string;
  ogImage: string;
  twitterTitle: string;
  twitterDescription: string;
  twitterImage: string;
  googleSiteVerification: string;
  globalJsonLd: Record<string, any>;
  pageJsonLd?: Record<string, any>;
}

/**
 * Pure, deterministic SEO resolution function combining global SiteSettings
 * with active route/page overrides.
 */
export function resolveDocumentHeadMetadata(params: {
  location: string;
  settings?: Partial<SiteSettings> | null;
  page?: SEOProps | null;
  runtimeOrigin?: string;
  envOrigin?: string;
}): ResolvedDocumentHead {
  const { location, settings, page, runtimeOrigin } = params;
  const rawPath = (location || "/").split("?")[0].split("#")[0] || "/";
  const cleanPath = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
  const isHomeRoute = cleanPath === "/";

  const siteName = settings?.siteName?.trim() || "LinkCloud";
  const defaultDesc =
    normalizeMetaDescription(settings?.metaDescription, 155) ||
    normalizeMetaDescription(settings?.siteDescription, 155) ||
    "Discover moderated WhatsApp, Telegram, Discord, and regional communities across India by topic and location.";
  const defaultKeywords =
    settings?.metaKeywords?.trim() ||
    "WhatsApp groups, Telegram channels, Discord servers, India group links";

  const envOrigin =
    params.envOrigin ||
    (typeof import.meta !== "undefined" ? (import.meta as any).env?.VITE_APP_URL : "") ||
    "";

  // Enforce active official canonical origin; ignore unverified legacy linkcloud.in unless actively hosted there
  const canonicalBase =
    resolveActiveCanonicalOrigin({
      configuredCanonicalUrl: settings?.canonicalUrl,
      envOrigin,
      runtimeOrigin:
        runtimeOrigin || (typeof window !== "undefined" ? window.location.origin : ""),
    }) || OFFICIAL_CANONICAL_ORIGIN;

  // 1. Document <title>
  const pageTitleInput = page?.title?.trim();
  const pageSubtitleInput = page?.subtitle?.trim();
  let pageTitle = siteName;
  if (pageTitleInput) {
    if (pageTitleInput.includes(siteName)) {
      pageTitle = pageTitleInput;
    } else if (pageSubtitleInput) {
      pageTitle = `${pageTitleInput} — ${pageSubtitleInput} | ${siteName}`;
    } else {
      pageTitle = `${pageTitleInput} — ${siteName}`;
    }
  } else if (settings?.metaTitle?.trim()) {
    pageTitle = settings.metaTitle.trim();
  } else if (settings?.siteTagline?.trim()) {
    pageTitle = `${siteName} — ${settings.siteTagline.trim()}`;
  }

  // 2. Meta Description & Keywords (collapsed whitespace + word-boundary truncation)
  const finalDesc = normalizeMetaDescription(page?.description, 155) || defaultDesc;
  const finalKeywords = (page?.keywords || defaultKeywords).replace(/\s+/g, " ").trim();

  // 3. Robots directive (private routes, maintenance mode, and disabled indexing force noindex, nofollow)
  const hardPrivateOrMaintenance =
    isPrivateRoute(cleanPath) ||
    Boolean(settings?.maintenanceMode) ||
    settings?.allowIndexing === false;
  const forceNoIndex = hardPrivateOrMaintenance || page?.noIndex === true;
  const forceNoFollow =
    hardPrivateOrMaintenance || (forceNoIndex && page?.noFollow !== false);
  const robots: "index, follow" | "noindex, follow" | "noindex, nofollow" = forceNoIndex
    ? forceNoFollow
      ? "noindex, nofollow"
      : "noindex, follow"
    : "index, follow";

  // 4. Canonical URL (supports both full http(s) URLs and relative paths)
  const fullCanonical = resolveCanonicalUrl(
    page?.canonicalUrl || page?.canonicalPath,
    canonicalBase,
    cleanPath
  );

  // 5. Open Graph & Twitter Hierarchy
  const resolvedOgTitle =
    page?.ogTitle?.trim() ||
    (isHomeRoute && settings?.ogTitle?.trim() ? settings.ogTitle.trim() : "") ||
    (pageTitleInput ? pageTitle : settings?.ogTitle?.trim() || pageTitle);

  const resolvedOgDesc =
    normalizeMetaDescription(page?.ogDescription, 155) ||
    normalizeMetaDescription(page?.description, 155) ||
    normalizeMetaDescription(settings?.ogDescription, 155) ||
    finalDesc;

  const resolvedTwitterTitle =
    page?.twitterTitle?.trim() ||
    page?.ogTitle?.trim() ||
    (isHomeRoute && settings?.twitterCardTitle?.trim() ? settings.twitterCardTitle.trim() : "") ||
    resolvedOgTitle;

  const resolvedTwitterDesc =
    normalizeMetaDescription(page?.twitterDescription, 155) ||
    normalizeMetaDescription(page?.ogDescription, 155) ||
    normalizeMetaDescription(page?.description, 155) ||
    normalizeMetaDescription(settings?.twitterCardDescription, 155) ||
    resolvedOgDesc;

  const explicitOrConfiguredOgImage = (page?.ogImage || settings?.ogImage || "").trim();
  const resolvedOgImage = explicitOrConfiguredOgImage
    ? resolveSeoImageUrl(explicitOrConfiguredOgImage, canonicalBase)
    : resolveSeoImageUrl(DEFAULT_OG_IMAGE_PATH, canonicalBase);

  const explicitOrConfiguredTwitterImage = (
    page?.ogImage ||
    settings?.twitterCardImage ||
    settings?.ogImage ||
    ""
  ).trim();
  const resolvedTwitterImage = explicitOrConfiguredTwitterImage
    ? resolveSeoImageUrl(explicitOrConfiguredTwitterImage, canonicalBase) ||
      (page?.ogImage ? "" : resolvedOgImage)
    : resolvedOgImage;

  // 6. Global Schema.org JSON-LD: always preserve Organization + WebSite (with SearchAction when search enabled)
  const orgSameAs = [
    cleanPublicUrl(settings?.whatsappUrl),
    cleanPublicUrl(settings?.telegramUrl),
    cleanPublicUrl((settings as { discordUrl?: string } | undefined)?.discordUrl),
    cleanPublicUrl(settings?.youtubeUrl),
    cleanPublicUrl(settings?.instagramUrl),
    cleanPublicUrl(settings?.facebookUrl),
    cleanPublicUrl(settings?.linkedinUrl),
    cleanPublicUrl(settings?.twitterUrl),
    cleanPublicUrl(settings?.redditUrl),
    cleanPublicUrl(settings?.githubUrl),
  ].filter(Boolean);

  const orgLogoUrl = resolveSeoImageUrl(settings?.logoUrl, canonicalBase);
  const organizationNode: Record<string, any> = {
    "@type": "Organization",
    "@id": `${canonicalBase}/#organization`,
    name: siteName,
    url: `${canonicalBase}/`,
    ...(orgLogoUrl ? { logo: orgLogoUrl } : {}),
    ...(orgSameAs.length > 0 ? { sameAs: orgSameAs } : {}),
  };

  const webSiteNode: Record<string, any> = {
    "@type": "WebSite",
    "@id": `${canonicalBase}/#website`,
    name: siteName,
    url: `${canonicalBase}/`,
    description: defaultDesc,
    publisher: { "@id": `${canonicalBase}/#organization` },
    ...(settings?.searchEnabled !== false
      ? {
          potentialAction: {
            "@type": "SearchAction",
            target: `${canonicalBase}/groups?q={search_term_string}`,
            "query-input": "required name=search_term_string",
          },
        }
      : {}),
  };

  const extraNodes: Record<string, any>[] = [];
  if (settings?.structuredDataJson?.trim()) {
    try {
      const parsed = JSON.parse(settings.structuredDataJson);
      if (parsed && typeof parsed === "object") {
        const candidates = Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [parsed];
        for (const node of candidates) {
          if (!node || typeof node !== "object") continue;
          if (typeof node["@type"] !== "string" || !node["@type"].trim()) continue;
          const normalizedNode = { ...node };
          delete normalizedNode["@context"];
          const rawUrl = typeof normalizedNode.url === "string" ? normalizedNode.url.trim() : "";
          if (
            !rawUrl ||
            rawUrl === "/" ||
            (isUnverifiedLegacyDomain(rawUrl) && !isUnverifiedLegacyDomain(canonicalBase))
          ) {
            normalizedNode.url = `${canonicalBase}/`;
          }
          if (normalizedNode["@type"] === "WebSite") {
            if (typeof normalizedNode.name === "string" && normalizedNode.name.trim()) {
              webSiteNode.name = normalizedNode.name.trim();
            }
            if (
              typeof normalizedNode.description === "string" &&
              normalizedNode.description.trim()
            ) {
              webSiteNode.description = cleanStructuredText(normalizedNode.description, 300);
            }
          } else if (normalizedNode["@type"] === "Organization") {
            if (typeof normalizedNode.name === "string" && normalizedNode.name.trim()) {
              organizationNode.name = normalizedNode.name.trim();
            }
          } else {
            extraNodes.push(normalizedNode);
          }
        }
      }
    } catch {
      // Keep generated Organization + WebSite schema if stored JSON is malformed
    }
  }

  const globalJsonLd: Record<string, any> = {
    "@context": "https://schema.org",
    "@graph": [organizationNode, webSiteNode, ...extraNodes],
  };

  return {
    pageTitle,
    description: finalDesc,
    keywords: finalKeywords,
    robots,
    canonicalUrl: fullCanonical,
    ogTitle: resolvedOgTitle,
    ogDescription: resolvedOgDesc,
    ogUrl: fullCanonical,
    ogType: page?.ogType || "website",
    ogSiteName: siteName,
    ogImage: resolvedOgImage,
    twitterTitle: resolvedTwitterTitle,
    twitterDescription: resolvedTwitterDesc,
    twitterImage: resolvedTwitterImage,
    googleSiteVerification: (settings?.googleSiteVerification || "").trim(),
    globalJsonLd,
    pageJsonLd: page?.jsonLd,
  };
}
