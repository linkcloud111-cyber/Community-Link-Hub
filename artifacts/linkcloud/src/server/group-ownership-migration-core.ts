/**
 * Shared webmaster-only migration core for stripping legacy ownership fields off
 * publicly readable `groups/{id}` documents after ensuring `groupOwnership/{id}`
 * holds the authoritative ownership record.
 *
 * Firestore Security Rules cannot hide individual fields inside a readable document.
 * Any legacy `groups/{id}` written before this change continues exposing legacy fields
 * listed in `GROUP_OWNERSHIP_FIELD_KEYS` until the owner executes dry-run -> apply.
 */

import {
  GROUP_OWNERSHIP_FIELD_KEYS,
  MIGRATE_OWNERSHIP_CONFIRMATION_PHRASE,
  listLegacyOwnershipFields,
} from "../lib/group-validation";

export { MIGRATE_OWNERSHIP_CONFIRMATION_PHRASE };
const MAX_MIGRATION_SCAN_LIMIT = 5000;
const DEFAULT_MIGRATION_SCAN_LIMIT = 2000;
const MAX_SAMPLE_IDS = 25;

export interface OwnershipMigrationStore {
  listGroups: (maxDocs: number) => Promise<Array<{ id: string; [key: string]: any }>>;
  getOwnership: (groupId: string) => Promise<Record<string, any> | null>;
  upsertOwnership: (groupId: string, data: Record<string, any>) => Promise<void>;
  stripOwnershipFields: (
    groupId: string,
    setData: Record<string, any>,
    deleteFields: string[]
  ) => Promise<void>;
  writeAuditLog: (docId: string, data: Record<string, any>) => Promise<void>;
  invalidateCaches?: () => Promise<void>;
}

export interface OwnershipMigrationActor {
  uid: string;
  email: string;
}

export interface OwnershipMigrationResult {
  status: number;
  body: Record<string, any>;
}

export async function runGroupOwnershipMigrationCore(
  store: OwnershipMigrationStore,
  actor: OwnershipMigrationActor,
  rawBody: unknown
): Promise<OwnershipMigrationResult> {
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
    if (phrase !== MIGRATE_OWNERSHIP_CONFIRMATION_PHRASE) {
      return {
        status: 400,
        body: {
          success: false,
          error: `Confirmation phrase mismatch. Type "${MIGRATE_OWNERSHIP_CONFIRMATION_PHRASE}" to apply.`,
        },
      };
    }
  }

  const requestedLimit = Number(body.limit);
  const scanLimit =
    Number.isFinite(requestedLimit) && requestedLimit >= 1
      ? Math.min(Math.floor(requestedLimit), MAX_MIGRATION_SCAN_LIMIT)
      : DEFAULT_MIGRATION_SCAN_LIMIT;

  const groups = await store.listGroups(scanLimit);
  const fieldCounts: Record<string, number> = {};
  for (const key of GROUP_OWNERSHIP_FIELD_KEYS) fieldCounts[key] = 0;

  const candidates: Array<{ doc: { id: string; [key: string]: any }; fields: string[] }> = [];
  for (const g of groups) {
    if (!g?.id) continue;
    const legacyFields = listLegacyOwnershipFields(g);
    if (legacyFields.length > 0) {
      candidates.push({ doc: g, fields: legacyFields });
      for (const f of legacyFields) {
        fieldCounts[f] = (fieldCounts[f] || 0) + 1;
      }
    }
  }

  const nowIso = new Date().toISOString();
  const sampleGroupIds = candidates.slice(0, MAX_SAMPLE_IDS).map((c) => c.doc.id);

  if (mode === "dry-run") {
    let missingOwnershipCount = 0;
    for (const c of candidates) {
      const existingOwn = await store.getOwnership(c.doc.id).catch(() => null);
      if (!existingOwn) missingOwnershipCount += 1;
    }
    return {
      status: 200,
      body: {
        success: true,
        mode: "dry-run",
        scannedCount: groups.length,
        groupsNeedingMigration: candidates.length,
        missingOwnershipDocsToBackfill: missingOwnershipCount,
        legacyFieldKeysChecked: [...GROUP_OWNERSHIP_FIELD_KEYS],
        fieldCounts,
        sampleGroupIds,
        truncated: groups.length >= scanLimit,
        timestamp: nowIso,
      },
    };
  }

  let migratedCount = 0;
  let backfilledOwnershipCount = 0;
  const failedIds: string[] = [];

  for (const c of candidates) {
    const g = c.doc;
    try {
      const existingOwn = await store.getOwnership(g.id).catch(() => null);
      const legacyUid = String(
        g.submittedBy || g.submitterUid || g.ownerUid || g.ownerId || g.userId || g.authorFirebaseUid || ""
      ).trim();
      const safeUid = legacyUid === "deleted" ? "" : legacyUid;
      const legacyName =
        typeof g.submittedByName === "string" && g.submittedByName !== "Deleted User"
          ? g.submittedByName.trim().slice(0, 100)
          : "";
      const legacyEmail =
        typeof g.submittedByEmail === "string" ? g.submittedByEmail.trim().slice(0, 150) : "";
      const submitterType = g.submitterType === "visitor" || !safeUid ? "visitor" : "user";

      const needsBackfill =
        !existingOwn ||
        (safeUid && !existingOwn.submittedBy) ||
        (legacyName && !existingOwn.submittedByName) ||
        (legacyEmail && !existingOwn.submittedByEmail);

      if (needsBackfill && (safeUid || legacyName || legacyEmail || !existingOwn)) {
        // Step 1: Always persist groupOwnership BEFORE deleting legacy fields from groups/{id}
        await store.upsertOwnership(g.id, {
          groupId: g.id,
          submittedBy: existingOwn?.submittedBy || safeUid,
          ownerUid: existingOwn?.ownerUid || existingOwn?.submittedBy || safeUid,
          submitterType: existingOwn?.submitterType || submitterType,
          submittedByName: existingOwn?.submittedByName || legacyName,
          submittedByEmail: existingOwn?.submittedByEmail || legacyEmail,
          migratedAt: nowIso,
          updatedAt: nowIso,
          ...(existingOwn?.createdAt ? {} : { createdAt: g.createdAt || nowIso }),
        });
        backfilledOwnershipCount += 1;
      }

      const wasDeletedMarker =
        g.submittedBy === "deleted" ||
        g.submittedByName === "Deleted User" ||
        g.submitterDeleted === true;

      // Step 2: Delete every legacy ownership key from the publicly readable groups/{id} doc
      await store.stripOwnershipFields(
        g.id,
        {
          ...(wasDeletedMarker ? { submitterDeleted: true } : {}),
          updatedAt: nowIso,
        },
        c.fields
      );
      migratedCount += 1;
    } catch {
      failedIds.push(g.id);
    }
  }

  const auditId = `audit_own_mig_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await store
    .writeAuditLog(auditId, {
      action: "GROUP_OWNERSHIP_MIGRATION_APPLIED",
      details: `Migrated ${migratedCount}/${candidates.length} group(s); backfilled ${backfilledOwnershipCount} groupOwnership doc(s); ${failedIds.length} failed.`,
      adminUid: actor.uid || "webmaster",
      adminEmail: actor.email,
      actorUid: actor.uid || "webmaster",
      actorEmail: actor.email,
      scannedCount: groups.length,
      migratedCount,
      backfilledOwnershipCount,
      failedCount: failedIds.length,
      fieldCounts,
      createdAt: nowIso,
      timestamp: nowIso,
    })
    .catch(() => {});

  if (store.invalidateCaches) {
    await store.invalidateCaches().catch(() => {});
  }

  return {
    status: failedIds.length > 0 && migratedCount === 0 ? 500 : 200,
    body: {
      success: failedIds.length === 0,
      mode: "apply",
      scannedCount: groups.length,
      groupsNeedingMigration: candidates.length,
      migratedCount,
      backfilledOwnershipCount,
      failedCount: failedIds.length,
      failedIds: failedIds.slice(0, MAX_SAMPLE_IDS),
      auditId,
      fieldCounts,
      truncated: groups.length >= scanLimit,
      timestamp: nowIso,
    },
  };
}
