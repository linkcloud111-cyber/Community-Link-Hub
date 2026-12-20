import {
  corsPreflightResponse,
  errorResponse,
  jsonResponse,
  type Env,
} from "../../email-change/_common";
import {
  firestoreCreateDocIfAbsent,
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestoreRunQueryField,
  firestoreSetDoc,
} from "../../email-change/_firestore";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";
import { invalidateCfDirectoryCaches } from "../../../_cache";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import { BULK_IMPORT_LIMITS } from "../../../../src/lib/bulk-import-policy";
import { runBulkImportChunkCore, type BulkImportStore } from "../../../../src/server/bulk-import-core";

function createCfStore(env: Env, requestUrl: string): BulkImportStore {
  return {
    getDoc: (p) => firestoreGetDoc(p, env),
    setDoc: (p, d, merge = false) => firestoreSetDoc(p, d, env, merge),
    setDocMerge: (p, d) => firestoreSetDoc(p, d, env, true),
    createDocIfAbsent: (p, d) => firestoreCreateDocIfAbsent(p, d, env),
    deleteDoc: (p) => firestoreDeleteDoc(p, env),
    listCollection: (col, maxDocs = 5000) => firestoreListCollection(col, env, maxDocs),
    queryField: (col, field, val, maxDocs = 100) =>
      firestoreRunQueryField(col, field, "EQUAL", val, env, maxDocs),
    writeAuditLog: (docId, data) => firestoreSetDoc(`audit_logs/${docId}`, data, env, false),
    invalidateCaches: () => invalidateCfDirectoryCaches(requestUrl),
  };
}

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS");
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  let rawText = "";
  try {
    rawText = await request.text();
  } catch {
    return errorResponse("Failed to read request body.", 400, undefined, {}, request, env);
  }
  if (rawText.length > BULK_IMPORT_LIMITS.maxChunkBodyBytes) {
    return errorResponse("Chunk payload exceeds maximum size limit.", 413, undefined, {}, request, env);
  }

  let body: unknown = null;
  try {
    body = JSON.parse(rawText);
  } catch {
    return errorResponse("Invalid JSON payload.", 400, undefined, {}, request, env);
  }

  try {
    const result = await runBulkImportChunkCore(
      createCfStore(env, request.url),
      {
        uid: auth.uid || "webmaster",
        email: resolveWebmasterActorEmail(auth.email),
      },
      body,
      env as Record<string, any>
    );
    return jsonResponse(result.body, result.status, { "Cache-Control": "no-store" }, request, env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Bulk group import chunk failed.", request, env);
  }
}
