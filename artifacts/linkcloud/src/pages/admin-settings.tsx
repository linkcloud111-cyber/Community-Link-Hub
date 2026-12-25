import { useState, useEffect, useCallback, useMemo, lazy, Suspense, type SetStateAction } from "react";
import { useLocation } from "wouter";
import {
  getAuditLogs,
  getSearchAnalytics,
  getAnnouncements,
} from "@/lib/firestore";
import {
  DEFAULT_EMAIL_QUOTA_SETTINGS,
  DEFAULT_FILTER_SETTINGS,
  DEFAULT_SITE_SETTINGS,
  normalizeBlockedSubmissionEmails,
  normalizeSiteSettings,
  resolveEmailProvider,
  resolveSubmissionMode,
} from "@/lib/default-site-settings";
import {
  adminCreateFaq,
  adminCreateHelpArticle,
  adminDeleteFaq,
  adminDeleteHelpArticle,
  adminFetchCmsOverview,
  adminFillMissingFaqTranslations,
  adminListFaqs,
  adminListHelpArticles,
  adminRestoreMissingDefaultFaqs,
  adminRestoreMissingDefaultHelpArticles,
  adminRunCmsAutoSeed,
  adminUpdateFaq,
  adminUpdateHelpArticle,
  HELP_ARTICLE_BULK_CHUNK_SIZE,
  HELP_ARTICLE_BULK_MAX_IDS,
  retryHelpArticleAuditLogs,
  runHelpArticleBulkInChunks,
  type HelpArticleBulkAction,
  type HelpBulkProgress,
  type HelpBulkRunSummary,
} from "@/lib/cms-client";
import type {
  EmailProviderMode,
  SiteSettings,
  SubmissionMode,
  FAQItem,
  AuditLog,
  SearchAnalytics,
  HelpArticle,
  HelpArticleAudience,
  HelpArticleLanguage,
  Announcement,
  AnnouncementType,
  AnnouncementDisplayMode,
  CmsAutoSeedResponse,
  CmsPageAdminOverview,
  CmsPageSlug,
} from "@/lib/types";
import { HELP_AUDIENCE_LABELS, formatIstTimestamp } from "@/lib/cms-schema";
import {
  FAQ_CATEGORY_MAP_EN_TO_HI,
  getFaqTranslationCoverage,
  getHelpArticleTranslationCoverage,
  HELP_CATEGORY_LABELS_HI,
  matchesCoverageFilter,
  resolveFaqTranslations,
  type TranslationCoverageFilter,
} from "@/lib/i18n-coverage";
import { clearSiteSettingsCache } from "@/lib/page-meta";
import { TurnstileCheckPanel } from "@/components/admin/TurnstileCheckPanel";
import {
  isUnverifiedLegacyDomain,
  OFFICIAL_CANONICAL_ORIGIN,
  validateAdminSettingsPayload,
} from "@/lib/settings-validation";
import { analyzeContactPreview } from "@/lib/contact-utils";
import { formatIndianNumber } from "@/lib/format";
import {
  getAuthEventLogs,
  type AuthEventLogRecord,
  changePassword,
  sendPasswordResetLink,
} from "@/lib/auth";
import { validatePasswordStrength } from "@/lib/utils";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PhoneInput } from "@/components/ui/phone-input";
import CmsPagesManager from "@/components/cms/CmsPagesManager";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import {
  SUBMISSION_AVAILABILITY_COPY,
  describeSubmissionModeState,
} from "@/lib/submission-availability";
import { scanStoredCopyForClaims } from "@/lib/content-check";
import { DataRetentionPanel } from "@/components/admin/DataRetentionPanel";
import { EmailSelfCheckTable } from "@/components/admin/EmailSelfCheckTable";
import { OfficialChannelsBlock } from "@/components/OfficialChannelsBlock";
import {
  OFFICIAL_CHANNELS,
  DEFAULT_OFFICIAL_CHANNELS_VISIBILITY,
  normalizeOfficialChannelsVisibility,
  validateOfficialChannelUrl,
} from "@/lib/social-channels";
import { buildCsvDocument } from "@/lib/csv";
import AnnouncementBanner, {
  isSafeActionUrl,
  ANNOUNCEMENT_THEMES,
} from "@/components/announcement-banner";
import { toast } from "sonner";
import {
  Loader2,
  Settings,
  Save,
  Globe,
  UploadCloud,
  ShieldAlert,
  FileText,
  Search,
  Sliders,
  Layout,
  Info,
  HelpCircle,
  BookOpen,
  Phone,
  Share2,
  Lock,
  BarChart2,
  History,
  Plus,
  Trash2,
  Edit2,
  Eye,
  EyeOff,
  MoveUp,
  MoveDown,
  Sparkles,
  ExternalLink,
  Code2,
  Filter,
  Megaphone,
  Calendar,
  Smartphone,
  Monitor,
  AlertTriangle,
  KeyRound,
  ShieldCheck,
  Mail,
  Copy,
  Check,
  RefreshCw,
  MapPin,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Download,
} from "lucide-react";
import {
  evaluateVerificationReadiness,
  maskVerificationToken,
  type AdminReadinessReport,
} from "@/lib/readiness";
import {
  RestoreDefaultSettingsDialog,
  type SettingsResetApiResponse,
} from "@/components/admin/RestoreDefaultSettingsDialog";
import { TIER1_ALLOWLISTED_STORAGE_KEYS } from "@/lib/reset-manifest";
import {
  ADMIN_INPUT_CLASS,
  ADMIN_INPUT_MONO_CLASS,
  ADMIN_LABEL_CLASS,
  ADMIN_SELECT_CLASS,
  ADMIN_TEXTAREA_CLASS,
  ADMIN_TEXTAREA_MONO_CLASS,
  AdminActionButton,
  AdminBadge,
  AdminCard,
  AdminCardTitle,
  AdminEmptyState,
  AdminField,
  AdminLoadingBox,
  AdminModal,
  AdminRow,
  AdminSubTabs,
} from "@/components/admin/AdminConsoleUI";
import { AdminShell } from "@/components/admin/AdminShell";
import {
  MailSuppressionsCard,
  MailWebhooksStatusCard,
} from "@/components/admin/MailWebhooksPanel";

const CmsPageEditorModal = lazy(
  () => import("@/components/cms/CmsPageEditorModal")
);

type SettingsTab =
  | "general"
  | "homepage"
  | "announcements"
  | "security"
  | "contentManagement"
  | "faq"
  | "helpArticles"
  | "contactSocial"
  | "seo"
  | "system"
  | "filters"
  | "analytics"
  | "auditLog"
  | "cloudinary"
  | "email";

const VALID_SETTINGS_TABS: ReadonlySet<SettingsTab> = new Set([
  "general",
  "homepage",
  "announcements",
  "security",
  "contentManagement",
  "faq",
  "helpArticles",
  "contactSocial",
  "seo",
  "system",
  "filters",
  "analytics",
  "auditLog",
  "cloudinary",
  "email",
]);

const CONTENT_MANAGEMENT_RESTORE_SLUGS: CmsPageSlug[] = [
  "about",
  "help",
  "privacy",
  "terms",
  "dmca",
  "disclaimer",
];

interface MediaUsageSnapshot {
  configured: boolean;
  cached: boolean;
  fetchedAt: string;
  plan: string;
  creditsUsed: number;
  creditsLimit: number;
  creditsPct: number;
  storageBytes: number;
  storageUsedPct: number;
  bandwidthBytes: number;
  bandwidthUsedPct: number;
  transformationsCount: number;
  transformationsUsedPct: number;
  resourcesCount: number;
  maxPct: number;
  alertLevel: "ok" | "warning" | "critical" | "paused";
  uploadsPaused: boolean;
  autoPausedTriggered?: boolean;
  thresholds: { warningPct: number; criticalPct: number; autoPausePct: number };
  message?: string;
}

function formatMediaBytes(bytes: number): string {
  const n = Number(bytes) || 0;
  if (n <= 0) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const PROGRESS_WIDTH_CLASSES = [
  "w-0",
  "w-[5%]",
  "w-[10%]",
  "w-[15%]",
  "w-[20%]",
  "w-[25%]",
  "w-[30%]",
  "w-[35%]",
  "w-[40%]",
  "w-[45%]",
  "w-[50%]",
  "w-[55%]",
  "w-[60%]",
  "w-[65%]",
  "w-[70%]",
  "w-[75%]",
  "w-[80%]",
  "w-[85%]",
  "w-[90%]",
  "w-[95%]",
  "w-full",
] as const;

function pctToWidthClass(pct: number): string {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  if (clamped > 0 && clamped < 5) return "w-[5%]";
  return PROGRESS_WIDTH_CLASSES[Math.round(clamped / 5)] || "w-0";
}

export default function AdminSettings() {
  const { user, profile } = useAuth();
  const {
    settings: liveSettings,
    loading: liveSettingsLoading,
    error: settingsError,
    setUserThemePreference,
    refreshSettings,
  } = useSiteSettings();
  const [location] = useLocation();

  const resolveContentSectionFromUrl = (): "aboutHelp" | "supportGrievance" | "legal" => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const queryTab = (params.get("tab") || "").trim();
      const querySection = (params.get("section") || "").trim();
      if (queryTab === "legal" || querySection === "legal") return "legal";
      if (queryTab === "supportGrievance" || querySection === "supportGrievance") {
        return "supportGrievance";
      }
    }
    return "aboutHelp";
  };

  const resolveTabFromUrl = (): SettingsTab => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const rawTab = (params.get("tab") || "").trim();
      if (rawTab === "aboutHelp" || rawTab === "supportGrievance" || rawTab === "legal") {
        return "contentManagement";
      }
      if (rawTab === "help") {
        return "helpArticles";
      }
      const queryTab = rawTab as SettingsTab;
      if (VALID_SETTINGS_TABS.has(queryTab)) {
        return queryTab;
      }
      const p = window.location.pathname;
      if (
        p.includes("/webmaster/security") ||
        p.includes("/webmaster/change-password") ||
        p.includes("/admin/security")
      )
        return "security";
      if (p.includes("/webmaster/announcements")) return "announcements";
    }
    return "general";
  };

  const [tab, setTab] = useState<SettingsTab>(resolveTabFromUrl);
  const [contentSection, setContentSection] = useState<
    "aboutHelp" | "supportGrievance" | "legal"
  >(resolveContentSectionFromUrl);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const handleTabSelect = (nextTab: SettingsTab) => {
    setTab(nextTab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (nextTab === "general") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", nextTab);
      }
      window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    }
  };

  // Sync tab with route location & browser history changes
  useEffect(() => {
    setTab(resolveTabFromUrl());
    setContentSection(resolveContentSectionFromUrl());
  }, [location]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      setTab(resolveTabFromUrl());
      setContentSection(resolveContentSectionFromUrl());
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Site Settings Draft State synced from authoritative SiteSettingsContext
  const [settings, setSettingsRaw] = useState<SiteSettings>(() => liveSettings);
  const [hasUnsavedDraft, setHasUnsavedDraft] = useState(false);
  const setSettings = useCallback((updater: SetStateAction<SiteSettings>) => {
    setHasUnsavedDraft(true);
    setSettingsRaw(updater);
  }, []);
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false);
  const [lastResetSummary, setLastResetSummary] =
    useState<SettingsResetApiResponse | null>(null);
  const [pendingSubmissionModeConfirm, setPendingSubmissionModeConfirm] =
    useState<"closed" | "public" | null>(null);
  const [pendingEmailProviderConfirm, setPendingEmailProviderConfirm] =
    useState<EmailProviderMode | null>(null);
  const [blockedEmailInput, setBlockedEmailInput] = useState("");
  const [turnstileConfigured, setTurnstileConfigured] = useState<boolean>(() =>
    Boolean((import.meta as any)?.env?.VITE_TURNSTILE_SITE_KEY)
  );
  const [readiness, setReadiness] = useState<AdminReadinessReport | null>(null);
  const [readinessLoading, setReadinessLoading] = useState(false);
  const [mediaUsage, setMediaUsage] = useState<MediaUsageSnapshot | null>(null);
  const [mediaUsageLoading, setMediaUsageLoading] = useState(false);
  const [mediaUsageError, setMediaUsageError] = useState<string | null>(null);

  const contentCheckReport = useMemo(
    () => scanStoredCopyForClaims(settings),
    [settings]
  );

  useEffect(() => {
    if (!hasUnsavedDraft) {
      setSettingsRaw(normalizeSiteSettings(liveSettings));
    }
  }, [liveSettings, hasUnsavedDraft]);

  useEffect(() => {
    if (
      tab !== "system" &&
      tab !== "cloudinary" &&
      tab !== "email" &&
      tab !== "seo"
    ) {
      return;
    }
    let cancelled = false;

    const loadReadiness = async () => {
      setReadinessLoading(true);
      try {
        if (user) {
          const idToken = await user.getIdToken();
          const res = await fetch("/api/admin/readiness", {
            headers: { Authorization: `Bearer ${idToken}` },
          });
          if (res.ok) {
            const payload = await res.json().catch(() => null);
            if (!cancelled && payload?.readiness) {
              setReadiness(payload.readiness);
              setTurnstileConfigured(Boolean(payload.readiness.turnstile?.ready));
              setReadinessLoading(false);
              return;
            }
          }
        }
        const fallbackRes = await fetch("/api/groups/submit");
        const fallbackData = fallbackRes.ok ? await fallbackRes.json().catch(() => null) : null;
        if (!cancelled && fallbackData && typeof fallbackData.turnstileEnabled === "boolean") {
          setTurnstileConfigured(
            fallbackData.turnstileEnabled ||
              Boolean((import.meta as any)?.env?.VITE_TURNSTILE_SITE_KEY)
          );
        }
      } catch {
        // Keep current state safely
      } finally {
        if (!cancelled) setReadinessLoading(false);
      }
    };

    loadReadiness();
    return () => {
      cancelled = true;
    };
  }, [tab, user]);

  const loadMediaUsage = async (forceRefresh = false) => {
    if (!user) return;
    setMediaUsageLoading(true);
    setMediaUsageError(null);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch(
        forceRefresh ? "/api/media/usage?refresh=1" : "/api/media/usage",
        { headers: { Authorization: `Bearer ${idToken}` } }
      );
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.usage) {
        throw new Error(payload?.error || "Unable to load Cloudinary usage.");
      }
      setMediaUsage(payload.usage as MediaUsageSnapshot);
      if (payload.usage.autoPausedTriggered) {
        toast.warning(
          "Cloudinary usage crossed the auto-pause threshold. New uploads have been paused automatically."
        );
        setSettingsRaw((s) => ({
          ...s,
          cloudinarySettings: {
            ...(s.cloudinarySettings || {}),
            uploadsPaused: true,
          },
        }));
      } else if (forceRefresh) {
        toast.success("Cloudinary usage refreshed.");
      }
    } catch (err: any) {
      setMediaUsageError(err?.message || "Failed to fetch Cloudinary usage.");
    } finally {
      setMediaUsageLoading(false);
    }
  };

  useEffect(() => {
    if (tab !== "cloudinary" || !user) return;
    void loadMediaUsage(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, user]);

  // Additional Data Collections
  const [faqs, setFaqs] = useState<FAQItem[]>([]);
  const [selectedFaqIds, setSelectedFaqIds] = useState<string[]>([]);
  const [pendingFaqBulkAction, setPendingFaqBulkAction] = useState<
    "publish" | "unpublish" | "enable" | "disable" | null
  >(null);
  const [faqBulkSaving, setFaqBulkSaving] = useState(false);
  const [faqSaving, setFaqSaving] = useState(false);
  const [faqRestoreOpen, setFaqRestoreOpen] = useState(false);
  const [faqRestoring, setFaqRestoring] = useState(false);
  const [faqSearch, setFaqSearch] = useState("");
  const [faqCategoryFilter, setFaqCategoryFilter] = useState("ALL");
  const [faqStatusFilter, setFaqStatusFilter] = useState<"ALL" | "published" | "draft" | "disabled">("ALL");
  const [faqCoverageFilter, setFaqCoverageFilter] = useState<TranslationCoverageFilter>("all");
  const [faqFillLoading, setFaqFillLoading] = useState(false);
  const [faqFillPlan, setFaqFillPlan] = useState<{
    totalScanned: number;
    eligibleCount: number;
    eligibleIds: string[];
    alreadyCompleteIds: string[];
    skippedEditedIds: string[];
    skippedCustomIds: string[];
    message: string;
  } | null>(null);
  const [helpArticles, setHelpArticles] = useState<HelpArticle[]>([]);
  const [articleSaving, setArticleSaving] = useState(false);
  const [helpSearch, setHelpSearch] = useState("");
  const [helpCategoryFilter, setHelpCategoryFilter] = useState("ALL");
  const [helpAudienceFilter, setHelpAudienceFilter] = useState<"ALL" | HelpArticleAudience>("ALL");
  const [helpStatusFilter, setHelpStatusFilter] = useState<"ALL" | "published" | "draft" | "disabled" | "outdated">("ALL");
  const [helpCoverageFilter, setHelpCoverageFilter] = useState<TranslationCoverageFilter>("all");
  const [helpRestoreOpen, setHelpRestoreOpen] = useState(false);
  const [helpRestoring, setHelpRestoring] = useState(false);
  const [selectedHelpArticleIds, setSelectedHelpArticleIds] = useState<string[]>([]);
  const [pendingHelpBulkAction, setPendingHelpBulkAction] = useState<
    HelpArticleBulkAction | null
  >(null);
  const [helpBulkScope, setHelpBulkScope] = useState<"selected" | "all">("selected");
  const [helpBulkSaving, setHelpBulkSaving] = useState(false);
  const [helpBulkProgress, setHelpBulkProgress] = useState<HelpBulkProgress | null>(null);
  const [helpBulkSummary, setHelpBulkSummary] = useState<HelpBulkRunSummary | null>(null);
  const [helpBulkAuditRetrySaving, setHelpBulkAuditRetrySaving] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [auditActionFilter, setAuditActionFilter] = useState<string>("");
  const [auditActorFilter, setAuditActorFilter] = useState<string>("");
  const [auditDateFilter, setAuditDateFilter] = useState<string>("");
  const [authEventLogs, setAuthEventLogs] = useState<AuthEventLogRecord[]>([]);
  const [searchAnalytics, setSearchAnalytics] = useState<SearchAnalytics[]>([]);
  const [analyticsLoading, setAnalyticsLoading] = useState<boolean>(true);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  // Announcements State
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [announcementsError, setAnnouncementsError] = useState<string | null>(
    null
  );
  const [announcementModalOpen, setAnnouncementModalOpen] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] =
    useState<Announcement | null>(null);
  const [announcementForm, setAnnouncementForm] = useState<
    Omit<Announcement, "id">
  >({
    title: "",
    message: "",
    type: "announcement",
    displayMode: "banner",
    priority: 10,
    enabled: true,
    dismissible: true,
    actionLabel: "",
    actionUrl: "",
    startAt: null,
    endAt: null,
  });
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">(
    "desktop"
  );
  const [announcementSaving, setAnnouncementSaving] = useState(false);

  // Webmaster Security & Password State
  const [currentWebmasterPass, setCurrentWebmasterPass] = useState("");
  const [newWebmasterPass, setNewWebmasterPass] = useState("");
  const [confirmWebmasterPass, setConfirmWebmasterPass] = useState("");
  const [showCurrentWebmasterPass, setShowCurrentWebmasterPass] =
    useState(false);
  const [showNewWebmasterPass, setShowNewWebmasterPass] = useState(false);
  const [showConfirmWebmasterPass, setShowConfirmWebmasterPass] =
    useState(false);
  const [updatingWebmasterPass, setUpdatingWebmasterPass] = useState(false);
  const [sendingResetEmail, setSendingResetEmail] = useState(false);
  const [resetEmailCooldown, setResetEmailCooldown] = useState(0);
  const [copiedUid, setCopiedUid] = useState(false);

  useEffect(() => {
    if (resetEmailCooldown <= 0) return;
    const timer = setInterval(
      () => setResetEmailCooldown((c) => c - 1),
      1000
    );
    return () => clearInterval(timer);
  }, [resetEmailCooldown]);

  const handleChangeWebmasterPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentWebmasterPass) {
      toast.error("Please enter your current password.");
      return;
    }
    const check = validatePasswordStrength(newWebmasterPass);
    if (!check.valid) {
      toast.error(check.error || "New password does not meet requirements.");
      return;
    }
    if (newWebmasterPass !== confirmWebmasterPass) {
      toast.error("New passwords do not match.");
      return;
    }

    setUpdatingWebmasterPass(true);
    try {
      await changePassword(currentWebmasterPass, newWebmasterPass, "webmaster");
      setCurrentWebmasterPass("");
      setNewWebmasterPass("");
      setConfirmWebmasterPass("");
      toast.success(
        "Webmaster password updated successfully in Firebase Authentication!"
      );
      const freshLogs = await getAuthEventLogs(40);
      setAuthEventLogs(freshLogs);
    } catch (err: any) {
      toast.error(err?.message || "Failed to update Webmaster password.");
    } finally {
      setUpdatingWebmasterPass(false);
    }
  };

  const handleSendWebmasterPasswordReset = async () => {
    if (resetEmailCooldown > 0) return;
    const email = (user?.email || profile?.email || "").trim();
    if (!email) {
      toast.error(
        "No verified Webmaster email is attached to the current session."
      );
      return;
    }
    setSendingResetEmail(true);
    try {
      await sendPasswordResetLink(email);
      setResetEmailCooldown(60);
      toast.success(`Password reset email dispatched to ${email}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to dispatch password reset email.");
    } finally {
      setSendingResetEmail(false);
    }
  };

  // CMS Overview & Editor Modal State
  const [cmsPages, setCmsPages] = useState<CmsPageAdminOverview[]>([]);
  const [cmsLoading, setCmsLoading] = useState(false);
  const [editingCmsPage, setEditingCmsPage] =
    useState<CmsPageAdminOverview | null>(null);
  const [cmsEditorInitialTab, setCmsEditorInitialTab] = useState<"content" | "preview">("content");
  const [globalRestoreLoading, setGlobalRestoreLoading] = useState(false);
  const [globalRestorePlan, setGlobalRestorePlan] = useState<CmsAutoSeedResponse | null>(null);
  const [globalRestoreOpen, setGlobalRestoreOpen] = useState(false);

  const openContentManagement = (
    section: "aboutHelp" | "supportGrievance" | "legal"
  ) => {
    setContentSection(section);
    setTab("contentManagement");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", "contentManagement");
      url.searchParams.set("section", section);
      window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const handlePreviewGlobalRestore = async () => {
    setGlobalRestoreLoading(true);
    try {
      const plan = await adminRunCmsAutoSeed(user, true, {
        targetSlugs: CONTENT_MANAGEMENT_RESTORE_SLUGS,
        includeStarterCollections: false,
      });
      setGlobalRestorePlan(plan);
      setGlobalRestoreOpen(true);
    } catch (err: any) {
      toast.error(err?.message || "Failed to inspect missing default pages.");
    } finally {
      setGlobalRestoreLoading(false);
    }
  };

  const handleConfirmGlobalRestore = async () => {
    setGlobalRestoreLoading(true);
    try {
      const res = await adminRunCmsAutoSeed(user, false, {
        targetSlugs: CONTENT_MANAGEMENT_RESTORE_SLUGS,
        includeStarterCollections: false,
      });
      toast.success(
        `Restored ${res.createdCount} missing default draft(s); ${res.skippedCount} existing page(s) preserved untouched.`
      );
      setGlobalRestoreOpen(false);
      setGlobalRestorePlan(null);
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to restore default content pages.");
    } finally {
      setGlobalRestoreLoading(false);
    }
  };

  // FAQ Modal / Input
  const [faqModalOpen, setFaqModalOpen] = useState(false);
  const [editingFaq, setEditingFaq] = useState<FAQItem | null>(null);
  const [faqPreviewMode, setFaqPreviewMode] = useState(false);
  const [faqEditLang, setFaqEditLang] = useState<"en" | "hi">("en");
  const [faqForm, setFaqForm] = useState<{
    question: string;
    answer: string;
    category: string;
    questionEn: string;
    answerEn: string;
    categoryEn: string;
    questionHi: string;
    answerHi: string;
    categoryHi: string;
    sortOrder: number;
    enabled: boolean;
    status: "draft" | "published";
  }>({
    question: "",
    answer: "",
    category: "General",
    questionEn: "",
    answerEn: "",
    categoryEn: "General",
    questionHi: "",
    answerHi: "",
    categoryHi: FAQ_CATEGORY_MAP_EN_TO_HI.General,
    sortOrder: 1,
    enabled: true,
    status: "draft",
  });

  // Help Article Modal
  const [articleModalOpen, setArticleModalOpen] = useState(false);
  const [editingArticle, setEditingArticle] = useState<HelpArticle | null>(
    null
  );
  const [articlePreviewMode, setArticlePreviewMode] = useState(false);
  const [articlePreviewLang, setArticlePreviewLang] = useState<"en" | "hi">("en");
  const [articleEditLang, setArticleEditLang] = useState<"en" | "hi">("en");
  const [articleForm, setArticleForm] = useState<{
    title: string;
    summary: string;
    category: string;
    categoryHi: string;
    content: string;
    steps: string[];
    troubleshooting: string[];
    titleHi: string;
    summaryHi: string;
    contentHi: string;
    stepsHi: string[];
    troubleshootingHi: string[];
    relatedIds: string[];
    audience: HelpArticleAudience;
    language: HelpArticleLanguage;
    outdatedFlag: boolean;
    outdatedReason: string;
    enabled: boolean;
    sortOrder: number;
    status: "draft" | "published";
    views: number;
  }>({
    title: "",
    summary: "",
    category: "General",
    categoryHi: HELP_CATEGORY_LABELS_HI.General,
    content: "",
    steps: [],
    troubleshooting: [],
    titleHi: "",
    summaryHi: "",
    contentHi: "",
    stepsHi: [],
    troubleshootingHi: [],
    relatedIds: [],
    audience: "public",
    language: "en",
    outdatedFlag: false,
    outdatedReason: "",
    enabled: true,
    sortOrder: 1,
    status: "draft",
    views: 0,
  });

  const refreshCmsAndContent = async () => {
    if (!user) return;
    setCmsLoading(true);
    try {
      const [cmsRes, faqRes, helpRes, logsRes] = await Promise.all([
        adminFetchCmsOverview(user),
        adminListFaqs(user),
        adminListHelpArticles(user),
        getAuditLogs(30),
      ]);
      if (Array.isArray(cmsRes?.pages)) setCmsPages(cmsRes.pages);
      setFaqs(faqRes);
      setHelpArticles(helpRes);
      setSelectedHelpArticleIds((prev) => {
        const liveIds = new Set(helpRes.map((item) => item.id));
        return prev.filter((id) => liveIds.has(id));
      });
      setAuditLogs(logsRes);
    } catch (err: any) {
      toast.error(err?.message || "Failed to refresh CMS data from server");
    } finally {
      setCmsLoading(false);
    }
  };

  const loadSearchAnalytics = async () => {
    setAnalyticsLoading(true);
    setAnalyticsError(null);
    try {
      const searchData = await getSearchAnalytics();
      setSearchAnalytics(Array.isArray(searchData) ? searchData : []);
    } catch (err: any) {
      setSearchAnalytics([]);
      setAnalyticsError(
        err?.message || "Failed to load search analytics from Firestore."
      );
    } finally {
      setAnalyticsLoading(false);
    }
  };

  const loadAnnouncements = async () => {
    setAnnouncementsError(null);
    try {
      const items = await getAnnouncements(false, true);
      setAnnouncements(items);
    } catch (err: any) {
      setAnnouncementsError(
        err?.message || "Failed to load announcements from Firestore."
      );
    }
  };

  useEffect(() => {
    Promise.allSettled([
      getAuditLogs(30),
      getSearchAnalytics(),
      getAnnouncements(false, true),
      getAuthEventLogs(40),
    ])
      .then(([auditRes, searchRes, annRes, authLogsRes]) => {
        if (auditRes.status === "fulfilled" && auditRes.value) {
          setAuditLogs(auditRes.value);
        }
        if (searchRes.status === "fulfilled") {
          setSearchAnalytics(
            Array.isArray(searchRes.value) ? searchRes.value : []
          );
          setAnalyticsError(null);
        } else {
          setSearchAnalytics([]);
          setAnalyticsError(
            searchRes.reason?.message ||
              "Failed to load search analytics from Firestore."
          );
        }
        if (annRes.status === "fulfilled" && annRes.value) {
          setAnnouncements(annRes.value);
          setAnnouncementsError(null);
        } else if (annRes.status === "rejected") {
          setAnnouncementsError(
            annRes.reason?.message ||
              "Failed to load announcements from Firestore."
          );
        }
        if (authLogsRes.status === "fulfilled" && authLogsRes.value) {
          setAuthEventLogs(authLogsRes.value);
        }
      })
      .finally(() => {
        setLoading(false);
        setAnalyticsLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!user) return;
    setCmsLoading(true);
    Promise.all([
      adminFetchCmsOverview(user),
      adminListFaqs(user),
      adminListHelpArticles(user),
    ])
      .then(([cmsRes, faqRes, helpRes]) => {
        if (Array.isArray(cmsRes?.pages)) setCmsPages(cmsRes.pages);
        setFaqs(faqRes);
        setHelpArticles(helpRes);
      })
      .catch((err: any) => {
        toast.error(err?.message || "Failed to load CMS content from server API");
      })
      .finally(() => setCmsLoading(false));
  }, [user]);

  const isSiteSettingsTab = [
    "general",
    "homepage",
    "contactSocial",
    "seo",
    "system",
    "filters",
    "cloudinary",
    "email",
  ].includes(tab);

  const handleSaveSettings = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user) {
      toast.error(
        "Webmaster authentication session missing. Please sign in again."
      );
      return;
    }
    const candidatePayload = {
      ...settings,
      logoUrl: settings.logoUrl || "",
      faviconUrl: settings.faviconUrl || "",
      cloudinarySettings: {
        ...(settings.cloudinarySettings || {}),
        cloudName: settings.cloudinarySettings?.cloudName || "",
        uploadPreset: settings.cloudinarySettings?.uploadPreset || "",
      },
    };

    const validation = validateAdminSettingsPayload(candidatePayload);
    if (!validation.valid || !validation.sanitized) {
      toast.error(
        validation.error || "Please fix invalid settings before saving."
      );
      return;
    }

    setSaving(true);
    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(validation.sanitized),
      });

      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          payload?.error || `Server rejected settings update (${res.status}).`
        );
      }

      setHasUnsavedDraft(false);
      clearSiteSettingsCache();
      await refreshSettings();
      toast.success("Webmaster global settings saved successfully");
      getAuditLogs(30)
        .then((updatedLogs) => setAuditLogs(updatedLogs))
        .catch(() => {});
    } catch (err: any) {
      toast.error(err?.message || "Failed to save settings via Webmaster API");
    } finally {
      setSaving(false);
    }
  };

  // Filtered FAQ & Help Article views (never mutate underlying order arrays)
  const faqCoverageStats = useMemo(() => {
    let missingHi = 0;
    let missingEn = 0;
    for (const f of faqs) {
      const cov = getFaqTranslationCoverage(f);
      if (!cov.hasHi || cov.missingHiFields.length > 0) missingHi++;
      if (!cov.hasEn || cov.missingEnFields.length > 0) missingEn++;
    }
    return { missingHi, missingEn };
  }, [faqs]);

  const faqCategories = useMemo(() => {
    const set = new Set<string>();
    faqs.forEach((f) => {
      const both = resolveFaqTranslations(f);
      const cat = both.en.category || (f.category || "").trim();
      if (cat) set.add(cat);
    });
    return ["ALL", ...Array.from(set).sort()];
  }, [faqs]);

  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    return faqs.filter((f) => {
      const both = resolveFaqTranslations(f);
      const catMatches =
        faqCategoryFilter === "ALL" ||
        both.en.category === faqCategoryFilter ||
        (f.category || "").trim() === faqCategoryFilter;
      if (!catMatches) return false;
      if (faqStatusFilter === "published" && f.status === "draft") return false;
      if (faqStatusFilter === "draft" && f.status !== "draft") return false;
      if (faqStatusFilter === "disabled" && f.enabled !== false) return false;
      if (faqCoverageFilter !== "all") {
        if (!matchesCoverageFilter(getFaqTranslationCoverage(f), faqCoverageFilter)) return false;
      }
      if (!q) return true;
      return [
        f.question,
        f.answer,
        f.category,
        both.en.question,
        both.en.answer,
        both.en.category,
        both.hi.question,
        both.hi.answer,
        both.hi.category,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [faqs, faqSearch, faqCategoryFilter, faqStatusFilter, faqCoverageFilter]);
  const faqFiltersActive =
    faqSearch.trim() !== "" ||
    faqCategoryFilter !== "ALL" ||
    faqStatusFilter !== "ALL" ||
    faqCoverageFilter !== "all";

  const helpCoverageStats = useMemo(() => {
    let missingHi = 0;
    let missingEn = 0;
    for (const a of helpArticles) {
      const cov = getHelpArticleTranslationCoverage(a);
      if (!cov.hasHi || cov.missingHiFields.length > 0) missingHi++;
      if (!cov.hasEn || cov.missingEnFields.length > 0) missingEn++;
    }
    return { missingHi, missingEn };
  }, [helpArticles]);

  const helpCategories = useMemo(() => {
    const set = new Set<string>();
    helpArticles.forEach((a) => {
      if (a.category?.trim()) set.add(a.category.trim());
    });
    return ["ALL", ...Array.from(set).sort()];
  }, [helpArticles]);

  const filteredHelpArticles = useMemo(() => {
    const q = helpSearch.trim().toLowerCase();
    return helpArticles.filter((a) => {
      const aud: HelpArticleAudience =
        a.audience === "member" || a.audience === "webmaster" ? a.audience : "public";
      if (helpCategoryFilter !== "ALL" && (a.category || "").trim() !== helpCategoryFilter) return false;
      if (helpAudienceFilter !== "ALL" && aud !== helpAudienceFilter) return false;
      if (helpStatusFilter === "published" && a.status === "draft") return false;
      if (helpStatusFilter === "draft" && a.status !== "draft") return false;
      if (helpStatusFilter === "disabled" && a.enabled !== false) return false;
      if (helpStatusFilter === "outdated" && !a.outdatedFlag) return false;
      if (helpCoverageFilter !== "all") {
        if (!matchesCoverageFilter(getHelpArticleTranslationCoverage(a), helpCoverageFilter))
          return false;
      }
      if (!q) return true;
      return (
        a.id.toLowerCase().includes(q) ||
        a.title.toLowerCase().includes(q) ||
        (a.titleHi || "").toLowerCase().includes(q) ||
        (a.summary || "").toLowerCase().includes(q) ||
        (a.summaryHi || "").toLowerCase().includes(q) ||
        (a.category || "").toLowerCase().includes(q) ||
        (a.categoryHi || "").toLowerCase().includes(q)
      );
    });
  }, [
    helpArticles,
    helpSearch,
    helpCategoryFilter,
    helpAudienceFilter,
    helpStatusFilter,
    helpCoverageFilter,
  ]);
  const helpFiltersActive =
    helpSearch.trim() !== "" ||
    helpCategoryFilter !== "ALL" ||
    helpAudienceFilter !== "ALL" ||
    helpStatusFilter !== "ALL" ||
    helpCoverageFilter !== "all";

  const handlePreviewFillFaqTranslations = async () => {
    setFaqFillLoading(true);
    try {
      const res = await adminFillMissingFaqTranslations(user, true);
      setFaqFillPlan({
        totalScanned: res.totalScanned,
        eligibleCount: res.eligibleCount,
        eligibleIds: res.eligibleIds || [],
        alreadyCompleteIds: res.alreadyCompleteIds || [],
        skippedEditedIds: res.skippedEditedIds || [],
        skippedCustomIds: res.skippedCustomIds || [],
        message: res.message,
      });
      toast.info(res.message || "Dry-run preview ready. No FAQ records changed.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to run FAQ translation dry run");
    } finally {
      setFaqFillLoading(false);
    }
  };

  const handleApplyFillFaqTranslations = async () => {
    setFaqFillLoading(true);
    try {
      const res = await adminFillMissingFaqTranslations(user, false);
      setFaqFillPlan(null);
      toast.success(
        res.message || `Updated ${res.updatedCount} unedited default FAQ item(s).`
      );
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to fill missing FAQ translations");
    } finally {
      setFaqFillLoading(false);
    }
  };

  // FAQ Handlers (Server-Authorized, Duplicate-Checked)
  const handleSaveFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (faqSaving) return;
    const qEn = faqForm.questionEn.trim();
    const aEn = faqForm.answerEn.trim();
    const cEn = faqForm.categoryEn.trim() || "General";
    const qHi = faqForm.questionHi.trim();
    const aHi = faqForm.answerHi.trim();
    const cHi = faqForm.categoryHi.trim() || FAQ_CATEGORY_MAP_EN_TO_HI[cEn] || FAQ_CATEGORY_MAP_EN_TO_HI.General;
    const primaryQ = qEn || qHi || faqForm.question.trim();
    const primaryA = aEn || aHi || faqForm.answer.trim();
    const primaryC = cEn || cHi || faqForm.category.trim() || "General";
    if (!primaryQ || !primaryA) {
      toast.error("Enter at least one complete English or Hindi question and answer.");
      return;
    }
    const payload = {
      question: primaryQ,
      answer: primaryA,
      category: primaryC,
      questionEn: qEn || undefined,
      answerEn: aEn || undefined,
      categoryEn: cEn || undefined,
      questionHi: qHi || undefined,
      answerHi: aHi || undefined,
      categoryHi: cHi || undefined,
      sortOrder: faqForm.sortOrder,
      enabled: faqForm.enabled,
      status: faqForm.status,
    };
    setFaqSaving(true);
    try {
      if (editingFaq) {
        await adminUpdateFaq(user, { id: editingFaq.id, ...payload });
        toast.success("FAQ item updated");
      } else {
        await adminCreateFaq(user, payload);
        toast.success(
          faqForm.status === "draft"
            ? "New FAQ saved as Draft"
            : "New FAQ item created"
        );
      }
      setFaqModalOpen(false);
      setEditingFaq(null);
      setFaqPreviewMode(false);
      setFaqEditLang("en");
      setFaqForm({
        question: "",
        answer: "",
        category: "General",
        questionEn: "",
        answerEn: "",
        categoryEn: "General",
        questionHi: "",
        answerHi: "",
        categoryHi: FAQ_CATEGORY_MAP_EN_TO_HI.General,
        sortOrder: faqs.length + 1,
        enabled: true,
        status: "draft",
      });
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save FAQ");
    } finally {
      setFaqSaving(false);
    }
  };

  const handleToggleFaqEnabled = async (faq: FAQItem) => {
    try {
      await adminUpdateFaq(user, { id: faq.id, enabled: faq.enabled === false });
      toast.success(`FAQ ${faq.enabled === false ? "enabled" : "disabled"}`);
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update FAQ status");
    }
  };

  const handleToggleFaqStatus = async (faq: FAQItem) => {
    const nextStatus = faq.status === "draft" ? "published" : "draft";
    try {
      await adminUpdateFaq(user, { id: faq.id, status: nextStatus });
      toast.success(
        nextStatus === "published" ? "FAQ published" : "FAQ moved to Draft"
      );
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update FAQ publication status");
    }
  };

  const handleConfirmFaqBulkAction = async () => {
    if (!pendingFaqBulkAction || selectedFaqIds.length === 0) {
      setPendingFaqBulkAction(null);
      return;
    }
    setFaqBulkSaving(true);
    try {
      const res = await adminUpdateFaq(user, {
        bulkAction: { ids: selectedFaqIds, action: pendingFaqBulkAction },
      });
      const updated = Number(res?.updatedCount ?? selectedFaqIds.length);
      const label =
        pendingFaqBulkAction === "publish"
          ? `Published ${updated} selected FAQ(s).`
          : pendingFaqBulkAction === "unpublish"
          ? `Moved ${updated} selected FAQ(s) to Draft.`
          : pendingFaqBulkAction === "enable"
          ? `Enabled ${updated} selected FAQ(s).`
          : `Disabled ${updated} selected FAQ(s).`;
      toast.success(label);
      setSelectedFaqIds([]);
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update selected FAQs");
    } finally {
      setFaqBulkSaving(false);
      setPendingFaqBulkAction(null);
    }
  };

  const handleConfirmRestoreDefaultFaqs = async () => {
    setFaqRestoring(true);
    try {
      const res = await adminRestoreMissingDefaultFaqs(user);
      toast.success(res?.message || "Default FAQ check completed.");
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to restore missing default FAQs");
    } finally {
      setFaqRestoring(false);
      setFaqRestoreOpen(false);
    }
  };

  const handleConfirmRestoreDefaultHelpArticles = async () => {
    setHelpRestoring(true);
    try {
      const res = await adminRestoreMissingDefaultHelpArticles(user);
      toast.success(res?.message || "Default Help Center check completed.");
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to restore missing default Help Center articles");
    } finally {
      setHelpRestoring(false);
      setHelpRestoreOpen(false);
    }
  };

  const handleMoveFaq = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= faqs.length) return;
    const reordered = [...faqs];
    const [item] = reordered.splice(index, 1);
    reordered.splice(target, 0, item);
    const payload = reordered.map((f, idx) => ({
      id: f.id,
      sortOrder: idx + 1,
    }));
    setFaqs(reordered.map((f, idx) => ({ ...f, sortOrder: idx + 1 })));
    try {
      await adminUpdateFaq(user, { reorder: payload });
      toast.success("FAQ display order saved");
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to reorder FAQs");
      await refreshCmsAndContent();
    }
  };

  const [deleteConfirm, setDeleteConfirm] = useState<{
    id: string;
    type: "faq" | "article" | "announcement";
  } | null>(null);

  const handleDeleteFaq = (id: string) => {
    setDeleteConfirm({ id, type: "faq" });
  };

  // Help Article Handlers
  const handleOpenCreateArticle = () => {
    setEditingArticle(null);
    setArticlePreviewMode(false);
    setArticlePreviewLang("en");
    setArticleEditLang("en");
    setArticleForm({
      title: "",
      summary: "",
      category: "General",
      categoryHi: HELP_CATEGORY_LABELS_HI.General,
      content: "",
      steps: [],
      troubleshooting: [],
      titleHi: "",
      summaryHi: "",
      contentHi: "",
      stepsHi: [],
      troubleshootingHi: [],
      relatedIds: [],
      audience: "public",
      language: "en",
      outdatedFlag: false,
      outdatedReason: "",
      enabled: true,
      sortOrder: helpArticles.length + 1,
      status: "draft",
      views: 0,
    });
    setArticleModalOpen(true);
  };

  const buildArticleFormFromDoc = (art: HelpArticle) => ({
    title: art.title,
    summary: art.summary || "",
    category: art.category || "General",
    categoryHi: art.categoryHi || "",
    content: art.content,
    steps: Array.isArray(art.steps) ? art.steps : [],
    troubleshooting: Array.isArray(art.troubleshooting) ? art.troubleshooting : [],
    titleHi: art.titleHi || "",
    summaryHi: art.summaryHi || "",
    contentHi: art.contentHi || "",
    stepsHi: Array.isArray(art.stepsHi) ? art.stepsHi : [],
    troubleshootingHi: Array.isArray(art.troubleshootingHi) ? art.troubleshootingHi : [],
    relatedIds: Array.isArray(art.relatedIds) ? art.relatedIds : [],
    audience:
      art.audience === "member" || art.audience === "webmaster"
        ? art.audience
        : ("public" as HelpArticleAudience),
    language:
      art.language === "hi" || art.language === "bilingual"
        ? art.language
        : ("en" as HelpArticleLanguage),
    outdatedFlag: art.outdatedFlag === true,
    outdatedReason: art.outdatedReason || "",
    enabled: art.enabled !== false,
    sortOrder: art.sortOrder ?? 1,
    status: (art.status === "draft" ? "draft" : "published") as "draft" | "published",
    views: art.views || 0,
  });

  const handleOpenEditArticle = (art: HelpArticle) => {
    setEditingArticle(art);
    setArticlePreviewMode(false);
    setArticlePreviewLang("en");
    setArticleEditLang("en");
    setArticleForm(buildArticleFormFromDoc(art));
    setArticleModalOpen(true);
  };

  const handleOpenPreviewArticle = (art: HelpArticle) => {
    setEditingArticle(art);
    setArticlePreviewMode(true);
    setArticlePreviewLang("en");
    setArticleEditLang("en");
    setArticleForm(buildArticleFormFromDoc(art));
    setArticleModalOpen(true);
  };

  const handleSaveArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (articleSaving) return;
    setArticleSaving(true);
    const cleanedPayload = {
      ...articleForm,
      steps: articleForm.steps.map((s) => s.trim()).filter(Boolean),
      troubleshooting: articleForm.troubleshooting.map((s) => s.trim()).filter(Boolean),
      stepsHi: articleForm.stepsHi.map((s) => s.trim()).filter(Boolean),
      troubleshootingHi: articleForm.troubleshootingHi.map((s) => s.trim()).filter(Boolean),
      relatedIds: articleForm.relatedIds.map((s) => s.trim()).filter(Boolean),
    };
    try {
      if (editingArticle) {
        await adminUpdateHelpArticle(user, {
          id: editingArticle.id,
          ...cleanedPayload,
        });
        toast.success("Help article updated");
      } else {
        await adminCreateHelpArticle(user, cleanedPayload);
        toast.success("Help article created as Draft");
      }
      setArticleModalOpen(false);
      setEditingArticle(null);
      setArticlePreviewMode(false);
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save help article");
    } finally {
      setArticleSaving(false);
    }
  };

  const handleToggleArticleEnabled = async (art: HelpArticle) => {
    try {
      await adminUpdateHelpArticle(user, {
        id: art.id,
        enabled: art.enabled === false,
      });
      toast.success(
        `Help article ${art.enabled === false ? "enabled" : "disabled"}`
      );
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update help article status");
    }
  };

  const helpBulkLabel = (action: HelpArticleBulkAction) =>
    action === "publish"
      ? "published"
      : action === "unpublish"
      ? "set to Draft"
      : action === "enable"
      ? "enabled"
      : "disabled";

  const executeHelpBulkBatch = async (
    targetIds: string[],
    action: HelpArticleBulkAction,
    idKeyMap?: Record<string, string>
  ) => {
    if (targetIds.length === 0) return;
    if (targetIds.length > HELP_ARTICLE_BULK_MAX_IDS) {
      toast.error(
        `Select at most ${HELP_ARTICLE_BULK_MAX_IDS} Help Center articles per bulk run.`
      );
      return;
    }
    setHelpBulkSaving(true);
    setHelpBulkProgress({
      action,
      completedChunks: 0,
      totalChunks: Math.ceil(targetIds.length / HELP_ARTICLE_BULK_CHUNK_SIZE),
      processedCount: 0,
      totalCount: targetIds.length,
      currentChunkSize: Math.min(targetIds.length, HELP_ARTICLE_BULK_CHUNK_SIZE),
    });
    try {
      const result = await runHelpArticleBulkInChunks(user, targetIds, action, {
        chunkSize: HELP_ARTICLE_BULK_CHUNK_SIZE,
        idKeyMap,
        onProgress: (progress) => setHelpBulkProgress(progress),
      });
      setHelpBulkSummary(result);

      const cleanUpdated = Math.max(
        0,
        result.updatedIds.length - result.auditFailedIds.length
      );
      const summaryParts = [
        result.auditFailedIds.length > 0
          ? `${cleanUpdated} updated, ${result.auditFailedIds.length} updated but audit logging failed`
          : `${result.updatedIds.length} updated`,
        result.unchangedIds.length > 0 ? `${result.unchangedIds.length} unchanged` : "",
        result.skippedIds.length > 0 ? `${result.skippedIds.length} missing` : "",
        result.failedIds.length > 0 ? `${result.failedIds.length} failed` : "",
        result.unprocessedIds.length > 0 ? `${result.unprocessedIds.length} remaining` : "",
      ]
        .filter(Boolean)
        .join(", ");
      const label = helpBulkLabel(action);

      if (result.auditFailedIds.length > 0) {
        toast.warning(
          `Bulk ${label}: ${summaryParts}. Articles were updated, but retry failed audit logs to complete audit trail.`
        );
      } else if (result.failedIds.length > 0 || result.interrupted) {
        toast.warning(`Bulk ${label} completed with issues: ${summaryParts}`);
      } else {
        toast.success(`Help Center bulk ${label}: ${summaryParts}`);
      }

      const retryableSelection = Array.from(
        new Set([...result.failedIds, ...result.unprocessedIds])
      ).slice(0, HELP_ARTICLE_BULK_CHUNK_SIZE);
      setSelectedHelpArticleIds(retryableSelection);
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to apply Help Center bulk action");
    } finally {
      setHelpBulkSaving(false);
      setHelpBulkProgress(null);
      setPendingHelpBulkAction(null);
      setHelpBulkScope("selected");
    }
  };

  const handleConfirmHelpBulkAction = async () => {
    if (!pendingHelpBulkAction) {
      return;
    }
    const targetIds =
      helpBulkScope === "all"
        ? helpArticles.slice(0, HELP_ARTICLE_BULK_MAX_IDS).map((item) => item.id)
        : selectedHelpArticleIds.slice(0, HELP_ARTICLE_BULK_CHUNK_SIZE);
    if (targetIds.length === 0) {
      setPendingHelpBulkAction(null);
      setHelpBulkScope("selected");
      return;
    }
    await executeHelpBulkBatch(targetIds, pendingHelpBulkAction);
  };

  const handleRetryHelpBulkAuditLogs = async () => {
    if (!helpBulkSummary || helpBulkSummary.auditFailedIds.length === 0) return;
    setHelpBulkAuditRetrySaving(true);
    try {
      const retryRes = await retryHelpArticleAuditLogs(
        user,
        helpBulkSummary.retryAuditKeyMap,
        helpBulkSummary.action
      );
      const recoveredSet = new Set(retryRes.auditRecoveredIds);
      const skippedSet = new Set(retryRes.skippedIds);
      const remainingAuditIds = helpBulkSummary.auditFailedIds.filter(
        (id) => !recoveredSet.has(id) && !skippedSet.has(id)
      );
      setHelpBulkSummary((prev) =>
        prev
          ? {
              ...prev,
              auditFailedIds: Array.from(
                new Set([...remainingAuditIds, ...retryRes.auditFailedIds])
              ),
              retryAuditKeyMap: retryRes.remainingKeyMap,
            }
          : null
      );
      if (retryRes.auditFailedIds.length > 0) {
        toast.warning(
          `Recovered ${retryRes.auditRecoveredIds.length} audit log(s); ${retryRes.auditFailedIds.length} updated but audit logging failed again.`
        );
      } else {
        toast.success(
          `Recovered ${retryRes.auditRecoveredIds.length} missing audit log(s) without re-updating articles.`
        );
      }
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to retry Help Center audit logs");
    } finally {
      setHelpBulkAuditRetrySaving(false);
    }
  };

  const handleResumeHelpBulkRemaining = async () => {
    if (!helpBulkSummary) return;
    const remainingIds = Array.from(
      new Set([...helpBulkSummary.failedIds, ...helpBulkSummary.unprocessedIds])
    );
    if (remainingIds.length === 0) return;
    await executeHelpBulkBatch(
      remainingIds,
      helpBulkSummary.action,
      helpBulkSummary.resumeChunkKeyMap
    );
  };

  const handleToggleArticleStatus = async (art: HelpArticle) => {
    const nextStatus = art.status === "draft" ? "published" : "draft";
    try {
      await adminUpdateHelpArticle(user, {
        id: art.id,
        status: nextStatus,
      });
      toast.success(
        nextStatus === "published"
          ? "Help article published"
          : "Help article returned to Draft"
      );
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update publish status");
    }
  };

  const handleMoveArticle = async (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= helpArticles.length) return;
    const reordered = [...helpArticles];
    const [item] = reordered.splice(index, 1);
    reordered.splice(target, 0, item);
    const payload = reordered.map((a, idx) => ({
      id: a.id,
      sortOrder: idx + 1,
    }));
    setHelpArticles(reordered.map((a, idx) => ({ ...a, sortOrder: idx + 1 })));
    try {
      await adminUpdateHelpArticle(user, { reorder: payload });
      toast.success("Help article order saved");
      await refreshCmsAndContent();
    } catch (err: any) {
      toast.error(err?.message || "Failed to reorder help articles");
      await refreshCmsAndContent();
    }
  };

  const handleDeleteArticle = (id: string) => {
    setDeleteConfirm({ id, type: "article" });
  };

  // Announcement Handlers
  const handleOpenCreateAnnouncement = () => {
    setEditingAnnouncement(null);
    setAnnouncementForm({
      title: "",
      message: "",
      type: "announcement",
      displayMode: "banner",
      priority: 10,
      enabled: true,
      dismissible: true,
      actionLabel: "",
      actionUrl: "",
      startAt: null,
      endAt: null,
    });
    setAnnouncementModalOpen(true);
  };

  const handleOpenEditAnnouncement = (item: Announcement) => {
    setEditingAnnouncement(item);
    setAnnouncementForm({
      title: item.title,
      message: item.message,
      type: item.type,
      displayMode: item.displayMode,
      priority: item.priority,
      enabled: item.enabled,
      dismissible: item.dismissible,
      actionLabel: item.actionLabel || "",
      actionUrl: item.actionUrl || "",
      startAt: item.startAt || null,
      endAt: item.endAt || null,
    });
    setAnnouncementModalOpen(true);
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!announcementForm.title.trim()) {
      toast.error("Announcement title is required.");
      return;
    }
    if (announcementForm.title.length > 100) {
      toast.error("Announcement title cannot exceed 100 characters.");
      return;
    }
    if (!announcementForm.message.trim()) {
      toast.error("Announcement message is required.");
      return;
    }
    if (announcementForm.message.length > 500) {
      toast.error("Announcement message cannot exceed 500 characters.");
      return;
    }
    if (
      announcementForm.actionUrl &&
      !isSafeActionUrl(announcementForm.actionUrl)
    ) {
      toast.error("Action URL has a disallowed protocol (javascript:/data:).");
      return;
    }
    if (announcementForm.startAt && announcementForm.endAt) {
      if (
        new Date(announcementForm.endAt).getTime() <=
        new Date(announcementForm.startAt).getTime()
      ) {
        toast.error("Schedule end time must be after start time.");
        return;
      }
    }

    if (!user) {
      toast.error(
        "Webmaster authentication session missing. Please sign in again."
      );
      return;
    }

    setAnnouncementSaving(true);
    try {
      const idToken = await user.getIdToken();
      const payload = {
        ...(editingAnnouncement ? { id: editingAnnouncement.id } : {}),
        ...announcementForm,
      };
      const res = await fetch("/api/admin/announcements", {
        method: editingAnnouncement ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          result?.error || `Failed to save announcement (${res.status}).`
        );
      }

      toast.success(
        editingAnnouncement
          ? "Announcement updated successfully"
          : "Announcement created successfully"
      );
      setAnnouncementModalOpen(false);
      setEditingAnnouncement(null);
      setAnnouncementsError(null);
      const savedItem: Announcement | undefined = result?.announcement;
      if (savedItem && savedItem.id) {
        setAnnouncements((prev) => {
          const exists = prev.some((a) => a.id === savedItem.id);
          const next = exists
            ? prev.map((a) =>
                a.id === savedItem.id ? { ...a, ...savedItem } : a
              )
            : [savedItem, ...prev];
          return [...next].sort((a, b) => {
            const pDiff = (b.priority ?? 10) - (a.priority ?? 10);
            if (pDiff !== 0) return pDiff;
            return String(a.id).localeCompare(String(b.id));
          });
        });
      } else {
        await loadAnnouncements();
      }
    } catch (err: any) {
      console.error("Failed to save announcement:", err);
      toast.error(err?.message || "Failed to save announcement.");
    } finally {
      setAnnouncementSaving(false);
    }
  };

  const handleToggleAnnouncement = async (item: Announcement) => {
    if (!user) {
      toast.error(
        "Webmaster authentication session missing. Please sign in again."
      );
      return;
    }
    const previousItem = item;
    const newEnabled = !item.enabled;
    setAnnouncements((prev) =>
      prev.map((a) => (a.id === item.id ? { ...a, enabled: newEnabled } : a))
    );
    try {
      const idToken = await user.getIdToken();
      const res = await fetch("/api/admin/announcements", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ ...item, enabled: newEnabled }),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          result?.error ||
            `Failed to update announcement status (${res.status}).`
        );
      }
      if (result?.announcement?.id) {
        setAnnouncements((prev) =>
          prev.map((a) =>
            a.id === item.id ? { ...a, ...result.announcement } : a
          )
        );
      }
      toast.success(`Announcement ${newEnabled ? "enabled" : "disabled"}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to update announcement status");
      setAnnouncements((prev) =>
        prev.map((a) => (a.id === previousItem.id ? previousItem : a))
      );
    }
  };

  const handleDeleteAnnouncement = (item: Announcement) => {
    setDeleteConfirm({ id: item.id, type: "announcement" });
  };

  const confirmDeleteAction = async () => {
    if (!deleteConfirm) return;
    const { id, type } = deleteConfirm;
    try {
      if (type === "faq") {
        await adminDeleteFaq(user, id);
        toast.success("FAQ deleted");
        await refreshCmsAndContent();
      } else if (type === "article") {
        await adminDeleteHelpArticle(user, id);
        toast.success("Help article deleted");
        await refreshCmsAndContent();
      } else if (type === "announcement") {
        if (!user) {
          throw new Error(
            "Webmaster authentication session missing. Please sign in again."
          );
        }
        const idToken = await user.getIdToken();
        const res = await fetch(
          `/api/admin/announcements?id=${encodeURIComponent(id)}`,
          {
            method: "DELETE",
            headers: { Authorization: `Bearer ${idToken}` },
          }
        );
        const result = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(
            result?.error || `Failed to delete announcement (${res.status}).`
          );
        }
        toast.success("Announcement deleted");
        setAnnouncements((prev) => prev.filter((a) => a.id !== id));
      }
      setDeleteConfirm(null);
    } catch (err: any) {
      toast.error(err?.message || `Failed to delete ${type}`);
    }
  };

  const subTabItems: Array<{
    key: SettingsTab;
    label: string;
    icon: typeof Globe;
  }> = [
    { key: "general", label: "Branding & Info", icon: Globe },
    { key: "homepage", label: "Homepage Layout", icon: Layout },
    { key: "announcements", label: "Announcements", icon: Megaphone },
    { key: "security", label: "Security & Password", icon: Lock },
    { key: "contentManagement", label: "Content Management", icon: FileText },
    { key: "faq", label: "FAQ Management", icon: HelpCircle },
    { key: "helpArticles", label: "Help Center Article Management", icon: BookOpen },
    { key: "contactSocial", label: "Contact & Social", icon: Phone },
    { key: "seo", label: "SEO & Metadata", icon: Search },
    { key: "system", label: "System Toggles", icon: Sliders },
    { key: "filters", label: "Filter Management", icon: Filter },
    { key: "analytics", label: "Search Terms", icon: BarChart2 },
    { key: "auditLog", label: "Audit Logs", icon: History },
    { key: "cloudinary", label: "Cloudinary Media", icon: UploadCloud },
    { key: "email", label: "Email & Quotas", icon: Mail },
  ];

  return (
    <AdminShell
      title="Webmaster Control & Settings"
      subtitle="Manage branding, homepage layout, CMS pages, SEO, toggles, and audit logs."
      icon={Settings}
      activeTab="settings"
      actions={
        isSiteSettingsTab ? (
          <AdminActionButton
            variant="primary"
            icon={Save}
            loading={saving}
            onClick={() => handleSaveSettings()}
          >
            Save Global Settings
          </AdminActionButton>
        ) : undefined
      }
    >
      {/* Wrapped Navigation Sub-Tabs */}
      <AdminSubTabs activeKey={tab} onSelect={handleTabSelect} items={subTabItems} />

      {settingsError && (
        <AdminCard compact className="mb-4 border-rose-500/40 bg-rose-500/5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Failed to sync real-time settings: {settingsError}</span>
          </div>
          <AdminActionButton size="sm" variant="secondary" icon={RefreshCw} onClick={() => refreshSettings()}>
            Retry
          </AdminActionButton>
        </AdminCard>
      )}

      {loading || liveSettingsLoading ? (
        <AdminLoadingBox label="Loading webmaster settings..." />
      ) : (
        <>
          {isSiteSettingsTab && (
            <form
              onSubmit={handleSaveSettings}
              onChange={() => setHasUnsavedDraft(true)}
              className="space-y-6"
            >
              {/* TAB 1: GENERAL BRANDING */}
              {tab === "general" && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {contentCheckReport.hasWarnings && (
                    <AdminCard
                      compact
                      className="lg:col-span-2 border-amber-500/35 bg-amber-500/5 space-y-2.5"
                    >
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="space-y-1 min-w-0">
                          <p className="text-sm font-semibold text-foreground">
                            Content check (non-blocking)
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Some stored text contains claim words or legacy meta keywords. Values are not auto-edited — review below if you prefer neutral phrasing.
                          </p>
                        </div>
                      </div>
                      {contentCheckReport.findings.length > 0 && (
                        <ul className="space-y-1.5 text-xs pl-6 list-disc text-muted-foreground">
                          {contentCheckReport.findings.slice(0, 6).map((f) => (
                            <li key={`${f.field}-${f.matchedPhrase}`}>
                              <span className="font-semibold text-foreground">
                                {f.label}
                              </span>{" "}
                              matched{" "}
                              <code className="font-mono text-amber-800 dark:text-amber-300">
                                {f.matchedPhrase}
                              </code>
                              : {f.suggestedReplacement}
                            </li>
                          ))}
                        </ul>
                      )}
                      {contentCheckReport.metaKeywordsWarning && (
                        <p className="text-xs text-amber-800 dark:text-amber-300 pl-6">
                          Meta Keywords is non-empty. Modern search engines ignore meta keywords — clear it in Settings &gt; SEO to stop emitting the tag.
                        </p>
                      )}
                    </AdminCard>
                  )}
                  <AdminCard className="space-y-4">
                    <AdminCardTitle
                      icon={Globe}
                      title="Website Identity & Branding"
                    />

                    <AdminField label="Website Name">
                      <input
                        value={settings.siteName}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            siteName: e.target.value,
                          }))
                        }
                        className={ADMIN_INPUT_CLASS}
                        required
                      />
                    </AdminField>

                    <AdminField label="Header Brand Override (optional)">
                      <input
                        value={settings.headerTitle || ""}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            headerTitle: e.target.value,
                          }))
                        }
                        maxLength={120}
                        placeholder="Leave blank to display Website Name"
                        className={ADMIN_INPUT_CLASS}
                      />
                    </AdminField>

                    <AdminField label="Site Tagline">
                      <input
                        value={settings.siteTagline}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            siteTagline: e.target.value,
                          }))
                        }
                        className={ADMIN_INPUT_CLASS}
                        required
                      />
                    </AdminField>

                    <AdminField label="Site Description">
                      <textarea
                        value={settings.siteDescription || ""}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            siteDescription: e.target.value,
                          }))
                        }
                        rows={2}
                        maxLength={500}
                        placeholder="Short directory overview used as metadata fallback"
                        className={ADMIN_TEXTAREA_CLASS}
                      />
                    </AdminField>

                    <AdminField label="Search Bar Placeholder">
                      <input
                        value={settings.searchPlaceholder || ""}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            searchPlaceholder: e.target.value,
                          }))
                        }
                        maxLength={160}
                        placeholder="Search communities by keyword, category, state, district, or city..."
                        className={ADMIN_INPUT_CLASS}
                      />
                    </AdminField>

                    <AdminField label="Site Logo URL (PNG/SVG/Cloudinary)">
                      <input
                        value={settings.logoUrl || ""}
                        onChange={(e) => {
                          setHasUnsavedDraft(true);
                          setSettings((s) => ({
                            ...s,
                            logoUrl: e.target.value,
                          }));
                        }}
                        placeholder="https://cloudinary.com/.../logo.png"
                        className={ADMIN_INPUT_MONO_CLASS}
                      />
                    </AdminField>

                    <AdminField label="Favicon URL (.ico / .png)">
                      <input
                        value={settings.faviconUrl || ""}
                        onChange={(e) => {
                          setHasUnsavedDraft(true);
                          setSettings((s) => ({
                            ...s,
                            faviconUrl: e.target.value,
                          }));
                        }}
                        placeholder="https://yourdomain.com/favicon.ico"
                        className={ADMIN_INPUT_MONO_CLASS}
                      />
                    </AdminField>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <AdminField label="Website Theme">
                        <div className="space-y-2">
                          <select
                            value={settings.themePolicy?.mode ?? "system"}
                            onChange={(e) => {
                              const nextMode = e.target.value as "system" | "light" | "dark";
                              setHasUnsavedDraft(true);
                              setSettings((s) => ({
                                ...s,
                                themePolicy: {
                                  mode: nextMode,
                                  locked: Boolean(s.themePolicy?.locked),
                                },
                              }));
                            }}
                            className={ADMIN_SELECT_CLASS}
                          >
                            <option value="system">System Preference</option>
                            <option value="light">Light Theme</option>
                            <option value="dark">Dark Theme</option>
                          </select>
                          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none min-h-9">
                            <input
                              type="checkbox"
                              checked={Boolean(settings.themePolicy?.locked)}
                              onChange={(e) => {
                                const nextLocked = e.target.checked;
                                setHasUnsavedDraft(true);
                                setSettings((s) => ({
                                  ...s,
                                  themePolicy: {
                                    mode: s.themePolicy?.mode ?? "system",
                                    locked: nextLocked,
                                  },
                                }));
                              }}
                              className="h-4 w-4 rounded border-border accent-primary"
                            />
                            <span>Lock theme (prevent visitors from toggling)</span>
                          </label>
                        </div>
                      </AdminField>

                      <AdminField label="Primary Brand Color">
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            aria-label="Primary Brand Color Picker"
                            value={/^#[0-9a-fA-F]{6}$/.test(settings.primaryColor || "") ? settings.primaryColor : DEFAULT_SITE_SETTINGS.primaryColor}
                            onChange={(e) => {
                              setHasUnsavedDraft(true);
                              setSettings((s) => ({
                                ...s,
                                primaryColor: e.target.value,
                              }));
                            }}
                            className="h-10 w-12 rounded-lg border border-border bg-background p-1 cursor-pointer shrink-0"
                          />
                          <input
                            value={settings.primaryColor || DEFAULT_SITE_SETTINGS.primaryColor}
                            onChange={(e) => {
                              setHasUnsavedDraft(true);
                              setSettings((s) => ({
                                ...s,
                                primaryColor: e.target.value,
                              }));
                            }}
                            maxLength={7}
                            placeholder={DEFAULT_SITE_SETTINGS.primaryColor}
                            className={ADMIN_INPUT_MONO_CLASS}
                          />
                          <AdminActionButton
                            variant="subtle"
                            size="sm"
                            onClick={() => {
                              setHasUnsavedDraft(true);
                              setSettings((s) => ({
                                ...s,
                                primaryColor: DEFAULT_SITE_SETTINGS.primaryColor,
                              }));
                            }}
                            title={`Reset to default ${DEFAULT_SITE_SETTINGS.primaryColor}`}
                          >
                            Reset
                          </AdminActionButton>
                        </div>
                      </AdminField>
                    </div>
                  </AdminCard>

                  <AdminCard className="space-y-4">
                    <AdminCardTitle
                      icon={Sparkles}
                      title="Hero Banner & Footer Content"
                    />

                    <AdminField label="Homepage Hero Title">
                      <input
                        value={settings.heroTitle}
                        onChange={(e) => {
                          setHasUnsavedDraft(true);
                          setSettings((s) => ({
                            ...s,
                            heroTitle: e.target.value,
                          }));
                        }}
                        className={ADMIN_INPUT_CLASS}
                      />
                    </AdminField>

                    <AdminField label="Homepage Hero Subtitle">
                      <textarea
                        value={settings.heroSubtitle}
                        onChange={(e) => {
                          setHasUnsavedDraft(true);
                          setSettings((s) => ({
                            ...s,
                            heroSubtitle: e.target.value,
                          }));
                        }}
                        rows={3}
                        className={ADMIN_TEXTAREA_CLASS}
                      />
                    </AdminField>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <AdminField label="Hero CTA Button Text">
                        <input
                          value={settings.heroButtonText}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              heroButtonText: e.target.value,
                            }))
                          }
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>
                      <AdminField label="Hero CTA Link">
                        <input
                          value={settings.heroButtonLink}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              heroButtonLink: e.target.value,
                            }))
                          }
                          className={ADMIN_INPUT_MONO_CLASS}
                        />
                      </AdminField>
                    </div>

                    <AdminField label="Footer Description">
                      <textarea
                        value={settings.footerDescription}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            footerDescription: e.target.value,
                          }))
                        }
                        rows={3}
                        className={ADMIN_TEXTAREA_CLASS}
                      />
                    </AdminField>

                    <AdminField label="Copyright Notice">
                      <input
                        value={settings.copyrightText}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            copyrightText: e.target.value,
                          }))
                        }
                        className={ADMIN_INPUT_CLASS}
                      />
                    </AdminField>

                    <div className="pt-4 border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-semibold text-foreground">
                          Master Toggles &amp; Maintenance Reset
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Jump directly to feature switches, submission modes, or factory settings recovery.
                        </p>
                      </div>
                      <AdminActionButton
                        type="button"
                        variant="secondary"
                        size="sm"
                        icon={Sliders}
                        onClick={() => handleTabSelect("system")}
                      >
                        Open System Toggles &amp; Maintenance
                      </AdminActionButton>
                    </div>
                  </AdminCard>
                </div>
              )}

              {/* TAB 2: HOMEPAGE SECTIONS */}
              {tab === "homepage" && (
                <AdminCard className="space-y-6">
                  <AdminCardTitle
                    icon={Layout}
                    title="Homepage Section Controls"
                    helper="Enable or disable individual sections on the LinkCloud homepage."
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <ToggleCard
                      title="Hero Search Section"
                      description="Main banner with search input & platform filters"
                      enabled={settings.heroSectionEnabled}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          heroSectionEnabled: !s.heroSectionEnabled,
                        }))
                      }
                    />
                    <ToggleCard
                      title="Featured Groups"
                      description="Promoted groups pinned to homepage top"
                      enabled={settings.featuredGroupsEnabled}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          featuredGroupsEnabled: !s.featuredGroupsEnabled,
                        }))
                      }
                    />
                    <ToggleCard
                      title="Latest Groups"
                      description="Recently submitted & approved communities"
                      enabled={settings.latestGroupsEnabled}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          latestGroupsEnabled: !s.latestGroupsEnabled,
                        }))
                      }
                    />
                    <ToggleCard
                      title="Popular Groups"
                      description="Most viewed and joined groups"
                      enabled={settings.popularGroupsEnabled}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          popularGroupsEnabled: !s.popularGroupsEnabled,
                        }))
                      }
                    />
                    <ToggleCard
                      title="Popular Categories"
                      description="Grid of top group taxonomy categories"
                      enabled={settings.popularCategoriesEnabled}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          popularCategoriesEnabled:
                            !s.popularCategoriesEnabled,
                        }))
                      }
                    />
                    <ToggleCard
                      title="Popular Platforms"
                      description="WhatsApp, Telegram, Discord, Facebook badges"
                      enabled={settings.popularPlatformsEnabled}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          popularPlatformsEnabled: !s.popularPlatformsEnabled,
                        }))
                      }
                    />
                    <ToggleCard
                      title="Live Statistics counter"
                      description="Total visitors, group counts & member stats"
                      enabled={settings.statisticsSectionEnabled}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          statisticsSectionEnabled:
                            !s.statisticsSectionEnabled,
                        }))
                      }
                    />
                    <ToggleCard
                      title="Homepage FAQ Accordion"
                      description="Quick answer drawer for common visitor questions"
                      enabled={settings.faqSectionEnabled}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          faqSectionEnabled: !s.faqSectionEnabled,
                        }))
                      }
                    />
                    <ToggleCard
                      title="Global Site Footer"
                      description="Show footer links, socials, and copyright bar"
                      enabled={settings.footerEnabled !== false}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          footerEnabled: s.footerEnabled === false,
                        }))
                      }
                    />
                  </div>
                </AdminCard>
              )}

              {/* TAB: CONTACT & SOCIAL */}
              {tab === "contactSocial" && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <AdminCard className="space-y-4">
                      <AdminCardTitle
                        icon={Phone}
                        title="Website Contact Details & Address"
                      />

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <AdminField label="Official Contact Email">
                          <input
                            type="email"
                            value={settings.officialContactEmail || ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                officialContactEmail: e.target.value,
                              }))
                            }
                            placeholder="contact@yourdomain.com (blank if unused)"
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                        <AdminField label="Support Email">
                          <input
                            type="email"
                            value={settings.supportEmail || ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                supportEmail: e.target.value,
                              }))
                            }
                            placeholder="support@yourdomain.com (blank if unused)"
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <AdminField label="Phone / Support Mobile">
                          <PhoneInput
                            tone="admin"
                            value={settings.supportMobile || ""}
                            onChange={(val) =>
                              setSettings((s) => ({
                                ...s,
                                supportMobile: val,
                              }))
                            }
                            placeholder="Enter 10-digit number (blank if unused)"
                          />
                        </AdminField>
                        <AdminField label="WhatsApp Contact Number">
                          <PhoneInput
                            tone="admin"
                            value={settings.whatsappContactNumber || ""}
                            onChange={(val) =>
                              setSettings((s) => ({
                                ...s,
                                whatsappContactNumber: val,
                              }))
                            }
                            placeholder="Enter 10-digit number (blank if unused)"
                          />
                        </AdminField>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <AdminField label="Official Website URL">
                          <input
                            value={settings.officialWebsiteUrl || ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                officialWebsiteUrl: e.target.value,
                              }))
                            }
                            placeholder="https://community-link-hub.pages.dev"
                            className={ADMIN_INPUT_MONO_CLASS}
                          />
                        </AdminField>
                        <AdminField label="Office Working Hours">
                          <input
                            value={settings.officeHours || ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                officeHours: e.target.value,
                              }))
                            }
                            placeholder="e.g. Mon – Sat, 10 AM to 6 PM IST"
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                      </div>

                      <AdminField label="Street / Office Address">
                        <textarea
                          value={settings.businessAddress || ""}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              businessAddress: e.target.value,
                            }))
                          }
                          rows={2}
                          placeholder="Building, street, or office suite (leave blank if unused)"
                          className={ADMIN_TEXTAREA_CLASS}
                        />
                      </AdminField>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <AdminField label="City">
                          <input
                            value={settings.city || ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                city: e.target.value,
                              }))
                            }
                            placeholder="City"
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                        <AdminField label="District">
                          <input
                            value={settings.district || ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                district: e.target.value,
                              }))
                            }
                            placeholder="District"
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                        <AdminField label="State">
                          <input
                            value={settings.state || ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                state: e.target.value,
                              }))
                            }
                            placeholder="State"
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                        <AdminField label="PIN / Postal Code">
                          <input
                            value={settings.pinCode || ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                pinCode: e.target.value,
                              }))
                            }
                            placeholder="e.g. 110001"
                            maxLength={12}
                            className={ADMIN_INPUT_MONO_CLASS}
                          />
                        </AdminField>
                        <AdminField
                          label="Country"
                          className="col-span-2"
                        >
                          <input
                            value={settings.country ?? ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                country: e.target.value,
                              }))
                            }
                            placeholder="India"
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                      </div>
                    </AdminCard>

                    {/* Social Media Channels */}
                    <AdminCard className="space-y-4">
                      <AdminCardTitle
                        icon={Share2}
                        title="Official Social Handles & Channels"
                        helper="Icons render across Footer, Contact, About, and JSON-LD sameAs only when the master switch AND channel toggle are ON and the URL is a valid https:// link for that platform."
                      />

                      <ToggleCard
                        title="Show Official Channels Block"
                        description="Master switch for Official Channels across Footer, Contact, About, and SEO schema."
                        enabled={settings.officialChannelsEnabled !== false}
                        onToggle={() => {
                          setHasUnsavedDraft(true);
                          setSettings((s) => ({
                            ...s,
                            officialChannelsEnabled:
                              s.officialChannelsEnabled === false,
                          }));
                        }}
                      />

                      <div className="space-y-3">
                        {OFFICIAL_CHANNELS.map((ch) => {
                          const visMap = normalizeOfficialChannelsVisibility(
                            settings.officialChannelsVisibility
                          );
                          const isEnabled = visMap[ch.key] !== false;
                          const rawVal = String(settings[ch.settingsKey] || "");
                          const check = rawVal.trim()
                            ? validateOfficialChannelUrl(ch.key, rawVal)
                            : null;
                          return (
                            <div
                              key={ch.key}
                              className="rounded-xl border border-border/70 bg-background/40 p-3 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-foreground">
                                  {ch.label}
                                </span>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={isEnabled}
                                  aria-label={`Show ${ch.label} channel`}
                                  onClick={() => {
                                    setHasUnsavedDraft(true);
                                    setSettings((s) => ({
                                      ...s,
                                      officialChannelsVisibility: {
                                        ...DEFAULT_OFFICIAL_CHANNELS_VISIBILITY,
                                        ...normalizeOfficialChannelsVisibility(
                                          s.officialChannelsVisibility
                                        ),
                                        [ch.key]: !isEnabled,
                                      },
                                    }));
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                    isEnabled
                                      ? "bg-primary/10 text-primary border-primary/30"
                                      : "bg-muted text-muted-foreground border-border"
                                  }`}
                                >
                                  {isEnabled ? "Shown" : "Hidden"}
                                </button>
                              </div>
                              <SocialInput
                                label={ch.inputLabel}
                                value={rawVal}
                                onChange={(val) => {
                                  setHasUnsavedDraft(true);
                                  setSettings((s) => ({
                                    ...s,
                                    [ch.settingsKey]: val,
                                  }));
                                }}
                              />
                              {check && !check.valid && (
                                <p className="text-[11px] text-destructive font-medium">
                                  {check.error}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Live Public Preview
                        </p>
                        <OfficialChannelsBlock
                          settings={settings}
                          heading=""
                          showLabels
                          variant="preview"
                        />
                        {OFFICIAL_CHANNELS.every((ch) => {
                          if (settings.officialChannelsEnabled === false) return true;
                          const vis = normalizeOfficialChannelsVisibility(
                            settings.officialChannelsVisibility
                          );
                          if (vis[ch.key] === false) return true;
                          const raw = String(settings[ch.settingsKey] || "");
                          return !validateOfficialChannelUrl(ch.key, raw).valid;
                        }) && (
                          <p className="text-xs text-muted-foreground">
                            No channels currently visible — the Official Channels block is completely hidden publicly.
                          </p>
                        )}
                      </div>
                    </AdminCard>
                  </div>

                  {/* 8 Contact Visibility Switches */}
                  <AdminCard className="space-y-4">
                    <AdminCardTitle
                      icon={Eye}
                      title="Contact Information Visibility Switches"
                      helper="Control individually where and which public contact details appear across the website without deleting saved values."
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <ToggleCard
                        title="Complete Contact Section"
                        description="Master switch for public contact info blocks"
                        enabled={settings.showCompleteContactSection !== false}
                        onToggle={() =>
                          setSettings((s) => ({
                            ...s,
                            showCompleteContactSection:
                              s.showCompleteContactSection === false,
                          }))
                        }
                      />
                      <ToggleCard
                        title="Show on Contact Page"
                        description="Display contact cards on /contact"
                        enabled={settings.showContactOnContactPage !== false}
                        onToggle={() =>
                          setSettings((s) => ({
                            ...s,
                            showContactOnContactPage:
                              s.showContactOnContactPage === false,
                          }))
                        }
                      />
                      <ToggleCard
                        title="Show in Site Footer"
                        description="Display contact details in footer brand bar"
                        enabled={settings.showContactInFooter !== false}
                        onToggle={() =>
                          setSettings((s) => ({
                            ...s,
                            showContactInFooter: s.showContactInFooter === false,
                          }))
                        }
                      />
                      <ToggleCard
                        title="Show Contact Email"
                        description="Reveal official contact email publicly"
                        enabled={settings.showContactEmail !== false}
                        onToggle={() =>
                          setSettings((s) => ({
                            ...s,
                            showContactEmail: s.showContactEmail === false,
                          }))
                        }
                      />
                      <ToggleCard
                        title="Show Support Email"
                        description="Reveal support email publicly"
                        enabled={settings.showSupportEmail !== false}
                        onToggle={() =>
                          setSettings((s) => ({
                            ...s,
                            showSupportEmail: s.showSupportEmail === false,
                          }))
                        }
                      />
                      <ToggleCard
                        title="Show Phone Number"
                        description="Reveal support mobile helpline"
                        enabled={settings.showPhoneNumber !== false}
                        onToggle={() =>
                          setSettings((s) => ({
                            ...s,
                            showPhoneNumber: s.showPhoneNumber === false,
                          }))
                        }
                      />
                      <ToggleCard
                        title="Show WhatsApp Contact"
                        description="Reveal WhatsApp support number"
                        enabled={settings.showWhatsAppContact !== false}
                        onToggle={() =>
                          setSettings((s) => ({
                            ...s,
                            showWhatsAppContact: s.showWhatsAppContact === false,
                          }))
                        }
                      />
                      <ToggleCard
                        title="Show Office Address"
                        description="Reveal formatted address & location"
                        enabled={settings.showAddress !== false}
                        onToggle={() =>
                          setSettings((s) => ({
                            ...s,
                            showAddress: s.showAddress === false,
                          }))
                        }
                      />
                      <ToggleCard
                        title="Show Official Website"
                        description="Reveal official website link in Contact & Footer"
                        enabled={settings.showOfficialWebsite !== false}
                        onToggle={() =>
                          setSettings((s) => ({
                            ...s,
                            showOfficialWebsite: s.showOfficialWebsite === false,
                          }))
                        }
                      />
                      <ToggleCard
                        title="Show Office Hours"
                        description="Reveal desk working hours in Contact & Footer"
                        enabled={settings.showOfficeHours !== false}
                        onToggle={() =>
                          setSettings((s) => ({
                            ...s,
                            showOfficeHours: s.showOfficeHours === false,
                          }))
                        }
                      />
                    </div>
                  </AdminCard>

                  {/* Live Public Contact & Address Preview + Warning Callout */}
                  {(() => {
                    const preview = analyzeContactPreview(settings);
                    const hasWarnings =
                      preview.placeholderWarnings.length > 0 ||
                      preview.countryOnlyWarning ||
                      preview.visibilityWarnings.length > 0;
                    return (
                      <AdminCard className="space-y-4">
                        <AdminCardTitle
                          icon={MapPin}
                          title="Public Contact & Address Preview"
                          helper="Live preview of what visitors see in the public Footer and /contact page after saving."
                        />

                        {hasWarnings && (
                          <div className="p-3.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs space-y-1.5">
                            <p className="font-semibold text-amber-500 flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                              Fields Hidden or Incomplete on Public Pages
                            </p>
                            <ul className="list-disc pl-5 space-y-1 text-foreground/90">
                              {preview.placeholderWarnings.map((w) => (
                                <li key={w.field}>
                                  <span className="font-medium">{w.label}:</span> {w.reason}
                                </li>
                              ))}
                              {preview.countryOnlyWarning && (
                                <li>
                                  <span className="font-medium">Office Address:</span> Only Country (
                                  {settings.country}) is set. Add a street, city, district, state, or PIN code so the address displays publicly.
                                </li>
                              )}
                              {preview.visibilityWarnings.map((msg, i) => (
                                <li key={i}>{msg}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="p-4 rounded-lg border border-border bg-background/60 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                Site Footer Output
                              </p>
                              <AdminBadge
                                variant={
                                  preview.footerVisible && preview.footerItems.length > 0
                                    ? "success"
                                    : "neutral"
                                }
                              >
                                {preview.footerVisible
                                  ? `${preview.footerItems.length} item${preview.footerItems.length === 1 ? "" : "s"}`
                                  : "Hidden"}
                              </AdminBadge>
                            </div>
                            {preview.footerItems.length > 0 ? (
                              <ul className="space-y-1.5 text-xs">
                                {preview.footerItems.map((item) => (
                                  <li key={item.label} className="flex items-start gap-2">
                                    <span className="text-muted-foreground font-medium min-w-[84px]">
                                      {item.label}:
                                    </span>
                                    <span className="text-foreground break-words">{item.value}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-xs text-muted-foreground">
                                No contact details will render in the Footer.
                              </p>
                            )}
                          </div>

                          <div className="p-4 rounded-lg border border-border bg-background/60 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                /contact Page Output
                              </p>
                              <AdminBadge
                                variant={
                                  preview.contactPageVisible && preview.contactPageItems.length > 0
                                    ? "success"
                                    : "neutral"
                                }
                              >
                                {preview.contactPageVisible
                                  ? `${preview.contactPageItems.length} card${preview.contactPageItems.length === 1 ? "" : "s"}`
                                  : "Hidden"}
                              </AdminBadge>
                            </div>
                            {preview.contactPageItems.length > 0 ? (
                              <ul className="space-y-1.5 text-xs">
                                {preview.contactPageItems.map((item) => (
                                  <li key={item.label} className="flex items-start gap-2">
                                    <span className="text-muted-foreground font-medium min-w-[84px]">
                                      {item.label}:
                                    </span>
                                    <span className="text-foreground break-words">{item.value}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-xs text-muted-foreground">
                                No contact cards will render on the /contact page.
                              </p>
                            )}
                          </div>
                        </div>
                      </AdminCard>
                    );
                  })()}
                </div>
              )}

              {/* TAB 7: GLOBAL SEO MANAGEMENT */}
              {tab === "seo" && (
                <div className="space-y-6">
                  <AdminCard
                    compact
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                        <Globe className="w-4 h-4 text-primary" /> Global
                        Website SEO Defaults vs. Per-Page CMS SEO
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Configure sitewide defaults, canonical domain origin,
                        social fallback tags, and global WebSite JSON-LD here. To
                        edit per-page SEO &amp;{" "}
                        <code className="font-mono text-foreground">noindex</code>{" "}
                        for individual public pages, use the dedicated CMS tabs.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <AdminActionButton
                        variant="secondary"
                        size="sm"
                        onClick={() => openContentManagement("aboutHelp")}
                      >
                        About &amp; Help SEO
                      </AdminActionButton>
                      <AdminActionButton
                        variant="secondary"
                        size="sm"
                        onClick={() => openContentManagement("supportGrievance")}
                      >
                        Support &amp; Grievance SEO
                      </AdminActionButton>
                      <AdminActionButton
                        variant="secondary"
                        size="sm"
                        onClick={() => openContentManagement("legal")}
                      >
                        Legal Pages SEO
                      </AdminActionButton>
                    </div>
                  </AdminCard>

                  {contentCheckReport.hasWarnings && (
                    <AdminCard
                      compact
                      className="border-amber-500/35 bg-amber-500/5 space-y-2.5"
                    >
                      <div className="flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="space-y-1 min-w-0">
                          <p className="text-sm font-semibold text-foreground">
                            Content check (non-blocking)
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Review stored copy for unverifiable claims or legacy meta keywords. Nothing is changed automatically.
                          </p>
                        </div>
                      </div>
                      {contentCheckReport.findings.length > 0 && (
                        <ul className="space-y-1.5 text-xs pl-6 list-disc text-muted-foreground">
                          {contentCheckReport.findings.map((f) => (
                            <li key={`${f.field}-${f.matchedPhrase}`}>
                              <span className="font-semibold text-foreground">
                                {f.label}
                              </span>{" "}
                              ({f.snippet}) — matched{" "}
                              <code className="font-mono text-amber-800 dark:text-amber-300">
                                {f.matchedPhrase}
                              </code>
                              . Suggestion: {f.suggestedReplacement}
                            </li>
                          ))}
                        </ul>
                      )}
                      {contentCheckReport.metaKeywordsWarning && (
                        <p className="text-xs text-amber-800 dark:text-amber-300 pl-6">
                          Meta Keywords is non-empty. Leaving it empty stops LinkCloud from emitting{" "}
                          <code className="font-mono">&lt;meta name=&quot;keywords&quot;&gt;</code>.
                        </p>
                      )}
                    </AdminCard>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <AdminCard className="space-y-4">
                      <AdminCardTitle
                        icon={Search}
                        title="Global Meta Tags & Open Graph Defaults"
                      />

                      <AdminField label="Website Default Meta Title">
                        <input
                          value={settings.metaTitle || ""}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              metaTitle: e.target.value,
                            }))
                          }
                          maxLength={200}
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>

                      <AdminField label="Website Default Meta Description">
                        <textarea
                          value={settings.metaDescription || ""}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              metaDescription: e.target.value,
                            }))
                          }
                          maxLength={500}
                          rows={3}
                          className={ADMIN_TEXTAREA_CLASS}
                        />
                      </AdminField>

                      <AdminField label="Meta Keywords (comma separated)">
                        <input
                          value={settings.metaKeywords || ""}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              metaKeywords: e.target.value,
                            }))
                          }
                          maxLength={500}
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>

                      <AdminField label="Canonical URL Base (Origin)">
                        <input
                          value={settings.canonicalUrl || ""}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              canonicalUrl: e.target.value,
                            }))
                          }
                          placeholder={OFFICIAL_CANONICAL_ORIGIN}
                          className={ADMIN_INPUT_MONO_CLASS}
                        />
                        {isUnverifiedLegacyDomain(settings.canonicalUrl) && (
                          <div className="mt-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 space-y-2">
                            <p className="font-semibold flex items-center gap-1.5">
                              <AlertTriangle className="w-4 h-4 shrink-0" />
                              <span>
                                linkcloud.in DNS is inactive — active SEO
                                canonical automatically resolves to{" "}
                                <span className="font-mono">
                                  {OFFICIAL_CANONICAL_ORIGIN}
                                </span>
                              </span>
                            </p>
                            <AdminActionButton
                              variant="warning-ghost"
                              size="sm"
                              onClick={() =>
                                setSettings((s) => ({
                                  ...s,
                                  canonicalUrl: OFFICIAL_CANONICAL_ORIGIN,
                                }))
                              }
                            >
                              Use {OFFICIAL_CANONICAL_ORIGIN} in Form
                            </AdminActionButton>
                          </div>
                        )}
                      </AdminField>

                      <AdminField label="Google Search Console Verification Token">
                        <input
                          value={settings.googleSiteVerification || ""}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              googleSiteVerification: e.target.value,
                            }))
                          }
                          placeholder="Paste verification content token or full meta tag"
                          maxLength={200}
                          className={ADMIN_INPUT_MONO_CLASS}
                        />
                        {(() => {
                          const localSaved = Boolean(settings.googleSiteVerification?.trim());
                          const maskedSaved = maskVerificationToken(settings.googleSiteVerification);
                          const serverVerify =
                            readiness?.verification ||
                            evaluateVerificationReadiness({
                              settingsToken: settings.googleSiteVerification,
                              envToken: "",
                            });
                          const effectiveEmits = localSaved || serverVerify.edgeEmits;
                          const effectiveSource = localSaved
                            ? "settings"
                            : serverVerify.source;
                          return (
                            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <AdminBadge variant={localSaved ? "success" : "neutral"}>
                                {localSaved
                                  ? `Saved (${maskedSaved})`
                                  : "Not saved in Settings"}
                              </AdminBadge>
                              <AdminBadge variant={effectiveEmits ? "primary" : "warning"}>
                                {effectiveEmits
                                  ? `Edge emits tag (source: ${effectiveSource})`
                                  : "Edge does not emit tag yet"}
                              </AdminBadge>
                            </div>
                          );
                        })()}
                      </AdminField>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border">
                        <AdminField label="Default Open Graph Title">
                          <input
                            value={settings.ogTitle || ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                ogTitle: e.target.value,
                              }))
                            }
                            maxLength={200}
                            placeholder="Homepage / fallback og:title"
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                        <AdminField label="Default Twitter Card Title">
                          <input
                            value={settings.twitterCardTitle || ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                twitterCardTitle: e.target.value,
                              }))
                            }
                            maxLength={200}
                            placeholder="Fallback twitter:title"
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                      </div>

                      <AdminField label="Default Open Graph Description">
                        <textarea
                          value={settings.ogDescription || ""}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              ogDescription: e.target.value,
                            }))
                          }
                          maxLength={500}
                          rows={2}
                          placeholder="Fallback og:description when a route does not specify one"
                          className={ADMIN_TEXTAREA_CLASS}
                        />
                      </AdminField>

                      <AdminField label="Default Twitter Card Description">
                        <textarea
                          value={settings.twitterCardDescription || ""}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              twitterCardDescription: e.target.value,
                            }))
                          }
                          maxLength={500}
                          rows={2}
                          placeholder="Fallback twitter:description"
                          className={ADMIN_TEXTAREA_CLASS}
                        />
                      </AdminField>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <AdminField label="Open Graph Banner Image URL">
                          <input
                            value={settings.ogImage || ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                ogImage: e.target.value,
                              }))
                            }
                            placeholder="https://... or /og-banner.png"
                            className={ADMIN_INPUT_MONO_CLASS}
                          />
                        </AdminField>
                        <AdminField label="Twitter Card Image URL">
                          <input
                            value={settings.twitterCardImage || ""}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                twitterCardImage: e.target.value,
                              }))
                            }
                            placeholder="https://... or /twitter-card.png"
                            className={ADMIN_INPUT_MONO_CLASS}
                          />
                        </AdminField>
                      </div>
                    </AdminCard>

                    {/* Schema Markup & Crawler Info */}
                    <AdminCard className="space-y-4">
                      <AdminCardTitle
                        icon={Code2}
                        title="Global Schema Markup & Static Crawler Info"
                      />

                      <p className="text-xs text-muted-foreground bg-muted/30 p-3 rounded-xl border border-border leading-relaxed">
                        Global JSON-LD updates the live runtime{" "}
                        <code className="font-mono text-foreground">
                          &lt;head&gt;
                        </code>{" "}
                        structured data tag immediately. Static{" "}
                        <code className="font-mono text-foreground">
                          /robots.txt
                        </code>{" "}
                        stays reliably reachable (200 OK), while{" "}
                        <code className="font-mono text-foreground">
                          /sitemap.xml
                        </code>{" "}
                        and meta robots tags automatically reflect your
                        Canonical Origin, indexing switch, and published public
                        CMS/group pages.
                      </p>

                      <ToggleCard
                        title="Allow Search Engine Indexing"
                        description="Enable crawling & indexing across sitemap.xml and page meta robots tags"
                        enabled={settings.allowIndexing !== false}
                        onToggle={() =>
                          setSettings((s) => ({
                            ...s,
                            allowIndexing: s.allowIndexing === false,
                          }))
                        }
                      />

                      <AdminField label="Global WebSite Structured Data (JSON-LD)">
                        <textarea
                          value={settings.structuredDataJson || ""}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              structuredDataJson: e.target.value,
                            }))
                          }
                          rows={10}
                          className={ADMIN_TEXTAREA_MONO_CLASS}
                        />
                      </AdminField>
                    </AdminCard>
                  </div>
                </div>
              )}

              {/* TAB 8: SYSTEM SETTINGS */}
              {tab === "system" && (
                <AdminCard className="space-y-6">
                  <AdminCardTitle
                    icon={Sliders}
                    title="Feature Modules & Global Master Switches"
                    helper="Enable or disable platform functionalities instantly across the site."
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <ToggleCard
                      title="User Registration"
                      description="Allow new visitors to register accounts"
                      enabled={settings.userRegistrationEnabled}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          userRegistrationEnabled: !s.userRegistrationEnabled,
                        }))
                      }
                    />
                    <ToggleCard
                      title="Google OAuth Login"
                      description="Enable one-click Google Sign-In"
                      enabled={settings.googleLoginEnabled}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          googleLoginEnabled: !s.googleLoginEnabled,
                        }))
                      }
                    />
                    <ToggleCard
                      title="Email & Password Login"
                      description="Allow standard email login form"
                      enabled={settings.emailLoginEnabled}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          emailLoginEnabled: !s.emailLoginEnabled,
                        }))
                      }
                    />
                    <ToggleCard
                      title="Mobile OTP Login"
                      description="Allow SMS phone number verification"
                      enabled={settings.mobileOtpLoginEnabled}
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          mobileOtpLoginEnabled: !s.mobileOtpLoginEnabled,
                        }))
                      }
                    />
                    {(() => {
                      const activeSubmissionMode = resolveSubmissionMode(settings);
                      const blockedList = normalizeBlockedSubmissionEmails(
                        settings.blockedSubmissionEmails
                      );
                      const modeOptions: Array<{
                        value: SubmissionMode;
                        label: string;
                        helper: string;
                      }> = [
                        {
                          value: "closed",
                          label: "Closed",
                          helper:
                            "Hides all Submit links and pauses user submissions.",
                        },
                        {
                          value: "signin",
                          label: "Sign-in required",
                          helper:
                            "Signed-in active members may submit; guests redirect to login.",
                        },
                        {
                          value: "public",
                          label: "Open to public visitors",
                          helper:
                            "Anyone can submit with Name, Email, consent, and pending review.",
                        },
                      ];

                      const activeModeMeta =
                        modeOptions.find(
                          (o) => o.value === activeSubmissionMode
                        ) || modeOptions[1];

                      const handleSelectSubmissionMode = (
                        targetMode: SubmissionMode
                      ) => {
                        if (targetMode === activeSubmissionMode) return;
                        if (targetMode === "public" && !turnstileConfigured) {
                          toast.error(
                            "Public visitor submissions require Cloudflare Turnstile CAPTCHA configuration before activation."
                          );
                          return;
                        }
                        if (targetMode === "closed" || targetMode === "public") {
                          setPendingSubmissionModeConfirm(targetMode);
                          return;
                        }
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          submissionMode: targetMode,
                        }));
                      };

                      const handleAddBlockedEntries = () => {
                        const incoming = normalizeBlockedSubmissionEmails(
                          blockedEmailInput
                        );
                        if (incoming.length === 0) {
                          toast.error(
                            "Enter a valid email (user@domain.com) or domain (tempmail.com)."
                          );
                          return;
                        }
                        const merged = normalizeBlockedSubmissionEmails([
                          ...blockedList,
                          ...incoming,
                        ]);
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          blockedSubmissionEmails: merged,
                        }));
                        setBlockedEmailInput("");
                      };

                      const handleRemoveBlockedEntry = (target: string) => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          blockedSubmissionEmails: blockedList.filter(
                            (item) => item !== target
                          ),
                        }));
                      };

                      return (
                        <div className="col-span-full space-y-4">
                          {/* Server Readiness Checklist (booleans only) */}
                          <div id="environment-readiness-checklist" className="scroll-mt-24">
                          <AdminCard className="p-4 sm:p-5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <h4 className="text-sm font-semibold text-foreground">
                                  Environment Readiness Checklist
                                </h4>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                  Server binding presence checks (boolean status only — no secrets are ever returned).
                                </p>
                              </div>
                              {readinessLoading && (
                                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking...
                                </span>
                              )}
                            </div>

                            {readiness?.providerHealth?.state === "provider_blocked" && (
                              <div
                                role="alert"
                                className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-200"
                              >
                                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                                <div className="space-y-0.5">
                                  <p className="font-semibold">
                                    Email provider blocked ({readiness.providerHealth.provider.toUpperCase()} — provider_blocked)
                                  </p>
                                  <p className="text-rose-800 dark:text-rose-300 leading-relaxed">
                                    {readiness.providerHealth.reason || "Provider rejected requests with an auth or block error."} Contact the provider&apos;s support, or switch provider; Firebase verify and reset emails are not affected.
                                  </p>
                                </div>
                              </div>
                            )}

                            {readiness ? (
                              <div className="space-y-3">
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                                  {[
                                    {
                                      label: "Turnstile CAPTCHA",
                                      ok: readiness.turnstile.ready,
                                      detail: readiness.turnstile.ready
                                        ? "Site Key & Secret Key configured"
                                        : `Missing: ${!readiness.turnstile.siteKeyConfigured ? "Site Key" : ""}${
                                            !readiness.turnstile.siteKeyConfigured && !readiness.turnstile.secretKeyConfigured ? " & " : ""
                                          }${!readiness.turnstile.secretKeyConfigured ? "Secret Key" : ""}`,
                                    },
                                    {
                                      label: "Firebase Service Account",
                                      ok: readiness.auth.serviceAccountConfigured,
                                      detail: readiness.auth.serviceAccountConfigured
                                        ? "Service account JSON valid"
                                        : "FIREBASE_SERVICE_ACCOUNT_KEY missing",
                                    },
                                    {
                                      label: "Email (Resend / Mailjet)",
                                      ok: readiness.email.resendReady || readiness.email.mailjetReady,
                                      detail: [
                                        readiness.email.resendReady ? "Resend configured" : "Resend unset",
                                        readiness.email.mailjetReady ? "Mailjet configured" : "Mailjet unset",
                                      ].join(" · "),
                                    },
                                    {
                                      label: "Sender Domain Health",
                                      ok:
                                        !readiness.email.resendFromIsFreeMail &&
                                        !readiness.email.resendFromIsSandbox &&
                                        !readiness.email.mailjetFromIsFreeMail &&
                                        (readiness.email.resendFromConfigured || readiness.email.mailjetFromConfigured),
                                      detail:
                                        readiness.email.resendFromIsSandbox
                                          ? "Resend sandbox sender (resend.dev) limits external recipients"
                                          : readiness.email.resendFromIsFreeMail || readiness.email.mailjetFromIsFreeMail
                                          ? "Free-mail sender domain harms deliverability"
                                          : readiness.email.resendFromConfigured || readiness.email.mailjetFromConfigured
                                          ? "Custom verified sender domain"
                                          : "No custom FROM email set",
                                    },
                                    {
                                      label: "Webhook Secrets",
                                      ok:
                                        readiness.email.resendWebhookSecretConfigured ||
                                        readiness.email.mailjetWebhookSecretConfigured,
                                      detail: [
                                        readiness.email.resendWebhookSecretConfigured
                                          ? "Resend secret set"
                                          : "Resend secret unset",
                                        readiness.email.mailjetWebhookSecretConfigured
                                          ? "Mailjet secret set"
                                          : "Mailjet secret unset",
                                      ].join(" · "),
                                    },
                                    {
                                      label: "Cloudinary Signing",
                                      ok: readiness.cloudinary.signingReady,
                                      detail: readiness.cloudinary.signingReady
                                        ? "Cloud Name + API Key + Secret configured"
                                        : "Signed upload credentials incomplete",
                                    },
                                    {
                                      label: "Scheduled Cleanup Cron",
                                      ok: readiness.cron.cronSecretConfigured,
                                      detail: readiness.cron.cronSecretConfigured
                                        ? "CRON_SECRET configured"
                                        : "CRON_SECRET missing",
                                    },
                                  ].map((item) => (
                                    <div
                                      key={item.label}
                                      className={`rounded-xl border p-3 flex items-start gap-2.5 ${
                                        item.ok
                                          ? "border-emerald-500/25 bg-emerald-500/5"
                                          : "border-amber-500/30 bg-amber-500/5"
                                      }`}
                                    >
                                      {item.ok ? (
                                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                                      ) : (
                                        <XCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                      )}
                                      <div className="min-w-0">
                                        <p className="font-semibold text-foreground">{item.label}</p>
                                        <p className="text-muted-foreground leading-relaxed mt-0.5">{item.detail}</p>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                                {readiness.sms?.notice && (
                                  <div className="rounded-xl border border-blue-500/25 bg-blue-500/5 p-3 flex items-start gap-2.5 text-xs">
                                    <Smartphone className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                                    <div className="min-w-0">
                                      <p className="font-semibold text-foreground">
                                        SMS OTP Quota &amp; Billing (Firebase Phone Auth)
                                      </p>
                                      <p className="text-muted-foreground leading-relaxed mt-0.5">
                                        {readiness.sms.notice}
                                      </p>
                                    </div>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <p className="text-xs text-muted-foreground">
                                Readiness checks run automatically when connected to the server API.
                              </p>
                            )}
                          </AdminCard>
                          </div>

                          <AdminCard className="p-4 sm:p-5 space-y-4">
                            {(() => {
                              const modeState = describeSubmissionModeState(
                                activeSubmissionMode,
                                turnstileConfigured
                              );
                              return (
                                <>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                      <h4 className="text-sm font-semibold text-foreground">
                                        Community Submission Mode
                                      </h4>
                                      <p className="text-xs text-muted-foreground mt-0.5">
                                        Controls who can access /submit and whether Submit CTAs are shown publicly. Webmaster can always add groups.
                                      </p>
                                    </div>
                                    <AdminBadge
                                      variant={
                                        modeState.effectiveMode === "closed"
                                          ? "warning"
                                          : modeState.effectiveMode === "public"
                                          ? "success"
                                          : modeState.needsAttention
                                          ? "danger"
                                          : "primary"
                                      }
                                    >
                                      Effective now: {modeState.effectiveLabel}
                                    </AdminBadge>
                                  </div>

                                  <div className="rounded-xl border border-border bg-muted/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                                    <p className="text-foreground leading-relaxed">
                                      <span className="font-semibold">Selected:</span>{" "}
                                      {modeState.selectedLabel}.{" "}
                                      <span className="font-semibold">Effective now:</span>{" "}
                                      {modeState.effectiveLabel}.{" "}
                                      {modeState.needsAttention && (
                                        <>
                                          <span className="font-semibold">Reason:</span>{" "}
                                          {modeState.reason}
                                        </>
                                      )}
                                    </p>
                                    <a
                                      href="#environment-readiness-checklist"
                                      className="font-semibold text-primary hover:underline whitespace-nowrap shrink-0"
                                    >
                                      View readiness checklist
                                    </a>
                                  </div>
                                </>
                              );
                            })()}

                            {activeSubmissionMode === "public" && !turnstileConfigured && (
                              <div
                                role="alert"
                                className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-900 dark:text-rose-200"
                              >
                                <div className="flex items-start gap-2.5">
                                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                                  <div className="space-y-0.5">
                                    <p className="font-semibold">
                                      {SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].webmasterBannerTitle}
                                    </p>
                                    <p className="text-rose-800 dark:text-rose-300 leading-relaxed">
                                      {SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].webmasterBannerMessage}
                                    </p>
                                  </div>
                                </div>
                                <AdminActionButton
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => handleSelectSubmissionMode("signin")}
                                >
                                  Switch to Sign-in required
                                </AdminActionButton>
                              </div>
                            )}

                            <TurnstileCheckPanel
                              readiness={readiness}
                              getIdToken={async () => (user ? user.getIdToken() : null)}
                              onDiagnosticsUpdated={(diagnostics) =>
                                setReadiness((prev) =>
                                  prev ? { ...prev, turnstileDiagnostics: diagnostics } : prev
                                )
                              }
                            />

                            <div
                              role="radiogroup"
                              aria-label="Community Submission Mode"
                              className="grid grid-cols-1 md:grid-cols-3 gap-2.5"
                            >
                              {modeOptions.map((opt) => {
                                const selected =
                                  activeSubmissionMode === opt.value;
                                const isBlockedPublic =
                                  opt.value === "public" &&
                                  !turnstileConfigured;
                                return (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    role="radio"
                                    aria-checked={selected}
                                    disabled={isBlockedPublic}
                                    onClick={() =>
                                      handleSelectSubmissionMode(opt.value)
                                    }
                                    className={`text-left p-3.5 rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                      isBlockedPublic
                                        ? "border-border bg-muted/40 opacity-60 cursor-not-allowed"
                                        : selected
                                        ? "border-primary bg-primary/10 cursor-pointer"
                                        : "border-border bg-background hover:bg-muted/60 cursor-pointer"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-sm font-semibold text-foreground">
                                        {opt.label}
                                      </span>
                                      {selected && (
                                        <AdminBadge variant="primary">
                                          Selected
                                        </AdminBadge>
                                      )}
                                    </div>
                                    <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                                      {isBlockedPublic
                                        ? "Requires server CAPTCHA configuration before enabling."
                                        : opt.helper}
                                    </p>
                                  </button>
                                );
                              })}
                            </div>

                            {!turnstileConfigured && activeSubmissionMode !== "public" && (
                              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                                <div className="space-y-0.5">
                                  <p className="font-semibold">
                                    CAPTCHA verification is not configured
                                  </p>
                                  <p className="text-amber-800 dark:text-amber-300 leading-relaxed">
                                    Public visitor submissions enforce Cloudflare Turnstile fail-closed server-side and stay locked until site &amp; server CAPTCHA credentials are configured in your hosting environment.
                                  </p>
                                </div>
                              </div>
                            )}

                            <AdminField
                              label="Custom Submissions Closed Message"
                              rightLabel={
                                <span className="text-xs font-mono text-muted-foreground">
                                  {(settings.submissionsClosedMessage || "").length} / 300
                                </span>
                              }
                              helper="Shown on /submit and returned by the API when Submission Mode is Closed."
                            >
                              <textarea
                                value={settings.submissionsClosedMessage || ""}
                                onChange={(e) => {
                                  setHasUnsavedDraft(true);
                                  setSettings((s) => ({
                                    ...s,
                                    submissionsClosedMessage: e.target.value,
                                  }));
                                }}
                                placeholder="Community link submissions are currently paused by the webmaster for review. Please check back later."
                                className={ADMIN_TEXTAREA_CLASS}
                                maxLength={300}
                                rows={2}
                              />
                            </AdminField>

                            <AdminField
                              label="Blocked & Disposable Submission Emails / Domains"
                              rightLabel={
                                <AdminBadge variant="neutral">
                                  {blockedList.length} blocked
                                </AdminBadge>
                              }
                              helper="Optional list (empty by default). Enter exact addresses (user@disposable.test) or domains (tempmail.com) separated by comma or newline."
                            >
                              <div className="space-y-2.5">
                                <div className="flex flex-col sm:flex-row gap-2">
                                  <input
                                    type="text"
                                    value={blockedEmailInput}
                                    onChange={(e) =>
                                      setBlockedEmailInput(e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        handleAddBlockedEntries();
                                      }
                                    }}
                                    placeholder="e.g. tempmail.com, mailinator.com, user@disposable.test"
                                    className={ADMIN_INPUT_CLASS}
                                  />
                                  <AdminActionButton
                                    type="button"
                                    variant="secondary"
                                    size="header"
                                    icon={Plus}
                                    onClick={handleAddBlockedEntries}
                                  >
                                    Add Entry
                                  </AdminActionButton>
                                </div>
                                {blockedList.length > 0 && (
                                  <div className="flex flex-wrap gap-1.5 pt-1">
                                    {blockedList.map((entry) => (
                                      <span
                                        key={entry}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted px-2.5 py-1 text-xs font-mono text-foreground"
                                      >
                                        <span>{entry}</span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleRemoveBlockedEntry(entry)
                                          }
                                          aria-label={`Remove ${entry}`}
                                          className="text-muted-foreground hover:text-destructive cursor-pointer"
                                        >
                                          ×
                                        </button>
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </AdminField>
                          </AdminCard>
                        </div>
                      );
                    })()}
                    <ToggleCard
                      title="Bookmark & Favorites"
                      description="Allow users to save groups to dashboard"
                      enabled={settings.favoritesEnabled}
                      onToggle={() => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          favoritesEnabled: !s.favoritesEnabled,
                        }));
                      }}
                    />
                    <ToggleCard
                      title="Abuse Report System"
                      description="Enable community report links on group pages"
                      enabled={settings.reportSystemEnabled}
                      onToggle={() => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          reportSystemEnabled: !s.reportSystemEnabled,
                        }));
                      }}
                    />
                    <ToggleCard
                      title="Grievance & Complaints"
                      description="Allow filing legal/formal grievances"
                      enabled={settings.complaintSystemEnabled}
                      onToggle={() => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          complaintSystemEnabled: !s.complaintSystemEnabled,
                        }));
                      }}
                    />
                    <ToggleCard
                      title="Contact Support Form"
                      description="Enable public webmaster contact page"
                      enabled={settings.contactFormEnabled}
                      onToggle={() => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          contactFormEnabled: !s.contactFormEnabled,
                        }));
                      }}
                    />
                    <ToggleCard
                      title="Website Announcements Banner"
                      description="Show active global announcements banner across the site"
                      enabled={settings.announcementsEnabled !== false}
                      onToggle={() => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          announcementsEnabled:
                            s.announcementsEnabled === false,
                        }));
                      }}
                    />
                    <ToggleCard
                      title="Global Directory Search"
                      description="Enable search bars on homepage and community directory"
                      enabled={settings.searchEnabled !== false}
                      onToggle={() => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          searchEnabled: s.searchEnabled === false,
                        }));
                      }}
                    />
                    <ToggleCard
                      title="Public Group Directory"
                      description="Allow public visitors to browse approved communities"
                      enabled={settings.publicDirectoryEnabled !== false}
                      onToggle={() => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          publicDirectoryEnabled:
                            s.publicDirectoryEnabled === false,
                        }));
                      }}
                    />
                    <ToggleCard
                      title="Member Profile Editing"
                      description="Allow signed-in members to edit profile details and avatar"
                      enabled={settings.profileEditingEnabled !== false}
                      onToggle={() => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          profileEditingEnabled:
                            s.profileEditingEnabled === false,
                        }));
                      }}
                    />
                    <ToggleCard
                      title="Group card location"
                      description="Single master toggle controlling whether city, district, and state appear on public group cards, detail pages, and SEO fallback HTML. Individual levels can also be narrowed in Filters & Search."
                      enabled={settings.showGroupLocation !== false}
                      onToggle={() => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          showGroupLocation: s.showGroupLocation === false,
                        }));
                      }}
                    />
                    <ToggleCard
                      title="Auto-Approve Submitted Groups"
                      description="Publish new member group submissions immediately without pending queue review"
                      enabled={settings.autoApproveGroups === true}
                      onToggle={() => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          autoApproveGroups: s.autoApproveGroups !== true,
                        }));
                      }}
                    />
                    <ToggleCard
                      title="Require Group Logo Image"
                      description="Require submitting a community logo image URL or upload before acceptance"
                      enabled={settings.requireGroupLogo === true}
                      onToggle={() => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          requireGroupLogo: s.requireGroupLogo !== true,
                        }));
                      }}
                    />
                    <ToggleCard
                      title="Maintenance Mode"
                      description="Block directory access & show maintenance screen"
                      enabled={settings.maintenanceMode}
                      danger
                      onToggle={() => {
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          maintenanceMode: !s.maintenanceMode,
                        }));
                      }}
                    />
                    {settings.maintenanceMode && (
                      <div className="col-span-full bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 space-y-2">
                        <label className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wide flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0" /> Custom
                          Public Maintenance Notice
                        </label>
                        <textarea
                          value={settings.maintenanceMessage || ""}
                          onChange={(e) => {
                            setHasUnsavedDraft(true);
                            setSettings((s) => ({
                              ...s,
                              maintenanceMessage: e.target.value,
                            }));
                          }}
                          placeholder="LinkCloud is currently undergoing scheduled system upgrades and database optimization. We will be back online shortly!"
                          className={ADMIN_TEXTAREA_CLASS}
                          maxLength={300}
                        />
                        <div className="flex justify-between items-center text-xs text-muted-foreground">
                          <span>
                            Displayed to public visitors on the maintenance
                            landing page.
                          </span>
                          <span className="font-mono">
                            {(settings.maintenanceMessage || "").length} / 300
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="pt-4 border-t border-border space-y-4">
                    <div>
                      <h3 className="font-semibold text-base text-foreground">
                        Community Submission Field Limits
                      </h3>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Authoritative limits enforced across Submit, Edit, and
                        API validation.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      <AdminField label="Group Name Max Length (30–150)">
                        <input
                          type="number"
                          min={30}
                          max={150}
                          value={settings.groupNameMaxLength ?? 100}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              groupNameMaxLength: Number(e.target.value) || 100,
                            }))
                          }
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>
                      <AdminField label="Group Tagline Max Length (30–200)">
                        <input
                          type="number"
                          min={30}
                          max={200}
                          value={settings.groupTaglineMaxLength ?? 120}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              groupTaglineMaxLength:
                                Number(e.target.value) || 120,
                            }))
                          }
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>
                      <AdminField label="Description Max Length (100–2000)">
                        <input
                          type="number"
                          min={100}
                          max={2000}
                          value={settings.groupDescriptionMaxLength ?? 500}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              groupDescriptionMaxLength:
                                Number(e.target.value) || 500,
                            }))
                          }
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>
                      <AdminField label="Rules Max Length (100–2000)">
                        <input
                          type="number"
                          min={100}
                          max={2000}
                          value={settings.groupRulesMaxLength ?? 1000}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              groupRulesMaxLength:
                                Number(e.target.value) || 1000,
                            }))
                          }
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>
                      <AdminField label="Max Tags Per Group (1–25)">
                        <input
                          type="number"
                          min={1}
                          max={25}
                          value={settings.maxTagsPerGroup ?? 10}
                          onChange={(e) =>
                            setSettings((s) => ({
                              ...s,
                              maxTagsPerGroup: Number(e.target.value) || 10,
                            }))
                          }
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>
                    </div>
                  </div>

                  {/* Webmaster Maintenance — Factory Reset Settings Only */}
                  <div id="webmaster-maintenance" className="pt-4 border-t border-border space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-border bg-muted/20">
                      <div className="space-y-1 min-w-0">
                        <h3 className="font-semibold text-base text-foreground flex items-center gap-2">
                          <RotateCcw className="w-4 h-4 text-primary shrink-0" />
                          <span>Webmaster Maintenance</span>
                        </h3>
                        <p className="text-xs text-muted-foreground leading-relaxed">
                          Restore allowlisted platform branding, layout, directory
                          filters, SEO defaults, and master switches back to factory
                          defaults. Never deletes users, communities, ownership, CMS,
                          locations, blocked emails, contact details, or logs.
                        </p>
                      </div>
                      <AdminActionButton
                        type="button"
                        variant="danger-ghost"
                        size="card"
                        icon={RotateCcw}
                        disabled={saving || restoreDialogOpen}
                        onClick={() => setRestoreDialogOpen(true)}
                        className="min-h-[44px]"
                      >
                        Restore Default Settings
                      </AdminActionButton>
                    </div>

                    {lastResetSummary && lastResetSummary.success && (
                      <div
                        role="status"
                        className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5">
                          <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                            Settings Restored ({lastResetSummary.restoredKeys.length}{" "}
                            restored, {lastResetSummary.skippedKeys.length} protected/skipped)
                          </p>
                          <p className="text-muted-foreground font-mono text-[11px]">
                            Operation: {lastResetSummary.operationId}
                            {lastResetSummary.idempotentReplay ? " (verified replay)" : ""}
                          </p>
                        </div>
                        <AdminActionButton
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => handleTabSelect("auditLog")}
                        >
                          View Audit Entry
                        </AdminActionButton>
                      </div>
                    )}
                  </div>
                </AdminCard>
              )}

              {/* TAB 8.5: FILTER MANAGEMENT */}
              {tab === "filters" && (
                <AdminCard className="space-y-6">
                  <AdminCardTitle
                    icon={Filter}
                    title="Webmaster Filter Management"
                    helper="Enable or disable public directory filters. Disabling State, District, or City filters hides both that filter control and its public display level without blocking independent sub-filters."
                  />
                  {settings.filterSettings?.stateFilterEnabled === false &&
                    (settings.filterSettings?.districtFilterEnabled !== false ||
                      settings.filterSettings?.cityFilterEnabled !== false) && (
                      <div className="p-3 rounded-xl border border-border bg-muted/30 text-xs text-muted-foreground">
                        <strong className="text-foreground">State Filter is OFF:</strong>{" "}
                        District and City dropdowns remain unlocked independently in the public directory across all active locations.
                      </div>
                    )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <ToggleCard
                      title="Category Filter"
                      description="Hide/show category dropdown & filter"
                      enabled={
                        settings.filterSettings?.categoryFilterEnabled ?? true
                      }
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          filterSettings: {
                            ...DEFAULT_FILTER_SETTINGS,
                            ...(s.filterSettings || {}),
                            categoryFilterEnabled: !(
                              s.filterSettings?.categoryFilterEnabled ?? true
                            ),
                          },
                        }))
                      }
                    />
                    <ToggleCard
                      title="Platform Filter"
                      description="Hide/show WhatsApp, Telegram, Discord filters"
                      enabled={
                        settings.filterSettings?.platformFilterEnabled ?? true
                      }
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          filterSettings: {
                            ...DEFAULT_FILTER_SETTINGS,
                            ...(s.filterSettings || {}),
                            platformFilterEnabled: !(
                              s.filterSettings?.platformFilterEnabled ?? true
                            ),
                          },
                        }))
                      }
                    />
                    <ToggleCard
                      title="Content Type Filter"
                      description="Hide/show Broadcast, Group, Channel filter"
                      enabled={
                        settings.filterSettings?.contentTypeFilterEnabled ??
                        true
                      }
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          filterSettings: {
                            ...DEFAULT_FILTER_SETTINGS,
                            ...(s.filterSettings || {}),
                            contentTypeFilterEnabled: !(
                              s.filterSettings?.contentTypeFilterEnabled ?? true
                            ),
                          },
                        }))
                      }
                    />
                    <ToggleCard
                      title="Language Filter"
                      description="Hide/show language dropdown filter"
                      enabled={
                        settings.filterSettings?.languageFilterEnabled ?? true
                      }
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          filterSettings: {
                            ...DEFAULT_FILTER_SETTINGS,
                            ...(s.filterSettings || {}),
                            languageFilterEnabled: !(
                              s.filterSettings?.languageFilterEnabled ?? true
                            ),
                          },
                        }))
                      }
                    />
                    <ToggleCard
                      title="State Filter"
                      description="Hide/show State location dropdown"
                      enabled={
                        settings.filterSettings?.stateFilterEnabled ?? true
                      }
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          filterSettings: {
                            ...DEFAULT_FILTER_SETTINGS,
                            ...(s.filterSettings || {}),
                            stateFilterEnabled: !(
                              s.filterSettings?.stateFilterEnabled ?? true
                            ),
                          },
                        }))
                      }
                    />
                    <ToggleCard
                      title="District Filter"
                      description="Hide/show District location dropdown"
                      enabled={
                        settings.filterSettings?.districtFilterEnabled ?? true
                      }
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          filterSettings: {
                            ...DEFAULT_FILTER_SETTINGS,
                            ...(s.filterSettings || {}),
                            districtFilterEnabled: !(
                              s.filterSettings?.districtFilterEnabled ?? true
                            ),
                          },
                        }))
                      }
                    />
                    <ToggleCard
                      title="City Filter"
                      description="Hide/show City location search/dropdown"
                      enabled={
                        settings.filterSettings?.cityFilterEnabled ?? true
                      }
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          filterSettings: {
                            ...DEFAULT_FILTER_SETTINGS,
                            ...(s.filterSettings || {}),
                            cityFilterEnabled: !(
                              s.filterSettings?.cityFilterEnabled ?? true
                            ),
                          },
                        }))
                      }
                    />
                    <ToggleCard
                      title="Link Status Filter"
                      description="Hide/show Active/Inactive link status filter"
                      enabled={
                        settings.filterSettings?.linkStatusFilterEnabled ?? true
                      }
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          filterSettings: {
                            ...DEFAULT_FILTER_SETTINGS,
                            ...(s.filterSettings || {}),
                            linkStatusFilterEnabled: !(
                              s.filterSettings?.linkStatusFilterEnabled ?? true
                            ),
                          },
                        }))
                      }
                    />
                    <ToggleCard
                      title="Featured Filter"
                      description="Hide/show Featured groups tab"
                      enabled={
                        settings.filterSettings?.featuredFilterEnabled ?? true
                      }
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          filterSettings: {
                            ...DEFAULT_FILTER_SETTINGS,
                            ...(s.filterSettings || {}),
                            featuredFilterEnabled: !(
                              s.filterSettings?.featuredFilterEnabled ?? true
                            ),
                          },
                        }))
                      }
                    />
                    <ToggleCard
                      title="Popular Filter"
                      description="Hide/show Popular groups tab"
                      enabled={
                        settings.filterSettings?.popularFilterEnabled ?? true
                      }
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          filterSettings: {
                            ...DEFAULT_FILTER_SETTINGS,
                            ...(s.filterSettings || {}),
                            popularFilterEnabled: !(
                              s.filterSettings?.popularFilterEnabled ?? true
                            ),
                          },
                        }))
                      }
                    />
                    <ToggleCard
                      title="Newest Filter"
                      description="Hide/show Newest/Latest groups tab"
                      enabled={
                        settings.filterSettings?.newestFilterEnabled ?? true
                      }
                      onToggle={() =>
                        setSettings((s) => ({
                          ...s,
                          filterSettings: {
                            ...DEFAULT_FILTER_SETTINGS,
                            ...(s.filterSettings || {}),
                            newestFilterEnabled: !(
                              s.filterSettings?.newestFilterEnabled ?? true
                            ),
                          },
                        }))
                      }
                    />
                  </div>
                </AdminCard>
              )}

              {/* TAB 11: CLOUDINARY MEDIA */}
              {tab === "cloudinary" && (
                <div className="space-y-6">
                  <AdminCard className="space-y-4">
                    <AdminCardTitle
                      icon={UploadCloud}
                      title="Cloudinary Signed Image Upload (Free-Tier Only)"
                      helper="All profile avatars (max 1 MB) and community logos (max 2 MB) upload directly to Cloudinary using short-lived server-signed signatures. There is no secondary storage fallback—if signing credentials are missing or uploads are paused, uploads fail closed safely."
                    />

                    {/* Server Signing Readiness Booleans */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      {[
                        {
                          label: "Cloud Name",
                          ok: Boolean(
                            readiness?.cloudinary?.cloudNameConfigured ||
                              (settings.cloudinarySettings?.cloudName || "").trim()
                          ),
                          hint: readiness?.cloudinary?.cloudNameConfigured
                            ? "Set in server environment"
                            : (settings.cloudinarySettings?.cloudName || "").trim()
                            ? "Set below in Site Settings"
                            : "Not configured yet",
                        },
                        {
                          label: "Server API Key",
                          ok: Boolean(readiness?.cloudinary?.apiKeyConfigured),
                          hint: readiness?.cloudinary?.apiKeyConfigured
                            ? "Present on server runtime"
                            : "Missing in Cloudflare Pages env",
                        },
                        {
                          label: "Server Signing Secret",
                          ok: Boolean(readiness?.cloudinary?.apiSecretConfigured),
                          hint: readiness?.cloudinary?.apiSecretConfigured
                            ? "Present on server runtime (never sent to browser)"
                            : "Missing in Cloudflare Pages env",
                        },
                      ].map((item) => (
                        <div
                          key={item.label}
                          className={`rounded-xl border p-3 flex items-start gap-2.5 ${
                            item.ok
                              ? "border-emerald-500/25 bg-emerald-500/5"
                              : "border-amber-500/30 bg-amber-500/5"
                          }`}
                        >
                          {item.ok ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          ) : (
                            <XCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground">{item.label}</p>
                            <p className="text-muted-foreground mt-0.5">{item.hint}</p>
                          </div>
                        </div>
                      ))}
                    </div>

                    <ToggleCard
                      title="Enable Cloudinary Media Uploads"
                      description="Allow server-signed direct image uploads (avatars and group logos) when Cloud Name and server signing keys are configured"
                      enabled={Boolean(
                        settings.cloudinarySettings?.enabled !== false &&
                          ((settings.cloudinarySettings?.cloudName || "").trim() ||
                            readiness?.cloudinary?.cloudNameConfigured)
                      )}
                      onToggle={() => {
                        const hasCloud = Boolean(
                          (settings.cloudinarySettings?.cloudName || "").trim() ||
                            readiness?.cloudinary?.cloudNameConfigured
                        );
                        const currentlyEnabled =
                          settings.cloudinarySettings?.enabled !== false && hasCloud;
                        if (!currentlyEnabled && !hasCloud) {
                          toast.error(
                            "Please enter a Cloudinary Cloud Name (or configure it in server environment variables) first."
                          );
                          return;
                        }
                        setHasUnsavedDraft(true);
                        setSettings((s) => ({
                          ...s,
                          cloudinarySettings: {
                            ...(s.cloudinarySettings || {}),
                            cloudName: s.cloudinarySettings?.cloudName || "",
                            uploadPreset: s.cloudinarySettings?.uploadPreset || "",
                            enabled: !currentlyEnabled,
                          },
                        }));
                      }}
                    />

                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-semibold text-foreground">
                                Emergency Upload Pause
                              </p>
                              {settings.cloudinarySettings?.uploadsPaused ? (
                                <AdminBadge variant="danger">Paused</AdminBadge>
                              ) : (
                                <AdminBadge variant="success">Accepting Uploads</AdminBadge>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Immediately blocks new upload signatures across the site (auto-enabled when free-tier usage crosses the auto-pause threshold).
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(settings.cloudinarySettings?.uploadsPaused)}
                          onClick={() => {
                            setHasUnsavedDraft(true);
                            setSettings((s) => ({
                              ...s,
                              cloudinarySettings: {
                                ...(s.cloudinarySettings || {}),
                                uploadsPaused: !s.cloudinarySettings?.uploadsPaused,
                              },
                            }));
                          }}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            settings.cloudinarySettings?.uploadsPaused
                              ? "bg-destructive"
                              : "bg-muted-foreground/30"
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                              settings.cloudinarySettings?.uploadsPaused
                                ? "translate-x-5"
                                : "translate-x-0"
                            }`}
                          />
                        </button>
                      </div>
                      <AdminField label="Pause Notice Shown to Users (Optional)">
                        <input
                          value={settings.cloudinarySettings?.uploadsPausedReason || ""}
                          onChange={(e) => {
                            const uploadsPausedReason = e.target.value;
                            setHasUnsavedDraft(true);
                            setSettings((s) => ({
                              ...s,
                              cloudinarySettings: {
                                ...(s.cloudinarySettings || {}),
                                uploadsPausedReason,
                              },
                            }));
                          }}
                          placeholder="Image uploads are temporarily paused to protect free-tier quota."
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <AdminField
                        label="Cloudinary Cloud Name"
                        helper="Optional if already configured in server environment variables."
                      >
                        <input
                          value={settings.cloudinarySettings?.cloudName || ""}
                          onChange={(e) => {
                            const cloudName = e.target.value;
                            setHasUnsavedDraft(true);
                            setSettings((s) => {
                              const keepDisabled =
                                s.cloudinarySettings?.enabled === false &&
                                Boolean((s.cloudinarySettings?.cloudName || "").trim());
                              return {
                                ...s,
                                cloudinarySettings: {
                                  ...(s.cloudinarySettings || {}),
                                  cloudName,
                                  enabled:
                                    !keepDisabled &&
                                    Boolean(
                                      cloudName.trim() ||
                                        readiness?.cloudinary?.cloudNameConfigured
                                    ),
                                },
                              };
                            });
                          }}
                          placeholder="e.g. your-cloud-name"
                          className={ADMIN_INPUT_MONO_CLASS}
                        />
                      </AdminField>

                      <AdminField
                        label="Legacy Upload Preset (Optional)"
                        helper="Signed mode does not require an unsigned upload preset. Disable unsigned presets in Cloudinary after cutover."
                      >
                        <input
                          value={settings.cloudinarySettings?.uploadPreset || ""}
                          onChange={(e) => {
                            const uploadPreset = e.target.value;
                            setHasUnsavedDraft(true);
                            setSettings((s) => ({
                              ...s,
                              cloudinarySettings: {
                                ...(s.cloudinarySettings || {}),
                                uploadPreset,
                              },
                            }));
                          }}
                          placeholder="Not required in signed mode"
                          className={ADMIN_INPUT_MONO_CLASS}
                        />
                      </AdminField>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                      <AdminField label="Max Logo Size (MB)" helper="1 to 2 MB (avatars stay 1 MB)">
                        <input
                          type="number"
                          min={1}
                          max={2}
                          step={0.5}
                          value={settings.cloudinarySettings?.maxFileSizeMb ?? 2}
                          onChange={(e) => {
                            const val = Math.min(2, Math.max(1, Number(e.target.value) || 2));
                            setHasUnsavedDraft(true);
                            setSettings((s) => ({
                              ...s,
                              cloudinarySettings: {
                                ...(s.cloudinarySettings || {}),
                                maxFileSizeMb: val,
                              },
                            }));
                          }}
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>
                      <AdminField label="Warning Threshold (%)" helper="Logs audit alert">
                        <input
                          type="number"
                          min={30}
                          max={95}
                          value={settings.cloudinarySettings?.warningThresholdPct ?? 70}
                          onChange={(e) => {
                            const val = Math.min(95, Math.max(30, Number(e.target.value) || 70));
                            setHasUnsavedDraft(true);
                            setSettings((s) => ({
                              ...s,
                              cloudinarySettings: {
                                ...(s.cloudinarySettings || {}),
                                warningThresholdPct: val,
                              },
                            }));
                          }}
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>
                      <AdminField label="Critical Threshold (%)" helper="Logs critical alert">
                        <input
                          type="number"
                          min={35}
                          max={98}
                          value={settings.cloudinarySettings?.criticalThresholdPct ?? 85}
                          onChange={(e) => {
                            const val = Math.min(98, Math.max(35, Number(e.target.value) || 85));
                            setHasUnsavedDraft(true);
                            setSettings((s) => ({
                              ...s,
                              cloudinarySettings: {
                                ...(s.cloudinarySettings || {}),
                                criticalThresholdPct: val,
                              },
                            }));
                          }}
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>
                      <AdminField label="Auto-Pause (%)" helper="Pauses new uploads">
                        <input
                          type="number"
                          min={40}
                          max={100}
                          value={settings.cloudinarySettings?.autoPauseThresholdPct ?? 90}
                          onChange={(e) => {
                            const val = Math.min(100, Math.max(40, Number(e.target.value) || 90));
                            setHasUnsavedDraft(true);
                            setSettings((s) => ({
                              ...s,
                              cloudinarySettings: {
                                ...(s.cloudinarySettings || {}),
                                autoPauseThresholdPct: val,
                              },
                            }));
                          }}
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>
                    </div>
                  </AdminCard>

                  {/* Cloudinary Cached Usage Monitor */}
                  <AdminCard className="space-y-4">
                    <AdminCardTitle
                      icon={BarChart2}
                      title="Free-Tier Quota & Usage Monitor"
                      helper="Cached server-side for 15 minutes to conserve Cloudinary Admin API calls. Alerts are written once per 24 hours to Audit Logs."
                      right={
                        <AdminActionButton
                          type="button"
                          variant="secondary"
                          size="sm"
                          icon={RefreshCw}
                          loading={mediaUsageLoading}
                          onClick={() => void loadMediaUsage(true)}
                        >
                          Refresh Usage
                        </AdminActionButton>
                      }
                    />

                    {mediaUsageLoading && !mediaUsage ? (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Loading Cloudinary usage snapshot...
                      </div>
                    ) : mediaUsageError ? (
                      <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>{mediaUsageError}</span>
                      </div>
                    ) : mediaUsage && !mediaUsage.configured ? (
                      <div className="rounded-xl border border-border bg-muted/40 p-4 text-xs text-muted-foreground space-y-1">
                        <p className="font-semibold text-foreground">
                          Server signing credentials not configured yet
                        </p>
                        <p>
                          Configure your Cloudinary Cloud Name, API key, and signing secret in Cloudflare Pages server environment variables, then refresh this panel to track usage.
                        </p>
                      </div>
                    ) : mediaUsage ? (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                          <div className="flex items-center gap-2 flex-wrap">
                            <AdminBadge variant="primary">Plan: {mediaUsage.plan}</AdminBadge>
                            <AdminBadge variant={mediaUsage.cached ? "neutral" : "success"}>
                              {mediaUsage.cached ? "Cached (15m)" : "Live"}
                            </AdminBadge>
                            <AdminBadge
                              variant={
                                mediaUsage.alertLevel === "paused" ||
                                mediaUsage.alertLevel === "critical"
                                  ? "danger"
                                  : mediaUsage.alertLevel === "warning"
                                  ? "warning"
                                  : "success"
                              }
                            >
                              {mediaUsage.alertLevel === "paused"
                                ? "Auto-Paused"
                                : mediaUsage.alertLevel === "critical"
                                ? "Critical"
                                : mediaUsage.alertLevel === "warning"
                                ? "Warning"
                                : "Healthy"}
                            </AdminBadge>
                          </div>
                          <span className="text-muted-foreground">
                            {formatIndianNumber(mediaUsage.resourcesCount)} stored assets · Updated{" "}
                            {new Date(mediaUsage.fetchedAt).toLocaleString()}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {[
                            {
                              label: "Monthly Credits",
                              detail: `${mediaUsage.creditsUsed} / ${mediaUsage.creditsLimit} (${mediaUsage.creditsPct}%)`,
                              pct: mediaUsage.creditsPct,
                            },
                            {
                              label: "Storage",
                              detail: `${formatMediaBytes(mediaUsage.storageBytes)} (${mediaUsage.storageUsedPct}%)`,
                              pct: mediaUsage.storageUsedPct,
                            },
                            {
                              label: "Bandwidth (30d)",
                              detail: `${formatMediaBytes(mediaUsage.bandwidthBytes)} (${mediaUsage.bandwidthUsedPct}%)`,
                              pct: mediaUsage.bandwidthUsedPct,
                            },
                            {
                              label: "Transformations",
                              detail: `${formatIndianNumber(mediaUsage.transformationsCount)} (${mediaUsage.transformationsUsedPct}%)`,
                              pct: mediaUsage.transformationsUsedPct,
                            },
                          ].map((metric) => {
                            const barTone =
                              metric.pct >= mediaUsage.thresholds.autoPausePct
                                ? "bg-destructive"
                                : metric.pct >= mediaUsage.thresholds.criticalPct
                                ? "bg-destructive/80"
                                : metric.pct >= mediaUsage.thresholds.warningPct
                                ? "bg-amber-500"
                                : "bg-emerald-500";
                            return (
                              <div
                                key={metric.label}
                                className="rounded-xl border border-border bg-card p-3 space-y-2"
                              >
                                <div className="flex items-center justify-between text-xs gap-2">
                                  <span className="font-semibold text-foreground">
                                    {metric.label}
                                  </span>
                                  <span className="text-muted-foreground font-mono">
                                    {metric.detail}
                                  </span>
                                </div>
                                <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all ${barTone} ${pctToWidthClass(metric.pct)}`}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}
                  </AdminCard>
                </div>
              )}

              {/* TAB: EMAIL PROVIDER & FREE-TIER QUOTAS */}
              {tab === "email" && (
                <div className="space-y-6">
                  <AdminCard className="space-y-5">
                    <AdminCardTitle
                      icon={Mail}
                      title="Transactional Email Provider"
                      helper="Choose which free-tier email relay sends LinkCloud security, moderation, and acknowledgement emails. API keys live strictly in Cloudflare server environment variables."
                      right={
                        <AdminBadge
                          variant={
                            resolveEmailProvider(settings) === "off"
                              ? "warning"
                              : "primary"
                          }
                        >
                          Active: {resolveEmailProvider(settings).toUpperCase()}
                        </AdminBadge>
                      }
                    />

                    {readiness?.providerHealth?.state === "provider_blocked" && (
                      <div
                        role="alert"
                        className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-200"
                      >
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                        <div className="space-y-0.5">
                          <p className="font-semibold">
                            Email provider blocked ({readiness.providerHealth.provider.toUpperCase()} — provider_blocked)
                          </p>
                          <p className="text-rose-800 dark:text-rose-300 leading-relaxed">
                            {readiness.providerHealth.reason || "Provider rejected delivery requests."}
                            {readiness.providerHealth.since
                              ? ` Since ${readiness.providerHealth.since}.`
                              : ""}{" "}
                            Contact the provider&apos;s support, or switch provider; Firebase verify and reset emails are not affected. A successful test email clears this status.
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {(
                        [
                          {
                            value: "resend" as EmailProviderMode,
                            label: "Resend",
                            hint: "Uses RESEND_API_KEY & RESEND_FROM_EMAIL (verified domain recommended).",
                            ready: Boolean(readiness?.email?.resendReady),
                          },
                          {
                            value: "mailjet" as EmailProviderMode,
                            label: "Mailjet v3.1",
                            hint: "Uses MAILJET_API_KEY, MAILJET_API_SECRET & MAILJET_FROM_EMAIL.",
                            ready: Boolean(readiness?.email?.mailjetReady),
                          },
                          {
                            value: "off" as EmailProviderMode,
                            label: "Off (Paused)",
                            hint: "Suppresses all relay sends and logs them safely without failing user actions.",
                            ready: true,
                          },
                        ] as const
                      ).map((opt) => {
                        const selected = resolveEmailProvider(settings) === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              if (!selected) {
                                setPendingEmailProviderConfirm(opt.value);
                              }
                            }}
                            className={`text-left rounded-xl border p-4 transition-colors space-y-2 ${
                              selected
                                ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                                : "border-border bg-card hover:bg-muted/40"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-sm text-foreground">
                                {opt.label}
                              </span>
                              {opt.value !== "off" && readiness && (
                                <AdminBadge variant={opt.ready ? "success" : "warning"}>
                                  {opt.ready ? "Ready" : "Env missing"}
                                </AdminBadge>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground leading-relaxed">
                              {opt.hint}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    <div className="rounded-xl border border-border bg-muted/30 p-3.5 text-xs text-muted-foreground flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <span>
                        Firebase-native verification and password-reset emails remain managed by Firebase Auth. There is no automatic paid fallback when a daily or monthly free-tier cap is reached.
                      </span>
                      <a
                        href="/webmaster/notifications"
                        className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline shrink-0"
                      >
                        Open Email Monitor &amp; Templates
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </AdminCard>

                  <AdminCard className="space-y-5">
                    <AdminCardTitle
                      icon={ShieldCheck}
                      title="Free-Tier Quota Caps & Safety Reserve"
                      helper="Configure conservative caps for atomic daily and monthly counters. Above the safety reserve percentage, optional emails are deferred while critical security notices remain protected."
                      right={
                        <AdminActionButton
                          variant="subtle"
                          size="sm"
                          icon={RotateCcw}
                          onClick={() => {
                            setHasUnsavedDraft(true);
                            setSettings((s) => ({
                              ...s,
                              emailQuotaSettings: { ...DEFAULT_EMAIL_QUOTA_SETTINGS },
                            }));
                          }}
                        >
                          Reset Quota Caps
                        </AdminActionButton>
                      }
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {(
                        [
                          {
                            key: "resendDailyCap",
                            label: "Resend Daily Cap",
                            min: 1,
                            max: 50000,
                          },
                          {
                            key: "resendMonthlyCap",
                            label: "Resend Monthly Cap",
                            min: 1,
                            max: 500000,
                          },
                          {
                            key: "mailjetDailyCap",
                            label: "Mailjet Daily Cap",
                            min: 1,
                            max: 50000,
                          },
                          {
                            key: "mailjetMonthlyCap",
                            label: "Mailjet Monthly Cap",
                            min: 1,
                            max: 500000,
                          },
                          {
                            key: "safetyReservePercent",
                            label: "Safety Reserve (%)",
                            min: 50,
                            max: 99,
                          },
                        ] as const
                      ).map((field) => {
                        const currentVal =
                          settings.emailQuotaSettings?.[field.key] ??
                          DEFAULT_EMAIL_QUOTA_SETTINGS[field.key];
                        return (
                          <AdminField key={field.key} label={field.label}>
                            <input
                              type="number"
                              min={field.min}
                              max={field.max}
                              value={currentVal}
                              onChange={(e) => {
                                const parsed = Number(e.target.value);
                                setHasUnsavedDraft(true);
                                setSettings((s) => ({
                                  ...s,
                                  emailQuotaSettings: {
                                    ...DEFAULT_EMAIL_QUOTA_SETTINGS,
                                    ...(s.emailQuotaSettings || {}),
                                    [field.key]: Number.isFinite(parsed)
                                      ? parsed
                                      : DEFAULT_EMAIL_QUOTA_SETTINGS[field.key],
                                  },
                                }));
                              }}
                              className={ADMIN_INPUT_MONO_CLASS}
                            />
                          </AdminField>
                        );
                      })}
                    </div>
                  </AdminCard>

                  <EmailSelfCheckTable />
                </div>
              )}

              {isSiteSettingsTab && (
                <AdminCard
                  compact
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-muted-foreground"
                >
                  <span>
                    Global platform settings save via the single{" "}
                    <strong className="text-foreground">
                      Save Global Settings
                    </strong>{" "}
                    button above to{" "}
                    <code className="text-primary font-mono">
                      /settings/site
                    </code>
                    .
                  </span>
                </AdminCard>
              )}
            </form>
          )}

          {isSiteSettingsTab && tab === "email" && (
            <div className="space-y-6">
              <MailWebhooksStatusCard readinessEmail={readiness?.email} />
              <MailSuppressionsCard />
            </div>
          )}

          {isSiteSettingsTab && tab === "contactSocial" && (
            <AdminCard compact className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  Contact &amp; Grievance Page Intro Content
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Edit the bilingual headings, intro copy, and SEO metadata for{" "}
                  <code className="font-mono text-foreground">/contact</code> and{" "}
                  <code className="font-mono text-foreground">/complaint</code>{" "}
                  inside Content Management → Support &amp; Grievance. Contact
                  channels and social links stay managed here; form toggles stay
                  in System Toggles.
                </p>
              </div>
              <AdminActionButton
                variant="secondary"
                size="sm"
                onClick={() => openContentManagement("supportGrievance")}
                className="shrink-0 self-start sm:self-center"
              >
                Open Support &amp; Grievance
              </AdminActionButton>
            </AdminCard>
          )}

          {!isSiteSettingsTab && (
            <div className="space-y-6">
              {/* TAB: ANNOUNCEMENTS */}
              {tab === "announcements" && (
                <AdminCard className="space-y-4">
                  <AdminCardTitle
                    icon={Megaphone}
                    title="Website-Wide Announcements & Banners"
                    helper="Broadcast global updates, news, maintenance notices, and call-to-actions across the entire platform."
                    right={
                      <AdminActionButton
                        variant="primary"
                        size="card"
                        icon={Plus}
                        onClick={handleOpenCreateAnnouncement}
                      >
                        New Announcement
                      </AdminActionButton>
                    }
                  />

                  {announcementsError && announcements.length === 0 ? (
                    <AdminEmptyState
                      icon={AlertTriangle}
                      tone="danger"
                      message="Unable to load announcements."
                      helper={announcementsError}
                      action={
                        <AdminActionButton
                          variant="primary"
                          size="sm"
                          onClick={loadAnnouncements}
                        >
                          Retry Loading Announcements
                        </AdminActionButton>
                      }
                    />
                  ) : announcements.length === 0 ? (
                    <AdminEmptyState
                      icon={Megaphone}
                      message="No announcements configured yet."
                      helper="Add your first announcement to display a real-time banner or scrolling ticker across LinkCloud."
                      action={
                        <AdminActionButton
                          variant="primary"
                          size="sm"
                          icon={Plus}
                          onClick={handleOpenCreateAnnouncement}
                        >
                          Create First Announcement
                        </AdminActionButton>
                      }
                    />
                  ) : (
                    <div className="space-y-3">
                      {announcements.map((item) => {
                        const now = Date.now();
                        const isScheduled =
                          item.startAt &&
                          new Date(item.startAt).getTime() > now;
                        const isExpired =
                          item.endAt && new Date(item.endAt).getTime() < now;
                        const theme =
                          ANNOUNCEMENT_THEMES[item.type] ||
                          ANNOUNCEMENT_THEMES.announcement;

                        return (
                          <AdminRow
                            key={item.id}
                            dimmed={!item.enabled}
                            className="flex-col sm:flex-col items-stretch sm:items-stretch gap-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`inline-flex items-center h-6 px-2 rounded-md text-[11px] font-semibold uppercase tracking-wide border ${theme.badgeBg}`}
                                >
                                  {item.type}
                                </span>

                                <AdminBadge variant="neutral">
                                  {item.displayMode === "ticker" ||
                                  (item.displayMode as string) === "scrolling"
                                    ? "Ticker (Marquee)"
                                    : "Banner (Static)"}
                                </AdminBadge>

                                <AdminBadge variant="neutral" className="font-mono">
                                  Priority: {item.priority ?? 10}
                                </AdminBadge>

                                {!item.enabled ? (
                                  <AdminBadge variant="neutral">
                                    Disabled
                                  </AdminBadge>
                                ) : isScheduled ? (
                                  <AdminBadge variant="primary">
                                    Scheduled
                                  </AdminBadge>
                                ) : isExpired ? (
                                  <AdminBadge variant="danger">
                                    Expired
                                  </AdminBadge>
                                ) : (
                                  <AdminBadge variant="success">
                                    Active Now
                                  </AdminBadge>
                                )}
                              </div>

                              <div className="flex items-center gap-2 ml-auto">
                                <AdminActionButton
                                  variant={
                                    item.enabled ? "success-ghost" : "secondary"
                                  }
                                  size="sm"
                                  onClick={() => handleToggleAnnouncement(item)}
                                  title={
                                    item.enabled
                                      ? "Click to Disable"
                                      : "Click to Enable"
                                  }
                                >
                                  {item.enabled ? "Enabled" : "Disabled"}
                                </AdminActionButton>
                                <AdminActionButton
                                  variant="secondary"
                                  size="icon"
                                  icon={Edit2}
                                  onClick={() => handleOpenEditAnnouncement(item)}
                                  title="Edit Announcement"
                                  aria-label={`Edit ${item.title}`}
                                />
                                <AdminActionButton
                                  variant="danger-ghost"
                                  size="icon"
                                  icon={Trash2}
                                  onClick={() => handleDeleteAnnouncement(item)}
                                  title="Delete Announcement"
                                  aria-label={`Delete ${item.title}`}
                                />
                              </div>
                            </div>

                            <div className="space-y-1">
                              <h3 className="font-semibold text-sm text-foreground">
                                {item.title}
                              </h3>
                              <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                                {item.message}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 border-t border-border text-xs text-muted-foreground">
                              <div className="flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-primary" />
                                {item.startAt || item.endAt ? (
                                  <span>
                                    {item.startAt
                                      ? `From ${new Date(
                                          item.startAt
                                        ).toLocaleString()}`
                                      : "Immediate start"}
                                    {item.endAt
                                      ? ` until ${new Date(
                                          item.endAt
                                        ).toLocaleString()}`
                                      : " (No end date)"}
                                  </span>
                                ) : (
                                  <span>
                                    Always active (No schedule limits)
                                  </span>
                                )}
                              </div>

                              {item.actionUrl && (
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <ExternalLink className="w-3.5 h-3.5 text-primary shrink-0" />
                                  <span className="truncate max-w-xs">
                                    {item.actionLabel || "Action"}:{" "}
                                    <span className="font-mono">
                                      {item.actionUrl}
                                    </span>
                                  </span>
                                </div>
                              )}

                              <div>
                                {item.dismissible !== false ? (
                                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                    Dismissible by visitors
                                  </span>
                                ) : (
                                  <span className="text-amber-700 dark:text-amber-400 font-medium">
                                    Sticky (Non-dismissible)
                                  </span>
                                )}
                              </div>
                            </div>
                          </AdminRow>
                        );
                      })}
                    </div>
                  )}
                </AdminCard>
              )}

              {/* TAB: SECURITY & PASSWORD */}
              {tab === "security" && (
                <div className="space-y-6">
                  <AdminCard className="space-y-4">
                    <AdminCardTitle
                      icon={ShieldCheck}
                      title="Canonical Webmaster Authority"
                      helper="Verified Webmaster identity enforced at Firestore and server-side authentication boundaries."
                      right={
                        <div className="flex items-center gap-2">
                          <AdminBadge variant="success">
                            Root Access Active
                          </AdminBadge>
                          <AdminActionButton
                            variant="secondary"
                            size="sm"
                            icon={copiedUid ? Check : Copy}
                            onClick={() => {
                              const activeUid = user?.uid || "";
                              if (!activeUid) return;
                              navigator.clipboard.writeText(activeUid);
                              setCopiedUid(true);
                              toast.success(
                                "Webmaster UID copied to clipboard"
                              );
                              setTimeout(() => setCopiedUid(false), 2000);
                            }}
                          >
                            Copy Webmaster UID
                          </AdminActionButton>
                        </div>
                      }
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-4 rounded-xl bg-muted/30 border border-border">
                        <span className="text-xs font-semibold text-muted-foreground block">
                          Webmaster UID
                        </span>
                        <span className="font-mono text-xs font-semibold text-foreground block mt-1 select-all truncate">
                          {user?.uid || "Authenticated Webmaster"}
                        </span>
                      </div>
                      <div className="p-4 rounded-xl bg-muted/30 border border-border">
                        <span className="text-xs font-semibold text-muted-foreground block">
                          Authorized Email
                        </span>
                        <span className="font-mono text-xs font-semibold text-foreground block mt-1 select-all truncate">
                          {user?.email || profile?.email || "Not set"}
                        </span>
                      </div>
                      <div className="p-4 rounded-xl bg-muted/30 border border-border">
                        <span className="text-xs font-semibold text-muted-foreground block">
                          Authorized Mobile
                        </span>
                        <span className="font-mono text-xs font-semibold text-foreground block mt-1 select-all truncate">
                          {profile?.phone ||
                            user?.phoneNumber ||
                            "Not configured"}
                        </span>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-primary/5 border border-primary/20 text-xs text-muted-foreground space-y-1">
                      <p className="font-semibold text-foreground flex items-center gap-1.5">
                        <Lock className="w-4 h-4 text-primary" /> Security &amp;
                        Role Immutability Policy
                      </p>
                      <p className="leading-relaxed">
                        LinkCloud enforces a strict zero-admin role hierarchy.
                        The{" "}
                        <code className="text-primary font-mono">webmaster</code>{" "}
                        role is the only privileged role. Direct writes to{" "}
                        <code className="text-primary font-mono">/webmaster</code>{" "}
                        are permanently disabled in Firestore rules (
                        <code className="text-primary font-mono">
                          allow write: if false
                        </code>
                        ), and user documents disallow role or status elevation.
                      </p>
                    </div>
                  </AdminCard>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                    <AdminCard className="space-y-4">
                      <AdminCardTitle
                        icon={KeyRound}
                        title="Change Webmaster Password"
                        helper={
                          <>
                            Update the password used for email authentication at{" "}
                            <code className="font-mono text-foreground">
                              /webmaster/login
                            </code>
                            .
                          </>
                        }
                      />

                      <form
                        onSubmit={handleChangeWebmasterPassword}
                        className="space-y-4"
                      >
                        <AdminField label="Current Password">
                          <div className="relative">
                            <input
                              type={
                                showCurrentWebmasterPass ? "text" : "password"
                              }
                              value={currentWebmasterPass}
                              onChange={(e) =>
                                setCurrentWebmasterPass(e.target.value)
                              }
                              placeholder="Enter current webmaster password"
                              className={`${ADMIN_INPUT_CLASS} pr-10`}
                              autoComplete="current-password"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setShowCurrentWebmasterPass(
                                  !showCurrentWebmasterPass
                                )
                              }
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                              tabIndex={-1}
                            >
                              {showCurrentWebmasterPass ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </AdminField>

                        <AdminField label="New Password">
                          <div className="relative">
                            <input
                              type={showNewWebmasterPass ? "text" : "password"}
                              value={newWebmasterPass}
                              onChange={(e) =>
                                setNewWebmasterPass(e.target.value)
                              }
                              placeholder="Enter robust new password (min. 8 characters)"
                              className={`${ADMIN_INPUT_CLASS} pr-10`}
                              autoComplete="new-password"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setShowNewWebmasterPass(!showNewWebmasterPass)
                              }
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                              tabIndex={-1}
                            >
                              {showNewWebmasterPass ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                          {newWebmasterPass && (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                              <span
                                className={`flex items-center gap-1 ${
                                  newWebmasterPass.length >= 8
                                    ? "text-emerald-700 dark:text-emerald-400 font-semibold"
                                    : "text-muted-foreground"
                                }`}
                              >
                                {newWebmasterPass.length >= 8 ? "✓" : "○"} 8+
                                chars
                              </span>
                              <span
                                className={`flex items-center gap-1 ${
                                  /[A-Z]/.test(newWebmasterPass)
                                    ? "text-emerald-700 dark:text-emerald-400 font-semibold"
                                    : "text-muted-foreground"
                                }`}
                              >
                                {/[A-Z]/.test(newWebmasterPass) ? "✓" : "○"}{" "}
                                Uppercase
                              </span>
                              <span
                                className={`flex items-center gap-1 ${
                                  /[a-z]/.test(newWebmasterPass)
                                    ? "text-emerald-700 dark:text-emerald-400 font-semibold"
                                    : "text-muted-foreground"
                                }`}
                              >
                                {/[a-z]/.test(newWebmasterPass) ? "✓" : "○"}{" "}
                                Lowercase
                              </span>
                              <span
                                className={`flex items-center gap-1 ${
                                  /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(
                                    newWebmasterPass
                                  )
                                    ? "text-emerald-700 dark:text-emerald-400 font-semibold"
                                    : "text-muted-foreground"
                                }`}
                              >
                                {/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(
                                  newWebmasterPass
                                )
                                  ? "✓"
                                  : "○"}{" "}
                                Number/Sym
                              </span>
                            </div>
                          )}
                        </AdminField>

                        <AdminField label="Confirm New Password">
                          <div className="relative">
                            <input
                              type={
                                showConfirmWebmasterPass ? "text" : "password"
                              }
                              value={confirmWebmasterPass}
                              onChange={(e) =>
                                setConfirmWebmasterPass(e.target.value)
                              }
                              placeholder="Re-enter new password to confirm"
                              className={`${ADMIN_INPUT_CLASS} pr-10`}
                              autoComplete="new-password"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setShowConfirmWebmasterPass(
                                  !showConfirmWebmasterPass
                                )
                              }
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                              tabIndex={-1}
                            >
                              {showConfirmWebmasterPass ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                          {confirmWebmasterPass &&
                            newWebmasterPass !== confirmWebmasterPass && (
                              <p className="text-xs text-destructive font-semibold mt-1">
                                Passwords do not match.
                              </p>
                            )}
                        </AdminField>

                        <AdminActionButton
                          type="submit"
                          variant="primary"
                          icon={Save}
                          loading={updatingWebmasterPass}
                          disabled={
                            !currentWebmasterPass ||
                            !newWebmasterPass ||
                            newWebmasterPass !== confirmWebmasterPass
                          }
                        >
                          Update Webmaster Password
                        </AdminActionButton>
                      </form>
                    </AdminCard>

                    <div className="space-y-6">
                      <AdminCard className="space-y-4">
                        <AdminCardTitle
                          icon={Mail}
                          title="Webmaster Password Reset Link"
                          helper="Send a secure password recovery link to the verified Webmaster session email address."
                        />

                        <div className="flex flex-col gap-3 p-4 rounded-xl bg-muted/30 border border-border">
                          <div className="space-y-1">
                            <p className="text-xs font-semibold text-foreground">
                              Recipient:{" "}
                              <span className="font-mono text-primary">
                                {user?.email ||
                                  profile?.email ||
                                  "No verified email on session"}
                              </span>
                            </p>
                            <p className="text-xs text-muted-foreground">
                              LinkCloud uses Firebase Authentication secure email
                              action handlers (
                              <code className="font-mono text-foreground">
                                /acctmgmt?mode=resetPassword
                              </code>
                              ).
                            </p>
                          </div>
                          <div>
                            <AdminActionButton
                              variant="secondary"
                              icon={Mail}
                              loading={sendingResetEmail}
                              disabled={
                                resetEmailCooldown > 0 ||
                                (!user?.email && !profile?.email)
                              }
                              onClick={handleSendWebmasterPasswordReset}
                            >
                              {resetEmailCooldown > 0
                                ? `Resend in ${resetEmailCooldown}s`
                                : "Dispatch Password Reset Link"}
                            </AdminActionButton>
                          </div>
                        </div>
                      </AdminCard>

                      <AdminCard
                        compact
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-start gap-3">
                          <History className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                          <p className="text-xs text-muted-foreground">
                            Authentication forensic events (
                            <code className="font-mono text-foreground">
                              /auth_event_logs
                            </code>
                            ) and system audit logs are consolidated in the{" "}
                            <strong className="text-foreground">
                              Audit Logs
                            </strong>{" "}
                            tab.
                          </p>
                        </div>
                        <AdminActionButton
                          variant="secondary"
                          size="sm"
                          onClick={() => setTab("auditLog")}
                        >
                          View Audit Logs
                        </AdminActionButton>
                      </AdminCard>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: UNIFIED CONTENT MANAGEMENT (About & Help + Support & Grievance + Legal Pages) */}
              {tab === "contentManagement" && (
                <div className="space-y-6">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3.5 sm:p-4">
                    <div className="min-w-0">
                      <h2 className="text-sm sm:text-base font-semibold text-foreground">
                        Content Management
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        Manage public page headings, introductions, content, and SEO in English and Hindi across three sections.
                      </p>
                    </div>
                    <div
                      role="tablist"
                      aria-label="Content Management sections"
                      className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-muted border border-border self-start lg:self-center"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={contentSection === "aboutHelp"}
                        onClick={() => openContentManagement("aboutHelp")}
                        className={`px-3.5 min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          contentSection === "aboutHelp"
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        About &amp; Help (3)
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={contentSection === "supportGrievance"}
                        onClick={() => openContentManagement("supportGrievance")}
                        className={`px-3.5 min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          contentSection === "supportGrievance"
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Support &amp; Grievance (2)
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={contentSection === "legal"}
                        onClick={() => openContentManagement("legal")}
                        className={`px-3.5 min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          contentSection === "legal"
                            ? "bg-card text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Legal Pages (4)
                      </button>
                    </div>
                  </div>

                  {contentSection === "aboutHelp" && (
                    <div className="space-y-6">
                      <CmsPagesManager
                        pages={cmsPages}
                        loading={cmsLoading}
                        user={user}
                        filterSlugs={["about", "help", "faq"]}
                        title="About & Help"
                        subtitle="Manage About LinkCloud, the Help Center main page, and FAQ Page Content & SEO. Individual FAQ records stay in FAQ Management, and Help Center articles stay in Help Center Article Management."
                        showSeedButton={false}
                        onEditPage={(pg) => {
                          setCmsEditorInitialTab("content");
                          setEditingCmsPage(pg);
                        }}
                        onPreviewPage={(pg) => {
                          setCmsEditorInitialTab("preview");
                          setEditingCmsPage(pg);
                        }}
                        onRefreshState={refreshCmsAndContent}
                      />
                    </div>
                  )}

                  {contentSection === "supportGrievance" && (
                    <div className="space-y-6">
                      <CmsPagesManager
                        pages={cmsPages}
                        loading={cmsLoading}
                        user={user}
                        filterSlugs={["contact", "complaint"]}
                        title="Support & Grievance"
                        subtitle="Manage introductory copy, headings, and SEO metadata shown above the live Contact Us and Grievance Desk forms. Channels and social links remain in Contact & Social; master form toggles remain in System Toggles."
                        showSeedButton={false}
                        onEditPage={(pg) => {
                          setCmsEditorInitialTab("content");
                          setEditingCmsPage(pg);
                        }}
                        onPreviewPage={(pg) => {
                          setCmsEditorInitialTab("preview");
                          setEditingCmsPage(pg);
                        }}
                        onRefreshState={refreshCmsAndContent}
                      />
                    </div>
                  )}

                  {contentSection === "legal" && (
                    <div className="space-y-6">
                      <CmsPagesManager
                        pages={cmsPages}
                        loading={cmsLoading}
                        user={user}
                        filterSlugs={["privacy", "terms", "dmca", "disclaimer"]}
                        title="Legal Pages"
                        subtitle="Manage Privacy Policy, Terms & Conditions, DMCA & Copyright Takedown Policy, and Legal Disclaimer. Templates always load as drafts and require owner review."
                        showSeedButton={false}
                        defaultExpandLegalTools={true}
                        onEditPage={(pg) => {
                          setCmsEditorInitialTab("content");
                          setEditingCmsPage(pg);
                        }}
                        onPreviewPage={(pg) => {
                          setCmsEditorInitialTab("preview");
                          setEditingCmsPage(pg);
                        }}
                        onRefreshState={refreshCmsAndContent}
                      />
                    </div>
                  )}

                  {/* Single Global Restore Defaults at the bottom of Content Management */}
                  <AdminCard
                    compact
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-dashed"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-sm font-semibold text-foreground">
                        Restore Defaults
                      </p>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Safely restores only missing default drafts for the 6 core pages: About LinkCloud, Help Center, and the four Legal Pages. Existing pages, revisions, publication states, FAQ Page Content &amp; SEO, Contact Us, Grievance Desk, FAQ records, Help Center Articles, and Contact &amp; Social settings are never modified.
                      </p>
                    </div>
                    <AdminActionButton
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon={RotateCcw}
                      loading={globalRestoreLoading}
                      onClick={handlePreviewGlobalRestore}
                      className="min-h-[44px] sm:min-h-[38px] shrink-0 self-start sm:self-center"
                    >
                      Restore Defaults
                    </AdminActionButton>
                  </AdminCard>
                </div>
              )}

              {/* TAB 4: FAQ MANAGEMENT */}
              {tab === "faq" && (
                <div className="space-y-6">
                <AdminCard className="space-y-4">
                  <AdminCardTitle
                    icon={HelpCircle}
                    title="FAQ Management"
                    helper={
                      <>
                        Create, edit, preview, enable/disable, and reorder FAQ
                        records (duplicate questions rejected server-side). Edit
                        the <code className="font-mono">/faq</code> page heading,
                        intro copy, and SEO in Content Management → About &amp;
                        Help.
                      </>
                    }
                    right={
                      <div className="flex flex-wrap items-center gap-2">
                        <AdminActionButton
                          variant="secondary"
                          size="card"
                          icon={Sparkles}
                          loading={faqFillLoading}
                          disabled={faqRestoring || faqs.length === 0}
                          onClick={handlePreviewFillFaqTranslations}
                        >
                          Fill Missing Translations
                        </AdminActionButton>
                        <AdminActionButton
                          variant="secondary"
                          size="card"
                          icon={RotateCcw}
                          disabled={faqRestoring}
                          onClick={() => setFaqRestoreOpen(true)}
                        >
                          Restore Missing Defaults
                        </AdminActionButton>
                        <AdminActionButton
                          variant="primary"
                          size="card"
                          icon={Plus}
                          onClick={() => {
                            setEditingFaq(null);
                            setFaqPreviewMode(false);
                            setFaqEditLang("en");
                            setFaqForm({
                              question: "",
                              answer: "",
                              category: "General",
                              questionEn: "",
                              answerEn: "",
                              categoryEn: "General",
                              questionHi: "",
                              answerHi: "",
                              categoryHi: FAQ_CATEGORY_MAP_EN_TO_HI.General,
                              sortOrder: faqs.length + 1,
                              enabled: true,
                              status: "draft",
                            });
                            setFaqModalOpen(true);
                          }}
                        >
                          Add FAQ Item
                        </AdminActionButton>
                      </div>
                    }
                  />

                  {faqs.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                      <span className="font-semibold text-foreground">{faqs.length} FAQs</span>
                      <span aria-hidden="true">·</span>
                      <AdminBadge variant={faqCoverageStats.missingHi > 0 ? "warning" : "success"}>
                        {faqCoverageStats.missingHi > 0
                          ? `${faqCoverageStats.missingHi} missing HI`
                          : "All HI present"}
                      </AdminBadge>
                      <AdminBadge variant={faqCoverageStats.missingEn > 0 ? "warning" : "success"}>
                        {faqCoverageStats.missingEn > 0
                          ? `${faqCoverageStats.missingEn} missing EN`
                          : "All EN present"}
                      </AdminBadge>
                    </div>
                  )}

                  {faqFillPlan && (
                    <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-primary">
                            Translation Fill Dry-Run Preview (No Changes Saved Yet)
                          </p>
                          <p className="text-muted-foreground">{faqFillPlan.message}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <AdminActionButton
                            variant="secondary"
                            size="sm"
                            onClick={() => setFaqFillPlan(null)}
                          >
                            Cancel
                          </AdminActionButton>
                          {faqFillPlan.eligibleCount > 0 && (
                            <AdminActionButton
                              variant="primary"
                              size="sm"
                              loading={faqFillLoading}
                              onClick={handleApplyFillFaqTranslations}
                            >
                              Apply to {faqFillPlan.eligibleCount} Unedited Default(s)
                            </AdminActionButton>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground tabular-nums">
                        <span>Scanned: {faqFillPlan.totalScanned}</span>
                        <span>Eligible unedited: {faqFillPlan.eligibleCount}</span>
                        <span>Already complete: {faqFillPlan.alreadyCompleteIds.length}</span>
                        <span>Skipped edited: {faqFillPlan.skippedEditedIds.length}</span>
                        <span>Skipped custom: {faqFillPlan.skippedCustomIds.length}</span>
                      </div>
                    </div>
                  )}

                  {faqs.length === 0 ? (
                    <AdminEmptyState
                      icon={HelpCircle}
                      message="No FAQ entries yet."
                      helper='Click "Restore Missing Defaults" to install the 25 default bilingual (EN + HI) FAQs as Draft + Enabled, or add a custom question.'
                      action={
                        <AdminActionButton
                          variant="secondary"
                          size="sm"
                          icon={RotateCcw}
                          disabled={faqRestoring}
                          onClick={() => setFaqRestoreOpen(true)}
                        >
                          Restore Missing Defaults
                        </AdminActionButton>
                      }
                    />
                  ) : (
                    <div className="space-y-3">
                      {/* FAQ Filter Bar */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        <input
                          type="search"
                          value={faqSearch}
                          onChange={(e) => setFaqSearch(e.target.value)}
                          placeholder="Search EN/HI question or answer..."
                          aria-label="Search FAQ entries"
                          className={ADMIN_INPUT_CLASS}
                        />
                        <select
                          value={faqCategoryFilter}
                          onChange={(e) => setFaqCategoryFilter(e.target.value)}
                          aria-label="Filter FAQs by category"
                          className={ADMIN_SELECT_CLASS}
                        >
                          {faqCategories.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat === "ALL" ? "All Categories" : cat}
                            </option>
                          ))}
                        </select>
                        <select
                          value={faqStatusFilter}
                          onChange={(e) =>
                            setFaqStatusFilter(
                              e.target.value as "ALL" | "published" | "draft" | "disabled"
                            )
                          }
                          aria-label="Filter FAQs by status"
                          className={ADMIN_SELECT_CLASS}
                        >
                          <option value="ALL">All Statuses</option>
                          <option value="published">Published</option>
                          <option value="draft">Draft</option>
                          <option value="disabled">Disabled</option>
                        </select>
                        <select
                          value={faqCoverageFilter}
                          onChange={(e) =>
                            setFaqCoverageFilter(e.target.value as TranslationCoverageFilter)
                          }
                          aria-label="Filter FAQs by translation coverage"
                          className={ADMIN_SELECT_CLASS}
                        >
                          <option value="all">All Languages</option>
                          <option value="missing_hi">Missing Hindi</option>
                          <option value="missing_en">Missing English</option>
                          <option value="complete">EN + HI Complete</option>
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs">
                        <label className="flex items-center gap-2 font-medium text-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            className="w-4 h-4 accent-primary"
                            checked={
                              filteredFaqs.length > 0 &&
                              filteredFaqs.every((item) => selectedFaqIds.includes(item.id))
                            }
                            onChange={(e) =>
                              setSelectedFaqIds(
                                e.target.checked ? filteredFaqs.map((item) => item.id) : []
                              )
                            }
                          />
                          <span>
                            {selectedFaqIds.length > 0
                              ? `${selectedFaqIds.length} selected`
                              : faqFiltersActive
                              ? `Select visible (${filteredFaqs.length})`
                              : `Select all (${faqs.length})`}
                          </span>
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                          <AdminActionButton
                            type="button"
                            size="sm"
                            variant="primary"
                            disabled={selectedFaqIds.length === 0 || faqBulkSaving}
                            onClick={() => setPendingFaqBulkAction("publish")}
                          >
                            Publish selected
                          </AdminActionButton>
                          <AdminActionButton
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={selectedFaqIds.length === 0 || faqBulkSaving}
                            onClick={() => setPendingFaqBulkAction("unpublish")}
                          >
                            Set Draft
                          </AdminActionButton>
                          <AdminActionButton
                            type="button"
                            size="sm"
                            variant="success-ghost"
                            disabled={selectedFaqIds.length === 0 || faqBulkSaving}
                            onClick={() => setPendingFaqBulkAction("enable")}
                          >
                            Enable selected
                          </AdminActionButton>
                          <AdminActionButton
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={selectedFaqIds.length === 0 || faqBulkSaving}
                            onClick={() => setPendingFaqBulkAction("disable")}
                          >
                            Disable selected
                          </AdminActionButton>
                        </div>
                      </div>
                      {filteredFaqs.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground space-y-2">
                          <p>No FAQ items match the active filters.</p>
                          <button
                            type="button"
                            onClick={() => {
                              setFaqSearch("");
                              setFaqCategoryFilter("ALL");
                              setFaqStatusFilter("ALL");
                              setFaqCoverageFilter("all");
                            }}
                            className="text-primary font-semibold underline cursor-pointer"
                          >
                            Clear filters
                          </button>
                        </div>
                      ) : (
                      filteredFaqs.map((f, i) => (
                        <AdminRow key={f.id} dimmed={f.enabled === false}>
                          <div className="flex items-start gap-3 flex-1 min-w-0">
                            <input
                              type="checkbox"
                              aria-label={`Select FAQ ${f.sortOrder || i + 1}`}
                              className="w-4 h-4 mt-1 accent-primary shrink-0"
                              checked={selectedFaqIds.includes(f.id)}
                              onChange={(e) =>
                                setSelectedFaqIds((prev) =>
                                  e.target.checked
                                    ? Array.from(new Set([...prev, f.id]))
                                    : prev.filter((id) => id !== f.id)
                                )
                              }
                            />
                          {(() => {
                            const faqCov = getFaqTranslationCoverage(f);
                            const bothFaq = resolveFaqTranslations(f);
                            return (
                              <div className="space-y-1 flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <AdminBadge
                                    variant={
                                      f.status === "draft" ? "warning" : "success"
                                    }
                                  >
                                    {f.status === "draft" ? "Draft" : "Published"}
                                  </AdminBadge>
                                  {!f.enabled && (
                                    <AdminBadge variant="danger">
                                      Disabled
                                    </AdminBadge>
                                  )}
                                  <AdminBadge variant={faqCov.hasEn ? "success" : "warning"}>
                                    EN{faqCov.hasEn ? "" : " !"}
                                  </AdminBadge>
                                  <AdminBadge variant={faqCov.hasHi ? "success" : "warning"}>
                                    HI{faqCov.hasHi ? "" : " !"}
                                  </AdminBadge>
                                  <span className="text-[11px] text-muted-foreground">
                                    #{f.sortOrder || i + 1} · {bothFaq.en.category || f.category}
                                  </span>
                                </div>
                                <h3 className="font-semibold text-sm text-foreground">
                                  {bothFaq.en.question || f.question}
                                </h3>
                                <p className="text-xs text-muted-foreground line-clamp-2">
                                  {bothFaq.en.answer || f.answer}
                                </p>
                              </div>
                            );
                          })()}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 self-end sm:self-center shrink-0">
                            <AdminActionButton
                              variant="secondary"
                              size="icon"
                              icon={MoveUp}
                              disabled={i === 0 || faqFiltersActive}
                              onClick={() => handleMoveFaq(i, -1)}
                              title={faqFiltersActive ? "Clear filters to reorder" : "Move Up"}
                              aria-label="Move FAQ up"
                            />
                            <AdminActionButton
                              variant="secondary"
                              size="icon"
                              icon={MoveDown}
                              disabled={i === faqs.length - 1 || faqFiltersActive}
                              onClick={() => handleMoveFaq(i, 1)}
                              title={faqFiltersActive ? "Clear filters to reorder" : "Move Down"}
                              aria-label="Move FAQ down"
                            />
                            <AdminActionButton
                              variant={
                                f.status === "draft" ? "primary" : "secondary"
                              }
                              size="sm"
                              onClick={() => handleToggleFaqStatus(f)}
                            >
                              {f.status === "draft" ? "Publish" : "Set Draft"}
                            </AdminActionButton>
                            <AdminActionButton
                              variant={
                                f.enabled !== false
                                  ? "success-ghost"
                                  : "secondary"
                              }
                              size="sm"
                              onClick={() => handleToggleFaqEnabled(f)}
                            >
                              {f.enabled !== false ? "Enabled" : "Disabled"}
                            </AdminActionButton>
                            <AdminActionButton
                              variant="secondary"
                              size="icon"
                              icon={Edit2}
                              onClick={() => {
                                const bothFaq = resolveFaqTranslations(f);
                                setEditingFaq(f);
                                setFaqPreviewMode(false);
                                setFaqEditLang(bothFaq.en.question ? "en" : "hi");
                                setFaqForm({
                                  question: f.question,
                                  answer: f.answer,
                                  category: f.category || "General",
                                  questionEn: bothFaq.en.question,
                                  answerEn: bothFaq.en.answer,
                                  categoryEn: bothFaq.en.category || "General",
                                  questionHi: bothFaq.hi.question,
                                  answerHi: bothFaq.hi.answer,
                                  categoryHi: bothFaq.hi.category || FAQ_CATEGORY_MAP_EN_TO_HI.General,
                                  sortOrder: f.sortOrder || i + 1,
                                  enabled: f.enabled !== false,
                                  status:
                                    f.status === "draft"
                                      ? "draft"
                                      : "published",
                                });
                                setFaqModalOpen(true);
                              }}
                              title="Edit FAQ"
                              aria-label={`Edit ${f.question}`}
                            />
                            <AdminActionButton
                              variant="danger-ghost"
                              size="icon"
                              icon={Trash2}
                              onClick={() => handleDeleteFaq(f.id)}
                              title="Delete FAQ"
                              aria-label={`Delete ${f.question}`}
                            />
                          </div>
                        </AdminRow>
                      ))
                      )}
                    </div>
                  )}
                </AdminCard>

                <AdminCard compact className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-sm font-semibold text-foreground">
                      FAQ Page Content &amp; SEO
                    </p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Edit the <code className="font-mono text-foreground">/faq</code>{" "}
                      heading, bilingual introduction, and SEO metadata inside
                      Content Management → About &amp; Help. FAQ questions and
                      answers stay exclusively in this tab.
                    </p>
                  </div>
                  <AdminActionButton
                    variant="secondary"
                    size="sm"
                    onClick={() => openContentManagement("aboutHelp")}
                    className="shrink-0 self-start sm:self-center"
                  >
                    Open About &amp; Help
                  </AdminActionButton>
                </AdminCard>
                </div>
              )}

              {/* TAB: HELP CENTER ARTICLE MANAGEMENT */}
              {tab === "helpArticles" && (
                <div className="space-y-6">
                {/* Help Center Articles */}
                <AdminCard className="space-y-4">
                  <AdminCardTitle
                    icon={HelpCircle}
                    title="Help Center Articles"
                    helper='Manage bilingual Help Center guides. Deleted default articles stay deleted across reloads — use "Restore Missing Defaults" to recreate only missing default IDs as Draft + Enabled. Existing edited and custom articles are never overwritten. Automatic code-change detection is not enabled; use the Outdated flag when features change.'
                    right={
                      <div className="flex flex-wrap items-center gap-2">
                        <AdminActionButton
                          variant="secondary"
                          size="card"
                          icon={RotateCcw}
                          disabled={helpRestoring}
                          onClick={() => setHelpRestoreOpen(true)}
                        >
                          Restore Missing Defaults
                        </AdminActionButton>
                        <AdminActionButton
                          variant="primary"
                          size="card"
                          icon={Plus}
                          onClick={handleOpenCreateArticle}
                        >
                          Add Article
                        </AdminActionButton>
                      </div>
                    }
                  />

                  {helpArticles.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                      <span className="font-semibold text-foreground">
                        {helpArticles.length} articles
                      </span>
                      <span aria-hidden="true">·</span>
                      <AdminBadge variant={helpCoverageStats.missingHi > 0 ? "warning" : "success"}>
                        {helpCoverageStats.missingHi > 0
                          ? `${helpCoverageStats.missingHi} missing HI`
                          : "All HI present"}
                      </AdminBadge>
                      <AdminBadge variant={helpCoverageStats.missingEn > 0 ? "warning" : "success"}>
                        {helpCoverageStats.missingEn > 0
                          ? `${helpCoverageStats.missingEn} missing EN`
                          : "All EN present"}
                      </AdminBadge>
                    </div>
                  )}

                  {helpArticles.length === 0 ? (
                    <AdminEmptyState
                      icon={HelpCircle}
                      message="No Help Center articles created yet."
                      helper='Click "Restore Missing Defaults" to install default articles as Draft + Enabled, or "Add Article" to create a custom guide.'
                      action={
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <AdminActionButton
                            variant="secondary"
                            size="sm"
                            icon={RotateCcw}
                            disabled={helpRestoring}
                            onClick={() => setHelpRestoreOpen(true)}
                          >
                            Restore Missing Defaults
                          </AdminActionButton>
                          <AdminActionButton
                            variant="primary"
                            size="sm"
                            icon={Plus}
                            onClick={handleOpenCreateArticle}
                          >
                            Add Article
                          </AdminActionButton>
                        </div>
                      }
                    />
                  ) : (
                    <div className="space-y-3">
                      {/* Help Articles Filter Bar */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                        <input
                          type="search"
                          value={helpSearch}
                          onChange={(e) => setHelpSearch(e.target.value)}
                          placeholder="Search title, ID, or category..."
                          aria-label="Search Help Center articles"
                          className={ADMIN_INPUT_CLASS}
                        />
                        <select
                          value={helpCategoryFilter}
                          onChange={(e) => setHelpCategoryFilter(e.target.value)}
                          aria-label="Filter Help Center by category"
                          className={ADMIN_SELECT_CLASS}
                        >
                          {helpCategories.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat === "ALL" ? "All Categories" : cat}
                            </option>
                          ))}
                        </select>
                        <select
                          value={helpAudienceFilter}
                          onChange={(e) =>
                            setHelpAudienceFilter(e.target.value as "ALL" | HelpArticleAudience)
                          }
                          aria-label="Filter Help Center by audience"
                          className={ADMIN_SELECT_CLASS}
                        >
                          <option value="ALL">All Audiences</option>
                          <option value="public">Public Visitor</option>
                          <option value="member">Registered Member</option>
                          <option value="webmaster">Webmaster Only</option>
                        </select>
                        <select
                          value={helpStatusFilter}
                          onChange={(e) =>
                            setHelpStatusFilter(
                              e.target.value as "ALL" | "published" | "draft" | "disabled" | "outdated"
                            )
                          }
                          aria-label="Filter Help Center by status"
                          className={ADMIN_SELECT_CLASS}
                        >
                          <option value="ALL">All Statuses</option>
                          <option value="published">Published</option>
                          <option value="draft">Draft</option>
                          <option value="disabled">Disabled</option>
                          <option value="outdated">Flagged Outdated</option>
                        </select>
                        <select
                          value={helpCoverageFilter}
                          onChange={(e) =>
                            setHelpCoverageFilter(e.target.value as TranslationCoverageFilter)
                          }
                          aria-label="Filter Help Center by translation coverage"
                          className={ADMIN_SELECT_CLASS}
                        >
                          <option value="all">All Languages</option>
                          <option value="missing_hi">Missing Hindi</option>
                          <option value="missing_en">Missing English</option>
                          <option value="complete">EN + HI Complete</option>
                        </select>
                      </div>

                      <div className="space-y-2 rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <label className="flex items-center gap-2 font-medium text-foreground cursor-pointer">
                              <input
                                type="checkbox"
                                aria-label="Select Help Center articles (max 10 per chunk)"
                                className="w-4 h-4 accent-primary"
                                disabled={helpBulkSaving}
                                checked={
                                  helpArticles.length > 0 &&
                                  selectedHelpArticleIds.length ===
                                    Math.min(helpArticles.length, HELP_ARTICLE_BULK_CHUNK_SIZE)
                                }
                                onChange={(e) => {
                                  setHelpBulkScope("selected");
                                  setSelectedHelpArticleIds(
                                    e.target.checked
                                      ? helpArticles
                                          .slice(0, HELP_ARTICLE_BULK_CHUNK_SIZE)
                                          .map((item) => item.id)
                                      : []
                                  );
                                }}
                              />
                              <span>
                                {selectedHelpArticleIds.length > 0
                                  ? `${selectedHelpArticleIds.length} / ${Math.min(helpArticles.length, HELP_ARTICLE_BULK_CHUNK_SIZE)} selected`
                                  : `Select chunk (${Math.min(helpArticles.length, HELP_ARTICLE_BULK_CHUNK_SIZE)})`}
                              </span>
                            </label>
                            <span className="text-[11px] text-muted-foreground">
                              Max {HELP_ARTICLE_BULK_CHUNK_SIZE} per request chunk
                            </span>
                            {selectedHelpArticleIds.length > 0 && (
                              <button
                                type="button"
                                disabled={helpBulkSaving}
                                onClick={() => {
                                  setSelectedHelpArticleIds([]);
                                  setHelpBulkScope("selected");
                                }}
                                className="text-[11px] underline text-muted-foreground hover:text-foreground disabled:opacity-50"
                              >
                                Clear
                              </button>
                            )}
                            {helpArticles.length > HELP_ARTICLE_BULK_CHUNK_SIZE && (
                              <button
                                type="button"
                                disabled={helpBulkSaving}
                                onClick={() =>
                                  setHelpBulkScope((prev) => (prev === "all" ? "selected" : "all"))
                                }
                                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                                  helpBulkScope === "all"
                                    ? "border-primary bg-primary/10 text-primary"
                                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {helpBulkScope === "all"
                                  ? `Queued: All ${Math.min(helpArticles.length, HELP_ARTICLE_BULK_MAX_IDS)} (chunks of ${HELP_ARTICLE_BULK_CHUNK_SIZE})`
                                  : `Process all ${Math.min(helpArticles.length, HELP_ARTICLE_BULK_MAX_IDS)} in chunks of ${HELP_ARTICLE_BULK_CHUNK_SIZE}`}
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <AdminActionButton
                              type="button"
                              size="sm"
                              variant="primary"
                              disabled={
                                helpBulkSaving ||
                                (helpBulkScope === "selected" &&
                                  selectedHelpArticleIds.length === 0)
                              }
                              onClick={() => setPendingHelpBulkAction("publish")}
                            >
                              {helpBulkScope === "all"
                                ? `Publish all (${Math.min(helpArticles.length, HELP_ARTICLE_BULK_MAX_IDS)})`
                                : "Publish selected"}
                            </AdminActionButton>
                            <AdminActionButton
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={
                                helpBulkSaving ||
                                (helpBulkScope === "selected" &&
                                  selectedHelpArticleIds.length === 0)
                              }
                              onClick={() => setPendingHelpBulkAction("unpublish")}
                            >
                              {helpBulkScope === "all" ? "Set all Draft" : "Set Draft"}
                            </AdminActionButton>
                            <AdminActionButton
                              type="button"
                              size="sm"
                              variant="success-ghost"
                              disabled={
                                helpBulkSaving ||
                                (helpBulkScope === "selected" &&
                                  selectedHelpArticleIds.length === 0)
                              }
                              onClick={() => setPendingHelpBulkAction("enable")}
                            >
                              {helpBulkScope === "all"
                                ? `Enable all (${Math.min(helpArticles.length, HELP_ARTICLE_BULK_MAX_IDS)})`
                                : "Enable selected"}
                            </AdminActionButton>
                            <AdminActionButton
                              type="button"
                              size="sm"
                              variant="secondary"
                              disabled={
                                helpBulkSaving ||
                                (helpBulkScope === "selected" &&
                                  selectedHelpArticleIds.length === 0)
                              }
                              onClick={() => setPendingHelpBulkAction("disable")}
                            >
                              {helpBulkScope === "all"
                                ? `Disable all (${Math.min(helpArticles.length, HELP_ARTICLE_BULK_MAX_IDS)})`
                                : "Disable selected"}
                            </AdminActionButton>
                          </div>
                        </div>

                        {helpBulkProgress && (
                          <div
                            role="status"
                            aria-live="polite"
                            className="space-y-1.5 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-foreground">
                              <span>
                                Processing chunk {Math.min(helpBulkProgress.completedChunks + 1, helpBulkProgress.totalChunks)} / {helpBulkProgress.totalChunks} ({helpBulkProgress.processedCount} / {helpBulkProgress.totalCount} articles)
                              </span>
                              <span>
                                {Math.round(
                                  (helpBulkProgress.processedCount /
                                    Math.max(1, helpBulkProgress.totalCount)) *
                                    100
                                )}
                                %
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full bg-primary transition-all duration-200"
                                style={{
                                  width: `${Math.min(
                                    100,
                                    Math.round(
                                      (helpBulkProgress.processedCount /
                                        Math.max(1, helpBulkProgress.totalCount)) *
                                        100
                                    )
                                  )}%`,
                                }}
                              />
                            </div>
                          </div>
                        )}

                        {!helpBulkSaving && helpBulkSummary && (
                          <div
                            role="status"
                            className={`space-y-2 rounded-lg border px-3 py-2 text-[11px] ${
                              helpBulkSummary.auditFailedIds.length > 0 ||
                              helpBulkSummary.failedIds.length > 0 ||
                              helpBulkSummary.interrupted
                                ? "border-amber-500/40 bg-amber-500/10 text-foreground"
                                : "border-emerald-500/30 bg-emerald-500/10 text-foreground"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="font-semibold">
                                Last bulk {helpBulkLabel(helpBulkSummary.action)}:{" "}
                                {helpBulkSummary.auditFailedIds.length > 0
                                  ? `${Math.max(0, helpBulkSummary.updatedIds.length - helpBulkSummary.auditFailedIds.length)} updated, ${helpBulkSummary.auditFailedIds.length} updated but audit logging failed`
                                  : `${helpBulkSummary.updatedIds.length} updated`}
                                {helpBulkSummary.unchangedIds.length > 0
                                  ? `, ${helpBulkSummary.unchangedIds.length} unchanged`
                                  : ""}
                                {helpBulkSummary.skippedIds.length > 0
                                  ? `, ${helpBulkSummary.skippedIds.length} missing`
                                  : ""}
                                {helpBulkSummary.failedIds.length > 0
                                  ? `, ${helpBulkSummary.failedIds.length} failed`
                                  : ""}
                                {helpBulkSummary.unprocessedIds.length > 0
                                  ? `, ${helpBulkSummary.unprocessedIds.length} remaining`
                                  : ""}
                                {" · "}
                                {helpBulkSummary.completedChunks}/{helpBulkSummary.totalChunks} chunk(s)
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                {helpBulkSummary.auditFailedIds.length > 0 && (
                                  <AdminActionButton
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    disabled={helpBulkAuditRetrySaving || helpBulkSaving}
                                    onClick={handleRetryHelpBulkAuditLogs}
                                  >
                                    {helpBulkAuditRetrySaving
                                      ? "Retrying audit logs…"
                                      : `Retry failed audit logs (${helpBulkSummary.auditFailedIds.length})`}
                                  </AdminActionButton>
                                )}
                                {helpBulkSummary.failedIds.length +
                                  helpBulkSummary.unprocessedIds.length >
                                  0 && (
                                  <AdminActionButton
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    disabled={helpBulkSaving || helpBulkAuditRetrySaving}
                                    onClick={handleResumeHelpBulkRemaining}
                                  >
                                    Resume remaining (
                                    {
                                      Array.from(
                                        new Set([
                                          ...helpBulkSummary.failedIds,
                                          ...helpBulkSummary.unprocessedIds,
                                        ])
                                      ).length
                                    }
                                    )
                                  </AdminActionButton>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setHelpBulkSummary(null)}
                                  className="underline text-muted-foreground hover:text-foreground"
                                >
                                  Dismiss
                                </button>
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {helpBulkSummary.chunkResults.map((chunk) => (
                                <span
                                  key={`${chunk.chunkIndex}-${chunk.idempotencyKey}`}
                                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] ${
                                    chunk.status === "success"
                                      ? "border-emerald-500/30 bg-emerald-500/10"
                                      : "border-amber-500/40 bg-amber-500/15"
                                  }`}
                                >
                                  Chunk {chunk.chunkIndex}: {chunk.message}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                      {filteredHelpArticles.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground space-y-2">
                          <p>No Help Center articles match the active filters.</p>
                          <button
                            type="button"
                            onClick={() => {
                              setHelpSearch("");
                              setHelpCategoryFilter("ALL");
                              setHelpAudienceFilter("ALL");
                              setHelpStatusFilter("ALL");
                              setHelpCoverageFilter("all");
                            }}
                            className="text-primary font-semibold underline cursor-pointer"
                          >
                            Clear filters
                          </button>
                        </div>
                      ) : (
                      filteredHelpArticles.map((article, idx) => {
                        const audienceKey: HelpArticleAudience =
                          article.audience === "member" || article.audience === "webmaster"
                            ? article.audience
                            : "public";
                        const createdIst = formatIstTimestamp(article.createdAt);
                        const updatedIst = formatIstTimestamp(article.updatedAt);
                        const restoredIst = formatIstTimestamp(article.restoredAt);
                        const isSelected = selectedHelpArticleIds.includes(article.id);
                        const chunkLimitReached =
                          !isSelected &&
                          selectedHelpArticleIds.length >= HELP_ARTICLE_BULK_CHUNK_SIZE;
                        const langLabel =
                          article.language === "hi"
                            ? "HI"
                            : article.language === "bilingual"
                            ? "EN/HI"
                            : "EN";
                        const stepCount = Array.isArray(article.steps) ? article.steps.length : 0;
                        return (
                          <AdminRow
                            key={article.id}
                            dimmed={article.enabled === false}
                          >
                            <div className="flex items-start gap-3 flex-1 min-w-0">
                              <input
                                type="checkbox"
                                aria-label={`Select Help Article ${article.id}`}
                                title={
                                  chunkLimitReached
                                    ? `Maximum ${HELP_ARTICLE_BULK_CHUNK_SIZE} articles per request chunk selected. Use "Process all" for sequential chunks.`
                                    : undefined
                                }
                                className="w-4 h-4 mt-1 accent-primary shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                                checked={isSelected}
                                disabled={helpBulkSaving || chunkLimitReached}
                                onChange={(e) => {
                                  setHelpBulkScope("selected");
                                  setSelectedHelpArticleIds((prev) => {
                                    if (!e.target.checked) {
                                      return prev.filter((id) => id !== article.id);
                                    }
                                    if (prev.includes(article.id)) return prev;
                                    if (prev.length >= HELP_ARTICLE_BULK_CHUNK_SIZE) {
                                      return prev;
                                    }
                                    return [...prev, article.id];
                                  });
                                }}
                              />
                            <div className="space-y-1 flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <AdminBadge
                                  variant={
                                    article.status === "draft"
                                      ? "warning"
                                      : "success"
                                  }
                                >
                                  {article.status === "draft"
                                    ? "Draft"
                                    : "Published"}
                                </AdminBadge>
                                {article.enabled === false && (
                                  <AdminBadge variant="danger">
                                    Disabled
                                  </AdminBadge>
                                )}
                                {article.outdatedFlag && (
                                  <AdminBadge variant="warning">
                                    Outdated
                                  </AdminBadge>
                                )}
                                {(() => {
                                  const hCov = getHelpArticleTranslationCoverage(article);
                                  return (
                                    <>
                                      <AdminBadge variant={hCov.hasEn && hCov.missingEnFields.length === 0 ? "success" : "warning"}>
                                        EN{hCov.missingEnFields.length > 0 ? " !" : ""}
                                      </AdminBadge>
                                      <AdminBadge variant={hCov.hasHi && hCov.missingHiFields.length === 0 ? "success" : "warning"}>
                                        HI{hCov.missingHiFields.length > 0 || !hCov.hasHi ? " !" : ""}
                                      </AdminBadge>
                                    </>
                                  );
                                })()}
                                <span className="text-[11px] text-muted-foreground">
                                  #{article.sortOrder || idx + 1} · {article.category} · {HELP_AUDIENCE_LABELS[audienceKey]} · {langLabel}
                                  {stepCount > 0 ? ` · ${stepCount} steps` : ""}
                                </span>
                              </div>
                              <h3 className="font-semibold text-sm text-foreground">
                                {article.title}
                              </h3>
                              <p className="text-xs text-muted-foreground line-clamp-1">
                                {article.summary || article.content}
                              </p>
                              <p className="text-[11px] text-muted-foreground font-mono truncate">
                                {article.id}
                                {updatedIst
                                  ? ` · Updated: ${updatedIst}`
                                  : createdIst
                                  ? ` · Created: ${createdIst}`
                                  : ""}
                                {restoredIst ? ` · Restored: ${restoredIst}` : ""}
                              </p>
                            </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 self-end sm:self-center shrink-0">
                              <AdminActionButton
                                variant="secondary"
                                size="icon"
                                icon={MoveUp}
                                disabled={idx === 0 || helpFiltersActive}
                                onClick={() => handleMoveArticle(idx, -1)}
                                title={helpFiltersActive ? "Clear filters to reorder" : "Move Up"}
                                aria-label="Move article up"
                              />
                              <AdminActionButton
                                variant="secondary"
                                size="icon"
                                icon={MoveDown}
                                disabled={idx === helpArticles.length - 1 || helpFiltersActive}
                                onClick={() => handleMoveArticle(idx, 1)}
                                title={helpFiltersActive ? "Clear filters to reorder" : "Move Down"}
                                aria-label="Move article down"
                              />
                              <AdminActionButton
                                variant={
                                  article.enabled !== false
                                    ? "success-ghost"
                                    : "secondary"
                                }
                                size="sm"
                                onClick={() =>
                                  handleToggleArticleEnabled(article)
                                }
                              >
                                {article.enabled !== false
                                  ? "Enabled"
                                  : "Disabled"}
                              </AdminActionButton>
                              <AdminActionButton
                                variant={
                                  article.status === "draft"
                                    ? "primary"
                                    : "secondary"
                                }
                                size="sm"
                                onClick={() =>
                                  handleToggleArticleStatus(article)
                                }
                              >
                                {article.status === "draft"
                                  ? "Publish"
                                  : "Set Draft"}
                              </AdminActionButton>
                              <AdminActionButton
                                variant="secondary"
                                size="icon"
                                icon={Eye}
                                onClick={() => handleOpenPreviewArticle(article)}
                                title="Preview Article"
                                aria-label={`Preview ${article.title}`}
                              />
                              <AdminActionButton
                                variant="secondary"
                                size="icon"
                                icon={Edit2}
                                onClick={() => handleOpenEditArticle(article)}
                                title="Edit Article"
                                aria-label={`Edit ${article.title}`}
                              />
                              <AdminActionButton
                                variant="danger-ghost"
                                size="icon"
                                icon={Trash2}
                                onClick={() => handleDeleteArticle(article.id)}
                                title="Delete Article"
                                aria-label={`Delete ${article.title}`}
                              />
                            </div>
                          </AdminRow>
                        );
                      })
                      )}
                    </div>
                  )}
                </AdminCard>
                </div>
              )}

              {/* TAB 9: SEARCH ANALYTICS */}
              {tab === "analytics" && (
                <AdminCard className="space-y-4">
                  <AdminCardTitle
                    icon={BarChart2}
                    title="Most Searched Keywords & Query Analytics"
                    helper="Live search query frequency tracked across directory visitors."
                    right={
                      <AdminActionButton
                        variant="secondary"
                        size="sm"
                        icon={RefreshCw}
                        loading={analyticsLoading}
                        onClick={loadSearchAnalytics}
                      >
                        {analyticsLoading ? "Refreshing..." : "Refresh"}
                      </AdminActionButton>
                    }
                  />

                  {analyticsLoading ? (
                    <AdminLoadingBox label="Loading live search analytics..." />
                  ) : analyticsError ? (
                    <AdminEmptyState
                      icon={AlertTriangle}
                      tone="danger"
                      message="Failed to load search analytics."
                      helper={analyticsError}
                      action={
                        <AdminActionButton
                          variant="primary"
                          size="sm"
                          onClick={loadSearchAnalytics}
                        >
                          Retry
                        </AdminActionButton>
                      }
                    />
                  ) : searchAnalytics.length === 0 ? (
                    <AdminEmptyState
                      icon={Search}
                      message="No search queries recorded yet."
                      helper="Directory searches submitted by visitors will appear here once recorded in /search_analytics."
                    />
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {searchAnalytics.map((item) => (
                        <AdminCard
                          key={item.id}
                          compact
                          className="flex justify-between items-center gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <p className="font-semibold text-sm text-foreground truncate">
                              "{item.keyword}"
                            </p>
                            <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                              {item.category && (
                                <span>Cat: {item.category}</span>
                              )}
                              {item.platform && (
                                <span>Plat: {item.platform}</span>
                              )}
                            </div>
                          </div>
                          <AdminBadge variant="primary" className="shrink-0">
                            {item.count} searches
                          </AdminBadge>
                        </AdminCard>
                      ))}
                    </div>
                  )}
                </AdminCard>
              )}

              {/* TAB 10: AUDIT LOGS */}
              {tab === "auditLog" && (
                <div className="space-y-6">
                  <AdminCard className="space-y-4">
                    <AdminCardTitle
                      icon={Lock}
                      title="Authentication Forensic Event Logs"
                      helper={
                        <>
                          Authoritative append-only authentication telemetry
                          from{" "}
                          <code className="text-primary font-mono">
                            /auth_event_logs
                          </code>{" "}
                          tracking login outcomes, signups, failure types, and
                          error codes without storing credentials.
                        </>
                      }
                    />

                    {authEventLogs.length === 0 ? (
                      <AdminEmptyState
                        icon={Lock}
                        message="No authentication events recorded yet."
                      />
                    ) : (
                      <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                        {authEventLogs.map((item) => (
                          <AdminRow
                            key={
                              item.id || `${item.event}-${item.timestampIso}`
                            }
                          >
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <AdminBadge
                                  variant={
                                    item.outcome === "success"
                                      ? "success"
                                      : "danger"
                                  }
                                >
                                  {item.outcome}
                                </AdminBadge>
                                <span className="font-semibold text-xs text-foreground">
                                  {item.event}
                                </span>
                                <AdminBadge
                                  variant="primary"
                                  className="font-mono"
                                >
                                  {item.method}
                                </AdminBadge>
                                <AdminBadge
                                  variant="neutral"
                                  className="font-mono"
                                >
                                  portal: {item.portal}
                                </AdminBadge>
                                {item.failureType &&
                                  item.failureType !== "none" && (
                                    <AdminBadge
                                      variant="warning"
                                      className="font-mono"
                                    >
                                      {item.failureType}
                                    </AdminBadge>
                                  )}
                                {item.errorCode && (
                                  <AdminBadge
                                    variant="danger"
                                    className="font-mono"
                                  >
                                    {item.errorCode}
                                  </AdminBadge>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                                {item.maskedIdentifier && (
                                  <span>
                                    Actor:{" "}
                                    <span className="font-mono">
                                      {item.maskedIdentifier}
                                    </span>
                                  </span>
                                )}
                                {item.uid && (
                                  <span className="font-mono">
                                    UID: {item.uid}
                                  </span>
                                )}
                                {item.errorMessage && (
                                  <span className="text-destructive">
                                    {item.errorMessage}
                                  </span>
                                )}
                              </div>
                            </div>
                            <span className="text-xs text-muted-foreground font-mono shrink-0">
                              {item.timestampIso
                                ? new Date(item.timestampIso).toLocaleString()
                                : "Recently"}
                            </span>
                          </AdminRow>
                        ))}
                      </div>
                    )}
                  </AdminCard>

                  <AdminCard className="space-y-4">
                    {(() => {
                      const parseAuditMs = (log: AuditLog): number => {
                        const raw = (log as any).createdAt || (log as any).timestamp;
                        if (!raw) return 0;
                        if (typeof raw?.toDate === "function") return raw.toDate().getTime();
                        if (typeof raw?.seconds === "number") return raw.seconds * 1000;
                        const ms = Date.parse(String(raw));
                        return Number.isFinite(ms) ? ms : 0;
                      };
                      const formatAuditDetails = (rawDetails: unknown): string => {
                        if (rawDetails === null || rawDetails === undefined) return "";
                        if (typeof rawDetails === "string") return rawDetails;
                        if (typeof rawDetails === "object") {
                          const d = rawDetails as Record<string, any>;
                          if (typeof d.summary === "string" && d.summary) return d.summary;
                          if (typeof d.reason === "string" && d.reason) return d.reason;
                          try {
                            return JSON.stringify(d);
                          } catch {
                            return String(rawDetails);
                          }
                        }
                        return String(rawDetails);
                      };
                      const filteredAuditLogs = auditLogs.filter((log) => {
                        const actionStr = String(log.action || "").toLowerCase();
                        const actorStr = String(
                          (log as any).adminEmail ||
                            (log as any).actorEmail ||
                            (log as any).actorUid ||
                            "webmaster"
                        ).toLowerCase();
                        if (auditActionFilter.trim() && !actionStr.includes(auditActionFilter.trim().toLowerCase())) {
                          return false;
                        }
                        if (auditActorFilter.trim() && !actorStr.includes(auditActorFilter.trim().toLowerCase())) {
                          return false;
                        }
                        if (auditDateFilter) {
                          const ms = parseAuditMs(log);
                          if (!ms) return false;
                          const isoDay = new Date(ms).toISOString().slice(0, 10);
                          if (isoDay !== auditDateFilter) return false;
                        }
                        return true;
                      });
                      const handleExportAuditCsv = () => {
                        if (filteredAuditLogs.length === 0) {
                          toast.info("No matching audit log entries to export.");
                          return;
                        }
                        const headers = ["Timestamp", "Action", "Actor", "Target", "Before", "After", "Details"];
                        const rows = filteredAuditLogs.map((log) => {
                          const ms = parseAuditMs(log);
                          const actor = String((log as any).adminEmail || (log as any).actorEmail || (log as any).actorUid || "webmaster");
                          const target = String((log as any).targetUid || (log as any).targetId || (log as any).targetType || "");
                          const beforeVal = (log as any).before ?? (log as any).previousValue ?? "";
                          const afterVal = (log as any).after ?? (log as any).newValue ?? "";
                          return [
                            ms ? new Date(ms).toISOString() : "",
                            String(log.action || ""),
                            actor,
                            target,
                            typeof beforeVal === "object" ? JSON.stringify(beforeVal) : String(beforeVal),
                            typeof afterVal === "object" ? JSON.stringify(afterVal) : String(afterVal),
                            formatAuditDetails(log.details),
                          ];
                        });
                        const csv = buildCsvDocument(headers, rows);
                        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
                        const url = URL.createObjectURL(blob);
                        const link = document.createElement("a");
                        link.href = url;
                        link.setAttribute("download", `linkcloud-audit-log-${new Date().toISOString().slice(0, 10)}.csv`);
                        document.body.appendChild(link);
                        link.click();
                        document.body.removeChild(link);
                        URL.revokeObjectURL(url);
                        toast.success(`Exported ${filteredAuditLogs.length} audit log entries to CSV.`);
                      };

                      return (
                        <>
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <AdminCardTitle
                              icon={History}
                              title="Webmaster System Audit Log"
                              helper="Plain-language record of who changed what, when, target, and before/after values."
                            />
                            <AdminActionButton
                              variant="secondary"
                              size="sm"
                              icon={Download}
                              onClick={handleExportAuditCsv}
                            >
                              Export CSV
                            </AdminActionButton>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <input
                              type="text"
                              aria-label="Filter audit log by action"
                              placeholder="Filter by action..."
                              value={auditActionFilter}
                              onChange={(e) => setAuditActionFilter(e.target.value)}
                              className={ADMIN_INPUT_CLASS}
                            />
                            <input
                              type="text"
                              aria-label="Filter audit log by actor"
                              placeholder="Filter by actor..."
                              value={auditActorFilter}
                              onChange={(e) => setAuditActorFilter(e.target.value)}
                              className={ADMIN_INPUT_CLASS}
                            />
                            <input
                              type="date"
                              aria-label="Filter audit log by date"
                              value={auditDateFilter}
                              onChange={(e) => setAuditDateFilter(e.target.value)}
                              className={ADMIN_INPUT_CLASS}
                            />
                          </div>

                          {filteredAuditLogs.length === 0 ? (
                            <AdminEmptyState
                              icon={History}
                              message={auditLogs.length === 0 ? "No system audit logs recorded yet." : "No audit logs match the current filters."}
                            />
                          ) : (
                            <div className="space-y-2">
                              {filteredAuditLogs.map((log) => {
                                const ms = parseAuditMs(log);
                                const formattedDate = ms ? new Date(ms).toLocaleString() : "Recently";
                                const actor = (log as any).adminEmail || (log as any).actorEmail || "webmaster";
                                const target = (log as any).targetUid || (log as any).targetId || (log as any).targetType;
                                const beforeVal = (log as any).before ?? (log as any).previousValue;
                                const afterVal = (log as any).after ?? (log as any).newValue;
                                const hasDiff = beforeVal !== undefined || afterVal !== undefined;
                                return (
                                  <AdminRow key={log.id}>
                                    <div className="space-y-1 min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <AdminBadge
                                          variant={
                                            log.action === "Settings Restored"
                                              ? "success"
                                              : log.action === "Settings Reset Failed"
                                              ? "danger"
                                              : "primary"
                                          }
                                        >
                                          {String(log.action || "").replace(/_/g, " ")}
                                        </AdminBadge>
                                        <span className="text-xs text-muted-foreground">
                                          by {actor}
                                        </span>
                                        {target && (
                                          <AdminBadge variant="neutral" className="font-mono">
                                            target: {String(target)}
                                          </AdminBadge>
                                        )}
                                        {log.operationId && (
                                          <AdminBadge variant="neutral" className="font-mono">
                                            {log.operationId}
                                          </AdminBadge>
                                        )}
                                        {Array.isArray(log.restoredKeys) && (
                                          <AdminBadge variant="neutral" className="font-mono">
                                            {log.restoredKeys.length} restored
                                          </AdminBadge>
                                        )}
                                        {Array.isArray(log.failedKeys) &&
                                          log.failedKeys.length > 0 && (
                                            <AdminBadge variant="danger" className="font-mono">
                                              {log.failedKeys.length} failed
                                            </AdminBadge>
                                          )}
                                      </div>
                                      <p className="text-xs text-muted-foreground">
                                        {(log as any).summary || formatAuditDetails(log.details)}
                                      </p>
                                      {hasDiff && (
                                        <p className="text-[11px] font-mono text-muted-foreground">
                                          before: {beforeVal !== undefined ? String(typeof beforeVal === "object" ? JSON.stringify(beforeVal) : beforeVal) : "—"} → after: {afterVal !== undefined ? String(typeof afterVal === "object" ? JSON.stringify(afterVal) : afterVal) : "—"}
                                        </p>
                                      )}
                                    </div>
                                    <span className="text-xs text-muted-foreground font-mono shrink-0">
                                      {formattedDate}
                                    </span>
                                  </AdminRow>
                                );
                              })}
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </AdminCard>

                  <DataRetentionPanel />
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* FAQ Add/Edit/Preview Modal */}
      <AdminModal
        open={faqModalOpen}
        onClose={() => setFaqModalOpen(false)}
        title={editingFaq ? "Edit FAQ Item" : "Create New FAQ Item"}
        icon={HelpCircle}
        maxWidthClass="max-w-lg"
        headerRight={
          <AdminActionButton
            variant="secondary"
            size="sm"
            icon={Eye}
            onClick={() => setFaqPreviewMode((v) => !v)}
          >
            {faqPreviewMode ? "Edit" : "Preview"}
          </AdminActionButton>
        }
      >
        {faqPreviewMode ? (
          <div className="space-y-4">
            <div className="space-y-3 p-4 rounded-xl border border-border bg-muted/20">
              <div className="flex flex-wrap items-center gap-2">
                <AdminBadge variant="primary">
                  {faqEditLang === "hi"
                    ? faqForm.categoryHi || faqForm.categoryEn
                    : faqForm.categoryEn || faqForm.category}
                </AdminBadge>
                <AdminBadge variant={faqForm.status === "draft" ? "warning" : "success"}>
                  {faqForm.status === "draft" ? "Draft" : "Published"}
                </AdminBadge>
                <AdminBadge variant="neutral">{faqEditLang === "hi" ? "Hindi" : "English"}</AdminBadge>
              </div>
              <h3 className={`font-semibold text-base text-foreground ${faqEditLang === "hi" ? "lc-devanagari" : ""}`}>
                {(faqEditLang === "hi" ? faqForm.questionHi : faqForm.questionEn) ||
                  "Untitled FAQ question"}
              </h3>
              <p className={`text-xs text-muted-foreground whitespace-pre-line leading-relaxed ${faqEditLang === "hi" ? "lc-devanagari" : ""}`}>
                {(faqEditLang === "hi" ? faqForm.answerHi : faqForm.answerEn) ||
                  "FAQ answer preview..."}
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <AdminActionButton
                variant="secondary"
                onClick={() => setFaqPreviewMode(false)}
              >
                Back to Edit
              </AdminActionButton>
              <AdminActionButton
                variant="secondary"
                onClick={() => setFaqModalOpen(false)}
              >
                Close
              </AdminActionButton>
            </div>
          </div>
        ) : (
        <form onSubmit={handleSaveFaq} className="space-y-4">
          <div
            role="tablist"
            aria-label="FAQ content language"
            className="inline-flex items-center rounded-xl border border-border bg-muted/50 p-1 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={faqEditLang === "en"}
              onClick={() => setFaqEditLang("en")}
              className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition cursor-pointer ${
                faqEditLang === "en"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              English
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={faqEditLang === "hi"}
              onClick={() => setFaqEditLang("hi")}
              className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition cursor-pointer ${
                faqEditLang === "hi"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Hindi
            </button>
          </div>

          {faqEditLang === "en" ? (
            <div className="space-y-4">
              <AdminField label="Question (English)">
                <input
                  value={faqForm.questionEn}
                  onChange={(e) =>
                    setFaqForm((f) => ({
                      ...f,
                      questionEn: e.target.value,
                      question: e.target.value || f.questionHi,
                    }))
                  }
                  placeholder="Enter English question..."
                  className={ADMIN_INPUT_CLASS}
                />
              </AdminField>

              <AdminField label="Answer (English)">
                <textarea
                  value={faqForm.answerEn}
                  onChange={(e) =>
                    setFaqForm((f) => ({
                      ...f,
                      answerEn: e.target.value,
                      answer: e.target.value || f.answerHi,
                    }))
                  }
                  placeholder="Enter English answer..."
                  rows={4}
                  className={ADMIN_TEXTAREA_CLASS}
                />
              </AdminField>

              <AdminField label="Category (English)">
                <input
                  value={faqForm.categoryEn}
                  onChange={(e) =>
                    setFaqForm((f) => ({
                      ...f,
                      categoryEn: e.target.value,
                      category: e.target.value || f.category,
                    }))
                  }
                  className={ADMIN_INPUT_CLASS}
                />
              </AdminField>
            </div>
          ) : (
            <div className="space-y-4 lc-devanagari">
              <AdminField label="Question (Hindi)">
                <input
                  value={faqForm.questionHi}
                  onChange={(e) =>
                    setFaqForm((f) => ({ ...f, questionHi: e.target.value }))
                  }
                  placeholder="Enter Hindi question..."
                  className={ADMIN_INPUT_CLASS}
                />
              </AdminField>

              <AdminField label="Answer (Hindi)">
                <textarea
                  value={faqForm.answerHi}
                  onChange={(e) =>
                    setFaqForm((f) => ({ ...f, answerHi: e.target.value }))
                  }
                  placeholder="Enter Hindi answer..."
                  rows={4}
                  className={ADMIN_TEXTAREA_CLASS}
                />
              </AdminField>

              <AdminField label="Category (Hindi)">
                <input
                  value={faqForm.categoryHi}
                  onChange={(e) =>
                    setFaqForm((f) => ({ ...f, categoryHi: e.target.value }))
                  }
                  placeholder="Enter Hindi category label..."
                  className={ADMIN_INPUT_CLASS}
                />
              </AdminField>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/60">
            <AdminField label="Sort Order">
              <input
                type="number"
                value={faqForm.sortOrder}
                onChange={(e) =>
                  setFaqForm((f) => ({
                    ...f,
                    sortOrder: parseInt(e.target.value) || 1,
                  }))
                }
                className={ADMIN_INPUT_CLASS}
              />
            </AdminField>
            <AdminField label="Publish Status">
              <select
                value={faqForm.status}
                onChange={(e) =>
                  setFaqForm((f) => ({
                    ...f,
                    status: e.target.value === "draft" ? "draft" : "published",
                  }))
                }
                className={ADMIN_SELECT_CLASS}
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
              </select>
            </AdminField>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={faqForm.enabled}
              onChange={(e) =>
                setFaqForm((f) => ({ ...f, enabled: e.target.checked }))
              }
              className="w-4 h-4 accent-primary"
            />
            <span>Enabled (visible on public /faq when published)</span>
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <AdminActionButton
              variant="secondary"
              disabled={faqSaving}
              onClick={() => setFaqModalOpen(false)}
            >
              Cancel
            </AdminActionButton>
            <AdminActionButton type="submit" variant="primary" disabled={faqSaving}>
              {faqSaving ? "Saving..." : editingFaq ? "Update FAQ" : "Save FAQ"}
            </AdminActionButton>
          </div>
        </form>
        )}
      </AdminModal>

      {/* Help Article Create/Edit/Preview Modal */}
      <AdminModal
        open={articleModalOpen}
        onClose={() => setArticleModalOpen(false)}
        title={
          editingArticle
            ? articlePreviewMode
              ? "Preview Help Center Article"
              : "Edit Help Center Article"
            : "Create Help Center Article"
        }
        icon={HelpCircle}
        maxWidthClass="max-w-2xl"
        headerRight={
          <AdminActionButton
            variant="secondary"
            size="sm"
            icon={Eye}
            onClick={() => setArticlePreviewMode((v) => !v)}
          >
            {articlePreviewMode ? "Edit" : "Preview"}
          </AdminActionButton>
        }
      >
        {articlePreviewMode ? (
          <div className="space-y-4">
          <div className="space-y-3 p-4 rounded-xl border border-border bg-muted/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <AdminBadge variant="primary">{articleForm.category}</AdminBadge>
                <AdminBadge variant="neutral">
                  {HELP_AUDIENCE_LABELS[articleForm.audience]}
                </AdminBadge>
                <AdminBadge variant={articleForm.status === "draft" ? "warning" : "success"}>
                  {articleForm.status === "draft" ? "Draft" : "Published"}
                </AdminBadge>
                {!articleForm.enabled && (
                  <AdminBadge variant="danger">Disabled</AdminBadge>
                )}
                {articleForm.outdatedFlag && (
                  <AdminBadge variant="warning">Outdated</AdminBadge>
                )}
              </div>
              {(articleForm.language === "bilingual" || articleForm.titleHi || articleForm.contentHi) && (
                <div className="flex items-center gap-1">
                  <AdminActionButton
                    variant={articlePreviewLang === "en" ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setArticlePreviewLang("en")}
                  >
                    English
                  </AdminActionButton>
                  <AdminActionButton
                    variant={articlePreviewLang === "hi" ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setArticlePreviewLang("hi")}
                  >
                    Hindi
                  </AdminActionButton>
                </div>
              )}
            </div>
            {articleForm.outdatedFlag && (
              <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">
                Outdated documentation flag{articleForm.outdatedReason ? `: ${articleForm.outdatedReason}` : "."}
              </p>
            )}
            <h3 className="font-semibold text-base text-foreground">
              {(articlePreviewLang === "hi" && articleForm.titleHi) ||
                articleForm.title ||
                "Untitled Article"}
            </h3>
            {((articlePreviewLang === "hi" && articleForm.summaryHi) || articleForm.summary) && (
              <p className="text-xs font-medium text-foreground/80">
                {(articlePreviewLang === "hi" && articleForm.summaryHi) || articleForm.summary}
              </p>
            )}
            <p className="text-xs text-muted-foreground whitespace-pre-line leading-relaxed">
              {(articlePreviewLang === "hi" && articleForm.contentHi) || articleForm.content}
            </p>
            {(() => {
              const previewSteps =
                articlePreviewLang === "hi" && articleForm.stepsHi.filter(Boolean).length > 0
                  ? articleForm.stepsHi.filter(Boolean)
                  : articleForm.steps.filter(Boolean);
              return previewSteps.length > 0 ? (
                <div className="space-y-1">
                  <p className="text-[11px] font-bold uppercase text-foreground">
                    {articlePreviewLang === "hi" ? "चरण-दर-चरण निर्देश" : "Step-by-step instructions"}
                  </p>
                  <ol className="list-decimal pl-5 space-y-1 text-xs text-muted-foreground">
                    {previewSteps.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ol>
                </div>
              ) : null;
            })()}
            {(() => {
              const previewTs =
                articlePreviewLang === "hi" && articleForm.troubleshootingHi.filter(Boolean).length > 0
                  ? articleForm.troubleshootingHi.filter(Boolean)
                  : articleForm.troubleshooting.filter(Boolean);
              return previewTs.length > 0 ? (
                <div className="space-y-1">
                  <p className="text-[11px] font-bold uppercase text-foreground">
                    {articlePreviewLang === "hi" ? "समस्या निवारण" : "Troubleshooting"}
                  </p>
                  <ul className="list-disc pl-5 space-y-1 text-xs text-muted-foreground">
                    {previewTs.map((t, idx) => (
                      <li key={idx}>{t}</li>
                    ))}
                  </ul>
                </div>
              ) : null;
            })()}
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <AdminActionButton
              variant="secondary"
              onClick={() => setArticlePreviewMode(false)}
            >
              Back to Edit
            </AdminActionButton>
            <AdminActionButton
              variant="secondary"
              onClick={() => setArticleModalOpen(false)}
            >
              Close
            </AdminActionButton>
          </div>
          </div>
        ) : (
        <form onSubmit={handleSaveArticle} className="space-y-4">
          {/* Language Editor Tabs (preserves both EN and HI independently) */}
          <div
            role="tablist"
            aria-label="Article content language"
            className="inline-flex items-center rounded-xl border border-border bg-muted/50 p-1 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={articleEditLang === "en"}
              onClick={() => setArticleEditLang("en")}
              className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition cursor-pointer ${
                articleEditLang === "en"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              English
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={articleEditLang === "hi"}
              onClick={() => setArticleEditLang("hi")}
              className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold transition cursor-pointer ${
                articleEditLang === "hi"
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Hindi
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <AdminField label="Category">
              <input
                value={articleForm.category}
                onChange={(e) =>
                  setArticleForm((a) => ({ ...a, category: e.target.value }))
                }
                className={ADMIN_INPUT_CLASS}
                required
              />
            </AdminField>
            <AdminField label="Audience">
              <select
                value={articleForm.audience}
                onChange={(e) =>
                  setArticleForm((a) => ({
                    ...a,
                    audience:
                      e.target.value === "member" || e.target.value === "webmaster"
                        ? e.target.value
                        : "public",
                  }))
                }
                className={ADMIN_SELECT_CLASS}
              >
                <option value="public">Public Visitor</option>
                <option value="member">Registered Member</option>
                <option value="webmaster">Webmaster Only</option>
              </select>
            </AdminField>
            <AdminField label="Language">
              <select
                value={articleForm.language}
                onChange={(e) =>
                  setArticleForm((a) => ({
                    ...a,
                    language:
                      e.target.value === "hi" || e.target.value === "bilingual"
                        ? e.target.value
                        : "en",
                  }))
                }
                className={ADMIN_SELECT_CLASS}
              >
                <option value="en">English</option>
                <option value="hi">Hindi</option>
                <option value="bilingual">Bilingual (EN/HI)</option>
              </select>
            </AdminField>
            <AdminField label="Publish Status">
              <select
                value={articleForm.status}
                onChange={(e) =>
                  setArticleForm((a) => ({
                    ...a,
                    status: e.target.value === "draft" ? "draft" : "published",
                  }))
                }
                className={ADMIN_SELECT_CLASS}
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
              </select>
            </AdminField>
          </div>

          {articleEditLang === "en" ? (
            <div className="space-y-4">
              <AdminField label="Article Title (English)">
                <input
                  value={articleForm.title}
                  onChange={(e) =>
                    setArticleForm((a) => ({ ...a, title: e.target.value }))
                  }
                  className={ADMIN_INPUT_CLASS}
                  required
                />
              </AdminField>

              <AdminField label="Short Summary (English, Optional)">
                <input
                  value={articleForm.summary}
                  onChange={(e) =>
                    setArticleForm((a) => ({ ...a, summary: e.target.value }))
                  }
                  className={ADMIN_INPUT_CLASS}
                />
              </AdminField>

              <AdminField label="Article Body (English)">
                <textarea
                  value={articleForm.content}
                  onChange={(e) =>
                    setArticleForm((a) => ({ ...a, content: e.target.value }))
                  }
                  rows={4}
                  className={ADMIN_TEXTAREA_CLASS}
                  required
                />
              </AdminField>

              <AdminField label="Step-by-Step Instructions (Optional, 1 step per line)">
                <textarea
                  value={articleForm.steps.join("\n")}
                  onChange={(e) =>
                    setArticleForm((a) => ({
                      ...a,
                      steps: e.target.value.split("\n"),
                    }))
                  }
                  rows={3}
                  placeholder={
                    "Step 1: Open the community page...\nStep 2: Click Submit Community..."
                  }
                  className={ADMIN_TEXTAREA_MONO_CLASS}
                />
              </AdminField>

              <AdminField label="Troubleshooting (Optional, 1 item per line)">
                <textarea
                  value={articleForm.troubleshooting.join("\n")}
                  onChange={(e) =>
                    setArticleForm((a) => ({
                      ...a,
                      troubleshooting: e.target.value.split("\n"),
                    }))
                  }
                  rows={2}
                  className={ADMIN_TEXTAREA_MONO_CLASS}
                />
              </AdminField>
            </div>
          ) : (
            <div className="space-y-4 lc-devanagari">
              <AdminField label="Category (Hindi)">
                <input
                  value={articleForm.categoryHi}
                  onChange={(e) =>
                    setArticleForm((a) => ({ ...a, categoryHi: e.target.value }))
                  }
                  placeholder="Enter Hindi category label..."
                  className={ADMIN_INPUT_CLASS}
                />
              </AdminField>
              <AdminField label="Title (Hindi)">
                <input
                  value={articleForm.titleHi}
                  onChange={(e) =>
                    setArticleForm((a) => ({ ...a, titleHi: e.target.value }))
                  }
                  className={ADMIN_INPUT_CLASS}
                />
              </AdminField>
              <AdminField label="Summary (Hindi)">
                <input
                  value={articleForm.summaryHi}
                  onChange={(e) =>
                    setArticleForm((a) => ({ ...a, summaryHi: e.target.value }))
                  }
                  className={ADMIN_INPUT_CLASS}
                />
              </AdminField>
              <AdminField label="Body (Hindi)">
                <textarea
                  value={articleForm.contentHi}
                  onChange={(e) =>
                    setArticleForm((a) => ({ ...a, contentHi: e.target.value }))
                  }
                  rows={4}
                  className={ADMIN_TEXTAREA_CLASS}
                />
              </AdminField>
              <AdminField label="Steps (Hindi, 1 per line)">
                <textarea
                  value={articleForm.stepsHi.join("\n")}
                  onChange={(e) =>
                    setArticleForm((a) => ({
                      ...a,
                      stepsHi: e.target.value.split("\n"),
                    }))
                  }
                  rows={3}
                  className={ADMIN_TEXTAREA_MONO_CLASS}
                />
              </AdminField>
              <AdminField label="Troubleshooting (Hindi, 1 per line)">
                <textarea
                  value={articleForm.troubleshootingHi.join("\n")}
                  onChange={(e) =>
                    setArticleForm((a) => ({
                      ...a,
                      troubleshootingHi: e.target.value.split("\n"),
                    }))
                  }
                  rows={2}
                  className={ADMIN_TEXTAREA_MONO_CLASS}
                />
              </AdminField>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/60">
            <AdminField label="Sort Order">
              <input
                type="number"
                value={articleForm.sortOrder}
                onChange={(e) =>
                  setArticleForm((a) => ({
                    ...a,
                    sortOrder: parseInt(e.target.value) || 1,
                  }))
                }
                className={ADMIN_INPUT_CLASS}
              />
            </AdminField>
            <AdminField label="Related Article IDs (comma-separated)">
              <input
                value={articleForm.relatedIds.join(", ")}
                onChange={(e) =>
                  setArticleForm((a) => ({
                    ...a,
                    relatedIds: e.target.value
                      .split(",")
                      .map((id) => id.trim())
                      .filter(Boolean),
                  }))
                }
                placeholder="default-help-001, default-help-002"
                className={ADMIN_INPUT_CLASS}
              />
            </AdminField>
          </div>

          <div className="space-y-2 p-3 rounded-xl border border-border bg-muted/10">
            <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={articleForm.outdatedFlag}
                onChange={(e) =>
                  setArticleForm((a) => ({
                    ...a,
                    outdatedFlag: e.target.checked,
                  }))
                }
                className="w-4 h-4 accent-primary"
              />
              <span>Flag as Outdated (manual workflow when features change)</span>
            </label>
            {articleForm.outdatedFlag && (
              <input
                value={articleForm.outdatedReason}
                onChange={(e) =>
                  setArticleForm((a) => ({
                    ...a,
                    outdatedReason: e.target.value,
                  }))
                }
                placeholder="Reason this article needs updating..."
                className={ADMIN_INPUT_CLASS}
              />
            )}
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={articleForm.enabled}
              onChange={(e) =>
                setArticleForm((a) => ({ ...a, enabled: e.target.checked }))
              }
              className="w-4 h-4 accent-primary"
            />
            <span>Enabled (visible to permitted audience when published)</span>
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <AdminActionButton
              variant="secondary"
              disabled={articleSaving}
              onClick={() => setArticleModalOpen(false)}
            >
              Cancel
            </AdminActionButton>
            <AdminActionButton type="submit" variant="primary" disabled={articleSaving}>
              {articleSaving
                ? "Saving..."
                : editingArticle
                ? "Update Article"
                : "Save Article"}
            </AdminActionButton>
          </div>
        </form>
        )}
      </AdminModal>

      {/* CMS Structured Page Editor Modal (lazy-loaded on demand) */}
      {editingCmsPage && (
        <Suspense fallback={null}>
          <CmsPageEditorModal
            open={!!editingCmsPage}
            overview={editingCmsPage}
            initialSubTab={cmsEditorInitialTab}
            user={user}
            supportEmail={
              settings.supportEmail ||
              settings.officialContactEmail ||
              ""
            }
            onClose={() => setEditingCmsPage(null)}
            onChanged={refreshCmsAndContent}
          />
        </Suspense>
      )}

      {/* Announcement Modal with Live Device Preview */}
      <AdminModal
        open={announcementModalOpen}
        onClose={() => setAnnouncementModalOpen(false)}
        title={
          editingAnnouncement ? "Edit Announcement" : "Create New Announcement"
        }
        icon={Megaphone}
        maxWidthClass="max-w-2xl"
      >
        <div className="border border-border rounded-xl p-4 bg-muted/20 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              <Eye className="w-4 h-4 text-primary" /> Live Interactive Preview
            </div>
            <div className="flex items-center gap-1 bg-muted p-1 rounded-lg border border-border text-xs">
              <button
                type="button"
                onClick={() => setPreviewDevice("desktop")}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  previewDevice === "desktop"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Monitor className="w-3.5 h-3.5" /> Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewDevice("mobile")}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  previewDevice === "mobile"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" /> Mobile (375px)
              </button>
            </div>
          </div>

          <div
            className={`transition-all duration-300 mx-auto overflow-hidden rounded-xl border border-border bg-card ${
              previewDevice === "mobile" ? "max-w-[375px]" : "w-full"
            }`}
          >
            <AnnouncementBanner
              previewItem={{
                id: "preview_banner",
                title: announcementForm.title.trim() || "Announcement Headline",
                message:
                  announcementForm.message.trim() ||
                  "This is how your live announcement banner will look to all visitors across India.",
                type: announcementForm.type,
                displayMode: announcementForm.displayMode,
                priority: announcementForm.priority,
                enabled: announcementForm.enabled,
                dismissible: announcementForm.dismissible,
                actionLabel: announcementForm.actionLabel?.trim() || undefined,
                actionUrl: announcementForm.actionUrl?.trim() || undefined,
                startAt: announcementForm.startAt || undefined,
                endAt: announcementForm.endAt || undefined,
              }}
              previewMode={previewDevice}
            />
          </div>
        </div>

        <form onSubmit={handleSaveAnnouncement} className="space-y-4">
          <AdminField
            label="Headline / Title *"
            rightLabel={
              <span className="text-xs text-muted-foreground font-mono">
                {announcementForm.title.length} / 100
              </span>
            }
          >
            <input
              value={announcementForm.title}
              onChange={(e) =>
                setAnnouncementForm((a) => ({ ...a, title: e.target.value }))
              }
              placeholder="e.g. New WhatsApp Community Added for Developers"
              maxLength={100}
              className={ADMIN_INPUT_CLASS}
              required
            />
          </AdminField>

          <AdminField
            label="Message Body *"
            rightLabel={
              <span className="text-xs text-muted-foreground font-mono">
                {announcementForm.message.length} / 500
              </span>
            }
          >
            <textarea
              value={announcementForm.message}
              onChange={(e) =>
                setAnnouncementForm((a) => ({ ...a, message: e.target.value }))
              }
              placeholder="Provide clear details, update notes, or guidance for LinkCloud members..."
              maxLength={500}
              rows={3}
              className={ADMIN_TEXTAREA_CLASS}
              required
            />
          </AdminField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <AdminField label="Category Theme / Type">
              <select
                value={announcementForm.type}
                onChange={(e) =>
                  setAnnouncementForm((a) => ({
                    ...a,
                    type: e.target.value as AnnouncementType,
                  }))
                }
                className={ADMIN_SELECT_CLASS}
              >
                <option value="announcement">Announcement (Indigo)</option>
                <option value="info">Info / Tip (Blue)</option>
                <option value="important">Important (Purple)</option>
                <option value="warning">Notice / Warning (Yellow)</option>
                <option value="maintenance">Maintenance (Amber)</option>
                <option value="success">Success / Highlight (Emerald)</option>
              </select>
              {announcementForm.type === "maintenance" && settings?.maintenanceMode !== true && (
                <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400 leading-snug">
                  Indexing caution: A sitewide &ldquo;Maintenance&rdquo; banner shows maintenance wording on all public pages even while global Maintenance Mode is OFF. Switch to &ldquo;Announcement&rdquo; or &ldquo;Update&rdquo; when the site is live.
                </p>
              )}
            </AdminField>

            <AdminField label="Display Presentation">
              <select
                value={announcementForm.displayMode}
                onChange={(e) =>
                  setAnnouncementForm((a) => ({
                    ...a,
                    displayMode: e.target.value as AnnouncementDisplayMode,
                  }))
                }
                className={ADMIN_SELECT_CLASS}
              >
                <option value="banner">
                  Static Banner (Top full-width card)
                </option>
                <option value="ticker">
                  Scrolling Ticker (Continuous marquee)
                </option>
              </select>
            </AdminField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
            <AdminField
              label="Display Priority (1–100)"
              helper="Higher value is shown first."
            >
              <input
                type="number"
                min={1}
                max={100}
                value={announcementForm.priority}
                onChange={(e) =>
                  setAnnouncementForm((a) => ({
                    ...a,
                    priority: parseInt(e.target.value) || 10,
                  }))
                }
                className={ADMIN_INPUT_CLASS}
              />
            </AdminField>

            <div className="space-y-1">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-foreground">
                <input
                  type="checkbox"
                  checked={announcementForm.enabled}
                  onChange={(e) =>
                    setAnnouncementForm((a) => ({
                      ...a,
                      enabled: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 accent-primary"
                />
                <span>Active / Enabled</span>
              </label>
              <span className="text-xs text-muted-foreground block">
                Turn on/off immediately
              </span>
            </div>

            <div className="space-y-1">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-foreground">
                <input
                  type="checkbox"
                  checked={announcementForm.dismissible}
                  onChange={(e) =>
                    setAnnouncementForm((a) => ({
                      ...a,
                      dismissible: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 accent-primary"
                />
                <span>Allow Dismissal</span>
              </label>
              <span className="text-xs text-muted-foreground block">
                Show (X) button to close
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <AdminField label="Action Button Label (Optional)">
              <input
                value={announcementForm.actionLabel || ""}
                onChange={(e) =>
                  setAnnouncementForm((a) => ({
                    ...a,
                    actionLabel: e.target.value,
                  }))
                }
                placeholder="e.g. Explore Groups, Read Guidelines"
                maxLength={50}
                className={ADMIN_INPUT_CLASS}
              />
            </AdminField>

            <AdminField label="Action Link URL (Optional)">
              <input
                value={announcementForm.actionUrl || ""}
                onChange={(e) =>
                  setAnnouncementForm((a) => ({
                    ...a,
                    actionUrl: e.target.value,
                  }))
                }
                placeholder="e.g. /groups, /faq, https://t.me/..."
                maxLength={300}
                className={ADMIN_INPUT_MONO_CLASS}
              />
              {announcementForm.actionUrl &&
                !isSafeActionUrl(announcementForm.actionUrl) && (
                  <span className="text-xs text-destructive font-semibold flex items-center gap-1 mt-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Disallowed URL
                    protocol detected
                  </span>
                )}
            </AdminField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <AdminField
              label="Schedule Start (Optional)"
              helper="Leave blank to activate immediately."
            >
              <input
                type="datetime-local"
                value={
                  announcementForm.startAt
                    ? announcementForm.startAt.slice(0, 16)
                    : ""
                }
                onChange={(e) =>
                  setAnnouncementForm((a) => ({
                    ...a,
                    startAt: e.target.value
                      ? new Date(e.target.value).toISOString()
                      : null,
                  }))
                }
                className={ADMIN_INPUT_MONO_CLASS}
              />
            </AdminField>

            <AdminField
              label="Schedule Expiry (Optional)"
              helper="Leave blank for permanent display."
            >
              <input
                type="datetime-local"
                value={
                  announcementForm.endAt
                    ? announcementForm.endAt.slice(0, 16)
                    : ""
                }
                onChange={(e) =>
                  setAnnouncementForm((a) => ({
                    ...a,
                    endAt: e.target.value
                      ? new Date(e.target.value).toISOString()
                      : null,
                  }))
                }
                className={ADMIN_INPUT_MONO_CLASS}
              />
            </AdminField>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <AdminActionButton
              variant="secondary"
              disabled={announcementSaving}
              onClick={() => setAnnouncementModalOpen(false)}
            >
              Cancel
            </AdminActionButton>
            <AdminActionButton
              type="submit"
              variant="primary"
              loading={announcementSaving}
            >
              {editingAnnouncement
                ? "Update Announcement"
                : "Publish Announcement"}
            </AdminActionButton>
          </div>
        </form>
      </AdminModal>

      {/* Delete Record Confirmation Dialog */}
      <ConfirmDialog
        open={!!deleteConfirm}
        onOpenChange={(open) => !open && setDeleteConfirm(null)}
        title={
          deleteConfirm?.type === "faq"
            ? "Delete FAQ"
            : deleteConfirm?.type === "article"
            ? "Delete Help Article"
            : "Delete Announcement"
        }
        description={`Are you sure you want to permanently delete this ${
          deleteConfirm?.type === "faq"
            ? "FAQ"
            : deleteConfirm?.type === "article"
            ? "help article"
            : "announcement banner"
        }? This action cannot be undone.`}
        confirmText="Delete"
        cancelText="Cancel"
        variant="destructive"
        onConfirm={confirmDeleteAction}
      />

      <ConfirmDialog
        open={pendingSubmissionModeConfirm === "closed"}
        onOpenChange={(open) => {
          if (!open) setPendingSubmissionModeConfirm(null);
        }}
        title="Switch Submission Mode to Closed?"
        description="Switching to Closed hides every Submit link and CTA across public pages and member dashboards, and blocks non-webmaster submissions until re-enabled. Existing approved communities remain public."
        confirmText="Switch to Closed"
        cancelText="Cancel"
        variant="warning"
        onConfirm={() => {
          setHasUnsavedDraft(true);
          setSettings((s) => ({
            ...s,
            submissionMode: "closed",
          }));
          setPendingSubmissionModeConfirm(null);
        }}
      />

      <ConfirmDialog
        open={pendingSubmissionModeConfirm === "public"}
        onOpenChange={(open) => {
          if (!open) setPendingSubmissionModeConfirm(null);
        }}
        title="Open Submissions to Public Visitors?"
        description="Unauthenticated visitors can submit communities without creating an account, which increases spam exposure unless CAPTCHA and moderation review are monitored. The visitor form collects only Submitter Full Name, Submitter Email, privacy consent, and standard group listing fields, and every visitor submission enters the pending review queue."
        confirmText="Enable Public Visitor Mode"
        cancelText="Keep Current Mode"
        variant="warning"
        onConfirm={() => {
          setHasUnsavedDraft(true);
          setSettings((s) => ({
            ...s,
            submissionMode: "public",
          }));
          setPendingSubmissionModeConfirm(null);
        }}
      />
      <ConfirmDialog
        open={pendingEmailProviderConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setPendingEmailProviderConfirm(null);
        }}
        title="Switch email provider?"
        description={
          pendingEmailProviderConfirm === "off"
            ? "Setting transactional email to Off pauses all relay emails until re-enabled. Firebase verify and reset emails are not affected. Remember to Save Settings to apply and record this change in the audit log."
            : `Switch transactional email provider from ${resolveEmailProvider(settings).toUpperCase()} to ${String(pendingEmailProviderConfirm || "").toUpperCase()}? Firebase verify and reset emails are not affected. Remember to Save Settings to apply and record this change in the audit log.`
        }
        confirmText={
          pendingEmailProviderConfirm === "off"
            ? "Set Provider to Off"
            : `Switch to ${String(pendingEmailProviderConfirm || "").toUpperCase()}`
        }
        cancelText="Keep Current Provider"
        variant="warning"
        onConfirm={() => {
          if (pendingEmailProviderConfirm) {
            setHasUnsavedDraft(true);
            setSettings((s) => ({
              ...s,
              emailProvider: pendingEmailProviderConfirm,
            }));
          }
          setPendingEmailProviderConfirm(null);
        }}
      />
      <ConfirmDialog
        open={Boolean(pendingFaqBulkAction)}
        onOpenChange={(open) => {
          if (!open) setPendingFaqBulkAction(null);
        }}
        title={
          pendingFaqBulkAction === "publish"
            ? `Publish ${selectedFaqIds.length} selected FAQ(s)?`
            : pendingFaqBulkAction === "unpublish"
            ? `Move ${selectedFaqIds.length} selected FAQ(s) to Draft?`
            : pendingFaqBulkAction === "enable"
            ? `Enable ${selectedFaqIds.length} selected FAQ(s)?`
            : `Disable ${selectedFaqIds.length} selected FAQ(s)?`
        }
        description={
          pendingFaqBulkAction === "publish"
            ? `This will set ${selectedFaqIds.length} selected FAQ item(s) to Published and Enabled so they appear on /faq, the homepage, and FAQ structured data. This action is audit logged.`
            : pendingFaqBulkAction === "unpublish"
            ? `This will set ${selectedFaqIds.length} selected FAQ item(s) to Draft so they are hidden from public /faq, the homepage, and FAQ structured data. This action is audit logged.`
            : pendingFaqBulkAction === "enable"
            ? `This will enable ${selectedFaqIds.length} selected FAQ item(s). Published items will become visible on /faq and the homepage. This action is audit logged.`
            : `This will disable ${selectedFaqIds.length} selected FAQ item(s) and hide them from public /faq, the homepage, and FAQ structured data. This action is audit logged.`
        }
        confirmText={
          pendingFaqBulkAction === "publish"
            ? "Publish selected"
            : pendingFaqBulkAction === "unpublish"
            ? "Set Draft"
            : pendingFaqBulkAction === "enable"
            ? "Enable selected"
            : "Disable selected"
        }
        cancelText="Cancel"
        variant={
          pendingFaqBulkAction === "publish" || pendingFaqBulkAction === "enable"
            ? "default"
            : "warning"
        }
        onConfirm={handleConfirmFaqBulkAction}
      />
      <ConfirmDialog
        open={faqRestoreOpen}
        onOpenChange={setFaqRestoreOpen}
        title="Restore missing default FAQs?"
        description="This checks the 25 default Hindi FAQ IDs and recreates only missing entries as Draft + Enabled (never auto-published). Existing edited FAQs and custom FAQs are never overwritten. This action is audit logged."
        confirmText={faqRestoring ? "Restoring..." : "Restore Missing Defaults"}
        cancelText="Cancel"
        variant="default"
        onConfirm={handleConfirmRestoreDefaultFaqs}
      />
      <ConfirmDialog
        open={helpRestoreOpen}
        onOpenChange={setHelpRestoreOpen}
        title="Restore missing default Help Center articles?"
        description="This checks the 24 default bilingual Help Center article IDs and recreates only missing entries as Draft + Enabled (never auto-published). Existing edited articles, custom guides, and audience permissions are never overwritten. This action is audit logged."
        confirmText={helpRestoring ? "Restoring..." : "Restore Missing Defaults"}
        cancelText="Cancel"
        variant="default"
        onConfirm={handleConfirmRestoreDefaultHelpArticles}
      />
      <ConfirmDialog
        open={globalRestoreOpen}
        onOpenChange={(open) => {
          setGlobalRestoreOpen(open);
          if (!open) setGlobalRestorePlan(null);
        }}
        title="Restore missing Content Management defaults?"
        description={(() => {
          if (!globalRestorePlan) {
            return "Checks About Us, Help Center, and the four Legal Pages and recreates only missing default records as Draft.";
          }
          const toCreate = globalRestorePlan.plan.filter((p) => p.action === "create_draft");
          const toPreserve = globalRestorePlan.plan.filter((p) => p.action === "skip_existing");
          if (toCreate.length === 0) {
            return `All ${toPreserve.length} Content Management pages already exist. Nothing will be created, overwritten, reset, or unpublished. FAQs, Contact, Complaint, Contact & Social settings, and Help Articles are never touched.`;
          }
          return `${toCreate.length} missing page(s) will be created as Draft (${toCreate
            .map((p) => p.route)
            .join(", ")}). ${toPreserve.length} existing page(s) will be preserved untouched with their current content, enabled state, publication state, and revision history. FAQs, Contact, Complaint, Contact & Social settings, and Help Articles are never touched.`;
        })()}
        confirmText={
          globalRestoreLoading
            ? "Restoring..."
            : globalRestorePlan &&
              globalRestorePlan.plan.filter((p) => p.action === "create_draft").length === 0
            ? "Close (Nothing Missing)"
            : "Restore Missing Drafts"
        }
        cancelText="Cancel"
        variant="default"
        onConfirm={() => {
          if (
            globalRestorePlan &&
            globalRestorePlan.plan.filter((p) => p.action === "create_draft").length === 0
          ) {
            setGlobalRestoreOpen(false);
            setGlobalRestorePlan(null);
            return;
          }
          void handleConfirmGlobalRestore();
        }}
      />
      <ConfirmDialog
        open={Boolean(pendingHelpBulkAction)}
        onOpenChange={(open) => {
          if (!open) setPendingHelpBulkAction(null);
        }}
        title={(() => {
          const count =
            helpBulkScope === "all"
              ? Math.min(helpArticles.length, HELP_ARTICLE_BULK_MAX_IDS)
              : selectedHelpArticleIds.length;
          return pendingHelpBulkAction === "publish"
            ? `Publish ${count} Help Center article(s)?`
            : pendingHelpBulkAction === "unpublish"
            ? `Set ${count} Help Center article(s) to Draft?`
            : pendingHelpBulkAction === "enable"
            ? `Enable ${count} Help Center article(s)?`
            : `Disable ${count} Help Center article(s)?`;
        })()}
        description={(() => {
          const count =
            helpBulkScope === "all"
              ? Math.min(helpArticles.length, HELP_ARTICLE_BULK_MAX_IDS)
              : selectedHelpArticleIds.length;
          const chunks = Math.ceil(count / HELP_ARTICLE_BULK_CHUNK_SIZE);
          const chunkNote =
            chunks > 1
              ? ` Processed sequentially in ${chunks} chunks of up to ${HELP_ARTICLE_BULK_CHUNK_SIZE} articles per request.`
              : ` Processed in a single chunk of up to ${HELP_ARTICLE_BULK_CHUNK_SIZE} articles.`;
          return pendingHelpBulkAction === "publish"
            ? `This will set ${count} article(s) to Published.${chunkNote} Each article's existing Enabled/Disabled status is preserved — Disabled articles remain Disabled and hidden until explicitly enabled. Every changed article is individually audit logged.`
            : pendingHelpBulkAction === "unpublish"
            ? `This will return ${count} article(s) to Draft (Webmaster-only).${chunkNote} Each article's existing Enabled/Disabled status is preserved. Every changed article is individually audit logged.`
            : pendingHelpBulkAction === "enable"
            ? `This will enable ${count} article(s).${chunkNote} Each article's existing Draft/Published status is preserved — Draft articles are never automatically published. Every changed article is individually audit logged.`
            : `This will disable ${count} article(s) and hide them from viewers even if published.${chunkNote} Each article's existing Draft/Published status is preserved. Every changed article is individually audit logged.`;
        })()}
        confirmText={
          pendingHelpBulkAction === "publish"
            ? helpBulkScope === "all"
              ? "Publish all"
              : "Publish selected"
            : pendingHelpBulkAction === "unpublish"
            ? helpBulkScope === "all"
              ? "Set all Draft"
              : "Set Draft"
            : pendingHelpBulkAction === "enable"
            ? helpBulkScope === "all"
              ? "Enable all"
              : "Enable selected"
            : helpBulkScope === "all"
            ? "Disable all"
            : "Disable selected"
        }
        cancelText="Cancel"
        variant={pendingHelpBulkAction === "disable" || pendingHelpBulkAction === "unpublish" ? "warning" : "default"}
        onConfirm={handleConfirmHelpBulkAction}
      />
      <RestoreDefaultSettingsDialog
        open={restoreDialogOpen}
        onClose={() => setRestoreDialogOpen(false)}
        getIdToken={async () => {
          if (!user) {
            throw new Error(
              "Webmaster authentication session missing. Please sign in again."
            );
          }
          return user.getIdToken();
        }}
        onCompleted={async (result) => {
          if (typeof window !== "undefined" && window.localStorage) {
            for (const storageKey of TIER1_ALLOWLISTED_STORAGE_KEYS) {
              try {
                window.localStorage.removeItem(storageKey);
              } catch {}
            }
          }
          setUserThemePreference(null);
          setHasUnsavedDraft(false);
          setPreviewDevice("desktop");
          setBlockedEmailInput("");
          clearSiteSettingsCache();
          await refreshSettings();
          setLastResetSummary(result);
          toast.success(
            `Restored ${result.restoredKeys.length} default setting(s) (${result.skippedKeys.length} protected/skipped).`
          );
          getAuditLogs(30)
            .then((updatedLogs) => setAuditLogs(updatedLogs))
            .catch(() => {});
        }}
      />
    </AdminShell>
  );
}

// ─── Subcomponents ────────────────────────────────────────────────────────────

function ToggleCard({
  title,
  description,
  enabled,
  onToggle,
  danger = false,
}: {
  title: string;
  description: string;
  enabled: boolean;
  onToggle: () => void;
  danger?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-3 p-4 rounded-xl border transition-colors ${
        danger
          ? "bg-destructive/5 border-destructive/20"
          : enabled
          ? "bg-card border-border"
          : "bg-muted/20 border-border opacity-75"
      }`}
    >
      <div className="min-w-0 space-y-0.5">
        <p
          className={`font-semibold text-sm ${
            danger ? "text-destructive" : "text-foreground"
          }`}
        >
          {title}
        </p>
        <p className="text-xs text-muted-foreground leading-relaxed">
          {description}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={title}
        onClick={onToggle}
        className={`w-11 h-6 rounded-full transition-colors relative shrink-0 cursor-pointer ${
          enabled
            ? danger
              ? "bg-destructive"
              : "bg-primary"
            : "bg-muted border border-border"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-xs transition-transform ${
            enabled ? "translate-x-5" : "translate-x-0"
          }`}
        />
      </button>
    </div>
  );
}

function SocialInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: string;
  onChange: (val: string) => void;
}) {
  return (
    <div>
      <label className={`${ADMIN_LABEL_CLASS} mb-1.5`}>{label}</label>
      <input
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder="https://..."
        className={ADMIN_INPUT_MONO_CLASS}
      />
    </div>
  );
}
