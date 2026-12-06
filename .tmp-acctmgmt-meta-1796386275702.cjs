"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// artifacts/linkcloud/src/lib/page-meta.ts
var page_meta_exports = {};
__export(page_meta_exports, {
  clearSiteSettingsCache: () => clearSiteSettingsCache,
  fetchSiteSettingsCached: () => fetchSiteSettingsCached,
  isPrivateRoute: () => isPrivateRoute,
  resolveDocumentHeadMetadata: () => resolveDocumentHeadMetadata,
  useGlobalSEO: () => useGlobalSEO,
  usePageSEO: () => usePageSEO,
  usePageTitle: () => usePageTitle
});
module.exports = __toCommonJS(page_meta_exports);

// stub:react
function useEffect() {
}
function useRef(v) {
  return { current: v };
}

// stub:wouter
function useLocation() {
  return ["/"];
}

// stub:./firestore
async function getSiteSettings() {
  return null;
}
function invalidateSiteSettingsDocCache() {
}

// stub:@/contexts/SiteSettingsContext
function useSiteSettings() {
  return { settings: {} };
}

// artifacts/linkcloud/src/lib/settings-validation.ts
var DISALLOWED_PROTOCOL_PREFIXES = [
  "javascript:",
  "data:",
  "vbscript:",
  "file:"
];
function hasDisallowedUrlScheme(rawUrl) {
  const collapsed = rawUrl.replace(/[\x00-\x1F\x7F\s]+/g, "").toLowerCase();
  if (DISALLOWED_PROTOCOL_PREFIXES.some((p) => collapsed.startsWith(p))) {
    return true;
  }
  try {
    const decoded = decodeURIComponent(collapsed).replace(/[\x00-\x1F\x7F\s]+/g, "").toLowerCase();
    if (DISALLOWED_PROTOCOL_PREFIXES.some((p) => decoded.startsWith(p))) {
      return true;
    }
  } catch {
  }
  return false;
}
function isSafePublicUrl(rawUrl, allowRelative) {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (hasDisallowedUrlScheme(trimmed)) return false;
  if (allowRelative && trimmed.startsWith("/")) {
    return !trimmed.startsWith("//");
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
var OFFICIAL_CANONICAL_ORIGIN = "https://community-link-hub.pages.dev";
var UNVERIFIED_LEGACY_HOSTS = /* @__PURE__ */ new Set(["linkcloud.in", "www.linkcloud.in"]);
function extractHostnameFromCandidate(candidate) {
  if (!candidate || typeof candidate !== "string") return "";
  const trimmed = candidate.trim();
  if (!trimmed) return "";
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withProto).hostname.toLowerCase();
  } catch {
    return "";
  }
}
function isUnverifiedLegacyDomain(candidate) {
  const host = extractHostnameFromCandidate(candidate);
  return Boolean(host && UNVERIFIED_LEGACY_HOSTS.has(host));
}
function isEphemeralOrLocalHost(candidate) {
  const host = extractHostnameFromCandidate(candidate);
  if (!host) return false;
  if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0") return true;
  if (host.endsWith(".run.app") || host.endsWith(".replit.dev") || host.endsWith(".repl.co") || host.endsWith(".community-link-hub.pages.dev")) {
    return true;
  }
  return false;
}
function normalizeAbsoluteHttpOrigin(candidate) {
  if (!candidate || typeof candidate !== "string") return null;
  const trimmed = candidate.trim();
  if (!trimmed || hasDisallowedUrlScheme(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin.replace(/\/+$/, "");
  } catch {
    return null;
  }
}
function resolveActiveCanonicalOrigin(options) {
  const fromRuntime = normalizeAbsoluteHttpOrigin(options.runtimeOrigin);
  const fromRequestUrl = normalizeAbsoluteHttpOrigin(options.requestUrl);
  let fromHostHeader = null;
  const rawHost = (options.hostHeader || "").trim();
  if (rawHost) {
    const proto = options.forwardedProto?.split(",")[0]?.trim() || (rawHost.includes("localhost") || rawHost.startsWith("127.0.0.1") ? "http" : "https");
    fromHostHeader = normalizeAbsoluteHttpOrigin(`${proto}://${rawHost}`);
  }
  const activeHostOrigin = fromRuntime || fromRequestUrl || fromHostHeader;
  const activeHostIsLegacy = isUnverifiedLegacyDomain(activeHostOrigin);
  const fromConfigured = normalizeAbsoluteHttpOrigin(options.configuredCanonicalUrl);
  if (fromConfigured && !isEphemeralOrLocalHost(fromConfigured)) {
    if (!isUnverifiedLegacyDomain(fromConfigured) || activeHostIsLegacy) {
      return fromConfigured;
    }
  }
  const fromEnv = normalizeAbsoluteHttpOrigin(options.envOrigin);
  if (fromEnv && !isEphemeralOrLocalHost(fromEnv) && (!isUnverifiedLegacyDomain(fromEnv) || activeHostIsLegacy)) {
    return fromEnv;
  }
  if (activeHostOrigin && !isEphemeralOrLocalHost(activeHostOrigin) && (!isUnverifiedLegacyDomain(activeHostOrigin) || activeHostIsLegacy)) {
    return activeHostOrigin;
  }
  return OFFICIAL_CANONICAL_ORIGIN;
}
function normalizeHttpBaseUrl(rawUrl, fallback = "") {
  const trimmed = (rawUrl || "").trim();
  if (trimmed && isSafePublicUrl(trimmed, false)) {
    return trimmed.replace(/\/+$/, "");
  }
  if (fallback) {
    return fallback.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, "");
  }
  return "";
}
function resolveCanonicalUrl(pageCanonical, canonicalBase, fallbackPath) {
  const cleanBase = normalizeHttpBaseUrl(canonicalBase, OFFICIAL_CANONICAL_ORIGIN);
  const cleanFallbackPath = fallbackPath && fallbackPath.startsWith("/") && !fallbackPath.startsWith("//") ? fallbackPath.split("?")[0].split("#")[0] || "/" : "/";
  const rawPage = (pageCanonical || "").trim();
  if (rawPage && !hasDisallowedUrlScheme(rawPage)) {
    if (/^https?:\/\//i.test(rawPage)) {
      try {
        const parsed = new URL(rawPage);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          if (isUnverifiedLegacyDomain(parsed.hostname) && !isUnverifiedLegacyDomain(cleanBase)) {
            const pathWithSearch = `${parsed.pathname === "/" ? "" : parsed.pathname}${parsed.search}`;
            return `${cleanBase}${pathWithSearch || ""}`;
          }
          return parsed.toString();
        }
      } catch {
      }
    } else if (rawPage.startsWith("/") && !rawPage.startsWith("//")) {
      const cleanRel = rawPage.split("#")[0] || "/";
      return `${cleanBase}${cleanRel === "/" ? "" : cleanRel}`;
    }
  }
  return `${cleanBase}${cleanFallbackPath === "/" ? "" : cleanFallbackPath}`;
}
function resolveSeoImageUrl(rawImage, canonicalBase) {
  const trimmed = (rawImage || "").trim();
  if (!trimmed || hasDisallowedUrlScheme(trimmed)) return "";
  const safeBase = normalizeHttpBaseUrl(canonicalBase, OFFICIAL_CANONICAL_ORIGIN);
  if (/^https?:\/\//i.test(trimmed)) {
    if (!isSafePublicUrl(trimmed, false)) return "";
    if (isUnverifiedLegacyDomain(trimmed) && !isUnverifiedLegacyDomain(safeBase)) {
      return "";
    }
    return trimmed;
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return `${safeBase}${trimmed}`;
  }
  return "";
}

// artifacts/linkcloud/src/lib/page-meta.ts
var import_meta = {};
var cachedSiteSettings = null;
var settingsFetchPromise = null;
async function fetchSiteSettingsCached() {
  if (cachedSiteSettings) return cachedSiteSettings;
  if (!settingsFetchPromise) {
    settingsFetchPromise = getSiteSettings().then((data) => {
      cachedSiteSettings = data;
      return data;
    }).catch((err) => {
      console.warn("[SEO] Could not load dynamic site settings:", err);
      return null;
    });
  }
  return settingsFetchPromise;
}
function clearSiteSettingsCache() {
  cachedSiteSettings = null;
  settingsFetchPromise = null;
  invalidateSiteSettingsDocCache();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("lc-site-settings-updated"));
  }
}
var PRIVATE_ROUTE_PREFIXES = [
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
  "/notifications"
];
function isPrivateRoute(path) {
  const cleanPath = (path || "/").split("?")[0].split("#")[0] || "/";
  return PRIVATE_ROUTE_PREFIXES.some(
    (prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`)
  );
}
function resolveDocumentHeadMetadata(params) {
  const { location, settings, page, runtimeOrigin } = params;
  const cleanPath = (location || "/").split("?")[0].split("#")[0] || "/";
  const isHomeRoute = cleanPath === "/";
  const siteName = settings?.siteName?.trim() || "LinkCloud";
  const defaultDesc = settings?.metaDescription?.trim() || settings?.siteDescription?.trim() || "India's Premium WhatsApp & Telegram Community Directory. Discover verified active groups.";
  const defaultKeywords = settings?.metaKeywords?.trim() || "WhatsApp groups, Telegram channels, Discord servers, India group links";
  const envOrigin = (typeof import_meta !== "undefined" ? import_meta.env?.VITE_APP_URL : "") || "";
  const canonicalBase = resolveActiveCanonicalOrigin({
    configuredCanonicalUrl: settings?.canonicalUrl,
    envOrigin,
    runtimeOrigin: runtimeOrigin || (typeof window !== "undefined" ? window.location.origin : "")
  }) || OFFICIAL_CANONICAL_ORIGIN;
  const pageTitleInput = page?.title?.trim();
  const pageSubtitleInput = page?.subtitle?.trim();
  let pageTitle = siteName;
  if (pageTitleInput) {
    if (pageTitleInput.includes(siteName)) {
      pageTitle = pageTitleInput;
    } else if (pageSubtitleInput) {
      pageTitle = `${pageTitleInput} \u2014 ${pageSubtitleInput} | ${siteName}`;
    } else {
      pageTitle = `${pageTitleInput} \u2014 ${siteName}`;
    }
  } else if (settings?.metaTitle?.trim()) {
    pageTitle = settings.metaTitle.trim();
  } else if (settings?.siteTagline?.trim()) {
    pageTitle = `${siteName} \u2014 ${settings.siteTagline.trim()}`;
  }
  const finalDesc = page?.description?.trim() || defaultDesc;
  const finalKeywords = page?.keywords?.trim() || defaultKeywords;
  const hardPrivateOrMaintenance = isPrivateRoute(cleanPath) || Boolean(settings?.maintenanceMode) || settings?.allowIndexing === false;
  const forceNoIndex = hardPrivateOrMaintenance || page?.noIndex === true;
  const forceNoFollow = hardPrivateOrMaintenance || forceNoIndex && page?.noFollow !== false;
  const robots = forceNoIndex ? forceNoFollow ? "noindex, nofollow" : "noindex, follow" : "index, follow";
  const fullCanonical = resolveCanonicalUrl(
    page?.canonicalUrl || page?.canonicalPath,
    canonicalBase,
    cleanPath
  );
  const resolvedOgTitle = page?.ogTitle?.trim() || (isHomeRoute && settings?.ogTitle?.trim() ? settings.ogTitle.trim() : "") || (pageTitleInput ? pageTitle : settings?.ogTitle?.trim() || pageTitle);
  const resolvedOgDesc = page?.ogDescription?.trim() || (page?.description?.trim() ? page.description.trim() : "") || (settings?.ogDescription?.trim() ? settings.ogDescription.trim() : "") || finalDesc;
  const resolvedTwitterTitle = page?.twitterTitle?.trim() || page?.ogTitle?.trim() || (isHomeRoute && settings?.twitterCardTitle?.trim() ? settings.twitterCardTitle.trim() : "") || resolvedOgTitle;
  const resolvedTwitterDesc = page?.twitterDescription?.trim() || page?.ogDescription?.trim() || (page?.description?.trim() ? page.description.trim() : "") || (settings?.twitterCardDescription?.trim() ? settings.twitterCardDescription.trim() : "") || resolvedOgDesc;
  const resolvedOgImage = resolveSeoImageUrl(
    page?.ogImage || settings?.ogImage,
    canonicalBase
  );
  const resolvedTwitterImage = resolveSeoImageUrl(page?.ogImage || settings?.twitterCardImage || settings?.ogImage, canonicalBase) || resolvedOgImage;
  let globalJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: siteName,
    url: canonicalBase,
    description: defaultDesc,
    potentialAction: {
      "@type": "SearchAction",
      target: `${canonicalBase}/groups?q={search_term_string}`,
      "query-input": "required name=search_term_string"
    }
  };
  if (settings?.structuredDataJson?.trim()) {
    try {
      const parsed = JSON.parse(settings.structuredDataJson);
      if (parsed && typeof parsed === "object") {
        const normalizedParsed = { ...parsed };
        const rawUrl = typeof normalizedParsed.url === "string" ? normalizedParsed.url.trim() : "";
        if (!rawUrl || rawUrl === "/" || isUnverifiedLegacyDomain(rawUrl) && !isUnverifiedLegacyDomain(canonicalBase)) {
          normalizedParsed.url = canonicalBase;
        }
        globalJsonLd = normalizedParsed;
      }
    } catch {
    }
  }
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
    pageJsonLd: page?.jsonLd
  };
}
var activePageOverride = null;
function setOrCreateMeta(name, content, isProperty = false) {
  if (typeof document === "undefined") return;
  const attr = isProperty ? "property" : "name";
  const matches = Array.from(
    document.head.querySelectorAll(`meta[${attr}="${name}"]`)
  );
  for (let i = 1; i < matches.length; i++) {
    matches[i].remove();
  }
  let el = matches[0] || null;
  if (!content) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, name);
    document.head.appendChild(el);
  }
  el.content = content;
}
function setOrCreateCanonical(url) {
  if (typeof document === "undefined") return;
  const matches = Array.from(
    document.head.querySelectorAll('link[rel="canonical"]')
  );
  for (let i = 1; i < matches.length; i++) {
    matches[i].remove();
  }
  let el = matches[0] || null;
  if (!el) {
    el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    document.head.appendChild(el);
  }
  el.href = url;
}
function setOrCreateJsonLd(id, data) {
  if (typeof document === "undefined") return;
  if (id === "linkcloud-global-jsonld") {
    const legacy = document.getElementById("lc-webmaster-jsonld");
    if (legacy) legacy.remove();
  }
  let el = document.getElementById(id);
  if (!data) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement("script");
    el.id = id;
    el.type = "application/ld+json";
    document.head.appendChild(el);
  }
  try {
    el.textContent = JSON.stringify(data);
  } catch {
  }
}
function applyUnifiedHead(location, settings) {
  if (typeof document === "undefined") return;
  const cleanPath = (location || "/").split("?")[0].split("#")[0] || "/";
  const activePage = activePageOverride && activePageOverride.path === cleanPath ? activePageOverride.props : null;
  const resolved = resolveDocumentHeadMetadata({
    location: cleanPath,
    settings,
    page: activePage,
    runtimeOrigin: typeof window !== "undefined" ? window.location.origin : void 0
  });
  document.title = resolved.pageTitle;
  setOrCreateMeta("description", resolved.description);
  setOrCreateMeta("keywords", resolved.keywords);
  setOrCreateMeta("robots", resolved.robots);
  setOrCreateCanonical(resolved.canonicalUrl);
  setOrCreateMeta("og:title", resolved.ogTitle, true);
  setOrCreateMeta("og:description", resolved.ogDescription, true);
  setOrCreateMeta("og:url", resolved.ogUrl, true);
  setOrCreateMeta("og:type", resolved.ogType, true);
  setOrCreateMeta("og:site_name", resolved.ogSiteName, true);
  setOrCreateMeta("og:image", resolved.ogImage, true);
  setOrCreateMeta("twitter:card", "summary_large_image");
  setOrCreateMeta("twitter:title", resolved.twitterTitle);
  setOrCreateMeta("twitter:description", resolved.twitterDescription);
  setOrCreateMeta("twitter:image", resolved.twitterImage);
  setOrCreateMeta("google-site-verification", resolved.googleSiteVerification);
  setOrCreateJsonLd("linkcloud-global-jsonld", resolved.globalJsonLd);
  setOrCreateJsonLd("page-jsonld", resolved.pageJsonLd);
}
function usePageSEO({
  title,
  subtitle,
  description,
  keywords,
  canonicalPath,
  canonicalUrl,
  ogTitle,
  ogDescription,
  ogImage,
  ogType = "website",
  twitterTitle,
  twitterDescription,
  noIndex,
  noFollow,
  jsonLd
}) {
  const [location] = useLocation();
  const { settings } = useSiteSettings();
  const tokenRef = useRef(/* @__PURE__ */ Symbol("page-seo"));
  useEffect(() => {
    const cleanPath = (location || "/").split("?")[0].split("#")[0] || "/";
    const token = tokenRef.current;
    activePageOverride = {
      token,
      path: cleanPath,
      props: {
        title,
        subtitle,
        description,
        keywords,
        canonicalPath,
        canonicalUrl,
        ogTitle,
        ogDescription,
        ogImage,
        ogType,
        twitterTitle,
        twitterDescription,
        noIndex,
        noFollow,
        jsonLd
      }
    };
    applyUnifiedHead(cleanPath, settings);
    return () => {
      if (activePageOverride?.token === token) {
        activePageOverride = null;
      }
    };
  }, [
    title,
    subtitle,
    description,
    keywords,
    canonicalPath,
    canonicalUrl,
    ogTitle,
    ogDescription,
    ogImage,
    ogType,
    twitterTitle,
    twitterDescription,
    noIndex,
    noFollow,
    jsonLd,
    location,
    settings
  ]);
}
function usePageTitle(title, subtitle, description) {
  usePageSEO({ title, subtitle, description });
}
function useGlobalSEO() {
  const [location] = useLocation();
  const { settings } = useSiteSettings();
  useEffect(() => {
    applyUnifiedHead(location, settings);
  }, [location, settings]);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  clearSiteSettingsCache,
  fetchSiteSettingsCached,
  isPrivateRoute,
  resolveDocumentHeadMetadata,
  useGlobalSEO,
  usePageSEO,
  usePageTitle
});
