import { DELETION_REJECT_COOLDOWN_MS } from "../../../../src/lib/auth-policy";
import { maskEmailAddress } from "../../../../src/lib/email-templates";
import { dispatchManagedTemplateEmail } from "../../../../src/lib/managed-email-dispatch";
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

  const callerUid = auth.uid!;
  const callerEmail = resolveWebmasterActorEmail(auth.email);

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400, undefined, {}, request, env);
  }

  const requestId = typeof body.requestId === "string" ? body.requestId.trim() : "";
  const targetUid = typeof body.uid === "string" ? body.uid.trim() : "";
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  const nextSteps = typeof body.nextSteps === "string" ? body.nextSteps.trim().slice(0, 500) : "";

  if (!requestId || !targetUid) {
    return errorResponse("Missing requestId or uid.", 400, undefined, {}, request, env);
  }
  if (reason.length < 10) {
    return errorResponse("Please provide a rejection reason of at least 10 characters.", 400, undefined, {}, request, env);
  }

  try {
    const encodedReqId = encodeURIComponent(requestId);
    const encodedUid = encodeURIComponent(targetUid);
    const [reqDoc, userDoc] = await Promise.all([
      firestoreGetDoc(`deletionRequests/${encodedReqId}`, env),
      firestoreGetDoc(`users/${encodedUid}`, env),
    ]);

    if (!reqDoc) {
      return errorResponse(`Deletion request record '${requestId}' was not found.`, 404, undefined, {}, request, env);
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const cooldownUntilIso = new Date(nowMs + DELETION_REJECT_COOLDOWN_MS).toISOString();

    await firestoreSetDoc(
      `deletionRequests/${encodedReqId}`,
      {
        status: "rejected",
        rejectedAt: nowIso,
        rejectedBy: callerUid,
        rejectedByEmail: callerEmail,
        reviewedAt: nowIso,
        reviewedBy: callerUid,
        reviewedByEmail: callerEmail,
        rejectionReason: reason,
        nextSteps: nextSteps || null,
        cooldownUntil: cooldownUntilIso,
        updatedAt: nowIso,
      },
      env,
      true
    );

    if (userDoc) {
      await firestoreSetDoc(
        `users/${encodedUid}`,
        {
          deletionRequested: false,
          deletionStatus: "rejected",
          deletionRejectedAt: nowIso,
          deletionRejectionReason: reason,
          deletionRejectionNextSteps: nextSteps || null,
          deletionCooldownUntil: cooldownUntilIso,
          updatedAt: nowIso,
        },
        env,
        true
      );
    }

    const notifId = `notif_delrej_${targetUid}_${nowMs}`;
    await firestoreSetDoc(
      `notifications/${notifId}`,
      {
        userId: targetUid,
        title: "Account Deletion Request Rejected",
        message: `Your account deletion request was reviewed and rejected. Reason: ${reason}. You may submit a new request after 7 days.`,
        type: "rejection",
        read: false,
        createdAt: nowIso,
      },
      env,
      false
    ).catch(() => {});

    const targetEmail = typeof userDoc?.email === "string" ? userDoc.email.trim().toLowerCase() : "";
    let emailDispatched = false;
    if (targetEmail && targetEmail.includes("@")) {
      const origin = env.APP_URL || env.VITE_APP_URL || new URL(request.url).origin;
      const mailRes = await dispatchManagedTemplateEmail({
        store: createCfMailStore(env),
        env,
        key: "delrej",
        event: "deletion_rejected",
        to: targetEmail,
        uid: targetUid,
        actorUid: callerUid,
        actorEmail: callerEmail,
        userData: userDoc,
        user: {
          fullName: userDoc?.displayName || "LinkCloud Member",
          accountUid: userDoc?.accountUid || targetUid,
          username: userDoc?.username || "",
          email: targetEmail,
          phone: userDoc?.phone || "",
          createdAt: userDoc?.createdAt,
        },
        extra: { reason, nextSteps: nextSteps || undefined, requestId, reviewedBy: callerEmail },
        appUrl: origin,
        idempotencyKey: `delrej:${requestId}`,
      }).catch(() => null);
      emailDispatched = Boolean(mailRes?.sent || mailRes?.queued);
    }

    const auditId = `audit_delrej_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
    await firestoreSetDoc(
      `audit_logs/${auditId}`,
      {
        action: "USER_DELETION_REJECTED",
        targetUid,
        actorUid: callerUid,
        details: {
          requestId,
          emailMasked: maskEmailAddress(targetEmail),
          reason,
        },
        createdAt: nowIso,
        timestamp: nowIso,
      },
      env,
      false
    ).catch(() => {});

    return jsonResponse(
      {
        success: true,
        requestId,
        uid: targetUid,
        cooldownUntil: cooldownUntilIso,
        emailDispatched,
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to reject deletion request.", request, env);
  }
}
