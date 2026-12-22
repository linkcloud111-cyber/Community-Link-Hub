import { corsPreflightResponse, jsonResponse, type Env } from "../email-change/_common";
import { firestoreGetDoc } from "../email-change/_firestore";
import { handleAdminFirestoreError, requireWebmasterAuth } from "./_admin-common";
import {
  evaluateServerReadiness,
  evaluateVerificationReadiness,
} from "../../../src/lib/readiness";
import { PROVIDER_HEALTH_DOC_PATH } from "../../../src/lib/mail-core";
import {
  TURNSTILE_DIAGNOSTICS_DOC_PATH,
  sanitizeTurnstileDiagnosticsDoc,
} from "../../../src/lib/submission-availability";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "GET, OPTIONS");
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  try {
    const [siteSettings, providerHealthDoc, turnstileDiagDoc] = await Promise.all([
      firestoreGetDoc("settings/site", env).catch(() => null),
      firestoreGetDoc(PROVIDER_HEALTH_DOC_PATH, env).catch(() => null),
      firestoreGetDoc(TURNSTILE_DIAGNOSTICS_DOC_PATH, env).catch(() => null),
    ]);
    const readiness = evaluateServerReadiness(env);
    readiness.turnstileDiagnostics = sanitizeTurnstileDiagnosticsDoc(turnstileDiagDoc);
    readiness.verification = evaluateVerificationReadiness({
      settingsToken: siteSettings?.googleSiteVerification,
      envToken: env.GOOGLE_SITE_VERIFICATION,
    });
    readiness.providerHealth =
      providerHealthDoc &&
      (providerHealthDoc.state === "healthy" ||
        providerHealthDoc.state === "provider_blocked")
        ? {
            state: providerHealthDoc.state,
            provider:
              providerHealthDoc.provider === "resend" ||
              providerHealthDoc.provider === "mailjet" ||
              providerHealthDoc.provider === "off"
                ? providerHealthDoc.provider
                : "resend",
            reason:
              typeof providerHealthDoc.reason === "string"
                ? providerHealthDoc.reason
                : "",
            since:
              typeof providerHealthDoc.since === "string"
                ? providerHealthDoc.since
                : null,
            updatedAt:
              typeof providerHealthDoc.updatedAt === "string"
                ? providerHealthDoc.updatedAt
                : "",
          }
        : null;

    return jsonResponse(
      {
        success: true,
        readiness,
        timestamp: new Date().toISOString(),
      },
      200,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to evaluate readiness", request, env);
  }
}
