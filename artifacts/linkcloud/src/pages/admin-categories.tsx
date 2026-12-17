import { useState, useEffect } from "react";
import {
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  getCustomPlatforms,
  createCustomPlatform,
  updateCustomPlatform,
  deleteCustomPlatform,
  getCustomContentTypes,
  createCustomContentType,
  updateCustomContentType,
  deleteCustomContentType,
  getCustomLanguages,
  createCustomLanguage,
  updateCustomLanguage,
  deleteCustomLanguage,
  checkTaxonomyUsage,
  reassignTaxonomyAndDelete,
  seedDefaultTaxonomies,
  slugify,
} from "@/lib/firestore";
import type {
  Category,
  PlatformItem,
  ContentTypeItem,
  LanguageItem,
} from "@/lib/types";
import { TaxonomyBadge } from "@/components/taxonomy-badge";
import {
  COMMON_ICON_OPTIONS,
  DEFAULT_TAXONOMY_COLORS,
  getTaxonomyVisual,
} from "@/lib/taxonomy-visuals";
import { resolveTaxonomyInput } from "@/lib/taxonomy-resolver";
import { toast } from "sonner";
import {
  Loader2,
  FolderTree,
  Plus,
  Trash2,
  Edit2,
  Check,
  Share2,
  Globe,
  FileText,
  Sparkles,
  AlertTriangle,
  Search,
  Power,
  Eye,
  Wand2,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  RotateCcw,
} from "lucide-react";
import {
  ADMIN_INPUT_CLASS,
  ADMIN_INPUT_MONO_CLASS,
  ADMIN_SELECT_CLASS,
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

type TaxonomyTab = "categories" | "platforms" | "contentTypes" | "languages";

export default function AdminCategories() {
  const [tab, setTab] = useState<TaxonomyTab>("categories");
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // Data states
  const [categories, setCategories] = useState<Category[]>([]);
  const [platforms, setPlatforms] = useState<PlatformItem[]>([]);
  const [contentTypes, setContentTypes] = useState<ContentTypeItem[]>([]);
  const [languages, setLanguages] = useState<LanguageItem[]>([]);

  // Category Form State
  const [catName, setCatName] = useState("");
  const [catSlug, setCatSlug] = useState("");
  const [catIcon, setCatIcon] = useState("");
  const [catColor, setCatColor] = useState<string>(DEFAULT_TAXONOMY_COLORS.category);
  const [catOrder, setCatOrder] = useState<number>(1);
  const [catStatus, setCatStatus] = useState<"active" | "disabled">("active");
  const [editingCatId, setEditingCatId] = useState<string | null>(null);

  // Platform Form State
  const [platName, setPlatName] = useState("");
  const [platSlug, setPlatSlug] = useState("");
  const [platIcon, setPlatIcon] = useState("");
  const [platColor, setPlatColor] = useState<string>(DEFAULT_TAXONOMY_COLORS.platform);
  const [platInvitePattern, setPlatInvitePattern] = useState("");
  const [platHelpText, setPlatHelpText] = useState("");
  const [platOrder, setPlatOrder] = useState<number>(1);
  const [platStatus, setPlatStatus] = useState<"active" | "disabled">("active");
  const [editingPlatId, setEditingPlatId] = useState<string | null>(null);

  // Content Type Form State
  const [ctName, setCtName] = useState("");
  const [ctSlug, setCtSlug] = useState("");
  const [ctIcon, setCtIcon] = useState("");
  const [ctColor, setCtColor] = useState<string>(DEFAULT_TAXONOMY_COLORS.contentType);
  const [ctCategory, setCtCategory] = useState("");
  const [ctOrder, setCtOrder] = useState<number>(1);
  const [ctStatus, setCtStatus] = useState<"active" | "disabled">("active");
  const [editingCtId, setEditingCtId] = useState<string | null>(null);

  // Language Form State
  const [langName, setLangName] = useState("");
  const [langSlug, setLangSlug] = useState("");
  const [langCode, setLangCode] = useState("");
  const [langIcon, setLangIcon] = useState("");
  const [langColor, setLangColor] = useState<string>(DEFAULT_TAXONOMY_COLORS.language);
  const [langOrder, setLangOrder] = useState<number>(1);
  const [langStatus, setLangStatus] = useState<"active" | "disabled">("active");
  const [editingLangId, setEditingLangId] = useState<string | null>(null);

  // Auto Resolver & UI states
  const [isResolving, setIsResolving] = useState(false);
  const [dupWarning, setDupWarning] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Safe Delete Modal State
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{
    type: "category" | "platform" | "contentType" | "language";
    id: string;
    name: string;
    slug?: string;
  } | null>(null);
  const [deleteUsageCount, setDeleteUsageCount] = useState<number>(0);
  const [sampleGroups, setSampleGroups] = useState<
    { id: string; name: string }[]
  >([]);
  const [reassignTargetId, setReassignTargetId] = useState<string>("");
  const [reassignTargetName, setReassignTargetName] = useState<string>("");
  const [isDeleting, setIsDeleting] = useState(false);

  const loadAllTaxonomies = async () => {
    setLoading(true);
    try {
      const [cats, plats, cts, langs] = await Promise.all([
        getCategories(false),
        getCustomPlatforms(false),
        getCustomContentTypes(false),
        getCustomLanguages(false),
      ]);
      setCategories(cats);
      setPlatforms(plats);
      setContentTypes(cts);
      setLanguages(langs);
    } catch {
      toast.error("Failed to load taxonomy metadata");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAllTaxonomies();
  }, []);

  // ─── SMART AUTO-RESOLVER EFFECTS ──────────────────────────────────────────

  useEffect(() => {
    if (tab !== "categories") return;
    if (editingCatId || !catName.trim()) {
      if (!catName.trim()) setDupWarning(null);
      return;
    }

    const timer = setTimeout(async () => {
      setIsResolving(true);
      try {
        const res = await resolveTaxonomyInput("category", catName);
        setCatSlug(res.slug);
        setCatIcon(res.icon);
        setCatColor(res.color);
        setCatOrder(categories.length + 1);

        const dup = categories.some(
          (c) =>
            c.slug?.toLowerCase() === res.slug.toLowerCase() ||
            c.name.toLowerCase().trim() === catName.toLowerCase().trim()
        );
        if (dup) {
          setDupWarning(`Category "${res.name}" (${res.slug}) already exists.`);
        } else {
          setDupWarning(null);
        }
      } catch (err) {
        console.error("Category auto-resolve error:", err);
      } finally {
        setIsResolving(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [catName, editingCatId, categories, tab]);

  useEffect(() => {
    if (tab !== "platforms") return;
    if (editingPlatId || !platName.trim()) {
      if (!platName.trim()) setDupWarning(null);
      return;
    }

    const timer = setTimeout(async () => {
      setIsResolving(true);
      try {
        const res = await resolveTaxonomyInput("platform", platName);
        setPlatSlug(res.slug);
        setPlatIcon(res.icon);
        setPlatColor(res.color);
        if (res.invitePattern) setPlatInvitePattern(res.invitePattern);
        if (res.helpText) setPlatHelpText(res.helpText);
        setPlatOrder(platforms.length + 1);

        const dup = platforms.some(
          (p) =>
            p.slug?.toLowerCase() === res.slug.toLowerCase() ||
            p.name.toLowerCase().trim() === platName.toLowerCase().trim()
        );
        if (dup) {
          setDupWarning(`Platform "${res.name}" (${res.slug}) already exists.`);
        } else {
          setDupWarning(null);
        }
      } catch (err) {
        console.error("Platform auto-resolve error:", err);
      } finally {
        setIsResolving(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [platName, editingPlatId, platforms, tab]);

  useEffect(() => {
    if (tab !== "contentTypes") return;
    if (editingCtId || !ctName.trim()) {
      if (!ctName.trim()) setDupWarning(null);
      return;
    }

    const timer = setTimeout(async () => {
      setIsResolving(true);
      try {
        const res = await resolveTaxonomyInput("contentType", ctName);
        setCtSlug(res.slug);
        setCtIcon(res.icon);
        setCtColor(res.color);
        setCtOrder(contentTypes.length + 1);

        const dup = contentTypes.some(
          (ct) =>
            ct.slug?.toLowerCase() === res.slug.toLowerCase() ||
            ct.name.toLowerCase().trim() === ctName.toLowerCase().trim()
        );
        if (dup) {
          setDupWarning(
            `Content Type "${res.name}" (${res.slug}) already exists.`
          );
        } else {
          setDupWarning(null);
        }
      } catch (err) {
        console.error("Content Type auto-resolve error:", err);
      } finally {
        setIsResolving(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [ctName, editingCtId, contentTypes, tab]);

  useEffect(() => {
    if (tab !== "languages") return;
    if (editingLangId || !langName.trim()) {
      if (!langName.trim()) setDupWarning(null);
      return;
    }

    const timer = setTimeout(async () => {
      setIsResolving(true);
      try {
        const res = await resolveTaxonomyInput("language", langName);
        setLangSlug(res.slug);
        if (res.code) setLangCode(res.code);
        setLangIcon(res.icon);
        setLangColor(res.color);
        setLangOrder(languages.length + 1);

        const dup = languages.some(
          (l) =>
            l.slug?.toLowerCase() === res.slug.toLowerCase() ||
            l.name.toLowerCase().trim() === langName.toLowerCase().trim()
        );
        if (dup) {
          setDupWarning(`Language "${res.name}" (${res.slug}) already exists.`);
        } else {
          setDupWarning(null);
        }
      } catch (err) {
        console.error("Language auto-resolve error:", err);
      } finally {
        setIsResolving(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [langName, editingLangId, languages, tab]);

  const handleTriggerAutoResolve = async (taxonomyType: TaxonomyTab) => {
    setIsResolving(true);
    try {
      if (taxonomyType === "categories" && catName.trim()) {
        const res = await resolveTaxonomyInput("category", catName);
        setCatSlug(res.slug);
        setCatIcon(res.icon);
        setCatColor(res.color);
        toast.success("Resolved Category metadata");
      } else if (taxonomyType === "platforms" && platName.trim()) {
        const res = await resolveTaxonomyInput("platform", platName);
        setPlatSlug(res.slug);
        setPlatIcon(res.icon);
        setPlatColor(res.color);
        if (res.invitePattern) setPlatInvitePattern(res.invitePattern);
        if (res.helpText) setPlatHelpText(res.helpText);
        toast.success("Resolved Platform specs & brand logo");
      } else if (taxonomyType === "contentTypes" && ctName.trim()) {
        const res = await resolveTaxonomyInput("contentType", ctName);
        setCtSlug(res.slug);
        setCtIcon(res.icon);
        setCtColor(res.color);
        toast.success("Resolved Content Type metadata");
      } else if (taxonomyType === "languages" && langName.trim()) {
        const res = await resolveTaxonomyInput("language", langName);
        setLangSlug(res.slug);
        if (res.code) setLangCode(res.code);
        setLangIcon(res.icon);
        setLangColor(res.color);
        toast.success("Resolved Language specs & ISO code");
      }
    } catch {
      toast.error("Failed to auto-resolve details");
    } finally {
      setIsResolving(false);
    }
  };

  const handleSeedDefaults = async () => {
    setSeeding(true);
    try {
      const res = await seedDefaultTaxonomies();
      const total =
        res.categories + res.platforms + res.contentTypes + res.languages;
      if (total > 0) {
        toast.success(
          `Seeded default taxonomies: ${res.categories} categories, ${res.platforms} platforms, ${res.contentTypes} content types, ${res.languages} languages.`
        );
      } else {
        toast.info("All default taxonomies already exist in Firestore.");
      }
      await loadAllTaxonomies();
    } catch (err: any) {
      toast.error(err?.message || "Failed to seed default taxonomies.");
    } finally {
      setSeeding(false);
    }
  };

  // ─── CATEGORY HANDLERS ──────────────────────────────────────────────────────
  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) {
      toast.error("Category name is required");
      return;
    }
    if (dupWarning && !editingCatId) {
      toast.error(dupWarning);
      return;
    }

    try {
      if (editingCatId) {
        await updateCategory(editingCatId, {
          name: catName.trim(),
          slug: catSlug.trim() || slugify(catName),
          icon: catIcon.trim() || "Folder",
          color: catColor,
          themeColor: catColor,
          displayOrder: Number(catOrder),
          status: catStatus,
        });
        toast.success("Category updated successfully");
      } else {
        await createCategory({
          name: catName.trim(),
          slug: catSlug.trim() || slugify(catName),
          icon: catIcon.trim() || "Folder",
          color: catColor,
          themeColor: catColor,
          displayOrder: Number(catOrder) || categories.length + 1,
          status: catStatus,
        });
        toast.success("Category created successfully");
      }
      resetCatForm();
      await loadAllTaxonomies();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save category");
    }
  };

  const resetCatForm = () => {
    setCatName("");
    setCatSlug("");
    setCatIcon("");
    setCatColor(DEFAULT_TAXONOMY_COLORS.category);
    setCatOrder(categories.length + 1);
    setCatStatus("active");
    setEditingCatId(null);
    setDupWarning(null);
  };

  const startEditCategory = (c: Category) => {
    setEditingCatId(c.id);
    setCatName(c.name);
    setCatSlug(c.slug || slugify(c.name));
    setCatIcon(c.icon || "Folder");
    setCatColor(c.color || c.themeColor || DEFAULT_TAXONOMY_COLORS.category);
    setCatOrder(c.displayOrder ?? (c as any).order ?? 1);
    setCatStatus(
      c.status === "disabled" || c.enabled === false ? "disabled" : "active"
    );
    setDupWarning(null);
  };

  const toggleCategoryStatus = async (c: Category) => {
    const nextStatus =
      c.status === "active" && c.enabled !== false ? "disabled" : "active";
    try {
      await updateCategory(c.id, {
        status: nextStatus,
        enabled: nextStatus === "active",
      });
      toast.success(`Category "${c.name}" is now ${nextStatus}`);
      await loadAllTaxonomies();
    } catch {
      toast.error("Failed to update category status");
    }
  };

  // ─── PLATFORM HANDLERS ──────────────────────────────────────────────────────
  const handleSavePlatform = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!platName.trim()) {
      toast.error("Platform name is required");
      return;
    }
    if (dupWarning && !editingPlatId) {
      toast.error(dupWarning);
      return;
    }

    try {
      if (editingPlatId) {
        await updateCustomPlatform(editingPlatId, {
          name: platName.trim(),
          slug: platSlug.trim() || slugify(platName),
          icon: platIcon.trim() || "Share2",
          color: platColor,
          invitePattern: platInvitePattern.trim(),
          helpText: platHelpText.trim(),
          displayOrder: Number(platOrder),
          status: platStatus,
        });
        toast.success("Platform updated successfully");
      } else {
        await createCustomPlatform({
          name: platName.trim(),
          slug: platSlug.trim() || slugify(platName),
          icon: platIcon.trim() || "Share2",
          color: platColor,
          invitePattern: platInvitePattern.trim(),
          helpText: platHelpText.trim(),
          displayOrder: Number(platOrder) || platforms.length + 1,
          status: platStatus,
        });
        toast.success("Platform created successfully");
      }
      resetPlatForm();
      await loadAllTaxonomies();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save platform");
    }
  };

  const resetPlatForm = () => {
    setPlatName("");
    setPlatSlug("");
    setPlatIcon("");
    setPlatColor(DEFAULT_TAXONOMY_COLORS.platform);
    setPlatInvitePattern("");
    setPlatHelpText("");
    setPlatOrder(platforms.length + 1);
    setPlatStatus("active");
    setEditingPlatId(null);
    setDupWarning(null);
  };

  const startEditPlatform = (p: PlatformItem) => {
    setEditingPlatId(p.id);
    setPlatName(p.name);
    setPlatSlug(p.slug || slugify(p.name));
    setPlatIcon(p.icon || "");
    setPlatColor(p.color || p.themeColor || DEFAULT_TAXONOMY_COLORS.platform);
    setPlatInvitePattern(p.invitePattern || "");
    setPlatHelpText(p.helpText || "");
    setPlatOrder(p.displayOrder ?? p.order ?? 1);
    setPlatStatus(
      p.status === "disabled" || p.enabled === false ? "disabled" : "active"
    );
    setDupWarning(null);
  };

  const togglePlatformStatus = async (p: PlatformItem) => {
    const nextStatus =
      p.status === "active" && p.enabled !== false ? "disabled" : "active";
    try {
      await updateCustomPlatform(p.id, {
        status: nextStatus,
        enabled: nextStatus === "active",
      });
      toast.success(`Platform "${p.name}" is now ${nextStatus}`);
      await loadAllTaxonomies();
    } catch {
      toast.error("Failed to update platform status");
    }
  };

  // ─── CONTENT TYPE HANDLERS ──────────────────────────────────────────────────
  const handleSaveContentType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ctName.trim()) {
      toast.error("Content Type name is required");
      return;
    }
    if (dupWarning && !editingCtId) {
      toast.error(dupWarning);
      return;
    }

    try {
      if (editingCtId) {
        await updateCustomContentType(editingCtId, {
          name: ctName.trim(),
          slug: ctSlug.trim() || slugify(ctName),
          icon: ctIcon.trim() || "MessageCircle",
          color: ctColor,
          themeColor: ctColor,
          categoryId: ctCategory,
          displayOrder: Number(ctOrder),
          status: ctStatus,
        });
        toast.success("Content Type updated successfully");
      } else {
        await createCustomContentType({
          name: ctName.trim(),
          slug: ctSlug.trim() || slugify(ctName),
          icon: ctIcon.trim() || "MessageCircle",
          color: ctColor,
          themeColor: ctColor,
          categoryId: ctCategory,
          displayOrder: Number(ctOrder) || contentTypes.length + 1,
          status: ctStatus,
        });
        toast.success("Content Type created successfully");
      }
      resetCtForm();
      await loadAllTaxonomies();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save content type");
    }
  };

  const resetCtForm = () => {
    setCtName("");
    setCtSlug("");
    setCtIcon("");
    setCtColor(DEFAULT_TAXONOMY_COLORS.contentType);
    setCtCategory("");
    setCtOrder(contentTypes.length + 1);
    setCtStatus("active");
    setEditingCtId(null);
    setDupWarning(null);
  };

  const startEditContentType = (ct: ContentTypeItem) => {
    setEditingCtId(ct.id);
    setCtName(ct.name);
    setCtSlug(ct.slug || slugify(ct.name));
    setCtIcon(ct.icon || "");
    setCtColor(ct.color || ct.themeColor || DEFAULT_TAXONOMY_COLORS.contentType);
    setCtCategory(ct.categoryId || "");
    setCtOrder(ct.displayOrder ?? ct.order ?? 1);
    setCtStatus(
      ct.status === "disabled" || ct.enabled === false ? "disabled" : "active"
    );
    setDupWarning(null);
  };

  const toggleContentTypeStatus = async (ct: ContentTypeItem) => {
    const nextStatus =
      ct.status === "active" && ct.enabled !== false ? "disabled" : "active";
    try {
      await updateCustomContentType(ct.id, {
        status: nextStatus,
        enabled: nextStatus === "active",
      });
      toast.success(`Content Type "${ct.name}" is now ${nextStatus}`);
      await loadAllTaxonomies();
    } catch {
      toast.error("Failed to update content type status");
    }
  };

  // ─── LANGUAGE HANDLERS ──────────────────────────────────────────────────────
  const handleSaveLanguage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!langName.trim()) {
      toast.error("Language name is required");
      return;
    }
    if (dupWarning && !editingLangId) {
      toast.error(dupWarning);
      return;
    }

    try {
      if (editingLangId) {
        await updateCustomLanguage(editingLangId, {
          name: langName.trim(),
          slug: langSlug.trim() || slugify(langName),
          code: langCode.trim(),
          icon: langIcon.trim() || "Languages",
          color: langColor,
          themeColor: langColor,
          displayOrder: Number(langOrder),
          status: langStatus,
        });
        toast.success("Language updated");
      } else {
        await createCustomLanguage({
          name: langName.trim(),
          slug: langSlug.trim() || slugify(langName),
          code: langCode.trim(),
          icon: langIcon.trim() || "Languages",
          color: langColor,
          themeColor: langColor,
          displayOrder: Number(langOrder) || languages.length + 1,
          status: langStatus,
        });
        toast.success("Language created successfully");
      }
      resetLangForm();
      await loadAllTaxonomies();
    } catch (err: any) {
      toast.error(err?.message || "Failed to save language");
    }
  };

  const resetLangForm = () => {
    setLangName("");
    setLangSlug("");
    setLangCode("");
    setLangIcon("");
    setLangColor(DEFAULT_TAXONOMY_COLORS.language);
    setLangOrder(languages.length + 1);
    setLangStatus("active");
    setEditingLangId(null);
    setDupWarning(null);
  };

  const startEditLanguage = (l: LanguageItem) => {
    setEditingLangId(l.id);
    setLangName(l.name);
    setLangSlug(l.slug || slugify(l.name));
    setLangCode(l.code || "");
    setLangIcon(l.icon || "");
    setLangColor(l.color || l.themeColor || DEFAULT_TAXONOMY_COLORS.language);
    setLangOrder(l.displayOrder ?? l.order ?? 1);
    setLangStatus(
      l.status === "disabled" || l.enabled === false ? "disabled" : "active"
    );
    setDupWarning(null);
  };

  const toggleLanguageStatus = async (l: LanguageItem) => {
    const nextStatus =
      l.status === "active" && l.enabled !== false ? "disabled" : "active";
    try {
      await updateCustomLanguage(l.id, {
        status: nextStatus,
        enabled: nextStatus === "active",
      });
      toast.success(`Language "${l.name}" is now ${nextStatus}`);
      await loadAllTaxonomies();
    } catch {
      toast.error("Failed to update language status");
    }
  };

  // ─── SAFE DELETE MODAL FLOW ──────────────────────────────────────────────────
  const openDeleteModal = async (
    type: "category" | "platform" | "contentType" | "language",
    item: { id: string; name: string; slug?: string }
  ) => {
    setDeleteTarget({ type, id: item.id, name: item.name, slug: item.slug });
    setDeleteModalOpen(true);
    setIsDeleting(false);

    try {
      const usage = await checkTaxonomyUsage(type, item.id, item.name);
      setDeleteUsageCount(usage.count);
      setSampleGroups(usage.sampleGroups);

      if (type === "category") {
        const active = categories.filter(
          (c) => c.id !== item.id && c.status !== "disabled"
        );
        if (active.length > 0) {
          setReassignTargetId(active[0].id);
          setReassignTargetName(active[0].name);
        }
      } else if (type === "platform") {
        const active = platforms.filter(
          (p) => p.id !== item.id && p.status !== "disabled"
        );
        if (active.length > 0) {
          setReassignTargetId(active[0].id);
          setReassignTargetName(active[0].name);
        }
      } else if (type === "contentType") {
        const active = contentTypes.filter(
          (ct) => ct.id !== item.id && ct.status !== "disabled"
        );
        if (active.length > 0) {
          setReassignTargetId(active[0].id);
          setReassignTargetName(active[0].name);
        }
      } else if (type === "language") {
        const active = languages.filter(
          (l) => l.id !== item.id && l.status !== "disabled"
        );
        if (active.length > 0) {
          setReassignTargetId(active[0].id);
          setReassignTargetName(active[0].name);
        }
      }
    } catch {
      setDeleteUsageCount(0);
      setSampleGroups([]);
    }
  };

  const handleConfirmDeleteOrReassign = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);

    try {
      if (deleteUsageCount > 0) {
        if (!reassignTargetName) {
          toast.error("Please select an item to reassign existing communities to");
          setIsDeleting(false);
          return;
        }
        await reassignTaxonomyAndDelete(
          deleteTarget.type,
          deleteTarget.id,
          { id: reassignTargetId, name: reassignTargetName },
          deleteTarget.id,
          deleteTarget.name
        );
        toast.success(
          `Reassigned ${deleteUsageCount} community/communities and deleted "${deleteTarget.name}"`
        );
      } else {
        if (deleteTarget.type === "category")
          await deleteCategory(deleteTarget.id);
        else if (deleteTarget.type === "platform")
          await deleteCustomPlatform(deleteTarget.id);
        else if (deleteTarget.type === "contentType")
          await deleteCustomContentType(deleteTarget.id);
        else if (deleteTarget.type === "language")
          await deleteCustomLanguage(deleteTarget.id);
        toast.success(`Deleted "${deleteTarget.name}"`);
      }

      setDeleteModalOpen(false);
      setDeleteTarget(null);
      await loadAllTaxonomies();
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete taxonomy item");
    } finally {
      setIsDeleting(false);
    }
  };

  // Search Filter
  const filteredCategories = categories.filter(
    (c) =>
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.slug && c.slug.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const filteredPlatforms = platforms.filter(
    (p) =>
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (p.slug && p.slug.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const filteredContentTypes = contentTypes.filter(
    (ct) =>
      ct.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (ct.slug && ct.slug.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const filteredLanguages = languages.filter(
    (l) =>
      l.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (l.slug && l.slug.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (l.code && l.code.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  return (
    <AdminShell
      title="Taxonomy Management"
      subtitle="Add and organize categories, platforms, content types, and languages."
      icon={FolderTree}
      activeTab="categories"
      actions={
        <AdminActionButton
          variant="secondary"
          icon={Sparkles}
          loading={seeding}
          onClick={handleSeedDefaults}
        >
          {seeding ? "Seeding System..." : "Seed Default Taxonomies"}
        </AdminActionButton>
      }
    >
      {/* Taxonomy Sub-Tabs */}
      <AdminSubTabs
        activeKey={tab}
        onSelect={(next) => {
          setTab(next);
          setDupWarning(null);
        }}
        items={[
          {
            key: "categories",
            label: "Categories",
            count: categories.length,
            icon: FolderTree,
          },
          {
            key: "platforms",
            label: "Platforms",
            count: platforms.length,
            icon: Share2,
          },
          {
            key: "contentTypes",
            label: "Content Types",
            count: contentTypes.length,
            icon: FileText,
          },
          {
            key: "languages",
            label: "Languages",
            count: languages.length,
            icon: Globe,
          },
        ]}
      />

      {/* Search Bar & Concise Auto-Resolve Notice */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-5 relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            placeholder="Search taxonomy by name, slug, or code..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={`${ADMIN_INPUT_CLASS} pl-10`}
          />
        </div>
        <div className="lg:col-span-7">
          <AdminCard compact className="flex items-center gap-2.5 text-xs text-muted-foreground">
            <Wand2 className="w-4 h-4 text-primary shrink-0" />
            <span>
              <strong className="text-foreground font-semibold">
                Auto-Resolve Active:
              </strong>{" "}
              Entering a taxonomy name automatically resolves icons, slugs, brand
              colors, and validation patterns.
            </span>
          </AdminCard>
        </div>
      </div>

      {loading ? (
        <AdminLoadingBox label="Loading taxonomy catalog..." />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Form Module */}
          <AdminCard className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
            {tab === "categories" && (
              <form onSubmit={handleSaveCategory} className="space-y-4">
                <AdminCardTitle
                  icon={FolderTree}
                  title={editingCatId ? "Edit Category" : "Add New Category"}
                  right={
                    editingCatId ? (
                      <AdminActionButton
                        variant="secondary"
                        size="sm"
                        onClick={resetCatForm}
                      >
                        Cancel
                      </AdminActionButton>
                    ) : undefined
                  }
                />

                <AdminField
                  label="Category Name *"
                  rightLabel={
                    <span className="text-xs text-primary flex items-center gap-1 font-medium">
                      <Wand2 className="w-3.5 h-3.5" /> Auto-Resolve
                    </span>
                  }
                >
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="e.g. Photography or AI & Tech"
                      value={catName}
                      onChange={(e) => setCatName(e.target.value)}
                      className={`${ADMIN_INPUT_CLASS} pr-9`}
                    />
                    {isResolving && (
                      <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-primary" />
                    )}
                  </div>
                </AdminField>

                {catName.trim() && (
                  <div className="p-3 bg-muted/40 border border-border rounded-xl space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs uppercase tracking-wide text-muted-foreground font-semibold flex items-center gap-1.5">
                        <Eye className="w-3.5 h-3.5 text-primary" /> Live UI
                        Badge Preview
                      </span>
                      {editingCatId && (
                        <button
                          type="button"
                          onClick={() => handleTriggerAutoResolve("categories")}
                          className="text-xs text-primary hover:underline flex items-center gap-1 font-medium cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Re-resolve
                        </button>
                      )}
                    </div>
                    <div className="pt-0.5 flex items-center gap-2">
                      <TaxonomyBadge
                        type="category"
                        name={catName.trim()}
                        color={catColor}
                        icon={catIcon}
                        size="md"
                      />
                    </div>
                    {!isResolving && (
                      <div className="pt-2 text-xs text-muted-foreground flex flex-wrap gap-3 border-t border-border">
                        <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Icon:{" "}
                          <span className="font-mono">{catIcon}</span>
                        </span>
                        <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Slug:{" "}
                          <span className="font-mono">{catSlug}</span>
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {dupWarning && !editingCatId && (
                  <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive rounded-xl text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{dupWarning}</span>
                  </div>
                )}

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced(!showAdvanced)}
                    className="text-xs text-muted-foreground hover:text-foreground flex items-center justify-between w-full py-1.5 font-semibold cursor-pointer"
                  >
                    <span>Advanced Settings (Optional)</span>
                    {showAdvanced ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>

                  {showAdvanced && (
                    <div className="space-y-3 pt-3 border-t border-border mt-2">
                      <AdminField label="Slug Override">
                        <input
                          type="text"
                          placeholder="e.g. photography"
                          value={catSlug}
                          onChange={(e) => setCatSlug(e.target.value)}
                          className={ADMIN_INPUT_MONO_CLASS}
                        />
                      </AdminField>

                      <AdminField label="Icon Name">
                        <div className="space-y-2">
                          <select
                            value={catIcon}
                            onChange={(e) => setCatIcon(e.target.value)}
                            className={ADMIN_SELECT_CLASS}
                          >
                            <option value="">Choose standard icon...</option>
                            {COMMON_ICON_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            placeholder="Or Lucide icon name (e.g. Camera, Cpu)"
                            value={catIcon}
                            onChange={(e) => setCatIcon(e.target.value)}
                            className={ADMIN_INPUT_CLASS}
                          />
                        </div>
                      </AdminField>

                      <AdminField label="Theme Color">
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={catColor || DEFAULT_TAXONOMY_COLORS.category}
                            onChange={(e) => setCatColor(e.target.value)}
                            className="h-11 w-11 rounded-lg border border-border cursor-pointer bg-background p-1 shrink-0"
                          />
                          <input
                            type="text"
                            value={catColor}
                            onChange={(e) => setCatColor(e.target.value)}
                            placeholder={DEFAULT_TAXONOMY_COLORS.category.toUpperCase()}
                            className={`${ADMIN_INPUT_MONO_CLASS} uppercase`}
                          />
                        </div>
                      </AdminField>

                      <div className="grid grid-cols-2 gap-3">
                        <AdminField label="Display Order">
                          <input
                            type="number"
                            min="1"
                            value={catOrder}
                            onChange={(e) =>
                              setCatOrder(parseInt(e.target.value) || 1)
                            }
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                        <AdminField label="Status">
                          <select
                            value={catStatus}
                            onChange={(e) =>
                              setCatStatus(
                                e.target.value as "active" | "disabled"
                              )
                            }
                            className={ADMIN_SELECT_CLASS}
                          >
                            <option value="active">Active</option>
                            <option value="disabled">Disabled</option>
                          </select>
                        </AdminField>
                      </div>
                    </div>
                  )}
                </div>

                <AdminActionButton
                  type="submit"
                  variant="primary"
                  size="submit"
                  icon={editingCatId ? Check : Plus}
                  disabled={isResolving || (!!dupWarning && !editingCatId)}
                >
                  {editingCatId ? "Update Category" : "Save Category"}
                </AdminActionButton>
              </form>
            )}

            {tab === "platforms" && (
              <form onSubmit={handleSavePlatform} className="space-y-4">
                <AdminCardTitle
                  icon={Share2}
                  title={editingPlatId ? "Edit Platform" : "Add New Platform"}
                  right={
                    editingPlatId ? (
                      <AdminActionButton
                        variant="secondary"
                        size="sm"
                        onClick={resetPlatForm}
                      >
                        Cancel
                      </AdminActionButton>
                    ) : undefined
                  }
                />

                <AdminField
                  label="Platform Name *"
                  rightLabel={
                    <span className="text-xs text-primary flex items-center gap-1 font-medium">
                      <Wand2 className="w-3.5 h-3.5" /> Auto Brand Specs
                    </span>
                  }
                >
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="e.g. Snapchat Groups or Signal"
                      value={platName}
                      onChange={(e) => setPlatName(e.target.value)}
                      className={`${ADMIN_INPUT_CLASS} pr-9`}
                    />
                    {isResolving && (
                      <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-primary" />
                    )}
                  </div>
                </AdminField>

                {platName.trim() && (
                  <div className="p-3 bg-muted/40 border border-border rounded-xl space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs uppercase tracking-wide text-muted-foreground font-semibold flex items-center gap-1.5">
                        <Eye className="w-3.5 h-3.5 text-primary" /> Live UI
                        Badge Preview
                      </span>
                      {editingPlatId && (
                        <button
                          type="button"
                          onClick={() => handleTriggerAutoResolve("platforms")}
                          className="text-xs text-primary hover:underline flex items-center gap-1 font-medium cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Re-resolve Brand
                        </button>
                      )}
                    </div>
                    <div className="pt-0.5 flex items-center gap-2">
                      <TaxonomyBadge
                        type="platform"
                        name={platName.trim()}
                        color={platColor}
                        icon={platIcon}
                        size="md"
                      />
                    </div>
                    {!isResolving && (
                      <div className="pt-2 text-xs text-muted-foreground space-y-1 border-t border-border">
                        <div className="flex flex-wrap gap-3">
                          <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Icon:{" "}
                            <span className="font-mono">
                              {platIcon || "Official SVG Logo"}
                            </span>
                          </span>
                          <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Color:{" "}
                            <span className="font-mono">{platColor}</span>
                          </span>
                        </div>
                        {platHelpText && (
                          <p className="text-xs text-foreground/80 truncate">
                            Help: {platHelpText}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {dupWarning && !editingPlatId && (
                  <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive rounded-xl text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{dupWarning}</span>
                  </div>
                )}

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced(!showAdvanced)}
                    className="text-xs text-muted-foreground hover:text-foreground flex items-center justify-between w-full py-1.5 font-semibold cursor-pointer"
                  >
                    <span>Advanced Settings (Optional)</span>
                    {showAdvanced ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>

                  {showAdvanced && (
                    <div className="space-y-3 pt-3 border-t border-border mt-2">
                      <AdminField label="Slug">
                        <input
                          type="text"
                          placeholder="e.g. snapchat-groups"
                          value={platSlug}
                          onChange={(e) => setPlatSlug(e.target.value)}
                          className={ADMIN_INPUT_MONO_CLASS}
                        />
                      </AdminField>

                      <AdminField label="Custom Icon Identifier">
                        <input
                          type="text"
                          placeholder="e.g. snapchat, Share2, MessageSquare"
                          value={platIcon}
                          onChange={(e) => setPlatIcon(e.target.value)}
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>

                      <AdminField label="Theme Color">
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={platColor || DEFAULT_TAXONOMY_COLORS.platform}
                            onChange={(e) => setPlatColor(e.target.value)}
                            className="h-11 w-11 rounded-lg border border-border cursor-pointer bg-background p-1 shrink-0"
                          />
                          <input
                            type="text"
                            value={platColor}
                            onChange={(e) => setPlatColor(e.target.value)}
                            placeholder={DEFAULT_TAXONOMY_COLORS.platform.toUpperCase()}
                            className={`${ADMIN_INPUT_MONO_CLASS} uppercase`}
                          />
                        </div>
                      </AdminField>

                      <AdminField label="Invite URL Validation Regex">
                        <input
                          type="text"
                          placeholder="e.g. ^https?:\/\/(snapchat\.com)\/.+"
                          value={platInvitePattern}
                          onChange={(e) => setPlatInvitePattern(e.target.value)}
                          className={ADMIN_INPUT_MONO_CLASS}
                        />
                      </AdminField>

                      <AdminField label="Submission Help Text">
                        <input
                          type="text"
                          placeholder="e.g. Enter a valid Snapchat group invite link."
                          value={platHelpText}
                          onChange={(e) => setPlatHelpText(e.target.value)}
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>

                      <div className="grid grid-cols-2 gap-3">
                        <AdminField label="Display Order">
                          <input
                            type="number"
                            min="1"
                            value={platOrder}
                            onChange={(e) =>
                              setPlatOrder(parseInt(e.target.value) || 1)
                            }
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                        <AdminField label="Status">
                          <select
                            value={platStatus}
                            onChange={(e) =>
                              setPlatStatus(
                                e.target.value as "active" | "disabled"
                              )
                            }
                            className={ADMIN_SELECT_CLASS}
                          >
                            <option value="active">Active</option>
                            <option value="disabled">Disabled</option>
                          </select>
                        </AdminField>
                      </div>
                    </div>
                  )}
                </div>

                <AdminActionButton
                  type="submit"
                  variant="primary"
                  size="submit"
                  icon={editingPlatId ? Check : Plus}
                  disabled={isResolving || (!!dupWarning && !editingPlatId)}
                >
                  {editingPlatId ? "Update Platform" : "Save Platform"}
                </AdminActionButton>
              </form>
            )}

            {tab === "contentTypes" && (
              <form onSubmit={handleSaveContentType} className="space-y-4">
                <AdminCardTitle
                  icon={FileText}
                  title={editingCtId ? "Edit Content Type" : "Add New Content Type"}
                  right={
                    editingCtId ? (
                      <AdminActionButton
                        variant="secondary"
                        size="sm"
                        onClick={resetCtForm}
                      >
                        Cancel
                      </AdminActionButton>
                    ) : undefined
                  }
                />

                <AdminField
                  label="Content Type Name *"
                  rightLabel={
                    <span className="text-xs text-primary flex items-center gap-1 font-medium">
                      <Wand2 className="w-3.5 h-3.5" /> Auto Semantic Specs
                    </span>
                  }
                >
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="e.g. Masterclass & Webinars"
                      value={ctName}
                      onChange={(e) => setCtName(e.target.value)}
                      className={`${ADMIN_INPUT_CLASS} pr-9`}
                    />
                    {isResolving && (
                      <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-primary" />
                    )}
                  </div>
                </AdminField>

                {ctName.trim() && (
                  <div className="p-3 bg-muted/40 border border-border rounded-xl space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs uppercase tracking-wide text-muted-foreground font-semibold flex items-center gap-1.5">
                        <Eye className="w-3.5 h-3.5 text-primary" /> Live UI
                        Badge Preview
                      </span>
                      {editingCtId && (
                        <button
                          type="button"
                          onClick={() =>
                            handleTriggerAutoResolve("contentTypes")
                          }
                          className="text-xs text-primary hover:underline flex items-center gap-1 font-medium cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Re-resolve
                        </button>
                      )}
                    </div>
                    <div className="pt-0.5 flex items-center gap-2">
                      <TaxonomyBadge
                        type="contentType"
                        name={ctName.trim()}
                        color={ctColor}
                        icon={ctIcon}
                        size="md"
                      />
                    </div>
                    {!isResolving && (
                      <div className="pt-2 text-xs text-muted-foreground flex flex-wrap gap-3 border-t border-border">
                        <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Icon:{" "}
                          <span className="font-mono">{ctIcon}</span>
                        </span>
                        <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Slug:{" "}
                          <span className="font-mono">{ctSlug}</span>
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {dupWarning && !editingCtId && (
                  <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive rounded-xl text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{dupWarning}</span>
                  </div>
                )}

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced(!showAdvanced)}
                    className="text-xs text-muted-foreground hover:text-foreground flex items-center justify-between w-full py-1.5 font-semibold cursor-pointer"
                  >
                    <span>Advanced Settings (Optional)</span>
                    {showAdvanced ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>

                  {showAdvanced && (
                    <div className="space-y-3 pt-3 border-t border-border mt-2">
                      <AdminField label="Slug">
                        <input
                          type="text"
                          placeholder="e.g. masterclass-webinars"
                          value={ctSlug}
                          onChange={(e) => setCtSlug(e.target.value)}
                          className={ADMIN_INPUT_MONO_CLASS}
                        />
                      </AdminField>

                      <AdminField label="Icon Name">
                        <input
                          type="text"
                          placeholder="e.g. GraduationCap, BookOpen, MessageCircle"
                          value={ctIcon}
                          onChange={(e) => setCtIcon(e.target.value)}
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>

                      <AdminField label="Theme Color">
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={ctColor || DEFAULT_TAXONOMY_COLORS.contentType}
                            onChange={(e) => setCtColor(e.target.value)}
                            className="h-11 w-11 rounded-lg border border-border cursor-pointer bg-background p-1 shrink-0"
                          />
                          <input
                            type="text"
                            value={ctColor}
                            onChange={(e) => setCtColor(e.target.value)}
                            placeholder={DEFAULT_TAXONOMY_COLORS.contentType.toUpperCase()}
                            className={`${ADMIN_INPUT_MONO_CLASS} uppercase`}
                          />
                        </div>
                      </AdminField>

                      <AdminField label="Category Link (Optional)">
                        <select
                          value={ctCategory}
                          onChange={(e) => setCtCategory(e.target.value)}
                          className={ADMIN_SELECT_CLASS}
                        >
                          <option value="">
                            Global (Applies to all categories)
                          </option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </AdminField>

                      <div className="grid grid-cols-2 gap-3">
                        <AdminField label="Display Order">
                          <input
                            type="number"
                            min="1"
                            value={ctOrder}
                            onChange={(e) =>
                              setCtOrder(parseInt(e.target.value) || 1)
                            }
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                        <AdminField label="Status">
                          <select
                            value={ctStatus}
                            onChange={(e) =>
                              setCtStatus(
                                e.target.value as "active" | "disabled"
                              )
                            }
                            className={ADMIN_SELECT_CLASS}
                          >
                            <option value="active">Active</option>
                            <option value="disabled">Disabled</option>
                          </select>
                        </AdminField>
                      </div>
                    </div>
                  )}
                </div>

                <AdminActionButton
                  type="submit"
                  variant="primary"
                  size="submit"
                  icon={editingCtId ? Check : Plus}
                  disabled={isResolving || (!!dupWarning && !editingCtId)}
                >
                  {editingCtId ? "Update Content Type" : "Save Content Type"}
                </AdminActionButton>
              </form>
            )}

            {tab === "languages" && (
              <form onSubmit={handleSaveLanguage} className="space-y-4">
                <AdminCardTitle
                  icon={Globe}
                  title={editingLangId ? "Edit Language" : "Add New Language"}
                  right={
                    editingLangId ? (
                      <AdminActionButton
                        variant="secondary"
                        size="sm"
                        onClick={resetLangForm}
                      >
                        Cancel
                      </AdminActionButton>
                    ) : undefined
                  }
                />

                <AdminField
                  label="Language Name *"
                  rightLabel={
                    <span className="text-xs text-primary flex items-center gap-1 font-medium">
                      <Wand2 className="w-3.5 h-3.5" /> Auto ISO &amp; Specs
                    </span>
                  }
                >
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="e.g. French, Spanish, Hindi"
                      value={langName}
                      onChange={(e) => setLangName(e.target.value)}
                      className={`${ADMIN_INPUT_CLASS} pr-9`}
                    />
                    {isResolving && (
                      <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-primary" />
                    )}
                  </div>
                </AdminField>

                {langName.trim() && (
                  <div className="p-3 bg-muted/40 border border-border rounded-xl space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs uppercase tracking-wide text-muted-foreground font-semibold flex items-center gap-1.5">
                        <Eye className="w-3.5 h-3.5 text-primary" /> Live UI
                        Badge Preview
                      </span>
                      {editingLangId && (
                        <button
                          type="button"
                          onClick={() => handleTriggerAutoResolve("languages")}
                          className="text-xs text-primary hover:underline flex items-center gap-1 font-medium cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Re-resolve
                        </button>
                      )}
                    </div>
                    <div className="pt-0.5 flex items-center gap-2 flex-wrap">
                      <TaxonomyBadge
                        type="language"
                        name={langName.trim()}
                        color={langColor}
                        icon={langIcon}
                        size="md"
                      />
                      {langCode && (
                        <AdminBadge variant="primary" className="font-mono">
                          ISO: {langCode}
                        </AdminBadge>
                      )}
                    </div>
                    {!isResolving && (
                      <div className="pt-2 text-xs text-muted-foreground flex flex-wrap gap-3 border-t border-border">
                        <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Icon:{" "}
                          <span className="font-mono">{langIcon}</span>
                        </span>
                        <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Slug:{" "}
                          <span className="font-mono">{langSlug}</span>
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {dupWarning && !editingLangId && (
                  <div className="p-3 bg-destructive/10 border border-destructive/20 text-destructive rounded-xl text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{dupWarning}</span>
                  </div>
                )}

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced(!showAdvanced)}
                    className="text-xs text-muted-foreground hover:text-foreground flex items-center justify-between w-full py-1.5 font-semibold cursor-pointer"
                  >
                    <span>Advanced Settings (Optional)</span>
                    {showAdvanced ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>

                  {showAdvanced && (
                    <div className="space-y-3 pt-3 border-t border-border mt-2">
                      <div className="grid grid-cols-2 gap-3">
                        <AdminField label="Slug">
                          <input
                            type="text"
                            placeholder="e.g. french"
                            value={langSlug}
                            onChange={(e) => setLangSlug(e.target.value)}
                            className={ADMIN_INPUT_MONO_CLASS}
                          />
                        </AdminField>
                        <AdminField label="ISO Code">
                          <input
                            type="text"
                            placeholder="e.g. fr"
                            value={langCode}
                            onChange={(e) => setLangCode(e.target.value)}
                            className={`${ADMIN_INPUT_MONO_CLASS} uppercase`}
                          />
                        </AdminField>
                      </div>

                      <AdminField label="Icon Name">
                        <input
                          type="text"
                          placeholder="e.g. Globe, Languages"
                          value={langIcon}
                          onChange={(e) => setLangIcon(e.target.value)}
                          className={ADMIN_INPUT_CLASS}
                        />
                      </AdminField>

                      <AdminField label="Theme Color">
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={langColor || DEFAULT_TAXONOMY_COLORS.language}
                            onChange={(e) => setLangColor(e.target.value)}
                            className="h-11 w-11 rounded-lg border border-border cursor-pointer bg-background p-1 shrink-0"
                          />
                          <input
                            type="text"
                            value={langColor}
                            onChange={(e) => setLangColor(e.target.value)}
                            placeholder={DEFAULT_TAXONOMY_COLORS.language.toUpperCase()}
                            className={`${ADMIN_INPUT_MONO_CLASS} uppercase`}
                          />
                        </div>
                      </AdminField>

                      <div className="grid grid-cols-2 gap-3">
                        <AdminField label="Display Order">
                          <input
                            type="number"
                            min="1"
                            value={langOrder}
                            onChange={(e) =>
                              setLangOrder(parseInt(e.target.value) || 1)
                            }
                            className={ADMIN_INPUT_CLASS}
                          />
                        </AdminField>
                        <AdminField label="Status">
                          <select
                            value={langStatus}
                            onChange={(e) =>
                              setLangStatus(
                                e.target.value as "active" | "disabled"
                              )
                            }
                            className={ADMIN_SELECT_CLASS}
                          >
                            <option value="active">Active</option>
                            <option value="disabled">Disabled</option>
                          </select>
                        </AdminField>
                      </div>
                    </div>
                  )}
                </div>

                <AdminActionButton
                  type="submit"
                  variant="primary"
                  size="submit"
                  icon={editingLangId ? Check : Plus}
                  disabled={isResolving || (!!dupWarning && !editingLangId)}
                >
                  {editingLangId ? "Update Language" : "Save Language"}
                </AdminActionButton>
              </form>
            )}
          </AdminCard>

          {/* Right: Catalog Module */}
          <div className="lg:col-span-8">
            {tab === "categories" && (
              <AdminCard>
                <AdminCardTitle
                  icon={FolderTree}
                  title={`Category Catalog (${filteredCategories.length})`}
                  helper="Disabled items are hidden from submission forms and public filters."
                />

                {filteredCategories.length === 0 ? (
                  <AdminEmptyState
                    icon={FolderTree}
                    message="No categories found matching your search."
                  />
                ) : (
                  <div className="space-y-3">
                    {filteredCategories.map((c) => {
                      const isDisabled =
                        c.status === "disabled" || c.enabled === false;
                      const visual = getTaxonomyVisual(
                        "category",
                        c.name,
                        c.color || c.themeColor,
                        c.icon
                      );
                      return (
                        <AdminRow key={c.id} dimmed={isDisabled}>
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <TaxonomyBadge
                              type="category"
                              name={c.name}
                              color={c.color || c.themeColor}
                              icon={c.icon}
                              size="lg"
                            />
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-mono bg-muted border border-border px-2 py-0.5 rounded text-muted-foreground">
                                  {c.slug || slugify(c.name)}
                                </span>
                                <AdminBadge
                                  variant={isDisabled ? "warning" : "success"}
                                >
                                  {isDisabled ? "Disabled" : "Active"}
                                </AdminBadge>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                <span>Order: #{c.displayOrder ?? 1}</span>
                                <span>•</span>
                                <span>
                                  Icon:{" "}
                                  <span className="font-mono text-foreground">
                                    {c.icon || visual.iconName}
                                  </span>
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <AdminActionButton
                              variant={
                                isDisabled ? "success-ghost" : "warning-ghost"
                              }
                              size="icon"
                              icon={Power}
                              onClick={() => toggleCategoryStatus(c)}
                              title={
                                isDisabled
                                  ? "Enable Category"
                                  : "Disable Category"
                              }
                              aria-label={
                                isDisabled
                                  ? `Enable ${c.name}`
                                  : `Disable ${c.name}`
                              }
                            />
                            <AdminActionButton
                              variant="secondary"
                              size="icon"
                              icon={Edit2}
                              onClick={() => startEditCategory(c)}
                              title="Edit Category"
                              aria-label={`Edit ${c.name}`}
                            />
                            <AdminActionButton
                              variant="danger-ghost"
                              size="icon"
                              icon={Trash2}
                              onClick={() => openDeleteModal("category", c)}
                              title="Delete Category"
                              aria-label={`Delete ${c.name}`}
                            />
                          </div>
                        </AdminRow>
                      );
                    })}
                  </div>
                )}
              </AdminCard>
            )}

            {tab === "platforms" && (
              <AdminCard>
                <AdminCardTitle
                  icon={Share2}
                  title={`Platform Catalog (${filteredPlatforms.length})`}
                  helper="Brand icons and invite link validation regex patterns."
                />

                {filteredPlatforms.length === 0 ? (
                  <AdminEmptyState
                    icon={Share2}
                    message="No platforms found matching your search."
                  />
                ) : (
                  <div className="space-y-3">
                    {filteredPlatforms.map((p) => {
                      const isDisabled =
                        p.status === "disabled" || p.enabled === false;
                      return (
                        <AdminRow key={p.id} dimmed={isDisabled}>
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <TaxonomyBadge
                              type="platform"
                              name={p.name}
                              color={p.color || p.themeColor}
                              icon={p.icon}
                              size="lg"
                            />
                            <div className="min-w-0 space-y-1 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-mono bg-muted border border-border px-2 py-0.5 rounded text-muted-foreground">
                                  {p.slug || slugify(p.name)}
                                </span>
                                <AdminBadge
                                  variant={isDisabled ? "warning" : "success"}
                                >
                                  {isDisabled ? "Disabled" : "Active"}
                                </AdminBadge>
                              </div>
                              <div className="text-xs text-muted-foreground space-y-0.5">
                                <p>Order: #{p.displayOrder ?? p.order ?? 1}</p>
                                {p.invitePattern && (
                                  <p className="font-mono text-primary truncate">
                                    Regex: {p.invitePattern}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <AdminActionButton
                              variant={
                                isDisabled ? "success-ghost" : "warning-ghost"
                              }
                              size="icon"
                              icon={Power}
                              onClick={() => togglePlatformStatus(p)}
                              title={
                                isDisabled
                                  ? "Enable Platform"
                                  : "Disable Platform"
                              }
                              aria-label={
                                isDisabled
                                  ? `Enable ${p.name}`
                                  : `Disable ${p.name}`
                              }
                            />
                            <AdminActionButton
                              variant="secondary"
                              size="icon"
                              icon={Edit2}
                              onClick={() => startEditPlatform(p)}
                              title="Edit Platform"
                              aria-label={`Edit ${p.name}`}
                            />
                            <AdminActionButton
                              variant="danger-ghost"
                              size="icon"
                              icon={Trash2}
                              onClick={() => openDeleteModal("platform", p)}
                              title="Delete Platform"
                              aria-label={`Delete ${p.name}`}
                            />
                          </div>
                        </AdminRow>
                      );
                    })}
                  </div>
                )}
              </AdminCard>
            )}

            {tab === "contentTypes" && (
              <AdminCard>
                <AdminCardTitle
                  icon={FileText}
                  title={`Content Types (${filteredContentTypes.length})`}
                  helper="Disabled items are hidden from submission forms and public filters."
                />

                {filteredContentTypes.length === 0 ? (
                  <AdminEmptyState
                    icon={FileText}
                    message="No content types found matching your search."
                  />
                ) : (
                  <div className="space-y-3">
                    {filteredContentTypes.map((ct) => {
                      const isDisabled =
                        ct.status === "disabled" || ct.enabled === false;
                      const linkedCat = categories.find(
                        (c) => c.id === ct.categoryId
                      );
                      return (
                        <AdminRow key={ct.id} dimmed={isDisabled}>
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <TaxonomyBadge
                              type="contentType"
                              name={ct.name}
                              color={ct.color || ct.themeColor}
                              icon={ct.icon}
                              size="lg"
                            />
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-xs font-mono bg-muted border border-border px-2 py-0.5 rounded text-muted-foreground">
                                  {ct.slug || slugify(ct.name)}
                                </span>
                                <AdminBadge
                                  variant={isDisabled ? "warning" : "success"}
                                >
                                  {isDisabled ? "Disabled" : "Active"}
                                </AdminBadge>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                <span>
                                  Order: #{ct.displayOrder ?? ct.order ?? 1}
                                </span>
                                {linkedCat && (
                                  <>
                                    <span>•</span>
                                    <span className="text-primary font-medium">
                                      Linked Category: {linkedCat.name}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <AdminActionButton
                              variant={
                                isDisabled ? "success-ghost" : "warning-ghost"
                              }
                              size="icon"
                              icon={Power}
                              onClick={() => toggleContentTypeStatus(ct)}
                              title={
                                isDisabled
                                  ? "Enable Content Type"
                                  : "Disable Content Type"
                              }
                              aria-label={
                                isDisabled
                                  ? `Enable ${ct.name}`
                                  : `Disable ${ct.name}`
                              }
                            />
                            <AdminActionButton
                              variant="secondary"
                              size="icon"
                              icon={Edit2}
                              onClick={() => startEditContentType(ct)}
                              title="Edit Content Type"
                              aria-label={`Edit ${ct.name}`}
                            />
                            <AdminActionButton
                              variant="danger-ghost"
                              size="icon"
                              icon={Trash2}
                              onClick={() => openDeleteModal("contentType", ct)}
                              title="Delete Content Type"
                              aria-label={`Delete ${ct.name}`}
                            />
                          </div>
                        </AdminRow>
                      );
                    })}
                  </div>
                )}
              </AdminCard>
            )}

            {tab === "languages" && (
              <AdminCard>
                <AdminCardTitle
                  icon={Globe}
                  title={`Languages (${filteredLanguages.length})`}
                  helper="Manage supported languages and ISO codes across directory filters."
                />

                {filteredLanguages.length === 0 ? (
                  <AdminEmptyState
                    icon={Globe}
                    message="No languages found matching your search."
                  />
                ) : (
                  <div className="space-y-3">
                    {filteredLanguages.map((l) => {
                      const isDisabled =
                        l.status === "disabled" || l.enabled === false;
                      return (
                        <AdminRow key={l.id} dimmed={isDisabled}>
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <TaxonomyBadge
                              type="language"
                              name={l.name}
                              color={l.color || l.themeColor}
                              icon={l.icon}
                              size="lg"
                            />
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                {l.code && (
                                  <AdminBadge
                                    variant="primary"
                                    className="font-mono"
                                  >
                                    {l.code}
                                  </AdminBadge>
                                )}
                                <span className="text-xs font-mono bg-muted border border-border px-2 py-0.5 rounded text-muted-foreground">
                                  {l.slug || slugify(l.name)}
                                </span>
                                <AdminBadge
                                  variant={isDisabled ? "warning" : "success"}
                                >
                                  {isDisabled ? "Disabled" : "Active"}
                                </AdminBadge>
                              </div>
                              <div className="text-xs text-muted-foreground">
                                Order: #{l.displayOrder ?? l.order ?? 1}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <AdminActionButton
                              variant={
                                isDisabled ? "success-ghost" : "warning-ghost"
                              }
                              size="icon"
                              icon={Power}
                              onClick={() => toggleLanguageStatus(l)}
                              title={
                                isDisabled
                                  ? "Enable Language"
                                  : "Disable Language"
                              }
                              aria-label={
                                isDisabled
                                  ? `Enable ${l.name}`
                                  : `Disable ${l.name}`
                              }
                            />
                            <AdminActionButton
                              variant="secondary"
                              size="icon"
                              icon={Edit2}
                              onClick={() => startEditLanguage(l)}
                              title="Edit Language"
                              aria-label={`Edit ${l.name}`}
                            />
                            <AdminActionButton
                              variant="danger-ghost"
                              size="icon"
                              icon={Trash2}
                              onClick={() => openDeleteModal("language", l)}
                              title="Delete Language"
                              aria-label={`Delete ${l.name}`}
                            />
                          </div>
                        </AdminRow>
                      );
                    })}
                  </div>
                )}
              </AdminCard>
            )}
          </div>
        </div>
      )}

      {/* Safe Delete / Reassign Modal */}
      <AdminModal
        open={Boolean(deleteModalOpen && deleteTarget)}
        onClose={() => setDeleteModalOpen(false)}
        title={deleteTarget ? `Delete ${deleteTarget.type}?` : "Delete Taxonomy"}
        icon={AlertTriangle}
        maxWidthClass="max-w-lg"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              ID: <span className="font-mono text-foreground">{deleteTarget.id}</span>
            </p>

            {deleteUsageCount > 0 ? (
              <div className="space-y-3 bg-amber-500/10 border border-amber-500/20 p-4 rounded-xl text-xs text-amber-800 dark:text-amber-200">
                <div className="font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Warning: In Use by {deleteUsageCount} Community/Communities
                </div>
                <p>
                  Deleting{" "}
                  <strong className="text-foreground">{deleteTarget.name}</strong>{" "}
                  will leave existing communities without a taxonomy association.
                </p>
                {sampleGroups.length > 0 && (
                  <div>
                    <span className="font-semibold text-foreground">
                      Sample Communities:
                    </span>
                    <ul className="list-disc list-inside mt-1 space-y-0.5 text-foreground/80">
                      {sampleGroups.map((g) => (
                        <li key={g.id} className="truncate">
                          {g.name}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="pt-2 border-t border-amber-500/20 space-y-1.5">
                  <AdminField
                    label={`Reassign all ${deleteUsageCount} communities to:`}
                  >
                    <select
                      value={reassignTargetId}
                      onChange={(e) => {
                        setReassignTargetId(e.target.value);
                        const selected =
                          deleteTarget.type === "category"
                            ? categories.find((c) => c.id === e.target.value)
                                ?.name
                            : deleteTarget.type === "platform"
                            ? platforms.find((p) => p.id === e.target.value)
                                ?.name
                            : deleteTarget.type === "contentType"
                            ? contentTypes.find((ct) => ct.id === e.target.value)
                                ?.name
                            : languages.find((l) => l.id === e.target.value)
                                ?.name;
                        if (selected) setReassignTargetName(selected);
                      }}
                      className={ADMIN_SELECT_CLASS}
                    >
                      <option value="">Select replacement...</option>
                      {deleteTarget.type === "category" &&
                        categories
                          .filter((c) => c.id !== deleteTarget.id)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                      {deleteTarget.type === "platform" &&
                        platforms
                          .filter((p) => p.id !== deleteTarget.id)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      {deleteTarget.type === "contentType" &&
                        contentTypes
                          .filter((ct) => ct.id !== deleteTarget.id)
                          .map((ct) => (
                            <option key={ct.id} value={ct.id}>
                              {ct.name}
                            </option>
                          ))}
                      {deleteTarget.type === "language" &&
                        languages
                          .filter((l) => l.id !== deleteTarget.id)
                          .map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                    </select>
                  </AdminField>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                This item is currently not used by any community. Safe to delete
                immediately.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <AdminActionButton
                variant="secondary"
                onClick={() => setDeleteModalOpen(false)}
              >
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant="danger"
                loading={isDeleting}
                onClick={handleConfirmDeleteOrReassign}
              >
                {deleteUsageCount > 0 ? "Reassign & Delete" : "Confirm Delete"}
              </AdminActionButton>
            </div>
          </div>
        )}
      </AdminModal>
    </AdminShell>
  );
}
