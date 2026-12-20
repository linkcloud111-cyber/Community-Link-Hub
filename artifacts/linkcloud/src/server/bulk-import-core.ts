/**
 * Shared Server-Only Engine for Webmaster Bulk Group Import, Bulk Management,
 * Batch History, and Rollback.
 *
 * Works identically across Cloudflare Pages Functions (REST adapter) and
 * Node/Vite dev server (Firebase Admin SDK adapter).
 *
 * Security invariants:
 *  - Caller routes MUST verify Webmaster auth (`requireWebmasterAuth`) before invoking.
 *  - Re-validates every single row using the exact submission validator.
 *  - Never writes fabricated owners, emails, consent, CAPTCHA, or verification fields.
 *  - Never adds new fields to public `groups/{id}` documents.
 *  - Never logs raw row contents, emails, tokens, or secrets.
 */

import {
  BULK_EDIT_ALLOWLIST_KEYS,
  BULK_IMPORT_DAILY_COUNTER_DOC,
  BULK_IMPORT_LIMITS,
  BULK_IMPORT_SETTINGS_DOC,
  GROUP_IMPORT_META_COLLECTION,
  IMPORT_BATCHES_COLLECTION,
  ROLLBACK_BATCH_CONFIRMATION_PHRASE,
  isForbiddenObjectKey,
  resolveBulkImportConfig,
  type BulkActionType,
} from "../lib/bulk-import-policy";
import {
  computeCanonicalRowHash,
  validateBulkRow,
  type BulkValidationReferenceData,
  type LocationRefItem,
  type TaxonomyRefItem,
} from "../lib/bulk-import-validator";
import { BLOCKED_LINKS_COLLECTION, GROUP_LINKS_COLLECTION } from "../lib/link-index";
import {
  buildSubmissionDocuments,
  getGroupLimits,
  isRecordDisabled,
} from "../lib/group-validation";
import {
  computeGroupCounterDeltas,
  hasNonZeroCounterDeltas,
  mergeCounterDeltaMaps,
  resolveOwnerUidForCounting,
  type CounterDeltaMap,
  type GroupCounterSnapshot,
} from "../lib/counting";
import { applyCounterDeltasNonNegative } from "./group-counters-core";
import { DEFAULT_CATEGORIES, DEFAULT_PLATFORMS } from "../lib/default-taxonomies";
import { INDIA_STATES } from "../lib/india-data";
import { MODERATION_REASON_MIN_LENGTH } from "../lib/auth-policy";
import { buildCsvDocument } from "../lib/csv";

export interface BulkImportStore {
  getDoc: (docPath: string) => Promise<Record<string, any> | null>;
  setDoc: (docPath: string, data: Record<string, any>, merge?: boolean) => Promise<void>;
  setDocMerge: (docPath: string, data: Record<string, any>) => Promise<void>;
  createDocIfAbsent: (docPath: string, data: Record<string, any>) => Promise<boolean>;
  deleteDoc: (docPath: string) => Promise<void>;
  listCollection: (col: string, maxDocs?: number) => Promise<Array<{ id: string; [key: string]: any }>>;
  queryField: (col: string, field: string, value: string, maxDocs?: number) => Promise<Array<{ id: string; [key: string]: any }>>;
  writeAuditLog: (docId: string, data: Record<string, any>) => Promise<void>;
  invalidateCaches?: () => Promise<void>;
}

export interface BulkActor {
  uid: string;
  email: string;
}

export interface BulkCoreResult {
  status: number;
  body: Record<string, any>;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{3,128}$/;

function todayUtcKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function generateId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

function sanitizeRowPlainObject(raw: unknown): Record<string, any> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = Object.create(null) as Record<string, any>;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isForbiddenObjectKey(k)) continue;
    out[k] = v;
  }
  return out;
}

function mergeTaxonomyWithDefaults<T extends TaxonomyRefItem>(
  docs: Array<{ id: string; [key: string]: any }>,
  defaults: ReadonlyArray<T>
): TaxonomyRefItem[] {
  const byId = new Map<string, TaxonomyRefItem>();
  for (const d of defaults) {
    byId.set(d.id, {
      id: d.id,
      name: d.name,
      slug: d.slug,
      enabled: d.enabled !== false,
      status: d.status || "active",
      invitePattern: d.invitePattern,
    });
  }
  for (const doc of docs) {
    if (!doc?.id) continue;
    byId.set(doc.id, {
      id: doc.id,
      name: String(doc.name || doc.id),
      slug: doc.slug,
      enabled: doc.enabled !== false,
      status: doc.status || "active",
      invitePattern: typeof doc.invitePattern === "string" ? doc.invitePattern : undefined,
    });
  }
  return Array.from(byId.values());
}

function mergeLocationsWithDefaults(
  stateDocs: Array<{ id: string; [key: string]: any }>,
  districtDocs: Array<{ id: string; [key: string]: any }>,
  cityDocs: Array<{ id: string; [key: string]: any }>
): { states: LocationRefItem[]; districts: LocationRefItem[]; cities: LocationRefItem[] } {
  const stateMap = new Map<string, LocationRefItem>();
  const districtMap = new Map<string, LocationRefItem>();

  for (const st of INDIA_STATES) {
    const sKey = st.name.toLowerCase();
    stateMap.set(sKey, { id: sKey.replace(/[^a-z0-9]+/g, "-"), name: st.name, enabled: true, status: "active" });
    for (const d of st.districts) {
      const dKey = `${sKey}::${d.toLowerCase()}`;
      districtMap.set(dKey, {
        id: dKey.replace(/[^a-z0-9]+/g, "-"),
        name: d,
        stateName: st.name,
        enabled: true,
        status: "active",
      });
    }
  }

  for (const s of stateDocs) {
    const name = String(s.name || "").trim();
    if (!name) continue;
    stateMap.set(name.toLowerCase(), {
      id: s.id,
      name,
      enabled: s.enabled !== false,
      status: s.status || "active",
    });
  }
  for (const d of districtDocs) {
    const name = String(d.name || "").trim();
    if (!name) continue;
    const sName = String(d.stateName || "").trim();
    districtMap.set(`${sName.toLowerCase()}::${name.toLowerCase()}`, {
      id: d.id,
      name,
      stateName: sName,
      enabled: d.enabled !== false,
      status: d.status || "active",
    });
  }

  const cities: LocationRefItem[] = cityDocs
    .filter((c) => c?.id && c?.name)
    .map((c) => ({
      id: c.id,
      name: String(c.name).trim(),
      stateName: String(c.stateName || "").trim(),
      districtName: String(c.districtName || "").trim(),
      enabled: c.enabled !== false,
      status: c.status || "active",
    }));

  return {
    states: Array.from(stateMap.values()),
    districts: Array.from(districtMap.values()),
    cities,
  };
}

async function loadReferenceData(
  store: BulkImportStore,
  siteSettings: Record<string, any> | null
): Promise<BulkValidationReferenceData> {
  const [catDocs, platDocs, ctDocs, langDocs, stDocs, distDocs, cityDocs] = await Promise.all([
    store.listCollection("categories", 500).catch(() => []),
    store.listCollection("platforms", 200).catch(() => []),
    store.listCollection("contentTypes", 200).catch(() => []),
    store.listCollection("languages", 200).catch(() => []),
    store.listCollection("states", 200).catch(() => []),
    store.listCollection("districts", 2000).catch(() => []),
    store.listCollection("cities", 5000).catch(() => []),
  ]);

  const locs = mergeLocationsWithDefaults(stDocs, distDocs, cityDocs);
  return {
    categories: mergeTaxonomyWithDefaults(catDocs, DEFAULT_CATEGORIES),
    platforms: mergeTaxonomyWithDefaults(platDocs, DEFAULT_PLATFORMS),
    contentTypes: ctDocs.map((c) => ({
      id: c.id,
      name: String(c.name || c.id),
      enabled: c.enabled !== false,
      status: c.status || "active",
    })),
    languages: langDocs.map((l) => ({
      id: l.id,
      name: String(l.name || l.id),
      enabled: l.enabled !== false,
      status: l.status || "active",
    })),
    states: locs.states,
    districts: locs.districts,
    cities: locs.cities,
    limits: getGroupLimits(siteSettings),
  };
}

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

export interface ChunkRowOutcome {
  rowNumber: number;
  status: "created" | "duplicate" | "failed";
  groupId?: string;
  isCustomCity?: boolean;
  reason?: string;
}

export async function runBulkImportChunkCore(
  store: BulkImportStore,
  actor: BulkActor,
  rawBody: unknown,
  env?: Record<string, any> | null
): Promise<BulkCoreResult> {
  const body = sanitizeRowPlainObject(rawBody);
  if (!body) {
    return { status: 400, body: { success: false, error: "Invalid JSON payload." } };
  }

  // 1. Check kill switch & config
  const [bulkSettingsDoc, siteSettings] = await Promise.all([
    store.getDoc(BULK_IMPORT_SETTINGS_DOC).catch(() => null),
    store.getDoc("settings/site").catch(() => null),
  ]);
  const cfg = resolveBulkImportConfig(bulkSettingsDoc, env);
  if (!cfg.enabled) {
    return {
      status: 503,
      body: {
        success: false,
        code: "BULK_IMPORT_DISABLED",
        error: cfg.killedByEnv
          ? "Bulk group import is temporarily disabled by environment safeguard."
          : "Bulk group import is currently paused in settings.",
      },
    };
  }

  // 2. Validate envelope
  const batchId = typeof body.batchId === "string" ? body.batchId.trim() : "";
  if (!VALID_ID_RE.test(batchId)) {
    return { status: 400, body: { success: false, error: "Valid batchId is required." } };
  }
  const chunkIndex = Number(body.chunkIndex);
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex > 500) {
    return { status: 400, body: { success: false, error: "Valid chunkIndex is required." } };
  }
  if (!Array.isArray(body.rows) || body.rows.length === 0) {
    return { status: 400, body: { success: false, error: "rows must be a non-empty array." } };
  }
  if (body.rows.length > BULK_IMPORT_LIMITS.chunkSize) {
    return {
      status: 400,
      body: {
        success: false,
        error: `Chunk exceeds maximum size of ${BULK_IMPORT_LIMITS.chunkSize} rows.`,
      },
    };
  }

  const totalRows = Math.min(
    BULK_IMPORT_LIMITS.maxRows,
    Math.max(body.rows.length, Number(body.totalRows) || body.rows.length)
  );
  const fileName =
    typeof body.fileName === "string" ? body.fileName.replace(/[\x00-\x1F\x7F]/g, "").trim().slice(0, 120) : "import.csv";
  const sourceType =
    body.sourceType === "paste" || body.sourceType === "manual" ? body.sourceType : "csv";

  // 3. Idempotency check by (batchId, chunkIndex)
  const existingBatch = await store.getDoc(`${IMPORT_BATCHES_COLLECTION}/${batchId}`).catch(() => null);
  const completedChunks: number[] = Array.isArray(existingBatch?.completedChunks)
    ? existingBatch.completedChunks.filter((n: unknown) => typeof n === "number")
    : [];
  if (completedChunks.includes(chunkIndex)) {
    return {
      status: 200,
      body: {
        success: true,
        idempotentSkip: true,
        batchId,
        chunkIndex,
        counts: { created: 0, duplicates: 0, failed: 0 },
        outcomes: [],
      },
    };
  }

  // 4. Daily write budget guard (Spark 20k shared limit awareness)
  const todayKey = todayUtcKey();
  const counterDoc = await store.getDoc(BULK_IMPORT_DAILY_COUNTER_DOC).catch(() => null);
  const currentDailyWrites = counterDoc?.date === todayKey ? Number(counterDoc?.writesUsed || 0) : 0;
  const estWritesForChunk = body.rows.length * BULK_IMPORT_LIMITS.estimatedWritesPerImportedRow + 2;
  if (currentDailyWrites + estWritesForChunk > cfg.dailyWriteBudget) {
    return {
      status: 429,
      body: {
        success: false,
        code: "DAILY_WRITE_BUDGET_EXCEEDED",
        error: `Daily bulk import write budget (${cfg.dailyWriteBudget}) would be exceeded (used ${currentDailyWrites} today). Resume tomorrow or raise the budget carefully (Spark shares ~20,000 writes/day with the entire site).`,
        writesUsedToday: currentDailyWrites,
        dailyWriteBudget: cfg.dailyWriteBudget,
      },
    };
  }

  // 5. Load reference taxonomy/location data once per chunk
  const refData = await loadReferenceData(store, siteSettings);
  const nowIso = new Date().toISOString();
  const outcomes: ChunkRowOutcome[] = [];
  const deltaList: CounterDeltaMap[] = [];
  let created = 0;
  let duplicates = 0;
  let failed = 0;
  let writesUsed = 0;

  for (let i = 0; i < body.rows.length; i++) {
    const rawEntry = sanitizeRowPlainObject(body.rows[i]);
    const rowNumber =
      typeof rawEntry?.__rowNumber === "number"
        ? rawEntry.__rowNumber
        : chunkIndex * BULK_IMPORT_LIMITS.chunkSize + i + 1;

    if (!rawEntry) {
      failed++;
      outcomes.push({ rowNumber, status: "failed", reason: "Malformed row object." });
      continue;
    }

    const v = await validateBulkRow(rawEntry, refData, rowNumber);
    if (!v.valid || !v.data || !v.linkHash) {
      failed++;
      outcomes.push({
        rowNumber,
        status: "failed",
        reason: v.errors.join(" ") || "Validation failed.",
      });
      continue;
    }

    // Check blockedLinks
    const blockedDoc = await store
      .getDoc(`${BLOCKED_LINKS_COLLECTION}/${v.linkHash}`)
      .catch(() => null);
    if (blockedDoc) {
      duplicates++;
      outcomes.push({
        rowNumber,
        status: "duplicate",
        reason: "Invite link is on the blocked links list.",
      });
      continue;
    }

    // Check legacy existing groups by exact joinUrl
    const existingByUrl = await store
      .queryField("groups", "joinUrl", v.data.joinUrl, 1)
      .catch(() => []);
    if (existingByUrl.length > 0) {
      duplicates++;
      outcomes.push({
        rowNumber,
        status: "duplicate",
        reason: "Invite link already exists in groups.",
      });
      continue;
    }

    // Atomic reservation in groupLinks/{linkHash}
    const groupId = generateId("grp");
    const linkReserved = await store.createDocIfAbsent(
      `${GROUP_LINKS_COLLECTION}/${v.linkHash}`,
      {
        linkHash: v.linkHash,
        normalizedUrl: v.normalizedLink,
        groupId,
        source: "import",
        batchId,
        createdAt: nowIso,
      }
    );
    if (!linkReserved) {
      duplicates++;
      outcomes.push({
        rowNumber,
        status: "duplicate",
        reason: "Invite link already reserved in link index.",
      });
      continue;
    }
    writesUsed += 1;

    // Build public group document using the exact submission builder
    // Strictly pending, NO owner, NO email, NO fabricated consent/CAPTCHA/verification, NO extra import fields
    const { groupDoc } = buildSubmissionDocuments({
      groupId,
      validated: v.data,
      submitterType: "visitor",
      submittedByUid: "",
      submitterName: "",
      submitterEmail: "",
      publicContactPhone: "",
      status: "pending",
      timestampValue: nowIso,
    });

    try {
      await store.setDoc(`groups/${groupId}`, groupDoc, false);
      writesUsed += 1;
    } catch {
      // Roll back link reservation so failed row isn't stuck reserved
      await store.deleteDoc(`${GROUP_LINKS_COLLECTION}/${v.linkHash}`).catch(() => {});
      failed++;
      outcomes.push({ rowNumber, status: "failed", reason: "Failed to save group document." });
      continue;
    }

    await store.setDoc(
      `${GROUP_IMPORT_META_COLLECTION}/${groupId}`,
      {
        groupId,
        batchId,
        importedAt: nowIso,
        rowHash: v.rowHash,
        normalizedLinkHash: v.linkHash,
        chunkIndex,
        rowNumber,
        isCustomCity: v.isCustomCity,
        sourceType,
      },
      false
    );
    writesUsed += 1;

    deltaList.push(
      computeGroupCounterDeltas(null, {
        id: groupId,
        status: "pending",
        hidden: false,
        categoryId: v.data.categoryId,
        platform: v.data.platform,
        state: v.data.state,
        district: v.data.district,
        city: v.data.city,
        ownerUid: "",
      })
    );
    created++;
    outcomes.push({
      rowNumber,
      status: "created",
      groupId,
      isCustomCity: v.isCustomCity,
    });
  }

  // 6. Apply counter deltas & daily write counter & batch record
  const mergedDeltas = mergeCounterDeltaMaps(deltaList);
  if (hasNonZeroCounterDeltas(mergedDeltas)) {
    await applyCounterDeltasNonNegative(store, mergedDeltas, nowIso);
    writesUsed += 1;
  }

  const nextCompletedChunks = Array.from(new Set([...completedChunks, chunkIndex])).sort(
    (a, b) => a - b
  );
  const prevCounts = existingBatch?.counts || {};
  const nextCounts = {
    created: Number(prevCounts.created || 0) + created,
    duplicates: Number(prevCounts.duplicates || 0) + duplicates,
    failed: Number(prevCounts.failed || 0) + failed,
    skipped: Number(prevCounts.skipped || 0),
    rolledBack: Number(prevCounts.rolledBack || 0),
  };
  const nextProcessed = Number(existingBatch?.processedRows || 0) + body.rows.length;
  const isFinalChunk = body.isFinalChunk === true || nextProcessed >= totalRows;
  const nextStatus = isFinalChunk
    ? nextCounts.failed > 0
      ? "completed_with_errors"
      : "completed"
    : "in_progress";

  await store.setDoc(
    `${IMPORT_BATCHES_COLLECTION}/${batchId}`,
    {
      id: batchId,
      fileName: existingBatch?.fileName || fileName,
      sourceType: existingBatch?.sourceType || sourceType,
      status: nextStatus,
      createdBy: existingBatch?.createdBy || actor.uid || "webmaster",
      createdAt: existingBatch?.createdAt || nowIso,
      updatedAt: nowIso,
      totalRows: Math.max(Number(existingBatch?.totalRows || 0), totalRows),
      processedRows: nextProcessed,
      chunkSize: BULK_IMPORT_LIMITS.chunkSize,
      completedChunks: nextCompletedChunks,
      counts: nextCounts,
      summary: `Created ${nextCounts.created}, duplicates ${nextCounts.duplicates}, failed ${nextCounts.failed}.`,
    },
    true
  );
  writesUsed += 1;

  await store
    .setDocMerge(BULK_IMPORT_DAILY_COUNTER_DOC, {
      date: todayKey,
      writesUsed: currentDailyWrites + writesUsed,
      updatedAt: nowIso,
    })
    .catch(() => {});

  if (isFinalChunk) {
    const auditId = `audit_bulk_imp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await store
      .writeAuditLog(auditId, {
        action: "BULK_GROUP_IMPORT_COMPLETED",
        details: `Batch ${batchId} (${fileName}): created ${nextCounts.created}, duplicates ${nextCounts.duplicates}, failed ${nextCounts.failed}.`,
        batchId,
        counts: nextCounts,
        adminUid: actor.uid || "webmaster",
        adminEmail: actor.email,
        actorUid: actor.uid || "webmaster",
        actorEmail: actor.email,
        createdAt: nowIso,
        timestamp: nowIso,
      })
      .catch(() => {});
  }

  return {
    status: 200,
    body: {
      success: true,
      batchId,
      chunkIndex,
      status: nextStatus,
      counts: { created, duplicates, failed },
      batchCounts: nextCounts,
      writesUsed,
      writesUsedToday: currentDailyWrites + writesUsed,
      dailyWriteBudget: cfg.dailyWriteBudget,
      outcomes,
    },
  };
}

export async function runBulkGroupsActionCore(
  store: BulkImportStore,
  actor: BulkActor,
  rawBody: unknown
): Promise<BulkCoreResult> {
  const body = sanitizeRowPlainObject(rawBody);
  if (!body) {
    return { status: 400, body: { success: false, error: "Invalid JSON payload." } };
  }

  const action = typeof body.action === "string" ? body.action.trim().toLowerCase() : "";
  const allowedActions = new Set<string>(["approve", "reject", "hide", "unhide", "suspend", "edit", "delete"]);
  if (!allowedActions.has(action)) {
    return { status: 400, body: { success: false, error: "Unsupported bulk group action." } };
  }

  if (!Array.isArray(body.groupIds) || body.groupIds.length === 0) {
    return { status: 400, body: { success: false, error: "groupIds must be a non-empty array." } };
  }
  const dedupIds = Array.from(
    new Set(body.groupIds.map((x: unknown) => (typeof x === "string" ? x.trim() : "")).filter(Boolean))
  );
  if (dedupIds.length === 0 || dedupIds.length > BULK_IMPORT_LIMITS.maxBulkActionIds) {
    return {
      status: 400,
      body: {
        success: false,
        error: `Provide between 1 and ${BULK_IMPORT_LIMITS.maxBulkActionIds} group IDs per request.`,
      },
    };
  }

  const cleanReason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if ((action === "reject" || action === "suspend") && cleanReason.length < MODERATION_REASON_MIN_LENGTH) {
    return {
      status: 400,
      body: {
        success: false,
        error: `A moderation reason of at least ${MODERATION_REASON_MIN_LENGTH} characters is required.`,
      },
    };
  }

  const mode = body.mode === "dry-run" ? "dry-run" : "apply";
  const allowlistedUpdates: Record<string, any> = {};
  if (action === "edit") {
    const rawUpdates = sanitizeRowPlainObject(body.updates);
    if (!rawUpdates) {
      return { status: 400, body: { success: false, error: "updates object is required for bulk edit." } };
    }
    for (const key of BULK_EDIT_ALLOWLIST_KEYS) {
      if (Object.prototype.hasOwnProperty.call(rawUpdates, key) && rawUpdates[key] !== undefined) {
        allowlistedUpdates[key] = rawUpdates[key];
      }
    }
    if (Object.keys(allowlistedUpdates).length === 0) {
      return {
        status: 400,
        body: { success: false, error: "No allowlisted editable fields were provided." },
      };
    }
  }

  const nowIso = new Date().toISOString();
  const updatedIds: string[] = [];
  const notFoundIds: string[] = [];
  const failedIds: string[] = [];
  const preview: Array<{ id: string; name: string; changes: Record<string, { before: any; after: any }> }> = [];
  const deltaList: CounterDeltaMap[] = [];

  for (const id of dedupIds) {
    if (id.includes("/")) {
      failedIds.push(id);
      continue;
    }
    try {
      const existing = await store.getDoc(`groups/${id}`);
      if (!existing) {
        notFoundIds.push(id);
        continue;
      }

      if (action === "edit" && mode === "dry-run") {
        const changes: Record<string, { before: any; after: any }> = {};
        for (const [k, nextVal] of Object.entries(allowlistedUpdates)) {
          if (existing[k] !== nextVal) {
            changes[k] = { before: existing[k] ?? null, after: nextVal };
          }
        }
        preview.push({ id, name: String(existing.name || id), changes });
        continue;
      }

      const ownership = await store.getDoc(`groupOwnership/${id}`).catch(() => null);
      const beforeSnap = toCounterSnapshot({ ...existing, id }, ownership);

      if (action === "delete") {
        const meta = await store.getDoc(`${GROUP_IMPORT_META_COLLECTION}/${id}`).catch(() => null);
        await store.deleteDoc(`groups/${id}`);
        await store.deleteDoc(`groupOwnership/${id}`).catch(() => {});
        if (meta) {
          await store.deleteDoc(`${GROUP_IMPORT_META_COLLECTION}/${id}`).catch(() => {});
          if (meta.normalizedLinkHash) {
            const linkDoc = await store
              .getDoc(`${GROUP_LINKS_COLLECTION}/${meta.normalizedLinkHash}`)
              .catch(() => null);
            if (linkDoc?.groupId === id) {
              await store.deleteDoc(`${GROUP_LINKS_COLLECTION}/${meta.normalizedLinkHash}`).catch(() => {});
            }
          }
        }
        deltaList.push(computeGroupCounterDeltas(beforeSnap, null));
        updatedIds.push(id);
        continue;
      }

      const patch: Record<string, any> = { updatedAt: nowIso };
      if (action === "approve") {
        patch.status = "approved";
        patch.changesRequested = false;
      } else if (action === "reject") {
        patch.status = "rejected";
        patch.rejectionReason = cleanReason;
      } else if (action === "hide") {
        patch.hidden = true;
        if (cleanReason) patch.moderationReason = cleanReason;
      } else if (action === "unhide") {
        patch.hidden = false;
        patch.moderationReason = null;
      } else if (action === "suspend") {
        patch.status = "suspended";
        patch.moderationReason = cleanReason;
      } else if (action === "edit") {
        Object.assign(patch, allowlistedUpdates);
      }

      await store.setDocMerge(`groups/${id}`, patch);
      const afterSnap = toCounterSnapshot({ ...existing, ...patch, id }, ownership);
      deltaList.push(computeGroupCounterDeltas(beforeSnap, afterSnap));
      updatedIds.push(id);
    } catch {
      failedIds.push(id);
    }
  }

  if (action === "edit" && mode === "dry-run") {
    return {
      status: 200,
      body: {
        success: true,
        mode: "dry-run",
        action: "edit",
        preview,
        notFoundIds,
      },
    };
  }

  const mergedDeltas = mergeCounterDeltaMaps(deltaList);
  if (hasNonZeroCounterDeltas(mergedDeltas)) {
    await applyCounterDeltasNonNegative(store, mergedDeltas, nowIso);
  }

  const auditId = `audit_bulk_act_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  if (updatedIds.length > 0) {
    await store
      .writeAuditLog(auditId, {
        action: "BULK_GROUP_ACTION",
        details: `bulk:${action as BulkActionType} applied to ${updatedIds.length} group(s).`,
        bulkAction: action,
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
    status: 200,
    body: {
      success: failedIds.length === 0,
      action,
      updatedIds,
      notFoundIds,
      failedIds,
      appliedDeltas: mergedDeltas,
      auditId: updatedIds.length > 0 ? auditId : undefined,
    },
  };
}

export async function runBulkImportHistoryCore(
  store: BulkImportStore,
  env?: Record<string, any> | null
): Promise<BulkCoreResult> {
  const [batches, metas, settingsDoc, counterDoc] = await Promise.all([
    store.listCollection(IMPORT_BATCHES_COLLECTION, 200).catch((): Array<{ id: string; [key: string]: any }> => []),
    store.listCollection(GROUP_IMPORT_META_COLLECTION, 5000).catch((): Array<{ id: string; [key: string]: any }> => []),
    store.getDoc(BULK_IMPORT_SETTINGS_DOC).catch(() => null),
    store.getDoc(BULK_IMPORT_DAILY_COUNTER_DOC).catch(() => null),
  ]);

  batches.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  const cfg = resolveBulkImportConfig(settingsDoc, env);
  const todayKey = todayUtcKey();
  const groupToBatch: Record<string, string> = {};
  for (const m of metas) {
    if (m?.groupId && m?.batchId && !m.rolledBackAt) {
      groupToBatch[m.groupId] = m.batchId;
    }
  }

  return {
    status: 200,
    body: {
      success: true,
      batches,
      groupToBatch,
      config: {
        enabled: cfg.enabled,
        dailyWriteBudget: cfg.dailyWriteBudget,
        killedByEnv: cfg.killedByEnv,
        writesUsedToday: counterDoc?.date === todayKey ? Number(counterDoc?.writesUsed || 0) : 0,
        sparkDailyWriteLimit: BULK_IMPORT_LIMITS.sparkDailyWriteLimit,
      },
    },
  };
}

export async function runUpdateBulkImportConfigCore(
  store: BulkImportStore,
  actor: BulkActor,
  rawBody: unknown
): Promise<BulkCoreResult> {
  const body = sanitizeRowPlainObject(rawBody);
  if (!body) {
    return { status: 400, body: { success: false, error: "Invalid JSON payload." } };
  }
  const enabled = typeof body.enabled === "boolean" ? body.enabled : undefined;
  const rawBudget = body.dailyWriteBudget !== undefined ? Number(body.dailyWriteBudget) : undefined;
  if (
    rawBudget !== undefined &&
    (!Number.isFinite(rawBudget) || rawBudget < 100 || rawBudget > BULK_IMPORT_LIMITS.sparkDailyWriteLimit)
  ) {
    return {
      status: 400,
      body: {
        success: false,
        error: `Daily write budget must be between 100 and ${BULK_IMPORT_LIMITS.sparkDailyWriteLimit}.`,
      },
    };
  }
  const existing = (await store.getDoc(BULK_IMPORT_SETTINGS_DOC).catch(() => null)) || {};
  const nowIso = new Date().toISOString();
  const next = {
    enabled: enabled !== undefined ? enabled : existing.enabled !== false,
    dailyWriteBudget:
      rawBudget !== undefined ? Math.floor(rawBudget) : Number(existing.dailyWriteBudget || BULK_IMPORT_LIMITS.defaultDailyWriteBudget),
    updatedAt: nowIso,
    updatedBy: actor.uid || "webmaster",
  };
  await store.setDocMerge(BULK_IMPORT_SETTINGS_DOC, next);
  return { status: 200, body: { success: true, config: next } };
}

export async function runBulkImportRollbackCore(
  store: BulkImportStore,
  actor: BulkActor,
  rawBody: unknown
): Promise<BulkCoreResult> {
  const body = sanitizeRowPlainObject(rawBody);
  if (!body) {
    return { status: 400, body: { success: false, error: "Invalid JSON payload." } };
  }

  const batchId = typeof body.batchId === "string" ? body.batchId.trim() : "";
  if (!VALID_ID_RE.test(batchId)) {
    return { status: 400, body: { success: false, error: "Valid batchId is required." } };
  }
  const mode = body.mode === "apply" ? "apply" : body.mode === "dry-run" ? "dry-run" : "";
  if (!mode) {
    return { status: 400, body: { success: false, error: "Expected mode 'dry-run' or 'apply'." } };
  }
  if (mode === "apply") {
    const phrase = typeof body.confirmationPhrase === "string" ? body.confirmationPhrase.trim() : "";
    if (phrase !== ROLLBACK_BATCH_CONFIRMATION_PHRASE) {
      return {
        status: 400,
        body: {
          success: false,
          error: `Type "${ROLLBACK_BATCH_CONFIRMATION_PHRASE}" to confirm rollback.`,
        },
      };
    }
  }

  const batchDoc = await store.getDoc(`${IMPORT_BATCHES_COLLECTION}/${batchId}`).catch(() => null);
  if (!batchDoc) {
    return { status: 404, body: { success: false, error: "Import batch not found." } };
  }

  const metas = await store
    .queryField(GROUP_IMPORT_META_COLLECTION, "batchId", batchId, 2000)
    .catch(() => []);

  const eligible: Array<{ groupId: string; name: string; platform: string; status: string; joinUrl: string; normalizedLinkHash: string }> = [];
  const ineligible: Array<{ groupId: string; name: string; reason: string }> = [];

  for (const meta of metas) {
    const gid = String(meta.groupId || meta.id || "");
    if (!gid || meta.rolledBackAt) continue;

    const grp = await store.getDoc(`groups/${gid}`).catch(() => null);
    if (!grp) {
      ineligible.push({ groupId: gid, name: "(deleted)", reason: "Group no longer exists." });
      continue;
    }

    const status = String(grp.status || "").toLowerCase();
    if (status === "approved") {
      ineligible.push({
        groupId: gid,
        name: String(grp.name || gid),
        reason: "Group is approved and cannot be rolled back.",
      });
      continue;
    }
    const statusAllowed =
      status === "pending" || status === "rejected" || grp.hidden === true;
    if (!statusAllowed) {
      ineligible.push({
        groupId: gid,
        name: String(grp.name || gid),
        reason: `Status "${status}" is not eligible for rollback.`,
      });
      continue;
    }

    if (String(grp.updatedAt || "") !== String(meta.importedAt || "")) {
      ineligible.push({
        groupId: gid,
        name: String(grp.name || gid),
        reason: "Group was edited since import (updatedAt changed).",
      });
      continue;
    }

    const currentHash = await computeCanonicalRowHash({
      name: String(grp.name || ""),
      tagline: String(grp.tagline || ""),
      platform: String(grp.platform || ""),
      categoryId: String(grp.categoryId || ""),
      contentType: String(grp.contentType || "General Discussion"),
      language: String(grp.language || "Hindi"),
      state: String(grp.state || ""),
      district: String(grp.district || ""),
      city: String(grp.city || ""),
      description: String(grp.description || ""),
      rules: String(grp.rules || ""),
      minimumAge: String(grp.minimumAge || "All Ages"),
      tags: Array.isArray(grp.tags) ? grp.tags : [],
      joinUrl: String(grp.joinUrl || ""),
      logoUrl: String(grp.logoUrl || ""),
    });
    if (meta.rowHash && currentHash !== meta.rowHash) {
      ineligible.push({
        groupId: gid,
        name: String(grp.name || gid),
        reason: "Group content no longer matches imported rowHash.",
      });
      continue;
    }

    if (Number(grp.reportCount || 0) > 0) {
      ineligible.push({
        groupId: gid,
        name: String(grp.name || gid),
        reason: "Group has reports attached.",
      });
      continue;
    }
    const reportDocs = await store.queryField("reports", "groupId", gid, 1).catch(() => []);
    if (reportDocs.length > 0) {
      ineligible.push({
        groupId: gid,
        name: String(grp.name || gid),
        reason: "Group has report documents attached.",
      });
      continue;
    }

    eligible.push({
      groupId: gid,
      name: String(grp.name || gid),
      platform: String(grp.platform || ""),
      status,
      joinUrl: String(grp.joinUrl || ""),
      normalizedLinkHash: String(meta.normalizedLinkHash || ""),
    });
  }

  const csvPreview = buildCsvDocument(
    ["Group ID", "Name", "Platform", "Status", "Join URL"],
    eligible.map((e) => [e.groupId, e.name, e.platform, e.status, e.joinUrl])
  );

  if (mode === "dry-run") {
    return {
      status: 200,
      body: {
        success: true,
        mode: "dry-run",
        batchId,
        eligibleCount: eligible.length,
        ineligibleCount: ineligible.length,
        eligible,
        ineligible,
        csvPreview,
      },
    };
  }

  const nowIso = new Date().toISOString();
  const deltaList: CounterDeltaMap[] = [];
  let deletedCount = 0;

  for (const item of eligible) {
    const grp = await store.getDoc(`groups/${item.groupId}`).catch(() => null);
    if (!grp) continue;
    const beforeSnap = toCounterSnapshot({ ...grp, id: item.groupId }, null);
    await store.deleteDoc(`groups/${item.groupId}`);
    await store.setDocMerge(`${GROUP_IMPORT_META_COLLECTION}/${item.groupId}`, {
      rolledBackAt: nowIso,
      rolledBackBy: actor.uid || "webmaster",
    });
    if (item.normalizedLinkHash) {
      const linkDoc = await store
        .getDoc(`${GROUP_LINKS_COLLECTION}/${item.normalizedLinkHash}`)
        .catch(() => null);
      if (linkDoc?.groupId === item.groupId) {
        await store.deleteDoc(`${GROUP_LINKS_COLLECTION}/${item.normalizedLinkHash}`).catch(() => {});
      }
    }
    deltaList.push(computeGroupCounterDeltas(beforeSnap, null));
    deletedCount++;
  }

  const mergedDeltas = mergeCounterDeltaMaps(deltaList);
  if (hasNonZeroCounterDeltas(mergedDeltas)) {
    await applyCounterDeltasNonNegative(store, mergedDeltas, nowIso);
  }

  const prevCounts = batchDoc.counts || {};
  const nextStatus =
    ineligible.length === 0 && deletedCount > 0 ? "rolled_back" : deletedCount > 0 ? "partial_rollback" : batchDoc.status;
  await store.setDocMerge(`${IMPORT_BATCHES_COLLECTION}/${batchId}`, {
    status: nextStatus,
    counts: {
      ...prevCounts,
      rolledBack: Number(prevCounts.rolledBack || 0) + deletedCount,
    },
    rollbackAt: nowIso,
    rollbackBy: actor.uid || "webmaster",
    updatedAt: nowIso,
  });

  const auditId = `audit_bulk_rb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await store
    .writeAuditLog(auditId, {
      action: "BULK_GROUP_IMPORT_ROLLBACK",
      details: `Rolled back ${deletedCount} eligible group(s) from batch ${batchId}; skipped ${ineligible.length} ineligible.`,
      batchId,
      deletedCount,
      ineligibleCount: ineligible.length,
      adminUid: actor.uid || "webmaster",
      adminEmail: actor.email,
      actorUid: actor.uid || "webmaster",
      actorEmail: actor.email,
      createdAt: nowIso,
      timestamp: nowIso,
    })
    .catch(() => {});

  if (deletedCount > 0 && store.invalidateCaches) {
    await store.invalidateCaches().catch(() => {});
  }

  return {
    status: 200,
    body: {
      success: true,
      mode: "apply",
      batchId,
      deletedCount,
      ineligibleCount: ineligible.length,
      ineligible,
      status: nextStatus,
      auditId,
    },
  };
}
