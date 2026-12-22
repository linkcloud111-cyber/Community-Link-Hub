/**
 * Single public-safe bootstrap snapshot contract shared by Cloudflare edge middleware,
 * `/api/public/site-settings`, and browser startup contexts (H1, H3, H4).
 *
 * Security: uses a strict field allowlist. Contact addresses/phones, blocked submission
 * emails, quota/provider config, secrets, tokens, admin flags, and submitter/owner PII
 * are NEVER included in the serialized HTML snapshot or public settings endpoint.
 */

import { normalizeSiteSettings } from "./default-site-settings";
import { DEFAULT_THEME_POLICY, normalizeThemePolicy, type ThemePolicy } from "./theme-policy";
import type { SiteSettings } from "./types";

export const PUBLIC_BOOTSTRAP_ELEMENT_ID = "lc-initial-state" as const;
export const PUBLIC_BOOTSTRAP_SLOT_MARKER = "<!--LC_BOOTSTRAP_SLOT-->" as const;

export const TAXONOMY_CACHE_STORAGE_KEY = "lc_cached_taxonomy_v1" as const;
export const STATES_CACHE_STORAGE_KEY = "lc_cached_states_v1" as const;
export const SITE_STATS_CACHE_STORAGE_KEY = "lc_cached_site_stats_v1" as const;
export const HOME_FEED_CACHE_STORAGE_KEY = "lc_cached_home_feed_v1" as const;
export const HOME_FEED_CACHE_TTL_MINUTES = 10;
export const HOME_FEED_CACHE_TTL_MS = HOME_FEED_CACHE_TTL_MINUTES * 60_000;

export const PUBLIC_SETTINGS_ALLOWLIST_KEYS = [
  "siteName",
  "siteTagline",
  "siteDescription",
  "headerTitle",
  "logoUrl",
  "faviconUrl",
  "primaryColor",
  "heroTitle",
  "heroSubtitle",
  "searchPlaceholder",
  "heroButtonText",
  "heroButtonLink",
  "footerDescription",
  "copyrightText",
  "themePolicy",
  "maintenanceMode",
  "maintenanceMessage",
  "filterSettings",
  "heroSectionEnabled",
  "featuredGroupsEnabled",
  "latestGroupsEnabled",
  "popularGroupsEnabled",
  "popularCategoriesEnabled",
  "popularPlatformsEnabled",
  "statisticsSectionEnabled",
  "faqSectionEnabled",
  "footerEnabled",
  "submissionMode",
  "submissionsClosedMessage",
  "userRegistrationEnabled",
  "googleLoginEnabled",
  "emailLoginEnabled",
  "mobileOtpLoginEnabled",
  "favoritesEnabled",
  "reportSystemEnabled",
  "complaintSystemEnabled",
  "contactFormEnabled",
  "announcementsEnabled",
  "searchEnabled",
  "publicDirectoryEnabled",
  "profileEditingEnabled",
  "showGroupLocation",
  "canonicalUrl",
  "allowIndexing",
  "metaTitle",
  "metaDescription",
  "ogTitle",
  "ogDescription",
  "ogImage",
  "twitterCardTitle",
  "twitterCardDescription",
  "twitterCardImage",
  "country",
  "showCompleteContactSection",
  "showContactInFooter",
  "showContactOnContactPage",
  "showContactEmail",
  "showSupportEmail",
  "showPhoneNumber",
  "showWhatsAppContact",
  "showAddress",
  "showOfficialWebsite",
  "showOfficeHours",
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
  "updatedAt",
] as const;

export interface BootstrapCategory {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
  themeColor: string;
  status: "active" | "disabled";
  enabled: boolean;
  displayOrder: number;
  groupCount: number;
}

export interface BootstrapPlatform {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
  themeColor: string;
  badgeColor: string;
  iconUrl: string;
  status: "active" | "disabled";
  enabled: boolean;
  displayOrder: number;
  order: number;
}

export interface BootstrapState {
  id: string;
  name: string;
  slug: string;
  country: string;
  enabled: boolean;
  status: "active" | "disabled";
  displayOrder: number;
}

export interface BootstrapGroup {
  id: string;
  name: string;
  tagline?: string;
  description: string;
  platform: string;
  categoryId: string;
  categoryName: string;
  contentType?: string;
  language: string;
  state: string;
  district: string;
  city: string;
  country?: string;
  logoUrl: string;
  joinUrl: string;
  rules: string;
  status: "approved";
  hidden: false;
  linkStatus: "active" | "inactive";
  featured: boolean;
  trending: boolean;
  pinned: boolean;
  memberCount: number;
  joinCount: number;
  viewsCount: number;
  reportCount: number;
  tags: string[];
  minimumAge?: number;
  createdAtMs: number;
}

export interface BootstrapFaq {
  id: string;
  question: string;
  answer: string;
  category?: string;
  displayOrder: number;
  enabled: boolean;
  status: string;
}

export interface PublicBootstrapSnapshot {
  v: 1;
  generatedAt: number;
  hasSettings: boolean;
  themePolicy: ThemePolicy;
  settings: Partial<SiteSettings> | null;
  hasCategories?: boolean;
  categories?: BootstrapCategory[];
  hasPlatforms?: boolean;
  platforms?: BootstrapPlatform[];
  hasStates?: boolean;
  states?: BootstrapState[];
  hasGroups?: boolean;
  featured?: BootstrapGroup[];
  popular?: BootstrapGroup[];
  latest?: BootstrapGroup[];
  stats?: {
    approvedGroups: number;
    totalJoins: number;
  };
  hasFaqs?: boolean;
  faqs?: BootstrapFaq[];
  guestSubmissionAvailable?: boolean;
  turnstileConfigured?: boolean;
}

function toEpochMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, any>;
    if (typeof obj.toMillis === "function") {
      try {
        const ms = obj.toMillis();
        return Number.isFinite(ms) ? ms : 0;
      } catch {
        return 0;
      }
    }
    if (typeof obj.seconds === "number") return obj.seconds * 1000;
    if (typeof obj._seconds === "number") return obj._seconds * 1000;
  }
  return 0;
}

/**
 * Normalizes a settings `updatedAt` value (ISO string, epoch ms, or Firestore Timestamp)
 * into a deterministic ISO-8601 version string for cache keys and stale-cache comparisons.
 */
export function normalizeSettingsVersion(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const ms = toEpochMs(value);
  if (ms > 0) {
    try {
      return new Date(ms).toISOString();
    } catch {
      return null;
    }
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, 64) : null;
  }
  return null;
}

export function getSettingsVersionMs(
  settings: Partial<SiteSettings> | Record<string, any> | null | undefined
): number {
  if (!settings || typeof settings !== "object") return 0;
  return toEpochMs((settings as Record<string, unknown>).updatedAt);
}

/**
 * Returns true if `incoming` settings may replace `current` without regressing to
 * an older cached revision from a lagging POP or browser tab.
 */
export function shouldAcceptIncomingSettings(
  current: Partial<SiteSettings> | Record<string, any> | null | undefined,
  incoming: Partial<SiteSettings> | Record<string, any> | null | undefined
): boolean {
  if (!incoming || typeof incoming !== "object") return false;
  const currentMs = getSettingsVersionMs(current);
  if (currentMs <= 0) return true;
  const incomingMs = getSettingsVersionMs(incoming);
  if (incomingMs <= 0) return false;
  return incomingMs >= currentMs;
}

function cleanSlug(raw: unknown): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function pickPublicSiteSettings(
  raw: Partial<SiteSettings> | Record<string, any> | null | undefined
): Partial<SiteSettings> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const normalized = normalizeSiteSettings(raw as Partial<SiteSettings>) as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of PUBLIC_SETTINGS_ALLOWLIST_KEYS) {
    if (key === "updatedAt") {
      const version = normalizeSettingsVersion(normalized.updatedAt);
      if (version) out.updatedAt = version;
      continue;
    }
    if (key in normalized && normalized[key] !== undefined) {
      out[key] = normalized[key];
    }
  }
  return out as Partial<SiteSettings>;
}

function sanitizeBootstrapCategory(raw: Record<string, any>): BootstrapCategory | null {
  const id = String(raw?.id || "").trim();
  const name = String(raw?.name || "").trim();
  if (!id || !name) return null;
  const enabled = raw.enabled !== false && raw.status !== "disabled";
  return {
    id,
    name,
    slug: String(raw.slug || "").trim() || cleanSlug(name) || id,
    icon: String(raw.icon || "").trim(),
    color: String(raw.themeColor || raw.color || "").trim(),
    themeColor: String(raw.themeColor || raw.color || "").trim(),
    status: enabled ? "active" : "disabled",
    enabled,
    displayOrder: Number(raw.displayOrder ?? raw.order ?? 0) || 0,
    groupCount: Number(raw.groupCount ?? 0) || 0,
  };
}

function sanitizeBootstrapPlatform(raw: Record<string, any>): BootstrapPlatform | null {
  const id = String(raw?.id || "").trim();
  const name = String(raw?.name || "").trim();
  if (!id || !name) return null;
  const enabled = raw.enabled !== false && raw.status !== "disabled";
  const order = Number(raw.displayOrder ?? raw.order ?? 0) || 0;
  return {
    id,
    name,
    slug: String(raw.slug || "").trim() || cleanSlug(name) || id,
    icon: String(raw.icon || "").trim(),
    color: String(raw.themeColor || raw.color || "").trim(),
    themeColor: String(raw.themeColor || raw.color || "").trim(),
    badgeColor: String(raw.badgeColor || "").trim(),
    iconUrl: String(raw.iconUrl || "").trim(),
    status: enabled ? "active" : "disabled",
    enabled,
    displayOrder: order,
    order,
  };
}

function sanitizeBootstrapState(raw: Record<string, any>): BootstrapState | null {
  const id = String(raw?.id || "").trim();
  const name = String(raw?.name || "").trim();
  if (!id || !name) return null;
  const enabled = raw.enabled !== false && raw.status !== "disabled";
  return {
    id,
    name,
    slug: String(raw.slug || "").trim() || cleanSlug(name) || id,
    country: String(raw.country || "India").trim() || "India",
    enabled,
    status: enabled ? "active" : "disabled",
    displayOrder: Number(raw.displayOrder ?? 0) || 0,
  };
}

function sanitizeBootstrapGroup(raw: Record<string, any>): BootstrapGroup | null {
  if (!raw || raw.status !== "approved" || raw.hidden === true) return null;
  const id = String(raw.id || "").trim();
  const name = String(raw.name || "").trim();
  if (!id || !name) return null;
  const rawTags = Array.isArray(raw.tags)
    ? raw.tags.map((t) => String(t || "").trim()).filter(Boolean).slice(0, 10)
    : undefined;
  return {
    id,
    name,
    ...(typeof raw.tagline === "string" && raw.tagline.trim() ? { tagline: raw.tagline.trim().slice(0, 140) } : {}),
    description: String(raw.description || "").trim().slice(0, 320),
    platform: String(raw.platform || "").trim(),
    categoryId: String(raw.categoryId || "").trim(),
    categoryName: String(raw.categoryName || "").trim(),
    ...(typeof raw.contentType === "string" && raw.contentType.trim() ? { contentType: raw.contentType.trim() } : {}),
    language: String(raw.language || "").trim(),
    state: String(raw.state || "").trim(),
    district: String(raw.district || "").trim(),
    city: String(raw.city || "").trim(),
    country: String(raw.country || "India").trim() || "India",
    logoUrl: String(raw.logoUrl || "").trim(),
    joinUrl: String(raw.joinUrl || raw.inviteLink || "").trim(),
    rules: "",
    status: "approved",
    hidden: false,
    linkStatus: String(raw.linkStatus || "active").trim().toLowerCase() === "inactive" ? "inactive" : "active",
    featured: raw.featured === true,
    trending: raw.trending === true,
    pinned: raw.pinned === true,
    memberCount: Number(raw.memberCount ?? 0) || 0,
    joinCount: Number(raw.joinCount ?? 0) || 0,
    viewsCount: Number(raw.viewsCount ?? 0) || 0,
    reportCount: Number(raw.reportCount ?? 0) || 0,
    tags: rawTags || [],
    ...(typeof raw.minimumAge === "number" && Number.isFinite(raw.minimumAge) ? { minimumAge: raw.minimumAge } : {}),
    createdAtMs: toEpochMs(raw.createdAt ?? raw.createdAtMs),
  };
}

function sanitizeBootstrapFaq(raw: Record<string, any>, idx: number): BootstrapFaq | null {
  if (!raw || raw.enabled === false || raw.status === "draft") return null;
  const question = String(raw.question || "").trim();
  const answer = String(raw.answer || "").trim();
  if (!question || !answer) return null;
  return {
    id: String(raw.id || `faq_${idx}`).trim(),
    question,
    answer,
    ...(typeof raw.category === "string" && raw.category.trim() ? { category: raw.category.trim() } : {}),
    displayOrder: Number(raw.displayOrder ?? raw.order ?? idx) || 0,
    enabled: true,
    status: String(raw.status || "published"),
  };
}

export function buildPublicBootstrapSnapshot(input: {
  rawSettings?: Record<string, any> | null;
  categories?: Array<Record<string, any>> | null;
  platforms?: Array<Record<string, any>> | null;
  states?: Array<Record<string, any>> | null;
  approvedGroups?: Array<Record<string, any>> | null;
  faqs?: Array<Record<string, any>> | null;
  includeHomeFeed?: boolean;
  guestSubmissionAvailable?: boolean;
  turnstileConfigured?: boolean;
}): PublicBootstrapSnapshot {
  const hasSettings = Boolean(input.rawSettings && typeof input.rawSettings === "object");
  const settings = hasSettings ? pickPublicSiteSettings(input.rawSettings) : null;
  const themePolicy: ThemePolicy = hasSettings
    ? normalizeThemePolicy(input.rawSettings)
    : { ...DEFAULT_THEME_POLICY };

  const snapshot: PublicBootstrapSnapshot = {
    v: 1,
    generatedAt: Date.now(),
    hasSettings,
    themePolicy,
    settings,
    ...(typeof input.guestSubmissionAvailable === "boolean"
      ? { guestSubmissionAvailable: input.guestSubmissionAvailable }
      : {}),
    ...(typeof input.turnstileConfigured === "boolean"
      ? { turnstileConfigured: input.turnstileConfigured }
      : {}),
  };

  if (Array.isArray(input.categories) && input.categories.length > 0) {
    const clean = input.categories
      .map(sanitizeBootstrapCategory)
      .filter((c): c is BootstrapCategory => Boolean(c))
      .sort((a, b) => (a.displayOrder - b.displayOrder) || a.name.localeCompare(b.name));
    snapshot.hasCategories = true;
    snapshot.categories = clean;
  }

  if (Array.isArray(input.platforms) && input.platforms.length > 0) {
    const clean = input.platforms
      .map(sanitizeBootstrapPlatform)
      .filter((p): p is BootstrapPlatform => Boolean(p))
      .sort((a, b) => a.displayOrder - b.displayOrder);
    snapshot.hasPlatforms = true;
    snapshot.platforms = clean;
  }

  if (Array.isArray(input.states) && input.states.length > 0) {
    const clean = input.states
      .map(sanitizeBootstrapState)
      .filter((s): s is BootstrapState => Boolean(s))
      .sort((a, b) => (a.displayOrder - b.displayOrder) || a.name.localeCompare(b.name));
    snapshot.hasStates = true;
    snapshot.states = clean;
  }

  if (input.includeHomeFeed && Array.isArray(input.approvedGroups)) {
    const cleanGroups = input.approvedGroups
      .map(sanitizeBootstrapGroup)
      .filter((g): g is BootstrapGroup => Boolean(g))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
    const totalJoins = cleanGroups.reduce((sum, g) => sum + g.joinCount, 0);
    snapshot.hasGroups = true;
    snapshot.stats = {
      approvedGroups: cleanGroups.length,
      totalJoins,
    };
    snapshot.featured = cleanGroups.filter((g) => g.featured).slice(0, 8);
    snapshot.popular = cleanGroups
      .filter((g) => g.trending)
      .sort((a, b) => b.joinCount - a.joinCount)
      .slice(0, 8);
    snapshot.latest = cleanGroups.slice(0, 12);
  }

  if (input.includeHomeFeed && Array.isArray(input.faqs)) {
    const cleanFaqs = input.faqs
      .map((f, idx) => sanitizeBootstrapFaq(f, idx))
      .filter((f): f is BootstrapFaq => Boolean(f))
      .sort((a, b) => a.displayOrder - b.displayOrder)
      .slice(0, 30);
    snapshot.hasFaqs = true;
    snapshot.faqs = cleanFaqs;
  }

  return snapshot;
}

/** Converts a serialized `BootstrapGroup` into a `Group`-compatible object with `createdAt.toMillis()`. */
export function hydrateBootstrapGroup<T = any>(g: BootstrapGroup): T {
  const ms = Number(g.createdAtMs || 0);
  const ts = ms > 0 ? { toMillis: () => ms, toDate: () => new Date(ms), seconds: Math.floor(ms / 1000), nanoseconds: 0 } : undefined;
  return {
    ...g,
    logoUrl: g.logoUrl || "",
    joinUrl: g.joinUrl || "",
    rules: g.rules || "",
    state: g.state || "",
    district: g.district || "",
    city: g.city || "",
    language: g.language || "",
    tags: Array.isArray(g.tags) ? g.tags : [],
    memberCount: Number(g.memberCount ?? 0) || 0,
    joinCount: Number(g.joinCount ?? 0) || 0,
    reportCount: Number(g.reportCount ?? 0) || 0,
    submittedBy: "",
    submittedByName: "",
    submittedByEmail: "",
    createdAt: ts,
    updatedAt: ts,
  } as unknown as T;
}

let cachedBootstrap: PublicBootstrapSnapshot | null | undefined = undefined;

export function resetPublicBootstrapCacheForTests(): void {
  cachedBootstrap = undefined;
}

export function readPublicBootstrapSnapshot(): PublicBootstrapSnapshot | null {
  if (cachedBootstrap !== undefined) {
    return cachedBootstrap;
  }
  if (typeof document === "undefined") {
    cachedBootstrap = null;
    return null;
  }
  try {
    const el = document.getElementById(PUBLIC_BOOTSTRAP_ELEMENT_ID);
    if (!el || !el.textContent) {
      cachedBootstrap = null;
      return null;
    }
    const parsed = JSON.parse(el.textContent);
    if (!parsed || typeof parsed !== "object" || parsed.v !== 1) {
      cachedBootstrap = null;
      return null;
    }
    cachedBootstrap = {
      ...parsed,
      hasSettings: Boolean(parsed.hasSettings && parsed.settings && typeof parsed.settings === "object"),
      themePolicy: normalizeThemePolicy(parsed.themePolicy ?? parsed.settings),
      settings: parsed.hasSettings && parsed.settings && typeof parsed.settings === "object"
        ? parsed.settings
        : null,
    } as PublicBootstrapSnapshot;
    return cachedBootstrap;
  } catch {
    cachedBootstrap = null;
    return null;
  }
}
