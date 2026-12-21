import {
  DEFAULT_EMAIL_QUOTA_SETTINGS,
  resolveEmailProvider,
} from "./default-site-settings";
import {
  DEFAULT_EMAIL_TEMPLATE_DEFS,
  EMAIL_TEMPLATE_DEFS_BY_KEY,
  SAMPLE_EMAIL_CONTEXT,
  SAMPLE_EMAIL_USER,
  getDefaultEmailTemplateRecord,
  isValidEmailTemplateKey,
  renderManagedEmailTemplate,
  validateEmailTemplate,
  type EmailTemplateKey,
  type EmailTemplateRecord,
} from "./email-design";
import {
  buildAdminTestEmail,
  buildTurnstileUnavailableAlertEmail,
  isForcedEmailEvent,
  maskEmailAddress,
  resolveAndRenderManagedTemplate,
  type TransactionalEmailEvent,
} from "./email-templates";
import { resolveServerWebmasterUid } from "./webmaster-config";
import {
  MAIL_MAX_ATTEMPTS,
  MAIL_RETRY_MIN_DELAY_MS,
  WEBMASTER_TEST_EMAIL_DAILY_LIMIT,
} from "./auth-policy";
import type {
  EmailProviderMode,
  EmailQuotaSettings,
  MailLogStatus,
  MailWebhookProvider,
  ProviderHealthRecord,
  ProviderWebhookStatus,
} from "./types";
import {
  MAIL_WEBHOOK_TOLERANCE_SECONDS,
  constantTimeEqualStrings,
  getEmailSuppression,
  getWebhookStatusSummary,
} from "./mail-webhook-core";

export const EMAIL_RETRY_MIN_DELAY_MS = MAIL_RETRY_MIN_DELAY_MS;
export const EMAIL_MAX_ATTEMPTS = MAIL_MAX_ATTEMPTS;
export { WEBMASTER_TEST_EMAIL_DAILY_LIMIT, constantTimeEqualStrings };
export const EMAIL_PROVIDER_TIMEOUT_MS = 10_000;
export const RESEND_WEBHOOK_TOLERANCE_SECONDS = MAIL_WEBHOOK_TOLERANCE_SECONDS;
export const PROVIDER_HEALTH_DOC_PATH = "mail_state/provider_health";
export const PROVIDER_BLOCKED_BANNER_NEXT_STEP =
  "Contact the provider's support, or switch provider; Firebase verify and reset emails are not affected.";

export type ProviderErrorCategory =
  | "provider_blocked"
  | "rate_limited"
  | "transient"
  | "permanent";

export interface ClassifiedProviderError {
  category: ProviderErrorCategory;
  retryable: boolean;
  sanitizedReason: string;
}

const PROVIDER_BLOCKED_PATTERNS = [
  /account\s+temporarily\s+blocked/i,
  /temporarily\s+blocked/i,
  /account\s+(?:has\s+been\s+)?suspended/i,
  /\bsuspended\b/i,
  /\bunauthorized\b/i,
  /invalid\s+api\s+key/i,
  /api\s+key\s+(?:is\s+)?(?:invalid|revoked|expired|disabled)/i,
  /account\s+(?:is\s+)?(?:disabled|blocked|restricted|locked)/i,
  /forbidden/i,
];

function sanitizeProviderReason(raw: string, statusCode: number): string {
  const cleaned = String(raw || "")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\b(re|mj|sk)_[A-Za-z0-9_-]{8,}\b/g, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  if (cleaned) return `HTTP ${statusCode}: ${cleaned}`;
  return `HTTP ${statusCode}`;
}

export function classifyProviderError(
  statusCode: number,
  message?: string
): ClassifiedProviderError {
  const text = String(message || "");
  const isBlockedStatus = statusCode === 401 || statusCode === 403;
  const isBlockedMessage = PROVIDER_BLOCKED_PATTERNS.some((re) => re.test(text));
  if (isBlockedStatus || isBlockedMessage) {
    return {
      category: "provider_blocked",
      retryable: false,
      sanitizedReason: sanitizeProviderReason(text || "Provider authentication or account blocked", statusCode),
    };
  }
  if (statusCode === 429) {
    return {
      category: "rate_limited",
      retryable: true,
      sanitizedReason: sanitizeProviderReason(text || "Rate limit exceeded", statusCode),
    };
  }
  if (statusCode >= 500 || statusCode === 0) {
    return {
      category: "transient",
      retryable: true,
      sanitizedReason: sanitizeProviderReason(text || "Temporary provider error", statusCode),
    };
  }
  return {
    category: "permanent",
    retryable: false,
    sanitizedReason: sanitizeProviderReason(text || "Provider rejected request", statusCode),
  };
}

export function buildProviderBlockedAlertId(
  provider: EmailProviderMode,
  nowMs: number = Date.now(),
  recipientUid?: string
): string {
  const { dayKey } = getDateKeys(nowMs);
  const compactDay = dayKey.replace(/-/g, "");
  const suffix = recipientUid ? `_${recipientUid}` : "";
  return `notif_sys_mail_blocked_${provider}_${compactDay}${suffix}`;
}

export async function getProviderHealth(
  store: MailStoreAdapter
): Promise<ProviderHealthRecord | null> {
  const doc = await store.getDoc(PROVIDER_HEALTH_DOC_PATH).catch(() => null);
  if (!doc || (doc.state !== "healthy" && doc.state !== "provider_blocked")) {
    return null;
  }
  return {
    state: doc.state,
    provider: (doc.provider === "resend" || doc.provider === "mailjet" || doc.provider === "off"
      ? doc.provider
      : "resend") as EmailProviderMode,
    reason: typeof doc.reason === "string" ? doc.reason : "",
    since: typeof doc.since === "string" ? doc.since : null,
    updatedAt: typeof doc.updatedAt === "string" ? doc.updatedAt : "",
  };
}

async function notifyWebmastersProviderBlocked(
  store: MailStoreAdapter,
  env: MailEnvBindings,
  provider: EmailProviderMode,
  reason: string,
  nowMs: number
): Promise<void> {
  const targetUids = new Set<string>();
  const wmUid = resolveServerWebmasterUid(env);
  if (wmUid) targetUids.add(wmUid);

  if (targetUids.size === 0) {
    const queried = await store
      .runQueryField("users", "role", "EQUAL", "webmaster", 10)
      .catch(() => []);
    for (const u of queried) {
      if (u && typeof u.id === "string" && u.id) targetUids.add(u.id);
    }
  }
  if (targetUids.size === 0) return;

  const nowIso = new Date(nowMs).toISOString();
  for (const uid of targetUids) {
    const notifId = buildProviderBlockedAlertId(provider, nowMs, uid);
    const payload = {
      userId: uid,
      type: "system_alert",
      title: `Email provider blocked (${provider.toUpperCase()})`,
      message: `${reason}. ${PROVIDER_BLOCKED_BANNER_NEXT_STEP}`,
      link: "/webmaster/settings?tab=email",
      read: false,
      severity: "critical",
      dedupKey: notifId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    if (typeof store.createDocIfAbsent === "function") {
      await store.createDocIfAbsent(`notifications/${notifId}`, payload).catch(() => {});
    } else {
      const existing = await store.getDoc(`notifications/${notifId}`).catch(() => null);
      if (!existing) {
        await store.setDoc(`notifications/${notifId}`, payload, false).catch(() => {});
      }
    }
  }
}

export async function recordProviderBlocked(
  store: MailStoreAdapter,
  env: MailEnvBindings,
  provider: EmailProviderMode,
  sanitizedReason: string,
  nowMs: number = Date.now()
): Promise<ProviderHealthRecord> {
  const existing = await getProviderHealth(store);
  const nowIso = new Date(nowMs).toISOString();
  const since =
    existing && existing.state === "provider_blocked" && existing.provider === provider && existing.since
      ? existing.since
      : nowIso;
  const record: ProviderHealthRecord = {
    state: "provider_blocked",
    provider,
    reason: sanitizedReason,
    since,
    updatedAt: nowIso,
  };
  await store.setDoc(PROVIDER_HEALTH_DOC_PATH, record, false).catch(() => {});
  await notifyWebmastersProviderBlocked(store, env, provider, sanitizedReason, nowMs).catch(() => {});
  return record;
}

export async function clearProviderHealth(
  store: MailStoreAdapter,
  provider: EmailProviderMode,
  nowMs: number = Date.now()
): Promise<void> {
  const nowIso = new Date(nowMs).toISOString();
  await store
    .setDoc(
      PROVIDER_HEALTH_DOC_PATH,
      {
        state: "healthy",
        provider,
        reason: "",
        since: null,
        updatedAt: nowIso,
      },
      false
    )
    .catch(() => {});
}

export interface MailEnvBindings {
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  RESEND_WEBHOOK_SECRET?: string;
  MAIL_FROM?: string;
  MAILJET_API_KEY?: string;
  MAILJET_API_SECRET?: string;
  MAILJET_FROM_EMAIL?: string;
  MAILJET_FROM_NAME?: string;
  MAILJET_WEBHOOK_SECRET?: string;
  APP_URL?: string;
  SITE_URL?: string;
  VITE_APP_URL?: string;
  WEBMASTER_UID?: string;
  BOOTSTRAP_ACCOUNT_UID?: string;
}

export interface MailStoreAdapter {
  getDoc: (path: string) => Promise<Record<string, any> | null>;
  setDoc: (path: string, data: Record<string, any>, merge?: boolean) => Promise<void>;
  createDocIfAbsent?: (path: string, data: Record<string, any>) => Promise<"created" | "exists">;
  addDoc: (collectionPath: string, data: Record<string, any>) => Promise<string>;
  deleteDoc: (path: string) => Promise<void>;
  listCollection: (
    collectionPath: string,
    maxDocs?: number
  ) => Promise<Array<{ id: string; [key: string]: any }>>;
  runQueryField: (
    collectionId: string,
    fieldPath: string,
    op: "EQUAL" | "IN",
    value: string | boolean | string[],
    limit?: number
  ) => Promise<Array<{ id: string; [key: string]: any }>>;
  incrementQuotaField: (
    docPath: string,
    fieldsData: Record<string, any>,
    counterField: string,
    timestampField: string,
    delta?: number
  ) => Promise<void>;
}

export type AccountLifecycleMailEvent =
  | "email_change_verification"
  | "registration_welcome"
  | "email_changed_notice"
  | "mobile_changed_notice"
  | "password_reset_notice"
  | "username_recovery"
  | "password_updated_notice";

export interface SendMailInput {
  event:
    | TransactionalEmailEvent
    | AccountLifecycleMailEvent
    | "admin_test"
    | "turnstile_alert";
  to: string;
  subject: string;
  html: string;
  text: string;
  uid?: string | null;
  groupId?: string | null;
  recipientName?: string;
  actorUid?: string;
  actorEmail?: string;
  critical?: boolean;
  isForced?: boolean;
  userData?: Record<string, any> | null;
  idempotencyKey?: string;
  providerOverride?: EmailProviderMode;
  existingMailLogId?: string;
  attemptNumber?: number;
  maxAttempts?: number;
  skipQueueInsert?: boolean;
}

export interface SendMailResult {
  success: boolean;
  sent: boolean;
  skipped: boolean;
  queued?: boolean;
  duplicate?: boolean;
  status: MailLogStatus;
  reason?: string;
  provider: EmailProviderMode;
  id?: string | null;
  mailLogId: string;
  statusCode?: number;
  errorSummary?: string;
  retryable?: boolean;
  nextRetryAt?: string | null;
}

function getDateKeys(nowMs = Date.now()): { dayKey: string; monthKey: string; iso: string } {
  const iso = new Date(nowMs).toISOString();
  return {
    dayKey: iso.slice(0, 10),
    monthKey: iso.slice(0, 7),
    iso,
  };
}

function generateMailId(prefix = "mail"): string {
  const bytes = new Uint8Array(8);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

export async function sha256HexSafe(input: string): Promise<string> {
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    const data = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback non-cryptographic hash only for limited VM unit sandboxes without SubtleCrypto
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function normalizeQuotaSettings(raw: unknown): EmailQuotaSettings {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
  const toCap = (val: unknown, fallback: number, min: number, max: number) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
  };
  return {
    resendDailyCap: toCap(obj.resendDailyCap, DEFAULT_EMAIL_QUOTA_SETTINGS.resendDailyCap, 1, 100000),
    resendMonthlyCap: toCap(obj.resendMonthlyCap, DEFAULT_EMAIL_QUOTA_SETTINGS.resendMonthlyCap, 1, 1000000),
    mailjetDailyCap: toCap(obj.mailjetDailyCap, DEFAULT_EMAIL_QUOTA_SETTINGS.mailjetDailyCap, 1, 100000),
    mailjetMonthlyCap: toCap(obj.mailjetMonthlyCap, DEFAULT_EMAIL_QUOTA_SETTINGS.mailjetMonthlyCap, 1, 1000000),
    safetyReservePercent: toCap(
      obj.safetyReservePercent,
      DEFAULT_EMAIL_QUOTA_SETTINGS.safetyReservePercent,
      50,
      99
    ),
  };
}

export function resolveActiveEmailFromConfig(
  provider: EmailProviderMode,
  env: MailEnvBindings
): { email: string; name: string; rawFrom: string } {
  if (provider === "mailjet") {
    const raw = String(env.MAILJET_FROM_EMAIL || env.MAIL_FROM || "").trim();
    const match = raw.match(/^\s*([^<>]+?)\s*<([^<>]+)>\s*$/);
    const email = (match ? match[2] : raw).trim();
    const name = String(env.MAILJET_FROM_NAME || (match ? match[1] : "") || "LinkCloud").trim();
    return { email, name, rawFrom: name && email ? `${name} <${email}>` : email };
  }
  const raw = String(
    env.RESEND_FROM_EMAIL || env.MAIL_FROM || "LinkCloud Security <noreply@resend.dev>"
  ).trim();
  const match = raw.match(/^\s*([^<>]+?)\s*<([^<>]+)>\s*$/);
  return {
    email: (match ? match[2] : raw).trim(),
    name: (match ? match[1] : "LinkCloud").trim(),
    rawFrom: raw,
  };
}

export function isProviderConfigured(provider: EmailProviderMode, env: MailEnvBindings): boolean {
  if (provider === "off") return false;
  if (provider === "mailjet") {
    const key = String(env.MAILJET_API_KEY || "").trim();
    const secret = String(env.MAILJET_API_SECRET || "").trim();
    const from = resolveActiveEmailFromConfig("mailjet", env).email;
    return Boolean(key && secret && from && from.includes("@"));
  }
  const apiKey = String(env.RESEND_API_KEY || "").trim();
  return Boolean(apiKey);
}

export function shouldSkipOptionalPreference(
  event: SendMailInput["event"],
  userData: Record<string, any> | null | undefined,
  isForced: boolean
): string | null {
  if (!userData || isForced) return null;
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

async function emitQuotaThresholdAlert(
  store: MailStoreAdapter,
  env: MailEnvBindings,
  opts: {
    provider: Exclude<EmailProviderMode, "off">;
    periodType: "daily" | "monthly";
    periodKey: string;
    docPath: string;
    count: number;
    cap: number;
    percent: number;
    threshold: 70 | 85 | 90 | 100;
  }
): Promise<void> {
  const flagField = `alert${opts.threshold}Sent`;
  const existing = await store.getDoc(opts.docPath).catch(() => null);
  if (existing && existing[flagField] === true) {
    return;
  }
  const nowIso = new Date().toISOString();
  await store
    .setDoc(
      opts.docPath,
      {
        [flagField]: true,
        updatedAt: nowIso,
      },
      true
    )
    .catch(() => {});

  const label = opts.provider.toUpperCase();
  const title =
    opts.threshold === 100
      ? `Email Quota Exhausted (${label} ${opts.periodType})`
      : `Email Quota Alert: ${opts.threshold}% Reached (${label} ${opts.periodType})`;
  const message =
    opts.threshold === 100
      ? `${label} ${opts.periodType} email quota reached ${opts.count}/${opts.cap} (${opts.periodKey}). Non-queued transactional emails are paused until reset or provider switch.`
      : opts.threshold === 90
      ? `${label} ${opts.periodType} email usage reached ${opts.count}/${opts.cap} (${Math.round(
          opts.percent
        )}%). Safety reserve active: only critical security/moderation notices will send.`
      : `${label} ${opts.periodType} email usage reached ${opts.count}/${opts.cap} (${Math.round(
          opts.percent
        )}%) for ${opts.periodKey}.`;

  await store
    .addDoc("audit_logs", {
      action: "EMAIL_QUOTA_THRESHOLD",
      actorUid: "system",
      actorEmail: "",
      provider: opts.provider,
      periodType: opts.periodType,
      periodKey: opts.periodKey,
      threshold: opts.threshold,
      count: opts.count,
      cap: opts.cap,
      details: message,
      createdAt: nowIso,
      timestamp: nowIso,
    })
    .catch(() => {});

  const wmDocs = await store.listCollection("webmaster", 10).catch(() => []);
  const targetUids = new Set<string>();
  for (const wm of wmDocs) {
    if (wm?.active !== false && typeof wm?.id === "string" && wm.id) {
      targetUids.add(wm.id);
    }
  }
  const configuredUid = resolveServerWebmasterUid(env as any);
  if (configuredUid) targetUids.add(configuredUid);

  for (const wmUid of targetUids) {
    await store
      .addDoc("notifications", {
        userId: wmUid,
        type: "system_alert",
        title,
        message,
        read: false,
        createdAt: nowIso,
      })
      .catch(() => {});
  }
}

async function checkAndConsumeQuota(
  store: MailStoreAdapter,
  env: MailEnvBindings,
  provider: Exclude<EmailProviderMode, "off">,
  quotaSettings: EmailQuotaSettings,
  isCritical: boolean
): Promise<{ allowed: true } | { allowed: false; reason: string; detail: string }> {
  const { dayKey, monthKey, iso } = getDateKeys();
  const dailyPath = `emailQuota/${provider}_d_${dayKey}`;
  const monthlyPath = `emailQuota/${provider}_m_${monthKey}`;

  const dailyCap =
    provider === "resend" ? quotaSettings.resendDailyCap : quotaSettings.mailjetDailyCap;
  const monthlyCap =
    provider === "resend" ? quotaSettings.resendMonthlyCap : quotaSettings.mailjetMonthlyCap;
  const reservePct = quotaSettings.safetyReservePercent;

  const [dailyDoc, monthlyDoc] = await Promise.all([
    store.getDoc(dailyPath).catch(() => null),
    store.getDoc(monthlyPath).catch(() => null),
  ]);

  const currentDayCount = Number(dailyDoc?.count || 0);
  const currentMonthCount = Number(monthlyDoc?.count || 0);

  const dayPctBefore = (currentDayCount / dailyCap) * 100;
  const monthPctBefore = (currentMonthCount / monthlyCap) * 100;

  // Hard limit 100%: blocks all outbound mail
  if (currentDayCount >= dailyCap || currentMonthCount >= monthlyCap) {
    if (currentDayCount >= dailyCap) {
      await emitQuotaThresholdAlert(store, env, {
        provider,
        periodType: "daily",
        periodKey: dayKey,
        docPath: dailyPath,
        count: currentDayCount,
        cap: dailyCap,
        percent: dayPctBefore,
        threshold: 100,
      });
    }
    if (currentMonthCount >= monthlyCap) {
      await emitQuotaThresholdAlert(store, env, {
        provider,
        periodType: "monthly",
        periodKey: monthKey,
        docPath: monthlyPath,
        count: currentMonthCount,
        cap: monthlyCap,
        percent: monthPctBefore,
        threshold: 100,
      });
    }
    return {
      allowed: false,
      reason: "quota_100_exhausted",
      detail: `${provider} email quota reached 100% cap (${currentDayCount}/${dailyCap} daily, ${currentMonthCount}/${monthlyCap} monthly).`,
    };
  }

  // Safety reserve (default 90%): only critical notices pass above reserve threshold
  if (!isCritical && (dayPctBefore >= reservePct || monthPctBefore >= reservePct)) {
    if (dayPctBefore >= reservePct) {
      await emitQuotaThresholdAlert(store, env, {
        provider,
        periodType: "daily",
        periodKey: dayKey,
        docPath: dailyPath,
        count: currentDayCount,
        cap: dailyCap,
        percent: dayPctBefore,
        threshold: 90,
      });
    }
    if (monthPctBefore >= reservePct) {
      await emitQuotaThresholdAlert(store, env, {
        provider,
        periodType: "monthly",
        periodKey: monthKey,
        docPath: monthlyPath,
        count: currentMonthCount,
        cap: monthlyCap,
        percent: monthPctBefore,
        threshold: 90,
      });
    }
    return {
      allowed: false,
      reason: "quota_safety_reserve",
      detail: `${provider} safety reserve (${reservePct}%) reserved for critical notices.`,
    };
  }

  // Consume 1 slot atomically
  await Promise.all([
    store
      .incrementQuotaField(
        dailyPath,
        { provider, periodType: "daily", periodKey: dayKey, cap: dailyCap, createdAt: iso },
        "count",
        "updatedAt",
        1
      )
      .catch(() => {}),
    store
      .incrementQuotaField(
        monthlyPath,
        { provider, periodType: "monthly", periodKey: monthKey, cap: monthlyCap, createdAt: iso },
        "count",
        "updatedAt",
        1
      )
      .catch(() => {}),
  ]);

  const nextDayCount = currentDayCount + 1;
  const nextMonthCount = currentMonthCount + 1;
  const nextDayPct = (nextDayCount / dailyCap) * 100;
  const nextMonthPct = (nextMonthCount / monthlyCap) * 100;

  const checkCrossings = async (
    periodType: "daily" | "monthly",
    periodKey: string,
    docPath: string,
    count: number,
    cap: number,
    pct: number
  ) => {
    const thresholds: Array<70 | 85 | 90 | 100> = [70, 85, 90, 100];
    for (const th of thresholds) {
      const effectiveTh = th === 90 ? reservePct : th;
      if (pct >= effectiveTh) {
        await emitQuotaThresholdAlert(store, env, {
          provider,
          periodType,
          periodKey,
          docPath,
          count,
          cap,
          percent: pct,
          threshold: th,
        });
      }
    }
  };

  await Promise.all([
    checkCrossings("daily", dayKey, dailyPath, nextDayCount, dailyCap, nextDayPct),
    checkCrossings("monthly", monthKey, monthlyPath, nextMonthCount, monthlyCap, nextMonthPct),
  ]);

  return { allowed: true };
}

interface ProviderDispatchOutcome {
  ok: boolean;
  providerMessageId?: string | null;
  statusCode: number;
  retryable: boolean;
  blocked?: boolean;
  errorSummary?: string;
}

async function dispatchResendSingle(opts: {
  env: MailEnvBindings;
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
  mailLogId: string;
}): Promise<ProviderDispatchOutcome> {
  const apiKey = String(opts.env.RESEND_API_KEY || "").trim();
  const fromCfg = resolveActiveEmailFromConfig("resend", opts.env);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EMAIL_PROVIDER_TIMEOUT_MS);

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": opts.idempotencyKey,
      },
      body: JSON.stringify({
        from: fromCfg.rawFrom,
        to: [opts.to],
        subject: opts.subject,
        html: opts.html,
        text: opts.text,
        headers: {
          "X-LinkCloud-Mail-Id": opts.mailLogId,
        },
        tags: [
          {
            name: "log_id",
            value: opts.mailLogId,
          },
        ],
      }),
      signal: controller.signal,
    });

    if (res.ok) {
      const data: any = await res.json().catch(() => ({}));
      return {
        ok: true,
        providerMessageId: data?.id ? String(data.id) : null,
        statusCode: res.status,
        retryable: false,
      };
    }

    const errText = await res.text().catch(() => "");
    const classified = classifyProviderError(res.status, errText);
    return {
      ok: false,
      statusCode: res.status,
      retryable: classified.retryable,
      blocked: classified.category === "provider_blocked",
      errorSummary: `Resend ${classified.sanitizedReason}`,
    };
  } catch (err: any) {
    const isAbort = err?.name === "AbortError";
    return {
      ok: false,
      statusCode: isAbort ? 504 : 502,
      retryable: true,
      errorSummary: isAbort
        ? `Resend request timed out after ${EMAIL_PROVIDER_TIMEOUT_MS}ms`
        : String(err?.message || "Resend network error").slice(0, 180),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function dispatchMailjetSingle(opts: {
  env: MailEnvBindings;
  to: string;
  recipientName?: string;
  subject: string;
  html: string;
  text: string;
  mailLogId: string;
}): Promise<ProviderDispatchOutcome> {
  const apiKey = String(opts.env.MAILJET_API_KEY || "").trim();
  const apiSecret = String(opts.env.MAILJET_API_SECRET || "").trim();
  const fromCfg = resolveActiveEmailFromConfig("mailjet", opts.env);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EMAIL_PROVIDER_TIMEOUT_MS);

  try {
    const authToken = btoa(`${apiKey}:${apiSecret}`);
    const res = await fetch("https://api.mailjet.com/v3.1/send", {
      method: "POST",
      headers: {
        Authorization: `Basic ${authToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        Messages: [
          {
            From: {
              Email: fromCfg.email,
              Name: fromCfg.name || "LinkCloud",
            },
            To: [
              {
                Email: opts.to,
                ...(opts.recipientName ? { Name: opts.recipientName } : {}),
              },
            ],
            Subject: opts.subject,
            TextPart: opts.text,
            HTMLPart: opts.html,
            CustomID: opts.mailLogId,
          },
        ],
      }),
      signal: controller.signal,
    });

    const data: any = await res.json().catch(() => null);
    if (res.ok) {
      const msg = Array.isArray(data?.Messages) ? data.Messages[0] : null;
      const msgStatus = String(msg?.Status || "").toLowerCase();
      if (!msg || msgStatus === "success" || res.status === 200) {
        const messageId =
          msg?.To?.[0]?.MessageID !== undefined
            ? String(msg.To[0].MessageID)
            : msg?.MessageID !== undefined
            ? String(msg.MessageID)
            : null;
        return {
          ok: true,
          providerMessageId: messageId,
          statusCode: res.status,
          retryable: false,
        };
      }
      const errDetail = msg?.Errors?.[0]?.ErrorMessage || JSON.stringify(msg?.Errors || msg);
      const errCode = Number(msg?.Errors?.[0]?.StatusCode || res.status || 400);
      const classified = classifyProviderError(errCode, String(errDetail || ""));
      return {
        ok: false,
        statusCode: errCode,
        retryable: classified.retryable,
        blocked: classified.category === "provider_blocked",
        errorSummary: `Mailjet ${classified.sanitizedReason}`,
      };
    }

    const errMsg =
      data?.ErrorMessage ||
      data?.Messages?.[0]?.Errors?.[0]?.ErrorMessage ||
      `HTTP ${res.status}`;
    const classified = classifyProviderError(res.status, String(errMsg || ""));
    return {
      ok: false,
      statusCode: res.status,
      retryable: classified.retryable,
      blocked: classified.category === "provider_blocked",
      errorSummary: `Mailjet ${classified.sanitizedReason}`,
    };
  } catch (err: any) {
    const isAbort = err?.name === "AbortError";
    return {
      ok: false,
      statusCode: isAbort ? 504 : 502,
      retryable: true,
      errorSummary: isAbort
        ? `Mailjet request timed out after ${EMAIL_PROVIDER_TIMEOUT_MS}ms`
        : String(err?.message || "Mailjet network error").slice(0, 180),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendMail(
  store: MailStoreAdapter,
  env: MailEnvBindings,
  input: SendMailInput
): Promise<SendMailResult> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const mailLogId = input.existingMailLogId || generateMailId("mail");
  const attemptNumber = input.attemptNumber || 1;
  const maxAttempts = input.maxAttempts || EMAIL_MAX_ATTEMPTS;

  const isAccountSecurityEvent =
    input.event === "email_change_verification" ||
    input.event === "registration_welcome" ||
    input.event === "email_changed_notice" ||
    input.event === "mobile_changed_notice" ||
    input.event === "password_reset_notice" ||
    input.event === "username_recovery" ||
    input.event === "password_updated_notice";

  const isForced =
    typeof input.isForced === "boolean"
      ? input.isForced
      : isAccountSecurityEvent ||
        input.event === "admin_test" ||
        input.event === "turnstile_alert"
      ? true
      : isForcedEmailEvent(input.event as TransactionalEmailEvent);

  const isCritical =
    typeof input.critical === "boolean"
      ? input.critical
      : isForced || isAccountSecurityEvent || input.event === "turnstile_alert";

  const siteSettings = await store.getDoc("settings/site").catch(() => null);
  const provider: EmailProviderMode =
    input.providerOverride || resolveEmailProvider(siteSettings);
  const quotaSettings = normalizeQuotaSettings(siteSettings?.emailQuotaSettings);

  const writeMailLog = async (fields: Record<string, any>) => {
    const docData = {
      event: input.event,
      uid: input.uid ?? null,
      groupId: input.groupId ?? null,
      recipientMasked: input.to ? maskEmailAddress(input.to) : "",
      provider,
      isForced,
      critical: isCritical,
      actorUid: input.actorUid || "system",
      actorEmail: input.actorEmail || "",
      attempts: attemptNumber,
      maxAttempts,
      updatedAt: nowIso,
      ...fields,
      ...(input.existingMailLogId ? {} : { createdAt: nowIso }),
    };
    await store.setDoc(`mail_logs/${mailLogId}`, docData, Boolean(input.existingMailLogId)).catch(async () => {
      // Fallback for legacy mocks that only implement addDoc
      await store.addDoc("mail_logs", { id: mailLogId, ...docData }).catch(() => {});
    });
  };

  // 1. User notification preference check (skipped before idempotency/quota)
  const optOutReason = shouldSkipOptionalPreference(input.event, input.userData, isForced);
  if (optOutReason) {
    await writeMailLog({ status: "skipped", reason: optOutReason, retryable: false });
    return {
      success: true,
      sent: false,
      skipped: true,
      status: "skipped",
      reason: optOutReason,
      provider,
      mailLogId,
    };
  }

  // 2. Recipient sanity check
  const recipient = String(input.to || "").trim();
  if (!recipient || !recipient.includes("@")) {
    await writeMailLog({ status: "skipped", reason: "no_recipient_email", retryable: false });
    return {
      success: true,
      sent: false,
      skipped: true,
      status: "skipped",
      reason: "no_recipient_email",
      provider,
      mailLogId,
    };
  }

  // 3. Explicit provider off mode
  if (provider === "off") {
    await writeMailLog({ status: "skipped", reason: "provider_off", retryable: false });
    return {
      success: true,
      sent: false,
      skipped: true,
      status: "skipped",
      reason: "provider_off",
      provider,
      mailLogId,
    };
  }

  // 4. Env credentials check
  if (!isProviderConfigured(provider, env)) {
    await writeMailLog({ status: "skipped", reason: "not_configured", retryable: false });
    return {
      success: true,
      sent: false,
      skipped: true,
      status: "skipped",
      reason: "not_configured",
      provider,
      mailLogId,
    };
  }

  // 4a. Provider health gate: when active provider is marked provider_blocked,
  // allow admin_test probes so recovery can clear the state; skip optional mail;
  // fail essential/forced mail loudly without hitting the blocked provider.
  if (input.event !== "admin_test") {
    const providerHealth = await getProviderHealth(store);
    if (
      providerHealth &&
      providerHealth.state === "provider_blocked" &&
      providerHealth.provider === provider
    ) {
      await notifyWebmastersProviderBlocked(
        store,
        env,
        provider,
        providerHealth.reason || `${provider.toUpperCase()} blocked`,
        nowMs
      ).catch(() => {});

      if (!isCritical && !isForced) {
        await writeMailLog({
          status: "skipped_blocked",
          reason: "provider_blocked",
          errorSummary: providerHealth.reason || "Provider account blocked",
          retryable: false,
          nextRetryAt: null,
        });
        if (input.existingMailLogId) {
          await store.deleteDoc(`email_queue/${mailLogId}`).catch(() => {});
        }
        return {
          success: true,
          sent: false,
          skipped: true,
          queued: false,
          status: "skipped_blocked",
          reason: "provider_blocked",
          provider,
          mailLogId,
          errorSummary: providerHealth.reason || "Provider account blocked",
          retryable: false,
        };
      }

      await writeMailLog({
        status: "failed",
        reason: "provider_blocked",
        errorSummary: providerHealth.reason || "Provider account blocked",
        statusCode: 503,
        retryable: false,
        nextRetryAt: null,
      });
      if (input.existingMailLogId) {
        await store.deleteDoc(`email_queue/${mailLogId}`).catch(() => {});
      }
      return {
        success: false,
        sent: false,
        skipped: false,
        queued: false,
        status: "failed",
        reason: "provider_blocked",
        provider,
        mailLogId,
        statusCode: 503,
        errorSummary: providerHealth.reason || "Provider account blocked",
        retryable: false,
      };
    }
  }

  // 4b. Suppression gate (server-only mail_suppressions by hashed email)
  // Hard bounces suppress ALL mail; complaints and unsubscribes suppress OPTIONAL templates only.
  const suppression = await getEmailSuppression(store, recipient);
  if (suppression) {
    const shouldSuppress =
      suppression.reason === "hard_bounce" ||
      (!isForced && (suppression.reason === "complaint" || suppression.reason === "unsubscribe"));
    if (shouldSuppress) {
      const suppReason = `suppressed_${suppression.reason}`;
      await writeMailLog({
        status: "skipped_suppressed",
        reason: suppReason,
        retryable: false,
        nextRetryAt: null,
      });
      if (input.existingMailLogId) {
        await store.deleteDoc(`email_queue/${mailLogId}`).catch(() => {});
      }
      return {
        success: true,
        sent: false,
        skipped: true,
        status: "skipped_suppressed",
        reason: suppReason,
        provider,
        mailLogId,
      };
    }
  }

  // 5. Idempotency check (for explicit caller keys)
  const callerKey = String(input.idempotencyKey || "").trim();
  let idemDocPath = "";
  const effectiveIdempotencyKey =
    callerKey ||
    `lc-${input.event}-${input.uid || maskEmailAddress(recipient)}-${nowMs}-${mailLogId.slice(-6)}`;

  if (callerKey && !input.existingMailLogId) {
    const idemHash = await sha256HexSafe(callerKey);
    idemDocPath = `emailIdempotency/${idemHash}`;
    const existingIdem = await store.getDoc(idemDocPath).catch(() => null);
    if (
      existingIdem &&
      (existingIdem.status === "accepted" ||
        existingIdem.status === "delivered" ||
        existingIdem.status === "queued")
    ) {
      return {
        success: true,
        sent: existingIdem.status === "accepted" || existingIdem.status === "delivered",
        skipped: true,
        duplicate: true,
        queued: existingIdem.status === "queued",
        status: existingIdem.status,
        reason: "idempotent_duplicate",
        provider: existingIdem.provider || provider,
        id: existingIdem.providerMessageId || null,
        mailLogId: existingIdem.mailLogId || mailLogId,
      };
    }
  }

  // 6. Atomic daily/monthly quota check & reservation
  const quotaGate = await checkAndConsumeQuota(store, env, provider, quotaSettings, isCritical);
  if (!quotaGate.allowed) {
    await writeMailLog({
      status: "skipped_quota",
      reason: quotaGate.reason,
      errorSummary: quotaGate.detail,
      retryable: false,
    });
    return {
      success: true,
      sent: false,
      skipped: true,
      status: "skipped_quota",
      reason: quotaGate.reason,
      errorSummary: quotaGate.detail,
      provider,
      mailLogId,
    };
  }

  // 7. Single-provider dispatch (ZERO automatic fallback)
  const dispatchOutcome =
    provider === "mailjet"
      ? await dispatchMailjetSingle({
          env,
          to: recipient,
          recipientName: input.recipientName,
          subject: input.subject,
          html: input.html,
          text: input.text,
          mailLogId,
        })
      : await dispatchResendSingle({
          env,
          to: recipient,
          subject: input.subject,
          html: input.html,
          text: input.text,
          idempotencyKey: effectiveIdempotencyKey,
          mailLogId,
        });

  if (dispatchOutcome.ok) {
    await writeMailLog({
      status: "accepted",
      reason: "accepted_by_provider",
      providerMessageId: dispatchOutcome.providerMessageId || null,
      ...(provider === "resend" && dispatchOutcome.providerMessageId
        ? { resendId: dispatchOutcome.providerMessageId }
        : {}),
      idempotencyKey: effectiveIdempotencyKey,
      retryable: false,
      nextRetryAt: null,
      errorSummary: null,
      statusCode: dispatchOutcome.statusCode,
    });

    if (idemDocPath) {
      await store
        .setDoc(
          idemDocPath,
          {
            idempotencyKey: callerKey,
            mailLogId,
            provider,
            status: "accepted",
            providerMessageId: dispatchOutcome.providerMessageId || null,
            updatedAt: nowIso,
          },
          true
        )
        .catch(() => {});
    }

    if (input.existingMailLogId) {
      await store.deleteDoc(`email_queue/${mailLogId}`).catch(() => {});
    }

    return {
      success: true,
      sent: true,
      skipped: false,
      status: "accepted",
      reason: "accepted_by_provider",
      provider,
      id: dispatchOutcome.providerMessageId || null,
      mailLogId,
      statusCode: dispatchOutcome.statusCode,
    };
  }

  // Handle failed provider call:
  // - provider_blocked (401/403/suspended): terminal, NEVER retried, persist health + 24h webmaster alert
  // - transient (429/5xx/timeout): queue for +15m (if attempts < maxAttempts)
  // - other 4xx: fail permanently
  if (dispatchOutcome.blocked) {
    const blockedSummary = dispatchOutcome.errorSummary || "Provider authentication or account blocked";
    await recordProviderBlocked(store, env, provider, blockedSummary, nowMs);
    await writeMailLog({
      status: "failed",
      reason: "provider_blocked",
      errorSummary: blockedSummary,
      statusCode: dispatchOutcome.statusCode || 403,
      idempotencyKey: effectiveIdempotencyKey,
      retryable: false,
      nextRetryAt: null,
    });
    await store.deleteDoc(`email_queue/${mailLogId}`).catch(() => {});
    if (idemDocPath) {
      await store
        .setDoc(
          idemDocPath,
          {
            idempotencyKey: callerKey,
            mailLogId,
            provider,
            status: "failed",
            reason: "provider_blocked",
            updatedAt: nowIso,
          },
          true
        )
        .catch(() => {});
    }
    return {
      success: false,
      sent: false,
      skipped: false,
      queued: false,
      status: "failed",
      reason: "provider_blocked",
      provider,
      mailLogId,
      statusCode: dispatchOutcome.statusCode || 403,
      errorSummary: blockedSummary,
      retryable: false,
      nextRetryAt: null,
    };
  }

  const canQueueRetry = dispatchOutcome.retryable && attemptNumber < maxAttempts;
  const nextRetryAtMs = nowMs + EMAIL_RETRY_MIN_DELAY_MS;
  const nextRetryAtIso = canQueueRetry ? new Date(nextRetryAtMs).toISOString() : null;
  const finalStatus: MailLogStatus = canQueueRetry ? "queued" : "failed";

  await writeMailLog({
    status: finalStatus,
    reason: canQueueRetry ? "queued_for_retry" : "provider_error",
    errorSummary: dispatchOutcome.errorSummary || "Delivery failed",
    statusCode: dispatchOutcome.statusCode || 502,
    idempotencyKey: effectiveIdempotencyKey,
    retryable: canQueueRetry,
    nextRetryAt: nextRetryAtIso,
  });

  if (canQueueRetry && !input.skipQueueInsert) {
    await store
      .setDoc(
        `email_queue/${mailLogId}`,
        {
          mailLogId,
          event: input.event,
          to: recipient,
          recipientName: input.recipientName || "",
          subject: input.subject,
          html: input.html,
          text: input.text,
          uid: input.uid ?? null,
          groupId: input.groupId ?? null,
          isForced,
          critical: isCritical,
          provider,
          idempotencyKey: effectiveIdempotencyKey,
          attempts: attemptNumber,
          maxAttempts,
          status: "queued",
          lastAttemptMs: nowMs,
          nextRetryAtMs,
          nextRetryAt: nextRetryAtIso,
          lastError: dispatchOutcome.errorSummary || "Transient failure",
          updatedAt: nowIso,
          ...(input.existingMailLogId ? {} : { createdAt: nowIso }),
        },
        Boolean(input.existingMailLogId)
      )
      .catch(() => {});
  } else if (!canQueueRetry) {
    await store.deleteDoc(`email_queue/${mailLogId}`).catch(() => {});
  }

  if (idemDocPath) {
    await store
      .setDoc(
        idemDocPath,
        {
          idempotencyKey: callerKey,
          mailLogId,
          provider,
          status: finalStatus,
          updatedAt: nowIso,
        },
        true
      )
      .catch(() => {});
  }

  return {
    success: false,
    sent: false,
    skipped: false,
    queued: canQueueRetry,
    status: finalStatus,
    reason: canQueueRetry ? "queued_for_retry" : "provider_error",
    provider,
    mailLogId,
    statusCode: dispatchOutcome.statusCode || 502,
    errorSummary: dispatchOutcome.errorSummary || "Delivery failed",
    retryable: canQueueRetry,
    nextRetryAt: nextRetryAtIso,
  };
}

export async function processEmailRetryQueue(
  store: MailStoreAdapter,
  env: MailEnvBindings,
  maxBatch = 25
): Promise<{
  evaluated: number;
  retried: number;
  accepted: number;
  requeued: number;
  failed: number;
  skipped: number;
}> {
  const siteSettings = await store.getDoc("settings/site").catch(() => null);
  const activeProvider = resolveEmailProvider(siteSettings);
  const queueDocs = await store.listCollection("email_queue", 200).catch((): any[] => []);
  const nowMs = Date.now();

  let evaluated = 0;
  let retried = 0;
  let accepted = 0;
  let requeued = 0;
  let failed = 0;
  let skipped = 0;

  if (activeProvider === "off") {
    return { evaluated: queueDocs.length, retried: 0, accepted: 0, requeued: 0, failed: 0, skipped: queueDocs.length };
  }

  const due = queueDocs
    .filter((doc) => doc && doc.status === "queued" && Number(doc.nextRetryAtMs || 0) <= nowMs)
    .slice(0, maxBatch);

  for (const item of due) {
    evaluated++;
    const itemProvider: EmailProviderMode = item.provider || activeProvider;
    // Respect strict no-auto-fallback invariant: scheduled queue does not switch providers behind admin's back
    if (itemProvider === "off" || itemProvider !== activeProvider) {
      skipped++;
      continue;
    }

    const nextAttempt = Number(item.attempts || 1) + 1;
    const maxAttempts = Number(item.maxAttempts || EMAIL_MAX_ATTEMPTS);

    retried++;
    const outcome = await sendMail(store, env, {
      event: item.event || "announcement_notice",
      to: String(item.to || ""),
      recipientName: item.recipientName,
      subject: String(item.subject || ""),
      html: String(item.html || ""),
      text: String(item.text || ""),
      uid: item.uid ?? null,
      groupId: item.groupId ?? null,
      critical: Boolean(item.critical),
      isForced: Boolean(item.isForced),
      idempotencyKey: item.idempotencyKey,
      providerOverride: itemProvider,
      existingMailLogId: item.mailLogId || item.id,
      attemptNumber: nextAttempt,
      maxAttempts,
    });

    if (outcome.status === "accepted") {
      accepted++;
    } else if (outcome.status === "queued") {
      requeued++;
    } else if (outcome.status === "failed") {
      failed++;
    } else {
      skipped++;
    }
  }

  return { evaluated, retried, accepted, requeued, failed, skipped };
}

export async function retrySingleMailLog(
  store: MailStoreAdapter,
  env: MailEnvBindings,
  mailLogId: string
): Promise<{
  ok: boolean;
  statusCode: number;
  error?: string;
  result?: SendMailResult;
}> {
  const cleanId = String(mailLogId || "").trim();
  if (!cleanId) {
    return { ok: false, statusCode: 400, error: "mailLogId is required." };
  }
  const [logDoc, queueDoc] = await Promise.all([
    store.getDoc(`mail_logs/${cleanId}`).catch(() => null),
    store.getDoc(`email_queue/${cleanId}`).catch(() => null),
  ]);
  if (!logDoc && !queueDoc) {
    return { ok: false, statusCode: 404, error: "Mail log record not found." };
  }
  if (!queueDoc) {
    return {
      ok: false,
      statusCode: 409,
      error: "This mail record has no retryable payload (already finalized or sent without queue payload).",
    };
  }
  if (logDoc && (logDoc.status === "accepted" || logDoc.status === "delivered")) {
    return { ok: false, statusCode: 409, error: "This email has already been delivered or accepted." };
  }

  const nextAttempt = Number(queueDoc.attempts || logDoc?.attempts || 1) + 1;
  const maxAttempts = Math.max(Number(queueDoc.maxAttempts || EMAIL_MAX_ATTEMPTS), nextAttempt);

  const result = await sendMail(store, env, {
    event: queueDoc.event || "announcement_notice",
    to: String(queueDoc.to || ""),
    recipientName: queueDoc.recipientName,
    subject: String(queueDoc.subject || ""),
    html: String(queueDoc.html || ""),
    text: String(queueDoc.text || ""),
    uid: queueDoc.uid ?? null,
    groupId: queueDoc.groupId ?? null,
    critical: Boolean(queueDoc.critical),
    isForced: Boolean(queueDoc.isForced),
    idempotencyKey: queueDoc.idempotencyKey,
    existingMailLogId: cleanId,
    attemptNumber: nextAttempt,
    maxAttempts,
  });

  return {
    ok: result.success,
    statusCode: result.success ? 200 : result.statusCode || 502,
    result,
    ...(result.errorSummary ? { error: result.errorSummary } : {}),
  };
}

export async function sendWebmasterTestEmail(
  store: MailStoreAdapter,
  env: MailEnvBindings,
  actorUid: string,
  actorEmail: string,
  templateKey?: EmailTemplateKey
): Promise<{
  ok: boolean;
  statusCode: number;
  dailySent: number;
  dailyLimit: number;
  error?: string;
  result?: SendMailResult;
}> {
  const targetEmail = String(actorEmail || "").trim().toLowerCase();
  if (!targetEmail || !targetEmail.includes("@")) {
    return {
      ok: false,
      statusCode: 400,
      dailySent: 0,
      dailyLimit: WEBMASTER_TEST_EMAIL_DAILY_LIMIT,
      error: "Signed-in Webmaster account does not have a valid email address.",
    };
  }

  const { dayKey, iso } = getDateKeys();
  const limitPath = `emailQuota/wm_test_${actorUid}_${dayKey}`;
  const limitDoc = await store.getDoc(limitPath).catch(() => null);
  const currentCount = Number(limitDoc?.count || 0);

  if (currentCount >= WEBMASTER_TEST_EMAIL_DAILY_LIMIT) {
    return {
      ok: false,
      statusCode: 429,
      dailySent: currentCount,
      dailyLimit: WEBMASTER_TEST_EMAIL_DAILY_LIMIT,
      error: `Daily Webmaster test email limit reached (${WEBMASTER_TEST_EMAIL_DAILY_LIMIT}/day).`,
    };
  }

  const siteSettings = await store.getDoc("settings/site").catch(() => null);
  const provider = resolveEmailProvider(siteSettings);
  if (provider === "off") {
    return {
      ok: false,
      statusCode: 400,
      dailySent: currentCount,
      dailyLimit: WEBMASTER_TEST_EMAIL_DAILY_LIMIT,
      error: "Transactional email provider is currently set to OFF. Select Resend or Mailjet first.",
    };
  }

  const appUrl =
    env.APP_URL || env.SITE_URL || env.VITE_APP_URL || "https://community-link-hub.pages.dev";

  let built: { subject: string; html: string; text: string };
  if (templateKey && isValidEmailTemplateKey(templateKey)) {
    const rendered = await resolveAndRenderManagedTemplate(store, {
      key: templateKey,
      user: { ...SAMPLE_EMAIL_USER, email: targetEmail },
      extra: SAMPLE_EMAIL_CONTEXT,
      appUrl,
    });
    if (!rendered.ok) {
      return {
        ok: false,
        statusCode: 400,
        dailySent: currentCount,
        dailyLimit: WEBMASTER_TEST_EMAIL_DAILY_LIMIT,
        error: rendered.error || "Failed to render template for test send.",
      };
    }
    built = {
      subject: `[TEST] ${rendered.subject}`,
      html: rendered.html,
      text: rendered.text,
    };
  } else {
    built = buildAdminTestEmail({
      provider,
      actorEmail: targetEmail,
      appUrl,
      brand: {
        siteName: siteSettings?.siteName,
        siteTagline: siteSettings?.siteTagline,
        supportEmail: siteSettings?.supportEmail || siteSettings?.officialContactEmail,
        appUrl,
      },
    });
  }

  await store
    .incrementQuotaField(
      limitPath,
      { uid: actorUid, periodKey: dayKey, createdAt: iso },
      "count",
      "updatedAt",
      1
    )
    .catch(() => {});

  const result = await sendMail(store, env, {
    event: "admin_test",
    to: targetEmail,
    subject: built.subject,
    html: built.html,
    text: built.text,
    uid: actorUid,
    actorUid,
    actorEmail: targetEmail,
    isForced: true,
    critical: true,
    skipQueueInsert: true,
    maxAttempts: 1,
  });

  if (result.sent) {
    await clearProviderHealth(store, provider);
  }

  return {
    ok: result.sent,
    statusCode: result.sent ? 200 : result.skipped ? 503 : result.statusCode || 502,
    dailySent: currentCount + 1,
    dailyLimit: WEBMASTER_TEST_EMAIL_DAILY_LIMIT,
    result,
    ...(!result.sent
      ? {
          error:
            result.errorSummary ||
            (result.reason === "not_configured"
              ? `${provider.toUpperCase()} environment secrets are not configured on the server.`
              : `Test email was not sent (${result.reason || result.status}).`),
        }
      : {}),
  };
}

export async function dispatchTurnstileAlertEmailsToWebmasters(
  store: MailStoreAdapter,
  env: MailEnvBindings,
  reason: string,
  targetUids: Iterable<string>
): Promise<void> {
  const siteSettings = await store.getDoc("settings/site").catch(() => null);
  const provider = resolveEmailProvider(siteSettings);
  if (provider === "off" || !isProviderConfigured(provider, env)) return;

  const appUrl =
    env.APP_URL || env.SITE_URL || env.VITE_APP_URL || "https://community-link-hub.pages.dev";
  const built = buildTurnstileUnavailableAlertEmail({ reason, appUrl });
  const { dayKey } = getDateKeys();

  const seenEmails = new Set<string>();
  for (const wmUid of targetUids) {
    const uDoc = await store.getDoc(`users/${wmUid}`).catch(() => null);
    const email = typeof uDoc?.email === "string" ? uDoc.email.trim().toLowerCase() : "";
    if (!email || !email.includes("@") || seenEmails.has(email)) continue;
    seenEmails.add(email);

    await sendMail(store, env, {
      event: "turnstile_alert",
      to: email,
      subject: built.subject,
      html: built.html,
      text: built.text,
      uid: wmUid,
      actorUid: "system",
      actorEmail: "",
      isForced: true,
      critical: true,
      idempotencyKey: `lc-turnstile-alert-${wmUid}-${dayKey}`,
    }).catch(() => {});
  }
}

export async function getMailStatusSummary(
  store: MailStoreAdapter,
  env: MailEnvBindings,
  actorUid?: string
): Promise<{
  provider: EmailProviderMode;
  configured: boolean;
  quotaSettings: EmailQuotaSettings;
  usage: {
    resend: { dailyCount: number; dailyCap: number; monthlyCount: number; monthlyCap: number };
    mailjet: { dailyCount: number; dailyCap: number; monthlyCount: number; monthlyCap: number };
  };
  testEmailsToday: number;
  testEmailsDailyLimit: number;
  queueCount: number;
  recentLogs: any[];
  webhooks: Record<MailWebhookProvider, ProviderWebhookStatus>;
  providerHealth: ProviderHealthRecord | null;
}> {
  const siteSettings = await store.getDoc("settings/site").catch(() => null);
  const provider = resolveEmailProvider(siteSettings);
  const quotaSettings = normalizeQuotaSettings(siteSettings?.emailQuotaSettings);
  const { dayKey, monthKey } = getDateKeys();

  const [
    resendDay,
    resendMonth,
    mailjetDay,
    mailjetMonth,
    wmTestDoc,
    queueDocs,
    mailLogDocs,
    webhooks,
    providerHealth,
  ] = await Promise.all([
    store.getDoc(`emailQuota/resend_d_${dayKey}`).catch(() => null),
    store.getDoc(`emailQuota/resend_m_${monthKey}`).catch(() => null),
    store.getDoc(`emailQuota/mailjet_d_${dayKey}`).catch(() => null),
    store.getDoc(`emailQuota/mailjet_m_${monthKey}`).catch(() => null),
    actorUid ? store.getDoc(`emailQuota/wm_test_${actorUid}_${dayKey}`).catch(() => null) : Promise.resolve(null),
    store.listCollection("email_queue", 100).catch((): any[] => []),
    store.listCollection("mail_logs", 50).catch(() => []),
    getWebhookStatusSummary(store, env),
    getProviderHealth(store),
  ]);

  const sortedLogs = [...mailLogDocs].sort((a, b) => {
    const ta = typeof a.createdAt === "string" ? Date.parse(a.createdAt) || 0 : 0;
    const tb = typeof b.createdAt === "string" ? Date.parse(b.createdAt) || 0 : 0;
    return tb - ta;
  });

  return {
    provider,
    configured: isProviderConfigured(provider, env),
    quotaSettings,
    usage: {
      resend: {
        dailyCount: Number(resendDay?.count || 0),
        dailyCap: quotaSettings.resendDailyCap,
        monthlyCount: Number(resendMonth?.count || 0),
        monthlyCap: quotaSettings.resendMonthlyCap,
      },
      mailjet: {
        dailyCount: Number(mailjetDay?.count || 0),
        dailyCap: quotaSettings.mailjetDailyCap,
        monthlyCount: Number(mailjetMonth?.count || 0),
        monthlyCap: quotaSettings.mailjetMonthlyCap,
      },
    },
    testEmailsToday: Number(wmTestDoc?.count || 0),
    testEmailsDailyLimit: WEBMASTER_TEST_EMAIL_DAILY_LIMIT,
    queueCount: queueDocs.filter((q) => q?.status === "queued").length,
    recentLogs: sortedLogs.slice(0, 25),
    webhooks,
    providerHealth,
  };
}

// Webhook verification and event processing live exclusively in src/lib/mail-webhook-core.ts.

export interface ManagedEmailTemplateItem extends EmailTemplateRecord {
  name: string;
  tone: string;
  requiredVars: readonly string[];
  defaultSubject: string;
  defaultBody: string;
}

export async function listManagedEmailTemplates(
  store: MailStoreAdapter
): Promise<{
  templates: ManagedEmailTemplateItem[];
  brand: { siteName: string; siteTagline: string; supportEmail: string; appUrl: string };
}> {
  const [storedDocs, siteSettings] = await Promise.all([
    store.listCollection("emailTemplates", 50).catch(() => []),
    store.getDoc("settings/site").catch(() => null),
  ]);

  const byId = new Map<string, Record<string, any>>();
  for (const doc of storedDocs) {
    if (doc && typeof doc.id === "string") {
      byId.set(doc.id, doc);
    }
  }

  const templates: ManagedEmailTemplateItem[] = DEFAULT_EMAIL_TEMPLATE_DEFS.map((def) => {
    const saved = byId.get(def.key);
    const hasSubject = typeof saved?.subject === "string" && saved.subject.trim().length > 0;
    const hasBody = typeof saved?.body === "string" && saved.body.trim().length > 0;
    const subject = hasSubject ? saved!.subject : def.defaultSubject;
    const body = hasBody ? saved!.body : def.defaultBody;
    const enabled = typeof saved?.enabled === "boolean" ? saved.enabled : true;
    const isCustomized =
      Boolean(saved) &&
      (subject !== def.defaultSubject || body !== def.defaultBody || enabled === false);

    return {
      key: def.key,
      name: def.name,
      tone: def.tone,
      requiredVars: def.requiredVars,
      defaultSubject: def.defaultSubject,
      defaultBody: def.defaultBody,
      enabled,
      subject,
      body,
      isCustomized,
      updatedAt: typeof saved?.updatedAt === "string" ? saved.updatedAt : undefined,
      updatedBy: typeof saved?.updatedBy === "string" ? saved.updatedBy : undefined,
      updatedByEmail: typeof saved?.updatedByEmail === "string" ? saved.updatedByEmail : undefined,
    };
  });

  const brand = {
    siteName: (typeof siteSettings?.siteName === "string" && siteSettings.siteName.trim()) || "LinkCloud",
    siteTagline:
      (typeof siteSettings?.siteTagline === "string" && siteSettings.siteTagline.trim()) ||
      "Connect • Communicate • Grow",
    supportEmail:
      (typeof siteSettings?.supportEmail === "string" && siteSettings.supportEmail.trim()) ||
      (typeof siteSettings?.officialContactEmail === "string" && siteSettings.officialContactEmail.trim()) ||
      "",
    appUrl: "https://community-link-hub.pages.dev",
  };

  return { templates, brand };
}

export async function saveManagedEmailTemplate(
  store: MailStoreAdapter,
  opts: {
    key: string;
    subject?: string;
    body?: string;
    enabled?: boolean;
    actorUid: string;
    actorEmail: string;
  }
): Promise<{
  ok: boolean;
  statusCode: number;
  error?: string;
  errors?: string[];
  template?: ManagedEmailTemplateItem;
}> {
  const key = String(opts.key || "").trim();
  if (!isValidEmailTemplateKey(key)) {
    return {
      ok: false,
      statusCode: 400,
      error: `Invalid email template key "${key}".`,
    };
  }

  const def = EMAIL_TEMPLATE_DEFS_BY_KEY[key];
  const existing = await store.getDoc(`emailTemplates/${key}`).catch(() => null);

  const nextSubject =
    typeof opts.subject === "string"
      ? opts.subject.trim()
      : typeof existing?.subject === "string" && existing.subject.trim()
      ? existing.subject.trim()
      : def.defaultSubject;

  const nextBody =
    typeof opts.body === "string"
      ? opts.body.replace(/\r/g, "").trim()
      : typeof existing?.body === "string" && existing.body.trim()
      ? existing.body.replace(/\r/g, "").trim()
      : def.defaultBody;

  const nextEnabled =
    typeof opts.enabled === "boolean"
      ? opts.enabled
      : typeof existing?.enabled === "boolean"
      ? existing.enabled
      : true;

  const validation = validateEmailTemplate(key, nextSubject, nextBody);
  if (!validation.valid) {
    return {
      ok: false,
      statusCode: 400,
      error: validation.errors.join(" "),
      errors: validation.errors,
    };
  }

  // Verify sample render succeeds cleanly
  const sampleRender = renderManagedEmailTemplate({
    key,
    subject: nextSubject,
    body: nextBody,
    enabled: nextEnabled,
    user: SAMPLE_EMAIL_USER,
    extra: SAMPLE_EMAIL_CONTEXT,
  });
  if (!sampleRender.ok) {
    return {
      ok: false,
      statusCode: 400,
      error: sampleRender.error || "Template failed sample rendering.",
    };
  }

  const nowIso = new Date().toISOString();
  await store.setDoc(
    `emailTemplates/${key}`,
    {
      key,
      subject: nextSubject,
      body: nextBody,
      enabled: nextEnabled,
      updatedAt: nowIso,
      updatedBy: opts.actorUid,
      updatedByEmail: opts.actorEmail,
    },
    true
  );

  await store
    .addDoc("audit_logs", {
      action:
        typeof opts.subject === "string" || typeof opts.body === "string"
          ? "EMAIL_TEMPLATE_UPDATED"
          : "EMAIL_TEMPLATE_TOGGLED",
      templateKey: key,
      templateName: def.name,
      enabled: nextEnabled,
      actorUid: opts.actorUid,
      actorEmail: opts.actorEmail,
      details: `${def.name} (${key}) saved by ${opts.actorEmail || opts.actorUid} (enabled=${nextEnabled}).`,
      createdAt: nowIso,
      timestamp: nowIso,
    })
    .catch(() => {});

  const defaultRec = getDefaultEmailTemplateRecord(key);
  return {
    ok: true,
    statusCode: 200,
    template: {
      key,
      name: def.name,
      tone: def.tone,
      requiredVars: def.requiredVars,
      defaultSubject: defaultRec.subject,
      defaultBody: defaultRec.body,
      enabled: nextEnabled,
      subject: nextSubject,
      body: nextBody,
      isCustomized:
        nextSubject !== defaultRec.subject ||
        nextBody !== defaultRec.body ||
        nextEnabled === false,
      updatedAt: nowIso,
      updatedBy: opts.actorUid,
      updatedByEmail: opts.actorEmail,
    },
  };
}

export async function resetManagedEmailTemplate(
  store: MailStoreAdapter,
  opts: {
    key: string;
    actorUid: string;
    actorEmail: string;
  }
): Promise<{
  ok: boolean;
  statusCode: number;
  error?: string;
  template?: ManagedEmailTemplateItem;
}> {
  const key = String(opts.key || "").trim();
  if (!isValidEmailTemplateKey(key)) {
    return {
      ok: false,
      statusCode: 400,
      error: `Invalid email template key "${key}".`,
    };
  }
  const def = EMAIL_TEMPLATE_DEFS_BY_KEY[key];
  const nowIso = new Date().toISOString();

  await store.deleteDoc(`emailTemplates/${key}`).catch(() => {});

  await store
    .addDoc("audit_logs", {
      action: "EMAIL_TEMPLATE_RESET",
      templateKey: key,
      templateName: def.name,
      actorUid: opts.actorUid,
      actorEmail: opts.actorEmail,
      details: `Restored default template for ${def.name} (${key}).`,
      createdAt: nowIso,
      timestamp: nowIso,
    })
    .catch(() => {});

  const defaultRec = getDefaultEmailTemplateRecord(key);
  return {
    ok: true,
    statusCode: 200,
    template: {
      key,
      name: def.name,
      tone: def.tone,
      requiredVars: def.requiredVars,
      defaultSubject: defaultRec.subject,
      defaultBody: defaultRec.body,
      enabled: true,
      subject: defaultRec.subject,
      body: defaultRec.body,
      isCustomized: false,
      updatedAt: nowIso,
      updatedBy: opts.actorUid,
      updatedByEmail: opts.actorEmail,
    },
  };
}

