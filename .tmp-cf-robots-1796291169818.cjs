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

// artifacts/linkcloud/functions/robots.txt.ts
var robots_txt_exports = {};
__export(robots_txt_exports, {
  handleCfRobotsRequest: () => handleCfRobotsRequest,
  invalidateCfRobotsCache: () => invalidateCfRobotsCache,
  onRequestGet: () => onRequestGet,
  onRequestHead: () => onRequestHead,
  resetCfRobotsCacheForTests: () => resetCfRobotsCacheForTests
});
module.exports = __toCommonJS(robots_txt_exports);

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

// artifacts/linkcloud/src/lib/seo-builder.ts
var PRIVATE_DISALLOW_PATHS = [
  "/webmaster",
  "/webmaster/*",
  "/admin",
  "/admin/*",
  "/dashboard",
  "/dashboard/*",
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
  "/reset-password"
];
function resolveDynamicSeoOrigin(options) {
  return resolveActiveCanonicalOrigin({
    configuredCanonicalUrl: options.canonicalUrl,
    envOrigin: options.envOrigin,
    requestUrl: options.requestUrl,
    hostHeader: options.hostHeader,
    forwardedProto: options.forwardedProto
  }) || OFFICIAL_CANONICAL_ORIGIN;
}
function buildStaticRobotsResult(originOptions = {}) {
  const origin = resolveDynamicSeoOrigin(originOptions);
  return {
    txt: [
      "User-agent: *",
      "Allow: /",
      ...PRIVATE_DISALLOW_PATHS.map((p) => `Disallow: ${p}`),
      "",
      `Sitemap: ${origin}/sitemap.xml`,
      ""
    ].join("\n"),
    origin,
    indexingDisabled: false,
    settingsQueryFailed: false
  };
}

// artifacts/linkcloud/functions/robots.txt.ts
function invalidateCfRobotsCache() {
}
function resetCfRobotsCacheForTests() {
}
async function handleCfRobotsRequest(request, env = {}, _storageOverride) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }
  const hostHeader = request.headers.get("host");
  const envOrigin = env.APP_URL || env.VITE_APP_URL || null;
  const result = buildStaticRobotsResult({
    envOrigin,
    requestUrl: request.url,
    hostHeader,
    forwardedProto: request.headers.get("x-forwarded-proto")
  });
  return new Response(request.method === "HEAD" ? null : result.txt, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400"
    }
  });
}
async function onRequestGet(context) {
  return handleCfRobotsRequest(context.request, context.env);
}
async function onRequestHead(context) {
  return handleCfRobotsRequest(context.request, context.env);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  handleCfRobotsRequest,
  invalidateCfRobotsCache,
  onRequestGet,
  onRequestHead,
  resetCfRobotsCacheForTests
});
