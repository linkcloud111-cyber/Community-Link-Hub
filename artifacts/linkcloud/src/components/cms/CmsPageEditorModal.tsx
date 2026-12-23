import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  FileText,
  Globe,
  History,
  Loader2,
  Monitor,
  Plus,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useScrollLock } from "@/lib/scroll-lock";
import type {
  AuthorableCmsBlockType,
  CmsPageAdminOverview,
  CmsPageDocument,
  CmsSectionBlock,
  CmsVersionRecord,
} from "@/lib/types";
import {
  ALLOWED_BLOCK_TYPES,
  buildDefaultCmsSeedTemplate,
  CMS_PAGE_DEFAULT_NAV_VISIBLE,
  CMS_PAGE_DEFAULT_ORDER,
  CMS_PAGE_LABELS,
  detectUnverifiedClaims,
  generateBlockId,
  isProtectedCoreCmsSlug,
  validateAndNormalizeCmsPageInput,
} from "@/lib/cms-schema";
import {
  adminDeleteCmsPage,
  adminFetchCmsVersions,
  adminFetchLegalOwnerFacts,
  adminPublishCmsPage,
  adminRestoreCmsVersion,
  adminSaveCmsDraft,
  adminUnpublishCmsPage,
} from "@/lib/cms-client";
import {
  buildCmsTocItems,
  LEGAL_TOKEN_LABELS,
  listMissingOwnerFactTokens,
  type LegalOwnerFacts,
} from "@/lib/legal-content";
import CmsBlockRenderer from "./CmsBlockRenderer";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface CmsPageEditorModalProps {
  open: boolean;
  overview: CmsPageAdminOverview | null;
  user: User | null;
  supportEmail?: string;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}

type EditorSubTab = "content" | "seo" | "preview" | "history";

const BLOCK_TYPE_LABELS: Record<AuthorableCmsBlockType, string> = {
  heading: "Section Heading",
  paragraph: "Paragraph Section",
  bullet_list: "Bulleted List",
  numbered_list: "Numbered List",
  link: "Action Link",
  notice: "Important Notice",
  steps: "Step-by-Step Guide",
  contact_info: "Contact Info",
};

function createEmptyBlock(type: AuthorableCmsBlockType): CmsSectionBlock {
  const id = generateBlockId();
  switch (type) {
    case "heading":
      return { id, type, level: 2, text: "New Section Heading" };
    case "paragraph":
      return { id, type, heading: "Section Title", text: "Write clear, verified details here." };
    case "bullet_list":
      return { id, type, heading: "Key Points", items: ["First point", "Second point"] };
    case "numbered_list":
      return { id, type, heading: "Ordered List", items: ["Step one", "Step two"] };
    case "link":
      return {
        id,
        type,
        heading: "Related Resource",
        text: "Navigate to the linked portal below.",
        label: "Open Page",
        url: "/contact",
      };
    case "notice":
      return {
        id,
        type,
        heading: "Important Notice",
        tone: "info",
        text: "Provide clear guidance or notice text here.",
      };
    case "steps":
      return {
        id,
        type,
        heading: "Step-by-Step Guide",
        steps: [{ title: "Step 1", description: "Describe what the visitor should do." }],
      };
    case "contact_info":
      return {
        id,
        type,
        heading: "Verified Contact",
        contactEmail: "",
        contactNote: "Use this contact for official directory inquiries.",
      };
  }
}

export default function CmsPageEditorModal({
  open,
  overview,
  user,
  supportEmail = "",
  onClose,
  onChanged,
}: CmsPageEditorModalProps) {
  const [subTab, setSubTab] = useState<EditorSubTab>("content");
  useScrollLock(Boolean(open && overview));
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [previewLang, setPreviewLang] = useState<"en" | "hi">("en");
  const [form, setForm] = useState<CmsPageDocument | null>(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [versions, setVersions] = useState<CmsVersionRecord[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [ownerFacts, setOwnerFacts] = useState<LegalOwnerFacts | null>(null);
  const [compareVersion, setCompareVersion] = useState<CmsVersionRecord | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { type: "publish" }
    | { type: "unpublish" }
    | { type: "delete"; isPublished: boolean }
    | { type: "restore"; version: CmsVersionRecord }
    | { type: "load_clean_template" }
    | null
  >(null);

  useEffect(() => {
    if (!open || !overview) return;
    setSubTab("content");
    setCompareVersion(null);
    const initial =
      overview.draft ||
      overview.published ||
      buildDefaultCmsSeedTemplate(overview.slug, supportEmail);
    const cloned = JSON.parse(JSON.stringify(initial)) as CmsPageDocument;
    setForm({
      ...cloned,
      enabled: cloned.enabled !== false,
      publicVisible: cloned.publicVisible !== false,
      footerVisible: cloned.footerVisible !== false,
      navVisible:
        cloned.navVisible !== undefined
          ? Boolean(cloned.navVisible)
          : CMS_PAGE_DEFAULT_NAV_VISIBLE[overview.slug],
      displayOrder: Number.isFinite(Number(cloned.displayOrder))
        ? Number(cloned.displayOrder)
        : CMS_PAGE_DEFAULT_ORDER[overview.slug],
    });

    setLoadingVersions(true);
    adminFetchCmsVersions(user, overview.slug)
      .then(setVersions)
      .catch(() => setVersions([]))
      .finally(() => setLoadingVersions(false));

    if (overview.isLegalPage && user) {
      adminFetchLegalOwnerFacts(user)
        .then(setOwnerFacts)
        .catch(() => setOwnerFacts(null));
    } else {
      setOwnerFacts(null);
    }
  }, [open, overview, supportEmail, user]);

  if (!open || !overview || !form) return null;

  const liveValidation = validateAndNormalizeCmsPageInput(form, {
    requireSubstantiveBlocks: false,
  });
  const claimWarnings = detectUnverifiedClaims(form);
  const publishedWarnings = Array.isArray(overview.publishedWarnings)
    ? overview.publishedWarnings
    : [];
  const hasHindiPreview = Boolean(Array.isArray(form.blocksHi) && form.blocksHi.length > 0);
  const missingOwnerFacts = form.isLegalPage
    ? listMissingOwnerFactTokens(form, ownerFacts)
    : [];

  const handleLoadCleanTemplate = () => {
    const cleanEmail =
      supportEmail.trim() && !/linkcloud\.in|@example\.(com|org|net)/i.test(supportEmail)
        ? supportEmail.trim()
        : "";
    const tpl = buildDefaultCmsSeedTemplate(overview.slug, cleanEmail);
    setForm((prev) => {
      if (!prev) return tpl;
      return {
        ...tpl,
        version: prev.version,
        createdAt: prev.createdAt,
        lastPublishedAt: prev.lastPublishedAt,
        lastPublishedByUid: prev.lastPublishedByUid,
        lastPublishedByEmail: prev.lastPublishedByEmail,
        enabled: prev.enabled !== false,
        publicVisible: prev.publicVisible !== false,
        footerVisible: prev.footerVisible !== false,
        navVisible: Boolean(prev.navVisible),
        displayOrder: Number.isFinite(Number(prev.displayOrder))
          ? Number(prev.displayOrder)
          : CMS_PAGE_DEFAULT_ORDER[overview.slug],
        seo: {
          ...tpl.seo,
          canonicalUrl: prev.seo?.canonicalUrl || tpl.seo.canonicalUrl,
          ogImage: prev.seo?.ogImage,
        },
        // Safety: always require explicit owner review & never set fake effective date
        reviewStatus: "owner_review_required",
        effectiveDate: null,
      };
    });
    setConfirmAction(null);
    setSubTab("content");
    toast.info(
      "Clean EN/HI starter template loaded into the editor draft. Review carefully, verify contact details, then Save Draft. Live page is unchanged until you explicitly publish."
    );
  };

  const reloadVersions = async () => {
    setLoadingVersions(true);
    try {
      const v = await adminFetchCmsVersions(user, overview.slug);
      setVersions(v);
    } catch {
      // ignore non-fatal list error
    } finally {
      setLoadingVersions(false);
    }
  };

  const handleSaveDraft = async () => {
    const check = validateAndNormalizeCmsPageInput(form, { requireSubstantiveBlocks: false });
    if (!check.valid) {
      toast.error(check.error || "Please fix validation errors before saving draft.");
      return;
    }
    setSaving(true);
    try {
      const res = await adminSaveCmsDraft(user, form);
      if (res?.draft) {
        setForm(res.draft);
      }
      toast.success(res?.message || "Draft saved");
      await reloadVersions();
      await onChanged();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save CMS draft");
    } finally {
      setSaving(false);
    }
  };

  const executePublish = async () => {
    const check = validateAndNormalizeCmsPageInput(form, { requireSubstantiveBlocks: true });
    if (!check.valid) {
      toast.error(check.error || "Content incomplete: add substantive sections before publishing.");
      return;
    }
    setPublishing(true);
    try {
      const res = await adminPublishCmsPage(user, form);
      if (res?.page) {
        setForm(res.page);
      }
      toast.success(res?.message || "Published live");
      await reloadVersions();
      await onChanged();
    } catch (err: any) {
      toast.error(err?.message || "Failed to publish CMS page");
    } finally {
      setPublishing(false);
      setConfirmAction(null);
    }
  };

  const executeUnpublish = async () => {
    setPublishing(true);
    try {
      const res = await adminUnpublishCmsPage(user, overview.slug);
      if (res?.draft) {
        setForm(res.draft);
      }
      toast.success(res?.message || "Page unpublished (moved to draft)");
      await reloadVersions();
      await onChanged();
    } catch (err: any) {
      toast.error(err?.message || "Failed to unpublish page");
    } finally {
      setPublishing(false);
      setConfirmAction(null);
    }
  };

  const executeDelete = async (isPublished: boolean) => {
    setPublishing(true);
    try {
      const res = await adminDeleteCmsPage(user, overview.slug, isPublished);
      toast.success(res?.message || "CMS page deleted");
      setConfirmAction(null);
      await onChanged();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete CMS page");
    } finally {
      setPublishing(false);
    }
  };

  const executeRestore = async (ver: CmsVersionRecord) => {
    setSaving(true);
    try {
      const res = await adminRestoreCmsVersion(user, overview.slug, ver.versionId);
      if (res?.draft) {
        setForm(res.draft);
      }
      toast.success(res?.message || `Restored v${ver.version} into draft`);
      setSubTab("content");
      await reloadVersions();
      await onChanged();
    } catch (err: any) {
      toast.error(err?.message || "Failed to restore revision");
    } finally {
      setSaving(false);
      setConfirmAction(null);
    }
  };

  const updateBlock = (index: number, patch: Partial<CmsSectionBlock>) => {
    setForm((prev) => {
      if (!prev) return prev;
      const next = [...prev.blocks];
      next[index] = { ...next[index], ...patch };
      return { ...prev, blocks: next };
    });
  };

  const moveBlock = (index: number, dir: -1 | 1) => {
    setForm((prev) => {
      if (!prev) return prev;
      const target = index + dir;
      if (target < 0 || target >= prev.blocks.length) return prev;
      const next = [...prev.blocks];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return { ...prev, blocks: next };
    });
  };

  const removeBlock = (index: number) => {
    setForm((prev) => {
      if (!prev) return prev;
      return { ...prev, blocks: prev.blocks.filter((_, idx) => idx !== index) };
    });
  };

  const addBlock = (type: AuthorableCmsBlockType) => {
    setForm((prev) => {
      if (!prev) return prev;
      return { ...prev, blocks: [...prev.blocks, createEmptyBlock(type)] };
    });
  };

  const inputClass =
    "w-full p-2.5 bg-muted/30 border border-border rounded-xl text-xs outline-none focus:ring-2 focus:ring-primary font-mono";

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-hidden overscroll-contain">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`CMS Editor: ${CMS_PAGE_LABELS[overview.slug]}`}
        className="bg-card border border-border rounded-3xl max-w-5xl w-full shadow-2xl flex flex-col lc-modal-panel-h overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-border bg-muted/20">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-extrabold text-base sm:text-lg">
                CMS Editor: {CMS_PAGE_LABELS[overview.slug]}
              </h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-muted border border-border">
                {overview.route}
              </span>
              <span
                className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-md border ${
                  overview.hasPublished
                    ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/30"
                    : "bg-amber-500/10 text-amber-500 border-amber-500/30"
                }`}
              >
                {overview.hasPublished ? "Published Live" : "Draft Only"}
              </span>
              {overview.isLegalPage && (
                <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-md bg-rose-500/10 text-rose-500 border border-rose-500/30">
                  Legal Page — Owner Approval Required
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Revision v{form.version || 1} • Edits save to private draft first; public visitors only see published projections.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground"
            aria-label="Close CMS Editor"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-Tabs */}
        <div className="shrink-0 flex items-center gap-2 px-6 py-2.5 border-b border-border bg-card overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab("content")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subTab === "content"
                ? "bg-primary text-primary-foreground"
                : "bg-muted/60 text-muted-foreground hover:text-foreground"
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> Content & Blocks ({form.blocks.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("seo")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subTab === "seo"
                ? "bg-primary text-primary-foreground"
                : "bg-muted/60 text-muted-foreground hover:text-foreground"
            }`}
          >
            <Globe className="w-3.5 h-3.5" /> SEO & Indexing
          </button>
          <button
            type="button"
            onClick={() => setSubTab("preview")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subTab === "preview"
                ? "bg-primary text-primary-foreground"
                : "bg-muted/60 text-muted-foreground hover:text-foreground"
            }`}
          >
            <Eye className="w-3.5 h-3.5" /> Live Preview
          </button>
          <button
            type="button"
            onClick={() => setSubTab("history")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              subTab === "history"
                ? "bg-primary text-primary-foreground"
                : "bg-muted/60 text-muted-foreground hover:text-foreground"
            }`}
          >
            <History className="w-3.5 h-3.5" /> Version History ({versions.length})
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
          {!liveValidation.valid && (
            <div className="p-3 rounded-2xl bg-destructive/10 border border-destructive/30 text-xs text-destructive flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{liveValidation.error}</span>
            </div>
          )}
          {form.isLegalPage && publishedWarnings.length > 0 && (
            <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Currently Live Published Copy (v{overview.published?.version}) Warnings
              </p>
              {publishedWarnings.map((w, idx) => (
                <p key={idx}>• {w}</p>
              ))}
              <p className="text-[11px] opacity-90 pt-0.5">
                These warnings reflect the currently published Firestore document. Saving a draft will NOT change the live page until you explicitly review and publish.
              </p>
            </div>
          )}
          {claimWarnings.length > 0 && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-600 dark:text-amber-400 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 shrink-0" /> Current Editor Draft Accuracy Warnings
              </p>
              {claimWarnings.map((w, idx) => (
                <p key={idx}>• {w}</p>
              ))}
            </div>
          )}
          {form.isLegalPage &&
            (!supportEmail.trim() ||
              /linkcloud\.in|@example\.(com|org|net)/i.test(supportEmail)) && (
              <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {!supportEmail.trim()
                    ? "No active monitored contact email is configured in Contact Settings. Please confirm and enter a real monitored email before approving or publishing legal pages."
                    : `Configured contact email (${supportEmail}) uses an unverified placeholder or inactive legacy domain (linkcloud.in). Please confirm a real monitored contact email in Contact Settings before publishing.`}
                </span>
              </div>
            )}

          {form.isLegalPage && (
            <div className="p-4 rounded-2xl bg-muted/25 border border-border space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                    Internal Owner Review (Private — Never Shown Publicly)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Review status, draft notes, and verification reminders stay strictly inside the Webmaster Dashboard and are stripped from public API responses.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmAction({ type: "load_clean_template" })}
                    className="px-2.5 py-1 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 border border-primary/25 text-[11px] font-semibold transition"
                  >
                    Load Clean Template into Draft
                  </button>
                  <span
                    className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-md border ${
                      form.reviewStatus === "approved"
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                        : form.reviewStatus === "reviewed"
                        ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30"
                        : "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30"
                    }`}
                  >
                    {form.reviewStatus === "approved"
                      ? "Owner Approved"
                      : form.reviewStatus === "reviewed"
                      ? "Reviewed"
                      : "Owner Review Required"}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold text-muted-foreground block mb-1">
                    Internal Review Status
                  </label>
                  <select
                    value={form.reviewStatus || "owner_review_required"}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        reviewStatus: e.target.value as
                          | "owner_review_required"
                          | "reviewed"
                          | "approved",
                      })
                    }
                    className={inputClass}
                  >
                    <option value="owner_review_required">Owner Review Required</option>
                    <option value="reviewed">Reviewed (Pending Final Sign-Off)</option>
                    <option value="approved">Approved by Website Owner</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-muted-foreground block mb-1">
                    Effective Date (Optional — Set Only On Approval)
                  </label>
                  <input
                    type="date"
                    value={form.effectiveDate || ""}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        effectiveDate: e.target.value ? e.target.value : null,
                      })
                    }
                    className={inputClass}
                  />
                </div>
              </div>
              {Array.isArray(form.internalReviewNotes) && form.internalReviewNotes.length > 0 && (
                <ul className="list-disc pl-5 space-y-1 text-[11px] text-muted-foreground">
                  {form.internalReviewNotes.map((note, nIdx) => (
                    <li key={nIdx}>{note}</li>
                  ))}
                </ul>
              )}
              {missingOwnerFacts.length > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-700 dark:text-amber-300 space-y-1">
                  <p className="font-semibold">
                    Missing Owner Facts ({missingOwnerFacts.length}) — sentences using these tokens are safely omitted on public pages:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {missingOwnerFacts.map((k) => (
                      <span
                        key={k}
                        className="px-2 py-0.5 rounded bg-background/80 border border-amber-500/30 font-mono text-[10px]"
                      >
                        {`{{${k}}}`} ({LEGAL_TOKEN_LABELS[k]})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {subTab === "content" && (
            <div className="space-y-5">
              {/* Page Header Metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-muted/20 border border-border rounded-2xl p-4">
                <div>
                  <div className="flex justify-between mb-1">
                    <label className="text-xs font-bold text-muted-foreground">Page Title *</label>
                    <span className="text-[10px] font-mono text-muted-foreground">
                      {form.title.length}/140
                    </span>
                  </div>
                  <input
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    maxLength={140}
                    className={inputClass}
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <label className="text-xs font-bold text-muted-foreground">Subtitle / Eyebrow</label>
                    <span className="text-[10px] font-mono text-muted-foreground">
                      {(form.subtitle || "").length}/200
                    </span>
                  </div>
                  <input
                    value={form.subtitle || ""}
                    onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                    maxLength={200}
                    className={inputClass}
                  />
                </div>
                <div className="sm:col-span-2">
                  <div className="flex justify-between mb-1">
                    <label className="text-xs font-bold text-muted-foreground">Page Summary Description *</label>
                    <span className="text-[10px] font-mono text-muted-foreground">
                      {form.description.length}/400
                    </span>
                  </div>
                  <textarea
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    maxLength={400}
                    rows={2}
                    className={inputClass}
                  />
                </div>
              </div>

              {/* Unified Explore Visibility & Ordering */}
              <div className="bg-muted/20 border border-border rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                      Explore Visibility & Navigation Controls
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      Control whether this page is active publicly, shown in the Footer Explore/Legal columns, shown in Navbar, and its display order.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-bold text-muted-foreground">Display Order</label>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={form.displayOrder ?? CMS_PAGE_DEFAULT_ORDER[overview.slug]}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          displayOrder: Math.max(0, Math.min(999, Number(e.target.value) || 0)),
                        })
                      }
                      className="w-20 p-1.5 bg-background border border-border rounded-xl text-xs font-mono text-center"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-background/60 border border-border cursor-pointer">
                    <span className="text-xs font-semibold">Page Enabled</span>
                    <input
                      type="checkbox"
                      checked={form.enabled !== false}
                      onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                      className="w-4 h-4 accent-primary"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-background/60 border border-border cursor-pointer">
                    <span className="text-xs font-semibold">Public Route Active</span>
                    <input
                      type="checkbox"
                      checked={form.publicVisible !== false}
                      onChange={(e) => setForm({ ...form, publicVisible: e.target.checked })}
                      className="w-4 h-4 accent-primary"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-background/60 border border-border cursor-pointer">
                    <span className="text-xs font-semibold">Show in Footer</span>
                    <input
                      type="checkbox"
                      checked={form.footerVisible !== false}
                      onChange={(e) => setForm({ ...form, footerVisible: e.target.checked })}
                      className="w-4 h-4 accent-primary"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-background/60 border border-border cursor-pointer">
                    <span className="text-xs font-semibold">Show in Navbar</span>
                    <input
                      type="checkbox"
                      checked={Boolean(form.navVisible)}
                      onChange={(e) => setForm({ ...form, navVisible: e.target.checked })}
                      className="w-4 h-4 accent-primary"
                    />
                  </label>
                </div>
              </div>

              {/* Structured Content Blocks */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                    Structured Content Sections
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLOWED_BLOCK_TYPES.map((bType) => (
                      <button
                        key={bType}
                        type="button"
                        onClick={() => addBlock(bType)}
                        className="px-2.5 py-1 rounded-lg bg-muted hover:bg-primary/15 hover:text-primary text-[11px] font-semibold border border-border flex items-center gap-1 transition"
                      >
                        <Plus className="w-3 h-3" /> {BLOCK_TYPE_LABELS[bType]}
                      </button>
                    ))}
                  </div>
                </div>

                {form.blocks.map((block, idx) => (
                  <div
                    key={block.id}
                    className="p-4 rounded-2xl bg-muted/15 border border-border space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                      <span className="text-[11px] font-extrabold uppercase text-primary">
                        #{idx + 1} •{" "}
                        {block.type === "faq_item"
                          ? "Retired Legacy FAQ Block (Read-Only)"
                          : BLOCK_TYPE_LABELS[block.type]}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveBlock(idx, -1)}
                          disabled={idx === 0}
                          className="p-1.5 rounded-lg hover:bg-muted disabled:opacity-30"
                          title="Move Up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveBlock(idx, 1)}
                          disabled={idx === form.blocks.length - 1}
                          className="p-1.5 rounded-lg hover:bg-muted disabled:opacity-30"
                          title="Move Down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeBlock(idx)}
                          className="p-1.5 rounded-lg text-destructive hover:bg-destructive/15"
                          title="Delete Section"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {block.type === "heading" && (
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="text-[11px] font-bold text-muted-foreground block mb-1">
                            Level
                          </label>
                          <select
                            value={block.level === 3 ? 3 : 2}
                            onChange={(e) =>
                              updateBlock(idx, { level: Number(e.target.value) === 3 ? 3 : 2 })
                            }
                            className={inputClass}
                          >
                            <option value={2}>H2 Section Heading</option>
                            <option value={3}>H3 Subheading</option>
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <label className="text-[11px] font-bold text-muted-foreground block mb-1">
                            Heading Text
                          </label>
                          <input
                            value={block.text || ""}
                            onChange={(e) => updateBlock(idx, { text: e.target.value })}
                            className={inputClass}
                          />
                        </div>
                      </div>
                    )}

                    {block.type === "paragraph" && (
                      <div className="space-y-2">
                        <input
                          value={block.heading || ""}
                          onChange={(e) => updateBlock(idx, { heading: e.target.value })}
                          placeholder="Optional section heading"
                          className={inputClass}
                        />
                        <textarea
                          value={block.text || ""}
                          onChange={(e) => updateBlock(idx, { text: e.target.value })}
                          rows={3}
                          placeholder="Paragraph text..."
                          className={inputClass}
                        />
                      </div>
                    )}

                    {(block.type === "bullet_list" || block.type === "numbered_list") && (
                      <div className="space-y-2">
                        <input
                          value={block.heading || ""}
                          onChange={(e) => updateBlock(idx, { heading: e.target.value })}
                          placeholder="List heading (optional)"
                          className={inputClass}
                        />
                        <textarea
                          value={(block.items || []).join("\n")}
                          onChange={(e) =>
                            updateBlock(idx, {
                              items: e.target.value.split("\n"),
                            })
                          }
                          rows={4}
                          placeholder="One list item per line"
                          className={inputClass}
                        />
                        <span className="text-[10px] text-muted-foreground block">
                          Enter one list item per line.
                        </span>
                      </div>
                    )}

                    {block.type === "link" && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          value={block.heading || ""}
                          onChange={(e) => updateBlock(idx, { heading: e.target.value })}
                          placeholder="Card heading (optional)"
                          className={inputClass}
                        />
                        <input
                          value={block.label || ""}
                          onChange={(e) => updateBlock(idx, { label: e.target.value })}
                          placeholder="Button / link label *"
                          className={inputClass}
                        />
                        <input
                          value={block.url || ""}
                          onChange={(e) => updateBlock(idx, { url: e.target.value })}
                          placeholder="/contact or https://..."
                          className={inputClass}
                        />
                        <input
                          value={block.text || ""}
                          onChange={(e) => updateBlock(idx, { text: e.target.value })}
                          placeholder="Supporting text (optional)"
                          className={inputClass}
                        />
                      </div>
                    )}

                    {block.type === "notice" && (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <select
                            value={block.tone || "info"}
                            onChange={(e) => updateBlock(idx, { tone: e.target.value as any })}
                            className={inputClass}
                          >
                            <option value="info">Info Notice</option>
                            <option value="important">Important Callout</option>
                            <option value="warning">Warning Notice</option>
                            <option value="legal">Legal / Compliance Notice</option>
                          </select>
                          <div className="sm:col-span-2">
                            <input
                              value={block.heading || ""}
                              onChange={(e) => updateBlock(idx, { heading: e.target.value })}
                              placeholder="Notice heading"
                              className={inputClass}
                            />
                          </div>
                        </div>
                        <textarea
                          value={block.text || ""}
                          onChange={(e) => updateBlock(idx, { text: e.target.value })}
                          rows={2}
                          placeholder="Notice content..."
                          className={inputClass}
                        />
                      </div>
                    )}

                    {block.type === "faq_item" && (
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-1">
                        <p className="font-bold text-amber-600 dark:text-amber-400">
                          Retired FAQ Q&amp;A Block (Preserved Read-Only)
                        </p>
                        <p className="text-muted-foreground">
                          Actual FAQ questions and answers are managed exclusively in{" "}
                          <strong className="text-foreground">Webmaster → FAQ Management</strong>.
                          Move this Q&amp;A there and remove this legacy block before saving.
                        </p>
                        <p className="font-semibold text-foreground pt-1">Q: {block.question || "—"}</p>
                        <p className="text-muted-foreground whitespace-pre-line">A: {block.answer || "—"}</p>
                      </div>
                    )}

                    {block.type === "steps" && (
                      <div className="space-y-2">
                        <input
                          value={block.heading || ""}
                          onChange={(e) => updateBlock(idx, { heading: e.target.value })}
                          placeholder="Steps section heading"
                          className={inputClass}
                        />
                        {(block.steps || []).map((st, sIdx) => (
                          <div
                            key={sIdx}
                            className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-start bg-background/60 p-2.5 rounded-xl border border-border/60"
                          >
                            <input
                              value={st.title}
                              onChange={(e) => {
                                const steps = [...(block.steps || [])];
                                steps[sIdx] = { ...st, title: e.target.value };
                                updateBlock(idx, { steps });
                              }}
                              placeholder={`Step ${sIdx + 1} title`}
                              className={`${inputClass} sm:col-span-2`}
                            />
                            <input
                              value={st.description}
                              onChange={(e) => {
                                const steps = [...(block.steps || [])];
                                steps[sIdx] = { ...st, description: e.target.value };
                                updateBlock(idx, { steps });
                              }}
                              placeholder="Step instructions..."
                              className={`${inputClass} sm:col-span-2`}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const steps = (block.steps || []).filter((_, i) => i !== sIdx);
                                updateBlock(idx, { steps });
                              }}
                              className="px-2 py-2 rounded-xl bg-destructive/10 text-destructive text-[11px] font-bold"
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            updateBlock(idx, {
                              steps: [
                                ...(block.steps || []),
                                {
                                  title: `Step ${(block.steps || []).length + 1}`,
                                  description: "Enter instructions",
                                },
                              ],
                            })
                          }
                          className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" /> Add Step
                        </button>
                      </div>
                    )}

                    {block.type === "contact_info" && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          value={block.heading || ""}
                          onChange={(e) => updateBlock(idx, { heading: e.target.value })}
                          placeholder="Contact block heading"
                          className={inputClass}
                        />
                        <input
                          type="email"
                          value={block.contactEmail || ""}
                          onChange={(e) => updateBlock(idx, { contactEmail: e.target.value })}
                          placeholder="Verified contact email"
                          className={inputClass}
                        />
                        <input
                          value={block.contactNote || ""}
                          onChange={(e) => updateBlock(idx, { contactNote: e.target.value })}
                          placeholder="Contact note (only verified info)"
                          className={`${inputClass} sm:col-span-2`}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {subTab === "seo" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-muted/20 border border-border rounded-2xl p-5">
              <div className="md:col-span-2 p-3 rounded-xl bg-background/70 border border-border text-[11px] text-muted-foreground">
                <strong className="text-foreground">Per-Page SEO Override ({overview.route}):</strong> Values saved here apply specifically to this page and override Global Website SEO defaults. Leave Open Graph overrides blank to inherit from this page&apos;s title and description.
              </div>
              <div>
                <div className="flex justify-between mb-1">
                  <label className="text-xs font-bold text-muted-foreground">SEO Title</label>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {(form.seo.seoTitle || "").length}/160
                  </span>
                </div>
                <input
                  value={form.seo.seoTitle}
                  onChange={(e) =>
                    setForm({ ...form, seo: { ...form.seo, seoTitle: e.target.value } })
                  }
                  maxLength={160}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-muted-foreground block mb-1">
                  Canonical URL or Path
                </label>
                <input
                  value={form.seo.canonicalUrl ?? ""}
                  onChange={(e) =>
                    setForm({ ...form, seo: { ...form.seo, canonicalUrl: e.target.value } })
                  }
                  placeholder={`${overview.route} or https://yourdomain.com${overview.route}`}
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <div className="flex justify-between mb-1">
                  <label className="text-xs font-bold text-muted-foreground">SEO Description</label>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {(form.seo.seoDescription || "").length}/320
                  </span>
                </div>
                <textarea
                  value={form.seo.seoDescription}
                  onChange={(e) =>
                    setForm({ ...form, seo: { ...form.seo, seoDescription: e.target.value } })
                  }
                  maxLength={320}
                  rows={2}
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <label className="text-xs font-bold text-muted-foreground block mb-1">
                  SEO Keywords (comma separated)
                </label>
                <input
                  value={form.seo.seoKeywords || ""}
                  onChange={(e) =>
                    setForm({ ...form, seo: { ...form.seo, seoKeywords: e.target.value } })
                  }
                  maxLength={400}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-muted-foreground block mb-1">
                  Open Graph Title Override
                </label>
                <input
                  value={form.seo.ogTitle || ""}
                  onChange={(e) =>
                    setForm({ ...form, seo: { ...form.seo, ogTitle: e.target.value } })
                  }
                  placeholder="Optional social share title"
                  maxLength={160}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-muted-foreground block mb-1">
                  Open Graph Image URL
                </label>
                <input
                  value={form.seo.ogImage || ""}
                  onChange={(e) =>
                    setForm({ ...form, seo: { ...form.seo, ogImage: e.target.value } })
                  }
                  placeholder="https://... or /og-banner.png"
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2">
                <div className="flex justify-between mb-1">
                  <label className="text-xs font-bold text-muted-foreground">
                    Open Graph Description Override
                  </label>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {(form.seo.ogDescription || "").length}/320
                  </span>
                </div>
                <textarea
                  value={form.seo.ogDescription || ""}
                  onChange={(e) =>
                    setForm({ ...form, seo: { ...form.seo, ogDescription: e.target.value } })
                  }
                  placeholder="Optional social share description"
                  maxLength={320}
                  rows={2}
                  className={inputClass}
                />
              </div>
              <div className="md:col-span-2 flex items-center justify-between p-3 rounded-xl bg-background/60 border border-border">
                <div>
                  <p className="text-xs font-bold text-foreground">Exclude from Search Indexing (noindex)</p>
                  <p className="text-[11px] text-muted-foreground">
                    When enabled, sets meta robots to noindex, nofollow when this page is rendered.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.seo.noIndex)}
                  onChange={(e) =>
                    setForm({ ...form, seo: { ...form.seo, noIndex: e.target.checked } })
                  }
                  className="w-4 h-4 accent-primary"
                />
              </div>
            </div>
          )}

          {subTab === "preview" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                  Safe JSX Render Preview (Zero HTML Execution)
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 bg-muted p-1 rounded-xl border border-border text-xs">
                    <button
                      type="button"
                      onClick={() => setPreviewLang("en")}
                      className={`px-2.5 py-1 rounded-lg font-medium ${
                        previewLang === "en" ? "bg-card shadow-sm" : "text-muted-foreground"
                      }`}
                    >
                      English
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewLang("hi")}
                      className={`px-2.5 py-1 rounded-lg font-medium ${
                        previewLang === "hi" ? "bg-card shadow-sm" : "text-muted-foreground"
                      }`}
                    >
                      हिन्दी
                    </button>
                  </div>
                  <div className="flex items-center gap-1 bg-muted p-1 rounded-xl border border-border text-xs">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice("desktop")}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium ${
                        previewDevice === "desktop" ? "bg-card shadow-sm" : "text-muted-foreground"
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" /> Desktop
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice("mobile")}
                      className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium ${
                        previewDevice === "mobile" ? "bg-card shadow-sm" : "text-muted-foreground"
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" /> Mobile (375px)
                    </button>
                  </div>
                </div>
              </div>

              {previewLang === "hi" && !hasHindiPreview ? (
                <div className="p-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-700 dark:text-amber-300">
                  No Hindi (Devanagari) translation blocks exist on this draft yet. Load the clean starter template into draft (legal pages) to include bilingual EN + HI copy.
                </div>
              ) : (() => {
                const isHi = previewLang === "hi" && hasHindiPreview;
                const previewBlocks = isHi && form.blocksHi ? form.blocksHi : form.blocks;
                const previewToc = buildCmsTocItems(previewBlocks);
                return (
                  <div
                    lang={isHi ? "hi" : "en"}
                    className={`mx-auto rounded-3xl border border-border bg-background p-5 sm:p-8 space-y-6 transition-all ${
                      isHi ? "lc-devanagari" : ""
                    } ${previewDevice === "mobile" ? "max-w-[375px] shadow-xl" : "w-full"}`}
                  >
                    <div className="space-y-2 border-b border-border pb-4">
                      {(isHi ? form.subtitleHi : form.subtitle) && (
                        <span className="inline-block px-3 py-1 rounded-md bg-primary/10 text-primary text-[10px] font-bold uppercase tracking-wider">
                          {isHi ? form.subtitleHi : form.subtitle}
                        </span>
                      )}
                      <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                        {isHi && form.titleHi ? form.titleHi : form.title}
                      </h1>
                      <p className="text-xs sm:text-sm text-muted-foreground">
                        {isHi && form.descriptionHi ? form.descriptionHi : form.description}
                      </p>
                    </div>
                    {previewToc.length > 0 && (
                      <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          {isHi ? "इस पृष्ठ पर" : "On this page"} ({previewToc.length})
                        </p>
                        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs">
                          {previewToc.map((item) => (
                            <li key={item.id} className={item.level === 3 ? "pl-3 text-muted-foreground" : "text-foreground"}>
                              • {item.label}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <CmsBlockRenderer
                      blocks={previewBlocks}
                      sectionCards
                    />
                  </div>
                );
              })()}
            </div>
          )}

          {subTab === "history" && (
            <div className="space-y-4">
              {loadingVersions ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="w-6 h-6 animate-spin text-primary" />
                </div>
              ) : versions.length === 0 ? (
                <div className="p-8 text-center border border-dashed border-border rounded-2xl text-xs text-muted-foreground">
                  No saved revisions yet. Saving a draft or publishing creates immutable version snapshots.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                    {versions.map((ver) => (
                      <div
                        key={ver.versionId}
                        className={`p-3.5 rounded-2xl border space-y-2 ${
                          compareVersion?.versionId === ver.versionId
                            ? "border-primary bg-primary/5"
                            : "border-border bg-muted/15"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-primary/15 text-primary text-[10px] font-extrabold">
                              v{ver.version}
                            </span>
                            <span className="text-xs font-bold uppercase text-foreground">
                              {ver.action.replace("_", " ")}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-muted-foreground">
                            {new Date(ver.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Actor: {ver.actorEmail} {ver.note ? `• ${ver.note}` : ""}
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setCompareVersion(ver)}
                            className="px-2.5 py-1 rounded-lg bg-muted hover:bg-muted/80 text-[11px] font-semibold"
                          >
                            Compare with Draft
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmAction({ type: "restore", version: ver })}
                            className="px-2.5 py-1 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 text-[11px] font-semibold flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" /> Restore to Draft
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Version Comparison Panel */}
                  <div className="border border-border rounded-2xl p-4 bg-muted/10 space-y-3">
                    {compareVersion ? (
                      <>
                        <div className="flex items-center justify-between border-b border-border pb-2">
                          <h4 className="text-xs font-bold">
                            Comparing v{compareVersion.version} vs Current Editor Draft
                          </h4>
                          <span className="text-[10px] font-mono text-muted-foreground">
                            {compareVersion.snapshot.blocks?.length || 0} vs {form.blocks.length} blocks
                          </span>
                        </div>
                        <div className="space-y-2 text-xs">
                          <div>
                            <span className="text-[10px] font-bold text-muted-foreground uppercase">
                              Snapshot Title (v{compareVersion.version})
                            </span>
                            <p className="font-semibold">{compareVersion.snapshot.title}</p>
                          </div>
                          <div>
                            <span className="text-[10px] font-bold text-muted-foreground uppercase">
                              Snapshot Summary
                            </span>
                            <p className="text-muted-foreground">{compareVersion.snapshot.description}</p>
                          </div>
                          <div className="border-t border-border pt-2 max-h-52 overflow-y-auto">
                            <CmsBlockRenderer blocks={compareVersion.snapshot.blocks || []} compact />
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="text-center py-12 text-xs text-muted-foreground">
                        Select any revision on the left to inspect and compare its snapshot before restoring.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Action Bar */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-t border-border bg-muted/20">
          <div className="flex items-center gap-2 flex-wrap">
            {isProtectedCoreCmsSlug(overview.slug) ? (
              <span
                className="px-3 py-1.5 rounded-xl bg-muted border border-border text-muted-foreground text-[11px] font-semibold flex items-center gap-1.5"
                title="Core Explore and Legal pages cannot be permanently deleted. Use Unpublish or disable visibility switches instead."
              >
                <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                Protected Core Page (Cannot Delete)
              </span>
            ) : (
              (overview.hasDraft || overview.hasPublished) && (
                <button
                  type="button"
                  disabled={publishing || saving}
                  onClick={() =>
                    setConfirmAction({ type: "delete", isPublished: overview.hasPublished })
                  }
                  className="px-3.5 py-2 rounded-xl bg-destructive/10 text-destructive hover:bg-destructive/20 text-xs font-bold flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete CMS Page
                </button>
              )
            )}
            {overview.hasPublished && (
              <button
                type="button"
                disabled={publishing || saving}
                onClick={() => setConfirmAction({ type: "unpublish" })}
                className="px-3.5 py-2 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 text-xs font-bold"
              >
                Unpublish (Move to Draft)
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving || publishing}
              onClick={handleSaveDraft}
              className="px-4 py-2 rounded-xl bg-muted hover:bg-muted/80 text-foreground text-xs font-bold flex items-center gap-1.5 border border-border"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save Draft
            </button>
            <button
              type="button"
              disabled={publishing || saving}
              onClick={() => setConfirmAction({ type: "publish" })}
              className="px-5 py-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-bold flex items-center gap-1.5 shadow-sm"
            >
              {publishing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              {overview.isLegalPage ? "Review & Publish Legal Page" : "Publish Live"}
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={confirmAction?.type === "publish"}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title={
          overview.isLegalPage
            ? `Publish Legal Page (${overview.route})?`
            : `Publish CMS Page (${overview.route})?`
        }
        description={
          overview.isLegalPage
            ? "Legal pages must only be published after explicit Website Owner review and verification that all claims, contacts, and terms are accurate. Confirm publishing live?"
            : `This will publish your current sections and SEO settings live to public visitors at ${overview.route}.`
        }
        confirmText="Publish Live"
        onConfirm={executePublish}
      />

      <ConfirmDialog
        open={confirmAction?.type === "unpublish"}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title={`Unpublish ${overview.route}?`}
        description="This removes the public projection immediately so public visitors no longer see it, while keeping your draft and version history intact."
        confirmText="Unpublish"
        variant="destructive"
        onConfirm={executeUnpublish}
      />

      <ConfirmDialog
        open={confirmAction?.type === "delete"}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title={
          confirmAction?.type === "delete" && confirmAction.isPublished
            ? `Confirm Deletion of LIVE Page (${overview.route})`
            : `Delete Draft for ${overview.route}?`
        }
        description={
          confirmAction?.type === "delete" && confirmAction.isPublished
            ? "WARNING: This page is currently PUBLISHED live to public visitors! Deleting will archive a recoverable snapshot in version history and remove both draft and live projections."
            : "This deletes the current draft while preserving a recoverable archive snapshot in revision history."
        }
        confirmText="Confirm Delete"
        variant="destructive"
        onConfirm={() => {
          if (confirmAction?.type === "delete") {
            void executeDelete(confirmAction.isPublished);
          }
        }}
      />

      <ConfirmDialog
        open={confirmAction?.type === "restore"}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title={
          confirmAction?.type === "restore"
            ? `Restore Revision v${confirmAction.version.version} into Draft?`
            : "Restore Version"
        }
        description="Restoring loads this historical snapshot into your working draft and creates a new revision entry without erasing any previous history."
        confirmText="Restore to Draft"
        onConfirm={() => {
          if (confirmAction?.type === "restore") {
            void executeRestore(confirmAction.version);
          }
        }}
      />

      <ConfirmDialog
        open={confirmAction?.type === "load_clean_template"}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title={`Load Clean Starter Copy into Draft (${overview.route})?`}
        description="This replaces only the unsaved editor fields with the clean bilingual (English + Hindi) starter template and resets review status to 'Owner Review Required' with no effective date. Your live published page and revision history are NOT modified until you explicitly Save Draft and Publish."
        confirmText="Load into Draft"
        onConfirm={handleLoadCleanTemplate}
      />
    </div>
  );
}
