import { formatBlockedAccountMessage } from "../../../src/lib/auth-policy";
import { checkAndConsumeDualHourlyRate } from "../../../src/lib/auth-throttle";
import { normalizeIndianMobileNumber } from "../../../src/lib/group-validation";
import {
  isConfiguredServerWebmasterUid,
  resolveBootstrapAccountUid,
  resolveServerWebmasterUid,
} from "../../../src/lib/webmaster-config";
import { createCfMailStore } from "../_mail-store";
import { createCfUsernameStore } from "../_username-store";
import { reserveUniqueUsername } from "../../../src/server/username-core";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import {
  adminCreateCustomToken,
  getGoogleAccessToken,
  getServiceAccount,
  verifyFirebaseIdToken,
} from "../email-change/_firebase-admin";
import { firestoreDeleteDoc, firestoreGetDoc, firestoreSetDoc } from "../email-change/_firestore";
import { allocateNextSequentialUidRest } from "./_sequence";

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
    console.warn("[Cloudflare Auth] Phone token verification failed:", err?.message);
    return errorResponse("Invalid or expired authentication token.", 401, undefined, {}, request, env);
  }

  const sa = getServiceAccount(env);
  if (!sa) {
    return errorResponse(
      "Authentication service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
      503,
      undefined,
      {},
      request,
      env
    );
  }

  const rawPhone = (decoded.phone_number || "").trim();
  const phoneNorm = normalizeIndianMobileNumber(rawPhone);
  const phoneNumber = phoneNorm.valid ? phoneNorm.canonical : rawPhone;
  if (!phoneNumber) {
    return errorResponse("Phone number not verified in authentication token.", 400, undefined, {}, request, env);
  }

  const clientIp =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "edge-unknown";
  const store = createCfMailStore(env);
  const otpRate = await checkAndConsumeDualHourlyRate(store, "lotp", phoneNumber, clientIp);
  if (!otpRate.allowed) {
    return errorResponse(
      otpRate.error || "Too many mobile OTP sign-in requests. Please try again later.",
      429,
      { retryAfter: otpRate.remainingSec },
      { "Retry-After": String(otpRate.remainingSec) },
      request,
      env
    );
  }

  let createdAuthUid = "";
  let reservedUsername = "";
  let accessToken = "";

  try {
    // Check banned phone list
    const bannedPhone = await firestoreGetDoc(`bannedPhones/${encodeURIComponent(phoneNumber)}`, env).catch(() => null);
    if (bannedPhone) {
      return errorResponse("This mobile number is restricted and cannot sign in.", 403, undefined, {}, request, env);
    }

    // Check existing user in mobileIndex variations
    let existingIndex: any = null;
    const variations = phoneNorm.valid ? phoneNorm.variations : [phoneNumber];
    for (const v of variations) {
      const idx = await firestoreGetDoc(`mobileIndex/${encodeURIComponent(v)}`, env).catch(() => null);
      if (idx && idx.uid && idx.status !== "deleted") {
        existingIndex = idx;
        break;
      }
    }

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
        if (siteSettings && siteSettings.mobileOtpLoginEnabled === false) {
          return errorResponse(
            "Mobile OTP login is currently disabled by the webmaster.",
            403,
            { code: "AUTH_METHOD_DISABLED" },
            {},
            request,
            env
          );
        }
      }

      const customToken = await adminCreateCustomToken(env, existingUid, {
        accountUid: existingIndex.accountUid || userDoc?.accountUid || existingUid,
        role: isWebmaster ? "webmaster" : "user",
      });
      return jsonResponse(
        {
          success: true,
          uid: existingUid,
          accountUid: existingIndex.accountUid || existingUid,
          username: userDoc?.username || undefined,
          customToken,
          isNew: false,
        },
        200,
        {},
        request,
        env
      );
    }

    // Check canonical Webmaster
    const canonicalWebmasterUid = resolveServerWebmasterUid(env);
    const bootstrapAccountUid = resolveBootstrapAccountUid(env);
    const webmasterDoc = await firestoreGetDoc(`users/${canonicalWebmasterUid}`, env);
    if (webmasterDoc) {
      const wmPhone = webmasterDoc.phone || "";
      if (wmPhone && (wmPhone === phoneNumber || wmPhone.replace(/\D/g, "") === phoneNumber.replace(/\D/g, ""))) {
        const customToken = await adminCreateCustomToken(env, canonicalWebmasterUid, {
          accountUid: bootstrapAccountUid,
          role: "webmaster",
        });
        return jsonResponse(
          {
            success: true,
            uid: canonicalWebmasterUid,
            accountUid: bootstrapAccountUid,
            customToken,
            isNew: false,
          },
          200,
          {},
          request,
          env
        );
      }
    }

    // Enforce toggles before creating new user
    const siteSettings = await firestoreGetDoc("settings/site", env);
    if (siteSettings && siteSettings.mobileOtpLoginEnabled === false) {
      return errorResponse(
        "Mobile OTP login is currently disabled by the webmaster.",
        403,
        { code: "AUTH_METHOD_DISABLED" },
        {},
        request,
        env
      );
    }
    if (!siteSettings || typeof siteSettings !== "object" || siteSettings.userRegistrationEnabled !== true) {
      return errorResponse("New user registrations are currently closed by the webmaster.", 403, undefined, {}, request, env);
    }

    // Allocate sequential UID atomically
    const candidateUid = await allocateNextSequentialUidRest(env);
    const nowIso = new Date().toISOString();
    accessToken = await getGoogleAccessToken(sa);

    // Delete temporary Firebase phone auth user BEFORE creating canonical UID with the same phoneNumber
    if (decoded.uid && decoded.uid !== candidateUid) {
      await fetch("https://identitytoolkit.googleapis.com/v1/accounts:delete", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ localId: decoded.uid }),
      }).catch(() => {});
    }

    // Create canonical Firebase Auth user (FAIL CLOSED on failure!)
    const signUpRes = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signUp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        localId: candidateUid,
        phoneNumber,
        displayName: `User ${phoneNumber.slice(-4)}`,
      }),
    });

    if (!signUpRes.ok) {
      const errText = await signUpRes.text().catch(() => "");
      throw new Error(`IdentityToolkit phone signUp failed: ${errText || signUpRes.status}`);
    }
    createdAuthUid = candidateUid;
    const usernameAdapter = createCfUsernameStore(env);
    reservedUsername = await reserveUniqueUsername(
      usernameAdapter,
      `User ${phoneNumber.slice(-4)}`,
      candidateUid,
      candidateUid
    );

    await firestoreSetDoc(
      `users/${encodeURIComponent(candidateUid)}`,
      {
        uid: candidateUid,
        accountUid: candidateUid,
        username: reservedUsername,
        displayName: `User ${phoneNumber.slice(-4)}`,
        email: "",
        phone: phoneNumber,
        photoURL: "",
        emailVerified: false,
        phoneVerified: true,
        role: "user",
        status: "active",
        groupCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      env,
      false
    );

    await firestoreSetDoc(
      `accountUidRegistry/${encodeURIComponent(candidateUid)}`,
      {
        accountUid: candidateUid,
        firebaseUid: candidateUid,
        status: "active",
        createdAt: nowIso,
      },
      env,
      true
    );

    await firestoreSetDoc(
      `mobileIndex/${encodeURIComponent(phoneNumber)}`,
      {
        uid: candidateUid,
        phone: phoneNumber,
        createdAt: nowIso,
      },
      env,
      false
    );

    const customToken = await adminCreateCustomToken(env, candidateUid, {
      accountUid: candidateUid,
      role: "user",
    });

    return jsonResponse(
      {
        success: true,
        uid: candidateUid,
        accountUid: candidateUid,
        username: reservedUsername,
        customToken,
        isNew: true,
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    if (createdAuthUid && accessToken) {
      await fetch("https://identitytoolkit.googleapis.com/v1/accounts:delete", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ localId: createdAuthUid }),
      }).catch(() => {});
      await Promise.allSettled([
        firestoreDeleteDoc(`users/${encodeURIComponent(createdAuthUid)}`, env),
        firestoreDeleteDoc(`mobileIndex/${encodeURIComponent(phoneNumber)}`, env),
        reservedUsername
          ? firestoreDeleteDoc(`usernameRegistry/${encodeURIComponent(reservedUsername)}`, env)
          : Promise.resolve(),
      ]);
    }
    const msg = String(err?.message || "");
    const isTransient =
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("DEADLINE_EXCEEDED") ||
      msg.includes("429") ||
      msg.includes("503");
    console.error("[Cloudflare Auth] Phone provision failure:", msg || "unexpected");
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
