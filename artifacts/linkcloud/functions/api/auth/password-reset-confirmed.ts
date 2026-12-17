import {
  CLOCK_SKEW_TOLERANCE_MS,
  DEFAULT_APP_URL,
  MS_PER_SECOND,
  PASSWORD_RESET_RECENT_WINDOW_MS,
  canonicalGmailKey,
  validateStrictGmail,
} from "../../../src/lib/auth-policy";
import {
  checkAndConsumeDualHourlyRate,
  clearLoginLockout,
} from "../../../src/lib/auth-throttle";
import { maskEmailAddress } from "../../../src/lib/email-templates";
import { dispatchManagedTemplateEmail } from "../../../src/lib/managed-email-dispatch";
import { createCfMailStore } from "../_mail-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { getGoogleAccessToken, getServiceAccount } from "../email-change/_firebase-admin";
import { firestoreGetDoc, firestoreSetDoc } from "../email-change/_firestore";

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

  const rawEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!rawEmail || !rawEmail.includes("@")) {
    return errorResponse("A valid email address is required.", 400, undefined, {}, request, env);
  }

  const gmailCheck = validateStrictGmail(rawEmail);
  const identifierKey = gmailCheck.valid ? gmailCheck.canonicalKey : canonicalGmailKey(rawEmail) || rawEmail;

  const clientIp =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "edge-unknown";

  const sa = getServiceAccount(env);
  if (!sa) {
    return jsonResponse({ success: true }, 200, {}, request, env);
  }

  try {
    const store = createCfMailStore(env);
    const rate = await checkAndConsumeDualHourlyRate(store, "rstc", identifierKey, clientIp, {
      maxPerHour: 10,
      ipMaxPerHour: 15,
    });
    if (!rate.allowed) {
      return errorResponse(
        "Too many requests. Please try again later.",
        429,
        { retryAfter: rate.remainingSec },
        { "Retry-After": String(rate.remainingSec) },
        request,
        env
      );
    }

    const accessToken = await getGoogleAccessToken(sa);
    const lookupRes = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: [rawEmail] }),
    });

    if (!lookupRes.ok) {
      return jsonResponse({ success: true }, 200, {}, request, env);
    }

    const lookupData: any = await lookupRes.json().catch(() => ({}));
    const authUser = lookupData?.users?.[0];
    if (!authUser?.localId) {
      return jsonResponse({ success: true }, 200, {}, request, env);
    }

    const uid = String(authUser.localId);
    const passwordUpdatedAtMs = Number(authUser.passwordUpdatedAt || 0);
    const nowMs = Date.now();

    // Verify the password was actually updated within the recent 2-minute window
    if (
      !Number.isFinite(passwordUpdatedAtMs) ||
      passwordUpdatedAtMs <= 0 ||
      nowMs - passwordUpdatedAtMs > PASSWORD_RESET_RECENT_WINDOW_MS ||
      passwordUpdatedAtMs > nowMs + CLOCK_SKEW_TOLERANCE_MS
    ) {
      return jsonResponse({ success: true }, 200, {}, request, env);
    }

    // Revoke all active refresh tokens for this user
    await fetch("https://identitytoolkit.googleapis.com/v1/accounts:update", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        localId: uid,
        validSince: Math.floor(nowMs / MS_PER_SECOND),
      }),
    }).catch(() => {});

    // Clear all durable login lockouts for this user
    await clearLoginLockout(store, uid);

    const encodedUid = encodeURIComponent(uid);
    const userDoc = await firestoreGetDoc(`users/${encodedUid}`, env).catch(() => null);
    const targetEmail = String(userDoc?.email || authUser.email || rawEmail).trim().toLowerCase();
    const origin = (env.APP_URL || env.VITE_APP_URL || DEFAULT_APP_URL).replace(/\/+$/, "");
    const nowIso = new Date(nowMs).toISOString();

    if (targetEmail && targetEmail.includes("@")) {
      await dispatchManagedTemplateEmail({
        store,
        env,
        key: "reset",
        event: "password_reset_notice",
        to: targetEmail,
        uid,
        actorUid: uid,
        actorEmail: targetEmail,
        userData: userDoc,
        user: {
          fullName: userDoc?.displayName || authUser.displayName || "LinkCloud Member",
          accountUid: userDoc?.accountUid || uid,
          username: userDoc?.username || "",
          email: targetEmail,
          phone: userDoc?.phone || "",
          createdAt: userDoc?.createdAt,
        },
        extra: {
          deviceName: typeof body.deviceName === "string" ? body.deviceName.slice(0, 80) : undefined,
          browserName: typeof body.browserName === "string" ? body.browserName.slice(0, 80) : undefined,
          userAgent: request.headers.get("user-agent") || undefined,
        },
        appUrl: origin,
        idempotencyKey: `reset:${uid}:${passwordUpdatedAtMs}`,
      }).catch(() => {});
    }

    await firestoreSetDoc(
      `audit_logs/audit_rst_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
      {
        action: "PASSWORD_RESET_COMPLETED",
        targetUid: uid,
        actorUid: uid,
        details: {
          emailMasked: maskEmailAddress(targetEmail),
          tokensRevoked: true,
        },
        createdAt: nowIso,
        timestamp: nowIso,
      },
      env,
      false
    ).catch(() => {});

    await firestoreSetDoc(
      `auth_event_logs/evt_rst_${uid}_${passwordUpdatedAtMs}`,
      {
        event: "PASSWORD_RESET_COMPLETED",
        uid,
        method: "password_reset",
        outcome: "success",
        deviceName: typeof body.deviceName === "string" ? body.deviceName.slice(0, 80) : undefined,
        browserName: typeof body.browserName === "string" ? body.browserName.slice(0, 80) : undefined,
        createdAt: nowIso,
        timestamp: nowIso,
      },
      env,
      true
    ).catch(() => {});

    return jsonResponse({ success: true }, 200, {}, request, env);
  } catch (err: any) {
    console.error("[Cloudflare Auth] password-reset-confirmed error:", err?.message || "unexpected");
    return jsonResponse({ success: true }, 200, {}, request, env);
  }
}
