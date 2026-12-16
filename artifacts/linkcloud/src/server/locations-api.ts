import type { IncomingMessage, ServerResponse } from "http";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getFirebaseAdminApp } from "./admin-api";
import { buildCorsHeaders } from "../lib/cors-config";
import { submitCityRequest, type LocationStoreAdapter } from "./locations-core";

function createNodeLocationStore(firestore: any): LocationStoreAdapter {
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
    methods: "POST, OPTIONS",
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

export async function handleLocationRequestCity(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "OPTIONS") return sendJson(res, {}, 204, req);
  if (req.method !== "POST") return sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);

  const app = getFirebaseAdminApp();
  if (!app) return sendJson(res, { error: "Database service unavailable." }, 503, req);

  let uid: string | null = null;
  let email: string | null = null;
  const authHeader = String(req.headers.authorization || "");
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const decoded = await getAuth(app).verifyIdToken(token);
        uid = decoded.uid;
        email = decoded.email || null;
      } catch {
        return sendJson(res, { error: "Invalid or expired authentication token." }, 401, req);
      }
    }
  }

  const body = await readJsonBody(req);
  if (!body || typeof body !== "object") {
    return sendJson(res, { error: "Invalid JSON payload." }, 400, req);
  }

  const store = createNodeLocationStore(getFirestore(app));
  const result = await submitCityRequest({
    store,
    state: body.state,
    district: body.district,
    cityName: body.cityName,
    uid,
    email,
    clientIp: getClientIp(req),
  });

  if (!result.ok) {
    const extra: Record<string, string> = { "Cache-Control": "no-store" };
    if (result.retryAfter) extra["Retry-After"] = String(result.retryAfter);
    return sendJson(res, { success: false, code: result.code, error: result.error }, result.status, req, extra);
  }

  return sendJson(
    res,
    { success: true, id: result.id, duplicate: result.duplicate, message: result.message },
    result.duplicate ? 200 : 201,
    req,
    { "Cache-Control": "no-store" }
  );
}
