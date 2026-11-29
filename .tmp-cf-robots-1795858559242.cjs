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
  onRequestGet: () => onRequestGet,
  resetCfRobotsCacheForTests: () => resetCfRobotsCacheForTests
});
module.exports = __toCommonJS(robots_txt_exports);

// artifacts/linkcloud/functions/api/email-change/_common.ts
function getServiceAccount(env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    return null;
  }
  try {
    return typeof env.FIREBASE_SERVICE_ACCOUNT_KEY === "string" ? JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_KEY) : env.FIREBASE_SERVICE_ACCOUNT_KEY;
  } catch (err) {
    console.error("[SERVICE ACCOUNT] Failed to parse JSON:", err);
    return null;
  }
}

// artifacts/linkcloud/functions/api/email-change/_firebase-admin.ts
var cachedAccessToken = null;
function base64UrlEncode(data) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function pemToArrayBuffer(pem) {
  const cleanPem = pem.replace(/-----BEGIN[ A-Z_-]+-----/g, "").replace(/-----END[ A-Z_-]+-----/g, "").replace(/\s+/g, "");
  const binary = atob(cleanPem);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
async function getGoogleAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1e3);
  if (cachedAccessToken && cachedAccessToken.expiresAt > now + 60) {
    return cachedAccessToken.token;
  }
  const header = { alg: "RS256", typ: "JWT" };
  const claim = {
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now
  };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedClaim = base64UrlEncode(JSON.stringify(claim));
  const unsignedToken = `${encodedHeader}.${encodedClaim}`;
  const keyBytes = pemToArrayBuffer(serviceAccount.private_key);
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    keyBytes.buffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signatureBuffer = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(unsignedToken)
  );
  const signature = base64UrlEncode(new Uint8Array(signatureBuffer));
  const signedJwt = `${unsignedToken}.${signature}`;
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: signedJwt
    })
  });
  if (!tokenRes.ok) {
    const text = await tokenRes.text();
    throw new Error(`Failed to acquire Google access token: ${tokenRes.status} ${text}`);
  }
  const tokenData = await tokenRes.json();
  cachedAccessToken = {
    token: tokenData.access_token,
    expiresAt: now + (tokenData.expires_in || 3600)
  };
  return cachedAccessToken.token;
}

// artifacts/linkcloud/functions/api/email-change/_firestore.ts
function getProjectId(env) {
  const sa = getServiceAccount(env);
  return sa?.project_id || env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || "linkcloud-5bb2f";
}
function fromFirestoreValue(valObj) {
  if (!valObj || typeof valObj !== "object") return void 0;
  if ("stringValue" in valObj) return valObj.stringValue;
  if ("integerValue" in valObj) return parseInt(valObj.integerValue, 10);
  if ("doubleValue" in valObj) return parseFloat(valObj.doubleValue);
  if ("booleanValue" in valObj) return valObj.booleanValue;
  if ("timestampValue" in valObj) return valObj.timestampValue;
  if ("nullValue" in valObj) return null;
  if ("mapValue" in valObj) return fromFirestoreFields(valObj.mapValue.fields);
  if ("arrayValue" in valObj) {
    const vals = Array.isArray(valObj.arrayValue?.values) ? valObj.arrayValue.values : [];
    return vals.map((item) => fromFirestoreValue(item));
  }
  return void 0;
}
function fromFirestoreFields(fields) {
  if (!fields) return {};
  const result = {};
  for (const [key, valObj] of Object.entries(fields)) {
    const converted = fromFirestoreValue(valObj);
    if (converted !== void 0) {
      result[key] = converted;
    }
  }
  return result;
}
function makeFirestoreHttpError(label, status, text) {
  const err = new Error(`${label} failed: ${status} ${text}`);
  err.status = status;
  return err;
}
async function firestoreGetDoc(path, env) {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers = {};
  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}`;
  const res = await fetch(url, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text();
    throw makeFirestoreHttpError(`Firestore GET ${path}`, res.status, text);
  }
  const docData = await res.json();
  const id = docData.name ? docData.name.split("/").pop() : path.split("/").pop();
  return { id, ...fromFirestoreFields(docData.fields) };
}
async function firestoreListCollection(collectionPath, env, maxDocs = 500) {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers = {};
  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }
  const collected = [];
  let pageToken = "";
  while (collected.length < maxDocs) {
    const batchSize = Math.min(300, maxDocs - collected.length);
    const qs = new URLSearchParams({ pageSize: String(batchSize) });
    if (pageToken) qs.set("pageToken", pageToken);
    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collectionPath}?${qs.toString()}`;
    const res = await fetch(url, { headers });
    if (res.status === 404) return collected;
    if (!res.ok) {
      const text = await res.text();
      throw makeFirestoreHttpError(`Firestore LIST ${collectionPath}`, res.status, text);
    }
    const data = await res.json();
    if (Array.isArray(data.documents) && data.documents.length > 0) {
      for (const docData of data.documents) {
        const id = docData.name ? String(docData.name).split("/").pop() || "" : "";
        collected.push({ id, ...fromFirestoreFields(docData.fields) });
      }
    }
    if (!data.nextPageToken || !Array.isArray(data.documents) || data.documents.length === 0) {
      break;
    }
    pageToken = data.nextPageToken;
  }
  return collected;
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
async function buildDynamicRobotsResult(storage, originOptions) {
  let settings = null;
  let settingsQueryFailed = false;
  try {
    settings = await storage.getDoc("settings/site");
  } catch (err) {
    settingsQueryFailed = true;
    console.warn("[SEO Robots] settings/site lookup failed:", err?.message || err);
  }
  const origin = resolveDynamicSeoOrigin({
    ...originOptions,
    canonicalUrl: settings?.canonicalUrl
  });
  if (settingsQueryFailed) {
    return {
      txt: "",
      origin,
      indexingDisabled: false,
      settingsQueryFailed: true
    };
  }
  if (settings?.allowIndexing === false || settings?.maintenanceMode === true) {
    return {
      txt: ["User-agent: *", "Disallow: /", ""].join("\n"),
      origin,
      indexingDisabled: true,
      settingsQueryFailed: false
    };
  }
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
var SEO_CACHE_TTL_MS = 10 * 60 * 1e3;
var SEO_STALE_MAX_AGE_MS = 24 * 60 * 60 * 1e3;
var isolateRobotsCache = /* @__PURE__ */ new Map();
var inflightRobots = /* @__PURE__ */ new Map();
function resetCfRobotsCacheForTests() {
  isolateRobotsCache.clear();
  inflightRobots.clear();
}
function getEdgeCache() {
  try {
    return globalThis?.caches?.default || null;
  } catch {
    return null;
  }
}
async function handleCfRobotsRequest(request, env, storageOverride) {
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
    }
  }
  const now = Date.now();
  const cached = isolateRobotsCache.get(cacheKey);
  let result;
  if (cached && cached.expiresAt > now) {
    result = cached.result;
  } else {
    let pending = inflightRobots.get(cacheKey);
    if (!pending) {
      const storage = storageOverride || {
        getDoc: (path) => firestoreGetDoc(path, env),
        listCollection: (col, limit) => firestoreListCollection(col, env, limit)
      };
      pending = buildDynamicRobotsResult(storage, {
        envOrigin,
        requestUrl: request.url,
        hostHeader,
        forwardedProto: request.headers.get("x-forwarded-proto")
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
              "Cache-Control": "no-store"
            }
          }
        );
      }
    } else {
      isolateRobotsCache.set(cacheKey, {
        result,
        expiresAt: now + SEO_CACHE_TTL_MS,
        staleUntil: now + SEO_STALE_MAX_AGE_MS
      });
    }
  }
  const okResponse = new Response(request.method === "HEAD" ? null : result.txt, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=600, stale-while-revalidate=3600"
    }
  });
  if (edgeCache && request.method === "GET") {
    try {
      await edgeCache.put(edgeReq, okResponse.clone());
    } catch {
    }
  }
  return okResponse;
}
async function onRequestGet(context) {
  return handleCfRobotsRequest(context.request, context.env);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  handleCfRobotsRequest,
  onRequestGet,
  resetCfRobotsCacheForTests
});
