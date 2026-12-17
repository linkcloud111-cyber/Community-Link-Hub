import { DEFAULT_APP_URL } from "./auth-policy";
import {
  EMAIL_TEMPLATE_DEFS_BY_KEY,
  type EmailTemplateKey,
  type EmailUserContext,
} from "./email-design";
import { maskEmailAddress, resolveAndRenderManagedTemplate } from "./email-templates";
import {
  sendMail,
  type MailEnvBindings,
  type MailStoreAdapter,
  type SendMailInput,
  type SendMailResult,
} from "./mail-core";

export interface DispatchManagedTemplateEmailOpts {
  store: MailStoreAdapter;
  env: MailEnvBindings;
  key: EmailTemplateKey;
  event: SendMailInput["event"];
  to: string;
  user: EmailUserContext;
  extra?: Record<string, string | boolean | number | undefined | null>;
  uid?: string | null;
  actorUid?: string;
  actorEmail?: string;
  userData?: Record<string, any> | null;
  idempotencyKey?: string;
  appUrl?: string;
  isForced?: boolean;
  critical?: boolean;
  skipQueueInsert?: boolean;
  maxAttempts?: number;
}

export async function dispatchManagedTemplateEmail(
  opts: DispatchManagedTemplateEmailOpts
): Promise<SendMailResult> {
  const recipient = String(opts.to || "").trim();
  if (!recipient || !recipient.includes("@")) {
    return {
      success: true,
      sent: false,
      skipped: true,
      status: "skipped",
      provider: "off",
      mailLogId: "",
      reason: "no_recipient_email",
    };
  }

  const resolvedAppUrl =
    opts.appUrl ||
    opts.env.APP_URL ||
    opts.env.SITE_URL ||
    opts.env.VITE_APP_URL ||
    DEFAULT_APP_URL;

  const resolvedName =
    (opts.user.fullName || opts.user.name || opts.user.displayName || "").trim() ||
    "LinkCloud Member";
  const resolvedUsername =
    (opts.user.username || opts.userData?.username || "").trim();

  const rendered = await resolveAndRenderManagedTemplate(opts.store, {
    key: opts.key,
    user: {
      fullName: resolvedName,
      name: resolvedName,
      displayName: resolvedName,
      username: resolvedUsername || undefined,
      accountUid: opts.user.accountUid || opts.userData?.accountUid || opts.uid || "",
      uid: opts.user.uid || opts.uid || "",
      email: opts.user.email || recipient,
      phone: opts.user.phone || "",
      createdAt: opts.user.createdAt,
      status: opts.user.status || opts.userData?.status,
      phoneVerified: opts.user.phoneVerified ?? opts.userData?.phoneVerified,
    },
    extra: opts.extra,
    appUrl: resolvedAppUrl,
  });

  if (!rendered.enabled) {
    const defName = EMAIL_TEMPLATE_DEFS_BY_KEY[opts.key]?.name || opts.key;
    const reasonText = `Notification "${defName}" is turned off by the Webmaster. Email not sent.`;
    const nowIso = new Date().toISOString();
    await opts.store
      .addDoc("mail_logs", {
        event: opts.event,
        templateKey: opts.key,
        toMasked: maskEmailAddress(recipient),
        toEmail: recipient.toLowerCase(),
        uid: opts.uid ?? null,
        subject: rendered.subject || defName,
        status: "disabled",
        reason: reasonText,
        attempts: 0,
        actorUid: opts.actorUid || "system",
        actorEmail: opts.actorEmail || "",
        idempotencyKey: opts.idempotencyKey || null,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .catch(() => {});

    return {
      success: true,
      sent: false,
      skipped: true,
      status: "disabled" as any,
      provider: "off",
      mailLogId: "",
      reason: reasonText,
    };
  }

  return sendMail(opts.store, opts.env, {
    event: opts.event,
    to: recipient,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    uid: opts.uid ?? null,
    recipientName: resolvedName,
    actorUid: opts.actorUid || "system",
    actorEmail: opts.actorEmail || "",
    isForced: opts.isForced ?? true,
    critical: opts.critical ?? true,
    userData: opts.userData,
    idempotencyKey: opts.idempotencyKey,
    skipQueueInsert: opts.skipQueueInsert,
    maxAttempts: opts.maxAttempts,
  });
}
