/**
 * Server-Only Location & Custom City Request Core
 * - Shared between Cloudflare Pages Functions and Node dev middleware.
 * - Validates strict State > District > City inputs, enforces hourly durable rate limits,
 *   and deduplicates pending cityRequests using a deterministic document ID.
 */

import { sha256Hex } from "../lib/group-validation";
import { checkAndConsumeHourlyRate, type ThrottleStore } from "../lib/auth-throttle";

export interface LocationStoreAdapter extends ThrottleStore {
  addDoc: (collectionPath: string, data: Record<string, any>) => Promise<string>;
}

const CITY_NAME_RE = /^[\p{L}\p{M}\p{N} .,'()-]{2,80}$/u;
const MAX_REQUESTS_PER_HOUR_USER = 8;
const MAX_REQUESTS_PER_HOUR_IP = 5;

function cleanLocationName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim();
}

function slugPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export async function submitCityRequest(opts: {
  store: LocationStoreAdapter;
  state: unknown;
  district: unknown;
  cityName: unknown;
  uid?: string | null;
  email?: string | null;
  clientIp?: string;
  nowMs?: number;
  isWebmaster?: boolean;
}): Promise<
  | { ok: true; id: string; duplicate: boolean; message: string }
  | { ok: false; status: number; code: string; error: string; retryAfter?: number }
> {
  const nowMs = opts.nowMs ?? Date.now();
  const state = cleanLocationName(opts.state);
  const district = cleanLocationName(opts.district);
  const cityName = cleanLocationName(opts.cityName);

  if (opts.isWebmaster !== true) {
    const siteSettings = await opts.store.getDoc("settings/site").catch(() => null);
    if (siteSettings && siteSettings.maintenanceMode === true) {
      return {
        ok: false,
        status: 503,
        code: "MAINTENANCE_MODE",
        error: "LinkCloud is currently under maintenance. Please try again shortly.",
      };
    }
  }

  if (!state || state.length < 2 || state.length > 80) {
    return { ok: false, status: 400, code: "INVALID_STATE", error: "Please select a valid State first." };
  }
  if (!district || district.length < 2 || district.length > 80) {
    return { ok: false, status: 400, code: "INVALID_DISTRICT", error: "Please select a valid District first." };
  }
  if (!cityName || !CITY_NAME_RE.test(cityName)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_CITY",
      error: "Please enter a valid city or town name (2–80 characters, letters and numbers only).",
    };
  }
  if (/[<>]/.test(state) || /[<>]/.test(district) || /[<>]/.test(cityName)) {
    return { ok: false, status: 400, code: "INVALID_CHARS", error: "Location names cannot contain HTML characters." };
  }

  // Durable hourly rate limit (fail closed on abuse)
  const uid = opts.uid ? String(opts.uid).trim() : "";
  const ipHash = await sha256Hex(String(opts.clientIp || "unknown").trim());
  const rateKey = uid ? `cityreq_uid_${uid}` : `cityreq_ip_${ipHash.slice(0, 24)}`;
  const rate = await checkAndConsumeHourlyRate(opts.store, "mchg", rateKey, {
    cooldownMs: 10_000,
    maxPerHour: uid ? MAX_REQUESTS_PER_HOUR_USER : MAX_REQUESTS_PER_HOUR_IP,
    nowMs,
    consume: true,
  });
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      error: "Too many city requests submitted recently. Please wait before trying again.",
      retryAfter: rate.remainingSec,
    };
  }

  // Check if city already exists in `cities` collection
  const cityDocId = `${slugPart(state)}-${slugPart(district)}-${slugPart(cityName)}`;
  if (cityDocId && cityDocId !== "--") {
    const existingCity = await opts.store.getDoc(`cities/${cityDocId}`).catch(() => null);
    if (existingCity && existingCity.enabled !== false && existingCity.status !== "disabled") {
      return {
        ok: true,
        id: cityDocId,
        duplicate: true,
        message: `"${cityName}" is already available under ${district}, ${state}.`,
      };
    }
  }

  // Deterministic pending request ID for clean deduplication
  const normKey = `${state.toLowerCase()}::${district.toLowerCase()}::${cityName.toLowerCase()}`;
  const keyHash = await sha256Hex(normKey);
  const reqId = `creq_${keyHash.slice(0, 28)}`;
  const existingReq = await opts.store.getDoc(`cityRequests/${reqId}`).catch(() => null);
  if (existingReq && existingReq.status === "pending") {
    return {
      ok: true,
      id: reqId,
      duplicate: true,
      message: `A request for "${cityName}" (${district}, ${state}) is already pending Webmaster review.`,
    };
  }

  const nowIso = new Date(nowMs).toISOString();
  await opts.store.setDoc(
    `cityRequests/${reqId}`,
    {
      id: reqId,
      state,
      district,
      cityName,
      normalizedKey: normKey,
      requestedBy: uid || "visitor",
      requestedByEmail: opts.email ? String(opts.email).trim().toLowerCase().slice(0, 120) : "",
      status: "pending",
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    false
  );

  return {
    ok: true,
    id: reqId,
    duplicate: false,
    message: `Thanks! "${cityName}" (${district}, ${state}) has been sent to the Webmaster for review. You can continue using it in your form right now.`,
  };
}
