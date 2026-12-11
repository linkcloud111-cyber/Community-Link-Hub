import type { Env } from "./api/email-change/_common";
import {
  buildStaticRobotsResult,
  type SeoStorageAdapter,
} from "../src/lib/seo-builder";

export function invalidateCfRobotsCache(): void {
  // No-op: /robots.txt is static and stateless with zero Firestore/edge-cache state
}

export function resetCfRobotsCacheForTests(): void {
  // No-op: preserved for backwards test compatibility
}

/**
 * Cloudflare Pages Function handler for /robots.txt (routed via _routes.json).
 * Guarantees HTTP 200 text/plain with zero Firebase/Firestore or sitemap dependencies.
 * Static public/robots.txt is also kept byte-synced in case static assets are served directly.
 */
export async function handleCfRobotsRequest(
  request: Request,
  env: Env = {},
  _storageOverride?: SeoStorageAdapter
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const hostHeader = request.headers.get("host");
  const envOrigin = env.APP_URL || env.VITE_APP_URL || null;
  const result = buildStaticRobotsResult({
    envOrigin,
    requestUrl: request.url,
    hostHeader,
    forwardedProto: request.headers.get("x-forwarded-proto"),
  });

  return new Response(request.method === "HEAD" ? null : result.txt, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  return handleCfRobotsRequest(context.request, context.env);
}

export async function onRequestHead(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  return handleCfRobotsRequest(context.request, context.env);
}
