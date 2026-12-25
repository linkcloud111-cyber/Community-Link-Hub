/**
 * Shared Origin-Allowlist CORS Helper (Cloudflare Pages Functions & Node Dev Server)
 * Replaces permissive `Access-Control-Allow-Origin: *` across authenticated and
 * submission endpoints with explicit `APP_URL` / loopback / same-origin checks.
 */

export const DEFAULT_PRODUCTION_ORIGIN = "https://community-link-hub.pages.dev";

export interface CorsEnvLike {
  APP_URL?: string;
  SITE_URL?: string;
  VITE_APP_URL?: string;
  [key: string]: any;
}

function readNodeEnv(key: string): string {
  try {
    if (typeof process !== "undefined" && process?.env?.[key]) {
      return String(process.env[key]).trim();
    }
  } catch {}
  return "";
}

function normalizeOrigin(raw: string | undefined | null): string {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "null") return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.origin;
  } catch {
    return "";
  }
}

export function isLoopbackOrigin(origin: string): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "[::1]")
    );
  } catch {
    return false;
  }
}

export function getPrimaryConfiguredOrigin(env?: CorsEnvLike): string {
  const candidates = [
    env?.APP_URL,
    env?.SITE_URL,
    env?.VITE_APP_URL,
    readNodeEnv("APP_URL"),
    readNodeEnv("SITE_URL"),
    readNodeEnv("VITE_APP_URL"),
  ];
  for (const c of candidates) {
    const origin = normalizeOrigin(c);
    if (origin) return origin;
  }
  return DEFAULT_PRODUCTION_ORIGIN;
}

export function getAllowedCorsOrigins(
  env?: CorsEnvLike,
  requestUrl?: string | null
): Set<string> {
  const allowed = new Set<string>([DEFAULT_PRODUCTION_ORIGIN]);
  const envCandidates = [
    env?.APP_URL,
    env?.SITE_URL,
    env?.VITE_APP_URL,
    readNodeEnv("APP_URL"),
    readNodeEnv("SITE_URL"),
    readNodeEnv("VITE_APP_URL"),
  ];
  for (const c of envCandidates) {
    const origin = normalizeOrigin(c);
    if (origin) allowed.add(origin);
  }
  const reqOrigin = normalizeOrigin(requestUrl);
  if (reqOrigin) {
    allowed.add(reqOrigin);
  }
  return allowed;
}

export function resolveAllowedCorsOrigin(
  requestOrigin?: string | null,
  env?: CorsEnvLike,
  requestUrl?: string | null
): string {
  const normalizedReqOrigin = normalizeOrigin(requestOrigin);
  if (normalizedReqOrigin) {
    if (isLoopbackOrigin(normalizedReqOrigin)) {
      const reqUrlOrigin = normalizeOrigin(requestUrl);
      const primaryOrigin = getPrimaryConfiguredOrigin(env);
      if (isLoopbackOrigin(reqUrlOrigin) || isLoopbackOrigin(primaryOrigin)) {
        return normalizedReqOrigin;
      }
      return primaryOrigin;
    }
    const allowed = getAllowedCorsOrigins(env, requestUrl);
    if (allowed.has(normalizedReqOrigin)) {
      return normalizedReqOrigin;
    }
    // Disallow untrusted cross-origin caller by returning canonical primary origin
    return getPrimaryConfiguredOrigin(env);
  }

  // Same-origin / server-to-server request without an Origin header
  const reqUrlOrigin = normalizeOrigin(requestUrl);
  if (reqUrlOrigin && (isLoopbackOrigin(reqUrlOrigin) || getAllowedCorsOrigins(env, requestUrl).has(reqUrlOrigin))) {
    return reqUrlOrigin;
  }
  return getPrimaryConfiguredOrigin(env);
}

export function buildCorsHeaders(opts?: {
  requestOrigin?: string | null;
  requestUrl?: string | null;
  env?: CorsEnvLike;
  methods?: string;
  allowHeaders?: string;
}): Record<string, string> {
  const allowOrigin = resolveAllowedCorsOrigin(
    opts?.requestOrigin,
    opts?.env,
    opts?.requestUrl
  );
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": opts?.methods || "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": opts?.allowHeaders || "Content-Type, Authorization",
    Vary: "Origin",
  };
}
