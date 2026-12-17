import { ensureUserUsername } from "../../../src/server/username-core";
import { createCfUsernameStore } from "../_username-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { verifyFirebaseIdToken } from "../email-change/_firebase-admin";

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

  const authHeader = request.headers.get("Authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken || idToken.split(".").length !== 3) {
    return errorResponse("Authentication required.", 401, undefined, {}, request, env);
  }

  let decoded: { uid: string };
  try {
    decoded = await verifyFirebaseIdToken(idToken, env);
  } catch {
    return errorResponse("Invalid or expired authentication token.", 401, undefined, {}, request, env);
  }

  try {
    const adapter = createCfUsernameStore(env);
    const result = await ensureUserUsername(adapter, decoded.uid);
    if (!result) {
      return errorResponse("User profile not found.", 404, undefined, {}, request, env);
    }
    return jsonResponse(
      {
        success: true,
        uid: decoded.uid,
        username: result.username,
        created: result.created,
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
    console.error("[Cloudflare Auth] ensure-username error:", msg || "unexpected");
    return errorResponse(
      isTransient
        ? "Service temporarily busy. Please try again in a moment."
        : "Unable to assign a username right now.",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
