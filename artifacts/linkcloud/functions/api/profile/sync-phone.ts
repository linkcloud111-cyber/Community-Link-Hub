import { MS_PER_MINUTE, RESEND_COOLDOWN_MS } from "../../../src/lib/auth-policy";
import { checkAndConsumeHourlyRate } from "../../../src/lib/auth-throttle";
import { maskEmailAddress } from "../../../src/lib/email-templates";
import { normalizeIndianMobileNumber } from "../../../src/lib/group-validation";
import { dispatchManagedTemplateEmail } from "../../../src/lib/managed-email-dispatch";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";
import { createCfMailStore } from "../_mail-store";
import { corsPreflightResponse, errorResponse, getServiceAccount, jsonResponse, type Env } from "../email-change/_common";
import { verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import { firestoreDeleteDoc, firestoreGetDoc, firestoreSetDoc } from "../email-change/_firestore";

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

  const store = createCfMailStore(env);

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

    const wmDoc = await firestoreGetDoc(`webmaster/${encodedUid}`, env).catch(() => null);
    const isWebmaster = Boolean(
      isConfiguredServerWebmasterUid(uid, env as Record<string, string | undefined>) ||
        userDoc.role === "webmaster" ||
        (wmDoc && wmDoc.active !== false)
    );

    if (!isWebmaster) {
      const siteSettings = await firestoreGetDoc("settings/site", env).catch(() => null);
      if (siteSettings?.maintenanceMode === true) {
        return errorResponse(
          "LinkCloud is currently under maintenance. Please try again shortly.",
          503,
          { code: "MAINTENANCE_MODE" },
          {},
          request,
          env
        );
      }
      if (siteSettings && siteSettings.profileEditingEnabled === false) {
        return errorResponse(
          "Profile editing is currently disabled by the webmaster.",
          403,
          { code: "PROFILE_EDITING_DISABLED" },
          {},
          request,
          env
        );
      }
    }

    const tokenPhoneRaw = typeof decoded.phone_number === "string" ? decoded.phone_number.trim() : "";
    const tokenNorm = tokenPhoneRaw ? normalizeIndianMobileNumber(tokenPhoneRaw) : null;
    const tokenProvesPhone = Boolean(tokenNorm?.valid && tokenNorm.canonical === norm.canonical);

    // AUTH-01: Mobile number changes strictly require OTP verification unless executed by Webmaster
    if (!tokenProvesPhone && !isWebmaster) {
      return errorResponse(
        "Mobile number changes require SMS OTP verification.",
        403,
        { code: "MOBILE_OTP_REQUIRED" },
        {},
        request,
        env
      );
    }

    if (!isWebmaster) {
      const mchgRate = await checkAndConsumeHourlyRate(store, "mchg", uid, {
        cooldownMs: RESEND_COOLDOWN_MS,
      });
      if (!mchgRate.allowed) {
        return errorResponse(
          mchgRate.error || "Too many mobile number changes in the past hour. Please try again later.",
          429,
          { retryAfter: mchgRate.remainingSec },
          { "Retry-After": String(mchgRate.remainingSec) },
          request,
          env
        );
      }
    }

    // Check banned phone list
    const bannedPhone = await firestoreGetDoc(`bannedPhones/${encodeURIComponent(norm.canonical)}`, env).catch(() => null);
    if (bannedPhone) {
      return errorResponse("This mobile number is restricted and cannot be linked.", 403, undefined, {}, request, env);
    }

    // Duplicate check across mobileIndex variations
    for (const variation of norm.variations) {
      const existingIdx = await firestoreGetDoc(`mobileIndex/${encodeURIComponent(variation)}`, env).catch(() => null);
      if (existingIdx && existingIdx.uid && String(existingIdx.uid) !== uid && existingIdx.status !== "deleted") {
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
        const oldIdx = await firestoreGetDoc(`mobileIndex/${encodeURIComponent(oldKey)}`, env).catch(() => null);
        if (oldIdx && (!oldIdx.uid || String(oldIdx.uid) === uid)) {
          await firestoreDeleteDoc(`mobileIndex/${encodeURIComponent(oldKey)}`, env).catch(() => {});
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
      await firestoreDeleteDoc(`pendingRegistrations/${encodedUid}`, env).catch(() => {});
    }

    // Send "mobile" managed template confirmation email if user has a valid email
    const targetEmail = String(userDoc.email || decoded.email || "").trim().toLowerCase();
    if (phoneChanged && targetEmail && targetEmail.includes("@")) {
      const origin = env.APP_URL || env.VITE_APP_URL || new URL(request.url).origin;
      await dispatchManagedTemplateEmail({
        store,
        env,
        key: "mobile",
        event: "mobile_changed_notice",
        to: targetEmail,
        uid,
        actorUid: uid,
        actorEmail: targetEmail,
        userData: userDoc,
        user: {
          fullName: userDoc.displayName || "LinkCloud Member",
          accountUid: userDoc.accountUid || uid,
          username: userDoc.username || "",
          email: targetEmail,
          phone: norm.canonical,
          createdAt: userDoc.createdAt,
        },
        extra: {
          newMobile: norm.canonical,
          oldMobile: prevNorm?.canonical || prevPhone || "",
        },
        appUrl: origin,
        idempotencyKey: `mobile:${uid}:${norm.canonical}:${Math.floor(Date.now() / MS_PER_MINUTE)}`,
      }).catch(() => {});

      await firestoreSetDoc(
        `notifications/notif_mob_${uid}_${Date.now()}`,
        {
          userId: uid,
          title: "Mobile Number Verified & Updated",
          message: `Your verified mobile number has been updated to ${norm.canonical}.`,
          type: "system",
          read: false,
          createdAt: nowIso,
        },
        env,
        false
      ).catch(() => {});

      await firestoreSetDoc(
        `audit_logs/audit_mob_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        {
          action: "MOBILE_NUMBER_UPDATED",
          targetUid: uid,
          actorUid: uid,
          details: {
            emailMasked: maskEmailAddress(targetEmail),
            otpVerified: tokenProvesPhone,
          },
          createdAt: nowIso,
          timestamp: nowIso,
        },
        env,
        false
      ).catch(() => {});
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
