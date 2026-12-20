import { isPlaceholderContactValue } from "./contact-utils";
import type { SiteSettings } from "./types";

export type OfficialChannelKey =
  | "whatsapp"
  | "telegram"
  | "youtube"
  | "instagram"
  | "facebook"
  | "linkedin"
  | "twitter"
  | "reddit"
  | "github";

export type OfficialChannelSettingsKey =
  | "whatsappUrl"
  | "telegramUrl"
  | "youtubeUrl"
  | "instagramUrl"
  | "facebookUrl"
  | "linkedinUrl"
  | "twitterUrl"
  | "redditUrl"
  | "githubUrl";

export interface OfficialChannelDefinition {
  key: OfficialChannelKey;
  settingsKey: OfficialChannelSettingsKey;
  label: string;
  inputLabel: string;
  placeholder: string;
  hoverClass: string;
  allowedHosts: readonly string[];
}

export const OFFICIAL_CHANNELS: readonly OfficialChannelDefinition[] = [
  {
    key: "whatsapp",
    settingsKey: "whatsappUrl",
    label: "WhatsApp",
    inputLabel: "WhatsApp Channel URL",
    placeholder: "https://whatsapp.com/channel/...",
    hoverClass: "hover:text-green-600 dark:hover:text-green-400",
    allowedHosts: ["whatsapp.com", "wa.me", "chat.whatsapp.com"],
  },
  {
    key: "telegram",
    settingsKey: "telegramUrl",
    label: "Telegram",
    inputLabel: "Telegram Channel URL",
    placeholder: "https://t.me/...",
    hoverClass: "hover:text-sky-600 dark:hover:text-sky-400",
    allowedHosts: ["t.me", "telegram.me", "telegram.org"],
  },
  {
    key: "youtube",
    settingsKey: "youtubeUrl",
    label: "YouTube",
    inputLabel: "YouTube Channel URL",
    placeholder: "https://youtube.com/@...",
    hoverClass: "hover:text-red-600 dark:hover:text-red-400",
    allowedHosts: ["youtube.com", "youtu.be"],
  },
  {
    key: "instagram",
    settingsKey: "instagramUrl",
    label: "Instagram",
    inputLabel: "Instagram Page URL",
    placeholder: "https://instagram.com/...",
    hoverClass: "hover:text-pink-600 dark:hover:text-pink-400",
    allowedHosts: ["instagram.com"],
  },
  {
    key: "facebook",
    settingsKey: "facebookUrl",
    label: "Facebook",
    inputLabel: "Facebook Page URL",
    placeholder: "https://facebook.com/...",
    hoverClass: "hover:text-blue-600 dark:hover:text-blue-400",
    allowedHosts: ["facebook.com", "fb.com", "fb.me"],
  },
  {
    key: "linkedin",
    settingsKey: "linkedinUrl",
    label: "LinkedIn",
    inputLabel: "LinkedIn Page URL",
    placeholder: "https://linkedin.com/company/...",
    hoverClass: "hover:text-blue-600 dark:hover:text-blue-400",
    allowedHosts: ["linkedin.com"],
  },
  {
    key: "twitter",
    settingsKey: "twitterUrl",
    label: "X",
    inputLabel: "X (Twitter) Profile URL",
    placeholder: "https://x.com/...",
    hoverClass: "hover:text-foreground",
    allowedHosts: ["x.com", "twitter.com"],
  },
  {
    key: "reddit",
    settingsKey: "redditUrl",
    label: "Reddit",
    inputLabel: "Reddit Subreddit URL",
    placeholder: "https://reddit.com/r/...",
    hoverClass: "hover:text-orange-600 dark:hover:text-orange-400",
    allowedHosts: ["reddit.com"],
  },
  {
    key: "github",
    settingsKey: "githubUrl",
    label: "GitHub",
    inputLabel: "GitHub Profile or Org URL",
    placeholder: "https://github.com/...",
    hoverClass: "hover:text-foreground",
    allowedHosts: ["github.com"],
  },
] as const;

export const DEFAULT_OFFICIAL_CHANNELS_VISIBILITY: Record<OfficialChannelKey, boolean> = {
  whatsapp: true,
  telegram: true,
  youtube: true,
  instagram: true,
  facebook: true,
  linkedin: true,
  twitter: true,
  reddit: true,
  github: true,
};

export interface OfficialChannelUrlValidationResult {
  valid: boolean;
  cleanUrl: string;
  error?: string;
}

function hostMatchesAllowed(hostname: string, allowedHosts: readonly string[]): boolean {
  const host = hostname.trim().toLowerCase().replace(/^www\./, "");
  return allowedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

/**
 * Strictly validates an Official Channel URL:
 * - rejects empty strings, "#", and placeholder values
 * - requires https:// scheme (rejects http://, javascript:, data:, etc.)
 * - requires the hostname to match the expected platform domain
 */
export function validateOfficialChannelUrl(
  channelKey: OfficialChannelKey,
  rawUrl?: string | null
): OfficialChannelUrlValidationResult {
  const def = OFFICIAL_CHANNELS.find((c) => c.key === channelKey);
  if (!def) {
    return { valid: false, cleanUrl: "", error: "Unknown official channel." };
  }
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed || trimmed === "#" || isPlaceholderContactValue(trimmed)) {
    return {
      valid: false,
      cleanUrl: "",
      error: `${def.label} URL must be a real https:// link (not empty, "#", or a placeholder).`,
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      cleanUrl: "",
      error: `${def.label} URL must be a valid https:// address.`,
    };
  }
  if (parsed.protocol !== "https:") {
    return {
      valid: false,
      cleanUrl: "",
      error: `${def.label} URL must start with https://.`,
    };
  }
  if (!hostMatchesAllowed(parsed.hostname, def.allowedHosts)) {
    return {
      valid: false,
      cleanUrl: "",
      error: `${def.label} URL must point to ${def.allowedHosts.join(" or ")}.`,
    };
  }
  return { valid: true, cleanUrl: parsed.toString() };
}

export function normalizeOfficialChannelsVisibility(
  raw: unknown
): Record<OfficialChannelKey, boolean> {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...DEFAULT_OFFICIAL_CHANNELS_VISIBILITY };
  for (const ch of OFFICIAL_CHANNELS) {
    if (typeof input[ch.key] === "boolean") {
      out[ch.key] = input[ch.key] as boolean;
    }
  }
  return out;
}

export interface ResolvedOfficialChannel {
  key: OfficialChannelKey;
  settingsKey: OfficialChannelSettingsKey;
  label: string;
  url: string;
  hoverClass: string;
}

/**
 * Single resolver used across Footer, Contact, About, JSON-LD sameAs, and Settings live preview.
 * Returns only channels that are enabled (master ON & per-channel ON) AND have a valid https://
 * URL matching that platform.
 */
export function resolveOfficialChannels(
  settings?: Partial<SiteSettings> | Record<string, any> | null
): ResolvedOfficialChannel[] {
  if (!settings || typeof settings !== "object") return [];
  if ((settings as Partial<SiteSettings>).officialChannelsEnabled === false) {
    return [];
  }
  const visibility = normalizeOfficialChannelsVisibility(
    (settings as Partial<SiteSettings>).officialChannelsVisibility
  );
  const resolved: ResolvedOfficialChannel[] = [];
  for (const ch of OFFICIAL_CHANNELS) {
    if (visibility[ch.key] === false) continue;
    const rawUrl = (settings as Record<string, unknown>)[ch.settingsKey];
    const check = validateOfficialChannelUrl(
      ch.key,
      typeof rawUrl === "string" ? rawUrl : ""
    );
    if (!check.valid || !check.cleanUrl) continue;
    resolved.push({
      key: ch.key,
      settingsKey: ch.settingsKey,
      label: ch.label,
      url: check.cleanUrl,
      hoverClass: ch.hoverClass,
    });
  }
  return resolved;
}
