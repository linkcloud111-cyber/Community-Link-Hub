import type { Env } from "../email-change/_common";
import { createCfMailStore } from "../_mail-store";
import { handleWebhookFetchRequest } from "../../../src/lib/mail-webhook-core";

/**
 * Documented backward-compatible webhook alias: POST /api/email/webhook
 * Canonical endpoints are /api/webhooks/resend and /api/webhooks/mailjet.
 * Detects the provider from request headers/auth and delegates to the same shared core.
 * Exports `onRequest` (no `onRequestOptions`) so non-POST methods return 405
 * with `Allow: POST` and zero CORS headers.
 */
export async function onRequest(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  return handleWebhookFetchRequest({
    request: context.request,
    env: context.env,
    providerMode: "auto",
    createStore: () => createCfMailStore(context.env),
  });
}
