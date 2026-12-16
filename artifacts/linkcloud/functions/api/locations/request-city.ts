import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import { firestoreAddDoc, firestoreDeleteDoc, firestoreGetDoc, firestoreSetDoc } from "../email-change/_firestore";
import { submitCityRequest, type LocationStoreAdapter } from "../../../src/server/locations-core";

function createCfLocationStore(env: Env): LocationStoreAdapter {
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
  let email: string | null = null;
  const authHeader = request.headers.get("Authorization") || "";
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const decoded = await verifyFirebaseIdToken(token, env);
        uid = decoded.uid;
        email = decoded.email || null;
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

  const store = createCfLocationStore(env);
  const result = await submitCityRequest({
    store,
    state: body.state,
    district: body.district,
    cityName: body.cityName,
    uid,
    email,
    clientIp: getClientIp(request),
  });

  if (!result.ok) {
    const extra: Record<string, string> = { "Cache-Control": "no-store" };
    if (result.retryAfter) extra["Retry-After"] = String(result.retryAfter);
    return errorResponse(result.error, result.status, result.code, extra, request, env);
  }

  return jsonResponse(
    { success: true, id: result.id, duplicate: result.duplicate, message: result.message },
    result.duplicate ? 200 : 201,
    { "Cache-Control": "no-store" },
    request,
    env
  );
}
