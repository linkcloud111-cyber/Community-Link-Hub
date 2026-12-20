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
import {
  runBulkImportHistoryCore,
  runUpdateBulkImportConfigCore,
  type BulkImportStore,
} from "../../../../src/server/bulk-import-core";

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
  return corsPreflightResponse(context?.request, context?.env, "GET, POST, OPTIONS");
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  try {
    const result = await runBulkImportHistoryCore(
      createCfStore(env, request.url),
      env as Record<string, any>
    );
    return jsonResponse(result.body, result.status, { "Cache-Control": "no-store" }, request, env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to load import batch history.", request, env);
  }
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

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload.", 400, undefined, {}, request, env);
  }

  try {
    const result = await runUpdateBulkImportConfigCore(
      createCfStore(env, request.url),
      {
        uid: auth.uid || "webmaster",
        email: resolveWebmasterActorEmail(auth.email),
      },
      body
    );
    return jsonResponse(result.body, result.status, { "Cache-Control": "no-store" }, request, env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to update bulk import settings.", request, env);
  }
}
