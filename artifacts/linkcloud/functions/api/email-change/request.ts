import {
  MS_PER_SECOND,
  RESEND_COOLDOWN_MS,
  TOKEN_TTL_MINUTES,
  TOKEN_TTL_MS,
  validateNewGmailStrict,
} from "../../../src/lib/auth-policy";
import { checkAndConsumeHourlyRate } from "../../../src/lib/auth-throttle";
import { buildEmailChangeVerificationEmail } from "../../../src/lib/email-templates";
import { sendMail } from "../../../src/lib/mail-core";
import { createCfMailStore } from "../_mail-store";
import {
  corsPreflightResponse,
  errorResponse,
  generateSecureToken,
  getServiceAccount,
  hashToken,
  jsonResponse,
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
    const currentEmail = (decodedUser.email || body.currentEmail || "").trim().toLowerCase();

    const gmailCheck = validateNewGmailStrict(typeof body.newEmail === "string" ? body.newEmail : "", currentEmail);
    if (!gmailCheck.valid) {
      return errorResponse(gmailCheck.error || "Please enter a valid @gmail.com email address.", 400, undefined, {}, request, env);
    }
    const newEmail = gmailCheck.cleanEmail;
    const canonicalEmail = gmailCheck.canonicalKey;

    // Check email uniqueness in emailIndex (both exact and canonical dot/plus key) & bannedEmails.
    // Note: firestoreGetDoc returns null on 404 and throws on 429/503/network errors so transient outages fail closed (503).
    const [exactIdx, canonIdx, bannedExact, bannedCanon] = await Promise.all([
      firestoreGetDoc(`emailIndex/${encodeURIComponent(newEmail)}`, env),
      canonicalEmail !== newEmail
        ? firestoreGetDoc(`emailIndex/${encodeURIComponent(canonicalEmail)}`, env)
        : Promise.resolve(null),
      firestoreGetDoc(`bannedEmails/${encodeURIComponent(newEmail)}`, env),
      canonicalEmail !== newEmail
        ? firestoreGetDoc(`bannedEmails/${encodeURIComponent(canonicalEmail)}`, env)
        : Promise.resolve(null),
    ]);

    if (bannedExact || bannedCanon) {
      return errorResponse("This Gmail address is restricted and cannot be used.", 403, undefined, {}, request, env);
    }
    if (
      (exactIdx && exactIdx.uid && exactIdx.uid !== uid && exactIdx.status !== "deleted") ||
      (canonIdx && canonIdx.uid && canonIdx.uid !== uid && canonIdx.status !== "deleted")
    ) {
      return errorResponse("This Gmail address is already registered to another account.", 409, undefined, {}, request, env);
    }

    const store = createCfMailStore(env);
    const now = Date.now();
    const activeDoc = await firestoreGetDoc(`users/${uid}/emailChanges/active`, env);

    // Rate-limit: 60s cooldown + 5/hr chg:{uid} cap
    const chgRate = await checkAndConsumeHourlyRate(store, "chg", uid, {
      cooldownMs: RESEND_COOLDOWN_MS,
      nowMs: now,
    });
    if (!chgRate.allowed) {
      return errorResponse(
        chgRate.error || `Please wait ${chgRate.remainingSec}s before requesting another verification email.`,
        429,
        { retryAfter: chgRate.remainingSec },
        { "Retry-After": String(chgRate.remainingSec) },
        request,
        env
      );
    }

    if (activeDoc) {
      const lastRequestedAt = activeDoc.createdAt || activeDoc.lastRequestedAt || activeDoc.updatedAt || 0;
      if (now - lastRequestedAt < RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - lastRequestedAt)) / MS_PER_SECOND);
        return errorResponse(
          `Please wait ${waitSec}s before requesting another verification email.`,
          429,
          { retryAfter: waitSec },
          { "Retry-After": String(waitSec) },
          request,
          env
        );
      }
      if (activeDoc.requestId && String(activeDoc.status || "").toUpperCase() === "PENDING") {
        await firestoreSetDoc(
          `emailChangeRequests/${activeDoc.requestId}`,
          { status: "superseded", updatedAt: now },
          env
        );
      }
    }

    const rawToken = generateSecureToken();
    const tokenHash = await hashToken(rawToken);
    const expiresAt = now + TOKEN_TTL_MS;
    const requestId = `req_${uid}_${now}`;
    const nextVersion = Number(activeDoc?.version || 0) + 1;

    await firestoreSetDoc(
      `emailChangeRequests/${requestId}`,
      {
        requestId,
        userId: uid,
        oldEmail: currentEmail,
        newEmail,
        canonicalNewEmail: canonicalEmail,
        tokenHash,
        status: "pending",
        createdAt: now,
        expiresAt,
        version: nextVersion,
        updatedAt: now,
      },
      env
    );

    await firestoreSetDoc(
      `users/${uid}/emailChanges/active`,
      {
        requestId,
        status: "PENDING",
        targetEmail: newEmail,
        createdAt: now,
        expiresAt,
        version: nextVersion,
        updatedAt: now,
      },
      env
    );

    const origin = env.APP_URL || env.VITE_APP_URL || new URL(request.url).origin;
    const verificationLink = `${origin}/acctmgmt?mode=verifyAndChangeEmail&reqId=${requestId}&uid=${uid}&token=${rawToken}`;

    const built = buildEmailChangeVerificationEmail({
      verificationLink,
      newEmail,
      expiresInMinutes: TOKEN_TTL_MINUTES,
      appUrl: origin,
    });

    const mailResult = await sendMail(store, env, {
      event: "email_change_verification",
      to: newEmail,
      subject: built.subject,
      html: built.html,
      text: built.text,
      uid,
      actorUid: uid,
      actorEmail: currentEmail,
      isForced: true,
      critical: true,
      skipQueueInsert: true,
      maxAttempts: 1,
      idempotencyKey: `lc-email-change-${requestId}`,
    });

    if (!mailResult.sent) {
      await Promise.allSettled([
        firestoreSetDoc(`emailChangeRequests/${requestId}`, { status: "cancelled", updatedAt: Date.now() }, env),
        firestoreSetDoc(`users/${uid}/emailChanges/active`, { status: "CANCELLED", updatedAt: Date.now() }, env),
      ]);
      if (mailResult.reason === "provider_blocked") {
        return errorResponse(
          "Email delivery is currently paused by the email provider. Please try again later.",
          503,
          { reason: mailResult.reason },
          {},
          request,
          env
        );
      }
      if (mailResult.reason === "not_configured" || mailResult.reason === "provider_off") {
        return errorResponse(
          "Email delivery service is not configured or disabled on the server.",
          503,
          { reason: mailResult.reason },
          {},
          request,
          env
        );
      }
      if (mailResult.status === "skipped_quota") {
        return errorResponse(
          mailResult.errorSummary || "Email quota exhausted. Please try again later.",
          503,
          { reason: mailResult.reason },
          {},
          request,
          env
        );
      }
      return errorResponse(
        `Failed to send verification email: ${mailResult.errorSummary || "Delivery error"}`,
        500,
        undefined,
        {},
        request,
        env
      );
    }

    const notifId = buildDeterministicNotificationId({
      userId: uid,
      type: "email_change_requested",
      entityId: requestId,
      transition: "requested",
    });
    await firestoreCreateDocIfAbsent(
      `notifications/${notifId}`,
      {
        userId: uid,
        title: "Email Change Requested",
        message: `A verification link has been sent to ${newEmail}. Please verify within ${TOKEN_TTL_MINUTES} minutes to finalize your email change.`,
        type: "system",
        entityId: requestId,
        transition: "requested",
        read: false,
        createdAt: new Date(now).toISOString(),
      },
      env
    ).catch(() => {});

    return jsonResponse(
      {
        success: true,
        requestId,
        expiresAt,
        newEmail,
        nextAllowedAt: now + RESEND_COOLDOWN_MS,
        message: `Verification email sent. Link is valid for ${TOKEN_TTL_MINUTES} minutes.`,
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
    console.error("[REQUEST EMAIL CHANGE ERROR]", msg || "unexpected");
    return errorResponse(
      isTransient
        ? "Email verification service is temporarily busy. Please try again in a moment."
        : msg || "Internal server error",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
