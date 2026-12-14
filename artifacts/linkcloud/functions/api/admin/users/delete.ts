import { corsPreflightResponse, jsonResponse, errorResponse, type Env } from "../../email-change/_common";
import { getServiceAccount, getGoogleAccessToken } from "../../email-change/_firebase-admin";
import { firestoreGetDoc, firestoreSetDoc, firestoreDeleteDoc, firestoreListCollection } from "../../email-change/_firestore";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";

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

  const callerUid = auth.uid!;
  const callerEmail = resolveWebmasterActorEmail(auth.email);

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400, undefined, {}, request, env);
  }

  const targetUid = (body.uid || "").trim();
  const reason = body.reason || "Webmaster administrative deletion";

  if (!targetUid) {
    return errorResponse("Missing or invalid 'uid' parameter", 400, undefined, {}, request, env);
  }

  // Strict Webmaster Protection: Webmaster accounts cannot be deleted via the user management API
  if (targetUid === callerUid) {
    return errorResponse("Self-Protection: You cannot delete your active Webmaster account.", 403, undefined, {}, request, env);
  }

  const encodedTargetUid = encodeURIComponent(targetUid);
  try {
    const targetWebmasterDoc = await firestoreGetDoc(`webmaster/${encodedTargetUid}`, env);
    const targetUserDoc = await firestoreGetDoc(`users/${encodedTargetUid}`, env);

    const isTargetWebmaster = Boolean(
      (targetWebmasterDoc && (targetWebmasterDoc.role === "webmaster" || targetWebmasterDoc.active === true)) ||
      (targetUserDoc && targetUserDoc.role === "webmaster")
    );

    if (isTargetWebmaster) {
      // Last-Webmaster safeguard check
      const activeWebmasters = await firestoreListCollection("webmaster", env, 50);
      const activeCount = activeWebmasters.filter(
        (doc) => doc.active !== false && (doc.role === "webmaster" || !doc.role)
      ).length;

      if (activeCount <= 1) {
        return errorResponse("Forbidden: Cannot delete the last remaining active Webmaster account in the system.", 403, undefined, {}, request, env);
      }

      return errorResponse("Security Protection: Webmaster accounts cannot be deleted through the user management API.", 403, undefined, {}, request, env);
    }

    const nowIso = new Date().toISOString();
    const userData = await firestoreGetDoc(`users/${encodedTargetUid}`, env);

    const targetEmail = userData?.email || "";
    const targetPhone = userData?.phone || "";
    const targetAccountUid = userData?.accountUid || targetUid;

    // 1. Delete from Firebase Auth if service account is available
    const sa = getServiceAccount(env);
    let authDeleted = false;
    if (sa) {
      try {
        const accessToken = await getGoogleAccessToken(sa);
        await fetch("https://identitytoolkit.googleapis.com/v1/accounts:delete", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ localId: targetUid }),
        });
        authDeleted = true;
      } catch (e: any) {
        console.warn("[Cloudflare Admin] Auth delete warning:", e.message);
      }
    }

    // 2. Write tombstone to /deletedAccounts
    await firestoreSetDoc(
      `deletedAccounts/${encodedTargetUid}`,
      {
        uid: targetUid,
        accountUid: targetAccountUid,
        email: targetEmail,
        phone: targetPhone,
        deletedAt: nowIso,
        deletedBy: callerEmail,
        deletedByUid: callerUid,
        reason,
      },
      env,
      false
    );

    // 3. Remove user document and indexes
    await firestoreDeleteDoc(`users/${encodedTargetUid}`, env);
    if (targetEmail) {
      await firestoreDeleteDoc(`emailIndex/${encodeURIComponent(targetEmail.toLowerCase())}`, env);
    }
  if (targetPhone) {
    const digits = targetPhone.replace(/\D/g, "").slice(-10);
    const phoneKeys = Array.from(
      new Set([
        targetPhone,
        ...(digits.length === 10 ? [`+91${digits}`, `+91 ${digits}`, digits] : []),
      ])
    );
    for (const pk of phoneKeys) {
      await firestoreDeleteDoc(`mobileIndex/${encodeURIComponent(pk)}`, env).catch(() => {});
    }
  }

  // 4. Write audit log
  const auditId = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  await firestoreSetDoc(
    `audit_logs/${auditId}`,
    {
      action: "USER_DELETED_ADMIN",
      targetUid,
      actorUid: callerUid,
      details: {
        targetAccountUid,
        targetEmail,
        actorEmail: callerEmail,
        reason,
      },
      createdAt: nowIso,
      timestamp: nowIso,
    },
    env,
    false
  );

    return jsonResponse(
      {
        success: true,
        uid: targetUid,
        authDeleted,
        timestamp: nowIso,
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to delete user.", request, env);
  }
}
