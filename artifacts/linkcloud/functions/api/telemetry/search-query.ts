import { corsPreflightResponse, jsonResponse, errorResponse, getServiceAccount, type Env } from "../email-change/_common";
import { firestoreGetDoc, firestoreUpsertWithIncrement } from "../email-change/_firestore";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS", "Content-Type");
}

// Isolate-local sliding-window rate limiting map for Cloudflare Pages worker instances.
// Note: In Cloudflare edge runtime, this map is local to the executing worker isolate.
// Global distributed rate limiting across all global PoPs would require Cloudflare KV or Durable Objects.
const searchRateMap = new Map<string, { count: number; resetAt: number }>();
function checkSearchRateLimit(ip: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = searchRateMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    searchRateMap.set(ip, { count: 1, resetAt: now + windowMs });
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

  if (!checkSearchRateLimit(clientIp, 40, 60000)) {
    return errorResponse("Too many search requests. Please slow down.", 429, undefined, {}, request, env);
  }

  // Request size limit guard
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > 2048) {
    return errorResponse("Payload too large", 413, undefined, {}, request, env);
  }

  try {
    const body: any = await request.json().catch(() => ({}));
    const rawKeyword = typeof body?.keyword === "string" ? body.keyword.trim() : "";

    if (rawKeyword.length < 2 || rawKeyword.length > 60) {
      return errorResponse("Invalid keyword length", 400, undefined, {}, request, env);
    }

    if (/[<>{}[\]\\"'`;]/.test(rawKeyword)) {
      return errorResponse("Keyword contains invalid characters", 400, undefined, {}, request, env);
    }

    // Strip remaining unsafe characters, allow Unicode letters/marks (Hindi/Indic scripts), numbers, spaces, hyphens, underscores
    const cleanKeyword = rawKeyword.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{M}\p{N}\s\-_]/gu, "").trim().slice(0, 60);
    if (cleanKeyword.length < 2) {
      return errorResponse("Keyword contains only invalid characters", 400, undefined, {}, request, env);
    }

    const serviceAccount = getServiceAccount(env);
    if (!serviceAccount) {
      return jsonResponse({ success: true, mode: "unconfigured" }, 200, {}, request, env);
    }

    const siteSettings = await firestoreGetDoc("settings/site", env).catch(() => null);
    if (siteSettings && siteSettings.searchEnabled === false) {
      return jsonResponse({ success: true, skipped: true, reason: "search_disabled" }, 200, {}, request, env);
    }

    const encodedKeywordId = encodeURIComponent(cleanKeyword);
    const metaFields: Record<string, string> = {
      keyword: cleanKeyword,
    };

    if (typeof body?.category === "string" && body.category.trim().length > 0) {
      metaFields.category = body.category.trim().slice(0, 50);
    }
    if (typeof body?.platform === "string" && body.platform.trim().length > 0) {
      metaFields.platform = body.platform.trim().slice(0, 50);
    }
    if (typeof body?.language === "string" && body.language.trim().length > 0) {
      metaFields.language = body.language.trim().slice(0, 50);
    }
    if (typeof body?.location === "string" && body.location.trim().length > 0) {
      metaFields.location = body.location.trim().slice(0, 50);
    }

    await firestoreUpsertWithIncrement(
      `search_logs/${encodedKeywordId}`,
      metaFields,
      "count",
      "updatedAt",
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
      isTransient ? "Telemetry service temporarily busy" : err?.message || "Failed to record search telemetry",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
