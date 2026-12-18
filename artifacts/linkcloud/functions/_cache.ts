/**
 * Non-route Cloudflare Pages Functions shared cache & invalidation helper.
 *
 * Underscore-prefixed so Cloudflare Pages Functions treats this file strictly as
 * an internal helper rather than compiling it as an HTTP route endpoint.
 * All route handlers MUST import invalidators statically from this module—never
 * via dynamic or static imports of sibling route files (e.g. robots.txt / sitemap.xml).
 *
 * Note on Cloudflare Cache API scoping:
 * `caches.default` and isolate `Map` entries are local to the single Cloudflare POP
 * (and isolate) handling the request. Invalidation clears the current isolate and
 * current POP immediately; other POPs converge via TTL expiry or versioned cache keys.
 */

import {
  CACHE_TTL_MS,
  EDGE_CACHE_KEYS,
  buildEdgeCacheInternalUrl,
} from "../src/lib/cache-policy";
import type { DynamicSitemapResult } from "../src/lib/seo-builder";

export interface TimedCacheValue<T> {
  value: T;
  expiresAt: number;
}

export interface SitemapCacheEntry {
  result: DynamicSitemapResult;
  expiresAt: number;
  staleUntil: number;
}

const memoryCache = new Map<string, TimedCacheValue<unknown>>();
export const isolateSitemapCache = new Map<string, SitemapCacheEntry>();
export const inflightSitemap = new Map<string, Promise<DynamicSitemapResult>>();

export function getCfEdgeCache(): Cache | null {
  try {
    const cachesObj = (globalThis as unknown as { caches?: { default?: Cache } })?.caches;
    return cachesObj?.default || null;
  } catch {
    return null;
  }
}

function safeOriginFromUrl(requestUrl?: string): string | null {
  if (!requestUrl) return null;
  try {
    return new URL(requestUrl).origin;
  } catch {
    return null;
  }
}

async function safeEdgeDelete(
  edgeCache: Cache | null,
  url: string,
  label: string
): Promise<boolean> {
  if (!edgeCache) return true;
  try {
    await edgeCache.delete(new Request(url, { method: "GET" }));
    return true;
  } catch (err: unknown) {
    // Log only target label and error name—never dump error bodies or request headers.
    const errName =
      err && typeof err === "object" && "name" in err && typeof (err as { name?: unknown }).name === "string"
        ? (err as { name: string }).name
        : "Error";
    console.warn(`[CF Cache] Non-fatal edge delete failure (${label}): ${errName}`);
    return false;
  }
}

export async function readCachedJson<T>(
  cacheKey: string,
  loader: () => Promise<T>,
  useCaches: boolean,
  ttlMs: number = CACHE_TTL_MS.EDGE_DATA,
  shouldCache?: (value: T) => boolean
): Promise<T> {
  if (!useCaches) {
    return loader();
  }

  const now = Date.now();
  const mem = memoryCache.get(cacheKey);
  if (mem && mem.expiresAt > now) {
    return mem.value as T;
  }

  const edgeCache = getCfEdgeCache();
  const edgeCacheReq = edgeCache
    ? new Request(buildEdgeCacheInternalUrl(cacheKey), { method: "GET" })
    : null;

  if (edgeCache && edgeCacheReq) {
    try {
      const hit = await edgeCache.match(edgeCacheReq);
      if (hit && hit.ok) {
        const parsed = (await hit.json()) as T;
        memoryCache.set(cacheKey, { value: parsed, expiresAt: now + ttlMs });
        return parsed;
      }
    } catch {
      // Treat edge cache read failure as a miss
    }
  }

  const value = await loader();
  if (!shouldCache || shouldCache(value)) {
    memoryCache.set(cacheKey, { value, expiresAt: now + ttlMs });

    if (edgeCache && edgeCacheReq) {
      try {
        const ttlSecs = Math.max(30, Math.floor(ttlMs / 1000));
        await edgeCache.put(
          edgeCacheReq,
          new Response(JSON.stringify(value), {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": `public, max-age=${ttlSecs}`,
            },
          })
        );
      } catch {
        // Ignore edge cache write failures
      }
    }
  }

  return value;
}

export function peekIsolateCacheValue<T>(cacheKey: string): T | null {
  const mem = memoryCache.get(cacheKey);
  if (!mem || mem.expiresAt <= Date.now()) return null;
  return mem.value as T;
}

export async function primeCachedJson<T>(
  cacheKey: string,
  value: T,
  ttlMs: number = CACHE_TTL_MS.EDGE_DATA
): Promise<void> {
  const now = Date.now();
  memoryCache.set(cacheKey, { value, expiresAt: now + ttlMs });
  const edgeCache = getCfEdgeCache();
  if (!edgeCache) return;
  try {
    const ttlSecs = Math.max(30, Math.floor(ttlMs / 1000));
    await edgeCache.put(
      new Request(buildEdgeCacheInternalUrl(cacheKey), { method: "GET" }),
      new Response(JSON.stringify(value), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": `public, max-age=${ttlSecs}`,
        },
      })
    );
  } catch {
    // Ignore edge cache write failures
  }
}

export function deleteIsolateCacheKey(cacheKey: string): void {
  memoryCache.delete(cacheKey);
}

export function deleteIsolateCachePrefix(prefix: string): string[] {
  const removed: string[] = [];
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix)) {
      memoryCache.delete(key);
      removed.push(key);
    }
  }
  return removed;
}

export async function invalidateCfEdgeCacheKeys(keys: string[]): Promise<void> {
  const edgeCache = getCfEdgeCache();
  const unique = Array.from(new Set(keys.filter(Boolean)));
  for (const key of unique) {
    memoryCache.delete(key);
  }
  if (!edgeCache || unique.length === 0) return;
  await Promise.allSettled(
    unique.map((key) => safeEdgeDelete(edgeCache, buildEdgeCacheInternalUrl(key), `key:${key}`))
  );
}

export function invalidateCfRobotsCache(): void {
  // /robots.txt is static and has no isolate map; edge deletion runs in purgeCfRobotsEdgeCache.
}

export function resetCfRobotsCacheForTests(): void {
  invalidateCfRobotsCache();
}

export async function purgeCfRobotsEdgeCache(requestUrl?: string): Promise<void> {
  invalidateCfRobotsCache();
  const origin = safeOriginFromUrl(requestUrl);
  if (!origin) return;
  await safeEdgeDelete(getCfEdgeCache(), `${origin}/robots.txt`, "route:/robots.txt");
}

export function invalidateCfSitemapCache(): void {
  isolateSitemapCache.clear();
  inflightSitemap.clear();
}

export function resetCfSitemapCacheForTests(): void {
  invalidateCfSitemapCache();
}

export async function purgeCfSitemapEdgeCache(requestUrl?: string): Promise<void> {
  invalidateCfSitemapCache();
  const origin = safeOriginFromUrl(requestUrl);
  if (!origin) return;
  const edgeCache = getCfEdgeCache();
  if (!edgeCache) return;
  await Promise.allSettled([
    safeEdgeDelete(edgeCache, `${origin}/sitemap.xml`, "route:/sitemap.xml"),
    safeEdgeDelete(
      edgeCache,
      `${origin}/__cache/sitemap-last-good.xml`,
      "route:/__cache/sitemap-last-good.xml"
    ),
    safeEdgeDelete(edgeCache, `${origin}/robots.txt`, "route:/robots.txt"),
  ]);
}

export async function invalidateCfDirectoryCaches(requestUrl?: string): Promise<void> {
  const removedHome = deleteIsolateCachePrefix(EDGE_CACHE_KEYS.DIR_SNAPSHOT_HOME_PREFIX);
  const removedDir = deleteIsolateCachePrefix(EDGE_CACHE_KEYS.DIR_SNAPSHOT_PREFIX);
  await Promise.allSettled([
    purgeCfSitemapEdgeCache(requestUrl),
    invalidateCfEdgeCacheKeys([
      EDGE_CACHE_KEYS.DIR_SNAPSHOT_HOME,
      EDGE_CACHE_KEYS.DIR_SNAPSHOT,
      EDGE_CACHE_KEYS.DISABLED_LOCATIONS,
      ...removedHome,
      ...removedDir,
    ]),
  ]);
}

export async function invalidateCfCmsCaches(
  requestUrl?: string,
  slug?: string | null
): Promise<void> {
  const cleanSlug = typeof slug === "string" ? slug.trim().toLowerCase() : "";
  const keysToClear = cleanSlug
    ? [EDGE_CACHE_KEYS.cmsPage(cleanSlug)]
    : deleteIsolateCachePrefix(EDGE_CACHE_KEYS.CMS_PAGE_PREFIX);
  await Promise.allSettled([
    purgeCfSitemapEdgeCache(requestUrl),
    invalidateCfEdgeCacheKeys(keysToClear),
  ]);
}

export async function invalidateCfSettingsCaches(requestUrl?: string): Promise<void> {
  invalidateCfRobotsCache();
  const removedHome = deleteIsolateCachePrefix(EDGE_CACHE_KEYS.DIR_SNAPSHOT_HOME_PREFIX);
  const removedDir = deleteIsolateCachePrefix(EDGE_CACHE_KEYS.DIR_SNAPSHOT_PREFIX);
  const origin = safeOriginFromUrl(requestUrl);
  const edgeCache = getCfEdgeCache();
  const tasks: Promise<unknown>[] = [
    purgeCfSitemapEdgeCache(requestUrl),
    invalidateCfEdgeCacheKeys([
      EDGE_CACHE_KEYS.SETTINGS_SITE,
      EDGE_CACHE_KEYS.DIR_SNAPSHOT_HOME,
      EDGE_CACHE_KEYS.DIR_SNAPSHOT,
      ...removedHome,
      ...removedDir,
    ]),
  ];
  if (origin && edgeCache) {
    tasks.push(
      safeEdgeDelete(
        edgeCache,
        `${origin}/api/public/site-settings`,
        "route:/api/public/site-settings"
      )
    );
  }
  await Promise.allSettled(tasks);
}

export function resetEdgeMiddlewareCachesForTests(): void {
  memoryCache.clear();
}

export function resetAllCfCachesForTests(): void {
  memoryCache.clear();
  isolateSitemapCache.clear();
  inflightSitemap.clear();
}
