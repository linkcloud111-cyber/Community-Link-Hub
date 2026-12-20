/**
 * Single authoritative invite-link normalization and duplicate-index module.
 * Shared across client preview, Cloudflare Pages Functions, and Node server.
 *
 * Pure TypeScript only — uses Web Crypto SHA-256 (works in browsers, CF Workers, Node 22).
 */

import { sha256Hex } from "./group-validation";

export const GROUP_LINKS_COLLECTION = "groupLinks" as const;
export const BLOCKED_LINKS_COLLECTION = "blockedLinks" as const;

const TRACKING_QUERY_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "igshid",
  "ref",
  "ref_src",
  "ref_url",
  "feature",
  "source",
  "si",
  "s",
  "t",
]);

/**
 * Produces a canonical comparison form of an invite URL:
 * - forces https://
 * - lowercases hostname and strips leading www.
 * - unifies telegram.me -> t.me, twitter.com -> x.com, fb.com -> facebook.com
 * - strips known tracking query parameters and trailing slashes
 * - lowercases case-insensitive platform path handles (preserves WhatsApp/Discord case-sensitive invite codes)
 */
export function normalizeInviteLink(rawUrl: string | undefined | null): string {
  const trimmed = String(rawUrl || "")
    .replace(/[\x00-\x1F\x7F]/g, "")
    .trim();
  if (!trimmed) return "";

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, "");
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return "";
  }

  let host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "telegram.me" || host === "telegram.org") host = "t.me";
  else if (host === "twitter.com") host = "x.com";
  else if (host === "fb.com") host = "facebook.com";

  let pathname = parsed.pathname.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";

  // Case-insensitive handles on Telegram, Reddit, Facebook, LinkedIn, Instagram, X, YouTube
  const preserveCasePath =
    host === "chat.whatsapp.com" ||
    host === "discord.gg" ||
    host === "signal.group" ||
    (host === "whatsapp.com" && pathname.startsWith("/channel/")) ||
    (host === "discord.com" && pathname.startsWith("/invite/"));

  if (!preserveCasePath) {
    pathname = pathname.toLowerCase();
  }

  const keptParams: Array<[string, string]> = [];
  parsed.searchParams.forEach((value, key) => {
    const lk = key.toLowerCase();
    if (lk.startsWith("utm_") || TRACKING_QUERY_PARAMS.has(lk)) return;
    keptParams.push([lk, value]);
  });
  keptParams.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const query = keptParams.length
    ? `?${keptParams.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&")}`
    : "";

  const hash = host === "signal.group" ? parsed.hash : "";
  const cleanPath = pathname === "/" ? "" : pathname;
  return `https://${host}${cleanPath}${query}${hash}`;
}

export async function computeInviteLinkHash(rawOrNormalizedUrl: string): Promise<string> {
  const normalized = normalizeInviteLink(rawOrNormalizedUrl);
  if (!normalized) return "";
  // Note: sha256Hex lowercases input, so prefix preserves case-sensitive invite codes uniquely
  // without breaking deterministic SHA-256 hex format.
  const data = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Lowercase fallback hash compatible with legacy sha256Hex lookups if needed.
 */
export async function computeLegacyLinkHash(rawUrl: string): Promise<string> {
  return sha256Hex(normalizeInviteLink(rawUrl));
}
