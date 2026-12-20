import { useState, useEffect } from "react";
import { useFreshList } from "@/hooks/useFreshList";
import { ListFreshnessBar } from "@/components/ListFreshnessBar";
import {
  getAllUsers,
  updateUserStatus,
  adminUpdateUser,
  deleteUserAccountAdmin,
  toggleUserEmailVerified,
  toggleUserPhoneVerified,
  getDeletionRequests,
  approveDeletionRequest,
  rejectDeletionRequest,
  getUserGroups,
  getUserFavorites,
  getUserNotifications,
} from "@/lib/firestore";
import type {
  UserProfile,
  DeletionRequest,
  AccountStatus,
  Group,
  Favorite,
  Notification,
} from "@/lib/types";
import { useLocation as useAppLocation } from "@/contexts/LocationContext";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import {
  formatIndianMobileDisplay,
  normalizeIndianPhoneOnRead,
  normalizePhone,
  validateFullName,
  validateIndianMobile,
} from "@/lib/utils";
import { escapeCsvCell } from "@/lib/csv";
import { formatLocation, isLocationOptionDisabled } from "@/lib/location-utils";
import {
  DELETION_REJECT_COOLDOWN_DAYS,
  MODERATION_POLICIES,
  MODERATION_REASON_MIN_LENGTH,
  SUSPENSION_DURATION_OPTIONS,
  computeSuspensionEndIso,
  parseSuspensionDurationLabel,
  type ModerationPolicy,
  type SuspensionPreset,
} from "@/lib/auth-policy";
import { PhoneInput } from "@/components/ui/phone-input";
import { FullNameInput } from "@/components/ui/full-name-input";
import { SYSTEM_WEBMASTER_ACTOR } from "@/lib/webmaster-config";
import {
  Users,
  Shield,
  Search,
  AlertTriangle,
  CheckCircle2,
  Ban,
  UserCheck,
  Trash2,
  Edit3,
  Eye,
  Check,
  X,
  Folder,
  Heart,
  Bell,
  ShieldAlert,
  Download,
  BadgeCheck,
  RotateCcw,
  UserX,
  RefreshCw,
  Info,
  AtSign,
  Unlock,
  Wrench,
} from "lucide-react";
import {
  ADMIN_INPUT_CLASS,
  ADMIN_SELECT_CLASS,
  ADMIN_TEXTAREA_CLASS,
  AdminActionButton,
  AdminBadge,
  AdminCard,
  AdminEmptyState,
  AdminField,
  AdminLoadingBox,
  AdminModal,
  AdminPagination,
  AdminRow,
  AdminStatCard,
  AdminSubTabs,
} from "@/components/admin/AdminConsoleUI";
import { AdminRowActions } from "@/components/admin/AdminRowActions";
import {
  DEFAULT_ADMIN_PAGE_SIZE,
  formatSerialNumber,
  paginateItems,
} from "@/lib/counting";
import { AdminShell } from "@/components/admin/AdminShell";

export default function AdminUsers() {
  const { user: currentUser } = useAuth();
  const { states, getDistrictsForState, getCitiesForDistrict } =
    useAppLocation();
  const [tab, setTab] = useState<"users" | "deletions">("users");

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [deletions, setDeletions] = useState<DeletionRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [stateFilter, setStateFilter] = useState<string>("all");
  const [districtFilter, setDistrictFilter] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [updating, setUpdating] = useState<string | null>(null);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, stateFilter, districtFilter]);

  // User detail drawer modal
  const [viewUser, setViewUser] = useState<UserProfile | null>(null);
  const [userGroups, setUserGroups] = useState<Group[]>([]);
  const [userFavs, setUserFavs] = useState<Favorite[]>([]);
  const [userNotifs, setUserNotifs] = useState<Notification[]>([]);
  const [modalLoading, setModalLoading] = useState(false);

  // Edit user modal
  const [editUser, setEditUser] = useState<UserProfile | null>(null);

  // Delete user confirmation modal
  const [deleteTargetUser, setDeleteTargetUser] = useState<UserProfile | null>(null);

  // Suspend confirmation modal
  const [suspendTargetUser, setSuspendTargetUser] = useState<UserProfile | null>(null);
  const [suspendReasonInput, setSuspendReasonInput] = useState("");
  const [suspendDuration, setSuspendDuration] = useState<SuspensionPreset>("7d");
  const [suspendCustomDate, setSuspendCustomDate] = useState("");
  const [suspendPolicy, setSuspendPolicy] = useState<ModerationPolicy>(MODERATION_POLICIES[0]);

  // Ban confirmation modal
  const [banTargetUser, setBanTargetUser] = useState<UserProfile | null>(null);
  const [banReasonInput, setBanReasonInput] = useState("");
  const [banPolicy, setBanPolicy] = useState<ModerationPolicy>(MODERATION_POLICIES[0]);
  const [banConfirmed, setBanConfirmed] = useState(false);

  // Reissue username modal
  const [reissueTargetUser, setReissueTargetUser] = useState<UserProfile | null>(null);
  const [reissueReasonInput, setReissueReasonInput] = useState("");
  const [reissueResult, setReissueResult] = useState<{
    oldUsername: string | null;
    username: string;
  } | null>(null);

  // Username backfill modal (dry-run -> apply)
  const [backfillModalOpen, setBackfillModalOpen] = useState(false);
  const [backfillLoading, setBackfillLoading] = useState(false);
  const [backfillSummary, setBackfillSummary] = useState<{
    dryRun: boolean;
    scanned: number;
    alreadyAssigned: number;
    missing: number;
    updated: number;
    skippedDeleted: number;
    failed: number;
    sample?: Array<{ uid?: string; accountUid?: string; username?: string; displayName?: string }>;
  } | null>(null);

  // Role promotion / demotion modal
  const [roleTarget, setRoleTarget] = useState<{
    user: UserProfile;
    nextRole: "user" | "webmaster";
  } | null>(null);

  // Approve deletion confirmation modal
  const [approveTargetRequest, setApproveTargetRequest] =
    useState<DeletionRequest | null>(null);

  // Deletion request reject modal
  const [rejectTargetRequest, setRejectTargetRequest] =
    useState<DeletionRequest | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState("");
  const [rejectNextStepsInput, setRejectNextStepsInput] = useState("");

  const loadData = async () => {
    setLoading(true);
    try {
      const [uData, dData] = await Promise.all([
        getAllUsers(),
        getDeletionRequests(),
      ]);
      setUsers(uData);
      setDeletions(dData);
      freshList.markUpdated();
    } catch (err) {
      console.error("Error loading user administration data:", err);
      toast.error("Failed to load user administration data");
    } finally {
      setLoading(false);
    }
  };

  const freshList = useFreshList(loadData);

  useEffect(() => {
    loadData();
  }, []);

  // Open user inspector modal
  const handleInspectUser = async (user: UserProfile) => {
    setViewUser(user);
    setModalLoading(true);
    try {
      const [groups, favs, notifs] = await Promise.all([
        getUserGroups(user.uid),
        getUserFavorites(user.uid),
        getUserNotifications(user.uid),
      ]);
      setUserGroups(groups);
      setUserFavs(favs);
      setUserNotifs(notifs);
    } catch (err) {
      console.error("Error loading user details:", err);
      toast.error("Failed to load user activity records");
    } finally {
      setModalLoading(false);
    }
  };

  // Self & protected webmaster checks
  const isActualSelf = (uid: string) => Boolean(currentUser?.uid && currentUser.uid === uid);

  const isSelf = (uid: string) => {
    if (isActualSelf(uid)) return true;
    const targetUser = users.find((u) => u.uid === uid);
    if (targetUser?.role === "webmaster") {
      return true;
    }
    return false;
  };

  const activeWebmasterCount = users.filter(
    (u) => u.role === "webmaster" && (!u.status || u.status === "active")
  ).length;

  const MODERATION_PRESETS = [
    "Spam or repetitive promotional abuse",
    "Misleading or fake invite links",
    "Harassment or inappropriate behavior",
    "Violation of LinkCloud community guidelines",
  ];

  const computeSuspendedUntil = (): string | null => {
    return computeSuspensionEndIso(suspendDuration, suspendCustomDate || null);
  };

  const callAdminUserPost = async (path: string, body: Record<string, unknown>) => {
    if (!currentUser) {
      throw new Error("Webmaster authentication session missing. Please sign in again.");
    }
    const idToken = await currentUser.getIdToken();
    const res = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(body),
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok || !payload?.success) {
      throw new Error(payload?.error || `Request failed (${res.status}).`);
    }
    return payload;
  };

  const handleUnlockThrottle = async (target: UserProfile) => {
    setUpdating(target.uid);
    try {
      await callAdminUserPost("/api/admin/users/unlock-throttle", { uid: target.uid });
      toast.success(
        `Login lockout and throttle counters cleared for ${target.displayName || target.email || target.uid}.`
      );
    } catch (err: any) {
      toast.error(err?.message || "Failed to unlock login throttle.");
    } finally {
      setUpdating(null);
    }
  };

  const executeReissueUsername = async () => {
    if (!reissueTargetUser) return;
    setUpdating(reissueTargetUser.uid);
    try {
      const payload = await callAdminUserPost("/api/admin/users/reissue-username", {
        uid: reissueTargetUser.uid,
        reason: reissueReasonInput.trim() || undefined,
      });
      const nextUsername = String(payload.username || "");
      const oldUsername = payload.oldUsername ? String(payload.oldUsername) : null;
      setReissueResult({ oldUsername, username: nextUsername });
      if (nextUsername) {
        setUsers((prev) =>
          prev.map((u) =>
            u.uid === reissueTargetUser.uid ? { ...u, username: nextUsername } : u
          )
        );
        if (viewUser?.uid === reissueTargetUser.uid) {
          setViewUser((prev) => (prev ? { ...prev, username: nextUsername } : null));
        }
      }
      toast.success(
        oldUsername
          ? `Username reissued: @${oldUsername} → @${nextUsername}`
          : `Username assigned: @${nextUsername}`
      );
      loadData();
    } catch (err: any) {
      toast.error(err?.message || "Failed to reissue username.");
    } finally {
      setUpdating(null);
    }
  };

  const handleRunBackfill = async (dryRun: boolean) => {
    setBackfillLoading(true);
    try {
      const payload = await callAdminUserPost("/api/admin/users/backfill-usernames", {
        dryRun,
      });
      setBackfillSummary({
        dryRun: Boolean(payload.dryRun),
        scanned: Number(payload.scanned || 0),
        alreadyAssigned: Number(payload.alreadyAssigned || 0),
        missing: Number(payload.missing || 0),
        updated: Number(payload.updated || 0),
        skippedDeleted: Number(payload.skippedDeleted || 0),
        failed: Number(payload.failed || 0),
        sample: Array.isArray(payload.sample) ? payload.sample : [],
      });
      if (dryRun) {
        toast.success(
          `Dry-run complete: ${Number(payload.missing || 0)} account(s) missing a username.`
        );
      } else {
        toast.success(
          `Backfill applied: ${Number(payload.updated || 0)} username(s) assigned.`
        );
        if (Number(payload.updated || 0) > 0) {
          loadData();
        }
      }
    } catch (err: any) {
      toast.error(err?.message || "Failed to run username backfill.");
    } finally {
      setBackfillLoading(false);
    }
  };

  const handleSetUserStatus = async (
    uid: string,
    targetStatus: AccountStatus,
    reason?: string,
    suspendedUntil?: string | null,
    violatedPolicy?: string | null,
    suspensionDuration?: string | null
  ) => {
    if (isSelf(uid)) {
      toast.error(
        "Self-Protection: You cannot change status, suspend, or ban your active Webmaster account."
      );
      setSuspendTargetUser(null);
      setBanTargetUser(null);
      return;
    }

    const cleanReason = typeof reason === "string" ? reason.trim() : "";
    if (
      (targetStatus === "suspended" || targetStatus === "banned") &&
      cleanReason.length < MODERATION_REASON_MIN_LENGTH
    ) {
      toast.error("A moderation reason of at least 10 characters is required.");
      return;
    }
    if (targetStatus === "suspended" && suspendDuration === "custom") {
      if (!suspendCustomDate || !suspendedUntil || new Date(suspendedUntil).getTime() <= Date.now()) {
        toast.error("Please select a valid future date and time for custom suspension.");
        return;
      }
    }

    const webmasterEmail = currentUser?.email || SYSTEM_WEBMASTER_ACTOR;
    const webmasterUid = currentUser?.uid || "webmaster";

    setUpdating(uid);
    try {
      await updateUserStatus(uid, targetStatus, webmasterEmail, webmasterUid, {
        reason: cleanReason,
        suspendedUntil: suspendedUntil ?? null,
        violatedPolicy: targetStatus === "active" ? null : violatedPolicy || null,
        suspensionDuration: targetStatus === "suspended" ? suspensionDuration || null : null,
      });
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === uid
            ? {
                ...u,
                status: targetStatus,
                active: targetStatus === "active",
                suspended: targetStatus === "suspended",
                banned: targetStatus === "banned",
                moderationReason: targetStatus === "active" ? null : cleanReason,
                suspendedUntil: targetStatus === "suspended" ? suspendedUntil ?? null : null,
                violatedPolicy: targetStatus === "active" ? null : violatedPolicy || null,
                suspensionDuration: targetStatus === "suspended" ? suspensionDuration || null : null,
              }
            : u
        )
      );
      if (viewUser?.uid === uid) {
        setViewUser((prev) =>
          prev
            ? {
                ...prev,
                status: targetStatus,
                active: targetStatus === "active",
                suspended: targetStatus === "suspended",
                banned: targetStatus === "banned",
                moderationReason: targetStatus === "active" ? null : cleanReason,
                suspendedUntil: targetStatus === "suspended" ? suspendedUntil ?? null : null,
                violatedPolicy: targetStatus === "active" ? null : violatedPolicy || null,
                suspensionDuration: targetStatus === "suspended" ? suspensionDuration || null : null,
              }
            : null
        );
      }
      setSuspendTargetUser(null);
      setSuspendReasonInput("");
      setSuspendPolicy(MODERATION_POLICIES[0]);
      setBanTargetUser(null);
      setBanReasonInput("");
      setBanPolicy(MODERATION_POLICIES[0]);
      setBanConfirmed(false);
      const actionLabel =
        targetStatus === "active"
          ? "activated & unsuspended"
          : targetStatus === "suspended"
          ? "suspended"
          : "banned";
      toast.success(
        `User account successfully ${actionLabel} in Firestore & Firebase Authentication.`
      );
      loadData();
    } catch (err: any) {
      console.error("Failed to update user status:", err);
      toast.error(err?.message || "Failed to update user status");
    } finally {
      setUpdating(null);
    }
  };

  const executeRoleChange = async () => {
    if (!roleTarget) return;
    const { user: target, nextRole } = roleTarget;
    if (isActualSelf(target.uid) && nextRole !== "webmaster") {
      toast.error("Self-Protection: You cannot demote your own active Webmaster account.");
      setRoleTarget(null);
      return;
    }
    if (nextRole === "user" && activeWebmasterCount <= 1) {
      toast.error("Last-Webmaster Safeguard: At least one active Webmaster must remain in the system.");
      setRoleTarget(null);
      return;
    }

    setUpdating(target.uid);
    try {
      await adminUpdateUser({
        uid: target.uid,
        role: nextRole,
        roleOnly: true,
      });
      setUsers((prev) =>
        prev.map((u) => (u.uid === target.uid ? { ...u, role: nextRole } : u))
      );
      if (viewUser?.uid === target.uid) {
        setViewUser((prev) => (prev ? { ...prev, role: nextRole } : null));
      }
      toast.success(
        nextRole === "webmaster"
          ? `${target.displayName || target.email || "User"} promoted to Webmaster.`
          : `${target.displayName || target.email || "User"} demoted to User.`
      );
      setRoleTarget(null);
      loadData();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update user role.");
    } finally {
      setUpdating(null);
    }
  };

  const handleVerifyUserFully = async (uid: string) => {
    const webmasterEmail = currentUser?.email || SYSTEM_WEBMASTER_ACTOR;
    const webmasterUid = currentUser?.uid || "webmaster";

    setUpdating(uid);
    try {
      await Promise.all([
        toggleUserEmailVerified(uid, true, webmasterEmail, webmasterUid),
        toggleUserPhoneVerified(uid, true, webmasterEmail, webmasterUid),
      ]);
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === uid ? { ...u, emailVerified: true, phoneVerified: true } : u
        )
      );
      if (viewUser?.uid === uid) {
        setViewUser((prev) =>
          prev ? { ...prev, emailVerified: true, phoneVerified: true } : null
        );
      }
      toast.success(
        "User verified (Email & Phone verified in Firestore profile)."
      );
    } catch (err: any) {
      console.error("Failed to verify user:", err);
      toast.error(err?.message || "Failed to verify user.");
    } finally {
      setUpdating(null);
    }
  };

  const handleToggleEmailVerify = async (uid: string, current: boolean) => {
    const webmasterEmail = currentUser?.email || SYSTEM_WEBMASTER_ACTOR;
    const webmasterUid = currentUser?.uid || "webmaster";

    setUpdating(uid);
    try {
      await toggleUserEmailVerified(uid, !current, webmasterEmail, webmasterUid);
      setUsers((prev) =>
        prev.map((u) => (u.uid === uid ? { ...u, emailVerified: !current } : u))
      );
      if (viewUser?.uid === uid) {
        setViewUser((prev) =>
          prev ? { ...prev, emailVerified: !current } : null
        );
      }
      toast.success(
        !current
          ? "Email verified in profile"
          : "Email marked unverified in profile"
      );
    } catch (err: any) {
      console.error("Failed to toggle email verification:", err);
      toast.error(err?.message || "Failed to update email verification");
    } finally {
      setUpdating(null);
    }
  };

  const handleTogglePhoneVerify = async (uid: string, current: boolean) => {
    const webmasterEmail = currentUser?.email || SYSTEM_WEBMASTER_ACTOR;
    const webmasterUid = currentUser?.uid || "webmaster";

    setUpdating(uid);
    try {
      await toggleUserPhoneVerified(uid, !current, webmasterEmail, webmasterUid);
      setUsers((prev) =>
        prev.map((u) => (u.uid === uid ? { ...u, phoneVerified: !current } : u))
      );
      if (viewUser?.uid === uid) {
        setViewUser((prev) =>
          prev ? { ...prev, phoneVerified: !current } : null
        );
      }
      toast.success(
        !current
          ? "Phone verified in profile"
          : "Phone marked unverified in profile"
      );
    } catch (err: any) {
      console.error("Failed to toggle phone verification:", err);
      toast.error(err?.message || "Failed to update phone verification");
    } finally {
      setUpdating(null);
    }
  };

  const executeDeleteUserPermanently = async () => {
    if (!deleteTargetUser) return;
    const uid = deleteTargetUser.uid;

    if (isSelf(uid)) {
      toast.error(
        "Self-Protection: You cannot delete your active Webmaster account."
      );
      setDeleteTargetUser(null);
      return;
    }

    const webmasterEmail = currentUser?.email || SYSTEM_WEBMASTER_ACTOR;
    const webmasterUid = currentUser?.uid || "webmaster";

    setUpdating(uid);
    try {
      await deleteUserAccountAdmin(uid, webmasterEmail, webmasterUid);
      setUsers((prev) => prev.filter((u) => u.uid !== uid));
      if (viewUser?.uid === uid) setViewUser(null);
      setDeleteTargetUser(null);
      toast.success(
        "User account and associated application records permanently deleted from Firestore and Authentication."
      );
      loadData();
    } catch (err: any) {
      console.error("Failed to delete user account:", err);
      toast.error(err?.message || "Failed to delete user account");
    } finally {
      setUpdating(null);
    }
  };

  const executeApproveDeletion = async () => {
    if (!approveTargetRequest) return;
    const requestId = approveTargetRequest.id;
    const uid = approveTargetRequest.uid;

    if (isSelf(uid)) {
      toast.error(
        "Self-Protection: You cannot approve deletion of your active Webmaster account."
      );
      setApproveTargetRequest(null);
      return;
    }

    const webmasterEmail = currentUser?.email || SYSTEM_WEBMASTER_ACTOR;
    const webmasterUid = currentUser?.uid || "webmaster";

    setUpdating(requestId);
    try {
      await approveDeletionRequest(requestId, uid, webmasterEmail, webmasterUid);
      setDeletions((prev) => prev.filter((d) => d.id !== requestId));
      setUsers((prev) => prev.filter((u) => u.uid !== uid));
      if (viewUser?.uid === uid) setViewUser(null);
      setApproveTargetRequest(null);
      toast.success(
        "Account deletion request approved. User profile, records, and auth credentials permanently purged."
      );
      loadData();
    } catch (err: any) {
      console.error("Failed to approve deletion request:", err);
      toast.error(err?.message || "Failed to approve deletion request.");
    } finally {
      setUpdating(null);
    }
  };

  const executeRejectDeletion = async () => {
    if (!rejectTargetRequest) return;
    if (rejectReasonInput.trim().length < MODERATION_REASON_MIN_LENGTH) {
      toast.error(
        `Please provide a rejection reason of at least ${MODERATION_REASON_MIN_LENGTH} characters.`
      );
      return;
    }
    const requestId = rejectTargetRequest.id;
    const uid = rejectTargetRequest.uid;

    const webmasterEmail = currentUser?.email || "system-webmaster";
    const webmasterUid = currentUser?.uid || "webmaster";

    setUpdating(requestId);
    try {
      await rejectDeletionRequest(
        requestId,
        uid,
        webmasterEmail,
        webmasterUid,
        rejectReasonInput.trim(),
        rejectNextStepsInput.trim() || undefined
      );
      setDeletions((prev) => prev.filter((d) => d.id !== requestId));
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === uid ? { ...u, deletionRequested: false } : u
        )
      );
      if (viewUser?.uid === uid) {
        setViewUser((prev) =>
          prev ? { ...prev, deletionRequested: false } : null
        );
      }
      setRejectTargetRequest(null);
      setRejectReasonInput("");
      setRejectNextStepsInput("");
      toast.success(
        `Account deletion request rejected. User notified and ${DELETION_REJECT_COOLDOWN_DAYS}-day cooldown applied.`
      );
      loadData();
    } catch (err: any) {
      console.error("Failed to reject deletion request:", err);
      toast.error(err?.message || "Failed to reject deletion request.");
    } finally {
      setUpdating(null);
    }
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;

    const nameCheck = validateFullName(editUser.displayName || "");
    if (!nameCheck.valid) {
      toast.error(nameCheck.error || "Please enter a valid Full Name.");
      return;
    }

    const rawPhone = (editUser.phone || "").trim();
    let canonicalPhone = "";
    if (rawPhone) {
      const phoneCheck = validateIndianMobile(rawPhone);
      if (!phoneCheck.valid) {
        toast.error(phoneCheck.error || "Please enter a valid 10-digit Indian mobile number.");
        return;
      }
      canonicalPhone = phoneCheck.formatted;
    }

    setUpdating(editUser.uid);
    try {
      await adminUpdateUser({
        uid: editUser.uid,
        displayName: nameCheck.formatted,
        phone: canonicalPhone,
        dob: editUser.dob || "",
        address: editUser.address || "",
        state: editUser.state || "",
        district: editUser.district || "",
        city: editUser.city || "",
        bio: editUser.bio || "",
      });

      setUsers((prev) =>
        prev.map((u) =>
          u.uid === editUser.uid
            ? {
                ...u,
                displayName: nameCheck.formatted,
                phone: canonicalPhone,
                dob: editUser.dob || "",
                address: editUser.address || "",
                state: editUser.state,
                district: editUser.district,
                city: editUser.city,
                bio: editUser.bio,
              }
            : u
        )
      );

      if (viewUser?.uid === editUser.uid) {
        setViewUser((prev) =>
          prev
            ? {
                ...prev,
                displayName: nameCheck.formatted,
                phone: canonicalPhone,
                dob: editUser.dob || "",
                address: editUser.address || "",
                state: editUser.state,
                district: editUser.district,
                city: editUser.city,
                bio: editUser.bio,
              }
            : null
        );
      }

      toast.success("User profile & directory index updated successfully");
      setEditUser(null);
    } catch (err: any) {
      console.error("Failed to update user profile:", err);
      toast.error(err?.message || "Failed to update user profile");
    } finally {
      setUpdating(null);
    }
  };

  const handleExportCSV = () => {
    if (filteredUsers.length === 0) {
      toast.info("No user records to export.");
      return;
    }

    const headers = [
      "Account UID",
      "Username",
      "Firebase UID",
      "Full Name",
      "Email Address",
      "Email Verified",
      "Phone Number",
      "Phone Verified",
      "Role",
      "Status",
      "State",
      "District",
      "City",
      "Bio",
    ];

    const rows = filteredUsers.map((u) => [
      escapeCsvCell(u.accountUid || ""),
      escapeCsvCell(u.username ? `@${u.username}` : ""),
      escapeCsvCell(u.uid || ""),
      escapeCsvCell(u.displayName || ""),
      escapeCsvCell(u.email || ""),
      escapeCsvCell(u.emailVerified ? "TRUE" : "FALSE"),
      escapeCsvCell(u.phone ? formatIndianMobileDisplay(u.phone) : ""),
      escapeCsvCell(u.phoneVerified ? "TRUE" : "FALSE"),
      escapeCsvCell(u.role || "user"),
      escapeCsvCell(u.status || "active"),
      escapeCsvCell(u.state || ""),
      escapeCsvCell(u.district || ""),
      escapeCsvCell(u.city || ""),
      escapeCsvCell(u.bio || ""),
    ]);

    const csvContent = [
      headers.map(escapeCsvCell).join(","),
      ...rows.map((r) => r.join(",")),
    ].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const dateStr = new Date().toISOString().split("T")[0];
    link.setAttribute("download", `linkcloud-users-${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success(
      `Exported ${filteredUsers.length} user records to linkcloud-users-${dateStr}.csv`
    );
  };

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setStateFilter("all");
    setDistrictFilter("all");
  };

  const filteredUsers = users.filter((u) => {
    if (search) {
      const s = search.toLowerCase().trim();
      const sDigits = s.replace(/\D/g, "");
      const uPhoneDigits = normalizePhone(u.phone || "");
      const matchPhoneDigits =
        sDigits.length >= 3 &&
        (uPhoneDigits.includes(sDigits) || (u.phone || "").replace(/\D/g, "").includes(sDigits));
      const sNoAt = s.replace(/^@/, "");
      const matchSearch =
        u.displayName?.toLowerCase().includes(s) ||
        u.username?.toLowerCase().includes(sNoAt) ||
        u.accountUid?.toLowerCase().includes(s) ||
        u.email?.toLowerCase().includes(s) ||
        u.phone?.toLowerCase().includes(s) ||
        matchPhoneDigits ||
        u.state?.toLowerCase().includes(s) ||
        u.district?.toLowerCase().includes(s) ||
        u.city?.toLowerCase().includes(s) ||
        u.uid?.toLowerCase().includes(s);
      if (!matchSearch) return false;
    }

    if (statusFilter !== "all") {
      if (statusFilter === "pending_verification") {
        if (u.emailVerified && u.phoneVerified) return false;
      } else if (statusFilter === "pending_deletion") {
        if (!u.deletionRequested && u.status !== "deleted") return false;
      } else if ((u.status || "active") !== statusFilter) {
        return false;
      }
    }

    if (stateFilter !== "all" && u.state !== stateFilter) {
      return false;
    }

    if (districtFilter !== "all" && u.district !== districtFilter) {
      return false;
    }

    return true;
  });

  const pagedUsers = paginateItems(filteredUsers, page, DEFAULT_ADMIN_PAGE_SIZE);

  const pendingDeletions = deletions.filter((d) => d.status === "pending");
  const activeCount = users.filter(
    (u) => !u.status || u.status === "active"
  ).length;
  const suspendedCount = users.filter((u) => u.status === "suspended").length;
  const bannedCount = users.filter((u) => u.status === "banned").length;
  const hasActiveFilters = Boolean(
    search ||
      statusFilter !== "all" ||
      stateFilter !== "all" ||
      districtFilter !== "all"
  );

  return (
    <AdminShell
      title="User Management Console"
      subtitle="Manage registered accounts, verifications, account status, and deletion requests."
      icon={Users}
      activeTab="users"
      navStats={{ pendingDeletions: pendingDeletions.length }}
      actions={
        <>
          <ListFreshnessBar
            lastUpdatedAt={freshList.lastUpdatedAt}
            refreshing={loading || freshList.refreshing}
            onRefresh={() => void freshList.triggerRefresh(true)}
          />
          <AdminActionButton
            variant="secondary"
            icon={Wrench}
            onClick={() => {
              setBackfillSummary(null);
              setBackfillModalOpen(true);
            }}
          >
            Username Backfill
          </AdminActionButton>
          <AdminActionButton
            variant="secondary"
            icon={RefreshCw}
            loading={loading}
            onClick={loadData}
          >
            Refresh Data
          </AdminActionButton>
          <AdminActionButton
            variant="primary"
            icon={Download}
            onClick={handleExportCSV}
          >
            {`Export CSV (${filteredUsers.length})`}
          </AdminActionButton>
        </>
      }
    >
      {/* Metrics Summary Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <AdminStatCard
          icon={Users}
          label="Total Users"
          value={users.length}
          loading={loading && users.length === 0}
        />
        <AdminStatCard
          icon={CheckCircle2}
          label="Active Users"
          value={activeCount}
          tone="success"
          loading={loading && users.length === 0}
        />
        <AdminStatCard
          icon={Ban}
          label="Suspended"
          value={suspendedCount + bannedCount}
          tone="warning"
          loading={loading && users.length === 0}
        />
        <AdminStatCard
          icon={AlertTriangle}
          label="Deletion Requests"
          value={pendingDeletions.length}
          tone="danger"
          highlight={pendingDeletions.length > 0}
          loading={loading && users.length === 0}
        />
      </div>

      {/* Sub-Tabs */}
      <AdminSubTabs
        activeKey={tab}
        onSelect={setTab}
        items={[
          { key: "users", label: "All Users", count: users.length },
          {
            key: "deletions",
            label: "Account Deletion Requests",
            count: pendingDeletions.length,
            icon: AlertTriangle,
          },
        ]}
      />

      {tab === "users" && (
        <AdminCard className="space-y-4">
          {/* Controls Bar: Search, Status Filter, State Filter (+ District & Reset) */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search name, @username, email, phone, location, UID..."
                  className={`${ADMIN_INPUT_CLASS} pl-10`}
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className={ADMIN_SELECT_CLASS}
              >
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="banned">Banned</option>
                <option value="pending_deletion">Pending Deletion</option>
                <option value="pending_verification">Unverified Accounts</option>
              </select>

              <select
                value={stateFilter}
                onChange={(e) => {
                  setStateFilter(e.target.value);
                  setDistrictFilter("all");
                }}
                className={ADMIN_SELECT_CLASS}
              >
                <option value="all">All States</option>
                {states.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            {(stateFilter !== "all" || hasActiveFilters) && (
              <div className="flex flex-wrap items-center gap-3">
                {stateFilter !== "all" && (
                  <select
                    value={districtFilter}
                    onChange={(e) => setDistrictFilter(e.target.value)}
                    className={`${ADMIN_SELECT_CLASS} sm:w-64`}
                  >
                    <option value="all">All Districts</option>
                    {getDistrictsForState(stateFilter, true).map((d) => (
                      <option key={d.id} value={d.name}>
                        {isLocationOptionDisabled(d) ? `${d.name} (Disabled)` : d.name}
                      </option>
                    ))}
                  </select>
                )}

                {hasActiveFilters && (
                  <AdminActionButton
                    variant="secondary"
                    size="sm"
                    icon={RotateCcw}
                    onClick={resetFilters}
                    title="Reset all search filters"
                  >
                    Reset Filters
                  </AdminActionButton>
                )}
              </div>
            )}
          </div>

          {loading ? (
            <AdminLoadingBox label="Loading registered accounts..." />
          ) : filteredUsers.length === 0 ? (
            <AdminEmptyState
              icon={UserX}
              message="No user accounts found matching criteria."
              helper="Try clearing filters or search terms."
              action={
                hasActiveFilters ? (
                  <AdminActionButton
                    variant="secondary"
                    size="sm"
                    onClick={resetFilters}
                  >
                    Clear Filters
                  </AdminActionButton>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-3">
              {pagedUsers.items.map((u, idx) => {
                const self = isSelf(u.uid);
                const isSuspended = u.status === "suspended";
                const isBanned = u.status === "banned";
                const isDeleted = u.status === "deleted";
                const serialNo = formatSerialNumber(pagedUsers.page, pagedUsers.pageSize, idx);

                return (
                  <AdminRow key={u.uid} highlighted={self}>
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span
                        title="Sr. No."
                        className="min-w-[2rem] text-xs font-mono text-muted-foreground tabular-nums shrink-0"
                      >
                        #{serialNo}
                      </span>
                      <div className="w-10 h-10 rounded-full bg-muted border border-border flex items-center justify-center font-semibold text-xs uppercase overflow-hidden shrink-0">
                        {u.photoURL ? (
                          <img
                            src={u.photoURL}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          u.displayName?.substring(0, 2) || "US"
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-semibold text-sm text-foreground truncate">
                            {u.displayName || "Anonymous User"}
                          </p>

                          {self && (
                            <AdminBadge variant="primary">
                              <Shield className="w-3 h-3" /> Current Webmaster
                            </AdminBadge>
                          )}

                          {isSuspended && (
                            <AdminBadge variant="warning">Suspended</AdminBadge>
                          )}
                          {isBanned && (
                            <AdminBadge variant="danger">Banned</AdminBadge>
                          )}
                          {isDeleted && (
                            <AdminBadge variant="neutral">Deleted</AdminBadge>
                          )}

                          <AdminBadge
                            variant={u.emailVerified ? "success" : "neutral"}
                          >
                            {u.emailVerified ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <X className="w-3 h-3" />
                            )}
                            Email
                          </AdminBadge>

                          <AdminBadge
                            variant={u.phoneVerified ? "primary" : "neutral"}
                          >
                            {u.phoneVerified ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <X className="w-3 h-3" />
                            )}
                            Phone
                          </AdminBadge>

                          <AdminBadge
                            variant={u.role === "webmaster" ? "primary" : "neutral"}
                          >
                            {u.role === "webmaster" ? "Webmaster" : "User"}
                          </AdminBadge>
                        </div>

                        <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="truncate">
                            {u.email || (u.phone ? formatIndianMobileDisplay(u.phone) : "No Contact")}
                          </span>
                          {u.username && (
                            <span
                              className="font-mono text-xs bg-primary/10 px-1.5 py-0.5 rounded border border-primary/20 text-primary"
                              title="Immutable Username"
                            >
                              @{u.username}
                            </span>
                          )}
                          {u.accountUid && (
                            <span
                              className="font-mono text-xs bg-muted px-1.5 py-0.5 rounded border border-border text-foreground"
                              title="Immutable Account UID"
                            >
                              {u.accountUid}
                            </span>
                          )}
                          {u.state && (
                            <span>
                              • {formatLocation({ district: u.district, state: u.state })}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap justify-end w-full sm:w-auto shrink-0">
                      {(!u.emailVerified || !u.phoneVerified) && (
                        <AdminActionButton
                          variant="success-ghost"
                          size="sm"
                          icon={BadgeCheck}
                          loading={updating === u.uid}
                          onClick={() => handleVerifyUserFully(u.uid)}
                          title="Verify Email & Phone for this account"
                        >
                          Verify
                        </AdminActionButton>
                      )}

                      {!self ? (
                        <>
                          {isSuspended ? (
                            <AdminActionButton
                              variant="success-ghost"
                              size="sm"
                              icon={UserCheck}
                              loading={updating === u.uid}
                              onClick={() =>
                                handleSetUserStatus(u.uid, "active")
                              }
                              title="Unsuspend and activate user account"
                            >
                              Unsuspend
                            </AdminActionButton>
                          ) : (
                            <AdminActionButton
                              variant="warning-ghost"
                              size="sm"
                              icon={Ban}
                              disabled={updating === u.uid}
                                onClick={() => {
                                  setSuspendTargetUser(u);
                                  setSuspendReasonInput("");
                                  setSuspendDuration("7d");
                                  setSuspendCustomDate("");
                                  setSuspendPolicy(MODERATION_POLICIES[0]);
                                }}
                                title="Suspend account access temporarily"
                              >
                                Suspend
                              </AdminActionButton>
                            )}

                            {isBanned ? (
                              <AdminActionButton
                                variant="success-ghost"
                                size="sm"
                                icon={UserCheck}
                                loading={updating === u.uid}
                                onClick={() =>
                                  handleSetUserStatus(u.uid, "active")
                                }
                                title="Unban user account"
                              >
                                Unban
                              </AdminActionButton>
                            ) : (
                              <AdminActionButton
                                variant="danger-ghost"
                                size="sm"
                                icon={ShieldAlert}
                                disabled={updating === u.uid}
                                onClick={() => {
                                  setBanTargetUser(u);
                                  setBanReasonInput("");
                                  setBanPolicy(MODERATION_POLICIES[0]);
                                  setBanConfirmed(false);
                                }}
                                title="Ban user account from platform"
                              >
                                Ban
                              </AdminActionButton>
                            )}

                            <AdminActionButton
                              variant="subtle"
                              size="sm"
                              icon={Unlock}
                              loading={updating === u.uid}
                              onClick={() => handleUnlockThrottle(u)}
                              title="Clear login lockout and throttle counters"
                            >
                              Unlock
                            </AdminActionButton>
                        </>
                      ) : null}

                      {!isActualSelf(u.uid) && (
                        u.role === "webmaster" ? (
                          <AdminActionButton
                            variant="subtle"
                            size="sm"
                            icon={Shield}
                            disabled={updating === u.uid || activeWebmasterCount <= 1}
                            onClick={() => setRoleTarget({ user: u, nextRole: "user" })}
                            title={
                              activeWebmasterCount <= 1
                                ? "Last-Webmaster safeguard: cannot demote only active webmaster"
                                : "Demote Webmaster back to regular User"
                            }
                          >
                            Demote
                          </AdminActionButton>
                        ) : (
                          <AdminActionButton
                            variant="subtle"
                            size="sm"
                            icon={Shield}
                            disabled={updating === u.uid}
                            onClick={() => setRoleTarget({ user: u, nextRole: "webmaster" })}
                            title="Promote user to Webmaster role"
                          >
                            Make Webmaster
                          </AdminActionButton>
                        )
                      )}

                      <AdminRowActions
                        rowLabel={u.displayName || u.email || u.uid}
                        primary={[
                          {
                            id: "view",
                            label: "View",
                            icon: Eye,
                            variant: "secondary",
                            showLabelOnPrimary: true,
                            onClick: () => handleInspectUser(u),
                          },
                          {
                            id: "edit",
                            label: "Edit",
                            icon: Edit3,
                            variant: "secondary",
                            onClick: () => setEditUser(u),
                          },
                        ]}
                        more={
                          !self
                            ? [
                                {
                                  id: "delete",
                                  label: "Delete User Permanently",
                                  icon: Trash2,
                                  variant: "danger-ghost",
                                  destructive: true,
                                  disabled: updating === u.uid,
                                  onClick: () => setDeleteTargetUser(u),
                                },
                              ]
                            : []
                        }
                      />
                    </div>
                  </AdminRow>
                );
              })}
            </div>
          )}
          <AdminPagination
            page={pagedUsers.page}
            totalPages={pagedUsers.totalPages}
            totalItems={pagedUsers.totalItems}
            startItem={pagedUsers.startItem}
            endItem={pagedUsers.endItem}
            onPageChange={setPage}
            itemLabel="users"
          />
        </AdminCard>
      )}

      {tab === "deletions" && (
        <AdminCard className="space-y-4">
          {pendingDeletions.length === 0 ? (
            <AdminEmptyState
              icon={CheckCircle2}
              message="No pending account deletion requests."
              helper="All user account deletion requests have been processed."
            />
          ) : (
            <div className="space-y-3">
              {pendingDeletions.map((d) => (
                <AdminRow
                  key={d.id}
                  className="flex-col sm:flex-col items-stretch sm:items-stretch gap-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <h3 className="font-semibold text-sm text-foreground">
                        {d.displayName || "LinkCloud User"}
                      </h3>
                      <p className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>{d.email}</span>
                        <span>•</span>
                        <span>{d.phone ? formatIndianMobileDisplay(d.phone) : "No Phone"}</span>
                        <span>•</span>
                        <span className="font-mono text-foreground">
                          UID: {d.uid}
                        </span>
                      </p>
                    </div>
                    <AdminBadge variant="warning">Pending Approval</AdminBadge>
                  </div>

                  <div className="p-3 bg-muted/40 border border-border rounded-lg text-xs text-foreground">
                    <span className="font-semibold">Reason for Deletion: </span>
                    <span>
                      "{d.reason || "No explicit reason provided"}"
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <AdminActionButton
                      variant="danger"
                      size="sm"
                      icon={Trash2}
                      loading={updating === d.id}
                      onClick={() => setApproveTargetRequest(d)}
                    >
                      Approve Deletion
                    </AdminActionButton>

                    <AdminActionButton
                      variant="secondary"
                      size="sm"
                      disabled={updating === d.id}
                      onClick={() => {
                        setRejectTargetRequest(d);
                        setRejectReasonInput("");
                        setRejectNextStepsInput("");
                      }}
                    >
                      Reject Request
                    </AdminActionButton>
                  </div>
                </AdminRow>
              ))}
            </div>
          )}
        </AdminCard>
      )}

      {/* Inspect User Drawer Modal */}
      <AdminModal
        open={Boolean(viewUser)}
        onClose={() => setViewUser(null)}
        title="User Inspector Profile"
        icon={Eye}
        maxWidthClass="max-w-2xl"
      >
        {viewUser && (
          <div className="space-y-4">
            <div className="flex items-center gap-4 p-4 bg-muted/30 border border-border rounded-xl">
              <div className="w-12 h-12 rounded-full bg-primary/10 text-primary font-semibold text-base flex items-center justify-center overflow-hidden shrink-0">
                {viewUser.photoURL ? (
                  <img
                    src={viewUser.photoURL}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                ) : (
                  viewUser.displayName?.substring(0, 2) || "US"
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-semibold text-base text-foreground">
                    {viewUser.displayName || "No Name"}
                  </h3>
                  {isSelf(viewUser.uid) && (
                    <AdminBadge variant="primary">You (Webmaster)</AdminBadge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {viewUser.email || "No Email"} |{" "}
                  {viewUser.phone ? formatIndianMobileDisplay(viewUser.phone) : "No phone"}
                </p>

                <div className="flex items-center gap-2 flex-wrap pt-1">
                  <AdminActionButton
                    variant={viewUser.emailVerified ? "success-ghost" : "secondary"}
                    size="sm"
                    disabled={updating === viewUser.uid}
                    onClick={() =>
                      handleToggleEmailVerify(
                        viewUser.uid,
                        Boolean(viewUser.emailVerified)
                      )
                    }
                    title="Toggle LinkCloud Profile Email Verification"
                  >
                    {viewUser.emailVerified
                      ? "Email Verified (Click to Revoke)"
                      : "Verify Email"}
                  </AdminActionButton>

                  <AdminActionButton
                    variant={viewUser.phoneVerified ? "primary" : "secondary"}
                    size="sm"
                    disabled={updating === viewUser.uid}
                    onClick={() =>
                      handleTogglePhoneVerify(
                        viewUser.uid,
                        Boolean(viewUser.phoneVerified)
                      )
                    }
                    title="Toggle LinkCloud Profile Phone Verification"
                  >
                    {viewUser.phoneVerified
                      ? "Phone Verified (Click to Revoke)"
                      : "Verify Phone"}
                  </AdminActionButton>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs p-4 bg-muted/20 border border-border rounded-xl">
              <div className="space-y-0.5">
                <span className="text-muted-foreground font-semibold">
                  Username (Immutable)
                </span>
                <p className="font-mono select-all truncate text-primary font-semibold">
                  {viewUser.username ? `@${viewUser.username}` : "Not assigned"}
                </p>
              </div>
              <div className="space-y-0.5">
                <span className="text-muted-foreground font-semibold">
                  Account UID (Immutable)
                </span>
                <p className="font-mono select-all truncate text-primary font-semibold">
                  {viewUser.accountUid || "None (Legacy)"}
                </p>
              </div>
              <div className="space-y-0.5">
                <span className="text-muted-foreground font-semibold">
                  Firebase Auth UID
                </span>
                <p className="font-mono select-all truncate text-foreground">
                  {viewUser.uid}
                </p>
              </div>
              <div className="space-y-0.5">
                <span className="text-muted-foreground font-semibold">
                  Role / Status
                </span>
                <p className="font-semibold capitalize text-foreground">
                  {viewUser.role || "user"} ({viewUser.status || "active"})
                </p>
              </div>
              <div className="space-y-0.5">
                <span className="text-muted-foreground font-semibold">
                  Location
                </span>
                <p className="font-medium text-foreground">
                  {formatLocation(
                    { city: viewUser.city, district: viewUser.district, state: viewUser.state },
                    { fallback: "Not provided" }
                  )}
                </p>
              </div>
              <div className="sm:col-span-2 space-y-0.5">
                <span className="text-muted-foreground font-semibold">Bio</span>
                <p className="text-foreground">
                  {viewUser.bio || "No bio provided."}
                </p>
              </div>
              {viewUser.lastLoginAt && (
                <div className="space-y-0.5">
                  <span className="text-muted-foreground font-semibold">Last Login</span>
                  <p className="text-foreground font-mono text-[11px]">
                    {typeof (viewUser.lastLoginAt as any)?.toDate === "function"
                      ? (viewUser.lastLoginAt as any).toDate().toLocaleString()
                      : new Date(viewUser.lastLoginAt as any).toLocaleString()}
                  </p>
                </div>
              )}
              {viewUser.suspendedUntil && (
                <div className="space-y-0.5">
                  <span className="text-muted-foreground font-semibold">Suspended Until</span>
                  <p className="text-amber-600 dark:text-amber-400 font-semibold">
                    {new Date(viewUser.suspendedUntil as any).toLocaleString()}
                  </p>
                </div>
              )}
              {(viewUser.violatedPolicy || viewUser.moderationReason) && (
                <div className="sm:col-span-2 space-y-0.5">
                  <span className="text-muted-foreground font-semibold">Moderation Details</span>
                  <p className="text-foreground">
                    {viewUser.violatedPolicy ? `Policy: ${viewUser.violatedPolicy}` : ""}
                    {viewUser.violatedPolicy && viewUser.moderationReason ? " · " : ""}
                    {viewUser.moderationReason || ""}
                  </p>
                </div>
              )}
              {(viewUser.decisionId || viewUser.appealReference) && (
                <div className="sm:col-span-2 space-y-0.5">
                  <span className="text-muted-foreground font-semibold">Moderation Reference</span>
                  <p className="font-mono text-[11px] text-foreground select-all">
                    {viewUser.decisionId ? `Decision: ${viewUser.decisionId}` : ""}
                    {viewUser.decisionId && viewUser.appealReference ? " · " : ""}
                    {viewUser.appealReference ? `Appeal: ${viewUser.appealReference}` : ""}
                  </p>
                </div>
              )}
            </div>

            {modalLoading ? (
              <AdminLoadingBox label="Loading user activity records..." />
            ) : (
              <div className="space-y-4 text-xs">
                <div>
                  <h4 className="font-semibold text-muted-foreground mb-2 flex items-center gap-1.5">
                    <Folder className="w-4 h-4 text-primary" /> Submitted Groups (
                    {userGroups.length})
                  </h4>
                  {userGroups.length === 0 ? (
                    <p className="text-muted-foreground bg-muted/30 border border-border p-3 rounded-lg">
                      No groups submitted yet by this account.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-40 overflow-y-auto">
                      {userGroups.map((g) => (
                        <div
                          key={g.id}
                          className="p-2.5 bg-muted/30 border border-border rounded-lg flex items-center justify-between gap-2"
                        >
                          <span className="font-semibold text-foreground truncate">
                            {g.name}
                          </span>
                          <AdminBadge
                            variant={
                              g.status === "approved"
                                ? "success"
                                : g.status === "pending"
                                ? "warning"
                                : "danger"
                            }
                          >
                            {g.status}
                          </AdminBadge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 bg-muted/30 border border-border rounded-xl space-y-1">
                    <h4 className="font-semibold text-muted-foreground flex items-center gap-1.5">
                      <Heart className="w-4 h-4 text-destructive" /> Favorites
                    </h4>
                    <p className="font-bold text-base text-foreground">
                      {userFavs.length} Bookmarks
                    </p>
                  </div>

                  <div className="p-3 bg-muted/30 border border-border rounded-xl space-y-1">
                    <h4 className="font-semibold text-muted-foreground flex items-center gap-1.5">
                      <Bell className="w-4 h-4 text-primary" /> Notifications
                    </h4>
                    <p className="font-bold text-base text-foreground">
                      {userNotifs.length} Sent
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-4 border-t border-border flex-wrap gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <AdminActionButton
                  variant="primary"
                  size="sm"
                  icon={Edit3}
                  onClick={() => {
                    setEditUser(viewUser);
                    setViewUser(null);
                  }}
                >
                  Edit Profile
                </AdminActionButton>

                <AdminActionButton
                  variant="secondary"
                  size="sm"
                  icon={AtSign}
                  disabled={updating === viewUser.uid}
                  onClick={() => {
                    setReissueTargetUser(viewUser);
                    setReissueReasonInput("");
                    setReissueResult(null);
                  }}
                >
                  Reissue Username
                </AdminActionButton>

                {!isSelf(viewUser.uid) && (
                  <>
                    <AdminActionButton
                      variant="subtle"
                      size="sm"
                      icon={Unlock}
                      loading={updating === viewUser.uid}
                      onClick={() => handleUnlockThrottle(viewUser)}
                    >
                      Unlock Throttle
                    </AdminActionButton>

                    {viewUser.status === "suspended" ? (
                      <AdminActionButton
                        variant="success-ghost"
                        size="sm"
                        icon={UserCheck}
                        loading={updating === viewUser.uid}
                        onClick={() =>
                          handleSetUserStatus(viewUser.uid, "active")
                        }
                      >
                        Unsuspend
                      </AdminActionButton>
                    ) : (
                      <AdminActionButton
                        variant="warning-ghost"
                        size="sm"
                        icon={Ban}
                        disabled={updating === viewUser.uid}
                        onClick={() => {
                          setSuspendTargetUser(viewUser);
                          setSuspendReasonInput("");
                          setSuspendDuration("7d");
                          setSuspendCustomDate("");
                          setSuspendPolicy(MODERATION_POLICIES[0]);
                        }}
                      >
                        Suspend
                      </AdminActionButton>
                    )}

                    {viewUser.status === "banned" ? (
                      <AdminActionButton
                        variant="success-ghost"
                        size="sm"
                        icon={UserCheck}
                        loading={updating === viewUser.uid}
                        onClick={() =>
                          handleSetUserStatus(viewUser.uid, "active")
                        }
                      >
                        Unban
                      </AdminActionButton>
                    ) : (
                      <AdminActionButton
                        variant="danger-ghost"
                        size="sm"
                        icon={ShieldAlert}
                        disabled={updating === viewUser.uid}
                        onClick={() => {
                          setBanTargetUser(viewUser);
                          setBanReasonInput("");
                          setBanPolicy(MODERATION_POLICIES[0]);
                          setBanConfirmed(false);
                        }}
                      >
                        Ban
                      </AdminActionButton>
                    )}

                    <AdminActionButton
                      variant="danger-ghost"
                      size="sm"
                      icon={Trash2}
                      onClick={() => {
                        setDeleteTargetUser(viewUser);
                        setViewUser(null);
                      }}
                    >
                      Delete
                    </AdminActionButton>
                  </>
                )}
              </div>

              <AdminActionButton
                variant="secondary"
                size="sm"
                onClick={() => setViewUser(null)}
              >
                Close
              </AdminActionButton>
            </div>
          </div>
        )}
      </AdminModal>

      {/* Edit User Modal */}
      <AdminModal
        open={Boolean(editUser)}
        onClose={() => setEditUser(null)}
        title="Edit User Profile"
        icon={Edit3}
        maxWidthClass="max-w-lg"
      >
        {editUser &&
          (() => {
            const editDistricts = editUser.state
              ? getDistrictsForState(editUser.state, true)
              : [];
            const editCities = editUser.state
              ? getCitiesForDistrict(editUser.state, editUser.district, true)
              : [];
            return (
              <form onSubmit={handleSaveUserEdit} className="space-y-4">
                <AdminField label="Full Name">
                  <FullNameInput
                    tone="admin"
                    showSuccessCheck
                    value={editUser.displayName || ""}
                    onChange={(val) =>
                      setEditUser({ ...editUser, displayName: val })
                    }
                    required
                  />
                </AdminField>

                <AdminField
                  label="Email Address"
                  helper="Managed via Firebase Authentication."
                >
                  <input
                    type="email"
                    value={editUser.email || ""}
                    disabled
                    className={ADMIN_INPUT_CLASS}
                  />
                </AdminField>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <AdminField label="Mobile Phone Number">
                    <PhoneInput
                      tone="admin"
                      value={normalizeIndianPhoneOnRead(editUser.phone || "")}
                      onChange={(val) =>
                        setEditUser({ ...editUser, phone: val })
                      }
                      placeholder="Enter 10-digit mobile number"
                    />
                  </AdminField>

                  <AdminField label="Date of Birth">
                    <input
                      type="date"
                      value={editUser.dob || ""}
                      onChange={(e) =>
                        setEditUser({ ...editUser, dob: e.target.value })
                      }
                      className={ADMIN_INPUT_CLASS}
                    />
                  </AdminField>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <AdminField label="State">
                    <select
                      value={editUser.state || ""}
                      onChange={(e) =>
                        setEditUser({
                          ...editUser,
                          state: e.target.value,
                          district: "",
                          city: "",
                        })
                      }
                      className={ADMIN_SELECT_CLASS}
                    >
                      <option value="">Select State</option>
                      {states.map((s) => (
                        <option key={s.id} value={s.name}>
                          {isLocationOptionDisabled(s) ? `${s.name} (Disabled)` : s.name}
                        </option>
                      ))}
                      {editUser.state &&
                        !states.some((s) => s.name === editUser.state) && (
                          <option value={editUser.state}>
                            {editUser.state}
                          </option>
                        )}
                    </select>
                  </AdminField>

                  <AdminField label="District">
                    <select
                      value={editUser.district || ""}
                      disabled={!editUser.state}
                      onChange={(e) =>
                        setEditUser({
                          ...editUser,
                          district: e.target.value,
                          city: "",
                        })
                      }
                      className={ADMIN_SELECT_CLASS}
                    >
                      <option value="">
                        {editUser.state
                          ? "Select District"
                          : "Select State First"}
                      </option>
                      {editDistricts.map((d) => (
                        <option key={d.id} value={d.name}>
                          {isLocationOptionDisabled(d) ? `${d.name} (Disabled)` : d.name}
                        </option>
                      ))}
                      {editUser.district &&
                        !editDistricts.some(
                          (d) => d.name === editUser.district
                        ) && (
                          <option value={editUser.district}>
                            {editUser.district}
                          </option>
                        )}
                    </select>
                  </AdminField>
                </div>

                <AdminField label="City / Town">
                  {editCities.length > 0 ? (
                    <select
                      value={editUser.city || ""}
                      disabled={!editUser.state}
                      onChange={(e) =>
                        setEditUser({ ...editUser, city: e.target.value })
                      }
                      className={ADMIN_SELECT_CLASS}
                    >
                      <option value="">Select City</option>
                      {editCities.map((c) => (
                        <option key={c.id} value={c.name}>
                          {isLocationOptionDisabled(c) ? `${c.name} (Disabled)` : c.name}
                        </option>
                      ))}
                      {editUser.city &&
                        !editCities.some((c) => c.name === editUser.city) && (
                          <option value={editUser.city}>{editUser.city}</option>
                        )}
                    </select>
                  ) : (
                    <input
                      value={editUser.city || ""}
                      onChange={(e) =>
                        setEditUser({ ...editUser, city: e.target.value })
                      }
                      placeholder="City / Town"
                      className={ADMIN_INPUT_CLASS}
                    />
                  )}
                </AdminField>

                <AdminField label="Address">
                  <textarea
                    value={editUser.address || ""}
                    onChange={(e) =>
                      setEditUser({ ...editUser, address: e.target.value })
                    }
                    rows={2}
                    className={ADMIN_TEXTAREA_CLASS}
                    placeholder="Street address or locality..."
                  />
                </AdminField>

                <AdminField label="Bio / Notes">
                  <textarea
                    value={editUser.bio || ""}
                    onChange={(e) =>
                      setEditUser({ ...editUser, bio: e.target.value })
                    }
                    rows={2}
                    className={ADMIN_TEXTAREA_CLASS}
                    placeholder="Short user description or administrative notes..."
                  />
                </AdminField>

                <div className="flex justify-end gap-2 pt-3 border-t border-border">
                  <AdminActionButton
                    variant="secondary"
                    onClick={() => setEditUser(null)}
                  >
                    Cancel
                  </AdminActionButton>
                  <AdminActionButton
                    type="submit"
                    variant="primary"
                    loading={updating === editUser.uid}
                  >
                    Save Changes
                  </AdminActionButton>
                </div>
              </form>
            );
          })()}
      </AdminModal>

      {/* Delete Confirmation Modal */}
      <AdminModal
        open={Boolean(deleteTargetUser)}
        onClose={() => setDeleteTargetUser(null)}
        title="Permanently Delete Account"
        icon={Trash2}
        maxWidthClass="max-w-md"
      >
        {deleteTargetUser && (
          <div className="space-y-4">
            <div className="p-3 bg-muted/40 border border-border rounded-xl text-xs space-y-1.5">
              <p>
                <span className="font-semibold">User: </span>
                <span>{deleteTargetUser.displayName || "Unknown"}</span>
              </p>
              <p>
                <span className="font-semibold">Email: </span>
                <span>{deleteTargetUser.email || "None"}</span>
              </p>
              <p>
                <span className="font-semibold">UID: </span>
                <span className="font-mono">{deleteTargetUser.uid}</span>
              </p>
            </div>

            <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-amber-800 dark:text-amber-300 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <Info className="w-4 h-4 shrink-0" /> Data Purge Scope
              </div>
              <p>
                This will permanently delete the user's Firestore profile, saved
                bookmarks/favorites, notifications, and account deletion requests.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <AdminActionButton
                variant="secondary"
                onClick={() => setDeleteTargetUser(null)}
              >
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant="danger"
                icon={Trash2}
                loading={updating === deleteTargetUser.uid}
                onClick={executeDeleteUserPermanently}
              >
                Confirm Permanent Deletion
              </AdminActionButton>
            </div>
          </div>
        )}
      </AdminModal>

      {/* Reject Deletion Request Modal */}
      <AdminModal
        open={Boolean(rejectTargetRequest)}
        onClose={() => {
          setRejectTargetRequest(null);
          setRejectReasonInput("");
          setRejectNextStepsInput("");
        }}
        title="Reject Account Deletion Request"
        icon={AlertTriangle}
        maxWidthClass="max-w-md"
      >
        {rejectTargetRequest && (
          <div className="space-y-4">
            <div className="p-3 bg-muted/40 border border-border rounded-xl text-xs space-y-1.5">
              <p>
                <span className="font-semibold">User: </span>
                <span>{rejectTargetRequest.displayName || "Unknown"}</span>
              </p>
              <p>
                <span className="font-semibold">Email: </span>
                <span>{rejectTargetRequest.email}</span>
              </p>
              <p>
                <span className="font-semibold">User Reason: </span>
                <span>"{rejectTargetRequest.reason || "None provided"}"</span>
              </p>
            </div>

            <AdminField
              label={`Rejection Reason / Notes (min ${MODERATION_REASON_MIN_LENGTH} chars)`}
              helper={`${rejectReasonInput.trim().length}/${MODERATION_REASON_MIN_LENGTH} minimum characters`}
            >
              <textarea
                value={rejectReasonInput}
                onChange={(e) => setRejectReasonInput(e.target.value)}
                rows={3}
                placeholder="E.g., User has active pending group submissions; identity could not be verified."
                className={ADMIN_TEXTAREA_CLASS}
              />
            </AdminField>

            <AdminField
              label="Next Steps (Optional)"
              helper={`${rejectNextStepsInput.length}/500 characters — shown to the user and included in the rejection email.`}
            >
              <textarea
                value={rejectNextStepsInput}
                onChange={(e) => setRejectNextStepsInput(e.target.value.slice(0, 500))}
                maxLength={500}
                rows={2}
                placeholder="Optional guidance on what the user should complete before re-submitting..."
                className={ADMIN_TEXTAREA_CLASS}
              />
            </AdminField>

            <div className="flex justify-end gap-2 pt-2">
              <AdminActionButton
                variant="secondary"
                onClick={() => {
                  setRejectTargetRequest(null);
                  setRejectReasonInput("");
                  setRejectNextStepsInput("");
                }}
              >
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant="primary"
                loading={updating === rejectTargetRequest.id}
                disabled={rejectReasonInput.trim().length < MODERATION_REASON_MIN_LENGTH}
                onClick={executeRejectDeletion}
              >
                Confirm Rejection
              </AdminActionButton>
            </div>
          </div>
        )}
      </AdminModal>

      {/* Suspend Confirmation Modal */}
      <AdminModal
        open={Boolean(suspendTargetUser)}
        onClose={() => {
          setSuspendTargetUser(null);
          setSuspendReasonInput("");
          setSuspendPolicy(MODERATION_POLICIES[0]);
        }}
        title="Suspend User Account"
        icon={Ban}
        maxWidthClass="max-w-md"
      >
        {suspendTargetUser && (
          <div className="space-y-4">
            <div className="p-3 bg-muted/40 border border-border rounded-xl text-xs space-y-1.5">
              <p>
                <span className="font-semibold">User: </span>
                <span>{suspendTargetUser.displayName || "Unknown"}</span>
                {suspendTargetUser.username ? (
                  <span className="ml-1.5 font-mono text-primary">@{suspendTargetUser.username}</span>
                ) : null}
              </p>
              <p>
                <span className="font-semibold">Email: </span>
                <span>{suspendTargetUser.email || "None"}</span>
              </p>
              <p>
                <span className="font-semibold">UID: </span>
                <span className="font-mono">{suspendTargetUser.uid}</span>
              </p>
            </div>

            <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-amber-800 dark:text-amber-300 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <Info className="w-4 h-4 shrink-0" /> Suspension Scope &amp;
                Firebase Admin SDK Action
              </div>
              <p>
                The user account will be suspended in Firestore, disabled in
                Firebase Authentication, and notified with the reason below.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <AdminField label="Suspension Duration">
                <select
                  value={suspendDuration}
                  onChange={(e) => setSuspendDuration(e.target.value as SuspensionPreset)}
                  className={ADMIN_SELECT_CLASS}
                >
                  {SUSPENSION_DURATION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                  <option value="indefinite">Indefinite (Manual Unsuspend)</option>
                  <option value="custom">Custom End Date &amp; Time</option>
                </select>
              </AdminField>

              <AdminField label="Violated Policy">
                <select
                  value={suspendPolicy}
                  onChange={(e) => setSuspendPolicy(e.target.value as ModerationPolicy)}
                  className={ADMIN_SELECT_CLASS}
                >
                  {MODERATION_POLICIES.map((pol) => (
                    <option key={pol} value={pol}>
                      {pol}
                    </option>
                  ))}
                </select>
              </AdminField>
            </div>

            {suspendDuration === "custom" && (
              <AdminField label="Custom Suspension End Time">
                <input
                  type="datetime-local"
                  value={suspendCustomDate}
                  onChange={(e) => setSuspendCustomDate(e.target.value)}
                  className={ADMIN_INPUT_CLASS}
                />
              </AdminField>
            )}

            <AdminField
              label={`Moderation Reason (Required, min ${MODERATION_REASON_MIN_LENGTH} chars)`}
              helper={`${suspendReasonInput.trim().length}/${MODERATION_REASON_MIN_LENGTH} minimum characters`}
            >
              <div className="flex flex-wrap gap-1.5 mb-2">
                {MODERATION_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setSuspendReasonInput(preset)}
                    className="px-2 py-1 text-[11px] rounded-md border border-border bg-muted/60 hover:bg-muted text-foreground transition cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <textarea
                value={suspendReasonInput}
                onChange={(e) => setSuspendReasonInput(e.target.value)}
                rows={3}
                placeholder="Explain clearly why this user account is being suspended..."
                className={ADMIN_TEXTAREA_CLASS}
              />
            </AdminField>

            <div className="flex justify-end gap-2 pt-2">
              <AdminActionButton
                variant="secondary"
                onClick={() => {
                  setSuspendTargetUser(null);
                  setSuspendReasonInput("");
                  setSuspendPolicy(MODERATION_POLICIES[0]);
                }}
              >
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant="warning-ghost"
                icon={Ban}
                loading={updating === suspendTargetUser.uid}
                disabled={suspendReasonInput.trim().length < MODERATION_REASON_MIN_LENGTH}
                onClick={() =>
                  handleSetUserStatus(
                    suspendTargetUser.uid,
                    "suspended",
                    suspendReasonInput.trim(),
                    computeSuspendedUntil(),
                    suspendPolicy,
                    suspendDuration === "custom"
                      ? "Custom"
                      : parseSuspensionDurationLabel(suspendDuration)
                  )
                }
              >
                Confirm Suspension
              </AdminActionButton>
            </div>
          </div>
        )}
      </AdminModal>

      {/* Ban Confirmation Modal */}
      <AdminModal
        open={Boolean(banTargetUser)}
        onClose={() => {
          setBanTargetUser(null);
          setBanReasonInput("");
          setBanPolicy(MODERATION_POLICIES[0]);
          setBanConfirmed(false);
        }}
        title="Ban User Account"
        icon={ShieldAlert}
        maxWidthClass="max-w-md"
      >
        {banTargetUser && (
          <div className="space-y-4">
            <div className="p-3 bg-muted/40 border border-border rounded-xl text-xs space-y-1.5">
              <p>
                <span className="font-semibold">User: </span>
                <span>{banTargetUser.displayName || "Unknown"}</span>
                {banTargetUser.username ? (
                  <span className="ml-1.5 font-mono text-primary">@{banTargetUser.username}</span>
                ) : null}
              </p>
              <p>
                <span className="font-semibold">Email: </span>
                <span>{banTargetUser.email || "None"}</span>
              </p>
              <p>
                <span className="font-semibold">UID: </span>
                <span className="font-mono">{banTargetUser.uid}</span>
              </p>
            </div>

            <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-xl text-xs text-destructive space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" /> Banning Scope
                &amp; Firebase Admin SDK Action
              </div>
              <p>
                The account status will be permanently set to banned in
                Firestore and disabled via Firebase Authentication with all
                session tokens revoked.
              </p>
            </div>

            <AdminField label="Violated Policy">
              <select
                value={banPolicy}
                onChange={(e) => setBanPolicy(e.target.value as ModerationPolicy)}
                className={ADMIN_SELECT_CLASS}
              >
                {MODERATION_POLICIES.map((pol) => (
                  <option key={pol} value={pol}>
                    {pol}
                  </option>
                ))}
              </select>
            </AdminField>

            <AdminField
              label={`Permanent Ban Reason (Required, min ${MODERATION_REASON_MIN_LENGTH} chars)`}
              helper={`${banReasonInput.trim().length}/${MODERATION_REASON_MIN_LENGTH} minimum characters`}
            >
              <div className="flex flex-wrap gap-1.5 mb-2">
                {MODERATION_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setBanReasonInput(preset)}
                    className="px-2 py-1 text-[11px] rounded-md border border-border bg-muted/60 hover:bg-muted text-foreground transition cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <textarea
                value={banReasonInput}
                onChange={(e) => setBanReasonInput(e.target.value)}
                rows={3}
                placeholder="Document the severe violation leading to this permanent ban..."
                className={ADMIN_TEXTAREA_CLASS}
              />
            </AdminField>

            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-destructive/30 bg-destructive/5 text-xs text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={banConfirmed}
                onChange={(e) => setBanConfirmed(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-border accent-destructive cursor-pointer"
              />
              <span>
                I confirm this permanent ban and understand that all active sessions will be revoked and the account email/mobile will be blocked from re-registration.
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <AdminActionButton
                variant="secondary"
                onClick={() => {
                  setBanTargetUser(null);
                  setBanReasonInput("");
                  setBanPolicy(MODERATION_POLICIES[0]);
                  setBanConfirmed(false);
                }}
              >
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant="danger"
                icon={ShieldAlert}
                loading={updating === banTargetUser.uid}
                disabled={
                  banReasonInput.trim().length < MODERATION_REASON_MIN_LENGTH ||
                  !banConfirmed
                }
                onClick={() =>
                  handleSetUserStatus(
                    banTargetUser.uid,
                    "banned",
                    banReasonInput.trim(),
                    null,
                    banPolicy,
                    null
                  )
                }
              >
                Confirm Ban
              </AdminActionButton>
            </div>
          </div>
        )}
      </AdminModal>

      {/* Role Promotion / Demotion Confirmation Modal */}
      <AdminModal
        open={Boolean(roleTarget)}
        onClose={() => setRoleTarget(null)}
        title={
          roleTarget?.nextRole === "webmaster"
            ? "Promote User to Webmaster"
            : "Demote Webmaster to User"
        }
        icon={Shield}
        maxWidthClass="max-w-md"
      >
        {roleTarget && (
          <div className="space-y-4">
            <div className="p-3 bg-muted/40 border border-border rounded-xl text-xs space-y-1.5">
              <p>
                <span className="font-semibold">Account: </span>
                <span>{roleTarget.user.displayName || roleTarget.user.email || roleTarget.user.uid}</span>
              </p>
              <p>
                <span className="font-semibold">UID: </span>
                <span className="font-mono">{roleTarget.user.uid}</span>
              </p>
              <p>
                <span className="font-semibold">Role Change: </span>
                <span className="capitalize">
                  {roleTarget.user.role || "user"} → {roleTarget.nextRole}
                </span>
              </p>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {roleTarget.nextRole === "webmaster"
                ? "Granting Webmaster access enables full administrative control over settings, users, groups, and security rules."
                : "Removing Webmaster access revokes portal administration privileges while keeping the user account active."}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <AdminActionButton variant="secondary" onClick={() => setRoleTarget(null)}>
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant={roleTarget.nextRole === "webmaster" ? "primary" : "danger"}
                loading={updating === roleTarget.user.uid}
                onClick={executeRoleChange}
              >
                Confirm Role Change
              </AdminActionButton>
            </div>
          </div>
        )}
      </AdminModal>

      {/* Approve Deletion Request Modal */}
      <AdminModal
        open={Boolean(approveTargetRequest)}
        onClose={() => setApproveTargetRequest(null)}
        title="Approve Permanent Account Deletion"
        icon={Trash2}
        maxWidthClass="max-w-md"
      >
        {approveTargetRequest && (
          <div className="space-y-4">
            <div className="p-3 bg-muted/40 border border-border rounded-xl text-xs space-y-1.5">
              <p>
                <span className="font-semibold">User: </span>
                <span>{approveTargetRequest.displayName || "Unknown"}</span>
              </p>
              <p>
                <span className="font-semibold">Email: </span>
                <span>{approveTargetRequest.email}</span>
              </p>
              <p>
                <span className="font-semibold">UID: </span>
                <span className="font-mono">{approveTargetRequest.uid}</span>
              </p>
              <p>
                <span className="font-semibold">User Reason: </span>
                <span>"{approveTargetRequest.reason || "None"}"</span>
              </p>
            </div>

            <div className="p-3 bg-destructive/10 border border-destructive/20 rounded-xl text-xs text-destructive space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0" /> Permanent Purge
                Action
              </div>
              <p>
                Approving this request will permanently remove the user's
                Firestore profile, bookmarks, notifications, and mark this
                deletion request as approved.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <AdminActionButton
                variant="secondary"
                onClick={() => setApproveTargetRequest(null)}
              >
                Cancel
              </AdminActionButton>
              <AdminActionButton
                variant="danger"
                icon={Trash2}
                loading={updating === approveTargetRequest.id}
                onClick={executeApproveDeletion}
              >
                Approve &amp; Permanently Delete
              </AdminActionButton>
            </div>
          </div>
        )}
      </AdminModal>
      {/* Reissue Username Modal */}
      <AdminModal
        open={Boolean(reissueTargetUser)}
        onClose={() => {
          setReissueTargetUser(null);
          setReissueReasonInput("");
          setReissueResult(null);
        }}
        title="Reissue Immutable Username"
        icon={AtSign}
        maxWidthClass="max-w-md"
      >
        {reissueTargetUser && (
          <div className="space-y-4">
            <div className="p-3 bg-muted/40 border border-border rounded-xl text-xs space-y-1.5">
              <p>
                <span className="font-semibold">User: </span>
                <span>{reissueTargetUser.displayName || "Unknown"}</span>
              </p>
              <p>
                <span className="font-semibold">Current Username: </span>
                <span className="font-mono text-primary">
                  {reissueTargetUser.username ? `@${reissueTargetUser.username}` : "Not assigned"}
                </span>
              </p>
              <p>
                <span className="font-semibold">Account UID: </span>
                <span className="font-mono">{reissueTargetUser.accountUid || reissueTargetUser.uid}</span>
              </p>
            </div>

            {reissueResult ? (
              <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                <p className="font-semibold">Username updated and logged</p>
                <p className="font-mono">
                  {reissueResult.oldUsername ? `@${reissueResult.oldUsername}` : "(none)"} →{" "}
                  <strong>@{reissueResult.username}</strong>
                </p>
              </div>
            ) : (
              <>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Generating a new username atomically reserves a unique handle in{" "}
                  <code>usernameRegistry</code>, releases the previous handle, and writes an audit log entry.
                </p>
                <AdminField label="Reason (Optional)" helper={`${reissueReasonInput.length}/200 characters`}>
                  <input
                    value={reissueReasonInput}
                    maxLength={200}
                    onChange={(e) => setReissueReasonInput(e.target.value.slice(0, 200))}
                    placeholder="Optional audit note (e.g. policy compliance or recovery)"
                    className={ADMIN_INPUT_CLASS}
                  />
                </AdminField>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <AdminActionButton
                variant="secondary"
                onClick={() => {
                  setReissueTargetUser(null);
                  setReissueReasonInput("");
                  setReissueResult(null);
                }}
              >
                {reissueResult ? "Close" : "Cancel"}
              </AdminActionButton>
              {!reissueResult && (
                <AdminActionButton
                  variant="primary"
                  icon={AtSign}
                  loading={updating === reissueTargetUser.uid}
                  onClick={executeReissueUsername}
                >
                  Confirm Reissue
                </AdminActionButton>
              )}
            </div>
          </div>
        )}
      </AdminModal>

      {/* Username Backfill Modal */}
      <AdminModal
        open={backfillModalOpen}
        onClose={() => !backfillLoading && setBackfillModalOpen(false)}
        title="Username Backfill (Legacy Accounts)"
        icon={Wrench}
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground leading-relaxed">
            Run a dry-run first to inspect how many existing non-deleted accounts are missing an immutable{" "}
            <code>@username</code>. Existing <code>accountUid</code> values remain untouched.
          </p>

          {backfillSummary && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  {backfillSummary.dryRun ? "Dry-Run Preview Results" : "Backfill Apply Results"}
                </span>
                <AdminBadge variant={backfillSummary.dryRun ? "warning" : "success"}>
                  {backfillSummary.dryRun ? "Dry-Run" : "Applied"}
                </AdminBadge>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                {[
                  { label: "Scanned", value: backfillSummary.scanned },
                  { label: "Already Assigned", value: backfillSummary.alreadyAssigned },
                  { label: "Missing", value: backfillSummary.missing },
                  { label: "Updated", value: backfillSummary.updated },
                  { label: "Skipped Deleted", value: backfillSummary.skippedDeleted },
                  { label: "Failed", value: backfillSummary.failed },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="p-2.5 rounded-lg border border-border bg-muted/30"
                  >
                    <p className="text-[11px] text-muted-foreground">{stat.label}</p>
                    <p className="text-base font-bold text-foreground font-mono">{stat.value}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-border">
            <AdminActionButton
              variant="secondary"
              disabled={backfillLoading}
              onClick={() => setBackfillModalOpen(false)}
            >
              Close
            </AdminActionButton>
            <AdminActionButton
              variant="secondary"
              icon={RefreshCw}
              loading={backfillLoading}
              onClick={() => handleRunBackfill(true)}
            >
              Run Dry-Run
            </AdminActionButton>
            <AdminActionButton
              variant="primary"
              icon={Check}
              loading={backfillLoading}
              disabled={
                backfillLoading ||
                !backfillSummary ||
                !backfillSummary.dryRun ||
                backfillSummary.missing <= 0
              }
              onClick={() => handleRunBackfill(false)}
            >
              {`Apply Backfill${
                backfillSummary?.dryRun ? ` (${backfillSummary.missing})` : ""
              }`}
            </AdminActionButton>
          </div>
        </div>
      </AdminModal>
    </AdminShell>
  );
}
