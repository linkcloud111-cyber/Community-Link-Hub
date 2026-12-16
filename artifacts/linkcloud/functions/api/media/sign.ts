import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import { firestoreAddDoc, firestoreDeleteDoc, firestoreGetDoc, firestoreSetDoc } from "../email-change/_firestore";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";
import { signMediaUpload, type MediaStoreAdapter } from "../../../src/server/media-core";

function createCfMediaStore(env: Env): MediaStoreAdapter {
  return {
    getDoc: (path) => firestoreGetDoc(path, env),
    setDoc: (path, data, merge = true) => firestoreSetDoc(path, data, env, merge),
    deleteDoc: (path) => firestoreDeleteDoc(path, env),
    addDoc: (collectionPath, data) => firestoreAddDoc(collectionPath, data, env),
  };
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get("CF-Connecting-IP");
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const xff = request.headers.get("X-Forwarded-For");
  if (xff && xff.trim()) return xff.split(",")[0].trim();
  return "local";
}

export async function onRequestOptions(context?: { request?: Request; env?: Env }): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS");
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  const { request, env } = context;

  let uid: string | null = null;
  let isWebmaster = false;
  const authHeader = request.headers.get("Authorization") || "";
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) {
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
    }
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload.", 400, undefined, {}, request, env);
  }

  const store = createCfMediaStore(env);
  const result = await signMediaUpload({
    store,
    env,
    kind: String(body?.kind || "group_logo"),
    contentType: typeof body?.contentType === "string" ? body.contentType : undefined,
    fileSize: body?.fileSize !== undefined ? Number(body.fileSize) : undefined,
    uid,
    isWebmaster,
    clientIp: getClientIp(request),
    turnstileToken: typeof body?.turnstileToken === "string" ? body.turnstileToken : undefined,
  });

  if (!result.ok) {
    const extra: Record<string, string> = { "Cache-Control": "no-store" };
    if (result.retryAfter) extra["Retry-After"] = String(result.retryAfter);
    return errorResponse(
      result.error,
      result.status,
      { code: result.code, ...(result.retryAfter ? { retryAfter: result.retryAfter } : {}) },
      extra,
      request,
      env
    );
  }

  return jsonResponse({ success: true, ...result.data }, 200, { "Cache-Control": "no-store" }, request, env);
}
