import { DEFAULT_HERO_BADGE, DEFAULT_HERO_HEADLINE } from "./format";
import {
  DEFAULT_OFFICIAL_CHANNELS_VISIBILITY,
  normalizeOfficialChannelsVisibility,
} from "./social-channels";
import { DEFAULT_THEME_POLICY, normalizeThemePolicy } from "./theme-policy";
import type {
  EmailProviderMode,
  EmailQuotaSettings,
  FilterSettings,
  SiteSettings,
  SubmissionMode,
} from "./types";

export const DEFAULT_EMAIL_QUOTA_SETTINGS: EmailQuotaSettings = {
  resendDailyCap: 100,
  resendMonthlyCap: 3000,
  mailjetDailyCap: 200,
  mailjetMonthlyCap: 6000,
  safetyReservePercent: 90,
};

export function resolveEmailProvider(
  settings?: Partial<SiteSettings> | Record<string, any> | null
): EmailProviderMode {
  const raw = settings && typeof settings === "object" ? (settings as any).emailProvider : undefined;
  if (raw === "resend" || raw === "mailjet" || raw === "off") return raw;
  return "resend";
}

export const DEFAULT_FILTER_SETTINGS: FilterSettings = {
  categoryFilterEnabled: true,
  platformFilterEnabled: true,
  contentTypeFilterEnabled: true,
  languageFilterEnabled: true,
  stateFilterEnabled: true,
  districtFilterEnabled: true,
  cityFilterEnabled: true,
  linkStatusFilterEnabled: true,
  featuredFilterEnabled: true,
  popularFilterEnabled: true,
  newestFilterEnabled: true,
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  // Website Identity & Branding
  siteName: "LinkCloud",
  siteTagline: DEFAULT_HERO_BADGE,
  siteDescription:
    "Discover, join, and share moderated WhatsApp, Telegram, Discord, Signal, Facebook, Instagram, YouTube, X, LinkedIn, and Reddit communities across India.",
  headerTitle: "",
  logoUrl: "",
  faviconUrl: "",
  primaryColor: "#3b82f6",
  heroTitle: DEFAULT_HERO_HEADLINE,
  heroSubtitle:
    "Moderated group links across {states} states & UTs, {categories} categories and {platforms} platforms.",
  searchPlaceholder:
    "Search communities by keyword, category, state, district, or city...",
  heroButtonText: "Explore Groups",
  heroButtonLink: "/groups",
  footerDescription:
    "Discover and join public online communities across India on WhatsApp, Telegram, Discord, and more.",
  copyrightText: "© 2026 LinkCloud. Built for Indian Communities.",
  themePolicy: { ...DEFAULT_THEME_POLICY },
  maintenanceMode: false,
  maintenanceMessage:
    "LinkCloud is currently undergoing scheduled system upgrades and database optimization. We will be back online shortly!",

  // Contact Info (neutral blanks; empty optional values stay hidden on Contact/Footer)
  officialContactEmail: "",
  supportEmail: "",
  supportMobile: "",
  whatsappContactNumber: "",
  businessAddress: "",
  city: "",
  district: "",
  state: "",
  pinCode: "",
  country: "India",
  officialWebsiteUrl: "",
  officeHours: "",

  // Granular Contact Visibility Switches
  showContactEmail: true,
  showSupportEmail: true,
  showPhoneNumber: true,
  showWhatsAppContact: true,
  showAddress: true,
  showOfficialWebsite: true,
  showOfficeHours: true,
  showCompleteContactSection: true,
  showContactInFooter: true,
  showContactOnContactPage: true,

  // Official Social Links & Visibility Switches (blank by default until Owner configures https:// URLs)
  officialChannelsEnabled: true,
  officialChannelsVisibility: { ...DEFAULT_OFFICIAL_CHANNELS_VISIBILITY },
  whatsappUrl: "",
  telegramUrl: "",
  youtubeUrl: "",
  instagramUrl: "",
  facebookUrl: "",
  linkedinUrl: "",
  twitterUrl: "",
  redditUrl: "",
  githubUrl: "",

  // Homepage Sections
  heroSectionEnabled: true,
  featuredGroupsEnabled: true,
  latestGroupsEnabled: true,
  popularGroupsEnabled: true,
  popularCategoriesEnabled: true,
  popularPlatformsEnabled: true,
  statisticsSectionEnabled: true,
  faqSectionEnabled: true,
  footerEnabled: true,

  // Global SEO & Open Graph Defaults
  metaTitle: "LinkCloud — Indian Community Link Directory",
  metaDescription:
    "Discover and join moderated WhatsApp groups, Telegram channels, Discord servers, and online communities across India.",
  metaKeywords:
    "whatsapp groups india, telegram channels india, discord servers india, linkcloud, indian communities",
  canonicalUrl: "",
  ogTitle: "",
  ogDescription: "",
  ogImage: "",
  twitterCardTitle: "",
  twitterCardDescription: "",
  twitterCardImage: "",
  structuredDataJson: JSON.stringify(
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "LinkCloud",
      url: "https://community-link-hub.pages.dev",
    },
    null,
    2
  ),
  allowIndexing: true,
  googleSiteVerification: "",

  // System Master Toggles
  submissionMode: "signin",
  submissionsClosedMessage: "",
  blockedSubmissionEmails: [],
  autoApproveGroups: false,
  requireGroupLogo: false,
  groupNameMaxLength: 100,
  groupTaglineMaxLength: 120,
  groupDescriptionMaxLength: 500,
  groupRulesMaxLength: 1000,
  maxTagsPerGroup: 10,
  userRegistrationEnabled: true,
  googleLoginEnabled: true,
  emailLoginEnabled: true,
  mobileOtpLoginEnabled: true,
  favoritesEnabled: true,
  reportSystemEnabled: true,
  complaintSystemEnabled: true,
  contactFormEnabled: true,
  announcementsEnabled: true,
  searchEnabled: true,
  publicDirectoryEnabled: true,
  profileEditingEnabled: true,
  showGroupLocation: true,

  // Filter Settings (active directory filters only)
  filterSettings: { ...DEFAULT_FILTER_SETTINGS },

  // Cloudinary Integration (disabled/blank until configured by Webmaster)
  cloudinarySettings: {
    enabled: false,
    cloudName: "",
    uploadPreset: "",
    apiKey: "",
    assetFolder: "linkcloud/logos",
    maxFileSizeMb: 2,
    allowedFormats: ["jpg", "jpeg", "png", "webp"],
    uploadsPaused: false,
    warningThresholdPct: 70,
    criticalThresholdPct: 85,
    autoPauseThresholdPct: 90,
  },

  // Transactional Email Provider & Free-Tier Quota Settings (F2)
  emailProvider: "resend",
  emailQuotaSettings: { ...DEFAULT_EMAIL_QUOTA_SETTINGS },
};

const RETIRED_SETTINGS_KEYS = [
  "siteLogo",
  "favicon",
  "homepageBanner",
  "footerLogo",
  "theme",
  "websiteTheme",
  "themeLocked",
  "contactEmail",
  "allowPublicSubmissions",
  "groupSubmissionEnabled",
  "submissionsEnabled",
  "requireApproval",
  "cloudinaryCloudName",
  "cloudinaryUploadPreset",
  "enableGroupDirectory",
  "enableContactPage",
  "enableComplaintPage",
] as const;

export function resolveSubmissionMode(
  settings?: Partial<SiteSettings> | Record<string, any> | null
): SubmissionMode {
  if (!settings || typeof settings !== "object") return "signin";
  const rawMode = (settings as Record<string, any>).submissionMode;
  if (rawMode === "closed" || rawMode === "signin" || rawMode === "public") {
    return rawMode;
  }
  const legacy = settings as Record<string, any>;
  for (const legacyKey of ["allowPublicSubmissions", "submissionsEnabled", "groupSubmissionEnabled"] as const) {
    if (typeof legacy[legacyKey] === "boolean") {
      return legacy[legacyKey] ? "signin" : "closed";
    }
  }
  return "signin";
}


export function normalizeBlockedSubmissionEmails(raw: unknown): string[] {
  const entries = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
    ? raw.split(/[\n,;]+/)
    : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of entries) {
    const clean = String(entry || "").trim().toLowerCase();
    if (!clean || clean.length > 160 || /\s/.test(clean)) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
    if (out.length >= 500) break;
  }
  return out;
}

/**
 * Normalizes any raw `settings/site` Firestore document against canonical defaults
 * while migrating legacy field aliases on read for one release without emitting duplicates.
 */
export function normalizeSiteSettings(raw?: Partial<SiteSettings> | null): SiteSettings {
  const input = (raw && typeof raw === "object" ? { ...raw } : {}) as Record<string, any>;

  const hasSupportEmail = typeof input.supportEmail === "string";
  const hasLegacyContactEmail = typeof input.contactEmail === "string";
  const normalizedSupportEmail = hasSupportEmail
    ? input.supportEmail.trim()
    : hasLegacyContactEmail
    ? input.contactEmail.trim()
    : "";

  const normalizedOfficialContactEmail =
    typeof input.officialContactEmail === "string"
      ? input.officialContactEmail.trim()
      : hasLegacyContactEmail && hasSupportEmail && input.contactEmail.trim() !== input.supportEmail.trim()
      ? input.contactEmail.trim()
      : "";

  const normalizedLogo =
    (typeof input.logoUrl === "string" && input.logoUrl.trim()) ||
    (typeof input.siteLogo === "string" && input.siteLogo.trim()) ||
    "";

  const normalizedFavicon =
    (typeof input.faviconUrl === "string" && input.faviconUrl.trim()) ||
    (typeof input.favicon === "string" && input.favicon.trim()) ||
    "";

  const normalizedThemePolicy = normalizeThemePolicy(input);

  const rawCloudName =
    (typeof input.cloudinarySettings?.cloudName === "string" && input.cloudinarySettings.cloudName.trim()) ||
    (typeof input.cloudinaryCloudName === "string" && input.cloudinaryCloudName.trim()) ||
    "";

  const rawUploadPreset =
    (typeof input.cloudinarySettings?.uploadPreset === "string" && input.cloudinarySettings.uploadPreset.trim()) ||
    (typeof input.cloudinaryUploadPreset === "string" && input.cloudinaryUploadPreset.trim()) ||
    "";

  const rawFilterSettings = (input.filterSettings && typeof input.filterSettings === "object"
    ? input.filterSettings
    : {}) as Record<string, any>;

  const filterSettings: FilterSettings = {
    categoryFilterEnabled: rawFilterSettings.categoryFilterEnabled ?? DEFAULT_FILTER_SETTINGS.categoryFilterEnabled,
    platformFilterEnabled: rawFilterSettings.platformFilterEnabled ?? DEFAULT_FILTER_SETTINGS.platformFilterEnabled,
    contentTypeFilterEnabled: rawFilterSettings.contentTypeFilterEnabled ?? DEFAULT_FILTER_SETTINGS.contentTypeFilterEnabled,
    languageFilterEnabled: rawFilterSettings.languageFilterEnabled ?? DEFAULT_FILTER_SETTINGS.languageFilterEnabled,
    stateFilterEnabled: rawFilterSettings.stateFilterEnabled ?? DEFAULT_FILTER_SETTINGS.stateFilterEnabled,
    districtFilterEnabled: rawFilterSettings.districtFilterEnabled ?? DEFAULT_FILTER_SETTINGS.districtFilterEnabled,
    cityFilterEnabled: rawFilterSettings.cityFilterEnabled ?? DEFAULT_FILTER_SETTINGS.cityFilterEnabled,
    linkStatusFilterEnabled: rawFilterSettings.linkStatusFilterEnabled ?? DEFAULT_FILTER_SETTINGS.linkStatusFilterEnabled,
    featuredFilterEnabled: rawFilterSettings.featuredFilterEnabled ?? DEFAULT_FILTER_SETTINGS.featuredFilterEnabled,
    popularFilterEnabled: rawFilterSettings.popularFilterEnabled ?? DEFAULT_FILTER_SETTINGS.popularFilterEnabled,
    newestFilterEnabled: rawFilterSettings.newestFilterEnabled ?? DEFAULT_FILTER_SETTINGS.newestFilterEnabled,
  };

  const autoApprove =
    typeof input.autoApproveGroups === "boolean"
      ? input.autoApproveGroups
      : typeof input.requireApproval === "boolean"
      ? !input.requireApproval
      : false;

  const publicDirectoryEnabled =
    typeof input.publicDirectoryEnabled === "boolean"
      ? input.publicDirectoryEnabled
      : typeof input.enableGroupDirectory === "boolean"
      ? input.enableGroupDirectory
      : DEFAULT_SITE_SETTINGS.publicDirectoryEnabled;

  const contactFormEnabled =
    typeof input.contactFormEnabled === "boolean"
      ? input.contactFormEnabled
      : typeof input.enableContactPage === "boolean"
      ? input.enableContactPage
      : DEFAULT_SITE_SETTINGS.contactFormEnabled;

  const complaintSystemEnabled =
    typeof input.complaintSystemEnabled === "boolean"
      ? input.complaintSystemEnabled
      : typeof input.enableComplaintPage === "boolean"
      ? input.enableComplaintPage
      : DEFAULT_SITE_SETTINGS.complaintSystemEnabled;

  const submissionMode = resolveSubmissionMode(input);
  const blockedSubmissionEmails = normalizeBlockedSubmissionEmails(input.blockedSubmissionEmails);

  for (const retiredKey of RETIRED_SETTINGS_KEYS) {
    delete input[retiredKey];
  }

  const clampNum = (val: unknown, fallback: number, min: number, max: number) => {
    const n = typeof val === "number" ? val : Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };

  const cleanText = (val: unknown, fallback = "") =>
    typeof val === "string" ? val.trim() : fallback;

  const normalizeOptionalIndianPhone = (val: unknown) => {
    const raw = cleanText(val);
    if (!raw) return "";
    let digits = raw.startsWith("+91")
      ? raw.slice(3).replace(/\D/g, "")
      : raw.replace(/\D/g, "");
    if (!raw.startsWith("+91")) {
      if (digits.startsWith("0091") && digits.length > 4) digits = digits.slice(4);
      else if (digits.startsWith("91") && digits.length >= 12) digits = digits.slice(2);
    }
    digits = digits.replace(/^0+/, "");
    return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : raw;
  };

  const merged: SiteSettings = {
    ...DEFAULT_SITE_SETTINGS,
    ...(input as Partial<SiteSettings>),
    supportEmail: normalizedSupportEmail,
    officialContactEmail: normalizedOfficialContactEmail,
    supportMobile: normalizeOptionalIndianPhone(input.supportMobile),
    whatsappContactNumber: normalizeOptionalIndianPhone(input.whatsappContactNumber),
    businessAddress: cleanText(input.businessAddress),
    city: cleanText(input.city),
    district: cleanText(input.district),
    state: cleanText(input.state),
    pinCode: cleanText(input.pinCode),
    country: typeof input.country === "string" ? input.country.trim() : DEFAULT_SITE_SETTINGS.country,
    officialWebsiteUrl: cleanText(input.officialWebsiteUrl),
    officeHours: cleanText(input.officeHours),
    showContactEmail: input.showContactEmail !== false,
    showSupportEmail: input.showSupportEmail !== false,
    showPhoneNumber: input.showPhoneNumber !== false,
    showWhatsAppContact: input.showWhatsAppContact !== false,
    showAddress: input.showAddress !== false,
    showOfficialWebsite: input.showOfficialWebsite !== false,
    showOfficeHours: input.showOfficeHours !== false,
    showCompleteContactSection: input.showCompleteContactSection !== false,
    showContactInFooter: input.showContactInFooter !== false,
    showContactOnContactPage: input.showContactOnContactPage !== false,
    officialChannelsEnabled: input.officialChannelsEnabled !== false,
    officialChannelsVisibility: normalizeOfficialChannelsVisibility(
      input.officialChannelsVisibility
    ),
    siteName: cleanText(input.siteName, DEFAULT_SITE_SETTINGS.siteName),
    siteTagline: cleanText(input.siteTagline, DEFAULT_SITE_SETTINGS.siteTagline),
    siteDescription: cleanText(input.siteDescription, DEFAULT_SITE_SETTINGS.siteDescription),
    headerTitle: cleanText(input.headerTitle),
    searchPlaceholder: cleanText(input.searchPlaceholder, DEFAULT_SITE_SETTINGS.searchPlaceholder),
    primaryColor:
      typeof input.primaryColor === "string" && /^#[0-9a-fA-F]{6}$/.test(input.primaryColor.trim())
        ? input.primaryColor.trim().toLowerCase()
        : DEFAULT_SITE_SETTINGS.primaryColor,
    logoUrl: normalizedLogo,
    faviconUrl: normalizedFavicon,
    themePolicy: normalizedThemePolicy,
    allowIndexing: input.allowIndexing !== false,
    submissionMode,
    submissionsClosedMessage: cleanText(input.submissionsClosedMessage),
    blockedSubmissionEmails,
    autoApproveGroups: autoApprove,
    requireGroupLogo: input.requireGroupLogo === true,
    publicDirectoryEnabled,
    contactFormEnabled,
    complaintSystemEnabled,
    showGroupLocation: input.showGroupLocation !== false,
    groupNameMaxLength: clampNum(input.groupNameMaxLength, 100, 30, 150),
    groupTaglineMaxLength: clampNum(input.groupTaglineMaxLength, 120, 30, 200),
    groupDescriptionMaxLength: clampNum(input.groupDescriptionMaxLength, 500, 100, 2000),
    groupRulesMaxLength: clampNum(input.groupRulesMaxLength, 1000, 100, 2000),
    maxTagsPerGroup: clampNum(input.maxTagsPerGroup, 10, 1, 25),
    filterSettings,
    cloudinarySettings: {
      ...DEFAULT_SITE_SETTINGS.cloudinarySettings,
      ...(input.cloudinarySettings || {}),
      enabled:
        typeof input.cloudinarySettings?.enabled === "boolean"
          ? input.cloudinarySettings.enabled
          : Boolean(rawCloudName),
      cloudName: rawCloudName,
      uploadPreset: rawUploadPreset,
      uploadsPaused: input.cloudinarySettings?.uploadsPaused === true,
      warningThresholdPct: clampNum(input.cloudinarySettings?.warningThresholdPct, 70, 30, 95),
      criticalThresholdPct: clampNum(input.cloudinarySettings?.criticalThresholdPct, 85, 35, 98),
      autoPauseThresholdPct: clampNum(input.cloudinarySettings?.autoPauseThresholdPct, 90, 40, 100),
    },
    emailProvider: resolveEmailProvider(input),
    emailQuotaSettings: {
      resendDailyCap: clampNum(
        input.emailQuotaSettings?.resendDailyCap,
        DEFAULT_EMAIL_QUOTA_SETTINGS.resendDailyCap,
        1,
        50000
      ),
      resendMonthlyCap: clampNum(
        input.emailQuotaSettings?.resendMonthlyCap,
        DEFAULT_EMAIL_QUOTA_SETTINGS.resendMonthlyCap,
        1,
        500000
      ),
      mailjetDailyCap: clampNum(
        input.emailQuotaSettings?.mailjetDailyCap,
        DEFAULT_EMAIL_QUOTA_SETTINGS.mailjetDailyCap,
        1,
        50000
      ),
      mailjetMonthlyCap: clampNum(
        input.emailQuotaSettings?.mailjetMonthlyCap,
        DEFAULT_EMAIL_QUOTA_SETTINGS.mailjetMonthlyCap,
        1,
        500000
      ),
      safetyReservePercent: clampNum(
        input.emailQuotaSettings?.safetyReservePercent,
        DEFAULT_EMAIL_QUOTA_SETTINGS.safetyReservePercent,
        50,
        99
      ),
    },
  };

  return merged;
}

export interface MissingSettingsPatchResult {
  dryRun: boolean;
  missingKeys: string[];
  patch: Record<string, any>;
}

/**
 * Idempotently computes missing keys for `settings/site` without overwriting any
 * existing Webmaster values. Defaults to `dryRun: true` so nothing writes unless explicitly authorized.
 */
export function computeMissingSettingsDefaults(
  existing?: Record<string, any> | null,
  options: { dryRun?: boolean } = {}
): MissingSettingsPatchResult {
  const dryRun = options.dryRun !== false;
  const source = existing && typeof existing === "object" ? existing : {};
  const patch: Record<string, any> = {};
  const missingKeys: string[] = [];

  for (const [key, defaultValue] of Object.entries(DEFAULT_SITE_SETTINGS)) {
    if (source[key] === undefined) {
      missingKeys.push(key);
      if (
        key === "themePolicy" &&
        (source.websiteTheme !== undefined ||
          source.theme !== undefined ||
          source.themeLocked !== undefined)
      ) {
        patch[key] = normalizeThemePolicy(source);
      } else {
        patch[key] = defaultValue;
      }
    } else if (
      key === "filterSettings" &&
      source.filterSettings &&
      typeof source.filterSettings === "object"
    ) {
      const missingFilterPatch: Record<string, boolean> = {};
      for (const [fKey, fVal] of Object.entries(DEFAULT_FILTER_SETTINGS)) {
        if (source.filterSettings[fKey] === undefined) {
          missingFilterPatch[fKey] = fVal;
          missingKeys.push(`filterSettings.${fKey}`);
        }
      }
      if (Object.keys(missingFilterPatch).length > 0) {
        patch.filterSettings = { ...source.filterSettings, ...missingFilterPatch };
      }
    } else if (
      key === "cloudinarySettings" &&
      source.cloudinarySettings &&
      typeof source.cloudinarySettings === "object"
    ) {
      const missingCloudPatch: Record<string, any> = {};
      for (const [cKey, cVal] of Object.entries(DEFAULT_SITE_SETTINGS.cloudinarySettings || {})) {
        if (source.cloudinarySettings[cKey] === undefined) {
          missingCloudPatch[cKey] = cVal;
          missingKeys.push(`cloudinarySettings.${cKey}`);
        }
      }
      if (Object.keys(missingCloudPatch).length > 0) {
        patch.cloudinarySettings = { ...source.cloudinarySettings, ...missingCloudPatch };
      }
    } else if (
      key === "emailQuotaSettings" &&
      source.emailQuotaSettings &&
      typeof source.emailQuotaSettings === "object"
    ) {
      const missingQuotaPatch: Record<string, number> = {};
      for (const [qKey, qVal] of Object.entries(DEFAULT_EMAIL_QUOTA_SETTINGS)) {
        if (source.emailQuotaSettings[qKey] === undefined) {
          missingQuotaPatch[qKey] = qVal;
          missingKeys.push(`emailQuotaSettings.${qKey}`);
        }
      }
      if (Object.keys(missingQuotaPatch).length > 0) {
        patch.emailQuotaSettings = { ...source.emailQuotaSettings, ...missingQuotaPatch };
      }
    }
  }

  return { dryRun, missingKeys, patch };
}
