/**
 * Shared Server Readiness Evaluator (Boolean-Only)
 * Evaluates presence and basic format of required runtime bindings WITHOUT ever
 * exposing raw secrets, key prefixes, character lengths, or email addresses.
 */

export interface AdminReadinessReport {
  turnstile: {
    siteKeyConfigured: boolean;
    secretKeyConfigured: boolean;
    ready: boolean;
  };
  auth: {
    serviceAccountConfigured: boolean;
    webApiKeyConfigured: boolean;
  };
  email: {
    resendApiKeyConfigured: boolean;
    resendFromConfigured: boolean;
    resendFromIsFreeMail: boolean;
    resendFromIsSandbox: boolean;
    resendWebhookSecretConfigured: boolean;
    mailjetApiKeyConfigured: boolean;
    mailjetApiSecretConfigured: boolean;
    mailjetFromConfigured: boolean;
    mailjetFromIsFreeMail: boolean;
    mailjetWebhookSecretConfigured: boolean;
    resendReady: boolean;
    mailjetReady: boolean;
  };
  cloudinary: {
    cloudNameConfigured: boolean;
    apiKeyConfigured: boolean;
    apiSecretConfigured: boolean;
    signingReady: boolean;
  };
  cron: {
    cronSecretConfigured: boolean;
  };
  sms: {
    provider: "firebase_phone_auth";
    freeTierDailyLimit: number;
    requiresBlazeForHigherVolume: boolean;
    notice: string;
  };
  verification?: VerificationReadinessReport;
  providerHealth?: {
    state: "healthy" | "provider_blocked";
    provider: "resend" | "mailjet" | "off";
    reason: string;
    since: string | null;
    updatedAt: string;
  } | null;
  turnstileDiagnostics?: {
    windowStartIso: string;
    updatedAt: string;
    counts: Record<string, number>;
    total: number;
  } | null;
}

export interface VerificationReadinessReport {
  settingsConfigured: boolean;
  settingsMasked: string;
  envConfigured: boolean;
  edgeEmits: boolean;
  source: "settings" | "env" | "none";
}

export function maskVerificationToken(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 4) return "••••";
  return `${trimmed.slice(0, 4)}••••`;
}

export function evaluateVerificationReadiness(opts: {
  settingsToken?: unknown;
  envToken?: unknown;
}): VerificationReadinessReport {
  const settingsStr = typeof opts.settingsToken === "string" ? opts.settingsToken.trim() : "";
  const envStr = typeof opts.envToken === "string" ? opts.envToken.trim() : "";
  const settingsConfigured = settingsStr.length > 0;
  const envConfigured = envStr.length > 0;
  const source: VerificationReadinessReport["source"] = settingsConfigured
    ? "settings"
    : envConfigured
    ? "env"
    : "none";
  return {
    settingsConfigured,
    settingsMasked: maskVerificationToken(settingsStr),
    envConfigured,
    edgeEmits: settingsConfigured || envConfigured,
    source,
  };
}

const FREE_MAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.in",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "aol.com",
  "icloud.com",
  "rediffmail.com",
  "proton.me",
  "protonmail.com",
]);

function extractEmailDomain(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const angleMatch = trimmed.match(/<([^<>]+)>/);
  const addr = (angleMatch ? angleMatch[1] : trimmed).trim().toLowerCase();
  const atIdx = addr.lastIndexOf("@");
  if (atIdx < 0) return "";
  return addr.slice(atIdx + 1).trim();
}

function isNonEmpty(val: unknown): boolean {
  return typeof val === "string" && val.trim().length > 0;
}

function hasValidServiceAccount(raw: unknown): boolean {
  if (!raw) return false;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Boolean(
      parsed &&
        typeof parsed === "object" &&
        typeof (parsed as any).client_email === "string" &&
        (parsed as any).client_email.includes("@") &&
        typeof (parsed as any).private_key === "string" &&
        (parsed as any).private_key.includes("PRIVATE KEY")
    );
  } catch {
    return false;
  }
}

export function evaluateServerReadiness(env: Record<string, any> | undefined | null): AdminReadinessReport {
  const e = env || {};

  const turnstileSiteKeyConfigured = isNonEmpty(e.TURNSTILE_SITE_KEY) || isNonEmpty(e.VITE_TURNSTILE_SITE_KEY);
  const turnstileSecretKeyConfigured = isNonEmpty(e.TURNSTILE_SECRET_KEY);

  const serviceAccountConfigured = hasValidServiceAccount(e.FIREBASE_SERVICE_ACCOUNT_KEY);
  const webApiKeyConfigured = isNonEmpty(e.FIREBASE_WEB_API_KEY) || isNonEmpty(e.VITE_FIREBASE_API_KEY);

  const resendApiKeyConfigured = isNonEmpty(e.RESEND_API_KEY);
  const rawResendFrom = isNonEmpty(e.RESEND_FROM_EMAIL) ? e.RESEND_FROM_EMAIL : e.MAIL_FROM;
  const resendFromConfigured = isNonEmpty(rawResendFrom);
  const resendDomain = extractEmailDomain(rawResendFrom);
  const resendFromIsFreeMail = Boolean(resendDomain && FREE_MAIL_DOMAINS.has(resendDomain));
  const resendFromIsSandbox = Boolean(resendDomain === "resend.dev" || resendDomain.endsWith(".resend.dev"));
  const resendWebhookSecretConfigured = isNonEmpty(e.RESEND_WEBHOOK_SECRET);

  const mailjetApiKeyConfigured = isNonEmpty(e.MAILJET_API_KEY);
  const mailjetApiSecretConfigured = isNonEmpty(e.MAILJET_API_SECRET);
  const mailjetFromConfigured = isNonEmpty(e.MAILJET_FROM_EMAIL);
  const mailjetDomain = extractEmailDomain(e.MAILJET_FROM_EMAIL);
  const mailjetFromIsFreeMail = Boolean(mailjetDomain && FREE_MAIL_DOMAINS.has(mailjetDomain));
  const mailjetWebhookSecretConfigured = isNonEmpty(e.MAILJET_WEBHOOK_SECRET);

  const cloudNameConfigured = isNonEmpty(e.CLOUDINARY_CLOUD_NAME) || isNonEmpty(e.VITE_CLOUDINARY_CLOUD_NAME);
  const apiKeyConfigured = isNonEmpty(e.CLOUDINARY_API_KEY);
  const apiSecretConfigured = isNonEmpty(e.CLOUDINARY_API_SECRET);

  const cronSecretConfigured = isNonEmpty(e.CRON_SECRET) || isNonEmpty(e.CLEANUP_CRON_SECRET);

  return {
    turnstile: {
      siteKeyConfigured: turnstileSiteKeyConfigured,
      secretKeyConfigured: turnstileSecretKeyConfigured,
      ready: turnstileSiteKeyConfigured && turnstileSecretKeyConfigured,
    },
    auth: {
      serviceAccountConfigured,
      webApiKeyConfigured,
    },
    email: {
      resendApiKeyConfigured,
      resendFromConfigured,
      resendFromIsFreeMail,
      resendFromIsSandbox,
      resendWebhookSecretConfigured,
      mailjetApiKeyConfigured,
      mailjetApiSecretConfigured,
      mailjetFromConfigured,
      mailjetFromIsFreeMail,
      mailjetWebhookSecretConfigured,
      resendReady: resendApiKeyConfigured,
      mailjetReady: mailjetApiKeyConfigured && mailjetApiSecretConfigured && mailjetFromConfigured,
    },
    cloudinary: {
      cloudNameConfigured,
      apiKeyConfigured,
      apiSecretConfigured,
      signingReady: cloudNameConfigured && apiKeyConfigured && apiSecretConfigured,
    },
    cron: {
      cronSecretConfigured,
    },
    sms: {
      provider: "firebase_phone_auth",
      freeTierDailyLimit: 10,
      requiresBlazeForHigherVolume: true,
      notice: "Firebase Phone Auth allows up to 10 free SMS verifications per day on the Spark plan. Higher SMS volume requires the Blaze pay-as-you-go plan.",
    },
    verification: evaluateVerificationReadiness({
      settingsToken: e.SETTINGS_GOOGLE_SITE_VERIFICATION,
      envToken: e.GOOGLE_SITE_VERIFICATION,
    }),
  };
}
