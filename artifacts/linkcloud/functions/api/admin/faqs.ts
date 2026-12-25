import { errorResponse, type Env } from "../email-change/_common";
import { handleAdminFirestoreError, requireWebmasterAuth } from "./_admin-common";
import { cfCmsOptions, cfResultResponse, createCloudflareCmsStorage } from "./_cms-cf";
import { resolveWebmasterActorEmail } from "../../../src/lib/webmaster-config";
import {
  handleAdminCreateFaq,
  handleAdminDeleteFaq,
  handleAdminFillMissingFaqTranslations,
  handleAdminListFaqs,
  handleAdminRestoreMissingDefaultFaqs,
  handleAdminUpdateFaq,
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
      await handleAdminListFaqs(
        createCloudflareCmsStorage(context.env),
        { uid: auth.uid || "webmaster", email: resolveWebmasterActorEmail(auth.email) }
      ),
      context.request,
      context.env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to load FAQs", context.request, context.env);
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
        ? await handleAdminRestoreMissingDefaultFaqs(storage, actor)
        : body?.action === "fill-missing-translations"
        ? await handleAdminFillMissingFaqTranslations(storage, actor, body)
        : await handleAdminCreateFaq(storage, actor, body);
    return cfResultResponse(handlerResult, context.request, context.env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to create FAQ", context.request, context.env);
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
      await handleAdminUpdateFaq(
        createCloudflareCmsStorage(context.env),
        { uid: auth.uid || "webmaster", email: resolveWebmasterActorEmail(auth.email) },
        body
      ),
      context.request,
      context.env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to update FAQ", context.request, context.env);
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
      await handleAdminDeleteFaq(
        createCloudflareCmsStorage(context.env),
        { uid: auth.uid || "webmaster", email: resolveWebmasterActorEmail(auth.email) },
        url.searchParams.get("id") || body.id
      ),
      context.request,
      context.env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to delete FAQ", context.request, context.env);
  }
}
