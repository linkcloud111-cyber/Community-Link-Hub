import appletConfig from "../../../firebase-applet-config.json";
import {
  DEFAULT_APP_URL,
  RESEND_COOLDOWN_MS,
  detectLoginIdentifier,
} from "../../../src/lib/auth-policy";
import { checkAndConsumeDualHourlyRate } from "../../../src/lib/auth-throttle";
import { createCfMailStore } from "../_mail-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { getGoogleAccessToken, getServiceAccount } from "../email-change/_firebase-admin";
import { firestoreGetDoc, firestoreRunQueryField } from "../email-change/_firestore";

const GENERIC_RESET_MESSAGE =
  "If an active LinkCloud account matches those details, a password reset email has been sent.";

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

  const rawIdentifier =
    typeof body.identifier === "string"
      ? body.identifier
      : typeof body.email === "string"
      ? body.email
      : "";

  const detected = detectLoginIdentifier(rawIdentifier);
  if (detected.kind === "invalid") {
    return errorResponse(
      detected.error || "Enter a valid username, Gmail address, or +91 mobile number.",
      400,
      undefined,
      {},
      request,
      env
    );
  }

  const sa = getServiceAccount(env);
  const webApiKey = env.FIREBASE_WEB_API_KEY || env.VITE_FIREBASE_API_KEY || appletConfig.apiKey;
  if (!sa || !webApiKey) {
    return errorResponse(
      "Password reset service is temporarily unavailable.",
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

  const identifierKey =
    detected.kind === "email"
      ? detected.canonicalEmail || detected.normalized
      : detected.normalized.toLowerCase();

  try {
    const store = createCfMailStore(env);
    const rate = await checkAndConsumeDualHourlyRate(store, "rst", identifierKey, clientIp, {
      cooldownMs: RESEND_COOLDOWN_MS,
    });
    if (!rate.allowed) {
      return errorResponse(
        rate.error || `Please wait ${rate.remainingSec} seconds before requesting another reset link.`,
        429,
        { retryAfter: rate.remainingSec, reason: rate.reason },
        { "Retry-After": String(rate.remainingSec) },
        request,
        env
      );
    }

    // Resolve account server-side without revealing existence or email address
    let resolvedUid = "";
    let userDoc: Record<string, any> | null = null;

    if (detected.kind === "email") {
      const exactIdx = await firestoreGetDoc(`emailIndex/${encodeURIComponent(detected.normalized)}`, env).catch(() => null);
      if (exactIdx?.uid && exactIdx.status !== "deleted") {
        resolvedUid = String(exactIdx.uid).trim();
      }
      if (!resolvedUid && detected.canonicalEmail && detected.canonicalEmail !== detected.normalized) {
        const canonIdx = await firestoreGetDoc(`emailIndex/${encodeURIComponent(detected.canonicalEmail)}`, env).catch(() => null);
        if (canonIdx?.uid && canonIdx.status !== "deleted") {
          resolvedUid = String(canonIdx.uid).trim();
        }
      }
      if (!resolvedUid) {
        const matched = await firestoreRunQueryField("users", "email", "EQUAL", detected.normalized, env, 3).catch(() => []);
        const active = matched.find((u) => u && u.status !== "deleted");
        if (active) {
          resolvedUid = String(active.uid || active.id).trim();
          userDoc = active;
        }
      }
    } else if (detected.kind === "mobile" && detected.mobileVariations) {
      for (const variation of detected.mobileVariations) {
        const idx = await firestoreGetDoc(`mobileIndex/${encodeURIComponent(variation)}`, env).catch(() => null);
        if (idx?.uid && idx.status !== "deleted") {
          resolvedUid = String(idx.uid).trim();
          break;
        }
      }
      if (!resolvedUid) {
        const matched = await firestoreRunQueryField("users", "phone", "IN", detected.mobileVariations, env, 3).catch(() => []);
        const active = matched.find((u) => u && u.status !== "deleted");
        if (active) {
          resolvedUid = String(active.uid || active.id).trim();
          userDoc = active;
        }
      }
    } else if (detected.kind === "username") {
      const lower = detected.normalized.toLowerCase();
      const unameReg = await firestoreGetDoc(`usernameRegistry/${encodeURIComponent(lower)}`, env).catch(() => null);
      if (unameReg && unameReg.status === "active" && unameReg.uid) {
        resolvedUid = String(unameReg.uid).trim();
      }
      if (!resolvedUid) {
        const matchedUname = await firestoreRunQueryField("users", "username", "EQUAL", lower, env, 3).catch(() => []);
        const active = matchedUname.find((u) => u && u.status !== "deleted");
        if (active) {
          resolvedUid = String(active.uid || active.id).trim();
          userDoc = active;
        }
      }
      if (!resolvedUid) {
        const candidates = Array.from(new Set([detected.normalized, lower, detected.normalized.toUpperCase()]));
        for (const c of candidates) {
          const accReg = await firestoreGetDoc(`accountUidRegistry/${encodeURIComponent(c)}`, env).catch(() => null);
          if (accReg && accReg.status !== "deleted") {
            resolvedUid = String(accReg.firebaseUid || accReg.uid || c).trim();
            break;
          }
        }
      }
    }

    if (resolvedUid) {
      if (!userDoc) {
        userDoc = await firestoreGetDoc(`users/${encodeURIComponent(resolvedUid)}`, env).catch(() => null);
      }
      const status = String(userDoc?.status || "active").toLowerCase();
      const eligible = Boolean(
        userDoc &&
          status !== "deleted" &&
          status !== "banned" &&
          userDoc.banned !== true
      );

      if (eligible) {
        let targetEmail = typeof userDoc?.email === "string" ? userDoc.email.trim().toLowerCase() : "";
        if (!targetEmail) {
          try {
            const accessToken = await getGoogleAccessToken(sa);
            const lookupRes = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ localId: [resolvedUid] }),
            });
            if (lookupRes.ok) {
              const lookupData: any = await lookupRes.json();
              const authEmail = lookupData?.users?.[0]?.email;
              if (typeof authEmail === "string" && authEmail.includes("@")) {
                targetEmail = authEmail.trim().toLowerCase();
              }
            }
          } catch {
            // Keep silent for anti-enumeration
          }
        }

        if (targetEmail && targetEmail.includes("@")) {
          const baseOrigin = (env.APP_URL || env.VITE_APP_URL || DEFAULT_APP_URL).replace(/\/+$/, "");
          const continueUrl = `${baseOrigin}/acctmgmt?mode=resetPassword`;
          await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(webApiKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                requestType: "PASSWORD_RESET",
                email: targetEmail,
                continueUrl,
                canHandleCodeInApp: false,
              }),
            }
          ).catch(() => {});
        }
      }
    }

    return jsonResponse(
      {
        success: true,
        nextAllowedAt: rate.nextAllowedAt || Date.now() + RESEND_COOLDOWN_MS,
        message: GENERIC_RESET_MESSAGE,
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    const msg = String(err?.message || "");
    const isTransient =
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("429") ||
      msg.includes("503");
    console.error("[Cloudflare Auth] request-password-reset error:", msg || "unexpected");
    return errorResponse(
      isTransient
        ? "Password reset service is temporarily busy. Please try again in a moment."
        : "Unable to process password reset request right now.",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
