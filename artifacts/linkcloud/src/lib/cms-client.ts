import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import type {
  CmsAutoSeedResponse,
  CmsPageDocument,
  CmsPageSlug,
  CmsRefreshResponse,
  CmsVersionRecord,
  FAQItem,
  HelpArticle,
} from "./types";

async function parseApiJson(res: Response) {
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = data?.error || data?.message || `HTTP ${res.status} request failed`;
    const err: any = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function authHeaders(user: User | null): Promise<Record<string, string>> {
  if (!user) {
    throw new Error("Webmaster authentication required.");
  }
  const token = await user.getIdToken();
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

export interface CmsExplorePageSummary {
  slug: CmsPageSlug;
  route: string;
  title: string;
  titleHi?: string;
  subtitle?: string;
  description?: string;
  status: "published";
  isLegalPage: boolean;
  enabled: boolean;
  publicVisible: boolean;
  footerVisible: boolean;
  navVisible: boolean;
  displayOrder: number;
  lastUpdated?: string | null;
  lastPublishedAt?: string | null;
}

let exploreCache: { pages: CmsExplorePageSummary[]; ts: number } | null = null;
let exploreInflight: Promise<CmsExplorePageSummary[]> | null = null;
const EXPLORE_CACHE_TTL_MS = 15_000;
const exploreListeners = new Set<() => void>();

export function invalidateExplorePagesCache(): void {
  exploreCache = null;
  exploreInflight = null;
  exploreListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

export async function fetchPublishedCmsPage(
  slug: CmsPageSlug
): Promise<{ published: boolean; disabled: boolean; page: CmsPageDocument | null }> {
  const res = await fetch(`/api/cms/pages?slug=${encodeURIComponent(slug)}`);
  const data = await parseApiJson(res);
  return {
    published: Boolean(data?.published && data?.page),
    disabled: Boolean(data?.disabled),
    page: data?.page || null,
  };
}

export async function fetchPublishedExplorePages(
  forceRefresh = false
): Promise<CmsExplorePageSummary[]> {
  if (!forceRefresh && exploreCache && Date.now() - exploreCache.ts < EXPLORE_CACHE_TTL_MS) {
    return exploreCache.pages;
  }
  if (!forceRefresh && exploreInflight) {
    return exploreInflight;
  }

  exploreInflight = fetch("/api/cms/pages?list=explore")
    .then(parseApiJson)
    .then((data) => {
      const pages = Array.isArray(data?.pages) ? (data.pages as CmsExplorePageSummary[]) : [];
      exploreCache = { pages, ts: Date.now() };
      return pages;
    })
    .finally(() => {
      exploreInflight = null;
    });

  return exploreInflight;
}

export function usePublishedExplorePages() {
  const [pages, setPages] = useState<CmsExplorePageSummary[]>(() => exploreCache?.pages || []);
  const [loading, setLoading] = useState(!exploreCache);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const onInvalidate = () => setReloadTick((t) => t + 1);
    exploreListeners.add(onInvalidate);
    return () => {
      exploreListeners.delete(onInvalidate);
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!exploreCache || reloadTick > 0) {
      setLoading(true);
    }
    setError(null);
    fetchPublishedExplorePages(reloadTick > 0)
      .then((list) => {
        if (!active) return;
        setPages(list);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err?.message || "Failed to load Explore pages");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadTick]);

  return { pages, loading, error };
}

export function usePublishedCmsPage(slug: CmsPageSlug) {
  const [page, setPage] = useState<CmsPageDocument | null>(null);
  const [published, setPublished] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchPublishedCmsPage(slug)
      .then((res) => {
        if (!active) return;
        setPublished(res.published);
        setDisabled(res.disabled);
        setPage(res.page);
      })
      .catch((err: any) => {
        if (!active) return;
        setPublished(false);
        setDisabled(false);
        setPage(null);
        setError(err?.message || "Failed to load page content");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  return { page, published, disabled, loading, error };
}

export async function fetchPublicFaqs(): Promise<FAQItem[]> {
  const res = await fetch("/api/faqs");
  const data = await parseApiJson(res);
  return Array.isArray(data?.faqs) ? data.faqs : [];
}

export async function fetchPublicHelpArticles(
  user?: User | null
): Promise<{ articles: HelpArticle[]; viewerRole: "public" | "member" | "webmaster" }> {
  let headers: Record<string, string> | undefined;
  if (user) {
    try {
      const token = await user.getIdToken();
      if (token) {
        headers = { Authorization: `Bearer ${token}` };
      }
    } catch {
      // Fail closed to public request if token retrieval fails
    }
  }
  const res = await fetch("/api/help-articles", headers ? { headers } : undefined);
  const data = await parseApiJson(res);
  const role =
    data?.viewerRole === "member" || data?.viewerRole === "webmaster"
      ? data.viewerRole
      : "public";
  return {
    articles: Array.isArray(data?.articles) ? data.articles : [],
    viewerRole: role,
  };
}

// ─── Webmaster Authenticated CMS APIs ─────────────────────────────────────────

export async function adminFetchCmsOverview(user: User | null, slug?: CmsPageSlug) {
  const headers = await authHeaders(user);
  const q = slug ? `?slug=${encodeURIComponent(slug)}` : "";
  const res = await fetch(`/api/admin/cms/pages${q}`, { headers });
  return parseApiJson(res);
}

export async function adminFetchLegalOwnerFacts(user: User | null): Promise<
  import("./legal-content").LegalOwnerFacts
> {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/cms/owner-facts", { headers });
  const data = await parseApiJson(res);
  return data.ownerFacts;
}

export async function adminSaveLegalOwnerFacts(
  user: User | null,
  payload: Partial<import("./legal-content").LegalOwnerFacts>
): Promise<{ success: boolean; ownerFacts: import("./legal-content").LegalOwnerFacts; message?: string }> {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/cms/owner-facts", {
    method: "PUT",
    headers,
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
}

export async function adminSaveCmsDraft(
  user: User | null,
  payload: Partial<CmsPageDocument> & { slug: CmsPageSlug; note?: string }
) {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/cms/draft", {
    method: "PUT",
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson(res);
  invalidateExplorePagesCache();
  return data;
}

export async function adminToggleCmsPageEnabled(
  user: User | null,
  slug: CmsPageSlug,
  enabled: boolean
) {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/cms/draft", {
    method: "PUT",
    headers,
    body: JSON.stringify({ slug, enabled, toggleEnabledOnly: true }),
  });
  const data = await parseApiJson(res);
  invalidateExplorePagesCache();
  return data;
}

export async function adminPublishCmsPage(
  user: User | null,
  payload: (Partial<CmsPageDocument> & { slug: CmsPageSlug; note?: string }) | { slug: CmsPageSlug }
) {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/cms/publish", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson(res);
  invalidateExplorePagesCache();
  return data;
}

export async function adminUnpublishCmsPage(user: User | null, slug: CmsPageSlug) {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/cms/unpublish", {
    method: "POST",
    headers,
    body: JSON.stringify({ slug }),
  });
  const data = await parseApiJson(res);
  invalidateExplorePagesCache();
  return data;
}

export async function adminDeleteCmsPage(
  user: User | null,
  slug: CmsPageSlug,
  confirmDeletePublished = false
) {
  const headers = await authHeaders(user);
  const res = await fetch(`/api/admin/cms/page?slug=${encodeURIComponent(slug)}`, {
    method: "DELETE",
    headers,
    body: JSON.stringify({ slug, confirmDeletePublished }),
  });
  return parseApiJson(res);
}

export async function adminFetchCmsVersions(
  user: User | null,
  slug: CmsPageSlug
): Promise<CmsVersionRecord[]> {
  const headers = await authHeaders(user);
  const res = await fetch(`/api/admin/cms/versions?slug=${encodeURIComponent(slug)}`, { headers });
  const data = await parseApiJson(res);
  return Array.isArray(data?.versions) ? data.versions : [];
}

export async function adminRestoreCmsVersion(
  user: User | null,
  slug: CmsPageSlug,
  versionId: string
) {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/cms/restore", {
    method: "POST",
    headers,
    body: JSON.stringify({ slug, versionId, confirmRestore: true }),
  });
  return parseApiJson(res);
}

export async function adminRunCmsAutoSeed(
  user: User | null,
  dryRun: boolean,
  options?: {
    targetSlugs?: CmsPageSlug[];
    includeStarterCollections?: boolean;
  }
): Promise<CmsAutoSeedResponse> {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/cms/seed", {
    method: "POST",
    headers,
    body: JSON.stringify({
      dryRun,
      ...(options?.targetSlugs ? { targetSlugs: options.targetSlugs } : {}),
      ...(options?.includeStarterCollections !== undefined
        ? { includeStarterCollections: options.includeStarterCollections }
        : {}),
    }),
  });
  return parseApiJson(res);
}

export async function adminRunCmsRefresh(user: User | null): Promise<CmsRefreshResponse> {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/cms/refresh", {
    method: "POST",
    headers,
  });
  return parseApiJson(res);
}

// ─── Webmaster FAQ & Help Center APIs ─────────────────────────────────────────

export async function adminListFaqs(user: User | null): Promise<FAQItem[]> {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/faqs", { headers });
  const data = await parseApiJson(res);
  return Array.isArray(data?.faqs) ? data.faqs : [];
}

export async function adminCreateFaq(user: User | null, payload: Omit<FAQItem, "id">) {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/faqs", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
}

export async function adminUpdateFaq(
  user: User | null,
  payload: Partial<FAQItem> & {
    id?: string;
    reorder?: { id: string; sortOrder: number }[];
    bulkAction?: { ids: string[]; action: "publish" | "unpublish" | "enable" | "disable" };
  }
) {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/faqs", {
    method: "PUT",
    headers,
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
}

export async function adminDeleteFaq(user: User | null, id: string) {
  const headers = await authHeaders(user);
  const res = await fetch(`/api/admin/faqs?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers,
  });
  return parseApiJson(res);
}

export async function adminRestoreMissingDefaultFaqs(user: User | null) {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/faqs", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "restore-missing-defaults" }),
  });
  return parseApiJson(res);
}

export async function adminFillMissingFaqTranslations(
  user: User | null,
  dryRun = true
): Promise<{
  success: boolean;
  dryRun: boolean;
  totalScanned: number;
  eligibleCount: number;
  eligibleIds: string[];
  updatedCount: number;
  updatedIds: string[];
  alreadyCompleteIds: string[];
  skippedEditedIds: string[];
  skippedCustomIds: string[];
  message: string;
}> {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/faqs", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "fill-missing-translations", dryRun }),
  });
  return parseApiJson(res);
}

export async function adminListHelpArticles(user: User | null): Promise<HelpArticle[]> {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/help-articles", { headers });
  const data = await parseApiJson(res);
  return Array.isArray(data?.articles) ? data.articles : [];
}

export async function adminRestoreMissingDefaultHelpArticles(user: User | null) {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/help-articles", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "restore-missing-defaults" }),
  });
  return parseApiJson(res);
}

export async function adminCreateHelpArticle(
  user: User | null,
  payload: Omit<HelpArticle, "id">
) {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/help-articles", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
}

export const HELP_ARTICLE_BULK_MAX_IDS = 100;
export const HELP_ARTICLE_BULK_CHUNK_SIZE = 10;

export type HelpArticleBulkAction = "publish" | "unpublish" | "enable" | "disable";

export interface HelpBulkChunkResult {
  chunkIndex: number;
  totalChunks: number;
  idempotencyKey: string;
  requestedIds: string[];
  status: "success" | "partial" | "audit_warning" | "interrupted" | "failed";
  updatedCount: number;
  unchangedCount: number;
  skippedCount: number;
  failedCount: number;
  auditFailedCount: number;
  updatedIds: string[];
  unchangedIds: string[];
  skippedIds: string[];
  failedIds: string[];
  auditFailedIds: string[];
  message: string;
  error?: string;
}

export interface HelpBulkProgress {
  action: HelpArticleBulkAction;
  completedChunks: number;
  totalChunks: number;
  processedCount: number;
  totalCount: number;
  currentChunkSize: number;
  lastChunk?: HelpBulkChunkResult;
}

export interface HelpBulkRunSummary {
  action: HelpArticleBulkAction;
  totalRequested: number;
  totalChunks: number;
  completedChunks: number;
  interrupted: boolean;
  updatedIds: string[];
  unchangedIds: string[];
  skippedIds: string[];
  failedIds: string[];
  auditFailedIds: string[];
  unprocessedIds: string[];
  /** Maps each article ID whose audit log failed to the exact chunk idempotencyKey used. */
  retryAuditKeyMap: Record<string, string>;
  /** Maps each failed/unprocessed article ID to its original chunk idempotencyKey for safe retries. */
  resumeChunkKeyMap: Record<string, string>;
  errors: Array<{ id: string; stage: "read" | "write" | "audit" | "network"; error: string }>;
  chunkResults: HelpBulkChunkResult[];
}

export function createHelpBulkIdempotencyKey(): string {
  const rand =
    typeof globalThis !== "undefined" &&
    globalThis.crypto &&
    typeof globalThis.crypto.randomUUID === "function"
      ? globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  const ts = Date.now().toString(36);
  return `hb_${ts}_${rand}`.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
}

function buildChunkIdempotencyKey(baseKey: string, chunkIndex: number): string {
  const safeBase = baseKey.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || createHelpBulkIdempotencyKey();
  return `${safeBase}_c${chunkIndex}`.slice(0, 48);
}

function isRetryableChunkError(err: any): boolean {
  const status = Number(err?.status);
  if (!Number.isFinite(status) || status === 0) return true; // network / fetch failure
  return status === 429 || status === 502 || status === 503 || status === 504;
}

export async function adminUpdateHelpArticle(
  user: User | null,
  payload: Partial<HelpArticle> & {
    id?: string;
    reorder?: { id: string; sortOrder: number }[];
    bulkAction?: {
      ids: string[];
      action: HelpArticleBulkAction;
      idempotencyKey?: string;
      retryAuditOnly?: boolean;
    };
  }
) {
  const headers = await authHeaders(user);
  const res = await fetch("/api/admin/help-articles", {
    method: "PUT",
    headers,
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
}

export async function runHelpArticleBulkInChunks(
  user: User | null,
  rawIds: string[],
  action: HelpArticleBulkAction,
  options?: {
    chunkSize?: number;
    baseIdempotencyKey?: string;
    /** Optional per-ID chunk idempotencyKey overrides when retrying an interrupted run. */
    idKeyMap?: Record<string, string>;
    maxRetries?: number;
    retryDelayMs?: number;
    onProgress?: (progress: HelpBulkProgress) => void;
    /** Internal/testing override for unit tests without mocking global fetch. */
    invokeChunk?: (payload: {
      ids: string[];
      action: HelpArticleBulkAction;
      idempotencyKey: string;
    }) => Promise<any>;
  }
): Promise<HelpBulkRunSummary> {
  const seen = new Set<string>();
  const uniqueIds: string[] = [];
  for (const raw of rawIds) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    uniqueIds.push(trimmed);
  }

  if (uniqueIds.length === 0) {
    throw new Error("Select at least one Help Center article.");
  }
  if (uniqueIds.length > HELP_ARTICLE_BULK_MAX_IDS) {
    throw new Error(`Select at most ${HELP_ARTICLE_BULK_MAX_IDS} Help Center articles per bulk run.`);
  }

  const chunkSize = Math.max(
    1,
    Math.min(
      HELP_ARTICLE_BULK_CHUNK_SIZE,
      Math.floor(options?.chunkSize ?? HELP_ARTICLE_BULK_CHUNK_SIZE)
    )
  );
  const maxRetries = Math.max(0, Math.min(2, Math.floor(options?.maxRetries ?? 1)));
  const retryDelayMs = Math.max(0, Math.floor(options?.retryDelayMs ?? 300));
  const baseKey = options?.baseIdempotencyKey || createHelpBulkIdempotencyKey();
  const idKeyMap = options?.idKeyMap || {};

  // Group IDs that share a pre-assigned retry idempotencyKey into their original chunk slots
  // while guaranteeing every chunk never exceeds chunkSize (<= 10).
  const chunks: Array<{ ids: string[]; idempotencyKey: string }> = [];
  const keyedBuckets = new Map<string, string[]>();
  const unkeyed: string[] = [];
  for (const id of uniqueIds) {
    const presetKey = idKeyMap[id];
    if (presetKey && /^[A-Za-z0-9_-]{1,48}$/.test(presetKey)) {
      const list = keyedBuckets.get(presetKey) || [];
      list.push(id);
      keyedBuckets.set(presetKey, list);
    } else {
      unkeyed.push(id);
    }
  }
  for (const [presetKey, ids] of keyedBuckets.entries()) {
    for (let i = 0; i < ids.length; i += chunkSize) {
      chunks.push({ ids: ids.slice(i, i + chunkSize), idempotencyKey: presetKey });
    }
  }
  for (let i = 0; i < unkeyed.length; i += chunkSize) {
    const idx = chunks.length;
    chunks.push({
      ids: unkeyed.slice(i, i + chunkSize),
      idempotencyKey: buildChunkIdempotencyKey(baseKey, idx),
    });
  }

  const invoke =
    options?.invokeChunk ??
    (async (chunkPayload: { ids: string[]; action: HelpArticleBulkAction; idempotencyKey: string }) =>
      adminUpdateHelpArticle(user, { bulkAction: chunkPayload }));

  const summary: HelpBulkRunSummary = {
    action,
    totalRequested: uniqueIds.length,
    totalChunks: chunks.length,
    completedChunks: 0,
    interrupted: false,
    updatedIds: [],
    unchangedIds: [],
    skippedIds: [],
    failedIds: [],
    auditFailedIds: [],
    unprocessedIds: [],
    retryAuditKeyMap: {},
    resumeChunkKeyMap: {},
    errors: [],
    chunkResults: [],
  };

  let processedCount = 0;

  for (let chunkIndex = 0; chunkIndex < chunks.length; chunkIndex++) {
    const { ids: chunkIds, idempotencyKey } = chunks[chunkIndex];
    let res: any = null;
    let lastError: any = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        res = await invoke({ ids: chunkIds, action, idempotencyKey });
        lastError = null;
        break;
      } catch (err: any) {
        lastError = err;
        // If server returned structured partial/all-failed JSON (e.g. HTTP 500 with failedIds),
        // don't blindly retry a deterministic per-doc failure.
        if (err?.data && Array.isArray(err.data.failedIds)) {
          res = err.data;
          lastError = null;
          break;
        }
        if (attempt < maxRetries && isRetryableChunkError(err)) {
          if (retryDelayMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
          }
          continue;
        }
        break;
      }
    }

    if (lastError) {
      summary.interrupted = true;
      const errMsg = lastError?.message
        ? String(lastError.message).slice(0, 180)
        : "Network interruption during bulk request.";
      for (const id of chunkIds) {
        summary.unprocessedIds.push(id);
        summary.resumeChunkKeyMap[id] = idempotencyKey;
      }
      for (let rem = chunkIndex + 1; rem < chunks.length; rem++) {
        for (const remId of chunks[rem].ids) {
          summary.unprocessedIds.push(remId);
          summary.resumeChunkKeyMap[remId] = chunks[rem].idempotencyKey;
        }
      }
      summary.errors.push({
        id: chunkIds[0],
        stage: "network",
        error: `Chunk ${chunkIndex + 1}/${chunks.length} interrupted: ${errMsg}`,
      });
      const chunkResult: HelpBulkChunkResult = {
        chunkIndex: chunkIndex + 1,
        totalChunks: chunks.length,
        idempotencyKey,
        requestedIds: chunkIds,
        status: "interrupted",
        updatedCount: 0,
        unchangedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        auditFailedCount: 0,
        updatedIds: [],
        unchangedIds: [],
        skippedIds: [],
        failedIds: [],
        auditFailedIds: [],
        message: `Chunk ${chunkIndex + 1} interrupted (${chunkIds.length} remaining; retry safe).`,
        error: errMsg,
      };
      summary.chunkResults.push(chunkResult);
      options?.onProgress?.({
        action,
        completedChunks: summary.completedChunks,
        totalChunks: chunks.length,
        processedCount,
        totalCount: uniqueIds.length,
        currentChunkSize: chunkIds.length,
        lastChunk: chunkResult,
      });
      break;
    }

    const updatedIds: string[] = Array.isArray(res?.updatedIds) ? res.updatedIds : [];
    const unchangedIds: string[] = Array.isArray(res?.unchangedIds) ? res.unchangedIds : [];
    const skippedIds: string[] = Array.isArray(res?.skippedIds) ? res.skippedIds : [];
    const failedIds: string[] = Array.isArray(res?.failedIds) ? res.failedIds : [];
    const auditFailedIds: string[] = Array.isArray(res?.auditFailedIds) ? res.auditFailedIds : [];
    const chunkErrors: Array<{ id: string; stage: "read" | "write" | "audit"; error: string }> =
      Array.isArray(res?.errors) ? res.errors : [];

    summary.updatedIds.push(...updatedIds);
    summary.unchangedIds.push(...unchangedIds);
    summary.skippedIds.push(...skippedIds);
    summary.failedIds.push(...failedIds);
    summary.auditFailedIds.push(...auditFailedIds);
    summary.errors.push(...chunkErrors);

    for (const aid of auditFailedIds) {
      summary.retryAuditKeyMap[aid] = res?.idempotencyKey || idempotencyKey;
    }
    for (const fid of failedIds) {
      summary.resumeChunkKeyMap[fid] = res?.idempotencyKey || idempotencyKey;
    }

    const status: HelpBulkChunkResult["status"] =
      auditFailedIds.length > 0 && failedIds.length === 0
        ? "audit_warning"
        : failedIds.length > 0 && updatedIds.length === 0 && unchangedIds.length === 0 && skippedIds.length === 0
        ? "failed"
        : failedIds.length > 0 || auditFailedIds.length > 0
        ? "partial"
        : "success";

    const fallbackMsgParts = [
      `${updatedIds.length} updated`,
      auditFailedIds.length > 0 ? `${auditFailedIds.length} updated but audit logging failed` : "",
      unchangedIds.length > 0 ? `${unchangedIds.length} unchanged` : "",
      skippedIds.length > 0 ? `${skippedIds.length} missing` : "",
      failedIds.length > 0 ? `${failedIds.length} failed` : "",
    ].filter(Boolean);

    const chunkResult: HelpBulkChunkResult = {
      chunkIndex: chunkIndex + 1,
      totalChunks: chunks.length,
      idempotencyKey: res?.idempotencyKey || idempotencyKey,
      requestedIds: chunkIds,
      status,
      updatedCount: updatedIds.length,
      unchangedCount: unchangedIds.length,
      skippedCount: skippedIds.length,
      failedCount: failedIds.length,
      auditFailedCount: auditFailedIds.length,
      updatedIds,
      unchangedIds,
      skippedIds,
      failedIds,
      auditFailedIds,
      message:
        typeof res?.message === "string" && res.message.trim()
          ? res.message
          : `${fallbackMsgParts.join(", ")}.`,
    };

    summary.completedChunks = chunkIndex + 1;
    processedCount += chunkIds.length;
    summary.chunkResults.push(chunkResult);

    options?.onProgress?.({
      action,
      completedChunks: summary.completedChunks,
      totalChunks: chunks.length,
      processedCount,
      totalCount: uniqueIds.length,
      currentChunkSize: chunkIds.length,
      lastChunk: chunkResult,
    });
  }

  return summary;
}

export interface HelpAuditRetryResult {
  auditRecoveredIds: string[];
  auditFailedIds: string[];
  skippedIds: string[];
  errors: Array<{ id: string; stage: string; error: string }>;
  remainingKeyMap: Record<string, string>;
}

/**
 * Retries ONLY audit log writes for articles that were already updated, grouped by their
 * original deterministic idempotencyKey (max 10 per invocation). Never re-writes article docs.
 */
export async function retryHelpArticleAuditLogs(
  user: User | null,
  retryAuditKeyMap: Record<string, string>,
  action: HelpArticleBulkAction,
  options?: {
    chunkSize?: number;
    invokeChunk?: (payload: {
      ids: string[];
      action: HelpArticleBulkAction;
      idempotencyKey: string;
      retryAuditOnly: true;
    }) => Promise<any>;
  }
): Promise<HelpAuditRetryResult> {
  const chunkSize = Math.max(
    1,
    Math.min(
      HELP_ARTICLE_BULK_CHUNK_SIZE,
      Math.floor(options?.chunkSize ?? HELP_ARTICLE_BULK_CHUNK_SIZE)
    )
  );
  const grouped = new Map<string, string[]>();
  for (const [id, key] of Object.entries(retryAuditKeyMap)) {
    if (!id || !key) continue;
    const list = grouped.get(key) || [];
    list.push(id);
    grouped.set(key, list);
  }

  const invoke =
    options?.invokeChunk ??
    (async (payload: {
      ids: string[];
      action: HelpArticleBulkAction;
      idempotencyKey: string;
      retryAuditOnly: true;
    }) => adminUpdateHelpArticle(user, { bulkAction: payload }));

  const out: HelpAuditRetryResult = {
    auditRecoveredIds: [],
    auditFailedIds: [],
    skippedIds: [],
    errors: [],
    remainingKeyMap: {},
  };

  for (const [idempotencyKey, ids] of grouped.entries()) {
    for (let i = 0; i < ids.length; i += chunkSize) {
      const slice = ids.slice(i, i + chunkSize);
      try {
        const res = await invoke({
          ids: slice,
          action,
          idempotencyKey,
          retryAuditOnly: true,
        });
        const recovered: string[] = Array.isArray(res?.auditRecoveredIds)
          ? res.auditRecoveredIds
          : [];
        const stillFailed: string[] = Array.isArray(res?.auditFailedIds)
          ? res.auditFailedIds
          : [];
        const skipped: string[] = Array.isArray(res?.skippedIds) ? res.skippedIds : [];
        const readFailed: string[] = Array.isArray(res?.failedIds) ? res.failedIds : [];
        out.auditRecoveredIds.push(...recovered);
        out.skippedIds.push(...skipped);
        out.auditFailedIds.push(...stillFailed, ...readFailed);
        for (const fid of [...stillFailed, ...readFailed]) {
          out.remainingKeyMap[fid] = idempotencyKey;
        }
        if (Array.isArray(res?.errors)) {
          out.errors.push(...res.errors);
        }
      } catch (err: any) {
        out.auditFailedIds.push(...slice);
        for (const fid of slice) {
          out.remainingKeyMap[fid] = idempotencyKey;
        }
        out.errors.push({
          id: slice[0],
          stage: "network",
          error: err?.message ? String(err.message).slice(0, 180) : "Audit retry request failed.",
        });
      }
    }
  }

  return out;
}

export async function adminDeleteHelpArticle(user: User | null, id: string) {
  const headers = await authHeaders(user);
  const res = await fetch(`/api/admin/help-articles?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers,
  });
  return parseApiJson(res);
}
