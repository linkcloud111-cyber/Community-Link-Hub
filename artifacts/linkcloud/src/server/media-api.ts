import type { IncomingMessage, ServerResponse } from "http";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getFirebaseAdminApp, verifyWebmasterToken } from "./admin-api";
import { buildCorsHeaders } from "../lib/cors-config";
import {
  deleteMediaAssetAuthorized,
  getCloudinaryUsage,
  signMediaUpload,
  type MediaStoreAdapter,
} from "./media-core";
import { isConfiguredServerWebmasterUid } from "../lib/webmaster-config";

function createNodeMediaStore(firestore: any): MediaStoreAdapter {
  return {
    async getDoc(path: string) {
      const snap = await firestore.doc(path).get();
      return snap.exists ? (snap.data() as Record<string, any>) : null;
    },
    async setDoc(path: string, data: Record<string, any>, merge = true) {
      await firestore.doc(path).set(data, { merge });
    },
    async deleteDoc(path: string) {
      await firestore.doc(path).delete();
    },
    async addDoc(collectionPath: string, data: Record<string, any>) {
      const ref = await firestore.collection(collectionPath).add(data);
      return ref.id;
    },
  };
}

function sendJson(res: ServerResponse, data: any, status = 200, req?: IncomingMessage, extraHeaders?: Record<string, string>) {
  const effectiveReq = req || (res as any).req;
  const cors = buildCorsHeaders({
    requestOrigin: typeof effectiveReq?.headers?.origin === "string" ? effectiveReq.headers.origin : undefined,
    requestUrl: effectiveReq?.url,
    env: process.env as any,
    methods: "GET, POST, OPTIONS",
    allowHeaders: "Content-Type, Authorization",
  });
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  for (const [k, v] of Object.entries(cors)) res.setHeader(k, v);
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v);
  }
  res.end(JSON.stringify(data));
}

function readJsonBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve(null);
      }
    });
  });
}

function getClientIp(req: IncomingMessage): string {
  const cf = req.headers["cf-connecting-ip"];
  if (typeof cf === "string" && cf.trim()) return cf.trim();
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) return xff.split(",")[0].trim();
  return req.socket?.remoteAddress || "local";
}

async function resolveOptionalCaller(req: IncomingMessage, app: any): Promise<{ uid: string | null; isWebmaster: boolean; invalidToken?: boolean }> {
  const authHeader = String(req.headers.authorization || "");
  if (!authHeader.startsWith("Bearer ")) {
    return { uid: null, isWebmaster: false };
  }
  const token = authHeader.slice(7).trim();
  if (!token) return { uid: null, isWebmaster: false };
  try {
    const decoded = await getAuth(app).verifyIdToken(token);
    const uid = decoded.uid;
    if (isConfiguredServerWebmasterUid(uid, process.env as any)) {
      return { uid, isWebmaster: true };
    }
    const firestore = getFirestore(app);
    const wmSnap = await firestore.doc(`webmaster/${uid}`).get();
    const isWebmaster = Boolean(wmSnap.exists && wmSnap.data()?.active !== false);
    return { uid, isWebmaster };
  } catch {
    return { uid: null, isWebmaster: false, invalidToken: true };
  }
}

export async function handleMediaSignRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "OPTIONS") return sendJson(res, {}, 204, req);
  if (req.method !== "POST") return sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);

  const app = getFirebaseAdminApp();
  if (!app) return sendJson(res, { error: "Database service unavailable." }, 503, req);

  const caller = await resolveOptionalCaller(req, app);
  if (caller.invalidToken) {
    return sendJson(res, { error: "Invalid or expired authentication token." }, 401, req);
  }

  const body = await readJsonBody(req);
  if (!body || typeof body !== "object") {
    return sendJson(res, { error: "Invalid JSON payload." }, 400, req);
  }

  const store = createNodeMediaStore(getFirestore(app));
  const result = await signMediaUpload({
    store,
    env: process.env as any,
    kind: String(body.kind || "group_logo"),
    contentType: typeof body.contentType === "string" ? body.contentType : undefined,
    fileSize: body.fileSize !== undefined ? Number(body.fileSize) : undefined,
    uid: caller.uid,
    isWebmaster: caller.isWebmaster,
    clientIp: getClientIp(req),
    turnstileToken: typeof body.turnstileToken === "string" ? body.turnstileToken : undefined,
  });

  if (!result.ok) {
    const extra: Record<string, string> = { "Cache-Control": "no-store" };
    if (result.retryAfter) extra["Retry-After"] = String(result.retryAfter);
    return sendJson(
      res,
      { success: false, code: result.code, error: result.error, retryAfter: result.retryAfter },
      result.status,
      req,
      extra
    );
  }

  return sendJson(res, { success: true, ...result.data }, 200, req, { "Cache-Control": "no-store" });
}

export async function handleMediaDeleteRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "OPTIONS") return sendJson(res, {}, 204, req);
  if (req.method !== "POST") return sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);

  const app = getFirebaseAdminApp();
  if (!app) return sendJson(res, { error: "Database service unavailable." }, 503, req);

  const caller = await resolveOptionalCaller(req, app);
  if (!caller.uid) {
    return sendJson(res, { error: "Authentication required." }, 401, req);
  }

  const body = await readJsonBody(req);
  if (!body || typeof body !== "object") {
    return sendJson(res, { error: "Invalid JSON payload." }, 400, req);
  }

  const store = createNodeMediaStore(getFirestore(app));
  const result = await deleteMediaAssetAuthorized({
    store,
    env: process.env as any,
    publicIdOrUrl: String(body.publicId || body.url || ""),
    uid: caller.uid,
    isWebmaster: caller.isWebmaster,
    groupId: typeof body.groupId === "string" ? body.groupId : undefined,
  });

  if (!result.ok) {
    return sendJson(res, { success: false, error: result.error }, result.status, req, { "Cache-Control": "no-store" });
  }
  return sendJson(res, { success: true, result: result.result, skipped: result.skipped, publicId: result.publicId }, 200, req, { "Cache-Control": "no-store" });
}

export async function handleMediaUsageRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "OPTIONS") return sendJson(res, {}, 204, req);
  if (req.method !== "GET") return sendJson(res, { error: "Method not allowed. Use GET." }, 405, req);

  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    return sendJson(res, { error: authResult.error || "Unauthorized" }, authResult.statusCode || 401, req);
  }

  const app = getFirebaseAdminApp();
  if (!app) return sendJson(res, { error: "Database service unavailable." }, 503, req);

  try {
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    const forceRefresh = parsedUrl.searchParams.get("refresh") === "1";
    const store = createNodeMediaStore(getFirestore(app));
    const usage = await getCloudinaryUsage({ store, env: process.env as any, forceRefresh });
    return sendJson(res, { success: true, usage }, 200, req, { "Cache-Control": "no-store" });
  } catch (err: any) {
    return sendJson(res, { success: false, error: err?.message || "Failed to fetch Cloudinary usage." }, 502, req, { "Cache-Control": "no-store" });
  }
}
