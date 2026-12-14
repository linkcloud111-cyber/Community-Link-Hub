import { corsPreflightResponse, jsonResponse, errorResponse, getServiceAccount, type Env } from "../email-change/_common";
import { verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import { firestoreGetDoc, firestoreSetDoc, firestoreDeleteDoc } from "../email-change/_firestore";
import { normalizeIndianMobileNumber } from "../../../src/lib/group-validation";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";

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
  if (!authHeader.startsWith("Bearer ")) {
    return errorResponse("Authentication required.", 401, undefined, {}, request, env);
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.split(".").length !== 3) {
    return errorResponse("Authentication required.", 401, undefined, {}, request, env);
  }

  if (!getServiceAccount(env)) {
    return errorResponse(
      "Phone sync service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
      503,
      undefined,
      {},
      request,
      env
    );
  }

  let decoded: { uid: string; email?: string; emailVerified?: boolean; phone_number?: string };
  try {
    decoded = await verifyFirebaseIdToken(idToken, env);
  } catch {
    return errorResponse("Invalid or expired session token.", 401, undefined, {}, request, env);
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400, undefined, {}, request, env);
  }

  const uid = decoded.uid;
  const encodedUid = encodeURIComponent(uid);
  const rawPhone = typeof body.phone === "string" ? body.phone.trim() : "";
  const norm = normalizeIndianMobileNumber(rawPhone);
  if (!norm.valid) {
    return errorResponse("Please enter a valid 10-digit Indian mobile number.", 400, undefined, {}, request, env);
  }

  try {
    const userDoc = await firestoreGetDoc(`users/${encodedUid}`, env);
    if (!userDoc) {
      return errorResponse("User profile was not found.", 404, undefined, {}, request, env);
    }

    const existingStatus = String(userDoc.status || "active").toLowerCase();
    if (
      existingStatus === "suspended" ||
      existingStatus === "banned" ||
      existingStatus === "deleted" ||
      userDoc.suspended === true ||
      userDoc.banned === true
    ) {
      return errorResponse("Restricted accounts cannot modify profile contact details.", 403, undefined, {}, request, env);
    }

    const wmDoc = await firestoreGetDoc(`webmaster/${encodedUid}`, env);
    const isWebmaster = Boolean(
      isConfiguredServerWebmasterUid(uid, env as Record<string, string | undefined>) ||
        userDoc.role === "webmaster" ||
        (wmDoc && wmDoc.active !== false)
    );

    // Check if token itself proves OTP ownership of the phone
    const tokenPhoneRaw = typeof decoded.phone_number === "string" ? decoded.phone_number.trim() : "";
    const tokenNorm = tokenPhoneRaw ? normalizeIndianMobileNumber(tokenPhoneRaw) : null;
    const tokenProvesPhone = Boolean(tokenNorm?.valid && tokenNorm.canonical === norm.canonical);

    if (!tokenProvesPhone && !isWebmaster) {
      const siteSettings = await firestoreGetDoc("settings/site", env);
      if (siteSettings && siteSettings.profileEditingEnabled === false) {
        return errorResponse("Profile editing is currently paused by the webmaster.", 403, undefined, {}, request, env);
      }
    }

    // Duplicate check across mobileIndex variations
    for (const variation of norm.variations) {
      const existingIdx = await firestoreGetDoc(`mobileIndex/${encodeURIComponent(variation)}`, env);
      if (existingIdx && existingIdx.uid && String(existingIdx.uid) !== uid) {
        return errorResponse("This mobile number is already registered with another LinkCloud account.", 409, undefined, {}, request, env);
      }
    }

    const nowIso = new Date().toISOString();
    const prevPhone = typeof userDoc.phone === "string" ? userDoc.phone.trim() : "";
    const prevNorm = prevPhone ? normalizeIndianMobileNumber(prevPhone) : null;

    // Delete obsolete mobileIndex entries owned by this user
    const prevKeys = new Set<string>();
    if (prevPhone) prevKeys.add(prevPhone);
    if (prevNorm?.valid) {
      for (const v of prevNorm.variations) prevKeys.add(v);
    }
    for (const oldKey of prevKeys) {
      if (oldKey && oldKey !== norm.canonical) {
        const oldIdx = await firestoreGetDoc(`mobileIndex/${encodeURIComponent(oldKey)}`, env);
        if (oldIdx && (!oldIdx.uid || String(oldIdx.uid) === uid)) {
          await firestoreDeleteDoc(`mobileIndex/${encodeURIComponent(oldKey)}`, env);
        }
      }
    }

    // Write canonical E.164 mobileIndex
    await firestoreSetDoc(
      `mobileIndex/${encodeURIComponent(norm.canonical)}`,
      {
        uid,
        phone: norm.canonical,
        updatedAt: nowIso,
      },
      env,
      true
    );

    const phoneChanged = !prevNorm?.valid || prevNorm.canonical !== norm.canonical;
    const nextPhoneVerified = tokenProvesPhone ? true : phoneChanged ? false : Boolean(userDoc.phoneVerified);
    const nextStatus =
      existingStatus === "pending_verification" && nextPhoneVerified ? "active" : userDoc.status || "active";

    await firestoreSetDoc(
      `users/${encodedUid}`,
      {
        phone: norm.canonical,
        phoneVerified: nextPhoneVerified,
        status: nextStatus,
        updatedAt: nowIso,
      },
      env,
      true
    );

    if (nextPhoneVerified && userDoc.emailVerified === true) {
      await firestoreDeleteDoc(`pendingRegistrations/${encodedUid}`, env);
    }

    return jsonResponse(
      {
        success: true,
        phone: norm.canonical,
        phoneVerified: nextPhoneVerified,
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    const msg = String(err?.message || "");
    const isTransient = msg.includes("RESOURCE_EXHAUSTED") || msg.includes("UNAVAILABLE") || msg.includes("429") || msg.includes("503");
    return errorResponse(
      isTransient ? "Phone sync service temporarily busy. Please try again." : "Failed to update phone profile.",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
