import {
  MS_PER_MINUTE,
  MS_PER_SECOND,
  canonicalGmailKey,
  parseSuspensionDurationLabel,
} from "../../../../src/lib/auth-policy";
import { clearLoginLockout } from "../../../../src/lib/auth-throttle";
import { normalizeIndianMobileNumber } from "../../../../src/lib/group-validation";
import { dispatchManagedTemplateEmail } from "../../../../src/lib/managed-email-dispatch";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import { createCfMailStore } from "../../_mail-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../../email-change/_common";
import { getGoogleAccessToken, getServiceAccount } from "../../email-change/_firebase-admin";
import {
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestoreRunQueryField,
  firestoreSetDoc,
} from "../../email-change/_firestore";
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
  const rawPolicy = typeof body.violatedPolicy === "string" ? body.violatedPolicy.trim().slice(0, 120) : "";
  const rawDuration = typeof body.suspensionDuration === "string" ? body.suspensionDuration.trim().slice(0, 40) : "";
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

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const refStamp = `${targetUid.slice(0, 8).toUpperCase()}-${String(nowMs).slice(-6)}`;
    const decisionId =
      status === "banned" || status === "suspended"
        ? `DEC-${refStamp}`
        : undefined;
    const appealReference = status === "banned" ? `APL-${refStamp}` : undefined;
    const durationLabel = rawDuration ? parseSuspensionDurationLabel(rawDuration) : "";

    // 1. Update Firebase Auth user state & revoke refresh tokens when disabling
    const sa = getServiceAccount(env);
    let authUpdated = false;
    if (sa) {
      try {
        const accessToken = await getGoogleAccessToken(sa);
        const updatePayload: Record<string, any> = {
          localId: targetUid,
          disableUser: shouldDisable,
        };
        if (shouldDisable) {
          updatePayload.validSince = Math.floor(nowMs / MS_PER_SECOND);
        }
        await fetch("https://identitytoolkit.googleapis.com/v1/accounts:update", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(updatePayload),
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

    const targetEmail = typeof targetUserDoc?.email === "string" ? targetUserDoc.email.trim().toLowerCase() : "";
    const targetCanonicalEmail = targetEmail ? canonicalGmailKey(targetEmail) : "";
    const targetPhone = typeof targetUserDoc?.phone === "string" ? targetUserDoc.phone.trim() : "";

    if (status === "suspended") {
      updateFields.moderationReason = rawReason;
      updateFields.suspensionReason = rawReason;
      updateFields.violatedPolicy = rawPolicy || null;
      updateFields.suspensionDuration = rawDuration || null;
      updateFields.suspendedUntil = rawSuspendedUntil;
      updateFields.suspendedAt = nowIso;
      updateFields.decisionId = decisionId;
      updateFields.pendingEmail = null;
      updateFields.activeEmailChangeRequestId = null;
    } else if (status === "banned") {
      updateFields.moderationReason = rawReason;
      updateFields.banReason = rawReason;
      updateFields.violatedPolicy = rawPolicy || null;
      updateFields.suspensionDuration = null;
      updateFields.suspendedUntil = null;
      updateFields.bannedAt = nowIso;
      updateFields.decisionId = decisionId;
      updateFields.appealReference = appealReference;
      updateFields.pendingEmail = null;
      updateFields.activeEmailChangeRequestId = null;

      for (const ek of Array.from(new Set([targetEmail, targetCanonicalEmail].filter(Boolean)))) {
        await firestoreSetDoc(
          `bannedEmails/${encodeURIComponent(ek)}`,
          { uid: targetUid, email: targetEmail, decisionId, bannedAt: nowIso, reason: rawReason },
          env,
          true
        ).catch(() => {});
      }
      if (targetPhone) {
        const pNorm = normalizeIndianMobileNumber(targetPhone);
        const pKey = pNorm.valid ? pNorm.canonical : targetPhone;
        await firestoreSetDoc(
          `bannedPhones/${encodeURIComponent(pKey)}`,
          { uid: targetUid, phone: pKey, decisionId, bannedAt: nowIso, reason: rawReason },
          env,
          true
        ).catch(() => {});
      }
    } else if (status === "active") {
      updateFields.moderationReason = null;
      updateFields.suspensionReason = null;
      updateFields.banReason = null;
      updateFields.violatedPolicy = null;
      updateFields.suspensionDuration = null;
      updateFields.suspendedUntil = null;
      updateFields.activatedAt = nowIso;
      await clearLoginLockout(store, targetUid);

      for (const ek of Array.from(new Set([targetEmail, targetCanonicalEmail].filter(Boolean)))) {
        await firestoreDeleteDoc(`bannedEmails/${encodeURIComponent(ek)}`, env).catch(() => {});
      }
      if (targetPhone) {
        const pNorm = normalizeIndianMobileNumber(targetPhone);
        const pKeys = pNorm.valid ? pNorm.variations : [targetPhone];
        for (const pk of Array.from(new Set([targetPhone, ...pKeys]))) {
          await firestoreDeleteDoc(`bannedPhones/${encodeURIComponent(pk)}`, env).catch(() => {});
        }
      }
    }

    if (shouldDisable) {
      // Cancel any pending email change requests immediately when restricting account
      await firestoreSetDoc(
        `users/${encodedTargetUid}/emailChanges/active`,
        { status: "CANCELLED", cancelledReason: `account_${status}`, updatedAt: nowMs },
        env,
        true
      ).catch(() => {});
      const pendingReqs = await firestoreRunQueryField("emailChangeRequests", "userId", "EQUAL", targetUid, env, 10).catch(() => []);
      for (const reqDoc of pendingReqs) {
        if (reqDoc && (reqDoc.status === "pending" || reqDoc.status === "processing")) {
          await firestoreSetDoc(
            `emailChangeRequests/${encodeURIComponent(reqDoc.id)}`,
            { status: "cancelled", updatedAt: nowMs },
            env,
            true
          ).catch(() => {});
        }
      }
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
          username: targetUserDoc?.username || "",
          email: targetEmail,
          phone: targetPhone,
          createdAt: targetUserDoc?.createdAt,
        },
        extra: {
          reason: rawReason,
          violatedPolicy: rawPolicy || "",
          suspensionDuration: durationLabel || "",
          suspendedUntil: rawSuspendedUntil || "",
          decisionId: decisionId || targetUserDoc?.decisionId || "",
          appealReference: appealReference || targetUserDoc?.appealReference || "",
        },
        appUrl: origin,
        idempotencyKey: `${event}:${targetUid}:${Math.floor(nowMs / MS_PER_MINUTE)}`,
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
        decisionId: decisionId || null,
        appealReference: appealReference || null,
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
