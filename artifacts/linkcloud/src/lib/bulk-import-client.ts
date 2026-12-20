/**
 * Client-side helpers for Webmaster Bulk Group Import, Bulk Management,
 * Batch History, and Rollback.
 *
 * Includes:
 *  - Authenticated fetch helper using Firebase ID token
 *  - Exponential backoff retry on 503 transient errors ONLY (never retries row errors)
 *  - Resume state persistence in sessionStorage across browser reloads
 *  - Formula-safe CSV download helper reusing `src/lib/csv.ts`
 */

import { auth } from "./firebase";
import { buildCsvDocument } from "./csv";
import { BULK_IMPORT_LIMITS, type BulkActionType } from "./bulk-import-policy";

const RESUME_STORAGE_KEY = "linkcloud_bulk_import_resume_v1";

export interface BulkImportConfigSummary {
  enabled: boolean;
  dailyWriteBudget: number;
  killedByEnv: boolean;
  writesUsedToday: number;
  sparkDailyWriteLimit: number;
}

export interface ImportBatchSummary {
  id: string;
  fileName: string;
  sourceType: string;
  status: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  totalRows: number;
  processedRows: number;
  chunkSize: number;
  completedChunks: number[];
  counts: {
    created: number;
    duplicates: number;
    failed: number;
    skipped: number;
    rolledBack: number;
  };
  summary?: string;
}

export interface ImportRowOutcome {
  rowNumber: number;
  status: "created" | "duplicate" | "failed";
  groupId?: string;
  isCustomCity?: boolean;
  reason?: string;
}

export interface BulkImportResumeState {
  batchId: string;
  fileName: string;
  sourceType: "csv" | "paste" | "manual";
  rows: Array<Record<string, any>>;
  nextChunkIndex: number;
  totalChunks: number;
  outcomes: ImportRowOutcome[];
  counts: { created: number; duplicates: number; failed: number };
  paused: boolean;
  updatedAt: string;
}

export function saveBulkImportResumeState(state: BulkImportResumeState | null): void {
  try {
    if (!state) {
      sessionStorage.removeItem(RESUME_STORAGE_KEY);
      return;
    }
    sessionStorage.setItem(RESUME_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-mode failures
  }
}

export function loadBulkImportResumeState(): BulkImportResumeState | null {
  try {
    const raw = sessionStorage.getItem(RESUME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.batchId !== "string" || !Array.isArray(parsed.rows)) return null;
    return parsed as BulkImportResumeState;
  } catch {
    return null;
  }
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "_") || "export.csv";
  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = safeName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadErrorReportCsv(
  filename: string,
  rows: ReadonlyArray<{ rowNumber: number; status: string; reason: string; name?: string; joinUrl?: string }>
): void {
  const csv = buildCsvDocument(
    ["Row #", "Status", "Group Name", "Invite Link", "Reason"],
    rows.map((r) => [r.rowNumber, r.status, r.name || "", r.joinUrl || "", r.reason])
  );
  triggerCsvDownload(filename, csv);
}

async function getBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("Authentication required. Please sign in as Webmaster.");
  }
  return user.getIdToken();
}

async function authJsonFetch<T = any>(
  path: string,
  init: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const token = await getBearerToken();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const resp = await fetch(path, { ...init, headers });
  let data: any = {};
  try {
    data = await resp.json();
  } catch {
    data = { success: false, error: `Request failed (HTTP ${resp.status}).` };
  }
  return { ok: resp.ok, status: resp.status, data };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function postImportChunkWithBackoff(
  payload: {
    batchId: string;
    fileName: string;
    sourceType: "csv" | "paste" | "manual";
    chunkIndex: number;
    totalRows: number;
    isFinalChunk: boolean;
    rows: Array<Record<string, any>>;
  },
  onRetry?: (attempt: number, delayMs: number) => void
): Promise<{ ok: boolean; status: number; transient: boolean; data: any }> {
  let attempt = 0;
  while (true) {
    try {
      const res = await authJsonFetch("/api/admin/groups/import", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (res.status === 503 && res.data?.code !== "BULK_IMPORT_DISABLED" && attempt < BULK_IMPORT_LIMITS.maxTransientRetries) {
        const delay = Math.min(
          BULK_IMPORT_LIMITS.maxBackoffMs,
          BULK_IMPORT_LIMITS.minBackoffMs * Math.pow(2, attempt)
        );
        attempt++;
        onRetry?.(attempt, delay);
        await sleep(delay);
        continue;
      }
      return {
        ok: res.ok,
        status: res.status,
        transient: res.status === 503 && res.data?.code !== "BULK_IMPORT_DISABLED",
        data: res.data,
      };
    } catch {
      if (attempt < BULK_IMPORT_LIMITS.maxTransientRetries) {
        const delay = Math.min(
          BULK_IMPORT_LIMITS.maxBackoffMs,
          BULK_IMPORT_LIMITS.minBackoffMs * Math.pow(2, attempt)
        );
        attempt++;
        onRetry?.(attempt, delay);
        await sleep(delay);
        continue;
      }
      return {
        ok: false,
        status: 0,
        transient: true,
        data: { success: false, error: "Network error while sending chunk." },
      };
    }
  }
}

export async function fetchImportHistory(): Promise<{
  batches: ImportBatchSummary[];
  groupToBatch: Record<string, string>;
  config: BulkImportConfigSummary;
}> {
  const res = await authJsonFetch("/api/admin/groups/import-batches", { method: "GET" });
  if (!res.ok) {
    throw new Error(res.data?.error || "Failed to load import batch history.");
  }
  return {
    batches: Array.isArray(res.data?.batches) ? res.data.batches : [],
    groupToBatch: res.data?.groupToBatch && typeof res.data.groupToBatch === "object" ? res.data.groupToBatch : {},
    config: res.data?.config || {
      enabled: true,
      dailyWriteBudget: BULK_IMPORT_LIMITS.defaultDailyWriteBudget,
      killedByEnv: false,
      writesUsedToday: 0,
      sparkDailyWriteLimit: BULK_IMPORT_LIMITS.sparkDailyWriteLimit,
    },
  };
}

export async function updateBulkImportConfig(payload: {
  enabled?: boolean;
  dailyWriteBudget?: number;
}): Promise<BulkImportConfigSummary> {
  const res = await authJsonFetch("/api/admin/groups/import-batches", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(res.data?.error || "Failed to update bulk import settings.");
  }
  return res.data.config;
}

export async function runBulkGroupsAction(payload: {
  action: BulkActionType;
  groupIds: string[];
  reason?: string;
  mode?: "dry-run" | "apply";
  updates?: Record<string, any>;
}): Promise<any> {
  const res = await authJsonFetch("/api/admin/groups/bulk", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(res.data?.error || "Bulk group action failed.");
  }
  return res.data;
}

export async function runBulkGroupsActionChunked(payload: {
  action: BulkActionType;
  groupIds: string[];
  reason?: string;
  mode?: "dry-run" | "apply";
  updates?: Record<string, any>;
}): Promise<{
  updatedIds: string[];
  notFoundIds: string[];
  failedIds: string[];
  preview: Array<{ id: string; name: string; changes: Record<string, { before: any; after: any }> }>;
}> {
  const maxIds = BULK_IMPORT_LIMITS.maxBulkActionIds;
  const updatedIds: string[] = [];
  const notFoundIds: string[] = [];
  const failedIds: string[] = [];
  const preview: Array<{ id: string; name: string; changes: Record<string, { before: any; after: any }> }> = [];

  for (let i = 0; i < payload.groupIds.length; i += maxIds) {
    const slice = payload.groupIds.slice(i, i + maxIds);
    const data = await runBulkGroupsAction({ ...payload, groupIds: slice });
    if (Array.isArray(data.updatedIds)) updatedIds.push(...data.updatedIds);
    if (Array.isArray(data.notFoundIds)) notFoundIds.push(...data.notFoundIds);
    if (Array.isArray(data.failedIds)) failedIds.push(...data.failedIds);
    if (Array.isArray(data.preview)) preview.push(...data.preview);
  }
  return { updatedIds, notFoundIds, failedIds, preview };
}

export async function runBatchRollback(payload: {
  batchId: string;
  mode: "dry-run" | "apply";
  confirmationPhrase?: string;
}): Promise<any> {
  const res = await authJsonFetch("/api/admin/groups/import-rollback", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(res.data?.error || "Batch rollback request failed.");
  }
  return res.data;
}
