import { corsPreflightResponse, jsonResponse, errorResponse, type Env } from "../email-change/_common";
import { firestoreGetDoc, firestoreSetDoc } from "../email-change/_firestore";
import { handleAdminFirestoreError, requireWebmasterAuth } from "./_admin-common";
import { validateAdminSettingsPayload } from "../../../src/lib/settings-validation";
import { resolveWebmasterActorEmail } from "../../../src/lib/webmaster-config";
import { invalidateCfSettingsCaches } from "../../_cache";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "GET, POST, PUT, OPTIONS");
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
    const settings = await firestoreGetDoc("settings/site", env);
    return jsonResponse({
      success: true,
      settings: settings || null,
      timestamp: new Date().toISOString(),
    }, 200, {}, request, env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to load settings", request, env);
  }
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  return handleUpdateSettings(context);
}

export async function onRequestPut(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  return handleUpdateSettings(context);
}

async function handleUpdateSettings(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400, undefined, {}, request, env);
  }

  const validation = validateAdminSettingsPayload(body);
  if (!validation.valid || !validation.sanitized) {
    return errorResponse(validation.error || "Invalid settings payload", 400, undefined, {}, request, env);
  }

  try {
    const nowIso = new Date().toISOString();
    const updatePayload = {
      ...validation.sanitized,
      updatedAt: nowIso,
      updatedByUid: auth.uid,
      updatedByEmail: auth.email,
    };

    const prevSettings = await firestoreGetDoc("settings/site", env).catch(() => null);
    const prevProvider = String(prevSettings?.emailProvider || "resend").toLowerCase();
    const nextProvider =
      typeof (validation.sanitized as any).emailProvider === "string"
        ? String((validation.sanitized as any).emailProvider).toLowerCase()
        : prevProvider;

    // 1. Update settings/site (merge: true preserves any legacy compatibility fields)
    await firestoreSetDoc("settings/site", updatePayload, env, true);

    // 2. Append audit log (explicit action when email provider transitions)
    const providerChanged = prevProvider !== nextProvider;
    const auditId = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    await firestoreSetDoc(
      `audit_logs/${auditId}`,
      {
        action: providerChanged ? "EMAIL_PROVIDER_CHANGED" : "Settings Changed",
        details: providerChanged
          ? `Email provider changed from ${prevProvider} to ${nextProvider} via Webmaster API`
          : "Updated platform settings & global SEO configuration via Webmaster API",
        ...(providerChanged ? { previousProvider: prevProvider, newProvider: nextProvider } : {}),
        adminUid: auth.uid || "webmaster",
        adminEmail: resolveWebmasterActorEmail(auth.email),
        actorUid: auth.uid || "webmaster",
        actorEmail: resolveWebmasterActorEmail(auth.email),
        createdAt: nowIso,
        timestamp: nowIso,
      },
      env,
      false
    );

    // 3. Best-effort cache invalidation (current isolate + current POP); never fails a saved write
    try {
      await invalidateCfSettingsCaches(request.url);
    } catch (cacheErr: unknown) {
      const errName =
        cacheErr && typeof cacheErr === "object" && "name" in cacheErr
          ? String((cacheErr as { name?: unknown }).name || "Error")
          : "Error";
      console.warn(`[Admin Settings] Non-fatal cache invalidation failure: ${errName}`);
    }

    return jsonResponse({
      success: true,
      message: "Webmaster settings saved successfully.",
      updatedAt: nowIso,
    }, 200, {}, request, env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to save settings", request, env);
  }
}
