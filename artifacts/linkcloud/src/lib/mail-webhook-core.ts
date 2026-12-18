/**
 * Unified Transactional Email Webhook Core (Resend & Mailjet)
 *
 * Single authoritative module called by:
 * - POST /api/webhooks/resend  (canonical)
 * - POST /api/webhooks/mailjet (canonical)
 * - POST /api/email/webhook    (backward-compatible alias with provider detection)
 * - Admin mail status / event timeline / suppression endpoints
 *
 * Constraints:
 * - Pure Web Crypto (SubtleCrypto) — zero external dependencies.
 * - Zero CORS headers on webhook responses.
 * - Never returns 200 to an unauthenticated request; every auth failure is 401 with no detail.
 * - Never logs secrets, tokens, Authorization headers, or full webhook URLs.
 * - Never stores raw recipient email addresses in mail_events or mail_suppressions.
 * - Does not touch Firebase Authentication's native verification or password-reset emails.
 */

import {
  MS_PER_DAY,
  MS_PER_SECOND,
  SECONDS_PER_MINUTE,
  TOKEN_TTL_MINUTES,
} from "./auth-policy";
import { maskEmailAddress } from "./email-templates";
import type { MailEnvBindings, MailStoreAdapter } from "./mail-core";
import type {
  MailLogStatus,
  MailSuppressionReason,
  MailSuppressionRecord,
  MailWebhookEventKind,
  MailWebhookEventRecord,
  MailWebhookProvider,
  ProviderWebhookCounts24h,
  ProviderWebhookStatus,
} from "./types";

export const MAIL_WEBHOOK_MAX_BODY_BYTES = 256 * 1024;
export const MAIL_WEBHOOK_TOLERANCE_SECONDS = TOKEN_TTL_MINUTES * SECONDS_PER_MINUTE;
export const MAIL_EVENTS_COLLECTION = "mail_events";
export const MAIL_SUPPRESSIONS_COLLECTION = "mail_suppressions";
export const MAIL_LOGS_COLLECTION = "mail_logs";
export const MAILJET_DELIVERED_LABEL = "accepted by recipient server";
export const MAILJET_BASIC_USERNAME = "mailjet";
export const WEBHOOK_ENDPOINTS = {
  resend: "/api/webhooks/resend",
  mailjet: "/api/webhooks/mailjet",
  alias: "/api/email/webhook",
} as const;

const SAFE_DOC_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const STRICT_INT_RE = /^-?\d+$/;
const TERMINAL_STATUSES = new Set<string>(["bounced", "blocked", "failed"]);
const EMAIL_ADDRESS_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const SENSITIVE_KV_RE = /\b(token|secret|password|apikey|api_key|authorization)\s*[:=]\s*[^\s&;,]+/gi;
const REASON_MAX_LENGTH = 180;
const STATUS_EVENTS_SCAN_LIMIT = 250;
const SUPPRESSION_LIST_LIMIT = 200;
const TIMELINE_EVENTS_LIMIT = 100;

export type WebhookProviderMode = MailWebhookProvider | "auto";

export interface WebhookHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/**
 * Constant-time string comparison without early return on length mismatch.
 * Compares UTF-8 bytes so timing does not leak prefix or byte-length differences.
 */
export function constantTimeEqualStrings(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(String(a ?? ""));
  const bb = enc.encode(String(b ?? ""));
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("Web Crypto SubtleCrypto is unavailable.");
  }
  return subtle;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await getSubtleCrypto().digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function decodeBase64Strict(raw: string): Uint8Array | null {
  const cleaned = String(raw || "").trim();
  if (!cleaned || cleaned.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    return null;
  }
  try {
    const bin = atob(cleaned);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function encodeBase64Bytes(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

async function computeHmacSha256Bytes(keyBytes: Uint8Array, message: string): Promise<Uint8Array> {
  const keyCopy = new Uint8Array(keyBytes.length);
  keyCopy.set(keyBytes);
  const cryptoKey = await getSubtleCrypto().importKey(
    "raw",
    keyCopy.buffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await getSubtleCrypto().sign("HMAC", cryptoKey, new TextEncoder().encode(message));
  return new Uint8Array(sigBuf);
}

export function normalizeEmailForSuppression(email: unknown): string {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

export async function hashEmailForSuppression(email: string): Promise<string> {
  const normalized = normalizeEmailForSuppression(email);
  if (!normalized || !normalized.includes("@")) return "";
  return sha256Hex(normalized);
}

export function sanitizeWebhookReason(raw: unknown, fallback = ""): string {
  const text = typeof raw === "string" ? raw : "";
  const cleaned = text
    .replace(EMAIL_ADDRESS_RE, "[redacted-email]")
    .replace(SENSITIVE_KV_RE, "$1=[redacted]")
    .replace(/[\r\n\t\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const chosen = cleaned || fallback;
  return chosen.slice(0, REASON_MAX_LENGTH);
}

function normalizeHeaderMap(
  headers: Headers | Record<string, string | string[] | undefined | null> | undefined
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (typeof (headers as Headers).forEach === "function" && typeof (headers as Headers).get === "function") {
    (headers as Headers).forEach((value, key) => {
      out[key.toLowerCase()] = value;
    });
    return out;
  }
  for (const [k, v] of Object.entries(headers as Record<string, string | string[] | undefined | null>)) {
    if (typeof v === "string") {
      out[k.toLowerCase()] = v;
    } else if (Array.isArray(v) && typeof v[0] === "string") {
      out[k.toLowerCase()] = v[0];
    }
  }
  return out;
}

function isPlainObject(val: unknown): val is Record<string, any> {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function isSafeDocId(id: string): boolean {
  return SAFE_DOC_ID_RE.test(id);
}

function parseProviderTimestampIso(raw: unknown, fallbackIso: string): string {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    const ms = raw > 1e12 ? raw : raw * MS_PER_SECOND;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return fallbackIso;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        const ms = num > 1e12 ? num : num * MS_PER_SECOND;
        const d = new Date(ms);
        if (!Number.isNaN(d.getTime())) return d.toISOString();
      }
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return fallbackIso;
}

function buildNoCorsJsonResponse(
  status: number,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {}
): WebhookHttpResponse {
  return {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
    body,
  };
}

function unauthorizedResponse(): WebhookHttpResponse {
  // Strictly zero detail on any auth failure.
  return buildNoCorsJsonResponse(401, { error: "Unauthorized" });
}

export function detectWebhookProvider(opts: {
  providerMode: WebhookProviderMode;
  headers: Record<string, string>;
  providerHint?: string | null;
  queryToken?: string | null;
}): MailWebhookProvider | null {
  if (opts.providerMode === "resend" || opts.providerMode === "mailjet") {
    return opts.providerMode;
  }
  const hint = String(opts.providerHint || "").trim().toLowerCase();
  if (hint === "resend" || hint === "mailjet") {
    return hint;
  }
  if (opts.headers["svix-id"] || opts.headers["svix-timestamp"] || opts.headers["svix-signature"]) {
    return "resend";
  }
  const authHeader = (opts.headers["authorization"] || "").trim();
  const queryToken = String(opts.queryToken || "").trim();
  if (/^basic\s+/i.test(authHeader) || queryToken.length > 0) {
    return "mailjet";
  }
  return null;
}

/**
 * Manual Svix signature verification for Resend using Web Crypto HMAC-SHA256.
 * Verifies against the exact rawBody string prior to JSON parsing.
 */
export async function verifyResendSvixSignature(opts: {
  secret: string | undefined | null;
  headers: Record<string, string>;
  rawBody: string;
  nowMs?: number;
  toleranceSeconds?: number;
}): Promise<boolean> {
  const secret = String(opts.secret || "").trim();
  if (!secret) return false;

  const svixId = (opts.headers["svix-id"] || "").trim();
  const svixTimestamp = (opts.headers["svix-timestamp"] || "").trim();
  const svixSignature = (opts.headers["svix-signature"] || "").trim();
  if (!svixId || !svixTimestamp || !svixSignature) {
    return false;
  }

  if (!STRICT_INT_RE.test(svixTimestamp)) {
    return false;
  }
  const tsSec = Number(svixTimestamp);
  const nowSec = Math.floor((opts.nowMs ?? Date.now()) / MS_PER_SECOND);
  const tolerance = opts.toleranceSeconds ?? MAIL_WEBHOOK_TOLERANCE_SECONDS;
  if (!Number.isSafeInteger(tsSec) || Math.abs(nowSec - tsSec) > tolerance) {
    return false;
  }

  const secretBody = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  const keyBytes = decodeBase64Strict(secretBody);
  if (!keyBytes || keyBytes.length === 0) {
    return false;
  }

  const signedContent = `${svixId}.${svixTimestamp}.${opts.rawBody}`;
  const expectedSigB64 = encodeBase64Bytes(await computeHmacSha256Bytes(keyBytes, signedContent));

  const entries = svixSignature.split(/\s+/).filter(Boolean);
  if (entries.length === 0) return false;

  let matched = false;
  for (const entry of entries) {
    const commaIdx = entry.indexOf(",");
    if (commaIdx <= 0) continue;
    const version = entry.slice(0, commaIdx);
    const sig = entry.slice(commaIdx + 1);
    if (version !== "v1" || !sig) continue;
    if (constantTimeEqualStrings(sig, expectedSigB64)) {
      matched = true;
    }
  }
  return matched;
}

/**
 * Constant-time Mailjet webhook auth:
 * Accepts either Authorization: Basic (username "mailjet", password = secret)
 * or query parameter ?token=<secret>. Never logs secrets or URLs.
 */
export function verifyMailjetWebhookAuth(opts: {
  secret: string | undefined | null;
  headers: Record<string, string>;
  queryToken?: string | null;
}): boolean {
  const secret = String(opts.secret || "").trim();
  if (!secret) return false;

  const authHeader = (opts.headers["authorization"] || "").trim();
  if (/^basic\s+/i.test(authHeader)) {
    const encoded = authHeader.replace(/^basic\s+/i, "").trim();
    const decodedBytes = decodeBase64Strict(encoded);
    if (decodedBytes && decodedBytes.length > 0) {
      let decoded = "";
      try {
        decoded = new TextDecoder("utf-8", { fatal: true }).decode(decodedBytes);
      } catch {
        return false;
      }
      const colonIdx = decoded.indexOf(":");
      if (colonIdx > 0) {
        const username = decoded.slice(0, colonIdx);
        const password = decoded.slice(colonIdx + 1);
        const userOk = constantTimeEqualStrings(username, MAILJET_BASIC_USERNAME);
        const passOk = constantTimeEqualStrings(password, secret);
        if (userOk && passOk) {
          return true;
        }
      }
    }
  }

  const token = String(opts.queryToken || "");
  if (token.length > 0 && constantTimeEqualStrings(token, secret)) {
    return true;
  }

  return false;
}

interface ParsedWebhookEvent {
  provider: MailWebhookProvider;
  rawType: string;
  kind: MailWebhookEventKind;
  providerMessageId: string;
  secondaryMessageId: string;
  logIdHint: string;
  providerTimestampRaw: string;
  providerTimestampIso: string;
  recipientNormalized: string;
  hardBounce: boolean;
  statusLabel: string | null;
  sanitizedReason: string;
}

function extractResendLogIdHint(data: Record<string, any>): string {
  const tags = data.tags;
  if (isPlainObject(tags)) {
    const direct = tags.log_id ?? tags.logId;
    if (typeof direct === "string" && direct.trim()) {
      return direct.trim();
    }
  } else if (Array.isArray(tags)) {
    for (const item of tags) {
      if (isPlainObject(item) && (item.name === "log_id" || item.name === "logId")) {
        if (typeof item.value === "string" && item.value.trim()) {
          return item.value.trim();
        }
      }
    }
  }
  const headers = data.headers;
  if (isPlainObject(headers)) {
    const hdr = headers["X-LinkCloud-Mail-Id"] ?? headers["x-linkcloud-mail-id"];
    if (typeof hdr === "string" && hdr.trim()) {
      return hdr.trim();
    }
  } else if (Array.isArray(headers)) {
    for (const item of headers) {
      if (
        isPlainObject(item) &&
        typeof item.name === "string" &&
        item.name.toLowerCase() === "x-linkcloud-mail-id" &&
        typeof item.value === "string" &&
        item.value.trim()
      ) {
        return item.value.trim();
      }
    }
  }
  return "";
}

function extractResendRecipient(data: Record<string, any>): string {
  if (Array.isArray(data.to) && typeof data.to[0] === "string") {
    return normalizeEmailForSuppression(data.to[0]);
  }
  if (typeof data.to === "string") {
    return normalizeEmailForSuppression(data.to);
  }
  if (typeof data.email === "string") {
    return normalizeEmailForSuppression(data.email);
  }
  return "";
}

function mapResendEventKind(rawType: string): MailWebhookEventKind {
  switch (rawType.trim().toLowerCase()) {
    case "email.sent":
      return "accepted";
    case "email.delivered":
      return "delivered";
    case "email.delivery_delayed":
      return "delivery_delayed";
    case "email.bounced":
      return "bounced";
    case "email.complained":
      return "complained";
    case "email.failed":
      return "failed";
    default:
      return "ignored";
  }
}

function parseResendPayload(parsed: unknown, nowIso: string): ParsedWebhookEvent[] | null {
  if (!isPlainObject(parsed)) return null;
  if (typeof parsed.type !== "string" || !parsed.type.trim()) return null;
  if (!isPlainObject(parsed.data)) return null;

  const rawType = parsed.type.trim();
  const data = parsed.data;
  const kind = mapResendEventKind(rawType);
  const providerMessageId = String(data.email_id ?? data.id ?? "").trim();
  const logIdHint = extractResendLogIdHint(data);
  const tsSource = parsed.created_at ?? data.created_at ?? "";
  const providerTimestampRaw = String(tsSource ?? "").trim();
  const providerTimestampIso = parseProviderTimestampIso(tsSource, nowIso);
  const recipientNormalized = extractResendRecipient(data);

  let hardBounce = false;
  if (kind === "bounced") {
    if (typeof data.hard_bounce === "boolean") {
      hardBounce = data.hard_bounce;
    } else {
      const bounceType = String(data.bounce?.type || "").trim().toLowerCase();
      hardBounce = bounceType !== "transient" && bounceType !== "soft";
    }
  }

  let rawReason = "";
  if (kind === "bounced") {
    rawReason = [data.bounce?.type, data.bounce?.subType, data.bounce?.message, data.reason]
      .filter((v) => typeof v === "string" && v.trim())
      .join(": ");
  } else if (kind === "failed") {
    rawReason = [data.failed?.reason, data.reason, data.message]
      .filter((v) => typeof v === "string" && v.trim())
      .join(": ");
  } else if (kind === "delivery_delayed") {
    rawReason = [data.reason, data.message]
      .filter((v) => typeof v === "string" && v.trim())
      .join(": ");
  }

  const fallbackReason =
    kind === "accepted"
      ? "accepted_by_provider"
      : kind === "delivered"
      ? "delivered"
      : kind === "delivery_delayed"
      ? "delivery_delayed"
      : kind === "complained"
      ? "recipient_complaint"
      : kind === "ignored"
      ? `ignored:${rawType}`
      : `webhook:${rawType}`;

  return [
    {
      provider: "resend",
      rawType,
      kind,
      providerMessageId,
      secondaryMessageId: "",
      logIdHint,
      providerTimestampRaw,
      providerTimestampIso,
      recipientNormalized,
      hardBounce,
      statusLabel: null,
      sanitizedReason: sanitizeWebhookReason(rawReason, fallbackReason),
    },
  ];
}

function mapMailjetEventKind(rawType: string): MailWebhookEventKind {
  switch (rawType.trim().toLowerCase()) {
    case "sent":
      return "delivered";
    case "bounce":
      return "bounced";
    case "blocked":
      return "blocked";
    case "spam":
      return "complained";
    case "unsub":
      return "unsubscribed";
    case "open":
      return "open";
    case "click":
      return "click";
    default:
      return "ignored";
  }
}

function parseMailjetPayload(parsed: unknown, nowIso: string): ParsedWebhookEvent[] | null {
  const items = Array.isArray(parsed) ? parsed : isPlainObject(parsed) ? [parsed] : null;
  if (!items) return null;

  const out: ParsedWebhookEvent[] = [];
  for (const evt of items) {
    if (!isPlainObject(evt)) return null;
    if (typeof evt.event !== "string" || !evt.event.trim()) return null;

    const rawType = evt.event.trim();
    const kind = mapMailjetEventKind(rawType);
    const providerMessageId =
      evt.MessageID !== undefined && evt.MessageID !== null && String(evt.MessageID).trim() !== ""
        ? String(evt.MessageID).trim()
        : evt.Message_GUID !== undefined && evt.Message_GUID !== null
        ? String(evt.Message_GUID).trim()
        : "";
    const secondaryMessageId =
      typeof evt.MessageUUID === "string" && evt.MessageUUID.trim()
        ? evt.MessageUUID.trim()
        : "";
    const logIdHint = String(evt.CustomID ?? evt.custom_id ?? "").trim();
    const tsSource = evt.time ?? "";
    const providerTimestampRaw =
      tsSource !== undefined && tsSource !== null ? String(tsSource).trim() : "";
    const providerTimestampIso = parseProviderTimestampIso(tsSource, nowIso);
    const recipientNormalized = normalizeEmailForSuppression(evt.email);

    const hardBounce =
      kind === "bounced" &&
      (evt.hard_bounce === true || evt.hard_bounce === "true" || evt.hard_bounce === 1);

    const statusLabel = kind === "delivered" ? MAILJET_DELIVERED_LABEL : null;
    const rawReason = [evt.error_related_to, evt.error, evt.comment]
      .filter((v) => typeof v === "string" && v.trim())
      .join(": ");
    const fallbackReason =
      kind === "delivered"
        ? MAILJET_DELIVERED_LABEL
        : kind === "bounced"
        ? hardBounce
          ? "hard_bounce"
          : "soft_bounce"
        : kind === "blocked"
        ? "blocked_by_provider"
        : kind === "complained"
        ? "recipient_spam_complaint"
        : kind === "unsubscribed"
        ? "recipient_unsubscribed"
        : kind === "ignored"
        ? `ignored:${rawType}`
        : rawType.toLowerCase();

    out.push({
      provider: "mailjet",
      rawType,
      kind,
      providerMessageId,
      secondaryMessageId,
      logIdHint,
      providerTimestampRaw,
      providerTimestampIso,
      recipientNormalized,
      hardBounce,
      statusLabel,
      sanitizedReason: sanitizeWebhookReason(rawReason, fallbackReason),
    });
  }
  return out;
}

/**
 * Deterministic idempotency key:
 * sha256(provider | type | providerMessageId | provider timestamp | recipient)
 */
export async function computeWebhookEventKey(parts: {
  provider: MailWebhookProvider;
  type: string;
  providerMessageId: string;
  providerTimestamp: string;
  recipient: string;
}): Promise<string> {
  const canonical = [
    parts.provider.trim().toLowerCase(),
    parts.type.trim().toLowerCase(),
    parts.providerMessageId.trim(),
    parts.providerTimestamp.trim(),
    normalizeEmailForSuppression(parts.recipient),
  ].join("|");
  return sha256Hex(canonical);
}

/**
 * Strict forward-only status transition matrix:
 * - queued < accepted < delivered
 * - bounced, blocked, failed are terminal (never transition out)
 * - delivery_delayed keeps accepted (or advances queued/processing/retry -> accepted; never downgrades delivered/terminal)
 * - complained, unsubscribed, open, click, ignored never change status
 * - skipped / skipped_quota / skipped_suppressed / disabled are preserved unless a real delivery/terminal event arrives
 */
export function resolveNextMailStatus(
  currentStatus: string | undefined | null,
  eventKind: MailWebhookEventKind
): MailLogStatus | null {
  const cur = String(currentStatus || "").trim().toLowerCase();

  if (
    eventKind === "complained" ||
    eventKind === "unsubscribed" ||
    eventKind === "open" ||
    eventKind === "click" ||
    eventKind === "ignored"
  ) {
    return null;
  }

  if (TERMINAL_STATUSES.has(cur)) {
    return null;
  }

  if (eventKind === "bounced" || eventKind === "blocked" || eventKind === "failed") {
    return eventKind;
  }

  if (eventKind === "delivered") {
    return cur === "delivered" ? null : "delivered";
  }

  if (eventKind === "accepted" || eventKind === "delivery_delayed") {
    if (cur === "delivered" || cur === "accepted" || cur === "sent") {
      return null;
    }
    return "accepted";
  }

  return null;
}

export async function getEmailSuppression(
  store: MailStoreAdapter,
  email: string
): Promise<MailSuppressionRecord | null> {
  const emailHash = await hashEmailForSuppression(email);
  if (!emailHash) return null;
  const doc = await store.getDoc(`${MAIL_SUPPRESSIONS_COLLECTION}/${emailHash}`).catch(() => null);
  if (!doc || typeof doc !== "object") return null;
  const reason = doc.reason as MailSuppressionReason;
  if (reason !== "hard_bounce" && reason !== "complaint" && reason !== "unsubscribe") {
    return null;
  }
  return {
    id: String(doc.id || emailHash),
    emailHash,
    emailMasked: typeof doc.emailMasked === "string" ? doc.emailMasked : maskEmailAddress(email),
    reason,
    scope: reason === "hard_bounce" ? "all" : "optional",
    provider: doc.provider === "mailjet" ? "mailjet" : "resend",
    sourceEventType: typeof doc.sourceEventType === "string" ? doc.sourceEventType : "",
    sanitizedDetail: typeof doc.sanitizedDetail === "string" ? doc.sanitizedDetail : "",
    lastEventKey: typeof doc.lastEventKey === "string" ? doc.lastEventKey : "",
    createdAt: typeof doc.createdAt === "string" ? doc.createdAt : "",
    updatedAt: typeof doc.updatedAt === "string" ? doc.updatedAt : "",
  };
}

function getSuppressionReasonForEvent(evt: ParsedWebhookEvent): MailSuppressionReason | null {
  if (evt.kind === "bounced" && evt.hardBounce) return "hard_bounce";
  if (evt.kind === "complained") return "complaint";
  if (evt.kind === "unsubscribed") return "unsubscribe";
  return null;
}

async function upsertEmailSuppression(
  store: MailStoreAdapter,
  opts: {
    emailHash: string;
    emailMasked: string;
    reason: MailSuppressionReason;
    provider: MailWebhookProvider;
    sourceEventType: string;
    sanitizedDetail: string;
    eventKey: string;
    nowIso: string;
  }
): Promise<void> {
  const docPath = `${MAIL_SUPPRESSIONS_COLLECTION}/${opts.emailHash}`;
  const existing = await store.getDoc(docPath);
  const existingReason = existing?.reason as MailSuppressionReason | undefined;
  // Never downgrade a hard_bounce suppression to complaint/unsubscribe.
  const finalReason: MailSuppressionReason =
    existingReason === "hard_bounce" ? "hard_bounce" : opts.reason;
  const finalScope: "all" | "optional" = finalReason === "hard_bounce" ? "all" : "optional";

  await store.setDoc(
    docPath,
    {
      emailHash: opts.emailHash,
      emailMasked: opts.emailMasked,
      reason: finalReason,
      scope: finalScope,
      provider: opts.provider,
      sourceEventType: opts.sourceEventType,
      sanitizedDetail: sanitizeWebhookReason(opts.sanitizedDetail, finalReason),
      lastEventKey: opts.eventKey,
      createdAt: typeof existing?.createdAt === "string" && existing.createdAt ? existing.createdAt : opts.nowIso,
      updatedAt: opts.nowIso,
    },
    true
  );
}

export async function listEmailSuppressions(
  store: MailStoreAdapter,
  maxDocs = SUPPRESSION_LIST_LIMIT
): Promise<MailSuppressionRecord[]> {
  const docs = await store.listCollection(MAIL_SUPPRESSIONS_COLLECTION, maxDocs);
  const records: MailSuppressionRecord[] = docs
    .filter((d) => d && typeof d === "object")
    .map((d) => {
      const reason: MailSuppressionReason =
        d.reason === "hard_bounce" || d.reason === "complaint" || d.reason === "unsubscribe"
          ? d.reason
          : "complaint";
      const emailHash = String(d.emailHash || d.id || "");
      return {
        id: String(d.id || emailHash),
        emailHash,
        emailMasked: typeof d.emailMasked === "string" ? d.emailMasked : "",
        reason,
        scope: reason === "hard_bounce" ? "all" : "optional",
        provider: d.provider === "mailjet" ? "mailjet" : "resend",
        sourceEventType: typeof d.sourceEventType === "string" ? d.sourceEventType : "",
        sanitizedDetail: typeof d.sanitizedDetail === "string" ? d.sanitizedDetail : "",
        lastEventKey: typeof d.lastEventKey === "string" ? d.lastEventKey : "",
        createdAt: typeof d.createdAt === "string" ? d.createdAt : "",
        updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : "",
      };
    });

  return records.sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
}

export async function removeEmailSuppression(
  store: MailStoreAdapter,
  opts: {
    emailHash: string;
    actorUid: string;
    actorEmail: string;
  }
): Promise<{ ok: boolean; statusCode: number; error?: string; emailHash?: string }> {
  const cleanHash = String(opts.emailHash || "").trim().toLowerCase();
  if (!SHA256_HEX_RE.test(cleanHash)) {
    return { ok: false, statusCode: 400, error: "Valid suppression hash is required." };
  }
  const docPath = `${MAIL_SUPPRESSIONS_COLLECTION}/${cleanHash}`;
  const existing = await store.getDoc(docPath);
  if (!existing) {
    return { ok: false, statusCode: 404, error: "Suppression entry not found." };
  }
  await store.deleteDoc(docPath);
  const nowIso = new Date().toISOString();
  await store
    .addDoc("audit_logs", {
      action: "MAIL_SUPPRESSION_REMOVED",
      actorUid: opts.actorUid || "webmaster",
      actorEmail: opts.actorEmail || "",
      emailHash: cleanHash,
      emailMasked: typeof existing.emailMasked === "string" ? existing.emailMasked : "",
      previousReason: typeof existing.reason === "string" ? existing.reason : "",
      details: `Removed mail suppression ${cleanHash.slice(0, 12)} (${String(existing.reason || "unknown")}) for ${String(existing.emailMasked || "masked recipient")}.`,
      createdAt: nowIso,
      timestamp: nowIso,
    })
    .catch(() => {});

  return { ok: true, statusCode: 200, emailHash: cleanHash };
}

export async function listMailEventsForLog(
  store: MailStoreAdapter,
  mailLogId: string
): Promise<{ ok: boolean; statusCode: number; error?: string; events?: MailWebhookEventRecord[] }> {
  const cleanId = String(mailLogId || "").trim();
  if (!isSafeDocId(cleanId)) {
    return { ok: false, statusCode: 400, error: "Valid mailLogId is required." };
  }
  const docs = await store.runQueryField(
    MAIL_EVENTS_COLLECTION,
    "mailLogId",
    "EQUAL",
    cleanId,
    TIMELINE_EVENTS_LIMIT
  );
  const events: MailWebhookEventRecord[] = docs
    .filter((d) => d && typeof d === "object")
    .map((d): MailWebhookEventRecord => ({
      id: String(d.id || d.eventKey || ""),
      eventKey: String(d.eventKey || d.id || ""),
      provider: d.provider === "mailjet" ? "mailjet" : "resend",
      rawType: typeof d.rawType === "string" ? d.rawType : "",
      normalizedType: (typeof d.normalizedType === "string" ? d.normalizedType : "ignored") as MailWebhookEventKind,
      outcome:
        d.outcome === "processed" || d.outcome === "orphan" || d.outcome === "ignored"
          ? (d.outcome as "processed" | "orphan" | "ignored")
          : "processed",
      orphan: Boolean(d.orphan),
      ignored: Boolean(d.ignored),
      mailLogId: typeof d.mailLogId === "string" ? d.mailLogId : null,
      providerMessageId: typeof d.providerMessageId === "string" ? d.providerMessageId : "",
      recipientHash: typeof d.recipientHash === "string" ? d.recipientHash : "",
      recipientMasked: typeof d.recipientMasked === "string" ? d.recipientMasked : "",
      providerTimestamp: typeof d.providerTimestamp === "string" ? d.providerTimestamp : "",
      receivedAt: typeof d.receivedAt === "string" ? d.receivedAt : "",
      statusApplied: (typeof d.statusApplied === "string" ? d.statusApplied : null) as MailLogStatus | null,
      statusLabel: typeof d.statusLabel === "string" ? d.statusLabel : null,
      hardBounce: Boolean(d.hardBounce),
      sanitizedReason: typeof d.sanitizedReason === "string" ? d.sanitizedReason : "",
    }))
    .sort((a, b) => {
      const ta = Date.parse(a.receivedAt || a.providerTimestamp) || 0;
      const tb = Date.parse(b.receivedAt || b.providerTimestamp) || 0;
      return ta - tb;
    });

  return { ok: true, statusCode: 200, events };
}

function createEmptyCounts24h(): ProviderWebhookCounts24h {
  return {
    accepted: 0,
    delivered: 0,
    delayed: 0,
    bounced: 0,
    blocked: 0,
    failed: 0,
    complained: 0,
    unsubscribed: 0,
    open: 0,
    click: 0,
    ignored: 0,
    orphan: 0,
    total: 0,
  };
}

export async function getWebhookStatusSummary(
  store: MailStoreAdapter,
  env: MailEnvBindings,
  nowMs = Date.now()
): Promise<Record<MailWebhookProvider, ProviderWebhookStatus>> {
  const cutoffMs = nowMs - MS_PER_DAY;
  const events = await store
    .listCollection(MAIL_EVENTS_COLLECTION, STATUS_EVENTS_SCAN_LIMIT)
    .catch((): Array<Record<string, any>> => []);

  const summary: Record<MailWebhookProvider, ProviderWebhookStatus> = {
    resend: {
      provider: "resend",
      secretConfigured: Boolean(String(env.RESEND_WEBHOOK_SECRET || "").trim()),
      endpointPath: WEBHOOK_ENDPOINTS.resend,
      lastEventAt: null,
      lastEventType: null,
      counts24h: createEmptyCounts24h(),
    },
    mailjet: {
      provider: "mailjet",
      secretConfigured: Boolean(String(env.MAILJET_WEBHOOK_SECRET || "").trim()),
      endpointPath: WEBHOOK_ENDPOINTS.mailjet,
      lastEventAt: null,
      lastEventType: null,
      counts24h: createEmptyCounts24h(),
    },
  };

  for (const evt of events) {
    if (!evt || typeof evt !== "object") continue;
    const provider: MailWebhookProvider | null =
      evt.provider === "resend" ? "resend" : evt.provider === "mailjet" ? "mailjet" : null;
    if (!provider) continue;

    const bucket = summary[provider];
    const receivedIso = typeof evt.receivedAt === "string" ? evt.receivedAt : "";
    const receivedMs = Date.parse(receivedIso) || 0;
    const rawType = typeof evt.rawType === "string" && evt.rawType ? evt.rawType : String(evt.normalizedType || "");

    if (receivedIso && (!bucket.lastEventAt || receivedMs > (Date.parse(bucket.lastEventAt) || 0))) {
      bucket.lastEventAt = receivedIso;
      bucket.lastEventType = rawType || null;
    }

    if (receivedMs >= cutoffMs) {
      bucket.counts24h.total++;
      if (evt.orphan) {
        bucket.counts24h.orphan++;
      }
      const kind = String(evt.normalizedType || "ignored") as MailWebhookEventKind;
      switch (kind) {
        case "accepted":
          bucket.counts24h.accepted++;
          break;
        case "delivered":
          bucket.counts24h.delivered++;
          break;
        case "delivery_delayed":
          bucket.counts24h.delayed++;
          break;
        case "bounced":
          bucket.counts24h.bounced++;
          break;
        case "blocked":
          bucket.counts24h.blocked++;
          break;
        case "failed":
          bucket.counts24h.failed++;
          break;
        case "complained":
          bucket.counts24h.complained++;
          break;
        case "unsubscribed":
          bucket.counts24h.unsubscribed++;
          break;
        case "open":
          bucket.counts24h.open++;
          break;
        case "click":
          bucket.counts24h.click++;
          break;
        default:
          bucket.counts24h.ignored++;
          break;
      }
    }
  }

  return summary;
}

async function findMatchingMailLog(
  store: MailStoreAdapter,
  evt: ParsedWebhookEvent
): Promise<({ id: string } & Record<string, any>) | null> {
  if (evt.logIdHint && isSafeDocId(evt.logIdHint)) {
    const byId = await store.getDoc(`${MAIL_LOGS_COLLECTION}/${evt.logIdHint}`);
    if (byId) {
      return { id: String(byId.id || evt.logIdHint), ...byId };
    }
  }
  if (evt.providerMessageId) {
    const byMsgId = await store.runQueryField(
      MAIL_LOGS_COLLECTION,
      "providerMessageId",
      "EQUAL",
      evt.providerMessageId,
      1
    );
    if (byMsgId.length > 0) return byMsgId[0];

    if (evt.provider === "resend") {
      const byLegacyResend = await store.runQueryField(
        MAIL_LOGS_COLLECTION,
        "resendId",
        "EQUAL",
        evt.providerMessageId,
        1
      );
      if (byLegacyResend.length > 0) return byLegacyResend[0];
    }
  }
  if (evt.provider === "mailjet" && evt.secondaryMessageId) {
    const byUuid = await store.runQueryField(
      MAIL_LOGS_COLLECTION,
      "providerMessageId",
      "EQUAL",
      evt.secondaryMessageId,
      1
    );
    if (byUuid.length > 0) return byUuid[0];
  }
  return null;
}

function buildMailLogPatch(
  targetLog: Record<string, any>,
  evt: ParsedWebhookEvent,
  eventKey: string,
  nextStatus: MailLogStatus | null,
  nowIso: string
): Record<string, any> {
  const prevCounts = isPlainObject(targetLog.eventCounts) ? targetLog.eventCounts : {};
  const nextCounts: Record<string, number> = {
    ...prevCounts,
    [evt.kind]: Number(prevCounts[evt.kind] || 0) + 1,
  };

  const patch: Record<string, any> = {
    lastEventAt: nowIso,
    lastEventType: evt.kind,
    lastWebhookEventId: eventKey,
    webhookUpdatedAt: nowIso,
    updatedAt: nowIso,
    eventCounts: nextCounts,
  };

  // open and click are counters only — never alter status, reason, or flags.
  if (evt.kind === "open" || evt.kind === "click") {
    return patch;
  }

  if (nextStatus) {
    patch.status = nextStatus;
    patch.reason = evt.sanitizedReason;
    if (evt.statusLabel) {
      patch.statusLabel = evt.statusLabel;
    } else if (nextStatus === "delivered" && evt.provider === "resend") {
      patch.statusLabel = null;
    }
    if (nextStatus === "bounced" || nextStatus === "blocked" || nextStatus === "failed") {
      patch.errorSummary = evt.sanitizedReason;
    } else if (nextStatus === "delivered" || nextStatus === "accepted") {
      patch.errorSummary = null;
    }
  }

  const currentStatusLower = String(targetLog.status || "").trim().toLowerCase();
  if (
    evt.kind === "delivered" &&
    !targetLog.deliveredAt &&
    (nextStatus === "delivered" || currentStatusLower === "delivered")
  ) {
    patch.deliveredAt = evt.providerTimestampIso || nowIso;
  }
  if (evt.kind === "bounced") {
    if (!targetLog.bouncedAt) {
      patch.bouncedAt = evt.providerTimestampIso || nowIso;
    }
    patch.hardBounce = targetLog.hardBounce === true || evt.hardBounce;
    patch.lastEventReason = evt.sanitizedReason;
  }
  if (evt.kind === "blocked" || evt.kind === "failed") {
    patch.lastEventReason = evt.sanitizedReason;
  }
  if (evt.kind === "delivery_delayed") {
    patch.delayed = true;
    patch.lastDelayedAt = evt.providerTimestampIso || nowIso;
    patch.lastEventReason = evt.sanitizedReason;
  }
  if (evt.kind === "complained") {
    patch.complained = true;
    if (!targetLog.complainedAt) {
      patch.complainedAt = evt.providerTimestampIso || nowIso;
    }
    patch.lastEventReason = evt.sanitizedReason;
  }
  if (evt.kind === "unsubscribed") {
    patch.unsubscribed = true;
    if (!targetLog.unsubscribedAt) {
      patch.unsubscribedAt = evt.providerTimestampIso || nowIso;
    }
    patch.lastEventReason = evt.sanitizedReason;
  }

  return patch;
}

export async function processEmailWebhookRequest(opts: {
  method: string;
  providerMode: WebhookProviderMode;
  env: MailEnvBindings;
  headers: Headers | Record<string, string | string[] | undefined | null>;
  queryProviderHint?: string | null;
  queryToken?: string | null;
  rawBody: string;
  bodyByteLength?: number;
  bodyTooLarge?: boolean;
  getStore: () => MailStoreAdapter | null | Promise<MailStoreAdapter | null>;
  nowMs?: number;
}): Promise<WebhookHttpResponse> {
  // 1. Method gate: POST only (including rejecting OPTIONS with 405 and zero CORS headers)
  if (String(opts.method || "").toUpperCase() !== "POST") {
    return buildNoCorsJsonResponse(405, { error: "Method not allowed" }, { Allow: "POST" });
  }

  const headers = normalizeHeaderMap(opts.headers);

  // 2. Payload size gate: 256 KB max
  const contentLengthRaw = headers["content-length"];
  if (contentLengthRaw !== undefined && contentLengthRaw.trim() !== "") {
    const declaredLen = Number(contentLengthRaw);
    if (Number.isFinite(declaredLen) && declaredLen > MAIL_WEBHOOK_MAX_BODY_BYTES) {
      return buildNoCorsJsonResponse(413, { error: "Payload too large" });
    }
  }
  const actualBytes =
    typeof opts.bodyByteLength === "number"
      ? opts.bodyByteLength
      : new TextEncoder().encode(opts.rawBody || "").byteLength;
  if (opts.bodyTooLarge || actualBytes > MAIL_WEBHOOK_MAX_BODY_BYTES) {
    return buildNoCorsJsonResponse(413, { error: "Payload too large" });
  }

  // 3. Provider detection (alias route) & authentication BEFORE JSON parsing or storage access
  const provider = detectWebhookProvider({
    providerMode: opts.providerMode,
    headers,
    providerHint: opts.queryProviderHint,
    queryToken: opts.queryToken,
  });
  if (!provider) {
    return unauthorizedResponse();
  }

  let authenticated = false;
  try {
    if (provider === "resend") {
      authenticated = await verifyResendSvixSignature({
        secret: opts.env.RESEND_WEBHOOK_SECRET,
        headers,
        rawBody: opts.rawBody,
        nowMs: opts.nowMs,
      });
    } else {
      authenticated = verifyMailjetWebhookAuth({
        secret: opts.env.MAILJET_WEBHOOK_SECRET,
        headers,
        queryToken: opts.queryToken,
      });
    }
  } catch {
    authenticated = false;
  }

  if (!authenticated) {
    return unauthorizedResponse();
  }

  // 4. Parse & validate JSON schema
  if (!opts.rawBody || !opts.rawBody.trim()) {
    return buildNoCorsJsonResponse(400, { error: "Invalid JSON payload" });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(opts.rawBody);
  } catch {
    return buildNoCorsJsonResponse(400, { error: "Invalid JSON payload" });
  }

  const nowMs = opts.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const events =
    provider === "resend"
      ? parseResendPayload(parsed, nowIso)
      : parseMailjetPayload(parsed, nowIso);
  if (!events) {
    return buildNoCorsJsonResponse(400, { error: "Invalid webhook payload schema" });
  }

  // 5. Acquire storage adapter (503 on unavailable/transient storage error)
  let store: MailStoreAdapter | null = null;
  try {
    store = await opts.getStore();
  } catch {
    return buildNoCorsJsonResponse(503, { error: "Service temporarily unavailable" });
  }
  if (!store || typeof store.createDocIfAbsent !== "function") {
    return buildNoCorsJsonResponse(503, { error: "Service temporarily unavailable" });
  }

  let processed = 0;
  let duplicates = 0;
  let ignored = 0;
  let orphans = 0;

  try {
    for (const evt of events) {
      const eventKey = await computeWebhookEventKey({
        provider: evt.provider,
        type: evt.rawType,
        providerMessageId: evt.providerMessageId,
        providerTimestamp: evt.providerTimestampRaw,
        recipient: evt.recipientNormalized,
      });
      const eventDocPath = `${MAIL_EVENTS_COLLECTION}/${eventKey}`;
      const recipientHash = evt.recipientNormalized
        ? await hashEmailForSuppression(evt.recipientNormalized)
        : "";
      const recipientMasked = evt.recipientNormalized
        ? maskEmailAddress(evt.recipientNormalized)
        : "";

      let targetLog: ({ id: string } & Record<string, any>) | null = null;
      let nextStatus: MailLogStatus | null = null;
      let outcome: "processed" | "orphan" | "ignored" = "ignored";

      if (evt.kind === "ignored") {
        outcome = "ignored";
      } else {
        targetLog = await findMatchingMailLog(store, evt);
        if (!targetLog) {
          outcome = "orphan";
        } else {
          outcome = "processed";
          nextStatus = resolveNextMailStatus(targetLog.status, evt.kind);
        }
      }

      const eventRecord: Omit<MailWebhookEventRecord, "id"> = {
        eventKey,
        provider: evt.provider,
        rawType: evt.rawType,
        normalizedType: evt.kind,
        outcome,
        orphan: outcome === "orphan",
        ignored: outcome === "ignored",
        mailLogId: targetLog ? targetLog.id : null,
        providerMessageId: evt.providerMessageId,
        recipientHash,
        recipientMasked,
        providerTimestamp: evt.providerTimestampIso,
        receivedAt: nowIso,
        statusApplied: nextStatus,
        statusLabel: nextStatus === "delivered" ? evt.statusLabel : null,
        hardBounce: evt.hardBounce,
        sanitizedReason: evt.sanitizedReason,
      };

      // Atomic create-if-absent in mail_events (Firestore REST precondition exists=false)
      const createOutcome = await store.createDocIfAbsent(eventDocPath, eventRecord);
      if (createOutcome === "exists") {
        duplicates++;
        continue;
      }

      try {
        if (outcome === "processed" && targetLog) {
          const patch = buildMailLogPatch(targetLog, evt, eventKey, nextStatus, nowIso);
          await store.setDoc(`${MAIL_LOGS_COLLECTION}/${targetLog.id}`, patch, true);
        }

        const suppressionReason = getSuppressionReasonForEvent(evt);
        if (suppressionReason && recipientHash) {
          await upsertEmailSuppression(store, {
            emailHash: recipientHash,
            emailMasked: recipientMasked,
            reason: suppressionReason,
            provider: evt.provider,
            sourceEventType: evt.rawType,
            sanitizedDetail: evt.sanitizedReason,
            eventKey,
            nowIso,
          });
        }
      } catch (mutationErr) {
        // Roll back the idempotency marker best-effort so the provider retry can succeed.
        await store.deleteDoc(eventDocPath).catch(() => {});
        throw mutationErr;
      }

      if (outcome === "ignored") {
        ignored++;
      } else if (outcome === "orphan") {
        orphans++;
      } else {
        processed++;
      }
    }
  } catch {
    return buildNoCorsJsonResponse(503, { error: "Service temporarily unavailable" });
  }

  const allDuplicate = events.length > 0 && duplicates === events.length;
  return buildNoCorsJsonResponse(200, {
    ok: true,
    duplicate: allDuplicate,
    processed,
    duplicates,
    ignored,
    orphans,
  });
}

/**
 * Reads a Fetch Request body strictly capped at MAIL_WEBHOOK_MAX_BODY_BYTES.
 */
async function readBoundedFetchBody(
  request: Request
): Promise<{ rawBody: string; byteLength: number; tooLarge: boolean }> {
  const cl = request.headers.get("content-length");
  if (cl !== null && cl.trim() !== "") {
    const parsedCl = Number(cl);
    if (Number.isFinite(parsedCl) && parsedCl > MAIL_WEBHOOK_MAX_BODY_BYTES) {
      return { rawBody: "", byteLength: parsedCl, tooLarge: true };
    }
  }

  const reader = request.body?.getReader?.();
  if (!reader) {
    const buf = new Uint8Array(await request.arrayBuffer());
    if (buf.byteLength > MAIL_WEBHOOK_MAX_BODY_BYTES) {
      return { rawBody: "", byteLength: buf.byteLength, tooLarge: true };
    }
    return {
      rawBody: new TextDecoder("utf-8").decode(buf),
      byteLength: buf.byteLength,
      tooLarge: false,
    };
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAIL_WEBHOOK_MAX_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        return { rawBody: "", byteLength: total, tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return {
    rawBody: new TextDecoder("utf-8").decode(merged),
    byteLength: total,
    tooLarge: false,
  };
}

/**
 * Thin adapter for Cloudflare Pages Functions using the Fetch API.
 * Never sets CORS headers and never leaks query tokens or full URLs.
 */
export async function handleWebhookFetchRequest(opts: {
  request: Request;
  env: MailEnvBindings;
  providerMode: WebhookProviderMode;
  createStore: () => MailStoreAdapter | null;
  nowMs?: number;
}): Promise<Response> {
  const { request, env, providerMode, createStore, nowMs } = opts;

  if (request.method.toUpperCase() !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        Allow: "POST",
      },
    });
  }

  let bodyState: { rawBody: string; byteLength: number; tooLarge: boolean };
  try {
    bodyState = await readBoundedFetchBody(request);
  } catch {
    return new Response(JSON.stringify({ error: "Invalid request body" }), {
      status: 400,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  }

  let queryProviderHint: string | null = null;
  let queryToken: string | null = null;
  try {
    const parsedUrl = new URL(request.url);
    queryProviderHint = parsedUrl.searchParams.get("provider");
    queryToken = parsedUrl.searchParams.get("token");
  } catch {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  }

  const outcome = await processEmailWebhookRequest({
    method: request.method,
    providerMode,
    env,
    headers: request.headers,
    queryProviderHint,
    queryToken,
    rawBody: bodyState.rawBody,
    bodyByteLength: bodyState.byteLength,
    bodyTooLarge: bodyState.tooLarge,
    getStore: createStore,
    nowMs,
  });

  return new Response(JSON.stringify(outcome.body), {
    status: outcome.status,
    headers: outcome.headers,
  });
}
