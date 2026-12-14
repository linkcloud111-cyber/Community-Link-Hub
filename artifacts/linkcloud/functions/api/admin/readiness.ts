import { corsPreflightResponse, jsonResponse, type Env } from "../email-change/_common";
import { handleAdminFirestoreError, requireWebmasterAuth } from "./_admin-common";
import { evaluateServerReadiness } from "../../../src/lib/readiness";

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
    return jsonResponse(
      {
        success: true,
        readiness: evaluateServerReadiness(env),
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
