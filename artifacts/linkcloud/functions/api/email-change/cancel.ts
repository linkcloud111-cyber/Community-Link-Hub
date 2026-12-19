import {
  corsPreflightResponse,
  jsonResponse,
  errorResponse,
  getServiceAccount,
  type Env,
} from "./_common";
import { verifyFirebaseIdToken } from "./_firebase-admin";
import { firestoreCreateDocIfAbsent, firestoreGetDoc, firestoreSetDoc } from "./_firestore";
import { buildDeterministicNotificationId } from "../../../src/lib/notifications-core";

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

  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return errorResponse("Missing or invalid Authorization header", 401, undefined, {}, request, env);
    }
    const idToken = authHeader.split("Bearer ")[1].trim();
    if (!idToken || idToken.split(".").length !== 3) {
      return errorResponse("Missing or malformed ID token in Authorization header", 401, undefined, {}, request, env);
    }
    if (!getServiceAccount(env)) {
      return errorResponse(
        "Email change service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
        503,
        undefined,
        {},
        request,
        env
      );
    }

    let decodedUser: { uid: string; email?: string };
    try {
      decodedUser = await verifyFirebaseIdToken(idToken, env);
    } catch (authErr: any) {
      return errorResponse(`Authentication failed: ${authErr.message}`, 401, undefined, {}, request, env);
    }

    const uid = decodedUser.uid;
    const body: any = await request.json().catch(() => ({}));
    const reqId = (body.reqId || body.requestId || "").trim();
    const now = Date.now();

    // Check active request & optional explicit requestId
    const activeDoc = await firestoreGetDoc(`users/${uid}/emailChanges/active`, env);
    const targetReqId = reqId || activeDoc?.requestId || "";

    let alreadyCancelled =
      String(activeDoc?.status || "").toUpperCase() === "CANCELLED" ||
      String(activeDoc?.status || "").toLowerCase() === "cancelled";

    if (targetReqId) {
      const reqDoc = await firestoreGetDoc(`emailChangeRequests/${targetReqId}`, env);
      if (reqDoc) {
        if (reqDoc.userId && reqDoc.userId !== uid) {
          return errorResponse("Forbidden: Cannot cancel another user's email change request.", 403, undefined, {}, request, env);
        }
        const st = String(reqDoc.status || "").toLowerCase();
        if (st === "verified" || st === "completed") {
          return errorResponse("Email change has already been verified and cannot be cancelled.", 400, undefined, {}, request, env);
        }
        if (st === "cancelled" || st === "canceled") {
          alreadyCancelled = true;
        } else {
          await firestoreSetDoc(
            `emailChangeRequests/${targetReqId}`,
            { status: "cancelled", updatedAt: now, cancelledAt: new Date().toISOString() },
            env
          );
        }
      } else if (activeDoc) {
        const activeStatus = String(activeDoc.status || "").toLowerCase();
        if (activeStatus === "verified" || activeStatus === "completed") {
          return errorResponse("Email change has already been verified and cannot be cancelled.", 400, undefined, {}, request, env);
        }
      }
    }

    await firestoreSetDoc(
      `users/${uid}/emailChanges/active`,
      { status: "CANCELLED", updatedAt: now },
      env
    );

    await firestoreSetDoc(
      `users/${uid}`,
      {
        pendingEmail: null,
        activeEmailChangeRequestId: null,
        updatedAt: new Date().toISOString(),
      },
      env
    ).catch(() => {});

    if (!alreadyCancelled) {
      const notifId = buildDeterministicNotificationId({
        userId: uid,
        type: "email_change_cancelled",
        entityId: targetReqId || "active",
        transition: "cancelled",
      });
      await firestoreCreateDocIfAbsent(
        `notifications/${notifId}`,
        {
          userId: uid,
          title: "Email Change Cancelled",
          message: "Your pending email address change request has been cancelled.",
          type: "system",
          entityId: targetReqId || "active",
          transition: "cancelled",
          read: false,
          createdAt: new Date(now).toISOString(),
        },
        env
      ).catch(() => {});
    }

    return jsonResponse(
      {
        success: true,
        message: "Email change request successfully cancelled.",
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
    console.error("[CANCEL EMAIL CHANGE ERROR]", msg || err);
    return errorResponse(
      isTransient
        ? "Service is temporarily busy. Please try again in a moment."
        : msg || "Internal server error",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
