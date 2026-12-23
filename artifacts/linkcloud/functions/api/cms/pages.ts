import { jsonResponse, type Env } from "../email-change/_common";
import { handlePublicGetCmsPage } from "../../../src/server/cms-core";
import { cfCmsOptions, createCloudflareCmsStorage } from "../admin/_cms-cf";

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
  const url = new URL(context.request.url);
  const slug = url.searchParams.get("slug");
  const includeDrafts = url.searchParams.get("includeDrafts");
  const list = url.searchParams.get("list");
  const storage = createCloudflareCmsStorage(context.env);
  const result = await handlePublicGetCmsPage(storage, slug, { includeDrafts, list });
  return jsonResponse(
    result.body,
    result.status,
    { "Cache-Control": "no-store" },
    context.request,
    context.env
  );
}
