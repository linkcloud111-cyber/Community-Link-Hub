import {
  corsPreflightResponse,
  errorResponse,
  jsonResponse,
  type Env,
} from "../../email-change/_common";
import {
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestoreSetDoc,
} from "../../email-change/_firestore";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";
import { invalidateCfDirectoryCaches } from "../../../_cache";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import { runAdminCountersRecountCore } from "../../../../src/server/group-counters-core";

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

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload.", 400, undefined, {}, request, env);
  }

  try {
    const result = await runAdminCountersRecountCore(
      {
        getDoc: (docPath) => firestoreGetDoc(docPath, env),
        setDocMerge: (docPath, data) => firestoreSetDoc(docPath, data, env, true),
        deleteDoc: (docPath) => firestoreDeleteDoc(docPath, env),
        listCollection: (col, maxDocs) => firestoreListCollection(col, env, maxDocs),
        writeAuditLog: (docId, data) => firestoreSetDoc(`audit_logs/${docId}`, data, env, false),
        invalidateCaches: () => invalidateCfDirectoryCaches(request.url),
      },
      {
        uid: auth.uid || "webmaster",
        email: resolveWebmasterActorEmail(auth.email),
      },
      body
    );

    return jsonResponse(result.body, result.status, { "Cache-Control": "no-store" }, request, env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to recount directory counters.", request, env);
  }
}
