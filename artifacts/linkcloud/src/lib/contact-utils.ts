import type { SiteSettings } from "./types";
import { formatIndianMobileDisplay } from "./utils";

const PLACEHOLDER_TEXT_VALUES = new Set([
  "placeholder",
  "n/a",
  "na",
  "none",
  "tbd",
  "coming soon",
  "sample",
  "sample address",
  "test",
  "test address",
  "null",
  "undefined",
]);

const PLACEHOLDER_DOMAIN_REGEX =
  /(?:^|[@./])(?:yourdomain\.com|example\.com|example\.org)(?:$|[/?#])/i;

/**
 * Returns true when a contact or URL field is blank or holds a known placeholder value
 * (e.g. "+000000000000", "yourdomain.com", "example.com", exact "N/A" / "TBD" / "test").
 * Real addresses such as "Connaught Place, New Delhi" or "14 Test Estate" are preserved.
 */
export function isPlaceholderContactValue(value?: string | null): boolean {
  if (typeof value !== "string") return true;
  const trimmed = value.trim();
  if (!trimmed) return true;

  const lower = trimmed.toLowerCase();
  if (PLACEHOLDER_TEXT_VALUES.has(lower)) return true;

  if (PLACEHOLDER_DOMAIN_REGEX.test(lower)) {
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

export interface ContactPreviewWarning {
  field: string;
  label: string;
  reason: string;
}

export interface ContactSurfaceItem {
  label: string;
  value: string;
}

export interface ContactPreviewAnalysis {
  formattedAddress: string;
  placeholderWarnings: ContactPreviewWarning[];
  countryOnlyWarning: boolean;
  visibilityWarnings: string[];
  footerVisible: boolean;
  contactPageVisible: boolean;
  footerItems: ContactSurfaceItem[];
  contactPageItems: ContactSurfaceItem[];
}

export function analyzeContactPreview(
  settings?: Partial<SiteSettings> | null
): ContactPreviewAnalysis {
  const placeholderWarnings: ContactPreviewWarning[] = [];
  const checkField = (field: string, label: string, raw?: string | null) => {
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (!trimmed) return;
    if (isPlaceholderContactValue(trimmed)) {
      placeholderWarnings.push({
        field,
        label,
        reason: `"${trimmed}" matches a placeholder pattern and will be hidden publicly.`,
      });
    }
  };

  checkField("officialContactEmail", "Official Contact Email", settings?.officialContactEmail);
  checkField("supportEmail", "Support Email", settings?.supportEmail);
  checkField("supportMobile", "Phone / Support Mobile", settings?.supportMobile);
  checkField("whatsappContactNumber", "WhatsApp Contact Number", settings?.whatsappContactNumber);
  checkField("officeHours", "Office Working Hours", settings?.officeHours);
  checkField("businessAddress", "Street / Office Address", settings?.businessAddress);
  checkField("city", "City", settings?.city);
  checkField("district", "District", settings?.district);
  checkField("state", "State", settings?.state);
  checkField("pinCode", "PIN / Postal Code", settings?.pinCode);
  checkField("country", "Country", settings?.country);

  const rawWebsite = typeof settings?.officialWebsiteUrl === "string" ? settings.officialWebsiteUrl.trim() : "";
  if (rawWebsite) {
    if (isPlaceholderContactValue(rawWebsite)) {
      placeholderWarnings.push({
        field: "officialWebsiteUrl",
        label: "Official Website URL",
        reason: `"${rawWebsite}" matches a placeholder domain and will be hidden publicly.`,
      });
    } else if (!cleanPublicUrl(rawWebsite)) {
      placeholderWarnings.push({
        field: "officialWebsiteUrl",
        label: "Official Website URL",
        reason: "Must start with http:// or https:// to render publicly.",
      });
    }
  }

  const formattedAddress = buildFormattedAddress(settings);
  const countryOnlyWarning =
    Boolean(cleanContactValue(settings?.country)) && !formattedAddress;

  const officialContactEmail = cleanContactValue(settings?.officialContactEmail);
  const supportEmail = cleanContactValue(settings?.supportEmail);
  const supportMobile = cleanContactValue(settings?.supportMobile);
  const whatsappContactNumber = cleanContactValue(settings?.whatsappContactNumber);
  const officialWebsiteUrl = cleanPublicUrl(settings?.officialWebsiteUrl);
  const officeHours = cleanContactValue(settings?.officeHours);

  const masterOn = settings?.showCompleteContactSection !== false;
  const footerOn = masterOn && settings?.showContactInFooter !== false;
  const contactPageOn = masterOn && settings?.showContactOnContactPage !== false;

  const buildItems = (enabled: boolean): ContactSurfaceItem[] => {
    if (!enabled) return [];
    const items: ContactSurfaceItem[] = [];
    if (settings?.showContactEmail !== false && officialContactEmail) {
      items.push({ label: "Contact Email", value: officialContactEmail });
    }
    if (settings?.showSupportEmail !== false && supportEmail) {
      items.push({ label: "Support Email", value: supportEmail });
    }
    if (settings?.showPhoneNumber !== false && supportMobile) {
      items.push({ label: "Phone", value: formatIndianMobileDisplay(supportMobile) });
    }
    if (settings?.showWhatsAppContact !== false && whatsappContactNumber) {
      items.push({ label: "WhatsApp", value: formatIndianMobileDisplay(whatsappContactNumber) });
    }
    if (settings?.showAddress !== false && formattedAddress) {
      items.push({ label: "Address", value: formattedAddress });
    }
    if (settings?.showOfficeHours !== false && officeHours) {
      items.push({ label: "Hours", value: officeHours });
    }
    if (settings?.showOfficialWebsite !== false && officialWebsiteUrl) {
      items.push({ label: "Website", value: officialWebsiteUrl });
    }
    return items;
  };

  const visibilityWarnings: string[] = [];
  if (!masterOn) {
    visibilityWarnings.push("Master switch 'Complete Contact Section' is OFF — all contact cards are hidden in both Footer and /contact.");
  } else {
    if (settings?.showContactInFooter === false) {
      visibilityWarnings.push("'Show in Site Footer' is OFF — contact details are hidden from the public footer.");
    }
    if (settings?.showContactOnContactPage === false) {
      visibilityWarnings.push("'Show on Contact Page' is OFF — contact info cards are hidden on /contact.");
    }
    if (formattedAddress && settings?.showAddress === false) {
      visibilityWarnings.push("An address is entered, but 'Show Office Address' is OFF.");
    }
  }

  return {
    formattedAddress,
    placeholderWarnings,
    countryOnlyWarning,
    visibilityWarnings,
    footerVisible: footerOn,
    contactPageVisible: contactPageOn,
    footerItems: buildItems(footerOn),
    contactPageItems: buildItems(contactPageOn),
  };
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
