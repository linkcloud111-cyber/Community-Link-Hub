import appletConfig from "../../../firebase-applet-config.json";
import {
  IP_BURST_MAX_ATTEMPTS,
  IP_BURST_WINDOW_MS,
  MS_PER_MINUTE,
  detectLoginIdentifier,
  formatBlockedAccountMessage,
} from "../../../src/lib/auth-policy";
import {
  checkLoginLockout,
  clearLoginLockout,
  recordLoginFailure,
} from "../../../src/lib/auth-throttle";
import { dispatchManagedTemplateEmail } from "../../../src/lib/managed-email-dispatch";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";
import { ensureUserUsername } from "../../../src/server/username-core";
import { createCfMailStore } from "../_mail-store";
import { createCfUsernameStore } from "../_username-store";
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

function isIpRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = ipRateLimitMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    ipRateLimitMap.set(ip, { count: 1, resetAt: now + IP_BURST_WINDOW_MS });
    if (ipRateLimitMap.size > 2000) {
      for (const [k, v] of ipRateLimitMap.entries()) {
        if (v.resetAt <= now) ipRateLimitMap.delete(k);
      }
    }
    return false;
  }
  entry.count++;
  return entry.count > IP_BURST_MAX_ATTEMPTS;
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
      const lowerHandle = detected.normalized.toLowerCase();
      const unameReg = await firestoreGetDoc(`usernameRegistry/${encodeURIComponent(lowerHandle)}`, env).catch(() => null);
      if (unameReg && unameReg.status === "active" && unameReg.uid) {
        resolvedUid = String(unameReg.uid).trim();
      }
      if (!resolvedUid) {
        const matchedByUsername = await firestoreRunQueryField("users", "username", "EQUAL", lowerHandle, env, 3).catch(() => []);
        const activeUnameMatch = matchedByUsername.find((u) => u && u.status !== "deleted");
        if (activeUnameMatch) {
          resolvedUid = String(activeUnameMatch.uid || activeUnameMatch.id).trim();
          prefetchedUserDoc = activeUnameMatch;
        }
      }
      const candidates = Array.from(
        new Set([detected.normalized, lowerHandle, detected.normalized.toUpperCase()])
      );
      if (!resolvedUid) {
        for (const candidate of candidates) {
          const regDoc = await firestoreGetDoc(`accountUidRegistry/${encodeURIComponent(candidate)}`, env).catch(() => null);
          if (regDoc && regDoc.status !== "deleted") {
            resolvedUid = String(regDoc.firebaseUid || regDoc.uid || candidate).trim();
            break;
          }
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

    // 2. Enforce durable 15-minute IP-bucketed lockout if >= 5 wrong passwords in last 15m
    const lockOpts = { ip: clientIp, identifier: detected.normalized };
    const lockCheck = await checkLoginLockout(store, resolvedUid, Date.now(), lockOpts);
    if (lockCheck.locked) {
      const blocked = formatBlockedAccountMessage("locked", { retryAfterSec: lockCheck.retryAfterSec });
      return errorResponse(
        blocked.message,
        423,
        { code: "ACCOUNT_LOCKED", title: blocked.title, retryAfter: lockCheck.retryAfterSec },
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
        const autoNow = Date.now();
        const nowIso = new Date(autoNow).toISOString();
        const autoDecisionId = `AUTO-${autoNow.toString(36).toUpperCase()}`;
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
            violatedPolicy: null,
            suspensionDuration: null,
            decisionId: autoDecisionId,
            activatedAt: nowIso,
            activatedBy: "system_expiry",
            updatedAt: nowIso,
          },
          env,
          true
        ).catch(() => {});

        await clearLoginLockout(store, resolvedUid, lockOpts);
        if (authRecord) authRecord.disabled = false;
        userDoc = {
          ...(userDoc || {}),
          status: "active",
          active: true,
          suspended: false,
          banned: false,
          suspendedUntil: null,
          moderationReason: null,
          violatedPolicy: null,
          suspensionDuration: null,
          decisionId: autoDecisionId,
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
              username: userDoc?.username || "",
              email: authEmail,
              phone: userDoc?.phone || "",
              createdAt: userDoc?.createdAt,
            },
            extra: { decisionId: autoDecisionId },
            appUrl: origin,
            idempotencyKey: `react:${resolvedUid}:${Math.floor(autoNow / MS_PER_MINUTE)}`,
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
          const blocked = formatBlockedAccountMessage("banned", {
            decisionId: userDoc?.decisionId || null,
            appealReference: userDoc?.appealReference || null,
          });
          return errorResponse(
            blocked.message,
            403,
            {
              code: "ACCOUNT_BANNED",
              title: blocked.title,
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
          const reason = userDoc?.suspensionReason || userDoc?.moderationReason || "Temporary moderation hold";
          const blocked = formatBlockedAccountMessage("suspended", {
            suspendedUntil: userDoc?.suspendedUntil || null,
            suspensionDuration: userDoc?.suspensionDuration || null,
            reason,
          });
          return errorResponse(
            blocked.message,
            403,
            {
              code: "ACCOUNT_SUSPENDED",
              title: blocked.title,
              reason,
              suspendedUntil: userDoc?.suspendedUntil || null,
              suspensionDuration: userDoc?.suspensionDuration || null,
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

      const failRes = await recordLoginFailure(store, resolvedUid, Date.now(), lockOpts);
      if (failRes.locked) {
        const blocked = formatBlockedAccountMessage("locked", { retryAfterSec: failRes.retryAfterSec });
        return errorResponse(
          blocked.message,
          423,
          { code: "ACCOUNT_LOCKED", title: blocked.title, retryAfter: failRes.retryAfterSec },
          { "Retry-After": String(failRes.retryAfterSec) },
          request,
          env
        );
      }
      return errorResponse(GENERIC_AUTH_FAILURE_MSG, 401, undefined, {}, request, env);
    }

    // 6. Enforce account status after credentials verified
    if (effectiveStatus === "deleted") {
      const blocked = formatBlockedAccountMessage("deleted");
      return errorResponse(blocked.message, 403, { code: "ACCOUNT_DELETED", title: blocked.title }, {}, request, env);
    }
    if (effectiveStatus === "banned" || userDoc?.banned === true) {
      const blocked = formatBlockedAccountMessage("banned", {
        decisionId: userDoc?.decisionId || null,
        appealReference: userDoc?.appealReference || null,
      });
      return errorResponse(
        blocked.message,
        403,
        {
          code: "ACCOUNT_BANNED",
          title: blocked.title,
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
      const reason = userDoc?.suspensionReason || userDoc?.moderationReason || "Temporary moderation hold";
      const blocked = formatBlockedAccountMessage("suspended", {
        suspendedUntil: userDoc?.suspendedUntil || null,
        suspensionDuration: userDoc?.suspensionDuration || null,
        reason,
      });
      return errorResponse(
        blocked.message,
        403,
        {
          code: "ACCOUNT_SUSPENDED",
          title: blocked.title,
          reason,
          suspendedUntil: userDoc?.suspendedUntil || null,
          suspensionDuration: userDoc?.suspensionDuration || null,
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
    await clearLoginLockout(store, resolvedUid, lockOpts);

    let resolvedUsername = typeof userDoc?.username === "string" ? userDoc.username.trim().toLowerCase() : "";
    if (!resolvedUsername && userDoc) {
      const ensured = await ensureUserUsername(createCfUsernameStore(env), resolvedUid, userDoc).catch(() => null);
      if (ensured?.username) {
        resolvedUsername = ensured.username;
      }
    }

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
        username: resolvedUsername || undefined,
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
