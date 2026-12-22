import { errorResponse, type Env } from "../email-change/_common";
import { handleAdminFirestoreError, requireWebmasterAuth } from "./_admin-common";
import { cfCmsOptions, cfResultResponse, createCloudflareCmsStorage } from "./_cms-cf";
import { resolveWebmasterActorEmail } from "../../../src/lib/webmaster-config";
import {
  HELP_ARTICLE_BULK_CHUNK_SIZE,
  handleAdminCreateHelpArticle,
  handleAdminDeleteHelpArticle,
  handleAdminListHelpArticles,
  handleAdminRestoreMissingDefaultHelpArticles,
  handleAdminUpdateHelpArticle,
} from "../../../src/server/cms-core";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return cfCmsOptions("GET, POST, PUT, PATCH, DELETE, OPTIONS", context?.request, context?.env);
}

export async function onRequestGet(context: { request: Request; env: Env }): Promise<Response> {
  const auth = await requireWebmasterAuth(context.request, context.env);
  if (!auth.valid) return auth.response!;
  try {
    return cfResultResponse(
      await handleAdminListHelpArticles(createCloudflareCmsStorage(context.env), {
        uid: auth.uid || "webmaster",
        email: resolveWebmasterActorEmail(auth.email),
      }),
      context.request,
      context.env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to load help articles", context.request, context.env);
  }
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const auth = await requireWebmasterAuth(context.request, context.env);
  if (!auth.valid) return auth.response!;
  let body: any;
  try {
    body = await context.request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400, undefined, {}, context.request, context.env);
  }
  try {
    const storage = createCloudflareCmsStorage(context.env);
    const actor = {
      uid: auth.uid || "webmaster",
      email: resolveWebmasterActorEmail(auth.email),
    };
    const handlerResult =
      body?.action === "restore-missing-defaults"
        ? await handleAdminRestoreMissingDefaultHelpArticles(storage, actor)
        : await handleAdminCreateHelpArticle(storage, actor, body);
    return cfResultResponse(handlerResult, context.request, context.env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to create help article", context.request, context.env);
  }
}

async function handlePutPatch(context: { request: Request; env: Env }): Promise<Response> {
  const auth = await requireWebmasterAuth(context.request, context.env);
  if (!auth.valid) return auth.response!;
  let body: any;
  try {
    body = await context.request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400, undefined, {}, context.request, context.env);
  }
  try {
    return cfResultResponse(
      await handleAdminUpdateHelpArticle(
        createCloudflareCmsStorage(context.env),
        { uid: auth.uid || "webmaster", email: resolveWebmasterActorEmail(auth.email) },
        body,
        { maxBulkIds: HELP_ARTICLE_BULK_CHUNK_SIZE }
      ),
      context.request,
      context.env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to update help article", context.request, context.env);
  }
}

export const onRequestPut = handlePutPatch;
export const onRequestPatch = handlePutPatch;

export async function onRequestDelete(context: { request: Request; env: Env }): Promise<Response> {
  const auth = await requireWebmasterAuth(context.request, context.env);
  if (!auth.valid) return auth.response!;
  const url = new URL(context.request.url);
  let body: any = {};
  try {
    body = await context.request.json();
  } catch {}
  try {
    return cfResultResponse(
      await handleAdminDeleteHelpArticle(
        createCloudflareCmsStorage(context.env),
        { uid: auth.uid || "webmaster", email: resolveWebmasterActorEmail(auth.email) },
        url.searchParams.get("id") || body.id
      ),
      context.request,
      context.env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to delete help article", context.request, context.env);
  }
}
