import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../../email-change/_common";
import { requireWebmasterAuth } from "../_admin-common";
import { createCfMailStore } from "../../_mail-store";
import {
  constantTimeEqualStrings,
  processEmailRetryQueue,
  retrySingleMailLog,
} from "../../../../src/lib/mail-core";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(
    context?.request,
    context?.env,
    "POST, OPTIONS",
    "Content-Type, Authorization, X-Cron-Secret"
  );
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const cronSecretHeader = (request.headers.get("X-Cron-Secret") || "").trim();
  const authHeader = (request.headers.get("Authorization") || "").trim();
  const envCronSecret = ((env.CRON_SECRET || env.CLEANUP_CRON_SECRET || "") as string).trim();

  let authorizedByCron = false;
  if (cronSecretHeader) {
    if (!envCronSecret || !constantTimeEqualStrings(cronSecretHeader, envCronSecret)) {
      return errorResponse("Unauthorized: Invalid Cron secret.", 401, undefined, {}, request, env);
    }
    authorizedByCron = true;
  } else if (
    envCronSecret &&
    authHeader.startsWith("Bearer ") &&
    constantTimeEqualStrings(authHeader.slice("Bearer ".length).trim(), envCronSecret)
  ) {
    authorizedByCron = true;
  }

  if (!authorizedByCron) {
    const auth = await requireWebmasterAuth(request, env);
    if (!auth.valid) {
      return auth.response!;
    }
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const store = createCfMailStore(env);
  const mailLogId = typeof body?.mailLogId === "string" ? body.mailLogId.trim() : "";

  if (mailLogId) {
    const res = await retrySingleMailLog(store, env, mailLogId);
    if (!res.ok) {
      return errorResponse(
        res.error || "Retry failed.",
        res.statusCode || 400,
        { result: res.result },
        {},
        request,
        env
      );
    }
    return jsonResponse(
      {
        success: true,
        mode: "single",
        mailLogId,
        result: res.result,
      },
      200,
      {},
      request,
      env
    );
  }

  const summary = await processEmailRetryQueue(store, env, 25);
  return jsonResponse(
    {
      success: true,
      mode: "queue",
      ...summary,
    },
    200,
    {},
    request,
    env
  );
}
