import type { IncomingMessage, ServerResponse } from "http";
import { getFirestore } from "firebase-admin/firestore";
import { getFirebaseAdminApp, verifyWebmasterToken } from "./admin-api";
import { createNodeMailStore } from "./mail-store-node";
import {
  constantTimeEqualStrings,
  getMailStatusSummary,
  listManagedEmailTemplates,
  processEmailRetryQueue,
  resetManagedEmailTemplate,
  retrySingleMailLog,
  saveManagedEmailTemplate,
  sendWebmasterTestEmail,
  verifyAndProcessEmailWebhook,
} from "../lib/mail-core";
import { EMAIL_TEMPLATE_VARS, isValidEmailTemplateKey } from "../lib/email-design";
import { buildCorsHeaders } from "../lib/cors-config";
import { resolveWebmasterActorEmail } from "../lib/webmaster-config";

function sendJson(res: ServerResponse, data: any, status = 200, req?: IncomingMessage) {
  const effectiveReq = req || (res as any).req;
  const cors = buildCorsHeaders({
    requestOrigin: typeof effectiveReq?.headers?.origin === "string" ? effectiveReq.headers.origin : undefined,
    requestUrl: effectiveReq?.url,
    env: process.env as any,
    methods: "GET, POST, PUT, DELETE, OPTIONS",
    allowHeaders:
      "Content-Type, Authorization, X-Cron-Secret, svix-id, svix-timestamp, svix-signature, X-Mailjet-Signature",
  });
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  for (const [k, v] of Object.entries(cors)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(data));
}

function readRawBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => resolve(body));
  });
}

export async function handleEmailWebhookRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Database service unavailable." }, 503, req);
    return;
  }
  const rawBody = await readRawBody(req);
  const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    headers[k.toLowerCase()] = Array.isArray(v) ? v[0] : v;
  }

  const store = createNodeMailStore(getFirestore(app));
  const result = await verifyAndProcessEmailWebhook({
    store,
    env: process.env as any,
    rawBody,
    headers,
    providerHint: parsedUrl.searchParams.get("provider"),
    queryToken: parsedUrl.searchParams.get("token"),
  });

  if (!result.ok) {
    sendJson(res, { success: false, error: result.error || "Webhook verification failed." }, result.statusCode || 401, req);
    return;
  }
  sendJson(res, { success: true, processed: result.processed, duplicates: result.duplicates }, 200, req);
}

export async function handleAdminMailStatusRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, { error: "Method not allowed. Use GET." }, 405, req);
    return;
  }
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error || "Unauthorized" }, authResult.statusCode || 401, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Database service unavailable." }, 503, req);
    return;
  }
  const store = createNodeMailStore(getFirestore(app));
  const summary = await getMailStatusSummary(store, process.env as any, authResult.uid);
  res.setHeader("Cache-Control", "no-store");
  sendJson(res, { success: true, ...summary, timestamp: new Date().toISOString() }, 200, req);
}

export async function handleAdminMailTestRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error || "Unauthorized" }, authResult.statusCode || 401, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Database service unavailable." }, 503, req);
    return;
  }
  const rawBody = await readRawBody(req);
  let body: any = {};
  try {
    body = JSON.parse(rawBody || "{}");
  } catch {
    body = {};
  }
  const templateKey = isValidEmailTemplateKey(body?.templateKey) ? body.templateKey : undefined;

  const firestore = getFirestore(app);
  const store = createNodeMailStore(firestore);
  const actorUid = authResult.uid || "webmaster";
  const actorEmail = resolveWebmasterActorEmail(authResult.email);

  const outcome = await sendWebmasterTestEmail(
    store,
    process.env as any,
    actorUid,
    authResult.email || actorEmail,
    templateKey
  );

  await firestore
    .collection("audit_logs")
    .add({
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
    })
    .catch(() => {});

  if (!outcome.ok) {
    sendJson(
      res,
      {
        success: false,
        error: outcome.error || "Test email failed.",
        dailySent: outcome.dailySent,
        dailyLimit: outcome.dailyLimit,
        result: outcome.result,
      },
      outcome.statusCode || 400,
      req
    );
    return;
  }
  sendJson(
    res,
    {
      success: true,
      dailySent: outcome.dailySent,
      dailyLimit: outcome.dailyLimit,
      result: outcome.result,
    },
    200,
    req
  );
}

export async function handleAdminMailRetryRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const cronSecretHeader = (
    (Array.isArray(req.headers["x-cron-secret"])
      ? req.headers["x-cron-secret"][0]
      : req.headers["x-cron-secret"]) || ""
  ).trim();
  const authHeader = (req.headers.authorization || "").trim();
  const envCronSecret = (process.env.CRON_SECRET || process.env.CLEANUP_CRON_SECRET || "").trim();

  let authorizedByCron = false;
  if (cronSecretHeader) {
    if (!envCronSecret || !constantTimeEqualStrings(cronSecretHeader, envCronSecret)) {
      sendJson(res, { error: "Unauthorized: Invalid Cron secret." }, 401, req);
      return;
    }
    authorizedByCron = true;
  } else if (
    envCronSecret &&
    authHeader.startsWith("Bearer ") &&
    constantTimeEqualStrings(authHeader.slice(7).trim(), envCronSecret)
  ) {
    authorizedByCron = true;
  }

  if (!authorizedByCron) {
    const authResult = await verifyWebmasterToken(req);
    if (!authResult.valid) {
      sendJson(res, { error: authResult.error || "Unauthorized" }, authResult.statusCode || 401, req);
      return;
    }
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Database service unavailable." }, 503, req);
    return;
  }
  const rawBody = await readRawBody(req);
  let body: any = {};
  try {
    body = JSON.parse(rawBody || "{}");
  } catch {
    body = {};
  }

  const store = createNodeMailStore(getFirestore(app));
  const mailLogId = typeof body?.mailLogId === "string" ? body.mailLogId.trim() : "";

  if (mailLogId) {
    const resSingle = await retrySingleMailLog(store, process.env as any, mailLogId);
    if (!resSingle.ok) {
      sendJson(
        res,
        { success: false, error: resSingle.error || "Retry failed.", result: resSingle.result },
        resSingle.statusCode || 400,
        req
      );
      return;
    }
    sendJson(res, { success: true, mode: "single", mailLogId, result: resSingle.result }, 200, req);
    return;
  }

  const summary = await processEmailRetryQueue(store, process.env as any, 25);
  sendJson(res, { success: true, mode: "queue", ...summary }, 200, req);
}

export async function handleAdminEmailTemplatesRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error || "Unauthorized" }, authResult.statusCode || 401, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Database service unavailable." }, 503, req);
    return;
  }
  const store = createNodeMailStore(getFirestore(app));
  const actorUid = authResult.uid || "webmaster";
  const actorEmail = resolveWebmasterActorEmail(authResult.email);

  if (req.method === "GET") {
    const data = await listManagedEmailTemplates(store);
    res.setHeader("Cache-Control", "no-store");
    sendJson(
      res,
      {
        success: true,
        templates: data.templates,
        brand: data.brand,
        variables: EMAIL_TEMPLATE_VARS,
        timestamp: new Date().toISOString(),
      },
      200,
      req
    );
    return;
  }

  const rawBody = await readRawBody(req);
  let body: any = {};
  try {
    body = JSON.parse(rawBody || "{}");
  } catch {
    body = {};
  }

  if (req.method === "POST" || req.method === "PUT") {
    const outcome = await saveManagedEmailTemplate(store, {
      key: typeof body?.key === "string" ? body.key : "",
      subject: typeof body?.subject === "string" ? body.subject : undefined,
      body: typeof body?.body === "string" ? body.body : undefined,
      enabled: typeof body?.enabled === "boolean" ? body.enabled : undefined,
      actorUid,
      actorEmail,
    });
    if (!outcome.ok) {
      sendJson(
        res,
        { success: false, error: outcome.error || "Validation failed.", errors: outcome.errors },
        outcome.statusCode || 400,
        req
      );
      return;
    }
    sendJson(res, { success: true, template: outcome.template, timestamp: new Date().toISOString() }, 200, req);
    return;
  }

  if (req.method === "DELETE") {
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    const key = (parsedUrl.searchParams.get("key") || body?.key || "").trim();
    const outcome = await resetManagedEmailTemplate(store, { key, actorUid, actorEmail });
    if (!outcome.ok) {
      sendJson(res, { success: false, error: outcome.error || "Reset failed." }, outcome.statusCode || 400, req);
      return;
    }
    sendJson(res, { success: true, template: outcome.template, timestamp: new Date().toISOString() }, 200, req);
    return;
  }

  sendJson(res, { error: "Method not allowed." }, 405, req);
}

