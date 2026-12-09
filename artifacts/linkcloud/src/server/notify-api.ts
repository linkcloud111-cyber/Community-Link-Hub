import type { IncomingMessage, ServerResponse } from "http";
import { getFirestore } from "firebase-admin/firestore";
import { getFirebaseAdminApp, verifyWebmasterToken } from "./admin-api";
import { resolveWebmasterActorEmail } from "../lib/webmaster-config";
import { buildCorsHeaders } from "../lib/cors-config";
import {
  ALL_EMAIL_EVENTS,
  buildTransactionalEmail,
  isForcedEmailEvent,
  isValidTransactionalEmailEvent,
  maskEmailAddress,
  sendResendEmailWithRetry,
  type TransactionalEmailEvent,
} from "../lib/email-templates";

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

function shouldSkipOptionalPreference(
  event: TransactionalEmailEvent,
  userData: Record<string, any> | null
): string | null {
  if (!userData || isForcedEmailEvent(event)) return null;
  if (userData.emailAlerts === false) {
    return "user_opted_out_email_alerts";
  }
  if (
    (event === "group_approved" || event === "group_changes_requested") &&
    userData.groupApprovalAlerts === false
  ) {
    return "user_opted_out_group_alerts";
  }
  return null;
}

/**
 * POST /api/admin/notify-user
 * Dispatches transactional notification emails via Resend with preference gating,
 * idempotency key, single 5xx retry, graceful not_configured fallback, and /mail_logs auditing.
 */
export async function handleAdminNotifyUserRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405);
    return;
  }

  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error || "Unauthorized" }, authResult.statusCode || 401);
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
      400
    );
    return;
  }

  const event: TransactionalEmailEvent = rawEvent;
  const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
  const explicitTo = typeof body?.to === "string" ? body.to.trim() : "";

  if (!uid && !explicitTo) {
    sendJson(res, { error: "Either recipient uid or email address (to) is required." }, 400);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Database service unavailable." }, 503);
    return;
  }

  const firestore = getFirestore(app);
  const nowIso = new Date().toISOString();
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

  const writeMailLog = async (entry: Record<string, any>) => {
    try {
      await firestore.collection("mail_logs").add({
        event,
        uid: uid || null,
        recipientMasked: recipientEmail ? maskEmailAddress(recipientEmail) : "",
        isForced,
        actorUid,
        actorEmail,
        createdAt: nowIso,
        ...entry,
      });
    } catch (logErr: any) {
      console.warn("[Mail Notify] Failed to write /mail_logs:", logErr?.message || logErr);
    }
  };

  // Check optional user preferences
  const optOutReason = shouldSkipOptionalPreference(event, userData);
  if (optOutReason) {
    await writeMailLog({
      status: "skipped",
      reason: optOutReason,
    });
    sendJson(res, {
      success: true,
      sent: false,
      skipped: true,
      reason: optOutReason,
      event,
      isForced,
    });
    return;
  }

  if (!recipientEmail || !recipientEmail.includes("@")) {
    await writeMailLog({
      status: "skipped",
      reason: "no_recipient_email",
    });
    sendJson(res, {
      success: true,
      sent: false,
      skipped: true,
      reason: "no_recipient_email",
      event,
      isForced,
    });
    return;
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    await writeMailLog({
      status: "skipped",
      reason: "not_configured",
    });
    sendJson(res, {
      success: true,
      sent: false,
      skipped: true,
      reason: "not_configured",
      event,
      isForced,
    });
    return;
  }

  const appUrl =
    process.env.APP_URL ||
    process.env.SITE_URL ||
    process.env.VITE_APP_URL ||
    "https://community-link-hub.pages.dev";

  const built = buildTransactionalEmail({
    event,
    recipientName,
    groupName: typeof body?.groupName === "string" ? body.groupName : undefined,
    reason: typeof body?.reason === "string" ? body.reason : undefined,
    suspendedUntil: typeof body?.suspendedUntil === "string" ? body.suspendedUntil : null,
    subject: typeof body?.subject === "string" ? body.subject : undefined,
    replyMessage: typeof body?.replyMessage === "string" ? body.replyMessage : undefined,
    announcementTitle: typeof body?.announcementTitle === "string" ? body.announcementTitle : undefined,
    announcementMessage:
      typeof body?.announcementMessage === "string" ? body.announcementMessage : undefined,
    appUrl,
  });

  const callerKey =
    typeof body?.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
  const idempotencyKey =
    callerKey ||
    `lc-${event}-${uid || maskEmailAddress(recipientEmail)}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;

  const result = await sendResendEmailWithRetry({
    apiKey,
    from:
      process.env.RESEND_FROM_EMAIL ||
      process.env.MAIL_FROM ||
      "LinkCloud Security <noreply@resend.dev>",
    to: recipientEmail,
    subject: built.subject,
    html: built.html,
    text: built.text,
    idempotencyKey,
  });

  if (result.skipped) {
    await writeMailLog({
      status: "skipped",
      reason: result.reason || "skipped",
    });
    sendJson(res, {
      success: true,
      sent: false,
      skipped: true,
      reason: result.reason || "skipped",
      event,
      isForced,
    });
    return;
  }

  if (!result.sent) {
    await writeMailLog({
      status: "failed",
      reason: "provider_error",
      errorSummary: result.errorSummary || "Delivery failed",
      statusCode: result.statusCode || 502,
    });
    sendJson(
      res,
      {
        success: false,
        sent: false,
        skipped: false,
        error: result.errorSummary || "Failed to send transactional email.",
        event,
      },
      502
    );
    return;
  }

  await writeMailLog({
    status: "sent",
    reason: "delivered",
    resendId: result.id || null,
  });

  sendJson(res, {
    success: true,
    sent: true,
    skipped: false,
    id: result.id || null,
    event,
    isForced,
  });
}
