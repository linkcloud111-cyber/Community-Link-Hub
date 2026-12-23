import { useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Edit2,
  ExternalLink,
  FileText,
  RefreshCw,
  ShieldAlert,
  Sparkles,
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
} from "@/lib/cms-schema";
import { adminRunCmsAutoSeed, adminRunCmsRefresh } from "@/lib/cms-client";
import {
  AdminCard,
  AdminCardTitle,
  AdminActionButton,
  AdminBadge,
  AdminLoadingBox,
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
  onEditPage: (overview: CmsPageAdminOverview) => void;
  onRefreshState: () => Promise<void> | void;
}

const HEALTH_BADGE: Record<
  CmsPageHealthStatus,
  { label: string; variant: AdminBadgeVariant }
> = {
  published: { label: "Published", variant: "success" },
  draft: { label: "Draft Only", variant: "warning" },
  incomplete: { label: "Incomplete Placeholder", variant: "warning" },
  missing: { label: "Missing CMS Record", variant: "danger" },
  error: { label: "Error", variant: "danger" },
};

export default function CmsPagesManager({
  pages,
  loading,
  user,
  filterSlugs,
  title = "Public Pages CMS Manager",
  subtitle = "Manage structured sections, drafts, version history, SEO metadata, and live publishing across LinkCloud's 7 public pages.",
  onEditPage,
  onRefreshState,
}: CmsPagesManagerProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [dryRunPlan, setDryRunPlan] = useState<CmsAutoSeedResponse | null>(null);

  const visiblePages = (filterSlugs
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

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await adminRunCmsRefresh(user);
      toast.success(
        `Refreshed CMS status: ${res.summary.published} published, ${res.summary.draft} draft, ${
          res.summary.incomplete + res.summary.missing
        } needing setup`
      );
      await onRefreshState();
    } catch (err: any) {
      toast.error(err?.message || "Failed to refresh CMS status");
    } finally {
      setRefreshing(false);
    }
  };

  const handlePreviewAutoSeed = async () => {
    setSeeding(true);
    try {
      const plan = await adminRunCmsAutoSeed(user, true);
      setDryRunPlan(plan);
      toast.info("Dry-run Auto Seed preview ready. Review before applying.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to run Auto Seed preview");
    } finally {
      setSeeding(false);
    }
  };

  const handleExecuteAutoSeed = async () => {
    setSeeding(true);
    try {
      const result = await adminRunCmsAutoSeed(user, false);
      toast.success(
        `Auto Seed complete: ${result.createdCount} draft(s) created, ${result.skippedCount} existing preserved. Legal pages remain unpublished drafts.`
      );
      setDryRunPlan(null);
      await onRefreshState();
    } catch (err: any) {
      toast.error(err?.message || "Failed to execute Auto Seed");
    } finally {
      setSeeding(false);
    }
  };

  const hasLegalPages = visiblePages.some((p) => p.isLegalPage);

  return (
    <div className="space-y-5">
    <AdminCard className="space-y-5">
      <AdminCardTitle
        icon={FileText}
        title={title}
        helper={subtitle}
        className="mb-0"
        right={
          <>
            <AdminActionButton
              variant="secondary"
              size="sm"
              icon={RefreshCw}
              loading={refreshing}
              disabled={loading}
              onClick={handleRefresh}
            >
              Refresh / Recheck
            </AdminActionButton>
            <AdminActionButton
              variant="subtle"
              size="sm"
              icon={Sparkles}
              loading={seeding}
              disabled={loading}
              onClick={handlePreviewAutoSeed}
            >
              Auto Seed (Dry-Run First)
            </AdminActionButton>
          </>
        }
      />

      {/* Dry-Run Preview Banner */}
      {dryRunPlan && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-primary flex items-center gap-1.5">
                <Database className="w-4 h-4" /> Auto Seed Dry-Run Preview (Zero Changes Written Yet)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Only missing CMS pages will be created as private drafts. Existing Webmaster pages &amp; settings are preserved, and legal pages remain unpublished.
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
                className="p-3 rounded-xl bg-card border border-border text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold font-mono text-foreground">{item.route}</span>
                  <AdminBadge variant={item.action === "create_draft" ? "primary" : "success"}>
                    {item.action === "create_draft" ? "Create Draft" : "Skip Existing"}
                  </AdminBadge>
                </div>
                <p className="text-xs text-muted-foreground leading-snug">{item.reason}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <AdminLoadingBox label="Loading CMS pages..." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visiblePages.map((pg) => {
            const badge = HEALTH_BADGE[pg.health] || HEALTH_BADGE.error;
            const doc = pg.published || pg.draft;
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
            const hasHindiCopy = Boolean(
              (pg.draft?.blocksHi && pg.draft.blocksHi.length > 0) ||
                (pg.published?.blocksHi && pg.published.blocksHi.length > 0)
            );
            return (
              <div
                key={pg.slug}
                className="p-4 rounded-xl border border-border bg-muted/20 hover:border-primary/40 transition-colors flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-foreground">
                        {CMS_PAGE_LABELS[pg.slug]}
                      </span>
                      <span className="text-xs font-mono px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border">
                        {pg.route}
                      </span>
                    </div>
                    <AdminBadge variant={badge.variant}>{badge.label}</AdminBadge>
                  </div>

                  <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                    {doc?.description ||
                      (pg.legacyPlaceholderFound
                        ? `Legacy text detected: "${pg.legacyTextPreview || ""}"`
                        : "No structured CMS page created yet.")}
                  </p>

                  {pg.isLegalPage && (
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-lg border border-border/70 bg-background/60 p-2.5 text-[11px]">
                      <div>
                        <span className="text-muted-foreground">Published: </span>
                        <span className="font-semibold text-foreground">
                          {pg.published ? `Live v${pg.published.version}` : "Not published"}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Draft: </span>
                        <span className="font-semibold text-foreground">
                          {hasPendingDraft && pg.draft
                            ? `v${pg.draft.version} pending`
                            : pg.draft
                            ? pg.published
                              ? `In sync (v${pg.draft.version})`
                              : `Draft v${pg.draft.version}`
                            : "None"}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Review: </span>
                        <span className="font-semibold text-foreground">
                          {activeReviewStatus === "approved"
                            ? "Approved"
                            : activeReviewStatus === "reviewed"
                            ? "Reviewed (pending sign-off)"
                            : "Owner review required"}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Effective: </span>
                        <span className="font-semibold text-foreground">
                          {activeEffectiveDate || "Not set"}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Public warnings: </span>
                        <span
                          className={`font-semibold ${
                            publishedWarnings.length > 0 || liveHasDraftNotice
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {pg.hasPublished
                            ? publishedWarnings.length > 0
                              ? `${publishedWarnings.length}`
                              : "0"
                            : "N/A"}
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Draft warnings: </span>
                        <span
                          className={`font-semibold ${
                            draftWarnings.length > 0 || draftHasDraftNotice
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {pg.hasDraft
                            ? draftWarnings.length > 0
                              ? `${draftWarnings.length}`
                              : "0"
                            : "N/A"}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>
                      Order #
                      {Number.isFinite(Number(doc?.displayOrder))
                        ? doc?.displayOrder
                        : CMS_PAGE_DEFAULT_ORDER[pg.slug]}
                    </span>
                    <span>•</span>
                    <span>Revisions: {pg.versionCount}</span>
                    {pg.isLegalPage && (
                      <>
                        <span>•</span>
                        <span>{hasHindiCopy ? "EN + HI" : "EN only"}</span>
                      </>
                    )}
                    {doc?.enabled === false && <AdminBadge variant="danger">Disabled</AdminBadge>}
                    {doc?.publicVisible === false && (
                      <AdminBadge variant="warning">Public Hidden</AdminBadge>
                    )}
                    {doc?.footerVisible === false && (
                      <AdminBadge variant="neutral">Footer Hidden</AdminBadge>
                    )}
                    {doc?.navVisible === true && (
                      <AdminBadge variant="primary">In Navbar</AdminBadge>
                    )}
                    {pg.isLegalPage && !pg.hasPublished && (
                      <AdminBadge variant="danger">
                        <ShieldAlert className="w-3 h-3" /> Legal Draft Lock
                      </AdminBadge>
                    )}
                    {pg.isLegalPage && activeReviewStatus === "owner_review_required" && (
                      <AdminBadge variant="warning">Owner Review Required</AdminBadge>
                    )}
                    {pg.isLegalPage && activeReviewStatus === "reviewed" && (
                      <AdminBadge variant="neutral">Reviewed — Pending Sign-Off</AdminBadge>
                    )}
                    {pg.isLegalPage && activeReviewStatus === "approved" && (
                      <AdminBadge variant="success">Owner Approved</AdminBadge>
                    )}
                    {liveHasDraftNotice && (
                      <AdminBadge variant="warning">
                        <AlertTriangle className="w-3 h-3" /> Live Copy Contains Draft Notice
                      </AdminBadge>
                    )}
                    {!liveHasDraftNotice && draftHasDraftNotice && (
                      <AdminBadge variant="neutral">Draft Contains Review Text</AdminBadge>
                    )}
                    {hasPendingDraft && pg.draft && (
                      <AdminBadge variant="warning">Draft v{pg.draft.version} pending</AdminBadge>
                    )}
                    {pg.published?.lastPublishedAt && (
                      <AdminBadge variant="success">
                        <CheckCircle2 className="w-3 h-3" /> Live v{pg.published.version}
                      </AdminBadge>
                    )}
                    {!pg.isLegalPage && pg.warnings.length > 0 && (
                      <AdminBadge variant="warning">
                        <AlertTriangle className="w-3 h-3" /> {pg.warnings.length} notice
                      </AdminBadge>
                    )}
                  </div>

                  {pg.isLegalPage && (publishedWarnings.length > 0 || draftWarnings.length > 0) && (
                    <div className="space-y-1 text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2.5">
                      {publishedWarnings.slice(0, 2).map((w, idx) => (
                        <p key={`pub-${idx}`}>
                          <span className="font-bold">Live v{pg.published?.version}:</span> {w}
                        </p>
                      ))}
                      {draftWarnings
                        .filter((w) => !publishedWarnings.includes(w) || hasPendingDraft)
                        .slice(0, 2)
                        .map((w, idx) => (
                          <p key={`drf-${idx}`}>
                            <span className="font-bold">Draft v{pg.draft?.version}:</span> {w}
                          </p>
                        ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-border">
                  <a
                    href={pg.route}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-muted-foreground hover:text-primary inline-flex items-center gap-1"
                  >
                    View Route <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <AdminActionButton
                    variant="primary"
                    size="sm"
                    icon={Edit2}
                    onClick={() => onEditPage(pg)}
                  >
                    Open CMS Editor
                  </AdminActionButton>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </AdminCard>

    {hasLegalPages && (
      <LegalOwnerFactsPanel
        user={user}
        legalPages={visiblePages.filter((p) => p.isLegalPage)}
        onSaved={onRefreshState}
      />
    )}
    </div>
  );
}
