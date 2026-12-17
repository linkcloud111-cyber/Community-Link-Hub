import {
  USERNAME_MAX_LENGTH,
  generateUsernameCandidate,
  isValidUsername,
  normalizeUsername,
} from "../lib/auth-policy";

export interface UsernameRegistryEntry {
  username: string;
  uid: string;
  accountUid: string;
  status: "active" | "released" | "deleted";
  createdAt: string;
  updatedAt?: string;
  releasedAt?: string;
  releasedReason?: string;
}

export interface UsernameStoreAdapter {
  tryReserve(username: string, entry: UsernameRegistryEntry): Promise<"reserved" | "exists">;
  getRegistry(username: string): Promise<UsernameRegistryEntry | null>;
  updateRegistry(username: string, patch: Partial<UsernameRegistryEntry>): Promise<void>;
  deleteRegistry(username: string): Promise<void>;
  getUser(uid: string): Promise<Record<string, any> | null>;
  updateUser(uid: string, patch: Record<string, any>): Promise<void>;
  listUsers(limit?: number): Promise<Array<{ id: string; data: Record<string, any> }>>;
  writeAuditLog(
    action: string,
    targetUid: string,
    actorUid: string,
    details: Record<string, any>
  ): Promise<void>;
}

function randomDigits(len: number): string {
  const bytes = new Uint8Array(len);
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < len; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = "";
  for (let i = 0; i < len; i++) {
    out += String(bytes[i] % 10);
  }
  return out;
}

function buildFallbackCandidate(fullName: string): string {
  const cleaned = String(fullName || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, Math.max(4, USERNAME_MAX_LENGTH - 7)) || "user";
  const prefixed = /^[a-z]/.test(cleaned) ? cleaned : `u${cleaned}`;
  const maxPrefix = Math.max(2, USERNAME_MAX_LENGTH - 6);
  return `${prefixed.slice(0, maxPrefix)}${randomDigits(6)}`;
}

export async function reserveUniqueUsername(
  adapter: UsernameStoreAdapter,
  fullName: string,
  uid: string,
  accountUid?: string,
  opts?: { maxAttempts?: number; exclude?: string }
): Promise<string> {
  const maxAttempts = opts?.maxAttempts ?? 20;
  const exclude = opts?.exclude ? normalizeUsername(opts.exclude) : "";
  const nowIso = new Date().toISOString();
  const canonicalAccountUid = String(accountUid || uid).trim();

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = normalizeUsername(generateUsernameCandidate(fullName));
    if (!candidate || candidate === exclude || !isValidUsername(candidate)) continue;
    const result = await adapter.tryReserve(candidate, {
      username: candidate,
      uid,
      accountUid: canonicalAccountUid,
      status: "active",
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    if (result === "reserved") {
      return candidate;
    }
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    const candidate = normalizeUsername(buildFallbackCandidate(fullName));
    if (!candidate || candidate === exclude || !isValidUsername(candidate)) continue;
    const result = await adapter.tryReserve(candidate, {
      username: candidate,
      uid,
      accountUid: canonicalAccountUid,
      status: "active",
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    if (result === "reserved") {
      return candidate;
    }
  }

  throw new Error("Unable to allocate a unique username after multiple attempts.");
}

export async function ensureUserUsername(
  adapter: UsernameStoreAdapter,
  uid: string,
  prefetchedUserDoc?: Record<string, any> | null
): Promise<{ username: string; created: boolean } | null> {
  const user = prefetchedUserDoc ?? (await adapter.getUser(uid));
  if (!user || String(user.status || "").toLowerCase() === "deleted") {
    return null;
  }

  const existing = normalizeUsername(String(user.username || ""));
  if (existing && isValidUsername(existing)) {
    return { username: existing, created: false };
  }

  const seedName =
    String(user.displayName || "").trim() ||
    String(user.email || "").split("@")[0] ||
    "user";
  const accountUid = String(user.accountUid || uid).trim();
  const username = await reserveUniqueUsername(adapter, seedName, uid, accountUid);
  await adapter.updateUser(uid, {
    username,
    updatedAt: new Date().toISOString(),
  });
  return { username, created: true };
}

export async function reissueUsername(
  adapter: UsernameStoreAdapter,
  opts: {
    uid: string;
    actorUid: string;
    actorEmail: string;
    reason?: string;
  }
): Promise<{ uid: string; oldUsername: string | null; username: string }> {
  const uid = String(opts.uid || "").trim();
  if (!uid) {
    throw new Error("Target user UID is required.");
  }

  const user = await adapter.getUser(uid);
  if (!user || String(user.status || "").toLowerCase() === "deleted") {
    throw new Error("Target user account was not found.");
  }

  const oldUsername = normalizeUsername(String(user.username || ""));
  const seedName =
    String(user.displayName || "").trim() ||
    String(user.email || "").split("@")[0] ||
    "user";
  const accountUid = String(user.accountUid || uid).trim();

  const newUsername = await reserveUniqueUsername(adapter, seedName, uid, accountUid, {
    exclude: oldUsername,
  });
  const nowIso = new Date().toISOString();

  await adapter.updateUser(uid, {
    username: newUsername,
    updatedAt: nowIso,
  });

  if (oldUsername && oldUsername !== newUsername) {
    await adapter
      .updateRegistry(oldUsername, {
        status: "released",
        releasedAt: nowIso,
        releasedReason: opts.reason?.trim() || "Reissued by Webmaster",
        updatedAt: nowIso,
      })
      .catch(() => {});
  }

  await adapter
    .writeAuditLog("USER_USERNAME_REISSUED", uid, opts.actorUid, {
      actorEmail: opts.actorEmail,
      accountUid,
      oldUsername: oldUsername || null,
      newUsername,
      reason: opts.reason?.trim() || "Webmaster administrative reissue",
    })
    .catch(() => {});

  return {
    uid,
    oldUsername: oldUsername || null,
    username: newUsername,
  };
}

export async function backfillUsernames(
  adapter: UsernameStoreAdapter,
  opts: {
    dryRun: boolean;
    actorUid: string;
    actorEmail: string;
    limit?: number;
  }
): Promise<{
  dryRun: boolean;
  scanned: number;
  alreadyAssigned: number;
  missing: number;
  updated: number;
  skippedDeleted: number;
  failed: number;
  sample: Array<{ uid: string; accountUid: string; assignedUsername?: string }>;
}> {
  const maxUsers = Math.min(Math.max(Number(opts.limit || 500), 1), 1000);
  const docs = await adapter.listUsers(maxUsers);

  let scanned = 0;
  let alreadyAssigned = 0;
  let missing = 0;
  let updated = 0;
  let skippedDeleted = 0;
  let failed = 0;
  const sample: Array<{ uid: string; accountUid: string; assignedUsername?: string }> = [];

  for (const entry of docs) {
    scanned++;
    const user = entry.data || {};
    const uid = String(user.uid || entry.id || "").trim();
    if (!uid || String(user.status || "").toLowerCase() === "deleted") {
      skippedDeleted++;
      continue;
    }

    const existing = normalizeUsername(String(user.username || ""));
    if (existing && isValidUsername(existing)) {
      alreadyAssigned++;
      continue;
    }

    missing++;
    const accountUid = String(user.accountUid || uid).trim();
    if (opts.dryRun) {
      if (sample.length < 20) {
        sample.push({ uid, accountUid });
      }
      continue;
    }

    try {
      const res = await ensureUserUsername(adapter, uid, user);
      if (res?.created) {
        updated++;
        if (sample.length < 20) {
          sample.push({ uid, accountUid, assignedUsername: res.username });
        }
      }
    } catch {
      failed++;
    }
  }

  if (!opts.dryRun && updated > 0) {
    await adapter
      .writeAuditLog("USER_USERNAMES_BACKFILLED", "batch", opts.actorUid, {
        actorEmail: opts.actorEmail,
        scanned,
        updated,
        failed,
        alreadyAssigned,
      })
      .catch(() => {});
  }

  return {
    dryRun: opts.dryRun,
    scanned,
    alreadyAssigned,
    missing,
    updated,
    skippedDeleted,
    failed,
    sample,
  };
}
