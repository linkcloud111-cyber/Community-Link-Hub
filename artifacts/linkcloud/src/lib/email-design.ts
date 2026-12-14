/**
 * Unified Email Design System for LinkCloud (F3)
 * Visual source: docs/spec/LinkCloud_login_System.html (.e2* layout & 11 lifecycle templates)
 * Requirements source: docs/spec/LinkCloud_login_System.md
 *
 * Strictly email-client safe:
 * - 600px max-width responsive table layout with inline styles
 * - Progressive dark mode via <meta name="color-scheme" content="light dark"> & explicit hex colors
 * - Zero CSS custom properties (var(--...)), zero color-mix(), zero <script>
 * - Bulletproof CTA button (padding table + MSO VML roundrect fallback + plain-text URL fallback)
 * - EN + Devanagari-capable font stack
 */

export type EmailDesignTone = "ok" | "sec" | "neu" | "warn" | "err";

export type EmailTemplateKey =
  | "reg"
  | "email"
  | "mobile"
  | "reset"
  | "username"
  | "del"
  | "pwupd"
  | "delrej"
  | "susp"
  | "ban"
  | "react";

export type EmailDesignIcon =
  | "check"
  | "mail"
  | "phone"
  | "key"
  | "user"
  | "info"
  | "shield"
  | "alert"
  | "x";

export interface EmailBrandOptions {
  siteName?: string;
  siteTagline?: string;
  appUrl?: string;
  supportEmail?: string;
}

export interface EmailToneStyle {
  label: string;
  accentHex: string;
  tintBgHex: string;
  noticeBgHex: string;
  badgeTextHex: string;
}

export const EMAIL_TONE_STYLES: Record<EmailDesignTone, EmailToneStyle> = {
  ok: {
    label: "Success",
    accentHex: "#0a7a4b",
    tintBgHex: "#ecfdf5",
    noticeBgHex: "#f0fdf4",
    badgeTextHex: "#ffffff",
  },
  sec: {
    label: "Security",
    accentHex: "#2563eb",
    tintBgHex: "#eff6ff",
    noticeBgHex: "#f0f7ff",
    badgeTextHex: "#ffffff",
  },
  neu: {
    label: "Confirmation",
    accentHex: "#64748b",
    tintBgHex: "#f8fafc",
    noticeBgHex: "#f1f5f9",
    badgeTextHex: "#ffffff",
  },
  warn: {
    label: "Attention",
    accentHex: "#a85d00",
    tintBgHex: "#fffbeb",
    noticeBgHex: "#fefce8",
    badgeTextHex: "#ffffff",
  },
  err: {
    label: "Restriction",
    accentHex: "#b42318",
    tintBgHex: "#fef2f2",
    noticeBgHex: "#fff1f2",
    badgeTextHex: "#ffffff",
  },
};

export const ICON_GLYPHS: Record<EmailDesignIcon, string> = {
  check: "&#10003;",
  mail: "&#9993;",
  phone: "&#9742;",
  key: "&#9919;",
  user: "&#9787;",
  info: "i",
  shield: "&#9670;",
  alert: "!",
  x: "&#10005;",
};

export const OFFICIAL_SITE_ORIGIN = "https://community-link-hub.pages.dev";

export const EMAIL_FONT_STACK =
  "'Noto Sans Devanagari', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/**
 * Exact 46 placeholder tokens authorized in Webmaster-editable notification templates.
 */
export const EMAIL_TEMPLATE_VARS = [
  "userfullName",
  "userName",
  "userEmail",
  "userMobile",
  "userId",
  "registrationDate",
  "registrationTime",
  "accountStatus",
  "oldEmail",
  "newEmail",
  "oldMobile",
  "newMobile",
  "verificationStatus",
  "resetDate",
  "resetTime",
  "recoveryDate",
  "recoveryTime",
  "requestId",
  "requestDate",
  "approvalDate",
  "approvalTime",
  "approvedBy",
  "deletionDate",
  "deletionTime",
  "updateDate",
  "updateTime",
  "deviceName",
  "browserName",
  "rejectionReason",
  "reviewDate",
  "reviewedBy",
  "nextSteps",
  "suspensionDate",
  "suspensionTime",
  "suspensionReason",
  "suspensionDuration",
  "reviewOrEndDate",
  "banDate",
  "banTime",
  "banReason",
  "violatedPolicy",
  "decisionId",
  "appealReference",
  "reactivationDate",
  "reactivationTime",
  "currentYear",
] as const;

export type EmailTemplateVarName = (typeof EMAIL_TEMPLATE_VARS)[number];

const VARS_ALLOWLIST = new Set<string>(EMAIL_TEMPLATE_VARS);

export const EMAIL_TEMPLATE_SUBJECT_MAX_LENGTH = 150;
export const EMAIL_TEMPLATE_BODY_MAX_LENGTH = 6000;

export interface EmailTemplateDefinition {
  key: EmailTemplateKey;
  name: string;
  tone: EmailDesignTone;
  icon: EmailDesignIcon;
  forced: boolean;
  ctaLabel?: string;
  ctaPath?: string;
  requiredVars: readonly EmailTemplateVarName[];
  defaultSubject: string;
  defaultBody: string;
}

const SIGN_BLOCK = (team: string) => `Best regards,\n${team}\n${OFFICIAL_SITE_ORIGIN}`;

export const DEFAULT_EMAIL_TEMPLATE_DEFS: readonly EmailTemplateDefinition[] = [
  {
    key: "reg",
    name: "Registration Successful",
    tone: "ok",
    icon: "check",
    forced: true,
    ctaLabel: "Sign in to LinkCloud",
    ctaPath: "/login",
    requiredVars: ["userfullName", "userId", "userEmail"],
    defaultSubject: "Welcome to LinkCloud – Registration Successful",
    defaultBody: `Dear {{userfullName}},

Welcome to LinkCloud!

We are pleased to inform you that your registration has been completed successfully.

Your LinkCloud account has been created and is now ready to use.

Your Account Details:

- Full Name: {{userfullName}}
- Username: {{userName}}
- Registered Email: {{userEmail}}
- Mobile Number: {{userMobile}}
- Registration Date: {{registrationDate}}
- Registration Time: {{registrationTime}}
- Account ID: {{userId}}
- Account Status: {{accountStatus}}

What's Next?

You can now sign in to your LinkCloud account and explore the services and community features available on our platform.

We recommend keeping your account information up to date and securing your login credentials.

Thank you for joining the LinkCloud community. We are delighted to have you with us!

${SIGN_BLOCK("LinkCloud Team")}

This is an automated notification. Please do not reply directly to this email.`,
  },
  {
    key: "email",
    name: "Email Address Updated",
    tone: "ok",
    icon: "mail",
    forced: true,
    ctaLabel: "Open Dashboard",
    ctaPath: "/dashboard",
    requiredVars: ["userfullName", "userId", "oldEmail", "newEmail"],
    defaultSubject: "Your LinkCloud Email Address Has Been Updated Successfully",
    defaultBody: `Dear {{userfullName}},

This is to confirm that your registered email address has been updated successfully.

Your LinkCloud account is now associated with your new email address.

Update Details:

- Account ID: {{userId}}
- Previous Email: {{oldEmail}}
- New Email: {{newEmail}}
- Update Date: {{updateDate}}
- Update Time: {{updateTime}}
- Update Status: Successfully Updated

Important Security Notice

If you requested this change, no further action is required.

If you did not authorize this update, please contact LinkCloud Support immediately to protect your account.

Your account security is important to us.

${SIGN_BLOCK("LinkCloud Security Team\nLinkCloud")}

This is an automated security notification. Please do not reply directly.`,
  },
  {
    key: "mobile",
    name: "Mobile Number Updated",
    tone: "ok",
    icon: "phone",
    forced: true,
    requiredVars: ["userfullName", "userId", "oldMobile", "newMobile"],
    defaultSubject: "Your LinkCloud Mobile Number Has Been Updated Successfully",
    defaultBody: `Dear {{userfullName}},

We are writing to confirm that your registered mobile number has been updated successfully.

Your new mobile number is now associated with your LinkCloud account.

Update Details:

- Account ID: {{userId}}
- Previous Mobile Number: {{oldMobile}}
- New Mobile Number: {{newMobile}}
- Update Date: {{updateDate}}
- Update Time: {{updateTime}}
- Verification Status: {{verificationStatus}}
- Update Status: Successfully Updated

Security Notice

If you made this change, no further action is required.

If you did not request this update, please contact our support team immediately.

Thank you for keeping your LinkCloud account information up to date.

${SIGN_BLOCK("LinkCloud Security Team")}

This is an automated notification. Please do not reply directly.`,
  },
  {
    key: "reset",
    name: "Password Reset Successful",
    tone: "sec",
    icon: "key",
    forced: true,
    ctaLabel: "Sign in to LinkCloud",
    ctaPath: "/login",
    requiredVars: ["userfullName", "userId", "userEmail"],
    defaultSubject: "Your LinkCloud Account Password Has Been Reset Successfully",
    defaultBody: `Dear {{userfullName}},

This email confirms that your LinkCloud account password has been reset successfully.

Your new password is now active. You can use it to sign in to your account.

Password Reset Details:

- Account ID: {{userId}}
- Registered Email: {{userEmail}}
- Reset Date: {{resetDate}}
- Reset Time: {{resetTime}}
- Reset Status: Successfully Completed

Security Reminder

For your protection:

- Never share your password with anyone.
- Use a strong and unique password.
- Do not reuse passwords from other websites.

If you did not request this password reset, please contact LinkCloud Support immediately and secure your account.

Your account security is our priority.

${SIGN_BLOCK("LinkCloud Security Team")}

This is an automated security notification. Please do not reply directly.`,
  },
  {
    key: "username",
    name: "Username Recovery",
    tone: "sec",
    icon: "user",
    forced: true,
    ctaLabel: "Sign in to LinkCloud",
    ctaPath: "/login",
    requiredVars: ["userfullName", "userName", "userId"],
    defaultSubject: "Your LinkCloud Username Recovery Request",
    defaultBody: `Dear {{userfullName}},

We received a request to recover the username associated with your LinkCloud account.

Your username details are provided below.

Account Information:

- Full Name: {{userfullName}}
- Registered Email: {{userEmail}}
- Registered Mobile: {{userMobile}}
- Username: {{userName}}
- Account ID: {{userId}}
- Recovery Date: {{recoveryDate}}
- Recovery Time: {{recoveryTime}}

You can use your recovered username to sign in to LinkCloud.

Security Reminder

If you did not request this information, you can safely ignore this email. For additional security concerns, please contact our support team.

Thank you for using LinkCloud.

${SIGN_BLOCK("LinkCloud Account Support Team")}

This is an automated account recovery notification.`,
  },
  {
    key: "del",
    name: "Account Deleted",
    tone: "neu",
    icon: "info",
    forced: true,
    requiredVars: ["userfullName", "userId", "requestId"],
    defaultSubject: "Your LinkCloud Account Deletion Request Has Been Approved and Completed",
    defaultBody: `Dear {{userfullName}},

We are writing to inform you that your LinkCloud account deletion request has been reviewed and approved by the LinkCloud Administration Team.

Following approval, your account has been successfully deleted.

Account Deletion Details:

- Account Holder: {{userfullName}}
- Account ID: {{userId}}
- Registered Email: {{userEmail}}
- Deletion Request ID: {{requestId}}
- Original Request Date: {{requestDate}}
- Approval Date: {{approvalDate}}
- Approval Time: {{approvalTime}}
- Approved By: {{approvedBy}}
- Deletion Date: {{deletionDate}}
- Deletion Time: {{deletionTime}}
- Final Status: Approved & Successfully Deleted

Important Information:

Your LinkCloud account has now been permanently deleted in accordance with our account deletion policy.

You will no longer be able to access your account or use account-specific services associated with it.

Please note that certain records may be retained where required by applicable laws, security requirements, or legitimate operational purposes, as explained in our Privacy Policy.

Thank You for Being a Part of LinkCloud!

We sincerely appreciate the time you spent with our community. Thank you for being a part of LinkCloud.

${SIGN_BLOCK("LinkCloud Administration Team")}

This is an automated account notification. Replies to this email are not monitored.`,
  },
  {
    key: "pwupd",
    name: "Password Updated",
    tone: "sec",
    icon: "shield",
    forced: true,
    ctaLabel: "Reset Password if Unauthorized",
    ctaPath: "/login",
    requiredVars: ["userfullName", "userId"],
    defaultSubject: "Security Alert: Your LinkCloud Password Has Been Updated Successfully",
    defaultBody: `Dear {{userfullName}},

This email is to confirm that your LinkCloud account password has been updated successfully.

Your new password is now active, and you can continue accessing your LinkCloud account using your updated login credentials.

Password Update Details:

- Account Holder: {{userfullName}}
- Username: {{userName}}
- Registered Email: {{userEmail}}
- Account ID: {{userId}}
- Update Date: {{updateDate}}
- Update Time: {{updateTime}}
- Device: {{deviceName}}
- Browser: {{browserName}}
- Update Status: Successfully Updated

Important Security Notice

If you made this change, no further action is required.

If you did not authorize this password change, your account may be at risk. Please take the following steps immediately:

- Reset your password using the official LinkCloud password recovery process.
- Review your recent account activity.
- Contact LinkCloud Support if you notice any suspicious activity.

Your Security Matters to Us!

LinkCloud will never ask you to share your password, OTP, or other confidential login information through email, phone calls, or messages.

Thank you for being a valued member of LinkCloud.

${SIGN_BLOCK("LinkCloud Security Team")}

This is an automated security notification. Please do not reply directly.`,
  },
  {
    key: "delrej",
    name: "Deletion Request Rejected",
    tone: "warn",
    icon: "alert",
    forced: true,
    ctaLabel: "Contact LinkCloud Support",
    ctaPath: "/contact",
    requiredVars: ["userfullName", "userId", "requestId", "rejectionReason"],
    defaultSubject: "Update Regarding Your LinkCloud Account Deletion Request",
    defaultBody: `Dear {{userfullName}},

We have reviewed your account deletion request.

After careful consideration, we regret to inform you that your request could not be approved at this time.

Request Details:

- Account ID: {{userId}}
- Registered Email: {{userEmail}}
- Request ID: {{requestId}}
- Request Date: {{requestDate}}
- Review Date: {{reviewDate}}
- Decision: Rejected
- Rejection Reason: {{rejectionReason}}
- Reviewed By: {{reviewedBy}}

What Can You Do Next?

{{nextSteps}}

If you believe this decision was made in error or require further clarification, you may contact LinkCloud Support.

Please note that your account remains subject to its existing status and has not been deleted as a result of this rejected request.

Thank you for your understanding.

${SIGN_BLOCK("LinkCloud Administration Team")}

This is an automated account notification.`,
  },
  {
    key: "susp",
    name: "Account Temporarily Suspended",
    tone: "warn",
    icon: "alert",
    forced: true,
    ctaLabel: "Contact LinkCloud Support",
    ctaPath: "/contact",
    requiredVars: ["userfullName", "userId", "suspensionReason"],
    defaultSubject: "Important: Your LinkCloud Account Has Been Temporarily Suspended",
    defaultBody: `Dear {{userfullName}},

We regret to inform you that your LinkCloud account has been temporarily suspended by the Administration Team.

During this suspension period, access to certain or all account features may be restricted.

Account Suspension Details:

- Account ID: {{userId}}
- Registered Email: {{userEmail}}
- Suspension Date: {{suspensionDate}}
- Suspension Time: {{suspensionTime}}
- Suspension Type: Temporary
- Reason: {{suspensionReason}}
- Suspension Duration: {{suspensionDuration}}
- Expected Review / End Date: {{reviewOrEndDate}}
- Current Status: Suspended

What Should You Do Next?

If you believe this suspension was applied incorrectly, you may contact LinkCloud Support or submit an appeal through the available support process.

Important: Please do not create another account to bypass an active suspension.

We appreciate your cooperation and understanding.

${SIGN_BLOCK("LinkCloud Administration & Security Team")}

This is an automated account status notification.`,
  },
  {
    key: "ban",
    name: "Account Permanently Banned",
    tone: "err",
    icon: "x",
    forced: true,
    ctaLabel: "Contact Support for Appeal",
    ctaPath: "/contact",
    requiredVars: ["userfullName", "userId", "banReason"],
    defaultSubject: "Important: Your LinkCloud Account Has Been Permanently Banned",
    defaultBody: `Dear {{userfullName}},

We are writing to inform you that your LinkCloud account has been permanently banned following an administrative review.

This action has been taken due to a violation of LinkCloud's Terms of Service, Community Guidelines, or other applicable platform policies.

Account Ban Details:

- Account ID: {{userId}}
- Registered Email: {{userEmail}}
- Ban Date: {{banDate}}
- Ban Time: {{banTime}}
- Ban Type: Permanent
- Reason: {{banReason}}
- Policy / Rule Violated: {{violatedPolicy}}
- Decision Reference ID: {{decisionId}}
- Current Account Status: Permanently Banned

Effect on Your Account

Your access to LinkCloud services and account functionality has been permanently restricted, subject to any applicable appeal or review process.

Appeal Information

If you believe this decision was made in error, you may submit an appeal through the official LinkCloud support channel.

Appeal Reference: {{appealReference}}

We encourage you to review our Terms of Service and Community Guidelines.

${SIGN_BLOCK("LinkCloud Administration & Security Team")}

This is an automated account status notification.`,
  },
  {
    key: "react",
    name: "Account Reactivated",
    tone: "ok",
    icon: "check",
    forced: true,
    ctaLabel: "Sign in to LinkCloud",
    ctaPath: "/login",
    requiredVars: ["userfullName", "userId"],
    defaultSubject: "Good News! Your LinkCloud Account Has Been Reactivated",
    defaultBody: `Dear {{userfullName}},

We are pleased to inform you that the suspension on your LinkCloud account has been successfully removed.

Your account has been reactivated, and you can now access the services available to your account.

Reactivation Details:

- Account ID: {{userId}}
- Registered Email: {{userEmail}}
- Previous Status: Suspended
- Current Status: Active
- Reactivation Date: {{reactivationDate}}
- Reactivation Time: {{reactivationTime}}
- Decision Reference: {{decisionId}}

Thank you for your cooperation.

We look forward to having you continue as a valued member of the LinkCloud community.

${SIGN_BLOCK("LinkCloud Administration Team")}

This is an automated account notification.`,
  },
];

export const EMAIL_TEMPLATE_DEFS_BY_KEY: Record<EmailTemplateKey, EmailTemplateDefinition> =
  Object.fromEntries(
    DEFAULT_EMAIL_TEMPLATE_DEFS.map((d) => [d.key, d])
  ) as Record<EmailTemplateKey, EmailTemplateDefinition>;

export function isValidEmailTemplateKey(value: unknown): value is EmailTemplateKey {
  return typeof value === "string" && value in EMAIL_TEMPLATE_DEFS_BY_KEY;
}

export interface EmailTemplateRecord {
  key: EmailTemplateKey;
  enabled: boolean;
  subject: string;
  body: string;
  isCustomized?: boolean;
  updatedAt?: string;
  updatedBy?: string;
  updatedByEmail?: string;
}

export function getDefaultEmailTemplateRecord(key: EmailTemplateKey): EmailTemplateRecord {
  const def = EMAIL_TEMPLATE_DEFS_BY_KEY[key];
  return {
    key: def.key,
    enabled: true,
    subject: def.defaultSubject,
    body: def.defaultBody,
    isCustomized: false,
  };
}

export interface EmailUserContext {
  name?: string;
  displayName?: string;
  username?: string;
  accountUid?: string;
  uid?: string;
  email?: string;
  phone?: string;
  createdAt?: number | string | Date | { toMillis?: () => number };
  status?: string;
  phoneVerified?: boolean;
  mver?: boolean;
}

export const SAMPLE_EMAIL_USER: EmailUserContext = {
  name: "SAMPLE USER",
  username: "sampleuser1234",
  accountUid: "sampleuser1234",
  uid: "uid_sample01",
  email: "sample.user@gmail.com",
  phone: "9876543210",
  createdAt: Date.UTC(2026, 0, 1, 9, 30, 0),
  status: "active",
  phoneVerified: true,
};

export const SAMPLE_EMAIL_CONTEXT: Record<string, string | boolean> = {
  oldEmail: "old.sample@gmail.com",
  newEmail: "sample.user@gmail.com",
  oldMobile: "+91 91234 56780",
  newMobile: "+91 98765 43210",
  requestId: "DEL-1042",
  requestDate: "01 January 2026",
  approvedBy: "LinkCloud Webmaster",
  rejectionReason: "Pending community group dispute must be closed first",
  nextSteps:
    "Review the reason above and submit a new request after resolving the issue, or contact LinkCloud Support if you need clarification.",
  suspensionReason: "Repeated community guideline warnings",
  suspensionDuration: "7 days",
  reviewOrEndDate: "08 January 2026",
  banReason: "Fraudulent group submissions",
  violatedPolicy: "Community Guidelines",
  decisionId: "DEC-1042",
  appealReference: "APL-1042",
  reviewedBy: "LinkCloud Webmaster",
  deviceName: "Web Browser",
  browserName: "Chrome",
};

export function escapeEmailHtml(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatIndianPhoneDisplay(phone?: string): string {
  const digits = String(phone || "").replace(/\D/g, "").slice(-10);
  if (digits.length !== 10) return String(phone || "");
  return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
}

export function maskIndianPhone(phone?: string): string {
  const digits = String(phone || "").replace(/\D/g, "").slice(-10);
  if (digits.length < 4) return "";
  return `+91 ******${digits.slice(-4)}`;
}

export function formatEmailDateEnIn(tsMs = Date.now()): string {
  try {
    return new Date(tsMs).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
  } catch {
    return new Date(tsMs).toISOString().slice(0, 10);
  }
}

export function formatEmailTimeIst(tsMs = Date.now()): string {
  try {
    const t = new Date(tsMs).toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    });
    return `${t} (IST)`;
  } catch {
    return `${new Date(tsMs).toISOString().slice(11, 19)} UTC`;
  }
}

export function detectDeviceAndBrowser(userAgent?: string): { deviceName: string; browserName: string } {
  const u = String(userAgent || "");
  if (!u) return { deviceName: "Web Browser", browserName: "LinkCloud Web" };
  const deviceName = /iPhone|iPad/i.test(u)
    ? "iPhone / iPad"
    : /Android/i.test(u)
    ? "Android phone"
    : /Windows/i.test(u)
    ? "Windows computer"
    : /Mac/i.test(u)
    ? "Mac computer"
    : /Linux/i.test(u)
    ? "Linux computer"
    : "Web device";
  const browserName = /Edg\//.test(u)
    ? "Microsoft Edge"
    : /OPR\//.test(u)
    ? "Opera"
    : /Firefox\//.test(u)
    ? "Firefox"
    : /Chrome\//.test(u)
    ? "Google Chrome"
    : /Safari\//.test(u)
    ? "Safari"
    : "Web browser";
  return { deviceName, browserName };
}

function toTimestampMs(val: unknown): number | null {
  if (!val) return null;
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (val instanceof Date) return val.getTime();
  if (typeof (val as any)?.toMillis === "function") {
    const ms = (val as any).toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function resolveTemplateVariable(
  varName: string,
  user: EmailUserContext = {},
  extra: Record<string, string | boolean | number | undefined | null> = {},
  tsMs = Date.now()
): string {
  const direct = extra[varName];
  if (direct !== undefined && direct !== null && String(direct) !== "") {
    return String(direct);
  }

  const ua = typeof extra.userAgent === "string" ? extra.userAgent : "";
  switch (varName) {
    case "userfullName":
      return (user.name || user.displayName || "").trim() || "LinkCloud member";
    case "userName":
      return (user.username || user.accountUid || "").trim();
    case "userEmail":
      return (user.email || "").trim();
    case "userMobile":
      if (!user.phone) return "";
      return extra.maskMobile ? maskIndianPhone(user.phone) : formatIndianPhoneDisplay(user.phone);
    case "userId":
      return (user.accountUid || user.uid || "").trim();
    case "accountStatus": {
      const s = String(user.status || "").toLowerCase();
      if (s === "suspended") return "Suspended";
      if (s === "banned") return "Permanently Banned";
      return "Active";
    }
    case "verificationStatus":
      return user.phoneVerified || user.mver ? "Verified" : "Not verified";
    case "registrationDate": {
      const ms = toTimestampMs(user.createdAt);
      return ms ? formatEmailDateEnIn(ms) : formatEmailDateEnIn(tsMs);
    }
    case "registrationTime": {
      const ms = toTimestampMs(user.createdAt);
      return ms ? formatEmailTimeIst(ms) : formatEmailTimeIst(tsMs);
    }
    case "currentYear":
      return String(new Date(tsMs).getUTCFullYear());
    case "deviceName":
      return detectDeviceAndBrowser(ua).deviceName;
    case "browserName":
      return detectDeviceAndBrowser(ua).browserName;
    default:
      if (/Date$/.test(varName)) return formatEmailDateEnIn(tsMs);
      if (/Time$/.test(varName)) return formatEmailTimeIst(tsMs);
      return "";
  }
}

export function fillTemplatePlaceholders(
  source: string,
  user: EmailUserContext,
  extra: Record<string, string | boolean | number | undefined | null>,
  tsMs: number,
  htmlEscapeValues: boolean
): string {
  return String(source || "").replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, name) => {
    const raw = resolveTemplateVariable(name, user, extra, tsMs);
    return htmlEscapeValues ? escapeEmailHtml(raw) : raw;
  });
}

export function validateEmailTemplate(
  key: EmailTemplateKey,
  subject: string,
  body: string
): { valid: boolean; errors: string[] } {
  const def = EMAIL_TEMPLATE_DEFS_BY_KEY[key];
  const errors: string[] = [];

  if (!def) {
    errors.push(`Unknown email template key "${String(key)}".`);
    return { valid: false, errors };
  }

  const trimmedSubject = String(subject || "").trim();
  const cleanBody = String(body || "").replace(/\r/g, "");
  const trimmedBody = cleanBody.trim();

  if (!trimmedSubject) {
    errors.push("Subject is required.");
  } else if (trimmedSubject.length > EMAIL_TEMPLATE_SUBJECT_MAX_LENGTH) {
    errors.push(
      `Subject is too long (${EMAIL_TEMPLATE_SUBJECT_MAX_LENGTH} characters maximum).`
    );
  }

  if (!trimmedBody) {
    errors.push("Email body is required.");
  } else if (trimmedBody.length > EMAIL_TEMPLATE_BODY_MAX_LENGTH) {
    errors.push(
      `Email body is too long (${EMAIL_TEMPLATE_BODY_MAX_LENGTH} characters maximum).`
    );
  }

  const combined = `${subject || ""}\n${cleanBody}`;
  const opens = (combined.match(/\{\{/g) || []).length;
  const closes = (combined.match(/\}\}/g) || []).length;
  if (opens !== closes) {
    errors.push("A placeholder is not closed. Every {{ needs a matching }}.");
  }

  // Ensure every {{ ... }} token uses simple identifier syntax & exists in allowlist
  const usedVars = [...combined.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]);
  const unknownVars = [...new Set(usedVars.filter((n) => !VARS_ALLOWLIST.has(n)))];
  if (unknownVars.length > 0) {
    errors.push(
      `Unknown placeholder: ${unknownVars.map((n) => `{{${n}}}`).join(", ")}.`
    );
  }

  const missingReq = def.requiredVars.filter((reqVar) => !usedVars.includes(reqVar));
  if (missingReq.length > 0) {
    errors.push(
      `Required placeholder missing: ${missingReq.map((n) => `{{${n}}}`).join(", ")}.`
    );
  }

  if (/<\s*script/i.test(combined) || /javascript\s*:/i.test(combined) || /\bon\w+\s*=/i.test(combined)) {
    errors.push("Scripts, javascript: URLs, and inline event handlers are not allowed in emails.");
  }

  return { valid: errors.length === 0, errors };
}

function buildFooterLines(brand: EmailBrandOptions, tsMs: number): { lines: string[]; appUrl: string; siteName: string; supportEmail: string } {
  const siteName = (brand.siteName || "").trim() || "LinkCloud";
  const tagline = (brand.siteTagline || "").trim() || "Connect • Communicate • Grow";
  const appUrl = (brand.appUrl || OFFICIAL_SITE_ORIGIN).trim().replace(/\/+$/, "");
  const supportEmail = (brand.supportEmail || "").trim();
  const year = new Date(tsMs).getUTCFullYear();

  const lines = [
    siteName,
    tagline,
    `This email was automatically generated by the ${siteName} notification system in response to an account activity or administrative action.`,
    "PLEASE DO NOT REPLY TO THIS EMAIL.",
    "This mailbox is not monitored and replies to this address will not be received.",
    supportEmail
      ? `For assistance, contact ${supportEmail} or visit our Help Center at ${appUrl}/help.`
      : `For assistance, visit our official website and use the Help Center or Contact page.`,
    `Website: ${appUrl}`,
    "Privacy Policy | Terms of Service | Help Center",
    `© ${year} ${siteName}. All rights reserved.`,
  ];

  return { lines, appUrl, siteName, supportEmail };
}

function renderKeyValueTableHtml(rows: Array<[string, string]>): string {
  if (!rows.length) return "";
  const trs = rows
    .map(([label, val], idx) => {
      const topBorder = idx === 0 ? "border-top:1px solid #e2e8f0;" : "";
      return `<tr>
        <td style="width:40%;min-width:110px;padding:9px 10px;${topBorder}border-bottom:1px solid #e2e8f0;color:#64748b;font-size:13px;line-height:1.45;vertical-align:top;font-family:${EMAIL_FONT_STACK};">${label}</td>
        <td style="width:60%;padding:9px 10px;${topBorder}border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:13px;font-weight:500;line-height:1.45;vertical-align:top;word-break:break-word;font-family:${EMAIL_FONT_STACK};">${val}</td>
      </tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse;margin:12px 0;">${trs}</table>`;
}

export function renderBulletproofCtaHtml(opts: {
  label: string;
  url: string;
  accentHex: string;
}): string {
  const safeLabel = escapeEmailHtml(opts.label);
  const safeUrl = escapeEmailHtml(opts.url);
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0 12px;">
    <tr>
      <td align="center" style="padding:4px 0;">
        <!--[if mso]>
        <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${safeUrl}" style="height:44px;v-text-anchor:middle;width:240px;" arcsize="22%" stroke="f" fillcolor="${opts.accentHex}">
          <w:anchorlock/>
          <center style="color:#ffffff;font-family:Arial,sans-serif;font-size:14px;font-weight:bold;">${safeLabel}</center>
        </v:roundrect>
        <![endif]-->
        <!--[if !mso]><!-- -->
        <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 auto;">
          <tr>
            <td bgcolor="${opts.accentHex}" style="background-color:${opts.accentHex};border-radius:10px;text-align:center;">
              <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 26px;font-family:${EMAIL_FONT_STACK};font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;line-height:1.2;">${safeLabel}</a>
            </td>
          </tr>
        </table>
        <!--<![endif]-->
      </td>
    </tr>
  </table>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0 16px;">
    <tr>
      <td style="background-color:#f1f5f9;border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;font-family:${EMAIL_FONT_STACK};font-size:11.5px;color:#475569;word-break:break-all;line-height:1.45;">
        <span style="display:block;color:#64748b;margin-bottom:4px;">If the button above does not work, open this link:</span>
        <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="color:${opts.accentHex};text-decoration:underline;font-family:monospace;">${safeUrl}</a>
      </td>
    </tr>
  </table>`;
}

export function bodyTextToDesignHtml(
  rawBody: string,
  tone: EmailDesignTone,
  user: EmailUserContext,
  extra: Record<string, string | boolean | number | undefined | null>,
  tsMs: number
): string {
  const toneStyle = EMAIL_TONE_STYLES[tone];
  const parts: string[] = [];
  let inNoticeBox = false;

  const closeNoticeBox = () => {
    if (inNoticeBox) {
      parts.push(`</td></tr></table>`);
      inNoticeBox = false;
    }
  };

  for (const rawBlock of String(rawBody || "").replace(/\r/g, "").split(/\n\s*\n/)) {
    const block = rawBlock.trim();
    if (!block) continue;
    const lines = block.split("\n");

    if (lines.every((line) => /^- /.test(line))) {
      const kvRows: Array<[string, string]> = [];
      const bullets: string[] = [];

      for (const line of lines) {
        const rest = line.slice(2);
        const match = rest.match(/^([^:{]+):\s*(.*)$/);
        if (match) {
          const val = fillTemplatePlaceholders(match[2], user, extra, tsMs, true).trim();
          if (val) {
            kvRows.push([escapeEmailHtml(match[1].trim()), val]);
          }
        } else {
          const val = fillTemplatePlaceholders(rest, user, extra, tsMs, true).trim();
          if (val) bullets.push(val);
        }
      }

      if (kvRows.length) {
        parts.push(renderKeyValueTableHtml(kvRows));
      }
      if (bullets.length) {
        parts.push(
          `<ul style="margin:8px 0 12px;padding-left:20px;color:#1e293b;font-size:14px;line-height:1.55;font-family:${EMAIL_FONT_STACK};">${bullets
            .map((b) => `<li style="margin:4px 0;">${b}</li>`)
            .join("")}</ul>`
        );
      }
      continue;
    }

    const filledHtml = fillTemplatePlaceholders(block, user, extra, tsMs, true).trim();
    if (!filledHtml) continue;

    if (/^(Dear |Hello )/i.test(block)) {
      parts.push(
        `<p style="margin:0 0 12px;font-weight:600;font-size:15px;color:#0f172a;line-height:1.5;font-family:${EMAIL_FONT_STACK};">${filledHtml}</p>`
      );
      continue;
    }

    if (/^Best regards/i.test(block)) {
      closeNoticeBox();
      parts.push(
        `<p style="margin:18px 0 8px;font-size:14px;color:#0f172a;line-height:1.55;font-family:${EMAIL_FONT_STACK};">${filledHtml.replace(
          /\n/g,
          "<br />"
        )}</p>`
      );
      continue;
    }

    if (/^This is an automated/i.test(block)) {
      closeNoticeBox();
      parts.push(
        `<p style="margin:12px 0 0;font-size:12.5px;color:#64748b;line-height:1.5;font-family:${EMAIL_FONT_STACK};">${filledHtml}</p>`
      );
      continue;
    }

    if (
      lines.length === 1 &&
      block.length <= 54 &&
      !/\.$/.test(block) &&
      !/\{\{/.test(block)
    ) {
      closeNoticeBox();
      const isCallout = /security|important|reminder|effect|appeal|notice|moderation|reason|action/i.test(
        block
      );
      parts.push(
        `<h3 style="margin:18px 0 8px;font-size:14.5px;font-weight:700;color:#0f172a;line-height:1.4;font-family:${EMAIL_FONT_STACK};">${filledHtml.replace(
          /:$/,
          ""
        )}</h3>`
      );
      if (isCallout) {
        inNoticeBox = true;
        parts.push(
          `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0 12px;"><tr><td style="border-left:4px solid ${toneStyle.accentHex};background-color:${toneStyle.noticeBgHex};border-radius:0 8px 8px 0;padding:10px 14px;">`
        );
      }
      continue;
    }

    parts.push(
      `<p style="margin:8px 0;font-size:14px;color:#1e293b;line-height:1.55;font-family:${EMAIL_FONT_STACK};">${filledHtml.replace(
        /\n/g,
        "<br />"
      )}</p>`
    );
  }

  closeNoticeBox();
  return parts.join("\n");
}

export interface RenderEmailDesignShellInput {
  tone: EmailDesignTone;
  icon: EmailDesignIcon;
  title: string;
  subtitle?: string;
  bodyHtml: string;
  cta?: { label: string; url: string } | null;
  footerExtraNote?: string;
  brand?: EmailBrandOptions;
  tsMs?: number;
}

export function renderEmailDesignShell(input: RenderEmailDesignShellInput): string {
  const tsMs = input.tsMs ?? Date.now();
  const toneStyle = EMAIL_TONE_STYLES[input.tone];
  const glyph = ICON_GLYPHS[input.icon] || ICON_GLYPHS.info;
  const brand = buildFooterLines(input.brand || {}, tsMs);
  const safeSite = escapeEmailHtml(brand.siteName);
  const safeTagline = escapeEmailHtml((input.brand?.siteTagline || "").trim() || "Connect • Communicate • Grow");
  const safeTitle = escapeEmailHtml(input.title);
  const safeSubtitle = escapeEmailHtml(input.subtitle || toneStyle.label);
  const safeAppUrl = escapeEmailHtml(brand.appUrl);

  const ctaHtml =
    input.cta && input.cta.url
      ? renderBulletproofCtaHtml({
          label: input.cta.label,
          url: input.cta.url,
          accentHex: toneStyle.accentHex,
        })
      : "";

  const extraFooterHtml = input.footerExtraNote
    ? `<p style="margin:16px 0 0;padding-top:14px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;line-height:1.5;font-family:${EMAIL_FONT_STACK};">${escapeEmailHtml(
        input.footerExtraNote
      )}</p>`
    : "";

  const linksHtml = `<a href="${safeAppUrl}/privacy" style="color:#475569;text-decoration:underline;">Privacy Policy</a> | <a href="${safeAppUrl}/terms" style="color:#475569;text-decoration:underline;">Terms of Service</a> | <a href="${safeAppUrl}/help" style="color:#475569;text-decoration:underline;">Help Center</a>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${safeTitle}</title>
  <style>
    @media only screen and (max-width: 620px) {
      .lc-wrap { padding: 12px 8px !important; }
      .lc-pad { padding: 16px 16px !important; }
    }
    @media (prefers-color-scheme: dark) {
      body, .lc-outer-bg { background-color: #0b1120 !important; color: #e2e8f0 !important; }
      .lc-card { background-color: #111827 !important; border-color: #1f2937 !important; }
      .lc-body { color: #e2e8f0 !important; }
      .lc-footer { background-color: #0f172a !important; border-top-color: #1f2937 !important; color: #94a3b8 !important; }
    }
  </style>
</head>
<body class="lc-outer-bg" style="margin:0;padding:0;background-color:#f1f5f9;font-family:${EMAIL_FONT_STACK};color:#0f172a;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="lc-outer-bg" style="background-color:#f1f5f9;width:100%;">
    <tr>
      <td align="center" class="lc-wrap" style="padding:24px 12px;">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" class="lc-card" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
          <!-- Header (.e2h) -->
          <tr>
            <td class="lc-pad" style="background-color:#0f172a;padding:16px 22px;color:#ffffff;">
              <div style="font-size:19px;font-weight:800;letter-spacing:0.2px;color:#ffffff;line-height:1.25;font-family:${EMAIL_FONT_STACK};">${safeSite}</div>
              <div style="font-size:11.5px;color:#cbd5e1;letter-spacing:0.08em;margin-top:3px;font-family:${EMAIL_FONT_STACK};">${safeTagline}</div>
            </td>
          </tr>
          <!-- Status Banner (.e2s) -->
          <tr>
            <td class="lc-pad" style="background-color:${toneStyle.tintBgHex};border-bottom:3px solid ${toneStyle.accentHex};padding:14px 22px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td width="48" valign="middle" style="width:48px;padding-right:12px;">
                    <table role="presentation" width="38" height="38" cellspacing="0" cellpadding="0" border="0" style="width:38px;height:38px;border-radius:19px;background-color:${toneStyle.accentHex};">
                      <tr>
                        <td align="center" valign="middle" style="color:${toneStyle.badgeTextHex};font-size:17px;font-weight:700;line-height:38px;text-align:center;font-family:Arial,sans-serif;">${glyph}</td>
                      </tr>
                    </table>
                  </td>
                  <td valign="middle">
                    <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${toneStyle.accentHex};line-height:1.25;font-family:${EMAIL_FONT_STACK};">${safeSubtitle}</div>
                    <div style="font-size:17px;font-weight:700;color:#0f172a;line-height:1.3;margin-top:2px;font-family:${EMAIL_FONT_STACK};">${safeTitle}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Body (.e2b) -->
          <tr>
            <td class="lc-pad lc-body" style="padding:20px 22px;font-size:14px;line-height:1.55;color:#1e293b;font-family:${EMAIL_FONT_STACK};">
              ${input.bodyHtml}
              ${ctaHtml}
              ${extraFooterHtml}
            </td>
          </tr>
          <!-- Footer (.e2f) -->
          <tr>
            <td class="lc-pad lc-footer" style="padding:16px 22px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:11.5px;color:#64748b;line-height:1.55;font-family:${EMAIL_FONT_STACK};">
              <p style="margin:0 0 2px;font-weight:700;color:#0f172a;">${safeSite}</p>
              <p style="margin:0 0 8px;font-weight:700;color:#334155;">${safeTagline}</p>
              <p style="margin:4px 0;">${escapeEmailHtml(brand.lines[2])}</p>
              <p style="margin:4px 0;font-weight:600;color:#475569;">${escapeEmailHtml(brand.lines[3])}</p>
              <p style="margin:4px 0;">${escapeEmailHtml(brand.lines[4])}</p>
              <p style="margin:4px 0;">${escapeEmailHtml(brand.lines[5])}</p>
              <p style="margin:6px 0 4px;">Website: <a href="${safeAppUrl}" style="color:#2563eb;text-decoration:none;">${safeAppUrl}</a></p>
              <p style="margin:4px 0;">${linksHtml}</p>
              <p style="margin:6px 0 0;">${escapeEmailHtml(brand.lines[8])}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderEmailDesignTextFooter(brand: EmailBrandOptions = {}, tsMs = Date.now()): string {
  const { lines } = buildFooterLines(brand, tsMs);
  return `\n\n---\n${lines.join("\n")}`;
}

export interface RenderManagedEmailResult {
  ok: boolean;
  error?: string;
  subject: string;
  html: string;
  text: string;
  enabled: boolean;
}

export function renderManagedEmailTemplate(opts: {
  key: EmailTemplateKey;
  subject?: string;
  body?: string;
  enabled?: boolean;
  user?: EmailUserContext;
  extra?: Record<string, string | boolean | number | undefined | null>;
  brand?: EmailBrandOptions;
  tsMs?: number;
  includeCta?: boolean;
}): RenderManagedEmailResult {
  const def = EMAIL_TEMPLATE_DEFS_BY_KEY[opts.key];
  const tsMs = opts.tsMs ?? Date.now();
  const user = opts.user || {};
  const extra = opts.extra || {};
  const rawSubject = typeof opts.subject === "string" && opts.subject.trim() ? opts.subject : def.defaultSubject;
  const rawBody = typeof opts.body === "string" && opts.body.trim() ? opts.body : def.defaultBody;
  const enabled = opts.enabled !== false;

  const subject = fillTemplatePlaceholders(rawSubject, user, extra, tsMs, false).trim();
  const innerHtml = bodyTextToDesignHtml(rawBody, def.tone, user, extra, tsMs);
  const appUrl = (opts.brand?.appUrl || OFFICIAL_SITE_ORIGIN).replace(/\/+$/, "");

  if (!subject || !innerHtml.trim()) {
    return {
      ok: false,
      error: "Template rendered empty subject or body.",
      subject: "",
      html: "",
      text: "",
      enabled,
    };
  }

  const cta =
    opts.includeCta !== false && def.ctaLabel && def.ctaPath
      ? { label: def.ctaLabel, url: `${appUrl}${def.ctaPath}` }
      : null;

  const html = renderEmailDesignShell({
    tone: def.tone,
    icon: def.icon,
    title: def.name,
    bodyHtml: innerHtml,
    cta,
    brand: { ...opts.brand, appUrl },
    tsMs,
  });

  const plainBody = fillTemplatePlaceholders(rawBody, user, extra, tsMs, false)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const text = `${plainBody}${cta ? `\n\n${cta.label}: ${cta.url}` : ""}${renderEmailDesignTextFooter(
    { ...opts.brand, appUrl },
    tsMs
  )}`;

  return {
    ok: true,
    subject,
    html,
    text,
    enabled,
  };
}
