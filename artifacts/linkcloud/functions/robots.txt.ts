import type { Env } from "./api/email-change/_common";
import { firestoreGetDoc, firestoreListCollection } from "./api/email-change/_firestore";
import {
  buildDynamicRobotsResult,
  type DynamicRobotsResult,
  type SeoStorageAdapter,
} from "../src/lib/seo-builder";

const SEO_CACHE_TTL_MS = 10 * 60 * 1000;
const SEO_STALE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface RobotsCacheEntry {
  result: DynamicRobotsResult;
  expiresAt: number;
  staleUntil: number;
}

const isolateRobotsCache = new Map<string, RobotsCacheEntry>();
const inflightRobots = new Map<string, Promise<DynamicRobotsResult>>();

export function invalidateCfRobotsCache(): void {
  isolateRobotsCache.clear();
  inflightRobots.clear();
}

export function resetCfRobotsCacheForTests(): void {
  invalidateCfRobotsCache();
}

function getEdgeCache(): any | null {
  try {
    return (globalThis as any)?.caches?.default || null;
  } catch {
    return null;
  }
}

export async function handleCfRobotsRequest(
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
  const edgeCache = storageOverride ? null : getEdgeCache();
  const edgeReq = new Request(request.url, { method: "GET" });

  if (edgeCache && request.method === "GET") {
    try {
      const edgeHit = await edgeCache.match(edgeReq);
      if (edgeHit) return edgeHit;
    } catch {
      // ignore edge cache read failures
    }
  }

  const now = Date.now();
  const cached = isolateRobotsCache.get(cacheKey);
  let result: DynamicRobotsResult;

  if (cached && cached.expiresAt > now) {
    result = cached.result;
  } else {
    let pending = inflightRobots.get(cacheKey);
    if (!pending) {
      const storage: SeoStorageAdapter = storageOverride || {
        getDoc: (path) => firestoreGetDoc(path, env),
        listCollection: (col, limit) => firestoreListCollection(col, env, limit),
      };
      pending = buildDynamicRobotsResult(storage, {
        envOrigin,
        requestUrl: request.url,
        hostHeader,
        forwardedProto: request.headers.get("x-forwarded-proto"),
      }).finally(() => {
        inflightRobots.delete(cacheKey);
      });
      inflightRobots.set(cacheKey, pending);
    }
    result = await pending;

    if (result.settingsQueryFailed) {
      if (cached && cached.staleUntil > now) {
        result = cached.result;
      } else {
        return new Response(
          request.method === "HEAD" ? null : "Robots configuration temporarily unavailable.",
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
    } else {
      isolateRobotsCache.set(cacheKey, {
        result,
        expiresAt: now + SEO_CACHE_TTL_MS,
        staleUntil: now + SEO_STALE_MAX_AGE_MS,
      });
    }
  }

  const okResponse = new Response(request.method === "HEAD" ? null : result.txt, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=600, stale-while-revalidate=3600",
    },
  });

  if (edgeCache && request.method === "GET") {
    try {
      await edgeCache.put(edgeReq, okResponse.clone());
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
  return handleCfRobotsRequest(context.request, context.env);
}
