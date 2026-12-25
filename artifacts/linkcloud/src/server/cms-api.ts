import type { IncomingMessage, ServerResponse } from "http";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getFirebaseAdminApp, verifyWebmasterToken } from "./admin-api";
import { resolveWebmasterActorEmail } from "../lib/webmaster-config";
import { buildCorsHeaders } from "../lib/cors-config";
import { invalidateNodeSeoCaches } from "./seo-endpoints";
import {
  handleAdminCmsAutoSeed,
  handleAdminCmsRefresh,
  handleAdminCreateFaq,
  handleAdminCreateHelpArticle,
  handleAdminDeleteCmsPage,
  handleAdminDeleteFaq,
  handleAdminDeleteHelpArticle,
  handleAdminFillMissingFaqTranslations,
  handleAdminGetCmsPages,
  handleAdminGetCmsVersions,
  handleAdminGetLegalOwnerFacts,
  handleAdminListFaqs,
  handleAdminListHelpArticles,
  handleAdminPublishCmsPage,
  handleAdminRestoreCmsVersion,
  handleAdminRestoreMissingDefaultFaqs,
  handleAdminRestoreMissingDefaultHelpArticles,
  handleAdminSaveCmsDraft,
  handleAdminSaveLegalOwnerFacts,
  handleAdminUnpublishCmsPage,
  handleAdminUpdateFaq,
  handleAdminUpdateHelpArticle,
  handlePublicGetCmsPage,
  handlePublicGetFaqs,
  handlePublicGetHelpArticles,
  type CmsAuditEntry,
  type CmsAuthActor,
  type CmsStorageAdapter,
  type HelpViewerRole,
} from "./cms-core";

export type VerifyWebmasterFn = (
  req: IncomingMessage
) => Promise<{
  valid: boolean;
  uid?: string;
  email?: string;
  error?: string;
  statusCode?: number;
}>;

function sendJson(res: ServerResponse, data: any, status = 200, req?: IncomingMessage) {
  const effectiveReq = req || (res as any).req;
  const cors = buildCorsHeaders({
    requestOrigin: typeof effectiveReq?.headers?.origin === "string" ? effectiveReq.headers.origin : undefined,
    requestUrl: effectiveReq?.url,
    env: process.env as any,
    methods: "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    allowHeaders: "Content-Type, Authorization",
  });
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  for (const [k, v] of Object.entries(cors)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(data));
}

function sendCmsError(res: ServerResponse, err: any, fallbackMessage: string) {
  const code = Number(err?.code);
  const msg = String(err?.message || err || "");
  const isQuota =
    code === 8 || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("Quota exceeded");
  if (isQuota) {
    return sendJson(
      res,
      {
        success: false,
        error:
          "Firestore daily quota exceeded. Daily quota resets tomorrow; please try again later or check your Firebase Spark/Blaze plan.",
      },
      503
    );
  }
  return sendJson(res, { success: false, error: err?.message || fallbackMessage }, 500);
}

function parseBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        resolve(null);
      }
    });
  });
}

function parseQuery(req: IncomingMessage): URLSearchParams {
  const rawUrl = req.url || "/";
  const idx = rawUrl.indexOf("?");
  return new URLSearchParams(idx >= 0 ? rawUrl.slice(idx + 1) : "");
}

async function resolveNodeHelpViewerRole(req: IncomingMessage): Promise<HelpViewerRole> {
  const rawAuth = req.headers.authorization;
  const authHeader = typeof rawAuth === "string" ? rawAuth : "";
  if (!authHeader.startsWith("Bearer ")) return "public";
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.split(".").length !== 3) return "public";

  const app = getFirebaseAdminApp();
  if (!app) return "public";

  let uid: string;
  try {
    const decoded = await getAuth(app).verifyIdToken(idToken);
    uid = decoded.uid;
  } catch {
    return "public";
  }

  try {
    const firestore = getFirestore(app);
    const webmasterSnap = await firestore.doc(`webmaster/${uid}`).get();
    if (webmasterSnap.exists) {
      const data = webmasterSnap.data() || {};
      const isActive = data.active !== false && (data.role === "webmaster" || !data.role);
      if (isActive) return "webmaster";
    }
    const userSnap = await firestore.doc(`users/${uid}`).get();
    if (userSnap.exists) {
      const data = userSnap.data() || {};
      if (data.role === "webmaster" && data.status === "active") {
        return "webmaster";
      }
    }
    return "member";
  } catch {
    return "member";
  }
}

export function createFirebaseAdminCmsAdapter(): CmsStorageAdapter | null {
  const app = getFirebaseAdminApp();
  if (!app) return null;
  const firestore = getFirestore(app);

  return {
    async getDoc(path: string) {
      const snap = await firestore.doc(path).get();
      if (!snap.exists) return null;
      return { id: snap.id, ...(snap.data() || {}) };
    },
    async setDoc(path: string, data: Record<string, any>, merge = true) {
      if (merge) {
        await firestore.doc(path).set(data, { merge: true });
      } else {
        await firestore.doc(path).set(data);
      }
    },
    async createDocIfAbsent(path: string, data: Record<string, any>) {
      try {
        await firestore.doc(path).create(data);
        return true;
      } catch (err: any) {
        const code = Number(err?.code);
        const msg = String(err?.message || "");
        if (code === 6 || msg.includes("ALREADY_EXISTS") || msg.includes("already exists")) {
          return false;
        }
        throw err;
      }
    },
    async deleteDoc(path: string) {
      await firestore.doc(path).delete();
    },
    async listCollection(collectionPath: string, limitCount = 200) {
      const snap = await firestore.collection(collectionPath).limit(limitCount).get();
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
    },
    async addAuditLog(entry: CmsAuditEntry) {
      const { auditId, ...docBody } = entry;
      if (auditId && /^[A-Za-z0-9_-]{1,160}$/.test(auditId)) {
        try {
          await firestore.doc(`audit_logs/${auditId}`).create(docBody);
        } catch (err: any) {
          const code = Number(err?.code);
          const msg = String(err?.message || "");
          if (code === 6 || msg.includes("ALREADY_EXISTS") || msg.includes("already exists")) {
            return;
          }
          throw err;
        }
        return;
      }
      await firestore.collection("audit_logs").add(docBody);
    },
  };
}

export interface CmsHttpRuntimeDeps {
  getStorage?: () => CmsStorageAdapter | null;
  verifyWebmaster?: VerifyWebmasterFn;
}

export function createCmsNodeHandlers(deps?: CmsHttpRuntimeDeps) {
  const resolveStorage = deps?.getStorage || createFirebaseAdminCmsAdapter;
  const verifyAuth = deps?.verifyWebmaster || verifyWebmasterToken;

  async function requireAdmin(
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<{ actor: CmsAuthActor; storage: CmsStorageAdapter } | null> {
    const authResult = await verifyAuth(req);
    if (!authResult.valid) {
      sendJson(
        res,
        { success: false, error: authResult.error || "Unauthorized" },
        authResult.statusCode || 401
      );
      return null;
    }
    const storage = resolveStorage();
    if (!storage) {
      sendJson(
        res,
        { success: false, error: "Firestore Admin service unavailable." },
        503
      );
      return null;
    }
    return {
      actor: {
        uid: authResult.uid || "webmaster",
        email: resolveWebmasterActorEmail(authResult.email),
      },
      storage,
    };
  }

  return {
    async handlePublicCmsPagesGet(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "GET") {
        return sendJson(res, { success: false, error: "Method not allowed. Use GET." }, 405);
      }
      const storage = resolveStorage();
      if (!storage) {
        return sendJson(res, { success: false, error: "CMS storage unavailable." }, 503);
      }
      try {
        const params = parseQuery(req);
        const result = await handlePublicGetCmsPage(storage, params.get("slug"), {
          includeDrafts: params.get("includeDrafts"),
          list: params.get("list"),
        });
        return sendJson(res, result.body, result.status);
      } catch (err: any) {
        return sendCmsError(res, err, "CMS read failed");
      }
    },

    async handlePublicFaqsGet(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "GET") {
        return sendJson(res, { success: false, error: "Method not allowed. Use GET." }, 405);
      }
      const storage = resolveStorage();
      if (!storage) {
        return sendJson(res, { success: false, error: "FAQ storage unavailable." }, 503);
      }
      try {
        const result = await handlePublicGetFaqs(storage);
        return sendJson(res, result.body, result.status);
      } catch (err: any) {
        return sendCmsError(res, err, "Failed to load FAQs");
      }
    },

    async handlePublicHelpArticlesGet(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "GET") {
        return sendJson(res, { success: false, error: "Method not allowed. Use GET." }, 405);
      }
      const storage = resolveStorage();
      if (!storage) {
        return sendJson(res, { success: false, error: "Help storage unavailable." }, 503);
      }
      try {
        const hasAuthHeader =
          typeof req.headers.authorization === "string" &&
          req.headers.authorization.trim().length > 0;
        const viewerRole = hasAuthHeader ? await resolveNodeHelpViewerRole(req) : "public";
        const result = await handlePublicGetHelpArticles(storage, viewerRole);
        if (hasAuthHeader) {
          res.setHeader("Cache-Control", "private, no-store");
          res.setHeader("Vary", "Authorization");
        }
        return sendJson(res, result.body, result.status, req);
      } catch (err: any) {
        return sendCmsError(res, err, "Failed to load Help Center articles");
      }
    },

    async handleAdminCmsPagesGet(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "GET") {
        return sendJson(res, { success: false, error: "Method not allowed. Use GET." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      try {
        const params = parseQuery(req);
        const result = await handleAdminGetCmsPages(ctx.storage, params.get("slug"));
        return sendJson(res, result.body, result.status);
      } catch (err: any) {
        return sendCmsError(res, err, "Failed to load CMS pages");
      }
    },

    async handleAdminCmsDraftSave(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "PUT" && req.method !== "POST") {
        return sendJson(res, { success: false, error: "Method not allowed. Use PUT or POST." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      const body = await parseBody(req);
      if (!body) {
        return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
      }
      try {
        const result = await handleAdminSaveCmsDraft(ctx.storage, ctx.actor, body);
        if (result.status >= 200 && result.status < 300) invalidateNodeSeoCaches();
        return sendJson(res, result.body, result.status);
      } catch (err: any) {
        return sendCmsError(res, err, "Failed to save draft");
      }
    },

    async handleAdminCmsPublish(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "POST") {
        return sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      const body = await parseBody(req);
      if (!body) {
        return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
      }
      try {
        const result = await handleAdminPublishCmsPage(ctx.storage, ctx.actor, body);
        if (result.status >= 200 && result.status < 300) invalidateNodeSeoCaches();
        return sendJson(res, result.body, result.status);
      } catch (err: any) {
        return sendCmsError(res, err, "Failed to publish page");
      }
    },

    async handleAdminCmsUnpublish(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "POST") {
        return sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      const body = await parseBody(req);
      if (!body) {
        return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
      }
      try {
        const result = await handleAdminUnpublishCmsPage(ctx.storage, ctx.actor, body);
        if (result.status >= 200 && result.status < 300) invalidateNodeSeoCaches();
        return sendJson(res, result.body, result.status);
      } catch (err: any) {
        return sendCmsError(res, err, "Failed to unpublish page");
      }
    },

    async handleAdminCmsDelete(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "DELETE" && req.method !== "POST") {
        return sendJson(res, { success: false, error: "Method not allowed. Use DELETE or POST." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      const params = parseQuery(req);
      const body = (await parseBody(req)) || {};
      const slug = body.slug || params.get("slug");
      const confirmDeletePublished =
        body.confirmDeletePublished === true ||
        params.get("confirmDeletePublished") === "true";
      try {
        const result = await handleAdminDeleteCmsPage(ctx.storage, ctx.actor, {
          slug,
          confirmDeletePublished,
        });
        if (result.status >= 200 && result.status < 300) invalidateNodeSeoCaches();
        return sendJson(res, result.body, result.status);
      } catch (err: any) {
        return sendCmsError(res, err, "Failed to delete page");
      }
    },

    async handleAdminCmsVersions(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "GET") {
        return sendJson(res, { success: false, error: "Method not allowed. Use GET." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      try {
        const params = parseQuery(req);
        const result = await handleAdminGetCmsVersions(ctx.storage, params.get("slug"));
        return sendJson(res, result.body, result.status);
      } catch (err: any) {
        return sendCmsError(res, err, "Failed to load versions");
      }
    },

    async handleAdminCmsRestore(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "POST") {
        return sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      const body = await parseBody(req);
      if (!body) {
        return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
      }
      try {
        const result = await handleAdminRestoreCmsVersion(ctx.storage, ctx.actor, body);
        return sendJson(res, result.body, result.status);
      } catch (err: any) {
        return sendCmsError(res, err, "Failed to restore version");
      }
    },

    async handleAdminCmsSeed(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "POST") {
        return sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      const body = (await parseBody(req)) || {};
      try {
        const result = await handleAdminCmsAutoSeed(ctx.storage, ctx.actor, body);
        return sendJson(res, result.body, result.status);
      } catch (err: any) {
        return sendCmsError(res, err, "Auto Seed failed");
      }
    },

    async handleAdminCmsRefresh(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      if (req.method !== "POST" && req.method !== "GET") {
        return sendJson(res, { success: false, error: "Method not allowed. Use POST or GET." }, 405);
      }
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      try {
        const result = await handleAdminCmsRefresh(ctx.storage, ctx.actor);
        return sendJson(res, result.body, result.status);
      } catch (err: any) {
        return sendCmsError(res, err, "Refresh failed");
      }
    },

    async handleAdminFaqs(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      try {
        if (req.method === "GET") {
          const result = await handleAdminListFaqs(ctx.storage, ctx.actor);
          return sendJson(res, result.body, result.status);
        }
        if (req.method === "POST") {
          const body = await parseBody(req);
          if (!body) return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
          const result =
            body?.action === "restore-missing-defaults"
              ? await handleAdminRestoreMissingDefaultFaqs(ctx.storage, ctx.actor)
              : body?.action === "fill-missing-translations"
              ? await handleAdminFillMissingFaqTranslations(ctx.storage, ctx.actor, body)
              : await handleAdminCreateFaq(ctx.storage, ctx.actor, body);
          return sendJson(res, result.body, result.status);
        }
        if (req.method === "PUT" || req.method === "PATCH") {
          const body = await parseBody(req);
          if (!body) return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
          const result = await handleAdminUpdateFaq(ctx.storage, ctx.actor, body);
          return sendJson(res, result.body, result.status);
        }
        if (req.method === "DELETE") {
          const params = parseQuery(req);
          const body = (await parseBody(req)) || {};
          const id = params.get("id") || body.id;
          const result = await handleAdminDeleteFaq(ctx.storage, ctx.actor, id);
          return sendJson(res, result.body, result.status);
        }
        return sendJson(res, { success: false, error: "Method not allowed." }, 405);
      } catch (err: any) {
        return sendCmsError(res, err, "FAQ request failed");
      }
    },

    async handleAdminHelpArticles(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      try {
        if (req.method === "GET") {
          const result = await handleAdminListHelpArticles(ctx.storage, ctx.actor);
          return sendJson(res, result.body, result.status, req);
        }
        if (req.method === "POST") {
          const body = await parseBody(req);
          if (!body) return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
          const result =
            body?.action === "restore-missing-defaults"
              ? await handleAdminRestoreMissingDefaultHelpArticles(ctx.storage, ctx.actor)
              : await handleAdminCreateHelpArticle(ctx.storage, ctx.actor, body);
          return sendJson(res, result.body, result.status);
        }
        if (req.method === "PUT" || req.method === "PATCH") {
          const body = await parseBody(req);
          if (!body) return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400);
          const result = await handleAdminUpdateHelpArticle(ctx.storage, ctx.actor, body);
          return sendJson(res, result.body, result.status);
        }
        if (req.method === "DELETE") {
          const params = parseQuery(req);
          const body = (await parseBody(req)) || {};
          const id = params.get("id") || body.id;
          const result = await handleAdminDeleteHelpArticle(ctx.storage, ctx.actor, id);
          return sendJson(res, result.body, result.status);
        }
        return sendJson(res, { success: false, error: "Method not allowed." }, 405);
      } catch (err: any) {
        return sendCmsError(res, err, "Help article request failed");
      }
    },

    async handleAdminLegalOwnerFacts(req: IncomingMessage, res: ServerResponse) {
      if (req.method === "OPTIONS") return sendJson(res, {}, 204);
      const ctx = await requireAdmin(req, res);
      if (!ctx) return;
      try {
        if (req.method === "GET") {
          const result = await handleAdminGetLegalOwnerFacts(ctx.storage);
          return sendJson(res, result.body, result.status, req);
        }
        if (req.method === "PUT" || req.method === "PATCH") {
          const body = await parseBody(req);
          if (!body) return sendJson(res, { success: false, error: "Invalid JSON payload." }, 400, req);
          const result = await handleAdminSaveLegalOwnerFacts(ctx.storage, ctx.actor, body);
          if (result.status >= 200 && result.status < 300) {
            invalidateNodeSeoCaches();
          }
          return sendJson(res, result.body, result.status, req);
        }
        return sendJson(res, { success: false, error: "Method not allowed." }, 405, req);
      } catch (err: any) {
        return sendCmsError(res, err, "Legal Owner Facts request failed");
      }
    },
  };
}

const defaultHandlers = createCmsNodeHandlers();

export const handlePublicCmsPagesGetRequest = defaultHandlers.handlePublicCmsPagesGet;
export const handlePublicFaqsGetRequest = defaultHandlers.handlePublicFaqsGet;
export const handlePublicHelpArticlesGetRequest = defaultHandlers.handlePublicHelpArticlesGet;
export const handleAdminCmsPagesGetRequest = defaultHandlers.handleAdminCmsPagesGet;
export const handleAdminCmsDraftSaveRequest = defaultHandlers.handleAdminCmsDraftSave;
export const handleAdminCmsPublishRequest = defaultHandlers.handleAdminCmsPublish;
export const handleAdminCmsUnpublishRequest = defaultHandlers.handleAdminCmsUnpublish;
export const handleAdminCmsDeleteRequest = defaultHandlers.handleAdminCmsDelete;
export const handleAdminCmsVersionsRequest = defaultHandlers.handleAdminCmsVersions;
export const handleAdminCmsRestoreRequest = defaultHandlers.handleAdminCmsRestore;
export const handleAdminCmsSeedRequest = defaultHandlers.handleAdminCmsSeed;
export const handleAdminCmsRefreshRequest = defaultHandlers.handleAdminCmsRefresh;
export const handleAdminFaqsRequest = defaultHandlers.handleAdminFaqs;
export const handleAdminHelpArticlesRequest = defaultHandlers.handleAdminHelpArticles;
export const handleAdminLegalOwnerFactsRequest = defaultHandlers.handleAdminLegalOwnerFacts;
