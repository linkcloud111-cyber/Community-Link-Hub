import {
  collection,
  doc,
  getDoc,
  getDocs,
  getCountFromServer,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  increment,
  writeBatch,
  onSnapshot,
  DocumentSnapshot,
  QueryDocumentSnapshot,
  type DocumentReference,
  type DocumentData,
} from "firebase/firestore";
import { db, auth } from "./firebase";
import { deleteMediaFromCloudinary } from "./cloudinary";
import type {
  Group,
  UserProfile,
  Category,
  PlatformItem,
  ContentTypeItem,
  LanguageItem,
  LocationState,
  LocationDistrict,
  LocationCity,
  CityRequest,
  Report,
  ContactMessage,
  Complaint,
  Notification,
  Favorite,
  SiteSettings,
  Announcement,
  GroupFilters,
  DeletionRequest,
  AccountStatus,
  Platform,
  UserRole,
  MailLog,
  MailWebhookProvider,
  ProviderWebhookStatus,
  MailWebhookEventRecord,
  MailSuppressionRecord,
} from "./types";
import type { TransactionalEmailEvent } from "./email-templates";
import { INDIA_STATES } from "./india-data";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_PLATFORMS,
  DEFAULT_CONTENT_TYPES,
  DEFAULT_LANGUAGES,
  DEFAULT_LOCATION_STATES,
  DEFAULT_LOCATION_DISTRICTS,
} from "./default-taxonomies";
import {
  parseAndValidateTags,
  validateReportPayload,
  getGroupLimits,
  validateFullName,
  validateVisitorEmail,
  normalizeLegacyTagsArray,
  toPublicGroupDto,
  MIN_GROUP_DESCRIPTION_LENGTH,
  ALL_VALID_COMPLAINT_STATUSES,
  MAX_COMPLAINT_NOTES_LENGTH,
  isComplaintTerminalStatus,
} from "./group-validation";
import { emitAdminStatsInvalidated } from "./counting";
import {
  DEFAULT_SITE_SETTINGS,
  normalizeBlockedSubmissionEmails,
  normalizeSiteSettings,
  resolveSubmissionMode,
} from "./default-site-settings";
import { SYSTEM_WEBMASTER_ACTOR } from "./webmaster-config";
import { invalidateLocationSessionCache } from "../contexts/LocationContext";
import { formatIndianMobileE164 } from "./utils";
import {
  DELETION_REJECT_COOLDOWN_DAYS,
  DELETION_REJECT_COOLDOWN_MS,
  MS_PER_DAY,
  MS_PER_HOUR,
} from "./auth-policy";
import { slugify } from "./slugify";

export {
  DEFAULT_CATEGORIES,
  DEFAULT_PLATFORMS,
  DEFAULT_CONTENT_TYPES,
  DEFAULT_LANGUAGES,
  DEFAULT_LOCATION_STATES,
  DEFAULT_LOCATION_DISTRICTS,
};

async function isCurrentUserWebmaster(): Promise<boolean> {
  try {
    if (!auth?.currentUser || !db || typeof db !== "object" || !("app" in db)) {
      return false;
    }
    const uid = auth.currentUser.uid;
    const wmSnap = await getDoc(doc(db, "webmaster", uid));
    if (wmSnap.exists()) {
      const data = wmSnap.data();
      if (data?.active === true || data?.role === "webmaster" || data?.status === "active") {
        return true;
      }
    }
    const userSnap = await getDoc(doc(db, "users", uid));
    if (userSnap.exists()) {
      const data = userSnap.data();
      if (data?.role === "webmaster" && data?.status === "active") {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function groupFromDoc(snap: DocumentSnapshot | QueryDocumentSnapshot): Group {
  const data = snap.data() || {};
  const rawLinkStatus = typeof data.linkStatus === "string" ? data.linkStatus.trim().toLowerCase() : "";
  const normalizedLinkStatus: "active" | "inactive" =
    rawLinkStatus === "inactive" ? "inactive" : "active";
  return {
    id: snap.id,
    ...data,
    tags: normalizeLegacyTagsArray(data.tags),
    linkStatus: normalizedLinkStatus,
  } as Group;
}

/**
 * Strict allowlist projection for public group records.
 * Strips all ownership/PII fields (including submittedBy, submitterUid, ownerId,
 * ownerUid, userId, submittedByName, submittedByEmail, submittedByPhone, author*)
 * for ALL callers, including the group owner.
 */
export function sanitizePublicGroup(group: Group): Group {
  if (!group) return group;
  return toPublicGroupDto(group as Record<string, any>, { includeOwnerStatus: true }) as Group;
}

// ─── Groups ───────────────────────────────────────────────────────────────────

const APPROVED_GROUPS_CACHE_TTL_MS = 30_000;
let approvedGroupsEpoch = 0;
let cachedApprovedGroups: { data: Group[]; raw: Group[]; expiresAt: number; epoch: number } | null = null;
let inFlightApprovedGroups: { promise: Promise<{ data: Group[]; raw: Group[] }>; epoch: number } | null = null;
let lastApprovedGroupsError: unknown = null;

export function invalidateApprovedGroupsCache(): void {
  approvedGroupsEpoch += 1;
  cachedApprovedGroups = null;
  inFlightApprovedGroups = null;
  lastApprovedGroupsError = null;
}

async function fetchApprovedGroupsBundle(forceRefresh = false): Promise<{ data: Group[]; raw: Group[] }> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedApprovedGroups &&
    cachedApprovedGroups.epoch === approvedGroupsEpoch &&
    cachedApprovedGroups.expiresAt > now
  ) {
    lastApprovedGroupsError = null;
    return { data: cachedApprovedGroups.data, raw: cachedApprovedGroups.raw };
  }
  if (!forceRefresh && inFlightApprovedGroups && inFlightApprovedGroups.epoch === approvedGroupsEpoch) {
    return inFlightApprovedGroups.promise;
  }

  const requestEpoch = approvedGroupsEpoch;
  lastApprovedGroupsError = null;
  const run = (async (): Promise<{ data: Group[]; raw: Group[] }> => {
    try {
      if (!db || typeof db !== "object" || !("app" in db)) return { data: [], raw: [] };
      const q = query(collection(db, "groups"), where("status", "==", "approved"), limit(500));
      const snap = await getDocs(q);
      const rawDocs = snap.docs.map(groupFromDoc);
      const docs = rawDocs.map(sanitizePublicGroup);

      // Keep all approved, non-hidden groups visible in public feeds (C-03).
      // Disabled states/districts/cities are masked on public display via LocationContext + location-utils.
      const publicApproved = docs.filter((g) => g.hidden !== true);

      const sortedPublic = publicApproved.sort((a, b) => {
        const aTime = a.createdAt?.toMillis?.() ?? 0;
        const bTime = b.createdAt?.toMillis?.() ?? 0;
        return bTime - aTime;
      });

      const result = { data: sortedPublic, raw: docs };
      if (approvedGroupsEpoch === requestEpoch) {
        lastApprovedGroupsError = null;
        cachedApprovedGroups = {
          ...result,
          epoch: requestEpoch,
          expiresAt: Date.now() + APPROVED_GROUPS_CACHE_TTL_MS,
        };
      }
      return result;
    } catch (err) {
      console.warn("Error getting approved groups:", err);
      lastApprovedGroupsError = err;
      return { data: [], raw: [] };
    } finally {
      if (inFlightApprovedGroups?.epoch === requestEpoch) {
        inFlightApprovedGroups = null;
      }
    }
  })();

  inFlightApprovedGroups = { promise: run, epoch: requestEpoch };
  return run;
}

// Fetch all approved groups (ignoring hidden groups for public directory)
async function getAllApproved(): Promise<Group[]> {
  const bundle = await fetchApprovedGroupsBundle();
  return bundle.data;
}

export async function getApprovedGroupsForStats(forceRefresh = false): Promise<Group[]> {
  const bundle = await fetchApprovedGroupsBundle(forceRefresh);
  if (lastApprovedGroupsError) {
    throw lastApprovedGroupsError;
  }
  return bundle.data;
}

export async function getApprovedGroups(filters?: GroupFilters): Promise<Group[]> {
  const all = await getAllApproved();
  if (!filters) return all;

  let filtered = all.filter((g) => {
    if (filters.platform && g.platform !== filters.platform) return false;
    if (filters.categoryId) {
      const catTarget = filters.categoryId.toLowerCase().trim();
      const gCatId = (g.categoryId || "").toLowerCase().trim();
      const gCatName = (g.categoryName || "").toLowerCase().trim();
      const gCatSlug = slugify(gCatName);
      if (gCatId !== catTarget && gCatName !== catTarget && gCatSlug !== catTarget) return false;
    }
    if (filters.contentType && g.contentType && g.contentType !== filters.contentType) return false;
    if (filters.language && g.language && g.language.toLowerCase() !== filters.language.toLowerCase()) return false;
    if (filters.state && g.state !== filters.state) return false;
    if (filters.district && g.district !== filters.district) return false;
    if (filters.city) {
      const c = filters.city.toLowerCase();
      if (!g.city?.toLowerCase().includes(c)) return false;
    }
    if (filters.linkStatus && filters.linkStatus !== "all") {
      const gStatus = g.linkStatus ? g.linkStatus.toLowerCase() : "active";
      if (gStatus !== filters.linkStatus.toLowerCase()) return false;
    }
    if (filters.featured !== undefined && g.featured !== filters.featured) return false;

    if (filters.search) {
      const queryRaw = filters.search.toLowerCase().trim();
      if (queryRaw) {
        const tokens = queryRaw.split(/\s+/).filter(Boolean);

        const nameText = (g.name || "").toLowerCase();
        const descText = (g.description || "").toLowerCase();
        const catText = (g.categoryName || "").toLowerCase();
        const platText = (g.platform || "").toLowerCase();
        const contentText = (g.contentType || "").toLowerCase();
        const langText = (g.language || "").toLowerCase();
        const stateText = (g.state || "").toLowerCase();
        const distText = (g.district || "").toLowerCase();
        const cityText = (g.city || "").toLowerCase();
        const minAgeStr = g.minimumAge !== undefined && g.minimumAge !== null ? String(g.minimumAge).toLowerCase() : "";
        const minAgePlus = minAgeStr ? `${minAgeStr}+` : "";
        const tagsArr = Array.isArray(g.tags) ? g.tags.map((t) => (t || "").toLowerCase()) : [];
        const tagsCombined = tagsArr.join(" ");

        const allSearchableFields = [
          nameText,
          descText,
          catText,
          platText,
          contentText,
          langText,
          stateText,
          distText,
          cityText,
          minAgeStr,
          minAgePlus,
          tagsCombined,
          ...tagsArr,
        ];

        // Direct match of full query in any field
        const directMatch = allSearchableFields.some((field) => field.includes(queryRaw));

        // Token match: every token in search query appears in at least one field
        const allTokensMatch = tokens.every((token) =>
          allSearchableFields.some((field) => field.includes(token))
        );

        // Any token match for loose matching
        const anyTokenMatches = tokens.some((token) =>
          allSearchableFields.some((field) => field.includes(token))
        );

        if (!directMatch && !allTokensMatch && !anyTokenMatches) {
          return false;
        }
      }
    }
    return true;
  });

  if (filters.sortBy) {
    if (filters.sortBy === "popular" || filters.sortBy === "most_joined") {
      filtered.sort((a, b) => (b.joinCount ?? 0) - (a.joinCount ?? 0));
    } else if (filters.sortBy === "most_viewed") {
      filtered.sort((a, b) => (b.viewsCount ?? 0) - (a.viewsCount ?? 0));
    } else if (filters.sortBy === "featured") {
      filtered.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        return (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0);
      });
    } else if (filters.sortBy === "a-z") {
      filtered.sort((a, b) => a.name.localeCompare(b.name));
    } else if (filters.sortBy === "z-a") {
      filtered.sort((a, b) => b.name.localeCompare(a.name));
    } else if (filters.sortBy === "oldest") {
      filtered.sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
    } else if (filters.sortBy === "latest" || filters.sortBy === "newest") {
      filtered.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
    }
  }

  return filtered;
}

export async function getRelatedGroups(group: Group, limitCount = 4): Promise<Group[]> {
  const all = await getAllApproved();
  const candidates = all.filter((g) => g.id !== group.id);

  // Score each candidate by similarity
  const scored = candidates.map((g) => {
    let score = 0;
    if (g.platform === group.platform) score += 4;
    if (g.categoryId === group.categoryId) score += 3;
    if (g.contentType && g.contentType === group.contentType) score += 2;
    if (g.language && group.language && g.language.toLowerCase() === group.language.toLowerCase()) score += 1;
    if (g.state && group.state && g.state === group.state) score += 1;
    return { group: g, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limitCount).map((s) => s.group);
}

export async function getFeaturedGroups(): Promise<Group[]> {
  const all = await getAllApproved();
  return all.filter((g) => g.featured).slice(0, 8);
}

export async function getTrendingGroups(): Promise<Group[]> {
  const all = await getAllApproved();
  return all
    .filter((g) => g.trending)
    .sort((a, b) => (b.joinCount ?? 0) - (a.joinCount ?? 0))
    .slice(0, 8);
}

export async function getLatestGroups(): Promise<Group[]> {
  const all = await getAllApproved();
  return all.slice(0, 12);
}

export async function getGroupById(id: string): Promise<Group | null> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return null;
    const snap = await getDoc(doc(db, "groups", id));
    if (!snap.exists()) return null;
    return sanitizePublicGroup(groupFromDoc(snap));
  } catch (err) {
    console.warn("Error fetching group by ID:", err);
    return null;
  }
}

export async function getPendingGroups(): Promise<Group[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return [];
    const q = query(collection(db, "groups"), where("status", "==", "pending"), limit(500));
    const snap = await getDocs(q);
    const docs = snap.docs.map(groupFromDoc);
    return docs.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (err) {
    console.warn("Error fetching pending groups:", err);
    return [];
  }
}

export async function getAllGroupsAdmin(): Promise<Group[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return [];
    const [snap, ownSnap] = await Promise.all([
      getDocs(query(collection(db, "groups"), limit(500))),
      getDocs(query(collection(db, "groupOwnership"), limit(500))).catch(() => null),
    ]);

    const ownershipMap = new Map<
      string,
      {
        submittedBy?: string;
        submittedByName?: string;
        submittedByEmail?: string;
        submitterType?: "visitor" | "user";
      }
    >();

    if (ownSnap) {
      for (const ownDoc of ownSnap.docs) {
        const d = ownDoc.data() || {};
        ownershipMap.set(ownDoc.id, {
          submittedBy: typeof d.submittedBy === "string" ? d.submittedBy.trim() : "",
          submittedByName: typeof d.submittedByName === "string" ? d.submittedByName.trim() : "",
          submittedByEmail: typeof d.submittedByEmail === "string" ? d.submittedByEmail.trim() : "",
          submitterType: d.submitterType === "visitor" ? "visitor" : d.submitterType === "user" ? "user" : undefined,
        });
      }
    }

    const docs = snap.docs.map((docSnap) => {
      const group = groupFromDoc(docSnap);
      const own = ownershipMap.get(group.id);
      const submittedBy = (group.submittedBy || own?.submittedBy || "").trim();
      const submittedByName = (group.submittedByName || own?.submittedByName || "").trim();
      const submittedByEmail = (group.submittedByEmail || own?.submittedByEmail || "").trim();
      const submitterType: "visitor" | "user" =
        group.submitterType === "visitor" || own?.submitterType === "visitor" || !submittedBy
          ? "visitor"
          : "user";

      return {
        ...group,
        submittedBy,
        submittedByName,
        submittedByEmail,
        submitterType,
      };
    });

    return docs.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (err) {
    console.warn("Error fetching admin groups:", err);
    return [];
  }
}

/**
 * SEC-05 / SEC-01 transition flag: keep true while pre-P2 group documents still
 * carry legacy `submittedBy` on public `groups/{id}`. Set to false once the
 * Webmaster Ownership Migration reports 0 remaining legacy documents.
 */
export const LEGACY_SUBMITTED_BY_FALLBACK_ENABLED = true;

export async function getUserGroups(uid: string): Promise<Group[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db) || !uid) return [];
    const map = new Map<string, Group>();
    
    // 1. Legacy fallback query by submittedBy (gated until ownership migration completes)
    if (LEGACY_SUBMITTED_BY_FALLBACK_ENABLED) {
      const q1 = query(collection(db, "groups"), where("submittedBy", "==", uid), limit(200));
      const snap1 = await getDocs(q1);
      snap1.docs.forEach((d) => {
        map.set(d.id, groupFromDoc(d));
      });
    }

    // 2. Query protected groupOwnership by submittedBy
    try {
      const qOwn = query(collection(db, "groupOwnership"), where("submittedBy", "==", uid), limit(200));
      const snapOwn = await getDocs(qOwn);
      for (const ownDoc of snapOwn.docs) {
        const gId = ownDoc.id;
        if (!map.has(gId)) {
          const gDoc = await getDoc(doc(db, "groups", gId));
          if (gDoc.exists()) {
            map.set(gDoc.id, groupFromDoc(gDoc));
          }
        }
      }
    } catch {}

    try {
      const q2 = query(collection(db, "groups"), where("userId", "==", uid), limit(200));
      const snap2 = await getDocs(q2);
      snap2.docs.forEach((d) => {
        map.set(d.id, groupFromDoc(d));
      });
    } catch {}

    const docs = Array.from(map.values());
    return docs.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (err) {
    console.warn("Error fetching user groups:", err);
    return [];
  }
}

export async function checkDuplicateGroup(
  name: string,
  joinUrl: string,
  excludeGroupId?: string
): Promise<{ duplicateName: boolean; duplicateUrl: boolean }> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return { duplicateName: false, duplicateUrl: false };

    const urlClean = joinUrl.trim().toLowerCase();
    const nameClean = name.trim().toLowerCase();

    if (!urlClean && !nameClean) return { duplicateName: false, duplicateUrl: false };

    const [{ raw: approvedGroups }, userGroups] = await Promise.all([
      fetchApprovedGroupsBundle(),
      auth?.currentUser?.uid
        ? getUserGroups(auth.currentUser.uid).catch(() => [])
        : Promise.resolve([]),
    ]);

    const seenIds = new Set<string>();
    let duplicateName = false;
    let duplicateUrl = false;

    const inspectRecord = (id: string, data: { name?: string; joinUrl?: string }) => {
      if (seenIds.has(id)) return;
      seenIds.add(id);
      if (excludeGroupId && id === excludeGroupId) return;
      if (nameClean && data.name && data.name.trim().toLowerCase() === nameClean) {
        duplicateName = true;
      }
      if (urlClean && data.joinUrl && data.joinUrl.trim().toLowerCase() === urlClean) {
        duplicateUrl = true;
      }
    };

    for (const g of approvedGroups) {
      inspectRecord(g.id, g);
    }

    for (const ug of userGroups) {
      inspectRecord(ug.id, ug);
    }

    return { duplicateName, duplicateUrl };
  } catch (err) {
    console.warn("Error checking duplicate group:", err);
    return { duplicateName: false, duplicateUrl: false };
  }
}

export async function createGroup(
  data: Partial<Group> & {
    name: string;
    platform: Platform;
    categoryId: string;
    categoryName: string;
    joinUrl: string;
    description: string;
    submittedBy?: string;
    submittedByName?: string;
    submitterName?: string;
    submitterEmail?: string;
    visitorConsent?: boolean;
    website?: string;
    turnstileToken?: string;
    turnstileGrant?: string;
  }
): Promise<string> {
  const currentUser = auth?.currentUser;
  const isWebmaster = currentUser ? await isCurrentUserWebmaster() : false;
  const siteSettings = await getSiteSettings();
  const mode = resolveSubmissionMode(siteSettings);

  if (mode === "closed" && !isWebmaster) {
    throw new Error(
      siteSettings?.submissionsClosedMessage?.trim() ||
        "Link submissions are temporarily paused by Webmaster."
    );
  }

  if (!currentUser && mode !== "public") {
    throw new Error(
      "Sign in required. Please log in or create an account to submit a community listing."
    );
  }

  if (!currentUser) {
    const nameCheck = validateFullName(data.submitterName || data.submittedByName || "");
    if (!nameCheck.valid) {
      throw new Error(nameCheck.error || "Please enter your valid full name.");
    }
    const emailCheck = validateVisitorEmail(data.submitterEmail || data.submittedByEmail || "");
    if (!emailCheck.valid) {
      throw new Error(emailCheck.error || "Please enter a valid email address.");
    }
    if (data.visitorConsent !== true) {
      throw new Error("Please agree to the LinkCloud Terms & Conditions and Privacy Policy.");
    }
  }

  const limits = getGroupLimits(siteSettings);
  const cleanName = (data.name || "").trim();
  const cleanTagline = (data.tagline || "").trim();
  const cleanDesc = (data.description || "").trim();
  const cleanRules = (data.rules || "").trim();
  const cleanLogo = (data.logoUrl || "").trim();

  if (cleanName.length < 3 || cleanName.length > limits.nameMaxLength) {
    throw new Error(`Group Name must be between 3 and ${limits.nameMaxLength} characters.`);
  }
  if (cleanTagline.length > limits.taglineMaxLength) {
    throw new Error(`Short Tagline must not exceed ${limits.taglineMaxLength} characters.`);
  }
  if (cleanDesc.length < MIN_GROUP_DESCRIPTION_LENGTH) {
    throw new Error(`Description must be at least ${MIN_GROUP_DESCRIPTION_LENGTH} characters.`);
  }
  if (cleanDesc.length > limits.descriptionMaxLength) {
    throw new Error(`Description must not exceed ${limits.descriptionMaxLength} characters.`);
  }
  if (cleanRules.length > limits.rulesMaxLength) {
    throw new Error(`Rules must not exceed ${limits.rulesMaxLength} characters.`);
  }
  if (limits.requireGroupLogo && !cleanLogo) {
    throw new Error("Group Logo is required by Webmaster settings.");
  }

  const tagResult = parseAndValidateTags(data.tags ?? [], {
    required: true,
    maxTags: limits.maxTags,
  });
  if (!tagResult.valid) {
    throw new Error(tagResult.error || "Please enter valid tags.");
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (currentUser) {
    const idToken = await currentUser.getIdToken();
    headers.Authorization = `Bearer ${idToken}`;
  }

  const payload: Record<string, any> = {
    name: cleanName,
    tagline: cleanTagline,
    platform: data.platform,
    categoryId: data.categoryId,
    categoryName: data.categoryName,
    contentType: data.contentType || "General Discussion",
    logoUrl: cleanLogo,
    ...(typeof data.logoPublicId === "string" && data.logoPublicId.trim()
      ? { logoPublicId: data.logoPublicId.trim() }
      : {}),
    description: cleanDesc,
    language: data.language || "Hindi",
    state: data.state || "",
    district: data.district || "",
    city: data.city || "",
    rules: cleanRules,
    minimumAge: data.minimumAge || "All Ages",
    tags: tagResult.tags,
    joinUrl: data.joinUrl,
  };

  if (currentUser) {
    payload.status = data.status;
  } else {
    payload.submitterName = validateFullName(data.submitterName || data.submittedByName || "").formatted;
    payload.submitterEmail = validateVisitorEmail(
      data.submitterEmail || data.submittedByEmail || ""
    ).cleanEmail;
    payload.visitorConsent = true;
    payload.website = data.website || "";
    if (data.turnstileToken) {
      payload.turnstileToken = data.turnstileToken;
    }
    if (data.turnstileGrant) {
      payload.turnstileGrant = data.turnstileGrant;
    }
  }

  const res = await fetch("/api/groups/submit", {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });

  const resData: any = await res.json().catch(() => ({}));
  const createdGroupId = resData?.groupId || resData?.id;
  if (!res.ok || !createdGroupId) {
    const err = new Error(
      resData?.error || "Failed to submit community listing. Please try again."
    ) as Error & { code?: string; signInUrl?: string; status?: number };
    if (typeof resData?.code === "string") err.code = resData.code;
    if (typeof resData?.signInUrl === "string") err.signInUrl = resData.signInUrl;
    err.status = res.status;
    throw err;
  }

  invalidateAdminStatsCache();
  invalidateApprovedGroupsCache();
  return createdGroupId;
}

export async function updateGroup(id: string, data: Partial<Group>): Promise<void> {
  const siteSettings = await getSiteSettings().catch(() => null);
  const limits = getGroupLimits(siteSettings);
  const updates: Record<string, any> = { ...data };

  if (typeof updates.name === "string") {
    const cleanName = updates.name.trim();
    if (cleanName.length < 3 || cleanName.length > limits.nameMaxLength) {
      throw new Error(`Group Name must be between 3 and ${limits.nameMaxLength} characters.`);
    }
    updates.name = cleanName;
  }

  if (typeof updates.tagline === "string") {
    const cleanTagline = updates.tagline.trim();
    if (cleanTagline.length > limits.taglineMaxLength) {
      throw new Error(`Short Tagline must not exceed ${limits.taglineMaxLength} characters.`);
    }
    updates.tagline = cleanTagline;
  }

  if (typeof updates.description === "string") {
    const cleanDesc = updates.description.trim();
    if (cleanDesc.length < MIN_GROUP_DESCRIPTION_LENGTH) {
      throw new Error(`Description must be at least ${MIN_GROUP_DESCRIPTION_LENGTH} characters.`);
    }
    if (cleanDesc.length > limits.descriptionMaxLength) {
      throw new Error(`Description must not exceed ${limits.descriptionMaxLength} characters.`);
    }
    updates.description = cleanDesc;
  }

  if (typeof updates.rules === "string") {
    const cleanRules = updates.rules.trim();
    if (cleanRules.length > limits.rulesMaxLength) {
      throw new Error(`Rules must not exceed ${limits.rulesMaxLength} characters.`);
    }
    updates.rules = cleanRules;
  }

  if (updates.tags !== undefined) {
    const tagResult = parseAndValidateTags(updates.tags, {
      required: false,
      maxTags: limits.maxTags,
    });
    if (!tagResult.valid) {
      throw new Error(tagResult.error || "Please enter valid tags.");
    }
    updates.tags = tagResult.tags;
  }

  await updateDoc(doc(db, "groups", id), { ...updates, updatedAt: serverTimestamp() });
  invalidateAdminStatsCache();
  invalidateApprovedGroupsCache();
}

async function resolveGroupSubmitterInfo(
  groupId: string,
  groupData?: Partial<Group> | null
): Promise<{
  submittedBy: string;
  submittedByName: string;
  submittedByEmail: string;
  submitterType: "visitor" | "user";
}> {
  let submittedBy = typeof groupData?.submittedBy === "string" ? groupData.submittedBy.trim() : "";
  let submittedByName =
    typeof groupData?.submittedByName === "string" ? groupData.submittedByName.trim() : "";
  let submittedByEmail =
    typeof groupData?.submittedByEmail === "string" ? groupData.submittedByEmail.trim() : "";
  let submitterType: "visitor" | "user" =
    groupData?.submitterType === "visitor" || !submittedBy ? "visitor" : "user";

  if ((!submittedBy || !submittedByEmail || !submittedByName) && groupId && db && typeof db === "object" && "app" in db) {
    try {
      const ownSnap = await getDoc(doc(db, "groupOwnership", groupId));
      if (ownSnap.exists()) {
        const own = ownSnap.data() || {};
        if (!submittedBy && typeof own.submittedBy === "string") {
          submittedBy = own.submittedBy.trim();
        }
        if (!submittedByName && typeof own.submittedByName === "string") {
          submittedByName = own.submittedByName.trim();
        }
        if (!submittedByEmail && typeof own.submittedByEmail === "string") {
          submittedByEmail = own.submittedByEmail.trim();
        }
        if (own.submitterType === "visitor" || !submittedBy) {
          submitterType = "visitor";
        } else if (own.submitterType === "user") {
          submitterType = "user";
        }
      }
    } catch {
      // Ignore permission or network fallback for non-webmaster callers
    }
  }

  if (submitterType === "user" && submittedBy && db && typeof db === "object" && "app" in db) {
    try {
      const userSnap = await getDoc(doc(db, "users", submittedBy));
      if (!userSnap.exists()) {
        submittedByName = "Deleted user";
      } else {
        const u = userSnap.data() || {};
        if (String(u.status || "").toLowerCase() === "deleted") {
          submittedByName = "Deleted user";
        } else {
          const liveName =
            (typeof u.displayName === "string" && u.displayName.trim()) ||
            (typeof u.username === "string" && u.username.trim()) ||
            "";
          if (liveName) submittedByName = liveName;
          if (typeof u.email === "string" && u.email.trim()) {
            submittedByEmail = u.email.trim();
          }
        }
      }
    } catch {
      // Keep resolved ownership metadata on network/permission error
    }
  }

  return { submittedBy, submittedByName, submittedByEmail, submitterType };
}

export async function deleteGroup(id: string, reason?: string): Promise<void> {
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (reason !== undefined && cleanReason.length < 10) {
    throw new Error("A moderation reason of at least 10 characters is required.");
  }
  const groupRef = doc(db, "groups", id);
  const snap = await getDoc(groupRef).catch(() => null);
  const groupData = snap?.exists() ? (snap.data() as Partial<Group>) : null;
  const submitter = await resolveGroupSubmitterInfo(id, groupData);

  await deleteDoc(groupRef);
  await deleteDoc(doc(db, "groupOwnership", id)).catch(() => {});
  const mediaTarget = groupData?.logoPublicId || groupData?.logoUrl || "";
  if (mediaTarget) {
    void deleteMediaFromCloudinary(mediaTarget, { groupId: id });
  }

  if (cleanReason) {
    if (submitter.submittedBy && submitter.submittedBy !== "deleted") {
      await createUserNotification(
        submitter.submittedBy,
        "Group Listing Removed",
        `Your community listing "${groupData?.name || "Group"}" was removed by Webmaster. Reason: ${cleanReason}`,
        "rejection"
      ).catch(() => {});
      void sendAdminTransactionalEmail({
        event: "group_deleted",
        uid: submitter.submittedBy,
        to: submitter.submittedByEmail || undefined,
        recipientName: submitter.submittedByName || undefined,
        groupName: groupData?.name || "Community Group",
        reason: cleanReason,
      });
    } else if (submitter.submittedByEmail) {
      void sendAdminTransactionalEmail({
        event: "group_deleted",
        to: submitter.submittedByEmail,
        recipientName: submitter.submittedByName || undefined,
        groupName: groupData?.name || "Community Group",
        reason: cleanReason,
      });
    }
    await logAuditEvent("Group Deleted", `Deleted group "${groupData?.name || id}" (${id}). Reason: ${cleanReason}`);
  }
  invalidateAdminStatsCache();
  invalidateApprovedGroupsCache();
}

export async function approveGroup(id: string): Promise<void> {
  const groupRef = doc(db, "groups", id);
  const snap = await getDoc(groupRef).catch(() => null);
  const groupData = snap?.exists() ? (snap.data() as Partial<Group>) : null;
  const submitter = await resolveGroupSubmitterInfo(id, groupData);

  await updateDoc(groupRef, {
    status: "approved",
    changesRequested: false,
    updatedAt: serverTimestamp(),
  });
  if (submitter.submittedBy && submitter.submittedBy !== "deleted") {
    await createUserNotification(
      submitter.submittedBy,
      "Group Listing Approved",
      `Your community listing "${groupData?.name || "Group"}" has been approved and is now live in the directory.`,
      "approval"
    ).catch(() => {});
    void sendAdminTransactionalEmail({
      event: "group_approved",
      uid: submitter.submittedBy,
      to: submitter.submittedByEmail || undefined,
      recipientName: submitter.submittedByName || undefined,
      groupName: groupData?.name || "Community Group",
    });
  } else if (submitter.submittedByEmail) {
    void sendAdminTransactionalEmail({
      event: "group_approved",
      to: submitter.submittedByEmail,
      recipientName: submitter.submittedByName || undefined,
      groupName: groupData?.name || "Community Group",
    });
  }
  invalidateAdminStatsCache();
  invalidateApprovedGroupsCache();
}

export async function rejectGroup(id: string, reason = "Rejected by Webmaster review"): Promise<void> {
  const cleanReason = reason.trim();
  if (cleanReason.length < 10) {
    throw new Error("Rejection reason must be at least 10 characters.");
  }
  const groupRef = doc(db, "groups", id);
  const snap = await getDoc(groupRef).catch(() => null);
  const groupData = snap?.exists() ? (snap.data() as Partial<Group>) : null;
  const submitter = await resolveGroupSubmitterInfo(id, groupData);

  await updateDoc(groupRef, {
    status: "rejected",
    rejectionReason: cleanReason,
    updatedAt: serverTimestamp(),
  });
  if (submitter.submittedBy && submitter.submittedBy !== "deleted") {
    await createUserNotification(
      submitter.submittedBy,
      "Group Listing Rejected",
      `Your community listing "${groupData?.name || "Group"}" was rejected. Reason: ${cleanReason}`,
      "rejection"
    ).catch(() => {});
    void sendAdminTransactionalEmail({
      event: "group_rejected",
      uid: submitter.submittedBy,
      to: submitter.submittedByEmail || undefined,
      recipientName: submitter.submittedByName || undefined,
      groupName: groupData?.name || "Community Group",
      reason: cleanReason,
    });
  } else if (submitter.submittedByEmail) {
    void sendAdminTransactionalEmail({
      event: "group_rejected",
      to: submitter.submittedByEmail,
      recipientName: submitter.submittedByName || undefined,
      groupName: groupData?.name || "Community Group",
      reason: cleanReason,
    });
  }
  await logAuditEvent("Group Rejected", `Rejected group "${groupData?.name || id}" (${id}). Reason: ${cleanReason}`);
  invalidateAdminStatsCache();
  invalidateApprovedGroupsCache();
}

function isAdminTelemetryRoute(): boolean {
  if (typeof window === "undefined") return false;
  const p = window.location.pathname || "";
  return p.startsWith("/webmaster") || p.startsWith("/admin");
}

export async function incrementJoinCount(id: string): Promise<void> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return;
    if (isAdminTelemetryRoute()) return;
    if (await isCurrentUserWebmaster()) return;
    await updateDoc(doc(db, "groups", id), { joinCount: increment(1) });
  } catch {
    // ignore telemetry errors
  }
}

export async function incrementViewCount(id: string): Promise<void> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return;
    if (isAdminTelemetryRoute()) return;
    const key = `lc_viewed_${id}`;
    if (typeof window !== "undefined" && window.sessionStorage?.getItem(key)) {
      return;
    }
    if (await isCurrentUserWebmaster()) return;
    if (typeof window !== "undefined" && window.sessionStorage) {
      sessionStorage.setItem(key, "1");
    }
    await updateDoc(doc(db, "groups", id), { viewsCount: increment(1) });
  } catch {
    // ignore
  }
}

// ─── Users ────────────────────────────────────────────────────────────────────

export async function resolveUserDocRef(
  userOrUid: string | { uid?: string; id?: string; firestoreDocumentId?: string; email?: string }
): Promise<DocumentReference<DocumentData>> {
  let uid = "";
  let firestoreDocId = "";
  let email = "";

  if (typeof userOrUid === "string") {
    uid = userOrUid.trim();
    if (uid.includes("@")) {
      email = uid.toLowerCase();
    }
  } else if (userOrUid && typeof userOrUid === "object") {
    firestoreDocId = userOrUid.firestoreDocumentId || "";
    uid = userOrUid.uid || userOrUid.id || "";
    email = (userOrUid.email || "").trim().toLowerCase();
  }

  // 1. Try explicit firestoreDocId if present
  if (firestoreDocId) {
    try {
      const dRef = doc(db, "users", firestoreDocId);
      const dSnap = await getDoc(dRef);
      if (dSnap.exists()) return dRef;
    } catch {}
  }

  // 2. Try direct doc(db, "users", uid)
  if (uid) {
    try {
      const directRef = doc(db, "users", uid);
      const directSnap = await getDoc(directRef);
      if (directSnap.exists()) {
        return directRef;
      }
    } catch {}

    // 3. Try where("uid", "==", uid)
    try {
      const q1 = query(collection(db, "users"), where("uid", "==", uid), limit(1));
      const snap1 = await getDocs(q1);
      if (!snap1.empty) {
        return snap1.docs[0].ref;
      }
    } catch {}

    // 4. Try where("userId", "==", uid)
    try {
      const q2 = query(collection(db, "users"), where("userId", "==", uid), limit(1));
      const snap2 = await getDocs(q2);
      if (!snap2.empty) {
        return snap2.docs[0].ref;
      }
    } catch {}

    // 5. Try where("id", "==", uid)
    try {
      const q3 = query(collection(db, "users"), where("id", "==", uid), limit(1));
      const snap3 = await getDocs(q3);
      if (!snap3.empty) {
        return snap3.docs[0].ref;
      }
    } catch {}
  }

  // 6. Try where("email", "==", email)
  if (email) {
    try {
      const q4 = query(collection(db, "users"), where("email", "==", email), limit(1));
      const snap4 = await getDocs(q4);
      if (!snap4.empty) {
        return snap4.docs[0].ref;
      }
    } catch {}
  }

  return doc(db, "users", firestoreDocId || uid || "unknown");
}

export async function generateUniqueAccountUid(firebaseUid?: string): Promise<string> {
  const maxAttempts = 20;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const randomDigits = Math.floor(100000 + Math.random() * 900000);
    const candidateUid = `linkcloud${randomDigits}`;
    try {
      const regDocRef = doc(db, "accountUidRegistry", candidateUid);
      const regDocSnap = await getDoc(regDocRef);
      if (!regDocSnap.exists()) {
        await setDoc(regDocRef, {
          accountUid: candidateUid,
          firebaseUid: firebaseUid || "",
          status: "active",
          createdAt: serverTimestamp(),
        });
        return candidateUid;
      }
    } catch (e) {
      console.warn("Account UID registry check error:", e);
      return candidateUid;
    }
  }
  return `linkcloud${Date.now().toString().slice(-6)}`;
}

export async function ensureUserAccountUid(uid: string): Promise<string> {
  try {
    const userRef = await resolveUserDocRef(uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data();
      if (data.accountUid && typeof data.accountUid === "string" && data.accountUid.startsWith("linkcloud")) {
        return data.accountUid;
      }
      const generated = await generateUniqueAccountUid(uid);
      await setDoc(userRef, { accountUid: generated, updatedAt: serverTimestamp() }, { merge: true });
      return generated;
    }
  } catch (err) {
    console.warn("Error ensuring user account UID:", err);
  }
  return "";
}

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const userRef = await resolveUserDocRef(uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) return null;
  const data = snap.data();
  const rawStatus = data.status || data.accountStatus;
  let status: AccountStatus = "active";
  if (rawStatus === "suspended" || data.suspended === true || data.isSuspended === true) {
    status = "suspended";
  } else if (rawStatus === "banned" || data.banned === true || data.isBanned === true) {
    status = "banned";
  } else if (rawStatus === "deleted" || data.deleted === true || data.isDeleted === true) {
    status = "deleted";
  } else if (rawStatus === "pending_verification" || data.pendingVerification === true) {
    status = "pending_verification";
  } else if (rawStatus === "active" || data.active === true) {
    status = "active";
  } else if (data.active === false) {
    status = "suspended";
  }

  let accountUid = data.accountUid;
  if (!accountUid || typeof accountUid !== "string" || !accountUid.startsWith("linkcloud")) {
    accountUid = (await ensureUserAccountUid(uid).catch(() => "")) || accountUid || "";
  }

  return {
    firestoreDocumentId: snap.id,
    id: snap.id,
    ...data,
    uid: data.uid || data.userId || snap.id,
    accountUid,
    status,
    active: status === "active",
    suspended: status === "suspended",
    banned: status === "banned",
  } as UserProfile;
}

export async function upsertUserProfile(uid: string, data: Partial<UserProfile>): Promise<void> {
  const userRef = await resolveUserDocRef(uid);
  const snap = await getDoc(userRef);
  let finalData: Partial<UserProfile> = { ...data };
  if (snap.exists()) {
    const existing = snap.data();
    // Protect immutable accountUid from being overwritten with null/empty
    if (existing.accountUid && !finalData.accountUid) {
      finalData.accountUid = existing.accountUid;
    }
  } else if (!finalData.accountUid) {
    finalData.accountUid = await generateUniqueAccountUid(uid);
  }
  await setDoc(userRef, { ...finalData, updatedAt: serverTimestamp() }, { merge: true });
}

export async function updateUserProfile(uid: string, data: Partial<UserProfile>, adminEmail = SYSTEM_WEBMASTER_ACTOR, adminUid = "webmaster"): Promise<void> {
  const userRef = await resolveUserDocRef(uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) {
    const errorMsg = `User document for UID '${uid}' not found in Firestore.`;
    console.error("[WEBMASTER USERS]", {
      Action: "EDIT_USER_PROFILE",
      UID: uid,
      TargetDocument: userRef.id,
      CurrentWebmaster: adminEmail,
      Authorized: true,
      Result: "FAILED",
      ErrorCode: "DOCUMENT_NOT_FOUND",
      ErrorMessage: errorMsg,
    });
    throw new Error(errorMsg);
  }

  const existing = snap.data();
  let sanitized = { ...data };
  // accountUid is immutable
  if (existing.accountUid) {
    sanitized.accountUid = existing.accountUid;
  }

  await setDoc(userRef, { ...sanitized, updatedAt: serverTimestamp() }, { merge: true });

  await logAuditEvent("User Profile Updated", `Webmaster edited profile details for user ${uid}`, adminEmail, adminUid);
}

export async function getAllUsers(): Promise<UserProfile[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return [];
    const snap = await getDocs(query(collection(db, "users"), limit(500)));
    const docs = snap.docs.map((d) => {
      const data = d.data();
      const rawStatus = data.status || data.accountStatus;
      let status: AccountStatus = "active";
      if (rawStatus === "suspended" || data.suspended === true || data.isSuspended === true) {
        status = "suspended";
      } else if (rawStatus === "banned" || data.banned === true || data.isBanned === true) {
        status = "banned";
      } else if (rawStatus === "deleted" || data.deleted === true || data.isDeleted === true) {
        status = "deleted";
      } else if (rawStatus === "pending_verification" || data.pendingVerification === true) {
        status = "pending_verification";
      } else if (rawStatus === "active" || data.active === true) {
        status = "active";
      } else if (data.active === false) {
        status = "suspended";
      }

      return {
        firestoreDocumentId: d.id,
        id: d.id,
        ...data,
        uid: data.uid || data.userId || d.id,
        accountUid: data.accountUid || "",
        status,
        active: status === "active",
        suspended: status === "suspended",
        banned: status === "banned",
      } as UserProfile;
    });
    return docs.sort((a, b) => {
      const aTime = a.createdAt?.toMillis?.() ?? (typeof a.createdAt === "number" ? a.createdAt : 0);
      const bTime = b.createdAt?.toMillis?.() ?? (typeof b.createdAt === "number" ? b.createdAt : 0);
      return bTime - aTime;
    });
  } catch (err) {
    console.warn("Error fetching all users:", err);
    return [];
  }
}

export async function updateUserRole(uid: string, role: UserRole, adminEmail = SYSTEM_WEBMASTER_ACTOR, adminUid = "webmaster"): Promise<void> {
  if (uid === adminUid && role !== "webmaster") {
    throw new Error("Self-Protection: You cannot revoke Webmaster authorization on your active account.");
  }
  const userRef = await resolveUserDocRef(uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) {
    const errorMsg = `User document for UID '${uid}' not found in Firestore.`;
    console.error("[WEBMASTER USERS]", {
      Action: "UPDATE_ROLE",
      UID: uid,
      TargetDocument: userRef.id,
      CurrentWebmaster: adminEmail,
      Authorized: true,
      Result: "FAILED",
      ErrorCode: "DOCUMENT_NOT_FOUND",
      ErrorMessage: errorMsg,
    });
    throw new Error(errorMsg);
  }

  await setDoc(userRef, { role, updatedAt: serverTimestamp() }, { merge: true });
  await logAuditEvent("User Role Changed", `Changed user ${uid} role to ${role}`, adminEmail, adminUid);
}

// ─── Backend Admin Auth & Profile API Sync Helpers ────────────────────────────────

export async function syncUserPhoneBackend(phone: string): Promise<{
  success: boolean;
  phone: string;
  phoneVerified: boolean;
}> {
  const token = await auth?.currentUser?.getIdToken();
  if (!token) {
    throw new Error("Please sign in again to update your mobile number.");
  }
  const res = await fetch("/api/profile/sync-phone", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ phone }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Unable to save mobile number. Please try again.");
  }
  return data;
}

export async function adminUpdateUser(payload: {
  uid: string;
  displayName?: string;
  phone?: string;
  dob?: string;
  address?: string;
  state?: string;
  district?: string;
  city?: string;
  bio?: string;
  role?: "user" | "webmaster";
  roleOnly?: boolean;
}): Promise<{ success: boolean; uid: string; role?: string; user?: Partial<UserProfile> }> {
  const token = await auth?.currentUser?.getIdToken();
  if (!token) {
    throw new Error("Webmaster session expired. Please sign in again.");
  }
  const res = await fetch("/api/admin/users/update", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || "Failed to update user record on server.");
  }
  return data;
}

async function syncAuthStatusBackend(
  uid: string,
  status: AccountStatus,
  webmasterEmail: string,
  webmasterUid: string,
  options?: {
    reason?: string;
    suspendedUntil?: string | null;
    violatedPolicy?: string | null;
    suspensionDuration?: string | null;
  }
) {
  const token = await auth?.currentUser?.getIdToken();
  if (!token) {
    throw new Error("Webmaster session required to update user status.");
  }
  const res = await fetch("/api/admin/users/status", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      uid,
      status,
      webmasterEmail,
      webmasterUid,
      reason: options?.reason || "",
      suspendedUntil: options?.suspendedUntil || null,
      violatedPolicy: options?.violatedPolicy || null,
      suspensionDuration: options?.suspensionDuration || null,
    }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to update user status (${res.status}).`);
  }
  return data;
}

async function syncAuthDeleteBackend(
  uid: string,
  options?: {
    requestId?: string;
    reason?: string;
    emailEvent?: "deletion_approved" | "account_deleted";
  }
) {
  const token = await auth?.currentUser?.getIdToken();
  if (!token) {
    throw new Error("Webmaster session required to permanently delete account.");
  }
  const res = await fetch("/api/admin/users/delete", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      uid,
      requestId: options?.requestId || undefined,
      reason: options?.reason || undefined,
      emailEvent: options?.emailEvent || "account_deleted",
    }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Permanent account deletion failed (${res.status}).`);
  }
  return data;
}

export async function getAdminServerStats(): Promise<any> {
  try {
    const token = await auth?.currentUser?.getIdToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    const res = await fetch("/api/admin/stats", { headers });
    if (res.ok) return await res.json();
  } catch (err) {
    console.warn("[Admin API] getAdminServerStats notice:", err);
  }
  return null;
}

export async function runAdminMigrationDryRun(): Promise<any> {
  try {
    const token = await auth?.currentUser?.getIdToken();
    const headers: Record<string, string> = {};
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    const res = await fetch("/api/admin/migration/dry-run", { headers });
    if (res.ok) return await res.json();
  } catch (err) {
    console.warn("[Admin API] runAdminMigrationDryRun notice:", err);
  }
  return null;
}

export async function updateUserStatus(
  uid: string,
  status: AccountStatus,
  adminEmail = SYSTEM_WEBMASTER_ACTOR,
  adminUid = "webmaster",
  options?: {
    reason?: string;
    suspendedUntil?: string | null;
    violatedPolicy?: string | null;
    suspensionDuration?: string | null;
  }
): Promise<void> {
  const cleanReason = typeof options?.reason === "string" ? options.reason.trim() : "";
  const suspendedUntil = options?.suspendedUntil || null;
  const violatedPolicy = typeof options?.violatedPolicy === "string" ? options.violatedPolicy.trim() || null : null;
  const suspensionDuration =
    typeof options?.suspensionDuration === "string" ? options.suspensionDuration.trim() || null : null;

  if ((status === "suspended" || status === "banned") && cleanReason.length < 10) {
    throw new Error("A moderation reason of at least 10 characters is required.");
  }

  // Webmaster self-protection
  if (
    (uid === adminUid || uid === "webmaster") &&
    (status === "suspended" || status === "banned" || status === "deleted")
  ) {
    throw new Error("Self-Protection: You cannot suspend, ban, or delete your active Webmaster account.");
  }

  // Authoritative server endpoint handles Firestore update, Auth disabled state,
  // refresh token revocation, notifications, audit log, and single transactional email.
  await syncAuthStatusBackend(uid, status, adminEmail, adminUid, {
    reason: cleanReason,
    suspendedUntil,
    violatedPolicy,
    suspensionDuration,
  });
}

export const updateUserStatusAdmin = updateUserStatus;

export async function toggleUserEmailVerified(uid: string, verified: boolean, adminEmail = SYSTEM_WEBMASTER_ACTOR, adminUid = "webmaster"): Promise<void> {
  const userRef = await resolveUserDocRef(uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) {
    const errorMsg = `User document for UID '${uid}' not found in Firestore.`;
    console.error("[WEBMASTER USERS]", {
      Action: "TOGGLE_EMAIL_VERIFIED",
      UID: uid,
      TargetDocument: userRef.id,
      CurrentWebmaster: adminEmail,
      Authorized: true,
      Result: "FAILED",
      ErrorCode: "DOCUMENT_NOT_FOUND",
      ErrorMessage: errorMsg,
    });
    throw new Error(errorMsg);
  }

  await setDoc(userRef, {
    emailVerified: verified,
    updatedAt: serverTimestamp(),
  }, { merge: true });

  await logAuditEvent("User Email Verified Toggled", `${verified ? "Marked verified" : "Marked unverified"} for user ${uid}`, adminEmail, adminUid);
}

export async function toggleUserPhoneVerified(uid: string, verified: boolean, adminEmail = SYSTEM_WEBMASTER_ACTOR, adminUid = "webmaster"): Promise<void> {
  const userRef = await resolveUserDocRef(uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) {
    const errorMsg = `User document for UID '${uid}' not found in Firestore.`;
    console.error("[WEBMASTER USERS]", {
      Action: "TOGGLE_PHONE_VERIFIED",
      UID: uid,
      TargetDocument: userRef.id,
      CurrentWebmaster: adminEmail,
      Authorized: true,
      Result: "FAILED",
      ErrorCode: "DOCUMENT_NOT_FOUND",
      ErrorMessage: errorMsg,
    });
    throw new Error(errorMsg);
  }

  await setDoc(userRef, {
    phoneVerified: verified,
    updatedAt: serverTimestamp(),
  }, { merge: true });

  await logAuditEvent("User Phone Verified Toggled", `${verified ? "Marked verified" : "Marked unverified"} for user ${uid}`, adminEmail, adminUid);
}

import { hashIdentifier, normalizeEmail, normalizePhone } from "./utils";

// ─── Identity Indexes & Tombstone Records ────────────────────────────────────

/**
 * @deprecated Identity indexes (/emailIndex, /mobileIndex) are now strictly server-managed.
 */
export async function registerIdentityIndexes(
  _firebaseUid: string,
  _accountUid: string,
  _email?: string,
  _phone?: string
): Promise<void> {
  // No-op: server APIs maintain emailIndex and mobileIndex securely.
}

/**
 * @deprecated Identity indexes (/emailIndex, /mobileIndex) are now strictly server-managed.
 */
export async function removeIdentityIndexes(_email?: string, _phone?: string): Promise<void> {
  // No-op: server APIs (/api/admin/users/delete, /api/auth/delete-account) remove indexes securely.
}

export async function recordDeletedAccountTombstone(data: {
  uid: string;
  accountUid?: string;
  displayName?: string;
  deletedBy: string;
  deletedByEmail: string;
  reason?: string;
  deletionType?: "user_requested" | "webmaster_approved" | "direct_user_delete";
}): Promise<void> {
  try {
    const accountUid = data.accountUid || `linkcloud_del_${data.uid.slice(0, 8)}`;
    const tombstoneRef = doc(db, "deletedAccounts", accountUid);

    const tombstoneData: Record<string, any> = {
      accountUid,
      status: "permanently_deleted",
      deletedAt: serverTimestamp(),
      deletedBy: data.deletedBy,
      deletedByEmail: data.deletedByEmail,
      reason: data.reason || "Account permanently deleted",
      deletionType: data.deletionType || "webmaster_approved",
      reRegistrationAllowed: true,
    };

    await setDoc(tombstoneRef, tombstoneData, { merge: true });
  } catch (err) {
    console.warn("Failed to record deletedAccounts tombstone:", err);
  }
}

export async function checkIsAccountDeleted(
  email?: string,
  phone?: string,
  accountUid?: string
): Promise<{ isDeletedEmail: boolean; isDeletedPhone: boolean; isDeletedAccountUid: boolean; reason?: string }> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) {
      return { isDeletedEmail: false, isDeletedPhone: false, isDeletedAccountUid: false };
    }

    let isDeletedAccountUid = false;
    let deletionReason = "";

    if (accountUid) {
      try {
        const snap = await getDoc(doc(db, "deletedAccounts", accountUid));
        if (snap.exists()) {
          isDeletedAccountUid = true;
          deletionReason = snap.data()?.reason || "Account permanently deleted";
        }
      } catch {}
    }

    return {
      isDeletedEmail: false,
      isDeletedPhone: false,
      isDeletedAccountUid,
      reason: deletionReason,
    };
  } catch (err) {
    console.warn("Error checking deletedAccounts tombstone:", err);
    return { isDeletedEmail: false, isDeletedPhone: false, isDeletedAccountUid: false };
  }
}

export async function performPermanentUserDeletion(params: {
  targetUid: string;
  adminEmail?: string;
  adminUid?: string;
  reason?: string;
  isSelfDelete?: boolean;
  emailEvent?: "deletion_approved" | "account_deleted";
  requestId?: string;
}): Promise<void> {
  const {
    targetUid,
    adminUid = "webmaster",
    reason = "Account Permanently Deleted",
    isSelfDelete = false,
    emailEvent = "account_deleted",
    requestId,
  } = params;

  if (!isSelfDelete && (targetUid === adminUid || targetUid === "webmaster")) {
    throw new Error("Self-Protection: You cannot delete your active Webmaster account.");
  }

  // Fail-closed server-authoritative deletion (Auth-first, subcollections, groups anonymization,
  // identity indexes, tombstones, deletionRequests completion, audit log, and single "del" email).
  await syncAuthDeleteBackend(targetUid, {
    requestId,
    reason,
    emailEvent,
  });
}

export async function deleteUserAccountAdmin(uid: string, adminEmail = SYSTEM_WEBMASTER_ACTOR, adminUid = "webmaster"): Promise<void> {
  return performPermanentUserDeletion({
    targetUid: uid,
    adminEmail,
    adminUid,
    reason: "Administrative permanent deletion by Webmaster",
    isSelfDelete: false,
  });
}

export async function getUserProfileByEmail(email: string): Promise<UserProfile | null> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return null;
    const clean = email.trim().toLowerCase();
    const usersRef = collection(db, "users");
    const q = query(usersRef, where("email", "==", clean), limit(1));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const docData = snap.docs[0];
      return { uid: docData.id, ...docData.data() } as UserProfile;
    }
    const qPending = query(usersRef, where("pendingEmail", "==", clean), limit(1));
    const snapPending = await getDocs(qPending);
    if (!snapPending.empty) {
      const docData = snapPending.docs[0];
      return { uid: docData.id, ...docData.data() } as UserProfile;
    }
    return null;
  } catch (err) {
    console.warn("Error getting user profile by email:", err);
    return null;
  }
}

export async function getUserProfileByPhone(phone: string): Promise<UserProfile | null> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return null;
    const cleanPhone = phone.replace(/\s+/g, "");
    const tenDigits = cleanPhone.replace(/^\+91/, "");
    const formattedSpace = `+91 ${tenDigits}`;
    const formattedCompact = `+91${tenDigits}`;
    const phoneVariations = Array.from(new Set([phone, cleanPhone, tenDigits, formattedSpace, formattedCompact])).filter((p) => Boolean(p) && p.length >= 10);

    if (phoneVariations.length > 0) {
      const usersRef = collection(db, "users");
      const qPhone = query(usersRef, where("phone", "in", phoneVariations.slice(0, 10)), limit(1));
      const snapPhone = await getDocs(qPhone);
      if (!snapPhone.empty) {
        const docData = snapPhone.docs[0];
        return { uid: docData.id, ...docData.data() } as UserProfile;
      }
    }
    return null;
  } catch (err) {
    console.warn("Error getting user profile by phone:", err);
    return null;
  }
}

export async function checkDuplicateUser(
  email: string,
  phone: string
): Promise<{
  emailExists: boolean;
  phoneExists: boolean;
  isPermanentlyDeletedEmail: boolean;
  isPermanentlyDeletedPhone: boolean;
}> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) {
      return {
        emailExists: false,
        phoneExists: false,
        isPermanentlyDeletedEmail: false,
        isPermanentlyDeletedPhone: false,
      };
    }
    const usersRef = collection(db, "users");
    let emailExists = false;
    let phoneExists = false;

    if (email) {
      const qEmail = query(usersRef, where("email", "==", email.trim().toLowerCase()), limit(5));
      const snapEmail = await getDocs(qEmail);
      if (!snapEmail.empty) {
        const activeUsers = snapEmail.docs.filter((d) => d.data().status !== "deleted");
        if (activeUsers.length > 0) {
          emailExists = true;
        }
      }
    }

    if (phone) {
      const cleanPhone = phone.replace(/\s+/g, "");
      const tenDigits = cleanPhone.replace(/^\+91/, "");
      const formattedSpace = `+91 ${tenDigits}`;
      const phoneVariations = Array.from(new Set([phone, cleanPhone, tenDigits, formattedSpace])).filter(
        (p) => Boolean(p) && p.length >= 10
      );

      if (phoneVariations.length > 0) {
        const qPhone = query(usersRef, where("phone", "in", phoneVariations.slice(0, 10)), limit(5));
        const snapPhone = await getDocs(qPhone);
        if (!snapPhone.empty) {
          const activeUsers = snapPhone.docs.filter((d) => d.data().status !== "deleted");
          if (activeUsers.length > 0) {
            phoneExists = true;
          }
        }
      }
    }

    // Check tombstone collection for informational status
    const tombstoneCheck = await checkIsAccountDeleted(email, phone);

    return {
      emailExists,
      phoneExists,
      isPermanentlyDeletedEmail: tombstoneCheck.isDeletedEmail,
      isPermanentlyDeletedPhone: tombstoneCheck.isDeletedPhone,
    };
  } catch (err) {
    console.warn("Error checking duplicate user:", err);
    return {
      emailExists: false,
      phoneExists: false,
      isPermanentlyDeletedEmail: false,
      isPermanentlyDeletedPhone: false,
    };
  }
}

// ─── Account Deletion Requests ────────────────────────────────────────────────

export async function requestAccountDeletion(
  uid: string,
  displayName: string,
  email: string,
  phone: string | undefined,
  reason: string
): Promise<void> {
  const userProfile = await getUserProfile(uid);

  if (userProfile?.role === "webmaster") {
    throw new Error("Webmaster administrative accounts cannot submit deletion requests.");
  }

  // Check if active deletion request already exists
  if (userProfile?.deletionRequested || userProfile?.deletionStatus === "pending") {
    throw new Error("You already have an active account deletion request. Please wait for Webmaster review.");
  }

  try {
    const qActive = query(collection(db, "deletionRequests"), where("uid", "==", uid), where("status", "==", "pending"), limit(5));
    const snapActive = await getDocs(qActive);
    if (!snapActive.empty) {
      throw new Error("You already have an active account deletion request. Please wait for Webmaster review.");
    }
  } catch (err: any) {
    if (err.message && err.message.includes("active account deletion request")) throw err;
  }

  // Check 7-day cooldown after previous rejection
  if (userProfile?.deletionCooldownUntil || userProfile?.deletionRejectedAt) {
    let cooldownEndMs = 0;
    if (userProfile.deletionCooldownUntil) {
      const cu: any = userProfile.deletionCooldownUntil;
      cooldownEndMs = typeof cu?.toMillis === "function" ? cu.toMillis() : (typeof cu === "number" ? cu : new Date(cu?.toDate ? cu.toDate() : cu).getTime());
    } else if (userProfile.deletionRejectedAt) {
      const rj: any = userProfile.deletionRejectedAt;
      const rejectedTime = typeof rj?.toMillis === "function" ? rj.toMillis() : (typeof rj === "number" ? rj : new Date(rj?.toDate ? rj.toDate() : rj).getTime());
      cooldownEndMs = rejectedTime + DELETION_REJECT_COOLDOWN_MS;
    }

    if (cooldownEndMs > Date.now()) {
      const remainingMs = cooldownEndMs - Date.now();
      const remainingDays = Math.ceil(remainingMs / MS_PER_DAY);
      const remainingHours = Math.ceil(remainingMs / MS_PER_HOUR);
      const timeStr = remainingDays > 1 ? `${remainingDays} days` : `${remainingHours} hours`;
      throw new Error(`A new account deletion request can only be submitted after the ${DELETION_REJECT_COOLDOWN_DAYS}-day cooldown expires (${timeStr} remaining).`);
    }
  }

  const accountUid = userProfile?.accountUid || (await ensureUserAccountUid(uid));

  const reqDocRef = await addDoc(collection(db, "deletionRequests"), {
    uid,
    accountUid,
    displayName: displayName || userProfile?.displayName || "",
    email: email || userProfile?.email || "",
    phone: phone || userProfile?.phone || "",
    reason,
    status: "pending",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await setDoc(doc(db, "users", uid), {
      deletionRequested: true,
      deletionStatus: "pending",
      deletionRequestId: reqDocRef.id,
      deletionRequestedAt: serverTimestamp(),
      deletionReason: reason,
      updatedAt: serverTimestamp(),
    }, { merge: true });
  } catch (e) {
    console.warn("Could not set deletionRequested on user document:", e);
  }
}

export async function cancelDeletionRequest(uid: string): Promise<void> {
  try {
    const qActive = query(collection(db, "deletionRequests"), where("uid", "==", uid), where("status", "==", "pending"), limit(20));
    const snapActive = await getDocs(qActive);
    for (const d of snapActive.docs) {
      await updateDoc(d.ref, {
        status: "cancelled",
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (e) {
    console.warn("Could not cancel deletion request document:", e);
  }

  try {
    const userRef = await resolveUserDocRef(uid);
    await updateDoc(userRef, {
      deletionRequested: false,
      deletionStatus: "none",
      deletionRequestId: null,
      updatedAt: serverTimestamp(),
    });
  } catch (e) {
    console.warn("Could not update user doc on cancel deletion:", e);
  }
}

export async function getDeletionRequests(): Promise<DeletionRequest[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return [];
    const snap = await getDocs(query(collection(db, "deletionRequests"), limit(250)));
    const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as DeletionRequest));
    return docs.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (err) {
    console.warn("Error fetching deletion requests:", err);
    return [];
  }
}

export async function approveDeletionRequest(requestId: string, uid: string, adminEmail = SYSTEM_WEBMASTER_ACTOR, adminUid = "webmaster"): Promise<void> {
  await performPermanentUserDeletion({
    targetUid: uid,
    adminEmail,
    adminUid,
    reason: "Account Deletion Request approved by Webmaster",
    isSelfDelete: false,
    emailEvent: "deletion_approved",
    requestId,
  });
}

export async function rejectDeletionRequest(
  requestId: string,
  uid: string,
  _adminEmail = SYSTEM_WEBMASTER_ACTOR,
  _adminUid = "webmaster",
  rejectionReason = "Rejected by Webmaster",
  nextSteps?: string
): Promise<void> {
  const cleanReason = (rejectionReason || "").trim();
  if (cleanReason.length < 10) {
    throw new Error("Please provide a rejection reason of at least 10 characters.");
  }
  const cleanNextSteps = typeof nextSteps === "string" ? nextSteps.trim().slice(0, 500) : "";

  const token = await auth?.currentUser?.getIdToken();
  if (!token) {
    throw new Error("Webmaster session required to reject deletion request.");
  }

  const res = await fetch("/api/admin/users/reject-deletion", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      requestId,
      uid,
      reason: cleanReason,
      ...(cleanNextSteps ? { nextSteps: cleanNextSteps } : {}),
    }),
  });

  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Failed to reject deletion request (${res.status}).`);
  }
}

// ─── Slugify Helper ─────────────────────────────────────────────────────────────

export { slugify };

// ─── Categories ───────────────────────────────────────────────────────────────

export async function getCategories(onlyActive = false): Promise<Category[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return [];
    const snap = await getDocs(query(collection(db, "categories"), limit(500)));
    let list: Category[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: data.name || "",
        slug: data.slug || slugify(data.name || ""),
        icon: data.icon || "Folder",
        color: data.color || "#3b82f6",
        status: data.status || (data.enabled === false ? "disabled" : "active"),
        enabled: data.enabled !== false && data.status !== "disabled",
        displayOrder: data.displayOrder ?? data.order ?? 0,
        groupCount: data.groupCount ?? 0,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
        createdBy: data.createdBy,
        updatedBy: data.updatedBy,
      } as Category;
    });

    if (list.length === 0) {
      list = DEFAULT_CATEGORIES;
    }

    if (onlyActive) {
      list = list.filter((c) => c.status === "active" && c.enabled !== false);
    }

    return list.sort((a, b) => {
      if ((a.displayOrder ?? 0) !== (b.displayOrder ?? 0)) {
        return (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
      }
      return a.name.localeCompare(b.name);
    });
  } catch (err) {
    console.warn("Error getting categories:", err);
    return [];
  }
}

export async function createCategory(data: Partial<Category>): Promise<string> {
  if (!data.name?.trim()) throw new Error("Category name is required");
  const slug = data.slug?.trim() || slugify(data.name);

  // Check duplicate
  const existing = await getCategories();
  if (existing.some((c) => c.name.toLowerCase().trim() === data.name!.toLowerCase().trim())) {
    throw new Error("A category with this name already exists.");
  }
  if (existing.some((c) => c.slug?.toLowerCase().trim() === slug.toLowerCase())) {
    throw new Error("A category with this slug already exists.");
  }

  const status = data.status || "active";
  const ref = await addDoc(collection(db, "categories"), {
    name: data.name.trim(),
    slug,
    icon: data.icon || "Folder",
    color: data.color || "#3b82f6",
    status,
    enabled: status === "active",
    displayOrder: data.displayOrder ?? existing.length + 1,
    order: data.displayOrder ?? existing.length + 1,
    groupCount: 0,
    createdBy: data.createdBy || "webmaster",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateCategory(id: string, data: Partial<Category>): Promise<void> {
  const updates: Record<string, any> = { ...data, updatedAt: serverTimestamp() };
  if (data.name) {
    updates.name = data.name.trim();
    if (!data.slug) {
      updates.slug = slugify(data.name);
    }
  }
  if (data.status) {
    updates.enabled = data.status === "active";
  }
  await updateDoc(doc(db, "categories", id), updates);
}

export async function deleteCategory(id: string): Promise<void> {
  await deleteDoc(doc(db, "categories", id));
}

// ─── Reports ──────────────────────────────────────────────────────────────────

export async function createReport(
  data: Omit<Report, "id" | "createdAt" | "status">
): Promise<void> {
  const isSignedIn = Boolean(auth?.currentUser);
  const validation = validateReportPayload({
    isSignedIn,
    reporterName: data.reportedByName,
    reason: data.reason,
    details: data.details,
  });

  if (!validation.valid) {
    const firstMsg =
      validation.errors.reporterName ||
      validation.errors.reason ||
      validation.errors.details ||
      "Please complete all required report fields.";
    const err: any = new Error(firstMsg);
    err.fieldErrors = validation.errors;
    throw err;
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth?.currentUser) {
    const idToken = await auth.currentUser.getIdToken().catch(() => "");
    if (idToken) {
      headers["Authorization"] = `Bearer ${idToken}`;
    }
  }

  const res = await fetch("/api/reports/submit", {
    method: "POST",
    headers,
    body: JSON.stringify({
      groupId: data.groupId,
      groupName: data.groupName,
      reportedByName: validation.cleanData.reporterName,
      reason: validation.cleanData.reason,
      details: validation.cleanData.details,
    }),
  });

  const resData: any = await res.json().catch(() => ({}));
  if (!res.ok || !resData?.success) {
    const err: any = new Error(resData?.error || "Failed to submit report. Please try again.");
    err.status = res.status;
    if (resData?.fieldErrors) {
      err.fieldErrors = resData.fieldErrors;
    }
    throw err;
  }
  invalidateAdminStatsCache();
}

export async function getReports(): Promise<Report[]> {
  const snap = await getDocs(query(collection(db, "reports"), limit(250)));
  const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Report));
  return docs.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
}

export async function updateReport(id: string, status: Report["status"]): Promise<void> {
  await updateDoc(doc(db, "reports", id), { status, updatedAt: serverTimestamp() });
  invalidateAdminStatsCache();
}

export async function deleteReport(id: string): Promise<void> {
  await deleteDoc(doc(db, "reports", id));
  invalidateAdminStatsCache();
}

// ─── Contacts ─────────────────────────────────────────────────────────────────

export async function createContactMessage(
  data: Omit<ContactMessage, "id" | "createdAt" | "status">
): Promise<void> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth?.currentUser) {
    const idToken = await auth.currentUser.getIdToken().catch(() => "");
    if (idToken) {
      headers["Authorization"] = `Bearer ${idToken}`;
    }
  }
  const res = await fetch("/api/contacts/submit", {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: data.name,
      email: data.email,
      phone: data.phone || "",
      subject: data.subject,
      message: data.message,
    }),
  });
  const resData: any = await res.json().catch(() => ({}));
  if (!res.ok || !resData?.success) {
    const err: any = new Error(resData?.error || "Failed to send message. Please try again.");
    err.status = res.status;
    throw err;
  }
  invalidateAdminStatsCache();
}

export async function getContactMessages(): Promise<ContactMessage[]> {
  const snap = await getDocs(query(collection(db, "contacts"), limit(250)));
  const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ContactMessage));
  return docs.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
}

export async function updateContactMessage(
  id: string,
  status: ContactMessage["status"]
): Promise<void> {
  await updateDoc(doc(db, "contacts", id), { status });
  invalidateAdminStatsCache();
}

export async function deleteContactMessage(id: string): Promise<void> {
  await deleteDoc(doc(db, "contacts", id));
  invalidateAdminStatsCache();
}

// ─── Complaints ───────────────────────────────────────────────────────────────

export async function createComplaint(
  data: Omit<Complaint, "id" | "createdAt" | "status">
): Promise<string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth?.currentUser) {
    const idToken = await auth.currentUser.getIdToken().catch(() => "");
    if (idToken) {
      headers["Authorization"] = `Bearer ${idToken}`;
    }
  }
  const res = await fetch("/api/complaints/submit", {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: data.name,
      email: data.email,
      phone: data.phone || "",
      category: data.category || "Other",
      listingRef: data.listingRef || "",
      evidenceLinks: Array.isArray(data.evidenceLinks) ? data.evidenceLinks : [],
      subject: data.subject,
      message: data.message,
    }),
  });
  const resData: any = await res.json().catch(() => ({}));
  if (!res.ok || !resData?.success) {
    const err: any = new Error(resData?.error || "Failed to submit complaint. Please try again.");
    err.status = res.status;
    throw err;
  }
  invalidateAdminStatsCache();
  return String(resData.id || "");
}

export async function getComplaints(): Promise<Complaint[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return [];
    const snap = await getDocs(query(collection(db, "complaints"), limit(250)));
    const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Complaint));
    return docs.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (err) {
    console.warn("Error fetching complaints:", err);
    return [];
  }
}

export async function updateComplaintStatus(
  id: string,
  status: Complaint["status"],
  extra?: { reviewerNotes?: string; actionTaken?: string }
): Promise<void> {
  if (!ALL_VALID_COMPLAINT_STATUSES.has(String(status || "").trim().toLowerCase())) {
    throw new Error("Invalid complaint status.");
  }
  const updates: Record<string, any> = {
    status,
    updatedAt: serverTimestamp(),
  };
  const notesChanged = typeof extra?.reviewerNotes === "string";
  const actionChanged = typeof extra?.actionTaken === "string";
  if (notesChanged) {
    updates.reviewerNotes = extra!.reviewerNotes!.trim().slice(0, MAX_COMPLAINT_NOTES_LENGTH);
  }
  if (actionChanged) {
    updates.actionTaken = extra!.actionTaken!.trim().slice(0, MAX_COMPLAINT_NOTES_LENGTH);
  }
  if (isComplaintTerminalStatus(status)) {
    updates.resolvedAt = serverTimestamp();
  }
  await updateDoc(doc(db, "complaints", id), updates);
  invalidateAdminStatsCache();
  await logAuditEvent(
    "Complaint Updated",
    `Complaint ${id} status set to ${status}${notesChanged ? " (notes updated)" : ""}${actionChanged ? " (action updated)" : ""}.`
  );
}

export async function deleteComplaint(id: string): Promise<void> {
  await deleteDoc(doc(db, "complaints", id));
  invalidateAdminStatsCache();
}

// ─── Favorites ────────────────────────────────────────────────────────────────

export async function getUserFavorites(userId: string): Promise<Favorite[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db) || !userId) return [];
    const map = new Map<string, Favorite>();

    const q1 = query(collection(db, "favorites"), where("userId", "==", userId), limit(500));
    const snap1 = await getDocs(q1);
    snap1.docs.forEach((d) => {
      map.set(d.id, { id: d.id, ...d.data() } as Favorite);
    });

    try {
      const q2 = query(collection(db, "favorites"), where("uid", "==", userId), limit(500));
      const snap2 = await getDocs(q2);
      snap2.docs.forEach((d) => {
        map.set(d.id, { id: d.id, ...d.data() } as Favorite);
      });
    } catch {}

    const docs = Array.from(map.values());
    return docs.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (err) {
    console.warn("Error getting user favorites:", err);
    return [];
  }
}

export async function getFavoriteGroups(userId: string): Promise<Group[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return [];
    const favorites = await getUserFavorites(userId);
    if (favorites.length === 0) return [];
    
    const groupPromises = favorites.map((fav) => getGroupById(fav.groupId));
    const groups = await Promise.all(groupPromises);
    return groups.filter((g): g is Group => g !== null);
  } catch (err) {
    console.warn("Error getting favorite groups:", err);
    return [];
  }
}

export async function getUserContactMessages(email: string): Promise<ContactMessage[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db) || !email) return [];
    const q = query(collection(db, "contacts"), where("email", "==", email.trim().toLowerCase()), limit(100));
    const snap = await getDocs(q);
    const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ContactMessage));
    return docs.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (err) {
    console.warn("Error getting user contact messages:", err);
    return [];
  }
}

export async function getUserComplaints(email: string): Promise<Complaint[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db) || !email) return [];
    const q = query(collection(db, "complaints"), where("email", "==", email.trim().toLowerCase()), limit(100));
    const snap = await getDocs(q);
    const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Complaint));
    return docs.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (err) {
    console.warn("Error getting user complaints:", err);
    return [];
  }
}

export async function addFavorite(userId: string, groupId: string): Promise<void> {
  // Check if already favorited
  const q = query(
    collection(db, "favorites"),
    where("userId", "==", userId),
    where("groupId", "==", groupId),
    limit(1)
  );
  const snap = await getDocs(q);
  if (!snap.empty) return;
  await addDoc(collection(db, "favorites"), {
    userId,
    groupId,
    createdAt: serverTimestamp(),
  });
}

export async function removeFavorite(userId: string, groupId: string): Promise<void> {
  const q = query(
    collection(db, "favorites"),
    where("userId", "==", userId),
    where("groupId", "==", groupId),
    limit(20)
  );
  const snap = await getDocs(q);
  await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
}

export async function isFavorited(userId: string, groupId: string): Promise<boolean> {
  const q = query(
    collection(db, "favorites"),
    where("userId", "==", userId),
    where("groupId", "==", groupId),
    limit(1)
  );
  const snap = await getDocs(q);
  return !snap.empty;
}

// ─── Notifications ────────────────────────────────────────────────────────────

export async function getUserNotifications(userId: string): Promise<Notification[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db) || !userId) return [];
    const map = new Map<string, Notification>();

    const q1 = query(collection(db, "notifications"), where("userId", "==", userId), limit(100));
    const snap1 = await getDocs(q1);
    snap1.docs.forEach((d) => {
      map.set(d.id, { id: d.id, ...d.data() } as Notification);
    });

    try {
      const q2 = query(collection(db, "notifications"), where("uid", "==", userId), limit(100));
      const snap2 = await getDocs(q2);
      snap2.docs.forEach((d) => {
        map.set(d.id, { id: d.id, ...d.data() } as Notification);
      });
    } catch {}

    const docs = Array.from(map.values());
    const toMillis = (val: any): number => {
      if (!val) return 0;
      if (typeof val?.toMillis === "function") return val.toMillis();
      if (typeof val?.seconds === "number") return val.seconds * 1000;
      if (typeof val === "number") return val;
      if (typeof val === "string") {
        const parsed = Date.parse(val);
        return Number.isNaN(parsed) ? 0 : parsed;
      }
      return 0;
    };
    return docs.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (err) {
    console.warn("Error getting user notifications:", err);
    return [];
  }
}

export async function createNotification(
  data: Omit<Notification, "id" | "createdAt" | "read">
): Promise<void> {
  await addDoc(collection(db, "notifications"), {
    ...data,
    read: false,
    createdAt: serverTimestamp(),
  });
}

export async function markNotificationRead(id: string): Promise<void> {
  await updateDoc(doc(db, "notifications", id), { read: true });
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  const q = query(
    collection(db, "notifications"),
    where("userId", "==", userId),
    where("read", "==", false),
    limit(200)
  );
  const snap = await getDocs(q);
  await Promise.all(snap.docs.map((d) => updateDoc(d.ref, { read: true })));
}

export async function deleteNotification(id: string): Promise<void> {
  await deleteDoc(doc(db, "notifications", id));
}

export async function clearReadNotifications(userId: string): Promise<number> {
  const q = query(
    collection(db, "notifications"),
    where("userId", "==", userId),
    where("read", "==", true),
    limit(200)
  );
  const snap = await getDocs(q);
  await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
  return snap.docs.length;
}

// ─── Bulk Group Actions ─────────────────────────────────────────────────────────

export async function bulkApproveGroups(ids: string[]): Promise<void> {
  await Promise.all(ids.map((id) => approveGroup(id)));
}

export async function bulkRejectGroups(
  ids: string[],
  reason = "Rejected by Webmaster moderation"
): Promise<void> {
  const cleanReason = reason.trim();
  if (cleanReason.length < 10) {
    throw new Error("Rejection reason must be at least 10 characters.");
  }
  await Promise.all(ids.map((id) => rejectGroup(id, cleanReason)));
}

export async function bulkDeleteGroups(ids: string[], reason?: string): Promise<void> {
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (reason !== undefined && cleanReason.length < 10) {
    throw new Error("Deletion reason must be at least 10 characters.");
  }
  await Promise.all(ids.map((id) => deleteGroup(id, reason)));
}

export async function bulkHideGroups(ids: string[], hidden: boolean, reason?: string): Promise<void> {
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (hidden && reason !== undefined && cleanReason.length < 10) {
    throw new Error("A moderation reason of at least 10 characters is required when hiding groups.");
  }
  await Promise.all(ids.map((id) => toggleGroupHide(id, hidden, reason)));
}

export async function bulkFeatureGroups(ids: string[], featured: boolean): Promise<void> {
  await Promise.all(
    ids.map((id) =>
      updateDoc(doc(db, "groups", id), {
        featured,
        updatedAt: serverTimestamp(),
      })
    )
  );
  invalidateAdminStatsCache();
  invalidateApprovedGroupsCache();
}

export async function requestGroupChanges(id: string, message: string): Promise<void> {
  const cleanMessage = message.trim();
  const groupRef = doc(db, "groups", id);
  const snap = await getDoc(groupRef).catch(() => null);
  const groupData = snap?.exists() ? (snap.data() as Partial<Group>) : null;
  const submitter = await resolveGroupSubmitterInfo(id, groupData);

  await updateDoc(groupRef, {
    status: "pending",
    changesRequested: true,
    changesRequestedMessage: cleanMessage,
    allowResubmit: true,
    updatedAt: serverTimestamp(),
  });
  if (submitter.submittedBy && submitter.submittedBy !== "deleted") {
    await createUserNotification(
      submitter.submittedBy,
      "Group Changes Requested",
      `Webmaster requested updates for "${groupData?.name || "Group"}": ${cleanMessage}`,
      "system"
    ).catch(() => {});
    void sendAdminTransactionalEmail({
      event: "group_changes_requested",
      uid: submitter.submittedBy,
      to: submitter.submittedByEmail || undefined,
      recipientName: submitter.submittedByName || undefined,
      groupName: groupData?.name || "Community Group",
      reason: cleanMessage,
    });
  } else if (submitter.submittedByEmail) {
    void sendAdminTransactionalEmail({
      event: "group_changes_requested",
      to: submitter.submittedByEmail,
      recipientName: submitter.submittedByName || undefined,
      groupName: groupData?.name || "Community Group",
      reason: cleanMessage,
    });
  }
  invalidateAdminStatsCache();
  invalidateApprovedGroupsCache();
}

export async function toggleGroupHide(id: string, hidden: boolean, reason?: string): Promise<void> {
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (hidden && reason !== undefined && cleanReason.length < 10) {
    throw new Error("A moderation reason of at least 10 characters is required.");
  }
  const groupRef = doc(db, "groups", id);
  const snap = await getDoc(groupRef).catch(() => null);
  const groupData = snap?.exists() ? (snap.data() as Partial<Group>) : null;
  const payload: Record<string, any> = {
    hidden,
    updatedAt: serverTimestamp(),
  };
  if (hidden && cleanReason) {
    payload.moderationReason = cleanReason;
  } else if (!hidden) {
    payload.moderationReason = null;
  }
  await updateDoc(groupRef, payload);
  if (hidden && cleanReason) {
    const submitter = await resolveGroupSubmitterInfo(id, groupData);
    if (submitter.submittedBy && submitter.submittedBy !== "deleted") {
      await createUserNotification(
        submitter.submittedBy,
        "Group Hidden from Directory",
        `Your community listing "${groupData?.name || "Group"}" was hidden from the public directory. Reason: ${cleanReason}`,
        "rejection"
      ).catch(() => {});
      void sendAdminTransactionalEmail({
        event: "group_hidden",
        uid: submitter.submittedBy,
        to: submitter.submittedByEmail || undefined,
        recipientName: submitter.submittedByName || undefined,
        groupName: groupData?.name || "Community Group",
        reason: cleanReason,
      });
    } else if (submitter.submittedByEmail) {
      void sendAdminTransactionalEmail({
        event: "group_hidden",
        to: submitter.submittedByEmail,
        recipientName: submitter.submittedByName || undefined,
        groupName: groupData?.name || "Community Group",
        reason: cleanReason,
      });
    }
  }
  if (cleanReason || !hidden) {
    await logAuditEvent(
      hidden ? "Group Hidden" : "Group Unhidden",
      `${hidden ? "Hidden" : "Unhidden"} group "${groupData?.name || id}" (${id})${cleanReason ? `. Reason: ${cleanReason}` : ""}`
    );
  }
  invalidateAdminStatsCache();
  invalidateApprovedGroupsCache();
}

export async function toggleGroupPin(id: string, pinned: boolean): Promise<void> {
  await updateDoc(doc(db, "groups", id), { pinned, updatedAt: serverTimestamp() });
  invalidateApprovedGroupsCache();
}

export async function toggleGroupFeature(id: string, featured: boolean): Promise<void> {
  await updateDoc(doc(db, "groups", id), { featured, updatedAt: serverTimestamp() });
  invalidateAdminStatsCache();
  invalidateApprovedGroupsCache();
}

export async function updateGroupInviteLink(id: string, joinUrl: string, linkStatus: "active" | "inactive"): Promise<void> {
  await updateDoc(doc(db, "groups", id), {
    joinUrl,
    linkStatus,
    updatedAt: serverTimestamp(),
  });
  invalidateAdminStatsCache();
  invalidateApprovedGroupsCache();
}

// ─── Admin User Actions ────────────────────────────────────────────────────────
// (User management functions toggleUserEmailVerified, toggleUserPhoneVerified, deleteUserAccountAdmin defined above)

// ─── Platforms, Content Types & Languages ──────────────────────────────────────

export async function getCustomPlatforms(onlyActive = false): Promise<PlatformItem[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return [];
    const snap = await getDocs(query(collection(db, "platforms"), limit(500)));
    let list: PlatformItem[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: data.name || "",
        slug: data.slug || slugify(data.name || ""),
        icon: data.icon || "Share2",
        color: data.color || "#22c55e",
        badgeColor: data.badgeColor || "bg-emerald-500/10 text-emerald-500 border-emerald-500/20",
        iconUrl: data.iconUrl || "",
        status: data.status || (data.enabled === false ? "disabled" : "active"),
        enabled: data.enabled !== false && data.status !== "disabled",
        displayOrder: data.displayOrder ?? data.order ?? 0,
        order: data.order ?? data.displayOrder ?? 0,
        invitePattern: data.invitePattern || "",
        helpText: data.helpText || "",
        errorText: data.errorText || "",
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
        createdBy: data.createdBy,
        updatedBy: data.updatedBy,
      } as PlatformItem;
    });

    if (list.length === 0) {
      list = DEFAULT_PLATFORMS;
    }

    if (onlyActive) {
      list = list.filter((p) => p.status === "active" && p.enabled !== false);
    }

    return list.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
  } catch {
    return [];
  }
}

export async function createCustomPlatform(data: Partial<PlatformItem>): Promise<string> {
  if (!data.name?.trim()) throw new Error("Platform name is required");
  const slug = data.slug?.trim() || slugify(data.name);

  const existing = await getCustomPlatforms();
  if (existing.some((p) => p.name.toLowerCase().trim() === data.name!.toLowerCase().trim())) {
    throw new Error("A platform with this name already exists.");
  }
  if (existing.some((p) => p.slug?.toLowerCase().trim() === slug.toLowerCase())) {
    throw new Error("A platform with this slug already exists.");
  }

  const status = data.status || "active";
  const ref = await addDoc(collection(db, "platforms"), {
    name: data.name.trim(),
    slug,
    icon: data.icon || "Share2",
    color: data.color || "#22c55e",
    badgeColor: data.badgeColor || "bg-emerald-500/10 text-emerald-500 border-emerald-500/20",
    iconUrl: data.iconUrl || "",
    status,
    enabled: status === "active",
    displayOrder: data.displayOrder ?? data.order ?? existing.length + 1,
    order: data.displayOrder ?? data.order ?? existing.length + 1,
    invitePattern: data.invitePattern || "",
    helpText: data.helpText || "",
    errorText: data.errorText || "",
    createdBy: data.createdBy || "webmaster",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateCustomPlatform(id: string, data: Partial<PlatformItem>): Promise<void> {
  const updates: Record<string, any> = { ...data, updatedAt: serverTimestamp() };
  if (data.name) {
    updates.name = data.name.trim();
    if (!data.slug) updates.slug = slugify(data.name);
  }
  if (data.status) {
    updates.enabled = data.status === "active";
  }
  if (data.displayOrder !== undefined) {
    updates.order = data.displayOrder;
  }
  await updateDoc(doc(db, "platforms", id), updates);
}

export async function deleteCustomPlatform(id: string): Promise<void> {
  await deleteDoc(doc(db, "platforms", id));
}

// ─── Content Types ─────────────────────────────────────────────────────────────

export async function getCustomContentTypes(onlyActive = false): Promise<ContentTypeItem[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return [];
    const snap = await getDocs(query(collection(db, "contentTypes"), limit(500)));
    let list: ContentTypeItem[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: data.name || "",
        slug: data.slug || slugify(data.name || ""),
        icon: data.icon || "",
        color: data.color || data.themeColor || "",
        themeColor: data.themeColor || data.color || "",
        categoryId: data.categoryId || "",
        status: data.status || (data.enabled === false ? "disabled" : "active"),
        enabled: data.enabled !== false && data.status !== "disabled",
        displayOrder: data.displayOrder ?? data.order ?? 0,
        order: data.order ?? data.displayOrder ?? 0,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
        createdBy: data.createdBy,
        updatedBy: data.updatedBy,
      } as ContentTypeItem;
    });

    if (list.length === 0) {
      list = DEFAULT_CONTENT_TYPES;
    }

    if (onlyActive) {
      list = list.filter((ct) => ct.status === "active" && ct.enabled !== false);
    }

    return list.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
  } catch {
    return [];
  }
}

export async function createCustomContentType(data: Partial<ContentTypeItem>): Promise<string> {
  if (!data.name?.trim()) throw new Error("Content type name is required");
  const slug = data.slug?.trim() || slugify(data.name);

  const existing = await getCustomContentTypes();
  if (existing.some((ct) => ct.name.toLowerCase().trim() === data.name!.toLowerCase().trim())) {
    throw new Error("A content type with this name already exists.");
  }

  const status = data.status || "active";
  const ref = await addDoc(collection(db, "contentTypes"), {
    name: data.name.trim(),
    slug,
    icon: data.icon || "",
    color: data.color || data.themeColor || "",
    themeColor: data.themeColor || data.color || "",
    categoryId: data.categoryId || "",
    status,
    enabled: status === "active",
    displayOrder: data.displayOrder ?? data.order ?? existing.length + 1,
    order: data.displayOrder ?? data.order ?? existing.length + 1,
    createdBy: data.createdBy || "webmaster",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateCustomContentType(id: string, data: Partial<ContentTypeItem>): Promise<void> {
  const updates: Record<string, any> = { ...data, updatedAt: serverTimestamp() };
  if (data.name) {
    updates.name = data.name.trim();
    if (!data.slug) updates.slug = slugify(data.name);
  }
  if (data.status) {
    updates.enabled = data.status === "active";
  }
  if (data.displayOrder !== undefined) {
    updates.order = data.displayOrder;
  }
  await updateDoc(doc(db, "contentTypes", id), updates);
}

export async function deleteCustomContentType(id: string): Promise<void> {
  await deleteDoc(doc(db, "contentTypes", id));
}

// ─── Languages ─────────────────────────────────────────────────────────────────

export async function getCustomLanguages(onlyActive = false): Promise<LanguageItem[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return [];
    const snap = await getDocs(query(collection(db, "languages"), limit(500)));
    let list: LanguageItem[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: data.name || "",
        slug: data.slug || slugify(data.name || ""),
        code: data.code || "",
        icon: data.icon || "",
        color: data.color || data.themeColor || "",
        themeColor: data.themeColor || data.color || "",
        status: data.status || (data.enabled === false ? "disabled" : "active"),
        enabled: data.enabled !== false && data.status !== "disabled",
        displayOrder: data.displayOrder ?? data.order ?? 0,
        order: data.order ?? data.displayOrder ?? 0,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
        createdBy: data.createdBy,
        updatedBy: data.updatedBy,
      } as LanguageItem;
    });

    if (list.length === 0) {
      list = DEFAULT_LANGUAGES;
    }

    if (onlyActive) {
      list = list.filter((l) => l.status === "active" && l.enabled !== false);
    }

    return list.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
  } catch {
    return [];
  }
}

export async function createCustomLanguage(data: Partial<LanguageItem>): Promise<string> {
  if (!data.name?.trim()) throw new Error("Language name is required");
  const slug = data.slug?.trim() || slugify(data.name);

  const existing = await getCustomLanguages();
  if (existing.some((l) => l.name.toLowerCase().trim() === data.name!.toLowerCase().trim())) {
    throw new Error("A language with this name already exists.");
  }

  const status = data.status || "active";
  const ref = await addDoc(collection(db, "languages"), {
    name: data.name.trim(),
    slug,
    code: data.code || "",
    icon: data.icon || "",
    color: data.color || data.themeColor || "",
    themeColor: data.themeColor || data.color || "",
    status,
    enabled: status === "active",
    displayOrder: data.displayOrder ?? data.order ?? existing.length + 1,
    order: data.displayOrder ?? data.order ?? existing.length + 1,
    createdBy: data.createdBy || "webmaster",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateCustomLanguage(id: string, data: Partial<LanguageItem>): Promise<void> {
  const updates: Record<string, any> = { ...data, updatedAt: serverTimestamp() };
  if (data.name) {
    updates.name = data.name.trim();
    if (!data.slug) updates.slug = slugify(data.name);
  }
  if (data.status) {
    updates.enabled = data.status === "active";
  }
  if (data.displayOrder !== undefined) {
    updates.order = data.displayOrder;
  }
  await updateDoc(doc(db, "languages", id), updates);
}

export async function deleteCustomLanguage(id: string): Promise<void> {
  await deleteDoc(doc(db, "languages", id));
}

// ─── Taxonomy Usage Check & Safe Reassignment Delete ──────────────────────────

export async function checkTaxonomyUsage(
  type: "category" | "platform" | "contentType" | "language",
  identifier: string,
  name?: string
): Promise<{ count: number; sampleGroups: { id: string; name: string }[] }> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return { count: 0, sampleGroups: [] };
    let snap;
    if (type === "category") {
      snap = await getDocs(query(collection(db, "groups"), limit(500)));
    } else if (type === "platform") {
      const target = (name || identifier).trim();
      snap = target
        ? await getDocs(query(collection(db, "groups"), where("platform", "==", target), limit(500)))
        : await getDocs(query(collection(db, "groups"), limit(500)));
    } else if (type === "contentType") {
      const target = (name || identifier).trim();
      snap = target
        ? await getDocs(query(collection(db, "groups"), where("contentType", "==", target), limit(500)))
        : await getDocs(query(collection(db, "groups"), limit(500)));
    } else {
      const target = (name || identifier).trim();
      snap = target
        ? await getDocs(query(collection(db, "groups"), where("language", "==", target), limit(500)))
        : await getDocs(query(collection(db, "groups"), limit(500)));
    }
    const searchTarget = (name || identifier).toLowerCase().trim();
    const idTarget = identifier.toLowerCase().trim();

    const matchedGroups = snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as Group))
      .filter((g) => {
        if (type === "category") {
          return (
            (g.categoryId && g.categoryId.toLowerCase().trim() === idTarget) ||
            (g.categoryName && g.categoryName.toLowerCase().trim() === searchTarget)
          );
        }
        if (type === "platform") {
          return g.platform && g.platform.toLowerCase().trim() === searchTarget;
        }
        if (type === "contentType") {
          return g.contentType && g.contentType.toLowerCase().trim() === searchTarget;
        }
        if (type === "language") {
          return g.language && g.language.toLowerCase().trim() === searchTarget;
        }
        return false;
      });

    return {
      count: matchedGroups.length,
      sampleGroups: matchedGroups.slice(0, 5).map((g) => ({ id: g.id, name: g.name })),
    };
  } catch (err) {
    console.warn("Error checking taxonomy usage:", err);
    return { count: 0, sampleGroups: [] };
  }
}

export async function reassignTaxonomyAndDelete(
  type: "category" | "platform" | "contentType" | "language",
  oldIdentifier: string,
  newItem: { id?: string; name: string },
  docIdToDelete: string,
  oldName?: string
): Promise<void> {
  if (!db) return;
  const snap = await getDocs(query(collection(db, "groups"), limit(500)));
  const oldSearch = (oldName || oldIdentifier).toLowerCase().trim();
  const oldId = oldIdentifier.toLowerCase().trim();

  const matchingDocs = snap.docs.filter((d) => {
    const g = d.data();
    if (type === "category") {
      return (
        (g.categoryId && g.categoryId.toLowerCase().trim() === oldId) ||
        (g.categoryName && g.categoryName.toLowerCase().trim() === oldSearch)
      );
    }
    if (type === "platform") {
      return g.platform && g.platform.toLowerCase().trim() === oldSearch;
    }
    if (type === "contentType") {
      return g.contentType && g.contentType.toLowerCase().trim() === oldSearch;
    }
    if (type === "language") {
      return g.language && g.language.toLowerCase().trim() === oldSearch;
    }
    return false;
  });

  // Reassign groups
  await Promise.all(
    matchingDocs.map((docSnap) => {
      const updates: Record<string, any> = { updatedAt: serverTimestamp() };
      if (type === "category") {
        updates.categoryId = newItem.id || "";
        updates.categoryName = newItem.name;
      } else if (type === "platform") {
        updates.platform = newItem.name;
      } else if (type === "contentType") {
        updates.contentType = newItem.name;
      } else if (type === "language") {
        updates.language = newItem.name;
      }
      return updateDoc(docSnap.ref, updates);
    })
  );

  // Delete taxonomy doc
  const collectionName =
    type === "category" ? "categories" : type === "platform" ? "platforms" : type === "contentType" ? "contentTypes" : "languages";
  await deleteDoc(doc(db, collectionName, docIdToDelete));
}

// ─── Taxonomy Audit & Migration Helper ─────────────────────────────────────────

export async function auditAndMigrateTaxonomies(): Promise<{ updated: number }> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return { updated: 0 };
    let updatedCount = 0;

    const platSnap = await getDocs(query(collection(db, "platforms"), limit(500)));
    for (const d of platSnap.docs) {
      const data = d.data();
      const name = (data.name || "").trim();
      const slug = (data.slug || "").trim().toLowerCase();

      // Check if Signal was misclassified
      if (name.toLowerCase() === "signal" || slug === "signal") {
        if (data.icon !== "signal" || data.themeColor !== "#3A76F0" || data.color !== "#3A76F0") {
          await updateDoc(d.ref, {
            icon: "signal",
            themeColor: "#3A76F0",
            color: "#3A76F0",
            badgeColor: "bg-[#3A76F0]/10 text-[#3A76F0] border-[#3A76F0]/20",
            invitePattern: "^https?:\\/\\/(signal\\.group|signal\\.me)\\/.+",
            helpText: "Enter Signal Group invite link (signal.group/...)",
            updatedAt: serverTimestamp(),
          });
          updatedCount++;
        }
      }
      // Check if Snapchat was misclassified
      else if (name.toLowerCase().includes("snapchat") || slug.includes("snapchat")) {
        if (data.icon !== "snapchat" || data.themeColor !== "#FFFC00") {
          await updateDoc(d.ref, {
            icon: "snapchat",
            themeColor: "#FFFC00",
            color: "#FFFC00",
            badgeColor: "bg-[#FFFC00]/10 text-[#111111] border-[#FFFC00]/30",
            invitePattern: "^https?:\\/\\/(www\\.)?(snapchat\\.com|add\\.snapchat\\.com)\\/.+",
            helpText: "Enter Snapchat Group link",
            updatedAt: serverTimestamp(),
          });
          updatedCount++;
        }
      }
      // Check if WhatsApp was misclassified
      else if (name.toLowerCase().includes("whatsapp") || slug.includes("whatsapp")) {
        if (data.icon !== "whatsapp" || data.themeColor !== "#25D366") {
          await updateDoc(d.ref, {
            icon: "whatsapp",
            themeColor: "#25D366",
            color: "#25D366",
            updatedAt: serverTimestamp(),
          });
          updatedCount++;
        }
      }
      // Check if Telegram was misclassified
      else if (name.toLowerCase().includes("telegram") || slug.includes("telegram")) {
        if (data.icon !== "telegram" || data.themeColor !== "#229ED9") {
          await updateDoc(d.ref, {
            icon: "telegram",
            themeColor: "#229ED9",
            color: "#229ED9",
            updatedAt: serverTimestamp(),
          });
          updatedCount++;
        }
      }
    }

    return { updated: updatedCount };
  } catch (err) {
    console.error("[AUDIT ERROR] Exception in auditAndMigrateTaxonomies:", err);
    return { updated: 0 };
  }
}

// ─── Default Taxonomy Seeding Helper ──────────────────────────────────────────

let seedingPromise: Promise<{ categories: number; platforms: number; contentTypes: number; languages: number }> | null = null;

export async function seedDefaultTaxonomies(): Promise<{ categories: number; platforms: number; contentTypes: number; languages: number }> {
  if (seedingPromise) {
    return seedingPromise;
  }

  seedingPromise = (async () => {
    try {
      if (!db || typeof db !== "object" || !("app" in db)) {
        console.warn("[SEED ERROR] Firestore db is not initialized.");
        return { categories: 0, platforms: 0, contentTypes: 0, languages: 0 };
      }

      const isWebmaster = await isCurrentUserWebmaster();
      if (!isWebmaster) {
        return { categories: 0, platforms: 0, contentTypes: 0, languages: 0 };
      }

      let catsAdded = 0;
      let platsAdded = 0;
      let ctsAdded = 0;
      let langsAdded = 0;

      // 1. Categories (27 Defaults)
      const defaultCategories = [
        { name: "Technology", icon: "Cpu", themeColor: "#3B82F6" },
        { name: "Education", icon: "GraduationCap", themeColor: "#8B5CF6" },
        { name: "Jobs", icon: "Briefcase", themeColor: "#F59E0B" },
        { name: "Business", icon: "Building2", themeColor: "#10B981" },
        { name: "News", icon: "Newspaper", themeColor: "#EF4444" },
        { name: "Entertainment", icon: "Film", themeColor: "#EC4899" },
        { name: "Gaming", icon: "Gamepad2", themeColor: "#6366F1" },
        { name: "Sports", icon: "Trophy", themeColor: "#22C55E" },
        { name: "Shopping", icon: "ShoppingBag", themeColor: "#F43F5E" },
        { name: "Travel", icon: "Compass", themeColor: "#14B8A6" },
        { name: "Health", icon: "Heart", themeColor: "#10B981" },
        { name: "Food", icon: "Utensils", themeColor: "#F97316" },
        { name: "Finance", icon: "Wallet", themeColor: "#0EA5E9" },
        { name: "Real Estate", icon: "Home", themeColor: "#8B5CF6" },
        { name: "Room Rent", icon: "Key", themeColor: "#06B6D4" },
        { name: "Buy & Sell", icon: "Tag", themeColor: "#F59E0B" },
        { name: "Government", icon: "Landmark", themeColor: "#2563EB" },
        { name: "Local Community", icon: "Users", themeColor: "#14B8A6" },
        { name: "Religious", icon: "Sparkles", themeColor: "#7C3AED" },
        { name: "Social", icon: "MessageSquare", themeColor: "#EC4899" },
        { name: "Agriculture", icon: "Sprout", themeColor: "#65A30D" },
        { name: "Automobile", icon: "Car", themeColor: "#475569" },
        { name: "Movies", icon: "Clapperboard", themeColor: "#DC2626" },
        { name: "Music", icon: "Music", themeColor: "#A855F7" },
        { name: "Books", icon: "BookOpen", themeColor: "#0891B2" },
        { name: "Events", icon: "Calendar", themeColor: "#EA580C" },
        { name: "Other", icon: "Folder", themeColor: "#64748B" },
      ];

      const catSnap = await getDocs(query(collection(db, "categories"), limit(500)));
      const existingCatIds = new Set(catSnap.docs.map((d) => d.id.toLowerCase()));
      const existingCatSlugs = new Set(catSnap.docs.map((d) => (d.data().slug || "").toLowerCase()));
      const existingCatNames = new Set(catSnap.docs.map((d) => (d.data().name || "").toLowerCase().trim()));

      let catIndex = 1;
      for (const item of defaultCategories) {
        const docId = slugify(item.name);
        const lowerDocId = docId.toLowerCase();
        const lowerName = item.name.toLowerCase().trim();

        if (!existingCatIds.has(lowerDocId) && !existingCatSlugs.has(lowerDocId) && !existingCatNames.has(lowerName)) {
          try {
            await setDoc(doc(db, "categories", docId), {
              id: docId,
              name: item.name,
              slug: docId,
              icon: item.icon,
              themeColor: item.themeColor,
              color: item.themeColor,
              displayOrder: catIndex,
              order: catIndex,
              status: "active",
              enabled: true,
              groupCount: 0,
              createdBy: "system",
              updatedBy: "system",
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            catsAdded++;
          } catch (err) {
            console.error(`[SEED ERROR] Failed to write Category "${item.name}":`, err);
          }
        }
        catIndex++;
      }

      // 2. Platforms (12 Defaults)
      const defaultPlatforms = [
        { name: "WhatsApp", icon: "whatsapp", themeColor: "#25D366", badgeColor: "bg-[#25D366]/10 text-[#25D366] border-[#25D366]/20", invitePattern: "^https?:\\/\\/(chat\\.whatsapp\\.com|wa\\.me|whatsapp\\.com\\/channel)\\/.+", helpText: "Enter WhatsApp Group or Channel invite link (chat.whatsapp.com or wa.me)", errorText: "Invalid WhatsApp link" },
        { name: "Telegram", icon: "telegram", themeColor: "#229ED9", badgeColor: "bg-[#229ED9]/10 text-[#229ED9] border-[#229ED9]/20", invitePattern: "^https?:\\/\\/(t\\.me|telegram\\.me)\\/.+", helpText: "Enter Telegram Group or Channel link (t.me/...)", errorText: "Invalid Telegram link" },
        { name: "Discord", icon: "discord", themeColor: "#5865F2", badgeColor: "bg-[#5865F2]/10 text-[#5865F2] border-[#5865F2]/20", invitePattern: "^https?:\\/\\/(discord\\.gg|discord\\.com\\/invite)\\/.+", helpText: "Enter Discord server invite link (discord.gg/...)", errorText: "Invalid Discord link" },
        { name: "Facebook Groups", icon: "facebook", themeColor: "#1877F2", badgeColor: "bg-[#1877F2]/10 text-[#1877F2] border-[#1877F2]/20", invitePattern: "^https?:\\/\\/(facebook\\.com|fb\\.com)\\/.+", helpText: "Enter Facebook Group URL", errorText: "Invalid Facebook URL" },
        { name: "Instagram Broadcast", icon: "instagram", themeColor: "#E4405F", badgeColor: "bg-[#E4405F]/10 text-[#E4405F] border-[#E4405F]/20", invitePattern: "^https?:\\/\\/(instagram\\.com|ig\\.me)\\/.+", helpText: "Enter Instagram Broadcast channel link", errorText: "Invalid Instagram URL" },
        { name: "X Communities", icon: "x", themeColor: "#111111", badgeColor: "bg-[#111111]/10 text-[#111111] border-[#111111]/20", invitePattern: "^https?:\\/\\/(x\\.com|twitter\\.com)\\/.+", helpText: "Enter X Community link", errorText: "Invalid X URL" },
        { name: "LinkedIn Groups", icon: "linkedin", themeColor: "#0A66C2", badgeColor: "bg-[#0A66C2]/10 text-[#0A66C2] border-[#0A66C2]/20", invitePattern: "^https?:\\/\\/(linkedin\\.com)\\/.+", helpText: "Enter LinkedIn Group link", errorText: "Invalid LinkedIn URL" },
        { name: "YouTube Channels", icon: "youtube", themeColor: "#FF0000", badgeColor: "bg-[#FF0000]/10 text-[#FF0000] border-[#FF0000]/20", invitePattern: "^https?:\\/\\/(youtube\\.com|youtu\\.be)\\/.+", helpText: "Enter YouTube Channel link", errorText: "Invalid YouTube URL" },
        { name: "Reddit", icon: "reddit", themeColor: "#FF4500", badgeColor: "bg-[#FF4500]/10 text-[#FF4500] border-[#FF4500]/20", invitePattern: "^https?:\\/\\/(reddit\\.com|r\\.ddit)\\/.+", helpText: "Enter Subreddit link (reddit.com/r/...)", errorText: "Invalid Reddit URL" },
        { name: "Signal", icon: "signal", themeColor: "#3A76F0", badgeColor: "bg-[#3A76F0]/10 text-[#3A76F0] border-[#3A76F0]/20", invitePattern: "^https?:\\/\\/(signal\\.group|signal\\.me)\\/.+", helpText: "Enter Signal Group invite link (signal.group/...)", errorText: "Invalid Signal link" },
        { name: "Snapchat Groups", icon: "snapchat", themeColor: "#FFFC00", badgeColor: "bg-[#FFFC00]/10 text-[#111111] border-[#FFFC00]/30", invitePattern: "^https?:\\/\\/(www\\.)?(snapchat\\.com|add\\.snapchat\\.com)\\/.+", helpText: "Enter Snapchat Group link", errorText: "Invalid Snapchat link" },
        { name: "Slack", icon: "slack", themeColor: "#4A154B", badgeColor: "bg-[#4A154B]/10 text-[#4A154B] border-[#4A154B]/20", invitePattern: "^https?:\\/\\/(join\\.slack\\.com|app\\.slack\\.com)\\/.+", helpText: "Enter Slack Workspace link", errorText: "Invalid Slack link" },
      ];

      const platSnap = await getDocs(query(collection(db, "platforms"), limit(500)));
      const existingPlatIds = new Set(platSnap.docs.map((d) => d.id.toLowerCase()));
      const existingPlatSlugs = new Set(platSnap.docs.map((d) => (d.data().slug || "").toLowerCase()));
      const existingPlatNames = new Set(platSnap.docs.map((d) => (d.data().name || "").toLowerCase().trim()));

      let platIndex = 1;
      for (const item of defaultPlatforms) {
        const docId = slugify(item.name);
        const lowerDocId = docId.toLowerCase();
        const lowerName = item.name.toLowerCase().trim();

        if (!existingPlatIds.has(lowerDocId) && !existingPlatSlugs.has(lowerDocId) && !existingPlatNames.has(lowerName)) {
          try {
            await setDoc(doc(db, "platforms", docId), {
              id: docId,
              name: item.name,
              slug: docId,
              icon: item.icon,
              themeColor: item.themeColor,
              color: item.themeColor,
              badgeColor: item.badgeColor,
              invitePattern: item.invitePattern,
              helpText: item.helpText,
              errorText: item.errorText,
              displayOrder: platIndex,
              order: platIndex,
              status: "active",
              enabled: true,
              createdBy: "system",
              updatedBy: "system",
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            platsAdded++;
          } catch (err) {
            console.error(`[SEED ERROR] Failed to write Platform "${item.name}":`, err);
          }
        }
        platIndex++;
      }

      // 3. Content Types (12 Defaults)
      const defaultContentTypes = [
        { name: "General Discussion", icon: "MessageCircle", themeColor: "#3b82f6" },
        { name: "News & Updates", icon: "Bell", themeColor: "#ef4444" },
        { name: "Help & Support", icon: "HelpCircle", themeColor: "#10b981" },
        { name: "Learning", icon: "BookOpen", themeColor: "#8b5cf6" },
        { name: "Jobs", icon: "Briefcase", themeColor: "#f59e0b" },
        { name: "Business", icon: "Building", themeColor: "#059669" },
        { name: "Buy & Sell", icon: "Tag", themeColor: "#d97706" },
        { name: "Room Rent", icon: "Home", themeColor: "#7c3aed" },
        { name: "Events", icon: "Calendar", themeColor: "#ea580c" },
        { name: "Announcements", icon: "Megaphone", themeColor: "#ec4899" },
        { name: "Q&A", icon: "MessageSquareCode", themeColor: "#0284c7" },
        { name: "Community Chat", icon: "Users", themeColor: "#06b6d4" },
      ];

      const ctSnap = await getDocs(query(collection(db, "contentTypes"), limit(500)));
      const existingCtIds = new Set(ctSnap.docs.map((d) => d.id.toLowerCase()));
      const existingCtSlugs = new Set(ctSnap.docs.map((d) => (d.data().slug || "").toLowerCase()));
      const existingCtNames = new Set(ctSnap.docs.map((d) => (d.data().name || "").toLowerCase().trim()));

      let ctIndex = 1;
      for (const item of defaultContentTypes) {
        const docId = slugify(item.name);
        const lowerDocId = docId.toLowerCase();
        const lowerName = item.name.toLowerCase().trim();

        if (!existingCtIds.has(lowerDocId) && !existingCtSlugs.has(lowerDocId) && !existingCtNames.has(lowerName)) {
          try {
            await setDoc(doc(db, "contentTypes", docId), {
              id: docId,
              name: item.name,
              slug: docId,
              icon: item.icon,
              themeColor: item.themeColor,
              color: item.themeColor,
              displayOrder: ctIndex,
              order: ctIndex,
              status: "active",
              enabled: true,
              createdBy: "system",
              updatedBy: "system",
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            ctsAdded++;
          } catch (err) {
            console.error(`[SEED ERROR] Failed to write ContentType "${item.name}":`, err);
          }
        }
        ctIndex++;
      }

      // 4. Languages (15 Defaults)
      const defaultLanguages = [
        { name: "Hindi", code: "hi", icon: "Languages", themeColor: "#f97316" },
        { name: "English", code: "en", icon: "Languages", themeColor: "#3b82f6" },
        { name: "Bengali", code: "bn", icon: "Languages", themeColor: "#10b981" },
        { name: "Telugu", code: "te", icon: "Languages", themeColor: "#8b5cf6" },
        { name: "Marathi", code: "mr", icon: "Languages", themeColor: "#ec4899" },
        { name: "Tamil", code: "ta", icon: "Languages", themeColor: "#f59e0b" },
        { name: "Gujarati", code: "gu", icon: "Languages", themeColor: "#06b6d4" },
        { name: "Kannada", code: "kn", icon: "Languages", themeColor: "#6366f1" },
        { name: "Malayalam", code: "ml", icon: "Languages", themeColor: "#14b8a6" },
        { name: "Punjabi", code: "pa", icon: "Languages", themeColor: "#ef4444" },
        { name: "Odia", code: "or", icon: "Languages", themeColor: "#84cc16" },
        { name: "Assamese", code: "as", icon: "Languages", themeColor: "#a855f7" },
        { name: "Urdu", code: "ur", icon: "Languages", themeColor: "#059669" },
        { name: "Sanskrit", code: "sa", icon: "Languages", themeColor: "#d97706" },
        { name: "Other", code: "other", icon: "Languages", themeColor: "#64748b" },
      ];

      const langSnap = await getDocs(query(collection(db, "languages"), limit(500)));
      const existingLangIds = new Set(langSnap.docs.map((d) => d.id.toLowerCase()));
      const existingLangSlugs = new Set(langSnap.docs.map((d) => (d.data().slug || "").toLowerCase()));
      const existingLangNames = new Set(langSnap.docs.map((d) => (d.data().name || "").toLowerCase().trim()));

      let langIndex = 1;
      for (const item of defaultLanguages) {
        const docId = slugify(item.name);
        const lowerDocId = docId.toLowerCase();
        const lowerName = item.name.toLowerCase().trim();

        if (!existingLangIds.has(lowerDocId) && !existingLangSlugs.has(lowerDocId) && !existingLangNames.has(lowerName)) {
          try {
            await setDoc(doc(db, "languages", docId), {
              id: docId,
              name: item.name,
              code: item.code,
              slug: docId,
              icon: item.icon,
              themeColor: item.themeColor,
              color: item.themeColor,
              displayOrder: langIndex,
              order: langIndex,
              status: "active",
              enabled: true,
              createdBy: "system",
              updatedBy: "system",
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            langsAdded++;
          } catch (err) {
            console.error(`[SEED ERROR] Failed to write Language "${item.name}":`, err);
          }
        }
        langIndex++;
      }

      // Audit existing platforms & taxonomies to repair any corrupted records
      await auditAndMigrateTaxonomies();

      return { categories: catsAdded, platforms: platsAdded, contentTypes: ctsAdded, languages: langsAdded };
    } catch (err) {
      console.error("[SEED CRITICAL ERROR] Exception during seedDefaultTaxonomies:", err);
      return { categories: 0, platforms: 0, contentTypes: 0, languages: 0 };
    } finally {
      seedingPromise = null;
    }
  })();

  return seedingPromise;
}

// ─── Broadcasts & Admin Notifications ──────────────────────────────────────────

export async function broadcastAnnouncement(title: string, message: string): Promise<void> {
  const users = await getAllUsers();
  await Promise.all(
    users.map((u) =>
      addDoc(collection(db, "notifications"), {
        userId: u.uid,
        title,
        message,
        type: "system",
        read: false,
        createdAt: serverTimestamp(),
      })
    )
  );
}

export async function sendUserNotification(
  userId: string,
  title: string,
  message: string,
  type: "approval" | "rejection" | "report" | "system" = "system",
  groupId?: string
): Promise<void> {
  await addDoc(collection(db, "notifications"), {
    userId,
    title,
    message,
    type,
    groupId: groupId || "",
    read: false,
    createdAt: serverTimestamp(),
  });
}

export async function getAllNotificationsAdmin(): Promise<Notification[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return [];
    const snap = await getDocs(query(collection(db, "notifications"), limit(250)));
    const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Notification));
    return docs.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch {
    return [];
  }
}

export async function deleteNotificationAdmin(id: string): Promise<void> {
  await deleteDoc(doc(db, "notifications", id));
}

// Legacy settings/staticPages and settings/seo writers removed: managed exclusively via CMS Pages & settings/site API

// ─── Analytics & Comprehensive Admin Stats ───────────────────────────────────

export interface AdminNavBadgeCounts {
  pendingGroups: number;
  pendingReports: number;
  unreadContacts: number;
  pendingDeletions: number;
}

const ADMIN_STATS_CACHE_TTL_MS = 45_000;
let cachedNavBadges: { data: AdminNavBadgeCounts; expiresAt: number } | null = null;
let inFlightNavBadges: Promise<AdminNavBadgeCounts> | null = null;

let cachedAdminStats: { data: Awaited<ReturnType<typeof computeAdminStats>>; expiresAt: number } | null = null;
let inFlightAdminStats: Promise<Awaited<ReturnType<typeof computeAdminStats>>> | null = null;

export function invalidateAdminStatsCache(): void {
  cachedNavBadges = null;
  cachedAdminStats = null;
  emitAdminStatsInvalidated();
}

export async function getAdminNavBadgeCounts(forceRefresh = false): Promise<AdminNavBadgeCounts> {
  const now = Date.now();
  if (!forceRefresh && cachedNavBadges && cachedNavBadges.expiresAt > now) {
    return cachedNavBadges.data;
  }
  if (!forceRefresh && inFlightNavBadges) {
    return inFlightNavBadges;
  }

  const run = (async (): Promise<AdminNavBadgeCounts> => {
    const [pendingGroupsSnap, pendingReportsSnap, unreadContactsSnap, pendingDeletionsSnap] =
      await Promise.all([
        getCountFromServer(query(collection(db, "groups"), where("status", "==", "pending"))).catch(() => null),
        getCountFromServer(query(collection(db, "reports"), where("status", "==", "pending"))).catch(() => null),
        getCountFromServer(query(collection(db, "contacts"), where("status", "==", "unread"))).catch(() => null),
        getCountFromServer(query(collection(db, "deletionRequests"), where("status", "==", "pending"))).catch(() => null),
      ]);

    const counts: AdminNavBadgeCounts = {
      pendingGroups: pendingGroupsSnap?.data()?.count ?? 0,
      pendingReports: pendingReportsSnap?.data()?.count ?? 0,
      unreadContacts: unreadContactsSnap?.data()?.count ?? 0,
      pendingDeletions: pendingDeletionsSnap?.data()?.count ?? 0,
    };

    cachedNavBadges = {
      data: counts,
      expiresAt: Date.now() + ADMIN_STATS_CACHE_TTL_MS,
    };
    return counts;
  })().finally(() => {
    inFlightNavBadges = null;
  });

  inFlightNavBadges = run;
  return run;
}

const ADMIN_LOC_AGG_SESSION_KEY = "lc_admin_loc_counts_v1";

async function getSessionLocationCounts(forceRefresh = false): Promise<{
  totalDistricts: number;
  totalCities: number;
}> {
  if (!forceRefresh && typeof window !== "undefined" && window.sessionStorage) {
    try {
      const raw = sessionStorage.getItem(ADMIN_LOC_AGG_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          typeof parsed?.totalDistricts === "number" &&
          typeof parsed?.totalCities === "number"
        ) {
          return parsed;
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  const [districtsCountSnap, citiesCountSnap] = await Promise.all([
    getCountFromServer(collection(db, "districts")).catch(() => null),
    getCountFromServer(collection(db, "cities")).catch(() => null),
  ]);

  const rawDistricts = districtsCountSnap?.data()?.count ?? 0;
  const result = {
    totalDistricts: Math.max(0, rawDistricts),
    totalCities: Math.max(0, citiesCountSnap?.data()?.count ?? 0),
  };

  if (typeof window !== "undefined" && window.sessionStorage) {
    try {
      sessionStorage.setItem(ADMIN_LOC_AGG_SESSION_KEY, JSON.stringify(result));
    } catch {
      // ignore
    }
  }
  return result;
}

async function computeAdminStats(forceRefresh = false) {
  const [
    groupsSnap,
    totalGroupsCountSnap,
    pendingGroupsCountSnap,
    approvedGroupsCountSnap,
    rejectedGroupsCountSnap,
    usersCountSnap,
    categoriesCountSnap,
    platformsCountSnap,
    languagesCountSnap,
    statesCountSnap,
    locAggCounts,
    totalReportsCountSnap,
    pendingReportsCountSnap,
    unreadContactsCountSnap,
    totalComplaintsCountSnap,
    pendingComplaintsCountSnap,
    favoritesCountSnap,
    deletionsCountSnap,
    visitorStatsSnap,
  ] = await Promise.all([
    getDocs(query(collection(db, "groups"), limit(1000))),
    getCountFromServer(collection(db, "groups")).catch(() => null),
    getCountFromServer(query(collection(db, "groups"), where("status", "==", "pending"))).catch(() => null),
    getCountFromServer(query(collection(db, "groups"), where("status", "==", "approved"))).catch(() => null),
    getCountFromServer(query(collection(db, "groups"), where("status", "==", "rejected"))).catch(() => null),
    getCountFromServer(collection(db, "users")).catch(() => null),
    getCountFromServer(collection(db, "categories")).catch(() => null),
    getCountFromServer(collection(db, "platforms")).catch(() => null),
    getCountFromServer(collection(db, "languages")).catch(() => null),
    getCountFromServer(collection(db, "states")).catch(() => null),
    getSessionLocationCounts(forceRefresh),
    getCountFromServer(collection(db, "reports")).catch(() => null),
    getCountFromServer(query(collection(db, "reports"), where("status", "==", "pending"))).catch(() => null),
    getCountFromServer(query(collection(db, "contacts"), where("status", "==", "unread"))).catch(() => null),
    getCountFromServer(collection(db, "complaints")).catch(() => null),
    getCountFromServer(query(collection(db, "complaints"), where("status", "==", "pending"))).catch(() => null),
    getCountFromServer(collection(db, "favorites")).catch(() => null),
    getCountFromServer(query(collection(db, "deletionRequests"), where("status", "==", "pending"))).catch(() => null),
    getDocs(query(collection(db, "visitor_stats"), limit(500))).catch(() => ({ docs: [] } as any)),
  ]);

  const groups = groupsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Group));

  const pending = pendingGroupsCountSnap?.data()?.count ?? groups.filter((g) => g.status === "pending").length;
  const approved = approvedGroupsCountSnap?.data()?.count ?? groups.filter((g) => g.status === "approved").length;
  const rejected = rejectedGroupsCountSnap?.data()?.count ?? groups.filter((g) => g.status === "rejected").length;
  const totalGroups = totalGroupsCountSnap?.data()?.count ?? groups.length;
  const featured = groups.filter((g) => g.featured).length;
  const hidden = groups.filter((g) => g.hidden).length;
  const activeLinks = groups.filter((g) => !g.linkStatus || g.linkStatus.toLowerCase() === "active").length;
  const inactiveLinks = groups.filter((g) => g.linkStatus && g.linkStatus.toLowerCase() === "inactive").length;

  // Platform & Category Breakdown
  const platformCounts: Record<string, number> = {};
  const categoryCounts: Record<string, number> = {};
  const stateCounts: Record<string, number> = {};
  const districtCounts: Record<string, number> = {};
  const cityCounts: Record<string, number> = {};
  const languageCounts: Record<string, number> = {};

  groups.forEach((g) => {
    if (g.platform) platformCounts[g.platform] = (platformCounts[g.platform] || 0) + 1;
    if (g.categoryName) categoryCounts[g.categoryName] = (categoryCounts[g.categoryName] || 0) + 1;
    if (g.state) stateCounts[g.state] = (stateCounts[g.state] || 0) + 1;
    if (g.district) districtCounts[g.district] = (districtCounts[g.district] || 0) + 1;
    if (g.city) cityCounts[g.city] = (cityCounts[g.city] || 0) + 1;
    if (g.language) languageCounts[g.language] = (languageCounts[g.language] || 0) + 1;
  });

  const totalJoins = groups.reduce((sum, g) => sum + (g.joinCount || 0), 0);
  const totalViews = groups.reduce((sum, g) => sum + (g.viewsCount || 0), 0);

  // Top list sorted helpers
  const topPlatforms = Object.entries(platformCounts).sort((a, b) => b[1] - a[1]);
  const topCategories = Object.entries(categoryCounts).sort((a, b) => b[1] - a[1]);
  const topStates = Object.entries(stateCounts).sort((a, b) => b[1] - a[1]);
  const topDistricts = Object.entries(districtCounts).sort((a, b) => b[1] - a[1]);
  const topCities = Object.entries(cityCounts).sort((a, b) => b[1] - a[1]);
  const topLanguages = Object.entries(languageCounts).sort((a, b) => b[1] - a[1]);

  const mostViewedGroups = [...groups]
    .filter((g) => (g.viewsCount || 0) > 0)
    .sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0))
    .slice(0, 5);
  const mostJoinedGroups = [...groups]
    .filter((g) => (g.joinCount || 0) > 0)
    .sort((a, b) => (b.joinCount || 0) - (a.joinCount || 0))
    .slice(0, 5);

  const totalReports = totalReportsCountSnap?.data()?.count ?? 0;
  const pendingReports = pendingReportsCountSnap?.data()?.count ?? 0;
  const unreadContacts = unreadContactsCountSnap?.data()?.count ?? 0;
  const totalComplaints = totalComplaintsCountSnap?.data()?.count ?? 0;
  const pendingComplaints = pendingComplaintsCountSnap?.data()?.count ?? 0;
  const pendingDeletions = deletionsCountSnap?.data()?.count ?? 0;

  const realVisitorHits = visitorStatsSnap.docs.reduce(
    (sum: number, d: any) => sum + (Number(d.data()?.count) || 0),
    0
  );
  const totalVisitors = Math.max(0, realVisitorHits);

  const rawCategoriesCount = categoriesCountSnap?.data()?.count ?? 0;
  const rawPlatformsCount = platformsCountSnap?.data()?.count ?? 0;
  const rawLanguagesCount = languagesCountSnap?.data()?.count ?? 0;
  const rawStatesCount = statesCountSnap?.data()?.count ?? 0;

  cachedNavBadges = {
    data: {
      pendingGroups: pending,
      pendingReports,
      unreadContacts,
      pendingDeletions,
    },
    expiresAt: Date.now() + ADMIN_STATS_CACHE_TTL_MS,
  };

  return {
    totalVisitors,
    totalUsers: usersCountSnap?.data()?.count ?? 0,
    totalGroups,
    pendingGroups: pending,
    approvedGroups: approved,
    rejectedGroups: rejected,
    featuredGroups: featured,
    hiddenGroups: hidden,
    activeLinks,
    inactiveLinks,
    totalCategories: Math.max(0, rawCategoriesCount),
    totalPlatforms: Math.max(0, rawPlatformsCount),
    totalLanguages: Math.max(0, rawLanguagesCount),
    totalStates: Math.max(0, rawStatesCount),
    totalDistricts: locAggCounts.totalDistricts,
    totalCities: locAggCounts.totalCities,
    totalFavorites: favoritesCountSnap?.data()?.count ?? 0,
    totalReports,
    pendingReports,
    totalComplaints,
    pendingComplaints,
    unreadContacts,
    pendingDeletions,
    platformCounts,
    totalJoins,
    totalViews,
    topPlatforms,
    topCategories,
    topStates,
    topDistricts,
    topCities,
    topLanguages,
    mostViewedGroups,
    mostJoinedGroups,
    recentGroups: groups.slice(0, 5),
  };
}

export async function getAdminStats(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedAdminStats && cachedAdminStats.expiresAt > now) {
    return cachedAdminStats.data;
  }
  if (!forceRefresh && inFlightAdminStats) {
    return inFlightAdminStats;
  }

  const run = computeAdminStats(forceRefresh)
    .then((stats) => {
      cachedAdminStats = {
        data: stats,
        expiresAt: Date.now() + ADMIN_STATS_CACHE_TTL_MS,
      };
      return stats;
    })
    .finally(() => {
      inFlightAdminStats = null;
    });

  inFlightAdminStats = run;
  return run;
}

// ─── Webmaster Site Settings ───────────────────────────────────────────────────

const SITE_SETTINGS_CACHE_TTL_MS = 30_000;
let siteSettingsEpoch = 0;
let cachedSiteSettingsDoc: { data: SiteSettings; expiresAt: number; epoch: number } | null = null;
let inFlightSiteSettingsDoc: { promise: Promise<SiteSettings>; epoch: number } | null = null;

export function invalidateSiteSettingsDocCache(): void {
  siteSettingsEpoch += 1;
  cachedSiteSettingsDoc = null;
  inFlightSiteSettingsDoc = null;
}

if (typeof window !== "undefined") {
  window.addEventListener("lc-site-settings-updated", () => {
    invalidateSiteSettingsDocCache();
  });
}

export async function getSiteSettings(forceRefresh = false): Promise<SiteSettings> {
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedSiteSettingsDoc &&
    cachedSiteSettingsDoc.epoch === siteSettingsEpoch &&
    cachedSiteSettingsDoc.expiresAt > now
  ) {
    return cachedSiteSettingsDoc.data;
  }
  if (!forceRefresh && inFlightSiteSettingsDoc && inFlightSiteSettingsDoc.epoch === siteSettingsEpoch) {
    return inFlightSiteSettingsDoc.promise;
  }

  const requestEpoch = siteSettingsEpoch;
  const run = (async (): Promise<SiteSettings> => {
    try {
      const snap = await getDoc(doc(db, "settings", "site"));
      const normalized = snap.exists()
        ? normalizeSiteSettings(snap.data() as Partial<SiteSettings>)
        : DEFAULT_SITE_SETTINGS;
      if (siteSettingsEpoch === requestEpoch) {
        cachedSiteSettingsDoc = {
          data: normalized,
          epoch: requestEpoch,
          expiresAt: Date.now() + SITE_SETTINGS_CACHE_TTL_MS,
        };
      }
      return normalized;
    } catch (err) {
      console.warn("Error reading site settings from Firestore:", err);
      if (cachedSiteSettingsDoc?.data) {
        return cachedSiteSettingsDoc.data;
      }
      if (typeof window !== "undefined") {
        try {
          const rawCached = window.localStorage.getItem("lc_cached_site_settings");
          if (rawCached) {
            return normalizeSiteSettings(JSON.parse(rawCached) as Partial<SiteSettings>);
          }
        } catch {}
      }
      return DEFAULT_SITE_SETTINGS;
    } finally {
      if (inFlightSiteSettingsDoc?.epoch === requestEpoch) {
        inFlightSiteSettingsDoc = null;
      }
    }
  })();

  inFlightSiteSettingsDoc = { promise: run, epoch: requestEpoch };
  return run;
}

// ─── Website-Wide Announcements ───────────────────────────────────────────────

export async function getAnnouncements(onlyActive = false, throwOnError = false): Promise<Announcement[]> {
  try {
    const coll = collection(db, "announcements");
    let snap;
    if (onlyActive) {
      const q = query(coll, where("enabled", "==", true), limit(100));
      snap = await getDocs(q);
    } else {
      snap = await getDocs(query(coll, limit(100)));
    }

    const now = Date.now();
    const items: Announcement[] = [];

    snap.forEach((d) => {
      const data = d.data();
      const item: Announcement = {
        id: d.id,
        title: data.title || "",
        message: data.message || "",
        type: data.type || "announcement",
        displayMode: data.displayMode || "banner",
        priority: typeof data.priority === "number" ? data.priority : 10,
        enabled: data.enabled !== false,
        dismissible: data.dismissible !== false,
        actionLabel: data.actionLabel || undefined,
        actionUrl: data.actionUrl || undefined,
        startAt: data.startAt || null,
        endAt: data.endAt || null,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
        createdBy: data.createdBy,
        updatedBy: data.updatedBy,
      };

      if (onlyActive) {
        if (!item.enabled) return;
        if (item.startAt) {
          const startTime = new Date(item.startAt).getTime();
          if (!isNaN(startTime) && startTime > now) return;
        }
        if (item.endAt) {
          const endTime = new Date(item.endAt).getTime();
          if (!isNaN(endTime) && endTime < now) return;
        }
      }

      items.push(item);
    });

    items.sort((a, b) => {
      if (b.priority !== a.priority) {
        return b.priority - a.priority;
      }
      const timeA = a.startAt ? new Date(a.startAt).getTime() : (a.createdAt?.toMillis?.() || 0);
      const timeB = b.startAt ? new Date(b.startAt).getTime() : (b.createdAt?.toMillis?.() || 0);
      if (timeB !== timeA) {
        return timeB - timeA;
      }
      return a.id.localeCompare(b.id);
    });

    return items;
  } catch (err) {
    console.warn("[Firestore] Error fetching announcements:", err);
    if (throwOnError) throw err;
    return [];
  }
}

export function subscribeActiveAnnouncements(
  callback: (items: Announcement[]) => void
): () => void {
  let unsubscribed = false;
  let apiFallbackAttempted = false;

  const fallbackFromApi = () => {
    if (apiFallbackAttempted || unsubscribed || typeof fetch !== "function") {
      if (!unsubscribed) callback([]);
      return;
    }
    apiFallbackAttempted = true;
    fetch("/api/announcements")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (unsubscribed) return;
        if (Array.isArray(data?.announcements)) {
          callback(data.announcements as Announcement[]);
        } else {
          callback([]);
        }
      })
      .catch(() => {
        if (!unsubscribed) callback([]);
      });
  };

  try {
    const coll = collection(db, "announcements");
    const q = query(coll, where("enabled", "==", true), limit(50));

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        if (unsubscribed) return;
        const now = Date.now();
        const items: Announcement[] = [];

        snap.forEach((d) => {
          const data = d.data();
          const item: Announcement = {
            id: d.id,
            title: data.title || "",
            message: data.message || "",
            type: data.type || "announcement",
            displayMode: data.displayMode || "banner",
            priority: typeof data.priority === "number" ? data.priority : 10,
            enabled: data.enabled !== false,
            dismissible: data.dismissible !== false,
            actionLabel: data.actionLabel || undefined,
            actionUrl: data.actionUrl || undefined,
            startAt: data.startAt || null,
            endAt: data.endAt || null,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            createdBy: data.createdBy,
            updatedBy: data.updatedBy,
          };

          if (item.startAt) {
            const startTime = new Date(item.startAt).getTime();
            if (!isNaN(startTime) && startTime > now) return;
          }
          if (item.endAt) {
            const endTime = new Date(item.endAt).getTime();
            if (!isNaN(endTime) && endTime < now) return;
          }

          items.push(item);
        });

        items.sort((a, b) => {
          if (b.priority !== a.priority) {
            return b.priority - a.priority;
          }
          const timeA = a.startAt ? new Date(a.startAt).getTime() : (a.createdAt?.toMillis?.() || 0);
          const timeB = b.startAt ? new Date(b.startAt).getTime() : (b.createdAt?.toMillis?.() || 0);
          if (timeB !== timeA) {
            return timeB - timeA;
          }
          return a.id.localeCompare(b.id);
        });

        callback(items);
      },
      (error) => {
        console.warn("[Firestore] Realtime active announcements subscription error:", error);
        fallbackFromApi();
      }
    );

    return () => {
      unsubscribed = true;
      unsubscribe();
    };
  } catch (err) {
    console.warn("[Firestore] Failed to establish active announcements listener:", err);
    fallbackFromApi();
    return () => {
      unsubscribed = true;
    };
  }
}

// Announcements mutations are routed exclusively through /api/admin/announcements

// ─── Audit Log Helper ─────────────────────────────────────────────────────────

export async function logAuditEvent(
  action: string,
  details: string,
  adminEmail: string = "",
  adminUid: string = ""
): Promise<void> {
  try {
    const resolvedUid = adminUid || auth?.currentUser?.uid || "";
    const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
    await addDoc(collection(db, "audit_logs"), {
      action,
      details,
      adminEmail: resolvedEmail,
      adminUid: resolvedUid,
      actorEmail: resolvedEmail,
      actorUid: resolvedUid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn("Error logging audit event:", err);
  }
}

export async function getAuditLogs(limitCount = 50): Promise<import("./types").AuditLog[]> {
  try {
    const q = query(collection(db, "audit_logs"), orderBy("createdAt", "desc"), limit(limitCount));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...data,
        createdAt: data.createdAt || data.timestamp,
      } as import("./types").AuditLog;
    });
  } catch {
    try {
      const snap = await getDocs(query(collection(db, "audit_logs"), limit(Math.max(limitCount, 200))));
      const docs = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ...data,
          createdAt: data.createdAt || data.timestamp,
        } as import("./types").AuditLog;
      });
      return docs
        .sort((a: any, b: any) => {
          const toMs = (v: any) =>
            typeof v?.toMillis === "function" ? v.toMillis() : v ? new Date(v).getTime() || 0 : 0;
          return toMs(b.createdAt) - toMs(a.createdAt);
        })
        .slice(0, limitCount);
    } catch (err) {
      console.warn("Error fetching audit logs:", err);
      return [];
    }
  }
}

// ─── Email Change History & Notifications ──────────────────────────────────────

export async function logEmailChangeHistory(record: Omit<import("./types").EmailChangeRecord, "id">): Promise<string> {
  try {
    const docRef = await addDoc(collection(db, `users/${record.uid}/email_history`), {
      ...record,
      changedOn: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    console.warn("Error logging email change history:", err);
    return "";
  }
}

export async function getUserEmailHistory(uid: string): Promise<import("./types").EmailChangeRecord[]> {
  try {
    const q = query(collection(db, `users/${uid}/email_history`), orderBy("changedOn", "desc"), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() } as import("./types").EmailChangeRecord));
  } catch (err) {
    console.warn("Error getting user email history:", err);
    return [];
  }
}

export async function updateEmailHistoryStatus(uid: string, newEmail: string, status: "verified" | "cancelled"): Promise<void> {
  try {
    const q = query(
      collection(db, `users/${uid}/email_history`),
      where("newEmail", "==", newEmail.trim().toLowerCase()),
      where("status", "==", "pending"),
      limit(20)
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      await updateDoc(d.ref, {
        status,
        verificationTime: status === "verified" ? serverTimestamp() : null,
      });
    }
  } catch (err) {
    console.warn("Error updating email history status:", err);
  }
}

export async function createUserNotification(
  userId: string,
  title: string,
  message: string,
  type: "approval" | "rejection" | "report" | "system" = "system"
): Promise<void> {
  try {
    await addDoc(collection(db, "notifications"), {
      userId,
      title,
      message,
      type,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn("Error creating user notification:", err);
  }
}

// ─── FAQ Management ──────────────────────────────────────────────────────────

export async function getFAQs(): Promise<import("./types").FAQItem[]> {
  try {
    const snap = await getDocs(query(collection(db, "faqs"), limit(200)));
    const faqs = snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as import("./types").FAQItem))
      .filter((f) => f.enabled !== false && f.status !== "draft");
    return faqs.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  } catch (err) {
    console.warn("Error getting FAQs:", err);
    return [];
  }
}

// ─── Help Center Management ───────────────────────────────────────────────────

export async function getHelpArticles(): Promise<import("./types").HelpArticle[]> {
  try {
    const snap = await getDocs(query(collection(db, "help_articles"), limit(200)));
    const articles = snap.docs
      .map((d) => ({ id: d.id, ...d.data() } as import("./types").HelpArticle))
      .filter((a) => a.enabled !== false && a.status !== "draft");
    return articles.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  } catch (err) {
    console.warn("Error getting help articles:", err);
    return [];
  }
}

// ─── Search Analytics ─────────────────────────────────────────────────────────

export async function logSearchQuery(keyword: string, filters?: { category?: string; platform?: string; language?: string; location?: string }): Promise<void> {
  if (!keyword || keyword.trim().length < 2) return;
  try {
    const cleanKey = keyword.trim().toLowerCase().slice(0, 60);
    // Secure server-authoritative ingestion endpoint
    await fetch("/api/telemetry/search-query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        keyword: cleanKey,
        category: filters?.category,
        platform: filters?.platform,
        language: filters?.language,
        location: filters?.location,
      }),
    });
  } catch (err) {
    // Non-fatal analytics telemetry: silently handle to prevent disrupting public search flows
  }
}

export async function getSearchAnalytics(): Promise<import("./types").SearchAnalytics[]> {
  const q = query(collection(db, "search_logs"), orderBy("count", "desc"), limit(20));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as import("./types").SearchAnalytics));
}

// ─── Visitor Traffic Logging ─────────────────────────────────────────────────

export async function logVisitorHit(): Promise<void> {
  try {
    if (isAdminTelemetryRoute()) return;

    const today = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
    const dayKey = `lc_vhit_${today}`;
    const sessionKey = "lc_session_visit_recorded";

    if (typeof window !== "undefined" && window.sessionStorage) {
      if (sessionStorage.getItem(sessionKey) || sessionStorage.getItem(dayKey)) {
        return;
      }
    }

    // Skip signed-in Webmaster sessions so admin verification does not inflate public Visits
    if (await isCurrentUserWebmaster()) {
      return;
    }

    if (typeof window !== "undefined" && window.sessionStorage) {
      sessionStorage.setItem(sessionKey, "1");
      sessionStorage.setItem(dayKey, "1");
    }

    const res = await fetch("/api/telemetry/visitor-hit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });

    if (!res.ok && typeof window !== "undefined" && window.sessionStorage) {
      sessionStorage.removeItem(sessionKey);
      sessionStorage.removeItem(dayKey);
    }
  } catch {
    // Non-fatal telemetry: prevent network or server errors from bubbling up to user console
  }
}

// ─── Location Management System (States, Districts, Cities) ───────────────────

export interface SeedLocationsResult {
  statesAdded: number;
  districtsAdded: number;
  skipped: number;
  errors: number;
  success: boolean;
  message: string;
}

let locationSeedingPromise: Promise<SeedLocationsResult> | null = null;

function touchLocationsSyncMarker(): void {
  invalidateLocationSessionCache();
  try {
    if (db && typeof db === "object" && "app" in db) {
      setDoc(
        doc(db, "settings", "locations_meta"),
        { updatedAt: serverTimestamp() },
        { merge: true }
      ).catch(() => {});
    }
  } catch {}
}

/**
 * Idempotently seeds default India locations (28 States + 8 UTs + all official districts) into Firestore.
 * Only inserts missing records; never overwrites existing Webmaster edits.
 * Restricted to authenticated Webmasters to prevent permission errors.
 */
export async function seedDefaultLocations(): Promise<SeedLocationsResult> {
  if (locationSeedingPromise) {
    return locationSeedingPromise;
  }

  locationSeedingPromise = (async () => {
    const isWebmaster = await isCurrentUserWebmaster();
    if (!isWebmaster) {
      return {
        statesAdded: 0,
        districtsAdded: 0,
        skipped: 0,
        errors: 0,
        success: true,
        message: "Location records are read-only for this session.",
      };
    }

    let statesAdded = 0;
    let districtsAdded = 0;
    let skipped = 0;
    let errors = 0;

    const UT_NAMES = new Set([
      "Andaman and Nicobar Islands",
      "Chandigarh",
      "Dadra and Nagar Haveli and Daman and Diu",
      "Delhi",
      "Jammu and Kashmir",
      "Ladakh",
      "Lakshadweep",
      "Puducherry",
    ]);

    try {
      const statesSnap = await getDocs(query(collection(db, "states"), limit(100)));
      const existingStateIds = new Set(statesSnap.docs.map((d) => d.id));

      const districtsSnap = await getDocs(query(collection(db, "districts"), limit(1500)));
      const existingDistrictIds = new Set(districtsSnap.docs.map((d) => d.id));

      let batch = writeBatch(db);
      let count = 0;
      let batchNumber = 1;

      const commitBatchIfNeeded = async (force = false) => {
        if ((count >= 400 || force) && count > 0) {
          await batch.commit();
          batchNumber++;
          batch = writeBatch(db);
          count = 0;
        }
      };

      let stateOrder = 0;
      for (const st of INDIA_STATES) {
        stateOrder++;
        const stateId = st.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-");
        const isUT = UT_NAMES.has(st.name);

        // 1. Seed State if missing
        if (!existingStateIds.has(stateId)) {
          const stateRef = doc(db, "states", stateId);
          batch.set(stateRef, {
            id: stateId,
            name: st.name.trim(),
            slug: stateId,
            type: isUT ? "ut" : "state",
            country: "India",
            enabled: true,
            status: "active",
            displayOrder: stateOrder,
            createdBy: "system",
            updatedBy: "system",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          count++;
          statesAdded++;
          existingStateIds.add(stateId);
          await commitBatchIfNeeded();
        } else {
          skipped++;
        }

        // 2. Seed Districts if missing
        let districtOrder = 0;
        for (const distName of st.districts) {
          districtOrder++;
          const distId = `${st.name}-${distName}`.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-");
          if (!existingDistrictIds.has(distId)) {
            const distRef = doc(db, "districts", distId);
            batch.set(distRef, {
              id: distId,
              stateId: stateId,
              stateName: st.name.trim(),
              name: distName.trim(),
              slug: distName.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-"),
              country: "India",
              enabled: true,
              status: "active",
              displayOrder: districtOrder,
              createdBy: "system",
              updatedBy: "system",
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            count++;
            districtsAdded++;
            existingDistrictIds.add(distId);
            await commitBatchIfNeeded();
          } else {
            skipped++;
          }
        }
      }

      if (count > 0) {
        await commitBatchIfNeeded(true);
      }

      if (statesAdded > 0 || districtsAdded > 0) {
        touchLocationsSyncMarker();
      }

      return {
        statesAdded,
        districtsAdded,
        skipped,
        errors: 0,
        success: true,
        message:
          statesAdded > 0 || districtsAdded > 0
            ? `Successfully added ${statesAdded} states/UTs and ${districtsAdded} districts.`
            : "India location database is already synchronized.",
      };
    } catch (err: any) {
      if (err?.code === "permission-denied" || err?.message?.includes("permissions")) {
        console.warn("[LOCATION SEED NOTICE] Insufficient permissions to write locations to Firestore. Skipping.");
        return {
          statesAdded,
          districtsAdded,
          skipped,
          errors: 0,
          success: true,
          message: "Location records are read-only for this session.",
        };
      }
      console.error("[LOCATION SEED ERROR]", err);
      return {
        statesAdded,
        districtsAdded,
        skipped,
        errors: 1,
        success: false,
        message: err?.message || "Error seeding default locations to Firestore.",
      };
    } finally {
      locationSeedingPromise = null;
    }
  })();

  return locationSeedingPromise;
}

/**
 * Fetch all States from Firestore 'states' collection.
 * Uses DEFAULT_LOCATION_STATES fallback if Firestore returns empty.
 */
export async function getAllLocationStates(includeDisabled = false): Promise<LocationState[]> {
  try {
    const snap = await getDocs(query(collection(db, "states"), limit(100)));
    if (snap.empty) {
      return includeDisabled
        ? DEFAULT_LOCATION_STATES
        : DEFAULT_LOCATION_STATES.filter((s) => s.enabled !== false && s.status !== "disabled");
    }

    const items: LocationState[] = [];
    snap.forEach((d) => {
      const data = d.data();
      const isEnabled = data.enabled !== false && data.status !== "disabled";
      items.push({
        id: d.id,
        ...data,
        enabled: isEnabled,
        status: data.status || (isEnabled ? "active" : "disabled"),
      } as LocationState);
    });

    items.sort((a, b) => {
      if ((a.displayOrder ?? 0) !== (b.displayOrder ?? 0)) {
        return (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
      }
      return a.name.localeCompare(b.name);
    });
    return includeDisabled ? items : items.filter((s) => s.enabled !== false && s.status !== "disabled");
  } catch (err) {
    console.warn("Error fetching states from Firestore:", err);
    return includeDisabled
      ? DEFAULT_LOCATION_STATES
      : DEFAULT_LOCATION_STATES.filter((s) => s.enabled !== false && s.status !== "disabled");
  }
}

/**
 * Fetch Districts for a given State from Firestore 'districts' collection.
 * Uses static in-memory fallback without attempting unauthorized writes.
 */
export async function getDistrictsForStateFirestore(
  stateName: string,
  includeDisabled = false
): Promise<LocationDistrict[]> {
  if (!stateName) return [];
  try {
    const q = query(collection(db, "districts"), where("stateName", "==", stateName), limit(500));
    const snap = await getDocs(q);

    if (snap.empty) {
      const stateObj = INDIA_STATES.find((s) => s.name.toLowerCase().trim() === stateName.toLowerCase().trim());
      if (stateObj) {
        const defaultDistricts: LocationDistrict[] = stateObj.districts.map((distName, idx) => ({
          id: `${stateName}-${distName}`.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-"),
          stateName: stateObj.name,
          name: distName.trim(),
          slug: distName.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-"),
          country: "India",
          enabled: true,
          status: "active",
          displayOrder: idx + 1,
        }));
        return includeDisabled
          ? defaultDistricts
          : defaultDistricts.filter((d) => d.enabled !== false && d.status !== "disabled");
      }
      return [];
    }

    const items: LocationDistrict[] = [];
    snap.forEach((d) => {
      const data = d.data();
      const isEnabled = data.enabled !== false && data.status !== "disabled";
      items.push({
        id: d.id,
        ...data,
        enabled: isEnabled,
        status: data.status || (isEnabled ? "active" : "disabled"),
      } as LocationDistrict);
    });

    items.sort((a, b) => a.name.localeCompare(b.name));
    return includeDisabled ? items : items.filter((d) => d.enabled !== false && d.status !== "disabled");
  } catch (err) {
    console.warn("Error fetching districts from Firestore:", err);
    const stateObj = INDIA_STATES.find((s) => s.name.toLowerCase().trim() === stateName.toLowerCase().trim());
    if (!stateObj) return [];
    const defaultDistricts: LocationDistrict[] = stateObj.districts.map((d, idx) => ({
      id: `${stateName}-${d}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      stateName: stateObj.name,
      name: d.trim(),
      slug: d.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      country: "India",
      enabled: true,
      status: "active",
      displayOrder: idx + 1,
    }));
    return includeDisabled
      ? defaultDistricts
      : defaultDistricts.filter((d) => d.enabled !== false && d.status !== "disabled");
  }
}

/**
 * Fetch Cities for a given State/District from Firestore 'cities' collection.
 */
export async function getCitiesForLocationFirestore(
  stateName: string,
  districtName?: string,
  includeDisabled = false
): Promise<LocationCity[]> {
  if (!stateName) return [];
  try {
    let q = query(collection(db, "cities"), where("stateName", "==", stateName), limit(1000));
    if (districtName) {
      q = query(collection(db, "cities"), where("stateName", "==", stateName), where("districtName", "==", districtName), limit(500));
    }
    const snap = await getDocs(q);
    const items: LocationCity[] = [];
    snap.forEach((d) => {
      const data = d.data();
      const isEnabled = data.enabled !== false && data.status !== "disabled";
      items.push({
        id: d.id,
        ...data,
        enabled: isEnabled,
        status: data.status || (isEnabled ? "active" : "disabled"),
      } as LocationCity);
    });
    items.sort((a, b) => a.name.localeCompare(b.name));
    return includeDisabled ? items : items.filter((c) => c.enabled !== false && c.status !== "disabled");
  } catch (err) {
    console.warn("Error fetching cities from Firestore:", err);
    return [];
  }
}

/**
 * Check how many active groups use a location (State, District, or City).
 */
export async function getGroupsCountForLocation(
  stateName?: string,
  districtName?: string,
  cityName?: string
): Promise<number> {
  try {
    const constraints: any[] = [];
    if (stateName) constraints.push(where("state", "==", stateName));
    if (districtName) constraints.push(where("district", "==", districtName));
    if (cityName) constraints.push(where("city", "==", cityName));

    if (constraints.length === 0) return 0;

    const q = query(collection(db, "groups"), ...constraints);
    const countSnap = await getCountFromServer(q);
    return countSnap.data().count;
  } catch (err) {
    console.warn("Error checking group count for location:", err);
    return 0;
  }
}

// ─── STATE CRUD ───

export async function addStateFirestore(
  name: string,
  adminUid = "",
  adminEmail = ""
): Promise<string> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  const cleanName = name.trim();
  if (!cleanName) throw new Error("State name is required.");
  const id = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const docRef = doc(db, "states", id);
  const existing = await getDoc(docRef);
  if (existing.exists()) {
    throw new Error(`State "${cleanName}" already exists.`);
  }
  await setDoc(docRef, {
    id,
    name: cleanName,
    slug: id,
    country: "India",
    enabled: true,
    status: "active",
    displayOrder: 0,
    createdBy: resolvedUid,
    updatedBy: resolvedUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await logAuditEvent("Location Updated", `Added State "${cleanName}"`, resolvedEmail, resolvedUid);
  invalidateApprovedGroupsCache();
  touchLocationsSyncMarker();
  return id;
}

export async function toggleStateFirestore(
  id: string,
  name: string,
  enabled: boolean,
  adminUid = "",
  adminEmail = ""
): Promise<void> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  const docRef = doc(db, "states", id);
  await updateDoc(docRef, {
    enabled,
    status: enabled ? "active" : "disabled",
    updatedBy: resolvedUid,
    updatedAt: serverTimestamp(),
  });
  await logAuditEvent(
    "Location Updated",
    `${enabled ? "Enabled" : "Disabled"} State "${name}"`,
    resolvedEmail,
    resolvedUid
  );
  invalidateApprovedGroupsCache();
  touchLocationsSyncMarker();
}

export async function updateStateFirestore(
  id: string,
  newName: string,
  enabled: boolean,
  adminUid = "",
  adminEmail = ""
): Promise<void> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  const cleanName = newName.trim();
  if (!cleanName) throw new Error("State name is required.");
  const docRef = doc(db, "states", id);
  const existingSnap = await getDoc(docRef);
  const oldName = existingSnap.exists() ? String(existingSnap.data()?.name || "") : "";
  const newSlug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  await updateDoc(docRef, {
    name: cleanName,
    slug: newSlug,
    enabled,
    status: enabled ? "active" : "disabled",
    updatedBy: resolvedUid,
    updatedAt: serverTimestamp(),
  });

  // Cascade stateName update to child districts and cities when renamed
  if (oldName && oldName !== cleanName) {
    const [distSnap, citySnap] = await Promise.all([
      getDocs(query(collection(db, "districts"), where("stateName", "==", oldName), limit(500))),
      getDocs(query(collection(db, "cities"), where("stateName", "==", oldName), limit(1500))),
    ]);
    const refs = [...distSnap.docs.map((d) => d.ref), ...citySnap.docs.map((c) => c.ref)];
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of refs.slice(i, i + 400)) {
        batch.update(ref, { stateName: cleanName, updatedBy: resolvedUid, updatedAt: serverTimestamp() });
      }
      await batch.commit();
    }
  }

  await logAuditEvent(
    "Location Updated",
    `Updated State "${cleanName}" (enabled: ${enabled})`,
    resolvedEmail,
    resolvedUid
  );
  invalidateApprovedGroupsCache();
  touchLocationsSyncMarker();
}

export async function deleteStateFirestore(
  id: string,
  name: string,
  adminUid = "",
  adminEmail = ""
): Promise<void> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  await deleteDoc(doc(db, "states", id));
  await logAuditEvent("Location Updated", `Deleted State "${name}"`, resolvedEmail, resolvedUid);
  invalidateApprovedGroupsCache();
  touchLocationsSyncMarker();
}

// ─── DISTRICT CRUD ───

export async function addDistrictFirestore(
  stateName: string,
  name: string,
  adminUid = "",
  adminEmail = ""
): Promise<string> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  const cleanName = name.trim();
  const cleanState = stateName.trim();
  if (!cleanState || !cleanName) throw new Error("State and District name are required.");
  const id = `${cleanState}-${cleanName}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const docRef = doc(db, "districts", id);
  const existing = await getDoc(docRef);
  if (existing.exists()) {
    throw new Error(`District "${cleanName}" already exists in "${cleanState}".`);
  }
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const stateId = cleanState.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  await setDoc(docRef, {
    id,
    stateId,
    stateName: cleanState,
    name: cleanName,
    slug,
    country: "India",
    enabled: true,
    status: "active",
    createdBy: resolvedUid,
    updatedBy: resolvedUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await logAuditEvent(
    "Location Updated",
    `Added District "${cleanName}" in State "${cleanState}"`,
    resolvedEmail,
    resolvedUid
  );
  invalidateApprovedGroupsCache();
  touchLocationsSyncMarker();
  return id;
}

export async function toggleDistrictFirestore(
  id: string,
  stateName: string,
  name: string,
  enabled: boolean,
  adminUid = "",
  adminEmail = ""
): Promise<void> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  const docRef = doc(db, "districts", id);
  await updateDoc(docRef, {
    enabled,
    status: enabled ? "active" : "disabled",
    updatedBy: resolvedUid,
    updatedAt: serverTimestamp(),
  });
  await logAuditEvent(
    "Location Updated",
    `${enabled ? "Enabled" : "Disabled"} District "${name}" in "${stateName}"`,
    resolvedEmail,
    resolvedUid
  );
  invalidateApprovedGroupsCache();
  touchLocationsSyncMarker();
}

export async function updateDistrictFirestore(
  id: string,
  newName: string,
  enabled: boolean,
  adminUid = "",
  adminEmail = ""
): Promise<void> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  const cleanName = newName.trim();
  if (!cleanName) throw new Error("District name is required.");
  const docRef = doc(db, "districts", id);
  const existingSnap = await getDoc(docRef);
  const oldName = existingSnap.exists() ? String(existingSnap.data()?.name || "") : "";
  const stateName = existingSnap.exists() ? String(existingSnap.data()?.stateName || "") : "";
  const newSlug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  await updateDoc(docRef, {
    name: cleanName,
    slug: newSlug,
    enabled,
    status: enabled ? "active" : "disabled",
    updatedBy: resolvedUid,
    updatedAt: serverTimestamp(),
  });

  // Cascade districtName update to child cities when renamed
  if (oldName && oldName !== cleanName && stateName) {
    const citySnap = await getDocs(
      query(collection(db, "cities"), where("stateName", "==", stateName), where("districtName", "==", oldName), limit(500))
    );
    for (let i = 0; i < citySnap.docs.length; i += 400) {
      const batch = writeBatch(db);
      for (const d of citySnap.docs.slice(i, i + 400)) {
        batch.update(d.ref, { districtName: cleanName, updatedBy: resolvedUid, updatedAt: serverTimestamp() });
      }
      await batch.commit();
    }
  }

  await logAuditEvent(
    "Location Updated",
    `Updated District "${cleanName}"`,
    resolvedEmail,
    resolvedUid
  );
  invalidateApprovedGroupsCache();
  touchLocationsSyncMarker();
}

export async function deleteDistrictFirestore(
  id: string,
  name: string,
  stateName: string,
  adminUid = "",
  adminEmail = ""
): Promise<void> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  await deleteDoc(doc(db, "districts", id));
  await logAuditEvent(
    "Location Updated",
    `Deleted District "${name}" from "${stateName}"`,
    resolvedEmail,
    resolvedUid
  );
  invalidateApprovedGroupsCache();
  touchLocationsSyncMarker();
}

// ─── CITY CRUD ───

export async function addCityFirestore(
  stateName: string,
  districtName: string,
  name: string,
  adminUid = "",
  adminEmail = ""
): Promise<string> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  const cleanName = name.trim();
  const cleanState = stateName.trim();
  const cleanDistrict = (districtName || "").trim();
  if (!cleanState || !cleanName) throw new Error("State and City name are required.");
  const id = `${cleanState}-${cleanDistrict || "all"}-${cleanName}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const docRef = doc(db, "cities", id);
  const existing = await getDoc(docRef);
  if (existing.exists()) {
    throw new Error(`City "${cleanName}" already exists in "${cleanDistrict || cleanState}".`);
  }
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const stateId = cleanState.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const districtId = cleanDistrict
    ? `${cleanState}-${cleanDistrict}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    : "";
  await setDoc(docRef, {
    id,
    stateId,
    stateName: cleanState,
    districtId,
    districtName: cleanDistrict,
    name: cleanName,
    slug,
    country: "India",
    enabled: true,
    status: "active",
    createdBy: resolvedUid,
    updatedBy: resolvedUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await logAuditEvent(
    "Location Updated",
    `Added City "${cleanName}" in "${cleanDistrict ? `${cleanDistrict}, ` : ""}${cleanState}"`,
    resolvedEmail,
    resolvedUid
  );
  invalidateApprovedGroupsCache();
  touchLocationsSyncMarker();
  return id;
}

export async function toggleCityFirestore(
  id: string,
  name: string,
  enabled: boolean,
  adminUid = "",
  adminEmail = ""
): Promise<void> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  const docRef = doc(db, "cities", id);
  await updateDoc(docRef, {
    enabled,
    status: enabled ? "active" : "disabled",
    updatedBy: resolvedUid,
    updatedAt: serverTimestamp(),
  });
  await logAuditEvent(
    "Location Updated",
    `${enabled ? "Enabled" : "Disabled"} City "${name}"`,
    resolvedEmail,
    resolvedUid
  );
  invalidateApprovedGroupsCache();
  touchLocationsSyncMarker();
}

export async function updateCityFirestore(
  id: string,
  newName: string,
  enabled: boolean,
  adminUid = "",
  adminEmail = "",
  districtName?: string
): Promise<void> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  const cleanName = newName.trim();
  if (!cleanName) throw new Error("City name is required.");
  const docRef = doc(db, "cities", id);
  const newSlug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const updates: Record<string, any> = {
    name: cleanName,
    slug: newSlug,
    enabled,
    status: enabled ? "active" : "disabled",
    updatedBy: resolvedUid,
    updatedAt: serverTimestamp(),
  };
  if (districtName !== undefined) {
    updates.districtName = districtName.trim();
  }
  await updateDoc(docRef, updates);
  await logAuditEvent(
    "Location Updated",
    `Updated City "${cleanName}"`,
    resolvedEmail,
    resolvedUid
  );
  invalidateApprovedGroupsCache();
  touchLocationsSyncMarker();
}

export async function deleteCityFirestore(
  id: string,
  name: string,
  adminUid = "",
  adminEmail = ""
): Promise<void> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  await deleteDoc(doc(db, "cities", id));
  await logAuditEvent("Location Updated", `Deleted City "${name}"`, resolvedEmail, resolvedUid);
  invalidateApprovedGroupsCache();
  touchLocationsSyncMarker();
}

export async function getCityRequestsFirestore(): Promise<CityRequest[]> {
  try {
    const snap = await getDocs(query(collection(db, "cityRequests"), limit(500)));
    const items: CityRequest[] = snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        state: String(data.state || ""),
        district: String(data.district || ""),
        cityName: String(data.cityName || ""),
        normalizedKey: typeof data.normalizedKey === "string" ? data.normalizedKey : undefined,
        requestedBy: String(data.requestedBy || "visitor"),
        requestedByEmail: typeof data.requestedByEmail === "string" ? data.requestedByEmail : "",
        status:
          data.status === "approved" || data.status === "rejected" ? data.status : "pending",
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
        reviewedAt: data.reviewedAt,
        reviewedBy: data.reviewedBy,
        reviewedByEmail: data.reviewedByEmail,
        rejectionReason: data.rejectionReason,
      };
    });
    const order = { pending: 0, approved: 1, rejected: 2 };
    items.sort((a, b) => {
      const diff = order[a.status] - order[b.status];
      if (diff !== 0) return diff;
      const aTs = typeof a.createdAt === "string" ? Date.parse(a.createdAt) || 0 : 0;
      const bTs = typeof b.createdAt === "string" ? Date.parse(b.createdAt) || 0 : 0;
      return bTs - aTs;
    });
    return items;
  } catch (err) {
    console.warn("Failed to load cityRequests:", err);
    return [];
  }
}

export async function approveCityRequestFirestore(
  request: CityRequest,
  adminUid = "",
  adminEmail = ""
): Promise<void> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  try {
    await addCityFirestore(
      request.state,
      request.district,
      request.cityName,
      resolvedUid,
      resolvedEmail
    );
  } catch (err: any) {
    if (!String(err?.message || "").toLowerCase().includes("already exists")) {
      throw err;
    }
    const existingId = `${request.state}-${request.district || "all"}-${request.cityName}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    await toggleCityFirestore(existingId, request.cityName, true, resolvedUid, resolvedEmail).catch(
      () => {}
    );
  }
  const nowIso = new Date().toISOString();
  await updateDoc(doc(db, "cityRequests", request.id), {
    status: "approved",
    reviewedAt: nowIso,
    reviewedBy: resolvedUid,
    reviewedByEmail: resolvedEmail,
    rejectionReason: "",
    updatedAt: nowIso,
  });
  await logAuditEvent(
    "City Request Approved",
    `Approved custom city "${request.cityName}" in "${request.district}, ${request.state}"`,
    resolvedEmail,
    resolvedUid
  );
}

export async function rejectCityRequestFirestore(
  request: CityRequest,
  reason = "",
  adminUid = "",
  adminEmail = ""
): Promise<void> {
  const resolvedUid = adminUid || auth?.currentUser?.uid || "";
  const resolvedEmail = adminEmail || auth?.currentUser?.email || "";
  const nowIso = new Date().toISOString();
  const cleanReason = reason.trim().slice(0, 300);
  await updateDoc(doc(db, "cityRequests", request.id), {
    status: "rejected",
    reviewedAt: nowIso,
    reviewedBy: resolvedUid,
    reviewedByEmail: resolvedEmail,
    rejectionReason: cleanReason,
    updatedAt: nowIso,
  });
  await logAuditEvent(
    "City Request Rejected",
    `Rejected custom city "${request.cityName}" in "${request.district}, ${request.state}"${cleanReason ? `: ${cleanReason}` : ""}`,
    resolvedEmail,
    resolvedUid
  );
}

export async function syncUserPublicPhoneOnGroups(
  uid: string,
  showPhonePublicly: boolean,
  verifiedPhone?: string | null
): Promise<number> {
  if (!uid) return 0;
  const canonical = showPhonePublicly && verifiedPhone ? formatIndianMobileE164(verifiedPhone) || verifiedPhone.trim() : "";
  const [snap, ownSnap] = await Promise.all([
    LEGACY_SUBMITTED_BY_FALLBACK_ENABLED
      ? getDocs(query(collection(db, "groups"), where("submittedBy", "==", uid), limit(500))).catch(() => null)
      : Promise.resolve(null),
    getDocs(query(collection(db, "groupOwnership"), where("submittedBy", "==", uid), limit(500))).catch(() => null),
  ]);
  const groupIds = new Set<string>();
  snap?.docs.forEach((d) => groupIds.add(d.id));
  ownSnap?.docs.forEach((d) => groupIds.add(d.id));
  const ids = Array.from(groupIds);
  if (ids.length === 0) return 0;
  let updated = 0;
  for (let i = 0; i < ids.length; i += 400) {
    const batch = writeBatch(db);
    for (const gId of ids.slice(i, i + 400)) {
      batch.update(doc(db, "groups", gId), {
        publicContactPhone: canonical,
        updatedAt: serverTimestamp(),
      });
      updated++;
    }
    await batch.commit();
  }
  invalidateApprovedGroupsCache();
  return updated;
}

// ─── Transactional Mail Dispatch & /mail_logs Helpers ────────────────────────

export interface AdminTransactionalEmailParams {
  event: TransactionalEmailEvent;
  uid?: string;
  to?: string;
  recipientName?: string;
  groupName?: string;
  reason?: string;
  suspendedUntil?: string | null;
  subject?: string;
  replyMessage?: string;
  announcementTitle?: string;
  announcementMessage?: string;
  idempotencyKey?: string;
}

export async function blockSubmissionEmailAdmin(
  emailOrDomain: string,
  currentBlocked: string[] = []
): Promise<string[]> {
  if (!auth?.currentUser) {
    throw new Error("Webmaster authentication session missing.");
  }
  const normalizedEntry = String(emailOrDomain || "").trim().toLowerCase();
  if (!normalizedEntry) {
    throw new Error("Please provide a valid email address or domain to block.");
  }
  const nextList = normalizeBlockedSubmissionEmails([
    ...normalizeBlockedSubmissionEmails(currentBlocked),
    normalizedEntry,
  ]);

  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch("/api/admin/settings", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ blockedSubmissionEmails: nextList }),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(payload?.error || `Failed to block email (${res.status}).`);
  }
  invalidateSiteSettingsDocCache();
  return nextList;
}

export async function sendAdminTransactionalEmail(
  params: AdminTransactionalEmailParams
): Promise<{ success: boolean; sent: boolean; skipped?: boolean; reason?: string; error?: string }> {
  try {
    if (typeof fetch === "undefined" || !auth?.currentUser) {
      return { success: false, sent: false, skipped: true, reason: "offline_or_unauthenticated" };
    }
    const idToken = await auth.currentUser.getIdToken();
    const res = await fetch("/api/admin/notify-user", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(params),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(data?.success),
      sent: Boolean(data?.sent),
      skipped: Boolean(data?.skipped),
      reason: data?.reason,
      error: data?.error,
    };
  } catch (err: any) {
    return {
      success: false,
      sent: false,
      skipped: false,
      error: err?.message || "Failed to dispatch transactional email",
    };
  }
}

export async function getMailLogsAdmin(maxResults = 150): Promise<MailLog[]> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return [];
    const snap = await getDocs(query(collection(db, "mail_logs"), limit(maxResults)));
    const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() } as MailLog));
    return docs.sort((a, b) => {
      const ta = typeof a.createdAt === "string" ? Date.parse(a.createdAt) || 0 : a.createdAt?.toMillis?.() ?? 0;
      const tb = typeof b.createdAt === "string" ? Date.parse(b.createdAt) || 0 : b.createdAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
  } catch {
    return [];
  }
}

export async function sendContactOrComplaintReply(params: {
  recordType: "contact" | "complaint";
  id: string;
  email: string;
  recipientName: string;
  subject: string;
  replyMessage: string;
  nextStatus?: string;
}): Promise<{ emailResult: { sent: boolean; skipped?: boolean; reason?: string; error?: string }; inAppSent: boolean }> {
  const cleanReply = params.replyMessage.trim();
  if (cleanReply.length < 5) {
    throw new Error("Please write a reply of at least 5 characters.");
  }

  let matchedUid: string | undefined;
  let inAppSent = false;

  if (params.email) {
    const userMatch = await getUserProfileByEmail(params.email).catch(() => null);
    if (userMatch?.uid) {
      matchedUid = userMatch.uid;
      try {
        await createUserNotification(
          userMatch.uid,
          `Reply: ${params.subject || "Your Inquiry"}`,
          cleanReply,
          "system"
        );
        inAppSent = true;
      } catch {}
    }
  }

  if (params.recordType === "contact") {
    await updateDoc(doc(db, "contacts", params.id), {
      status: params.nextStatus || "replied",
      replyMessage: cleanReply,
      repliedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    const resolvedNextStatus = (params.nextStatus as Complaint["status"]) || "resolved";
    const complaintUpdates: Record<string, any> = {
      status: resolvedNextStatus,
      responseMessage: cleanReply,
      respondedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (isComplaintTerminalStatus(resolvedNextStatus)) {
      complaintUpdates.resolvedAt = serverTimestamp();
    }
    await updateDoc(doc(db, "complaints", params.id), complaintUpdates);
  }

  const emailResult = await sendAdminTransactionalEmail({
    event: "contact_reply",
    uid: matchedUid,
    to: params.email,
    recipientName: params.recipientName,
    subject: params.subject,
    replyMessage: cleanReply,
  });

  await logAuditEvent(
    params.recordType === "contact" ? "Contact Reply Sent" : "Complaint Response Sent",
    `Responded to ${params.recordType} record ${params.id} (${params.email})`
  );

  return { emailResult, inAppSent };
}

export interface AdminMailStatusResponse {
  success: boolean;
  provider: "resend" | "mailjet" | "off";
  configured: boolean;
  quotaSettings: {
    resendDailyCap: number;
    resendMonthlyCap: number;
    mailjetDailyCap: number;
    mailjetMonthlyCap: number;
    safetyReservePercent: number;
  };
  usage: {
    resend: { dailyCount: number; dailyCap: number; monthlyCount: number; monthlyCap: number };
    mailjet: { dailyCount: number; dailyCap: number; monthlyCount: number; monthlyCap: number };
  };
  testEmailsToday: number;
  testEmailsDailyLimit: number;
  queueCount: number;
  recentLogs: MailLog[];
  webhooks?: Record<MailWebhookProvider, ProviderWebhookStatus>;
  providerHealth?: {
    state: "healthy" | "provider_blocked";
    provider: "resend" | "mailjet" | "off";
    reason: string;
    since: string | null;
    updatedAt: string;
  } | null;
  timestamp?: string;
}

export async function fetchAdminMailStatus(): Promise<AdminMailStatusResponse> {
  if (!auth?.currentUser) {
    throw new Error("Webmaster authentication session missing.");
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch("/api/admin/mail/status", {
    method: "GET",
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Failed to load email status (${res.status}).`);
  }
  return data as AdminMailStatusResponse;
}

export async function fetchAdminMailEvents(mailLogId: string): Promise<MailWebhookEventRecord[]> {
  if (!auth?.currentUser) {
    throw new Error("Webmaster authentication session missing.");
  }
  const cleanId = String(mailLogId || "").trim();
  if (!cleanId) {
    throw new Error("Valid mail log ID is required.");
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch(`/api/admin/mail/events?mailLogId=${encodeURIComponent(cleanId)}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Failed to load mail event timeline (${res.status}).`);
  }
  return Array.isArray(data.events) ? (data.events as MailWebhookEventRecord[]) : [];
}

export async function fetchAdminMailSuppressions(): Promise<MailSuppressionRecord[]> {
  if (!auth?.currentUser) {
    throw new Error("Webmaster authentication session missing.");
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch("/api/admin/mail/suppressions", {
    method: "GET",
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Failed to load email suppressions (${res.status}).`);
  }
  return Array.isArray(data.suppressions) ? (data.suppressions as MailSuppressionRecord[]) : [];
}

export async function deleteAdminMailSuppression(emailHash: string): Promise<void> {
  if (!auth?.currentUser) {
    throw new Error("Webmaster authentication session missing.");
  }
  const cleanHash = String(emailHash || "").trim().toLowerCase();
  if (!cleanHash) {
    throw new Error("Valid suppression hash is required.");
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch(`/api/admin/mail/suppressions?hash=${encodeURIComponent(cleanHash)}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Failed to remove email suppression (${res.status}).`);
  }
}

export async function sendAdminTestEmail(templateKey?: string): Promise<{
  success: boolean;
  dailySent: number;
  dailyLimit: number;
  error?: string;
  result?: any;
}> {
  if (!auth?.currentUser) {
    throw new Error("Webmaster authentication session missing.");
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch("/api/admin/mail/test", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(templateKey ? { templateKey } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return {
      success: false,
      dailySent: Number(data?.dailySent || 0),
      dailyLimit: Number(data?.dailyLimit || 3),
      error: data?.error || `Test email failed (${res.status}).`,
      result: data?.result,
    };
  }
  return {
    success: Boolean(data?.success),
    dailySent: Number(data?.dailySent || 0),
    dailyLimit: Number(data?.dailyLimit || 3),
    result: data?.result,
  };
}

export interface ManagedEmailTemplateDto {
  key: string;
  name: string;
  tone: string;
  requiredVars: string[];
  defaultSubject: string;
  defaultBody: string;
  enabled: boolean;
  subject: string;
  body: string;
  isCustomized?: boolean;
  updatedAt?: string;
  updatedBy?: string;
  updatedByEmail?: string;
}

export interface AdminEmailTemplatesResponse {
  success: boolean;
  templates: ManagedEmailTemplateDto[];
  brand: {
    siteName: string;
    siteTagline: string;
    supportEmail: string;
    appUrl: string;
  };
  variables: string[];
}

export async function fetchAdminEmailTemplates(): Promise<AdminEmailTemplatesResponse> {
  if (!auth?.currentUser) {
    throw new Error("Webmaster authentication session missing.");
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch("/api/admin/email-templates", {
    method: "GET",
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || `Failed to load email templates (${res.status}).`);
  }
  return data as AdminEmailTemplatesResponse;
}

export async function saveAdminEmailTemplate(payload: {
  key: string;
  subject?: string;
  body?: string;
  enabled?: boolean;
}): Promise<{
  success: boolean;
  error?: string;
  errors?: string[];
  template?: ManagedEmailTemplateDto;
}> {
  if (!auth?.currentUser) {
    throw new Error("Webmaster authentication session missing.");
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch("/api/admin/email-templates", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    return {
      success: false,
      error: data?.error || `Failed to save template (${res.status}).`,
      errors: Array.isArray(data?.errors) ? data.errors : undefined,
    };
  }
  return {
    success: true,
    template: data.template,
  };
}

export async function resetAdminEmailTemplate(key: string): Promise<{
  success: boolean;
  error?: string;
  template?: ManagedEmailTemplateDto;
}> {
  if (!auth?.currentUser) {
    throw new Error("Webmaster authentication session missing.");
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch(`/api/admin/email-templates?key=${encodeURIComponent(key)}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    return {
      success: false,
      error: data?.error || `Failed to reset template (${res.status}).`,
    };
  }
  return {
    success: true,
    template: data.template,
  };
}

export async function retryAdminMailLog(mailLogId?: string): Promise<{
  success: boolean;
  mode?: "single" | "queue";
  processed?: number;
  sent?: number;
  queued?: number;
  failed?: number;
  error?: string;
  result?: any;
}> {
  if (!auth?.currentUser) {
    throw new Error("Webmaster authentication session missing.");
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch("/api/admin/mail/retry", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(mailLogId ? { mailLogId } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return {
      success: false,
      error: data?.error || `Retry request failed (${res.status}).`,
      result: data?.result,
    };
  }
  return {
    success: Boolean(data?.success),
    mode: data?.mode,
    processed: data?.processed,
    sent: data?.sent,
    queued: data?.queued,
    failed: data?.failed,
    result: data?.result,
  };
}

// ─── Role-Scoped Group Detail & Ownership Migration (P2) ──────────────────────

export interface GroupOwnershipMetadata {
  groupId: string;
  submittedBy: string;
  submittedByName: string;
  submittedByEmail: string;
  submitterType: "visitor" | "user";
}

export interface GroupDetailByRoleResult {
  group: Group | null;
  viewerRole: "public" | "owner" | "webmaster";
  isOwner: boolean;
  restricted?: boolean;
  ownership?: GroupOwnershipMetadata | null;
}

export async function getUserOwnsGroup(groupId: string, uid: string): Promise<boolean> {
  if (!groupId || !uid || !db || typeof db !== "object" || !("app" in db)) return false;
  try {
    const ownSnap = await getDoc(doc(db, "groupOwnership", groupId));
    if (ownSnap.exists()) {
      const d = ownSnap.data() || {};
      const ownerUid = String(d.submittedBy || d.ownerUid || "").trim();
      if (ownerUid && ownerUid !== "deleted") return ownerUid === uid;
    }
  } catch {
    // permission-denied or missing
  }
  return false;
}

export async function getGroupOwnershipForWebmaster(
  groupId: string
): Promise<GroupOwnershipMetadata | null> {
  if (!groupId || !db || typeof db !== "object" || !("app" in db)) return null;
  try {
    const ownSnap = await getDoc(doc(db, "groupOwnership", groupId));
    if (!ownSnap.exists()) return null;
    const d = ownSnap.data() || {};
    const submittedBy = String(d.submittedBy || d.ownerUid || "").trim();
    return {
      groupId,
      submittedBy: submittedBy === "deleted" ? "" : submittedBy,
      submittedByName: String(d.submittedByName || "").trim(),
      submittedByEmail: String(d.submittedByEmail || "").trim(),
      submitterType: d.submitterType === "visitor" || !submittedBy ? "visitor" : "user",
    };
  } catch {
    return null;
  }
}

export async function fetchGroupDetailByRole(
  groupId: string,
  opts?: { isWebmasterHint?: boolean; currentUid?: string | null; signal?: AbortSignal }
): Promise<GroupDetailByRoleResult> {
  const headers: Record<string, string> = {};
  if (auth?.currentUser) {
    const token = await auth.currentUser.getIdToken().catch(() => "");
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  try {
    const res = await fetch(`/api/groups/detail?id=${encodeURIComponent(groupId)}`, {
      method: "GET",
      headers,
      signal: opts?.signal,
    });
    if (res.status === 404) {
      return { group: null, viewerRole: "public", isOwner: false };
    }
    if (res.status === 403) {
      return { group: null, viewerRole: "public", isOwner: false, restricted: true };
    }
    if (res.ok) {
      const data = await res.json();
      if (data?.success && data.group) {
        const g = sanitizePublicGroup(data.group as Group);
        const viewerRole =
          data.viewerRole === "webmaster" || data.viewerRole === "owner" ? data.viewerRole : "public";
        return {
          group: g,
          viewerRole,
          isOwner: Boolean(data.isOwner),
          ownership: viewerRole === "webmaster" ? (data.ownership as GroupOwnershipMetadata) || null : null,
        };
      }
    }
    if (res.status !== 503 && res.status !== 404) {
      throw new Error(`Group detail request failed (${res.status}).`);
    }
  } catch (err: any) {
    if (err?.name === "AbortError") throw err;
    // Fallback to direct Firestore read when server endpoint is unavailable in minimal local dev
  }

  const group = await getGroupById(groupId);
  if (!group) {
    return { group: null, viewerRole: "public", isOwner: false };
  }
  const uid = opts?.currentUid || auth?.currentUser?.uid || "";
  const isWm = Boolean(opts?.isWebmasterHint);
  const isOwner = uid ? await getUserOwnsGroup(groupId, uid) : false;
  const ownership = isWm ? await getGroupOwnershipForWebmaster(groupId) : null;
  return {
    group,
    viewerRole: isWm ? "webmaster" : isOwner ? "owner" : "public",
    isOwner,
    ownership,
  };
}

export interface GroupOwnershipMigrationResponse {
  success: boolean;
  mode?: "dry-run" | "apply";
  scannedCount?: number;
  groupsNeedingMigration?: number;
  missingOwnershipDocsToBackfill?: number;
  migratedCount?: number;
  backfilledOwnershipCount?: number;
  failedCount?: number;
  fieldCounts?: Record<string, number>;
  sampleGroupIds?: string[];
  auditId?: string;
  truncated?: boolean;
  error?: string;
}

export async function runAdminGroupOwnershipMigration(params: {
  mode: "dry-run" | "apply";
  confirmationPhrase?: string;
  limit?: number;
}): Promise<GroupOwnershipMigrationResponse> {
  if (!auth?.currentUser) {
    return { success: false, error: "Not authenticated." };
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch("/api/admin/groups/migrate-ownership", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return { success: false, error: data?.error || `Migration request failed (${res.status}).` };
  }
  return data as GroupOwnershipMigrationResponse;
}

export interface AdminCountersRecountResponse {
  success: boolean;
  mode?: "dry-run" | "apply";
  scannedGroups?: number;
  summaryChanged?: boolean;
  currentSummary?: Record<string, number>;
  expectedSummary?: Record<string, number>;
  countsByCollection?: Record<string, number>;
  totalDrifted?: number;
  updatedCount?: number;
  failedCount?: number;
  sampleDiffs?: Array<{
    collection: string;
    id: string;
    label: string;
    current: number;
    expected: number;
    delta: number;
  }>;
  auditId?: string;
  truncated?: boolean;
  error?: string;
}

export async function runAdminCountersRecount(params: {
  mode: "dry-run" | "apply";
  confirmationPhrase?: string;
  limit?: number;
}): Promise<AdminCountersRecountResponse> {
  if (!auth?.currentUser) {
    return { success: false, error: "Not authenticated." };
  }
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch("/api/admin/counters/recount", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    return { success: false, error: data?.error || `Recount request failed (${res.status}).` };
  }
  if (params.mode === "apply" && data?.success) {
    invalidateAdminStatsCache();
  }
  return data as AdminCountersRecountResponse;
}






