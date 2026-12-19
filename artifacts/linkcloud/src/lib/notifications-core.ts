/**
 * Single shared notification identity & deduplication module.
 * Ensures state-transition notifications use deterministic document IDs
 * (`type + entityId + transition` scoped by recipient `userId`) and
 * create-if-absent semantics so retries, reloads, or double clicks never create duplicates.
 */

export const DEDUP_CONFIRMATION_PHRASE = "APPLY NOTIFICATION DEDUP";

export interface DeterministicNotificationInput {
  userId: string;
  type: string;
  entityId: string;
  transition: string;
}

function sanitizeIdPart(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}

export function buildDeterministicNotificationId(
  input: DeterministicNotificationInput
): string {
  const uidPart = sanitizeIdPart(input.userId || "anon");
  const typePart = sanitizeIdPart(input.type || "system");
  const entityPart = sanitizeIdPart(input.entityId || "global");
  const transitionPart = sanitizeIdPart(input.transition || "event");
  return `notif_${uidPart}_${typePart}_${entityPart}_${transitionPart}`.slice(0, 180);
}

export interface NotificationDedupRecord {
  id: string;
  userId?: string;
  uid?: string;
  type?: string;
  title?: string;
  message?: string;
  entityId?: string;
  transition?: string;
  createdAt?: any;
  read?: boolean;
}

export interface NotificationDedupPlan {
  scanned: number;
  groupsWithDuplicates: number;
  keptCount: number;
  toDeleteIds: string[];
  sample: Array<{
    key: string;
    keptId: string;
    deleteIds: string[];
    title: string;
    count: number;
  }>;
}

function toTimestampMs(val: any): number {
  if (!val) return Number.MAX_SAFE_INTEGER;
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val?.toMillis === "function") return val.toMillis();
  if (typeof val?.seconds === "number") return val.seconds * 1000;
  if (typeof val === "string") {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? Number.MAX_SAFE_INTEGER : parsed;
  }
  return Number.MAX_SAFE_INTEGER;
}

function buildDedupGroupKey(doc: NotificationDedupRecord): string {
  const uid = String(doc.userId || doc.uid || "").trim();
  const type = String(doc.type || "system").trim().toLowerCase();
  const entityId = String(doc.entityId || "").trim().toLowerCase();
  const transition = String(doc.transition || "").trim().toLowerCase();
  if (entityId && transition) {
    return `${uid}|${type}|${entityId}|${transition}`;
  }
  const title = String(doc.title || "").trim().toLowerCase();
  const message = String(doc.message || "").trim().toLowerCase();
  return `${uid}|${type}|${title}|${message}`;
}

/**
 * Pure dry-run planner: groups duplicate notifications per user/event,
 * keeps the OLDEST document in each group, and returns IDs to remove.
 */
export function computeNotificationDedupPlan(
  docs: ReadonlyArray<NotificationDedupRecord>
): NotificationDedupPlan {
  const groups = new Map<string, NotificationDedupRecord[]>();
  for (const doc of docs) {
    if (!doc || !doc.id) continue;
    const key = buildDedupGroupKey(doc);
    const list = groups.get(key) || [];
    list.push(doc);
    groups.set(key, list);
  }

  let groupsWithDuplicates = 0;
  let keptCount = 0;
  const toDeleteIds: string[] = [];
  const sample: NotificationDedupPlan["sample"] = [];

  for (const [key, list] of groups.entries()) {
    const sorted = [...list].sort((a, b) => {
      const diff = toTimestampMs(a.createdAt) - toTimestampMs(b.createdAt);
      if (diff !== 0) return diff;
      return String(a.id).localeCompare(String(b.id));
    });
    const kept = sorted[0];
    keptCount += 1;
    if (sorted.length > 1) {
      groupsWithDuplicates += 1;
      const deleteIds = sorted.slice(1).map((d) => d.id);
      toDeleteIds.push(...deleteIds);
      if (sample.length < 15) {
        sample.push({
          key,
          keptId: kept.id,
          deleteIds,
          title: String(kept.title || kept.type || "Notification"),
          count: sorted.length,
        });
      }
    }
  }

  return {
    scanned: docs.length,
    groupsWithDuplicates,
    keptCount,
    toDeleteIds,
    sample,
  };
}
