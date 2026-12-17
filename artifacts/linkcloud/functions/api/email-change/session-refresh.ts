import {
  jsonResponse,
  errorResponse,
  corsPreflightResponse,
  type Env,
} from "./_common";
import { adminCreateCustomToken, verifyFirebaseIdToken } from "./_firebase-admin";
import { firestoreGetDoc, firestoreSetDoc } from "./_firestore";
import { filterWindowTimestamps, sha256Hex } from "../../../src/lib/group-validation";
import {
  RESEND_COOLDOWN_SEC,
  SESSION_REFRESH_MAX_AGE_MS,
  SESSION_REFRESH_MAX_PER_IP,
  SESSION_REFRESH_MAX_PER_UID,
  SESSION_REFRESH_WINDOW_MS,
} from "../../../src/lib/auth-policy";

const refreshRateMap = new Map<string, number[]>();

function checkIsolateRefreshLimit(key: string, max: number, now: number): boolean {
  const cutoff = now - SESSION_REFRESH_WINDOW_MS;
  const recent = (refreshRateMap.get(key) || []).filter((ts) => ts >= cutoff);
  if (recent.length >= max) {
    refreshRateMap.set(key, recent);
    return false;
  }
  recent.push(now);
  refreshRateMap.set(key, recent);
  if (refreshRateMap.size > 2000) {
    for (const [k, list] of refreshRateMap.entries()) {
      if (!list.some((ts) => ts >= cutoff)) refreshRateMap.delete(k);
    }
  }
  return true;
}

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
  try {
    const { request, env } = context;

    const authHeader = request.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return errorResponse("Authentication required: Missing Bearer token.", 401, undefined, {}, request, env);
    }
    const idToken = authHeader.slice("Bearer ".length).trim();
    if (!idToken) {
      return errorResponse("Authentication required: Empty Bearer token.", 401, undefined, {}, request, env);
    }

    let decodedUser: { uid: string; email?: string };
    try {
      decodedUser = await verifyFirebaseIdToken(idToken, env);
    } catch (authErr: any) {
      return errorResponse(`Authentication failed: ${authErr.message}`, 401, undefined, {}, request, env);
    }

    const body: any = await request.json().catch(() => ({}));
    const uid = (body.uid || decodedUser.uid || "").trim();
    const reqId = (body.reqId || body.requestId || "").trim();

    if (!uid) {
      return errorResponse("Missing required parameter: uid.", 400, undefined, {}, request, env);
    }
    if (decodedUser.uid !== uid) {
      return errorResponse("Forbidden: Authenticated user does not match requested uid.", 403, undefined, {}, request, env);
    }

    const now = Date.now();
    const clientIp =
      request.headers.get("cf-connecting-ip") ||
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      "local";

    if (
      !checkIsolateRefreshLimit(`uid:${uid}`, SESSION_REFRESH_MAX_PER_UID, now) ||
      !checkIsolateRefreshLimit(`ip:${clientIp}`, SESSION_REFRESH_MAX_PER_IP, now)
    ) {
      return errorResponse(
        "Too many session refresh requests. Please wait a few minutes before retrying.",
        429,
        undefined,
        { "Retry-After": String(RESEND_COOLDOWN_SEC) },
        request,
        env
      );
    }

    // Durable Firestore rate limit check per UID
    const uidBucketKey = `ec_refresh_${await sha256Hex(uid)}`;
    const rateDoc = await firestoreGetDoc(`submissionRateLimits/${uidBucketKey}`, env).catch(() => null);
    const recentRefreshes = filterWindowTimestamps(
      rateDoc?.timestamps,
      SESSION_REFRESH_WINDOW_MS,
      now
    );
    if (recentRefreshes.length >= SESSION_REFRESH_MAX_PER_UID) {
      return errorResponse(
        "Too many session refresh requests. Please wait a few minutes before retrying.",
        429,
        undefined,
        { "Retry-After": String(RESEND_COOLDOWN_SEC) },
        request,
        env
      );
    }

    let isCompleted = false;
    let newEmail = "";
    const MAX_REFRESH_WINDOW_MS = SESSION_REFRESH_MAX_AGE_MS;

    // 1. Check reqId if provided
    if (reqId) {
      const reqDoc = await firestoreGetDoc(`emailChangeRequests/${reqId}`, env);
      const st = String(reqDoc?.status || "").toLowerCase();
      const verifiedAtMs = typeof reqDoc?.verifiedAt === "number" ? reqDoc.verifiedAt : (reqDoc?.verifiedAt ? new Date(reqDoc.verifiedAt).getTime() : 0);
      if (
        reqDoc &&
        reqDoc.userId === uid &&
        (st === "completed" || st === "verified") &&
        (!verifiedAtMs || now - verifiedAtMs <= MAX_REFRESH_WINDOW_MS)
      ) {
        isCompleted = true;
        newEmail = reqDoc.newEmail || "";
      }
    }

    // 2. Check user's active record if not resolved yet
    if (!isCompleted) {
      const activeDoc = await firestoreGetDoc(`users/${uid}/emailChanges/active`, env);
      const st = String(activeDoc?.status || "").toLowerCase();
      const verifiedAtMs = typeof activeDoc?.verifiedAt === "number" ? activeDoc.verifiedAt : (activeDoc?.verifiedAt ? new Date(activeDoc.verifiedAt).getTime() : 0);
      if (
        activeDoc &&
        (st === "completed" || st === "verified") &&
        (!verifiedAtMs || now - verifiedAtMs <= MAX_REFRESH_WINDOW_MS)
      ) {
        isCompleted = true;
        newEmail = activeDoc.targetEmail || activeDoc.newEmail || "";
      }
    }

    if (!isCompleted) {
      return errorResponse(
        "No recently completed email change request found for this account.",
        404,
        { code: "not_completed" },
        {},
        request,
        env
      );
    }

    const nowIso = new Date(now).toISOString();
    await firestoreSetDoc(
      `submissionRateLimits/${uidBucketKey}`,
      { type: "ec_refresh", timestamps: [...recentRefreshes, nowIso], updatedAt: nowIso },
      env,
      true
    ).catch(() => {});

    const customToken = await adminCreateCustomToken(env, uid);
    return jsonResponse(
      {
        success: true,
        uid,
        newEmail,
        customToken,
        message: "Fresh session custom token generated successfully.",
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
    console.error("[SESSION REFRESH ERROR]", msg || err);
    return errorResponse(
      isTransient
        ? "Session refresh service is temporarily busy. Please try again in a moment."
        : msg || "Failed to generate session refresh token.",
      isTransient ? 503 : 500,
      undefined,
      {},
      context.request,
      context.env
    );
  }
}
