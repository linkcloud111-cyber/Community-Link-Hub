import type { SiteSettings } from "./types";

const PLACEHOLDER_TEXT_VALUES = new Set([
  "placeholder",
  "n/a",
  "na",
  "none",
  "tbd",
  "coming soon",
  "connaught place",
  "sample",
  "test",
  "null",
  "undefined",
]);

/**
 * Returns true when a contact or URL field is blank or holds a known placeholder value
 * (e.g. "+000000000000", "Connaught Place", "yourdomain.com", "example.com").
 */
export function isPlaceholderContactValue(value?: string | null): boolean {
  if (typeof value !== "string") return true;
  const trimmed = value.trim();
  if (!trimmed) return true;

  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_TEXT_VALUES.has(lower)) return true;

  if (
    lower.includes("yourdomain.com") ||
    lower.includes("example.com") ||
    lower.includes("example.org") ||
    lower.includes("connaught place")
  ) {
    return true;
  }

  // Phone / WhatsApp placeholder detection (all zeros, +91 00000..., 1234567890)
  const digits = trimmed.replace(/[^0-9]/g, "");
  if (digits.length >= 6 && trimmed.replace(/[0-9+\-\s().]/g, "").length === 0) {
    if (
      /^0+$/.test(digits) ||
      /^910+$/.test(digits) ||
      digits === "1234567890" ||
      digits === "911234567890" ||
      digits === "0000000000"
    ) {
      return true;
    }
  }

  return false;
}

export function cleanContactValue(value?: string | null): string {
  if (isPlaceholderContactValue(value)) return "";
  return (value || "").trim();
}

export function cleanPublicUrl(value?: string | null): string {
  const cleaned = cleanContactValue(value);
  if (!cleaned) return "";
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return cleaned;
    }
    return "";
  } catch {
    return "";
  }
}

/**
 * Formats an address ONLY if at least one specific location field (street, city,
 * district, state, or PIN) is configured and non-placeholder.
 * Prevents rendering a lone default "India" string when no address is saved.
 */
export function buildFormattedAddress(
  settings?: Partial<SiteSettings> | null
): string {
  if (!settings) return "";

  const specificParts = [
    settings.businessAddress,
    settings.city,
    settings.district,
    settings.state,
    settings.pinCode,
  ]
    .map(cleanContactValue)
    .filter(Boolean);

  if (specificParts.length === 0) {
    return "";
  }

  const country = cleanContactValue(settings.country);
  if (country) {
    specificParts.push(country);
  }

  return specificParts.join(", ");
}

/**
 * Picks a balanced grid column class (max 5 columns) for social icon buttons
 * so there is never a 1-icon orphan wrapped row.
 */
export function getBalancedSocialGridClass(count: number): string {
  if (count <= 1) return "grid-cols-1";
  if (count === 2) return "grid-cols-2";
  if (count === 3) return "grid-cols-3";
  if (count === 4) return "grid-cols-4";
  if (count === 5) return "grid-cols-5";
  if (count === 6) return "grid-cols-3";
  if (count <= 8) return "grid-cols-4";
  return "grid-cols-5";
}
