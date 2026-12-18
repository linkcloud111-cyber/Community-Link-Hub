import type { Env } from "../../email-change/_common";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";
import { cfCmsOptions, cfResultResponse, createCloudflareCmsStorage } from "../_cms-cf";
import { handleAdminDeleteCmsPage } from "../../../../src/server/cms-core";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import { invalidateCfCmsCaches } from "../../../_cache";

export async function onRequestOptions(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  return cfCmsOptions("DELETE, POST, OPTIONS", context.request, context.env);
}

async function handleDelete(context: { request: Request; env: Env }): Promise<Response> {
  const auth = await requireWebmasterAuth(context.request, context.env);
  if (!auth.valid) return auth.response!;
  const url = new URL(context.request.url);
  let body: any = {};
  try {
    body = await context.request.json();
  } catch {}
  try {
    const storage = createCloudflareCmsStorage(context.env);
    const res = await handleAdminDeleteCmsPage(
      storage,
      { uid: auth.uid || "webmaster", email: resolveWebmasterActorEmail(auth.email) },
      {
        slug: body.slug || url.searchParams.get("slug"),
        confirmDeletePublished:
          body.confirmDeletePublished === true ||
          url.searchParams.get("confirmDeletePublished") === "true",
      }
    );
    if (res.status >= 200 && res.status < 300) {
      await invalidateCfCmsCaches(
        context.request.url,
        body.slug || url.searchParams.get("slug")
      ).catch(() => {});
    }
    return cfResultResponse(res, context.request, context.env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to delete CMS page", context.request, context.env);
  }
}

export const onRequestDelete = handleDelete;
export const onRequestPost = handleDelete;
