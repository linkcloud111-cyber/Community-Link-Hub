import { CMS_PAGE_DEFAULT_ORDER } from "./cms-schema";
import { normalizeSiteSettings } from "./default-site-settings";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_PLATFORMS,
  DEFAULT_LOCATION_STATES,
  DEFAULT_LOCATION_DISTRICTS,
} from "./default-taxonomies";
import {
  OFFICIAL_CANONICAL_ORIGIN,
  resolveActiveCanonicalOrigin,
} from "./settings-validation";

export const MIN_INDEXABLE_GROUPS = 3;

export interface SeoStorageAdapter {
  getDoc: (path: string) => Promise<Record<string, any> | null>;
  listCollection: (
    collectionPath: string,
    limit?: number
  ) => Promise<Array<{ id: string; [key: string]: any }>>;
  queryApprovedGroups?: () => Promise<Array<{ id: string; [key: string]: any }>>;
  queryDisabledLocations?: () => Promise<{
    states: Array<{ id: string; [key: string]: any }>;
    districts: Array<{ id: string; [key: string]: any }>;
    cities: Array<{ id: string; [key: string]: any }>;
  }>;
}

interface SitemapEntry {
  loc: string;
  lastmod?: string;
  changefreq?: "daily" | "weekly" | "monthly";
  priority?: string;
}

export interface DynamicSitemapResult {
  xml: string;
  indexingDisabled: boolean;
  origin: string;
  urlCount: number;
  groupQueryFailed?: boolean;
  queryFailed?: boolean;
  partialDegraded?: boolean;
  failedStages?: string[];
}

export interface DynamicRobotsResult {
  txt: string;
  origin: string;
  indexingDisabled: boolean;
  settingsQueryFailed: boolean;
}

export const PRIVATE_DISALLOW_PATHS = [
  "/webmaster",
  "/webmaster/*",
  "/admin",
  "/admin/*",
  "/dashboard",
  "/dashboard/*",
  "/submit",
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
  "/verify-email",
  "/acctmgmt",
  "/verify-handler",
  "/email-action",
  "/reset-password",
];

const MAX_SITEMAP_URLS = 50000;
const MAX_SITEMAP_BYTES = 45 * 1024 * 1024; // stay safely under 50MB Sitemaps.org protocol limit

export function slugifySeoSegment(text: string): string {
  return (text || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function resolveDynamicSeoOrigin(options: {
  canonicalUrl?: string | null;
  envOrigin?: string | null;
  requestUrl?: string | null;
  hostHeader?: string | null;
  forwardedProto?: string | null;
}): string {
  return (
    resolveActiveCanonicalOrigin({
      configuredCanonicalUrl: options.canonicalUrl,
      envOrigin: options.envOrigin,
      requestUrl: options.requestUrl,
      hostHeader: options.hostHeader,
      forwardedProto: options.forwardedProto,
    }) || OFFICIAL_CANONICAL_ORIGIN
  );
}

/**
 * Formats an explicit document timestamp as YYYY-MM-DD, returning undefined
 * when no real timestamp exists (never synthesizes today's date).
 */
export function toRealIsoDateOnly(val: any): string | undefined {
  try {
    if (!val) return undefined;
    if (typeof val?.toDate === "function") {
      const dt = val.toDate();
      return !isNaN(dt.getTime()) ? dt.toISOString().split("T")[0] : undefined;
    }
    if (typeof val?.seconds === "number") {
      const dt = new Date(val.seconds * 1000);
      return !isNaN(dt.getTime()) ? dt.toISOString().split("T")[0] : undefined;
    }
    if (typeof val?._seconds === "number") {
      const dt = new Date(val._seconds * 1000);
      return !isNaN(dt.getTime()) ? dt.toISOString().split("T")[0] : undefined;
    }
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
      return d.toISOString().split("T")[0];
    }
  } catch {
    // ignore invalid dates
  }
  return undefined;
}

/**
 * Builds robots.txt directives purely from static allow/disallow rules and
 * verified canonical origin resolution without any Firestore/Firebase or
 * sitemap dependency, ensuring /robots.txt never fails with 503.
 */
export function buildStaticRobotsResult(
  originOptions: Omit<Parameters<typeof resolveDynamicSeoOrigin>[0], "canonicalUrl"> = {}
): DynamicRobotsResult {
  const origin = resolveDynamicSeoOrigin(originOptions);
  return {
    txt: [
      "User-agent: *",
      "Allow: /",
      "Allow: /llms.txt",
      ...PRIVATE_DISALLOW_PATHS.map((p) => `Disallow: ${p}`),
      "",
      `Sitemap: ${origin}/sitemap.xml`,
      "",
    ].join("\n"),
    origin,
    indexingDisabled: false,
    settingsQueryFailed: false,
  };
}

export async function buildDynamicRobotsResult(
  _storage: SeoStorageAdapter | null | undefined,
  originOptions: Omit<Parameters<typeof resolveDynamicSeoOrigin>[0], "canonicalUrl">
): Promise<DynamicRobotsResult> {
  return buildStaticRobotsResult(originOptions);
}

export async function buildDynamicRobotsTxt(
  _storage: SeoStorageAdapter | null | undefined,
  originOptions: Omit<Parameters<typeof resolveDynamicSeoOrigin>[0], "canonicalUrl">
): Promise<string> {
  return buildStaticRobotsResult(originOptions).txt;
}

export function isApprovedPublicActiveGroup(
  group: Record<string, any>,
  disabledStateSet: Set<string>,
  disabledDistrictSet: Set<string>,
  disabledCitySet: Set<string>
): boolean {
  if (!group || group.status !== "approved" || group.hidden === true) return false;
  if (typeof group.linkStatus === "string" && group.linkStatus.toLowerCase() === "inactive") {
    return false;
  }
  const st = typeof group.state === "string" ? group.state.trim().toLowerCase() : "";
  const dist = typeof group.district === "string" ? group.district.trim().toLowerCase() : "";
  const city = typeof group.city === "string" ? group.city.trim().toLowerCase() : "";
  if (st && disabledStateSet.has(st)) return false;
  if (dist && disabledDistrictSet.has(`${st}:${dist}`)) return false;
  if (city && disabledCitySet.has(`${st}:${city}`)) return false;
  return true;
}

export function groupMatchesCategory(group: Record<string, any>, cat: Record<string, any>): boolean {
  const targets = new Set(
    [cat.id, cat.slug, cat.name, slugifySeoSegment(cat.name || "")]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim().toLowerCase())
  );
  if (targets.size === 0) return false;

  const gCatId = String(group.categoryId || "").trim().toLowerCase();
  const gCatName = String(group.categoryName || "").trim().toLowerCase();
  const gCatSlug = slugifySeoSegment(gCatName);
  const gCategory = String(group.category || "").trim().toLowerCase();

  return (
    (Boolean(gCatId) && targets.has(gCatId)) ||
    (Boolean(gCatName) && targets.has(gCatName)) ||
    (Boolean(gCatSlug) && targets.has(gCatSlug)) ||
    (Boolean(gCategory) && targets.has(gCategory))
  );
}

export interface RankedCategoryEntry<T extends Record<string, any> = Record<string, any>> {
  category: T;
  groupCount: number;
}

/**
 * Ranks active categories by real approved public active group counts descending,
 * excluding any category with 0 approved groups. Ties break by displayOrder then name.
 */
export function rankActiveCategoriesByGroupCount<T extends Record<string, any>>(
  categories: readonly T[],
  approvedGroups: readonly Record<string, any>[],
  options?: {
    disabledStateSet?: Set<string>;
    disabledDistrictSet?: Set<string>;
    disabledCitySet?: Set<string>;
    limit?: number;
    useCategoryGroupCountFallback?: boolean;
  }
): Array<RankedCategoryEntry<T>> {
  if (!Array.isArray(categories) || categories.length === 0) return [];
  const disabledStateSet = options?.disabledStateSet || new Set<string>();
  const disabledDistrictSet = options?.disabledDistrictSet || new Set<string>();
  const disabledCitySet = options?.disabledCitySet || new Set<string>();
  const validGroups = Array.isArray(approvedGroups)
    ? approvedGroups.filter((g) =>
        isApprovedPublicActiveGroup(g, disabledStateSet, disabledDistrictSet, disabledCitySet)
      )
    : [];

  const ranked: Array<RankedCategoryEntry<T>> = [];
  for (const cat of categories) {
    if (!cat || cat.status === "disabled" || cat.status === "inactive" || cat.enabled === false) {
      continue;
    }
    let groupCount = 0;
    if (validGroups.length > 0) {
      for (const g of validGroups) {
        if (groupMatchesCategory(g, cat)) groupCount++;
      }
    } else if (options?.useCategoryGroupCountFallback) {
      groupCount = Math.max(0, Number(cat.groupCount) || 0);
    }
    if (groupCount <= 0) continue;
    ranked.push({ category: cat, groupCount });
  }

  ranked.sort((a, b) => {
    const diff = b.groupCount - a.groupCount;
    if (diff !== 0) return diff;
    const orderDiff = (Number(a.category.displayOrder) || 0) - (Number(b.category.displayOrder) || 0);
    if (orderDiff !== 0) return orderDiff;
    return String(a.category.name || "").localeCompare(String(b.category.name || ""));
  });

  if (typeof options?.limit === "number" && options.limit >= 0) {
    return ranked.slice(0, options.limit);
  }
  return ranked;
}

export function groupMatchesPlatform(group: Record<string, any>, platform: Record<string, any>): boolean {
  const targets = new Set(
    [platform.id, platform.slug, platform.name, slugifySeoSegment(platform.name || "")]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim().toLowerCase())
  );
  if (targets.size === 0) return false;

  const gPlat = String(group.platform || "").trim().toLowerCase();
  const gPlatSlug = slugifySeoSegment(gPlat);
  return (
    (Boolean(gPlat) && targets.has(gPlat)) ||
    (Boolean(gPlatSlug) && targets.has(gPlatSlug))
  );
}

export function groupMatchesState(group: Record<string, any>, state: Record<string, any>): boolean {
  const targets = new Set(
    [state.id, state.slug, state.name, slugifySeoSegment(state.name || "")]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim().toLowerCase())
  );
  if (targets.size === 0) return false;

  const gState = String(group.state || "").trim().toLowerCase();
  const gStateSlug = slugifySeoSegment(gState);
  return (
    (Boolean(gState) && targets.has(gState)) ||
    (Boolean(gStateSlug) && targets.has(gStateSlug))
  );
}

export function groupMatchesDistrict(group: Record<string, any>, district: Record<string, any>): boolean {
  const targets = new Set(
    [district.id, district.slug, district.name, slugifySeoSegment(district.name || "")]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .map((v) => v.trim().toLowerCase())
  );
  if (targets.size === 0) return false;

  const gDist = String(group.district || "").trim().toLowerCase();
  const gDistSlug = slugifySeoSegment(gDist);
  const distMatched =
    (Boolean(gDist) && targets.has(gDist)) ||
    (Boolean(gDistSlug) && targets.has(gDistSlug));
  if (!distMatched) return false;

  const reqState = String(district.stateName || "").trim().toLowerCase();
  const gState = String(group.state || "").trim().toLowerCase();
  if (reqState && gState && reqState !== gState) return false;
  return true;
}

export function isTaxonomyLandingIndexable(params: {
  approvedActiveGroupCount: number;
  filterEnabled?: boolean;
  directoryEnabled?: boolean;
  entityEnabled?: boolean;
}): boolean {
  return (
    params.directoryEnabled !== false &&
    params.filterEnabled !== false &&
    params.entityEnabled !== false &&
    params.approvedActiveGroupCount >= MIN_INDEXABLE_GROUPS
  );
}

export function isCmsPageIndexableForSitemap(page: Record<string, any>): boolean {
  const slug = String(page?.slug || page?.id || "").trim();
  if (!slug || slug === "submit") return false;
  if (page.status !== "published") return false;
  if (page.enabled === false) return false;
  if (page.publicVisible === false) return false;
  if (page.seo?.noIndex === true || page.robotsNoIndex === true) return false;
  return true;
}

export function buildLocationDisabledSets(locData?: {
  states?: Array<{ id: string; [key: string]: any }>;
  districts?: Array<{ id: string; [key: string]: any }>;
  cities?: Array<{ id: string; [key: string]: any }>;
}) {
  const disabledStateSet = new Set<string>();
  const disabledDistrictSet = new Set<string>();
  const disabledCitySet = new Set<string>();
  for (const s of locData?.states || []) {
    if ((s.enabled === false || s.status === "disabled") && s.name) {
      disabledStateSet.add(String(s.name).trim().toLowerCase());
    }
  }
  for (const d of locData?.districts || []) {
    if ((d.enabled === false || d.status === "disabled") && d.name) {
      disabledDistrictSet.add(
        `${String(d.stateName || "").trim()}:${String(d.name).trim()}`.toLowerCase()
      );
    }
  }
  for (const c of locData?.cities || []) {
    if ((c.enabled === false || c.status === "disabled") && c.name) {
      disabledCitySet.add(
        `${String(c.stateName || "").trim()}:${String(c.name).trim()}`.toLowerCase()
      );
    }
  }
  return { disabledStateSet, disabledDistrictSet, disabledCitySet };
}

function serializeSitemapEntries(entries: SitemapEntry[]): { xml: string; urlCount: number } {
  const capped = entries.slice(0, MAX_SITEMAP_URLS);
  const header = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
  const footer = `\n</urlset>\n`;
  let byteLength = header.length + footer.length;
  const urlNodes: string[] = [];

  for (const entry of capped) {
    const node =
      `  <url>\n` +
      `    <loc>${escapeXml(entry.loc)}</loc>\n` +
      (entry.lastmod ? `    <lastmod>${escapeXml(entry.lastmod)}</lastmod>\n` : "") +
      (entry.changefreq ? `    <changefreq>${entry.changefreq}</changefreq>\n` : "") +
      (entry.priority ? `    <priority>${entry.priority}</priority>\n` : "") +
      `  </url>`;
    if (byteLength + node.length + 1 > MAX_SITEMAP_BYTES) {
      break;
    }
    byteLength += node.length + 1;
    urlNodes.push(node);
  }

  return {
    xml: `${header}${urlNodes.join("\n")}${footer}`,
    urlCount: urlNodes.length,
  };
}

export async function buildDynamicSitemapResult(
  storage: SeoStorageAdapter,
  originOptions: Omit<Parameters<typeof resolveDynamicSeoOrigin>[0], "canonicalUrl">
): Promise<DynamicSitemapResult> {
  const failedStages: string[] = [];
  let rawSettings: Record<string, any> | null = null;
  try {
    rawSettings = await storage.getDoc("settings/site");
  } catch (err: any) {
    failedStages.push("settings");
    console.warn("[SEO Sitemap] settings/site lookup failed:", err?.message || err);
  }
  const settings = normalizeSiteSettings(rawSettings || undefined);

  const origin = resolveDynamicSeoOrigin({
    ...originOptions,
    canonicalUrl: settings.canonicalUrl,
  });

  if (failedStages.includes("settings")) {
    return {
      xml: "",
      indexingDisabled: false,
      origin,
      urlCount: 0,
      groupQueryFailed: false,
      queryFailed: true,
      partialDegraded: false,
      failedStages,
    };
  }

  if (settings.allowIndexing === false || settings.maintenanceMode === true) {
    return {
      xml: "",
      indexingDisabled: true,
      origin,
      urlCount: 0,
      groupQueryFailed: false,
      queryFailed: false,
      partialDegraded: false,
      failedStages: [],
    };
  }

  const entries: SitemapEntry[] = [
    { loc: `${origin}/`, changefreq: "daily", priority: "1.0" },
  ];

  const isDirectoryEnabled = settings.publicDirectoryEnabled !== false;
  const isContactEnabled = settings.contactFormEnabled !== false;
  const isComplaintEnabled = settings.complaintSystemEnabled !== false;

  if (isDirectoryEnabled) {
    entries.push({ loc: `${origin}/groups`, changefreq: "daily", priority: "0.9" });
  }
  if (isContactEnabled) {
    entries.push({ loc: `${origin}/contact`, changefreq: "monthly", priority: "0.6" });
  }
  if (isComplaintEnabled) {
    entries.push({ loc: `${origin}/complaint`, changefreq: "monthly", priority: "0.5" });
  }

  const seenLocs = new Set(entries.map((e) => e.loc));

  // Optional stage: Published & indexable CMS pages from Firestore (degrades gracefully if unavailable)
  try {
    const cmsPages = await storage.listCollection("cms_pages", 60);
    const publishedPages = cmsPages
      .filter(isCmsPageIndexableForSitemap)
      .sort((a, b) => {
        const oa =
          typeof a.displayOrder === "number"
            ? a.displayOrder
            : CMS_PAGE_DEFAULT_ORDER[a.slug as keyof typeof CMS_PAGE_DEFAULT_ORDER] ?? 99;
        const ob =
          typeof b.displayOrder === "number"
            ? b.displayOrder
            : CMS_PAGE_DEFAULT_ORDER[b.slug as keyof typeof CMS_PAGE_DEFAULT_ORDER] ?? 99;
        return oa - ob;
      });

    for (const rawPage of cmsPages) {
      const slug = String(rawPage.slug || rawPage.id).trim();
      if (
        (slug === "contact" || slug === "complaint") &&
        rawPage.status === "published" &&
        rawPage.enabled !== false &&
        rawPage.seo?.noIndex === true
      ) {
        const targetLoc = `${origin}/${slug}`;
        const idx = entries.findIndex((e) => e.loc === targetLoc);
        if (idx >= 0) entries.splice(idx, 1);
        seenLocs.delete(targetLoc);
      }
    }

    for (const page of publishedPages) {
      const slug = String(page.slug || page.id).trim();
      if ((slug === "contact" && !isContactEnabled) || (slug === "complaint" && !isComplaintEnabled)) {
        continue;
      }
      const rawRoute =
        typeof page.route === "string" && page.route.startsWith("/") ? page.route : `/${slug}`;
      const normalizedRoute = rawRoute.length > 1 ? rawRoute.replace(/\/+$/, "") : "/";
      const loc = `${origin}${normalizedRoute}`;
      if (seenLocs.has(loc)) continue;
      seenLocs.add(loc);
      const lastmod = toRealIsoDateOnly(page.lastPublishedAt || page.lastUpdated || page.updatedAt);
      entries.push({
        loc,
        ...(lastmod ? { lastmod } : {}),
        changefreq: page.isLegalPage ? "monthly" : "weekly",
        priority: slug === "about" || slug === "faq" || slug === "help" ? "0.7" : "0.4",
      });
    }
  } catch (err: any) {
    failedStages.push("cms_pages");
    console.warn("[SEO Sitemap] cms_pages optional lookup degraded:", err?.message || err);
  }

  let groupQueryFailed = false;

  // Core directory stage: Approved, active, non-hidden groups
  if (isDirectoryEnabled) {
    let rawGroups: Array<{ id: string; [key: string]: any }> = [];
    try {
      rawGroups = storage.queryApprovedGroups
        ? await storage.queryApprovedGroups()
        : await storage.listCollection("groups", 5000);
    } catch (err: any) {
      groupQueryFailed = true;
      failedStages.push("groups");
      console.warn("[SEO Sitemap] Group query failed:", err?.message || err);
    }

    if (groupQueryFailed) {
      return {
        xml: "",
        indexingDisabled: false,
        origin,
        urlCount: 0,
        groupQueryFailed: true,
        queryFailed: true,
        partialDegraded: false,
        failedStages,
      };
    }

    let disabledStateSet = new Set<string>();
    let disabledDistrictSet = new Set<string>();
    let disabledCitySet = new Set<string>();

    if (rawGroups.length > 0) {
      try {
        let locData: {
          states: Array<{ id: string; [key: string]: any }>;
          districts: Array<{ id: string; [key: string]: any }>;
          cities: Array<{ id: string; [key: string]: any }>;
        };
        if (storage.queryDisabledLocations) {
          locData = await storage.queryDisabledLocations();
        } else {
          const [states, districts, cities] = await Promise.all([
            storage.listCollection("states", 200),
            storage.listCollection("districts", 1500),
            storage.listCollection("cities", 3000),
          ]);
          locData = { states, districts, cities };
        }
        const builtSets = buildLocationDisabledSets(locData);
        disabledStateSet = builtSets.disabledStateSet;
        disabledDistrictSet = builtSets.disabledDistrictSet;
        disabledCitySet = builtSets.disabledCitySet;
      } catch (err: any) {
        failedStages.push("locations");
        console.warn("[SEO Sitemap] Location optional lookup degraded:", err?.message || err);
      }
    }

    const indexableGroups = rawGroups.filter((group) =>
      isApprovedPublicActiveGroup(group, disabledStateSet, disabledDistrictSet, disabledCitySet)
    );
    const fs: Record<string, any> = settings.filterSettings || {};

    // Optional stage: clean /category/:slug URLs (requires >= MIN_INDEXABLE_GROUPS approved active groups)
    if (fs.categoryFilterEnabled !== false) {
      try {
        const fetchedCategories = await storage.listCollection("categories", 200);
        const categories = fetchedCategories.length > 0 ? fetchedCategories : DEFAULT_CATEGORIES;
        for (const cat of categories) {
          if (cat.status === "disabled" || cat.enabled === false) continue;
          const slug = String(cat.slug || slugifySeoSegment(cat.name || "") || cat.id || "").trim();
          if (!slug) continue;

          const count = indexableGroups.filter((g) => groupMatchesCategory(g, cat)).length;
          if (
            !isTaxonomyLandingIndexable({
              approvedActiveGroupCount: count,
              filterEnabled: fs.categoryFilterEnabled !== false,
              directoryEnabled: isDirectoryEnabled,
              entityEnabled: true,
            })
          ) {
            continue;
          }

          const loc = `${origin}/category/${encodeURIComponent(slug)}`;
          if (seenLocs.has(loc)) continue;
          seenLocs.add(loc);
          const lastmod = toRealIsoDateOnly(cat.updatedAt);
          entries.push({
            loc,
            ...(lastmod ? { lastmod } : {}),
            changefreq: "weekly",
            priority: "0.8",
          });
        }
      } catch (err: any) {
        failedStages.push("categories");
        console.warn("[SEO Sitemap] Category optional lookup degraded:", err?.message || err);
      }
    }

    // Optional stage: clean /platform/:slug URLs (requires >= MIN_INDEXABLE_GROUPS)
    if (fs.platformFilterEnabled !== false) {
      try {
        const fetchedPlatforms = await storage.listCollection("platforms", 100);
        const platforms = fetchedPlatforms.length > 0 ? fetchedPlatforms : DEFAULT_PLATFORMS;
        for (const plat of platforms) {
          if (plat.status === "disabled" || plat.enabled === false) continue;
          const slug = String(plat.slug || slugifySeoSegment(plat.name || "") || plat.id || "").trim();
          if (!slug) continue;

          const count = indexableGroups.filter((g) => groupMatchesPlatform(g, plat)).length;
          if (
            !isTaxonomyLandingIndexable({
              approvedActiveGroupCount: count,
              filterEnabled: fs.platformFilterEnabled !== false,
              directoryEnabled: isDirectoryEnabled,
              entityEnabled: true,
            })
          ) {
            continue;
          }

          const loc = `${origin}/platform/${encodeURIComponent(slug)}`;
          if (seenLocs.has(loc)) continue;
          seenLocs.add(loc);
          const lastmod = toRealIsoDateOnly(plat.updatedAt);
          entries.push({
            loc,
            ...(lastmod ? { lastmod } : {}),
            changefreq: "weekly",
            priority: "0.8",
          });
        }
      } catch (err: any) {
        failedStages.push("platforms");
        console.warn("[SEO Sitemap] Platform optional lookup degraded:", err?.message || err);
      }
    }

    // Optional stage: clean /state/:slug and /district/:slug URLs (requires >= MIN_INDEXABLE_GROUPS)
    if (fs.stateFilterEnabled !== false || fs.districtFilterEnabled !== false) {
      try {
        const [fetchedStates, fetchedDistricts] = await Promise.all([
          fs.stateFilterEnabled !== false ? storage.listCollection("states", 200) : Promise.resolve([]),
          fs.districtFilterEnabled !== false ? storage.listCollection("districts", 1500) : Promise.resolve([]),
        ]);

        if (fs.stateFilterEnabled !== false) {
          const statesList = fetchedStates.length > 0 ? fetchedStates : DEFAULT_LOCATION_STATES;
          for (const st of statesList) {
            const stName = String(st.name || "").trim();
            if (
              st.enabled === false ||
              st.status === "disabled" ||
              (stName && disabledStateSet.has(stName.toLowerCase()))
            ) {
              continue;
            }
            const slug = String(st.slug || slugifySeoSegment(stName) || st.id || "").trim();
            if (!slug) continue;

            const count = indexableGroups.filter((g) => groupMatchesState(g, st)).length;
            if (
              !isTaxonomyLandingIndexable({
                approvedActiveGroupCount: count,
                filterEnabled: fs.stateFilterEnabled !== false,
                directoryEnabled: isDirectoryEnabled,
                entityEnabled: true,
              })
            ) {
              continue;
            }

            const loc = `${origin}/state/${encodeURIComponent(slug)}`;
            if (seenLocs.has(loc)) continue;
            seenLocs.add(loc);
            entries.push({
              loc,
              changefreq: "weekly",
              priority: "0.7",
            });
          }
        }

        if (fs.districtFilterEnabled !== false) {
          const districtsList =
            fetchedDistricts.length >= 50
              ? fetchedDistricts
              : (() => {
                  const map = new Map<string, any>();
                  for (const d of DEFAULT_LOCATION_DISTRICTS) {
                    map.set(`${d.stateName}:${d.name}`.toLowerCase(), d);
                  }
                  for (const d of fetchedDistricts) {
                    if (d.name) {
                      map.set(`${d.stateName || ""}:${d.name}`.toLowerCase(), d);
                    }
                  }
                  return Array.from(map.values());
                })();

          for (const dist of districtsList) {
            const dName = String(dist.name || "").trim();
            const dState = String(dist.stateName || "").trim();
            if (
              dist.enabled === false ||
              dist.status === "disabled" ||
              (dState && disabledStateSet.has(dState.toLowerCase())) ||
              (dName && disabledDistrictSet.has(`${dState}:${dName}`.toLowerCase()))
            ) {
              continue;
            }
            const slug = String(dist.slug || slugifySeoSegment(dName) || dist.id || "").trim();
            if (!slug) continue;

            const count = indexableGroups.filter((g) => groupMatchesDistrict(g, dist)).length;
            if (
              !isTaxonomyLandingIndexable({
                approvedActiveGroupCount: count,
                filterEnabled: fs.districtFilterEnabled !== false,
                directoryEnabled: isDirectoryEnabled,
                entityEnabled: true,
              })
            ) {
              continue;
            }

            const loc = `${origin}/district/${encodeURIComponent(slug)}`;
            if (seenLocs.has(loc)) continue;
            seenLocs.add(loc);
            entries.push({
              loc,
              changefreq: "weekly",
              priority: "0.7",
            });
          }
        }
      } catch (err: any) {
        failedStages.push("location_landings");
        console.warn("[SEO Sitemap] Location landing lookup degraded:", err?.message || err);
      }
    }

    for (const group of indexableGroups) {
      const id = String(group.id || "").trim();
      if (!id) continue;
      const loc = `${origin}/groups/${encodeURIComponent(id)}`;
      if (seenLocs.has(loc)) continue;
      seenLocs.add(loc);
      const lastmod = toRealIsoDateOnly(group.updatedAt || group.createdAt);
      entries.push({
        loc,
        ...(lastmod ? { lastmod } : {}),
        changefreq: "weekly",
        priority: group.featured ? "0.8" : "0.7",
      });
    }
  }

  const { xml, urlCount } = serializeSitemapEntries(entries);
  const partialDegraded = failedStages.length > 0;

  return {
    xml,
    indexingDisabled: false,
    origin,
    urlCount,
    groupQueryFailed: false,
    queryFailed: false,
    partialDegraded,
    failedStages,
  };
}

export async function buildDynamicSitemapXml(
  storage: SeoStorageAdapter,
  originOptions: Omit<Parameters<typeof resolveDynamicSeoOrigin>[0], "canonicalUrl">
): Promise<string> {
  const result = await buildDynamicSitemapResult(storage, originOptions);
  return result.xml;
}
