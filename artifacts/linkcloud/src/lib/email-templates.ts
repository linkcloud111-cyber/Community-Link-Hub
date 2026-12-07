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
  const str = String(input ?? "");
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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

export interface TransactionalEmailPayloadInput {
  event: TransactionalEmailEvent;
  recipientName?: string;
  groupName?: string;
  reason?: string;
  suspendedUntil?: string | null;
  subject?: string;
  replyMessage?: string;
  announcementTitle?: string;
  announcementMessage?: string;
  appUrl?: string;
}

export interface BuiltTransactionalEmail {
  subject: string;
  html: string;
  text: string;
  isForced: boolean;
}

function wrapEmailLayout(opts: {
  badge: string;
  heading: string;
  accentHex: string;
  bodyHtml: string;
  appUrl: string;
  footerNote: string;
}): string {
  const year = new Date().getFullYear();
  const safeBadge = escapeHtml(opts.badge);
  const safeHeading = escapeHtml(opts.heading);
  const safeAppUrl = escapeHtml(opts.appUrl);
  const safeFooterNote = escapeHtml(opts.footerNote);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeHeading}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:32px auto;background-color:#ffffff;border-radius:14px;border:1px solid #e2e8f0;overflow:hidden;">
    <div style="background-color:${opts.accentHex};padding:26px 28px;">
      <div style="display:inline-block;padding:4px 10px;background:rgba(255,255,255,0.16);border-radius:9999px;margin-bottom:10px;">
        <span style="color:#ffffff;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">${safeBadge}</span>
      </div>
      <h1 style="color:#ffffff;font-size:20px;font-weight:700;margin:0;line-height:1.3;">${safeHeading}</h1>
    </div>
    <div style="padding:28px;font-size:14px;line-height:1.6;color:#334155;">
      ${opts.bodyHtml}
      <p style="font-size:12px;color:#64748b;margin:24px 0 0;padding-top:16px;border-top:1px solid #f1f5f9;">
        ${safeFooterNote}
      </p>
      <p style="font-size:12px;color:#64748b;margin:8px 0 0;">
        Portal: <a href="${safeAppUrl}" style="color:#4f46e5;text-decoration:none;">${safeAppUrl}</a>
      </p>
    </div>
    <div style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 28px;text-align:center;">
      <p style="font-size:12px;color:#94a3b8;margin:0;">&copy; ${year} LinkCloud Community Directory. All rights reserved.</p>
    </div>
  </div>
</body>
</html>`;
}

export function buildTransactionalEmail(input: TransactionalEmailPayloadInput): BuiltTransactionalEmail {
  const isForced = isForcedEmailEvent(input.event);
  const name = (input.recipientName || "").trim() || "Member";
  const safeName = escapeHtml(name);
  const groupName = (input.groupName || "").trim() || "your group listing";
  const safeGroup = escapeHtml(groupName);
  const reason = (input.reason || "").trim() || "Policy compliance review by LinkCloud Webmaster.";
  const safeReason = escapeHtml(reason);
  const appUrl = (input.appUrl || "https://community-link-hub.pages.dev").replace(/\/+$/, "");

  const forcedNote =
    "This is an official LinkCloud account or moderation notice and is sent regardless of optional email alert preferences.";
  const optionalNote =
    "You received this email because transactional alerts are enabled in your LinkCloud dashboard settings.";

  switch (input.event) {
    case "suspension": {
      const durationText = input.suspendedUntil
        ? `Until ${new Date(input.suspendedUntil).toUTCString()}`
        : "Indefinite (pending Webmaster review)";
      const safeDuration = escapeHtml(durationText);
      const subject = "LinkCloud Security Notice: Account Suspended";
      const html = wrapEmailLayout({
        badge: "Account Security Notice",
        heading: "Your Account Has Been Suspended",
        accentHex: "#d97706",
        appUrl,
        footerNote: forcedNote,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">Your LinkCloud account has been temporarily suspended by Webmaster moderation.</p>
          <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 16px;margin:16px 0;">
            <p style="margin:0 0 6px;font-size:13px;color:#92400e;"><strong>Duration:</strong> ${safeDuration}</p>
            <p style="margin:0;font-size:13px;color:#92400e;"><strong>Reason:</strong> ${safeReason}</p>
          </div>
          <p style="margin:0;">While suspended, submissions and profile modifications are restricted. You may contact support via our official Contact page if you believe this action was taken in error.</p>
        `,
      });
      const text = `Hello ${name},\n\nYour LinkCloud account has been suspended.\nDuration: ${durationText}\nReason: ${reason}\n\n${appUrl}`;
      return { subject, html, text, isForced };
    }

    case "ban": {
      const subject = "LinkCloud Security Notice: Account Permanently Banned";
      const html = wrapEmailLayout({
        badge: "Account Enforcement Notice",
        heading: "Your Account Has Been Banned",
        accentHex: "#dc2626",
        appUrl,
        footerNote: forcedNote,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">Your LinkCloud account has been permanently banned due to severe or repeated policy violations.</p>
          <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:14px 16px;margin:16px 0;">
            <p style="margin:0;font-size:13px;color:#991b1b;"><strong>Reason:</strong> ${safeReason}</p>
          </div>
          <p style="margin:0;">Access to dashboard features and new community submissions has been revoked.</p>
        `,
      });
      const text = `Hello ${name},\n\nYour LinkCloud account has been permanently banned.\nReason: ${reason}\n\n${appUrl}`;
      return { subject, html, text, isForced };
    }

    case "reactivation": {
      const subject = "LinkCloud Account Update: Account Restored";
      const html = wrapEmailLayout({
        badge: "Account Restored",
        heading: "Your Account Is Active Again",
        accentHex: "#059669",
        appUrl,
        footerNote: forcedNote,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">Your LinkCloud account has been reactivated by a Webmaster and restored to active standing.</p>
          <p style="margin:0;">You can now sign in and manage your community listings from your dashboard.</p>
        `,
      });
      const text = `Hello ${name},\n\nYour LinkCloud account has been restored to active status.\n\n${appUrl}/login`;
      return { subject, html, text, isForced };
    }

    case "deletion_approved":
    case "account_deleted": {
      const subject = "LinkCloud Notice: Account Deletion Completed";
      const html = wrapEmailLayout({
        badge: "Account Deletion",
        heading: "Account Permanently Deleted",
        accentHex: "#334155",
        appUrl,
        footerNote: forcedNote,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">Your LinkCloud account and associated authentication credentials have been permanently removed.</p>
          ${input.reason ? `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin:16px 0;"><p style="margin:0;font-size:13px;color:#334155;"><strong>Note:</strong> ${safeReason}</p></div>` : ""}
          <p style="margin:0;">If you wish to participate again in the future, you may register a new account at any time.</p>
        `,
      });
      const text = `Hello ${name},\n\nYour LinkCloud account has been permanently deleted.${input.reason ? `\nNote: ${reason}` : ""}\n\n${appUrl}`;
      return { subject, html, text, isForced };
    }

    case "deletion_rejected": {
      const subject = "LinkCloud Update: Account Deletion Request Rejected";
      const html = wrapEmailLayout({
        badge: "Deletion Review",
        heading: "Deletion Request Not Approved",
        accentHex: "#4f46e5",
        appUrl,
        footerNote: forcedNote,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">Your recent account deletion request was reviewed and rejected.</p>
          <div style="background:#f1f5f9;border:1px solid #cbd5e1;border-radius:10px;padding:14px 16px;margin:16px 0;">
            <p style="margin:0;font-size:13px;color:#1e293b;"><strong>Reason:</strong> ${safeReason}</p>
          </div>
          <p style="margin:0;">Your account remains active, and a 7-day cooldown applies before another deletion request can be submitted.</p>
        `,
      });
      const text = `Hello ${name},\n\nYour account deletion request was rejected.\nReason: ${reason}\nA 7-day cooldown applies before resubmitting.\n\n${appUrl}`;
      return { subject, html, text, isForced };
    }

    case "group_rejected": {
      const subject = `LinkCloud Moderation: "${groupName}" Was Not Approved`;
      const html = wrapEmailLayout({
        badge: "Moderation Decision",
        heading: "Community Listing Rejected",
        accentHex: "#dc2626",
        appUrl,
        footerNote: forcedNote,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">Your group submission <strong>${safeGroup}</strong> was reviewed and rejected.</p>
          <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:14px 16px;margin:16px 0;">
            <p style="margin:0;font-size:13px;color:#991b1b;"><strong>Moderation Reason:</strong> ${safeReason}</p>
          </div>
          <p style="margin:0;">You can review your listing details in your LinkCloud dashboard.</p>
        `,
      });
      const text = `Hello ${name},\n\nYour group "${groupName}" was rejected.\nReason: ${reason}\n\n${appUrl}/dashboard`;
      return { subject, html, text, isForced };
    }

    case "group_hidden": {
      const subject = `LinkCloud Moderation: "${groupName}" Hidden From Directory`;
      const html = wrapEmailLayout({
        badge: "Directory Moderation",
        heading: "Community Listing Hidden",
        accentHex: "#d97706",
        appUrl,
        footerNote: forcedNote,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">Your group listing <strong>${safeGroup}</strong> has been hidden from the public LinkCloud directory.</p>
          <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 16px;margin:16px 0;">
            <p style="margin:0;font-size:13px;color:#92400e;"><strong>Moderation Reason:</strong> ${safeReason}</p>
          </div>
          <p style="margin:0;">Please address the issue above or contact Webmaster support to request reinstatement.</p>
        `,
      });
      const text = `Hello ${name},\n\nYour group "${groupName}" was hidden from the public directory.\nReason: ${reason}\n\n${appUrl}/dashboard`;
      return { subject, html, text, isForced };
    }

    case "group_deleted": {
      const subject = `LinkCloud Moderation: "${groupName}" Removed`;
      const html = wrapEmailLayout({
        badge: "Listing Removed",
        heading: "Community Listing Permanently Removed",
        accentHex: "#b91c1c",
        appUrl,
        footerNote: forcedNote,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">Your group listing <strong>${safeGroup}</strong> has been permanently removed from LinkCloud.</p>
          <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:14px 16px;margin:16px 0;">
            <p style="margin:0;font-size:13px;color:#991b1b;"><strong>Removal Reason:</strong> ${safeReason}</p>
          </div>
        `,
      });
      const text = `Hello ${name},\n\nYour group "${groupName}" was permanently removed.\nReason: ${reason}\n\n${appUrl}`;
      return { subject, html, text, isForced };
    }

    case "group_submitted": {
      const subject = `LinkCloud: We Received "${groupName}" for Review`;
      const html = wrapEmailLayout({
        badge: "Submission Received",
        heading: "Community Listing Submitted for Review",
        accentHex: "#4f46e5",
        appUrl,
        footerNote:
          "You received this email because your address was provided on a LinkCloud community submission. Your email is never shown publicly.",
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">Thank you for submitting <strong>${safeGroup}</strong> to LinkCloud.</p>
          <p style="margin:0 0 14px;">Our moderation team reviews new submissions within 24–48 hours and will send an update to this email address once reviewed.</p>
          <div style="margin:22px 0;">
            <a href="${escapeHtml(appUrl)}" style="display:inline-block;background:#4f46e5;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;padding:11px 22px;border-radius:8px;">Visit LinkCloud</a>
          </div>
        `,
      });
      const text = `Hello ${name},\n\nWe received your community submission "${groupName}" for review. Our moderation team reviews listings within 24-48 hours and will email you an update.\n\n${appUrl}`;
      return { subject, html, text, isForced };
    }

    case "group_approved": {
      const subject = `LinkCloud: "${groupName}" Is Now Live!`;
      const html = wrapEmailLayout({
        badge: "Listing Approved",
        heading: "Your Community Listing Is Published",
        accentHex: "#059669",
        appUrl,
        footerNote: optionalNote,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">Great news! Your community submission <strong>${safeGroup}</strong> has been approved by our moderation team and is now visible in the LinkCloud directory.</p>
          <div style="margin:22px 0;">
            <a href="${escapeHtml(appUrl)}/dashboard" style="display:inline-block;background:#059669;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;padding:11px 22px;border-radius:8px;">View in Dashboard</a>
          </div>
        `,
      });
      const text = `Hello ${name},\n\nYour group "${groupName}" has been approved and is now live in the directory!\n\n${appUrl}/dashboard`;
      return { subject, html, text, isForced };
    }

    case "group_changes_requested": {
      const msg = (input.reason || input.replyMessage || "").trim() || "Please review and update your group details.";
      const safeMsg = escapeHtml(msg);
      const subject = `LinkCloud Review: Action Needed for "${groupName}"`;
      const html = wrapEmailLayout({
        badge: "Changes Requested",
        heading: "Updates Requested for Your Group",
        accentHex: "#4f46e5",
        appUrl,
        footerNote: optionalNote,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">Our moderation team reviewed <strong>${safeGroup}</strong> and requested the following updates before approval:</p>
          <div style="background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;padding:14px 16px;margin:16px 0;">
            <p style="margin:0;font-size:13px;color:#312e81;white-space:pre-wrap;">${safeMsg}</p>
          </div>
          <p style="margin:0;">Sign in to your dashboard to edit and resubmit your listing.</p>
        `,
      });
      const text = `Hello ${name},\n\nChanges were requested for your group "${groupName}":\n${msg}\n\n${appUrl}/dashboard`;
      return { subject, html, text, isForced };
    }

    case "contact_reply": {
      const origSubject = (input.subject || "").trim() || "Your Inquiry";
      const safeOrigSubject = escapeHtml(origSubject);
      const replyBody = (input.replyMessage || input.reason || "").trim() || "Thank you for contacting LinkCloud.";
      const safeReply = escapeHtml(replyBody);
      const subject = `Re: ${origSubject} — LinkCloud Webmaster`;
      const html = wrapEmailLayout({
        badge: "Webmaster Response",
        heading: `Response to "${safeOrigSubject}"`,
        accentHex: "#4f46e5",
        appUrl,
        footerNote: optionalNote,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <p style="margin:0 0 14px;">Thank you for reaching out to LinkCloud. Here is our response regarding <strong>${safeOrigSubject}</strong>:</p>
          <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:16px;margin:16px 0;">
            <p style="margin:0;font-size:14px;color:#0f172a;white-space:pre-wrap;">${safeReply}</p>
          </div>
        `,
      });
      const text = `Hello ${name},\n\nResponse regarding "${origSubject}":\n\n${replyBody}\n\n${appUrl}`;
      return { subject, html, text, isForced };
    }

    case "announcement_notice": {
      const annTitle = (input.announcementTitle || input.subject || "").trim() || "Important LinkCloud Update";
      const annMsg = (input.announcementMessage || input.replyMessage || input.reason || "").trim() || "";
      const subject = `LinkCloud Notice: ${annTitle}`;
      const html = wrapEmailLayout({
        badge: "Webmaster Notice",
        heading: annTitle,
        accentHex: "#4f46e5",
        appUrl,
        footerNote: optionalNote,
        bodyHtml: `
          <p style="margin:0 0 14px;">Hello ${safeName},</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin:12px 0;">
            <p style="margin:0;font-size:14px;color:#0f172a;white-space:pre-wrap;">${escapeHtml(annMsg)}</p>
          </div>
        `,
      });
      const text = `Hello ${name},\n\n${annTitle}\n\n${annMsg}\n\n${appUrl}`;
      return { subject, html, text, isForced };
    }
  }
}

export interface ResendSendResult {
  sent: boolean;
  skipped?: boolean;
  reason?: string;
  id?: string;
  statusCode?: number;
  errorSummary?: string;
}

export async function sendResendEmailWithRetry(opts: {
  apiKey?: string;
  from?: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
  idempotencyKey?: string;
}): Promise<ResendSendResult> {
  const apiKey = String(opts.apiKey || "").trim();
  if (!apiKey) {
    return { sent: false, skipped: true, reason: "not_configured" };
  }

  const cleanTo = String(opts.to || "").trim();
  if (!cleanTo || !cleanTo.includes("@")) {
    return { sent: false, skipped: true, reason: "no_recipient_email" };
  }

  const fromHeader =
    String(opts.from || "").trim() || "LinkCloud Security <noreply@resend.dev>";

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };
  if (opts.idempotencyKey) {
    headers["Idempotency-Key"] = opts.idempotencyKey.slice(0, 255);
  }

  const payload = JSON.stringify({
    from: fromHeader,
    to: [cleanTo],
    subject: opts.subject,
    html: opts.html,
    ...(opts.text ? { text: opts.text } : {}),
  });

  let lastStatus = 0;
  let lastError = "";

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers,
        body: payload,
      });

      lastStatus = response.status;
      if (response.ok) {
        const data: any = await response.json().catch(() => ({}));
        return {
          sent: true,
          id: data?.id ? String(data.id) : undefined,
          statusCode: response.status,
        };
      }

      const rawText = await response.text().catch(() => "");
      lastError = `HTTP ${response.status}: ${rawText.slice(0, 200)}`;

      // Retry once ONLY on transient HTTP 5xx
      if (response.status >= 500 && response.status < 600 && attempt === 0) {
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }

      return {
        sent: false,
        statusCode: response.status,
        errorSummary: lastError,
      };
    } catch (err: any) {
      lastError = String(err?.message || "Network request error").slice(0, 200);
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }
      return {
        sent: false,
        statusCode: lastStatus || 502,
        errorSummary: lastError,
      };
    }
  }

  return {
    sent: false,
    statusCode: lastStatus || 500,
    errorSummary: lastError || "Unknown Resend dispatch failure",
  };
}
