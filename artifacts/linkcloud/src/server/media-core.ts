/**
 * Server-Only Cloudinary Media Core (₹0 Free-Tier Governance)
 * - Runs identically in Cloudflare Pages Functions (Web Crypto) and Node 22 (Vite/Express).
 * - NEVER import this module from browser/client bundles.
 * - API secret lives strictly in server runtime env (`CLOUDINARY_API_SECRET`).
 */

import { normalizeSiteSettings, resolveSubmissionMode } from "../lib/default-site-settings";
import { sha256Hex, verifyTurnstileToken } from "../lib/group-validation";
import { checkAndConsumeHourlyRate, type ThrottleStore } from "../lib/auth-throttle";

export type MediaUploadKind = "avatar" | "group_logo" | "site_asset";

export const MEDIA_ALLOWED_FORMATS = ["jpg", "jpeg", "png", "webp"] as const;
export const MEDIA_ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

export const MAX_AVATAR_BYTES = 1 * 1024 * 1024; // 1 MB (per authoritative spec)
export const MAX_GROUP_LOGO_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_SITE_ASSET_BYTES = 2 * 1024 * 1024; // 2 MB

export const USAGE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const USAGE_ALERT_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours
export const VISITOR_GRANT_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const DEFAULT_CLOUDINARY_CREDITS_LIMIT = 25;

export const DEFAULT_MEDIA_THRESHOLDS = {
  warningPct: 70,
  criticalPct: 85,
  autoPausePct: 90,
};

export interface MediaStoreAdapter extends ThrottleStore {
  addDoc: (collectionPath: string, data: Record<string, any>) => Promise<string>;
}

export interface MediaEnv {
  CLOUDINARY_CLOUD_NAME?: string;
  VITE_CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  VITE_TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  [key: string]: any;
}

export function extractCloudinaryPublicId(urlOrId: string | undefined | null): string {
  if (!urlOrId || typeof urlOrId !== "string") return "";
  const raw = urlOrId.trim();
  if (!raw) return "";
  if (raw.startsWith("linkcloud/") && !raw.includes("://")) {
    return raw.replace(/\.[a-z0-9]+$/i, "");
  }
  if (!raw.includes("res.cloudinary.com")) return "";
  const marker = "/upload/";
  const idx = raw.indexOf(marker);
  if (idx === -1) return "";
  let tail = raw.slice(idx + marker.length);
  const qIdx = tail.indexOf("?");
  if (qIdx >= 0) tail = tail.slice(0, qIdx);
  const hashIdx = tail.indexOf("#");
  if (hashIdx >= 0) tail = tail.slice(0, hashIdx);

  const segments = tail.split("/").filter(Boolean);
  let start = 0;
  // Skip transformation segments (contain ',' or prefix like c_, w_, q_, f_, t_)
  while (start < segments.length) {
    const seg = segments[start];
    if (/^v\d+$/.test(seg)) {
      start++;
      break;
    }
    if (seg.includes(",") || /^(c|w|h|q|f|g|e|l|u|o|r|a|b|t|dpr|ar|fl)_/.test(seg)) {
      start++;
      continue;
    }
    break;
  }
  const rest = segments.slice(start).join("/");
  if (!rest) return "";
  return decodeURIComponent(rest).replace(/\.[a-z0-9]{2,5}$/i, "");
}

export function isValidManagedPublicId(publicId: string): boolean {
  if (!publicId || typeof publicId !== "string") return false;
  if (publicId.includes("..") || publicId.includes("\\") || publicId.startsWith("/") || publicId.endsWith("/")) {
    return false;
  }
  return /^linkcloud\/[a-zA-Z0-9][a-zA-Z0-9_\/-]{1,180}$/.test(publicId);
}

function sanitizeUidSegment(uid: string): string {
  return String(uid || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
}

function randomHex(byteLen = 8): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function sha1Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const buf = await crypto.subtle.digest("SHA-1", data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function buildCloudinarySignature(
  params: Record<string, string | number>,
  apiSecret: string
): Promise<string> {
  const entries = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && String(v) !== "")
    .sort(([a], [b]) => a.localeCompare(b));
  const toSign = entries.map(([k, v]) => `${k}=${v}`).join("&") + apiSecret;
  return sha1Hex(toSign);
}

function resolveCloudinaryCredentials(env: MediaEnv, siteCloudName?: string) {
  const cloudName = String(
    env.CLOUDINARY_CLOUD_NAME || env.VITE_CLOUDINARY_CLOUD_NAME || siteCloudName || ""
  ).trim();
  const apiKey = String(env.CLOUDINARY_API_KEY || "").trim();
  const apiSecret = String(env.CLOUDINARY_API_SECRET || "").trim();
  return { cloudName, apiKey, apiSecret };
}

function resolveThresholds(cs?: Record<string, any>) {
  const clamp = (v: any, fb: number, min: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb;
  };
  const warningPct = clamp(cs?.warningThresholdPct, DEFAULT_MEDIA_THRESHOLDS.warningPct, 30, 95);
  const criticalPct = clamp(
    cs?.criticalThresholdPct,
    DEFAULT_MEDIA_THRESHOLDS.criticalPct,
    Math.min(warningPct + 1, 96),
    98
  );
  const autoPausePct = clamp(
    cs?.autoPauseThresholdPct,
    DEFAULT_MEDIA_THRESHOLDS.autoPausePct,
    Math.min(criticalPct + 1, 99),
    100
  );
  return { warningPct, criticalPct, autoPausePct };
}

function getMaxBytesForKind(kind: MediaUploadKind, configuredMaxMb?: number): number {
  if (kind === "avatar") return MAX_AVATAR_BYTES;
  const fallback = kind === "site_asset" ? MAX_SITE_ASSET_BYTES : MAX_GROUP_LOGO_BYTES;
  const mb = Number(configuredMaxMb);
  if (Number.isFinite(mb) && mb >= 0.25 && mb <= 2) {
    return Math.round(mb * 1024 * 1024);
  }
  return fallback;
}

export function resolveFetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 8000,
  fetchFn: typeof fetch = fetch
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetchFn(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
}

export async function signMediaUpload(opts: {
  store: MediaStoreAdapter;
  env: MediaEnv;
  kind: string;
  contentType?: string;
  fileSize?: number;
  uid?: string | null;
  isWebmaster?: boolean;
  clientIp?: string;
  turnstileToken?: string;
  nowMs?: number;
  fetchFn?: typeof fetch;
}): Promise<
  | {
      ok: true;
      data: {
        cloudName: string;
        apiKey: string;
        timestamp: number;
        signature: string;
        folder: string;
        publicId: string;
        fullPublicId: string;
        allowedFormats: string;
        maxBytes: number;
        visitorTurnstileGrant?: string;
      };
    }
  | { ok: false; status: number; code: string; error: string; retryAfter?: number }
> {
  const nowMs = opts.nowMs ?? Date.now();
  const kind = opts.kind as MediaUploadKind;
  if (kind !== "avatar" && kind !== "group_logo" && kind !== "site_asset") {
    return { ok: false, status: 400, code: "INVALID_KIND", error: "Invalid media upload category." };
  }

  const uid = opts.uid ? String(opts.uid).trim() : "";
  const isWebmaster = Boolean(opts.isWebmaster);

  if (kind === "site_asset" && !isWebmaster) {
    return { ok: false, status: 403, code: "FORBIDDEN", error: "Only Webmasters can upload site assets." };
  }
  if (kind === "avatar" && !uid) {
    return { ok: false, status: 401, code: "UNAUTHORIZED", error: "Please sign in to upload a profile photo." };
  }

  const rawSite = await opts.store.getDoc("settings/site").catch(() => null);
  const siteSettings = normalizeSiteSettings(rawSite || {});
  const cs = siteSettings.cloudinarySettings || {};

  if (cs.uploadsPaused === true) {
    return {
      ok: false,
      status: 503,
      code: "UPLOADS_PAUSED",
      error:
        cs.uploadsPausedReason ||
        "Image uploads are temporarily paused to protect free-tier media quota.",
    };
  }
  if (cs.enabled === false) {
    return {
      ok: false,
      status: 503,
      code: "UPLOADS_DISABLED",
      error: "Cloudinary image uploads are currently disabled by the Webmaster.",
    };
  }

  const creds = resolveCloudinaryCredentials(opts.env, cs.cloudName);
  if (!creds.cloudName || !creds.apiKey || !creds.apiSecret) {
    return {
      ok: false,
      status: 503,
      code: "MEDIA_NOT_CONFIGURED",
      error:
        "Signed Cloudinary upload credentials are not configured on the server. Uploads are paused.",
    };
  }

  const maxBytes = getMaxBytesForKind(kind, cs.maxFileSizeMb);
  if (opts.contentType) {
    const cleanType = String(opts.contentType).trim().toLowerCase();
    if (!MEDIA_ALLOWED_MIME_TYPES.has(cleanType)) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_FILE_TYPE",
        error: "Unsupported image format. Only JPG, JPEG, PNG, and WEBP are allowed.",
      };
    }
  }
  if (opts.fileSize !== undefined) {
    const size = Number(opts.fileSize);
    if (!Number.isFinite(size) || size <= 0) {
      return { ok: false, status: 400, code: "EMPTY_FILE", error: "Selected image file is empty." };
    }
    if (size > maxBytes) {
      const mbLabel = maxBytes === MAX_AVATAR_BYTES ? "1 MB" : `${Math.round((maxBytes / (1024 * 1024)) * 10) / 10} MB`;
      return {
        ok: false,
        status: 400,
        code: "FILE_TOO_LARGE",
        error: `Image file exceeds the maximum allowed size of ${mbLabel}.`,
      };
    }
  }

  // Authorization & visitor verification + durable hourly rate limit
  let visitorTurnstileGrant: string | undefined;
  const ipHash = await sha256Hex(String(opts.clientIp || "unknown").trim());

  if (!uid) {
    const submissionMode = resolveSubmissionMode(siteSettings);
    if (submissionMode !== "public") {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "Please sign in to upload a community logo.",
      };
    }

    const rate = await checkAndConsumeHourlyRate(opts.store, "mchg", `media_ip_${ipHash.slice(0, 24)}`, {
      cooldownMs: 0,
      maxPerHour: 6,
      nowMs,
      consume: true,
    });
    if (!rate.allowed) {
      return {
        ok: false,
        status: 429,
        code: "RATE_LIMITED",
        error: "Too many logo upload requests from your network. Please wait before trying again.",
        retryAfter: rate.remainingSec,
      };
    }

    const tsSecret = String(opts.env.TURNSTILE_SECRET_KEY || "").trim();
    const tsSite = String(opts.env.TURNSTILE_SITE_KEY || opts.env.VITE_TURNSTILE_SITE_KEY || "").trim();
    if (!tsSecret || !tsSite) {
      return {
        ok: false,
        status: 503,
        code: "VISITOR_VERIFICATION_UNAVAILABLE",
        error:
          "Visitor uploads are temporarily paused right now. Please sign in to upload your community logo.",
      };
    }

    const token = String(opts.turnstileToken || "").trim();
    if (!token) {
      return {
        ok: false,
        status: 400,
        code: "TURNSTILE_REQUIRED",
        error: "Please complete the verification check before uploading.",
      };
    }

    const verify = await verifyTurnstileToken({
      token,
      secretKey: tsSecret,
      remoteIp: opts.clientIp,
    });
    if (!verify.ok) {
      return {
        ok: false,
        status: 400,
        code: "TURNSTILE_FAILED",
        error: "Verification check failed. Please refresh and try again.",
      };
    }

    // Issue a short-lived single-use grant so /api/groups/submit does not fail on consumed Turnstile token
    visitorTurnstileGrant = randomHex(24);
    const grantHash = await sha256Hex(visitorTurnstileGrant);
    await opts.store.setDoc(
      `mediaState/tsgrant_${grantHash.slice(0, 40)}`,
      {
        ipHash,
        createdAtMs: nowMs,
        expiresAtMs: nowMs + VISITOR_GRANT_TTL_MS,
        used: false,
      },
      false
    );
  } else if (!isWebmaster) {
    const rate = await checkAndConsumeHourlyRate(opts.store, "mchg", `media_uid_${uid}`, {
      cooldownMs: 0,
      maxPerHour: 20,
      nowMs,
      consume: true,
    });
    if (!rate.allowed) {
      return {
        ok: false,
        status: 429,
        code: "RATE_LIMITED",
        error: "Hourly image upload limit reached. Please try again later.",
        retryAfter: rate.remainingSec,
      };
    }
  }

  const timestamp = Math.floor(nowMs / 1000);
  const safeUid = sanitizeUidSegment(uid);
  const rand = randomHex(6);
  const folder =
    kind === "avatar"
      ? `linkcloud/avatars/${safeUid}`
      : kind === "site_asset"
        ? "linkcloud/site"
        : `linkcloud/groups/${safeUid || "visitors"}`;
  const publicId =
    kind === "avatar"
      ? `avatar_${timestamp}_${rand}`
      : kind === "site_asset"
        ? `site_${timestamp}_${rand}`
        : `logo_${timestamp}_${rand}`;
  const allowedFormats = MEDIA_ALLOWED_FORMATS.join(",");

  const signature = await buildCloudinarySignature(
    {
      allowed_formats: allowedFormats,
      folder,
      public_id: publicId,
      timestamp,
    },
    creds.apiSecret
  );

  return {
    ok: true,
    data: {
      cloudName: creds.cloudName,
      apiKey: creds.apiKey,
      timestamp,
      signature,
      folder,
      publicId,
      fullPublicId: `${folder}/${publicId}`,
      allowedFormats,
      maxBytes,
      ...(visitorTurnstileGrant ? { visitorTurnstileGrant } : {}),
    },
  };
}

export async function consumeVisitorTurnstileGrant(opts: {
  store: ThrottleStore;
  grant: string;
  clientIp?: string;
  nowMs?: number;
}): Promise<boolean> {
  const clean = String(opts.grant || "").trim();
  if (!clean || clean.length < 24 || clean.length > 128) return false;
  const nowMs = opts.nowMs ?? Date.now();
  const grantHash = await sha256Hex(clean);
  const docPath = `mediaState/tsgrant_${grantHash.slice(0, 40)}`;
  const doc = await opts.store.getDoc(docPath).catch(() => null);
  if (!doc || doc.used === true) return false;
  const expiresAtMs = Number(doc.expiresAtMs || 0);
  if (!Number.isFinite(expiresAtMs) || nowMs > expiresAtMs) {
    await opts.store.deleteDoc(docPath).catch(() => {});
    return false;
  }
  const ipHash = await sha256Hex(String(opts.clientIp || "unknown").trim());
  if (doc.ipHash && doc.ipHash !== ipHash) return false;
  await opts.store.deleteDoc(docPath).catch(() => {});
  return true;
}

export async function destroyCloudinaryPublicIdServer(opts: {
  publicIdOrUrl: string;
  env: MediaEnv;
  siteCloudName?: string;
  nowMs?: number;
  fetchFn?: typeof fetch;
}): Promise<{ ok: boolean; result: string; skipped?: boolean; error?: string }> {
  const publicId = extractCloudinaryPublicId(opts.publicIdOrUrl);
  if (!publicId || !isValidManagedPublicId(publicId)) {
    return { ok: true, result: "skipped_non_managed", skipped: true };
  }
  const creds = resolveCloudinaryCredentials(opts.env, opts.siteCloudName);
  if (!creds.cloudName || !creds.apiKey || !creds.apiSecret) {
    return { ok: false, result: "not_configured", skipped: true, error: "Cloudinary credentials unavailable." };
  }

  const timestamp = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  const signature = await buildCloudinarySignature(
    {
      invalidate: "true",
      public_id: publicId,
      timestamp,
    },
    creds.apiSecret
  );

  const form = new URLSearchParams();
  form.set("public_id", publicId);
  form.set("timestamp", String(timestamp));
  form.set("api_key", creds.apiKey);
  form.set("invalidate", "true");
  form.set("signature", signature);

  try {
    const res = await resolveFetchWithTimeout(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(creds.cloudName)}/image/destroy`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      },
      8000,
      opts.fetchFn || fetch
    );
    const body: any = await res.json().catch(() => ({}));
    if (res.ok && (body?.result === "ok" || body?.result === "not found")) {
      return { ok: true, result: String(body.result) };
    }
    return {
      ok: false,
      result: String(body?.result || "error"),
      error: body?.error?.message || `Cloudinary destroy returned HTTP ${res.status}`,
    };
  } catch (err: any) {
    return { ok: false, result: "network_error", error: err?.message || "Cloudinary destroy failed." };
  }
}

export async function deleteMediaAssetAuthorized(opts: {
  store: MediaStoreAdapter;
  env: MediaEnv;
  publicIdOrUrl: string;
  uid: string;
  isWebmaster: boolean;
  groupId?: string;
  nowMs?: number;
  fetchFn?: typeof fetch;
}): Promise<
  | { ok: true; result: string; skipped?: boolean; publicId: string }
  | { ok: false; status: number; error: string }
> {
  const publicId = extractCloudinaryPublicId(opts.publicIdOrUrl);
  if (!publicId) {
    return { ok: true, result: "skipped_empty", skipped: true, publicId: "" };
  }
  if (!isValidManagedPublicId(publicId)) {
    return { ok: false, status: 400, error: "Invalid managed Cloudinary public_id." };
  }

  const safeUid = sanitizeUidSegment(opts.uid);
  if (!opts.isWebmaster) {
    const ownsAvatarPrefix = publicId.startsWith(`linkcloud/avatars/${safeUid}/`);
    const ownsGroupPrefix = publicId.startsWith(`linkcloud/groups/${safeUid}/`);
    if (!ownsAvatarPrefix && !ownsGroupPrefix) {
      return { ok: false, status: 403, error: "You do not have permission to delete this media asset." };
    }
    if (ownsGroupPrefix && opts.groupId) {
      const encodedId = encodeURIComponent(opts.groupId);
      const [groupDoc, ownDoc] = await Promise.all([
        opts.store.getDoc(`groups/${encodedId}`).catch(() => null),
        opts.store.getDoc(`groupOwnership/${encodedId}`).catch(() => null),
      ]);
      const resolvedOwner = String(
        ownDoc?.submittedBy || ownDoc?.ownerUid || groupDoc?.submittedBy || groupDoc?.submitterUid || ""
      ).trim();
      if (resolvedOwner && resolvedOwner !== opts.uid) {
        return { ok: false, status: 403, error: "You do not own the specified group listing." };
      }
    }
  }

  const rawSite = await opts.store.getDoc("settings/site").catch(() => null);
  const res = await destroyCloudinaryPublicIdServer({
    publicIdOrUrl: publicId,
    env: opts.env,
    siteCloudName: rawSite?.cloudinarySettings?.cloudName,
    nowMs: opts.nowMs,
    fetchFn: opts.fetchFn,
  });

  if (!res.ok && !res.skipped) {
    return { ok: false, status: 502, error: res.error || "Failed to delete asset from Cloudinary." };
  }
  return { ok: true, result: res.result, skipped: res.skipped, publicId };
}

export interface CloudinaryUsageSnapshot {
  configured: boolean;
  cached: boolean;
  fetchedAt: string;
  plan: string;
  creditsUsed: number;
  creditsLimit: number;
  creditsPct: number;
  storageBytes: number;
  storageUsedPct: number;
  bandwidthBytes: number;
  bandwidthUsedPct: number;
  transformationsCount: number;
  transformationsUsedPct: number;
  resourcesCount: number;
  maxPct: number;
  alertLevel: "ok" | "warning" | "critical" | "paused";
  uploadsPaused: boolean;
  autoPausedTriggered?: boolean;
  thresholds: { warningPct: number; criticalPct: number; autoPausePct: number };
  message?: string;
}

function roundPct(n: unknown): number {
  const num = Number(n);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100) / 100;
}

export async function getCloudinaryUsage(opts: {
  store: MediaStoreAdapter;
  env: MediaEnv;
  forceRefresh?: boolean;
  nowMs?: number;
  fetchFn?: typeof fetch;
}): Promise<CloudinaryUsageSnapshot> {
  const nowMs = opts.nowMs ?? Date.now();
  const rawSite = await opts.store.getDoc("settings/site").catch(() => null);
  const siteSettings = normalizeSiteSettings(rawSite || {});
  const cs = siteSettings.cloudinarySettings || {};
  const thresholds = resolveThresholds(cs);
  const creds = resolveCloudinaryCredentials(opts.env, cs.cloudName);

  if (!creds.cloudName || !creds.apiKey || !creds.apiSecret) {
    return {
      configured: false,
      cached: false,
      fetchedAt: new Date(nowMs).toISOString(),
      plan: "Unconfigured",
      creditsUsed: 0,
      creditsLimit: DEFAULT_CLOUDINARY_CREDITS_LIMIT,
      creditsPct: 0,
      storageBytes: 0,
      storageUsedPct: 0,
      bandwidthBytes: 0,
      bandwidthUsedPct: 0,
      transformationsCount: 0,
      transformationsUsedPct: 0,
      resourcesCount: 0,
      maxPct: 0,
      alertLevel: cs.uploadsPaused ? "paused" : "ok",
      uploadsPaused: Boolean(cs.uploadsPaused),
      thresholds,
      message: "Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET on the server to enable usage tracking.",
    };
  }

  const cachePath = "mediaState/cloudinary_usage";
  if (!opts.forceRefresh) {
    const cached = await opts.store.getDoc(cachePath).catch(() => null);
    const fetchedAtMs = Number(cached?.fetchedAtMs || 0);
    if (cached && cached.snapshot && fetchedAtMs > 0 && nowMs - fetchedAtMs < USAGE_CACHE_TTL_MS) {
      const snap = cached.snapshot as CloudinaryUsageSnapshot;
      return {
        ...snap,
        cached: true,
        uploadsPaused: Boolean(cs.uploadsPaused),
        thresholds,
      };
    }
  }

  const basic = btoa(`${creds.apiKey}:${creds.apiSecret}`);
  const res = await resolveFetchWithTimeout(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(creds.cloudName)}/usage`,
    {
      method: "GET",
      headers: { Authorization: `Basic ${basic}` },
    },
    8000,
    opts.fetchFn || fetch
  );

  if (!res.ok) {
    throw new Error(`Cloudinary usage API returned HTTP ${res.status}.`);
  }

  const raw: any = await res.json();
  const creditsUsed = Number(raw?.credits?.usage ?? 0);
  const creditsLimit = Number(raw?.credits?.limit ?? DEFAULT_CLOUDINARY_CREDITS_LIMIT) || DEFAULT_CLOUDINARY_CREDITS_LIMIT;
  const creditsPct =
    raw?.credits?.used_percent !== undefined
      ? roundPct(raw.credits.used_percent)
      : roundPct((creditsUsed / creditsLimit) * 100);
  const storageBytes = Number(raw?.storage?.usage ?? 0);
  const storageUsedPct = roundPct(raw?.storage?.used_percent ?? 0);
  const bandwidthBytes = Number(raw?.bandwidth?.usage ?? 0);
  const bandwidthUsedPct = roundPct(raw?.bandwidth?.used_percent ?? 0);
  const transformationsCount = Number(raw?.transformations?.usage ?? 0);
  const transformationsUsedPct = roundPct(raw?.transformations?.used_percent ?? 0);
  const resourcesCount = Number(raw?.resources ?? 0);
  const maxPct = Math.max(creditsPct, storageUsedPct, bandwidthUsedPct, transformationsUsedPct);

  let uploadsPaused = Boolean(cs.uploadsPaused);
  let autoPausedTriggered = false;
  let alertLevel: CloudinaryUsageSnapshot["alertLevel"] = uploadsPaused ? "paused" : "ok";

  if (maxPct >= thresholds.autoPausePct) {
    alertLevel = "paused";
    if (!uploadsPaused) {
      uploadsPaused = true;
      autoPausedTriggered = true;
      const pauseReason = `Uploads automatically paused because Cloudinary free-tier usage reached ${maxPct}% (threshold: ${thresholds.autoPausePct}%).`;
      await opts.store
        .setDoc(
          "settings/site",
          {
            cloudinarySettings: {
              ...cs,
              uploadsPaused: true,
              uploadsPausedReason: pauseReason,
              uploadsPausedAt: new Date(nowMs).toISOString(),
            },
          },
          true
        )
        .catch(() => {});
    }
    await recordUsageAlertOnce24h(opts.store, "auto_pause", maxPct, thresholds.autoPausePct, nowMs, true);
  } else if (maxPct >= thresholds.criticalPct) {
    alertLevel = uploadsPaused ? "paused" : "critical";
    await recordUsageAlertOnce24h(opts.store, "critical", maxPct, thresholds.criticalPct, nowMs, false);
  } else if (maxPct >= thresholds.warningPct) {
    alertLevel = uploadsPaused ? "paused" : "warning";
    await recordUsageAlertOnce24h(opts.store, "warning", maxPct, thresholds.warningPct, nowMs, false);
  }

  const snapshot: CloudinaryUsageSnapshot = {
    configured: true,
    cached: false,
    fetchedAt: new Date(nowMs).toISOString(),
    plan: String(raw?.plan || "Free"),
    creditsUsed: Math.round(creditsUsed * 100) / 100,
    creditsLimit,
    creditsPct,
    storageBytes,
    storageUsedPct,
    bandwidthBytes,
    bandwidthUsedPct,
    transformationsCount,
    transformationsUsedPct,
    resourcesCount,
    maxPct,
    alertLevel,
    uploadsPaused,
    autoPausedTriggered,
    thresholds,
  };

  await opts.store
    .setDoc(cachePath, { fetchedAtMs: nowMs, fetchedAt: snapshot.fetchedAt, snapshot }, false)
    .catch(() => {});

  return snapshot;
}

async function recordUsageAlertOnce24h(
  store: MediaStoreAdapter,
  level: "warning" | "critical" | "auto_pause",
  maxPct: number,
  thresholdPct: number,
  nowMs: number,
  paused: boolean
): Promise<void> {
  const markerPath = `mediaState/alert_${level}`;
  const existing = await store.getDoc(markerPath).catch(() => null);
  const lastMs = Number(existing?.lastAlertMs || 0);
  if (lastMs > 0 && nowMs - lastMs < USAGE_ALERT_COOLDOWN_MS) return;

  const nowIso = new Date(nowMs).toISOString();
  await store
    .setDoc(markerPath, { level, maxPct, thresholdPct, paused, lastAlertMs: nowMs, updatedAt: nowIso }, false)
    .catch(() => {});
  await store
    .addDoc("audit_logs", {
      action: paused ? "Cloudinary Auto-Paused" : `Cloudinary Quota ${level.toUpperCase()}`,
      details: `Cloudinary free-tier usage reached ${maxPct}% (threshold ${thresholdPct}%).${paused ? " New uploads paused automatically." : ""}`,
      actorUid: "system",
      actorEmail: "system@linkcloud",
      createdAt: nowIso,
    })
    .catch(() => {});
}
