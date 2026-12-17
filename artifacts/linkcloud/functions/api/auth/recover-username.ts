import {
  RESEND_COOLDOWN_MS,
  canonicalGmailKey,
  validateStrictGmail,
} from "../../../src/lib/auth-policy";
import { checkAndConsumeDualHourlyRate } from "../../../src/lib/auth-throttle";
import { maskEmailAddress } from "../../../src/lib/email-templates";
import { normalizeIndianMobileNumber } from "../../../src/lib/group-validation";
import { dispatchManagedTemplateEmail } from "../../../src/lib/managed-email-dispatch";
import { ensureUserUsername } from "../../../src/server/username-core";
import { createCfMailStore } from "../_mail-store";
import { createCfUsernameStore } from "../_username-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { getServiceAccount } from "../email-change/_firebase-admin";
import { firestoreGetDoc, firestoreRunQueryField, firestoreSetDoc } from "../email-change/_firestore";

const GENERIC_SUCCESS_MESSAGE =
  "If a verified, active LinkCloud account matches those details, your sign-in details have been emailed.";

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

  const rawInput =
    typeof body.identifier === "string" && body.identifier.trim()
      ? body.identifier.trim()
      : typeof body.email === "string" && body.email.trim()
      ? body.email.trim()
      : typeof body.gmail === "string" && body.gmail.trim()
      ? body.gmail.trim()
      : typeof body.phone === "string" && body.phone.trim()
      ? body.phone.trim()
      : "";

  const isEmailAttempt = rawInput.includes("@");
  const gmailCheck = isEmailAttempt ? validateStrictGmail(rawInput) : null;
  const phoneNorm = !isEmailAttempt ? normalizeIndianMobileNumber(rawInput) : null;

  if ((isEmailAttempt && !gmailCheck?.valid) || (!isEmailAttempt && !phoneNorm?.valid)) {
    return errorResponse(
      "Please enter a valid @gmail.com address or 10-digit +91 mobile number.",
      400,
      undefined,
      {},
      request,
      env
    );
  }

  if (!getServiceAccount(env)) {
    return errorResponse(
      "Recovery service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
      503,
      undefined,
      {},
      request,
      env
    );
  }

  const clientIp =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "edge-unknown";

  const identifierKey = gmailCheck?.valid ? gmailCheck.canonicalKey : phoneNorm!.canonical;

  try {
    const store = createCfMailStore(env);
    const rate = await checkAndConsumeDualHourlyRate(store, "fu", identifierKey, clientIp, {
      cooldownMs: RESEND_COOLDOWN_MS,
    });
    if (!rate.allowed) {
      return errorResponse(
        rate.error || `Please wait ${rate.remainingSec} seconds before requesting again.`,
        429,
        { retryAfter: rate.remainingSec, reason: rate.reason },
        { "Retry-After": String(rate.remainingSec) },
        request,
        env
      );
    }

    let resolvedUid = "";
    let userDoc: Record<string, any> | null = null;

    if (gmailCheck?.valid) {
      const exactIdx = await firestoreGetDoc(`emailIndex/${encodeURIComponent(gmailCheck.cleanEmail)}`, env).catch(() => null);
      if (exactIdx?.uid && exactIdx.status !== "deleted") {
        resolvedUid = String(exactIdx.uid).trim();
      }
      if (!resolvedUid && gmailCheck.canonicalKey !== gmailCheck.cleanEmail) {
        const canonIdx = await firestoreGetDoc(`emailIndex/${encodeURIComponent(gmailCheck.canonicalKey)}`, env).catch(() => null);
        if (canonIdx?.uid && canonIdx.status !== "deleted") {
          resolvedUid = String(canonIdx.uid).trim();
        }
      }
      if (!resolvedUid) {
        const matched = await firestoreRunQueryField("users", "email", "EQUAL", gmailCheck.cleanEmail, env, 3).catch(() => []);
        const active = matched.find((u) => u && u.status !== "deleted");
        if (active) {
          resolvedUid = String(active.uid || active.id).trim();
          userDoc = active;
        }
      }
    } else if (phoneNorm?.valid) {
      for (const variation of phoneNorm.variations) {
        const idx = await firestoreGetDoc(`mobileIndex/${encodeURIComponent(variation)}`, env).catch(() => null);
        if (idx?.uid && idx.status !== "deleted") {
          resolvedUid = String(idx.uid).trim();
          break;
        }
      }
      if (!resolvedUid) {
        const matched = await firestoreRunQueryField("users", "phone", "IN", phoneNorm.variations, env, 3).catch(() => []);
        const active = matched.find((u) => u && u.status !== "deleted");
        if (active) {
          resolvedUid = String(active.uid || active.id).trim();
          userDoc = active;
        }
      }
    }

    if (resolvedUid) {
      if (!userDoc) {
        userDoc = await firestoreGetDoc(`users/${encodeURIComponent(resolvedUid)}`, env).catch(() => null);
      }
      const status = String(userDoc?.status || "").toLowerCase();
      const isEligible = Boolean(
        userDoc &&
          status === "active" &&
          userDoc.emailVerified === true &&
          userDoc.suspended !== true &&
          userDoc.banned !== true
      );

      if (isEligible && userDoc) {
        let resolvedUsername = typeof userDoc.username === "string" ? userDoc.username.trim().toLowerCase() : "";
        if (!resolvedUsername) {
          const ensured = await ensureUserUsername(createCfUsernameStore(env), resolvedUid, userDoc).catch(() => null);
          if (ensured?.username) resolvedUsername = ensured.username;
        }
        const accountUid = String(userDoc.accountUid || userDoc.uid || resolvedUid).trim();
        const targetEmail = String(userDoc.email || gmailCheck?.cleanEmail || "").trim().toLowerCase();
        if (targetEmail && targetEmail.includes("@")) {
          const origin = env.APP_URL || env.VITE_APP_URL || new URL(request.url).origin;
          const minuteBucket = Math.floor(Date.now() / RESEND_COOLDOWN_MS);

          await dispatchManagedTemplateEmail({
            store,
            env,
            key: "username",
            event: "username_recovery",
            to: targetEmail,
            uid: resolvedUid,
            actorUid: "system",
            userData: userDoc,
            user: {
              fullName: userDoc.displayName || "LinkCloud Member",
              accountUid,
              username: resolvedUsername,
              email: targetEmail,
              phone: userDoc.phone || "",
              createdAt: userDoc.createdAt,
            },
            extra: {
              maskMobile: true,
            },
            appUrl: origin,
            idempotencyKey: `fu:${canonicalGmailKey(targetEmail)}:${minuteBucket}`,
          }).catch(() => {});

          const nowIso = new Date().toISOString();
          await firestoreSetDoc(
            `audit_logs/audit_fu_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            {
              action: "USERNAME_RECOVERY_SENT",
              targetUid: resolvedUid,
              actorUid: "system",
              details: {
                emailMasked: maskEmailAddress(targetEmail),
                via: gmailCheck?.valid ? "email" : "mobile",
              },
              createdAt: nowIso,
              timestamp: nowIso,
            },
            env,
            false
          ).catch(() => {});
        }
      }
    }

    return jsonResponse(
      {
        success: true,
        nextAllowedAt: rate.nextAllowedAt || Date.now() + RESEND_COOLDOWN_MS,
        message: GENERIC_SUCCESS_MESSAGE,
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    const msg = String(err?.message || "");
    const isTransient = msg.includes("RESOURCE_EXHAUSTED") || msg.includes("UNAVAILABLE") || msg.includes("429") || msg.includes("503");
    console.error("[Cloudflare Auth] Recover username error:", msg || "unexpected");
    return errorResponse(
      isTransient
        ? "Recovery service is temporarily busy. Please try again in a moment."
        : "Unable to process recovery request right now.",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
