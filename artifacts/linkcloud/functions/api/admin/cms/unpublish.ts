import { errorResponse, type Env } from "../../email-change/_common";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";
import { cfCmsOptions, cfResultResponse, createCloudflareCmsStorage } from "../_cms-cf";
import { handleAdminUnpublishCmsPage } from "../../../../src/server/cms-core";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import { purgeCfSitemapEdgeCache } from "../../../sitemap.xml";

export async function onRequestOptions(): Promise<Response> {
  return cfCmsOptions("POST, OPTIONS");
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const auth = await requireWebmasterAuth(context.request, context.env);
  if (!auth.valid) return auth.response!;
  let body: any;
  try {
    body = await context.request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400);
  }
  try {
    const storage = createCloudflareCmsStorage(context.env);
    const res = await handleAdminUnpublishCmsPage(
      storage,
      { uid: auth.uid || "webmaster", email: resolveWebmasterActorEmail(auth.email) },
      body
    );
    if (res.status >= 200 && res.status < 300) {
      await purgeCfSitemapEdgeCache(context.request.url);
    }
    return cfResultResponse(res);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to unpublish CMS page");
  }
}
