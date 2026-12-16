import { clearLoginLockout } from "../../../../src/lib/auth-throttle";
import { dispatchManagedTemplateEmail } from "../../../../src/lib/managed-email-dispatch";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import { createCfMailStore } from "../../_mail-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../../email-change/_common";
import { getGoogleAccessToken, getServiceAccount } from "../../email-change/_firebase-admin";
import { firestoreListCollection, firestoreGetDoc, firestoreSetDoc } from "../../email-change/_firestore";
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

  const callerUid = auth.uid!;
  const callerEmail = resolveWebmasterActorEmail(auth.email);

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400, undefined, {}, request, env);
  }

  const targetUid = (body.uid || "").trim();
  const status = (body.status || "").trim();
  const rawReason = typeof body.reason === "string" ? body.reason.trim() : "";
  const rawSuspendedUntil =
    typeof body.suspendedUntil === "string" && body.suspendedUntil.trim()
      ? body.suspendedUntil.trim()
      : null;

  if (!targetUid) {
    return errorResponse("Missing or invalid 'uid' parameter", 400, undefined, {}, request, env);
  }

  const shouldDisable = status === "suspended" || status === "banned";
  if (shouldDisable && rawReason.length < 10) {
    return errorResponse("A moderation reason of at least 10 characters is required.", 400, undefined, {}, request, env);
  }

  if (
    targetUid === callerUid &&
    (status === "suspended" || status === "banned" || status === "deleted" || status === "inactive")
  ) {
    return errorResponse("Self-Protection: You cannot suspend, ban, or deactivate your active Webmaster account.", 403, undefined, {}, request, env);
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
      const activeWebmasters = await firestoreListCollection("webmaster", env, 50);
      const activeCount = activeWebmasters.filter(
        (doc) => doc.active !== false && (doc.role === "webmaster" || !doc.role)
      ).length;

      if (activeCount <= 1) {
        return errorResponse("Forbidden: Cannot deactivate or alter the status of the last remaining active Webmaster account in the system.", 403, undefined, {}, request, env);
      }

      return errorResponse("Security Protection: You cannot alter the status of a protected Webmaster account.", 403, undefined, {}, request, env);
    }

    const nowIso = new Date().toISOString();
    const decisionId = status === "banned" ? `ban_${targetUid}_${Date.now()}` : undefined;
    const appealReference = status === "banned" ? `APL-${targetUid.slice(0, 8).toUpperCase()}-${String(Date.now()).slice(-4)}` : undefined;

    // 1. Update Firebase Auth user state
    const sa = getServiceAccount(env);
    let authUpdated = false;
    if (sa) {
      try {
        const accessToken = await getGoogleAccessToken(sa);
        await fetch("https://identitytoolkit.googleapis.com/v1/accounts:update", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            localId: targetUid,
            disableUser: shouldDisable,
          }),
        });
        authUpdated = true;
      } catch (e: any) {
        console.warn("[Cloudflare Admin] Auth disable error:", e?.message);
      }
    }

    // 2. Update Firestore user document
    const updateFields: Record<string, any> = {
      status,
      active: status === "active",
      suspended: status === "suspended",
      banned: status === "banned",
      updatedAt: nowIso,
      statusUpdatedBy: callerEmail,
      statusUpdatedAt: nowIso,
      moderatedBy: callerUid,
    };

    const store = createCfMailStore(env);

    if (status === "suspended") {
      updateFields.moderationReason = rawReason;
      updateFields.suspensionReason = rawReason;
      updateFields.suspendedUntil = rawSuspendedUntil;
      updateFields.suspendedAt = nowIso;
    } else if (status === "banned") {
      updateFields.moderationReason = rawReason;
      updateFields.banReason = rawReason;
      updateFields.suspendedUntil = null;
      updateFields.bannedAt = nowIso;
      updateFields.decisionId = decisionId;
      updateFields.appealReference = appealReference;
    } else if (status === "active") {
      updateFields.moderationReason = null;
      updateFields.suspensionReason = null;
      updateFields.banReason = null;
      updateFields.suspendedUntil = null;
      updateFields.activatedAt = nowIso;
      // Clear login lockout counter immediately on Webmaster restoration
      await clearLoginLockout(store, targetUid);
    }

    await firestoreSetDoc(`users/${encodedTargetUid}`, updateFields, env, true);

    // 3. Create notification record for user
    const notifId = `notif_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const notifTitle =
      status === "suspended"
        ? "Account Suspended"
        : status === "banned"
        ? "Account Banned"
        : "Account Re-activated";
    const notifMessage =
      status === "suspended"
        ? `Your account has been suspended. Reason: ${rawReason}${rawSuspendedUntil ? ` (Until: ${new Date(rawSuspendedUntil).toLocaleString()})` : " (Indefinite)"}.`
        : status === "banned"
        ? `Your account has been permanently banned. Reason: ${rawReason}.`
        : "Your LinkCloud account has been restored to active status by Webmaster.";

    await firestoreSetDoc(
      `notifications/${notifId}`,
      {
        userId: targetUid,
        title: notifTitle,
        message: notifMessage,
        type: status === "active" ? "approval" : "rejection",
        read: false,
        createdAt: nowIso,
      },
      env,
      false
    ).catch(() => {});

    // 4. Write audit log
    const auditId = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    await firestoreSetDoc(
      `audit_logs/${auditId}`,
      {
        action: shouldDisable ? (status === "banned" ? "USER_BANNED" : "USER_SUSPENDED") : "USER_STATUS_UPDATED",
        targetUid,
        actorUid: callerUid,
        actorEmail: callerEmail,
        details: {
          newStatus: status,
          disabled: shouldDisable,
          reason: rawReason || undefined,
          suspendedUntil: rawSuspendedUntil || undefined,
          actorEmail: callerEmail,
        },
        createdAt: nowIso,
        timestamp: nowIso,
      },
      env,
      false
    ).catch(() => {});

    // 5. Send managed transactional lifecycle email server-side
    const targetEmail = typeof targetUserDoc?.email === "string" ? targetUserDoc.email.trim().toLowerCase() : "";
    let emailDispatched = false;
    if (targetEmail && (status === "suspended" || status === "banned" || status === "active")) {
      const origin = env.APP_URL || env.VITE_APP_URL || new URL(request.url).origin;
      const key = status === "suspended" ? "susp" : status === "banned" ? "ban" : "react";
      const event = status === "suspended" ? "suspension" : status === "banned" ? "ban" : "reactivation";
      const mailRes = await dispatchManagedTemplateEmail({
        store,
        env,
        key,
        event,
        to: targetEmail,
        uid: targetUid,
        actorUid: callerUid,
        actorEmail: callerEmail,
        userData: targetUserDoc,
        user: {
          fullName: targetUserDoc?.displayName || "LinkCloud Member",
          accountUid: targetUserDoc?.accountUid || targetUid,
          email: targetEmail,
          phone: targetUserDoc?.phone || "",
          createdAt: targetUserDoc?.createdAt,
        },
        extra: {
          reason: rawReason,
          suspendedUntil: rawSuspendedUntil || "",
          decisionId: decisionId || "",
          appealReference: appealReference || "",
        },
        appUrl: origin,
        idempotencyKey: `${event}:${targetUid}:${Math.floor(Date.now() / 60000)}`,
      }).catch(() => null);
      emailDispatched = Boolean(mailRes?.sent || mailRes?.queued);
    }

    return jsonResponse(
      {
        success: true,
        uid: targetUid,
        status,
        disabled: shouldDisable,
        authUpdated,
        emailDispatched,
        timestamp: nowIso,
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to update user status.", request, env);
  }
}
