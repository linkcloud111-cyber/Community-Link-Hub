import { corsPreflightResponse, jsonResponse, errorResponse, type Env } from "../email-change/_common";
import { firestoreGetDoc, firestoreRunQueryField } from "../email-change/_firestore";
import { createCfMailStore } from "../_mail-store";
import { requireWebmasterAuth } from "./_admin-common";
import { resolveWebmasterActorEmail } from "../../../src/lib/webmaster-config";
import {
  ALL_EMAIL_EVENTS,
  EVENT_TO_MANAGED_TEMPLATE_KEY,
  buildTransactionalEmail,
  isForcedEmailEvent,
  isValidTransactionalEmailEvent,
  type TransactionalEmailEvent,
} from "../../../src/lib/email-templates";
import { sendMail } from "../../../src/lib/mail-core";

export async function onRequest(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  if (request.method === "OPTIONS") {
    return corsPreflightResponse(request, env, "POST, OPTIONS");
  }
  if (request.method !== "POST") {
    return errorResponse("Method not allowed. Use POST.", 405, undefined, {}, request, env);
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
      400,
      undefined,
      {},
      request,
      env
    );
  }

  const event: TransactionalEmailEvent = rawEvent;
  const uid = typeof body?.uid === "string" ? body.uid.trim() : "";
  const explicitTo = typeof body?.to === "string" ? body.to.trim() : "";

  if (!uid && !explicitTo) {
    return errorResponse("Either recipient uid or email address (to) is required.", 400, undefined, {}, request, env);
  }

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

  const appUrl =
    env.APP_URL ||
    env.SITE_URL ||
    env.VITE_APP_URL ||
    "https://community-link-hub.pages.dev";

  const managedKey = EVENT_TO_MANAGED_TEMPLATE_KEY[event];
  const [templateOverride, siteSettings] = await Promise.all([
    managedKey ? firestoreGetDoc(`emailTemplates/${managedKey}`, env).catch(() => null) : Promise.resolve(null),
    firestoreGetDoc("settings/site", env).catch(() => null),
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

  const store = createCfMailStore(env);
  const result = await sendMail(store, env, {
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
    return jsonResponse(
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
      {},
      request,
      env
    );
  }

  if (!result.sent) {
    if (result.queued) {
      return jsonResponse(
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
        {},
        request,
        env
      );
    }
    return errorResponse(
      result.errorSummary || "Failed to send transactional email.",
      502,
      { event, sent: false, skipped: false, mailLogId: result.mailLogId, provider: result.provider },
      {},
      request,
      env
    );
  }

  return jsonResponse(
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
    {},
    request,
    env
  );
}
