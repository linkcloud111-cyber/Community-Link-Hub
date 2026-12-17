import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import { backfillUsernames } from "../../../../src/server/username-core";
import { createCfUsernameStore } from "../../_username-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../../email-change/_common";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS");
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  let body: any = {};
  try {
    body = await request.json().catch(() => ({}));
  } catch {
    body = {};
  }

  const dryRun = body?.dryRun !== false;
  const limit = Number.isFinite(Number(body?.limit)) ? Number(body.limit) : 500;
  const actorEmail = resolveWebmasterActorEmail(auth.email);

  try {
    const adapter = createCfUsernameStore(env);
    const summary = await backfillUsernames(adapter, {
      dryRun,
      actorUid: auth.uid!,
      actorEmail,
      limit,
    });
    return jsonResponse({ success: true, ...summary }, 200, {}, request, env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to backfill usernames.", request, env);
  }
}
