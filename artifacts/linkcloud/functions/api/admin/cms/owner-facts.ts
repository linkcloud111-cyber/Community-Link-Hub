import { errorResponse, type Env } from "../../email-change/_common";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";
import { cfCmsOptions, cfResultResponse, createCloudflareCmsStorage } from "../_cms-cf";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import {
  handleAdminGetLegalOwnerFacts,
  handleAdminSaveLegalOwnerFacts,
} from "../../../../src/server/cms-core";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return cfCmsOptions("GET, PUT, PATCH, OPTIONS", context?.request, context?.env);
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const auth = await requireWebmasterAuth(context.request, context.env);
  if (!auth.valid) return auth.response!;
  try {
    return cfResultResponse(
      await handleAdminGetLegalOwnerFacts(createCloudflareCmsStorage(context.env)),
      context.request,
      context.env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(
      err,
      "Failed to load legal owner facts",
      context.request,
      context.env
    );
  }
}

async function handleSave(context: { request: Request; env: Env }): Promise<Response> {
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
      await handleAdminSaveLegalOwnerFacts(
        createCloudflareCmsStorage(context.env),
        {
          uid: auth.uid || "webmaster",
          email: resolveWebmasterActorEmail(auth.email),
        },
        body
      ),
      context.request,
      context.env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(
      err,
      "Failed to save legal owner facts",
      context.request,
      context.env
    );
  }
}

export const onRequestPut = handleSave;
export const onRequestPatch = handleSave;
