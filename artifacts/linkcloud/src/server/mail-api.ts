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
} from "../lib/mail-core";
import {
  MAIL_WEBHOOK_MAX_BODY_BYTES,
  listEmailSuppressions,
  listMailEventsForLog,
  processEmailWebhookRequest,
  removeEmailSuppression,
  type WebhookHttpResponse,
  type WebhookProviderMode,
} from "../lib/mail-webhook-core";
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
      "Content-Type, Authorization, X-Cron-Secret",
  });
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  for (const [k, v] of Object.entries(cors)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(data));
}

function sendWebhookResponse(res: ServerResponse, outcome: WebhookHttpResponse) {
  // Strictly zero CORS headers on webhook responses.
  res.writeHead(outcome.status, outcome.headers);
  res.end(JSON.stringify(outcome.body));
}

function readRawBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(""));
  });
}

function readBoundedNodeBody(
  req: IncomingMessage,
  maxBytes: number
): Promise<{ rawBody: string; byteLength: number; tooLarge: boolean }> {
  const clRaw = req.headers["content-length"];
  const clStr = Array.isArray(clRaw) ? clRaw[0] : clRaw;
  if (typeof clStr === "string" && clStr.trim() !== "") {
    const declared = Number(clStr);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return Promise.resolve({ rawBody: "", byteLength: declared, tooLarge: true });
    }
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    const finish = (result: { rawBody: string; byteLength: number; tooLarge: boolean }) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    req.on("data", (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.byteLength;
      if (total > maxBytes) {
        req.pause();
        finish({ rawBody: "", byteLength: total, tooLarge: true });
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => {
      finish({
        rawBody: Buffer.concat(chunks).toString("utf8"),
        byteLength: total,
        tooLarge: false,
      });
    });
    req.on("error", () => {
      finish({ rawBody: "", byteLength: total, tooLarge: false });
    });
  });
}

async function dispatchNodeWebhook(
  req: IncomingMessage,
  res: ServerResponse,
  providerMode: WebhookProviderMode
) {
  const method = String(req.method || "").toUpperCase();
  if (method !== "POST") {
    sendWebhookResponse(res, {
      status: 405,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        Allow: "POST",
      },
      body: { error: "Method not allowed" },
    });
    return;
  }

  const bodyState = await readBoundedNodeBody(req, MAIL_WEBHOOK_MAX_BODY_BYTES);
  let queryProviderHint: string | null = null;
  let queryToken: string | null = null;
  try {
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    queryProviderHint = parsedUrl.searchParams.get("provider");
    queryToken = parsedUrl.searchParams.get("token");
  } catch {
    sendWebhookResponse(res, {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
      body: { error: "Unauthorized" },
    });
    return;
  }

  const outcome = await processEmailWebhookRequest({
    method,
    providerMode,
    env: process.env as any,
    headers: req.headers,
    queryProviderHint,
    queryToken,
    rawBody: bodyState.rawBody,
    bodyByteLength: bodyState.byteLength,
    bodyTooLarge: bodyState.tooLarge,
    // Resolved lazily AFTER method, size, auth, and schema checks succeed.
    getStore: () => {
      const app = getFirebaseAdminApp();
      return app ? createNodeMailStore(getFirestore(app)) : null;
    },
  });

  sendWebhookResponse(res, outcome);
}

export async function handleResendWebhookRequest(req: IncomingMessage, res: ServerResponse) {
  return dispatchNodeWebhook(req, res, "resend");
}

export async function handleMailjetWebhookRequest(req: IncomingMessage, res: ServerResponse) {
  return dispatchNodeWebhook(req, res, "mailjet");
}

export async function handleEmailWebhookRequest(req: IncomingMessage, res: ServerResponse) {
  return dispatchNodeWebhook(req, res, "auto");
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

export async function handleAdminMailEventsRequest(req: IncomingMessage, res: ServerResponse) {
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
  let mailLogId = "";
  try {
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    mailLogId = (parsedUrl.searchParams.get("mailLogId") || "").trim();
  } catch {
    sendJson(res, { error: "Invalid request URL." }, 400, req);
    return;
  }
  try {
    const store = createNodeMailStore(getFirestore(app));
    const outcome = await listMailEventsForLog(store, mailLogId);
    if (!outcome.ok) {
      sendJson(res, { success: false, error: outcome.error || "Invalid mailLogId." }, outcome.statusCode || 400, req);
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    sendJson(
      res,
      {
        success: true,
        mailLogId,
        events: outcome.events || [],
        timestamp: new Date().toISOString(),
      },
      200,
      req
    );
  } catch {
    sendJson(res, { error: "Failed to load mail event timeline." }, 500, req);
  }
}

export async function handleAdminMailSuppressionsRequest(req: IncomingMessage, res: ServerResponse) {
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

  if (req.method === "GET") {
    try {
      const suppressions = await listEmailSuppressions(store);
      res.setHeader("Cache-Control", "no-store");
      sendJson(
        res,
        {
          success: true,
          suppressions,
          timestamp: new Date().toISOString(),
        },
        200,
        req
      );
    } catch {
      sendJson(res, { error: "Failed to load email suppressions." }, 500, req);
    }
    return;
  }

  if (req.method === "DELETE") {
    let emailHash = "";
    try {
      const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
      emailHash = (
        parsedUrl.searchParams.get("hash") ||
        parsedUrl.searchParams.get("emailHash") ||
        ""
      ).trim();
    } catch {
      emailHash = "";
    }
    if (!emailHash) {
      const rawBody = await readRawBody(req);
      try {
        const body: any = JSON.parse(rawBody || "{}");
        if (typeof body?.emailHash === "string") emailHash = body.emailHash.trim();
        else if (typeof body?.hash === "string") emailHash = body.hash.trim();
      } catch {
        emailHash = "";
      }
    }
    try {
      const outcome = await removeEmailSuppression(store, {
        emailHash,
        actorUid: authResult.uid || "webmaster",
        actorEmail: resolveWebmasterActorEmail(authResult.email),
      });
      if (!outcome.ok) {
        sendJson(res, { success: false, error: outcome.error || "Failed to remove suppression." }, outcome.statusCode || 400, req);
        return;
      }
      res.setHeader("Cache-Control", "no-store");
      sendJson(
        res,
        {
          success: true,
          emailHash: outcome.emailHash,
          timestamp: new Date().toISOString(),
        },
        200,
        req
      );
    } catch {
      sendJson(res, { error: "Failed to remove email suppression." }, 500, req);
    }
    return;
  }

  sendJson(res, { error: "Method not allowed." }, 405, req);
}

