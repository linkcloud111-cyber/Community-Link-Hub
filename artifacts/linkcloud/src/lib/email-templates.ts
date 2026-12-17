import {
  EMAIL_TONE_STYLES,
  bodyTextToDesignHtml,
  escapeEmailHtml,
  formatEmailDateEnIn,
  formatEmailTimeIst,
  renderEmailDesignShell,
  renderEmailDesignTextFooter,
  renderManagedEmailTemplate,
  type EmailBrandOptions,
  type EmailDesignIcon,
  type EmailDesignTone,
  type EmailTemplateKey,
  type EmailTemplateRecord,
  type EmailUserContext,
} from "./email-design";
import { DEFAULT_APP_URL, TOKEN_TTL_MINUTES } from "./auth-policy";

export type ForcedEmailEvent =
  | "suspension"
  | "ban"
  | "reactivation"
  | "deletion_approved"
  | "deletion_rejected"
  | "group_rejected"
  | "group_hidden"
  | "group_deleted"
  | "account_deleted";

export type OptionalEmailEvent =
  | "group_submitted"
  | "group_approved"
  | "group_changes_requested"
  | "contact_reply"
  | "announcement_notice";

export type TransactionalEmailEvent = ForcedEmailEvent | OptionalEmailEvent;

export const FORCED_EMAIL_EVENTS: readonly ForcedEmailEvent[] = [
  "suspension",
  "ban",
  "reactivation",
  "deletion_approved",
  "deletion_rejected",
  "group_rejected",
  "group_hidden",
  "group_deleted",
  "account_deleted",
];

export const OPTIONAL_EMAIL_EVENTS: readonly OptionalEmailEvent[] = [
  "group_submitted",
  "group_approved",
  "group_changes_requested",
  "contact_reply",
  "announcement_notice",
];

export const ALL_EMAIL_EVENTS: readonly TransactionalEmailEvent[] = [
  ...FORCED_EMAIL_EVENTS,
  ...OPTIONAL_EMAIL_EVENTS,
];

const FORCED_SET = new Set<string>(FORCED_EMAIL_EVENTS);
const ALL_EVENTS_SET = new Set<string>(ALL_EMAIL_EVENTS);

export function isValidTransactionalEmailEvent(value: unknown): value is TransactionalEmailEvent {
  return typeof value === "string" && ALL_EVENTS_SET.has(value);
}

export function isForcedEmailEvent(event: TransactionalEmailEvent): boolean {
  return FORCED_SET.has(event);
}

export function escapeHtml(input: unknown): string {
  return escapeEmailHtml(input);
}

export function maskEmailAddress(email: string): string {
  const clean = String(email || "").trim();
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return clean ? "***" : "";
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export const EVENT_TO_MANAGED_TEMPLATE_KEY: Partial<Record<TransactionalEmailEvent, EmailTemplateKey>> = {
  suspension: "susp",
  ban: "ban",
  reactivation: "react",
  deletion_approved: "del",
  account_deleted: "del",
  deletion_rejected: "delrej",
};

export interface TransactionalEmailPayloadInput {
  event: TransactionalEmailEvent;
  recipientName?: string;
  recipientEmail?: string;
  recipientPhone?: string;
  recipientUid?: string;
  recipientUsername?: string;
  recipientAccountUid?: string;
  groupName?: string;
  reason?: string;
  suspendedUntil?: string | null;
  suspensionDuration?: string;
  violatedPolicy?: string;
  decisionId?: string;
  appealReference?: string;
  requestId?: string;
  requestDate?: string;
  approvedBy?: string;
  reviewedBy?: string;
  nextSteps?: string;
  subject?: string;
  replyMessage?: string;
  announcementTitle?: string;
  announcementMessage?: string;
  appUrl?: string;
  brand?: EmailBrandOptions;
  templateOverride?: Partial<EmailTemplateRecord> | null;
}

export interface BuiltTransactionalEmail {
  subject: string;
  html: string;
  text: string;
  isForced: boolean;
  templateDisabled?: boolean;
}

function renderCustomDesignEmail(opts: {
  tone: EmailDesignTone;
  icon: EmailDesignIcon;
  title: string;
  subtitle?: string;
  subject: string;
  bodyMarkdown: string;
  cta?: { label: string; url: string } | null;
  footerExtraNote?: string;
  appUrl: string;
  brand?: EmailBrandOptions;
}): { subject: string; html: string; text: string } {
  const tsMs = Date.now();
  const brand: EmailBrandOptions = {
    ...(opts.brand || {}),
    appUrl: opts.appUrl,
  };
  const bodyHtml = bodyTextToDesignHtml(opts.bodyMarkdown, opts.tone, {}, {}, tsMs);
  const html = renderEmailDesignShell({
    tone: opts.tone,
    icon: opts.icon,
    title: opts.title,
    subtitle: opts.subtitle || EMAIL_TONE_STYLES[opts.tone].label,
    bodyHtml,
    cta: opts.cta,
    footerExtraNote: opts.footerExtraNote,
    brand,
    tsMs,
  });
  const text = `${opts.bodyMarkdown.replace(/\n{3,}/g, "\n\n").trim()}${
    opts.cta ? `\n\n${opts.cta.label}: ${opts.cta.url}` : ""
  }${renderEmailDesignTextFooter(brand, tsMs)}`;

  return {
    subject: opts.subject,
    html,
    text,
  };
}

export function buildTransactionalEmail(input: TransactionalEmailPayloadInput): BuiltTransactionalEmail {
  const isForced = isForcedEmailEvent(input.event);
  const name = (input.recipientName || "").trim() || "Member";
  const groupName = (input.groupName || "").trim() || "your group listing";
  const reason = (input.reason || "").trim() || "Policy compliance review by LinkCloud Webmaster.";
  const appUrl = (input.appUrl || input.brand?.appUrl || "https://community-link-hub.pages.dev").replace(/\/+$/, "");
  const brand: EmailBrandOptions = {
    ...(input.brand || {}),
    appUrl,
  };

  const forcedNote =
    "This is an official LinkCloud account or moderation notice and is sent regardless of optional email alert preferences.";
  const optionalNote =
    "You received this email because transactional alerts are enabled in your LinkCloud dashboard settings.";

  const managedKey = EVENT_TO_MANAGED_TEMPLATE_KEY[input.event];
  if (managedKey) {
    const tsMs = Date.now();
    const userCtx: EmailUserContext = {
      fullName: name,
      name,
      email: input.recipientEmail || "",
      phone: input.recipientPhone || "",
      uid: input.recipientUid || "",
      username: input.recipientUsername || "",
      accountUid: input.recipientAccountUid || input.recipientUid || "Member",
      status: input.event === "suspension" ? "suspended" : input.event === "ban" ? "banned" : "active",
    };

    const reviewOrEndDate = input.suspendedUntil
      ? formatEmailDateEnIn(Date.parse(input.suspendedUntil) || tsMs)
      : "Indefinite (pending Webmaster review)";

    const extra: Record<string, string | boolean | number | undefined | null> = {
      suspensionReason: reason,
      suspensionDuration:
        input.suspensionDuration ||
        (input.suspendedUntil ? `Until ${reviewOrEndDate}` : "Indefinite (pending Webmaster review)"),
      reviewOrEndDate,
      banReason: reason,
      violatedPolicy: input.violatedPolicy || "Community Guidelines",
      decisionId: input.decisionId || `DEC-${tsMs.toString(36).toUpperCase().slice(-6)}`,
      appealReference: input.appealReference || `APL-${tsMs.toString(36).toUpperCase().slice(-6)}`,
      requestId: input.requestId || `DEL-${tsMs.toString(36).toUpperCase().slice(-6)}`,
      requestDate: input.requestDate || formatEmailDateEnIn(tsMs),
      approvedBy: input.approvedBy || "LinkCloud Webmaster",
      reviewedBy: input.reviewedBy || "LinkCloud Webmaster",
      rejectionReason: reason,
      nextSteps:
        input.nextSteps ||
        "You may submit a new request after resolving open items, or contact LinkCloud Support for clarification.",
    };

    const rendered = renderManagedEmailTemplate({
      key: managedKey,
      subject: input.templateOverride?.subject,
      body: input.templateOverride?.body,
      enabled: input.templateOverride?.enabled,
      user: userCtx,
      extra,
      brand,
      tsMs,
    });

    if (rendered.ok) {
      return {
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        isForced,
        templateDisabled: !rendered.enabled,
      };
    }
  }

  switch (input.event) {
    case "suspension": {
      const durationText = input.suspendedUntil
        ? `Until ${new Date(input.suspendedUntil).toUTCString()}`
        : "Indefinite (pending Webmaster review)";
      const rendered = renderCustomDesignEmail({
        tone: "warn",
        icon: "alert",
        title: "Your Account Has Been Suspended",
        subtitle: "Attention",
        subject: "LinkCloud Security Notice: Account Suspended",
        bodyMarkdown: `Dear ${name},\n\nYour LinkCloud account has been temporarily suspended by Webmaster moderation.\n\nSuspension Details:\n\n- Duration: ${durationText}\n- Reason: ${reason}\n\nImportant Notice\n\nWhile suspended, submissions and profile modifications are restricted. Do not create another account to bypass an active suspension.\n\nBest regards,\nLinkCloud Administration & Security Team\n${appUrl}\n\nThis is an automated account status notification.`,
        cta: { label: "Contact LinkCloud Support", url: `${appUrl}/contact` },
        footerExtraNote: forcedNote,
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }

    case "ban": {
      const rendered = renderCustomDesignEmail({
        tone: "err",
        icon: "x",
        title: "Your Account Has Been Permanently Banned",
        subtitle: "Restriction",
        subject: "LinkCloud Security Notice: Account Permanently Banned",
        bodyMarkdown: `Dear ${name},\n\nYour LinkCloud account has been permanently banned following an administrative review.\n\nBan Details:\n\n- Ban Type: Permanent\n- Reason: ${reason}\n- Current Status: Permanently Banned\n\nAppeal Information\n\nAccess to dashboard features and new submissions has been revoked. If you believe this decision was made in error, contact LinkCloud Support.\n\nBest regards,\nLinkCloud Administration & Security Team\n${appUrl}\n\nThis is an automated account status notification.`,
        cta: { label: "Contact Support for Appeal", url: `${appUrl}/contact` },
        footerExtraNote: forcedNote,
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }

    case "reactivation": {
      const rendered = renderCustomDesignEmail({
        tone: "ok",
        icon: "check",
        title: "Account Reactivated",
        subtitle: "Success",
        subject: "Good News! Your LinkCloud Account Has Been Reactivated",
        bodyMarkdown: `Dear ${name},\n\nYour LinkCloud account suspension has been removed and your account is active again.\n\nYou can now sign in and manage your community listings from your dashboard.\n\nBest regards,\nLinkCloud Administration Team\n${appUrl}\n\nThis is an automated account notification.`,
        cta: { label: "Sign in to LinkCloud", url: `${appUrl}/login` },
        footerExtraNote: forcedNote,
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }

    case "deletion_approved":
    case "account_deleted": {
      const rendered = renderCustomDesignEmail({
        tone: "neu",
        icon: "info",
        title: "Account Permanently Deleted",
        subtitle: "Confirmation",
        subject: "LinkCloud Notice: Account Deletion Completed",
        bodyMarkdown: `Dear ${name},\n\nYour LinkCloud account and associated authentication credentials have been permanently removed.\n\n${
          input.reason ? `Details:\n\n- Note: ${reason}\n\n` : ""
        }Important Information\n\nThank you for being a part of the LinkCloud community.\n\nBest regards,\nLinkCloud Administration Team\n${appUrl}\n\nThis is an automated account notification.`,
        footerExtraNote: forcedNote,
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }

    case "deletion_rejected": {
      const rendered = renderCustomDesignEmail({
        tone: "warn",
        icon: "alert",
        title: "Deletion Request Not Approved",
        subtitle: "Attention",
        subject: "LinkCloud Update: Account Deletion Request Rejected",
        bodyMarkdown: `Dear ${name},\n\nYour recent account deletion request was reviewed and rejected.\n\nReview Details:\n\n- Decision: Rejected\n- Rejection Reason: ${reason}\n\nWhat Can You Do Next?\n\nYour account remains active, and a 7-day cooldown applies before another deletion request can be submitted.\n\nBest regards,\nLinkCloud Administration Team\n${appUrl}\n\nThis is an automated account notification.`,
        cta: { label: "Contact LinkCloud Support", url: `${appUrl}/contact` },
        footerExtraNote: forcedNote,
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }

    case "group_rejected": {
      const rendered = renderCustomDesignEmail({
        tone: "err",
        icon: "x",
        title: "Community Listing Rejected",
        subtitle: "Restriction",
        subject: `LinkCloud Moderation: "${groupName}" Was Not Approved`,
        bodyMarkdown: `Dear ${name},\n\nYour community listing "${groupName}" was reviewed and could not be approved.\n\nModeration Details:\n\n- Listing Name: ${groupName}\n- Decision: Rejected\n- Reason: ${reason}\n\nImportant Notice\n\nYou can review your listing status in your LinkCloud dashboard.\n\nBest regards,\nLinkCloud Moderation Team\n${appUrl}\n\nThis is an automated moderation notification.`,
        cta: { label: "Open Dashboard", url: `${appUrl}/dashboard` },
        footerExtraNote: forcedNote,
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }

    case "group_hidden": {
      const rendered = renderCustomDesignEmail({
        tone: "warn",
        icon: "alert",
        title: "Community Listing Hidden",
        subtitle: "Attention",
        subject: `LinkCloud Moderation: "${groupName}" Hidden From Directory`,
        bodyMarkdown: `Dear ${name},\n\nYour community listing "${groupName}" has been hidden from the public LinkCloud directory.\n\nModeration Details:\n\n- Listing Name: ${groupName}\n- Visibility: Hidden\n- Reason: ${reason}\n\nWhat Should You Do Next?\n\nPlease address the issue above or contact Webmaster support to request reinstatement.\n\nBest regards,\nLinkCloud Moderation Team\n${appUrl}\n\nThis is an automated moderation notification.`,
        cta: { label: "Open Dashboard", url: `${appUrl}/dashboard` },
        footerExtraNote: forcedNote,
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }

    case "group_deleted": {
      const rendered = renderCustomDesignEmail({
        tone: "err",
        icon: "x",
        title: "Community Listing Permanently Removed",
        subtitle: "Restriction",
        subject: `LinkCloud Moderation: "${groupName}" Removed`,
        bodyMarkdown: `Dear ${name},\n\nYour community listing "${groupName}" has been permanently removed from LinkCloud.\n\nRemoval Details:\n\n- Listing Name: ${groupName}\n- Reason: ${reason}\n\nBest regards,\nLinkCloud Moderation Team\n${appUrl}\n\nThis is an automated moderation notification.`,
        footerExtraNote: forcedNote,
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }

    case "group_submitted": {
      const rendered = renderCustomDesignEmail({
        tone: "sec",
        icon: "info",
        title: "Community Listing Submitted for Review",
        subtitle: "Confirmation",
        subject: `LinkCloud: We Received "${groupName}" for Review`,
        bodyMarkdown: `Dear ${name},\n\nThank you for submitting "${groupName}" to the LinkCloud directory.\n\nSubmission Details:\n\n- Listing Name: ${groupName}\n- Status: Pending Review\n- Typical Review Time: 24–48 hours\n\nOur moderation team will notify you once review is complete.\n\nBest regards,\nLinkCloud Team\n${appUrl}\n\nThis is an automated notification.`,
        cta: { label: "Visit LinkCloud", url: appUrl },
        footerExtraNote:
          "You received this email because your address was provided on a LinkCloud community submission. Your email is never shown publicly.",
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }

    case "group_approved": {
      const rendered = renderCustomDesignEmail({
        tone: "ok",
        icon: "check",
        title: "Your Community Listing Is Published",
        subtitle: "Success",
        subject: `LinkCloud: "${groupName}" Is Now Live!`,
        bodyMarkdown: `Dear ${name},\n\nGreat news! Your community submission "${groupName}" has been approved and is now live in the public LinkCloud directory.\n\nListing Details:\n\n- Listing Name: ${groupName}\n- Status: Approved & Published\n\nBest regards,\nLinkCloud Team\n${appUrl}\n\nThis is an automated notification.`,
        cta: { label: "View in Dashboard", url: `${appUrl}/dashboard` },
        footerExtraNote: optionalNote,
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }

    case "group_changes_requested": {
      const msg = (input.reason || input.replyMessage || "").trim() || "Please review and update your group details.";
      const rendered = renderCustomDesignEmail({
        tone: "sec",
        icon: "info",
        title: "Updates Requested for Your Group",
        subtitle: "Attention",
        subject: `LinkCloud Review: Action Needed for "${groupName}"`,
        bodyMarkdown: `Dear ${name},\n\nOur moderation team reviewed "${groupName}" and requested updates before approval.\n\nRequested Changes\n\n${msg}\n\nSign in to your dashboard to edit and resubmit your listing.\n\nBest regards,\nLinkCloud Moderation Team\n${appUrl}\n\nThis is an automated moderation notification.`,
        cta: { label: "Edit Listing in Dashboard", url: `${appUrl}/dashboard` },
        footerExtraNote: optionalNote,
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }

    case "contact_reply": {
      const origSubject = (input.subject || "").trim() || "Your Inquiry";
      const replyBody = (input.replyMessage || input.reason || "").trim() || "Thank you for contacting LinkCloud.";
      const rendered = renderCustomDesignEmail({
        tone: "sec",
        icon: "mail",
        title: `Response to "${origSubject}"`,
        subtitle: "Webmaster Response",
        subject: `Re: ${origSubject} — LinkCloud Webmaster`,
        bodyMarkdown: `Dear ${name},\n\nThank you for reaching out to LinkCloud regarding "${origSubject}".\n\nWebmaster Response\n\n${replyBody}\n\nBest regards,\nLinkCloud Support Team\n${appUrl}\n\nThis is an automated response notification.`,
        cta: { label: "Visit LinkCloud", url: appUrl },
        footerExtraNote: optionalNote,
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }

    case "announcement_notice": {
      const annTitle = (input.announcementTitle || input.subject || "").trim() || "Important LinkCloud Update";
      const annMsg = (input.announcementMessage || input.replyMessage || input.reason || "").trim() || "";
      const rendered = renderCustomDesignEmail({
        tone: "sec",
        icon: "info",
        title: annTitle,
        subtitle: "Webmaster Notice",
        subject: `LinkCloud Notice: ${annTitle}`,
        bodyMarkdown: `Dear ${name},\n\nMessage Details\n\n${annMsg}\n\nBest regards,\nLinkCloud Administration Team\n${appUrl}\n\nThis is an automated notification.`,
        cta: { label: "Open LinkCloud", url: appUrl },
        footerExtraNote: optionalNote,
        appUrl,
        brand,
      });
      return { ...rendered, isForced };
    }
  }
}

export function buildEmailChangeVerificationEmail(opts: {
  verificationLink: string;
  newEmail: string;
  expiresInMinutes?: number;
  appUrl?: string;
  brand?: EmailBrandOptions;
}): { subject: string; html: string; text: string } {
  const expires = opts.expiresInMinutes ?? TOKEN_TTL_MINUTES;
  const appUrl = (opts.appUrl || opts.brand?.appUrl || DEFAULT_APP_URL).replace(/\/+$/, "");
  const safeNewEmail = escapeHtml(opts.newEmail);

  const bodyHtml = `<p style="margin:0 0 12px;font-weight:600;font-size:15px;color:#0f172a;">Hello,</p>
  <p style="margin:8px 0;font-size:14px;color:#1e293b;">We received a request to change your LinkCloud account email to <strong>${safeNewEmail}</strong>.</p>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:12px 0;">
    <tr>
      <td style="border-left:4px solid #a85d00;background-color:#fefce8;border-radius:0 8px 8px 0;padding:10px 14px;font-size:13px;color:#92400e;">
        <strong>This link is valid for ${expires} minutes only.</strong> Your email will not change until you open the link below. A newer link invalidates earlier links.
      </td>
    </tr>
  </table>`;

  const html = renderEmailDesignShell({
    tone: "sec",
    icon: "mail",
    title: "Verify Your New Email Address",
    subtitle: "Security",
    bodyHtml,
    cta: {
      label: "Confirm Email Change",
      url: opts.verificationLink,
    },
    footerExtraNote:
      "If you did not request this email change, ignore this message and review your account security immediately.",
    brand: { ...(opts.brand || {}), appUrl },
  });

  const text = `Hello,\n\nPlease confirm changing your LinkCloud account email to ${opts.newEmail} by visiting:\n${opts.verificationLink}\n\nThis link expires in ${expires} minutes.${renderEmailDesignTextFooter(
    { ...(opts.brand || {}), appUrl }
  )}`;

  return {
    subject: "Confirm your LinkCloud email change",
    html,
    text,
  };
}

export function buildAdminTestEmail(opts: {
  provider: string;
  actorEmail: string;
  appUrl?: string;
  brand?: EmailBrandOptions;
}): { subject: string; html: string; text: string } {
  const appUrl = (opts.appUrl || opts.brand?.appUrl || "https://community-link-hub.pages.dev").replace(/\/+$/, "");
  const providerLabel = opts.provider.toUpperCase();
  const tsMs = Date.now();
  const timestampIst = `${formatEmailDateEnIn(tsMs)}, ${formatEmailTimeIst(tsMs)}`;
  const maskedRecipient = maskEmailAddress(opts.actorEmail);

  const rendered = renderCustomDesignEmail({
    tone: "ok",
    icon: "check",
    title: "LinkCloud Test Email Verified",
    subtitle: "Success",
    subject: `[TEST] LinkCloud Email Delivery Check (${providerLabel})`,
    bodyMarkdown: `Dear Webmaster,\n\nThis automated [TEST] message confirms your active LinkCloud email provider is reachable and rendering with the unified design system.\n\nDiagnostic Details:\n\n- Provider: ${providerLabel}\n- Recipient: ${maskedRecipient}\n- Timestamp: ${timestampIst}\n\nBest regards,\nLinkCloud Mail Diagnostics\n${appUrl}\n\nThis is an automated diagnostic notification.`,
    cta: { label: "Open Email Settings", url: `${appUrl}/webmaster/settings?tab=email` },
    footerExtraNote:
      "Sent via Webmaster Settings -> Email. Test sends are restricted to the signed-in Webmaster address (max 3/day).",
    appUrl,
    brand: opts.brand,
  });

  return rendered;
}

export function buildTurnstileUnavailableAlertEmail(opts: {
  reason: string;
  appUrl?: string;
  brand?: EmailBrandOptions;
}): { subject: string; html: string; text: string } {
  const appUrl = (opts.appUrl || opts.brand?.appUrl || "https://community-link-hub.pages.dev").replace(/\/+$/, "");
  return renderCustomDesignEmail({
    tone: "warn",
    icon: "alert",
    title: "Public Visitor Submission Guard Triggered",
    subtitle: "Attention",
    subject: "[URGENT] LinkCloud Visitor Submissions Paused (Turnstile Unavailable)",
    bodyMarkdown: `Dear Webmaster,\n\nPublic quick-submit blocked a visitor request because Cloudflare Turnstile CAPTCHA verification is unavailable.\n\nDiagnostic Details:\n\n- Mode Affected: Public visitor submissions\n- Reason: ${opts.reason}\n\nWhat Should You Do Next?\n\nInspect Webmaster Settings -> System Toggles & Submissions and verify TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY bindings.\n\nBest regards,\nLinkCloud Security Monitor\n${appUrl}\n\nThis is an automated system alert (deduplicated 1 per 24 hours).`,
    cta: { label: "Inspect Readiness", url: `${appUrl}/webmaster/settings?tab=system` },
    footerExtraNote:
      "This critical alert is deduplicated to at most once per 24 hours. Signed-in member submissions remain operational.",
    appUrl,
    brand: opts.brand,
  });
}

/**
 * Resolves a managed template override (11 lifecycle keys) from a store/database
 * along with site branding (supportEmail / siteName / siteTagline) and renders
 * the final subject, HTML, and text output.
 */
export async function resolveAndRenderManagedTemplate(
  store: { getDoc: (path: string) => Promise<Record<string, any> | null> },
  opts: {
    key: EmailTemplateKey;
    user: EmailUserContext;
    extra?: Record<string, string | boolean | number | undefined | null>;
    appUrl?: string;
    tsMs?: number;
  }
): Promise<{
  ok: boolean;
  enabled: boolean;
  subject: string;
  html: string;
  text: string;
  error?: string;
}> {
  const [tplDoc, siteSettings] = await Promise.all([
    store.getDoc(`emailTemplates/${opts.key}`).catch(() => null),
    store.getDoc("settings/site").catch(() => null),
  ]);

  const brand: EmailBrandOptions = {
    siteName: typeof siteSettings?.siteName === "string" ? siteSettings.siteName : undefined,
    siteTagline: typeof siteSettings?.siteTagline === "string" ? siteSettings.siteTagline : undefined,
    supportEmail:
      (typeof siteSettings?.supportEmail === "string" && siteSettings.supportEmail.trim()) ||
      (typeof siteSettings?.officialContactEmail === "string" && siteSettings.officialContactEmail.trim()) ||
      undefined,
    appUrl: opts.appUrl,
  };

  const rendered = renderManagedEmailTemplate({
    key: opts.key,
    subject: typeof tplDoc?.subject === "string" ? tplDoc.subject : undefined,
    body: typeof tplDoc?.body === "string" ? tplDoc.body : undefined,
    enabled: typeof tplDoc?.enabled === "boolean" ? tplDoc.enabled : true,
    user: opts.user,
    extra: opts.extra,
    brand,
    tsMs: opts.tsMs,
  });

  return {
    ok: rendered.ok,
    enabled: rendered.enabled,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    error: rendered.error,
  };
}
