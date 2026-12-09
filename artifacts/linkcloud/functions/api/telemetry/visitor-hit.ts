import { corsPreflightResponse, jsonResponse, errorResponse, getServiceAccount, type Env } from "../email-change/_common";
import { firestoreUpsertWithIncrement } from "../email-change/_firestore";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS", "Content-Type");
}

// Isolate-local sliding-window rate limiting map for Cloudflare Pages worker instances.
// Note: In Cloudflare edge runtime, this map is local to the executing worker isolate.
// Global distributed rate limiting across all global PoPs would require Cloudflare KV or Durable Objects.
const visitorRateMap = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(ip: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = visitorRateMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    visitorRateMap.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) {
    return false;
  }
  entry.count++;
  return true;
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  // Trusted client-IP mechanism: Cloudflare edge proxy strips any client-provided cf-connecting-ip
  // and authoritatively attaches the actual socket IP. Do not trust x-forwarded-for, which is easily spoofed.
  const clientIp = request.headers.get("cf-connecting-ip") || "edge-unknown";

  if (!checkRateLimit(clientIp, 20, 60000)) {
    return errorResponse("Too many telemetry requests. Please slow down.", 429, undefined, {}, request, env);
  }

  // Request size limit guard
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > 1024) {
    return errorResponse("Payload too large", 413, undefined, {}, request, env);
  }

  try {
    const today = new Date().toISOString().split("T")[0];
    const serviceAccount = getServiceAccount(env);
    if (!serviceAccount) {
      return jsonResponse({ success: true, mode: "unconfigured" }, 200, {}, request, env);
    }

    await firestoreUpsertWithIncrement(
      `visitor_stats/${encodeURIComponent(today)}`,
      { date: today },
      "count",
      "lastHitAt",
      env,
      1
    );

    return jsonResponse({ success: true }, 200, {}, request, env);
  } catch (err: any) {
    const msg = String(err?.message || "");
    const isTransient =
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("Quota exceeded") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("DEADLINE_EXCEEDED") ||
      msg.includes("(429)") ||
      msg.includes("(503)");
    return errorResponse(
      isTransient ? "Telemetry service temporarily busy" : err?.message || "Failed to record visitor hit",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
