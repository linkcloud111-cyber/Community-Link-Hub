/**
 * Single batched, short-cached display-name resolver.
 * Never performs 1 read per row; always prefers live user profile data over
 * stale copied name fields (`submittedByName`, etc.).
 */

import { MS_PER_MINUTE } from "./auth-policy";

export const PERSON_CACHE_TTL_MS = 5 * MS_PER_MINUTE;
export const DELETED_USER_LABEL = "Deleted user";

export interface PersonRecordLike {
  uid?: string;
  id?: string;
  displayName?: string | null;
  username?: string | null;
  email?: string | null;
  status?: string | null;
  deletedReason?: string | null;
  deletionReason?: string | null;
  reason?: string | null;
}

export interface DeletedPersonRecordLike {
  reason?: string | null;
  deletedReason?: string | null;
  deletionReason?: string | null;
}

export interface ResolvedPerson {
  label: string;
  status: "active" | "deleted" | "visitor";
  email?: string;
  accountStatus?: string;
  deletedReason?: string;
}

export function resolvePersonFromMaps(opts: {
  uid?: string | null;
  isVisitor?: boolean;
  fallbackName?: string | null;
  fallbackEmail?: string | null;
  usersByUid?: Map<string, PersonRecordLike> | null;
  deletedByUid?: Map<string, DeletedPersonRecordLike> | null;
  viewerIsWebmaster?: boolean;
}): ResolvedPerson {
  const uid = typeof opts.uid === "string" ? opts.uid.trim() : "";
  const isVisitor = Boolean(opts.isVisitor || !uid || uid === "visitor" || uid === "public-visitor");

  if (isVisitor) {
    const cleanName = typeof opts.fallbackName === "string" ? opts.fallbackName.trim() : "";
    const cleanEmail = typeof opts.fallbackEmail === "string" ? opts.fallbackEmail.trim() : "";
    return {
      label: cleanName || "Public Visitor",
      status: "visitor",
      email: cleanEmail || undefined,
      accountStatus: "visitor",
    };
  }

  const liveUser = opts.usersByUid?.get(uid);
  const deletedMeta = opts.deletedByUid?.get(uid);

  const isDeleted =
    !liveUser && Boolean(deletedMeta)
      ? true
      : String(liveUser?.status || "").toLowerCase() === "deleted";

  if (isDeleted) {
    const rawReason =
      deletedMeta?.reason ||
      deletedMeta?.deletedReason ||
      deletedMeta?.deletionReason ||
      liveUser?.deletedReason ||
      liveUser?.deletionReason ||
      liveUser?.reason ||
      "";
    const cleanReason = typeof rawReason === "string" ? rawReason.trim() : "";
    return {
      label: DELETED_USER_LABEL,
      status: "deleted",
      accountStatus: "deleted",
      deletedReason: opts.viewerIsWebmaster && cleanReason ? cleanReason : undefined,
    };
  }

  if (liveUser) {
    const liveName =
      (typeof liveUser.displayName === "string" && liveUser.displayName.trim()) ||
      (typeof liveUser.username === "string" && liveUser.username.trim()) ||
      (typeof liveUser.email === "string" && liveUser.email.trim()) ||
      "";
    const liveEmail =
      typeof liveUser.email === "string" && liveUser.email.trim()
        ? liveUser.email.trim()
        : undefined;
    const liveStatus =
      typeof liveUser.status === "string" && liveUser.status.trim()
        ? liveUser.status.trim().toLowerCase()
        : "active";
    if (liveName) {
      return {
        label: liveName,
        status: "active",
        email: liveEmail,
        accountStatus: liveStatus,
      };
    }
  }

  // If the UID is not present in a loaded users map, treat as deleted rather than showing stale copy
  if (opts.usersByUid && opts.usersByUid.size > 0 && !liveUser) {
    return {
      label: DELETED_USER_LABEL,
      status: "deleted",
      accountStatus: "deleted",
    };
  }

  const fallback =
    (typeof opts.fallbackName === "string" && opts.fallbackName.trim()) ||
    (typeof opts.fallbackEmail === "string" && opts.fallbackEmail.trim()) ||
    "Member";
  const fallbackEmail =
    typeof opts.fallbackEmail === "string" && opts.fallbackEmail.trim()
      ? opts.fallbackEmail.trim()
      : undefined;
  return {
    label: fallback,
    status: "active",
    email: fallbackEmail,
    accountStatus: "active",
  };
}

export function createBatchedPersonResolver(opts: {
  fetchUsersByIds: (uids: string[]) => Promise<Map<string, PersonRecordLike>>;
  fetchDeletedByIds?: (uids: string[]) => Promise<Map<string, DeletedPersonRecordLike>>;
  ttlMs?: number;
  viewerIsWebmaster?: boolean;
}) {
  const ttlMs = typeof opts.ttlMs === "number" && opts.ttlMs > 0 ? opts.ttlMs : PERSON_CACHE_TTL_MS;
  const cache = new Map<string, { value: ResolvedPerson; expiresAt: number }>();
  const inFlight = new Map<string, Promise<ResolvedPerson>>();

  async function resolveMany(rawUids: ReadonlyArray<string | null | undefined>): Promise<Map<string, ResolvedPerson>> {
    const now = Date.now();
    const unique = Array.from(
      new Set(
        rawUids
          .map((u) => (typeof u === "string" ? u.trim() : ""))
          .filter((u) => u && u !== "visitor" && u !== "public-visitor")
      )
    );

    const result = new Map<string, ResolvedPerson>();
    const missing: string[] = [];
    const pendingWaits: Array<Promise<void>> = [];

    for (const uid of unique) {
      const hit = cache.get(uid);
      if (hit && hit.expiresAt > now) {
        result.set(uid, hit.value);
        continue;
      }
      const inflight = inFlight.get(uid);
      if (inflight) {
        pendingWaits.push(
          inflight.then((val) => {
            result.set(uid, val);
          })
        );
        continue;
      }
      missing.push(uid);
    }

    if (missing.length > 0) {
      let resolveBatch!: (data: {
        users: Map<string, PersonRecordLike>;
        deleted: Map<string, DeletedPersonRecordLike>;
      }) => void;
      const batchPromise = new Promise<{
        users: Map<string, PersonRecordLike>;
        deleted: Map<string, DeletedPersonRecordLike>;
      }>((resolve) => {
        resolveBatch = resolve;
      });

      for (const uid of missing) {
        const p = batchPromise.then(({ users, deleted }) =>
          resolvePersonFromMaps({
            uid,
            usersByUid: users,
            deletedByUid: deleted,
            viewerIsWebmaster: opts.viewerIsWebmaster,
          })
        );
        inFlight.set(uid, p);
      }

      try {
        const [users, deleted] = await Promise.all([
          opts.fetchUsersByIds(missing),
          opts.fetchDeletedByIds ? opts.fetchDeletedByIds(missing) : Promise.resolve(new Map()),
        ]);
        resolveBatch({ users, deleted });
        const expiresAt = Date.now() + ttlMs;
        for (const uid of missing) {
          const resolved = resolvePersonFromMaps({
            uid,
            usersByUid: users,
            deletedByUid: deleted,
            viewerIsWebmaster: opts.viewerIsWebmaster,
          });
          cache.set(uid, { value: resolved, expiresAt });
          result.set(uid, resolved);
          inFlight.delete(uid);
        }
      } catch {
        resolveBatch({ users: new Map(), deleted: new Map() });
        for (const uid of missing) {
          inFlight.delete(uid);
          result.set(uid, { label: DELETED_USER_LABEL, status: "deleted" });
        }
      }
    }

    if (pendingWaits.length > 0) {
      await Promise.all(pendingWaits);
    }

    return result;
  }

  return {
    resolveMany,
    invalidate(uid: string) {
      cache.delete(uid);
    },
    clear() {
      cache.clear();
      inFlight.clear();
    },
  };
}
