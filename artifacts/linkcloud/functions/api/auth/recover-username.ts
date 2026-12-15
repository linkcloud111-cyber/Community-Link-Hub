import {
  canonicalGmailKey,
  RESEND_COOLDOWN_MS,
  validateStrictGmail,
} from "../../../src/lib/auth-policy";
import { checkAndConsumeHourlyRate } from "../../../src/lib/auth-throttle";
import { maskEmailAddress } from "../../../src/lib/email-templates";
import { dispatchManagedTemplateEmail } from "../../../src/lib/managed-email-dispatch";
import { createCfMailStore } from "../_mail-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { getServiceAccount } from "../email-change/_firebase-admin";
import { firestoreGetDoc, firestoreRunQueryField, firestoreSetDoc } from "../email-change/_firestore";

const GENERIC_SUCCESS_MESSAGE =
  "If a registered LinkCloud account matches this Gmail address, your User ID has been emailed.";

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

  const rawEmail = typeof body.email === "string" ? body.email : typeof body.gmail === "string" ? body.gmail : "";
  const gmailCheck = validateStrictGmail(rawEmail);
  if (!gmailCheck.valid) {
    return errorResponse(gmailCheck.error || "Please enter a valid @gmail.com address.", 400, undefined, {}, request, env);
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

  try {
    const store = createCfMailStore(env);
    const rate = await checkAndConsumeHourlyRate(store, "fu", gmailCheck.canonicalKey, {
      cooldownMs: RESEND_COOLDOWN_MS,
    });
    if (!rate.allowed) {
      return errorResponse(
        rate.error || `Please wait ${rate.remainingSec} seconds before requesting again.`,
        429,
        { retryAfter: rate.remainingSec },
        { "Retry-After": String(rate.remainingSec) },
        request,
        env
      );
    }

    // Resolve user safely via canonical/exact emailIndex or /users query
    let resolvedUid = "";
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
      }
    }

    if (resolvedUid) {
      const userDoc = await firestoreGetDoc(`users/${encodeURIComponent(resolvedUid)}`, env).catch(() => null);
      const status = String(userDoc?.status || "active").toLowerCase();
      if (userDoc && status !== "deleted" && status !== "banned") {
        const accountUid = String(userDoc.accountUid || userDoc.uid || resolvedUid).trim();
        const targetEmail = String(userDoc.email || gmailCheck.cleanEmail).trim().toLowerCase();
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
          user: {
            fullName: userDoc.displayName || "LinkCloud Member",
            accountUid,
            email: targetEmail,
            phone: userDoc.phone || "",
            createdAt: userDoc.createdAt,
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
            },
            createdAt: nowIso,
            timestamp: nowIso,
          },
          env,
          false
        ).catch(() => {});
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
