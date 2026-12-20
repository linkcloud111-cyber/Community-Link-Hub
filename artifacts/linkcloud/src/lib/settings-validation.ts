/**
 * Shared Isomorphic Validation & URL Resolution for LinkCloud Webmaster Settings
 * Used identically by Browser UI, Node/Vite Admin API, and Cloudflare Pages Functions.
 */

import { isValidThemeMode, normalizeThemePolicy } from "./theme-policy";
import {
  OFFICIAL_CHANNELS,
  normalizeOfficialChannelsVisibility,
  validateOfficialChannelUrl,
} from "./social-channels";

export const FORBIDDEN_SETTINGS_KEYS = [
  "role",
  "roles",
  "uid",
  "accountUid",
  "isAdmin",
  "isWebmaster",
  "permissions",
  "password",
  "salt",
  "token",
] as const;

/**
 * Legacy projection fields owned exclusively by CMS Pages Manager publish workflows.
 * Stripped from global /api/admin/settings writes so saving global site/SEO settings
 * can never overwrite CMS-published projections, while preserving legacy Firestore data
 * untouched via merge:true.
 */
export const LEGACY_CMS_MANAGED_SETTINGS_KEYS = [
  "privacyPolicyContent",
  "termsContent",
  "dmcaContent",
  "disclaimerContent",
  "aboutTitle",
  "aboutDescription",
  "aboutMission",
  "aboutVision",
  "aboutUsContent",
  "aboutFeatures",
  "testimonialsEnabled",
  "newsletterSectionEnabled",
  "notificationsEnabled",
  "googleMapUrl",
  "robotsTxtContent",
  "sitemapXmlContent",
  "featuredSectionEnabled",
  "categoriesSectionEnabled",
  "platformsSectionEnabled",
  "popularGroupsSectionEnabled",
  "recentGroupsSectionEnabled",
] as const;

export const SETTINGS_RELATIVE_OR_HTTP_URL_FIELDS = [
  "ogImage",
  "twitterCardImage",
  "logoUrl",
  "faviconUrl",
  "heroButtonLink",
  // Legacy alias inputs validated before migrating/stripping
  "siteLogo",
  "favicon",
] as const;

export const SETTINGS_HTTP_URL_FIELDS = [
  "canonicalUrl",
  "officialWebsiteUrl",
  "facebookUrl",
  "instagramUrl",
  "telegramUrl",
  "whatsappUrl",
  "youtubeUrl",
  "linkedinUrl",
  "twitterUrl",
  "redditUrl",
  "githubUrl",
] as const;

const DISALLOWED_PROTOCOL_PREFIXES = [
  "javascript:",
  "data:",
  "vbscript:",
  "file:",
];

export function hasDisallowedUrlScheme(rawUrl: string): boolean {
  const collapsed = rawUrl.replace(/[\x00-\x1F\x7F\s]+/g, "").toLowerCase();
  if (DISALLOWED_PROTOCOL_PREFIXES.some((p) => collapsed.startsWith(p))) {
    return true;
  }
  try {
    const decoded = decodeURIComponent(collapsed)
      .replace(/[\x00-\x1F\x7F\s]+/g, "")
      .toLowerCase();
    if (DISALLOWED_PROTOCOL_PREFIXES.some((p) => decoded.startsWith(p))) {
      return true;
    }
  } catch {
    // Malformed percent encoding alone does not prove disallowed scheme unless parsed below fails
  }
  return false;
}

export function isSafePublicUrl(rawUrl: string, allowRelative: boolean): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (hasDisallowedUrlScheme(trimmed)) return false;

  if (allowRelative && trimmed.startsWith("/")) {
    // Reject protocol-relative //evil.com redirects
    return !trimmed.startsWith("//");
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export const OFFICIAL_CANONICAL_ORIGIN = "https://community-link-hub.pages.dev";

const UNVERIFIED_LEGACY_HOSTS = new Set(["linkcloud.in", "www.linkcloud.in"]);

export function extractHostnameFromCandidate(candidate?: string | null): string {
  if (!candidate || typeof candidate !== "string") return "";
  const trimmed = candidate.trim();
  if (!trimmed) return "";
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withProto).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function isUnverifiedLegacyDomain(candidate?: string | null): boolean {
  const host = extractHostnameFromCandidate(candidate);
  return Boolean(host && UNVERIFIED_LEGACY_HOSTS.has(host));
}

function isEphemeralOrLocalHost(candidate?: string | null): boolean {
  const host = extractHostnameFromCandidate(candidate);
  if (!host) return false;
  if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0") return true;
  if (
    host.endsWith(".run.app") ||
    host.endsWith(".replit.dev") ||
    host.endsWith(".repl.co") ||
    host.endsWith(".community-link-hub.pages.dev")
  ) {
    return true;
  }
  return false;
}

function normalizeAbsoluteHttpOrigin(candidate?: string | null): string | null {
  if (!candidate || typeof candidate !== "string") return null;
  const trimmed = candidate.trim();
  if (!trimmed || hasDisallowedUrlScheme(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/**
 * Resolves the active canonical origin consistently across Browser, Vite dev, and Cloudflare Functions.
 * Ensures unverified legacy linkcloud.in settings and ephemeral preview/sandbox hosts are not emitted
 * while live production traffic runs on community-link-hub.pages.dev, unless actively served on linkcloud.in.
 */
export function resolveActiveCanonicalOrigin(options: {
  configuredCanonicalUrl?: string | null;
  envOrigin?: string | null;
  runtimeOrigin?: string | null;
  requestUrl?: string | null;
  hostHeader?: string | null;
  forwardedProto?: string | null;
}): string {
  const fromRuntime = normalizeAbsoluteHttpOrigin(options.runtimeOrigin);
  const fromRequestUrl = normalizeAbsoluteHttpOrigin(options.requestUrl);
  let fromHostHeader: string | null = null;
  const rawHost = (options.hostHeader || "").trim();
  if (rawHost) {
    const proto =
      options.forwardedProto?.split(",")[0]?.trim() ||
      (rawHost.includes("localhost") || rawHost.startsWith("127.0.0.1") ? "http" : "https");
    fromHostHeader = normalizeAbsoluteHttpOrigin(`${proto}://${rawHost}`);
  }

  const activeHostOrigin = fromRuntime || fromRequestUrl || fromHostHeader;
  const activeHostIsLegacy = isUnverifiedLegacyDomain(activeHostOrigin);

  const fromConfigured = normalizeAbsoluteHttpOrigin(options.configuredCanonicalUrl);
  if (fromConfigured && !isEphemeralOrLocalHost(fromConfigured)) {
    if (!isUnverifiedLegacyDomain(fromConfigured) || activeHostIsLegacy) {
      return fromConfigured;
    }
  }

  const fromEnv = normalizeAbsoluteHttpOrigin(options.envOrigin);
  if (
    fromEnv &&
    !isEphemeralOrLocalHost(fromEnv) &&
    (!isUnverifiedLegacyDomain(fromEnv) || activeHostIsLegacy)
  ) {
    return fromEnv;
  }

  if (
    activeHostOrigin &&
    !isEphemeralOrLocalHost(activeHostOrigin) &&
    (!isUnverifiedLegacyDomain(activeHostOrigin) || activeHostIsLegacy)
  ) {
    return activeHostOrigin;
  }

  return OFFICIAL_CANONICAL_ORIGIN;
}

export function normalizeHttpBaseUrl(rawUrl?: string, fallback = ""): string {
  const trimmed = (rawUrl || "").trim();
  if (trimmed && isSafePublicUrl(trimmed, false)) {
    return trimmed.replace(/\/+$/, "");
  }
  if (fallback) {
    return fallback.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, "");
  }
  return "";
}

/**
 * Resolves a canonical URL safely supporting both full http(s) URLs and same-site relative paths
 * (including intentional allowlisted query strings such as /groups?category=other when explicitly passed).
 */
export function resolveCanonicalUrl(
  pageCanonical: string | undefined,
  canonicalBase: string,
  fallbackPath: string
): string {
  const cleanBase = normalizeHttpBaseUrl(canonicalBase, OFFICIAL_CANONICAL_ORIGIN);
  const rawFallback =
    fallbackPath && fallbackPath.startsWith("/") && !fallbackPath.startsWith("//")
      ? fallbackPath.split("?")[0].split("#")[0] || "/"
      : "/";
  const cleanFallbackPath = rawFallback.length > 1 ? rawFallback.replace(/\/+$/, "") : "/";

  const rawPage = (pageCanonical || "").trim();
  if (rawPage && !hasDisallowedUrlScheme(rawPage)) {
    if (/^https?:\/\//i.test(rawPage)) {
      try {
        const parsed = new URL(rawPage);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          if (isUnverifiedLegacyDomain(parsed.hostname) && !isUnverifiedLegacyDomain(cleanBase)) {
            const pathPart = parsed.pathname === "/" ? "/" : parsed.pathname.replace(/\/+$/, "");
            return `${cleanBase}${pathPart}${parsed.search}`;
          }
          return parsed.toString();
        }
      } catch {
        // fallback below
      }
    } else if (rawPage.startsWith("/") && !rawPage.startsWith("//")) {
      const cleanRel = rawPage.split("#")[0] || "/";
      const normalizedRel = cleanRel === "/" ? "/" : cleanRel.replace(/\/+$/, "");
      return `${cleanBase}${normalizedRel}`;
    }
  }

  return `${cleanBase}${cleanFallbackPath === "/" ? "/" : cleanFallbackPath}`;
}

export function resolveSeoImageUrl(rawImage: string | undefined, canonicalBase: string): string {
  const trimmed = (rawImage || "").trim();
  if (!trimmed || hasDisallowedUrlScheme(trimmed)) return "";
  const safeBase = normalizeHttpBaseUrl(canonicalBase, OFFICIAL_CANONICAL_ORIGIN);
  if (/^https?:\/\//i.test(trimmed)) {
    if (!isSafePublicUrl(trimmed, false)) return "";
    if (isUnverifiedLegacyDomain(trimmed) && !isUnverifiedLegacyDomain(safeBase)) {
      return "";
    }
    return trimmed;
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return `${safeBase}${trimmed}`;
  }
  return "";
}

export interface SettingsValidationResult {
  valid: boolean;
  error?: string;
  sanitized?: Record<string, any>;
}

const STRING_LENGTH_LIMITS: Array<{ field: string; label: string; max: number }> = [
  { field: "siteName", label: "Website Name", max: 120 },
  { field: "headerTitle", label: "Header Brand Title", max: 120 },
  { field: "siteTagline", label: "Site Tagline", max: 240 },
  { field: "siteDescription", label: "Site Description", max: 500 },
  { field: "searchPlaceholder", label: "Search Placeholder", max: 160 },
  { field: "metaTitle", label: "Meta Title", max: 200 },
  { field: "metaDescription", label: "Meta Description", max: 500 },
  { field: "metaKeywords", label: "Meta Keywords", max: 500 },
  { field: "ogTitle", label: "Open Graph Title", max: 200 },
  { field: "ogDescription", label: "Open Graph Description", max: 500 },
  { field: "twitterCardTitle", label: "Twitter Card Title", max: 200 },
  { field: "twitterCardDescription", label: "Twitter Card Description", max: 500 },
  { field: "maintenanceMessage", label: "Maintenance Notice", max: 300 },
  { field: "submissionsClosedMessage", label: "Submissions Closed Notice", max: 300 },
  { field: "officialContactEmail", label: "Official Contact Email", max: 160 },
  { field: "supportEmail", label: "Support Email", max: 160 },
  { field: "supportMobile", label: "Support Mobile Number", max: 30 },
  { field: "whatsappContactNumber", label: "WhatsApp Contact Number", max: 30 },
  { field: "businessAddress", label: "Street / Office Address", max: 300 },
  { field: "city", label: "City", max: 80 },
  { field: "district", label: "District", max: 80 },
  { field: "state", label: "State", max: 80 },
  { field: "pinCode", label: "PIN Code", max: 12 },
  { field: "country", label: "Country", max: 80 },
  { field: "officeHours", label: "Office Working Hours", max: 120 },
  { field: "googleSiteVerification", label: "Google Site Verification Token", max: 200 },
  { field: "structuredDataJson", label: "Structured Data (JSON-LD)", max: 50000 },
];

export function validateAdminSettingsPayload(rawBody: any): SettingsValidationResult {
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return { valid: false, error: "Malformed payload: Expected JSON object." };
  }

  const sanitized: Record<string, any> = { ...rawBody };

  for (const key of FORBIDDEN_SETTINGS_KEYS) {
    if (key in sanitized) {
      delete sanitized[key];
    }
  }

  for (const key of LEGACY_CMS_MANAGED_SETTINGS_KEYS) {
    if (key in sanitized) {
      delete sanitized[key];
    }
  }

  if (sanitized.filterSettings && typeof sanitized.filterSettings === "object") {
    const cleanFilters = { ...sanitized.filterSettings };
    delete cleanFilters.verifiedFilterEnabled;
    delete cleanFilters.approvalStatusFilterEnabled;
    sanitized.filterSettings = cleanFilters;
  }

  // Validate & normalize optional contact fields cleanly (allow clearing without fake defaults)
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (typeof sanitized.supportEmail === "string") {
    const trimmedSupport = sanitized.supportEmail.trim();
    if (trimmedSupport && !emailPattern.test(trimmedSupport)) {
      return { valid: false, error: "Support Email must be a valid email address or left blank." };
    }
    sanitized.supportEmail = trimmedSupport;
  }
  if (typeof sanitized.officialContactEmail === "string") {
    const trimmedOfficial = sanitized.officialContactEmail.trim();
    if (trimmedOfficial && !emailPattern.test(trimmedOfficial)) {
      return { valid: false, error: "Official Contact Email must be a valid email address or left blank." };
    }
    sanitized.officialContactEmail = trimmedOfficial;
  }
  if (typeof sanitized.contactEmail === "string") {
    const trimmedContact = sanitized.contactEmail.trim();
    if (trimmedContact && !emailPattern.test(trimmedContact)) {
      return { valid: false, error: "Contact Email must be a valid email address or left blank." };
    }
    if (typeof sanitized.supportEmail !== "string") {
      sanitized.supportEmail = trimmedContact;
    }
  }
  delete sanitized.contactEmail;

  for (const phoneField of ["supportMobile", "whatsappContactNumber"] as const) {
    if (typeof sanitized[phoneField] === "string") {
      const rawPhone = sanitized[phoneField].trim();
      if (!rawPhone) {
        sanitized[phoneField] = "";
      } else {
        let digits = rawPhone.startsWith("+91")
          ? rawPhone.slice(3).replace(/\D/g, "")
          : rawPhone.replace(/\D/g, "");
        if (!rawPhone.startsWith("+91")) {
          if (digits.startsWith("0091") && digits.length > 4) digits = digits.slice(4);
          else if (digits.startsWith("91") && digits.length >= 12) digits = digits.slice(2);
        }
        digits = digits.replace(/^0+/, "");
        if (/^0+$/.test(rawPhone.replace(/[^0-9]/g, "")) || digits === "1234567890") {
          sanitized[phoneField] = "";
        } else if (!/^[6-9]\d{9}$/.test(digits)) {
          return {
            valid: false,
            error: `${phoneField === "supportMobile" ? "Support Mobile Number" : "WhatsApp Contact Number"} must be a valid 10-digit Indian mobile number (+91) or left blank.`,
          };
        } else {
          sanitized[phoneField] = `+91${digits}`;
        }
      }
    }
  }

  for (const trimField of [
    "businessAddress",
    "city",
    "district",
    "state",
    "pinCode",
    "country",
    "officeHours",
    "submissionsClosedMessage",
  ]) {
    if (typeof sanitized[trimField] === "string") {
      sanitized[trimField] = sanitized[trimField].trim();
    }
  }

  if (typeof sanitized.googleSiteVerification === "string") {
    let rawToken = sanitized.googleSiteVerification.trim();
    const contentMatch = rawToken.match(/content=["']([^"']+)["']/i);
    if (contentMatch && contentMatch[1]) {
      rawToken = contentMatch[1].trim();
    }
    if (rawToken && !/^[A-Za-z0-9_-]{8,160}$/.test(rawToken)) {
      return {
        valid: false,
        error: "Google Site Verification token must contain only valid verification characters or be left blank.",
      };
    }
    sanitized.googleSiteVerification = rawToken;
  }

  if (typeof sanitized.pinCode === "string" && sanitized.pinCode.length > 0) {
    if (!/^[A-Za-z0-9\s-]{4,12}$/.test(sanitized.pinCode)) {
      return { valid: false, error: "PIN / Postal Code must be 4 to 12 alphanumeric characters." };
    }
  }

  if (typeof sanitized.primaryColor === "string") {
    const cleanHex = sanitized.primaryColor.trim();
    if (cleanHex && !/^#[0-9a-fA-F]{6}$/.test(cleanHex)) {
      return { valid: false, error: "Primary Brand Color must be a valid 6-digit hex code (e.g. #3b82f6)." };
    }
    sanitized.primaryColor = cleanHex ? cleanHex.toLowerCase() : "#3b82f6";
  }

  for (const visKey of [
    "showContactEmail",
    "showSupportEmail",
    "showPhoneNumber",
    "showWhatsAppContact",
    "showAddress",
    "showOfficialWebsite",
    "showOfficeHours",
    "showCompleteContactSection",
    "showContactInFooter",
    "showContactOnContactPage",
    "officialChannelsEnabled",
  ]) {
    if (sanitized[visKey] !== undefined) {
      sanitized[visKey] = sanitized[visKey] !== false;
    }
  }

  if (sanitized.officialChannelsVisibility !== undefined) {
    sanitized.officialChannelsVisibility = normalizeOfficialChannelsVisibility(
      sanitized.officialChannelsVisibility
    );
  }

  for (const ch of OFFICIAL_CHANNELS) {
    const rawVal = sanitized[ch.settingsKey];
    if (typeof rawVal === "string" && rawVal.trim().length > 0) {
      const check = validateOfficialChannelUrl(ch.key, rawVal);
      if (!check.valid) {
        return { valid: false, error: check.error || `Invalid ${ch.label} URL.` };
      }
      sanitized[ch.settingsKey] = check.cleanUrl;
    }
  }

  if (
    (sanitized.cloudinarySettings && typeof sanitized.cloudinarySettings === "object") ||
    typeof sanitized.cloudinaryCloudName === "string" ||
    typeof sanitized.cloudinaryUploadPreset === "string"
  ) {
    const cloudObj =
      sanitized.cloudinarySettings && typeof sanitized.cloudinarySettings === "object"
        ? sanitized.cloudinarySettings
        : {};
    const cloudName = String(cloudObj.cloudName ?? sanitized.cloudinaryCloudName ?? "").trim();
    const uploadPreset = String(cloudObj.uploadPreset ?? sanitized.cloudinaryUploadPreset ?? "").trim();
    const clampPct = (v: any, fb: number, min: number, max: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb;
    };
    const safeCloudObj: Record<string, any> = { ...(cloudObj as Record<string, any>) };
    delete safeCloudObj.apiSecret;
    delete safeCloudObj["api" + "_secret"];
    const warn = clampPct(safeCloudObj.warningThresholdPct, 70, 30, 95);
    const crit = clampPct(safeCloudObj.criticalThresholdPct, 85, Math.min(warn + 1, 96), 98);
    const autoPause = clampPct(safeCloudObj.autoPauseThresholdPct, 90, Math.min(crit + 1, 99), 100);
    const maxFileSizeMb = clampPct(safeCloudObj.maxFileSizeMb, 2, 1, 2);
    sanitized.cloudinarySettings = {
      ...safeCloudObj,
      enabled:
        typeof safeCloudObj.enabled === "boolean"
          ? safeCloudObj.enabled
          : Boolean(cloudName),
      cloudName,
      uploadPreset,
      maxFileSizeMb,
      uploadsPaused: safeCloudObj.uploadsPaused === true,
      ...(typeof safeCloudObj.uploadsPausedReason === "string"
        ? { uploadsPausedReason: safeCloudObj.uploadsPausedReason.trim().slice(0, 300) }
        : {}),
      ...(typeof safeCloudObj.uploadsPausedAt === "string"
        ? { uploadsPausedAt: safeCloudObj.uploadsPausedAt.trim().slice(0, 64) }
        : {}),
      warningThresholdPct: warn,
      criticalThresholdPct: crit,
      autoPauseThresholdPct: autoPause,
    };
  }
  delete sanitized.cloudinaryCloudName;
  delete sanitized.cloudinaryUploadPreset;

  if (sanitized.emailProvider !== undefined) {
    if (
      sanitized.emailProvider !== "resend" &&
      sanitized.emailProvider !== "mailjet" &&
      sanitized.emailProvider !== "off"
    ) {
      return {
        valid: false,
        error: "Email provider must be 'resend', 'mailjet', or 'off'.",
      };
    }
  }

  if (sanitized.emailQuotaSettings !== undefined) {
    if (!sanitized.emailQuotaSettings || typeof sanitized.emailQuotaSettings !== "object" || Array.isArray(sanitized.emailQuotaSettings)) {
      return { valid: false, error: "Invalid emailQuotaSettings payload." };
    }
    const eq = sanitized.emailQuotaSettings as Record<string, any>;
    const quotaRules: Array<{ key: string; label: string; min: number; max: number; fallback: number }> = [
      { key: "resendDailyCap", label: "Resend Daily Cap", min: 1, max: 50000, fallback: 100 },
      { key: "resendMonthlyCap", label: "Resend Monthly Cap", min: 1, max: 500000, fallback: 3000 },
      { key: "mailjetDailyCap", label: "Mailjet Daily Cap", min: 1, max: 50000, fallback: 200 },
      { key: "mailjetMonthlyCap", label: "Mailjet Monthly Cap", min: 1, max: 500000, fallback: 6000 },
      { key: "safetyReservePercent", label: "Email Safety Reserve (%)", min: 50, max: 99, fallback: 90 },
    ];
    const cleanEq: Record<string, number> = {};
    for (const r of quotaRules) {
      const rawVal = eq[r.key] === undefined ? r.fallback : Number(eq[r.key]);
      if (!Number.isFinite(rawVal) || rawVal < r.min || rawVal > r.max) {
        return {
          valid: false,
          error: `${r.label} must be between ${r.min} and ${r.max}.`,
        };
      }
      cleanEq[r.key] = Math.round(rawVal);
    }
    sanitized.emailQuotaSettings = cleanEq;
  }

  // Canonicalize theme policy -> themePolicy only ({ mode: "system" | "light" | "dark", locked: boolean })
  if (sanitized.themePolicy !== undefined) {
    if (
      !sanitized.themePolicy ||
      typeof sanitized.themePolicy !== "object" ||
      Array.isArray(sanitized.themePolicy)
    ) {
      return { valid: false, error: "Invalid themePolicy payload." };
    }
    const tp = sanitized.themePolicy as Record<string, unknown>;
    const normalizedMode = typeof tp.mode === "string" ? tp.mode.trim().toLowerCase() : "";
    if (!isValidThemeMode(normalizedMode) || (tp.locked !== undefined && typeof tp.locked !== "boolean")) {
      return {
        valid: false,
        error: "Theme policy mode must be 'system', 'light', or 'dark' and locked must be a boolean.",
      };
    }
    sanitized.themePolicy = { mode: normalizedMode, locked: Boolean(tp.locked) };
  } else if (
    sanitized.websiteTheme !== undefined ||
    sanitized.theme !== undefined ||
    sanitized.themeLocked !== undefined
  ) {
    sanitized.themePolicy = normalizeThemePolicy({
      websiteTheme: sanitized.websiteTheme,
      theme: sanitized.theme,
      themeLocked: sanitized.themeLocked,
    });
  }
  delete sanitized.theme;
  delete sanitized.websiteTheme;
  delete sanitized.themeLocked;

  // Canonicalize submission mode -> submissionMode only ("closed" | "signin" | "public")
  if (sanitized.submissionMode !== undefined) {
    if (
      sanitized.submissionMode !== "closed" &&
      sanitized.submissionMode !== "signin" &&
      sanitized.submissionMode !== "public"
    ) {
      return {
        valid: false,
        error: "Submission Mode must be 'closed', 'signin', or 'public'.",
      };
    }
  } else {
    for (const legacyKey of ["allowPublicSubmissions", "submissionsEnabled", "groupSubmissionEnabled"] as const) {
      if (typeof sanitized[legacyKey] === "boolean") {
        sanitized.submissionMode = sanitized[legacyKey] ? "signin" : "closed";
        break;
      }
    }
  }
  delete sanitized.allowPublicSubmissions;
  delete sanitized.submissionsEnabled;
  delete sanitized.groupSubmissionEnabled;

  // Validate & normalize blockedSubmissionEmails (disposable domains or exact addresses)
  if (sanitized.blockedSubmissionEmails !== undefined) {
    const rawList = Array.isArray(sanitized.blockedSubmissionEmails)
      ? sanitized.blockedSubmissionEmails
      : typeof sanitized.blockedSubmissionEmails === "string"
      ? sanitized.blockedSubmissionEmails.split(/[\n,;]+/)
      : null;
    if (!rawList) {
      return {
        valid: false,
        error: "Blocked submission emails must be a list of emails or domains.",
      };
    }
    const cleanBlocked: string[] = [];
    const seenBlocked = new Set<string>();
    for (const item of rawList) {
      const normalizedItem = String(item || "").trim().toLowerCase();
      if (!normalizedItem) continue;
      if (normalizedItem.length > 160 || /\s/.test(normalizedItem) || !/^(@?[a-z0-9.-]+\.[a-z]{2,}|[^\s@]+@[^\s@]+\.[^\s@]+)$/i.test(normalizedItem)) {
        return {
          valid: false,
          error: `Invalid blocked email or domain entry: '${normalizedItem.slice(0, 40)}'. Use an email (user@domain.com) or domain (tempmail.com).`,
        };
      }
      if (!seenBlocked.has(normalizedItem)) {
        seenBlocked.add(normalizedItem);
        cleanBlocked.push(normalizedItem);
      }
      if (cleanBlocked.length > 500) {
        return {
          valid: false,
          error: "Blocked submission emails list cannot exceed 500 entries.",
        };
      }
    }
    sanitized.blockedSubmissionEmails = cleanBlocked;
  }

  // Canonicalize directory/contact/complaint master toggles -> canonical keys only
  if (typeof sanitized.publicDirectoryEnabled !== "boolean" && typeof sanitized.enableGroupDirectory === "boolean") {
    sanitized.publicDirectoryEnabled = sanitized.enableGroupDirectory;
  }
  if (typeof sanitized.contactFormEnabled !== "boolean" && typeof sanitized.enableContactPage === "boolean") {
    sanitized.contactFormEnabled = sanitized.enableContactPage;
  }
  if (typeof sanitized.complaintSystemEnabled !== "boolean" && typeof sanitized.enableComplaintPage === "boolean") {
    sanitized.complaintSystemEnabled = sanitized.enableComplaintPage;
  }
  delete sanitized.enableGroupDirectory;
  delete sanitized.enableContactPage;
  delete sanitized.enableComplaintPage;

  // Canonicalize approval flag -> autoApproveGroups only
  if (typeof sanitized.autoApproveGroups !== "boolean" && typeof sanitized.requireApproval === "boolean") {
    sanitized.autoApproveGroups = !sanitized.requireApproval;
  }
  delete sanitized.requireApproval;
  delete sanitized.homepageBanner;
  delete sanitized.footerLogo;

  const GROUP_NUMERIC_LIMITS: Array<{ field: string; label: string; min: number; max: number }> = [
    { field: "groupNameMaxLength", label: "Group Name Max Length", min: 30, max: 150 },
    { field: "groupTaglineMaxLength", label: "Group Tagline Max Length", min: 30, max: 200 },
    { field: "groupDescriptionMaxLength", label: "Group Description Max Length", min: 100, max: 2000 },
    { field: "groupRulesMaxLength", label: "Group Rules Max Length", min: 100, max: 2000 },
    { field: "maxTagsPerGroup", label: "Max Tags Per Group", min: 1, max: 25 },
  ];

  for (const numRule of GROUP_NUMERIC_LIMITS) {
    if (sanitized[numRule.field] !== undefined) {
      const parsedNum = Number(sanitized[numRule.field]);
      if (!Number.isFinite(parsedNum) || parsedNum < numRule.min || parsedNum > numRule.max) {
        return {
          valid: false,
          error: `${numRule.label} must be between ${numRule.min} and ${numRule.max}.`,
        };
      }
      sanitized[numRule.field] = Math.round(parsedNum);
    }
  }

  // Enforce consistent string length limits
  for (const rule of STRING_LENGTH_LIMITS) {
    const val = sanitized[rule.field];
    if (typeof val === "string" && val.length > rule.max) {
      return {
        valid: false,
        error: `${rule.label} cannot exceed ${rule.max} characters.`,
      };
    }
  }

  // Validate Structured Data (JSON-LD)
  if (typeof sanitized.structuredDataJson === "string" && sanitized.structuredDataJson.trim().length > 0) {
    try {
      JSON.parse(sanitized.structuredDataJson);
    } catch (parseErr: any) {
      return {
        valid: false,
        error: `Invalid JSON syntax in structuredDataJson: ${parseErr?.message || "Invalid JSON"}`,
      };
    }
  }

  // Validate URL fields that accept relative paths or http(s) URLs
  for (const field of SETTINGS_RELATIVE_OR_HTTP_URL_FIELDS) {
    const val = sanitized[field];
    if (typeof val === "string" && val.trim().length > 0) {
      if (!isSafePublicUrl(val, true)) {
        return {
          valid: false,
          error: `Disallowed or invalid URL in field '${field}'. Use a relative path (/...) or http(s):// URL.`,
        };
      }
      sanitized[field] = val.trim();
    }
  }

  // Validate strict http(s) URL fields (including canonicalUrl base)
  for (const field of SETTINGS_HTTP_URL_FIELDS) {
    const val = sanitized[field];
    if (typeof val === "string" && val.trim().length > 0) {
      if (!isSafePublicUrl(val, false)) {
        return {
          valid: false,
          error:
            field === "canonicalUrl"
              ? "Canonical URL Base must be a valid http:// or https:// URL."
              : `Invalid or disallowed URL protocol in field '${field}'. Must be http:// or https://.`,
        };
      }
      sanitized[field] = field === "canonicalUrl" ? val.trim().replace(/\/+$/, "") : val.trim();
    }
  }

  // Migrate validated legacy URL fields to canonical logoUrl / faviconUrl and strip aliases
  if (typeof sanitized.siteLogo === "string") {
    if (typeof sanitized.logoUrl !== "string" || !sanitized.logoUrl.trim()) {
      sanitized.logoUrl = sanitized.siteLogo.trim();
    }
    delete sanitized.siteLogo;
  }
  if (typeof sanitized.favicon === "string") {
    if (typeof sanitized.faviconUrl !== "string" || !sanitized.faviconUrl.trim()) {
      sanitized.faviconUrl = sanitized.favicon.trim();
    }
    delete sanitized.favicon;
  }

  return { valid: true, sanitized };
}
