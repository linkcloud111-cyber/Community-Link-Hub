import { corsPreflightResponse, jsonResponse, type Env } from "../email-change/_common";
import { firestoreGetDoc } from "../email-change/_firestore";
import { pickPublicSiteSettings } from "../../../src/lib/public-bootstrap";
import { DEFAULT_THEME_POLICY, normalizeThemePolicy } from "../../../src/lib/theme-policy";
import { CACHE_CONTROL_HEADERS } from "../../../src/lib/cache-policy";
import { resolveServerSubmissionState } from "../../../src/lib/submission-availability";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "GET, OPTIONS", "Content-Type");
}

/**
 * Public read-only endpoint returning only strictly allowlisted, non-secret `settings/site`
 * display fields and canonical `themePolicy`. Used as a fast HTTP path on non-edge loads so
 * visitors never wait for a slow Firestore WebChannel handshake to receive theme/hero config.
 */
export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  try {
    const raw = await firestoreGetDoc("settings/site", env);
    const hasSettings = Boolean(raw && typeof raw === "object");
    const settings = hasSettings ? pickPublicSiteSettings(raw) : null;
    const themePolicy = hasSettings
      ? normalizeThemePolicy(raw)
      : { ...DEFAULT_THEME_POLICY };
    const serverSubmission = resolveServerSubmissionState(
      raw?.submissionMode,
      env as unknown as Record<string, unknown>
    );

    return jsonResponse(
      {
        success: true,
        hasSettings,
        settings,
        themePolicy,
        guestSubmissionAvailable: serverSubmission.guestSubmissionAvailable,
        turnstileConfigured: serverSubmission.turnstileConfigured,
        effectiveSubmissionMode: serverSubmission.effectiveMode,
        timestamp: new Date().toISOString(),
      },
      200,
      { "Cache-Control": CACHE_CONTROL_HEADERS.PUBLIC_SETTINGS },
      request,
      env
    );
  } catch {
    return jsonResponse(
      {
        success: false,
        hasSettings: false,
        settings: null,
        themePolicy: { ...DEFAULT_THEME_POLICY },
        error: "Unable to load public site settings.",
        timestamp: new Date().toISOString(),
      },
      500,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  }
}
