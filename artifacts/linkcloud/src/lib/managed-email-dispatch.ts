import { DEFAULT_APP_URL } from "./auth-policy";
import type { EmailTemplateKey, EmailUserContext } from "./email-design";
import { resolveAndRenderManagedTemplate } from "./email-templates";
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
      reason: "no_recipient_email",
    };
  }

  const resolvedAppUrl =
    opts.appUrl ||
    opts.env.APP_URL ||
    opts.env.SITE_URL ||
    opts.env.VITE_APP_URL ||
    DEFAULT_APP_URL;

  const rendered = await resolveAndRenderManagedTemplate(opts.store, {
    key: opts.key,
    user: {
      fullName: opts.user.fullName || "LinkCloud Member",
      accountUid: opts.user.accountUid || opts.uid || "",
      email: opts.user.email || recipient,
      phone: opts.user.phone || "",
      createdAt: opts.user.createdAt,
    },
    extra: opts.extra,
    appUrl: resolvedAppUrl,
  });

  if (!rendered.enabled) {
    return {
      success: true,
      sent: false,
      skipped: true,
      status: "skipped",
      reason: "template_disabled",
    };
  }

  return sendMail(opts.store, opts.env, {
    event: opts.event,
    to: recipient,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    uid: opts.uid ?? null,
    recipientName: opts.user.fullName,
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
