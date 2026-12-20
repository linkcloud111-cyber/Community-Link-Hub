/**
 * Single Authoritative Reset Allowlist Manifest for LinkCloud Webmaster Settings.
 *
 * All default values are imported directly from `default-site-settings.ts`
 * so defaults never drift or duplicate across client, dev server, or Cloudflare Functions.
 *
 * Tier 1: Browser-local Admin/Theme UI preferences (cleared only by explicit key allowlist)
 * Tier 2: Public Website Configuration & Feature Switches on `settings/site` (grouped reset)
 * Opt-In: `submissionMode` on `settings/site` (never included in default reset; requires explicit opt-in)
 * Tier 3: Protected System, Security, Contact, Ownership, Credentials & User Data (NEVER reset)
 */

import {
  DEFAULT_FILTER_SETTINGS,
  DEFAULT_SITE_SETTINGS,
} from "./default-site-settings";
import { isValidThemePolicy } from "./theme-policy";
import type { SiteSettings } from "./types";

export const RESET_CONFIRMATION_PHRASE = "RESTORE DEFAULT SETTINGS" as const;

export type ResetTier =
  | "tier1_ui"
  | "tier2_public_config"
  | "opt_in_submission_mode";

export type ResetGroupId =
  | "identity_branding"
  | "hero_footer"
  | "homepage_sections"
  | "directory_filters"
  | "submission_limits"
  | "seo_defaults"
  | "feature_toggles";

export interface ResetManifestEntry {
  key: string;
  label: string;
  adminTab: string;
  tier: ResetTier;
  group: ResetGroupId | "tier1_browser_ui" | "submission_mode";
  storagePath: "settings/site" | "browser:localStorage";
  defaultValue: unknown;
  validator: (value: unknown) => boolean;
}

export interface ResetGroupDefinition {
  id: ResetGroupId;
  label: string;
  description: string;
  warning?: string;
  adminTabs: string[];
  defaultSelected: boolean;
}

const isNonEmptyString = (max: number) => (v: unknown) =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max;

const isBoundedString = (max: number) => (v: unknown) =>
  typeof v === "string" && v.length <= max;

const isBoolean = (v: unknown) => typeof v === "boolean";

const isHexColor = (v: unknown) =>
  typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

const isSubmissionMode = (v: unknown) =>
  v === "closed" || v === "signin" || v === "public";

const isBoundedInt = (min: number, max: number) => (v: unknown) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

const isFilterSettingsObject = (v: unknown) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const obj = v as Record<string, unknown>;
  return Object.keys(DEFAULT_FILTER_SETTINGS).every(
    (k) => typeof obj[k] === "boolean"
  );
};

export const RESET_GROUP_DEFINITIONS: readonly ResetGroupDefinition[] = [
  {
    id: "identity_branding",
    label: "Website Identity, Theme & Brand Color",
    description:
      "Site Name, Tagline, Description, Header title, Logo URL, Favicon URL, Primary Color (#3b82f6), and Theme Policy (System, Unlocked).",
    warning: "Your uploaded logo or favicon will be replaced by the default",
    adminTabs: ["Settings & SEO -> Branding & Info"],
    defaultSelected: true,
  },
  {
    id: "hero_footer",
    label: "Hero Banner, Search Placeholder & Footer Copy",
    description:
      "Homepage hero headline, subtitle, directory search placeholder, CTA button label/link, footer blurb, and copyright notice.",
    adminTabs: ["Settings & SEO -> Branding & Info"],
    defaultSelected: true,
  },
  {
    id: "homepage_sections",
    label: "Homepage Section Visibility Switches",
    description:
      "Show/hide toggles for Hero, Featured, Latest, Popular, Categories, Platforms, Statistics, FAQ, and Footer.",
    adminTabs: ["Settings & SEO -> Homepage Layout"],
    defaultSelected: true,
  },
  {
    id: "directory_filters",
    label: "Public Directory Filter Toggles",
    description:
      "All 11 directory filter switches (Category, Platform, Content Type, Language, State, District, City, Link Status, Featured, Popular, Newest).",
    adminTabs: ["Settings & SEO -> Filter Management"],
    defaultSelected: true,
  },
  {
    id: "submission_limits",
    label: "Group Submission Character & Tag Limits",
    description:
      "Group name, tagline, description, rules, and max-tags-per-group defaults (every default is within firestore.rules & server caps).",
    adminTabs: ["Settings & SEO -> System Toggles"],
    defaultSelected: true,
  },
  {
    id: "seo_defaults",
    label: "Default Meta Title, Description & Social Share Defaults",
    description:
      "Default meta title/description/keywords and Open Graph / Twitter card fallback text & images. Canonical URL, Robots Indexing, Google Verification, and JSON-LD stay untouched.",
    warning:
      "This changes the title, description and share images that search engines and social apps show.",
    adminTabs: ["Settings & SEO -> SEO & Metadata"],
    defaultSelected: false,
  },
  {
    id: "feature_toggles",
    label: "Public & Member Feature Toggles",
    description:
      "Favorites, Abuse Reports, Complaints, Contact Form, Announcements, Global Search, Public Directory, Group Location Visibility, and Member Profile Editing.",
    warning:
      "This changes what visitors can use right now (directory browsing, search, group locations, favorites, reports, complaints, contact form, announcements, and profile editing).",
    adminTabs: ["Settings & SEO -> System Toggles"],
    defaultSelected: false,
  },
] as const;

export const SUBMISSION_MODE_OPT_IN_META = {
  key: "submissionMode" as const,
  label: "Also reset group submission mode to Sign-in required",
  warning:
    "Changing submission mode affects whether public visitors or members can open /submit. Leave unchecked to keep your current mode.",
  defaultValue: DEFAULT_SITE_SETTINGS.submissionMode,
} as const;

export const TIER1_ALLOWLISTED_STORAGE_KEYS = [
  "lc_user_theme_preference",
] as const;

export const SETTINGS_CACHE_REFRESH_KEY = "lc_cached_site_settings" as const;

export const SETTINGS_RESET_MANIFEST: readonly ResetManifestEntry[] = [
  // ─── Tier 1: Browser UI Preferences (Explicit Allowlist Only) ──────────────
  {
    key: "lc_user_theme_preference",
    label: "Local User Theme Override",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier1_ui",
    group: "tier1_browser_ui",
    storagePath: "browser:localStorage",
    defaultValue: null,
    validator: (v) => v === null || v === "light" || v === "dark",
  },

  // ─── Tier 2 Group 1: Identity & Branding ──────────────────────────────────
  {
    key: "siteName",
    label: "Website Name",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "identity_branding",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.siteName,
    validator: isNonEmptyString(120),
  },
  {
    key: "siteTagline",
    label: "Site Tagline",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "identity_branding",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.siteTagline,
    validator: isBoundedString(240),
  },
  {
    key: "siteDescription",
    label: "Site Description",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "identity_branding",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.siteDescription,
    validator: isBoundedString(500),
  },
  {
    key: "headerTitle",
    label: "Header Brand Override",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "identity_branding",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.headerTitle,
    validator: isBoundedString(120),
  },
  {
    key: "logoUrl",
    label: "Site Logo URL",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "identity_branding",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.logoUrl,
    validator: isBoundedString(1000),
  },
  {
    key: "faviconUrl",
    label: "Favicon URL",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "identity_branding",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.faviconUrl,
    validator: isBoundedString(1000),
  },
  {
    key: "primaryColor",
    label: "Primary Brand Color",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "identity_branding",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.primaryColor,
    validator: isHexColor,
  },
  {
    key: "themePolicy",
    label: "Theme Policy",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "identity_branding",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.themePolicy,
    validator: isValidThemePolicy,
  },

  // ─── Tier 2 Group 2: Hero & Footer Copy ───────────────────────────────────
  {
    key: "heroTitle",
    label: "Homepage Hero Title",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "hero_footer",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.heroTitle,
    validator: isBoundedString(300),
  },
  {
    key: "heroSubtitle",
    label: "Homepage Hero Subtitle",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "hero_footer",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.heroSubtitle,
    validator: isBoundedString(500),
  },
  {
    key: "searchPlaceholder",
    label: "Search Bar Placeholder",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "hero_footer",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.searchPlaceholder,
    validator: isBoundedString(160),
  },
  {
    key: "heroButtonText",
    label: "Hero CTA Button Text",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "hero_footer",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.heroButtonText,
    validator: isBoundedString(100),
  },
  {
    key: "heroButtonLink",
    label: "Hero CTA Button Link",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "hero_footer",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.heroButtonLink,
    validator: isBoundedString(500),
  },
  {
    key: "footerDescription",
    label: "Footer Description",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "hero_footer",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.footerDescription,
    validator: isBoundedString(600),
  },
  {
    key: "copyrightText",
    label: "Copyright Notice",
    adminTab: "Settings & SEO -> Branding & Info",
    tier: "tier2_public_config",
    group: "hero_footer",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.copyrightText,
    validator: isBoundedString(240),
  },

  // ─── Tier 2 Group 3: Homepage Section Toggles ─────────────────────────────
  {
    key: "heroSectionEnabled",
    label: "Hero Search Section",
    adminTab: "Settings & SEO -> Homepage Layout",
    tier: "tier2_public_config",
    group: "homepage_sections",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.heroSectionEnabled,
    validator: isBoolean,
  },
  {
    key: "featuredGroupsEnabled",
    label: "Featured Groups Section",
    adminTab: "Settings & SEO -> Homepage Layout",
    tier: "tier2_public_config",
    group: "homepage_sections",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.featuredGroupsEnabled,
    validator: isBoolean,
  },
  {
    key: "latestGroupsEnabled",
    label: "Latest Groups Section",
    adminTab: "Settings & SEO -> Homepage Layout",
    tier: "tier2_public_config",
    group: "homepage_sections",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.latestGroupsEnabled,
    validator: isBoolean,
  },
  {
    key: "popularGroupsEnabled",
    label: "Popular Groups Section",
    adminTab: "Settings & SEO -> Homepage Layout",
    tier: "tier2_public_config",
    group: "homepage_sections",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.popularGroupsEnabled,
    validator: isBoolean,
  },
  {
    key: "popularCategoriesEnabled",
    label: "Popular Categories Section",
    adminTab: "Settings & SEO -> Homepage Layout",
    tier: "tier2_public_config",
    group: "homepage_sections",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.popularCategoriesEnabled,
    validator: isBoolean,
  },
  {
    key: "popularPlatformsEnabled",
    label: "Popular Platforms Section",
    adminTab: "Settings & SEO -> Homepage Layout",
    tier: "tier2_public_config",
    group: "homepage_sections",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.popularPlatformsEnabled,
    validator: isBoolean,
  },
  {
    key: "statisticsSectionEnabled",
    label: "Live Statistics Counter Section",
    adminTab: "Settings & SEO -> Homepage Layout",
    tier: "tier2_public_config",
    group: "homepage_sections",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.statisticsSectionEnabled,
    validator: isBoolean,
  },
  {
    key: "faqSectionEnabled",
    label: "Homepage FAQ Accordion",
    adminTab: "Settings & SEO -> Homepage Layout",
    tier: "tier2_public_config",
    group: "homepage_sections",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.faqSectionEnabled,
    validator: isBoolean,
  },
  {
    key: "footerEnabled",
    label: "Global Site Footer",
    adminTab: "Settings & SEO -> Homepage Layout",
    tier: "tier2_public_config",
    group: "homepage_sections",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.footerEnabled,
    validator: isBoolean,
  },

  // ─── Tier 2 Group 4: Global SEO & Social Card Text Defaults ───────────────
  {
    key: "metaTitle",
    label: "Website Default Meta Title",
    adminTab: "Settings & SEO -> SEO & Metadata",
    tier: "tier2_public_config",
    group: "seo_defaults",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.metaTitle,
    validator: isBoundedString(200),
  },
  {
    key: "metaDescription",
    label: "Website Default Meta Description",
    adminTab: "Settings & SEO -> SEO & Metadata",
    tier: "tier2_public_config",
    group: "seo_defaults",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.metaDescription,
    validator: isBoundedString(500),
  },
  {
    key: "metaKeywords",
    label: "Meta Keywords",
    adminTab: "Settings & SEO -> SEO & Metadata",
    tier: "tier2_public_config",
    group: "seo_defaults",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.metaKeywords,
    validator: isBoundedString(500),
  },
  {
    key: "ogTitle",
    label: "Default Open Graph Title",
    adminTab: "Settings & SEO -> SEO & Metadata",
    tier: "tier2_public_config",
    group: "seo_defaults",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.ogTitle,
    validator: isBoundedString(200),
  },
  {
    key: "ogDescription",
    label: "Default Open Graph Description",
    adminTab: "Settings & SEO -> SEO & Metadata",
    tier: "tier2_public_config",
    group: "seo_defaults",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.ogDescription,
    validator: isBoundedString(500),
  },
  {
    key: "ogImage",
    label: "Default Open Graph Banner URL",
    adminTab: "Settings & SEO -> SEO & Metadata",
    tier: "tier2_public_config",
    group: "seo_defaults",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.ogImage,
    validator: isBoundedString(1000),
  },
  {
    key: "twitterCardTitle",
    label: "Default Twitter Card Title",
    adminTab: "Settings & SEO -> SEO & Metadata",
    tier: "tier2_public_config",
    group: "seo_defaults",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.twitterCardTitle,
    validator: isBoundedString(200),
  },
  {
    key: "twitterCardDescription",
    label: "Default Twitter Card Description",
    adminTab: "Settings & SEO -> SEO & Metadata",
    tier: "tier2_public_config",
    group: "seo_defaults",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.twitterCardDescription,
    validator: isBoundedString(500),
  },
  {
    key: "twitterCardImage",
    label: "Default Twitter Card Image URL",
    adminTab: "Settings & SEO -> SEO & Metadata",
    tier: "tier2_public_config",
    group: "seo_defaults",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.twitterCardImage,
    validator: isBoundedString(1000),
  },

  // ─── Tier 2 Group 5: Public Directory Filter Toggles ──────────────────────
  {
    key: "filterSettings",
    label: "Directory Filter Toggles (All 11 Filters)",
    adminTab: "Settings & SEO -> Filter Management",
    tier: "tier2_public_config",
    group: "directory_filters",
    storagePath: "settings/site",
    defaultValue: { ...DEFAULT_FILTER_SETTINGS },
    validator: isFilterSettingsObject,
  },

  // ─── Opt-In Group: Public & Member Feature Toggles (Unchecked by Default) ──
  {
    key: "favoritesEnabled",
    label: "Bookmark & Favorites",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "feature_toggles",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.favoritesEnabled,
    validator: isBoolean,
  },
  {
    key: "reportSystemEnabled",
    label: "Abuse Report System",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "feature_toggles",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.reportSystemEnabled,
    validator: isBoolean,
  },
  {
    key: "complaintSystemEnabled",
    label: "Grievance & Complaints",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "feature_toggles",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.complaintSystemEnabled,
    validator: isBoolean,
  },
  {
    key: "contactFormEnabled",
    label: "Contact Support Form",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "feature_toggles",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.contactFormEnabled,
    validator: isBoolean,
  },
  {
    key: "announcementsEnabled",
    label: "Website Announcements Banner",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "feature_toggles",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.announcementsEnabled,
    validator: isBoolean,
  },
  {
    key: "searchEnabled",
    label: "Global Directory Search",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "feature_toggles",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.searchEnabled,
    validator: isBoolean,
  },
  {
    key: "publicDirectoryEnabled",
    label: "Public Group Directory",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "feature_toggles",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.publicDirectoryEnabled,
    validator: isBoolean,
  },
  {
    key: "profileEditingEnabled",
    label: "Member Profile Editing",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "feature_toggles",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.profileEditingEnabled,
    validator: isBoolean,
  },
  {
    key: "showGroupLocation",
    label: "Public Group Location Display",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "feature_toggles",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.showGroupLocation,
    validator: isBoolean,
  },

  // ─── Tier 2 Group 5: Group Submission Field & Tag Limits ──────────────────
  {
    key: "groupNameMaxLength",
    label: "Group Name Max Length",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "submission_limits",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.groupNameMaxLength,
    validator: isBoundedInt(30, 150),
  },
  {
    key: "groupTaglineMaxLength",
    label: "Group Tagline Max Length",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "submission_limits",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.groupTaglineMaxLength,
    validator: isBoundedInt(30, 200),
  },
  {
    key: "groupDescriptionMaxLength",
    label: "Group Description Max Length",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "submission_limits",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.groupDescriptionMaxLength,
    validator: isBoundedInt(100, 2000),
  },
  {
    key: "groupRulesMaxLength",
    label: "Group Rules Max Length",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "submission_limits",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.groupRulesMaxLength,
    validator: isBoundedInt(100, 2000),
  },
  {
    key: "maxTagsPerGroup",
    label: "Max Tags Per Group",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "tier2_public_config",
    group: "submission_limits",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.maxTagsPerGroup,
    validator: isBoundedInt(1, 25),
  },

  // ─── Opt-In Only (Unchecked by Default) ───────────────────────────────────
  {
    key: "submissionMode",
    label: "Community Submission Mode",
    adminTab: "Settings & SEO -> System Toggles",
    tier: "opt_in_submission_mode",
    group: "submission_mode",
    storagePath: "settings/site",
    defaultValue: DEFAULT_SITE_SETTINGS.submissionMode,
    validator: isSubmissionMode,
  },
] as const;

/**
 * Tier 3 Protected Fields on `settings/site` — NEVER reset, overwritten, or deleted.
 */
export const TIER3_PROTECTED_SITE_SETTINGS_KEYS: ReadonlyArray<keyof SiteSettings> = [
  // Auth, Registration, Moderation & Production Availability (moved to Tier 3 — NEVER reset)
  "userRegistrationEnabled",
  "googleLoginEnabled",
  "emailLoginEnabled",
  "mobileOtpLoginEnabled",
  "autoApproveGroups",
  "requireGroupLogo",
  "maintenanceMode",
  "maintenanceMessage",
  // Submission Notice & Moderation Blocklist
  "blockedSubmissionEmails",
  "submissionsClosedMessage",
  // Canonical, Indexing & Domain Ownership Verification SEO
  "canonicalUrl",
  "allowIndexing",
  "googleSiteVerification",
  "structuredDataJson",
  // Contact Information & Granular Visibility Switches
  "officialContactEmail",
  "supportEmail",
  "supportMobile",
  "whatsappContactNumber",
  "businessAddress",
  "city",
  "district",
  "state",
  "pinCode",
  "country",
  "officialWebsiteUrl",
  "officeHours",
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
  // Official Social Links & Visibility Switches
  "officialChannelsEnabled",
  "officialChannelsVisibility",
  "whatsappUrl",
  "telegramUrl",
  "youtubeUrl",
  "instagramUrl",
  "facebookUrl",
  "linkedinUrl",
  "twitterUrl",
  "redditUrl",
  "githubUrl",
  // Cloudinary Integration Credentials & Config
  "cloudinarySettings",
  // Transactional Email Provider & Free-Tier Quota Settings (F2)
  "emailProvider",
  "emailQuotaSettings",
] as const;

export const TIER3_EXCLUSION_SUMMARY: ReadonlyArray<{
  category: string;
  details: string;
}> = [
  {
    category: "Auth, Registration, Moderation & Maintenance Switches",
    details:
      "Maintenance mode & notice, registration/Google/Email/Phone login toggles, auto-approve groups, require group logo, all user accounts, Webmaster UID/roles, and indexes.",
  },
  {
    category: "Groups, Ownership & Reports",
    details:
      "All submitted communities, groupOwnership, abuse reports, grievances, contact messages, favorites, and notifications.",
  },
  {
    category: "Blocked Emails, Submission Notice & Taxonomy/Locations",
    details:
      "Blocked submission emails/domains, custom submissions-closed message, categories, platforms, languages, and India locations.",
  },
  {
    category: "CMS, Legal, FAQs, Help & Broadcasts",
    details:
      "Published pages & drafts, legal notices, FAQ items, help articles, announcements, and search analytics.",
  },
  {
    category: "Domain SEO, Contact Info, Socials, Cloudinary & Logs",
    details:
      "Canonical domain, indexing/robots switch, Search Console token, JSON-LD, contact/social handles, Cloudinary credentials, mail_logs, auth_event_logs, and audit_logs.",
  },
] as const;

const VALID_GROUP_IDS = new Set<ResetGroupId>(
  RESET_GROUP_DEFINITIONS.map((g) => g.id)
);

const TIER3_PROTECTED_SET = new Set<string>(TIER3_PROTECTED_SITE_SETTINGS_KEYS);

const FORBIDDEN_REQUEST_KEYS = new Set<string>([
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
  "idToken",
  "force",
  "wipeAll",
  "deleteAll",
]);

const SITE_DOC_RESET_MAP = new Map<string, ResetManifestEntry>(
  SETTINGS_RESET_MANIFEST.filter((e) => e.storagePath === "settings/site").map((e) => [
    e.key,
    e,
  ])
);

export function isAllowlistedResetField(key: string): boolean {
  return SITE_DOC_RESET_MAP.has(key);
}

export function isProtectedTier3Field(key: string): boolean {
  return TIER3_PROTECTED_SET.has(key);
}

export function cloneManifestValue<T>(val: T): T {
  if (val && typeof val === "object") {
    return JSON.parse(JSON.stringify(val));
  }
  return val;
}

export function deepEqualManifestValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, idx) => deepEqualManifestValue(item, b[idx]));
  }
  if (typeof a === "object" && typeof b === "object") {
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const keysA = Object.keys(objA).sort();
    const keysB = Object.keys(objB).sort();
    if (keysA.length !== keysB.length) return false;
    return keysA.every(
      (k, idx) => k === keysB[idx] && deepEqualManifestValue(objA[k], objB[k])
    );
  }
  return false;
}

export interface ValidatedResetRequest {
  groups: ResetGroupId[];
  includeSubmissionMode: boolean;
  operationId: string;
  confirmationPhrase: typeof RESET_CONFIRMATION_PHRASE;
}

export interface ResetPayloadValidationResult {
  valid: boolean;
  error?: string;
  data?: ValidatedResetRequest;
}

export function validateResetRequestPayload(
  rawBody: unknown
): ResetPayloadValidationResult {
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return { valid: false, error: "Malformed payload: Expected JSON object." };
  }

  const body = rawBody as Record<string, unknown>;

  for (const key of Object.keys(body)) {
    if (FORBIDDEN_REQUEST_KEYS.has(key)) {
      return {
        valid: false,
        error: `Forbidden field '${key}' rejected in settings reset request.`,
      };
    }
    if (
      key !== "groups" &&
      key !== "includeSubmissionMode" &&
      key !== "confirmationPhrase" &&
      key !== "operationId"
    ) {
      return {
        valid: false,
        error: `Unexpected parameter '${key}' is not allowlisted for settings reset.`,
      };
    }
  }

  if (body.confirmationPhrase !== RESET_CONFIRMATION_PHRASE) {
    return {
      valid: false,
      error: `Confirmation phrase must exactly match '${RESET_CONFIRMATION_PHRASE}'.`,
    };
  }

  const rawOpId = typeof body.operationId === "string" ? body.operationId.trim() : "";
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(rawOpId)) {
    return {
      valid: false,
      error: "A valid operationId (8-80 alphanumeric/dash/underscore characters) is required.",
    };
  }

  if (
    body.includeSubmissionMode !== undefined &&
    typeof body.includeSubmissionMode !== "boolean"
  ) {
    return {
      valid: false,
      error: "includeSubmissionMode must be a boolean.",
    };
  }
  const includeSubmissionMode = body.includeSubmissionMode === true;

  if (!Array.isArray(body.groups)) {
    return {
      valid: false,
      error: "groups must be an array of resettable group IDs.",
    };
  }

  const dedupedGroups: ResetGroupId[] = [];
  const seenGroups = new Set<ResetGroupId>();
  for (const rawGroup of body.groups) {
    if (typeof rawGroup !== "string" || !VALID_GROUP_IDS.has(rawGroup as ResetGroupId)) {
      return {
        valid: false,
        error: `Unknown or protected reset group '${String(rawGroup)}'.`,
      };
    }
    const g = rawGroup as ResetGroupId;
    if (!seenGroups.has(g)) {
      seenGroups.add(g);
      dedupedGroups.push(g);
    }
  }

  if (dedupedGroups.length === 0 && !includeSubmissionMode) {
    return {
      valid: false,
      error: "Select at least one settings group or opt-in option to restore.",
    };
  }

  return {
    valid: true,
    data: {
      groups: dedupedGroups,
      includeSubmissionMode,
      operationId: rawOpId,
      confirmationPhrase: RESET_CONFIRMATION_PHRASE,
    },
  };
}

export interface ResetExecutionPlan {
  targetKeys: string[];
  skippedKeys: string[];
  patch: Record<string, unknown>;
}

export function buildResetExecutionPlan(
  validated: ValidatedResetRequest
): ResetExecutionPlan {
  const selectedGroupSet = new Set<string>(validated.groups);
  const targetKeys: string[] = [];
  const skippedKeys: string[] = [];
  const patch: Record<string, unknown> = {};

  for (const entry of SETTINGS_RESET_MANIFEST) {
    if (entry.storagePath !== "settings/site") continue;
    if (TIER3_PROTECTED_SET.has(entry.key)) {
      skippedKeys.push(entry.key);
      continue;
    }

    const isSelected =
      (entry.tier === "tier2_public_config" && selectedGroupSet.has(entry.group)) ||
      (entry.tier === "opt_in_submission_mode" && validated.includeSubmissionMode);

    if (isSelected) {
      targetKeys.push(entry.key);
      patch[entry.key] = cloneManifestValue(entry.defaultValue);
    } else {
      skippedKeys.push(entry.key);
    }
  }

  for (const protectedKey of TIER3_PROTECTED_SITE_SETTINGS_KEYS) {
    skippedKeys.push(protectedKey);
  }

  return { targetKeys, skippedKeys, patch };
}

export interface ResetVerificationResult {
  passed: boolean;
  verifiedKeys: string[];
  mismatchedKeys: Array<{ key: string; expected: unknown; actual: unknown }>;
}

export function verifyRestoredSiteDoc(
  docData: Record<string, unknown> | null | undefined,
  targetKeys: readonly string[]
): ResetVerificationResult {
  const verifiedKeys: string[] = [];
  const mismatchedKeys: Array<{ key: string; expected: unknown; actual: unknown }> = [];
  const source = docData && typeof docData === "object" ? docData : {};

  for (const key of targetKeys) {
    const entry = SITE_DOC_RESET_MAP.get(key);
    if (!entry) {
      mismatchedKeys.push({ key, expected: "ALLOWLISTED_KEY", actual: "UNLISTED_KEY" });
      continue;
    }
    const actual = source[key];
    const expected = entry.defaultValue;
    if (deepEqualManifestValue(actual, expected) && entry.validator(actual)) {
      verifiedKeys.push(key);
    } else {
      mismatchedKeys.push({ key, expected, actual });
    }
  }

  return {
    passed: mismatchedKeys.length === 0,
    verifiedKeys,
    mismatchedKeys,
  };
}
