import { useState, useEffect } from "react";
import { Link } from "wouter";
import {
  getAllGroupsAdmin,
  getAllUsers,
  approveGroup,
  rejectGroup,
  requestGroupChanges,
  deleteGroup,
  toggleGroupHide,
  toggleGroupPin,
  toggleGroupFeature,
  updateGroupInviteLink,
  updateGroup,
  bulkApproveGroups,
  bulkRejectGroups,
  bulkDeleteGroups,
  bulkHideGroups,
  bulkFeatureGroups,
  getUserProfile,
  getUserGroups,
  blockSubmissionEmailAdmin,
  runAdminGroupOwnershipMigration,
  type GroupOwnershipMigrationResponse,
} from "@/lib/firestore";
import {
  parseAndValidateTags,
  getLiveTagStats,
  getGroupLimits,
  isSubmissionEmailBlocked,
  normalizeLegacyTagsArray,
  trimTagsInputToMax,
  MAX_TAG_LENGTH,
  MIN_GROUP_DESCRIPTION_LENGTH,
  MIGRATE_OWNERSHIP_CONFIRMATION_PHRASE,
} from "@/lib/group-validation";
import { formatIndianNumber } from "@/lib/format";
import {
  DEFAULT_ADMIN_PAGE_SIZE,
  formatSerialNumber,
  paginateItems,
} from "@/lib/counting";
import { validateInviteLink, formatIndianMobileDisplay } from "@/lib/utils";
import { escapeCsvCell } from "@/lib/csv";
import { resolvePersonFromMaps, type PersonRecordLike } from "@/lib/person-resolver";
import {
  deleteMediaFromCloudinary,
  uploadMediaToCloudinary,
  validateImageFile,
} from "@/lib/cloudinary";
import { formatLocation, isLocationOptionDisabled } from "@/lib/location-utils";
import type { Group, GroupStatus, UserProfile } from "@/lib/types";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { useTaxonomy } from "@/contexts/TaxonomyContext";
import { useLocation as useAppLocation } from "@/contexts/LocationContext";
import { AdminShell } from "@/components/admin/AdminShell";
import { AdminRowActions } from "@/components/admin/AdminRowActions";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  AdminActionButton,
  AdminCard,
  AdminFilterPills,
  AdminRow,
  AdminBadge,
  AdminField,
  AdminModal,
  AdminEmptyState,
  AdminLoadingBox,
  AdminPagination,
  ADMIN_INPUT_CLASS,
  ADMIN_INPUT_MONO_CLASS,
  ADMIN_TEXTAREA_CLASS,
  ADMIN_SELECT_CLASS,
} from "@/components/admin/AdminConsoleUI";
import { PlatformIcon } from "@/components/platform-icon";
import { CategoryIcon } from "@/components/category-icon";
import { toast } from "sonner";
import {
  CheckCircle2,
  XCircle,
  Trash2,
  Search,
  Filter,
  Eye,
  Star,
  Pin,
  EyeOff,
  Edit3,
  MessageSquare,
  CheckSquare,
  Square,
  ShieldCheck,
  AlertCircle,
  User,
  Mail,
  Phone,
  Shield,
  MapPin,
  BadgeCheck,
  Download,
  Ban,
  Copy,
  Check,
  UploadCloud,
} from "lucide-react";

type FilterTab =
  | "all"
  | "pending"
  | "approved"
  | "rejected"
  | "visitor"
  | "featured"
  | "hidden"
  | "inactive";

function isVisitorSubmission(g: Group): boolean {
  return g.submitterType === "visitor" || !g.submittedBy;
}

export default function AdminGroups() {
  const { settings, refreshSettings } = useSiteSettings();
  const groupLimits = getGroupLimits(settings);
  const {
    activeCategories: categories,
    activePlatforms: platforms,
    activeContentTypes: contentTypes,
    activeLanguages: languages,
  } = useTaxonomy();
  const { states, getDistrictsForState, getCitiesForDistrict } = useAppLocation();
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);

  const [filter, setFilter] = useState<FilterTab>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [filter, search]);

  // Bulk confirmation modal state
  type BulkActionType = "approve" | "reject" | "delete" | "hide" | "unhide" | "feature" | "unfeature" | null;
  const [bulkModalAction, setBulkModalAction] = useState<BulkActionType>(null);
  const [bulkReasonInput, setBulkReasonInput] = useState("");
  const [isProcessingBulk, setIsProcessingBulk] = useState(false);

  // Legacy ownership migration modal state (dry-run -> apply)
  const [migrationOpen, setMigrationOpen] = useState(false);
  const [migrationBusy, setMigrationBusy] = useState(false);
  const [migrationPhrase, setMigrationPhrase] = useState("");
  const [migrationResult, setMigrationResult] = useState<GroupOwnershipMigrationResponse | null>(null);

  const handleRunOwnershipMigration = async (mode: "dry-run" | "apply") => {
    setMigrationBusy(true);
    try {
      const res = await runAdminGroupOwnershipMigration({
        mode,
        ...(mode === "apply" ? { confirmationPhrase: migrationPhrase.trim() } : {}),
      });
      setMigrationResult(res);
      if (!res.success) {
        toast.error(res.error || "Ownership migration failed.");
      } else if (mode === "dry-run") {
        toast.success(`Dry run complete: ${formatIndianNumber(res.groupsNeedingMigration || 0)} group(s) need migration.`);
      } else {
        toast.success(`Migrated ${formatIndianNumber(res.migratedCount || 0)} group(s).`);
        setMigrationPhrase("");
      }
    } catch (err: any) {
      toast.error(err?.message || "Ownership migration request failed.");
    } finally {
      setMigrationBusy(false);
    }
  };

  // Single moderation reason modal state (Reject, Hide, Delete)
  const [moderationPrompt, setModerationPrompt] = useState<{
    action: "reject" | "hide" | "delete";
    group: Group;
  } | null>(null);
  const [moderationReasonInput, setModerationReasonInput] = useState("");

  // Modals state
  const [editGroup, setEditGroup] = useState<Group | null>(null);
  const [editOriginalLogo, setEditOriginalLogo] = useState<string>("");
  const [editLogoFile, setEditLogoFile] = useState<File | null>(null);
  const [editLogoPreview, setEditLogoPreview] = useState<string>("");
  const [editTagsInput, setEditTagsInput] = useState("");
  const [editInitialTagCount, setEditInitialTagCount] = useState(0);
  const [viewGroup, setViewGroup] = useState<Group | null>(null);
  const [changesGroup, setChangesGroup] = useState<Group | null>(null);
  const [changesMsg, setChangesMsg] = useState("");

  const GROUP_MODERATION_PRESETS = [
    "Broken or expired invite link",
    "Spam or promotional solicitation",
    "Violation of LinkCloud guidelines",
    "Duplicate community listing",
    "Misleading or inaccurate description",
  ];

  // Submitter inspector & visitor email moderation state
  const [inspectSubmitterUid, setInspectSubmitterUid] = useState<string | null>(null);
  const [submitterProfile, setSubmitterProfile] = useState<UserProfile | null>(null);
  const [submitterHistory, setSubmitterHistory] = useState<Group[]>([]);
  const [submitterLoading, setSubmitterLoading] = useState(false);
  const [blockEmailTarget, setBlockEmailTarget] = useState<string | null>(null);
  const [blockingEmail, setBlockingEmail] = useState(false);
  const [copiedEmailKey, setCopiedEmailKey] = useState<string | null>(null);

  const handleCopyEmail = async (email: string, key: string) => {
    const clean = (email || "").trim();
    if (!clean) return;
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedEmailKey(key);
      toast.success(`Copied ${clean}`);
      setTimeout(() => {
        setCopiedEmailKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      toast.error("Could not copy email to clipboard");
    }
  };

  const handleConfirmBlockEmail = async () => {
    if (!blockEmailTarget) return;
    setBlockingEmail(true);
    try {
      await blockSubmissionEmailAdmin(
        blockEmailTarget,
        settings.blockedSubmissionEmails || []
      );
      await refreshSettings();
      toast.success(`Blocked "${blockEmailTarget}" from future public submissions.`);
      setBlockEmailTarget(null);
    } catch (err: any) {
      toast.error(err?.message || "Failed to block submission email");
    } finally {
      setBlockingEmail(false);
    }
  };

  const handleInspectSubmitter = async (uid: string) => {
    if (!uid) return;
    setInspectSubmitterUid(uid);
    setSubmitterLoading(true);
    try {
      const [prof, history] = await Promise.all([
        getUserProfile(uid),
        getUserGroups(uid),
      ]);
      setSubmitterProfile(prof);
      setSubmitterHistory(history);
    } catch {
      toast.error("Failed to load submitter details");
    } finally {
      setSubmitterLoading(false);
    }
  };

  const [usersByUid, setUsersByUid] = useState<Map<string, PersonRecordLike>>(() => new Map());

  const loadGroups = async () => {
    setLoading(true);
    try {
      const [data, allUsers] = await Promise.all([
        getAllGroupsAdmin(),
        getAllUsers().catch(() => [] as UserProfile[]),
      ]);
      setGroups(data);
      const map = new Map<string, PersonRecordLike>();
      for (const u of allUsers) {
        const key = String(u.uid || (u as any).id || "").trim();
        if (key) map.set(key, u);
      }
      setUsersByUid(map);
    } catch {
      toast.error("Failed to load groups for webmaster dashboard");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGroups();
  }, []);

  // Selection handlers
  const toggleSelectAll = () => {
    if (selectedIds.length === filtered.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((g) => g.id));
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Export CSV
  const handleExportCSV = () => {
    if (filtered.length === 0) {
      toast.info("No group records to export.");
      return;
    }

    const headers = [
      "Group ID",
      "Title",
      "Platform",
      "Category",
      "State",
      "District",
      "City",
      "Status",
      "Featured",
      "Hidden",
      "Submitter Name",
      "Submitter Email",
      "Join URL",
      "Created At",
    ];

    const rows = filtered.map((g) => {
      const resolvedSubmitter = resolvePersonFromMaps({
        uid: g.submittedBy,
        isVisitor: isVisitorSubmission(g),
        fallbackName: (g as any).submittedByName || (g as any).submitterName,
        fallbackEmail: (g as any).submittedByEmail || (g as any).submitterEmail,
        usersByUid,
        viewerIsWebmaster: true,
      });
      return [
        escapeCsvCell(g.id),
        escapeCsvCell(g.name || ""),
        escapeCsvCell(g.platform),
        escapeCsvCell(g.categoryName || g.categoryId || ""),
        escapeCsvCell(g.state || ""),
        escapeCsvCell(g.district || ""),
        escapeCsvCell(g.city || ""),
        escapeCsvCell(g.status),
        escapeCsvCell(g.featured ? "Yes" : "No"),
        escapeCsvCell(g.hidden ? "Yes" : "No"),
        escapeCsvCell(resolvedSubmitter.label),
        escapeCsvCell((g as any).submittedByEmail || (g as any).submitterEmail || ""),
        escapeCsvCell(g.joinUrl),
        escapeCsvCell(g.createdAt ? new Date((g.createdAt as any)?.toDate ? (g.createdAt as any).toDate() : (g.createdAt as any)?.seconds ? (g.createdAt as any).seconds * 1000 : (g.createdAt as any)).toISOString() : ""),
      ];
    });

    const csvContent = [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `LinkCloud_Groups_Export_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast.success(`Exported ${filtered.length} group records to CSV.`);
  };

  // Action handlers
  const handleApprove = async (id: string) => {
    setActionLoading(id);
    try {
      await approveGroup(id);
      setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, status: "approved" } : g)));
      toast.success("Group approved successfully");
    } catch {
      toast.error("Failed to approve group");
    } finally {
      setActionLoading(null);
    }
  };

  const handleReject = (id: string) => {
    const grp = groups.find((g) => g.id === id);
    if (!grp) return;
    setModerationReasonInput("");
    setModerationPrompt({ action: "reject", group: grp });
  };

  const handleRequestChanges = async () => {
    if (!changesGroup || !changesMsg.trim()) {
      toast.error("Please enter a message explaining requested changes");
      return;
    }
    setActionLoading(changesGroup.id);
    try {
      await requestGroupChanges(changesGroup.id, changesMsg);
      toast.success("Change request sent to community owner");
      setChangesGroup(null);
      setChangesMsg("");
      await loadGroups();
    } catch {
      toast.error("Failed to submit change request");
    } finally {
      setActionLoading(null);
    }
  };

  const handleDelete = (id: string) => {
    const grp = groups.find((g) => g.id === id);
    if (!grp) return;
    setModerationReasonInput("");
    setModerationPrompt({ action: "delete", group: grp });
  };

  const handleToggleHide = async (id: string, currentHidden?: boolean) => {
    if (!currentHidden) {
      const grp = groups.find((g) => g.id === id);
      if (!grp) return;
      setModerationReasonInput("");
      setModerationPrompt({ action: "hide", group: grp });
      return;
    }
    setActionLoading(id);
    try {
      await toggleGroupHide(id, false);
      setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, hidden: false, moderationReason: undefined } : g)));
      toast.success("Group unhidden");
    } catch {
      toast.error("Failed to update visibility");
    } finally {
      setActionLoading(null);
    }
  };

  const executeSingleModeration = async () => {
    if (!moderationPrompt) return;
    const cleanReason = moderationReasonInput.trim();
    if (cleanReason.length < 10) {
      toast.error("Please enter a moderation reason of at least 10 characters.");
      return;
    }
    const { action, group } = moderationPrompt;
    setActionLoading(group.id);
    try {
      if (action === "reject") {
        await rejectGroup(group.id, cleanReason);
        setGroups((prev) =>
          prev.map((g) => (g.id === group.id ? { ...g, status: "rejected", rejectionReason: cleanReason } : g))
        );
        toast.success("Group rejected and owner notified");
      } else if (action === "hide") {
        await toggleGroupHide(group.id, true, cleanReason);
        setGroups((prev) =>
          prev.map((g) => (g.id === group.id ? { ...g, hidden: true } : g))
        );
        toast.success("Group hidden from directory and owner notified");
      } else if (action === "delete") {
        await deleteGroup(group.id, cleanReason);
        setGroups((prev) => prev.filter((g) => g.id !== group.id));
        setSelectedIds((prev) => prev.filter((i) => i !== group.id));
        toast.success("Group deleted permanently and owner notified");
      }
      setModerationPrompt(null);
      setModerationReasonInput("");
    } catch (err: any) {
      toast.error(err?.message || `Failed to ${action} group`);
    } finally {
      setActionLoading(null);
    }
  };

  const handleTogglePin = async (id: string, currentPinned?: boolean) => {
    setActionLoading(id);
    try {
      await toggleGroupPin(id, !currentPinned);
      setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, pinned: !currentPinned } : g)));
      toast.success(currentPinned ? "Group unpinned" : "Group pinned to top");
    } catch {
      toast.error("Failed to update pin status");
    } finally {
      setActionLoading(null);
    }
  };

  const handleToggleFeature = async (id: string, currentFeatured?: boolean) => {
    setActionLoading(id);
    try {
      await toggleGroupFeature(id, !currentFeatured);
      setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, featured: !currentFeatured } : g)));
      toast.success(currentFeatured ? "Removed from featured" : "Added to featured");
    } catch {
      toast.error("Failed to update featured status");
    } finally {
      setActionLoading(null);
    }
  };

  const handleToggleLinkStatus = async (id: string, currentStatus?: string) => {
    const nextStatus =
      (currentStatus || "active").toLowerCase() === "inactive" ? "active" : "inactive";
    setActionLoading(id);
    try {
      const g = groups.find((item) => item.id === id);
      if (g) {
        await updateGroupInviteLink(id, g.joinUrl, nextStatus);
        setGroups((prev) => prev.map((item) => (item.id === id ? { ...item, linkStatus: nextStatus } : item)));
        toast.success(`Link status set to ${nextStatus}`);
      }
    } catch {
      toast.error("Failed to update link status");
    } finally {
      setActionLoading(null);
    }
  };

  // Bulk operations
  const openBulkModal = (action: BulkActionType) => {
    if (!selectedIds.length) {
      toast.error("No groups selected");
      return;
    }
    setBulkReasonInput("");
    setBulkModalAction(action);
  };

  const requiresBulkReason =
    bulkModalAction === "reject" || bulkModalAction === "hide" || bulkModalAction === "delete";

  const executeBulkAction = async () => {
    if (!bulkModalAction || !selectedIds.length) return;
    const cleanReason = bulkReasonInput.trim();
    if (requiresBulkReason && cleanReason.length < 10) {
      toast.error("Please provide a moderation reason of at least 10 characters.");
      return;
    }

    setIsProcessingBulk(true);
    const count = selectedIds.length;
    try {
      if (bulkModalAction === "approve") {
        await bulkApproveGroups(selectedIds);
        toast.success(`Successfully approved ${count} group${count > 1 ? "s" : ""}`);
      } else if (bulkModalAction === "reject") {
        await bulkRejectGroups(selectedIds, cleanReason);
        toast.success(`Successfully rejected ${count} group${count > 1 ? "s" : ""}`);
      } else if (bulkModalAction === "delete") {
        await bulkDeleteGroups(selectedIds, cleanReason);
        toast.success(`Permanently deleted ${count} group${count > 1 ? "s" : ""}`);
      } else if (bulkModalAction === "hide") {
        await bulkHideGroups(selectedIds, true, cleanReason);
        toast.success(`Hidden ${count} group${count > 1 ? "s" : ""} from directory`);
      } else if (bulkModalAction === "unhide") {
        await bulkHideGroups(selectedIds, false);
        toast.success(`Unhidden ${count} group${count > 1 ? "s" : ""}`);
      } else if (bulkModalAction === "feature") {
        await bulkFeatureGroups(selectedIds, true);
        toast.success(`Marked ${count} group${count > 1 ? "s" : ""} as featured`);
      } else if (bulkModalAction === "unfeature") {
        await bulkFeatureGroups(selectedIds, false);
        toast.success(`Removed ${count} group${count > 1 ? "s" : ""} from featured`);
      }
      setSelectedIds([]);
      setBulkModalAction(null);
      setBulkReasonInput("");
      await loadGroups();
    } catch (err: any) {
      toast.error(err?.message || `Failed to perform bulk ${bulkModalAction}`);
    } finally {
      setIsProcessingBulk(false);
    }
  };

  // Save edit form
  const handleSaveGroupEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editGroup) return;
    const cleanName = (editGroup.name || "").trim();
    const cleanTagline = (editGroup.tagline || "").trim();
    const cleanDesc = (editGroup.description || "").trim();
    const cleanRules = (editGroup.rules || "").trim();
    if (cleanName.length < 3 || cleanName.length > groupLimits.nameMaxLength) {
      toast.error(`Group Name must be between 3 and ${groupLimits.nameMaxLength} characters.`);
      return;
    }
    if (cleanTagline.length > groupLimits.taglineMaxLength) {
      toast.error(`Tagline must not exceed ${groupLimits.taglineMaxLength} characters.`);
      return;
    }
    if (cleanDesc.length < MIN_GROUP_DESCRIPTION_LENGTH) {
      toast.error(`Description must be at least ${MIN_GROUP_DESCRIPTION_LENGTH} characters.`);
      return;
    }
    if (cleanDesc.length > groupLimits.descriptionMaxLength) {
      toast.error(`Description must not exceed ${groupLimits.descriptionMaxLength} characters.`);
      return;
    }
    if (cleanRules.length > groupLimits.rulesMaxLength) {
      toast.error(`Rules must not exceed ${groupLimits.rulesMaxLength} characters.`);
      return;
    }
    const activePlatform = platforms.find(
      (p) => p.name.toLowerCase() === (editGroup.platform || "").trim().toLowerCase()
    );
    const linkCheck = validateInviteLink(
      editGroup.joinUrl.trim(),
      editGroup.platform,
      activePlatform?.invitePattern
    );
    if (!linkCheck.valid) {
      toast.error(linkCheck.error || "Please enter a valid invite link for the selected platform.");
      return;
    }
    const currentTagCount = normalizeLegacyTagsArray(editTagsInput).length;
    const preserveLegacyTags =
      editInitialTagCount > groupLimits.maxTags && currentTagCount <= editInitialTagCount;
    const effectiveMaxTags = preserveLegacyTags
      ? Math.max(groupLimits.maxTags, currentTagCount)
      : groupLimits.maxTags;
    const tagCheck = parseAndValidateTags(editTagsInput, {
      required: false,
      maxTags: effectiveMaxTags,
    });
    if (!tagCheck.valid) {
      toast.error(tagCheck.error || "Please enter valid tags.");
      return;
    }

    const normalizedLinkStatus =
      (editGroup.linkStatus || "active").toLowerCase() === "inactive" ? "inactive" : "active";

    setActionLoading(editGroup.id);
    let newlyUploadedPublicId = "";
    try {
      let nextLogoUrl = (editGroup.logoUrl || "").trim();
      let nextLogoPublicId = editGroup.logoPublicId || "";
      if (editLogoFile) {
        const uploaded = await uploadMediaToCloudinary(editLogoFile, {
          kind: "group_logo",
          cloudinarySettings: settings?.cloudinarySettings,
        });
        nextLogoUrl = uploaded.url;
        nextLogoPublicId = uploaded.publicId;
        newlyUploadedPublicId = uploaded.publicId;
      }

      await updateGroup(editGroup.id, {
        name: cleanName,
        tagline: cleanTagline,
        platform: editGroup.platform,
        categoryId: editGroup.categoryId,
        categoryName: editGroup.categoryName,
        contentType: editGroup.contentType || "General Discussion",
        language: editGroup.language || "Hindi",
        joinUrl: editGroup.joinUrl.trim(),
        logoUrl: nextLogoUrl,
        logoPublicId: nextLogoPublicId,
        description: cleanDesc,
        rules: cleanRules,
        minimumAge: editGroup.minimumAge || "All Ages",
        tags: tagCheck.tags,
        status: editGroup.status,
        linkStatus: normalizedLinkStatus,
        state: editGroup.state || "",
        district: editGroup.district || "",
        city: editGroup.city || "",
        featured: Boolean(editGroup.featured),
        pinned: Boolean(editGroup.pinned),
        hidden: Boolean(editGroup.hidden),
      });

      if (editOriginalLogo && editOriginalLogo !== nextLogoPublicId && editOriginalLogo !== nextLogoUrl) {
        void deleteMediaFromCloudinary(editOriginalLogo, { groupId: editGroup.id });
      }
      if (editLogoPreview) URL.revokeObjectURL(editLogoPreview);
      setEditLogoFile(null);
      setEditLogoPreview("");
      setEditOriginalLogo("");
      toast.success("Group updated successfully");
      setEditGroup(null);
      await loadGroups();
    } catch (err: any) {
      if (newlyUploadedPublicId) {
        void deleteMediaFromCloudinary(newlyUploadedPublicId, { groupId: editGroup.id });
      }
      toast.error(err?.message || "Failed to update group");
    } finally {
      setActionLoading(null);
    }
  };

  // Filter calculation
  const filtered = groups.filter((g) => {
    if (filter === "pending" && g.status !== "pending") return false;
    if (filter === "approved" && g.status !== "approved") return false;
    if (filter === "rejected" && g.status !== "rejected") return false;
    if (filter === "visitor" && !isVisitorSubmission(g)) return false;
    if (filter === "featured" && !g.featured) return false;
    if (filter === "hidden" && !g.hidden) return false;
    if (filter === "inactive" && (g.linkStatus || "active").toLowerCase() !== "inactive") return false;

    if (search) {
      const s = search.toLowerCase().trim();
      if (s) {
        const tokens = s.split(/\s+/).filter(Boolean);
        const nameText = (g.name || "").toLowerCase();
        const descText = (g.description || "").toLowerCase();
        const catText = (g.categoryName || "").toLowerCase();
        const platText = (g.platform || "").toLowerCase();
        const langText = (g.language || "").toLowerCase();
        const stateText = (g.state || "").toLowerCase();
        const distText = (g.district || "").toLowerCase();
        const cityText = (g.city || "").toLowerCase();
        const minAgeStr = g.minimumAge !== undefined && g.minimumAge !== null ? String(g.minimumAge).toLowerCase() : "";
        const submitterNameText = (g.submittedByName || "").toLowerCase();
        const submitterEmailText = (g.submittedByEmail || "").toLowerCase();
        const docIdText = (g.id || "").toLowerCase();
        const joinUrlText = (g.joinUrl || "").toLowerCase();
        const statusText = (g.status || "").toLowerCase();
        const featuredText = g.featured ? "featured" : "";
        const hiddenText = g.hidden ? "hidden" : "";
        const tagsArr = Array.isArray(g.tags) ? g.tags.map((t) => (t || "").toLowerCase()) : [];
        const tagsCombined = tagsArr.join(" ");

        const fields = [
          nameText,
          descText,
          catText,
          platText,
          langText,
          stateText,
          distText,
          cityText,
          minAgeStr,
          submitterNameText,
          submitterEmailText,
          docIdText,
          joinUrlText,
          statusText,
          featuredText,
          hiddenText,
          tagsCombined,
          ...tagsArr,
        ];

        return tokens.every((token) => fields.some((f) => f.includes(token)));
      }
    }
    return true;
  });

  const paged = paginateItems(filtered, page, DEFAULT_ADMIN_PAGE_SIZE);

  const counts = {
    all: groups.length,
    pending: groups.filter((g) => g.status === "pending").length,
    approved: groups.filter((g) => g.status === "approved").length,
    rejected: groups.filter((g) => g.status === "rejected").length,
    visitor: groups.filter(isVisitorSubmission).length,
    featured: groups.filter((g) => g.featured).length,
    hidden: groups.filter((g) => g.hidden).length,
    inactive: groups.filter((g) => (g.linkStatus || "active").toLowerCase() === "inactive").length,
  };

  return (
    <AdminShell
      title="Group Management Console"
      subtitle="Approve, reject, edit, feature, pin, hide, or bulk-manage community listings."
      icon={ShieldCheck}
      activeTab="groups"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <AdminActionButton
            variant="secondary"
            icon={Shield}
            onClick={() => {
              setMigrationOpen(true);
              setMigrationResult(null);
              setMigrationPhrase("");
            }}
            title="Inspect and move legacy ownership fields off public group documents"
          >
            Ownership Migration
          </AdminActionButton>
          <AdminActionButton
            variant="secondary"
            icon={Download}
            onClick={handleExportCSV}
            title="Export filtered groups to CSV"
          >
            Export CSV
          </AdminActionButton>
        </div>
      }
      navStats={{ pendingGroups: counts.pending }}
    >
      <AdminCard className="space-y-4">
        <AdminFilterPills
          activeKey={filter}
          onSelect={(next) => {
            setFilter(next);
            setSelectedIds([]);
          }}
          items={[
            { key: "all", label: "All", count: counts.all },
            { key: "pending", label: "Pending", count: counts.pending },
            { key: "approved", label: "Approved", count: counts.approved },
            { key: "rejected", label: "Rejected", count: counts.rejected },
            { key: "visitor", label: "Visitor submissions", count: counts.visitor },
            { key: "featured", label: "Featured", count: counts.featured },
            { key: "hidden", label: "Hidden", count: counts.hidden },
            { key: "inactive", label: "Inactive", count: counts.inactive },
          ]}
        />

        {/* Full-Width Search Input */}
        <div className="relative w-full">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search groups by name, submitter, platform, or tag..."
            className={`${ADMIN_INPUT_CLASS} pl-10`}
          />
        </div>

        {/* Select-All & Bulk Actions Toolbar */}
        {filtered.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer py-1"
            >
              {selectedIds.length === filtered.length ? (
                <CheckSquare className="w-4 h-4 text-primary" />
              ) : (
                <Square className="w-4 h-4" />
              )}
              <span>
                {selectedIds.length === filtered.length
                  ? `Deselect All (${filtered.length})`
                  : `Select All (${filtered.length})`}
              </span>
            </button>

            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 bg-primary/5 border border-primary/20 p-2 rounded-xl w-full sm:w-auto">
                <AdminBadge variant="primary">
                  {selectedIds.length} group{selectedIds.length > 1 ? "s" : ""} selected
                </AdminBadge>
                <AdminActionButton
                  variant="success-ghost"
                  size="sm"
                  icon={CheckCircle2}
                  onClick={() => openBulkModal("approve")}
                >
                  Approve
                </AdminActionButton>
                <AdminActionButton
                  variant="warning-ghost"
                  size="sm"
                  icon={XCircle}
                  onClick={() => openBulkModal("reject")}
                >
                  Reject
                </AdminActionButton>
                <AdminActionButton
                  variant="secondary"
                  size="sm"
                  icon={EyeOff}
                  onClick={() => openBulkModal("hide")}
                >
                  Hide
                </AdminActionButton>
                <AdminActionButton
                  variant="secondary"
                  size="sm"
                  icon={Eye}
                  onClick={() => openBulkModal("unhide")}
                >
                  Unhide
                </AdminActionButton>
                <AdminActionButton
                  variant="primary"
                  size="sm"
                  icon={Star}
                  onClick={() => openBulkModal("feature")}
                >
                  Feature
                </AdminActionButton>
                <AdminActionButton
                  variant="subtle"
                  size="sm"
                  icon={Star}
                  onClick={() => openBulkModal("unfeature")}
                >
                  Unfeature
                </AdminActionButton>
                <AdminActionButton
                  variant="danger-ghost"
                  size="sm"
                  icon={Trash2}
                  onClick={() => openBulkModal("delete")}
                >
                  Delete
                </AdminActionButton>
                <AdminActionButton
                  variant="subtle"
                  size="sm"
                  onClick={() => setSelectedIds([])}
                >
                  Clear
                </AdminActionButton>
              </div>
            )}
          </div>
        )}

        {/* Group Directory List */}
        {loading ? (
          <AdminLoadingBox label="Loading groups..." />
        ) : filtered.length === 0 ? (
          <AdminEmptyState icon={Filter} message="No groups match your current filter." />
        ) : (
          <div className="space-y-3">
            {paged.items.map((group, idx) => {
              const isSelected = selectedIds.includes(group.id);
              const isBusy = actionLoading === group.id;
              const serialNo = formatSerialNumber(paged.page, paged.pageSize, idx);

              return (
                <AdminRow key={group.id} highlighted={isSelected}>
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span
                      title="Sr. No."
                      className="mt-2.5 min-w-[2rem] text-xs font-mono text-muted-foreground tabular-nums shrink-0"
                    >
                      #{serialNo}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleSelect(group.id)}
                      aria-label={`Select ${group.name}`}
                      className="mt-2 p-1 text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-primary" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>

                    <div className="w-10 h-10 rounded-lg bg-muted border border-border flex items-center justify-center font-semibold text-xs overflow-hidden shrink-0">
                      {group.logoUrl ? (
                        <img src={group.logoUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        group.name.substring(0, 2).toUpperCase()
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-foreground truncate">
                          {group.name}
                        </p>
                        <StatusBadge
                          status={group.status}
                          changesRequested={group.changesRequested}
                        />
                        {isVisitorSubmission(group) && (
                          <AdminBadge variant="neutral">Visitor</AdminBadge>
                        )}
                        {group.featured && <AdminBadge variant="warning">Featured</AdminBadge>}
                        {group.pinned && <AdminBadge variant="primary">Pinned</AdminBadge>}
                        {group.hidden && <AdminBadge variant="neutral">Hidden</AdminBadge>}
                        {(group.linkStatus || "active").toLowerCase() === "inactive" && (
                          <AdminBadge variant="danger">Broken Link</AdminBadge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <PlatformIcon platform={group.platform} className="w-4 h-4 shrink-0" />
                          <span>{group.platform}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <CategoryIcon
                            name={group.categoryName}
                            className="w-3.5 h-3.5 text-primary shrink-0"
                          />
                          <span>{group.categoryName}</span>
                        </span>
                        {isVisitorSubmission(group) ? (
                          <div className="inline-flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 font-medium text-foreground">
                              <User className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                              <span className="truncate max-w-[160px]">
                                {group.submittedByName || "Public Visitor"}
                              </span>
                            </span>
                            {group.submittedByEmail && (
                              <>
                                <span className="text-muted-foreground/60">•</span>
                                <span className="font-mono text-[11px] text-muted-foreground truncate max-w-[200px]">
                                  {group.submittedByEmail}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyEmail(group.submittedByEmail!, `row-${group.id}`)}
                                  className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline cursor-pointer"
                                  title="Copy visitor email"
                                >
                                  {copiedEmailKey === `row-${group.id}` ? (
                                    <Check className="w-3 h-3" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  <span>{copiedEmailKey === `row-${group.id}` ? "Copied" : "Copy"}</span>
                                </button>
                                {isSubmissionEmailBlocked(
                                  group.submittedByEmail,
                                  settings.blockedSubmissionEmails
                                ) ? (
                                  <AdminBadge variant="danger">Blocked</AdminBadge>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setBlockEmailTarget(group.submittedByEmail!.toLowerCase())}
                                    className="inline-flex items-center gap-1 text-[11px] text-destructive hover:underline font-medium cursor-pointer"
                                    title="Block this email from future public submissions"
                                  >
                                    <Ban className="w-3 h-3" />
                                    <span>Block email</span>
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleInspectSubmitter(group.submittedBy)}
                            className="inline-flex items-center gap-1 text-primary hover:underline font-medium cursor-pointer"
                            title="Inspect submitter profile & submission history"
                          >
                            <User className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate max-w-[180px]">
                              {resolvePersonFromMaps({
                                uid: group.submittedBy,
                                isVisitor: false,
                                fallbackName: group.submittedByName,
                                fallbackEmail: group.submittedByEmail,
                                usersByUid,
                                viewerIsWebmaster: true,
                              }).label}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Action Cluster (shared AdminRowActions: <=3 primaries + labeled More menu) */}
                  <AdminRowActions
                    rowLabel={group.name}
                    primary={[
                      {
                        id: "view",
                        label: "Quick View",
                        icon: Eye,
                        variant: "secondary",
                        onClick: () => setViewGroup(group),
                      },
                      ...(group.status !== "approved"
                        ? [
                            {
                              id: "approve",
                              label: "Approve",
                              icon: CheckCircle2,
                              variant: "success-ghost" as const,
                              disabled: isBusy,
                              onClick: () => handleApprove(group.id),
                            },
                          ]
                        : []),
                      {
                        id: "edit",
                        label: "Edit Group",
                        icon: Edit3,
                        variant: "secondary",
                        onClick: () => {
                          const normalized = normalizeLegacyTagsArray(group.tags);
                          setEditGroup({
                            ...group,
                            linkStatus:
                              (group.linkStatus || "active").toLowerCase() === "inactive"
                                ? "inactive"
                                : "active",
                          });
                          setEditOriginalLogo(group.logoPublicId || group.logoUrl || "");
                          if (editLogoPreview) URL.revokeObjectURL(editLogoPreview);
                          setEditLogoFile(null);
                          setEditLogoPreview("");
                          setEditInitialTagCount(normalized.length);
                          setEditTagsInput(normalized.join(", "));
                        },
                      },
                    ]}
                    more={[
                      ...(group.status !== "rejected"
                        ? [
                            {
                              id: "reject",
                              label: group.status === "approved" ? "Revoke Approval" : "Reject",
                              icon: XCircle,
                              variant: "danger-ghost" as const,
                              destructive: true,
                              disabled: isBusy,
                              onClick: () => handleReject(group.id),
                            },
                          ]
                        : []),
                      {
                        id: "changes",
                        label: "Request Changes",
                        icon: MessageSquare,
                        variant: "subtle",
                        onClick: () => {
                          setChangesGroup(group);
                          setChangesMsg(group.changesRequestedMessage || "");
                        },
                      },
                      {
                        id: "feature",
                        label: group.featured ? "Remove Featured" : "Mark Featured",
                        icon: Star,
                        variant: group.featured ? "warning-ghost" : "secondary",
                        onClick: () => handleToggleFeature(group.id, group.featured),
                      },
                      {
                        id: "pin",
                        label: group.pinned ? "Unpin Group" : "Pin to Top",
                        icon: Pin,
                        variant: group.pinned ? "primary" : "secondary",
                        disabled: isBusy,
                        onClick: () => handleTogglePin(group.id, group.pinned),
                      },
                      {
                        id: "hide",
                        label: group.hidden ? "Unhide Group" : "Hide Group",
                        icon: EyeOff,
                        variant: group.hidden ? "warning-ghost" : "secondary",
                        onClick: () => handleToggleHide(group.id, group.hidden),
                      },
                      {
                        id: "delete",
                        label: "Permanently Delete",
                        icon: Trash2,
                        variant: "danger-ghost",
                        destructive: true,
                        disabled: isBusy,
                        onClick: () => handleDelete(group.id),
                      },
                    ]}
                  />
                </AdminRow>
              );
            })}
          </div>
        )}
        <AdminPagination
          page={paged.page}
          totalPages={paged.totalPages}
          totalItems={paged.totalItems}
          startItem={paged.startItem}
          endItem={paged.endItem}
          onPageChange={setPage}
          itemLabel="groups"
        />
      </AdminCard>

      {/* Modal: View Group Details */}
      <AdminModal
        open={!!viewGroup}
        onClose={() => setViewGroup(null)}
        title="Group Overview"
        icon={Eye}
        maxWidthClass="max-w-xl"
      >
        {viewGroup && (
          <>
            <div className="space-y-4 text-sm">
              <div className="flex items-center gap-3">
                {viewGroup.logoUrl ? (
                  <img
                    src={viewGroup.logoUrl}
                    alt=""
                    className="w-12 h-12 rounded-xl object-cover border border-border shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-muted border border-border flex items-center justify-center shrink-0">
                    <PlatformIcon platform={viewGroup.platform} className="w-6 h-6" />
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-foreground">{viewGroup.name}</h3>
                  <p className="text-xs text-muted-foreground">
                    {viewGroup.platform} • {viewGroup.categoryName}
                  </p>
                </div>
              </div>

              <div className="p-4 bg-muted/30 border border-border rounded-xl space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p>
                      <strong className="text-foreground">Submitter:</strong>{" "}
                      {viewGroup.submittedByName || (isVisitorSubmission(viewGroup) ? "Public Visitor" : "User")}{" "}
                      ({viewGroup.submittedByEmail || "No Email"})
                    </p>
                    {isVisitorSubmission(viewGroup) && (
                      <AdminBadge variant="neutral">Visitor</AdminBadge>
                    )}
                  </div>
                  {isVisitorSubmission(viewGroup) ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {viewGroup.submittedByEmail && (
                        <>
                          <AdminActionButton
                            variant="secondary"
                            size="sm"
                            icon={copiedEmailKey === `modal-${viewGroup.id}` ? Check : Copy}
                            onClick={() =>
                              handleCopyEmail(viewGroup.submittedByEmail!, `modal-${viewGroup.id}`)
                            }
                          >
                            {copiedEmailKey === `modal-${viewGroup.id}` ? "Copied" : "Copy Email"}
                          </AdminActionButton>
                          {isSubmissionEmailBlocked(
                            viewGroup.submittedByEmail,
                            settings.blockedSubmissionEmails
                          ) ? (
                            <AdminBadge variant="danger">Email Blocked</AdminBadge>
                          ) : (
                            <AdminActionButton
                              variant="danger-ghost"
                              size="sm"
                              icon={Ban}
                              onClick={() =>
                                setBlockEmailTarget(viewGroup.submittedByEmail!.toLowerCase())
                              }
                            >
                              Block Email
                            </AdminActionButton>
                          )}
                        </>
                      )}
                    </div>
                  ) : (
                    <AdminActionButton
                      variant="secondary"
                      size="sm"
                      icon={User}
                      onClick={() => handleInspectSubmitter(viewGroup.submittedBy)}
                    >
                      Inspect Submitter
                    </AdminActionButton>
                  )}
                </div>
                {!isVisitorSubmission(viewGroup) && (
                  <p>
                    <strong className="text-foreground">Submitter UID:</strong>{" "}
                    <span className="font-mono text-muted-foreground">{viewGroup.submittedBy}</span>
                  </p>
                )}
                <p>
                  <strong className="text-foreground">Join URL:</strong>{" "}
                  <a
                    href={viewGroup.joinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary font-mono underline break-all"
                  >
                    {viewGroup.joinUrl}
                  </a>
                </p>
                <p>
                  <strong className="text-foreground">Location:</strong>{" "}
                  {formatLocation(
                    { city: viewGroup.city, district: viewGroup.district, state: viewGroup.state },
                    { fallback: "All India" }
                  )}
                </p>
                <p>
                  <strong className="text-foreground">Language:</strong>{" "}
                  {viewGroup.language || "Hindi"}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <strong className="text-foreground">Link Status:</strong>
                  <AdminBadge variant={(viewGroup.linkStatus || "active").toLowerCase() === "inactive" ? "danger" : "success"}>
                    {(viewGroup.linkStatus || "active").toLowerCase()}
                  </AdminBadge>
                  <AdminActionButton
                    variant="secondary"
                    size="sm"
                    disabled={actionLoading === viewGroup.id}
                    onClick={() => handleToggleLinkStatus(viewGroup.id, viewGroup.linkStatus)}
                  >
                    {(viewGroup.linkStatus || "active").toLowerCase() === "inactive" ? "Mark Active" : "Mark Inactive"}
                  </AdminActionButton>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Description
                </p>
                <p className="p-3 bg-muted/20 border border-border rounded-lg text-sm text-foreground whitespace-pre-wrap leading-relaxed">
                  {viewGroup.description || "No description."}
                </p>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-border">
              <AdminActionButton variant="secondary" onClick={() => setViewGroup(null)}>
                Close
              </AdminActionButton>
            </div>
          </>
        )}
      </AdminModal>

      {/* Modal: Request Changes */}
      <AdminModal
        open={!!changesGroup}
        onClose={() => setChangesGroup(null)}
        title="Request Changes from Owner"
        icon={MessageSquare}
        maxWidthClass="max-w-lg"
      >
        {changesGroup && (
          <>
            <p className="text-sm text-muted-foreground">
              Provide feedback for <strong className="text-foreground">{changesGroup.name}</strong>.{" "}
              {isVisitorSubmission(changesGroup)
                ? "For visitor submissions, this feedback will be sent to their submission email address."
                : "The owner will see this message in their dashboard and can update their group."}
            </p>

            <textarea
              value={changesMsg}
              onChange={(e) => setChangesMsg(e.target.value)}
              placeholder="e.g. Please upload a high-quality community logo and provide valid rules..."
              className={ADMIN_TEXTAREA_CLASS}
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <AdminActionButton variant="secondary" onClick={() => setChangesGroup(null)}>
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant="primary"
                loading={actionLoading === changesGroup.id}
                onClick={handleRequestChanges}
              >
                Send Request
              </AdminActionButton>
            </div>
          </>
        )}
      </AdminModal>

      {/* Modal: Edit Group */}
      <AdminModal
        open={!!editGroup}
        onClose={() => {
          if (editLogoPreview) URL.revokeObjectURL(editLogoPreview);
          setEditLogoFile(null);
          setEditLogoPreview("");
          setEditOriginalLogo("");
          setEditGroup(null);
        }}
        title="Edit Community Details"
        icon={Edit3}
        maxWidthClass="max-w-2xl"
      >
        {editGroup &&
          (() => {
            const editDistricts = editGroup.state ? getDistrictsForState(editGroup.state, true) : [];
            const editCities =
              editGroup.state && editGroup.district
                ? getCitiesForDistrict(editGroup.state, editGroup.district, true)
                : [];
            return (
              <form onSubmit={handleSaveGroupEdit} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <AdminField
                    label="Group Name"
                    rightLabel={
                      <span className="text-xs text-muted-foreground font-medium">
                        {(editGroup.name || "").length} / {groupLimits.nameMaxLength}
                      </span>
                    }
                  >
                    <input
                      value={editGroup.name}
                      maxLength={groupLimits.nameMaxLength}
                      onChange={(e) => setEditGroup({ ...editGroup, name: e.target.value })}
                      className={ADMIN_INPUT_CLASS}
                      required
                    />
                  </AdminField>

                  <AdminField
                    label="Short Tagline (Optional)"
                    rightLabel={
                      <span className="text-xs text-muted-foreground font-medium">
                        {(editGroup.tagline || "").length} / {groupLimits.taglineMaxLength}
                      </span>
                    }
                  >
                    <input
                      value={editGroup.tagline || ""}
                      maxLength={groupLimits.taglineMaxLength}
                      onChange={(e) => setEditGroup({ ...editGroup, tagline: e.target.value })}
                      placeholder="Concise one-line summary of the community"
                      className={ADMIN_INPUT_CLASS}
                    />
                  </AdminField>

                  <AdminField label="Platform">
                    <select
                      value={editGroup.platform}
                      onChange={(e) => setEditGroup({ ...editGroup, platform: e.target.value })}
                      className={ADMIN_SELECT_CLASS}
                      required
                    >
                      {platforms.map((p) => (
                        <option key={p.id || p.name} value={p.name}>
                          {p.name}
                        </option>
                      ))}
                      {editGroup.platform &&
                        !platforms.some((p) => p.name === editGroup.platform) && (
                          <option value={editGroup.platform}>{editGroup.platform}</option>
                        )}
                    </select>
                  </AdminField>

                  <AdminField label="Category">
                    <select
                      value={editGroup.categoryId}
                      onChange={(e) => {
                        const cat = categories.find((c) => c.id === e.target.value);
                        setEditGroup({
                          ...editGroup,
                          categoryId: e.target.value,
                          categoryName: cat?.name || editGroup.categoryName,
                        });
                      }}
                      className={ADMIN_SELECT_CLASS}
                      required
                    >
                      <option value="">Select Category</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </AdminField>

                  <AdminField label="Content Type">
                    <select
                      value={editGroup.contentType || ""}
                      onChange={(e) =>
                        setEditGroup({ ...editGroup, contentType: e.target.value })
                      }
                      className={ADMIN_SELECT_CLASS}
                    >
                      <option value="">Select Content Type</option>
                      {contentTypes.map((ct) => (
                        <option key={ct.id || ct.name} value={ct.name}>
                          {ct.name}
                        </option>
                      ))}
                    </select>
                  </AdminField>

                  <AdminField label="Language">
                    <select
                      value={editGroup.language || ""}
                      onChange={(e) => setEditGroup({ ...editGroup, language: e.target.value })}
                      className={ADMIN_SELECT_CLASS}
                    >
                      <option value="">Select Language</option>
                      {languages.map((l) => (
                        <option key={l.id || l.name} value={l.name}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </AdminField>

                  <AdminField label="Minimum Age">
                    <select
                      value={editGroup.minimumAge ? String(editGroup.minimumAge) : "All Ages"}
                      onChange={(e) => setEditGroup({ ...editGroup, minimumAge: e.target.value })}
                      className={ADMIN_SELECT_CLASS}
                    >
                      {["All Ages", "13+", "16+", "18+", "21+"].map((age) => (
                        <option key={age} value={age}>
                          {age}
                        </option>
                      ))}
                    </select>
                  </AdminField>

                  <AdminField label="State (India)">
                    <select
                      value={editGroup.state || ""}
                      onChange={(e) =>
                        setEditGroup({
                          ...editGroup,
                          state: e.target.value,
                          district: "",
                          city: "",
                        })
                      }
                      className={ADMIN_SELECT_CLASS}
                    >
                      <option value="">All India / Select State</option>
                      {states.map((s) => (
                        <option key={s.id} value={s.name}>
                          {isLocationOptionDisabled(s) ? `${s.name} (Disabled)` : s.name}
                        </option>
                      ))}
                    </select>
                  </AdminField>

                  <AdminField label="District">
                    <select
                      value={editGroup.district || ""}
                      disabled={!editGroup.state}
                      onChange={(e) =>
                        setEditGroup({ ...editGroup, district: e.target.value, city: "" })
                      }
                      className={ADMIN_SELECT_CLASS}
                    >
                      <option value="">
                        {editGroup.state ? "Select District" : "Select State First"}
                      </option>
                      {editDistricts.map((d) => (
                        <option key={d.id} value={d.name}>
                          {isLocationOptionDisabled(d) ? `${d.name} (Disabled)` : d.name}
                        </option>
                      ))}
                    </select>
                  </AdminField>

                  <AdminField label="City">
                    {editCities.length > 0 ? (
                      <select
                        value={editGroup.city || ""}
                        disabled={!editGroup.state || !editGroup.district}
                        onChange={(e) => setEditGroup({ ...editGroup, city: e.target.value })}
                        className={ADMIN_SELECT_CLASS}
                      >
                        <option value="">
                          {editGroup.district ? "Select City" : "Select District First"}
                        </option>
                        {editCities.map((c) => (
                          <option key={c.id} value={c.name}>
                            {isLocationOptionDisabled(c) ? `${c.name} (Disabled)` : c.name}
                          </option>
                        ))}
                        {editGroup.city &&
                          !editCities.some((c) => c.name === editGroup.city) && (
                            <option value={editGroup.city}>{editGroup.city}</option>
                          )}
                      </select>
                    ) : (
                      <input
                        value={editGroup.city || ""}
                        disabled={!editGroup.state || !editGroup.district}
                        onChange={(e) => setEditGroup({ ...editGroup, city: e.target.value })}
                        placeholder={editGroup.district ? "City / Town" : "Select District First"}
                        className={ADMIN_INPUT_CLASS}
                      />
                    )}
                  </AdminField>

                  <AdminField label="Invite Link">
                    <input
                      value={editGroup.joinUrl}
                      onChange={(e) => setEditGroup({ ...editGroup, joinUrl: e.target.value })}
                      className={ADMIN_INPUT_MONO_CLASS}
                      required
                    />
                  </AdminField>

                  <AdminField label="Status">
                    <select
                      value={editGroup.status}
                      onChange={(e) =>
                        setEditGroup({ ...editGroup, status: e.target.value as GroupStatus })
                      }
                      className={ADMIN_SELECT_CLASS}
                    >
                      <option value="pending">Pending</option>
                      <option value="approved">Approved</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </AdminField>

                  <AdminField label="Link Health">
                    <select
                      value={editGroup.linkStatus || "active"}
                      onChange={(e) =>
                        setEditGroup({ ...editGroup, linkStatus: e.target.value as any })
                      }
                      className={ADMIN_SELECT_CLASS}
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive / Expired</option>
                    </select>
                  </AdminField>

                  <AdminField
                    label="Group Logo / Photo"
                    className="md:col-span-2"
                    helper="Upload a JPG/PNG/WEBP (max 2 MB, signed Cloudinary on save) or paste an HTTPS URL."
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          value={editGroup.logoUrl}
                          onChange={(e) => {
                            if (editLogoPreview) URL.revokeObjectURL(editLogoPreview);
                            setEditLogoFile(null);
                            setEditLogoPreview("");
                            setEditGroup({ ...editGroup, logoUrl: e.target.value, logoPublicId: "" });
                          }}
                          placeholder="https://res.cloudinary.com/..."
                          className={ADMIN_INPUT_MONO_CLASS}
                        />
                        <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold cursor-pointer hover:bg-primary/90 transition shrink-0 min-h-[40px]">
                          <UploadCloud className="w-4 h-4" />
                          <span>{editLogoFile ? "Change Photo" : "Upload Photo"}</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/jpg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = "";
                              if (!file) return;
                              const check = validateImageFile(file, { kind: "group_logo" });
                              if (!check.valid) {
                                toast.error(check.error || "Invalid logo file.");
                                return;
                              }
                              if (editLogoPreview) URL.revokeObjectURL(editLogoPreview);
                              setEditLogoFile(file);
                              setEditLogoPreview(URL.createObjectURL(file));
                              setEditGroup({ ...editGroup, logoUrl: "", logoPublicId: "" });
                            }}
                          />
                        </label>
                      </div>
                      {(editLogoPreview || editGroup.logoUrl) && (
                        <div className="flex items-center gap-3 p-2 rounded-lg border border-border bg-muted/30">
                          <img
                            src={editLogoPreview || editGroup.logoUrl}
                            alt="Group logo preview"
                            className="w-11 h-11 rounded-lg object-cover border border-border shrink-0"
                          />
                          <div className="text-xs min-w-0 flex-1">
                            <p className="font-medium text-foreground truncate">
                              {editLogoFile ? editLogoFile.name : "Current logo"}
                            </p>
                            <p className="text-muted-foreground">
                              {editLogoFile ? `${Math.round(editLogoFile.size / 1024)} KB • uploads on Save` : "Click Remove to clear"}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (editLogoPreview) URL.revokeObjectURL(editLogoPreview);
                              setEditLogoFile(null);
                              setEditLogoPreview("");
                              setEditGroup({ ...editGroup, logoUrl: "", logoPublicId: "" });
                            }}
                            className="px-2.5 py-1 text-xs font-semibold text-destructive hover:bg-destructive/10 rounded-md transition"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                  </AdminField>

                  <div className="md:col-span-2 space-y-2">
                    {(() => {
                      const tagStats = getLiveTagStats(editTagsInput, groupLimits.maxTags);
                      const isLegacyOver =
                        tagStats.count > groupLimits.maxTags &&
                        editInitialTagCount > groupLimits.maxTags;
                      const effectiveUiMax = isLegacyOver
                        ? Math.max(groupLimits.maxTags, editInitialTagCount)
                        : groupLimits.maxTags;
                      const tagCheck = editTagsInput.trim()
                        ? parseAndValidateTags(editTagsInput, {
                            required: false,
                            maxTags: effectiveUiMax,
                          })
                        : null;
                      return (
                        <AdminField
                          label="Tags (Comma-separated)"
                          rightLabel={
                            <span
                              className={`text-xs font-semibold ${
                                tagStats.count > groupLimits.maxTags ||
                                (tagCheck && !tagCheck.valid)
                                  ? "text-amber-600 dark:text-amber-400"
                                  : "text-muted-foreground"
                              }`}
                            >
                              {tagStats.count} / {groupLimits.maxTags} Tags ({tagStats.remaining}{" "}
                              remaining)
                            </span>
                          }
                          helper={
                            tagCheck && !tagCheck.valid ? (
                              <span className="text-destructive font-medium">
                                {tagCheck.error}
                              </span>
                            ) : (
                              `Max ${groupLimits.maxTags} tags, max ${MAX_TAG_LENGTH} characters each, no empty or duplicate tags.`
                            )
                          }
                        >
                          <input
                            value={editTagsInput}
                            onChange={(e) => setEditTagsInput(e.target.value)}
                            placeholder="jobs, tech, news"
                            className={`${ADMIN_INPUT_CLASS} ${
                              tagCheck && !tagCheck.valid ? "border-destructive" : ""
                            }`}
                          />
                          {tagStats.count > groupLimits.maxTags && (
                            <div className="mt-2 p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="text-amber-800 dark:text-amber-300 font-medium">
                                Legacy group has {tagStats.count} tags (limit {groupLimits.maxTags}). Non-tag edits can still be saved.
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditTagsInput(
                                    trimTagsInputToMax(editTagsInput, groupLimits.maxTags)
                                  )
                                }
                                className="px-2.5 py-1 rounded-md bg-amber-600 text-white font-semibold hover:bg-amber-700 transition shrink-0"
                              >
                                Auto-trim to max tags ({groupLimits.maxTags})
                              </button>
                            </div>
                          )}
                        </AdminField>
                      );
                    })()}
                  </div>

                  <AdminField
                    label="Description"
                    className="md:col-span-2"
                    rightLabel={
                      <span className="text-xs text-muted-foreground font-medium">
                        {(editGroup.description || "").length} / {groupLimits.descriptionMaxLength}
                      </span>
                    }
                  >
                    <textarea
                      value={editGroup.description}
                      maxLength={groupLimits.descriptionMaxLength}
                      onChange={(e) =>
                        setEditGroup({ ...editGroup, description: e.target.value })
                      }
                      className={ADMIN_TEXTAREA_CLASS}
                    />
                  </AdminField>

                  <AdminField
                    label="Rules & Guidelines"
                    className="md:col-span-2"
                    rightLabel={
                      <span className="text-xs text-muted-foreground font-medium">
                        {(editGroup.rules || "").length} / {groupLimits.rulesMaxLength}
                      </span>
                    }
                  >
                    <textarea
                      value={editGroup.rules || ""}
                      maxLength={groupLimits.rulesMaxLength}
                      onChange={(e) => setEditGroup({ ...editGroup, rules: e.target.value })}
                      className={ADMIN_TEXTAREA_CLASS}
                    />
                  </AdminField>

                  <div className="md:col-span-2 flex flex-wrap gap-5 pt-1 text-sm font-medium">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editGroup.featured)}
                        onChange={(e) =>
                          setEditGroup({ ...editGroup, featured: e.target.checked })
                        }
                        className="rounded accent-primary w-4 h-4"
                      />
                      Featured
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editGroup.pinned)}
                        onChange={(e) =>
                          setEditGroup({ ...editGroup, pinned: e.target.checked })
                        }
                        className="rounded accent-primary w-4 h-4"
                      />
                      Pinned
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(editGroup.hidden)}
                        onChange={(e) =>
                          setEditGroup({ ...editGroup, hidden: e.target.checked })
                        }
                        className="rounded accent-primary w-4 h-4"
                      />
                      Hidden from Directory
                    </label>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-border">
                  <AdminActionButton variant="secondary" onClick={() => setEditGroup(null)}>
                    Cancel
                  </AdminActionButton>
                  <AdminActionButton
                    type="submit"
                    variant="primary"
                    loading={actionLoading === editGroup.id}
                  >
                    Save Changes
                  </AdminActionButton>
                </div>
              </form>
            );
          })()}
      </AdminModal>

      {/* Modal: Bulk Action Confirmation */}
      <AdminModal
        open={!!bulkModalAction}
        onClose={() => !isProcessingBulk && setBulkModalAction(null)}
        title={
          bulkModalAction
            ? `Confirm Bulk ${bulkModalAction.charAt(0).toUpperCase() + bulkModalAction.slice(1)}`
            : ""
        }
        icon={
          bulkModalAction === "approve"
            ? CheckCircle2
            : bulkModalAction === "reject"
            ? XCircle
            : bulkModalAction === "delete"
            ? Trash2
            : bulkModalAction === "hide"
            ? EyeOff
            : bulkModalAction === "unhide"
            ? Eye
            : Star
        }
        maxWidthClass="max-w-lg"
      >
        {bulkModalAction && (
          <>
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground leading-relaxed">
                {bulkModalAction === "delete" && (
                  <>
                    Are you sure you want to{" "}
                    <strong className="text-destructive font-bold">PERMANENTLY DELETE</strong>{" "}
                    <strong>{selectedIds.length}</strong> selected group
                    {selectedIds.length > 1 ? "s" : ""}? This action cannot be undone.
                  </>
                )}
                {bulkModalAction === "approve" && (
                  <>
                    Are you sure you want to approve <strong>{selectedIds.length}</strong> selected
                    group{selectedIds.length > 1 ? "s" : ""}? These communities will immediately
                    become visible to all users.
                  </>
                )}
                {bulkModalAction === "reject" && (
                  <>
                    Are you sure you want to reject <strong>{selectedIds.length}</strong> selected
                    group{selectedIds.length > 1 ? "s" : ""}? Their status will be changed to
                    rejected.
                  </>
                )}
                {bulkModalAction === "hide" && (
                  <>
                    Hide <strong>{selectedIds.length}</strong> selected group
                    {selectedIds.length > 1 ? "s" : ""} from public view?
                  </>
                )}
                {bulkModalAction === "unhide" && (
                  <>
                    Unhide <strong>{selectedIds.length}</strong> selected group
                    {selectedIds.length > 1 ? "s" : ""}?
                  </>
                )}
                {bulkModalAction === "feature" && (
                  <>
                    Mark <strong>{selectedIds.length}</strong> selected group
                    {selectedIds.length > 1 ? "s" : ""} as featured?
                  </>
                )}
                {bulkModalAction === "unfeature" && (
                  <>
                    Remove featured badge from <strong>{selectedIds.length}</strong> selected group
                    {selectedIds.length > 1 ? "s" : ""}?
                  </>
                )}
              </p>

              {requiresBulkReason && (
                <AdminField
                  label="Moderation Reason (Required, min 10 chars)"
                  helper={`${bulkReasonInput.trim().length}/10 minimum characters`}
                >
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {GROUP_MODERATION_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setBulkReasonInput(preset)}
                        className="px-2 py-1 text-[11px] rounded-md border border-border bg-muted/60 hover:bg-muted text-foreground transition cursor-pointer"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={bulkReasonInput}
                    onChange={(e) => setBulkReasonInput(e.target.value)}
                    rows={3}
                    placeholder="Provide a clear reason sent to the affected group owners..."
                    className={ADMIN_TEXTAREA_CLASS}
                  />
                </AdminField>
              )}

              <div className="border border-border rounded-xl bg-muted/30 p-3 max-h-48 overflow-y-auto space-y-2">
                <div className="flex justify-between items-center text-xs font-semibold text-muted-foreground border-b border-border pb-1.5">
                  <span>Selected Items ({selectedIds.length})</span>
                  <span>Platform</span>
                </div>
                {groups
                  .filter((g) => selectedIds.includes(g.id))
                  .map((g) => (
                    <div
                      key={g.id}
                      className="flex items-center justify-between gap-2 text-xs py-1"
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        <div className="w-6 h-6 rounded bg-muted border border-border flex items-center justify-center font-semibold shrink-0 overflow-hidden">
                          {g.logoUrl ? (
                            <img src={g.logoUrl} alt="" className="w-full h-full object-cover" />
                          ) : (
                            g.name.substring(0, 1)
                          )}
                        </div>
                        <span className="font-semibold text-foreground truncate">{g.name}</span>
                      </div>
                      <AdminBadge variant="neutral">{g.platform}</AdminBadge>
                    </div>
                  ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <AdminActionButton
                variant="secondary"
                disabled={isProcessingBulk}
                onClick={() => {
                  setBulkModalAction(null);
                  setBulkReasonInput("");
                }}
              >
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant={bulkModalAction === "delete" ? "danger" : "primary"}
                loading={isProcessingBulk}
                disabled={requiresBulkReason && bulkReasonInput.trim().length < 10}
                onClick={executeBulkAction}
              >
                Confirm {bulkModalAction.charAt(0).toUpperCase() + bulkModalAction.slice(1)} (
                {selectedIds.length})
              </AdminActionButton>
            </div>
          </>
        )}
      </AdminModal>

      {/* Modal: Submitter Inspector */}
      <AdminModal
        open={!!inspectSubmitterUid}
        onClose={() => setInspectSubmitterUid(null)}
        title="Submitter Identity & History"
        icon={User}
        maxWidthClass="max-w-2xl"
      >
        {submitterLoading ? (
          <AdminLoadingBox label="Loading submitter details..." />
        ) : (
          <div className="space-y-5 text-xs">
            <div className="flex items-start gap-4 p-4 bg-muted/30 border border-border rounded-xl">
              <div className="w-12 h-12 rounded-xl bg-primary/10 text-primary font-bold text-lg flex items-center justify-center overflow-hidden border border-border shrink-0">
                {submitterProfile?.photoURL ? (
                  <img
                    src={submitterProfile.photoURL}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                ) : (
                  (submitterProfile?.displayName || "U").substring(0, 2).toUpperCase()
                )}
              </div>

              <div className="flex-1 space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-semibold text-foreground">
                    {submitterProfile?.displayName || "User Profile"}
                  </h3>
                  <AdminBadge variant="primary">
                    {submitterProfile?.role || "user"}
                  </AdminBadge>
                  {submitterProfile?.emailVerified && (
                    <AdminBadge variant="success">
                      <BadgeCheck className="w-3 h-3" /> Email Verified
                    </AdminBadge>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-muted-foreground pt-1">
                  <p className="flex items-center gap-1.5 truncate">
                    <Mail className="w-4 h-4 text-primary shrink-0" />
                    <span className="truncate">{submitterProfile?.email || "No email"}</span>
                  </p>
                  <p className="flex items-center gap-1.5 truncate">
                    <Phone className="w-4 h-4 text-primary shrink-0" />
                    <span className="truncate">
                      {(submitterProfile as any)?.phoneNumber || submitterProfile?.phone
                        ? formatIndianMobileDisplay(
                            (submitterProfile as any)?.phoneNumber || submitterProfile?.phone
                          )
                        : "No phone"}
                    </span>
                  </p>
                  <p className="flex items-center gap-1.5 truncate">
                    <Shield className="w-4 h-4 text-primary shrink-0" />
                    <span className="font-mono truncate">UID: {inspectSubmitterUid}</span>
                  </p>
                  <p className="flex items-center gap-1.5 truncate">
                    <MapPin className="w-4 h-4 text-amber-500 shrink-0" />
                    <span className="truncate">
                      {formatLocation(
                        {
                          city: submitterProfile?.city,
                          district: submitterProfile?.district,
                          state: submitterProfile?.state,
                        },
                        { fallback: "Not specified" }
                      )}
                    </span>
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-sm text-foreground">
                  Submission History ({submitterHistory.length} groups)
                </h4>
                <Link
                  href="/webmaster/users"
                  className="text-xs text-primary hover:underline font-semibold"
                >
                  View in User Management →
                </Link>
              </div>

              {submitterHistory.length === 0 ? (
                <AdminEmptyState
                  icon={AlertCircle}
                  message="No group submissions found for this user."
                />
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {submitterHistory.map((g) => (
                    <div
                      key={g.id}
                      className="p-3 bg-card border border-border rounded-xl flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{g.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {g.platform} • {g.categoryName} • Joins: {g.joinCount || 0}
                        </p>
                      </div>
                      <AdminBadge
                        variant={
                          g.status === "approved"
                            ? "success"
                            : g.status === "rejected"
                            ? "danger"
                            : "warning"
                        }
                      >
                        {g.status}
                      </AdminBadge>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2 border-t border-border">
              <AdminActionButton
                variant="secondary"
                onClick={() => setInspectSubmitterUid(null)}
              >
                Close
              </AdminActionButton>
            </div>
          </div>
        )}
      </AdminModal>

      {/* Single Group Moderation Reason Modal (Reject, Hide, Delete) */}
      <AdminModal
        open={!!moderationPrompt}
        onClose={() => {
          setModerationPrompt(null);
          setModerationReasonInput("");
        }}
        title={
          moderationPrompt?.action === "delete"
            ? "Delete Group Permanently"
            : moderationPrompt?.action === "hide"
            ? "Hide Group from Directory"
            : "Reject Group Listing"
        }
        icon={
          moderationPrompt?.action === "delete"
            ? Trash2
            : moderationPrompt?.action === "hide"
            ? EyeOff
            : XCircle
        }
        maxWidthClass="max-w-md"
      >
        {moderationPrompt && (
          <div className="space-y-4">
            <div className="p-3 bg-muted/40 border border-border rounded-xl text-xs space-y-1">
              <p className="font-semibold text-foreground">{moderationPrompt.group.name}</p>
              <p className="text-muted-foreground">
                {moderationPrompt.group.platform} • {moderationPrompt.group.categoryName}
              </p>
            </div>

            <AdminField
              label="Moderation Reason (Required, min 10 chars)"
              helper={`${moderationReasonInput.trim().length}/10 minimum characters`}
            >
              <div className="flex flex-wrap gap-1.5 mb-2">
                {GROUP_MODERATION_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setModerationReasonInput(preset)}
                    className="px-2 py-1 text-[11px] rounded-md border border-border bg-muted/60 hover:bg-muted text-foreground transition cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <textarea
                value={moderationReasonInput}
                onChange={(e) => setModerationReasonInput(e.target.value)}
                rows={3}
                placeholder="Explain why this listing is being moderated (sent to owner)..."
                className={ADMIN_TEXTAREA_CLASS}
              />
            </AdminField>

            <div className="flex justify-end gap-2 pt-2">
              <AdminActionButton
                variant="secondary"
                onClick={() => {
                  setModerationPrompt(null);
                  setModerationReasonInput("");
                }}
              >
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant={moderationPrompt.action === "delete" ? "danger" : "primary"}
                loading={actionLoading === moderationPrompt.group.id}
                disabled={moderationReasonInput.trim().length < 10}
                onClick={executeSingleModeration}
              >
                {moderationPrompt.action === "delete"
                  ? "Delete Permanently"
                  : moderationPrompt.action === "hide"
                  ? "Confirm Hide"
                  : "Confirm Reject"}
              </AdminActionButton>
            </div>
          </div>
        )}
      </AdminModal>

      <ConfirmDialog
        open={!!blockEmailTarget}
        onOpenChange={(open) => {
          if (!open && !blockingEmail) setBlockEmailTarget(null);
        }}
        title="Block Submitter Email"
        description={`Block "${blockEmailTarget || ""}" from making future public group submissions? Existing listings remain unchanged and you can unblock this address later in Webmaster Settings.`}
        confirmText="Block Email"
        variant="destructive"
        loading={blockingEmail}
        onConfirm={handleConfirmBlockEmail}
      />

      <AdminModal
        open={migrationOpen}
        onClose={() => {
          if (!migrationBusy) setMigrationOpen(false);
        }}
        title="Legacy Group Ownership Migration"
        icon={Shield}
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Firestore Security Rules cannot hide individual fields inside a readable document. New
            submissions no longer store ownership keys on public group records. Run a dry run first
            to inspect legacy documents, then apply to backfill{" "}
            <span className="font-mono text-foreground">groupOwnership</span> and delete legacy keys.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <AdminActionButton
              variant="secondary"
              loading={migrationBusy}
              onClick={() => handleRunOwnershipMigration("dry-run")}
            >
              Run Dry Run
            </AdminActionButton>
          </div>

          {migrationResult && (
            <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm space-y-2">
              {migrationResult.error ? (
                <p className="text-destructive font-medium">{migrationResult.error}</p>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-muted-foreground block text-xs">Scanned</span>
                      <span className="font-semibold">{formatIndianNumber(migrationResult.scannedCount || 0)}</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-xs">
                        {migrationResult.mode === "apply" ? "Migrated" : "Needs Migration"}
                      </span>
                      <span className="font-semibold">
                        {formatIndianNumber(
                          migrationResult.mode === "apply"
                            ? migrationResult.migratedCount || 0
                            : migrationResult.groupsNeedingMigration || 0
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block text-xs">
                        {migrationResult.mode === "apply" ? "Backfilled Ownership" : "Missing Ownership Docs"}
                      </span>
                      <span className="font-semibold">
                        {formatIndianNumber(
                          migrationResult.mode === "apply"
                            ? migrationResult.backfilledOwnershipCount || 0
                            : migrationResult.missingOwnershipDocsToBackfill || 0
                        )}
                      </span>
                    </div>
                    {migrationResult.mode === "apply" && (
                      <div>
                        <span className="text-muted-foreground block text-xs">Failed</span>
                        <span className="font-semibold">{formatIndianNumber(migrationResult.failedCount || 0)}</span>
                      </div>
                    )}
                  </div>
                  {migrationResult.fieldCounts &&
                    Object.values(migrationResult.fieldCounts).some((c) => c > 0) && (
                      <div className="pt-1 border-t border-border">
                        <span className="text-xs text-muted-foreground block mb-1">Legacy field counts</span>
                        <div className="flex flex-wrap gap-1.5 text-xs font-mono">
                          {Object.entries(migrationResult.fieldCounts)
                            .filter(([, count]) => count > 0)
                            .map(([key, count]) => (
                              <span key={key} className="rounded bg-background border border-border px-1.5 py-0.5">
                                {key}: {formatIndianNumber(count)}
                              </span>
                            ))}
                        </div>
                      </div>
                    )}
                  {migrationResult.truncated && (
                    <p className="text-xs text-muted-foreground">
                      Batch limit reached. Re-run after applying until 0 groups need migration.
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {migrationResult?.success &&
            migrationResult.mode === "dry-run" &&
            (migrationResult.groupsNeedingMigration || 0) > 0 && (
              <div className="space-y-2 border-t border-border pt-3">
                <AdminField
                  label={`Type "${MIGRATE_OWNERSHIP_CONFIRMATION_PHRASE}" to apply`}
                >
                  <input
                    type="text"
                    value={migrationPhrase}
                    onChange={(e) => setMigrationPhrase(e.target.value)}
                    placeholder={MIGRATE_OWNERSHIP_CONFIRMATION_PHRASE}
                    className={ADMIN_INPUT_MONO_CLASS}
                    disabled={migrationBusy}
                  />
                </AdminField>
                <div className="flex justify-end">
                  <AdminActionButton
                    variant="danger"
                    loading={migrationBusy}
                    disabled={migrationPhrase.trim() !== MIGRATE_OWNERSHIP_CONFIRMATION_PHRASE}
                    onClick={() => handleRunOwnershipMigration("apply")}
                  >
                    Apply Migration
                  </AdminActionButton>
                </div>
              </div>
            )}

          <div className="flex justify-end pt-2 border-t border-border">
            <AdminActionButton
              variant="secondary"
              disabled={migrationBusy}
              onClick={() => setMigrationOpen(false)}
            >
              Close
            </AdminActionButton>
          </div>
        </div>
      </AdminModal>
    </AdminShell>
  );
}

function StatusBadge({ status, changesRequested }: { status: GroupStatus; changesRequested?: boolean }) {
  if (changesRequested) {
    return <AdminBadge variant="primary">Changes Requested</AdminBadge>;
  }
  switch (status) {
    case "approved":
      return <AdminBadge variant="success">Approved</AdminBadge>;
    case "rejected":
      return <AdminBadge variant="danger">Rejected</AdminBadge>;
    default:
      return <AdminBadge variant="warning">Pending</AdminBadge>;
  }
}
