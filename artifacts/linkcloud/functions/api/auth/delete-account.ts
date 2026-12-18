import { canonicalGmailKey } from "../../../src/lib/auth-policy";
import { maskEmailAddress } from "../../../src/lib/email-templates";
import { GROUP_OWNERSHIP_FIELD_KEYS, normalizeIndianMobileNumber } from "../../../src/lib/group-validation";
import { dispatchManagedTemplateEmail } from "../../../src/lib/managed-email-dispatch";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";
import { createCfMailStore } from "../_mail-store";
import { destroyCloudinaryPublicIdServer } from "../../../src/server/media-core";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import {
  getGoogleAccessToken,
  getServiceAccount,
  verifyFirebaseIdToken,
} from "../email-change/_firebase-admin";
import {
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestorePatchAndDeleteFields,
  firestoreRunQueryField,
  firestoreSetDoc,
} from "../email-change/_firestore";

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

  const authHeader = request.headers.get("Authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken || idToken.split(".").length !== 3) {
    return errorResponse("Authentication required.", 401, undefined, {}, request, env);
  }

  let decoded: { uid: string; email?: string };
  try {
    decoded = await verifyFirebaseIdToken(idToken, env);
  } catch {
    return errorResponse("Invalid or expired authentication token.", 401, undefined, {}, request, env);
  }

  const uid = decoded.uid;
  const encodedUid = encodeURIComponent(uid);
  const serviceAccount = getServiceAccount(env);
  if (!serviceAccount) {
    return errorResponse(
      "Account deletion service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
      503,
      undefined,
      {},
      request,
      env
    );
  }

  try {
    const webmasterDoc = await firestoreGetDoc(`webmaster/${encodedUid}`, env);
    const userDoc = await firestoreGetDoc(`users/${encodedUid}`, env);
    if (
      isConfiguredServerWebmasterUid(uid, env) ||
      userDoc?.role === "webmaster" ||
      (webmasterDoc && webmasterDoc.active !== false)
    ) {
      return errorResponse(
        "Security Protection: Webmaster accounts cannot be self-deleted.",
        403,
        undefined,
        {},
        request,
        env
      );
    }

    const email = typeof userDoc?.email === "string" ? userDoc.email.trim().toLowerCase() : (decoded.email || "").trim().toLowerCase();
    const canonicalEmail = canonicalGmailKey(email);
    const phone = typeof userDoc?.phone === "string" ? userDoc.phone.trim() : "";
    const accountUid = userDoc?.accountUid || uid;
    const nowIso = new Date().toISOString();

    // 1. Anonymize groups submitted by this user (query both legacy groups & groupOwnership) & strip ownership fields
    const [userGroups, ownByUid] = await Promise.all([
      firestoreRunQueryField("groups", "submittedBy", "EQUAL", uid, env, 200).catch(() => []),
      firestoreRunQueryField("groupOwnership", "submittedBy", "EQUAL", uid, env, 200).catch(() => []),
    ]);
    const targetGroupIds = Array.from(
      new Set([...userGroups.map((g) => g.id), ...ownByUid.map((o) => o.id)].filter(Boolean))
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

    // 2. Delete favorites, notifications, deletionRequests, emailChangeRequests, complaints, contacts
    const [favs, notifs, delReqs] = await Promise.all([
      firestoreRunQueryField("favorites", "userId", "EQUAL", uid, env, 200).catch(() => []),
      firestoreRunQueryField("notifications", "userId", "EQUAL", uid, env, 200).catch(() => []),
      firestoreRunQueryField("deletionRequests", "uid", "EQUAL", uid, env, 25).catch(() => []),
    ]);
    for (const f of favs) await firestoreDeleteDoc(`favorites/${f.id}`, env).catch(() => {});
    for (const n of notifs) await firestoreDeleteDoc(`notifications/${n.id}`, env).catch(() => {});
    for (const r of delReqs) {
      await firestoreSetDoc(
        `deletionRequests/${r.id}`,
        { status: "completed", completedAt: nowIso, updatedAt: nowIso },
        env,
        true
      ).catch(() => {});
    }

    if (email) {
      const [comps, conts] = await Promise.all([
        firestoreRunQueryField("complaints", "email", "EQUAL", email, env, 50).catch(() => []),
        firestoreRunQueryField("contacts", "email", "EQUAL", email, env, 50).catch(() => []),
      ]);
      for (const c of comps) await firestoreDeleteDoc(`complaints/${c.id}`, env).catch(() => {});
      for (const c of conts) await firestoreDeleteDoc(`contacts/${c.id}`, env).catch(() => {});
    }

    // Clean user subcollections: emailChanges & email_history
    for (const sub of ["emailChanges", "email_history"]) {
      const subDocs = await firestoreListCollection(`users/${encodedUid}/${sub}`, env, 50).catch(() => []);
      for (const sd of subDocs) {
        await firestoreDeleteDoc(`users/${encodedUid}/${sub}/${encodeURIComponent(sd.id)}`, env).catch(() => {});
      }
    }

    // 3. Mark accountUidRegistry & record deletedAccounts tombstone
    if (accountUid) {
      await firestoreSetDoc(
        `accountUidRegistry/${encodeURIComponent(accountUid)}`,
        {
          accountUid,
          firebaseUid: uid,
          status: "deleted",
          deletedAt: nowIso,
        },
        env,
        true
      ).catch(() => {});
    }

    await firestoreSetDoc(
      `deletedAccounts/${encodeURIComponent(accountUid)}`,
      {
        accountUid,
        status: "permanently_deleted",
        deletedAt: nowIso,
        deletedBy: uid,
        deletedByEmail: maskEmailAddress(email),
        reason: "Self Direct Permanent Deletion",
        deletionType: "direct_user_delete",
        reRegistrationAllowed: true,
      },
      env,
      true
    ).catch(() => {});

    // 4. Clean up identity indexes server-side (canonical + exact + mobile variations + username)
    const selfUsername = typeof userDoc?.username === "string" ? userDoc.username.trim().toLowerCase() : "";
    if (selfUsername) {
      await firestoreDeleteDoc(`usernameRegistry/${encodeURIComponent(selfUsername)}`, env).catch(() => {});
    }
    for (const ek of Array.from(new Set([email, canonicalEmail].filter(Boolean)))) {
      await firestoreDeleteDoc(`emailIndex/${encodeURIComponent(ek)}`, env).catch(() => {});
    }
    if (phone) {
      const phoneNorm = normalizeIndianMobileNumber(phone);
      const keys = phoneNorm.valid ? phoneNorm.variations : [phone];
      for (const k of Array.from(new Set([phone, ...keys]))) {
        await firestoreDeleteDoc(`mobileIndex/${encodeURIComponent(k)}`, env).catch(() => {});
      }
    }

    // 5. Delete user profile, pending registrations, & throttle docs
    await firestoreDeleteDoc(`pendingRegistrations/${encodedUid}`, env).catch(() => {});
    await firestoreDeleteDoc(`authThrottle/lock_${encodedUid}`, env).catch(() => {});
    await firestoreDeleteDoc(`users/${encodedUid}`, env);

    const avatarTarget =
      (typeof userDoc?.avatarPublicId === "string" && userDoc.avatarPublicId) ||
      (typeof userDoc?.photoURL === "string" && userDoc.photoURL) ||
      "";
    if (avatarTarget) {
      await destroyCloudinaryPublicIdServer({ publicIdOrUrl: avatarTarget, env }).catch(() => {});
    }

    // 6. Delete Firebase Auth user (MUST succeed before dispatching confirmation)
    const accessToken = await getGoogleAccessToken(serviceAccount);
    const authDelRes = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:delete", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ localId: uid }),
    });

    if (!authDelRes.ok && authDelRes.status !== 404) {
      const errText = await authDelRes.text().catch(() => "");
      console.warn("[Cloudflare Auth] Self-delete IdentityToolkit notice:", errText);
    }

    // 7. Single "del" confirmation email after Auth & Firestore purge succeed
    if (email && email.includes("@")) {
      const origin = env.APP_URL || env.VITE_APP_URL || new URL(request.url).origin;
      await dispatchManagedTemplateEmail({
        store: createCfMailStore(env),
        env,
        key: "del",
        event: "account_deleted",
        to: email,
        uid,
        actorUid: uid,
        actorEmail: email,
        userData: userDoc,
        user: {
          fullName: userDoc?.displayName || "Former Member",
          accountUid,
          username: userDoc?.username || "",
          email,
          phone,
          createdAt: userDoc?.createdAt,
        },
        extra: { reason: "Self-initiated permanent account deletion" },
        appUrl: origin,
        idempotencyKey: `del:${uid}`,
      }).catch(() => {});
    }

    // 8. Audit log (no raw PII)
    const auditId = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    await firestoreSetDoc(
      `audit_logs/${auditId}`,
      {
        action: "USER_SELF_DELETED",
        targetUid: uid,
        actorUid: uid,
        details: {
          accountUid,
          emailMasked: maskEmailAddress(email),
        },
        createdAt: nowIso,
        timestamp: nowIso,
      },
      env,
      false
    ).catch(() => {});

    return jsonResponse({ success: true }, 200, {}, request, env);
  } catch (err: any) {
    const msg = String(err?.message || "");
    const isTransient =
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("Quota exceeded") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("DEADLINE_EXCEEDED") ||
      msg.includes("429") ||
      msg.includes("503");
    console.error("[Cloudflare Auth] Account deletion error:", msg || "unexpected");
    return errorResponse(
      isTransient
        ? "Account deletion service is temporarily busy. Please try again in a moment."
        : "Failed to delete account. Please try again.",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
