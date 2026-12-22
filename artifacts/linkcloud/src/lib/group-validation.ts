import { isSafePublicUrl } from "./settings-validation";

export const MIGRATE_OWNERSHIP_CONFIRMATION_PHRASE = "MIGRATE GROUP OWNERSHIP" as const;

export function sanitizeString(val: string | undefined | null): string {
  if (!val) return "";
  return val.replace(/[\x00-\x1F\x7F]/g, "").trim();
}

export function normalizeFullNameInput(name: string | undefined | null): string {
  if (!name) return "";
  return String(name)
    .replace(/[\x00-\x1F\x7F]/g, "")
    .replace(/[^\p{L}\p{M}\s.']/gu, "")
    .replace(/\s+/g, " ")
    .replace(/^\s+/, "")
    .replace(/[a-z]+/g, (segment) => segment.toUpperCase());
}

export function finalizeFullNameInput(name: string | undefined | null): string {
  return normalizeFullNameInput(name).trim();
}

export function formatFullName(name: string): string {
  return finalizeFullNameInput(name);
}

export function validateFullName(name: string): { valid: boolean; formatted: string; error?: string } {
  const raw = String(name || "")
    .replace(/[\x00-\x1F\x7F]/g, "")
    .trim()
    .replace(/\s+/g, " ");
  if (!raw) {
    return { valid: false, formatted: "", error: "Full Name is required." };
  }
  if (!/^[\p{L}\p{M}\s.']+$/u.test(raw)) {
    return {
      valid: false,
      formatted: finalizeFullNameInput(raw),
      error: "Full Name may only contain letters, spaces, dots (.), and apostrophes (').",
    };
  }
  const formatted = finalizeFullNameInput(raw);
  const letterMatches = formatted.match(/\p{L}/gu);
  if (!letterMatches || letterMatches.length < 2 || formatted.length < 2) {
    return {
      valid: false,
      formatted,
      error: "Full Name must contain at least 2 letters.",
    };
  }
  if (formatted.length > 100) {
    return {
      valid: false,
      formatted,
      error: "Full Name must not exceed 100 characters.",
    };
  }
  return { valid: true, formatted };
}

export const STRICT_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

export function validateVisitorEmail(email: unknown): {
  valid: boolean;
  cleanEmail: string;
  error?: string;
} {
  if (typeof email !== "string" || !email.trim()) {
    return { valid: false, cleanEmail: "", error: "Email address is required." };
  }
  const cleanEmail = email.replace(/[\x00-\x1F\x7F]/g, "").trim().toLowerCase();
  if (cleanEmail.length > 150 || !STRICT_EMAIL_REGEX.test(cleanEmail)) {
    return { valid: false, cleanEmail, error: "Please enter a valid email address." };
  }
  return { valid: true, cleanEmail };
}

export function isSubmissionEmailBlocked(
  email: string,
  blockedEntries: readonly string[] | undefined | null
): boolean {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail || !Array.isArray(blockedEntries) || blockedEntries.length === 0) {
    return false;
  }
  const atIdx = cleanEmail.lastIndexOf("@");
  const emailDomain = atIdx >= 0 ? cleanEmail.slice(atIdx + 1) : "";
  for (const rawEntry of blockedEntries) {
    const entry = String(rawEntry || "").trim().toLowerCase();
    if (!entry) continue;
    if (entry === cleanEmail) return true;
    if (emailDomain) {
      const domainEntry = entry.startsWith("@") ? entry.slice(1) : entry;
      if (!domainEntry.includes("@")) {
        if (emailDomain === domainEntry || emailDomain.endsWith(`.${domainEntry}`)) {
          return true;
        }
      }
    }
  }
  return false;
}

export interface PlatformLinkHints {
  placeholder: string;
  hint: string;
  exampleError: string;
}

export function normalizePlatformKey(platform: string): string {
  const p = String(platform || "").trim().toLowerCase();
  if (p.includes("whatsapp")) return "whatsapp";
  if (p.includes("telegram")) return "telegram";
  if (p.includes("discord")) return "discord";
  if (p.includes("facebook")) return "facebook";
  if (p.includes("instagram")) return "instagram";
  if (p === "x" || p.includes("x communit") || p.includes("twitter")) return "x";
  if (p.includes("linkedin")) return "linkedin";
  if (p.includes("youtube")) return "youtube";
  if (p.includes("reddit")) return "reddit";
  if (p.includes("signal")) return "signal";
  if (p.includes("snapchat")) return "snapchat";
  if (p.includes("slack")) return "slack";
  return p;
}

export function getPlatformLinkHints(
  platform: string,
  customHelp?: string,
  customError?: string
): PlatformLinkHints {
  const key = normalizePlatformKey(platform);
  const map: Record<string, PlatformLinkHints> = {
    whatsapp: {
      placeholder: "https://chat.whatsapp.com/ABC123xyz",
      hint: "WhatsApp group invite (chat.whatsapp.com/...) or channel (whatsapp.com/channel/...).",
      exampleError: "Invalid WhatsApp link format. Example: https://chat.whatsapp.com/Code or https://whatsapp.com/channel/Code",
    },
    telegram: {
      placeholder: "https://t.me/yourchannel",
      hint: "Telegram public/private link (t.me/..., telegram.me/...).",
      exampleError: "Invalid Telegram link format. Example: https://t.me/yourchannel",
    },
    discord: {
      placeholder: "https://discord.gg/yourcode",
      hint: "Discord invite URL (discord.gg/... or discord.com/invite/...).",
      exampleError: "Invalid Discord invite link format. Example: https://discord.gg/yourcode",
    },
    facebook: {
      placeholder: "https://www.facebook.com/groups/groupname",
      hint: "Facebook group URL containing /groups/.",
      exampleError: "Invalid Facebook Group link format. Example: https://facebook.com/groups/groupname",
    },
    instagram: {
      placeholder: "https://www.instagram.com/j/code/",
      hint: "Instagram broadcast channel link (instagram.com/j/... or /channel/...).",
      exampleError: "Invalid Instagram Broadcast link format. Example: https://instagram.com/j/code/",
    },
    x: {
      placeholder: "https://x.com/i/communities/123456",
      hint: "X (Twitter) Community URL containing /communities/.",
      exampleError: "Invalid X Community link format. Example: https://x.com/i/communities/123456",
    },
    linkedin: {
      placeholder: "https://www.linkedin.com/groups/123456",
      hint: "LinkedIn Group URL containing /groups/.",
      exampleError: "Invalid LinkedIn Group link format. Example: https://linkedin.com/groups/123456",
    },
    youtube: {
      placeholder: "https://www.youtube.com/@channelname",
      hint: "YouTube Channel URL (/@handle, /channel/..., /c/...).",
      exampleError: "Invalid YouTube Channel link format. Example: https://youtube.com/@channelname",
    },
    reddit: {
      placeholder: "https://www.reddit.com/r/communityname",
      hint: "Reddit community URL containing /r/.",
      exampleError: "Invalid Reddit Community link format. Example: https://reddit.com/r/communityname",
    },
    signal: {
      placeholder: "https://signal.group/#...",
      hint: "Signal group invite link (signal.group/#...).",
      exampleError: "Invalid Signal link format. Example: https://signal.group/#...",
    },
    snapchat: {
      placeholder: "https://www.snapchat.com/invite/...",
      hint: "Snapchat community/group invite URL (snapchat.com/...).",
      exampleError: "Invalid Snapchat invite link format. Example: https://www.snapchat.com/invite/code",
    },
    slack: {
      placeholder: "https://join.slack.com/t/workspace/shared_invite/...",
      hint: "Slack workspace invite URL (*.slack.com or join.slack.com/t/...).",
      exampleError: "Invalid Slack invite link format. Example: https://join.slack.com/t/workspace/shared_invite/...",
    },
  };

  const base = map[key] || {
    placeholder: "https://...",
    hint: `Provide a valid HTTPS invite link for ${platform || "this community"}.`,
    exampleError: `Invalid invite link format for ${platform || "selected platform"}.`,
  };

  return {
    placeholder: base.placeholder,
    hint: customHelp?.trim() ? customHelp : base.hint,
    exampleError: customError?.trim() ? customError : base.exampleError,
  };
}

export function validateInviteLink(
  url: string,
  platform: string,
  customPattern?: string
): { valid: boolean; error?: string } {
  const cleanUrl = sanitizeString(url);
  if (!cleanUrl) {
    return { valid: false, error: "Invite link URL is required" };
  }

  try {
    const parsed = new URL(cleanUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { valid: false, error: "Invite link must start with https:// or http://" };
    }

    if (customPattern && customPattern.trim()) {
      try {
        const regex = new RegExp(customPattern.trim(), "i");
        if (!regex.test(cleanUrl)) {
          return {
            valid: false,
            error: getPlatformLinkHints(platform).exampleError,
          };
        }
        return { valid: true };
      } catch {
        // Ignore malformed dynamic regex and fall back to built-in rules
      }
    }

    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname;
    const key = normalizePlatformKey(platform);
    const hints = getPlatformLinkHints(platform);

    switch (key) {
      case "whatsapp":
        if (
          (host.includes("whatsapp.com") && pathname.startsWith("/channel/")) ||
          (host === "chat.whatsapp.com" && pathname.length > 1) ||
          (host.includes("whatsapp.com") && pathname.startsWith("/chat/")) ||
          (host === "wa.me" && pathname.length > 1)
        ) {
          return { valid: true };
        }
        return { valid: false, error: hints.exampleError };

      case "telegram":
        if ((host === "t.me" || host === "telegram.me" || host.includes("telegram.org")) && pathname.length > 1) {
          return { valid: true };
        }
        return { valid: false, error: hints.exampleError };

      case "discord":
        if ((host === "discord.gg" && pathname.length > 1) || (host.includes("discord.com") && pathname.startsWith("/invite/"))) {
          return { valid: true };
        }
        return { valid: false, error: hints.exampleError };

      case "facebook":
        if ((host.includes("facebook.com") || host === "fb.com" || host === "m.me") && (pathname.includes("/groups/") || pathname.length > 1)) {
          return { valid: true };
        }
        return { valid: false, error: hints.exampleError };

      case "instagram":
        if ((host.includes("instagram.com") || host === "ig.me") && (pathname.includes("/j/") || pathname.includes("/channel/") || pathname.length > 1)) {
          return { valid: true };
        }
        return { valid: false, error: hints.exampleError };

      case "x":
        if ((host.includes("x.com") || host.includes("twitter.com")) && pathname.includes("/communities/")) {
          return { valid: true };
        }
        return { valid: false, error: hints.exampleError };

      case "linkedin":
        if (host.includes("linkedin.com") && pathname.includes("/groups/")) {
          return { valid: true };
        }
        return { valid: false, error: hints.exampleError };

      case "youtube":
        if (
          (host.includes("youtube.com") &&
            (pathname.startsWith("/@") || pathname.startsWith("/c/") || pathname.startsWith("/channel/") || pathname.startsWith("/user/"))) ||
          (host === "youtu.be" && pathname.length > 1)
        ) {
          return { valid: true };
        }
        return { valid: false, error: hints.exampleError };

      case "reddit":
        if (host.includes("reddit.com") && pathname.includes("/r/")) {
          return { valid: true };
        }
        return { valid: false, error: hints.exampleError };

      case "signal":
        if ((host === "signal.group" || host.includes("signal.org")) && (pathname.length > 1 || parsed.hash.length > 1)) {
          return { valid: true };
        }
        return { valid: false, error: hints.exampleError };

      case "snapchat":
        if (host.includes("snapchat.com") && pathname.length > 1) {
          return { valid: true };
        }
        return { valid: false, error: hints.exampleError };

      case "slack":
        if (host.endsWith("slack.com") && pathname.length > 1) {
          return { valid: true };
        }
        return { valid: false, error: hints.exampleError };

      default:
        return { valid: true };
    }
  } catch {
    return { valid: false, error: "Malformed URL. Make sure it starts with https://" };
  }
}

export const MAX_GROUP_TAGS = 10;
export const MAX_TAG_LENGTH = 30;
export const MAX_GROUP_DESCRIPTION_LENGTH = 500;
export const MIN_GROUP_DESCRIPTION_LENGTH = 20;
export const DEFAULT_GROUP_NAME_MAX_LENGTH = 100;
export const DEFAULT_GROUP_TAGLINE_MAX_LENGTH = 120;
export const DEFAULT_GROUP_RULES_MAX_LENGTH = 1000;

export const MAX_GROUP_NAME_UPPER = 150;
export const MAX_GROUP_TAGLINE_UPPER = 200;
export const MAX_GROUP_DESCRIPTION_UPPER = 2000;
export const MAX_GROUP_RULES_UPPER = 2000;
export const MAX_GROUP_TAGS_UPPER = 25;

export function getGroupOwnerUid(group?: { submittedBy?: string; submitterUid?: string; ownerUid?: string; userId?: string } | null): string {
  if (!group) return "";
  return String(group.submittedBy || group.submitterUid || group.ownerUid || group.userId || "").trim();
}

export const GROUP_OWNERSHIP_FIELD_KEYS = [
  "submittedBy",
  "submittedByName",
  "submittedByEmail",
  "submittedByPhone",
  "submitterUid",
  "userId",
  "ownerId",
  "ownerUid",
  "authorName",
  "authorAccountUid",
  "authorFirebaseUid",
] as const;

export const PUBLIC_GROUP_ALLOWLIST_KEYS = [
  "id",
  "name",
  "tagline",
  "description",
  "platform",
  "categoryId",
  "categoryName",
  "contentType",
  "language",
  "state",
  "district",
  "city",
  "country",
  "logoUrl",
  "logoPublicId",
  "joinUrl",
  "rules",
  "minimumAge",
  "tags",
  "publicContactPhone",
  "status",
  "hidden",
  "featured",
  "trending",
  "pinned",
  "linkStatus",
  "memberCount",
  "joinCount",
  "viewsCount",
  "reportCount",
  "submitterType",
  "submitterDeleted",
  "createdAt",
  "updatedAt",
  "approvedAt",
] as const;

export const OWNER_STATUS_GROUP_KEYS = [
  "rejectionReason",
  "changesRequested",
  "changesRequestedMessage",
  "allowResubmit",
] as const;

const PUBLIC_GROUP_KEY_SET = new Set<string>(PUBLIC_GROUP_ALLOWLIST_KEYS);
const OWNER_STATUS_KEY_SET = new Set<string>(OWNER_STATUS_GROUP_KEYS);
const OWNERSHIP_KEY_SET = new Set<string>(GROUP_OWNERSHIP_FIELD_KEYS);

/**
 * Strict allowlist projection for publicly readable group payloads.
 * Strips all ownership/PII keys (including submittedBy/submitterUid/ownerId/ownerUid/userId/
 * submittedByName/submittedByEmail/submittedByPhone/author*) and any unknown/internal fields.
 */
export function toPublicGroupDto<T extends Record<string, any>>(
  raw: T | null | undefined,
  opts?: { includeOwnerStatus?: boolean }
): Partial<T> {
  if (!raw || typeof raw !== "object") return {} as Partial<T>;
  const out: Record<string, any> = {};
  const includeOwnerStatus = Boolean(opts?.includeOwnerStatus);
  for (const key of Object.keys(raw)) {
    if (OWNERSHIP_KEY_SET.has(key)) continue;
    if (PUBLIC_GROUP_KEY_SET.has(key) || (includeOwnerStatus && OWNER_STATUS_KEY_SET.has(key))) {
      const val = raw[key];
      if (val !== undefined) {
        out[key] = val;
      }
    }
  }
  return out as Partial<T>;
}

export function listLegacyOwnershipFields(raw: Record<string, any> | null | undefined): string[] {
  if (!raw || typeof raw !== "object") return [];
  const found: string[] = [];
  for (const key of GROUP_OWNERSHIP_FIELD_KEYS) {
    if (Object.prototype.hasOwnProperty.call(raw, key) && raw[key] !== undefined) {
      found.push(key);
    }
  }
  return found;
}

export interface GroupSubmissionLimits {
  nameMaxLength: number;
  taglineMaxLength: number;
  descriptionMinLength: number;
  descriptionMaxLength: number;
  rulesMaxLength: number;
  maxTags: number;
  requireGroupLogo: boolean;
  autoApproveGroups: boolean;
}

export function getGroupLimits(settings?: Record<string, any> | null): GroupSubmissionLimits {
  const clamp = (val: unknown, fallback: number, min: number, max: number) => {
    const num = typeof val === "number" ? val : Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
  };

  const autoApproveGroups = settings?.autoApproveGroups === true;

  return {
    nameMaxLength: clamp(settings?.groupNameMaxLength, DEFAULT_GROUP_NAME_MAX_LENGTH, 30, MAX_GROUP_NAME_UPPER),
    taglineMaxLength: clamp(settings?.groupTaglineMaxLength, DEFAULT_GROUP_TAGLINE_MAX_LENGTH, 30, MAX_GROUP_TAGLINE_UPPER),
    descriptionMinLength: MIN_GROUP_DESCRIPTION_LENGTH,
    descriptionMaxLength: clamp(
      settings?.groupDescriptionMaxLength,
      MAX_GROUP_DESCRIPTION_LENGTH,
      100,
      MAX_GROUP_DESCRIPTION_UPPER
    ),
    rulesMaxLength: clamp(settings?.groupRulesMaxLength, DEFAULT_GROUP_RULES_MAX_LENGTH, 100, MAX_GROUP_RULES_UPPER),
    maxTags: clamp(settings?.maxTagsPerGroup, MAX_GROUP_TAGS, 1, MAX_GROUP_TAGS_UPPER),
    requireGroupLogo: settings?.requireGroupLogo === true,
    autoApproveGroups,
  };
}

export const REPORT_REASONS = [
  "Invalid Link",
  "Spam",
  "Scam",
  "Fake Group",
  "Adult Content",
  "Duplicate",
  "Copyright",
  "Other",
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

export const MIN_REPORT_DETAILS_LENGTH = 10;
export const MAX_REPORT_DETAILS_LENGTH = 500;
export const MIN_REPORTER_NAME_LENGTH = 2;
export const MAX_REPORTER_NAME_LENGTH = 100;

export interface TagValidationResult {
  valid: boolean;
  tags: string[];
  count: number;
  remaining: number;
  error?: string;
}

/**
 * Validates and normalizes group tags without silently discarding or truncating user input.
 * - Max tags configurable (default 10)
 * - Max 30 characters per tag
 * - Trims whitespace per tag
 * - Rejects empty tags (e.g. "jobs, , tech" or trailing empty comma)
 * - Rejects duplicate tags case-insensitively
 */
export function parseAndValidateTags(
  input: string | string[],
  options: { required?: boolean; maxTags?: number } = { required: true }
): TagValidationResult {
  const required = options.required !== false;
  const maxTags =
    typeof options.maxTags === "number" && Number.isFinite(options.maxTags)
      ? Math.min(MAX_GROUP_TAGS_UPPER, Math.max(1, Math.round(options.maxTags)))
      : MAX_GROUP_TAGS;

  if (Array.isArray(input)) {
    if (input.length === 0) {
      if (required) {
        return {
          valid: false,
          tags: [],
          count: 0,
          remaining: maxTags,
          error: `7. Tags are required. Enter 1 to ${maxTags} comma-separated tags.`,
        };
      }
      return { valid: true, tags: [], count: 0, remaining: maxTags };
    }

    const seen = new Set<string>();
    const tags: string[] = [];

    for (const rawItem of input) {
      if (typeof rawItem !== "string") {
        return {
          valid: false,
          tags,
          count: tags.length,
          remaining: Math.max(0, maxTags - tags.length),
          error: "Each tag must be valid text.",
        };
      }
      const trimmed = rawItem.trim();
      if (!trimmed) {
        return {
          valid: false,
          tags,
          count: tags.length,
          remaining: Math.max(0, maxTags - tags.length),
          error: "Empty tags are not allowed. Remove blank tags or extra commas.",
        };
      }
      if (trimmed.length > MAX_TAG_LENGTH) {
        return {
          valid: false,
          tags,
          count: tags.length,
          remaining: Math.max(0, maxTags - tags.length),
          error: `Tag "${trimmed}" exceeds ${MAX_TAG_LENGTH} characters (${trimmed.length}/${MAX_TAG_LENGTH}).`,
        };
      }
      const normalized = trimmed.toLowerCase();
      if (seen.has(normalized)) {
        return {
          valid: false,
          tags,
          count: tags.length,
          remaining: Math.max(0, maxTags - tags.length),
          error: `Duplicate tag "${trimmed}" is not allowed.`,
        };
      }
      seen.add(normalized);
      tags.push(normalized);
    }

    if (tags.length > maxTags) {
      return {
        valid: false,
        tags,
        count: tags.length,
        remaining: 0,
        error: `Maximum ${maxTags} tags allowed per group (entered ${tags.length}). Remove ${tags.length - maxTags} tag(s).`,
      };
    }

    return {
      valid: true,
      tags,
      count: tags.length,
      remaining: Math.max(0, maxTags - tags.length),
    };
  }

  const rawText = typeof input === "string" ? input : "";
  if (!rawText.trim()) {
    if (required) {
      return {
        valid: false,
        tags: [],
        count: 0,
        remaining: maxTags,
        error: `7. Tags are required. Enter 1 to ${maxTags} comma-separated tags.`,
      };
    }
    return { valid: true, tags: [], count: 0, remaining: maxTags };
  }

  const parts = rawText.split(",");
  return parseAndValidateTags(parts, { required, maxTags });
}

/**
 * Safely normalizes legacy tag arrays read from Firestore without discarding existing items.
 * Trims whitespace, ignores non-string/empty entries, and deduplicates case-insensitively.
 */
export function normalizeLegacyTagsArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      if (typeof item !== "string") continue;
      const clean = item.replace(/\s+/g, " ").trim();
      if (!clean) continue;
      const lower = clean.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push(clean);
    }
    return out;
  }
  if (typeof raw === "string" && raw.trim()) {
    return normalizeLegacyTagsArray(raw.split(","));
  }
  return [];
}

/**
 * Trims a comma-separated tag string cleanly to at most maxTags unique, clipped entries.
 */
export function trimTagsInputToMax(rawText: string, maxTags: number = MAX_GROUP_TAGS): string {
  const safeMax =
    typeof maxTags === "number" && Number.isFinite(maxTags)
      ? Math.min(MAX_GROUP_TAGS_UPPER, Math.max(1, Math.round(maxTags)))
      : MAX_GROUP_TAGS;
  const cleaned = normalizeLegacyTagsArray(rawText)
    .map((t) => t.slice(0, MAX_TAG_LENGTH).trim())
    .filter(Boolean);
  return cleaned.slice(0, safeMax).join(", ");
}

/**
 * Computes real-time tag UI counts & inline warning while typing.
 */
export function getLiveTagStats(
  rawText: string,
  maxTags: number = MAX_GROUP_TAGS
): {
  count: number;
  remaining: number;
  warning: string | null;
} {
  const effectiveMax =
    typeof maxTags === "number" && Number.isFinite(maxTags)
      ? Math.min(MAX_GROUP_TAGS_UPPER, Math.max(1, Math.round(maxTags)))
      : MAX_GROUP_TAGS;

  if (!rawText || !rawText.trim()) {
    return { count: 0, remaining: effectiveMax, warning: null };
  }

  const parts = rawText.split(",");
  const effectiveParts =
    parts.length > 1 && parts[parts.length - 1].trim() === ""
      ? parts.slice(0, -1)
      : parts;

  const nonEmptyCount = effectiveParts.filter((p) => p.trim().length > 0).length;
  const remaining = Math.max(0, effectiveMax - nonEmptyCount);

  const check = parseAndValidateTags(effectiveParts, { required: false, maxTags: effectiveMax });
  return {
    count: nonEmptyCount,
    remaining,
    warning: check.valid ? null : check.error || null,
  };
}

export interface ReportValidationInput {
  isSignedIn: boolean;
  reporterName?: string;
  reason?: string;
  details?: string;
}

export interface ReportValidationResult {
  valid: boolean;
  errors: {
    reporterName?: string;
    reason?: string;
    details?: string;
  };
  cleanData: {
    reporterName: string;
    reason: string;
    details: string;
  };
}

/**
 * Validates all displayed Group Report fields strictly.
 * Rejects empty/whitespace-only inputs, verifies reason allowlist, and checks lengths.
 * Does NOT require attachments.
 */
export function validateReportPayload(input: ReportValidationInput): ReportValidationResult {
  const errors: ReportValidationResult["errors"] = {};
  const cleanName = typeof input.reporterName === "string" ? input.reporterName.trim() : "";
  const cleanReason = typeof input.reason === "string" ? input.reason.trim() : "";
  const cleanDetails = typeof input.details === "string" ? input.details.trim() : "";

  if (!input.isSignedIn) {
    if (!cleanName) {
      errors.reporterName = "Your name is required.";
    } else if (cleanName.length < MIN_REPORTER_NAME_LENGTH) {
      errors.reporterName = `Name must be at least ${MIN_REPORTER_NAME_LENGTH} characters.`;
    } else if (cleanName.length > MAX_REPORTER_NAME_LENGTH) {
      errors.reporterName = `Name must not exceed ${MAX_REPORTER_NAME_LENGTH} characters.`;
    }
  }

  if (!cleanReason) {
    errors.reason = "Please select a report reason.";
  } else if (!(REPORT_REASONS as readonly string[]).includes(cleanReason)) {
    errors.reason = "Please select a valid report reason.";
  }

  if (!cleanDetails) {
    errors.details = "Details are required. Please explain the issue.";
  } else if (cleanDetails.length < MIN_REPORT_DETAILS_LENGTH) {
    errors.details = `Details must be at least ${MIN_REPORT_DETAILS_LENGTH} characters (${cleanDetails.length}/${MIN_REPORT_DETAILS_LENGTH}).`;
  } else if (cleanDetails.length > MAX_REPORT_DETAILS_LENGTH) {
    errors.details = `Details must not exceed ${MAX_REPORT_DETAILS_LENGTH} characters (${cleanDetails.length}/${MAX_REPORT_DETAILS_LENGTH}).`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    cleanData: {
      reporterName: cleanName,
      reason: cleanReason,
      details: cleanDetails,
    },
  };
}

export const REPORT_IP_WINDOW_MS = 10 * 60 * 1000;
export const MAX_REPORTS_PER_IP = 10;
export const DUPLICATE_REPORT_COOLDOWN_MS = 10 * 60 * 1000;
export const SUPPORT_FORM_IP_WINDOW_MS = 10 * 60 * 1000;
export const MAX_SUPPORT_FORM_PER_IP = 5;

export function validateContactPayload(input: {
  name?: unknown;
  email?: unknown;
  phone?: unknown;
  subject?: unknown;
  message?: unknown;
}): {
  valid: boolean;
  error?: string;
  cleanData?: {
    name: string;
    email: string;
    phone: string;
    subject: string;
    message: string;
  };
} {
  const nameRes = validateFullName(typeof input.name === "string" ? input.name : "");
  if (!nameRes.valid) {
    return { valid: false, error: nameRes.error || "Please enter a valid full name." };
  }
  const emailRes = validateVisitorEmail(input.email);
  if (!emailRes.valid) {
    return { valid: false, error: emailRes.error || "Please enter a valid email address." };
  }
  const rawPhone = typeof input.phone === "string" ? sanitizeString(input.phone) : "";
  let cleanPhone = "";
  if (rawPhone) {
    const mobileRes = normalizeIndianMobileNumber(rawPhone);
    if (!mobileRes.valid) {
      return { valid: false, error: "Please enter a valid 10-digit Indian mobile number." };
    }
    cleanPhone = mobileRes.canonical;
  }
  const cleanSubject = sanitizeString(typeof input.subject === "string" ? input.subject : "");
  if (!cleanSubject || cleanSubject.length < 3) {
    return { valid: false, error: "Subject must be at least 3 characters long." };
  }
  if (cleanSubject.length > 200) {
    return { valid: false, error: "Subject must not exceed 200 characters." };
  }
  const cleanMessage = sanitizeString(typeof input.message === "string" ? input.message : "");
  if (!cleanMessage || cleanMessage.length < 20) {
    return { valid: false, error: "Message must be at least 20 characters long." };
  }
  if (cleanMessage.length > 2000) {
    return { valid: false, error: "Message must not exceed 2000 characters." };
  }
  return {
    valid: true,
    cleanData: {
      name: nameRes.formatted,
      email: emailRes.cleanEmail,
      phone: cleanPhone,
      subject: cleanSubject,
      message: cleanMessage,
    },
  };
}

export const COMPLAINT_CATEGORIES = [
  "Copyright Infringement",
  "Trademark / Impersonation",
  "Scam / Fraud",
  "Harassment / Abuse",
  "Spam / Malicious Link",
  "Privacy / Personal Data Exposure",
  "Illegal / Prohibited Content",
  "Misleading Listing / Broken Invite",
  "Listing Removal Appeal",
  "Counter-Notice",
  "Account / Access Issue",
  "Other",
] as const;

export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];

export const COMPLAINT_WORKFLOW_STATUSES = [
  { key: "received", label: "Received", terminal: false },
  { key: "acknowledged", label: "Acknowledged", terminal: false },
  { key: "under_review", label: "Under Review", terminal: false },
  { key: "more_info_required", label: "More Info Required", terminal: false },
  { key: "action_taken", label: "Action Taken", terminal: false },
  { key: "rejected_with_reason", label: "Rejected with Reason", terminal: true },
  { key: "resolved", label: "Resolved", terminal: true },
  { key: "closed", label: "Closed", terminal: true },
] as const;

export const LEGACY_COMPLAINT_STATUS_LABELS: Record<string, string> = {
  pending: "Received (Legacy: Pending)",
  investigating: "Under Review (Legacy: Investigating)",
  reviewed: "Reviewed (Legacy)",
  dismissed: "Closed (Legacy: Dismissed)",
};

export const ALL_VALID_COMPLAINT_STATUSES = new Set<string>([
  ...COMPLAINT_WORKFLOW_STATUSES.map((s) => s.key),
  "pending",
  "investigating",
  "reviewed",
  "dismissed",
]);

export const TERMINAL_COMPLAINT_STATUSES = new Set<string>([
  "rejected_with_reason",
  "resolved",
  "closed",
  "dismissed",
]);

export const MAX_COMPLAINT_EVIDENCE_LINKS = 5;
export const MAX_COMPLAINT_EVIDENCE_URL_LENGTH = 500;
export const MAX_COMPLAINT_LISTING_REF_LENGTH = 300;
export const MAX_COMPLAINT_SUBJECT_LENGTH = 150;
export const MAX_COMPLAINT_MESSAGE_LENGTH = 1500;
export const MAX_COMPLAINT_NOTES_LENGTH = 2000;

export function isComplaintTerminalStatus(status?: string): boolean {
  return TERMINAL_COMPLAINT_STATUSES.has(String(status || "").trim().toLowerCase());
}

export function getComplaintStatusLabel(status?: string): string {
  const key = String(status || "").trim().toLowerCase();
  const wf = COMPLAINT_WORKFLOW_STATUSES.find((s) => s.key === key);
  if (wf) return wf.label;
  return LEGACY_COMPLAINT_STATUS_LABELS[key] || status || "Unknown";
}

export function isSafeHttpsUrl(raw: string): boolean {
  const trimmed = String(raw || "").trim();
  if (!trimmed || trimmed.length > MAX_COMPLAINT_EVIDENCE_URL_LENGTH) return false;
  if (/[\s<>"'`\\]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    if (!parsed.hostname || !parsed.hostname.includes(".")) return false;
    if (parsed.username || parsed.password) return false;
    return true;
  } catch {
    return false;
  }
}

export function parseAndValidateEvidenceLinks(input: unknown): {
  valid: boolean;
  links: string[];
  error?: string;
} {
  if (input === undefined || input === null || input === "") {
    return { valid: true, links: [] };
  }

  let rawItems: unknown[] = [];
  if (Array.isArray(input)) {
    rawItems = input;
  } else if (typeof input === "string") {
    rawItems = input
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } else {
    return { valid: false, links: [], error: "Evidence links must be a list of https:// URLs." };
  }

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of rawItems) {
    if (typeof item !== "string") {
      return { valid: false, links: [], error: "Each evidence link must be a valid https:// URL." };
    }
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed.length > MAX_COMPLAINT_EVIDENCE_URL_LENGTH) {
      return {
        valid: false,
        links: [],
        error: `Each evidence link must not exceed ${MAX_COMPLAINT_EVIDENCE_URL_LENGTH} characters.`,
      };
    }
    if (!isSafeHttpsUrl(trimmed)) {
      return {
        valid: false,
        links: [],
        error: "Evidence links must be valid https:// URLs (http://, javascript:, data:, and file paths are not allowed).",
      };
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      unique.push(trimmed);
    }
    if (unique.length > MAX_COMPLAINT_EVIDENCE_LINKS) {
      return {
        valid: false,
        links: [],
        error: `You may include up to ${MAX_COMPLAINT_EVIDENCE_LINKS} evidence links per complaint.`,
      };
    }
  }

  return { valid: true, links: unique };
}

export function validateListingRef(input: unknown): {
  valid: boolean;
  value: string;
  error?: string;
} {
  if (input === undefined || input === null) {
    return { valid: true, value: "" };
  }
  if (typeof input !== "string") {
    return { valid: false, value: "", error: "Listing reference must be text." };
  }
  const clean = sanitizeString(input);
  if (!clean) return { valid: true, value: "" };
  if (clean.length > MAX_COMPLAINT_LISTING_REF_LENGTH) {
    return {
      valid: false,
      value: "",
      error: `Listing ID or URL must not exceed ${MAX_COMPLAINT_LISTING_REF_LENGTH} characters.`,
    };
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(clean) && !isSafeHttpsUrl(clean)) {
    return {
      valid: false,
      value: "",
      error: "Listing URL must use https:// (or enter a plain listing ID).",
    };
  }
  return { valid: true, value: clean };
}

export function validateComplaintPayload(input: {
  name?: unknown;
  email?: unknown;
  phone?: unknown;
  subject?: unknown;
  message?: unknown;
  category?: unknown;
  listingRef?: unknown;
  evidenceLinks?: unknown;
  isSignedIn?: boolean;
}): {
  valid: boolean;
  error?: string;
  cleanData?: {
    name: string;
    email: string;
    phone: string;
    subject: string;
    message: string;
    category: ComplaintCategory;
    listingRef: string;
    evidenceLinks: string[];
  };
} {
  const nameRes = validateFullName(typeof input.name === "string" ? input.name : "");
  if (!nameRes.valid) {
    return { valid: false, error: nameRes.error || "Please enter a valid full name." };
  }
  const emailRes = validateVisitorEmail(input.email);
  if (!emailRes.valid) {
    return { valid: false, error: emailRes.error || "Please enter a valid email address." };
  }
  const rawPhone = typeof input.phone === "string" ? sanitizeString(input.phone) : "";
  let cleanPhone = "";
  if (!rawPhone) {
    if (!input.isSignedIn) {
      return { valid: false, error: "A valid 10-digit Indian mobile number is required." };
    }
  } else {
    const mobileRes = normalizeIndianMobileNumber(rawPhone);
    if (!mobileRes.valid) {
      return { valid: false, error: "Please enter a valid 10-digit Indian mobile number." };
    }
    cleanPhone = mobileRes.canonical;
  }

  let cleanCategory: ComplaintCategory = "Other";
  if (input.category !== undefined && input.category !== null && String(input.category).trim() !== "") {
    const rawCat = sanitizeString(typeof input.category === "string" ? input.category : "");
    const match = COMPLAINT_CATEGORIES.find((c) => c === rawCat);
    if (!match) {
      return { valid: false, error: "Please select a valid complaint category." };
    }
    cleanCategory = match;
  }

  const listingRes = validateListingRef(input.listingRef);
  if (!listingRes.valid) {
    return { valid: false, error: listingRes.error };
  }

  const evidenceRes = parseAndValidateEvidenceLinks(input.evidenceLinks);
  if (!evidenceRes.valid) {
    return { valid: false, error: evidenceRes.error };
  }

  const cleanSubject = sanitizeString(typeof input.subject === "string" ? input.subject : "");
  if (!cleanSubject || cleanSubject.length < 3) {
    return { valid: false, error: "Grievance subject must be at least 3 characters long." };
  }
  if (cleanSubject.length > MAX_COMPLAINT_SUBJECT_LENGTH) {
    return {
      valid: false,
      error: `Grievance subject must not exceed ${MAX_COMPLAINT_SUBJECT_LENGTH} characters.`,
    };
  }
  const cleanMessage = sanitizeString(typeof input.message === "string" ? input.message : "");
  if (!cleanMessage || cleanMessage.length < 20) {
    return { valid: false, error: "Grievance description must be at least 20 characters long." };
  }
  if (cleanMessage.length > MAX_COMPLAINT_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: `Grievance description must not exceed ${MAX_COMPLAINT_MESSAGE_LENGTH} characters.`,
    };
  }
  return {
    valid: true,
    cleanData: {
      name: nameRes.formatted,
      email: emailRes.cleanEmail,
      phone: cleanPhone,
      subject: cleanSubject,
      message: cleanMessage,
      category: cleanCategory,
      listingRef: listingRes.value,
      evidenceLinks: evidenceRes.links,
    },
  };
}

export interface NormalizedMobileResult {
  valid: boolean;
  raw10: string;
  canonical: string;
  variations: string[];
  error?: string;
}

/**
 * Normalizes Indian mobile numbers cleanly for lookup across canonical (+91XXXXXXXXXX),
 * legacy space-formatted (+91 XXXXXXXXXX), and legacy 10-digit (XXXXXXXXXX) index formats.
 */
export function normalizeIndianMobileNumber(input: string): NormalizedMobileResult {
  const raw = typeof input === "string" ? input.trim() : "";
  if (!raw) {
    return {
      valid: false,
      raw10: "",
      canonical: "",
      variations: [],
      error: "Mobile number is required.",
    };
  }

  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("91") && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0") && digits.length === 11) {
    digits = digits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return {
      valid: false,
      raw10: digits,
      canonical: "",
      variations: [],
      error: "Please enter a valid 10-digit Indian mobile number.",
    };
  }

  const canonical = `+91${digits}`;
  const spaced = `+91 ${digits}`;
  return {
    valid: true,
    raw10: digits,
    canonical,
    variations: [canonical, spaced, digits],
  };
}

export interface ValidatedServerGroupPayload {
  name: string;
  tagline: string;
  platform: string;
  categoryId: string;
  categoryName: string;
  contentType: string;
  description: string;
  language: string;
  state: string;
  district: string;
  city: string;
  rules: string;
  minimumAge: string;
  joinUrl: string;
  logoUrl: string;
  logoPublicId?: string;
  tags: string[];
}

export interface ServerGroupValidationResult {
  valid: boolean;
  error?: string;
  data?: ValidatedServerGroupPayload;
}

function readStrictOptionalString(
  body: Record<string, any>,
  key: string,
  label: string
): { ok: true; value: string } | { ok: false; error: string } {
  const raw = body[key];
  if (raw === undefined || raw === null) {
    return { ok: true, value: "" };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: `${label} must be valid text.` };
  }
  return { ok: true, value: raw.trim() };
}

/**
 * Shared strict server-side group submission validator used identically by
 * Node/Vite dev middleware and Cloudflare Pages Functions.
 */
export function validateServerGroupSubmissionPayload(
  rawBody: any,
  limits: GroupSubmissionLimits
): ServerGroupValidationResult {
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return { valid: false, error: "Invalid group submission payload." };
  }

  const nameRes = readStrictOptionalString(rawBody, "name", "Group Name");
  if (!nameRes.ok) return { valid: false, error: nameRes.error };

  const taglineRes = readStrictOptionalString(rawBody, "tagline", "Short Tagline");
  if (!taglineRes.ok) return { valid: false, error: taglineRes.error };

  const platformRes = readStrictOptionalString(rawBody, "platform", "Platform");
  if (!platformRes.ok) return { valid: false, error: platformRes.error };

  const categoryIdRes = readStrictOptionalString(rawBody, "categoryId", "Category");
  if (!categoryIdRes.ok) return { valid: false, error: categoryIdRes.error };

  const categoryNameRes = readStrictOptionalString(rawBody, "categoryName", "Category Name");
  if (!categoryNameRes.ok) return { valid: false, error: categoryNameRes.error };

  const contentTypeRes = readStrictOptionalString(rawBody, "contentType", "Content Type");
  if (!contentTypeRes.ok) return { valid: false, error: contentTypeRes.error };

  const descRes = readStrictOptionalString(rawBody, "description", "Description");
  if (!descRes.ok) return { valid: false, error: descRes.error };

  const langRes = readStrictOptionalString(rawBody, "language", "Language");
  if (!langRes.ok) return { valid: false, error: langRes.error };

  const stateRes = readStrictOptionalString(rawBody, "state", "State");
  if (!stateRes.ok) return { valid: false, error: stateRes.error };

  const districtRes = readStrictOptionalString(rawBody, "district", "District");
  if (!districtRes.ok) return { valid: false, error: districtRes.error };

  const cityRes = readStrictOptionalString(rawBody, "city", "City");
  if (!cityRes.ok) return { valid: false, error: cityRes.error };

  const rulesRes = readStrictOptionalString(rawBody, "rules", "Rules");
  if (!rulesRes.ok) return { valid: false, error: rulesRes.error };

  const minAgeRes = readStrictOptionalString(rawBody, "minimumAge", "Minimum Age");
  if (!minAgeRes.ok) return { valid: false, error: minAgeRes.error };

  const joinUrlRes = readStrictOptionalString(rawBody, "joinUrl", "Invite Link");
  if (!joinUrlRes.ok) return { valid: false, error: joinUrlRes.error };

  const logoUrlRes = readStrictOptionalString(rawBody, "logoUrl", "Logo URL");
  if (!logoUrlRes.ok) return { valid: false, error: logoUrlRes.error };

  const logoPublicIdRes = readStrictOptionalString(rawBody, "logoPublicId", "Logo Public ID");
  if (!logoPublicIdRes.ok) return { valid: false, error: logoPublicIdRes.error };

  const name = nameRes.value;
  const tagline = taglineRes.value;
  const platform = platformRes.value;
  const categoryId = categoryIdRes.value;
  const categoryName = categoryNameRes.value;
  const contentType = contentTypeRes.value || "General Discussion";
  const description = descRes.value;
  const language = langRes.value || "Hindi";
  const state = stateRes.value;
  const district = districtRes.value;
  const city = cityRes.value;
  const rules = rulesRes.value;
  const minimumAge = minAgeRes.value || "All Ages";
  const joinUrl = joinUrlRes.value;
  const logoUrl = logoUrlRes.value;
  const logoPublicId = logoPublicIdRes.value;

  if (name.length < 3 || name.length > limits.nameMaxLength) {
    return {
      valid: false,
      error: `Group Name must be between 3 and ${limits.nameMaxLength} characters.`,
    };
  }
  if (tagline.length > limits.taglineMaxLength) {
    return {
      valid: false,
      error: `Short Tagline must not exceed ${limits.taglineMaxLength} characters.`,
    };
  }
  if (!platform || platform.length > 60) {
    return { valid: false, error: "Platform is required." };
  }
  if (!categoryId || categoryId.length > 128) {
    return { valid: false, error: "Category is required." };
  }
  if (categoryName.length > 128) {
    return { valid: false, error: "Category Name exceeds maximum allowed length." };
  }
  if (contentType.length > 80) {
    return { valid: false, error: "Content Type exceeds maximum allowed length." };
  }
  if (description.length < MIN_GROUP_DESCRIPTION_LENGTH) {
    return {
      valid: false,
      error: `Description must be at least ${MIN_GROUP_DESCRIPTION_LENGTH} characters.`,
    };
  }
  if (description.length > limits.descriptionMaxLength) {
    return {
      valid: false,
      error: `Description must not exceed ${limits.descriptionMaxLength} characters.`,
    };
  }
  if (language.length > 60) {
    return { valid: false, error: "Language exceeds maximum allowed length." };
  }
  if (!state || !district || !city) {
    return { valid: false, error: "State, District, and City are required." };
  }
  if (state.length > 100 || district.length > 100 || city.length > 100) {
    return { valid: false, error: "State, District, and City must not exceed 100 characters each." };
  }
  if (!joinUrl || joinUrl.length > 500 || !isSafePublicUrl(joinUrl, false)) {
    return { valid: false, error: "A valid HTTP/HTTPS Invite Link is required." };
  }
  if (rules.length > limits.rulesMaxLength) {
    return {
      valid: false,
      error: `Rules must not exceed ${limits.rulesMaxLength} characters.`,
    };
  }
  if (minimumAge.length > 30) {
    return { valid: false, error: "Minimum Age exceeds maximum allowed length." };
  }
  if (logoUrl.length > 1000) {
    return { valid: false, error: "Logo URL exceeds maximum allowed length." };
  }
  if (logoUrl && !isSafePublicUrl(logoUrl, true)) {
    return { valid: false, error: "Logo URL must be a valid relative path or HTTP/HTTPS URL." };
  }
  if (limits.requireGroupLogo && !logoUrl) {
    return { valid: false, error: "Group Logo is required by Webmaster settings." };
  }
  if (logoPublicId && (logoPublicId.length > 220 || !/^linkcloud\/[a-zA-Z0-9][a-zA-Z0-9_\/-]{1,180}$/.test(logoPublicId) || logoPublicId.includes(".."))) {
    return { valid: false, error: "Invalid logo media identifier." };
  }

  const tagsResult = parseAndValidateTags(rawBody.tags, {
    required: true,
    maxTags: limits.maxTags,
  });
  if (!tagsResult.valid) {
    return { valid: false, error: tagsResult.error || "Invalid group tags." };
  }

  return {
    valid: true,
    data: {
      name,
      tagline,
      platform,
      categoryId,
      categoryName,
      contentType,
      description,
      language,
      state,
      district,
      city,
      rules,
      minimumAge,
      joinUrl,
      logoUrl,
      ...(logoPublicId ? { logoPublicId } : {}),
      tags: tagsResult.tags,
    },
  };
}

export const VISITOR_IP_WINDOW_MS = 10 * 60 * 1000;
export const MAX_VISITOR_IP_SUBMISSIONS_PER_WINDOW = 5;
export const VISITOR_EMAIL_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MAX_VISITOR_EMAIL_SUBMISSIONS_PER_DAY = 3;

export async function sha256Hex(value: string): Promise<string> {
  const clean = String(value || "").trim().toLowerCase();
  const data = new TextEncoder().encode(clean);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function filterWindowTimestamps(
  raw: unknown,
  windowMs: number,
  nowMs: number = Date.now()
): string[] {
  if (!Array.isArray(raw)) return [];
  const cutoff = nowMs - windowMs;
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const t = Date.parse(item);
    if (Number.isFinite(t) && t >= cutoff && t <= nowMs + 60_000) {
      out.push(new Date(t).toISOString());
    }
  }
  return out;
}

export function hasHoneypotTripped(body: Record<string, any>): boolean {
  if (!body || typeof body !== "object") return false;
  const honeypotFields = ["website", "_gotcha", "companyUrl", "hpField"] as const;
  return honeypotFields.some((k) => typeof body[k] === "string" && body[k].trim().length > 0);
}

export function isRecordDisabled(doc: Record<string, any> | null | undefined): boolean {
  if (!doc) return false;
  return doc.enabled === false || doc.status === "disabled";
}

export interface TurnstileVerifyResult {
  ok: boolean;
  error?: string;
  misconfigured?: boolean;
  serviceUnavailable?: boolean;
  reasonCode?: string;
  errorCodes?: string[];
  timedOut?: boolean;
  hostname?: string;
}

const OFFICIAL_TURNSTILE_SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

function normalizeHostForCompare(raw: unknown): string {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "";
  return s.replace(/^https?:\/\//, "").split("/")[0].split(":")[0].trim();
}

export async function verifyTurnstileToken(opts: {
  secretKey?: string;
  token?: string;
  remoteIp?: string;
  expectedHostname?: string;
}): Promise<TurnstileVerifyResult> {
  const secret = String(opts.secretKey || "").trim();
  if (!secret) {
    return {
      ok: false,
      misconfigured: true,
      serviceUnavailable: true,
      reasonCode: "missing_secret",
      error: "Guest submissions are temporarily unavailable because of a site configuration issue. Please sign in or create an account to submit your community.",
    };
  }
  const token = String(opts.token || "").trim();
  if (!token) {
    return {
      ok: false,
      reasonCode: "missing_token",
      error: "Please complete the verification check before submitting.",
    };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const form = new URLSearchParams();
    form.set("secret", secret);
    form.set("response", token);
    if (opts.remoteIp && opts.remoteIp !== "local") {
      form.set("remoteip", opts.remoteIp);
    }
    const resp = await fetch(OFFICIAL_TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: controller.signal,
    });
    if (!resp.ok) {
      return {
        ok: false,
        serviceUnavailable: true,
        reasonCode: "siteverify_unreachable",
        error: "Guest submissions are temporarily unavailable because verification could not be reached. Please sign in or try again shortly.",
      };
    }
    const data: any = await resp.json().catch(() => ({}));
    const rawCodes = Array.isArray(data?.["error-codes"])
      ? data["error-codes"].map((c: unknown) => String(c || "").trim()).filter(Boolean)
      : [];
    const responseHostname = normalizeHostForCompare(data?.hostname);

    if (data?.success === true) {
      const expected = normalizeHostForCompare(opts.expectedHostname);
      const isLocalExpected =
        !expected || expected === "localhost" || expected === "127.0.0.1";
      if (!isLocalExpected && responseHostname && responseHostname !== expected) {
        return {
          ok: false,
          reasonCode: "hostname_mismatch",
          hostname: responseHostname,
          error: "Verification check did not match this site domain. Please refresh and try again.",
        };
      }
      return {
        ok: true,
        reasonCode: "ok",
        ...(responseHostname ? { hostname: responseHostname } : {}),
      };
    }

    const primaryCode = rawCodes[0] || "other_error";
    const isSecretInvalid =
      rawCodes.includes("invalid-input-secret") || rawCodes.includes("missing-input-secret");
    if (isSecretInvalid) {
      return {
        ok: false,
        misconfigured: true,
        serviceUnavailable: true,
        reasonCode: rawCodes.includes("invalid-input-secret")
          ? "invalid-input-secret"
          : "missing_secret",
        errorCodes: rawCodes,
        error: "Guest submissions are temporarily unavailable because of a site configuration issue. Please sign in or create an account to submit your community.",
      };
    }
    if (rawCodes.includes("timeout-or-duplicate")) {
      return {
        ok: false,
        reasonCode: "timeout-or-duplicate",
        errorCodes: rawCodes,
        error: "The verification check expired. Please complete it again and submit.",
      };
    }
    return {
      ok: false,
      reasonCode: primaryCode,
      errorCodes: rawCodes,
      error: "Verification check did not pass. Please try again and submit.",
    };
  } catch (err: any) {
    const isTimeout = err?.name === "AbortError";
    return {
      ok: false,
      serviceUnavailable: true,
      timedOut: isTimeout,
      reasonCode: isTimeout ? "siteverify_timeout" : "siteverify_unreachable",
      error: "Guest submissions are temporarily unavailable because verification could not be reached. Please sign in or try again shortly.",
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function buildSubmissionDocuments(input: {
  groupId: string;
  validated: ValidatedServerGroupPayload;
  submitterType: "visitor" | "user";
  submittedByUid: string;
  submitterName: string;
  submitterEmail: string;
  publicContactPhone: string;
  status: "pending" | "approved";
  timestampValue: unknown;
}): {
  groupDoc: Record<string, any>;
  ownershipDoc: Record<string, any>;
} {
  const isVisitor = input.submitterType === "visitor";
  const safeStatus = isVisitor ? "pending" : input.status;
  const safeSubmittedBy = isVisitor ? "" : input.submittedByUid;
  const safePhone = isVisitor ? "" : input.publicContactPhone;

  const groupDoc: Record<string, any> = {
    name: input.validated.name,
    tagline: input.validated.tagline,
    platform: input.validated.platform,
    categoryId: input.validated.categoryId,
    categoryName: input.validated.categoryName,
    contentType: input.validated.contentType,
    logoUrl: input.validated.logoUrl,
    ...(input.validated.logoPublicId ? { logoPublicId: input.validated.logoPublicId } : {}),
    description: input.validated.description,
    language: input.validated.language,
    state: input.validated.state,
    district: input.validated.district,
    city: input.validated.city,
    rules: input.validated.rules,
    minimumAge: input.validated.minimumAge,
    tags: input.validated.tags,
    joinUrl: input.validated.joinUrl,
    publicContactPhone: safePhone,
    submitterType: input.submitterType,
    status: safeStatus,
    featured: false,
    pinned: false,
    hidden: false,
    trending: false,
    viewsCount: 0,
    joinCount: 0,
    reportCount: 0,
    memberCount: 0,
    linkStatus: "active",
    createdAt: input.timestampValue,
    updatedAt: input.timestampValue,
  };

  const ownershipDoc: Record<string, any> = {
    groupId: input.groupId,
    submittedBy: safeSubmittedBy,
    ownerUid: safeSubmittedBy,
    submitterType: input.submitterType,
    submittedByName: input.submitterName.slice(0, 100),
    submittedByEmail: input.submitterEmail.slice(0, 150),
    createdAt: input.timestampValue,
    updatedAt: input.timestampValue,
  };

  return { groupDoc, ownershipDoc };
}
