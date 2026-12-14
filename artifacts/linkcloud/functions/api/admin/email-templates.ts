import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { requireWebmasterAuth } from "./_admin-common";
import { createCfMailStore } from "../_mail-store";
import { EMAIL_TEMPLATE_VARS } from "../../../src/lib/email-design";
import {
  listManagedEmailTemplates,
  resetManagedEmailTemplate,
  saveManagedEmailTemplate,
} from "../../../src/lib/mail-core";
import { resolveWebmasterActorEmail } from "../../../src/lib/webmaster-config";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(
    context?.request,
    context?.env,
    "GET, POST, PUT, DELETE, OPTIONS"
  );
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) return auth.response!;

  try {
    const store = createCfMailStore(env);
    const data = await listManagedEmailTemplates(store);
    return jsonResponse(
      {
        success: true,
        templates: data.templates,
        brand: data.brand,
        variables: EMAIL_TEMPLATE_VARS,
        timestamp: new Date().toISOString(),
      },
      200,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  } catch (err: any) {
    return errorResponse(err?.message || "Failed to load email templates.", 500, undefined, {}, request, env);
  }
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) return auth.response!;

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const store = createCfMailStore(env);
  const outcome = await saveManagedEmailTemplate(store, {
    key: typeof body?.key === "string" ? body.key : "",
    subject: typeof body?.subject === "string" ? body.subject : undefined,
    body: typeof body?.body === "string" ? body.body : undefined,
    enabled: typeof body?.enabled === "boolean" ? body.enabled : undefined,
    actorUid: auth.uid || "webmaster",
    actorEmail: resolveWebmasterActorEmail(auth.email),
  });

  if (!outcome.ok) {
    return errorResponse(
      outcome.error || "Failed to save email template.",
      outcome.statusCode || 400,
      { errors: outcome.errors },
      {},
      request,
      env
    );
  }

  return jsonResponse(
    {
      success: true,
      template: outcome.template,
      timestamp: new Date().toISOString(),
    },
    200,
    {},
    request,
    env
  );
}

export async function onRequestPut(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  return onRequestPost(context);
}

export async function onRequestDelete(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) return auth.response!;

  const url = new URL(request.url);
  let key = (url.searchParams.get("key") || "").trim();
  if (!key) {
    try {
      const body: any = await request.json();
      key = typeof body?.key === "string" ? body.key.trim() : "";
    } catch {
      key = "";
    }
  }

  const store = createCfMailStore(env);
  const outcome = await resetManagedEmailTemplate(store, {
    key,
    actorUid: auth.uid || "webmaster",
    actorEmail: resolveWebmasterActorEmail(auth.email),
  });

  if (!outcome.ok) {
    return errorResponse(outcome.error || "Failed to reset email template.", outcome.statusCode || 400, undefined, {}, request, env);
  }

  return jsonResponse(
    {
      success: true,
      template: outcome.template,
      timestamp: new Date().toISOString(),
    },
    200,
    {},
    request,
    env
  );
}
