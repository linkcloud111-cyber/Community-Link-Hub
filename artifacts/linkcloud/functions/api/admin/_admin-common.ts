import { type Env, errorResponse } from "../email-change/_common";
import { verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import { firestoreGetDoc } from "../email-change/_firestore";

export interface WebmasterAuthResult {
  valid: boolean;
  uid?: string;
  email?: string;
  response?: Response;
}

export function isFirestoreQuotaError(err: any): boolean {
  const code = Number(err?.code);
  const msg = String(err?.message || err || "");
  return (
    code === 8 ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("Quota exceeded") ||
    msg.includes("429")
  );
}

export function isFirestoreTransientError(err: any): boolean {
  const code = Number(err?.code);
  const msg = String(err?.message || err || "");
  return (
    isFirestoreQuotaError(err) ||
    code === 14 ||
    code === 4 ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("DEADLINE_EXHAUSTED") ||
    msg.includes("DEADLINE_EXCEEDED")
  );
}

export function handleAdminFirestoreError(
  err: any,
  fallbackMessage: string,
  request?: Request,
  env?: Env
): Response {
  if (isFirestoreQuotaError(err)) {
    return errorResponse(
      "Firestore daily quota exceeded. Daily quota resets tomorrow; please try again later or check your Firebase Spark/Blaze plan.",
      503,
      undefined,
      {},
      request,
      env
    );
  }
  if (isFirestoreTransientError(err)) {
    return errorResponse(
      "Database service is temporarily unavailable. Please try again shortly.",
      503,
      undefined,
      {},
      request,
      env
    );
  }
  return errorResponse(err?.message || fallbackMessage, 500, undefined, {}, request, env);
}

export async function requireWebmasterAuth(
  request: Request,
  env: Env
): Promise<WebmasterAuthResult> {
  const authHeader = request.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return {
      valid: false,
      response: errorResponse(
        "Authentication required: Missing Bearer token.",
        401,
        undefined,
        {},
        request,
        env
      ),
    };
  }

  const idToken = authHeader.replace("Bearer ", "").trim();
  if (!idToken || idToken.split(".").length !== 3) {
    return {
      valid: false,
      response: errorResponse(
        "Authentication required: Empty or malformed Bearer token.",
        401,
        undefined,
        {},
        request,
        env
      ),
    };
  }

  let uid: string;
  let email = "";
  try {
    const verified = await verifyFirebaseIdToken(idToken, env);
    uid = verified.uid;
    email = verified.email || "";
  } catch (err: any) {
    const msg = String(err?.message || err || "");
    console.warn("[Admin Auth] Token verification failed:", msg);
    if (msg.includes("Service account") || msg.includes("FIREBASE_SERVICE_ACCOUNT_KEY")) {
      return {
        valid: false,
        response: errorResponse(
          "Server auth configuration unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
          503,
          undefined,
          {},
          request,
          env
        ),
      };
    }
    if (isFirestoreQuotaError(err) || isFirestoreTransientError(err)) {
      return {
        valid: false,
        response: handleAdminFirestoreError(
          err,
          "Authentication service temporarily unavailable.",
          request,
          env
        ),
      };
    }
    return {
      valid: false,
      response: errorResponse(
        "Invalid or expired authentication token.",
        401,
        undefined,
        {},
        request,
        env
      ),
    };
  }

  try {
    // 1. Check /webmaster/{uid}
    const webmasterDoc = await firestoreGetDoc(`webmaster/${uid}`, env);
    if (webmasterDoc) {
      const isActive = webmasterDoc.active !== false && (webmasterDoc.role === "webmaster" || !webmasterDoc.role);
      if (isActive) {
        return { valid: true, uid, email };
      }
    }

    // 2. Check /users/{uid}
    const userDoc = await firestoreGetDoc(`users/${uid}`, env);
    if (userDoc && userDoc.role === "webmaster" && userDoc.status === "active") {
      return { valid: true, uid, email };
    }

    return {
      valid: false,
      response: errorResponse(
        "Forbidden: Webmaster authority required.",
        403,
        undefined,
        {},
        request,
        env
      ),
    };
  } catch (err: any) {
    console.warn("[Admin Auth] Webmaster role lookup failed:", err?.message || err);
    return {
      valid: false,
      response: handleAdminFirestoreError(
        err,
        "Database service temporarily unavailable while verifying Webmaster permissions.",
        request,
        env
      ),
    };
  }
}

/**
 * Resolves the caller's verified Help Center role from an optional Bearer token.
 * Always fails closed to "public" if token is missing, malformed, or unverifiable.
 */
export async function resolveOptionalHelpViewerRole(
  request: Request,
  env: Env
): Promise<"public" | "member" | "webmaster"> {
  const authHeader = request.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return "public";
  const idToken = authHeader.replace("Bearer ", "").trim();
  if (!idToken || idToken.split(".").length !== 3) return "public";

  let uid: string;
  try {
    const verified = await verifyFirebaseIdToken(idToken, env);
    uid = verified.uid;
  } catch {
    return "public";
  }

  try {
    const webmasterDoc = await firestoreGetDoc(`webmaster/${uid}`, env);
    if (webmasterDoc) {
      const isActive =
        webmasterDoc.active !== false &&
        (webmasterDoc.role === "webmaster" || !webmasterDoc.role);
      if (isActive) return "webmaster";
    }
    const userDoc = await firestoreGetDoc(`users/${uid}`, env);
    if (userDoc && userDoc.role === "webmaster" && userDoc.status === "active") {
      return "webmaster";
    }
    return "member";
  } catch {
    return "member";
  }
}
