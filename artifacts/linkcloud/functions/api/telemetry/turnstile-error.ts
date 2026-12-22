import {
  corsPreflightResponse,
  errorResponse,
  jsonResponse,
  type Env,
} from "../email-change/_common";
import { getServiceAccount } from "../email-change/_firebase-admin";
import { firestoreGetDoc, firestoreSetDoc } from "../email-change/_firestore";
import {
  TURNSTILE_DIAGNOSTICS_DOC_PATH,
  buildNextTurnstileDiagnosticsDoc,
  turnstileWidgetErrorOutcomeKey,
} from "../../../src/lib/submission-availability";

const WINDOW_MS = 60 * 1000;
const MAX_PER_IP = 10;
const MAX_BODY_BYTES = 256;
const ALLOWED_KEYS = new Set(["code"]);
const ipRateMap = new Map<string, { count: number; resetAt: number }>();

export function _resetTurnstileErrorRateLimitForTests(): void {
  ipRateMap.clear();
}

function checkRateLimit(ip: string, nowMs: number): boolean {
  const entry = ipRateMap.get(ip);
  if (!entry || entry.resetAt <= nowMs) {
    ipRateMap.set(ip, { count: 1, resetAt: nowMs + WINDOW_MS });
    if (ipRateMap.size > 2000) {
      for (const [k, v] of ipRateMap.entries()) {
        if (v.resetAt <= nowMs) ipRateMap.delete(k);
      }
    }
    return true;
  }
  if (entry.count >= MAX_PER_IP) return false;
  entry.count++;
  return true;
}

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS", "Content-Type");
}

/**
 * Public, strictly rate-limited Turnstile widget error counter.
 * Accepts ONLY `{ code: <allowlisted numeric code> }`.
 * Explicitly rejects tokens, emails, UIDs, extra fields, and non-numeric strings.
 * Stores aggregate 24-hour counts in `mail_state/turnstile_diagnostics` only.
 */
export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  // Trusted edge IP header attached by Cloudflare proxy
  const clientIp = request.headers.get("cf-connecting-ip") || "edge-unknown";
  if (!checkRateLimit(clientIp, Date.now())) {
    return errorResponse("Too many error reports. Please wait.", 429, undefined, {}, request, env);
  }

  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > MAX_BODY_BYTES) {
    return errorResponse("Payload too large.", 413, undefined, {}, request, env);
  }

  let rawText = "";
  try {
    rawText = await request.text();
  } catch {
    return errorResponse("Invalid request body.", 400, undefined, {}, request, env);
  }
  if (!rawText || rawText.length > MAX_BODY_BYTES) {
    return errorResponse("Invalid or oversized payload.", 400, undefined, {}, request, env);
  }

  let body: any = null;
  try {
    body = JSON.parse(rawText);
  } catch {
    return errorResponse("Invalid JSON payload.", 400, undefined, {}, request, env);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return errorResponse("Invalid JSON payload.", 400, undefined, {}, request, env);
  }

  // Strictly forbid extra fields (e.g., token, email, uid, secret, message)
  for (const key of Object.keys(body)) {
    if (!ALLOWED_KEYS.has(key)) {
      return errorResponse(
        "Only numeric Turnstile error code is accepted.",
        400,
        undefined,
        {},
        request,
        env
      );
    }
  }

  const outcomeKey = turnstileWidgetErrorOutcomeKey(body.code);
  if (!outcomeKey) {
    return errorResponse(
      "Error code is not an allowlisted numeric Turnstile widget code.",
      400,
      undefined,
      {},
      request,
      env
    );
  }

  const serviceAccount = getServiceAccount(env);
  if (!serviceAccount) {
    return jsonResponse(
      { success: true, recorded: outcomeKey, mode: "unconfigured" },
      200,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  }

  try {
    const existing = await firestoreGetDoc(TURNSTILE_DIAGNOSTICS_DOC_PATH, env).catch(() => null);
    const nextDoc = buildNextTurnstileDiagnosticsDoc(existing, outcomeKey, Date.now());
    await firestoreSetDoc(TURNSTILE_DIAGNOSTICS_DOC_PATH, nextDoc, env, false);
    return jsonResponse(
      { success: true, recorded: outcomeKey },
      200,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  } catch {
    return errorResponse(
      "Diagnostics counter temporarily unavailable.",
      503,
      undefined,
      {},
      request,
      env
    );
  }
}
