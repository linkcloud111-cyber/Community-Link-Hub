import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import { firestoreAddDoc, firestoreDeleteDoc, firestoreGetDoc, firestoreSetDoc } from "../email-change/_firestore";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";
import { deleteMediaAssetAuthorized, type MediaStoreAdapter } from "../../../src/server/media-core";

function createCfMediaStore(env: Env): MediaStoreAdapter {
  return {
    getDoc: (path) => firestoreGetDoc(path, env),
    setDoc: (path, data, merge = true) => firestoreSetDoc(path, data, env, merge),
    deleteDoc: (path) => firestoreDeleteDoc(path, env),
    addDoc: (collectionPath, data) => firestoreAddDoc(collectionPath, data, env),
  };
}

export async function onRequestOptions(context?: { request?: Request; env?: Env }): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS");
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  const authHeader = request.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return errorResponse("Authentication required.", 401, undefined, { "Cache-Control": "no-store" }, request, env);
  }

  let uid: string;
  let isWebmaster = false;
  try {
    const decoded = await verifyFirebaseIdToken(token, env);
    uid = decoded.uid;
    if (isConfiguredServerWebmasterUid(uid, env)) {
      isWebmaster = true;
    } else {
      const wmDoc = await firestoreGetDoc(`webmaster/${encodeURIComponent(uid)}`, env).catch(() => null);
      isWebmaster = Boolean(wmDoc && wmDoc.active !== false);
    }
  } catch {
    return errorResponse("Invalid or expired authentication token.", 401, undefined, { "Cache-Control": "no-store" }, request, env);
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload.", 400, undefined, {}, request, env);
  }

  const store = createCfMediaStore(env);
  const result = await deleteMediaAssetAuthorized({
    store,
    env,
    publicIdOrUrl: String(body?.publicId || body?.url || ""),
    uid,
    isWebmaster,
    groupId: typeof body?.groupId === "string" ? body.groupId : undefined,
  });

  if (!result.ok) {
    return errorResponse(result.error, result.status, undefined, { "Cache-Control": "no-store" }, request, env);
  }

  return jsonResponse(
    { success: true, result: result.result, skipped: result.skipped, publicId: result.publicId },
    200,
    { "Cache-Control": "no-store" },
    request,
    env
  );
}
