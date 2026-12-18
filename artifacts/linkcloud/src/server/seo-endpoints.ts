import type { IncomingMessage, ServerResponse } from "http";
import { FieldPath, getFirestore } from "firebase-admin/firestore";
import { getFirebaseAdminApp } from "./admin-api";
import {
  buildDynamicRobotsResult,
  buildDynamicRobotsTxt,
  buildDynamicSitemapResult,
  buildDynamicSitemapXml,
  buildStaticRobotsResult,
  resolveDynamicSeoOrigin,
  type DynamicRobotsResult,
  type DynamicSitemapResult,
  type SeoStorageAdapter,
} from "../lib/seo-builder";
import { CACHE_CONTROL_HEADERS, CACHE_TTL_MS } from "../lib/cache-policy";
import firebaseConfig from "../../firebase-applet-config.json";

export {
  buildDynamicRobotsResult,
  buildDynamicRobotsTxt,
  buildDynamicSitemapResult,
  buildDynamicSitemapXml,
  buildStaticRobotsResult,
  resolveDynamicSeoOrigin,
  type DynamicRobotsResult,
  type DynamicSitemapResult,
  type SeoStorageAdapter,
};

// Public Firestore REST fallback for local Vite dev when Firebase Admin SDK credentials are absent
function parseRestFirestoreValue(valObj: any): any {
  if (!valObj || typeof valObj !== "object") return undefined;
  if ("stringValue" in valObj) return valObj.stringValue;
  if ("integerValue" in valObj) return parseInt(valObj.integerValue, 10);
  if ("doubleValue" in valObj) return parseFloat(valObj.doubleValue);
  if ("booleanValue" in valObj) return valObj.booleanValue;
  if ("timestampValue" in valObj) return valObj.timestampValue;
  if ("nullValue" in valObj) return null;
  if ("mapValue" in valObj) return parseRestFirestoreFields(valObj.mapValue.fields);
  if ("arrayValue" in valObj) {
    const vals = Array.isArray(valObj.arrayValue?.values) ? valObj.arrayValue.values : [];
    return vals.map((item: any) => parseRestFirestoreValue(item));
  }
  return undefined;
}

function parseRestFirestoreFields(fields: any): Record<string, any> {
  if (!fields) return {};
  const result: Record<string, any> = {};
  for (const [key, valObj] of Object.entries(fields as Record<string, any>)) {
    const converted = parseRestFirestoreValue(valObj);
    if (converted !== undefined) result[key] = converted;
  }
  return result;
}

const REST_FETCH_TIMEOUT_MS = 5000;

async function fetchRestWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = REST_FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function runRestFieldQuery(
  base: string,
  collectionId: string,
  fieldPath: string,
  value: string | boolean,
  limit = 500
): Promise<Array<{ id: string; [key: string]: any }>> {
  const res = await fetchRestWithTimeout(`${base}:runQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op: "EQUAL",
            value: typeof value === "boolean" ? { booleanValue: value } : { stringValue: value },
          },
        },
        limit,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Firestore REST runQuery ${collectionId} failed: ${res.status}`);
  }
  const rows: any = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r: any) => r && r.document)
    .map((r: any) => {
      const d = r.document;
      const id = d.name ? String(d.name).split("/").pop() || "" : "";
      return { id, ...parseRestFirestoreFields(d.fields) };
    });
}

async function runRestFieldQueryPaginated(
  base: string,
  collectionId: string,
  fieldPath: string,
  value: string | boolean,
  batchSize = 1000,
  maxDocs = 45000
): Promise<Array<{ id: string; [key: string]: any }>> {
  const collected: Array<{ id: string; [key: string]: any }> = [];
  let cursorDocName: string | null = null;
  const filterVal = typeof value === "boolean" ? { booleanValue: value } : { stringValue: value };

  while (collected.length < maxDocs) {
    const pageLimit = Math.min(batchSize, maxDocs - collected.length);
    const structuredQuery: Record<string, any> = {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath },
          op: "EQUAL",
          value: filterVal,
        },
      },
      orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
      limit: pageLimit,
    };
    if (cursorDocName) {
      structuredQuery.startAt = {
        values: [{ referenceValue: cursorDocName }],
        before: false,
      };
    }

    const res = await fetchRestWithTimeout(`${base}:runQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ structuredQuery }),
    });
    if (!res.ok) {
      throw new Error(`Firestore REST paginated runQuery ${collectionId} failed: ${res.status}`);
    }
    const rows: any = await res.json();
    if (!Array.isArray(rows)) break;
    const docs = rows.filter((r: any) => r && r.document);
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

function mergeUniqueDocs(
  a: Array<{ id: string; [key: string]: any }>,
  b: Array<{ id: string; [key: string]: any }>
): Array<{ id: string; [key: string]: any }> {
  const map = new Map<string, { id: string; [key: string]: any }>();
  for (const doc of [...a, ...b]) {
    if (doc?.id) map.set(doc.id, doc);
  }
  return Array.from(map.values());
}

function createRestFallbackStorage(projectId: string): SeoStorageAdapter {
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  return {
    async getDoc(docPath: string) {
      const res = await fetchRestWithTimeout(`${base}/${docPath}`);
      if (res.status === 404) return null;
      if (!res.ok) {
        throw new Error(`Firestore REST GET ${docPath} failed: ${res.status}`);
      }
      const data: any = await res.json();
      if (!data.fields) return null;
      const id = data.name ? String(data.name).split("/").pop() || "" : "";
      return { id, ...parseRestFirestoreFields(data.fields) };
    },
    async listCollection(collectionPath: string, limitCount = 500) {
      const collected: Array<{ id: string; [key: string]: any }> = [];
      let pageToken = "";
      while (collected.length < limitCount) {
        const batch = Math.min(300, limitCount - collected.length);
        const qs = new URLSearchParams({ pageSize: String(batch) });
        if (pageToken) qs.set("pageToken", pageToken);
        const res = await fetchRestWithTimeout(`${base}/${collectionPath}?${qs.toString()}`);
        if (res.status === 404) return collected;
        if (!res.ok) {
          throw new Error(`Firestore REST LIST ${collectionPath} failed: ${res.status}`);
        }
        const data: any = await res.json();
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
      return runRestFieldQueryPaginated(base, "groups", "status", "approved", 1000, 45000);
    },
    async queryDisabledLocations() {
      const [s1, s2, d1, d2, c1, c2] = await Promise.all([
        runRestFieldQuery(base, "states", "enabled", false, 200),
        runRestFieldQuery(base, "states", "status", "disabled", 200),
        runRestFieldQuery(base, "districts", "enabled", false, 500),
        runRestFieldQuery(base, "districts", "status", "disabled", 500),
        runRestFieldQuery(base, "cities", "enabled", false, 500),
        runRestFieldQuery(base, "cities", "status", "disabled", 500),
      ]);
      return {
        states: mergeUniqueDocs(s1, s2),
        districts: mergeUniqueDocs(d1, d2),
        cities: mergeUniqueDocs(c1, c2),
      };
    },
  };
}

function createNodeSeoStorage(): SeoStorageAdapter {
  const hasAdminCredentials = Boolean(
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS ||
      process.env.K_SERVICE
  );
  const app = hasAdminCredentials ? getFirebaseAdminApp() : null;
  const firestore = app ? getFirestore(app) : null;
  if (!firestore) {
    const projectId =
      process.env.FIREBASE_PROJECT_ID ||
      process.env.VITE_FIREBASE_PROJECT_ID ||
      firebaseConfig.projectId ||
      "linkcloud-5bb2f";
    return createRestFallbackStorage(projectId);
  }
  const queryDisabled = async (col: string, lim: number) => {
    const [q1, q2] = await Promise.all([
      firestore.collection(col).where("enabled", "==", false).limit(lim).get(),
      firestore.collection(col).where("status", "==", "disabled").limit(lim).get(),
    ]);
    const list1 = q1.docs.map((d) => ({ id: d.id, ...d.data() }));
    const list2 = q2.docs.map((d) => ({ id: d.id, ...d.data() }));
    return mergeUniqueDocs(list1, list2);
  };
  return {
    async getDoc(path: string) {
      const snap = await firestore.doc(path).get();
      return snap.exists ? { id: snap.id, ...snap.data() } : null;
    },
    async listCollection(collectionPath: string, limit = 500) {
      const snap = await firestore.collection(collectionPath).limit(limit).get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async queryApprovedGroups() {
      const collected: Array<{ id: string; [key: string]: any }> = [];
      let lastId: string | null = null;
      const batchSize = 1000;
      const maxDocs = 45000;
      while (collected.length < maxDocs) {
        let q = firestore
          .collection("groups")
          .where("status", "==", "approved")
          .orderBy(FieldPath.documentId())
          .limit(Math.min(batchSize, maxDocs - collected.length));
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
        queryDisabled("cities", 500),
      ]);
      return { states, districts, cities };
    },
  };
}

const SEO_CACHE_TTL_MS = CACHE_TTL_MS.SITEMAP;
const SEO_STALE_MAX_AGE_MS = CACHE_TTL_MS.SITEMAP_STALE;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  staleUntil: number;
}

const sitemapCache = new Map<string, CacheEntry<DynamicSitemapResult>>();
const inflightSitemap = new Map<string, Promise<DynamicSitemapResult>>();

export function invalidateNodeSeoCaches(): void {
  sitemapCache.clear();
  inflightSitemap.clear();
}

export function resetNodeSeoCachesForTests(): void {
  invalidateNodeSeoCaches();
}

export function isCompleteValidSitemapResult(result: DynamicSitemapResult): boolean {
  if (!result || result.queryFailed || result.groupQueryFailed) return false;
  if (result.indexingDisabled) return true;
  const trimmed = typeof result.xml === "string" ? result.xml.trim() : "";
  return trimmed.startsWith("<?xml") && trimmed.includes("<urlset") && trimmed.includes("</urlset>");
}

function readHeader(req: IncomingMessage, name: string): string | null {
  const raw = req.headers[name];
  if (Array.isArray(raw)) return raw[0] || null;
  return raw || null;
}

export async function handleDynamicRobotsRequest(
  req: IncomingMessage,
  res: ServerResponse,
  _storageOverride?: SeoStorageAdapter
): Promise<void> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Method Not Allowed");
    return;
  }

  const hostHeader = readHeader(req, "host");
  const envOrigin = process.env.APP_URL || process.env.VITE_APP_URL || null;
  const result = buildStaticRobotsResult({
    envOrigin,
    hostHeader,
    forwardedProto: readHeader(req, "x-forwarded-proto"),
  });

  res.statusCode = 200;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", CACHE_CONTROL_HEADERS.ROBOTS);
  res.end(req.method === "HEAD" ? "" : result.txt);
}

export async function handleDynamicSitemapRequest(
  req: IncomingMessage,
  res: ServerResponse,
  storageOverride?: SeoStorageAdapter
): Promise<void> {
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

  let result: DynamicSitemapResult;
  if (cached && cached.expiresAt > now) {
    result = cached.value;
  } else {
    let pending = inflightSitemap.get(cacheKey);
    if (!pending) {
      pending = buildDynamicSitemapResult(storageOverride || createNodeSeoStorage(), {
        envOrigin,
        hostHeader,
        forwardedProto: readHeader(req, "x-forwarded-proto"),
      }).finally(() => {
        inflightSitemap.delete(cacheKey);
      });
      inflightSitemap.set(cacheKey, pending);
    }
    result = await pending;

    let usedStaleFallback = false;
    if (!isCompleteValidSitemapResult(result)) {
      if (cached && cached.staleUntil > now && isCompleteValidSitemapResult(cached.value)) {
        result = cached.value;
        usedStaleFallback = true;
      } else {
        res.statusCode = 503;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.setHeader("Retry-After", "300");
        res.setHeader("Cache-Control", "no-store");
        res.end(req.method === "HEAD" ? "" : "Sitemap temporarily unavailable.");
        return;
      }
    } else if (!result.partialDegraded) {
      sitemapCache.set(cacheKey, {
        value: result,
        expiresAt: now + SEO_CACHE_TTL_MS,
        staleUntil: now + SEO_STALE_MAX_AGE_MS,
      });
    }

    if (result.indexingDisabled) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("X-Robots-Tag", "noindex, nofollow");
      res.setHeader("Cache-Control", "no-store");
      res.end(req.method === "HEAD" ? "" : "Sitemap unavailable while indexing is disabled.");
      return;
    }

    const isShortCache = Boolean(result.partialDegraded || usedStaleFallback);
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader(
      "Cache-Control",
      isShortCache
        ? CACHE_CONTROL_HEADERS.SITEMAP_DEGRADED
        : CACHE_CONTROL_HEADERS.SITEMAP
    );
    if (usedStaleFallback) {
      res.setHeader("X-Sitemap-Cache", "stale-if-error");
    } else if (result.partialDegraded && result.failedStages?.length) {
      res.setHeader("X-Sitemap-Degraded", result.failedStages.join(","));
    }
    res.end(req.method === "HEAD" ? "" : result.xml);
    return;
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
  res.setHeader("Cache-Control", CACHE_CONTROL_HEADERS.SITEMAP);
  res.end(req.method === "HEAD" ? "" : result.xml);
}
