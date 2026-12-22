import { jsonResponse, type Env } from "./email-change/_common";
import { handlePublicGetHelpArticles } from "../../src/server/cms-core";
import { resolveOptionalHelpViewerRole } from "./admin/_admin-common";
import { cfCmsOptions, cfResultResponse, createCloudflareCmsStorage } from "./admin/_cms-cf";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return cfCmsOptions("GET, OPTIONS", context?.request, context?.env);
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const storage = createCloudflareCmsStorage(context.env);
  const hasAuthHeader = Boolean(context.request.headers.get("Authorization")?.trim());
  const viewerRole = hasAuthHeader
    ? await resolveOptionalHelpViewerRole(context.request, context.env)
    : "public";
  const result = await handlePublicGetHelpArticles(storage, viewerRole);
  if (hasAuthHeader) {
    return jsonResponse(
      result.body,
      result.status,
      {
        "Cache-Control": "private, no-store",
        Vary: "Authorization",
      },
      context.request,
      context.env
    );
  }
  return cfResultResponse(result, context.request, context.env);
}
