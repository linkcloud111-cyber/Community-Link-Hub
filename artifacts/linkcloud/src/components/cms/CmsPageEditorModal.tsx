import { useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Eye,
  FileText,
  History,
  Loader2,
  Monitor,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Send,
  Settings2,
  ShieldAlert,
  Smartphone,
  Trash2,
  Undo2,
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

export type CmsEditorSubTab = "content" | "preview" | "advanced" | "history";

interface CmsPageEditorModalProps {
  open: boolean;
  overview: CmsPageAdminOverview | null;
  user: User | null;
  supportEmail?: string;
  initialSubTab?: CmsEditorSubTab;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}

const BLOCK_TYPE_LABELS: Record<AuthorableCmsBlockType, string> = {
  heading: "Heading",
  paragraph: "Paragraph",
  bullet_list: "Bullet List",
  numbered_list: "Numbered List",
  link: "Link Card",
  notice: "Notice Callout",
  steps: "Step-by-Step",
  contact_info: "Contact Details",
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
  initialSubTab = "content",
  onClose,
  onChanged,
}: CmsPageEditorModalProps) {
  const [subTab, setSubTab] = useState<CmsEditorSubTab>(initialSubTab);
  const [editLang, setEditLang] = useState<"en" | "hi">("en");
  useScrollLock(Boolean(open && overview));
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [previewLang, setPreviewLang] = useState<"en" | "hi">("en");
  const [form, setForm] = useState<CmsPageDocument | null>(null);
  const [initialSnapshot, setInitialSnapshot] = useState<string>("");
  const [undoStack, setUndoStack] = useState<CmsPageDocument[]>([]);
  const [redoStack, setRedoStack] = useState<CmsPageDocument[]>([]);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [versions, setVersions] = useState<CmsVersionRecord[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [ownerFacts, setOwnerFacts] = useState<LegalOwnerFacts | null>(null);
  const [compareVersion, setCompareVersion] = useState<CmsVersionRecord | null>(null);
  const [showSeoDetails, setShowSeoDetails] = useState(true);
  const [confirmAction, setConfirmAction] = useState<
    | { type: "publish" }
    | { type: "unpublish" }
    | { type: "delete"; isPublished: boolean }
    | { type: "restore"; version: CmsVersionRecord }
    | { type: "load_clean_template" }
    | { type: "discard_close" }
    | null
  >(null);
  const lastUndoPushRef = useRef<number>(0);
  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !overview) {
      initializedKeyRef.current = null;
      return;
    }
    const initKey = `${overview.slug}:${initialSubTab}`;
    if (initializedKeyRef.current === initKey) {
      return;
    }
    initializedKeyRef.current = initKey;
    setSubTab(initialSubTab);
    setEditLang("en");
    setCompareVersion(null);
    setUndoStack([]);
    setRedoStack([]);
    const initial =
      overview.draft ||
      overview.published ||
      buildDefaultCmsSeedTemplate(overview.slug, supportEmail);
    const cloned = JSON.parse(JSON.stringify(initial)) as CmsPageDocument;
    const normalized: CmsPageDocument = {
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
    };
    setForm(normalized);
    setInitialSnapshot(JSON.stringify(normalized));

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
  }, [open, overview, supportEmail, user, initialSubTab]);

  const isDirty = Boolean(form && initialSnapshot && JSON.stringify(form) !== initialSnapshot);

  // Warn before accidentally refreshing/closing tab with unsaved CMS edits
  useEffect(() => {
    if (!open || !isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [open, isDirty]);

  if (!open || !overview || !form) return null;

  const commitForm = (
    updater: CmsPageDocument | ((prev: CmsPageDocument) => CmsPageDocument),
    recordUndo = true
  ) => {
    setForm((prev) => {
      if (!prev) return prev;
      const next = typeof updater === "function" ? updater(prev) : updater;
      if (recordUndo && next !== prev) {
        const now = Date.now();
        if (now - lastUndoPushRef.current > 450) {
          lastUndoPushRef.current = now;
          const snap = JSON.parse(JSON.stringify(prev)) as CmsPageDocument;
          setUndoStack((s) => [...s.slice(-24), snap]);
          setRedoStack([]);
        }
      }
      return next;
    });
  };

  const handleUndo = () => {
    if (undoStack.length === 0 || !form) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r.slice(-24), JSON.parse(JSON.stringify(form)) as CmsPageDocument]);
    setForm(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0 || !form) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s.slice(-24), JSON.parse(JSON.stringify(form)) as CmsPageDocument]);
    setForm(next);
  };

  const requestClose = () => {
    if (isDirty) {
      setConfirmAction({ type: "discard_close" });
    } else {
      onClose();
    }
  };

  const liveValidation = validateAndNormalizeCmsPageInput(form, {
    requireSubstantiveBlocks: false,
  });
  const claimWarnings = detectUnverifiedClaims(form);
  const publishedWarnings = Array.isArray(overview.publishedWarnings)
    ? overview.publishedWarnings
    : [];
  const hasHindiPreview = Boolean(
    Array.isArray(form.blocksHi) && form.blocksHi.length > 0
  );
  const missingOwnerFacts = form.isLegalPage
    ? listMissingOwnerFactTokens(form, ownerFacts)
    : [];
  const activeBlocks: CmsSectionBlock[] =
    editLang === "hi" ? form.blocksHi || [] : form.blocks;

  const setActiveBlocks = (nextBlocks: CmsSectionBlock[]) => {
    commitForm((prev) =>
      editLang === "hi"
        ? { ...prev, blocksHi: nextBlocks }
        : { ...prev, blocks: nextBlocks }
    );
  };

  const handleLoadCleanTemplate = () => {
    const cleanEmail =
      supportEmail.trim() && !/linkcloud\.in|@example\.(com|org|net)/i.test(supportEmail)
        ? supportEmail.trim()
        : "";
    const tpl = buildDefaultCmsSeedTemplate(overview.slug, cleanEmail);
    commitForm((prev) => ({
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
      // Safety: legal pages always require explicit owner review & never set fake effective date
      ...(prev.isLegalPage
        ? {
            reviewStatus: "owner_review_required" as const,
            effectiveDate: null,
          }
        : {}),
    }));
    setConfirmAction(null);
    setSubTab("content");
    toast.info(
      "Clean EN/HI template loaded into draft. Live page is unchanged — review and save the draft."
    );
  };

  const handleCopyEnglishStructureToHindi = () => {
    if (!Array.isArray(form.blocks) || form.blocks.length === 0) return;
    const copied = JSON.parse(JSON.stringify(form.blocks)) as CmsSectionBlock[];
    commitForm((prev) => ({
      ...prev,
      titleHi: prev.titleHi || prev.title,
      subtitleHi: prev.subtitleHi || prev.subtitle || "",
      descriptionHi: prev.descriptionHi || prev.description,
      blocksHi: copied,
    }));
    toast.info("English block structure copied — translate each section into Hindi.");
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
    if (saving || publishing) return;
    const check = validateAndNormalizeCmsPageInput(form, { requireSubstantiveBlocks: false });
    if (!check.valid) {
      toast.error(check.error || "Please fix the validation errors before saving the draft.");
      return;
    }
    setSaving(true);
    try {
      const res = await adminSaveCmsDraft(user, form);
      const savedDoc = res?.draft || form;
      setForm(savedDoc);
      setInitialSnapshot(JSON.stringify(savedDoc));
      toast.success(res?.message || "Draft saved");
      await reloadVersions();
      await onChanged();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save draft");
    } finally {
      setSaving(false);
    }
  };

  const executePublish = async () => {
    if (publishing || saving) return;
    const check = validateAndNormalizeCmsPageInput(form, { requireSubstantiveBlocks: true });
    if (!check.valid) {
      toast.error(check.error || "Add at least one substantive section before publishing.");
      return;
    }
    setPublishing(true);
    try {
      const res = await adminPublishCmsPage(user, form);
      const pubDoc = res?.page || form;
      setForm(pubDoc);
      setInitialSnapshot(JSON.stringify(pubDoc));
      toast.success(res?.message || "Changes published live");
      await reloadVersions();
      await onChanged();
    } catch (err: any) {
      toast.error(err?.message || "Failed to publish changes");
    } finally {
      setPublishing(false);
      setConfirmAction(null);
    }
  };

  const executeUnpublish = async () => {
    if (publishing || saving) return;
    setPublishing(true);
    try {
      const res = await adminUnpublishCmsPage(user, overview.slug);
      if (res?.draft) {
        setForm(res.draft);
        setInitialSnapshot(JSON.stringify(res.draft));
      }
      toast.success(res?.message || "Page unpublished and moved back to draft");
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
    if (publishing || saving) return;
    setPublishing(true);
    try {
      const res = await adminDeleteCmsPage(user, overview.slug, isPublished);
      toast.success(res?.message || "CMS page deleted");
      setConfirmAction(null);
      await onChanged();
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete page");
    } finally {
      setPublishing(false);
    }
  };

  const executeRestore = async (ver: CmsVersionRecord) => {
    if (publishing || saving) return;
    setSaving(true);
    try {
      const res = await adminRestoreCmsVersion(user, overview.slug, ver.versionId);
      if (res?.draft) {
        setForm(res.draft);
        setInitialSnapshot(JSON.stringify(res.draft));
      }
      toast.success(res?.message || `Version v${ver.version} restored to draft`);
      setSubTab("content");
      await reloadVersions();
      await onChanged();
    } catch (err: any) {
      toast.error(err?.message || "Failed to restore version");
    } finally {
      setSaving(false);
      setConfirmAction(null);
    }
  };

  const updateBlock = (index: number, patch: Partial<CmsSectionBlock>) => {
    const next = [...activeBlocks];
    next[index] = { ...next[index], ...patch };
    setActiveBlocks(next);
  };

  const moveBlock = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= activeBlocks.length) return;
    const next = [...activeBlocks];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    setActiveBlocks(next);
  };

  const removeBlock = (index: number) => {
    setActiveBlocks(activeBlocks.filter((_, idx) => idx !== index));
  };

  const addBlock = (type: AuthorableCmsBlockType) => {
    setActiveBlocks([...activeBlocks, createEmptyBlock(type)]);
  };

  const wrapSelectionFormat = (
    blockIndex: number,
    field: "text",
    token: "**" | "*"
  ) => {
    const current = activeBlocks[blockIndex]?.text || "";
    updateBlock(blockIndex, {
      [field]: current ? `${current} ${token}text${token}` : `${token}text${token}`,
    });
  };

  const proseInputClass = `w-full px-3 py-2.5 bg-background border border-border rounded-xl text-sm outline-none focus:ring-2 focus:ring-primary min-h-[44px] ${
    editLang === "hi" ? "lc-devanagari" : ""
  }`;
  const monoInputClass =
    "w-full px-3 py-2.5 bg-background border border-border rounded-xl text-xs font-mono outline-none focus:ring-2 focus:ring-primary min-h-[44px]";

  const tabClass = (active: boolean) =>
    `px-3.5 min-h-[40px] rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
      active
        ? "bg-primary text-primary-foreground shadow-sm"
        : "bg-muted/60 text-muted-foreground hover:text-foreground"
    }`;

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-hidden overscroll-contain"
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`CMS Editor: ${CMS_PAGE_LABELS[overview.slug]}`}
        className="bg-card border border-border rounded-2xl sm:rounded-3xl max-w-5xl w-full shadow-2xl flex flex-col lc-modal-panel-h overflow-hidden"
      >
        {/* Clean Single-Row Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-border bg-muted/20">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-bold text-base sm:text-lg text-foreground truncate">
                {CMS_PAGE_LABELS[overview.slug]}
              </h2>
              <span className="text-xs text-muted-foreground">
                · {overview.hasPublished ? "Published" : "Draft"}
                {overview.draft &&
                overview.published &&
                (overview.draft.version || 0) > (overview.published.version || 0)
                  ? " · Draft pending"
                  : ""}
                {isDirty ? " · Unsaved changes" : ""}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground tabular-nums truncate">
              {overview.route} · Version v{form.version || 1}
              {overview.isLegalPage ? " · Legal Page (Owner Review Required)" : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground shrink-0"
            aria-label="Close CMS Editor"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Clean 4-Tab Bar */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-6 py-2.5 border-b border-border bg-card overflow-x-auto">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSubTab("content")}
              className={tabClass(subTab === "content")}
            >
              <FileText className="w-3.5 h-3.5" /> Content
            </button>
            <button
              type="button"
              onClick={() => setSubTab("preview")}
              className={tabClass(subTab === "preview")}
            >
              <Eye className="w-3.5 h-3.5" /> Preview
            </button>
            <button
              type="button"
              onClick={() => setSubTab("advanced")}
              className={tabClass(subTab === "advanced")}
            >
              <Settings2 className="w-3.5 h-3.5" /> Advanced Settings
            </button>
            <button
              type="button"
              onClick={() => setSubTab("history")}
              className={tabClass(subTab === "history")}
            >
              <History className="w-3.5 h-3.5" /> History ({versions.length})
            </button>
          </div>

          {subTab === "content" && (
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Undo"
                aria-label="Undo"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-border bg-background hover:bg-muted disabled:opacity-35"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Redo"
                aria-label="Redo"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-border bg-background hover:bg-muted disabled:opacity-35"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
          {!liveValidation.valid && (
            <div className="p-3.5 rounded-2xl bg-destructive/10 border border-destructive/30 text-xs text-destructive flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{liveValidation.error}</span>
            </div>
          )}

          {/* Live published warning kept strictly private & clear */}
          {form.isLegalPage && publishedWarnings.length > 0 && subTab !== "preview" && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Currently Live Published Copy (v{overview.published?.version}) Warnings
              </p>
              {publishedWarnings.slice(0, 2).map((w, idx) => (
                <p key={idx}>· {w}</p>
              ))}
            </div>
          )}

          {claimWarnings.length > 0 && subTab === "content" && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4 shrink-0" /> Draft Review Warnings ({claimWarnings.length})
              </p>
              {claimWarnings.slice(0, 3).map((w, idx) => (
                <p key={idx}>· {w}</p>
              ))}
            </div>
          )}

          {form.isLegalPage &&
            subTab === "content" &&
            (!supportEmail.trim() ||
              /linkcloud\.in|@example\.(com|org|net)/i.test(supportEmail)) && (
              <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {!supportEmail.trim()
                    ? "No active contact email is configured in Contact & Social settings. Add a real monitored email before approving a legal page."
                    : `The configured email (${supportEmail}) appears to be a legacy or placeholder address (linkcloud.in / example). Verify a real monitored email before publishing.`}
                </span>
              </div>
            )}

          {/* CONTENT TAB */}
          {subTab === "content" && (
            <div className="space-y-5">
              {/* Language Switcher (English | Hindi) — preserves both languages independently */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-muted border border-border">
                  <button
                    type="button"
                    onClick={() => setEditLang("en")}
                    className={`px-4 min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                      editLang === "en"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    English
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditLang("hi")}
                    className={`px-4 min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                      editLang === "hi"
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Hindi {!hasHindiPreview && <span className="text-amber-600 dark:text-amber-400">· Pending</span>}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setConfirmAction({ type: "load_clean_template" })}
                  className="px-3 min-h-[40px] rounded-xl bg-primary/10 text-primary hover:bg-primary/20 border border-primary/25 text-xs font-semibold transition"
                >
                  Load Clean EN/HI Template
                </button>
              </div>

              {/* Basic Information: ONLY Page Title & Short Description */}
              <div className="grid grid-cols-1 gap-4 rounded-2xl border border-border bg-muted/15 p-4">
                <div>
                  <div className="flex justify-between mb-1">
                    <label className="text-xs font-semibold text-foreground">
                      {editLang === "hi" ? "Page Title (Hindi)" : "Page Title (English) *"}
                    </label>
                    <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                      {(editLang === "hi" ? form.titleHi || "" : form.title).length}/140
                    </span>
                  </div>
                  <input
                    value={editLang === "hi" ? form.titleHi || "" : form.title}
                    onChange={(e) =>
                      commitForm((prev) =>
                        editLang === "hi"
                          ? { ...prev, titleHi: e.target.value }
                          : { ...prev, title: e.target.value }
                      )
                    }
                    placeholder={
                      editLang === "hi" ? "Enter Hindi page title..." : "Enter page title..."
                    }
                    maxLength={140}
                    className={proseInputClass}
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <label className="text-xs font-semibold text-foreground">
                      {editLang === "hi" ? "Short Description (Hindi)" : "Short Description (English) *"}
                    </label>
                    <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                      {(editLang === "hi" ? form.descriptionHi || "" : form.description).length}/400
                    </span>
                  </div>
                  <textarea
                    value={editLang === "hi" ? form.descriptionHi || "" : form.description}
                    onChange={(e) =>
                      commitForm((prev) =>
                        editLang === "hi"
                          ? { ...prev, descriptionHi: e.target.value }
                          : { ...prev, description: e.target.value }
                      )
                    }
                    placeholder={
                      editLang === "hi"
                        ? "Enter short Hindi page summary..."
                        : "Enter short page summary..."
                    }
                    maxLength={400}
                    rows={2}
                    className={proseInputClass}
                  />
                </div>
              </div>

              {/* Empty Hindi helper */}
              {editLang === "hi" && activeBlocks.length === 0 && (
                <div className="p-4 rounded-2xl border border-dashed border-border bg-muted/15 text-center space-y-2.5">
                  <p className="text-xs text-muted-foreground">
                    No Hindi content blocks yet. Copy the English section structure to get started, or add new blocks below.
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyEnglishStructureToHindi}
                    className="px-4 min-h-[44px] rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition"
                  >
                    Copy English Structure for Hindi Translation
                  </button>
                </div>
              )}

              {/* Content Blocks */}
              <div className="space-y-3">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-foreground">
                    Add Content Section ({editLang === "hi" ? "Hindi" : "English"} · {activeBlocks.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLOWED_BLOCK_TYPES.map((bType) => (
                      <button
                        key={bType}
                        type="button"
                        onClick={() => addBlock(bType)}
                        className="px-3 min-h-[38px] rounded-xl bg-background hover:bg-primary/10 hover:text-primary text-xs font-medium border border-border inline-flex items-center gap-1 transition"
                      >
                        <Plus className="w-3.5 h-3.5" /> {BLOCK_TYPE_LABELS[bType]}
                      </button>
                    ))}
                  </div>
                </div>

                {activeBlocks.map((block, idx) => (
                  <div
                    key={`${editLang}-${block.id}-${idx}`}
                    className="p-4 rounded-2xl bg-muted/10 border border-border space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                      <span className="text-xs font-semibold text-foreground">
                        {idx + 1}.{" "}
                        {block.type === "faq_item"
                          ? "Legacy FAQ Block (Read-Only)"
                          : BLOCK_TYPE_LABELS[block.type]}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveBlock(idx, -1)}
                          disabled={idx === 0}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-muted disabled:opacity-30"
                          title="Move Up"
                          aria-label="Move section up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveBlock(idx, 1)}
                          disabled={idx === activeBlocks.length - 1}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-muted disabled:opacity-30"
                          title="Move Down"
                          aria-label="Move section down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeBlock(idx)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-destructive hover:bg-destructive/15"
                          title="Delete Section"
                          aria-label="Delete section"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {block.type === "heading" && (
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <div>
                          <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                            Level
                          </label>
                          <select
                            value={block.level === 3 ? 3 : 2}
                            onChange={(e) =>
                              updateBlock(idx, { level: Number(e.target.value) === 3 ? 3 : 2 })
                            }
                            className={proseInputClass}
                          >
                            <option value={2}>Main Heading (H2)</option>
                            <option value={3}>Sub-heading (H3)</option>
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                            Heading Text
                          </label>
                          <input
                            value={block.text || ""}
                            onChange={(e) => updateBlock(idx, { text: e.target.value })}
                            className={proseInputClass}
                          />
                        </div>
                      </div>
                    )}

                    {block.type === "paragraph" && (
                      <div className="space-y-2">
                        <input
                          value={block.heading || ""}
                          onChange={(e) => updateBlock(idx, { heading: e.target.value })}
                          placeholder={editLang === "hi" ? "Section heading in Hindi (optional)" : "Section heading (optional)"}
                          className={proseInputClass}
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => wrapSelectionFormat(idx, "text", "**")}
                            className="px-2.5 min-h-[32px] rounded-lg border border-border bg-background text-xs font-bold hover:bg-muted"
                            title="Insert bold text"
                          >
                            B
                          </button>
                          <button
                            type="button"
                            onClick={() => wrapSelectionFormat(idx, "text", "*")}
                            className="px-2.5 min-h-[32px] rounded-lg border border-border bg-background text-xs italic hover:bg-muted"
                            title="Insert italic text"
                          >
                            I
                          </button>
                          <span className="text-[11px] text-muted-foreground ml-1">
                            Safe plain-text formatting (HTML execution disabled)
                          </span>
                        </div>
                        <textarea
                          value={block.text || ""}
                          onChange={(e) => updateBlock(idx, { text: e.target.value })}
                          rows={3}
                          placeholder={editLang === "hi" ? "Enter Hindi paragraph text..." : "Paragraph text..."}
                          className={proseInputClass}
                        />
                      </div>
                    )}

                    {(block.type === "bullet_list" || block.type === "numbered_list") && (
                      <div className="space-y-2">
                        <input
                          value={block.heading || ""}
                          onChange={(e) => updateBlock(idx, { heading: e.target.value })}
                          placeholder={editLang === "hi" ? "List heading in Hindi (optional)" : "List heading (optional)"}
                          className={proseInputClass}
                        />
                        <textarea
                          value={(block.items || []).join("\n")}
                          onChange={(e) =>
                            updateBlock(idx, {
                              items: e.target.value.split("\n"),
                            })
                          }
                          rows={4}
                          placeholder={editLang === "hi" ? "One Hindi list item per line" : "One list item per line"}
                          className={proseInputClass}
                        />
                      </div>
                    )}

                    {block.type === "link" && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          value={block.heading || ""}
                          onChange={(e) => updateBlock(idx, { heading: e.target.value })}
                          placeholder="Card heading (optional)"
                          className={proseInputClass}
                        />
                        <input
                          value={block.label || ""}
                          onChange={(e) => updateBlock(idx, { label: e.target.value })}
                          placeholder="Button / link label *"
                          className={proseInputClass}
                        />
                        <input
                          value={block.url || ""}
                          onChange={(e) => updateBlock(idx, { url: e.target.value })}
                          placeholder="/contact or https://..."
                          className={monoInputClass}
                        />
                        <input
                          value={block.text || ""}
                          onChange={(e) => updateBlock(idx, { text: e.target.value })}
                          placeholder="Supporting text (optional)"
                          className={proseInputClass}
                        />
                      </div>
                    )}

                    {block.type === "notice" && (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <select
                            value={block.tone || "info"}
                            onChange={(e) => updateBlock(idx, { tone: e.target.value as any })}
                            className={proseInputClass}
                          >
                            <option value="info">Info</option>
                            <option value="important">Important</option>
                            <option value="warning">Warning</option>
                            <option value="legal">Legal Notice</option>
                          </select>
                          <div className="sm:col-span-2">
                            <input
                              value={block.heading || ""}
                              onChange={(e) => updateBlock(idx, { heading: e.target.value })}
                              placeholder="Notice heading"
                              className={proseInputClass}
                            />
                          </div>
                        </div>
                        <textarea
                          value={block.text || ""}
                          onChange={(e) => updateBlock(idx, { text: e.target.value })}
                          rows={2}
                          placeholder="Notice message..."
                          className={proseInputClass}
                        />
                      </div>
                    )}

                    {block.type === "faq_item" && (
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-1">
                        <p className="font-semibold text-amber-700 dark:text-amber-400">
                          Legacy FAQ Block (Read-Only)
                        </p>
                        <p className="text-muted-foreground">
                          All FAQ questions and answers are now managed in the separate <strong className="text-foreground">FAQ Management</strong> tab.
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
                          className={proseInputClass}
                        />
                        {(block.steps || []).map((st, sIdx) => (
                          <div
                            key={sIdx}
                            className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-start bg-background p-2.5 rounded-xl border border-border/70"
                          >
                            <input
                              value={st.title}
                              onChange={(e) => {
                                const steps = [...(block.steps || [])];
                                steps[sIdx] = { ...st, title: e.target.value };
                                updateBlock(idx, { steps });
                              }}
                              placeholder={`Step ${sIdx + 1} title`}
                              className={`${proseInputClass} sm:col-span-2`}
                            />
                            <input
                              value={st.description}
                              onChange={(e) => {
                                const steps = [...(block.steps || [])];
                                steps[sIdx] = { ...st, description: e.target.value };
                                updateBlock(idx, { steps });
                              }}
                              placeholder="Step instructions..."
                              className={`${proseInputClass} sm:col-span-2`}
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const steps = (block.steps || []).filter((_, i) => i !== sIdx);
                                updateBlock(idx, { steps });
                              }}
                              className="px-2 min-h-[44px] rounded-xl bg-destructive/10 text-destructive text-xs font-semibold"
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
                                  description: "",
                                },
                              ],
                            })
                          }
                          className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1 min-h-[36px]"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add Step
                        </button>
                      </div>
                    )}

                    {block.type === "contact_info" && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          value={block.heading || ""}
                          onChange={(e) => updateBlock(idx, { heading: e.target.value })}
                          placeholder="Contact block heading"
                          className={proseInputClass}
                        />
                        <input
                          type="email"
                          value={block.contactEmail || ""}
                          onChange={(e) => updateBlock(idx, { contactEmail: e.target.value })}
                          placeholder="Verified contact email"
                          className={monoInputClass}
                        />
                        <input
                          value={block.contactNote || ""}
                          onChange={(e) => updateBlock(idx, { contactNote: e.target.value })}
                          placeholder="Contact note (only verified info)"
                          className={`${proseInputClass} sm:col-span-2`}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ADVANCED SETTINGS TAB (Collapsed Complexity: Subtitle, Review, Navigation, SEO) */}
          {subTab === "advanced" && (
            <div className="space-y-4">
              {/* Subtitle */}
              <div className="rounded-2xl border border-border bg-muted/15 p-4 space-y-3">
                <h3 className="text-sm font-semibold text-foreground">Subtitle (Optional)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-muted-foreground block mb-1">
                      Subtitle (English)
                    </label>
                    <input
                      value={form.subtitle || ""}
                      onChange={(e) => commitForm((prev) => ({ ...prev, subtitle: e.target.value }))}
                      maxLength={200}
                      className={proseInputClass}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-muted-foreground block mb-1">
                      Subtitle (Hindi)
                    </label>
                    <input
                      value={form.subtitleHi || ""}
                      onChange={(e) => commitForm((prev) => ({ ...prev, subtitleHi: e.target.value }))}
                      maxLength={200}
                      className={`${proseInputClass} lc-devanagari`}
                    />
                  </div>
                </div>
              </div>

              {/* Legal Owner Review (Private) */}
              {form.isLegalPage && (
                <div className="p-4 rounded-2xl bg-muted/20 border border-border space-y-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 text-amber-500" />
                      Internal Owner Review (Private — never shown on public pages)
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Review status, effective date, and internal notes are visible only in the Webmaster dashboard.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-muted-foreground block mb-1">
                        Review Status
                      </label>
                      <select
                        value={form.reviewStatus || "owner_review_required"}
                        onChange={(e) =>
                          commitForm((prev) => ({
                            ...prev,
                            reviewStatus: e.target.value as
                              | "owner_review_required"
                              | "reviewed"
                              | "approved",
                          }))
                        }
                        className={proseInputClass}
                      >
                        <option value="owner_review_required">Owner Review Required</option>
                        <option value="reviewed">Reviewed (Pending Final Approval)</option>
                        <option value="approved">Approved by Website Owner</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-muted-foreground block mb-1">
                        Effective Date (set only upon approval)
                      </label>
                      <input
                        type="date"
                        value={form.effectiveDate || ""}
                        onChange={(e) =>
                          commitForm((prev) => ({
                            ...prev,
                            effectiveDate: e.target.value ? e.target.value : null,
                          }))
                        }
                        className={monoInputClass}
                      />
                    </div>
                  </div>
                  {Array.isArray(form.internalReviewNotes) && form.internalReviewNotes.length > 0 && (
                    <ul className="list-disc pl-5 space-y-1 text-xs text-muted-foreground">
                      {form.internalReviewNotes.map((note, nIdx) => (
                        <li key={nIdx}>{note}</li>
                      ))}
                    </ul>
                  )}
                  {missingOwnerFacts.length > 0 && (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-800 dark:text-amber-300 space-y-1">
                      <p className="font-medium">
                        {missingOwnerFacts.length} Legal Owner Facts field(s) are still blank — sentences referencing them stay hidden on public pages until filled:
                      </p>
                      <p className="text-[11px]">
                        {missingOwnerFacts.map((k) => LEGAL_TOKEN_LABELS[k]).join(" · ")}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Visibility & Navigation */}
              <div className="bg-muted/15 border border-border rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      Visibility &amp; Navigation
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Control whether this page is active, accessible publicly, listed in the footer or navbar, and its display order.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-medium text-muted-foreground">Order</label>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={form.displayOrder ?? CMS_PAGE_DEFAULT_ORDER[overview.slug]}
                      onChange={(e) =>
                        commitForm((prev) => ({
                          ...prev,
                          displayOrder: Math.max(0, Math.min(999, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-20 min-h-[40px] p-1.5 bg-background border border-border rounded-xl text-xs font-mono text-center"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <label className="flex items-center justify-between gap-2 px-3 min-h-[44px] rounded-xl bg-background border border-border cursor-pointer">
                    <span className="text-xs font-medium">Page Active</span>
                    <input
                      type="checkbox"
                      checked={form.enabled !== false}
                      onChange={(e) => commitForm((prev) => ({ ...prev, enabled: e.target.checked }))}
                      className="w-4 h-4 accent-primary"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 px-3 min-h-[44px] rounded-xl bg-background border border-border cursor-pointer">
                    <span className="text-xs font-medium">Public Route</span>
                    <input
                      type="checkbox"
                      checked={form.publicVisible !== false}
                      onChange={(e) =>
                        commitForm((prev) => ({ ...prev, publicVisible: e.target.checked }))
                      }
                      className="w-4 h-4 accent-primary"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 px-3 min-h-[44px] rounded-xl bg-background border border-border cursor-pointer">
                    <span className="text-xs font-medium">Show in Footer</span>
                    <input
                      type="checkbox"
                      checked={form.footerVisible !== false}
                      onChange={(e) =>
                        commitForm((prev) => ({ ...prev, footerVisible: e.target.checked }))
                      }
                      className="w-4 h-4 accent-primary"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 px-3 min-h-[44px] rounded-xl bg-background border border-border cursor-pointer">
                    <span className="text-xs font-medium">Show in Navbar</span>
                    <input
                      type="checkbox"
                      checked={Boolean(form.navVisible)}
                      onChange={(e) => commitForm((prev) => ({ ...prev, navVisible: e.target.checked }))}
                      className="w-4 h-4 accent-primary"
                    />
                  </label>
                </div>
              </div>

              {/* Per-Page SEO Overrides */}
              <div className="rounded-2xl border border-border bg-muted/15 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowSeoDetails((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-muted/30 transition-colors min-h-[48px]"
                >
                  <div>
                    <p className="text-sm font-semibold text-foreground">SEO &amp; Social Share Settings</p>
                    <p className="text-xs text-muted-foreground">
                      Applies only to {overview.route} (falls back to page title and description when blank)
                    </p>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-muted-foreground transition-transform ${
                      showSeoDetails ? "rotate-180" : ""
                    }`}
                  />
                </button>
                {showSeoDetails && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 border-t border-border/70">
                    <div>
                      <div className="flex justify-between mb-1">
                        <label className="text-xs font-medium text-muted-foreground">SEO Title</label>
                        <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                          {(form.seo.seoTitle || "").length}/160
                        </span>
                      </div>
                      <input
                        value={form.seo.seoTitle}
                        onChange={(e) =>
                          commitForm((prev) => ({
                            ...prev,
                            seo: { ...prev.seo, seoTitle: e.target.value },
                          }))
                        }
                        maxLength={160}
                        className={proseInputClass}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-muted-foreground block mb-1">
                        Canonical URL / Path
                      </label>
                      <input
                        value={form.seo.canonicalUrl ?? ""}
                        onChange={(e) =>
                          commitForm((prev) => ({
                            ...prev,
                            seo: { ...prev.seo, canonicalUrl: e.target.value },
                          }))
                        }
                        placeholder={overview.route}
                        className={monoInputClass}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <div className="flex justify-between mb-1">
                        <label className="text-xs font-medium text-muted-foreground">
                          SEO Description
                        </label>
                        <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                          {(form.seo.seoDescription || "").length}/320
                        </span>
                      </div>
                      <textarea
                        value={form.seo.seoDescription}
                        onChange={(e) =>
                          commitForm((prev) => ({
                            ...prev,
                            seo: { ...prev.seo, seoDescription: e.target.value },
                          }))
                        }
                        maxLength={320}
                        rows={2}
                        className={proseInputClass}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="text-xs font-medium text-muted-foreground block mb-1">
                        SEO Keywords (English)
                      </label>
                      <input
                        value={form.seo.seoKeywords || ""}
                        onChange={(e) =>
                          commitForm((prev) => ({
                            ...prev,
                            seo: { ...prev.seo, seoKeywords: e.target.value },
                          }))
                        }
                        maxLength={400}
                        className={proseInputClass}
                      />
                    </div>
                    <div className="md:col-span-2 pt-3 mt-1 border-t border-border/60">
                      <p className="text-[11px] font-semibold text-foreground mb-3">
                        Hindi SEO Metadata (Optional — shown when visitor selects Hindi)
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 lc-devanagari">
                        <div className="md:col-span-2">
                          <div className="flex justify-between mb-1">
                            <label className="text-xs font-medium text-muted-foreground">
                              SEO Title (Hindi)
                            </label>
                            <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                              {(form.seo.seoTitleHi || "").length}/160
                            </span>
                          </div>
                          <input
                            value={form.seo.seoTitleHi || ""}
                            onChange={(e) =>
                              commitForm((prev) => ({
                                ...prev,
                                seo: { ...prev.seo, seoTitleHi: e.target.value },
                              }))
                            }
                            maxLength={160}
                            placeholder="Enter Hindi SEO title..."
                            className={proseInputClass}
                          />
                        </div>
                        <div className="md:col-span-2">
                          <div className="flex justify-between mb-1">
                            <label className="text-xs font-medium text-muted-foreground">
                              SEO Description (Hindi)
                            </label>
                            <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                              {(form.seo.seoDescriptionHi || "").length}/320
                            </span>
                          </div>
                          <textarea
                            value={form.seo.seoDescriptionHi || ""}
                            onChange={(e) =>
                              commitForm((prev) => ({
                                ...prev,
                                seo: { ...prev.seo, seoDescriptionHi: e.target.value },
                              }))
                            }
                            maxLength={320}
                            rows={2}
                            placeholder="Enter Hindi SEO description..."
                            className={proseInputClass}
                          />
                        </div>
                        <div className="md:col-span-2">
                          <label className="text-xs font-medium text-muted-foreground block mb-1">
                            SEO Keywords (Hindi)
                          </label>
                          <input
                            value={form.seo.seoKeywordsHi || ""}
                            onChange={(e) =>
                              commitForm((prev) => ({
                                ...prev,
                                seo: { ...prev.seo, seoKeywordsHi: e.target.value },
                              }))
                            }
                            maxLength={400}
                            placeholder="Enter Hindi SEO keywords (comma-separated)..."
                            className={proseInputClass}
                          />
                        </div>
                      </div>
                    </div>
                    <div>
                      <label className="text-xs font-medium text-muted-foreground block mb-1">
                        Open Graph Title
                      </label>
                      <input
                        value={form.seo.ogTitle || ""}
                        onChange={(e) =>
                          commitForm((prev) => ({
                            ...prev,
                            seo: { ...prev.seo, ogTitle: e.target.value },
                          }))
                        }
                        maxLength={160}
                        className={proseInputClass}
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-muted-foreground block mb-1">
                        Open Graph Image URL
                      </label>
                      <input
                        value={form.seo.ogImage || ""}
                        onChange={(e) =>
                          commitForm((prev) => ({
                            ...prev,
                            seo: { ...prev.seo, ogImage: e.target.value },
                          }))
                        }
                        placeholder="https://... or /og-banner.png"
                        className={monoInputClass}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="text-xs font-medium text-muted-foreground block mb-1">
                        Open Graph Description
                      </label>
                      <textarea
                        value={form.seo.ogDescription || ""}
                        onChange={(e) =>
                          commitForm((prev) => ({
                            ...prev,
                            seo: { ...prev.seo, ogDescription: e.target.value },
                          }))
                        }
                        maxLength={320}
                        rows={2}
                        className={proseInputClass}
                      />
                    </div>
                    <label className="md:col-span-2 flex items-center justify-between gap-3 p-3 rounded-xl bg-background border border-border cursor-pointer min-h-[44px]">
                      <div>
                        <p className="text-xs font-semibold text-foreground">
                          Hide from search engines (noindex)
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          When enabled, search engines are instructed not to index this page.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(form.seo.noIndex)}
                        onChange={(e) =>
                          commitForm((prev) => ({
                            ...prev,
                            seo: { ...prev.seo, noIndex: e.target.checked },
                          }))
                        }
                        className="w-4 h-4 accent-primary"
                      />
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PREVIEW TAB */}
          {subTab === "preview" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  Safe preview only — this does not publish the live page.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 bg-muted p-1 rounded-xl border border-border">
                    <button
                      type="button"
                      onClick={() => setPreviewLang("en")}
                      className={`px-3 min-h-[36px] rounded-lg text-xs font-semibold ${
                        previewLang === "en" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                      }`}
                    >
                      English
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewLang("hi")}
                      className={`px-3 min-h-[36px] rounded-lg text-xs font-semibold ${
                        previewLang === "hi" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                      }`}
                    >
                      Hindi {!hasHindiPreview && "·"}
                    </button>
                  </div>
                  <div className="flex items-center gap-1 bg-muted p-1 rounded-xl border border-border">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice("desktop")}
                      className={`px-3 min-h-[36px] rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                        previewDevice === "desktop" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" /> Desktop
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice("mobile")}
                      className={`px-3 min-h-[36px] rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                        previewDevice === "mobile" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" /> Mobile
                    </button>
                  </div>
                </div>
              </div>

              {previewLang === "hi" && !hasHindiPreview ? (
                <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300">
                  Hindi translation is currently empty — showing the English fallback below.
                </div>
              ) : null}

              {(() => {
                const isHi = previewLang === "hi" && hasHindiPreview;
                const previewBlocks = isHi ? form.blocksHi || [] : form.blocks;
                const previewToc = buildCmsTocItems(previewBlocks);
                return (
                  <div
                    className={`mx-auto rounded-2xl border border-border bg-background p-5 sm:p-7 space-y-6 transition-all ${
                      previewDevice === "mobile" ? "max-w-[390px]" : "w-full"
                    } ${isHi ? "lc-devanagari" : ""}`}
                  >
                    <div className="space-y-2 border-b border-border pb-4">
                      {(isHi ? form.subtitleHi : form.subtitle) && (
                        <span className="text-xs font-semibold text-primary">
                          {isHi ? form.subtitleHi : form.subtitle}
                        </span>
                      )}
                      <h1 className="text-2xl sm:text-3xl font-bold text-foreground">
                        {isHi && form.titleHi ? form.titleHi : form.title}
                      </h1>
                      <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                        {isHi && form.descriptionHi ? form.descriptionHi : form.description}
                      </p>
                    </div>
                    {previewToc.length > 0 && (
                      <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-2">
                        <p className="text-[11px] font-semibold text-muted-foreground">
                          {isHi ? "इस पृष्ठ पर" : "On this page"} ({previewToc.length})
                        </p>
                        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs">
                          {previewToc.map((item) => (
                            <li
                              key={item.id}
                              className={item.level === 3 ? "pl-3 text-muted-foreground" : "text-foreground"}
                            >
                              · {item.label}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <CmsBlockRenderer
                      blocks={previewBlocks}
                      sectionCards
                      lang={isHi ? "hi" : "en"}
                    />
                  </div>
                );
              })()}
            </div>
          )}

          {/* HISTORY TAB */}
          {subTab === "history" && (
            <div className="space-y-4">
              {loadingVersions ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="w-6 h-6 animate-spin text-primary" />
                </div>
              ) : versions.length === 0 ? (
                <div className="p-8 text-center border border-dashed border-border rounded-2xl text-xs text-muted-foreground">
                  No previous revisions yet. Saving a draft or publishing creates a version snapshot automatically.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                    {versions.map((ver) => (
                      <div
                        key={ver.versionId}
                        className="p-3.5 rounded-2xl border border-border bg-muted/15 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-semibold text-foreground tabular-nums">
                            v{ver.version} ·{" "}
                            {ver.action === "published"
                              ? "Published"
                              : ver.action === "unpublished"
                              ? "Unpublished"
                              : ver.action === "restored"
                              ? "Restored"
                              : ver.action === "seeded"
                              ? "Initial Draft"
                              : ver.action === "deleted"
                              ? "Deleted (Archived)"
                              : ver.action === "archived_legacy"
                              ? "Legacy Archive"
                              : "Draft Saved"}
                          </p>
                          <p className="text-[11px] text-muted-foreground truncate tabular-nums">
                            {new Date(ver.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setCompareVersion(ver)}
                            className="px-3 min-h-[38px] rounded-xl bg-background border border-border text-xs font-medium hover:bg-muted"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmAction({ type: "restore", version: ver })}
                            className="px-3 min-h-[38px] rounded-xl bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3 h-3" /> Restore
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="border border-border rounded-2xl p-4 bg-muted/10 text-xs max-h-96 overflow-y-auto">
                    {!compareVersion ? (
                      <p className="text-muted-foreground">
                        Select “View” on a revision from the left to inspect its details.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        <div className="space-y-1.5">
                          <p className="font-semibold text-foreground">
                            Version v{compareVersion.version} ({compareVersion.snapshot.status})
                          </p>
                          <p className="font-medium text-foreground">{compareVersion.snapshot.title}</p>
                          <p className="text-muted-foreground">{compareVersion.snapshot.description}</p>
                          <p className="text-[11px] text-muted-foreground pt-2 border-t border-border/60 tabular-nums">
                            EN Sections: {compareVersion.snapshot.blocks.length} · HI Sections:{" "}
                            {Array.isArray(compareVersion.snapshot.blocksHi)
                              ? compareVersion.snapshot.blocksHi.length
                              : 0}
                          </p>
                        </div>
                        {overview.published && (
                          <div className="pt-2 border-t border-border/60 space-y-1">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                              Compare with Current Live (v{overview.published.version})
                            </p>
                            <p className="text-[11px] text-foreground">
                              Title:{" "}
                              {compareVersion.snapshot.title === overview.published.title
                                ? "Same"
                                : "Different"}
                            </p>
                            <p className="text-[11px] text-foreground tabular-nums">
                              EN Sections: {compareVersion.snapshot.blocks.length} vs{" "}
                              {overview.published.blocks.length} live · HI Sections:{" "}
                              {Array.isArray(compareVersion.snapshot.blocksHi)
                                ? compareVersion.snapshot.blocksHi.length
                                : 0}{" "}
                              vs{" "}
                              {Array.isArray(overview.published.blocksHi)
                                ? overview.published.blocksHi.length
                                : 0}{" "}
                              live
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Consistent Android-friendly Action Bar */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-t border-border bg-muted/20">
          <div className="flex items-center gap-2">
            {!isProtectedCoreCmsSlug(overview.slug) &&
              (overview.hasDraft || overview.hasPublished) && (
                <button
                  type="button"
                  disabled={saving || publishing}
                  onClick={() =>
                    setConfirmAction({ type: "delete", isPublished: overview.hasPublished })
                  }
                  className="px-3 min-h-[44px] rounded-xl border border-destructive/30 text-destructive hover:bg-destructive/10 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              )}
            {overview.hasPublished && (
              <button
                type="button"
                disabled={saving || publishing}
                onClick={() => setConfirmAction({ type: "unpublish" })}
                className="px-3 min-h-[44px] rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground disabled:opacity-50"
              >
                Unpublish
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={saving || publishing || !liveValidation.valid}
              onClick={handleSaveDraft}
              className="px-4 min-h-[44px] rounded-xl bg-secondary hover:bg-secondary/80 text-foreground text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Draft
            </button>
            <button
              type="button"
              disabled={saving || publishing || !liveValidation.valid}
              onClick={() => setConfirmAction({ type: "publish" })}
              className="px-4 min-h-[44px] rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-sm disabled:opacity-50"
            >
              {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Publish Changes
            </button>
          </div>
        </div>
      </div>

      {/* Explicit Confirmation Dialogs */}
      <ConfirmDialog
        open={confirmAction?.type === "publish"}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title={
          overview.isLegalPage
            ? `Publish Legal Page (${overview.route})?`
            : `Publish Changes (${overview.route})?`
        }
        description={
          overview.isLegalPage
            ? "Before publishing, verify that all legal details, real contact email addresses, and Owner Review notes have been checked. This page will become visible to all visitors immediately."
            : "This draft will go live publicly while preserving the previous version in revision history."
        }
        confirmText="Publish Live"
        cancelText="Cancel"
        onConfirm={executePublish}
      />

      <ConfirmDialog
        open={confirmAction?.type === "unpublish"}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title={`Unpublish ${overview.route}?`}
        description="This page will be hidden from public visitors, while your draft and full revision history remain safe."
        confirmText="Unpublish"
        cancelText="Cancel"
        variant="warning"
        onConfirm={executeUnpublish}
      />

      <ConfirmDialog
        open={confirmAction?.type === "delete"}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title={
          confirmAction?.type === "delete" && confirmAction.isPublished
            ? `Delete Live Page (${overview.route})?`
            : `Delete Draft (${overview.route})?`
        }
        description={
          confirmAction?.type === "delete" && confirmAction.isPublished
            ? "This will remove both the live published page and its draft."
            : "This will delete only the current draft."
        }
        confirmText="Delete"
        cancelText="Cancel"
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
        title={`Restore version v${confirmAction?.type === "restore" ? confirmAction.version.version : ""} to draft?`}
        description="This older version will load into your draft only. The live page will not change until you publish."
        confirmText="Restore to Draft"
        cancelText="Cancel"
        onConfirm={() => {
          if (confirmAction?.type === "restore") {
            void executeRestore(confirmAction.version);
          }
        }}
      />

      <ConfirmDialog
        open={confirmAction?.type === "load_clean_template"}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title="Load Clean EN/HI Template into Draft?"
        description={
          form.isLegalPage
            ? "Only the current editor draft will be replaced. Your live published page and revision history remain untouched. Review status will reset to 'Owner Review Required'."
            : "Only the current editor draft will be replaced. Your live published page and revision history remain untouched until you review and save or publish."
        }
        confirmText="Load Template"
        cancelText="Cancel"
        variant="warning"
        onConfirm={handleLoadCleanTemplate}
      />

      <ConfirmDialog
        open={confirmAction?.type === "discard_close"}
        onOpenChange={(o) => !o && setConfirmAction(null)}
        title="Close without saving?"
        description="You have unsaved changes in this editor. Closing now will discard them."
        confirmText="Discard & Close"
        cancelText="Keep Editing"
        variant="warning"
        onConfirm={() => {
          setConfirmAction(null);
          onClose();
        }}
      />
    </div>
  );
}
