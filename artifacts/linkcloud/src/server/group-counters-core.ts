/**
 * Shared server-side core for:
 *  - Applying non-negative group/taxonomy/location/user counter deltas
 *  - Webmaster-only dry-run -> apply counter recount (`POST /api/admin/counters/recount`)
 *  - Webmaster-only group moderation mutation with delta sync (`POST /api/admin/groups/mutate`)
 *
 * Works identically in Cloudflare Pages Functions (REST adapter) and Node Admin SDK adapter.
 */

import {
  RECOUNT_CONFIRMATION_PHRASE,
  buildCityCounterKey,
  buildDistrictCounterKey,
  clampNonNegative,
  computeGroupCounterDeltas,
  computeRecountDiff,
  hasNonZeroCounterDeltas,
  mergeCounterDeltaMaps,
  normalizeCounterKey,
  resolveOwnerUidForCounting,
  type CounterDeltaMap,
  type GroupCounterSnapshot,
} from "../lib/counting";
import { MODERATION_REASON_MIN_LENGTH } from "../lib/auth-policy";

export { RECOUNT_CONFIRMATION_PHRASE };

const SUMMARY_DOC_PATH = "counters/groups_summary";
const DEFAULT_SCAN_LIMIT = 5000;
const MAX_SCAN_LIMIT = 10000;
const MAX_SAMPLE_DIFFS = 50;
const MAX_BULK_GROUP_IDS = 100;

export interface GroupCountersStore {
  getDoc: (docPath: string) => Promise<Record<string, any> | null>;
  setDocMerge: (docPath: string, data: Record<string, any>) => Promise<void>;
  deleteDoc: (docPath: string) => Promise<void>;
  listCollection: (collection: string, maxDocs: number) => Promise<Array<{ id: string; [key: string]: any }>>;
  writeAuditLog: (docId: string, data: Record<string, any>) => Promise<void>;
  invalidateCaches?: () => Promise<void>;
}

export interface CounterActor {
  uid: string;
  email: string;
}

export interface CounterCoreResponse {
  status: number;
  body: Record<string, any>;
}

async function applyNamedCollectionDeltas(
  store: GroupCountersStore,
  collection: "platforms" | "states" | "districts" | "cities",
  bucket: Record<string, number>,
  keyOf: (doc: Record<string, any>) => string,
  nowIso: string
): Promise<void> {
  const entries = Object.entries(bucket).filter(([, d]) => d !== 0);
  if (entries.length === 0) return;
  const docs = await store.listCollection(collection, DEFAULT_SCAN_LIMIT).catch(() => []);
  if (docs.length === 0) return;
  const wanted = new Map(entries);
  for (const d of docs) {
    const key = keyOf(d);
    const delta = wanted.get(key);
    if (!delta) continue;
    const nextCount = clampNonNegative(d.groupCount, delta);
    await store
      .setDocMerge(`${collection}/${d.id}`, { groupCount: nextCount, updatedAt: nowIso })
      .catch(() => {});
  }
}

/**
 * Applies a precomputed CounterDeltaMap using read-clamp-write semantics so no counter
 * ever drops below 0 or creates phantom documents for missing taxonomy/user IDs.
 */
export async function applyCounterDeltasNonNegative(
  store: Pick<GroupCountersStore, "getDoc" | "setDocMerge" | "listCollection">,
  deltas: CounterDeltaMap,
  nowIso: string
): Promise<void> {
  if (!hasNonZeroCounterDeltas(deltas)) return;

  const s = deltas.summary;
  if (s.total || s.pending || s.approved || s.rejected || s.suspended || s.hidden || s.public) {
    const current = (await store.getDoc(SUMMARY_DOC_PATH).catch(() => null)) || {};
    await store
      .setDocMerge(SUMMARY_DOC_PATH, {
        total: clampNonNegative(current.total, s.total),
        pending: clampNonNegative(current.pending, s.pending),
        approved: clampNonNegative(current.approved, s.approved),
        rejected: clampNonNegative(current.rejected, s.rejected),
        suspended: clampNonNegative(current.suspended, s.suspended),
        hidden: clampNonNegative(current.hidden, s.hidden),
        public: clampNonNegative(current.public, s.public),
        updatedAt: nowIso,
      })
      .catch(() => {});
  }

  for (const [catId, delta] of Object.entries(deltas.categories)) {
    if (!delta) continue;
    const doc = await store.getDoc(`categories/${catId}`).catch(() => null);
    if (!doc) continue;
    await store
      .setDocMerge(`categories/${catId}`, {
        groupCount: clampNonNegative(doc.groupCount, delta),
        updatedAt: nowIso,
      })
      .catch(() => {});
  }

  for (const [uid, delta] of Object.entries(deltas.users)) {
    if (!delta || uid === "deleted") continue;
    const doc = await store.getDoc(`users/${uid}`).catch(() => null);
    if (!doc) continue;
    await store
      .setDocMerge(`users/${uid}`, {
        groupCount: clampNonNegative(doc.groupCount, delta),
        updatedAt: nowIso,
      })
      .catch(() => {});
  }

  await Promise.all([
    applyNamedCollectionDeltas(
      store as GroupCountersStore,
      "platforms",
      deltas.platforms,
      (d) => normalizeCounterKey(d.name || d.id),
      nowIso
    ),
    applyNamedCollectionDeltas(
      store as GroupCountersStore,
      "states",
      deltas.states,
      (d) => normalizeCounterKey(d.name || d.id),
      nowIso
    ),
    applyNamedCollectionDeltas(
      store as GroupCountersStore,
      "districts",
      deltas.districts,
      (d) => buildDistrictCounterKey(d.stateName, d.name),
      nowIso
    ),
    applyNamedCollectionDeltas(
      store as GroupCountersStore,
      "cities",
      deltas.cities,
      (d) => buildCityCounterKey(d.stateName, d.districtName, d.name),
      nowIso
    ),
  ]);
}

export async function runAdminCountersRecountCore(
  store: GroupCountersStore,
  actor: CounterActor,
  rawBody: unknown
): Promise<CounterCoreResponse> {
  const body = (rawBody && typeof rawBody === "object" ? rawBody : {}) as Record<string, unknown>;
  const mode = body.mode === "apply" ? "apply" : body.mode === "dry-run" ? "dry-run" : "";
  if (!mode) {
    return {
      status: 400,
      body: { success: false, error: "Invalid mode. Expected 'dry-run' or 'apply'." },
    };
  }

  if (mode === "apply") {
    const phrase = typeof body.confirmationPhrase === "string" ? body.confirmationPhrase.trim() : "";
    if (phrase !== RECOUNT_CONFIRMATION_PHRASE) {
      return {
        status: 400,
        body: {
          success: false,
          error: `Confirmation phrase mismatch. Type "${RECOUNT_CONFIRMATION_PHRASE}" to apply.`,
        },
      };
    }
  }

  const reqLimit = Number(body.limit);
  const scanLimit =
    Number.isFinite(reqLimit) && reqLimit >= 1
      ? Math.min(Math.floor(reqLimit), MAX_SCAN_LIMIT)
      : DEFAULT_SCAN_LIMIT;

  const [
    groups,
    ownershipDocs,
    categories,
    platforms,
    states,
    districts,
    cities,
    users,
    currentSummary,
  ] = await Promise.all([
    store.listCollection("groups", scanLimit),
    store.listCollection("groupOwnership", scanLimit).catch(() => []),
    store.listCollection("categories", scanLimit).catch(() => []),
    store.listCollection("platforms", scanLimit).catch(() => []),
    store.listCollection("states", scanLimit).catch(() => []),
    store.listCollection("districts", scanLimit).catch(() => []),
    store.listCollection("cities", scanLimit).catch(() => []),
    store.listCollection("users", scanLimit).catch(() => []),
    store.getDoc(SUMMARY_DOC_PATH).catch(() => null),
  ]);

  const ownershipByGroupId: Record<string, Record<string, any>> = {};
  for (const own of ownershipDocs) {
    if (own?.id) ownershipByGroupId[own.id] = own;
  }

  const diff = computeRecountDiff({
    groups,
    ownershipByGroupId,
    categories,
    platforms,
    states,
    districts,
    cities,
    users,
    currentSummary,
  });

  const nowIso = new Date().toISOString();
  const truncated = groups.length >= scanLimit;

  if (mode === "dry-run") {
    return {
      status: 200,
      body: {
        success: true,
        mode: "dry-run",
        scannedGroups: diff.scannedGroups,
        summaryChanged: diff.summaryChanged,
        currentSummary: diff.currentSummary,
        expectedSummary: diff.expectedSummary,
        countsByCollection: diff.countsByCollection,
        totalDrifted: diff.totalDrifted,
        sampleDiffs: diff.diffs.slice(0, MAX_SAMPLE_DIFFS),
        truncated,
        timestamp: nowIso,
      },
    };
  }

  let updatedCount = 0;
  const failedPaths: string[] = [];

  if (diff.summaryChanged) {
    try {
      await store.setDocMerge(SUMMARY_DOC_PATH, {
        ...diff.expectedSummary,
        recountedAt: nowIso,
        updatedAt: nowIso,
      });
      updatedCount += 1;
    } catch {
      failedPaths.push(SUMMARY_DOC_PATH);
    }
  }

  for (const item of diff.diffs) {
    const docPath = `${item.collection}/${item.id}`;
    try {
      await store.setDocMerge(docPath, {
        groupCount: Math.max(0, item.expected),
        updatedAt: nowIso,
      });
      updatedCount += 1;
    } catch {
      failedPaths.push(docPath);
    }
  }

  const auditId = `audit_recount_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await store
    .writeAuditLog(auditId, {
      action: "COUNTER_RECOUNT_APPLIED",
      details: `Recounted ${diff.scannedGroups} group(s); updated ${updatedCount}/${diff.totalDrifted} drifted counter doc(s); ${failedPaths.length} failed.`,
      adminUid: actor.uid || "webmaster",
      adminEmail: actor.email,
      actorUid: actor.uid || "webmaster",
      actorEmail: actor.email,
      scannedGroups: diff.scannedGroups,
      totalDrifted: diff.totalDrifted,
      updatedCount,
      failedCount: failedPaths.length,
      countsByCollection: diff.countsByCollection,
      expectedSummary: diff.expectedSummary,
      createdAt: nowIso,
      timestamp: nowIso,
    })
    .catch(() => {});

  if (store.invalidateCaches) {
    await store.invalidateCaches().catch(() => {});
  }

  return {
    status: failedPaths.length > 0 && updatedCount === 0 ? 500 : 200,
    body: {
      success: failedPaths.length === 0,
      mode: "apply",
      scannedGroups: diff.scannedGroups,
      summaryChanged: diff.summaryChanged,
      expectedSummary: diff.expectedSummary,
      countsByCollection: diff.countsByCollection,
      totalDrifted: diff.totalDrifted,
      updatedCount,
      failedCount: failedPaths.length,
      failedPaths: failedPaths.slice(0, 25),
      auditId,
      truncated,
      timestamp: nowIso,
    },
  };
}

type SingleMutateAction = "approve" | "reject" | "hide" | "unhide" | "suspend" | "delete" | "edit";
const SINGLE_ACTIONS = new Set<string>(["approve", "reject", "hide", "unhide", "suspend", "delete", "edit"]);
const BULK_ACTIONS = new Set<string>(["approve", "reject", "hide", "unhide", "suspend", "delete"]);
const EDITABLE_COUNTER_FIELDS = ["categoryId", "categoryName", "platform", "state", "district", "city", "status", "hidden", "featured", "pinned", "linkStatus"] as const;

function toCounterSnapshot(
  group: Record<string, any>,
  ownership: Record<string, any> | null
): GroupCounterSnapshot {
  return {
    id: group.id,
    status: group.status,
    hidden: group.hidden === true,
    categoryId: group.categoryId,
    platform: group.platform,
    state: group.state,
    district: group.district,
    city: group.city,
    ownerUid: resolveOwnerUidForCounting(group, ownership),
  };
}

export async function runAdminGroupMutateCore(
  store: GroupCountersStore,
  actor: CounterActor,
  rawBody: unknown
): Promise<CounterCoreResponse> {
  const body = (rawBody && typeof rawBody === "object" ? rawBody : {}) as Record<string, unknown>;
  const rawAction = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";
  const isBulk = rawAction === "bulk";

  let effectiveAction: SingleMutateAction;
  let targetIds: string[];

  if (isBulk) {
    const bulkAction = typeof body.bulkAction === "string" ? body.bulkAction.trim().toLowerCase() : "";
    if (!BULK_ACTIONS.has(bulkAction)) {
      return { status: 400, body: { success: false, error: "Invalid bulkAction." } };
    }
    if (!Array.isArray(body.groupIds) || body.groupIds.length === 0) {
      return { status: 400, body: { success: false, error: "groupIds must be a non-empty array." } };
    }
    const dedup = Array.from(
      new Set(body.groupIds.map((id) => (typeof id === "string" ? id.trim() : "")).filter(Boolean))
    );
    if (dedup.length === 0 || dedup.length > MAX_BULK_GROUP_IDS) {
      return {
        status: 400,
        body: { success: false, error: `Provide between 1 and ${MAX_BULK_GROUP_IDS} group IDs.` },
      };
    }
    effectiveAction = bulkAction as SingleMutateAction;
    targetIds = dedup;
  } else {
    if (!SINGLE_ACTIONS.has(rawAction)) {
      return { status: 400, body: { success: false, error: "Unsupported group mutation action." } };
    }
    const groupId = typeof body.groupId === "string" ? body.groupId.trim() : "";
    if (!groupId || groupId.includes("/")) {
      return { status: 400, body: { success: false, error: "Valid groupId is required." } };
    }
    effectiveAction = rawAction as SingleMutateAction;
    targetIds = [groupId];
  }

  const cleanReason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (
    (effectiveAction === "reject" || effectiveAction === "suspend") &&
    cleanReason.length < MODERATION_REASON_MIN_LENGTH
  ) {
    return {
      status: 400,
      body: {
        success: false,
        error: `A moderation reason of at least ${MODERATION_REASON_MIN_LENGTH} characters is required.`,
      },
    };
  }
  if (
    (effectiveAction === "hide" || effectiveAction === "delete") &&
    body.reason !== undefined &&
    cleanReason.length < MODERATION_REASON_MIN_LENGTH
  ) {
    return {
      status: 400,
      body: {
        success: false,
        error: `A moderation reason of at least ${MODERATION_REASON_MIN_LENGTH} characters is required.`,
      },
    };
  }

  const nowIso = new Date().toISOString();
  const updatedIds: string[] = [];
  const notFoundIds: string[] = [];
  const failedIds: string[] = [];
  const deltaList: CounterDeltaMap[] = [];

  for (const id of targetIds) {
    try {
      const existing = await store.getDoc(`groups/${id}`);
      if (!existing) {
        notFoundIds.push(id);
        continue;
      }
      const ownership = await store.getDoc(`groupOwnership/${id}`).catch(() => null);
      const beforeSnap = toCounterSnapshot({ ...existing, id }, ownership);

      if (effectiveAction === "delete") {
        await store.deleteDoc(`groups/${id}`);
        await store.deleteDoc(`groupOwnership/${id}`).catch(() => {});
        deltaList.push(computeGroupCounterDeltas(beforeSnap, null));
        updatedIds.push(id);
        continue;
      }

      const patch: Record<string, any> = { updatedAt: nowIso };
      if (effectiveAction === "approve") {
        patch.status = "approved";
        patch.changesRequested = false;
      } else if (effectiveAction === "reject") {
        patch.status = "rejected";
        patch.rejectionReason = cleanReason;
      } else if (effectiveAction === "hide") {
        patch.hidden = true;
        if (cleanReason) patch.moderationReason = cleanReason;
      } else if (effectiveAction === "unhide") {
        patch.hidden = false;
        patch.moderationReason = null;
      } else if (effectiveAction === "suspend") {
        patch.status = "suspended";
        patch.moderationReason = cleanReason;
      } else if (effectiveAction === "edit") {
        const updates =
          body.updates && typeof body.updates === "object" && !Array.isArray(body.updates)
            ? (body.updates as Record<string, unknown>)
            : null;
        if (!updates) {
          return { status: 400, body: { success: false, error: "updates object is required for edit." } };
        }
        for (const field of EDITABLE_COUNTER_FIELDS) {
          if (updates[field] !== undefined) {
            patch[field] = updates[field];
          }
        }
      }

      await store.setDocMerge(`groups/${id}`, patch);
      const afterSnap = toCounterSnapshot({ ...existing, ...patch, id }, ownership);
      deltaList.push(computeGroupCounterDeltas(beforeSnap, afterSnap));
      updatedIds.push(id);
    } catch {
      failedIds.push(id);
    }
  }

  const mergedDeltas = mergeCounterDeltaMaps(deltaList);
  if (hasNonZeroCounterDeltas(mergedDeltas)) {
    await applyCounterDeltasNonNegative(store, mergedDeltas, nowIso);
  }

  const auditId = `audit_grp_mut_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  if (updatedIds.length > 0) {
    await store
      .writeAuditLog(auditId, {
        action: "ADMIN_GROUP_MUTATION",
        details: `${isBulk ? `bulk:${effectiveAction}` : effectiveAction} applied to ${updatedIds.length} group(s).${cleanReason ? ` Reason: ${cleanReason}` : ""}`,
        mutationAction: effectiveAction,
        bulk: isBulk,
        targetCount: updatedIds.length,
        targetIds: updatedIds.slice(0, 50),
        adminUid: actor.uid || "webmaster",
        adminEmail: actor.email,
        actorUid: actor.uid || "webmaster",
        actorEmail: actor.email,
        createdAt: nowIso,
        timestamp: nowIso,
      })
      .catch(() => {});

    if (store.invalidateCaches) {
      await store.invalidateCaches().catch(() => {});
    }
  }

  return {
    status: !isBulk && notFoundIds.length === 1 ? 404 : failedIds.length > 0 && updatedIds.length === 0 ? 500 : 200,
    body: {
      success: failedIds.length === 0 && (isBulk || notFoundIds.length === 0),
      action: isBulk ? `bulk:${effectiveAction}` : effectiveAction,
      updatedIds,
      notFoundIds,
      failedIds,
      appliedDeltas: mergedDeltas,
      auditId: updatedIds.length > 0 ? auditId : undefined,
    },
  };
}
