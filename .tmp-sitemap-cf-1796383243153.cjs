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

// artifacts/linkcloud/functions/sitemap.xml.ts
var sitemap_xml_exports = {};
__export(sitemap_xml_exports, {
  createCfSitemapStorage: () => createCfSitemapStorage,
  handleCfSitemapRequest: () => handleCfSitemapRequest,
  invalidateCfSitemapCache: () => invalidateCfSitemapCache,
  isCompleteValidSitemapResult: () => isCompleteValidSitemapResult,
  onRequestGet: () => onRequestGet,
  purgeCfSitemapEdgeCache: () => purgeCfSitemapEdgeCache,
  resetCfSitemapCacheForTests: () => resetCfSitemapCacheForTests
});
module.exports = __toCommonJS(sitemap_xml_exports);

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
async function firestoreRunQueryField(collectionId, fieldPath, op, value, env, limit = 10) {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers = {
    "Content-Type": "application/json"
  };
  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }
  const filterValue = op === "IN" ? {
    arrayValue: {
      values: (Array.isArray(value) ? value : [value]).slice(0, 10).map((v) => ({
        stringValue: String(v)
      }))
    }
  } : typeof value === "boolean" ? { booleanValue: value } : { stringValue: String(value) };
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`;
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op,
            value: filterValue
          }
        },
        limit
      }
    })
  });
  if (!res.ok) {
    const text = await res.text();
    throw makeFirestoreHttpError(`Firestore runQuery ${collectionId}`, res.status, text);
  }
  const rows = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows.filter((row) => row && row.document).map((row) => {
    const docData = row.document;
    const id = docData.name ? String(docData.name).split("/").pop() || "" : "";
    return { id, ...fromFirestoreFields(docData.fields) };
  });
}
async function firestoreRunQueryFieldPaginated(collectionId, fieldPath, value, env, batchSize = 1e3, maxDocs = 45e3) {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers = {
    "Content-Type": "application/json"
  };
  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }
  const filterValue = typeof value === "boolean" ? { booleanValue: value } : { stringValue: String(value) };
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`;
  const collected = [];
  let cursorDocName = null;
  while (collected.length < maxDocs) {
    const pageLimit = Math.min(batchSize, maxDocs - collected.length);
    const structuredQuery = {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath },
          op: "EQUAL",
          value: filterValue
        }
      },
      orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
      limit: pageLimit
    };
    if (cursorDocName) {
      structuredQuery.startAt = {
        values: [{ referenceValue: cursorDocName }],
        before: false
      };
    }
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ structuredQuery })
    });
    if (!res.ok) {
      const text = await res.text();
      throw makeFirestoreHttpError(`Firestore paginated runQuery ${collectionId}`, res.status, text);
    }
    const rows = await res.json();
    if (!Array.isArray(rows)) break;
    const docs = rows.filter((row) => row && row.document);
    if (docs.length === 0) break;
    for (const row of docs) {
      const docData = row.document;
      const id = docData.name ? String(docData.name).split("/").pop() || "" : "";
      collected.push({ id, ...fromFirestoreFields(docData.fields) });
      cursorDocName = docData.name || null;
    }
    if (docs.length < pageLimit || !cursorDocName) {
      break;
    }
  }
  return collected;
}

// artifacts/linkcloud/src/lib/cms-schema.ts
var CMS_PAGE_DEFAULT_ORDER = {
  about: 1,
  faq: 2,
  help: 3,
  privacy: 4,
  terms: 5,
  dmca: 6,
  disclaimer: 7
};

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
function slugifyCategory(text) {
  return (text || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function escapeXml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function resolveDynamicSeoOrigin(options) {
  return resolveActiveCanonicalOrigin({
    configuredCanonicalUrl: options.canonicalUrl,
    envOrigin: options.envOrigin,
    requestUrl: options.requestUrl,
    hostHeader: options.hostHeader,
    forwardedProto: options.forwardedProto
  }) || OFFICIAL_CANONICAL_ORIGIN;
}
function toIsoDateOnly(val) {
  try {
    if (!val) return (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
    if (typeof val?.toDate === "function") {
      return val.toDate().toISOString().split("T")[0];
    }
    if (typeof val?.seconds === "number") {
      return new Date(val.seconds * 1e3).toISOString().split("T")[0];
    }
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
      return d.toISOString().split("T")[0];
    }
  } catch {
  }
  return (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
}
function isApprovedPublicActiveGroup(group, disabledStateSet, disabledDistrictSet, disabledCitySet) {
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
function groupMatchesCategory(group, cat) {
  const targets = new Set(
    [cat.id, cat.slug, cat.name, slugifyCategory(cat.name || "")].filter((v) => typeof v === "string" && v.trim().length > 0).map((v) => v.trim().toLowerCase())
  );
  if (targets.size === 0) return false;
  const gCatId = String(group.categoryId || "").trim().toLowerCase();
  const gCatName = String(group.categoryName || "").trim().toLowerCase();
  const gCatSlug = slugifyCategory(gCatName);
  const gCategory = String(group.category || "").trim().toLowerCase();
  return Boolean(gCatId) && targets.has(gCatId) || Boolean(gCatName) && targets.has(gCatName) || Boolean(gCatSlug) && targets.has(gCatSlug) || Boolean(gCategory) && targets.has(gCategory);
}
async function buildDynamicSitemapResult(storage, originOptions) {
  const failedStages = [];
  let settings = null;
  try {
    settings = await storage.getDoc("settings/site");
  } catch (err) {
    failedStages.push("settings");
    console.warn("[SEO Sitemap] settings/site lookup failed:", err?.message || err);
  }
  const origin = resolveDynamicSeoOrigin({
    ...originOptions,
    canonicalUrl: settings?.canonicalUrl
  });
  if (failedStages.includes("settings")) {
    return {
      xml: "",
      indexingDisabled: false,
      origin,
      urlCount: 0,
      groupQueryFailed: false,
      queryFailed: true,
      failedStages
    };
  }
  if (settings?.allowIndexing === false || settings?.maintenanceMode === true) {
    return {
      xml: "",
      indexingDisabled: true,
      origin,
      urlCount: 0,
      groupQueryFailed: false,
      queryFailed: false,
      failedStages: []
    };
  }
  const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
  const entries = [
    { loc: `${origin}/`, lastmod: today, changefreq: "daily", priority: "1.0" }
  ];
  const isDirectoryEnabled = settings?.publicDirectoryEnabled !== false && settings?.enableGroupDirectory !== false;
  const isContactEnabled = settings?.contactFormEnabled !== false && settings?.enableContactPage !== false;
  const isComplaintEnabled = settings?.complaintSystemEnabled !== false && settings?.enableComplaintPage !== false;
  if (isDirectoryEnabled) {
    entries.push({ loc: `${origin}/groups`, lastmod: today, changefreq: "daily", priority: "0.9" });
  }
  if (isContactEnabled) {
    entries.push({ loc: `${origin}/contact`, lastmod: today, changefreq: "monthly", priority: "0.6" });
  }
  if (isComplaintEnabled) {
    entries.push({ loc: `${origin}/complaint`, lastmod: today, changefreq: "monthly", priority: "0.5" });
  }
  const seenLocs = new Set(entries.map((e) => e.loc));
  try {
    const cmsPages = await storage.listCollection("cms_pages", 60);
    const publishedPages = cmsPages.filter((page) => {
      const slug = String(page.slug || page.id || "").trim();
      if (!slug) return false;
      if (page.status !== "published") return false;
      if (page.enabled === false) return false;
      if (page.publicVisible === false) return false;
      if (page.seo?.noIndex === true || page.robotsNoIndex === true) return false;
      return true;
    }).sort((a, b) => {
      const oa = typeof a.displayOrder === "number" ? a.displayOrder : CMS_PAGE_DEFAULT_ORDER[a.slug] ?? 99;
      const ob = typeof b.displayOrder === "number" ? b.displayOrder : CMS_PAGE_DEFAULT_ORDER[b.slug] ?? 99;
      return oa - ob;
    });
    for (const page of publishedPages) {
      const slug = String(page.slug || page.id).trim();
      const rawRoute = typeof page.route === "string" && page.route.startsWith("/") ? page.route : `/${slug}`;
      const loc = `${origin}${rawRoute}`;
      if (seenLocs.has(loc)) continue;
      seenLocs.add(loc);
      entries.push({
        loc,
        lastmod: toIsoDateOnly(page.lastPublishedAt || page.lastUpdated || page.updatedAt),
        changefreq: page.isLegalPage ? "monthly" : "weekly",
        priority: slug === "about" || slug === "faq" || slug === "help" ? "0.7" : "0.4"
      });
    }
  } catch (err) {
    failedStages.push("cms_pages");
    console.warn("[SEO Sitemap] cms_pages lookup failed:", err?.message || err);
  }
  let groupQueryFailed = false;
  if (isDirectoryEnabled) {
    const disabledStateSet = /* @__PURE__ */ new Set();
    const disabledDistrictSet = /* @__PURE__ */ new Set();
    const disabledCitySet = /* @__PURE__ */ new Set();
    let rawGroups = [];
    try {
      rawGroups = storage.queryApprovedGroups ? await storage.queryApprovedGroups() : await storage.listCollection("groups", 5e3);
    } catch (err) {
      groupQueryFailed = true;
      failedStages.push("groups");
      console.warn("[SEO Sitemap] Group query failed:", err?.message || err);
    }
    if (rawGroups.length > 0 && !groupQueryFailed) {
      try {
        let locData;
        if (storage.queryDisabledLocations) {
          locData = await storage.queryDisabledLocations();
        } else {
          const [states, districts, cities] = await Promise.all([
            storage.listCollection("states", 200),
            storage.listCollection("districts", 1500),
            storage.listCollection("cities", 3e3)
          ]);
          locData = { states, districts, cities };
        }
        for (const s of locData.states) {
          if ((s.enabled === false || s.status === "disabled") && s.name) {
            disabledStateSet.add(String(s.name).trim().toLowerCase());
          }
        }
        for (const d of locData.districts) {
          if ((d.enabled === false || d.status === "disabled") && d.name) {
            disabledDistrictSet.add(
              `${String(d.stateName || "").trim()}:${String(d.name).trim()}`.toLowerCase()
            );
          }
        }
        for (const c of locData.cities) {
          if ((c.enabled === false || c.status === "disabled") && c.name) {
            disabledCitySet.add(
              `${String(c.stateName || "").trim()}:${String(c.name).trim()}`.toLowerCase()
            );
          }
        }
      } catch (err) {
        failedStages.push("locations");
        console.warn("[SEO Sitemap] Location filter check failed:", err?.message || err);
      }
    }
    const indexableGroups = rawGroups.filter(
      (group) => isApprovedPublicActiveGroup(group, disabledStateSet, disabledDistrictSet, disabledCitySet)
    );
    if (!groupQueryFailed) {
      try {
        const categories = await storage.listCollection("categories", 200);
        for (const cat of categories) {
          if (cat.status === "disabled" || cat.enabled === false) continue;
          const key = String(cat.slug || cat.id || "").trim();
          if (!key) continue;
          const hasIndexableGroups = indexableGroups.some((g) => groupMatchesCategory(g, cat));
          if (!hasIndexableGroups) continue;
          const loc = `${origin}/groups?category=${encodeURIComponent(key)}`;
          if (seenLocs.has(loc)) continue;
          seenLocs.add(loc);
          entries.push({
            loc,
            lastmod: toIsoDateOnly(cat.updatedAt),
            changefreq: "weekly",
            priority: "0.8"
          });
        }
      } catch (err) {
        failedStages.push("categories");
        console.warn("[SEO Sitemap] Category lookup failed:", err?.message || err);
      }
      for (const group of indexableGroups) {
        const id = String(group.id || "").trim();
        if (!id) continue;
        const loc = `${origin}/groups/${encodeURIComponent(id)}`;
        if (seenLocs.has(loc)) continue;
        seenLocs.add(loc);
        entries.push({
          loc,
          lastmod: toIsoDateOnly(group.updatedAt || group.createdAt),
          changefreq: "weekly",
          priority: group.featured ? "0.8" : "0.7"
        });
      }
    }
  }
  const queryFailed = failedStages.length > 0;
  if (queryFailed) {
    return {
      xml: "",
      indexingDisabled: false,
      origin,
      urlCount: 0,
      groupQueryFailed,
      queryFailed: true,
      failedStages
    };
  }
  const cappedEntries = entries.slice(0, 5e4);
  const urlNodes = cappedEntries.map(
    (entry) => `  <url>
    <loc>${escapeXml(entry.loc)}</loc>
` + (entry.lastmod ? `    <lastmod>${escapeXml(entry.lastmod)}</lastmod>
` : "") + (entry.changefreq ? `    <changefreq>${entry.changefreq}</changefreq>
` : "") + (entry.priority ? `    <priority>${entry.priority}</priority>
` : "") + `  </url>`
  ).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlNodes}
</urlset>
`;
  return {
    xml,
    indexingDisabled: false,
    origin,
    urlCount: cappedEntries.length,
    groupQueryFailed: false,
    queryFailed: false,
    failedStages: []
  };
}

// artifacts/linkcloud/functions/sitemap.xml.ts
var SEO_CACHE_TTL_MS = 10 * 60 * 1e3;
var SEO_STALE_MAX_AGE_MS = 24 * 60 * 60 * 1e3;
var isolateSitemapCache = /* @__PURE__ */ new Map();
var inflightSitemap = /* @__PURE__ */ new Map();
function invalidateCfSitemapCache() {
  isolateSitemapCache.clear();
  inflightSitemap.clear();
}
function resetCfSitemapCacheForTests() {
  invalidateCfSitemapCache();
}
function getEdgeCache() {
  try {
    return globalThis?.caches?.default || null;
  } catch {
    return null;
  }
}
async function purgeCfSitemapEdgeCache(requestUrl) {
  invalidateCfSitemapCache();
  const edgeCache = getEdgeCache();
  if (!edgeCache) return;
  try {
    const origin = new URL(requestUrl).origin;
    await Promise.all([
      edgeCache.delete(new Request(`${origin}/sitemap.xml`, { method: "GET" })),
      edgeCache.delete(new Request(`${origin}/robots.txt`, { method: "GET" }))
    ]);
  } catch {
  }
}
function isCompleteValidSitemapResult(result) {
  if (!result || result.queryFailed || result.groupQueryFailed) return false;
  if (result.indexingDisabled) return true;
  const trimmed = typeof result.xml === "string" ? result.xml.trim() : "";
  return trimmed.startsWith("<?xml") && trimmed.includes("<urlset") && trimmed.includes("</urlset>");
}
function createCfSitemapStorage(env) {
  const mergeUnique = (a, b) => {
    const map = /* @__PURE__ */ new Map();
    for (const d of [...a, ...b]) {
      if (d?.id) map.set(d.id, d);
    }
    return Array.from(map.values());
  };
  return {
    getDoc: (path) => firestoreGetDoc(path, env),
    listCollection: (col, limit) => firestoreListCollection(col, env, limit),
    queryApprovedGroups: () => firestoreRunQueryFieldPaginated("groups", "status", "approved", env, 1e3, 45e3),
    queryDisabledLocations: async () => {
      const [s1, s2, d1, d2, c1, c2] = await Promise.all([
        firestoreRunQueryField("states", "enabled", "EQUAL", false, env, 200),
        firestoreRunQueryField("states", "status", "EQUAL", "disabled", env, 200),
        firestoreRunQueryField("districts", "enabled", "EQUAL", false, env, 500),
        firestoreRunQueryField("districts", "status", "EQUAL", "disabled", env, 500),
        firestoreRunQueryField("cities", "enabled", "EQUAL", false, env, 500),
        firestoreRunQueryField("cities", "status", "EQUAL", "disabled", env, 500)
      ]);
      return {
        states: mergeUnique(s1, s2),
        districts: mergeUnique(d1, d2),
        cities: mergeUnique(c1, c2)
      };
    }
  };
}
async function handleCfSitemapRequest(request, env, storageOverride) {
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
  const cached = isolateSitemapCache.get(cacheKey);
  let result;
  if (cached && cached.expiresAt > now) {
    result = cached.result;
  } else {
    let pending = inflightSitemap.get(cacheKey);
    if (!pending) {
      pending = buildDynamicSitemapResult(storageOverride || createCfSitemapStorage(env), {
        envOrigin,
        requestUrl: request.url,
        hostHeader,
        forwardedProto: request.headers.get("x-forwarded-proto")
      }).finally(() => {
        inflightSitemap.delete(cacheKey);
      });
      inflightSitemap.set(cacheKey, pending);
    }
    result = await pending;
    if (!isCompleteValidSitemapResult(result)) {
      if (cached && cached.staleUntil > now && isCompleteValidSitemapResult(cached.result)) {
        result = cached.result;
      } else {
        return new Response(
          request.method === "HEAD" ? null : "Sitemap temporarily unavailable.",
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
      isolateSitemapCache.set(cacheKey, {
        result,
        expiresAt: now + SEO_CACHE_TTL_MS,
        staleUntil: now + SEO_STALE_MAX_AGE_MS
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
          "Cache-Control": "no-store"
        }
      }
    );
  }
  const okResponse = new Response(request.method === "HEAD" ? null : result.xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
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
  return handleCfSitemapRequest(context.request, context.env);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  createCfSitemapStorage,
  handleCfSitemapRequest,
  invalidateCfSitemapCache,
  isCompleteValidSitemapResult,
  onRequestGet,
  purgeCfSitemapEdgeCache,
  resetCfSitemapCacheForTests
});
