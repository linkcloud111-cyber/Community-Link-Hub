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

// artifacts/linkcloud/src/server/seo-endpoints.ts
var seo_endpoints_exports = {};
__export(seo_endpoints_exports, {
  buildDynamicRobotsResult: () => buildDynamicRobotsResult,
  buildDynamicRobotsTxt: () => buildDynamicRobotsTxt,
  buildDynamicSitemapResult: () => buildDynamicSitemapResult,
  buildDynamicSitemapXml: () => buildDynamicSitemapXml,
  handleDynamicRobotsRequest: () => handleDynamicRobotsRequest,
  handleDynamicSitemapRequest: () => handleDynamicSitemapRequest,
  resetNodeSeoCachesForTests: () => resetNodeSeoCachesForTests,
  resolveDynamicSeoOrigin: () => resolveDynamicSeoOrigin
});
module.exports = __toCommonJS(seo_endpoints_exports);
var import_firestore2 = require("firebase-admin/firestore");

// artifacts/linkcloud/src/server/admin-api.ts
var import_app = require("firebase-admin/app");
var import_auth = require("firebase-admin/auth");
var import_firestore = require("firebase-admin/firestore");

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

// artifacts/linkcloud/src/server/admin-api.ts
var adminApp = null;
function getFirebaseAdminApp() {
  if (adminApp) return adminApp;
  const existingApps = (0, import_app.getApps)();
  if (existingApps.length > 0 && existingApps[0]) {
    adminApp = existingApps[0];
    return adminApp;
  }
  try {
    const projectId = process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || "linkcloud-5bb2f";
    let credential;
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      try {
        const sa = typeof process.env.FIREBASE_SERVICE_ACCOUNT_KEY === "string" ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY) : process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
        credential = (0, import_app.cert)(sa);
      } catch (saErr) {
        console.warn("[Firebase Admin SDK] Could not parse FIREBASE_SERVICE_ACCOUNT_KEY:", saErr);
      }
    }
    adminApp = (0, import_app.initializeApp)({
      projectId,
      ...credential ? { credential } : {}
    });
    return adminApp;
  } catch (err) {
    console.warn("[Firebase Admin SDK] Initialization notice:", err);
    return null;
  }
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
async function buildDynamicRobotsTxt(storage, originOptions) {
  const res = await buildDynamicRobotsResult(storage, originOptions);
  return res.txt;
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
async function buildDynamicSitemapXml(storage, originOptions) {
  const result = await buildDynamicSitemapResult(storage, originOptions);
  return result.xml;
}

// artifacts/linkcloud/firebase-applet-config.json
var firebase_applet_config_default = {
  apiKey: "AIzaSyDUsh9Q9XNmcRrrK1779uSnaMZ7Oi87qc0",
  authDomain: "linkcloud-5bb2f.firebaseapp.com",
  projectId: "linkcloud-5bb2f",
  storageBucket: "linkcloud-5bb2f.firebasestorage.app",
  messagingSenderId: "193107942566",
  appId: "1:193107942566:web:38b181294ea887b8406867",
  firestoreDatabaseId: "(default)"
};

// artifacts/linkcloud/src/server/seo-endpoints.ts
function parseRestFirestoreValue(valObj) {
  if (!valObj || typeof valObj !== "object") return void 0;
  if ("stringValue" in valObj) return valObj.stringValue;
  if ("integerValue" in valObj) return parseInt(valObj.integerValue, 10);
  if ("doubleValue" in valObj) return parseFloat(valObj.doubleValue);
  if ("booleanValue" in valObj) return valObj.booleanValue;
  if ("timestampValue" in valObj) return valObj.timestampValue;
  if ("nullValue" in valObj) return null;
  if ("mapValue" in valObj) return parseRestFirestoreFields(valObj.mapValue.fields);
  if ("arrayValue" in valObj) {
    const vals = Array.isArray(valObj.arrayValue?.values) ? valObj.arrayValue.values : [];
    return vals.map((item) => parseRestFirestoreValue(item));
  }
  return void 0;
}
function parseRestFirestoreFields(fields) {
  if (!fields) return {};
  const result = {};
  for (const [key, valObj] of Object.entries(fields)) {
    const converted = parseRestFirestoreValue(valObj);
    if (converted !== void 0) result[key] = converted;
  }
  return result;
}
async function runRestFieldQuery(base, collectionId, fieldPath, value, limit = 500) {
  const res = await fetch(`${base}:runQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: "EQUAL",
            value: typeof value === "boolean" ? { booleanValue: value } : { stringValue: value }
          }
        },
        limit
      }
    })
  });
  if (!res.ok) {
    throw new Error(`Firestore REST runQuery ${collectionId} failed: ${res.status}`);
  }
  const rows = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows.filter((r) => r && r.document).map((r) => {
    const d = r.document;
    const id = d.name ? String(d.name).split("/").pop() || "" : "";
    return { id, ...parseRestFirestoreFields(d.fields) };
  });
}
async function runRestFieldQueryPaginated(base, collectionId, fieldPath, value, batchSize = 1e3, maxDocs = 45e3) {
  const collected = [];
  let cursorDocName = null;
  const filterVal = typeof value === "boolean" ? { booleanValue: value } : { stringValue: value };
  while (collected.length < maxDocs) {
    const pageLimit = Math.min(batchSize, maxDocs - collected.length);
    const structuredQuery = {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath },
          op: "EQUAL",
          value: filterVal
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
    const res = await fetch(`${base}:runQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ structuredQuery })
    });
    if (!res.ok) {
      throw new Error(`Firestore REST paginated runQuery ${collectionId} failed: ${res.status}`);
    }
    const rows = await res.json();
    if (!Array.isArray(rows)) break;
    const docs = rows.filter((r) => r && r.document);
    if (docs.length === 0) break;
    for (const r of docs) {
      const d = r.document;
      const id = d.name ? String(d.name).split("/").pop() || "" : "";
      collected.push({ id, ...parseRestFirestoreFields(d.fields) });
      cursorDocName = d.name || null;
    }
    if (docs.length < pageLimit || !cursorDocName) {
      break;
    }
  }
  return collected;
}
function mergeUniqueDocs(a, b) {
  const map = /* @__PURE__ */ new Map();
  for (const doc of [...a, ...b]) {
    if (doc?.id) map.set(doc.id, doc);
  }
  return Array.from(map.values());
}
function createRestFallbackStorage(projectId) {
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  return {
    async getDoc(docPath) {
      const res = await fetch(`${base}/${docPath}`);
      if (res.status === 404) return null;
      if (!res.ok) {
        throw new Error(`Firestore REST GET ${docPath} failed: ${res.status}`);
      }
      const data = await res.json();
      if (!data.fields) return null;
      const id = data.name ? String(data.name).split("/").pop() || "" : "";
      return { id, ...parseRestFirestoreFields(data.fields) };
    },
    async listCollection(collectionPath, limitCount = 500) {
      const collected = [];
      let pageToken = "";
      while (collected.length < limitCount) {
        const batch = Math.min(300, limitCount - collected.length);
        const qs = new URLSearchParams({ pageSize: String(batch) });
        if (pageToken) qs.set("pageToken", pageToken);
        const res = await fetch(`${base}/${collectionPath}?${qs.toString()}`);
        if (res.status === 404) return collected;
        if (!res.ok) {
          throw new Error(`Firestore REST LIST ${collectionPath} failed: ${res.status}`);
        }
        const data = await res.json();
        if (Array.isArray(data.documents) && data.documents.length > 0) {
          for (const d of data.documents) {
            const id = d.name ? String(d.name).split("/").pop() || "" : "";
            collected.push({ id, ...parseRestFirestoreFields(d.fields) });
          }
        }
        if (!data.nextPageToken || !Array.isArray(data.documents) || data.documents.length === 0) {
          break;
        }
        pageToken = data.nextPageToken;
      }
      return collected;
    },
    async queryApprovedGroups() {
      return runRestFieldQueryPaginated(base, "groups", "status", "approved", 1e3, 45e3);
    },
    async queryDisabledLocations() {
      const [s1, s2, d1, d2, c1, c2] = await Promise.all([
        runRestFieldQuery(base, "states", "enabled", false, 200),
        runRestFieldQuery(base, "states", "status", "disabled", 200),
        runRestFieldQuery(base, "districts", "enabled", false, 500),
        runRestFieldQuery(base, "districts", "status", "disabled", 500),
        runRestFieldQuery(base, "cities", "enabled", false, 500),
        runRestFieldQuery(base, "cities", "status", "disabled", 500)
      ]);
      return {
        states: mergeUniqueDocs(s1, s2),
        districts: mergeUniqueDocs(d1, d2),
        cities: mergeUniqueDocs(c1, c2)
      };
    }
  };
}
function createNodeSeoStorage() {
  const hasAdminCredentials = Boolean(
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY || process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.K_SERVICE
  );
  const app = hasAdminCredentials ? getFirebaseAdminApp() : null;
  const firestore = app ? (0, import_firestore2.getFirestore)(app) : null;
  if (!firestore) {
    const projectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || firebase_applet_config_default.projectId || "linkcloud-5bb2f";
    return createRestFallbackStorage(projectId);
  }
  const queryDisabled = async (col, lim) => {
    const [q1, q2] = await Promise.all([
      firestore.collection(col).where("enabled", "==", false).limit(lim).get(),
      firestore.collection(col).where("status", "==", "disabled").limit(lim).get()
    ]);
    const list1 = q1.docs.map((d) => ({ id: d.id, ...d.data() }));
    const list2 = q2.docs.map((d) => ({ id: d.id, ...d.data() }));
    return mergeUniqueDocs(list1, list2);
  };
  return {
    async getDoc(path) {
      const snap = await firestore.doc(path).get();
      return snap.exists ? { id: snap.id, ...snap.data() } : null;
    },
    async listCollection(collectionPath, limit = 500) {
      const snap = await firestore.collection(collectionPath).limit(limit).get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async queryApprovedGroups() {
      const collected = [];
      let lastId = null;
      const batchSize = 1e3;
      const maxDocs = 45e3;
      while (collected.length < maxDocs) {
        let q = firestore.collection("groups").where("status", "==", "approved").orderBy(import_firestore2.FieldPath.documentId()).limit(Math.min(batchSize, maxDocs - collected.length));
        if (lastId) {
          q = q.startAfter(lastId);
        }
        const snap = await q.get();
        if (snap.empty) break;
        for (const d of snap.docs) {
          collected.push({ id: d.id, ...d.data() });
          lastId = d.id;
        }
        if (snap.docs.length < batchSize) break;
      }
      return collected;
    },
    async queryDisabledLocations() {
      const [states, districts, cities] = await Promise.all([
        queryDisabled("states", 200),
        queryDisabled("districts", 500),
        queryDisabled("cities", 500)
      ]);
      return { states, districts, cities };
    }
  };
}
var SEO_CACHE_TTL_MS = 10 * 60 * 1e3;
var SEO_STALE_MAX_AGE_MS = 24 * 60 * 60 * 1e3;
var robotsCache = /* @__PURE__ */ new Map();
var sitemapCache = /* @__PURE__ */ new Map();
var inflightRobots = /* @__PURE__ */ new Map();
var inflightSitemap = /* @__PURE__ */ new Map();
function resetNodeSeoCachesForTests() {
  robotsCache.clear();
  sitemapCache.clear();
  inflightRobots.clear();
  inflightSitemap.clear();
}
function readHeader(req, name) {
  const raw = req.headers[name];
  if (Array.isArray(raw)) return raw[0] || null;
  return raw || null;
}
async function handleDynamicRobotsRequest(req, res, storageOverride) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.end("Method Not Allowed");
    return;
  }
  const hostHeader = readHeader(req, "host");
  const envOrigin = process.env.APP_URL || process.env.VITE_APP_URL || null;
  const cacheKey = `${hostHeader || ""}|${envOrigin || ""}`;
  const now = Date.now();
  const cached = robotsCache.get(cacheKey);
  let result;
  if (cached && cached.expiresAt > now) {
    result = cached.value;
  } else {
    let pending = inflightRobots.get(cacheKey);
    if (!pending) {
      pending = buildDynamicRobotsResult(storageOverride || createNodeSeoStorage(), {
        envOrigin,
        hostHeader,
        forwardedProto: readHeader(req, "x-forwarded-proto")
      }).finally(() => {
        inflightRobots.delete(cacheKey);
      });
      inflightRobots.set(cacheKey, pending);
    }
    result = await pending;
    if (result.settingsQueryFailed) {
      if (cached && cached.staleUntil > now) {
        result = cached.value;
      } else {
        res.statusCode = 503;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Retry-After", "300");
        res.setHeader("Cache-Control", "no-store");
        res.end(req.method === "HEAD" ? "" : "Robots configuration temporarily unavailable.");
        return;
      }
    } else {
      robotsCache.set(cacheKey, {
        value: result,
        expiresAt: now + SEO_CACHE_TTL_MS,
        staleUntil: now + SEO_STALE_MAX_AGE_MS
      });
    }
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=600, stale-while-revalidate=3600");
  res.end(req.method === "HEAD" ? "" : result.txt);
}
async function handleDynamicSitemapRequest(req, res, storageOverride) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.end("Method Not Allowed");
    return;
  }
  const hostHeader = readHeader(req, "host");
  const envOrigin = process.env.APP_URL || process.env.VITE_APP_URL || null;
  const cacheKey = `${hostHeader || ""}|${envOrigin || ""}`;
  const now = Date.now();
  const cached = sitemapCache.get(cacheKey);
  let result;
  if (cached && cached.expiresAt > now) {
    result = cached.value;
  } else {
    let pending = inflightSitemap.get(cacheKey);
    if (!pending) {
      pending = buildDynamicSitemapResult(storageOverride || createNodeSeoStorage(), {
        envOrigin,
        hostHeader,
        forwardedProto: readHeader(req, "x-forwarded-proto")
      }).finally(() => {
        inflightSitemap.delete(cacheKey);
      });
      inflightSitemap.set(cacheKey, pending);
    }
    result = await pending;
    if (result.queryFailed || result.groupQueryFailed) {
      if (cached && cached.staleUntil > now) {
        result = cached.value;
      } else {
        res.statusCode = 503;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Retry-After", "300");
        res.setHeader("Cache-Control", "no-store");
        res.end(req.method === "HEAD" ? "" : "Sitemap temporarily unavailable.");
        return;
      }
    } else {
      sitemapCache.set(cacheKey, {
        value: result,
        expiresAt: now + SEO_CACHE_TTL_MS,
        staleUntil: now + SEO_STALE_MAX_AGE_MS
      });
    }
  }
  if (result.indexingDisabled) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    res.setHeader("Cache-Control", "no-store");
    res.end(req.method === "HEAD" ? "" : "Sitemap unavailable while indexing is disabled.");
    return;
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=600, stale-while-revalidate=3600");
  res.end(req.method === "HEAD" ? "" : result.xml);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  buildDynamicRobotsResult,
  buildDynamicRobotsTxt,
  buildDynamicSitemapResult,
  buildDynamicSitemapXml,
  handleDynamicRobotsRequest,
  handleDynamicSitemapRequest,
  resetNodeSeoCachesForTests,
  resolveDynamicSeoOrigin
});
