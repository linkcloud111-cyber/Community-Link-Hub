import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../../email-change/_common";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";
import { createCfMailStore } from "../../_mail-store";
import { listEmailSuppressions, removeEmailSuppression } from "../../../../src/lib/mail-webhook-core";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "GET, DELETE, OPTIONS");
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  try {
    const store = createCfMailStore(env);
    const suppressions = await listEmailSuppressions(store);
    return jsonResponse(
      {
        success: true,
        suppressions,
        timestamp: new Date().toISOString(),
      },
      200,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to load email suppressions.", request, env);
  }
}

export async function onRequestDelete(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  let emailHash = "";
  try {
    const parsedUrl = new URL(request.url);
    emailHash = (
      parsedUrl.searchParams.get("hash") ||
      parsedUrl.searchParams.get("emailHash") ||
      ""
    ).trim();
  } catch {
    emailHash = "";
  }

  if (!emailHash) {
    try {
      const body: any = await request.json();
      if (typeof body?.emailHash === "string") {
        emailHash = body.emailHash.trim();
      } else if (typeof body?.hash === "string") {
        emailHash = body.hash.trim();
      }
    } catch {
      emailHash = "";
    }
  }

  try {
    const store = createCfMailStore(env);
    const outcome = await removeEmailSuppression(store, {
      emailHash,
      actorUid: auth.uid || "webmaster",
      actorEmail: resolveWebmasterActorEmail(auth.email),
    });
    if (!outcome.ok) {
      return errorResponse(
        outcome.error || "Failed to remove email suppression.",
        outcome.statusCode || 400,
        undefined,
        {},
        request,
        env
      );
    }
    return jsonResponse(
      {
        success: true,
        emailHash: outcome.emailHash,
        timestamp: new Date().toISOString(),
      },
      200,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to remove email suppression.", request, env);
  }
}
