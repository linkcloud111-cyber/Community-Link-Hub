import { corsPreflightResponse, jsonResponse, errorResponse, type Env } from "../email-change/_common";
import {
  getServiceAccount,
  adminCreateCustomToken,
  verifyFirebaseIdToken,
} from "../email-change/_firebase-admin";
import { formatBlockedAccountMessage } from "../../../src/lib/auth-policy";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";
import { firestoreGetDoc } from "../email-change/_firestore";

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

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400, undefined, {}, request, env);
  }

  const { idToken } = body;
  if (!idToken || typeof idToken !== "string" || idToken.split(".").length !== 3) {
    return errorResponse("Missing or malformed idToken", 401, undefined, {}, request, env);
  }

  let decoded: any = {};
  try {
    decoded = await verifyFirebaseIdToken(idToken, env);
  } catch (err: any) {
    console.warn("[Cloudflare Auth] Google token verification failed:", err?.message);
    return errorResponse("Invalid or expired authentication token.", 401, undefined, {}, request, env);
  }

  if (!getServiceAccount(env)) {
    return errorResponse(
      "Authentication service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
      503,
      undefined,
      {},
      request,
      env
    );
  }

  const googleEmail = (decoded.email || "").trim().toLowerCase();

  if (!googleEmail) {
    return errorResponse("Google account does not have a verified email.", 400, undefined, {}, request, env);
  }

  try {
    // Check existing user in emailIndex
    const existingIndex = await firestoreGetDoc(`emailIndex/${encodeURIComponent(googleEmail)}`, env);
    if (existingIndex && existingIndex.uid) {
      const existingUid = String(existingIndex.uid).trim();
      const [userDoc, wmDoc] = await Promise.all([
        firestoreGetDoc(`users/${encodeURIComponent(existingUid)}`, env),
        firestoreGetDoc(`webmaster/${encodeURIComponent(existingUid)}`, env),
      ]);
      const status = String(userDoc?.status || "active");
      if (
        status === "deleted" ||
        status === "suspended" ||
        status === "banned" ||
        userDoc?.suspended === true ||
        userDoc?.banned === true
      ) {
        const isDeleted = status === "deleted";
        const isBanned = status === "banned" || userDoc?.banned === true;
        const kind = isDeleted ? "deleted" : isBanned ? "banned" : "suspended";
        const reason = isBanned
          ? userDoc?.banReason || userDoc?.moderationReason || "Policy violation"
          : userDoc?.suspensionReason || userDoc?.moderationReason || "Temporary moderation hold";
        const blocked = formatBlockedAccountMessage(kind, {
          decisionId: userDoc?.decisionId || null,
          appealReference: userDoc?.appealReference || null,
          suspendedUntil: userDoc?.suspendedUntil || null,
          suspensionDuration: userDoc?.suspensionDuration || null,
          reason,
        });
        return errorResponse(
          blocked.message,
          403,
          {
            code: isDeleted ? "ACCOUNT_DELETED" : isBanned ? "ACCOUNT_BANNED" : "ACCOUNT_SUSPENDED",
            title: blocked.title,
            reason: isDeleted ? undefined : reason,
            suspendedUntil: isBanned || isDeleted ? null : userDoc?.suspendedUntil || null,
            suspensionDuration: isBanned || isDeleted ? null : userDoc?.suspensionDuration || null,
            decisionId: isBanned ? userDoc?.decisionId || null : null,
            appealReference: isBanned ? userDoc?.appealReference || null : null,
          },
          {},
          request,
          env
        );
      }

      const isWebmaster = Boolean(
        isConfiguredServerWebmasterUid(existingUid, env) ||
          userDoc?.role === "webmaster" ||
          (wmDoc && wmDoc.active !== false)
      );
      if (!isWebmaster) {
        const siteSettings = await firestoreGetDoc("settings/site", env);
        if (siteSettings && siteSettings.googleLoginEnabled === false) {
          return errorResponse(
            "Google sign-in is currently disabled by the webmaster.",
            403,
            { code: "AUTH_METHOD_DISABLED" },
            {},
            request,
            env
          );
        }
      }

      const customToken = await adminCreateCustomToken(env, existingUid, {
        accountUid: userDoc?.accountUid || existingUid,
        role: isWebmaster ? "webmaster" : "user",
      });
      return jsonResponse(
        {
          success: true,
          uid: existingUid,
          customToken,
          isNew: false,
        },
        200,
        {},
        request,
        env
      );
    }

    // Registration-First Rule: If Google identity is not registered in LinkCloud, reject
    return errorResponse(
      "Please register first. This Google account is not registered with LinkCloud.",
      403,
      { code: "ACCOUNT_NOT_REGISTERED" },
      {},
      request,
      env
    );
  } catch (err: any) {
    const msg = String(err?.message || "");
    const isTransient =
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("DEADLINE_EXCEEDED") ||
      msg.includes("429") ||
      msg.includes("503");
    console.error("[Cloudflare Auth] Google provision failure:", msg || "unexpected");
    return errorResponse(
      isTransient
        ? "Authentication service is temporarily busy. Please try again in a moment."
        : "Authentication failed. Please try again.",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
