import {
  MS_PER_MINUTE,
  RESEND_COOLDOWN_MS,
  validateStrictGmail,
} from "../../../src/lib/auth-policy";
import {
  checkAndConsumeDualHourlyRate,
  clearLoginLockout,
} from "../../../src/lib/auth-throttle";
import { maskEmailAddress } from "../../../src/lib/email-templates";
import { dispatchManagedTemplateEmail } from "../../../src/lib/managed-email-dispatch";
import { ensureUserUsername } from "../../../src/server/username-core";
import { createCfMailStore } from "../_mail-store";
import { createCfUsernameStore } from "../_username-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import {
  getGoogleAccessToken,
  getServiceAccount,
  verifyFirebaseIdToken,
} from "../email-change/_firebase-admin";
import {
  firestoreDeleteDoc,
  firestoreGetDoc,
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

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400, undefined, {}, request, env);
  }

  const action = String(body.action || "").trim();
  const origin = env.APP_URL || env.VITE_APP_URL || new URL(request.url).origin;
  const store = createCfMailStore(env);

  const clientIp =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "edge-unknown";

  // 1. Unauthenticated reset rate check (5/hr + 60s cooldown per identifier & per IP)
  if (action === "reset_rate_check") {
    const rawEmail = typeof body.email === "string" ? body.email : "";
    const gmailCheck = validateStrictGmail(rawEmail);
    if (!gmailCheck.valid) {
      return errorResponse(gmailCheck.error || "Please enter a valid @gmail.com address.", 400, undefined, {}, request, env);
    }

    const rate = await checkAndConsumeDualHourlyRate(store, "rst", gmailCheck.canonicalKey, clientIp, {
      cooldownMs: RESEND_COOLDOWN_MS,
    });
    if (!rate.allowed) {
      return errorResponse(
        rate.error || `Please wait ${rate.remainingSec} seconds before requesting another reset link.`,
        429,
        { retryAfter: rate.remainingSec },
        { "Retry-After": String(rate.remainingSec) },
        request,
        env
      );
    }

    return jsonResponse(
      {
        success: true,
        nextAllowedAt: rate.nextAllowedAt || Date.now() + RESEND_COOLDOWN_MS,
      },
      200,
      {},
      request,
      env
    );
  }

  // Remaining actions require valid Bearer Firebase ID token
  const authHeader = request.headers.get("Authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken || idToken.split(".").length !== 3) {
    return errorResponse("Authentication required.", 401, undefined, {}, request, env);
  }

  if (!getServiceAccount(env)) {
    return errorResponse(
      "Security event service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
      503,
      undefined,
      {},
      request,
      env
    );
  }

  let decoded: { uid: string; email?: string; emailVerified?: boolean };
  try {
    decoded = await verifyFirebaseIdToken(idToken, env);
  } catch {
    return errorResponse("Invalid or expired session token.", 401, undefined, {}, request, env);
  }

  const uid = decoded.uid;
  const encodedUid = encodeURIComponent(uid);
  const nowIso = new Date().toISOString();

  try {
    const userDoc = await firestoreGetDoc(`users/${encodedUid}`, env).catch(() => null);
    const targetEmail = String(userDoc?.email || decoded.email || "").trim().toLowerCase();

    if (action === "verify_rate_check") {
      const rate = await checkAndConsumeDualHourlyRate(store, "vrf", uid, clientIp, {
        cooldownMs: RESEND_COOLDOWN_MS,
      });
      if (!rate.allowed) {
        return errorResponse(
          rate.error || `Please wait ${rate.remainingSec} seconds before requesting another verification link.`,
          429,
          { retryAfter: rate.remainingSec, reason: rate.reason },
          { "Retry-After": String(rate.remainingSec) },
          request,
          env
        );
      }
      return jsonResponse(
        {
          success: true,
          nextAllowedAt: rate.nextAllowedAt || Date.now() + RESEND_COOLDOWN_MS,
        },
        200,
        {},
        request,
        env
      );
    }

    if (action === "check_suspension") {
      const curStatus = String(userDoc?.status || "active").toLowerCase();
      if (curStatus === "suspended" && userDoc?.suspendedUntil) {
        const expMs = Date.parse(String(userDoc.suspendedUntil));
        if (Number.isFinite(expMs) && expMs <= Date.now()) {
          const sa = getServiceAccount(env);
          if (sa) {
            const accessToken = await getGoogleAccessToken(sa);
            await fetch("https://identitytoolkit.googleapis.com/v1/accounts:update", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ localId: uid, disableUser: false }),
            }).catch(() => {});
          }
          await firestoreSetDoc(
            `users/${encodedUid}`,
            {
              status: "active",
              active: true,
              suspended: false,
              banned: false,
              moderationReason: null,
              suspensionReason: null,
              violatedPolicy: null,
              suspensionDuration: null,
              suspendedUntil: null,
              activatedAt: nowIso,
              activatedBy: "system_expiry",
              updatedAt: nowIso,
            },
            env,
            true
          ).catch(() => {});
          await clearLoginLockout(store, uid);
          const autoDecisionId = `AUTO-${userDoc.decisionId || uid} (automatic review at the end of the suspension period)`;
          if (targetEmail && targetEmail.includes("@")) {
            await dispatchManagedTemplateEmail({
              store,
              env,
              key: "react",
              event: "reactivation",
              to: targetEmail,
              uid,
              actorUid: "system_expiry",
              userData: userDoc,
              user: {
                fullName: userDoc?.displayName || "LinkCloud Member",
                accountUid: userDoc?.accountUid || uid,
                username: userDoc?.username || "",
                email: targetEmail,
                phone: userDoc?.phone || "",
                createdAt: userDoc?.createdAt,
              },
              extra: { decisionId: autoDecisionId },
              appUrl: origin,
              idempotencyKey: `react:${uid}:${Math.floor(Date.now() / MS_PER_MINUTE)}`,
            }).catch(() => {});
          }
          return jsonResponse({ success: true, reactivated: true, status: "active" }, 200, {}, request, env);
        }
      }
      return jsonResponse({ success: true, reactivated: false, status: curStatus }, 200, {}, request, env);
    }

    if (action === "registration_verified") {
      let emailVerified = decoded.emailVerified === true || userDoc?.emailVerified === true;
      if (!emailVerified) {
        const sa = getServiceAccount(env)!;
        const accessToken = await getGoogleAccessToken(sa);
        const lookupRes = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ localId: [uid] }),
        });
        if (lookupRes.ok) {
          const lookupData: any = await lookupRes.json();
          emailVerified = lookupData?.users?.[0]?.emailVerified === true;
        }
      }

      if (!emailVerified) {
        return errorResponse("Email address is not verified yet.", 400, undefined, {}, request, env);
      }

      const nextStatus =
        !userDoc?.status || userDoc.status === "pending_verification" ? "active" : userDoc.status;

      await firestoreSetDoc(
        `users/${encodedUid}`,
        {
          emailVerified: true,
          status: nextStatus,
          active: nextStatus === "active",
          updatedAt: nowIso,
        },
        env,
        true
      );
      await firestoreDeleteDoc(`pendingRegistrations/${encodedUid}`, env).catch(() => {});

      let resolvedUsername = typeof userDoc?.username === "string" ? userDoc.username.trim().toLowerCase() : "";
      if (!resolvedUsername && userDoc) {
        const ensured = await ensureUserUsername(createCfUsernameStore(env), uid, userDoc).catch(() => null);
        if (ensured?.username) resolvedUsername = ensured.username;
      }

      let mailResult: any = null;
      if (targetEmail) {
        mailResult = await dispatchManagedTemplateEmail({
          store,
          env,
          key: "reg",
          event: "registration_welcome",
          to: targetEmail,
          uid,
          actorUid: uid,
          actorEmail: targetEmail,
          userData: userDoc,
          user: {
            fullName: userDoc?.displayName || "LinkCloud Member",
            accountUid: userDoc?.accountUid || uid,
            username: resolvedUsername,
            email: targetEmail,
            phone: userDoc?.phone || "",
            createdAt: userDoc?.createdAt,
          },
          appUrl: origin,
          idempotencyKey: `reg:${uid}`,
        }).catch(() => null);
      }

      return jsonResponse(
        {
          success: true,
          verified: true,
          welcomeEmailSent: Boolean(mailResult?.sent),
        },
        200,
        {},
        request,
        env
      );
    }

    if (action === "password_updated" || action === "password_reset_completed") {
      await clearLoginLockout(store, uid);

      const deviceName = typeof body.deviceName === "string" ? body.deviceName.trim().slice(0, 80) : "";
      const browserName = typeof body.browserName === "string" ? body.browserName.trim().slice(0, 80) : "";
      const userAgent = request.headers.get("user-agent") || "";

      let mailResult: any = null;
      if (targetEmail) {
        mailResult = await dispatchManagedTemplateEmail({
          store,
          env,
          key: action === "password_reset_completed" ? "reset" : "pwupd",
          event:
            action === "password_reset_completed"
              ? "password_reset_notice"
              : "password_updated_notice",
          to: targetEmail,
          uid,
          actorUid: uid,
          actorEmail: targetEmail,
          userData: userDoc,
          user: {
            fullName: userDoc?.displayName || "LinkCloud Member",
            accountUid: userDoc?.accountUid || uid,
            username: userDoc?.username || "",
            email: targetEmail,
            phone: userDoc?.phone || "",
            createdAt: userDoc?.createdAt,
          },
          extra: {
            deviceName: deviceName || undefined,
            browserName: browserName || undefined,
            userAgent: userAgent || undefined,
          },
          appUrl: origin,
          idempotencyKey: `${action}:${uid}:${Math.floor(Date.now() / MS_PER_MINUTE)}`,
        }).catch(() => null);
      }

      await firestoreSetDoc(
        `notifications/notif_pw_${uid}_${Date.now()}`,
        {
          userId: uid,
          title:
            action === "password_reset_completed"
              ? "Password Reset Completed"
              : "Password Changed Successfully",
          message:
            action === "password_reset_completed"
              ? "Your LinkCloud account password was reset. Any active sign-in lockout has been cleared."
              : "Your LinkCloud account password has been updated. If this was not you, reset your password immediately.",
          type: "system",
          read: false,
          createdAt: nowIso,
        },
        env,
        false
      ).catch(() => {});

      await firestoreSetDoc(
        `audit_logs/audit_sec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        {
          action:
            action === "password_reset_completed"
              ? "PASSWORD_RESET_COMPLETED"
              : "PASSWORD_UPDATED",
          targetUid: uid,
          actorUid: uid,
          details: {
            emailMasked: maskEmailAddress(targetEmail),
          },
          createdAt: nowIso,
          timestamp: nowIso,
        },
        env,
        false
      ).catch(() => {});

      return jsonResponse(
        {
          success: true,
          lockoutCleared: true,
          emailSent: Boolean(mailResult?.sent),
        },
        200,
        {},
        request,
        env
      );
    }

    return errorResponse("Unsupported security event action.", 400, undefined, {}, request, env);
  } catch (err: any) {
    console.error("[Cloudflare Auth] Security event error:", err?.message || "unexpected");
    return errorResponse("Failed to process security event.", 500, undefined, {}, request, env);
  }
}
