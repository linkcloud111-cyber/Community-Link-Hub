import appletConfig from "../../../firebase-applet-config.json";
import { detectLoginIdentifier } from "../../../src/lib/auth-policy";
import {
  checkLoginLockout,
  clearLoginLockout,
  recordLoginFailure,
} from "../../../src/lib/auth-throttle";
import { dispatchManagedTemplateEmail } from "../../../src/lib/managed-email-dispatch";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";
import { createCfMailStore } from "../_mail-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import {
  adminCreateCustomToken,
  getGoogleAccessToken,
  getServiceAccount,
} from "../email-change/_firebase-admin";
import { firestoreGetDoc, firestoreRunQueryField, firestoreSetDoc } from "../email-change/_firestore";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS");
}

const ipRateLimitMap = new Map<string, { count: number; resetAt: number }>();
const IP_WINDOW_MS = 60 * 1000;
const IP_MAX_ATTEMPTS = 30;

function isIpRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = ipRateLimitMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    ipRateLimitMap.set(ip, { count: 1, resetAt: now + IP_WINDOW_MS });
    if (ipRateLimitMap.size > 2000) {
      for (const [k, v] of ipRateLimitMap.entries()) {
        if (v.resetAt <= now) ipRateLimitMap.delete(k);
      }
    }
    return false;
  }
  entry.count++;
  return entry.count > IP_MAX_ATTEMPTS;
}

const GENERIC_AUTH_FAILURE_MSG = "Invalid credentials. Please check your User ID, Gmail, or mobile number and password.";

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

  const clientIp =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "edge-unknown";

  if (isIpRateLimited(clientIp)) {
    return errorResponse("Too many login attempts. Please wait a minute and try again.", 429, undefined, {}, request, env);
  }

  const rawIdentifier =
    typeof body.identifier === "string" && body.identifier.trim()
      ? body.identifier
      : typeof body.mobile === "string" && body.mobile.trim()
      ? body.mobile
      : typeof body.phone === "string"
      ? body.phone
      : "";
  const password = typeof body.password === "string" ? body.password : "";
  const portal = body.portal === "webmaster" ? "webmaster" : "user";

  const detected = detectLoginIdentifier(rawIdentifier);
  if (detected.kind === "invalid") {
    return errorResponse(detected.error || "Please enter a valid User ID, Gmail, or +91 mobile number.", 400, undefined, {}, request, env);
  }
  if (!password) {
    return errorResponse("Please enter your password.", 400, undefined, {}, request, env);
  }

  const serviceAccount = getServiceAccount(env);
  if (!serviceAccount) {
    return errorResponse(
      "Authentication service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
      503,
      undefined,
      {},
      request,
      env
    );
  }

  const webApiKey = env.FIREBASE_WEB_API_KEY || env.VITE_FIREBASE_API_KEY || appletConfig.apiKey;
  if (!webApiKey) {
    return errorResponse(
      "Authentication service unavailable (missing FIREBASE_WEB_API_KEY / VITE_FIREBASE_API_KEY).",
      503,
      undefined,
      {},
      request,
      env
    );
  }

  const store = createCfMailStore(env);

  try {
    // 1. Resolve UID by identifier kind (email, mobile, or username/accountUid)
    let resolvedUid = "";
    let prefetchedUserDoc: Record<string, any> | null = null;

    if (detected.kind === "mobile" && detected.mobileVariations) {
      for (const variation of detected.mobileVariations) {
        const idxDoc = await firestoreGetDoc(`mobileIndex/${encodeURIComponent(variation)}`, env).catch(() => null);
        if (idxDoc && idxDoc.uid && idxDoc.status !== "deleted") {
          resolvedUid = String(idxDoc.uid).trim();
          break;
        }
      }
      if (!resolvedUid) {
        const matchedUsers = await firestoreRunQueryField("users", "phone", "IN", detected.mobileVariations, env, 3).catch(() => []);
        const activeMatch = matchedUsers.find((u) => u && u.status !== "deleted");
        if (activeMatch) {
          resolvedUid = String(activeMatch.uid || activeMatch.id).trim();
          prefetchedUserDoc = activeMatch;
        }
      }
    } else if (detected.kind === "email") {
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
        const matchedUsers = await firestoreRunQueryField("users", "email", "EQUAL", detected.normalized, env, 3).catch(() => []);
        const activeMatch = matchedUsers.find((u) => u && u.status !== "deleted");
        if (activeMatch) {
          resolvedUid = String(activeMatch.uid || activeMatch.id).trim();
          prefetchedUserDoc = activeMatch;
        }
      }
    } else if (detected.kind === "username") {
      const candidates = Array.from(
        new Set([detected.normalized, detected.normalized.toLowerCase(), detected.normalized.toUpperCase()])
      );
      for (const candidate of candidates) {
        const regDoc = await firestoreGetDoc(`accountUidRegistry/${encodeURIComponent(candidate)}`, env).catch(() => null);
        if (regDoc && regDoc.status !== "deleted") {
          resolvedUid = String(regDoc.firebaseUid || regDoc.uid || candidate).trim();
          break;
        }
      }
      if (!resolvedUid) {
        const matchedUsers = await firestoreRunQueryField("users", "accountUid", "IN", candidates.slice(0, 10), env, 3).catch(() => []);
        const activeMatch = matchedUsers.find((u) => u && u.status !== "deleted");
        if (activeMatch) {
          resolvedUid = String(activeMatch.uid || activeMatch.id).trim();
          prefetchedUserDoc = activeMatch;
        }
      }
      if (!resolvedUid) {
        const directUser = await firestoreGetDoc(`users/${encodeURIComponent(detected.normalized)}`, env).catch(() => null);
        if (directUser && directUser.status !== "deleted") {
          resolvedUid = String(directUser.uid || detected.normalized).trim();
          prefetchedUserDoc = directUser;
        }
      }
    }

    if (!resolvedUid) {
      return errorResponse(GENERIC_AUTH_FAILURE_MSG, 401, undefined, {}, request, env);
    }

    // 2. Enforce durable 15-minute lockout if >= 5 wrong passwords in last 15m
    const lockCheck = await checkLoginLockout(store, resolvedUid);
    if (lockCheck.locked) {
      return errorResponse(
        `Too many incorrect password attempts. Your account sign-in is locked for ${Math.ceil(lockCheck.retryAfterSec / 60)} minute(s). Please reset your password or try again later.`,
        423,
        { code: "ACCOUNT_LOCKED", retryAfter: lockCheck.retryAfterSec },
        { "Retry-After": String(lockCheck.retryAfterSec) },
        request,
        env
      );
    }

    // 3. Fetch authoritative user profile & Firebase Auth record
    let userDoc = prefetchedUserDoc || (await firestoreGetDoc(`users/${encodeURIComponent(resolvedUid)}`, env).catch(() => null));
    let authEmail = typeof userDoc?.email === "string" ? userDoc.email.trim().toLowerCase() : "";

    const accessToken = await getGoogleAccessToken(serviceAccount);
    const lookupRes = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ localId: [resolvedUid] }),
    });

    let authRecord: any = null;
    if (lookupRes.ok) {
      const lookupData: any = await lookupRes.json();
      authRecord = lookupData?.users?.[0] || null;
      if (authRecord?.email) {
        authEmail = String(authRecord.email).trim().toLowerCase();
      }
    }

    // 4. Inline auto-unsuspend if suspension duration already expired
    const currentStatus = String(userDoc?.status || "active").toLowerCase();
    if (currentStatus === "suspended" && userDoc?.suspendedUntil) {
      const expMs = Date.parse(String(userDoc.suspendedUntil));
      if (Number.isFinite(expMs) && expMs <= Date.now()) {
        const nowIso = new Date().toISOString();
        await fetch("https://identitytoolkit.googleapis.com/v1/accounts:update", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            localId: resolvedUid,
            disableUser: false,
          }),
        }).catch(() => {});

        await firestoreSetDoc(
          `users/${encodeURIComponent(resolvedUid)}`,
          {
            status: "active",
            active: true,
            suspended: false,
            banned: false,
            moderationReason: null,
            suspensionReason: null,
            suspendedUntil: null,
            activatedAt: nowIso,
            activatedBy: "system_expiry",
            updatedAt: nowIso,
          },
          env,
          true
        ).catch(() => {});

        await clearLoginLockout(store, resolvedUid);
        if (authRecord) authRecord.disabled = false;
        userDoc = {
          ...(userDoc || {}),
          status: "active",
          active: true,
          suspended: false,
          banned: false,
          suspendedUntil: null,
          moderationReason: null,
        };

        if (authEmail) {
          const origin = env.APP_URL || env.VITE_APP_URL || new URL(request.url).origin;
          await dispatchManagedTemplateEmail({
            store,
            env,
            key: "react",
            event: "reactivation",
            to: authEmail,
            uid: resolvedUid,
            actorUid: "system_expiry",
            userData: userDoc,
            user: {
              fullName: userDoc?.displayName || "LinkCloud Member",
              accountUid: userDoc?.accountUid || resolvedUid,
              email: authEmail,
              phone: userDoc?.phone || "",
              createdAt: userDoc?.createdAt,
            },
            appUrl: origin,
            idempotencyKey: `react:${resolvedUid}:${Math.floor(Date.now() / 60000)}`,
          }).catch(() => {});
        }
      }
    }

    if (!authEmail) {
      return errorResponse(GENERIC_AUTH_FAILURE_MSG, 401, undefined, {}, request, env);
    }

    // 5. Verify password directly against Firebase Identity Toolkit
    const signInRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(webApiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: authEmail,
          password,
          returnSecureToken: false,
        }),
      }
    );

    const effectiveStatus = String(userDoc?.status || "active").toLowerCase();

    if (!signInRes.ok) {
      const errData: any = await signInRes.json().catch(() => ({}));
      const errMsg = String(errData?.error?.message || "");

      if (errMsg.includes("USER_DISABLED")) {
        if (effectiveStatus === "banned" || userDoc?.banned === true) {
          return errorResponse(
            userDoc?.banReason || userDoc?.moderationReason || "Your account has been permanently banned. Please contact support.",
            403,
            {
              code: "ACCOUNT_BANNED",
              reason: userDoc?.banReason || userDoc?.moderationReason || "Policy violation",
              decisionId: userDoc?.decisionId || null,
              appealReference: userDoc?.appealReference || null,
            },
            {},
            request,
            env
          );
        }
        if (effectiveStatus === "suspended" || userDoc?.suspended === true) {
          return errorResponse(
            userDoc?.suspensionReason || userDoc?.moderationReason || "Your account is currently suspended. Please check your email for details.",
            403,
            {
              code: "ACCOUNT_SUSPENDED",
              reason: userDoc?.suspensionReason || userDoc?.moderationReason || "Temporary moderation hold",
              suspendedUntil: userDoc?.suspendedUntil || null,
            },
            {},
            request,
            env
          );
        }
        return errorResponse(GENERIC_AUTH_FAILURE_MSG, 401, undefined, {}, request, env);
      }

      if (errMsg.includes("TOO_MANY_ATTEMPTS_TRY_LATER")) {
        return errorResponse("Too many login attempts. Please try again later.", 429, undefined, {}, request, env);
      }

      const failRes = await recordLoginFailure(store, resolvedUid);
      if (failRes.locked) {
        return errorResponse(
          `Too many incorrect password attempts. Sign-in locked for ${Math.ceil(failRes.retryAfterSec / 60)} minutes. Reset your password or try again later.`,
          423,
          { code: "ACCOUNT_LOCKED", retryAfter: failRes.retryAfterSec },
          { "Retry-After": String(failRes.retryAfterSec) },
          request,
          env
        );
      }
      return errorResponse(GENERIC_AUTH_FAILURE_MSG, 401, undefined, {}, request, env);
    }

    // 6. Enforce account status after credentials verified
    if (effectiveStatus === "deleted") {
      return errorResponse(GENERIC_AUTH_FAILURE_MSG, 401, undefined, {}, request, env);
    }
    if (effectiveStatus === "banned" || userDoc?.banned === true) {
      return errorResponse(
        userDoc?.banReason || userDoc?.moderationReason || "Your account has been permanently banned. Please contact support.",
        403,
        {
          code: "ACCOUNT_BANNED",
          reason: userDoc?.banReason || userDoc?.moderationReason || "Policy violation",
          decisionId: userDoc?.decisionId || null,
          appealReference: userDoc?.appealReference || null,
        },
        {},
        request,
        env
      );
    }
    if (effectiveStatus === "suspended" || userDoc?.suspended === true || authRecord?.disabled === true) {
      return errorResponse(
        userDoc?.suspensionReason || userDoc?.moderationReason || "Your account is temporarily suspended.",
        403,
        {
          code: "ACCOUNT_SUSPENDED",
          reason: userDoc?.suspensionReason || userDoc?.moderationReason || "Temporary moderation hold",
          suspendedUntil: userDoc?.suspendedUntil || null,
        },
        {},
        request,
        env
      );
    }

    // 7. Require email verification for email/password signups when unverified
    const isAuthEmailVerified = authRecord?.emailVerified === true;
    const isFirestoreVerified = userDoc?.emailVerified === true || userDoc?.phoneVerified === true;
    if (!isAuthEmailVerified && !isFirestoreVerified && effectiveStatus === "pending_verification") {
      return errorResponse(
        "Your email address is not verified yet. Check your Gmail inbox for the verification link.",
        403,
        { code: "EMAIL_UNVERIFIED" },
        {},
        request,
        env
      );
    }

    // 8. Enforce Webmaster vs Regular User portal isolation
    const webmasterDoc = await firestoreGetDoc(`webmaster/${encodeURIComponent(resolvedUid)}`, env).catch(() => null);
    const isWebmaster = Boolean(
      isConfiguredServerWebmasterUid(resolvedUid, env) ||
        userDoc?.role === "webmaster" ||
        (webmasterDoc && webmasterDoc.active !== false)
    );

    if (portal === "webmaster" && !isWebmaster) {
      return errorResponse("This account is not authorized to access the Webmaster Portal.", 403, undefined, {}, request, env);
    }
    if (portal === "user" && isWebmaster) {
      return errorResponse("This is a Webmaster account. Please sign in from the Webmaster Login page.", 403, undefined, {}, request, env);
    }

    if (portal === "user" && !isWebmaster) {
      const siteSettings = await firestoreGetDoc("settings/site", env).catch(() => null);
      if (siteSettings && siteSettings.emailLoginEnabled === false) {
        return errorResponse(
          "Password sign-in is currently disabled by the webmaster.",
          403,
          { code: "AUTH_METHOD_DISABLED" },
          {},
          request,
          env
        );
      }
    }

    // 9. Clear lockout on successful authentication & issue Custom Token
    await clearLoginLockout(store, resolvedUid);

    const customToken = await adminCreateCustomToken(env, resolvedUid, {
      accountUid: userDoc?.accountUid || resolvedUid,
      role: isWebmaster ? "webmaster" : "user",
    });

    return jsonResponse(
      {
        success: true,
        customToken,
        uid: resolvedUid,
        accountUid: userDoc?.accountUid || resolvedUid,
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
      msg.includes("DEADLINE_EXCEEDED") ||
      msg.includes("429") ||
      msg.includes("503");
    console.error("[Cloudflare Auth] Identifier password login failure:", msg || "unexpected");
    return errorResponse(
      isTransient
        ? "Authentication service is temporarily busy. Please try again in a moment."
        : "Unable to process login request. Please try again.",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
