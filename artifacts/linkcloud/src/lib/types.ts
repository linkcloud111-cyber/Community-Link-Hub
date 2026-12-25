import { Timestamp } from "firebase/firestore";
import type { ThemePolicy } from "./theme-policy";

export type Platform = string;

export interface Category {
  id: string;
  name: string;
  slug?: string;
  icon?: string;
  color?: string;
  themeColor?: string;
  status?: "active" | "disabled";
  enabled?: boolean;
  displayOrder?: number;
  groupCount?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy?: string;
  updatedBy?: string;
}

export interface PlatformItem {
  id: string;
  name: string;
  slug?: string;
  icon?: string;
  color?: string;
  themeColor?: string;
  badgeColor?: string;
  iconUrl?: string;
  status: "active" | "disabled";
  enabled?: boolean;
  displayOrder?: number;
  order?: number;
  invitePattern?: string;
  helpText?: string;
  errorText?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy?: string;
  updatedBy?: string;
}

export interface ContentTypeItem {
  id: string;
  name: string;
  slug?: string;
  icon?: string;
  color?: string;
  themeColor?: string;
  categoryId?: string;
  status: "active" | "disabled";
  enabled?: boolean;
  displayOrder?: number;
  order?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy?: string;
  updatedBy?: string;
}

export interface LanguageItem {
  id: string;
  name: string;
  slug?: string;
  code?: string;
  icon?: string;
  color?: string;
  themeColor?: string;
  status: "active" | "disabled";
  enabled?: boolean;
  displayOrder?: number;
  order?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy?: string;
  updatedBy?: string;
}

export type GroupStatus = "pending" | "approved" | "rejected";

export type SubmissionMode = "closed" | "signin" | "public";

export type PersistedUserRole = "user" | "webmaster";
export type UserRole = "visitor" | "user" | "webmaster";

export type AccountStatus = "active" | "suspended" | "banned" | "deleted" | "pending_verification";

export type DeletionStatus = "none" | "pending" | "rejected" | "approved" | "completed";

export interface AccountUidRecord {
  accountUid: string;
  firebaseUid: string;
  status: "active" | "deleted";
  createdAt?: Timestamp;
  deletedAt?: Timestamp;
}

export interface Group {
  id: string;
  name: string;
  tagline?: string;
  platform: Platform;
  categoryId: string;
  categoryName: string;
  state: string;
  district: string;
  city: string;
  language: string;
  contentType?: string;
  linkStatus?: "active" | "inactive";
  minimumAge?: number | string;
  description: string;
  rules: string;
  tags: string[];
  joinUrl: string;
  logoUrl: string;
  logoPublicId?: string;
  submittedBy: string;
  submittedByName: string;
  submittedByEmail: string;
  submitterType?: "visitor" | "user";
  submitterDeleted?: boolean;
  publicContactPhone?: string;
  status: GroupStatus;
  featured: boolean;
  pinned?: boolean;
  hidden?: boolean;
  trending: boolean;
  memberCount: number;
  joinCount: number;
  viewsCount?: number;
  reportCount: number;
  rejectionReason?: string;
  changesRequested?: boolean;
  changesRequestedMessage?: string;
  allowResubmit?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface RestrictedAccountInfo {
  status: "suspended" | "banned" | "deleted" | "locked";
  title?: string;
  reason: string;
  suspendedUntil?: string | number | null;
  suspensionDuration?: string | null;
  decisionId?: string | null;
  appealReference?: string | null;
  retryAfterSec?: number | null;
}

export interface UserProfile {
  uid: string;
  id?: string;
  firestoreDocumentId?: string;
  accountUid?: string;
  username?: string;

  // Basic Information
  displayName: string;
  email: string;
  phone: string;
  dob?: string;
  gender?: string;
  photoURL: string;
  avatarPublicId?: string;

  // Location
  state?: string;
  district?: string;
  city?: string;
  address?: string;

  // Verification
  emailVerified?: boolean;
  phoneVerified?: boolean;

  // Persisted authorization roles are ONLY 'user' | 'webmaster'
  role: PersistedUserRole;

  // Account Status
  status: AccountStatus;
  active?: boolean;
  suspended?: boolean;
  banned?: boolean;
  moderationReason?: string | null;
  suspensionReason?: string | null;
  banReason?: string | null;
  violatedPolicy?: string | null;
  suspensionDuration?: string | null;
  suspendedUntil?: Timestamp | string | number | null;
  decisionId?: string | null;
  appealReference?: string | null;
  moderatedBy?: string;
  statusUpdatedBy?: string;
  statusUpdatedByEmail?: string;
  suspendedAt?: Timestamp;
  suspendedBy?: string;
  suspendedByEmail?: string;
  bannedAt?: Timestamp;
  bannedBy?: string;
  bannedByEmail?: string;
  activatedAt?: Timestamp;
  activatedBy?: string;
  activatedByEmail?: string;
  lastLoginAt?: Timestamp | string | null;
  lastLoginIp?: string | null;

  // Statistics
  groupCount: number;

  // Optional & Notification/Privacy Preferences
  bio?: string;
  pendingEmail?: string | null;
  activeEmailChangeRequestId?: string | null;
  emailAlerts?: boolean;
  groupApprovalAlerts?: boolean;
  showPhonePublicly?: boolean;

  // Account Deletion
  deletionRequested?: boolean;
  deletionRequestId?: string;
  deletionStatus?: DeletionStatus;
  deletionRequestedAt?: Timestamp;
  deletionReason?: string;
  deletionRejectedAt?: Timestamp;
  deletionRejectionReason?: string;
  deletionRejectionNextSteps?: string | null;
  deletionCooldownUntil?: Timestamp;

  // Dates
  createdAt?: Timestamp | any;
  updatedAt?: Timestamp | any;
}

export interface LocationState {
  id: string;
  name: string;
  slug: string;
  country?: string;
  enabled: boolean;
  status?: "active" | "disabled";
  displayOrder?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy?: string;
  updatedBy?: string;
}

export interface LocationDistrict {
  id: string;
  stateId?: string;
  stateName: string;
  name: string;
  slug: string;
  country?: string;
  enabled: boolean;
  status?: "active" | "disabled";
  displayOrder?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy?: string;
  updatedBy?: string;
}

export interface LocationCity {
  id: string;
  stateId?: string;
  stateName: string;
  districtId?: string;
  districtName?: string;
  name: string;
  slug: string;
  country?: string;
  enabled: boolean;
  status?: "active" | "disabled";
  displayOrder?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
  createdBy?: string;
  updatedBy?: string;
}

export interface CityRequest {
  id: string;
  state: string;
  district: string;
  cityName: string;
  normalizedKey?: string;
  requestedBy: string;
  requestedByEmail?: string;
  status: "pending" | "approved" | "rejected";
  createdAt?: string | Timestamp;
  updatedAt?: string | Timestamp;
  reviewedAt?: string | Timestamp;
  reviewedBy?: string;
  reviewedByEmail?: string;
  rejectionReason?: string;
}

export interface DeletionRequest {
  id: string;
  uid: string;
  accountUid?: string;
  displayName: string;
  email: string;
  phone?: string;
  reason: string;
  status: "pending" | "approved" | "rejected" | "completed" | "cancelled";
  createdAt: Timestamp;
  approvedAt?: Timestamp;
  approvedBy?: string;
  approvedByEmail?: string;
  rejectedAt?: Timestamp;
  rejectedBy?: string;
  rejectedByEmail?: string;
  reviewedAt?: Timestamp;
  reviewedBy?: string;
  reviewedByEmail?: string;
  rejectionReason?: string;
  nextSteps?: string | null;
  cooldownUntil?: Timestamp;
  completedAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Report {
  id: string;
  groupId: string;
  groupName: string;
  reportedBy: string;
  reportedByName: string;
  reason: string;
  details: string;
  status: "pending" | "reviewed" | "dismissed";
  createdAt: Timestamp;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  phone?: string;
  subject: string;
  message: string;
  status: "unread" | "read" | "replied";
  createdAt: Timestamp;
}

export type ComplaintWorkflowStatus =
  | "received"
  | "acknowledged"
  | "under_review"
  | "more_info_required"
  | "action_taken"
  | "rejected_with_reason"
  | "resolved"
  | "closed";

export type ComplaintLegacyStatus =
  | "pending"
  | "investigating"
  | "reviewed"
  | "dismissed";

export type ComplaintStatus = ComplaintWorkflowStatus | ComplaintLegacyStatus;

export interface Complaint {
  id: string;
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  category?: string;
  listingRef?: string;
  evidenceLinks?: string[];
  reviewerNotes?: string;
  actionTaken?: string;
  status: ComplaintStatus;
  submittedBy?: string;
  createdAt: Timestamp;
  updatedAt?: Timestamp;
  resolvedAt?: Timestamp;
}

export interface Notification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: "approval" | "rejection" | "report" | "system";
  groupId?: string;
  read: boolean;
  createdAt: Timestamp;
}

export interface Favorite {
  id: string;
  userId: string;
  groupId: string;
  createdAt: Timestamp;
}

export interface FilterSettings {
  categoryFilterEnabled: boolean;
  platformFilterEnabled: boolean;
  contentTypeFilterEnabled: boolean;
  languageFilterEnabled: boolean;
  stateFilterEnabled: boolean;
  districtFilterEnabled: boolean;
  cityFilterEnabled: boolean;
  linkStatusFilterEnabled: boolean;
  featuredFilterEnabled: boolean;
  popularFilterEnabled: boolean;
  newestFilterEnabled: boolean;
}

export interface SiteSettings {
  // Website Settings
  siteName: string;
  siteTagline: string;
  siteDescription?: string;
  headerTitle?: string;
  logoUrl?: string;
  faviconUrl?: string;
  primaryColor?: string;
  heroTitle: string;
  heroSubtitle: string;
  searchPlaceholder?: string;
  heroButtonText: string;
  heroButtonLink: string;
  footerDescription: string;
  copyrightText: string;
  themePolicy: ThemePolicy;
  maintenanceMode: boolean;
  maintenanceMessage?: string;

  // Filter Management Toggles
  filterSettings?: FilterSettings;

  // Contact Info
  officialContactEmail?: string;
  supportEmail?: string;
  supportMobile?: string;
  whatsappContactNumber?: string;
  businessAddress?: string;
  city?: string;
  district?: string;
  state?: string;
  pinCode?: string;
  country?: string;
  officialWebsiteUrl?: string;
  officeHours?: string;

  // Contact Visibility Controls
  showContactEmail?: boolean;
  showSupportEmail?: boolean;
  showPhoneNumber?: boolean;
  showWhatsAppContact?: boolean;
  showAddress?: boolean;
  showOfficialWebsite?: boolean;
  showOfficeHours?: boolean;
  showCompleteContactSection?: boolean;
  showContactInFooter?: boolean;
  showContactOnContactPage?: boolean;

  // Social Links & Official Channels Visibility
  officialChannelsEnabled?: boolean;
  officialChannelsVisibility?: Partial<
    Record<
      | "whatsapp"
      | "telegram"
      | "youtube"
      | "instagram"
      | "facebook"
      | "linkedin"
      | "twitter"
      | "reddit"
      | "github",
      boolean
    >
  >;
  facebookUrl?: string;
  instagramUrl?: string;
  telegramUrl?: string;
  whatsappUrl?: string;
  youtubeUrl?: string;
  linkedinUrl?: string;
  twitterUrl?: string;
  redditUrl?: string;
  githubUrl?: string;

  // Homepage Management
  heroSectionEnabled: boolean;
  featuredGroupsEnabled: boolean;
  latestGroupsEnabled: boolean;
  popularGroupsEnabled: boolean;
  popularCategoriesEnabled: boolean;
  popularPlatformsEnabled: boolean;
  statisticsSectionEnabled: boolean;
  faqSectionEnabled: boolean;
  footerEnabled: boolean;

  // SEO Management
  metaTitle: string;
  metaDescription: string;
  metaKeywords: string;
  canonicalUrl?: string;
  ogImage?: string;
  ogTitle?: string;
  ogDescription?: string;
  twitterCardImage?: string;
  twitterCardTitle?: string;
  twitterCardDescription?: string;
  structuredDataJson?: string;
  allowIndexing?: boolean;
  googleSiteVerification?: string;

  // System Settings / Toggles
  submissionMode: SubmissionMode;
  submissionsClosedMessage?: string;
  blockedSubmissionEmails?: string[];
  autoApproveGroups?: boolean;
  requireGroupLogo?: boolean;
  groupNameMaxLength?: number;
  groupTaglineMaxLength?: number;
  groupDescriptionMaxLength?: number;
  groupRulesMaxLength?: number;
  maxTagsPerGroup?: number;
  userRegistrationEnabled: boolean;
  googleLoginEnabled: boolean;
  emailLoginEnabled: boolean;
  mobileOtpLoginEnabled: boolean;
  favoritesEnabled: boolean;
  reportSystemEnabled: boolean;
  complaintSystemEnabled: boolean;
  contactFormEnabled: boolean;
  announcementsEnabled?: boolean;
  searchEnabled?: boolean;
  publicDirectoryEnabled?: boolean;
  profileEditingEnabled?: boolean;
  showGroupLocation: boolean;

  // Cloudinary
  cloudinarySettings?: {
    enabled?: boolean;
    cloudName?: string;
    uploadPreset?: string;
    apiKey?: string;
    assetFolder?: string;
    maxFileSizeMb?: number;
    allowedFormats?: string[];
    uploadsPaused?: boolean;
    uploadsPausedReason?: string;
    uploadsPausedAt?: string;
    warningThresholdPct?: number;
    criticalThresholdPct?: number;
    autoPauseThresholdPct?: number;
  };

  // Transactional Email Provider & Free-Tier Quota Settings (F2)
  emailProvider?: EmailProviderMode;
  emailQuotaSettings?: EmailQuotaSettings;

  updatedAt?: Timestamp | string;
}

export type EmailProviderMode = "resend" | "mailjet" | "off";

export interface EmailQuotaSettings {
  resendDailyCap: number;
  resendMonthlyCap: number;
  mailjetDailyCap: number;
  mailjetMonthlyCap: number;
  safetyReservePercent: number;
}

export interface FAQItem {
  id: string;
  question: string;
  answer: string;
  category: string;
  /** Optional additive English copy (backward-compatible with legacy single-language records) */
  questionEn?: string;
  answerEn?: string;
  categoryEn?: string;
  /** Optional additive Hindi (Devanagari) copy (backward-compatible with legacy single-language records) */
  questionHi?: string;
  answerHi?: string;
  categoryHi?: string;
  enabled: boolean;
  sortOrder: number;
  status?: "draft" | "published";
  seedKey?: string;
  seedVersion?: number;
  createdAt?: any;
  updatedAt?: any;
  createdBy?: string;
  updatedBy?: string;
}

export type HelpArticleAudience = "public" | "member" | "webmaster";
export type HelpArticleLanguage = "en" | "hi" | "bilingual";

export interface HelpArticle {
  id: string;
  category: string;
  title: string;
  summary?: string;
  content: string;
  steps?: string[];
  troubleshooting?: string[];
  titleHi?: string;
  summaryHi?: string;
  categoryHi?: string;
  contentHi?: string;
  stepsHi?: string[];
  troubleshootingHi?: string[];
  relatedIds?: string[];
  audience?: HelpArticleAudience;
  language?: HelpArticleLanguage;
  enabled?: boolean;
  sortOrder?: number;
  status?: "draft" | "published";
  outdatedFlag?: boolean;
  outdatedReason?: string;
  seedKey?: string;
  seedVersion?: number;
  views: number;
  icon?: string;
  createdAt?: any;
  updatedAt?: any;
  restoredAt?: any;
  createdBy?: string;
  updatedBy?: string;
  lastRestoredBy?: string;
}

export interface AuditLog {
  id: string;
  action:
    | "User Deleted"
    | "Group Approved"
    | "Group Rejected"
    | "Settings Changed"
    | "Settings Restored"
    | "Settings Reset Failed"
    | "Category Updated"
    | "Platform Updated"
    | "Location Updated"
    | "Broadcast Sent"
    | "Maintenance Toggled"
    | "CMS Draft Saved"
    | "CMS Page Published"
    | "CMS Page Unpublished"
    | "CMS Page Deleted"
    | "CMS Version Restored"
    | "CMS Auto Seed Preview"
    | "CMS Auto Seed Executed"
    | "CMS Status Refreshed"
    | "FAQ Created"
    | "FAQ Updated"
    | "FAQ Deleted"
    | "Help Article Created"
    | "Help Article Updated"
    | "Help Article Deleted"
    | string;
  details: string;
  adminEmail: string;
  adminUid: string;
  actorEmail?: string;
  actorUid?: string;
  target?: string;
  outcome?: "success" | "failure" | "dry_run";
  operationId?: string;
  groupsRequested?: string[];
  includeSubmissionMode?: boolean;
  restoredKeys?: string[];
  skippedKeys?: string[];
  failedKeys?: string[];
  status?: "completed" | "partial_failure" | "failed";
  verificationResult?: {
    passed: boolean;
    verifiedCount?: number;
    mismatchedKeys?: Array<{ key: string; expected: unknown; actual: unknown }>;
  };
  createdAt: any;
  timestamp?: any;
}

export type MailLogStatus =
  | "queued"
  | "processing"
  | "retry"
  | "accepted"
  | "delivered"
  | "bounced"
  | "blocked"
  | "failed"
  | "skipped"
  | "skipped_quota"
  | "skipped_suppressed"
  | "skipped_blocked"
  | "disabled"
  | "sent";

export interface ProviderHealthRecord {
  state: "healthy" | "provider_blocked";
  provider: EmailProviderMode;
  reason: string;
  since: string | null;
  updatedAt: string;
}

export type MailWebhookProvider = "resend" | "mailjet";

export type MailWebhookEventKind =
  | "accepted"
  | "delivered"
  | "delivery_delayed"
  | "bounced"
  | "blocked"
  | "failed"
  | "complained"
  | "unsubscribed"
  | "open"
  | "click"
  | "ignored";

export type MailSuppressionReason = "hard_bounce" | "complaint" | "unsubscribe";

export interface MailLog {
  id: string;
  event: string;
  uid?: string | null;
  groupId?: string | null;
  recipientMasked: string;
  provider?: EmailProviderMode;
  status: MailLogStatus;
  statusLabel?: string | null;
  reason?: string;
  errorSummary?: string | null;
  statusCode?: number;
  providerMessageId?: string | null;
  resendId?: string | null;
  attempts?: number;
  maxAttempts?: number;
  retryable?: boolean;
  nextRetryAt?: string | null;
  critical?: boolean;
  idempotencyKey?: string;
  deliveredAt?: string | null;
  bouncedAt?: string | null;
  hardBounce?: boolean;
  delayed?: boolean;
  lastDelayedAt?: string | null;
  complained?: boolean;
  complainedAt?: string | null;
  unsubscribed?: boolean;
  unsubscribedAt?: string | null;
  lastEventAt?: string | null;
  lastEventType?: string | null;
  lastEventReason?: string | null;
  eventCounts?: Record<string, number>;
  lastWebhookEventId?: string;
  webhookUpdatedAt?: string;
  isForced?: boolean;
  actorUid?: string;
  actorEmail?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface MailWebhookEventRecord {
  id: string;
  eventKey: string;
  provider: MailWebhookProvider;
  rawType: string;
  normalizedType: MailWebhookEventKind;
  outcome: "processed" | "orphan" | "ignored";
  orphan: boolean;
  ignored: boolean;
  mailLogId: string | null;
  providerMessageId: string;
  recipientHash: string;
  recipientMasked: string;
  providerTimestamp: string;
  receivedAt: string;
  statusApplied: MailLogStatus | null;
  statusLabel: string | null;
  hardBounce: boolean;
  sanitizedReason: string;
}

export interface MailSuppressionRecord {
  id: string;
  emailHash: string;
  emailMasked: string;
  reason: MailSuppressionReason;
  scope: "all" | "optional";
  provider: MailWebhookProvider;
  sourceEventType: string;
  sanitizedDetail: string;
  lastEventKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderWebhookCounts24h {
  accepted: number;
  delivered: number;
  delayed: number;
  bounced: number;
  blocked: number;
  failed: number;
  complained: number;
  unsubscribed: number;
  open: number;
  click: number;
  ignored: number;
  orphan: number;
  total: number;
}

export interface ProviderWebhookStatus {
  provider: MailWebhookProvider;
  secretConfigured: boolean;
  endpointPath: string;
  lastEventAt: string | null;
  lastEventType: string | null;
  counts24h: ProviderWebhookCounts24h;
}

// ─── Production CMS Types (Gate 1) ────────────────────────────────────────────

export type CmsPageSlug =
  | "about"
  | "faq"
  | "help"
  | "privacy"
  | "terms"
  | "dmca"
  | "disclaimer"
  | "contact"
  | "complaint";

export type CmsPageStatus = "draft" | "published";

export type CmsBlockType =
  | "heading"
  | "paragraph"
  | "bullet_list"
  | "numbered_list"
  | "link"
  | "notice"
  | "faq_item"
  | "steps"
  | "contact_info";

export type AuthorableCmsBlockType = Exclude<CmsBlockType, "faq_item">;

export interface CmsStepItem {
  title: string;
  description: string;
}

export interface CmsSectionBlock {
  id: string;
  type: CmsBlockType;
  heading?: string;
  text?: string;
  level?: 2 | 3;
  items?: string[];
  url?: string;
  label?: string;
  tone?: "info" | "warning" | "important" | "legal";
  question?: string;
  answer?: string;
  steps?: CmsStepItem[];
  contactEmail?: string;
  contactNote?: string;
}

export interface CmsPageSeo {
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
  seoTitleHi?: string;
  seoDescriptionHi?: string;
  seoKeywordsHi?: string;
  canonicalUrl?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  noIndex?: boolean;
}

export interface CmsPageDocument {
  slug: CmsPageSlug;
  route: string;
  title: string;
  subtitle?: string;
  description: string;
  blocks: CmsSectionBlock[];
  /** Optional additive Hindi (Devanagari) draft/published translation */
  titleHi?: string;
  subtitleHi?: string;
  descriptionHi?: string;
  blocksHi?: CmsSectionBlock[];
  /** Optional genuine effective date (ISO/YYYY-MM-DD); kept null until owner approves & publishes */
  effectiveDate?: string | null;
  reviewStatus?: "owner_review_required" | "reviewed" | "approved";
  /** Private Webmaster-only review & verification notes; stripped from all public API responses and never rendered publicly */
  internalReviewNotes?: string[];
  seo: CmsPageSeo;
  status: CmsPageStatus;
  isLegalPage: boolean;
  enabled?: boolean;
  publicVisible?: boolean;
  footerVisible?: boolean;
  navVisible?: boolean;
  displayOrder?: number;
  lastUpdated?: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  lastPublishedAt?: string | null;
  lastPublishedByUid?: string | null;
  lastPublishedByEmail?: string | null;
  updatedByUid?: string | null;
  updatedByEmail?: string | null;
}

export type CmsVersionAction =
  | "draft_saved"
  | "published"
  | "unpublished"
  | "seeded"
  | "restored"
  | "archived_legacy"
  | "deleted";

export interface CmsVersionRecord {
  versionId: string;
  slug: CmsPageSlug;
  version: number;
  statusAtSnapshot: CmsPageStatus;
  snapshot: CmsPageDocument;
  action: CmsVersionAction;
  note?: string;
  restoredFromVersion?: number | null;
  actorUid: string;
  actorEmail: string;
  createdAt: string;
}

export type CmsPageHealthStatus =
  | "published"
  | "draft"
  | "missing"
  | "incomplete"
  | "error";

export interface CmsPageAdminOverview {
  slug: CmsPageSlug;
  route: string;
  isLegalPage: boolean;
  health: CmsPageHealthStatus;
  hasDraft: boolean;
  hasPublished: boolean;
  isIncompletePlaceholder: boolean;
  legacyPlaceholderFound: boolean;
  legacyTextPreview?: string | null;
  draft: CmsPageDocument | null;
  published: CmsPageDocument | null;
  versionCount: number;
  warnings: string[];
  /** Warnings strictly detected on the actual live published document (EN + HI). */
  publishedWarnings?: string[];
  /** Warnings strictly detected on the working draft document (EN + HI). */
  draftWarnings?: string[];
  /** True only if the actual live published legal document contains draft/owner-review text. */
  publishedHasDraftNotice?: boolean;
  /** True if the working draft legal document contains draft/owner-review text. */
  draftHasDraftNotice?: boolean;
  publishedReviewStatus?: "owner_review_required" | "reviewed" | "approved" | null;
  draftReviewStatus?: "owner_review_required" | "reviewed" | "approved" | null;
  publishedEffectiveDate?: string | null;
  draftEffectiveDate?: string | null;
  liveHealth?: import("./legal-content").LegalPageLiveHealthReport | null;
}

export interface CmsAutoSeedPlanItem {
  slug: CmsPageSlug;
  route: string;
  action: "create_draft" | "skip_existing";
  reason: string;
  legacyPlaceholderFound: boolean;
  willAutoPublish: false;
}

export interface CmsAutoSeedResponse {
  success: boolean;
  dryRun: boolean;
  createdCount: number;
  skippedCount: number;
  archivedLegacyCount: number;
  starterFaqsCreated?: number;
  starterHelpArticlesCreated?: number;
  plan: CmsAutoSeedPlanItem[];
  timestamp: string;
}

export interface CmsRefreshResponse {
  success: boolean;
  pages: CmsPageAdminOverview[];
  summary: {
    total: number;
    published: number;
    draft: number;
    missing: number;
    incomplete: number;
    error: number;
    faqCount: number;
    enabledFaqCount: number;
    helpArticleCount: number;
    enabledHelpArticleCount: number;
  };
  timestamp: string;
}

export interface SearchAnalytics {
  id: string;
  keyword: string;
  category?: string;
  platform?: string;
  language?: string;
  location?: string;
  count: number;
  updatedAt?: Timestamp;
}

export interface GroupFilters {
  platform?: Platform | "";
  categoryId?: string;
  contentType?: string;
  language?: string;
  state?: string;
  district?: string;
  city?: string;
  linkStatus?: string;
  featured?: boolean;
  search?: string;
  sortBy?: "latest" | "popular" | "most_viewed" | "most_joined" | "featured" | "newest" | "oldest" | "a-z" | "z-a";
}

export interface EmailChangeRecord {
  id?: string;
  uid: string;
  oldEmail: string;
  newEmail: string;
  changedOn: any;
  verificationTime?: any;
  ip?: string;
  device?: string;
  status: "pending" | "verified" | "cancelled";
}

export interface EmailChangeRequest {
  requestId: string;
  userId: string;
  oldEmail: string;
  newEmail: string;
  status: "pending" | "processing" | "verified" | "completed" | "failed" | "expired" | "cancelled" | "superseded";
  processingStartedAt?: number;
  error?: string;
  createdAt: number;
  expiresAt: number;
  version: number;
  updatedAt?: number;
}

// ─── Website-Wide Announcements ───────────────────────────────────────────────

export type AnnouncementType =
  | "info"
  | "announcement"
  | "important"
  | "warning"
  | "maintenance"
  | "success";

export type AnnouncementDisplayMode = "banner" | "ticker" | "static" | "scrolling";

export interface Announcement {
  id: string;
  title: string;
  message: string;
  type: AnnouncementType;
  displayMode: AnnouncementDisplayMode;
  priority: number;
  enabled: boolean;
  dismissible: boolean;
  actionLabel?: string;
  actionUrl?: string;
  startAt?: string | null;
  endAt?: string | null;
  createdAt?: any;
  updatedAt?: any;
  createdBy?: string;
  updatedBy?: string;
}

