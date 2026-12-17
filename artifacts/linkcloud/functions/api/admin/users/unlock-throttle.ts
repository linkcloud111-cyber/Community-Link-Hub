import { clearLoginLockout } from "../../../../src/lib/auth-throttle";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import { createCfMailStore } from "../../_mail-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../../email-change/_common";
import { firestoreGetDoc, firestoreSetDoc } from "../../email-change/_firestore";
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
  if (!targetUid) {
    return errorResponse("Missing or invalid 'uid' parameter.", 400, undefined, {}, request, env);
  }

  try {
    const userDoc = await firestoreGetDoc(`users/${encodeURIComponent(targetUid)}`, env);
    if (!userDoc) {
      return errorResponse("User account not found.", 404, undefined, {}, request, env);
    }

    const store = createCfMailStore(env);
    await clearLoginLockout(store, targetUid);

    const nowIso = new Date().toISOString();
    const auditId = `audit_unlock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await firestoreSetDoc(
      `audit_logs/${encodeURIComponent(auditId)}`,
      {
        action: "USER_LOGIN_THROTTLE_UNLOCKED",
        targetUid,
        actorUid: auth.uid!,
        details: {
          actorEmail: resolveWebmasterActorEmail(auth.email),
          accountUid: userDoc.accountUid || targetUid,
        },
        createdAt: nowIso,
        timestamp: nowIso,
      },
      env,
      false
    ).catch(() => {});

    return jsonResponse({ success: true, uid: targetUid, unlocked: true }, 200, {}, request, env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to unlock login throttle.", request, env);
  }
}
