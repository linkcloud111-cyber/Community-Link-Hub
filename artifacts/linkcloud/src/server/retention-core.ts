import {
  DEFAULT_RETENTION_MAX_DELETES_PER_RUN,
  LEGACY_COLLECTION_ALIASES,
  NEVER_AUTO_DELETE_COLLECTIONS,
  normalizeRetentionPolicy,
  type RetentionPolicyKey,
  type RetentionRuleConfig,
} from "../lib/retention-policy";

export interface RetentionStore {
  listCollection: (collection: string, maxDocs: number) => Promise<Array<Record<string, any> & { id: string }>>;
  deleteDoc: (collection: string, id: string) => Promise<void>;
  writeAuditLog: (docId: string, data: Record<string, any>) => Promise<void>;
}

const PROTECTED_SET = new Set<string>(NEVER_AUTO_DELETE_COLLECTIONS);
const RESOLVED_STATUS_SET = new Set(["resolved", "closed", "dismissed", "replied", "reviewed", "approved", "rejected", "rejected_with_reason"]);

function parseDocTimestampMs(doc: Record<string, any>): number | null {
  const candidates = [doc.createdAt, doc.timestampIso, doc.timestamp, doc.updatedAt];
  for (const val of candidates) {
    if (!val) continue;
    if (typeof val === "number" && Number.isFinite(val)) return val;
    if (typeof val?.toMillis === "function") return val.toMillis();
    if (typeof val?.seconds === "number") return val.seconds * 1000;
    if (typeof val === "string") {
      const parsed = Date.parse(val);
      if (!Number.isNaN(parsed)) return parsed;
    }
  }
  return null;
}

function matchesRule(doc: Record<string, any>, rule: RetentionRuleConfig, cutoffMs: number): "eligible" | "skip_hold" | "skip" {
  if (doc.legalHold === true) return "skip_hold";
  if (rule.filterReadOnly && doc.read !== true) return "skip";
  if (rule.filterUnreadOnly && doc.read === true) return "skip";
  if (rule.filterResolvedOnly) {
    const st = String(doc.status || "").trim().toLowerCase();
    if (!RESOLVED_STATUS_SET.has(st)) return "skip";
  }
  const ts = parseDocTimestampMs(doc);
  if (ts === null || ts > cutoffMs) return "skip";
  return "eligible";
}

export async function runDataRetentionCore(
  store: RetentionStore,
  actor: { uid: string; email: string },
  body?: any
): Promise<{ status: number; body: Record<string, any> }> {
  const dryRun = body?.dryRun !== false;
  const nowMs = Number.isFinite(Number(body?.nowMs)) ? Number(body.nowMs) : Date.now();
  const maxDeletes = Math.min(
    Math.max(Number(body?.maxDeletes || DEFAULT_RETENTION_MAX_DELETES_PER_RUN), 1),
    DEFAULT_RETENTION_MAX_DELETES_PER_RUN
  );
  const policy = normalizeRetentionPolicy(body?.policy);

  const summaryByRule: Record<
    string,
    { collection: string; scanned: number; eligible: number; deleted: number; skippedLegalHold: number }
  > = {};
  const candidates: Array<{ ruleKey: string; collection: string; id: string; ts: number }> = [];
  let totalEligible = 0;
  let skippedLegalHold = 0;

  for (const key of Object.keys(policy) as RetentionPolicyKey[]) {
    const rule = policy[key];
    if (!rule.enabled) continue;
    if (PROTECTED_SET.has(rule.collection)) continue;

    const cutoffMs = nowMs - rule.days * 86_400_000;
    const colsToScan = [rule.collection, ...(LEGACY_COLLECTION_ALIASES[rule.collection] || [])];
    const stat = {
      collection: rule.collection,
      scanned: 0,
      eligible: 0,
      deleted: 0,
      skippedLegalHold: 0,
    };

    for (const col of colsToScan) {
      if (PROTECTED_SET.has(col)) continue;
      const docs = await store.listCollection(col, 1000).catch(() => []);
      stat.scanned += docs.length;
      for (const doc of docs) {
        if (!doc?.id) continue;
        const verdict = matchesRule(doc, rule, cutoffMs);
        if (verdict === "skip_hold") {
          stat.skippedLegalHold += 1;
          skippedLegalHold += 1;
          continue;
        }
        if (verdict === "eligible") {
          stat.eligible += 1;
          totalEligible += 1;
          candidates.push({
            ruleKey: key,
            collection: col,
            id: doc.id,
            ts: parseDocTimestampMs(doc) ?? 0,
          });
        }
      }
    }

    summaryByRule[key] = stat;
  }

  // Always process oldest-first across eligible candidates
  candidates.sort((a, b) => a.ts - b.ts || a.id.localeCompare(b.id));

  // Deduplicate if both read/unread notification rules scanned the same collection
  const seenPaths = new Set<string>();
  const uniqueCandidates = candidates.filter((c) => {
    const p = `${c.collection}/${c.id}`;
    if (seenPaths.has(p)) return false;
    seenPaths.add(p);
    return true;
  });

  if (dryRun) {
    return {
      status: 200,
      body: {
        success: true,
        dryRun: true,
        maxDeletes,
        totalEligible: uniqueCandidates.length,
        skippedLegalHold,
        totalDeleted: 0,
        summaryByRule,
      },
    };
  }

  const batch = uniqueCandidates.slice(0, maxDeletes);
  let totalDeleted = 0;
  for (const item of batch) {
    await store.deleteDoc(item.collection, item.id);
    if (summaryByRule[item.ruleKey]) {
      summaryByRule[item.ruleKey].deleted += 1;
    }
    totalDeleted += 1;
  }

  const nowIso = new Date(nowMs).toISOString();
  await store
    .writeAuditLog(`retention_${nowMs.toString(36)}`, {
      action: "DATA_RETENTION_RUN",
      category: "maintenance",
      actorUid: actor.uid,
      actorEmail: actor.email,
      targetType: "retention",
      summary: `Data retention deleted ${totalDeleted} expired record(s) (skipped ${skippedLegalHold} legal-hold).`,
      counts: Object.fromEntries(
        Object.entries(summaryByRule).map(([k, v]) => [k, v.deleted])
      ),
      totalDeleted,
      skippedLegalHold,
      createdAt: nowIso,
      timestamp: nowIso,
    })
    .catch(() => {});

  return {
    status: 200,
    body: {
      success: true,
      dryRun: false,
      maxDeletes,
      totalEligible: uniqueCandidates.length,
      totalDeleted,
      skippedLegalHold,
      remainingEligible: Math.max(0, uniqueCandidates.length - totalDeleted),
      summaryByRule,
    },
  };
}
