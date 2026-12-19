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
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import { runDataRetentionCore } from "../../../../src/server/retention-core";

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

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload.", 400, undefined, {}, request, env);
  }

  try {
    const siteDoc = await firestoreGetDoc("settings/site", env).catch(() => null);
    const mergedBody = {
      ...body,
      policy: body?.policy || siteDoc?.dataRetentionPolicy,
    };
    const result = await runDataRetentionCore(
      {
        listCollection: (col, maxDocs) => firestoreListCollection(col, env, maxDocs),
        deleteDoc: (col, id) => firestoreDeleteDoc(`${col}/${id}`, env),
        writeAuditLog: (docId, data) => firestoreSetDoc(`audit_logs/${docId}`, data, env, false),
      },
      {
        uid: auth.uid || "webmaster",
        email: resolveWebmasterActorEmail(auth.email),
      },
      mergedBody
    );
    return jsonResponse(result.body, result.status, { "Cache-Control": "no-store" }, request, env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to run data retention cleanup.", request, env);
  }
}
