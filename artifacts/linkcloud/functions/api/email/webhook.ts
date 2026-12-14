import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { createCfMailStore } from "../_mail-store";
import { verifyAndProcessEmailWebhook } from "../../../src/lib/mail-core";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(
    context?.request,
    context?.env,
    "POST, OPTIONS",
    "Content-Type, Authorization, svix-id, svix-timestamp, svix-signature, X-Mailjet-Signature"
  );
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  let rawBody = "";
  try {
    rawBody = await request.text();
  } catch {
    return errorResponse("Failed to read webhook body.", 400, undefined, {}, request, env);
  }

  const parsedUrl = new URL(request.url);
  const providerHint = parsedUrl.searchParams.get("provider");
  const queryToken = parsedUrl.searchParams.get("token");

  const headers: Record<string, string | undefined> = {
    "svix-id": request.headers.get("svix-id") || undefined,
    "svix-timestamp": request.headers.get("svix-timestamp") || undefined,
    "svix-signature": request.headers.get("svix-signature") || undefined,
    "x-mailjet-signature": request.headers.get("x-mailjet-signature") || undefined,
    authorization: request.headers.get("authorization") || undefined,
  };

  try {
    const store = createCfMailStore(env);
    const result = await verifyAndProcessEmailWebhook({
      store,
      env,
      rawBody,
      headers,
      providerHint,
      queryToken,
    });

    if (!result.ok) {
      return errorResponse(
        result.error || "Webhook verification failed.",
        result.statusCode || 401,
        undefined,
        {},
        request,
        env
      );
    }

    return jsonResponse(
      {
        success: true,
        processed: result.processed,
        duplicates: result.duplicates,
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    return errorResponse(
      err?.message || "Webhook processing failed.",
      500,
      undefined,
      {},
      request,
      env
    );
  }
}
