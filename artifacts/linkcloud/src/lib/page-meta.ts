import { useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { invalidateSiteSettingsDocCache } from "./firestore";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import {
  DEFAULT_OG_IMAGE_PATH,
  normalizeMetaDescription,
  cleanStructuredText,
  buildBreadcrumbJsonLd,
  buildFaqPageJsonLd,
  buildHomePageJsonLd,
  buildCollectionPageJsonLd,
  buildGroupDetailJsonLd,
  PRIVATE_ROUTE_PREFIXES,
  isPrivateRoute,
  resolveDocumentHeadMetadata,
  type SEOProps,
  type ResolvedDocumentHead,
} from "./seo-head-core";
import type { SiteSettings } from "./types";

export {
  DEFAULT_OG_IMAGE_PATH,
  normalizeMetaDescription,
  cleanStructuredText,
  buildBreadcrumbJsonLd,
  buildFaqPageJsonLd,
  buildHomePageJsonLd,
  buildCollectionPageJsonLd,
  buildGroupDetailJsonLd,
  PRIVATE_ROUTE_PREFIXES,
  isPrivateRoute,
  resolveDocumentHeadMetadata,
  type SEOProps,
  type ResolvedDocumentHead,
};

export function clearSiteSettingsCache() {
  invalidateSiteSettingsDocCache();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("lc-site-settings-updated"));
  }
}

// ─── Single Authoritative Head Tag Manager ───────────────────────────────────

interface ActivePageOverride {
  token: symbol;
  path: string;
  props: SEOProps;
}

let activePageOverride: ActivePageOverride | null = null;

function setOrCreateMeta(name: string, content: string, isProperty = false) {
  if (typeof document === "undefined") return;
  const attr = isProperty ? "property" : "name";
  const matches = Array.from(
    document.head.querySelectorAll<HTMLMetaElement>(`meta[${attr}="${name}"]`)
  );
  // Deduplicate if any extra tag ever exists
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

function setOrCreateCanonical(url: string) {
  if (typeof document === "undefined") return;
  const matches = Array.from(
    document.head.querySelectorAll<HTMLLinkElement>('link[rel="canonical"]')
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

function setOrCreateJsonLd(id: string, data?: Record<string, any>) {
  if (typeof document === "undefined") return;
  // Remove legacy duplicate script ID if present
  if (id === "linkcloud-global-jsonld") {
    const legacy = document.getElementById("lc-webmaster-jsonld");
    if (legacy) legacy.remove();
  }
  let el = document.getElementById(id) as HTMLScriptElement | null;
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
    // ignore serialization edge cases
  }
}

function applyUnifiedHead(location: string, settings?: Partial<SiteSettings> | null) {
  if (typeof document === "undefined") return;
  const cleanPath = (location || "/").split("?")[0].split("#")[0] || "/";
  const activePage =
    activePageOverride && activePageOverride.path === cleanPath
      ? activePageOverride.props
      : null;

  const resolved = resolveDocumentHeadMetadata({
    location: cleanPath,
    settings,
    page: activePage,
    runtimeOrigin: typeof window !== "undefined" ? window.location.origin : undefined,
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

/**
 * Page-level hook for setting explicit SEO metadata reactively through the single unified head writer.
 */
export function usePageSEO({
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
  jsonLd,
}: SEOProps) {
  const [location] = useLocation();
  const { settings } = useSiteSettings();
  const tokenRef = useRef<symbol>(Symbol("page-seo"));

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
        jsonLd,
      },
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
    settings,
  ]);
}

/**
 * Backwards-compatible convenience wrapper for usePageTitle
 */
export function usePageTitle(title?: string, subtitle?: string, description?: string) {
  usePageSEO({ title, subtitle, description });
}

/**
 * Global SEO hook running in App.tsx.
 * Ensures routes without page-level SEO still get global metadata, canonicals,
 * private-route noindex enforcement, and clean removal of stale page-jsonld.
 */
export function useGlobalSEO() {
  const [location] = useLocation();
  const { settings } = useSiteSettings();

  useEffect(() => {
    applyUnifiedHead(location, settings);
  }, [location, settings]);
}
