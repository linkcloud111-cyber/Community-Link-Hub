import { jsonResponse, errorResponse, type Env } from "../email-change/_common";
import { firestoreAddDoc, firestoreGetDoc, firestoreRunQueryField } from "../email-change/_firestore";
import { requireWebmasterAuth } from "./_admin-common";
import { resolveWebmasterActorEmail } from "../../../src/lib/webmaster-config";
import {
  ALL_EMAIL_EVENTS,
  buildTransactionalEmail,
  isForcedEmailEvent,
  isValidTransactionalEmailEvent,
  maskEmailAddress,
  sendResendEmailWithRetry,
  type TransactionalEmailEvent,
} from "../../../src/lib/email-templates";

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

export async function onRequest(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  if (request.method === "OPTIONS") {
    return jsonResponse({}, 204);
  }
  if (request.method !== "POST") {
    return errorResponse("Method not allowed. Use POST.", 405);
  }

  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const rawEvent = body?.event;
  if (!isValidTransactionalEmailEvent(rawEvent)) {
    return errorResponse(
      `Invalid event type. Supported events: ${ALL_EMAIL_EVENTS.join(", ")}`,
      400
    );
  }

  const event: TransactionalEmailEvent = rawEvent;
  const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
  const explicitTo = typeof body?.to === "string" ? body.to.trim() : "";

  if (!uid && !explicitTo) {
    return errorResponse("Either recipient uid or email address (to) is required.", 400);
  }

  const nowIso = new Date().toISOString();
  const actorUid = auth.uid || "webmaster";
  const actorEmail = resolveWebmasterActorEmail(auth.email);
  const isForced = isForcedEmailEvent(event);

  let userData: Record<string, any> | null = null;
  let recipientEmail = explicitTo;
  let recipientName = typeof body?.recipientName === "string" ? body.recipientName.trim() : "";

  try {
    if (uid) {
      const userDoc = await firestoreGetDoc(`users/${uid}`, env);
      if (userDoc) {
        userData = userDoc;
        if (!recipientEmail && typeof userDoc.email === "string") {
          recipientEmail = userDoc.email.trim();
        }
        if (!recipientName && typeof userDoc.displayName === "string") {
          recipientName = userDoc.displayName.trim();
        }
      }
    } else if (explicitTo) {
      const matches = await firestoreRunQueryField(
        "users",
        "email",
        "EQUAL",
        explicitTo.toLowerCase(),
        env,
        1
      ).catch(() => []);
      if (matches.length > 0) {
        userData = matches[0];
        if (!recipientName && typeof userData.displayName === "string") {
          recipientName = userData.displayName.trim();
        }
      }
    }
  } catch (lookupErr: any) {
    console.warn("[CF Mail Notify] User lookup warning:", lookupErr?.message || lookupErr);
  }

  const writeMailLog = async (entry: Record<string, any>) => {
    try {
      await firestoreAddDoc(
        "mail_logs",
        {
          event,
          uid: uid || null,
          recipientMasked: recipientEmail ? maskEmailAddress(recipientEmail) : "",
          isForced,
          actorUid,
          actorEmail,
          createdAt: nowIso,
          ...entry,
        },
        env
      );
    } catch (logErr: any) {
      console.warn("[CF Mail Notify] Failed to write /mail_logs:", logErr?.message || logErr);
    }
  };

  const optOutReason = shouldSkipOptionalPreference(event, userData);
  if (optOutReason) {
    await writeMailLog({
      status: "skipped",
      reason: optOutReason,
    });
    return jsonResponse({
      success: true,
      sent: false,
      skipped: true,
      reason: optOutReason,
      event,
      isForced,
    });
  }

  if (!recipientEmail || !recipientEmail.includes("@")) {
    await writeMailLog({
      status: "skipped",
      reason: "no_recipient_email",
    });
    return jsonResponse({
      success: true,
      sent: false,
      skipped: true,
      reason: "no_recipient_email",
      event,
      isForced,
    });
  }

  const apiKey = env.RESEND_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    await writeMailLog({
      status: "skipped",
      reason: "not_configured",
    });
    return jsonResponse({
      success: true,
      sent: false,
      skipped: true,
      reason: "not_configured",
      event,
      isForced,
    });
  }

  const appUrl =
    env.APP_URL ||
    env.SITE_URL ||
    env.VITE_APP_URL ||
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
      env.RESEND_FROM_EMAIL ||
      env.MAIL_FROM ||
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
    return jsonResponse({
      success: true,
      sent: false,
      skipped: true,
      reason: result.reason || "skipped",
      event,
      isForced,
    });
  }

  if (!result.sent) {
    await writeMailLog({
      status: "failed",
      reason: "provider_error",
      errorSummary: result.errorSummary || "Delivery failed",
      statusCode: result.statusCode || 502,
    });
    return errorResponse(
      result.errorSummary || "Failed to send transactional email.",
      502,
      { event, sent: false, skipped: false }
    );
  }

  await writeMailLog({
    status: "sent",
    reason: "delivered",
    resendId: result.id || null,
  });

  return jsonResponse({
    success: true,
    sent: true,
    skipped: false,
    id: result.id || null,
    event,
    isForced,
  });
}
