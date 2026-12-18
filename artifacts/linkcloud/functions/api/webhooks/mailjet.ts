import type { Env } from "../email-change/_common";
import { createCfMailStore } from "../_mail-store";
import { handleWebhookFetchRequest } from "../../../src/lib/mail-webhook-core";

/**
 * Canonical Mailjet webhook endpoint: POST /api/webhooks/mailjet
 * Thin adapter delegating directly to the shared webhook core.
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
    providerMode: "mailjet",
    createStore: () => createCfMailStore(context.env),
  });
}
