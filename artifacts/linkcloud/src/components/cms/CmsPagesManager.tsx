import { useMemo, useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  ChevronDown,
  Database,
  Edit2,
  Eye,
  FileText,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import type {
  CmsAutoSeedResponse,
  CmsPageAdminOverview,
  CmsPageHealthStatus,
  CmsPageSlug,
} from "@/lib/types";
import {
  CMS_PAGE_DEFAULT_ORDER,
  CMS_PAGE_LABELS,
  hasUnreviewedLegalDraftCopy,
  isProtectedCoreCmsSlug,
} from "@/lib/cms-schema";
import {
  getCmsPageTranslationCoverage,
  matchesCoverageFilter,
  type TranslationCoverageFilter,
} from "@/lib/i18n-coverage";
import {
  adminDeleteCmsPage,
  adminRunCmsAutoSeed,
  adminRunCmsRefresh,
  adminToggleCmsPageEnabled,
} from "@/lib/cms-client";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  AdminCard,
  AdminCardTitle,
  AdminActionButton,
  AdminBadge,
  AdminLoadingBox,
  ADMIN_INPUT_CLASS,
  ADMIN_SELECT_CLASS,
  type AdminBadgeVariant,
} from "@/components/admin/AdminConsoleUI";
import LegalOwnerFactsPanel from "./LegalOwnerFactsPanel";

interface CmsPagesManagerProps {
  pages: CmsPageAdminOverview[];
  loading: boolean;
  user: User | null;
  filterSlugs?: CmsPageSlug[];
  title?: string;
  subtitle?: string;
  showSeedButton?: boolean;
  defaultExpandLegalTools?: boolean;
  onEditPage: (overview: CmsPageAdminOverview) => void;
  onPreviewPage?: (overview: CmsPageAdminOverview) => void;
  onRefreshState: () => Promise<void> | void;
}

const PAGE_DESCRIPTIONS: Record<CmsPageSlug, string> = {
  about: "About LinkCloud heading, intro copy, main page content, and SEO metadata.",
  faq: "Page heading, intro copy, and SEO shown above the live FAQ list (manage Q&A in FAQ Management).",
  help: "Main Help Center heading, intro copy, and SEO (manage articles in Help Center Article Management).",
  contact: "Page heading, intro copy, and SEO shown above the live Contact form (channels live in Contact & Social).",
  complaint: "Page heading, intro guidance, and SEO shown above the live Grievance Desk form (toggles live in System Toggles).",
  privacy: "Policy explaining user data, authentication, cookies, and privacy practices.",
  terms: "Terms governing website usage, community submissions, and moderation.",
  dmca: "Copyright infringement reporting and content takedown procedures.",
  disclaimer: "Disclosures covering external community links and liability limitations.",
};

const HEALTH_STATUS: Record<
  CmsPageHealthStatus,
  { label: string; variant: AdminBadgeVariant }
> = {
  published: { label: "Published", variant: "success" },
  draft: { label: "Draft", variant: "warning" },
  incomplete: { label: "Incomplete Draft", variant: "warning" },
  missing: { label: "Not Created", variant: "danger" },
  error: { label: "Error", variant: "danger" },
};

type StatusFilter = "ALL" | "published" | "draft" | "disabled" | "needs_review";

function formatShortDate(raw?: string | null): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  try {
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

export default function CmsPagesManager({
  pages,
  loading,
  user,
  filterSlugs,
  title = "Public Pages",
  subtitle = "Manage bilingual content, preview changes, and control visibility for your public pages.",
  showSeedButton = true,
  defaultExpandLegalTools = false,
  onEditPage,
  onPreviewPage,
  onRefreshState,
}: CmsPagesManagerProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [dryRunPlan, setDryRunPlan] = useState<CmsAutoSeedResponse | null>(null);
  const [showLegalTools, setShowLegalTools] = useState(defaultExpandLegalTools);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [coverageFilter, setCoverageFilter] = useState<TranslationCoverageFilter>("all");
  const [togglingSlug, setTogglingSlug] = useState<CmsPageSlug | null>(null);
  const [deletingSlug, setDeletingSlug] = useState<CmsPageSlug | null>(null);
  const [pendingTogglePage, setPendingTogglePage] = useState<CmsPageAdminOverview | null>(null);
  const [pendingDeletePage, setPendingDeletePage] = useState<CmsPageAdminOverview | null>(null);

  const scopedPages = useMemo(() => {
    return (filterSlugs
      ? pages.filter((p) => filterSlugs.includes(p.slug))
      : pages
    )
      .slice()
      .sort((a, b) => {
        const aDoc = a.published || a.draft;
        const bDoc = b.published || b.draft;
        const aOrd = Number.isFinite(Number(aDoc?.displayOrder))
          ? Number(aDoc?.displayOrder)
          : CMS_PAGE_DEFAULT_ORDER[a.slug];
        const bOrd = Number.isFinite(Number(bDoc?.displayOrder))
          ? Number(bDoc?.displayOrder)
          : CMS_PAGE_DEFAULT_ORDER[b.slug];
        return aOrd - bOrd;
      });
  }, [pages, filterSlugs]);

  const counts = useMemo(() => {
    let published = 0;
    let draft = 0;
    let disabled = 0;
    let needsReview = 0;
    let missingHi = 0;
    let missingEn = 0;
    for (const pg of scopedPages) {
      const doc = pg.published || pg.draft;
      if (doc?.enabled === false) disabled++;
      if (pg.hasPublished) published++;
      else if (pg.hasDraft) draft++;
      const reviewStatus =
        pg.draftReviewStatus ??
        pg.draft?.reviewStatus ??
        pg.publishedReviewStatus ??
        pg.published?.reviewStatus ??
        null;
      if (pg.isLegalPage && reviewStatus !== "approved") needsReview++;
      const cov = getCmsPageTranslationCoverage(pg.draft || pg.published);
      if (!cov.hasHi || cov.missingHiFields.length > 0) missingHi++;
      if (!cov.hasEn || cov.missingEnFields.length > 0) missingEn++;
    }
    return {
      total: scopedPages.length,
      published,
      draft,
      disabled,
      needsReview,
      missingHi,
      missingEn,
    };
  }, [scopedPages]);

  const visiblePages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedPages.filter((pg) => {
      const doc = pg.published || pg.draft;
      const isDisabled = doc?.enabled === false;
      const reviewStatus =
        pg.draftReviewStatus ??
        pg.draft?.reviewStatus ??
        pg.publishedReviewStatus ??
        pg.published?.reviewStatus ??
        null;
      const needsReview = pg.isLegalPage && reviewStatus !== "approved";

      if (statusFilter === "published" && (!pg.hasPublished || isDisabled)) return false;
      if (statusFilter === "draft" && pg.hasPublished) return false;
      if (statusFilter === "disabled" && !isDisabled) return false;
      if (statusFilter === "needs_review" && !needsReview) return false;
      if (coverageFilter !== "all") {
        const cov = getCmsPageTranslationCoverage(pg.draft || pg.published);
        if (!matchesCoverageFilter(cov, coverageFilter)) return false;
      }

      if (!q) return true;
      const haystack = [
        pg.slug,
        pg.route,
        CMS_PAGE_LABELS[pg.slug],
        PAGE_DESCRIPTIONS[pg.slug],
        pg.draft?.title,
        pg.draft?.titleHi,
        pg.published?.title,
        pg.published?.titleHi,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [scopedPages, searchQuery, statusFilter, coverageFilter]);

  const hasFilters =
    Boolean(searchQuery.trim()) || statusFilter !== "ALL" || coverageFilter !== "all";

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await adminRunCmsRefresh(user);
      toast.success(
        `Status refreshed: ${res.summary.published} published, ${res.summary.draft} draft, ${
          res.summary.incomplete + res.summary.missing
        } missing.`
      );
      await onRefreshState();
    } catch (err: any) {
      toast.error(err?.message || "Failed to refresh page status.");
    } finally {
      setRefreshing(false);
    }
  };

  const CORE_RESTORE_SLUGS: CmsPageSlug[] = [
    "about",
    "help",
    "privacy",
    "terms",
    "dmca",
    "disclaimer",
  ];

  const handlePreviewAutoSeed = async () => {
    setSeeding(true);
    try {
      const plan = await adminRunCmsAutoSeed(user, true, {
        targetSlugs: CORE_RESTORE_SLUGS,
        includeStarterCollections: false,
      });
      setDryRunPlan(plan);
      toast.info("Preview ready. No changes have been saved yet.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to preview missing defaults.");
    } finally {
      setSeeding(false);
    }
  };

  const handleExecuteAutoSeed = async () => {
    setSeeding(true);
    try {
      const result = await adminRunCmsAutoSeed(user, false, {
        targetSlugs: CORE_RESTORE_SLUGS,
        includeStarterCollections: false,
      });
      toast.success(
        `Created ${result.createdCount} draft(s); ${result.skippedCount} existing page(s) preserved.`
      );
      setDryRunPlan(null);
      await onRefreshState();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create missing drafts.");
    } finally {
      setSeeding(false);
    }
  };

  const executeToggleEnabled = async (pg: CmsPageAdminOverview, nextEnabled: boolean) => {
    setTogglingSlug(pg.slug);
    try {
      const res = await adminToggleCmsPageEnabled(user, pg.slug, nextEnabled);
      if (!res?.success) {
        throw new Error(res?.error || "Backend did not confirm page status change.");
      }
      toast.success(
        res.message ||
          `${CMS_PAGE_LABELS[pg.slug]} is now ${nextEnabled ? "enabled" : "disabled"}.`
      );
      await onRefreshState();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update page status.");
    } finally {
      setTogglingSlug(null);
      setPendingTogglePage(null);
    }
  };

  const handleRequestToggle = (pg: CmsPageAdminOverview) => {
    const doc = pg.published || pg.draft;
    if (!doc) {
      toast.info("Save a draft for this page first before toggling Enabled/Disabled.");
      return;
    }
    const isCurrentlyEnabled = doc.enabled !== false;
    if (isCurrentlyEnabled && pg.hasPublished) {
      setPendingTogglePage(pg);
      return;
    }
    void executeToggleEnabled(pg, !isCurrentlyEnabled);
  };

  const executeDeletePage = async (pg: CmsPageAdminOverview) => {
    if (isProtectedCoreCmsSlug(pg.slug)) {
      toast.info("Core pages are system-protected and cannot be permanently deleted. Use Disable instead.");
      setPendingDeletePage(null);
      return;
    }
    setDeletingSlug(pg.slug);
    try {
      const res = await adminDeleteCmsPage(user, pg.slug, pg.hasPublished);
      if (!res?.success) {
        throw new Error(res?.error || "Backend did not confirm deletion.");
      }
      toast.success(res.message || `${CMS_PAGE_LABELS[pg.slug]} deleted.`);
      await onRefreshState();
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete page.");
    } finally {
      setDeletingSlug(null);
      setPendingDeletePage(null);
    }
  };

  const hasLegalPages = scopedPages.some((p) => p.isLegalPage);
  const legalPages = scopedPages.filter((p) => p.isLegalPage);

  return (
    <div className="space-y-5">
      <AdminCard className="space-y-4">
        <AdminCardTitle
          icon={FileText}
          title={title}
          helper={subtitle}
          className="mb-0"
          right={
            <div className="flex flex-wrap items-center gap-2">
              <AdminActionButton
                variant="secondary"
                size="sm"
                icon={RefreshCw}
                loading={refreshing}
                disabled={loading}
                onClick={handleRefresh}
                className="min-h-[44px] sm:min-h-[36px]"
              >
                Refresh
              </AdminActionButton>
              {showSeedButton && (
                <AdminActionButton
                  variant="subtle"
                  size="sm"
                  icon={Sparkles}
                  loading={seeding}
                  disabled={loading}
                  onClick={handlePreviewAutoSeed}
                  className="min-h-[44px] sm:min-h-[36px]"
                >
                  Check Missing Drafts
                </AdminActionButton>
              )}
            </div>
          }
        />

        {/* Compact Status Summary + Search & Filter */}
        <div className="flex flex-col gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground tabular-nums">
            <span className="font-semibold text-foreground">
              {counts.total} {counts.total === 1 ? "page" : "pages"}
            </span>
            <span aria-hidden="true">·</span>
            <span>{counts.published} published</span>
            <span aria-hidden="true">·</span>
            <span>{counts.draft} draft</span>
            {counts.disabled > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-rose-600 dark:text-rose-400 font-medium">
                  {counts.disabled} disabled
                </span>
              </>
            )}
            {hasLegalPages && counts.needsReview > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 dark:text-amber-400 font-medium">
                  {counts.needsReview} review pending
                </span>
              </>
            )}
            {counts.missingHi > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 dark:text-amber-400 font-medium">
                  {counts.missingHi} missing HI
                </span>
              </>
            )}
            {counts.missingEn > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-rose-600 dark:text-rose-400 font-medium">
                  {counts.missingEn} missing EN
                </span>
              </>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_190px_190px] gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search pages by title or route..."
                aria-label="Search CMS pages"
                className={`${ADMIN_INPUT_CLASS} pl-9 min-h-[44px] sm:min-h-[38px]`}
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              aria-label="Filter pages by status"
              className={`${ADMIN_SELECT_CLASS} min-h-[44px] sm:min-h-[38px]`}
            >
              <option value="ALL">All Statuses</option>
              <option value="published">Published</option>
              <option value="draft">Draft Only</option>
              <option value="disabled">Disabled</option>
              {hasLegalPages && (
                <option value="needs_review">Needs Owner Review</option>
              )}
            </select>
            <select
              value={coverageFilter}
              onChange={(e) => setCoverageFilter(e.target.value as TranslationCoverageFilter)}
              aria-label="Filter pages by translation coverage"
              className={`${ADMIN_SELECT_CLASS} min-h-[44px] sm:min-h-[38px]`}
            >
              <option value="all">All Languages</option>
              <option value="missing_hi">Missing Hindi</option>
              <option value="missing_en">Missing English</option>
              <option value="complete">EN + HI Complete</option>
            </select>
          </div>
        </div>

        {/* Optional Dry-Run Preview Banner (only when showSeedButton is enabled) */}
        {showSeedButton && dryRunPlan && (
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="text-xs font-semibold text-primary flex items-center gap-1.5">
                  <Database className="w-4 h-4 shrink-0" /> Dry-Run Preview (No Changes Saved Yet)
                </h3>
                <p className="text-xs text-muted-foreground">
                  Only missing page drafts will be created. Existing pages stay untouched.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <AdminActionButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setDryRunPlan(null)}
                >
                  Cancel
                </AdminActionButton>
                <AdminActionButton
                  variant="primary"
                  size="sm"
                  loading={seeding}
                  onClick={handleExecuteAutoSeed}
                >
                  Create Missing Drafts
                </AdminActionButton>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {dryRunPlan.plan.map((item) => (
                <div
                  key={item.slug}
                  className="p-3 rounded-xl bg-card border border-border text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold font-mono text-foreground">{item.route}</span>
                    <span className="text-[11px] font-medium text-muted-foreground">
                      {item.action === "create_draft" ? "Create Draft" : "Preserved"}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-snug">{item.reason}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {loading ? (
          <AdminLoadingBox label="Loading pages..." />
        ) : visiblePages.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border p-8 text-center space-y-2">
            <p className="text-sm font-medium text-foreground">
              {hasFilters ? "No pages match your current filter." : "No pages available in this section."}
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setStatusFilter("ALL");
                  setCoverageFilter("all");
                }}
                className="text-xs font-semibold text-primary underline cursor-pointer min-h-[36px]"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visiblePages.map((pg) => {
              const doc = pg.published || pg.draft;
              const hasRecord = Boolean(doc);
              const isDisabled = doc?.enabled === false;
              const baseStatus = HEALTH_STATUS[pg.health] || HEALTH_STATUS.error;
              const statusDisplay = isDisabled
                ? { label: "Disabled", variant: "danger" as AdminBadgeVariant }
                : baseStatus;

              const hasPendingDraft = Boolean(
                pg.draft && pg.published && pg.draft.version > pg.published.version
              );
              const liveHasDraftNotice = Boolean(
                pg.liveHealth?.liveHasInternalNotice ??
                  pg.publishedHasDraftNotice ??
                  (pg.isLegalPage && pg.hasPublished && hasUnreviewedLegalDraftCopy(pg.published))
              );
              const draftHasDraftNotice = Boolean(
                pg.liveHealth?.draftHasInternalNotice ??
                  pg.draftHasDraftNotice ??
                  (pg.isLegalPage && pg.hasDraft && hasUnreviewedLegalDraftCopy(pg.draft))
              );
              const publishedWarnings = Array.isArray(pg.publishedWarnings)
                ? pg.publishedWarnings
                : pg.hasPublished
                ? pg.warnings
                : [];
              const draftWarnings = Array.isArray(pg.draftWarnings)
                ? pg.draftWarnings
                : !pg.hasPublished && pg.hasDraft
                ? pg.warnings
                : [];
              const activeReviewStatus =
                pg.draftReviewStatus ??
                pg.draft?.reviewStatus ??
                pg.publishedReviewStatus ??
                pg.published?.reviewStatus ??
                null;
              const activeEffectiveDate =
                pg.publishedEffectiveDate ??
                pg.published?.effectiveDate ??
                pg.draftEffectiveDate ??
                pg.draft?.effectiveDate ??
                null;
              const pageCov = getCmsPageTranslationCoverage(pg.draft || pg.published);
              const lastUpdated = formatShortDate(
                pg.draft?.updatedAt || pg.published?.lastPublishedAt || doc?.lastUpdated
              );
              const needsReview =
                pg.isLegalPage && activeReviewStatus !== "approved";
              const warningCount =
                publishedWarnings.length +
                (liveHasDraftNotice && publishedWarnings.length === 0 ? 1 : 0);
              const isProtected = isProtectedCoreCmsSlug(pg.slug);
              const isToggling = togglingSlug === pg.slug;
              const isDeleting = deletingSlug === pg.slug;

              return (
                <div
                  key={pg.slug}
                  className={`p-4 sm:p-5 rounded-2xl border bg-card transition-colors flex flex-col justify-between gap-4 ${
                    isDisabled
                      ? "border-border/70 opacity-85"
                      : "border-border hover:border-primary/40"
                  }`}
                >
                  <div className="space-y-2.5">
                    {/* Single clean header row: Title + Status */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-semibold text-foreground leading-snug">
                          {CMS_PAGE_LABELS[pg.slug]}
                        </h3>
                        <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                          {PAGE_DESCRIPTIONS[pg.slug]}
                        </p>
                      </div>
                      <AdminBadge variant={statusDisplay.variant} className="shrink-0">
                        {needsReview && !isDisabled ? "Review Pending" : statusDisplay.label}
                      </AdminBadge>
                    </div>

                    {/* Clean single-line metadata: route · EN/HI chips · updated · pending draft */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
                      <span className="font-mono text-[11px]">{pg.route}</span>
                      <span aria-hidden="true">·</span>
                      <AdminBadge
                        variant={
                          pageCov.hasEn && pageCov.missingEnFields.length === 0
                            ? "success"
                            : "warning"
                        }
                      >
                        EN{pageCov.missingEnFields.length > 0 ? " !" : ""}
                      </AdminBadge>
                      <AdminBadge
                        variant={
                          pageCov.hasHi && pageCov.missingHiFields.length === 0
                            ? "success"
                            : "warning"
                        }
                      >
                        HI{pageCov.missingHiFields.length > 0 || !pageCov.hasHi ? " !" : ""}
                      </AdminBadge>
                      {lastUpdated && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Updated {lastUpdated}</span>
                        </>
                      )}
                      {hasPendingDraft && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-700 dark:text-amber-400 font-medium">
                            Draft pending
                          </span>
                        </>
                      )}
                    </div>

                    {/* Compact warning only if live legal copy has an issue */}
                    {pg.isLegalPage && (liveHasDraftNotice || warningCount > 0) && (
                      <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          Live copy has {publishedWarnings.length || 1} notice(s) — public API sanitizes them automatically.
                        </span>
                      </div>
                    )}

                    {/* Collapsible diagnostics per Legal page (keeps card clean & preserves full audit details) */}
                    {pg.isLegalPage && (
                      <details className="group rounded-xl border border-border/80 bg-muted/20 px-3 py-2 text-xs">
                        <summary className="cursor-pointer select-none font-medium text-muted-foreground hover:text-foreground flex items-center justify-between gap-2 min-h-[28px]">
                          <span>Review &amp; version details</span>
                          <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
                        </summary>
                        <div className="pt-2 mt-2 border-t border-border/60 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] tabular-nums">
                          <div>
                            <span className="text-muted-foreground">Published: </span>
                            <span className="font-medium text-foreground">
                              {pg.published ? `v${pg.published.version}` : "None"}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Draft: </span>
                            <span className="font-medium text-foreground">
                              {pg.draft ? `v${pg.draft.version}` : "None"}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Effective: </span>
                            <span className="font-medium text-foreground">
                              {activeEffectiveDate || "Not set"}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Public warnings: </span>
                            <span
                              className={`font-medium ${
                                publishedWarnings.length > 0 || liveHasDraftNotice
                                  ? "text-amber-700 dark:text-amber-400"
                                  : "text-emerald-700 dark:text-emerald-400"
                              }`}
                            >
                              {pg.hasPublished ? publishedWarnings.length : "N/A"}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Draft warnings: </span>
                            <span
                              className={`font-medium ${
                                draftWarnings.length > 0 || draftHasDraftNotice
                                  ? "text-amber-700 dark:text-amber-400"
                                  : "text-emerald-700 dark:text-emerald-400"
                              }`}
                            >
                              {pg.hasDraft ? draftWarnings.length : "N/A"}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Revisions: </span>
                            <span className="font-medium text-foreground">{pg.versionCount}</span>
                          </div>
                        </div>
                      </details>
                    )}
                  </div>

                  {/* Clean Android-friendly action bar: Preview · Edit · Enable/Disable · Delete */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/70">
                    <div className="flex items-center gap-1.5">
                      <AdminActionButton
                        variant={isDisabled ? "success-ghost" : "secondary"}
                        size="sm"
                        icon={Power}
                        loading={isToggling}
                        disabled={!hasRecord || isDeleting}
                        onClick={() => handleRequestToggle(pg)}
                        title={
                          !hasRecord
                            ? "Create a draft first"
                            : isDisabled
                            ? "Enable this page"
                            : "Disable this page"
                        }
                        aria-label={
                          isDisabled
                            ? `Enable ${CMS_PAGE_LABELS[pg.slug]}`
                            : `Disable ${CMS_PAGE_LABELS[pg.slug]}`
                        }
                        className="min-h-[44px] sm:min-h-[36px]"
                      >
                        {isDisabled ? "Enable" : "Disable"}
                      </AdminActionButton>
                      <AdminActionButton
                        variant="danger-ghost"
                        size="icon"
                        icon={Trash2}
                        loading={isDeleting}
                        disabled={isToggling}
                        onClick={() => setPendingDeletePage(pg)}
                        title={
                          isProtected
                            ? "Protected core page (cannot be permanently deleted)"
                            : `Delete ${CMS_PAGE_LABELS[pg.slug]}`
                        }
                        aria-label={`Delete ${CMS_PAGE_LABELS[pg.slug]}`}
                        className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px]"
                      />
                    </div>

                    <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
                      {onPreviewPage ? (
                        <AdminActionButton
                          variant="secondary"
                          size="sm"
                          icon={Eye}
                          onClick={() => onPreviewPage(pg)}
                          className="min-h-[44px] sm:min-h-[36px] flex-1 sm:flex-initial justify-center"
                        >
                          Preview
                        </AdminActionButton>
                      ) : (
                        <a
                          href={pg.route}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-[36px] rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground transition-colors flex-1 sm:flex-initial"
                        >
                          <Eye className="w-3.5 h-3.5" /> Preview
                        </a>
                      )}
                      <AdminActionButton
                        variant="primary"
                        size="sm"
                        icon={Edit2}
                        onClick={() => onEditPage(pg)}
                        className="min-h-[44px] sm:min-h-[36px] flex-1 sm:flex-initial justify-center"
                      >
                        Edit
                      </AdminActionButton>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </AdminCard>

      {/* Legal Owner Facts & Read-Only Live Content Health */}
      {hasLegalPages && (
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <button
            type="button"
            aria-expanded={showLegalTools}
            onClick={() => setShowLegalTools((v) => !v)}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-muted/30 transition-colors min-h-[56px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <ShieldCheck className="w-5 h-5 text-primary shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  Legal Owner Facts &amp; Live Content Health
                </p>
                <p className="text-xs text-muted-foreground">
                  Verified contact email, jurisdiction, effective dates, and read-only public sanitizer diagnostics.
                </p>
              </div>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${
                showLegalTools ? "rotate-180" : ""
              }`}
            />
          </button>
          {showLegalTools && (
            <div className="p-4 sm:p-5 border-t border-border bg-muted/10">
              <LegalOwnerFactsPanel
                user={user}
                legalPages={legalPages}
                onSaved={onRefreshState}
              />
            </div>
          )}
        </div>
      )}

      {/* Confirmation Dialog for Disabling a Live Published Page */}
      <ConfirmDialog
        open={Boolean(pendingTogglePage)}
        onOpenChange={(open) => {
          if (!open) setPendingTogglePage(null);
        }}
        title={`Disable ${pendingTogglePage ? CMS_PAGE_LABELS[pendingTogglePage.slug] : "page"}?`}
        description={
          pendingTogglePage
            ? `This hides ${pendingTogglePage.route} from public visitors without deleting its copy, pending drafts, or revision history. You can re-enable it anytime.`
            : ""
        }
        confirmText={togglingSlug ? "Disabling..." : "Disable Page"}
        cancelText="Cancel"
        variant="warning"
        onConfirm={() => {
          if (pendingTogglePage) {
            void executeToggleEnabled(pendingTogglePage, false);
          }
        }}
      />

      {/* Confirmation / Protection Dialog for Delete */}
      <ConfirmDialog
        open={Boolean(pendingDeletePage)}
        onOpenChange={(open) => {
          if (!open) setPendingDeletePage(null);
        }}
        title={
          pendingDeletePage && isProtectedCoreCmsSlug(pendingDeletePage.slug)
            ? `${CMS_PAGE_LABELS[pendingDeletePage.slug]} is protected`
            : `Delete ${pendingDeletePage ? CMS_PAGE_LABELS[pendingDeletePage.slug] : "page"}?`
        }
        description={
          pendingDeletePage && isProtectedCoreCmsSlug(pendingDeletePage.slug)
            ? `${pendingDeletePage.route} is a system-required LinkCloud route and cannot be permanently deleted. All revisions and routes are protected. Would you like to disable it instead so it is hidden from visitors?`
            : "This archives a recoverable snapshot in revision history and removes the active page record."
        }
        confirmText={
          pendingDeletePage && isProtectedCoreCmsSlug(pendingDeletePage.slug)
            ? (pendingDeletePage.published || pendingDeletePage.draft)?.enabled === false
              ? "Keep Protected"
              : "Disable Instead"
            : deletingSlug
            ? "Deleting..."
            : "Delete Page"
        }
        cancelText="Cancel"
        variant={
          pendingDeletePage && isProtectedCoreCmsSlug(pendingDeletePage.slug)
            ? "warning"
            : "destructive"
        }
        onConfirm={() => {
          if (!pendingDeletePage) return;
          if (isProtectedCoreCmsSlug(pendingDeletePage.slug)) {
            const doc = pendingDeletePage.published || pendingDeletePage.draft;
            if (doc && doc.enabled !== false) {
              void executeToggleEnabled(pendingDeletePage, false);
            }
            setPendingDeletePage(null);
            return;
          }
          void executeDeletePage(pendingDeletePage);
        }}
      />
    </div>
  );
}
