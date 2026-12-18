import { canonicalGmailKey } from "../../../../src/lib/auth-policy";
import { maskEmailAddress } from "../../../../src/lib/email-templates";
import { GROUP_OWNERSHIP_FIELD_KEYS, normalizeIndianMobileNumber } from "../../../../src/lib/group-validation";
import { dispatchManagedTemplateEmail } from "../../../../src/lib/managed-email-dispatch";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import { createCfMailStore } from "../../_mail-store";
import { destroyCloudinaryPublicIdServer } from "../../../../src/server/media-core";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../../email-change/_common";
import { getGoogleAccessToken, getServiceAccount } from "../../email-change/_firebase-admin";
import {
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestorePatchAndDeleteFields,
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
  const requestId = typeof body.requestId === "string" ? body.requestId.trim() : "";
  const reason = (typeof body.reason === "string" && body.reason.trim()) || "Webmaster administrative deletion";
  const emailEvent = body.emailEvent === "deletion_approved" ? "deletion_approved" : "account_deleted";

  if (!targetUid) {
    return errorResponse("Missing or invalid 'uid' parameter", 400, undefined, {}, request, env);
  }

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
    const targetEmail = typeof targetUserDoc?.email === "string" ? targetUserDoc.email.trim().toLowerCase() : "";
    const targetCanonicalEmail = canonicalGmailKey(targetEmail);
    const targetPhone = typeof targetUserDoc?.phone === "string" ? targetUserDoc.phone.trim() : "";
    const targetAccountUid = targetUserDoc?.accountUid || targetUid;

    // 1. Delete from Firebase Auth FIRST (fail closed if IdentityToolkit returns non-404 error)
    const sa = getServiceAccount(env);
    let authDeleted = false;
    if (sa) {
      const accessToken = await getGoogleAccessToken(sa);
      const delRes = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:delete", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ localId: targetUid }),
      });
      if (delRes.ok) {
        authDeleted = true;
      } else {
        const errBody = await delRes.text().catch(() => "");
        if (errBody.includes("USER_NOT_FOUND") || delRes.status === 404) {
          authDeleted = true;
        } else {
          return errorResponse(
            "Unable to delete user authentication record right now. Firestore data was left intact.",
            502,
            undefined,
            {},
            request,
            env
          );
        }
      }
    }

    // 2. Anonymize groups submitted by this user (query both legacy groups & groupOwnership) & strip ownership fields
    const [groupsByUid, ownByUid] = await Promise.all([
      firestoreRunQueryField("groups", "submittedBy", "EQUAL", targetUid, env, 200).catch(() => []),
      firestoreRunQueryField("groupOwnership", "submittedBy", "EQUAL", targetUid, env, 200).catch(() => []),
    ]);
    const targetGroupIds = Array.from(
      new Set([...groupsByUid.map((g) => g.id), ...ownByUid.map((o) => o.id)].filter(Boolean))
    );
    for (const groupId of targetGroupIds) {
      await firestorePatchAndDeleteFields(
        `groups/${groupId}`,
        {
          submitterDeleted: true,
          publicContactPhone: "",
          updatedAt: nowIso,
        },
        [...GROUP_OWNERSHIP_FIELD_KEYS],
        env
      ).catch(() => {});
      await firestoreDeleteDoc(`groupOwnership/${groupId}`, env).catch(() => {});
    }

    // 3. Purge favorites, notifications, complaints, contacts, and user subcollections
    const [favs, notifs, delReqs] = await Promise.all([
      firestoreRunQueryField("favorites", "userId", "EQUAL", targetUid, env, 200).catch(() => []),
      firestoreRunQueryField("notifications", "userId", "EQUAL", targetUid, env, 200).catch(() => []),
      firestoreRunQueryField("deletionRequests", "uid", "EQUAL", targetUid, env, 25).catch(() => []),
    ]);
    for (const f of favs) await firestoreDeleteDoc(`favorites/${f.id}`, env).catch(() => {});
    for (const n of notifs) await firestoreDeleteDoc(`notifications/${n.id}`, env).catch(() => {});

    if (targetEmail) {
      const [comps, conts] = await Promise.all([
        firestoreRunQueryField("complaints", "email", "EQUAL", targetEmail, env, 50).catch(() => []),
        firestoreRunQueryField("contacts", "email", "EQUAL", targetEmail, env, 50).catch(() => []),
      ]);
      for (const c of comps) await firestoreDeleteDoc(`complaints/${c.id}`, env).catch(() => {});
      for (const c of conts) await firestoreDeleteDoc(`contacts/${c.id}`, env).catch(() => {});
    }

    for (const sub of ["emailChanges", "email_history"]) {
      const subDocs = await firestoreListCollection(`users/${encodedTargetUid}/${sub}`, env, 50).catch(() => []);
      for (const sd of subDocs) {
        await firestoreDeleteDoc(`users/${encodedTargetUid}/${sub}/${encodeURIComponent(sd.id)}`, env).catch(() => {});
      }
    }

    // 4. Mark accountUidRegistry & record deletedAccounts tombstone
    if (targetAccountUid) {
      await firestoreSetDoc(
        `accountUidRegistry/${encodeURIComponent(targetAccountUid)}`,
        {
          accountUid: targetAccountUid,
          firebaseUid: targetUid,
          status: "deleted",
          deletedAt: nowIso,
        },
        env,
        true
      ).catch(() => {});
    }

    await firestoreSetDoc(
      `deletedAccounts/${encodeURIComponent(targetAccountUid)}`,
      {
        accountUid: targetAccountUid,
        status: "permanently_deleted",
        deletedAt: nowIso,
        deletedBy: callerUid,
        deletedByEmail: callerEmail,
        reason,
        deletionType: requestId ? "webmaster_approved" : "webmaster_direct_delete",
        reRegistrationAllowed: true,
      },
      env,
      true
    );

    // 5. Remove user document, pendingRegistrations, authThrottle, and identity indexes
    await firestoreDeleteDoc(`users/${encodedTargetUid}`, env);

    // Mark deletionRequests completed ONLY after Auth and primary Firestore user deletion succeed
    for (const r of delReqs) {
      await firestoreSetDoc(
        `deletionRequests/${r.id}`,
        {
          status: "completed",
          completedAt: nowIso,
          approvedAt: nowIso,
          approvedBy: callerUid,
          approvedByEmail: callerEmail,
          reviewedAt: nowIso,
          reviewedBy: callerUid,
          reviewedByEmail: callerEmail,
          updatedAt: nowIso,
        },
        env,
        true
      ).catch(() => {});
    }
    if (requestId && !delReqs.some((r) => r.id === requestId)) {
      await firestoreSetDoc(
        `deletionRequests/${encodeURIComponent(requestId)}`,
        {
          status: "completed",
          completedAt: nowIso,
          approvedAt: nowIso,
          approvedBy: callerUid,
          approvedByEmail: callerEmail,
          reviewedAt: nowIso,
          reviewedBy: callerUid,
          reviewedByEmail: callerEmail,
          updatedAt: nowIso,
        },
        env,
        true
      ).catch(() => {});
    }

    const targetAvatar =
      (typeof targetUserDoc?.avatarPublicId === "string" && targetUserDoc.avatarPublicId) ||
      (typeof targetUserDoc?.photoURL === "string" && targetUserDoc.photoURL) ||
      "";
    if (targetAvatar) {
      await destroyCloudinaryPublicIdServer({ publicIdOrUrl: targetAvatar, env }).catch(() => {});
    }
    await firestoreDeleteDoc(`pendingRegistrations/${encodedTargetUid}`, env).catch(() => {});
    await firestoreDeleteDoc(`authThrottle/lock_${encodedTargetUid}`, env).catch(() => {});
    const targetUsername = typeof targetUserDoc?.username === "string" ? targetUserDoc.username.trim().toLowerCase() : "";
    if (targetUsername) {
      await firestoreDeleteDoc(`usernameRegistry/${encodeURIComponent(targetUsername)}`, env).catch(() => {});
    }
    for (const ek of Array.from(new Set([targetEmail, targetCanonicalEmail].filter(Boolean)))) {
      await firestoreDeleteDoc(`emailIndex/${encodeURIComponent(ek)}`, env).catch(() => {});
    }
    if (targetPhone) {
      const phoneNorm = normalizeIndianMobileNumber(targetPhone);
      const phoneKeys = phoneNorm.valid ? phoneNorm.variations : [targetPhone];
      for (const pk of Array.from(new Set([targetPhone, ...phoneKeys]))) {
        await firestoreDeleteDoc(`mobileIndex/${encodeURIComponent(pk)}`, env).catch(() => {});
      }
    }

    // 6. Audit log (no raw PII)
    const auditId = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    await firestoreSetDoc(
      `audit_logs/${auditId}`,
      {
        action: requestId ? "USER_DELETION_APPROVED" : "USER_DELETED_ADMIN",
        targetUid,
        actorUid: callerUid,
        details: {
          targetAccountUid,
          emailMasked: maskEmailAddress(targetEmail),
          actorEmail: callerEmail,
          reason,
        },
        createdAt: nowIso,
        timestamp: nowIso,
      },
      env,
      false
    ).catch(() => {});

    // 7. Single "del" confirmation email ONLY AFTER complete Auth + Firestore deletion succeeds
    let emailDispatched = false;
    if (targetEmail && targetEmail.includes("@")) {
      const origin = env.APP_URL || env.VITE_APP_URL || new URL(request.url).origin;
      const mailRes = await dispatchManagedTemplateEmail({
        store: createCfMailStore(env),
        env,
        key: "del",
        event: emailEvent,
        to: targetEmail,
        uid: targetUid,
        actorUid: callerUid,
        actorEmail: callerEmail,
        userData: targetUserDoc,
        user: {
          fullName: targetUserDoc?.displayName || "Former Member",
          accountUid: targetAccountUid,
          username: targetUserDoc?.username || "",
          email: targetEmail,
          phone: targetPhone,
          createdAt: targetUserDoc?.createdAt,
        },
        extra: { reason, requestId, approvedBy: callerEmail },
        appUrl: origin,
        idempotencyKey: `del:${targetUid}`,
      }).catch(() => null);
      emailDispatched = Boolean(mailRes?.sent || mailRes?.queued);
    }

    return jsonResponse(
      {
        success: true,
        uid: targetUid,
        authDeleted,
        emailDispatched,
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
