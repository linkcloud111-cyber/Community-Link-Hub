import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../../email-change/_common";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";
import { createCfMailStore } from "../../_mail-store";
import { listMailEventsForLog } from "../../../../src/lib/mail-webhook-core";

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

  let mailLogId = "";
  try {
    const parsedUrl = new URL(request.url);
    mailLogId = (parsedUrl.searchParams.get("mailLogId") || "").trim();
  } catch {
    return errorResponse("Invalid request URL.", 400, undefined, {}, request, env);
  }

  try {
    const store = createCfMailStore(env);
    const outcome = await listMailEventsForLog(store, mailLogId);
    if (!outcome.ok) {
      return errorResponse(
        outcome.error || "Failed to load mail event timeline.",
        outcome.statusCode || 400,
        undefined,
        {},
        request,
        env
      );
    }
    return jsonResponse(
      {
        success: true,
        mailLogId,
        events: outcome.events || [],
        timestamp: new Date().toISOString(),
      },
      200,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to load mail event timeline.", request, env);
  }
}
