/**
 * Node / Vite dev-server HTTP handlers for Webmaster Bulk Group Import,
 * Bulk Management, Batch History, and Rollback.
 *
 * Reuses the exact same Webmaster authentication (`verifyWebmasterToken`),
 * CORS allowlist (`buildCorsHeaders`), and shared server engine (`bulk-import-core.ts`)
 * as the Cloudflare Pages Functions routes.
 */

import type { IncomingMessage, ServerResponse } from "http";
import { getFirestore } from "firebase-admin/firestore";
import { buildCorsHeaders } from "../lib/cors-config";
import { resolveWebmasterActorEmail } from "../lib/webmaster-config";
import { BULK_IMPORT_LIMITS } from "../lib/bulk-import-policy";
import { getFirebaseAdminApp, verifyWebmasterToken } from "./admin-api";
import { invalidateNodeSeoCaches } from "./seo-endpoints";
import {
  runBulkGroupsActionCore,
  runBulkImportChunkCore,
  runBulkImportHistoryCore,
  runBulkImportRollbackCore,
  runUpdateBulkImportConfigCore,
  type BulkImportStore,
} from "./bulk-import-core";

function sendJson(
  res: ServerResponse,
  data: Record<string, any>,
  status: number,
  req: IncomingMessage
) {
  const cors = buildCorsHeaders({
    requestOrigin: typeof req.headers?.origin === "string" ? req.headers.origin : undefined,
    requestUrl: req.url,
    env: process.env as any,
    methods: "GET, POST, OPTIONS",
    allowHeaders: "Content-Type, Authorization",
  });
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  for (const [k, v] of Object.entries(cors)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(data));
}

function readJsonBodyWithLimit(
  req: IncomingMessage,
  maxBytes: number
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; error: string }> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const finish = (result: { ok: true; data: unknown } | { ok: false; status: number; error: string }) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    req.on("data", (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        finish({ ok: false, status: 413, error: "Payload exceeds maximum size limit." });
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => {
      if (settled) return;
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) {
        finish({ ok: true, data: {} });
        return;
      }
      try {
        finish({ ok: true, data: JSON.parse(raw) });
      } catch {
        finish({ ok: false, status: 400, error: "Invalid JSON payload." });
      }
    });
    req.on("error", () => {
      finish({ ok: false, status: 400, error: "Failed to read request body." });
    });
  });
}

function createNodeBulkStore(firestore: FirebaseFirestore.Firestore): BulkImportStore {
  return {
    async getDoc(docPath) {
      const snap = await firestore.doc(docPath).get();
      if (!snap.exists) return null;
      return { id: snap.id, ...(snap.data() || {}) };
    },
    async setDoc(docPath, data, merge = false) {
      await firestore.doc(docPath).set(data, { merge });
    },
    async setDocMerge(docPath, data) {
      await firestore.doc(docPath).set(data, { merge: true });
    },
    async createDocIfAbsent(docPath, data) {
      try {
        await firestore.doc(docPath).create(data);
        return true;
      } catch (err: any) {
        const code = Number(err?.code);
        const msg = String(err?.message || "");
        if (code === 6 || /ALREADY_EXISTS|already exists/i.test(msg)) {
          return false;
        }
        throw err;
      }
    },
    async deleteDoc(docPath) {
      await firestore.doc(docPath).delete();
    },
    async listCollection(col, maxDocs = 5000) {
      const snap = await firestore.collection(col).limit(maxDocs).get();
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
    },
    async queryField(col, field, value, maxDocs = 100) {
      const snap = await firestore.collection(col).where(field, "==", value).limit(maxDocs).get();
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
    },
    async writeAuditLog(docId, data) {
      await firestore.collection("audit_logs").doc(docId).set(data);
    },
    async invalidateCaches() {
      invalidateNodeSeoCaches();
    },
  };
}

async function authorizeOrRespond(req: IncomingMessage, res: ServerResponse) {
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { success: false, error: authResult.error }, authResult.statusCode || 401, req);
    return null;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { success: false, error: "Server database service unavailable." }, 503, req);
    return null;
  }
  return {
    actor: {
      uid: authResult.uid || "webmaster",
      email: resolveWebmasterActorEmail(authResult.email),
    },
    store: createNodeBulkStore(getFirestore(app)),
  };
}

export async function handleAdminGroupsImportRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const ctx = await authorizeOrRespond(req, res);
  if (!ctx) return;

  const parsed = await readJsonBodyWithLimit(req, BULK_IMPORT_LIMITS.maxChunkBodyBytes);
  if (!parsed.ok) {
    sendJson(res, { success: false, error: parsed.error }, parsed.status, req);
    return;
  }
  try {
    const result = await runBulkImportChunkCore(
      ctx.store,
      ctx.actor,
      parsed.data,
      process.env as Record<string, any>
    );
    sendJson(res, result.body, result.status, req);
  } catch (err: any) {
    sendJson(res, { success: false, error: err?.message || "Bulk group import chunk failed." }, 500, req);
  }
}

export async function handleAdminGroupsBulkActionRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const ctx = await authorizeOrRespond(req, res);
  if (!ctx) return;

  const parsed = await readJsonBodyWithLimit(req, BULK_IMPORT_LIMITS.maxChunkBodyBytes);
  if (!parsed.ok) {
    sendJson(res, { success: false, error: parsed.error }, parsed.status, req);
    return;
  }
  try {
    const result = await runBulkGroupsActionCore(ctx.store, ctx.actor, parsed.data);
    sendJson(res, result.body, result.status, req);
  } catch (err: any) {
    sendJson(res, { success: false, error: err?.message || "Bulk group action failed." }, 500, req);
  }
}

export async function handleAdminGroupsImportBatchesRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "GET" && req.method !== "POST") {
    sendJson(res, { success: false, error: "Method not allowed. Use GET or POST." }, 405, req);
    return;
  }
  const ctx = await authorizeOrRespond(req, res);
  if (!ctx) return;

  try {
    if (req.method === "GET") {
      const result = await runBulkImportHistoryCore(ctx.store, process.env as Record<string, any>);
      sendJson(res, result.body, result.status, req);
      return;
    }
    const parsed = await readJsonBodyWithLimit(req, 64 * 1024);
    if (!parsed.ok) {
      sendJson(res, { success: false, error: parsed.error }, parsed.status, req);
      return;
    }
    const result = await runUpdateBulkImportConfigCore(ctx.store, ctx.actor, parsed.data);
    sendJson(res, result.body, result.status, req);
  } catch (err: any) {
    sendJson(res, { success: false, error: err?.message || "Import batches request failed." }, 500, req);
  }
}

export async function handleAdminGroupsImportRollbackRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const ctx = await authorizeOrRespond(req, res);
  if (!ctx) return;

  const parsed = await readJsonBodyWithLimit(req, 64 * 1024);
  if (!parsed.ok) {
    sendJson(res, { success: false, error: parsed.error }, parsed.status, req);
    return;
  }
  try {
    const result = await runBulkImportRollbackCore(ctx.store, ctx.actor, parsed.data);
    sendJson(res, result.body, result.status, req);
  } catch (err: any) {
    sendJson(res, { success: false, error: err?.message || "Import rollback request failed." }, 500, req);
  }
}
