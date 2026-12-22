import { corsPreflightResponse, jsonResponse, type Env } from "../../email-change/_common";
import { firestoreAddDoc, firestoreGetDoc, firestoreSetDoc } from "../../email-change/_firestore";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";
import {
  TURNSTILE_DIAGNOSTICS_DOC_PATH,
  TURNSTILE_SITEVERIFY_URL,
  buildNextTurnstileDiagnosticsDoc,
  sanitizeTurnstileDiagnosticsDoc,
} from "../../../../src/lib/submission-availability";

const CHECK_WINDOW_MS = 60 * 1000;
const MAX_CHECKS_PER_WINDOW = 5;
const uidRateMap = new Map<string, number[]>();

function allowSecretCheckRate(uid: string, nowMs: number): boolean {
  const cutoff = nowMs - CHECK_WINDOW_MS;
  const recent = (uidRateMap.get(uid) || []).filter((ts) => ts >= cutoff);
  if (recent.length >= MAX_CHECKS_PER_WINDOW) {
    uidRateMap.set(uid, recent);
    return false;
  }
  recent.push(nowMs);
  uidRateMap.set(uid, recent);
  return true;
}

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS");
}

/**
 * Webmaster-only Secret check:
 * Sends a deliberately invalid dummy response to Cloudflare's official
 * /turnstile/v0/siteverify endpoint. Cloudflare returns:
 *   - `invalid-input-response` => secret accepted (valid)
 *   - `invalid-input-secret`   => secret rejected (invalid)
 * Never prints, logs, or returns any secret or token value.
 */
export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  const nowMs = Date.now();
  const actorUid = auth.user?.uid || "webmaster";
  if (!allowSecretCheckRate(actorUid, nowMs)) {
    return jsonResponse(
      {
        success: false,
        status: "rate_limited",
        error: "Please wait a moment before running another Secret check.",
      },
      429,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  }

  const secret = String(env.TURNSTILE_SECRET_KEY || "").trim();
  const siteKeyConfigured = Boolean(
    String(env.TURNSTILE_SITE_KEY || env.VITE_TURNSTILE_SITE_KEY || "").trim()
  );

  if (!secret) {
    return jsonResponse(
      {
        success: false,
        status: "missing_secret",
        secretAccepted: false,
        siteKeyConfigured,
        secretKeyConfigured: false,
        message: "TURNSTILE_SECRET_KEY is not set in runtime environment variables.",
      },
      200,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  }

  let status: "accepted" | "rejected" | "timeout" | "unreachable" | "unexpected" = "unexpected";
  let errorCodes: string[] = [];
  let message = "Unable to verify Turnstile secret status right now.";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const form = new URLSearchParams();
    form.set("secret", secret);
    form.set("response", "__linkcloud_secret_check_invalid__");

    const resp = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: controller.signal,
    });

    if (!resp.ok) {
      status = "unreachable";
      message = `Cloudflare siteverify returned HTTP ${resp.status}.`;
    } else {
      const data: any = await resp.json().catch(() => ({}));
      errorCodes = Array.isArray(data?.["error-codes"])
        ? data["error-codes"].map((c: unknown) => String(c || "").trim()).filter(Boolean)
        : [];
      if (errorCodes.includes("invalid-input-secret") || errorCodes.includes("missing-input-secret")) {
        status = "rejected";
        message = "TURNSTILE_SECRET_KEY was rejected by Cloudflare (invalid-input-secret).";
      } else if (errorCodes.includes("invalid-input-response")) {
        status = "accepted";
        message = "TURNSTILE_SECRET_KEY was accepted by Cloudflare (expected invalid-input-response for test probe).";
      } else {
        status = "unexpected";
        message = errorCodes.length
          ? `Unexpected response from Cloudflare: ${errorCodes.join(", ")}`
          : "Unexpected response from Cloudflare siteverify.";
      }
    }
  } catch (err: any) {
    if (err?.name === "AbortError") {
      status = "timeout";
      message = "Cloudflare siteverify timed out after 6 seconds.";
    } else {
      status = "unreachable";
      message = "Cloudflare siteverify could not be reached from this runtime.";
    }
  } finally {
    clearTimeout(timer);
  }

  try {
    const outcomeKey =
      status === "rejected"
        ? "invalid-input-secret"
        : status === "timeout"
        ? "siteverify_timeout"
        : status === "unreachable"
        ? "siteverify_unreachable"
        : status === "accepted"
        ? "ok"
        : "other_error";

    let diagnostics = null;
    if (status !== "accepted") {
      const prev = await firestoreGetDoc(TURNSTILE_DIAGNOSTICS_DOC_PATH, env).catch(() => null);
      const next = buildNextTurnstileDiagnosticsDoc(prev, outcomeKey, nowMs);
      await firestoreSetDoc(TURNSTILE_DIAGNOSTICS_DOC_PATH, next, env, false).catch(() => {});
      diagnostics = sanitizeTurnstileDiagnosticsDoc(next, nowMs);
    } else {
      const prev = await firestoreGetDoc(TURNSTILE_DIAGNOSTICS_DOC_PATH, env).catch(() => null);
      diagnostics = sanitizeTurnstileDiagnosticsDoc(prev, nowMs);
    }

    await firestoreAddDoc(
      "audit_logs",
      {
        action: "TURNSTILE_SECRET_CHECK",
        actorUid,
        status,
        errorCodes,
        endpoint: TURNSTILE_SITEVERIFY_URL,
        createdAt: new Date(nowMs).toISOString(),
      },
      env
    ).catch(() => {});

    return jsonResponse(
      {
        success: true,
        status,
        secretAccepted: status === "accepted",
        siteKeyConfigured,
        secretKeyConfigured: true,
        errorCodes,
        message,
        diagnostics,
      },
      200,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to run Turnstile secret check", request, env);
  }
}
