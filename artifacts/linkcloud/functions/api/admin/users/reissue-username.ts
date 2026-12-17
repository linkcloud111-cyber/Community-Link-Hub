import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import { reissueUsername } from "../../../../src/server/username-core";
import { createCfUsernameStore } from "../../_username-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../../email-change/_common";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";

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
    return errorResponse("Invalid JSON payload", 400, undefined, {}, request, env);
  }

  const targetUid = typeof body?.uid === "string" ? body.uid.trim() : "";
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 200) : "";
  if (!targetUid) {
    return errorResponse("Missing or invalid 'uid' parameter.", 400, undefined, {}, request, env);
  }

  try {
    const adapter = createCfUsernameStore(env);
    const result = await reissueUsername(adapter, {
      uid: targetUid,
      actorUid: auth.uid!,
      actorEmail: resolveWebmasterActorEmail(auth.email),
      reason,
    });
    return jsonResponse({ success: true, ...result }, 200, {}, request, env);
  } catch (err: any) {
    const msg = String(err?.message || "");
    if (msg.includes("not found")) {
      return errorResponse(msg, 404, undefined, {}, request, env);
    }
    return handleAdminFirestoreError(err, "Failed to reissue username.", request, env);
  }
}
