import { useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  ChevronDown,
  Database,
  Edit2,
  Eye,
  FileText,
  RefreshCw,
  ShieldCheck,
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
  onPreviewPage?: (overview: CmsPageAdminOverview) => void;
  onRefreshState: () => Promise<void> | void;
}

const PAGE_DESCRIPTIONS_HI: Record<CmsPageSlug, string> = {
  about: "LinkCloud क्या है, यह कैसे काम करता है और इसकी भूमिका क्या है।",
  faq: "डायरेक्टरी, अकाउंट और ग्रुप सबमिशन से जुड़े सामान्य प्रश्नों का पेज।",
  help: "विज़िटर, सदस्य और वेबमास्टर के लिए सहायता मार्गदर्शिका।",
  contact: "वेबमास्टर से संपर्क करने की जानकारी और लाइव संपर्क फ़ॉर्म।",
  complaint: "नीति उल्लंघन या कॉपीराइट शिकायत दर्ज करने का पोर्टल।",
  privacy: "उपयोगकर्ता डेटा, लॉगिन, कुकीज़ और गोपनीयता से जुड़ी नीति।",
  terms: "वेबसाइट के उपयोग, सबमिशन और मॉडरेशन की शर्तें।",
  dmca: "कॉपीराइट उल्लंघन और सामग्री हटाने की प्रक्रिया।",
  disclaimer: "बाहरी कम्युनिटी लिंक और ज़िम्मेदारी सीमाओं की जानकारी।",
};

const HEALTH_STATUS: Record<
  CmsPageHealthStatus,
  { label: string; variant: AdminBadgeVariant }
> = {
  published: { label: "प्रकाशित", variant: "success" },
  draft: { label: "ड्राफ्ट", variant: "warning" },
  incomplete: { label: "ड्राफ्ट अधूरा", variant: "warning" },
  missing: { label: "तैयार नहीं", variant: "danger" },
  error: { label: "त्रुटि", variant: "danger" },
};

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
  title = "सार्वजनिक पेज प्रबंधन",
  subtitle = "LinkCloud के सभी 9 सार्वजनिक पेजों की सामग्री, ड्राफ्ट, हिंदी-अंग्रेज़ी अनुवाद और प्रकाशन स्थिति यहाँ से सँभालें।",
  onEditPage,
  onPreviewPage,
  onRefreshState,
}: CmsPagesManagerProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [dryRunPlan, setDryRunPlan] = useState<CmsAutoSeedResponse | null>(null);
  const [showAdvancedLegal, setShowAdvancedLegal] = useState(false);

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
        `स्थिति अपडेट हुई: ${res.summary.published} प्रकाशित, ${res.summary.draft} ड्राफ्ट, ${
          res.summary.incomplete + res.summary.missing
        } बाकी`
      );
      await onRefreshState();
    } catch (err: any) {
      toast.error(err?.message || "स्थिति अपडेट नहीं हो सकी");
    } finally {
      setRefreshing(false);
    }
  };

  const handlePreviewAutoSeed = async () => {
    setSeeding(true);
    try {
      const plan = await adminRunCmsAutoSeed(user, true);
      setDryRunPlan(plan);
      toast.info("ड्राई-रन पूर्वावलोकन तैयार है। अभी कोई बदलाव सेव नहीं हुआ है।");
    } catch (err: any) {
      toast.error(err?.message || "पूर्वावलोकन लोड नहीं हो सका");
    } finally {
      setSeeding(false);
    }
  };

  const handleExecuteAutoSeed = async () => {
    setSeeding(true);
    try {
      const result = await adminRunCmsAutoSeed(user, false);
      toast.success(
        `पूर्ण: ${result.createdCount} नया ड्राफ्ट बना, ${result.skippedCount} मौजूदा पेज सुरक्षित रहे। कानूनी पेज अभी ड्राफ्ट ही हैं।`
      );
      setDryRunPlan(null);
      await onRefreshState();
    } catch (err: any) {
      toast.error(err?.message || "ड्राफ्ट तैयार नहीं हो सके");
    } finally {
      setSeeding(false);
    }
  };

  const hasLegalPages = visiblePages.some((p) => p.isLegalPage);
  const legalPages = visiblePages.filter((p) => p.isLegalPage);

  return (
    <div className="space-y-5">
      <AdminCard className="space-y-5">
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
                className="min-h-[40px] sm:min-h-0"
              >
                रिफ्रेश करें
              </AdminActionButton>
              <AdminActionButton
                variant="subtle"
                size="sm"
                icon={Sparkles}
                loading={seeding}
                disabled={loading}
                onClick={handlePreviewAutoSeed}
                className="min-h-[40px] sm:min-h-0"
              >
                खाली ड्राफ्ट देखें
              </AdminActionButton>
            </div>
          }
        />

        {/* Dry-Run Preview Banner */}
        {dryRunPlan && (
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h3 className="text-xs font-semibold text-primary flex items-center gap-1.5">
                  <Database className="w-4 h-4 shrink-0" /> ड्राई-रन जांच (अभी कोई डेटाबेस बदलाव नहीं)
                </h3>
                <p className="text-xs text-muted-foreground">
                  केवल गायब पेजों के ड्राफ्ट बनाए जाएंगे। पहले से बने पेज और कानूनी पेज सुरक्षित रहेंगे।
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <AdminActionButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setDryRunPlan(null)}
                  className="min-h-[40px] sm:min-h-0"
                >
                  रद्द करें
                </AdminActionButton>
                <AdminActionButton
                  variant="primary"
                  size="sm"
                  loading={seeding}
                  onClick={handleExecuteAutoSeed}
                  className="min-h-[40px] sm:min-h-0"
                >
                  गायब ड्राफ्ट बनाएं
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
                      {item.action === "create_draft" ? "ड्राफ्ट बनेगा" : "सुरक्षित रहेगा"}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-snug">{item.reason}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {loading ? (
          <AdminLoadingBox label="पेज लोड हो रहे हैं..." />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visiblePages.map((pg) => {
              const doc = pg.published || pg.draft;
              const isDisabled = doc?.enabled === false;
              const baseStatus = HEALTH_STATUS[pg.health] || HEALTH_STATUS.error;
              const statusDisplay = isDisabled
                ? { label: "बंद", variant: "danger" as AdminBadgeVariant }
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
              const hasHindiCopy = Boolean(
                (pg.draft?.blocksHi && pg.draft.blocksHi.length > 0) ||
                  (pg.published?.blocksHi && pg.published.blocksHi.length > 0)
              );
              const lastUpdated = formatShortDate(
                pg.draft?.updatedAt || pg.published?.lastPublishedAt || doc?.lastUpdated
              );
              const needsReview =
                pg.isLegalPage && activeReviewStatus !== "approved";
              const warningCount =
                publishedWarnings.length + (liveHasDraftNotice && publishedWarnings.length === 0 ? 1 : 0);

              return (
                <div
                  key={pg.slug}
                  className="p-4 sm:p-5 rounded-2xl border border-border bg-card hover:border-primary/40 transition-colors flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    {/* Single clean header row: Title + One Status */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-semibold text-foreground leading-snug">
                          {CMS_PAGE_LABELS[pg.slug]}
                        </h3>
                        <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                          {PAGE_DESCRIPTIONS_HI[pg.slug]}
                        </p>
                      </div>
                      <AdminBadge variant={statusDisplay.variant} className="shrink-0">
                        {needsReview && !isDisabled ? "समीक्षा बाकी" : statusDisplay.label}
                      </AdminBadge>
                    </div>

                    {/* Clean unboxed single-line metadata (zero badge sandwich, zero duplication) */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
                      <span className="font-mono text-[11px]">{pg.route}</span>
                      <span aria-hidden="true">·</span>
                      <span>{hasHindiCopy ? "EN + HI" : "EN only"}</span>
                      {lastUpdated && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>अपडेट: {lastUpdated}</span>
                        </>
                      )}
                      {hasPendingDraft && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-700 dark:text-amber-400 font-medium">
                            नया ड्राफ्ट सुरक्षित
                          </span>
                        </>
                      )}
                      {!pg.isLegalPage && pg.hasPublished && doc?.footerVisible === false && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>समर्पित फ़ॉर्म लिंक</span>
                        </>
                      )}
                    </div>

                    {/* Single compact warning note ONLY if live legal page has issue */}
                    {pg.isLegalPage && (liveHasDraftNotice || warningCount > 0) && (
                      <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          लाइव पेज में जांच योग्य सूचना है ({publishedWarnings.length || 1}) — सार्वजनिक API इसे स्वतः साफ़ करता है।
                        </span>
                      </div>
                    )}

                    {/* Collapsible technical details per Legal page (keeps main view clean & preserves full diagnostics) */}
                    {pg.isLegalPage && (
                      <details className="group rounded-xl border border-border/80 bg-muted/20 px-3 py-2 text-xs">
                        <summary className="cursor-pointer select-none font-medium text-muted-foreground hover:text-foreground flex items-center justify-between gap-2 min-h-[28px]">
                          <span>समीक्षा व संस्करण विवरण</span>
                          <ChevronDown className="w-3.5 h-3.5 transition-transform group-open:rotate-180" />
                        </summary>
                        <div className="pt-2 mt-2 border-t border-border/60 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] tabular-nums">
                          <div>
                            <span className="text-muted-foreground">Published: </span>
                            <span className="font-medium text-foreground">
                              {pg.published ? `v${pg.published.version}` : "नहीं"}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Draft: </span>
                            <span className="font-medium text-foreground">
                              {pg.draft ? `v${pg.draft.version}` : "नहीं"}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground">Effective: </span>
                            <span className="font-medium text-foreground">
                              {activeEffectiveDate || "सेट नहीं"}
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

                  {/* Consistent 2-action footer (Android touch-friendly min-h-44px) */}
                  <div className="flex items-center justify-end gap-2 pt-3 border-t border-border/70">
                    {onPreviewPage ? (
                      <AdminActionButton
                        variant="secondary"
                        size="sm"
                        icon={Eye}
                        onClick={() => onPreviewPage(pg)}
                        className="min-h-[44px] sm:min-h-[36px] flex-1 sm:flex-initial justify-center"
                      >
                        पूर्वावलोकन
                      </AdminActionButton>
                    ) : (
                      <a
                        href={pg.route}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] sm:min-h-[36px] rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground transition-colors flex-1 sm:flex-initial"
                      >
                        <Eye className="w-3.5 h-3.5" /> पूर्वावलोकन
                      </a>
                    )}
                    <AdminActionButton
                      variant="primary"
                      size="sm"
                      icon={Edit2}
                      onClick={() => onEditPage(pg)}
                      className="min-h-[44px] sm:min-h-[36px] flex-1 sm:flex-initial justify-center"
                    >
                      संपादित करें
                    </AdminActionButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </AdminCard>

      {/* Collapsible Advanced Legal Owner Facts & Live Health Inspector */}
      {hasLegalPages && (
        <div className="rounded-2xl border border-border bg-card overflow-hidden">
          <button
            type="button"
            aria-expanded={showAdvancedLegal}
            onClick={() => setShowAdvancedLegal((v) => !v)}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-muted/30 transition-colors min-h-[56px]"
          >
            <div className="flex items-center gap-3 min-w-0">
              <ShieldCheck className="w-5 h-5 text-primary shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  उन्नत सेटिंग्स: कानूनी स्वामी विवरण और लाइव स्वास्थ्य
                </p>
                <p className="text-xs text-muted-foreground">
                  सत्यापित ईमेल, न्यायालय क्षेत्र, प्रभावी तिथियाँ और लाइव बनाम ड्राफ्ट जांच यहाँ खोलें।
                </p>
              </div>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${
                showAdvancedLegal ? "rotate-180" : ""
              }`}
            />
          </button>
          {showAdvancedLegal && (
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
    </div>
  );
}
