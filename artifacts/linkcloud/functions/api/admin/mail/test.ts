import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../../email-change/_common";
import { requireWebmasterAuth } from "../_admin-common";
import { createCfMailStore } from "../../_mail-store";
import { sendWebmasterTestEmail } from "../../../../src/lib/mail-core";
import { firestoreAddDoc } from "../../email-change/_firestore";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS");
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const templateKey =
    typeof body?.templateKey === "string" && body.templateKey.trim()
      ? (body.templateKey.trim() as any)
      : undefined;

  const store = createCfMailStore(env);
  const actorUid = auth.uid || "webmaster";
  const actorEmail = auth.email || "";

  const outcome = await sendWebmasterTestEmail(store, env, actorUid, actorEmail, templateKey);

  await firestoreAddDoc(
    "audit_logs",
    {
      action: "ADMIN_TEST_EMAIL",
      actorUid,
      actorEmail,
      outcome: outcome.ok ? "success" : "failure",
      dailySent: outcome.dailySent,
      dailyLimit: outcome.dailyLimit,
      details: outcome.ok
        ? `Sent Webmaster diagnostic test email via ${outcome.result?.provider || "unknown"}`
        : outcome.error || "Test email failed",
      createdAt: new Date().toISOString(),
      timestamp: new Date().toISOString(),
    },
    env
  ).catch(() => {});

  if (!outcome.ok) {
    return errorResponse(
      outcome.error || "Test email failed.",
      outcome.statusCode || 400,
      {
        dailySent: outcome.dailySent,
        dailyLimit: outcome.dailyLimit,
        result: outcome.result,
      },
      {},
      request,
      env
    );
  }

  return jsonResponse(
    {
      success: true,
      dailySent: outcome.dailySent,
      dailyLimit: outcome.dailyLimit,
      result: outcome.result,
    },
    200,
    {},
    request,
    env
  );
}
