import type { Env } from "../../email-change/_common";
import { requireWebmasterAuth } from "../_admin-common";
import { cfCmsOptions, cfResultResponse, createCloudflareCmsStorage } from "../_cms-cf";
import { handleAdminCmsRefresh } from "../../../../src/server/cms-core";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";

export async function onRequestOptions(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  return cfCmsOptions("POST, GET, OPTIONS", context.request, context.env);
}

async function handleRefresh(context: { request: Request; env: Env }): Promise<Response> {
  const auth = await requireWebmasterAuth(context.request, context.env);
  if (!auth.valid) return auth.response!;
  const storage = createCloudflareCmsStorage(context.env);
  const res = await handleAdminCmsRefresh(storage, {
    uid: auth.uid || "webmaster",
    email: resolveWebmasterActorEmail(auth.email),
  });
  return cfResultResponse(res, context.request, context.env);
}

export const onRequestPost = handleRefresh;
export const onRequestGet = handleRefresh;
