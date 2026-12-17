import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import { firestoreRunQueryField } from "../email-change/_firestore";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "GET, OPTIONS");
}

function toTimestampMs(val: any): number {
  if (!val) return 0;
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export async function onRequestGet(context: {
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
    const rows = await firestoreRunQueryField("auth_event_logs", "uid", "EQUAL", decoded.uid, env, 100);
    const sanitized = rows
      .filter((r) => r && r.uid === decoded.uid)
      .map((r) => {
        const tsMs = toTimestampMs(r.timestamp) || toTimestampMs(r.createdAt) || toTimestampMs(r.timestampIso);
        return {
          id: String(r.id || ""),
          event: String(r.event || "ACCOUNT_ACTIVITY"),
          method: typeof r.method === "string" ? r.method : "",
          outcome: typeof r.outcome === "string" ? r.outcome : "success",
          deviceName: typeof r.deviceName === "string" ? r.deviceName : "",
          browserName: typeof r.browserName === "string" ? r.browserName : "",
          userAgent: typeof r.userAgent === "string" ? r.userAgent.slice(0, 120) : "",
          timestamp: tsMs > 0 ? new Date(tsMs).toISOString() : "",
          tsMs,
        };
      })
      .sort((a, b) => b.tsMs - a.tsMs)
      .slice(0, 50)
      .map(({ tsMs: _ts, ...rest }) => rest);

    return jsonResponse({ success: true, items: sanitized }, 200, {}, request, env);
  } catch (err: any) {
    const msg = String(err?.message || "");
    const isTransient =
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("429") ||
      msg.includes("503");
    console.error("[Cloudflare Auth] activity feed error:", msg || "unexpected");
    return errorResponse(
      isTransient
        ? "Activity history is temporarily unavailable. Please try again shortly."
        : "Unable to load account activity right now.",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
