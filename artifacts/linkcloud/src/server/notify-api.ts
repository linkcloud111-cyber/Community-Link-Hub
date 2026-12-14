import type { IncomingMessage, ServerResponse } from "http";
import { getFirestore } from "firebase-admin/firestore";
import { getFirebaseAdminApp, verifyWebmasterToken } from "./admin-api";
import { createNodeMailStore } from "./mail-store-node";
import { resolveWebmasterActorEmail } from "../lib/webmaster-config";
import { buildCorsHeaders } from "../lib/cors-config";
import {
  ALL_EMAIL_EVENTS,
  EVENT_TO_MANAGED_TEMPLATE_KEY,
  buildTransactionalEmail,
  isForcedEmailEvent,
  isValidTransactionalEmailEvent,
  type TransactionalEmailEvent,
} from "../lib/email-templates";
import { sendMail } from "../lib/mail-core";

function sendJson(res: ServerResponse, data: any, status = 200, req?: IncomingMessage) {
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
  for (const [k, v] of Object.entries(cors)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(data));
}

function parseBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        resolve({});
      }
    });
  });
}

/**
 * POST /api/admin/notify-user
 * Dispatches transactional notification emails via unified mail-core (single configured provider,
 * preference gating, atomic quota tracking, +15m retry queue, and /mail_logs auditing).
 */
export async function handleAdminNotifyUserRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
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

  const body = await parseBody(req);
  const rawEvent = body?.event;
  if (!isValidTransactionalEmailEvent(rawEvent)) {
    sendJson(
      res,
      {
        error: `Invalid event type. Supported events: ${ALL_EMAIL_EVENTS.join(", ")}`,
      },
      400,
      req
    );
    return;
  }

  const event: TransactionalEmailEvent = rawEvent;
  const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
  const explicitTo = typeof body?.to === "string" ? body.to.trim() : "";

  if (!uid && !explicitTo) {
    sendJson(res, { error: "Either recipient uid or email address (to) is required." }, 400, req);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Database service unavailable." }, 503, req);
    return;
  }

  const firestore = getFirestore(app);
  const actorUid = authResult.uid || "webmaster";
  const actorEmail = resolveWebmasterActorEmail(authResult.email);
  const isForced = isForcedEmailEvent(event);

  let userData: Record<string, any> | null = null;
  let recipientEmail = explicitTo;
  let recipientName = typeof body?.recipientName === "string" ? body.recipientName.trim() : "";

  try {
    if (uid) {
      const userSnap = await firestore.collection("users").doc(uid).get();
      if (userSnap.exists) {
        userData = userSnap.data() || {};
        if (!recipientEmail && typeof userData.email === "string") {
          recipientEmail = userData.email.trim();
        }
        if (!recipientName && typeof userData.displayName === "string") {
          recipientName = userData.displayName.trim();
        }
      }
    } else if (explicitTo) {
      const byEmail = await firestore
        .collection("users")
        .where("email", "==", explicitTo.toLowerCase())
        .limit(1)
        .get()
        .catch(() => null);
      if (byEmail && !byEmail.empty) {
        userData = byEmail.docs[0].data() || {};
        if (!recipientName && typeof userData.displayName === "string") {
          recipientName = userData.displayName.trim();
        }
      }
    }
  } catch (lookupErr: any) {
    console.warn("[Mail Notify] User lookup warning:", lookupErr?.message || lookupErr);
  }

  const appUrl =
    process.env.APP_URL ||
    process.env.SITE_URL ||
    process.env.VITE_APP_URL ||
    "https://community-link-hub.pages.dev";

  const store = createNodeMailStore(firestore);
  const managedKey = EVENT_TO_MANAGED_TEMPLATE_KEY[event];
  const [templateOverride, siteSettings] = await Promise.all([
    managedKey ? store.getDoc(`emailTemplates/${managedKey}`).catch(() => null) : Promise.resolve(null),
    store.getDoc("settings/site").catch(() => null),
  ]);

  const built = buildTransactionalEmail({
    event,
    recipientName,
    recipientEmail,
    recipientPhone: typeof userData?.phone === "string" ? userData.phone : undefined,
    recipientUid: uid || (typeof userData?.uid === "string" ? userData.uid : undefined),
    recipientAccountUid: typeof userData?.accountUid === "string" ? userData.accountUid : undefined,
    groupName: typeof body?.groupName === "string" ? body.groupName : undefined,
    reason: typeof body?.reason === "string" ? body.reason : undefined,
    suspendedUntil: typeof body?.suspendedUntil === "string" ? body.suspendedUntil : null,
    suspensionDuration: typeof body?.suspensionDuration === "string" ? body.suspensionDuration : undefined,
    violatedPolicy: typeof body?.violatedPolicy === "string" ? body.violatedPolicy : undefined,
    decisionId: typeof body?.decisionId === "string" ? body.decisionId : undefined,
    appealReference: typeof body?.appealReference === "string" ? body.appealReference : undefined,
    requestId: typeof body?.requestId === "string" ? body.requestId : undefined,
    requestDate: typeof body?.requestDate === "string" ? body.requestDate : undefined,
    approvedBy: typeof body?.approvedBy === "string" ? body.approvedBy : undefined,
    reviewedBy: typeof body?.reviewedBy === "string" ? body.reviewedBy : undefined,
    nextSteps: typeof body?.nextSteps === "string" ? body.nextSteps : undefined,
    subject: typeof body?.subject === "string" ? body.subject : undefined,
    replyMessage: typeof body?.replyMessage === "string" ? body.replyMessage : undefined,
    announcementTitle: typeof body?.announcementTitle === "string" ? body.announcementTitle : undefined,
    announcementMessage:
      typeof body?.announcementMessage === "string" ? body.announcementMessage : undefined,
    appUrl,
    brand: {
      siteName: typeof siteSettings?.siteName === "string" ? siteSettings.siteName : undefined,
      siteTagline: typeof siteSettings?.siteTagline === "string" ? siteSettings.siteTagline : undefined,
      supportEmail:
        (typeof siteSettings?.supportEmail === "string" && siteSettings.supportEmail.trim()) ||
        (typeof siteSettings?.officialContactEmail === "string" && siteSettings.officialContactEmail.trim()) ||
        undefined,
      appUrl,
    },
    templateOverride: templateOverride as any,
  });
  const result = await sendMail(store, process.env as any, {
    event,
    to: recipientEmail,
    subject: built.subject,
    html: built.html,
    text: built.text,
    uid: uid || null,
    recipientName,
    actorUid,
    actorEmail,
    isForced,
    critical: isForced,
    userData,
    idempotencyKey: typeof body?.idempotencyKey === "string" ? body.idempotencyKey.trim() : undefined,
  });

  if (result.skipped) {
    sendJson(
      res,
      {
        success: true,
        sent: false,
        skipped: true,
        status: result.status,
        reason: result.reason || "skipped",
        provider: result.provider,
        mailLogId: result.mailLogId,
        event,
        isForced,
      },
      200,
      req
    );
    return;
  }

  if (!result.sent) {
    if (result.queued) {
      sendJson(
        res,
        {
          success: true,
          sent: false,
          skipped: false,
          queued: true,
          status: result.status,
          reason: result.reason,
          nextRetryAt: result.nextRetryAt,
          provider: result.provider,
          mailLogId: result.mailLogId,
          event,
          isForced,
        },
        202,
        req
      );
      return;
    }
    sendJson(
      res,
      {
        success: false,
        sent: false,
        skipped: false,
        error: result.errorSummary || "Failed to send transactional email.",
        provider: result.provider,
        mailLogId: result.mailLogId,
        event,
      },
      502,
      req
    );
    return;
  }

  sendJson(
    res,
    {
      success: true,
      sent: true,
      skipped: false,
      status: result.status,
      provider: result.provider,
      mailLogId: result.mailLogId,
      id: result.id || null,
      event,
      isForced,
    },
    200,
    req
  );
}
