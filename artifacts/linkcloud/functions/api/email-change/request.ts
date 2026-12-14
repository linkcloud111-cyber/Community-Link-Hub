import {
  corsPreflightResponse,
  jsonResponse,
  errorResponse,
  generateSecureToken,
  getServiceAccount,
  hashToken,
  type Env,
} from "./_common";
import { verifyFirebaseIdToken } from "./_firebase-admin";
import { firestoreGetDoc, firestoreSetDoc } from "./_firestore";
import { createCfMailStore } from "../_mail-store";
import { buildEmailChangeVerificationEmail } from "../../../src/lib/email-templates";
import { sendMail } from "../../../src/lib/mail-core";

const COOLDOWN_MS = 30 * 1000; // 30 seconds
const EXPIRY_MS = 5 * 60 * 1000; // 5 minutes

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
    // 1. Verify Authorization Header (Firebase ID token)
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
    const newEmail = (body.newEmail || "").trim().toLowerCase();

    // 2. Validate email structure & Gmail-only constraint
    if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      return errorResponse("Please enter a valid email address.", 400, undefined, {}, request, env);
    }
    if (!newEmail.endsWith("@gmail.com")) {
      return errorResponse("Only personal Gmail addresses (@gmail.com) are supported.", 400, undefined, {}, request, env);
    }

    const currentEmail = (decodedUser.email || body.currentEmail || "").trim().toLowerCase();
    if (currentEmail && newEmail === currentEmail) {
      return errorResponse("New email must be different from your current email.", 400, undefined, {}, request, env);
    }

    // 3. Check email uniqueness in emailIndex
    const emailIndexDoc = await firestoreGetDoc(`emailIndex/${newEmail}`, env);
    if (emailIndexDoc && emailIndexDoc.uid && emailIndexDoc.uid !== uid) {
      return errorResponse("This Gmail address is already registered to another account.", 409, undefined, {}, request, env);
    }

    // 4. Rate-limiting / Cooldown Check (30 seconds)
    const now = Date.now();
    const activeDoc = await firestoreGetDoc(`users/${uid}/emailChanges/active`, env);
    if (activeDoc) {
      const lastRequestedAt = activeDoc.createdAt || activeDoc.lastRequestedAt || activeDoc.updatedAt || 0;
      if (now - lastRequestedAt < COOLDOWN_MS) {
        const waitSec = Math.ceil((COOLDOWN_MS - (now - lastRequestedAt)) / 1000);
        return errorResponse(
          `Please wait ${waitSec}s before requesting another verification email.`,
          429,
          { retryAfter: waitSec },
          { "Retry-After": String(waitSec) },
          request,
          env
        );
      }
      if (
        activeDoc.requestId &&
        String(activeDoc.status || "").toUpperCase() === "PENDING"
      ) {
        await firestoreSetDoc(
          `emailChangeRequests/${activeDoc.requestId}`,
          { status: "superseded", updatedAt: now },
          env
        );
      }
    }

    // 5. Generate secure token & hash
    const rawToken = generateSecureToken();
    const tokenHash = await hashToken(rawToken);
    const expiresAt = now + EXPIRY_MS; // 5 minutes
    const requestId = `req_${uid}_${now}`;

    // 6. Save email change request state to Firestore
    await firestoreSetDoc(
      `emailChangeRequests/${requestId}`,
      {
        requestId,
        userId: uid,
        oldEmail: currentEmail,
        newEmail,
        tokenHash,
        status: "pending",
        createdAt: now,
        expiresAt,
        version: 1,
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
        version: 1,
        updatedAt: now,
      },
      env
    );

    // 7. Compose verification link and send email via unified mail-core
    const origin =
      env.APP_URL ||
      env.VITE_APP_URL ||
      new URL(request.url).origin;

    const verificationLink = `${origin}/acctmgmt?mode=verifyAndChangeEmail&reqId=${requestId}&uid=${uid}&token=${rawToken}`;

    const built = buildEmailChangeVerificationEmail({
      verificationLink,
      newEmail,
      expiresInMinutes: 5,
      appUrl: origin,
    });

    const mailResult = await sendMail(createCfMailStore(env), env, {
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
        firestoreSetDoc(
          `emailChangeRequests/${requestId}`,
          { status: "cancelled", updatedAt: Date.now() },
          env
        ),
        firestoreSetDoc(
          `users/${uid}/emailChanges/active`,
          { status: "CANCELLED", updatedAt: Date.now() },
          env
        ),
      ]);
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

    await firestoreSetDoc(
      `notifications/notif_${uid}_${now}`,
      {
        userId: uid,
        title: "Email Change Requested",
        message: `A verification link has been sent to ${newEmail}. Please verify within 5 minutes to finalize your email change.`,
        type: "system",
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
        nextAllowedAt: now + COOLDOWN_MS,
        message: "Verification email sent. Link is valid for 5 minutes.",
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
    console.error("[REQUEST EMAIL CHANGE ERROR]", msg || err);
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
