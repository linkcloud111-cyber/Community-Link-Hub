/**
 * Single authoritative counting, state-transition delta, recount reconciliation,
 * pagination, and continuing serial-number module shared across the React client,
 * Cloudflare Pages Functions, and Node dev/API server.
 *
 * Pure TypeScript only — zero Firebase or Node-only imports.
 */

export const RECOUNT_CONFIRMATION_PHRASE = "APPLY COUNTER RECOUNT" as const;
export const ADMIN_STATS_INVALIDATED_EVENT = "lc-admin-stats-invalidated" as const;
export const DEFAULT_ADMIN_PAGE_SIZE = 20 as const;

export type GroupTransitionAction =
  | "create"
  | "approve"
  | "reject"
  | "hide"
  | "unhide"
  | "suspend"
  | "delete"
  | "edit"
  | "user_delete"
  | "import"
  | "rollback"
  | "bulk";

export interface GroupTransitionRule {
  description: string;
  updatesSummary: boolean;
  updatesTaxonomy: boolean;
  updatesLocation: boolean;
  updatesUserCount: boolean;
  requiresExistingDoc: boolean;
  atomicServerSupported: boolean;
}

/**
 * Exhaustive lifecycle transition contract.
 * Every transition computes its exact counter effect via `computeGroupCounterDeltas(before, after)`
 * so double-decrements (such as deleting an already-hidden approved group) are impossible.
 */
export const GROUP_STATE_TRANSITION_TABLE: Readonly<Record<GroupTransitionAction, GroupTransitionRule>> = {
  create: {
    description: "Create a new group (pending or auto-approved). Increments total, status bucket, owner groupCount (if user), and taxonomy/location only when publicly visible.",
    updatesSummary: true,
    updatesTaxonomy: true,
    updatesLocation: true,
    updatesUserCount: true,
    requiresExistingDoc: false,
    atomicServerSupported: true,
  },
  approve: {
    description: "Move group status to approved. Adds taxonomy/location/public counters when the group becomes visible (not hidden).",
    updatesSummary: true,
    updatesTaxonomy: true,
    updatesLocation: true,
    updatesUserCount: false,
    requiresExistingDoc: true,
    atomicServerSupported: true,
  },
  reject: {
    description: "Move group status to rejected. Removes taxonomy/location/public counters only if the group was previously visible.",
    updatesSummary: true,
    updatesTaxonomy: true,
    updatesLocation: true,
    updatesUserCount: false,
    requiresExistingDoc: true,
    atomicServerSupported: true,
  },
  hide: {
    description: "Set hidden=true on a group. Decrements public/taxonomy/location counters if it was previously visible, and increments hidden.",
    updatesSummary: true,
    updatesTaxonomy: true,
    updatesLocation: true,
    updatesUserCount: false,
    requiresExistingDoc: true,
    atomicServerSupported: true,
  },
  unhide: {
    description: "Set hidden=false on a group. Increments public/taxonomy/location counters only if status is approved, and decrements hidden.",
    updatesSummary: true,
    updatesTaxonomy: true,
    updatesLocation: true,
    updatesUserCount: false,
    requiresExistingDoc: true,
    atomicServerSupported: true,
  },
  suspend: {
    description: "Set status=suspended on a group. Removes public/taxonomy/location counters only if it was previously visible.",
    updatesSummary: true,
    updatesTaxonomy: true,
    updatesLocation: true,
    updatesUserCount: false,
    requiresExistingDoc: true,
    atomicServerSupported: true,
  },
  delete: {
    description: "Permanently delete a group. Decrements total, status bucket, hidden (if hidden), owner groupCount (if user), and taxonomy/location only if previously visible.",
    updatesSummary: true,
    updatesTaxonomy: true,
    updatesLocation: true,
    updatesUserCount: true,
    requiresExistingDoc: true,
    atomicServerSupported: true,
  },
  edit: {
    description: "Update category/platform/location/status/hidden fields. Swaps -1/+1 taxonomy/location buckets according to before/after public visibility.",
    updatesSummary: true,
    updatesTaxonomy: true,
    updatesLocation: true,
    updatesUserCount: false,
    requiresExistingDoc: true,
    atomicServerSupported: true,
  },
  user_delete: {
    description: "Detach ownerUid when a user account is deleted without deleting their groups. Decrements user groupCount while leaving public/taxonomy totals intact.",
    updatesSummary: false,
    updatesTaxonomy: false,
    updatesLocation: false,
    updatesUserCount: true,
    requiresExistingDoc: true,
    atomicServerSupported: true,
  },
  import: {
    description: "Batch creation of groups. Merges per-group create deltas via mergeCounterDeltaMaps and verifies via recount.",
    updatesSummary: true,
    updatesTaxonomy: true,
    updatesLocation: true,
    updatesUserCount: true,
    requiresExistingDoc: false,
    atomicServerSupported: true,
  },
  rollback: {
    description: "Revert a prior mutation using the exact inverse (after -> before) delta or full dry-run -> apply recount.",
    updatesSummary: true,
    updatesTaxonomy: true,
    updatesLocation: true,
    updatesUserCount: true,
    requiresExistingDoc: false,
    atomicServerSupported: true,
  },
  bulk: {
    description: "Apply approve/reject/hide/unhide/suspend/delete to multiple groups in one request by summing individual deltas with non-negative clamping.",
    updatesSummary: true,
    updatesTaxonomy: true,
    updatesLocation: true,
    updatesUserCount: true,
    requiresExistingDoc: true,
    atomicServerSupported: true,
  },
};

export interface GroupCounterSnapshot {
  id?: string;
  status?: string | null;
  hidden?: boolean | null;
  categoryId?: string | null;
  platform?: string | null;
  state?: string | null;
  district?: string | null;
  city?: string | null;
  ownerUid?: string | null;
}

export interface GroupSummaryCounters {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  suspended: number;
  hidden: number;
  public: number;
}

export interface CounterDeltaMap {
  summary: GroupSummaryCounters;
  categories: Record<string, number>;
  platforms: Record<string, number>;
  states: Record<string, number>;
  districts: Record<string, number>;
  cities: Record<string, number>;
  users: Record<string, number>;
}

export function normalizeCounterKey(value: string | null | undefined): string {
  return String(value || "").trim().toLowerCase();
}

export function buildDistrictCounterKey(
  state: string | null | undefined,
  district: string | null | undefined
): string {
  const s = normalizeCounterKey(state);
  const d = normalizeCounterKey(district);
  if (!d) return "";
  return s ? `${s}::${d}` : d;
}

export function buildCityCounterKey(
  state: string | null | undefined,
  district: string | null | undefined,
  city: string | null | undefined
): string {
  const s = normalizeCounterKey(state);
  const d = normalizeCounterKey(district);
  const c = normalizeCounterKey(city);
  if (!c) return "";
  if (s && d) return `${s}::${d}::${c}`;
  if (s) return `${s}::${c}`;
  return c;
}

export function isPubliclyCountedGroup(group: GroupCounterSnapshot | null | undefined): boolean {
  if (!group) return false;
  return normalizeCounterKey(group.status) === "approved" && group.hidden !== true;
}

/** Clamps stored counter values + delta so counters can never drop below 0 or become NaN. */
export function clampNonNegative(current: unknown, delta = 0): number {
  const rawBase = typeof current === "number" ? current : Number(current);
  const base = Number.isFinite(rawBase) ? Math.trunc(rawBase) : 0;
  const rawDelta = typeof delta === "number" ? delta : Number(delta);
  const d = Number.isFinite(rawDelta) ? Math.trunc(rawDelta) : 0;
  return Math.max(0, base + d);
}

export function createEmptySummaryCounters(): GroupSummaryCounters {
  return {
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
    suspended: 0,
    hidden: 0,
    public: 0,
  };
}

export function createEmptyCounterDeltaMap(): CounterDeltaMap {
  return {
    summary: createEmptySummaryCounters(),
    categories: {},
    platforms: {},
    states: {},
    districts: {},
    cities: {},
    users: {},
  };
}

function addKeyDelta(bucket: Record<string, number>, key: string, sign: 1 | -1): void {
  if (!key) return;
  const next = (bucket[key] || 0) + sign;
  if (next === 0) {
    delete bucket[key];
  } else {
    bucket[key] = next;
  }
}

function applySnapshotContribution(
  map: CounterDeltaMap,
  snap: GroupCounterSnapshot | null | undefined,
  sign: 1 | -1
): void {
  if (!snap) return;
  map.summary.total += sign;
  const status = normalizeCounterKey(snap.status);
  if (status === "pending") map.summary.pending += sign;
  else if (status === "approved") map.summary.approved += sign;
  else if (status === "rejected") map.summary.rejected += sign;
  else if (status === "suspended") map.summary.suspended += sign;

  if (snap.hidden === true) {
    map.summary.hidden += sign;
  }

  const ownerUid = typeof snap.ownerUid === "string" ? snap.ownerUid.trim() : "";
  if (ownerUid && ownerUid !== "deleted") {
    addKeyDelta(map.users, ownerUid, sign);
  }

  if (isPubliclyCountedGroup(snap)) {
    map.summary.public += sign;
    const catId = typeof snap.categoryId === "string" ? snap.categoryId.trim() : "";
    if (catId) addKeyDelta(map.categories, catId, sign);
    addKeyDelta(map.platforms, normalizeCounterKey(snap.platform), sign);
    addKeyDelta(map.states, normalizeCounterKey(snap.state), sign);
    addKeyDelta(map.districts, buildDistrictCounterKey(snap.state, snap.district), sign);
    addKeyDelta(map.cities, buildCityCounterKey(snap.state, snap.district, snap.city), sign);
  }
}

export function computeGroupCounterDeltas(
  before: GroupCounterSnapshot | null | undefined,
  after: GroupCounterSnapshot | null | undefined
): CounterDeltaMap {
  const map = createEmptyCounterDeltaMap();
  applySnapshotContribution(map, before, -1);
  applySnapshotContribution(map, after, 1);
  return map;
}

export function mergeCounterDeltaMaps(maps: ReadonlyArray<CounterDeltaMap>): CounterDeltaMap {
  const merged = createEmptyCounterDeltaMap();
  for (const m of maps) {
    merged.summary.total += m.summary.total;
    merged.summary.pending += m.summary.pending;
    merged.summary.approved += m.summary.approved;
    merged.summary.rejected += m.summary.rejected;
    merged.summary.suspended += m.summary.suspended;
    merged.summary.hidden += m.summary.hidden;
    merged.summary.public += m.summary.public;

    for (const bucketKey of ["categories", "platforms", "states", "districts", "cities", "users"] as const) {
      const target = merged[bucketKey];
      for (const [k, v] of Object.entries(m[bucketKey])) {
        if (!v) continue;
        const next = (target[k] || 0) + v;
        if (next === 0) delete target[k];
        else target[k] = next;
      }
    }
  }
  return merged;
}

export function hasNonZeroCounterDeltas(map: CounterDeltaMap): boolean {
  const s = map.summary;
  if (s.total || s.pending || s.approved || s.rejected || s.suspended || s.hidden || s.public) {
    return true;
  }
  return (
    Object.keys(map.categories).length > 0 ||
    Object.keys(map.platforms).length > 0 ||
    Object.keys(map.states).length > 0 ||
    Object.keys(map.districts).length > 0 ||
    Object.keys(map.cities).length > 0 ||
    Object.keys(map.users).length > 0
  );
}

export interface CounterRecountDiffItem {
  collection: "categories" | "platforms" | "states" | "districts" | "cities" | "users";
  id: string;
  label: string;
  current: number;
  expected: number;
  delta: number;
}

export interface CounterRecountDiffResult {
  scannedGroups: number;
  expectedSummary: GroupSummaryCounters;
  currentSummary: GroupSummaryCounters;
  summaryChanged: boolean;
  diffs: CounterRecountDiffItem[];
  countsByCollection: Record<CounterRecountDiffItem["collection"], number>;
  totalDrifted: number;
}

function readStoredCount(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.trunc(raw);
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

export function resolveOwnerUidForCounting(
  group: Record<string, any> | null | undefined,
  ownership: Record<string, any> | null | undefined
): string {
  const candidate = String(
    ownership?.submittedBy ||
      ownership?.ownerUid ||
      group?.submittedBy ||
      group?.ownerUid ||
      group?.submitterUid ||
      ""
  ).trim();
  return candidate && candidate !== "deleted" ? candidate : "";
}

export function computeRecountDiff(input: {
  groups: ReadonlyArray<{ id: string; [key: string]: any }>;
  ownershipByGroupId: Record<string, Record<string, any> | null | undefined>;
  categories: ReadonlyArray<{ id: string; name?: string; groupCount?: unknown }>;
  platforms: ReadonlyArray<{ id: string; name?: string; groupCount?: unknown }>;
  states: ReadonlyArray<{ id: string; name?: string; groupCount?: unknown }>;
  districts: ReadonlyArray<{ id: string; name?: string; stateName?: string; groupCount?: unknown }>;
  cities: ReadonlyArray<{ id: string; name?: string; stateName?: string; districtName?: string; groupCount?: unknown }>;
  users: ReadonlyArray<{ id: string; displayName?: string; groupCount?: unknown }>;
  currentSummary?: Partial<Record<keyof GroupSummaryCounters, unknown>> | null;
}): CounterRecountDiffResult {
  const totals = createEmptyCounterDeltaMap();
  for (const g of input.groups) {
    if (!g?.id) continue;
    const own = input.ownershipByGroupId[g.id];
    applySnapshotContribution(
      totals,
      {
        id: g.id,
        status: g.status,
        hidden: g.hidden === true,
        categoryId: g.categoryId,
        platform: g.platform,
        state: g.state,
        district: g.district,
        city: g.city,
        ownerUid: resolveOwnerUidForCounting(g, own),
      },
      1
    );
  }

  const expectedSummary: GroupSummaryCounters = {
    total: Math.max(0, totals.summary.total),
    pending: Math.max(0, totals.summary.pending),
    approved: Math.max(0, totals.summary.approved),
    rejected: Math.max(0, totals.summary.rejected),
    suspended: Math.max(0, totals.summary.suspended),
    hidden: Math.max(0, totals.summary.hidden),
    public: Math.max(0, totals.summary.public),
  };

  const rawCur = input.currentSummary || {};
  const currentSummary: GroupSummaryCounters = {
    total: readStoredCount(rawCur.total),
    pending: readStoredCount(rawCur.pending),
    approved: readStoredCount(rawCur.approved),
    rejected: readStoredCount(rawCur.rejected),
    suspended: readStoredCount(rawCur.suspended),
    hidden: readStoredCount(rawCur.hidden),
    public: readStoredCount(rawCur.public),
  };

  const summaryChanged =
    !input.currentSummary ||
    (Object.keys(expectedSummary) as Array<keyof GroupSummaryCounters>).some(
      (k) => currentSummary[k] !== expectedSummary[k] || rawCur[k] === undefined || readStoredCount(rawCur[k]) < 0
    );

  const diffs: CounterRecountDiffItem[] = [];
  const countsByCollection: CounterRecountDiffResult["countsByCollection"] = {
    categories: 0,
    platforms: 0,
    states: 0,
    districts: 0,
    cities: 0,
    users: 0,
  };

  const pushIfDrifted = (
    collection: CounterRecountDiffItem["collection"],
    id: string,
    label: string,
    rawCurrent: unknown,
    expected: number
  ) => {
    const safeExpected = Math.max(0, expected);
    const current = readStoredCount(rawCurrent);
    const isInvalidStored =
      rawCurrent !== undefined &&
      rawCurrent !== null &&
      (typeof rawCurrent !== "number" || !Number.isFinite(rawCurrent) || rawCurrent < 0);
    if (current !== safeExpected || isInvalidStored) {
      diffs.push({
        collection,
        id,
        label,
        current,
        expected: safeExpected,
        delta: safeExpected - Math.max(0, current),
      });
      countsByCollection[collection] += 1;
    }
  };

  for (const c of input.categories) {
    pushIfDrifted("categories", c.id, c.name || c.id, c.groupCount, totals.categories[c.id] || 0);
  }
  for (const p of input.platforms) {
    const key = normalizeCounterKey(p.name || p.id);
    pushIfDrifted("platforms", p.id, p.name || p.id, p.groupCount, totals.platforms[key] || 0);
  }
  for (const s of input.states) {
    const key = normalizeCounterKey(s.name || s.id);
    pushIfDrifted("states", s.id, s.name || s.id, s.groupCount, totals.states[key] || 0);
  }
  for (const d of input.districts) {
    const key = buildDistrictCounterKey(d.stateName, d.name);
    pushIfDrifted("districts", d.id, d.stateName ? `${d.name}, ${d.stateName}` : d.name || d.id, d.groupCount, totals.districts[key] || 0);
  }
  for (const ci of input.cities) {
    const key = buildCityCounterKey(ci.stateName, ci.districtName, ci.name);
    pushIfDrifted("cities", ci.id, ci.districtName ? `${ci.name}, ${ci.districtName}` : ci.name || ci.id, ci.groupCount, totals.cities[key] || 0);
  }
  for (const u of input.users) {
    // Use uid label only — never expose raw email addresses in recount payloads
    pushIfDrifted("users", u.id, u.id, u.groupCount, totals.users[u.id] || 0);
  }

  return {
    scannedGroups: input.groups.length,
    expectedSummary,
    currentSummary,
    summaryChanged,
    diffs,
    countsByCollection,
    totalDrifted: diffs.length + (summaryChanged ? 1 : 0),
  };
}

/** 1-based continuing serial number across paginated admin lists/tables. */
export function formatSerialNumber(page: number, pageSize: number, index: number): number {
  const safePage = Number.isFinite(page) ? Math.max(1, Math.floor(page)) : 1;
  const safeSize = Number.isFinite(pageSize) ? Math.max(1, Math.floor(pageSize)) : DEFAULT_ADMIN_PAGE_SIZE;
  const safeIndex = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  return (safePage - 1) * safeSize + safeIndex + 1;
}

export function paginateItems<T>(
  items: ReadonlyArray<T>,
  requestedPage: number,
  pageSize: number = DEFAULT_ADMIN_PAGE_SIZE
): {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startItem: number;
  endItem: number;
} {
  const safeSize = Number.isFinite(pageSize) ? Math.max(1, Math.floor(pageSize)) : DEFAULT_ADMIN_PAGE_SIZE;
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const rawPage = Number.isFinite(requestedPage) ? Math.floor(requestedPage) : 1;
  const page = Math.min(Math.max(1, rawPage), totalPages);
  const startIdx = (page - 1) * safeSize;
  const slice = items.slice(startIdx, startIdx + safeSize);
  return {
    items: slice,
    page,
    pageSize: safeSize,
    totalItems,
    totalPages,
    startItem: totalItems === 0 ? 0 : startIdx + 1,
    endItem: totalItems === 0 ? 0 : startIdx + slice.length,
  };
}

/** Broadcasts an in-tab signal so AdminNav badges & AdminOverview refresh right after mutations. */
export function emitAdminStatsInvalidated(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(ADMIN_STATS_INVALIDATED_EVENT));
  } catch {
    // Ignore non-DOM runtimes
  }
}
