import {
  MS_PER_SECOND,
  RESEND_COOLDOWN_MS,
  TOKEN_TTL_MINUTES,
  TOKEN_TTL_MS,
  canonicalGmailKey,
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
import { firestoreGetDoc, firestoreSetDoc } from "./_firestore";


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
    const pendingEmail = (body.pendingEmail || "").trim().toLowerCase();

    const activeDoc = await firestoreGetDoc(`users/${uid}/emailChanges/active`, env);
    if (!activeDoc || !activeDoc.targetEmail) {
      return errorResponse("No active email change request found to resend.", 404, undefined, {}, request, env);
    }

    const targetEmail = (activeDoc.targetEmail || pendingEmail).trim().toLowerCase();

    if (activeDoc.status === "VERIFIED" || activeDoc.status === "COMPLETED") {
      return errorResponse(
        "Email verification has already been completed. Please click 'Refresh Verification Status' in your LinkCloud dashboard to complete the change.",
        400,
        undefined,
        {},
        request,
        env
      );
    }

    const store = createCfMailStore(env);
    const now = Date.now();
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

    const lastSentAt = activeDoc.createdAt || activeDoc.updatedAt || 0;
    if (now - lastSentAt < RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - lastSentAt)) / MS_PER_SECOND);
      return errorResponse(
        `Please wait ${waitSec}s before requesting another verification email.`,
        429,
        { retryAfter: waitSec },
        { "Retry-After": String(waitSec) },
        request,
        env
      );
    }

    if (activeDoc.requestId) {
      await firestoreSetDoc(
        `emailChangeRequests/${activeDoc.requestId}`,
        { status: "superseded", updatedAt: now },
        env
      );
    }

    const rawToken = generateSecureToken();
    const tokenHash = await hashToken(rawToken);
    const expiresAt = now + TOKEN_TTL_MS;
    const newRequestId = `req_${uid}_${now}`;
    const nextVersion = Number(activeDoc.version || 1) + 1;

    await firestoreSetDoc(
      `emailChangeRequests/${newRequestId}`,
      {
        requestId: newRequestId,
        userId: uid,
        oldEmail: decodedUser.email || "",
        newEmail: targetEmail,
        canonicalNewEmail: canonicalGmailKey(targetEmail),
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
        requestId: newRequestId,
        status: "PENDING",
        targetEmail,
        createdAt: now,
        expiresAt,
        version: nextVersion,
        updatedAt: now,
      },
      env
    );

    const origin = env.APP_URL || env.VITE_APP_URL || new URL(request.url).origin;
    const verificationLink = `${origin}/acctmgmt?mode=verifyAndChangeEmail&reqId=${newRequestId}&uid=${uid}&token=${rawToken}`;

    const built = buildEmailChangeVerificationEmail({
      verificationLink,
      newEmail: targetEmail,
      expiresInMinutes: TOKEN_TTL_MINUTES,
      appUrl: origin,
    });

    const mailResult = await sendMail(store, env, {
      event: "email_change_verification",
      to: targetEmail,
      subject: built.subject,
      html: built.html,
      text: built.text,
      uid,
      actorUid: uid,
      actorEmail: decodedUser.email || "",
      isForced: true,
      critical: true,
      skipQueueInsert: true,
      maxAttempts: 1,
      idempotencyKey: `lc-email-change-${newRequestId}`,
    });

    if (!mailResult.sent) {
      await Promise.allSettled([
        firestoreSetDoc(`emailChangeRequests/${newRequestId}`, { status: "cancelled", updatedAt: Date.now() }, env),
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
        `Failed to resend verification email: ${mailResult.errorSummary || "Delivery error"}`,
        500,
        undefined,
        {},
        request,
        env
      );
    }

    return jsonResponse(
      {
        success: true,
        requestId: newRequestId,
        expiresAt,
        newEmail: targetEmail,
        nextAllowedAt: now + RESEND_COOLDOWN_MS,
        message: `New verification email dispatched. Link is valid for ${TOKEN_TTL_MINUTES} minutes.`,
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
    console.error("[RESEND EMAIL CHANGE ERROR]", msg || "unexpected");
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
