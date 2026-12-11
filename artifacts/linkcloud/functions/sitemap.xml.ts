import type { Env } from "./api/email-change/_common";
import {
  firestoreGetDoc,
  firestoreListCollection,
  firestoreRunQueryField,
  firestoreRunQueryFieldPaginated,
} from "./api/email-change/_firestore";
import {
  buildDynamicSitemapResult,
  type DynamicSitemapResult,
  type SeoStorageAdapter,
} from "../src/lib/seo-builder";

const SEO_CACHE_TTL_MS = 10 * 60 * 1000;
const SEO_STALE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface SitemapCacheEntry {
  result: DynamicSitemapResult;
  expiresAt: number;
  staleUntil: number;
}

const isolateSitemapCache = new Map<string, SitemapCacheEntry>();
const inflightSitemap = new Map<string, Promise<DynamicSitemapResult>>();

export function invalidateCfSitemapCache(): void {
  isolateSitemapCache.clear();
  inflightSitemap.clear();
}

export function resetCfSitemapCacheForTests(): void {
  invalidateCfSitemapCache();
}

function getEdgeCache(): any | null {
  try {
    return (globalThis as any)?.caches?.default || null;
  } catch {
    return null;
  }
}

export async function purgeCfSitemapEdgeCache(requestUrl: string): Promise<void> {
  invalidateCfSitemapCache();
  const edgeCache = getEdgeCache();
  if (!edgeCache) return;
  try {
    const origin = new URL(requestUrl).origin;
    await Promise.all([
      edgeCache.delete(new Request(`${origin}/sitemap.xml`, { method: "GET" })),
      edgeCache.delete(new Request(`${origin}/__cache/sitemap-last-good.xml`, { method: "GET" })),
      edgeCache.delete(new Request(`${origin}/robots.txt`, { method: "GET" })),
    ]);
  } catch {
    // ignore edge cache purge errors
  }
}

export function isCompleteValidSitemapResult(result: DynamicSitemapResult): boolean {
  if (!result || result.queryFailed || result.groupQueryFailed) return false;
  if (result.indexingDisabled) return true;
  const trimmed = typeof result.xml === "string" ? result.xml.trim() : "";
  return trimmed.startsWith("<?xml") && trimmed.includes("<urlset") && trimmed.includes("</urlset>");
}

export function createCfSitemapStorage(env: Env): SeoStorageAdapter {
  const mergeUnique = (
    a: Array<{ id: string; [k: string]: any }>,
    b: Array<{ id: string; [k: string]: any }>
  ) => {
    const map = new Map<string, { id: string; [k: string]: any }>();
    for (const d of [...a, ...b]) {
      if (d?.id) map.set(d.id, d);
    }
    return Array.from(map.values());
  };

  return {
    getDoc: (path) => firestoreGetDoc(path, env),
    listCollection: (col, limit) => firestoreListCollection(col, env, limit),
    queryApprovedGroups: () =>
      firestoreRunQueryFieldPaginated("groups", "status", "approved", env, 1000, 45000),
    queryDisabledLocations: async () => {
      const [s1, s2, d1, d2, c1, c2] = await Promise.all([
        firestoreRunQueryField("states", "enabled", "EQUAL", false, env, 200),
        firestoreRunQueryField("states", "status", "EQUAL", "disabled", env, 200),
        firestoreRunQueryField("districts", "enabled", "EQUAL", false, env, 500),
        firestoreRunQueryField("districts", "status", "EQUAL", "disabled", env, 500),
        firestoreRunQueryField("cities", "enabled", "EQUAL", false, env, 500),
        firestoreRunQueryField("cities", "status", "EQUAL", "disabled", env, 500),
      ]);
      return {
        states: mergeUnique(s1, s2),
        districts: mergeUnique(d1, d2),
        cities: mergeUnique(c1, c2),
      };
    },
  };
}

export async function handleCfSitemapRequest(
  request: Request,
  env: Env,
  storageOverride?: SeoStorageAdapter
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const hostHeader = request.headers.get("host");
  const envOrigin = env.APP_URL || env.VITE_APP_URL || null;
  const cacheKey = `${hostHeader || ""}|${envOrigin || ""}`;
  const edgeCache = getEdgeCache();
  const reqOrigin = new URL(request.url).origin;
  const edgeReq = new Request(`${reqOrigin}/sitemap.xml`, { method: "GET" });
  const staleEdgeReq = new Request(`${reqOrigin}/__cache/sitemap-last-good.xml`, { method: "GET" });

  if (edgeCache && request.method === "GET") {
    try {
      const edgeHit = await edgeCache.match(edgeReq);
      if (edgeHit) return edgeHit;
    } catch {
      // ignore edge cache read failures
    }
  }

  const now = Date.now();
  const cached = isolateSitemapCache.get(cacheKey);
  let result: DynamicSitemapResult;
  let servedStaleFromEdge = false;

  if (cached && cached.expiresAt > now) {
    result = cached.result;
  } else {
    let pending = inflightSitemap.get(cacheKey);
    if (!pending) {
      pending = buildDynamicSitemapResult(storageOverride || createCfSitemapStorage(env), {
        envOrigin,
        requestUrl: request.url,
        hostHeader,
        forwardedProto: request.headers.get("x-forwarded-proto"),
      }).finally(() => {
        inflightSitemap.delete(cacheKey);
      });
      inflightSitemap.set(cacheKey, pending);
    }
    result = await pending;

    if (!isCompleteValidSitemapResult(result)) {
      if (
        cached &&
        cached.staleUntil > now &&
        isCompleteValidSitemapResult(cached.result) &&
        !cached.result.indexingDisabled
      ) {
        result = cached.result;
        servedStaleFromEdge = true;
      } else if (edgeCache) {
        try {
          const staleMatch = await edgeCache.match(staleEdgeReq);
          const staleXml = staleMatch ? await staleMatch.text() : "";
          if (
            staleXml.trim().startsWith("<?xml") &&
            staleXml.includes("<urlset") &&
            staleXml.includes("</urlset>")
          ) {
            result = {
              xml: staleXml,
              indexingDisabled: false,
              origin: result.origin || reqOrigin,
              urlCount: (staleXml.match(/<url>/g) || []).length,
              queryFailed: false,
              partialDegraded: true,
            };
            servedStaleFromEdge = true;
          }
        } catch {
          // ignore stale cache lookup failures
        }
      }

      if (!isCompleteValidSitemapResult(result)) {
        return new Response(
          request.method === "HEAD" ? null : "Sitemap temporarily unavailable.",
          {
            status: 503,
            headers: {
              "Content-Type": "text/plain; charset=utf-8",
              "Retry-After": "300",
              "Cache-Control": "no-store",
            },
          }
        );
      }
    } else if (!result.partialDegraded) {
      isolateSitemapCache.set(cacheKey, {
        result,
        expiresAt: now + SEO_CACHE_TTL_MS,
        staleUntil: now + SEO_STALE_MAX_AGE_MS,
      });
    }
  }

  if (result.indexingDisabled) {
    return new Response(
      request.method === "HEAD" ? null : "Sitemap unavailable while indexing is disabled.",
      {
        status: 404,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "X-Robots-Tag": "noindex, nofollow",
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const isDegradedOrStale = Boolean(result.partialDegraded || servedStaleFromEdge);
  const cacheControl = isDegradedOrStale
    ? "public, max-age=60, stale-while-revalidate=300"
    : "public, max-age=600, stale-while-revalidate=3600";

  const headers: Record<string, string> = {
    "Content-Type": "application/xml; charset=utf-8",
    "Cache-Control": cacheControl,
  };
  if (servedStaleFromEdge) {
    headers["X-Sitemap-Cache"] = "stale-if-error";
  } else if (result.partialDegraded && result.failedStages?.length) {
    headers["X-Sitemap-Degraded"] = result.failedStages.join(",");
  }

  const okResponse = new Response(request.method === "HEAD" ? null : result.xml, {
    status: 200,
    headers,
  });

  if (edgeCache && request.method === "GET" && !isDegradedOrStale) {
    try {
      await Promise.all([
        edgeCache.put(edgeReq, okResponse.clone()),
        edgeCache.put(
          staleEdgeReq,
          new Response(result.xml, {
            status: 200,
            headers: {
              "Content-Type": "application/xml; charset=utf-8",
              "Cache-Control": "public, max-age=86400",
            },
          })
        ),
      ]);
    } catch {
      // ignore edge cache write failures
    }
  }

  return okResponse;
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  return handleCfSitemapRequest(context.request, context.env);
}
