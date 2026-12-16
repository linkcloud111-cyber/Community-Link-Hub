import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { requireWebmasterAuth } from "../admin/_admin-common";
import { firestoreAddDoc, firestoreDeleteDoc, firestoreGetDoc, firestoreSetDoc } from "../email-change/_firestore";
import { getCloudinaryUsage, type MediaStoreAdapter } from "../../../src/server/media-core";

function createCfMediaStore(env: Env): MediaStoreAdapter {
  return {
    getDoc: (path) => firestoreGetDoc(path, env),
    setDoc: (path, data, merge = true) => firestoreSetDoc(path, data, env, merge),
    deleteDoc: (path) => firestoreDeleteDoc(path, env),
    addDoc: (collectionPath, data) => firestoreAddDoc(collectionPath, data, env),
  };
}

export async function onRequestOptions(context?: { request?: Request; env?: Env }): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "GET, OPTIONS");
}

export async function onRequestGet(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  try {
    const parsedUrl = new URL(request.url);
    const forceRefresh = parsedUrl.searchParams.get("refresh") === "1";
    const store = createCfMediaStore(env);
    const usage = await getCloudinaryUsage({ store, env, forceRefresh });
    return jsonResponse({ success: true, usage }, 200, { "Cache-Control": "no-store" }, request, env);
  } catch (err: any) {
    return errorResponse(
      err?.message || "Failed to load Cloudinary usage.",
      502,
      undefined,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  }
}
