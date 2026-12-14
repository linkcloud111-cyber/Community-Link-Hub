import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../../email-change/_common";
import { requireWebmasterAuth } from "../_admin-common";
import { createCfMailStore } from "../../_mail-store";
import { getMailStatusSummary } from "../../../../src/lib/mail-core";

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
    const store = createCfMailStore(env);
    const summary = await getMailStatusSummary(store, env, auth.uid);
    return jsonResponse(
      {
        success: true,
        ...summary,
        timestamp: new Date().toISOString(),
      },
      200,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  } catch (err: any) {
    return errorResponse(
      err?.message || "Failed to load email status.",
      500,
      undefined,
      {},
      request,
      env
    );
  }
}
