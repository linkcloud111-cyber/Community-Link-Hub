/**
 * Single source of truth for HTTP and edge cache TTLs and internal edge cache keys
 * shared across Cloudflare Pages Functions and the Node.js dev/server runtime.
 *
 * Keep this module strictly free of database/SDK imports so stateless routes
 * such as /robots.txt can import it without pulling in external clients.
 */

export const CACHE_TTL_SECONDS = {
  /** /robots.txt browser & CDN fresh lifetime (5 minutes). */
  ROBOTS_MAX_AGE: 300,
  /** /robots.txt stale-while-revalidate window (15 minutes). */
  ROBOTS_SWR: 900,
  /** /sitemap.xml fresh lifetime (10 minutes). */
  SITEMAP_MAX_AGE: 600,
  /** /sitemap.xml stale-while-revalidate window (1 hour). */
  SITEMAP_SWR: 3600,
  /** /sitemap.xml last-known-good stale-if-error retention (24 hours). */
  SITEMAP_STALE_MAX_AGE: 24 * 60 * 60,
  /** /sitemap.xml degraded/partial response max-age (1 minute). */
  SITEMAP_DEGRADED_MAX_AGE: 60,
  /** /sitemap.xml degraded/partial SWR window (5 minutes). */
  SITEMAP_DEGRADED_SWR: 300,
  /** Edge middleware settings/site cache lifetime (1 minute). */
  EDGE_SETTINGS_MAX_AGE: 60,
  /** Edge middleware directory/CMS/location snapshot cache lifetime (5 minutes). */
  EDGE_DATA_MAX_AGE: 300,
  /** /api/public/site-settings HTTP max-age (1 minute). */
  PUBLIC_SETTINGS_MAX_AGE: 60,
  /** /api/public/site-settings SWR window (5 minutes). */
  PUBLIC_SETTINGS_SWR: 300,
} as const;

export const CACHE_TTL_MS = {
  SITEMAP: CACHE_TTL_SECONDS.SITEMAP_MAX_AGE * 1000,
  SITEMAP_STALE: CACHE_TTL_SECONDS.SITEMAP_STALE_MAX_AGE * 1000,
  EDGE_SETTINGS: CACHE_TTL_SECONDS.EDGE_SETTINGS_MAX_AGE * 1000,
  EDGE_DATA: CACHE_TTL_SECONDS.EDGE_DATA_MAX_AGE * 1000,
} as const;

export const CACHE_CONTROL_HEADERS = {
  ROBOTS: `public, max-age=${CACHE_TTL_SECONDS.ROBOTS_MAX_AGE}, stale-while-revalidate=${CACHE_TTL_SECONDS.ROBOTS_SWR}`,
  SITEMAP: `public, max-age=${CACHE_TTL_SECONDS.SITEMAP_MAX_AGE}, stale-while-revalidate=${CACHE_TTL_SECONDS.SITEMAP_SWR}`,
  SITEMAP_DEGRADED: `public, max-age=${CACHE_TTL_SECONDS.SITEMAP_DEGRADED_MAX_AGE}, stale-while-revalidate=${CACHE_TTL_SECONDS.SITEMAP_DEGRADED_SWR}`,
  SITEMAP_STALE_STORE: `public, max-age=${CACHE_TTL_SECONDS.SITEMAP_STALE_MAX_AGE}`,
  PUBLIC_SETTINGS: `public, max-age=${CACHE_TTL_SECONDS.PUBLIC_SETTINGS_MAX_AGE}, stale-while-revalidate=${CACHE_TTL_SECONDS.PUBLIC_SETTINGS_SWR}`,
  NO_STORE: "no-store",
} as const;

export const EDGE_CACHE_KEYS = {
  SETTINGS_SITE: "settings:site:v2",
  DIR_SNAPSHOT_HOME: "dir:snapshot:home:v4",
  DIR_SNAPSHOT_HOME_PREFIX: "dir:snapshot:home:",
  DIR_SNAPSHOT: "dir:snapshot:v4",
  DIR_SNAPSHOT_PREFIX: "dir:snapshot:",
  DISABLED_LOCATIONS: "loc:disabled:v1",
  CMS_PAGE_PREFIX: "cms:page:",
  cmsPage: (slug: string): string => `cms:page:${slug}`,
  dirSnapshotHomeVersioned: (version?: string | null): string =>
    version ? `dir:snapshot:home:v4:${version}` : "dir:snapshot:home:v4",
  dirSnapshotVersioned: (version?: string | null): string =>
    version ? `dir:snapshot:v4:${version}` : "dir:snapshot:v4",
} as const;

export const EDGE_CACHE_INTERNAL_ORIGIN = "https://__lc-edge-cache.local";

export function buildEdgeCacheInternalUrl(cacheKey: string): string {
  return `${EDGE_CACHE_INTERNAL_ORIGIN}/${encodeURIComponent(cacheKey)}`;
}
