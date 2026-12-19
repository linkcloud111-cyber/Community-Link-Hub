import { canonicalGmailKey } from "../../../src/lib/auth-policy";
import { maskEmailAddress } from "../../../src/lib/email-templates";
import { dispatchManagedTemplateEmail } from "../../../src/lib/managed-email-dispatch";
import { createCfMailStore } from "../_mail-store";
import {
  corsPreflightResponse,
  errorResponse,
  hashToken,
  jsonResponse,
  type Env,
} from "./_common";
import { adminCreateCustomToken, adminUpdateUserEmail } from "./_firebase-admin";
import { firestoreCreateDocIfAbsent, firestoreDeleteDoc, firestoreGetDoc, firestoreSetDoc } from "./_firestore";
import { buildDeterministicNotificationId } from "../../../src/lib/notifications-core";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "GET, POST, OPTIONS");
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const url = new URL(context.request.url);
  const reqId = (url.searchParams.get("reqId") || url.searchParams.get("requestId") || "").trim();
  const token = (url.searchParams.get("token") || url.searchParams.get("oobCode") || "").trim();
  const uid = (url.searchParams.get("uid") || "").trim();

  return processVerification({
    reqId,
    token,
    uid,
    env: context.env,
    request: context.request,
    isGet: true,
  });
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const body: any = await request.json().catch(() => ({}));
  const reqId = (body.reqId || body.requestId || "").trim();
  const uid = (body.uid || "").trim();
  const token = (body.token || body.oobCode || "").trim();

  return processVerification({ reqId, token, uid, env, request, isGet: false });
}

async function processVerification({
  reqId,
  token,
  uid,
  env,
  request,
  isGet = false,
}: {
  reqId: string;
  token: string;
  uid: string;
  env: Env;
  request?: Request;
  isGet?: boolean;
}): Promise<Response> {
  try {
    if (!reqId || !token) {
      return errorResponse("Missing required parameters: reqId and token are required.", 400, undefined, {}, request, env);
    }

    const reqDoc = await firestoreGetDoc(`emailChangeRequests/${reqId}`, env);
    if (!reqDoc) {
      return errorResponse("Verification link is invalid or has already been used.", 404, undefined, {}, request, env);
    }

    if (uid && reqDoc.userId && uid !== reqDoc.userId) {
      return errorResponse("This verification link does not belong to the requested account.", 403, undefined, {}, request, env);
    }

    const effectiveUid = reqDoc.userId;
    const now = Date.now();

    if (reqDoc.status === "cancelled") {
      return errorResponse("This email change request has been cancelled.", 410, { code: "cancelled" }, {}, request, env);
    }
    if (reqDoc.status === "superseded") {
      return errorResponse(
        "A newer verification email was dispatched. Please check your inbox for the latest link.",
        410,
        { code: "superseded" },
        {},
        request,
        env
      );
    }

    const computedHash = await hashToken(token);
    if (!reqDoc.tokenHash || computedHash !== reqDoc.tokenHash) {
      return errorResponse("This verification token is invalid.", 403, { code: "invalid_token" }, {}, request, env);
    }

    const alreadyCompleted = reqDoc.status === "completed" || reqDoc.status === "verified";
    if (alreadyCompleted) {
      return jsonResponse(
        {
          success: true,
          alreadyCompleted: true,
          verified: true,
          completed: true,
          uid: effectiveUid,
          oldEmail: reqDoc.oldEmail,
          newEmail: reqDoc.newEmail,
          message: "Email address change has already been verified and completed.",
        },
        200,
        {},
        request,
        env
      );
    }

    if (isGet) {
      if (reqDoc.status === "expired" || now > (reqDoc.expiresAt || 0)) {
        return errorResponse(
          "This verification link has expired. Please return to LinkCloud and request a new one.",
          410,
          { code: "expired" },
          {},
          request,
          env
        );
      }
      return jsonResponse(
        {
          success: true,
          readOnly: true,
          requiresPostConfirmation: true,
          verified: false,
          completed: false,
          status: reqDoc.status || "pending",
          uid: effectiveUid,
          oldEmail: reqDoc.oldEmail,
          newEmail: reqDoc.newEmail,
          message: "Verification link is valid. Submit confirmation via POST to apply the email update.",
        },
        200,
        {},
        request,
        env
      );
    }

    if (reqDoc.status === "expired" || now > (reqDoc.expiresAt || 0)) {
      if (reqDoc.status !== "expired") {
        await firestoreSetDoc(`emailChangeRequests/${reqId}`, { status: "expired", updatedAt: now }, env);
      }
      return errorResponse(
        "This verification link has expired. Please return to LinkCloud and request a new one.",
        410,
        { code: "expired" },
        {},
        request,
        env
      );
    }

    const newEmail = (reqDoc.newEmail || "").trim().toLowerCase();
    const oldEmail = (reqDoc.oldEmail || "").trim().toLowerCase();
    const newCanonical = canonicalGmailKey(newEmail);
    const oldCanonical = canonicalGmailKey(oldEmail);

    // Write processing checkpoint before mutating Firebase Auth so scheduled reconcile can recover mid-flight crashes
    await firestoreSetDoc(
      `emailChangeRequests/${reqId}`,
      {
        status: "processing",
        processingStartedAt: now,
        updatedAt: now,
      },
      env
    );

    try {
      await adminUpdateUserEmail(effectiveUid, newEmail, env);
      console.log(`[VERIFY SUCCESS] Auth email updated -> ${maskEmailAddress(newEmail)}`);
    } catch (adminAuthErr: any) {
      const msg = String(adminAuthErr?.message || "");
      console.error("[VERIFY ADMIN AUTH UPDATE ERROR]", msg || "unexpected");
      if (msg.includes("EMAIL_EXISTS") || msg.includes("email-already-exists")) {
        await firestoreSetDoc(
          `emailChangeRequests/${reqId}`,
          {
            status: "failed",
            error: "address_taken",
            updatedAt: Date.now(),
          },
          env
        ).catch(() => {});
        await firestoreSetDoc(
          `users/${effectiveUid}/emailChanges/active`,
          {
            status: "FAILED",
            error: "address_taken",
            updatedAt: Date.now(),
          },
          env
        ).catch(() => {});
        return errorResponse(
          "This Gmail address is already linked to another account.",
          409,
          { code: "address_taken" },
          {},
          request,
          env
        );
      }
      const isTransient = msg.includes("RESOURCE_EXHAUSTED") || msg.includes("UNAVAILABLE") || msg.includes("429") || msg.includes("503");
      return errorResponse(
        isTransient ? "Verification service is temporarily busy. Please try again in a moment." : "Failed to update authentication email.",
        isTransient ? 503 : 500,
        undefined,
        {},
        request,
        env
      );
    }

    const userDoc = await firestoreGetDoc(`users/${effectiveUid}`, env).catch(() => null);

    await firestoreSetDoc(
      `emailChangeRequests/${reqId}`,
      {
        status: "completed",
        verifiedAt: now,
        completedAt: now,
        updatedAt: now,
      },
      env
    );

    await firestoreSetDoc(
      `users/${effectiveUid}/emailChanges/active`,
      {
        status: "COMPLETED",
        targetEmail: newEmail,
        verifiedAt: now,
        completedAt: now,
        updatedAt: now,
      },
      env
    );

    await firestoreSetDoc(
      `users/${effectiveUid}`,
      {
        email: newEmail,
        canonicalEmail: newCanonical,
        emailVerified: true,
        emailIndex: newEmail,
        pendingEmail: null,
        activeEmailChangeRequestId: null,
        updatedAt: new Date().toISOString(),
      },
      env
    );

    // Synchronize emailIndex collection (delete old exact & canonical if owned by uid, write new)
    for (const oldKey of Array.from(new Set([oldEmail, oldCanonical].filter((k) => Boolean(k) && k !== newEmail && k !== newCanonical)))) {
      try {
        const oldIndexDoc = await firestoreGetDoc(`emailIndex/${encodeURIComponent(oldKey)}`, env);
        if (oldIndexDoc && (oldIndexDoc.uid === effectiveUid || oldIndexDoc.userId === effectiveUid)) {
          await firestoreDeleteDoc(`emailIndex/${encodeURIComponent(oldKey)}`, env);
        }
      } catch (delErr: any) {
        console.warn("[EMAIL INDEX CLEANUP NOTICE]", delErr?.message);
      }
    }

    await firestoreSetDoc(
      `emailIndex/${encodeURIComponent(newEmail)}`,
      {
        uid: effectiveUid,
        email: newEmail,
        canonicalEmail: newCanonical,
        status: "active",
        updatedAt: new Date().toISOString(),
      },
      env
    ).catch(() => {});

    if (newCanonical && newCanonical !== newEmail) {
      await firestoreSetDoc(
        `emailIndex/${encodeURIComponent(newCanonical)}`,
        {
          uid: effectiveUid,
          email: newEmail,
          canonicalEmail: newCanonical,
          isCanonicalAlias: true,
          status: "active",
          updatedAt: new Date().toISOString(),
        },
        env
      ).catch(() => {});
    }

    let customToken = "";
    try {
      customToken = await adminCreateCustomToken(env, effectiveUid);
    } catch {}

    const notifId = buildDeterministicNotificationId({
      userId: effectiveUid,
      type: "email_change_verified",
      entityId: reqId || effectiveUid,
      transition: "verified",
    });
    await firestoreCreateDocIfAbsent(
      `notifications/${notifId}`,
      {
        userId: effectiveUid,
        title: "Email Address Verified & Updated",
        message: `Your account email has been verified and permanently changed to ${newEmail}.`,
        type: "system",
        entityId: reqId || effectiveUid,
        transition: "verified",
        read: false,
        createdAt: new Date(now).toISOString(),
      },
      env
    ).catch(() => {});

    await firestoreSetDoc(
      `audit_logs/ec_verify_${effectiveUid}_${now}`,
      {
        action: "EMAIL_CHANGE_VERIFIED",
        category: "account",
        actorUid: effectiveUid,
        actorEmail: maskEmailAddress(newEmail),
        targetType: "user",
        targetId: effectiveUid,
        summary: `Verified email change from ${maskEmailAddress(oldEmail)} to ${maskEmailAddress(newEmail)}.`,
        createdAt: new Date(now).toISOString(),
        timestamp: new Date(now).toISOString(),
      },
      env
    ).catch(() => {});

    // Dispatch "email" managed confirmation template to BOTH oldEmail and newEmail
    const store = createCfMailStore(env);
    const origin = env.APP_URL || env.VITE_APP_URL || (request ? new URL(request.url).origin : "");
    const userCtx = {
      fullName: userDoc?.displayName || "LinkCloud Member",
      accountUid: userDoc?.accountUid || effectiveUid,
      username: userDoc?.username || "",
      email: newEmail,
      phone: userDoc?.phone || "",
      createdAt: userDoc?.createdAt,
    };

    const dispatchConfirm = async (recipient: string, tag: string) => {
      if (!recipient || !recipient.includes("@")) return;
      await dispatchManagedTemplateEmail({
        store,
        env,
        key: "email",
        event: "email_changed_notice",
        to: recipient,
        uid: effectiveUid,
        actorUid: effectiveUid,
        actorEmail: newEmail,
        userData: userDoc,
        user: userCtx,
        extra: { newEmail, oldEmail },
        appUrl: origin,
        idempotencyKey: `email:${reqId}:${tag}`,
      }).catch(() => {});
    };

    await dispatchConfirm(newEmail, "new");
    if (oldEmail && oldEmail !== newEmail) {
      await dispatchConfirm(oldEmail, "old");
    }

    return jsonResponse(
      {
        success: true,
        verified: true,
        completed: true,
        uid: effectiveUid,
        oldEmail,
        newEmail,
        customToken,
        message: "New email address verified and updated successfully!",
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    const status = Number(err?.status || 0);
    const msg = String(err?.message || "");
    const isTransient =
      status === 429 ||
      status === 503 ||
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("DEADLINE_EXCEEDED") ||
      msg.includes("429") ||
      msg.includes("503");
    console.error("[VERIFY EMAIL CHANGE ERROR]", msg || "unexpected");
    return errorResponse(
      isTransient
        ? "Verification service is temporarily busy. Please try again in a moment."
        : msg || "Internal server error",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
