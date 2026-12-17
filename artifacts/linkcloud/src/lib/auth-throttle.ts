import {
  CLOCK_SKEW_TOLERANCE_MS,
  HOURLY_RATE_LIMIT_MAX,
  HOURLY_RATE_LIMIT_WINDOW_MS,
  LOGIN_LOCKOUT_DURATION_MS,
  LOGIN_LOCKOUT_MAX_FAILS,
  LOGIN_LOCKOUT_WINDOW_MS,
  MS_PER_SECOND,
} from "./auth-policy";
import { sha256Hex } from "./group-validation";

export type HourlyRatePrefix = "reg" | "rst" | "rstc" | "fu" | "chg" | "mchg" | "lotp" | "vrf";

export interface ThrottleStore {
  getDoc: (path: string) => Promise<Record<string, any> | null>;
  setDoc: (path: string, data: Record<string, any>, merge?: boolean) => Promise<void>;
  deleteDoc: (path: string) => Promise<void>;
}

export interface LockoutContextOptions {
  ip?: string;
  identifier?: string;
}

export function createNodeThrottleStore(firestore: any): ThrottleStore {
  return {
    async getDoc(path: string) {
      const snap = await firestore.doc(path).get();
      return snap.exists ? (snap.data() as Record<string, any>) : null;
    },
    async setDoc(path: string, data: Record<string, any>, merge = true) {
      await firestore.doc(path).set(data, { merge });
    },
    async deleteDoc(path: string) {
      await firestore.doc(path).delete();
    },
  };
}

export function buildIpBucket(rawIp: string | undefined | null): string {
  const first = String(rawIp || "").split(",")[0].trim().toLowerCase();
  if (!first || first === "unknown" || first === "edge-unknown" || first === "local") {
    return "local";
  }
  const stripped = first.startsWith("::ffff:") ? first.slice(7) : first;
  const ipv4Match = stripped.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}(?::\d+)?$/);
  if (ipv4Match) {
    return `${ipv4Match[1]}.${ipv4Match[2]}.${ipv4Match[3]}.0/24`;
  }
  if (stripped.includes(":")) {
    const groups = stripped.replace(/^\[|\](?::\d+)?$/g, "").split(":").filter(Boolean);
    if (groups.length > 0) {
      return `${groups.slice(0, 3).join(":")}::/48`;
    }
    return "local";
  }
  return stripped.slice(0, 64);
}

function legacyLockDocPath(uid: string): string {
  const safeUid = encodeURIComponent(String(uid || "").trim());
  return `authThrottle/lock_${safeUid}`;
}

function lockIndexDocPath(uid: string): string {
  const safeUid = encodeURIComponent(String(uid || "").trim());
  return `authThrottle/lockidx_${safeUid}`;
}

async function resolveLockDocPath(uid: string, opts?: LockoutContextOptions): Promise<string> {
  if (!opts?.ip) {
    return legacyLockDocPath(uid);
  }
  const bucket = buildIpBucket(opts.ip);
  const idSource = String(opts.identifier || uid).trim().toLowerCase();
  const [idDigest, ipDigest] = await Promise.all([sha256Hex(idSource), sha256Hex(bucket)]);
  return `authThrottle/lock_${idDigest.slice(0, 20)}_${ipDigest.slice(0, 20)}`;
}

async function registerLockPathForUid(store: ThrottleStore, uid: string, path: string, nowMs: number): Promise<void> {
  if (!uid || path === legacyLockDocPath(uid)) return;
  const idxPath = lockIndexDocPath(uid);
  try {
    const existing = await store.getDoc(idxPath);
    const prev: string[] = Array.isArray(existing?.paths)
      ? existing.paths.filter((p: any) => typeof p === "string" && p.length > 0)
      : [];
    if (prev.includes(path)) return;
    const next = [...prev.slice(-24), path];
    await store.setDoc(
      idxPath,
      {
        uid,
        paths: next,
        updatedAt: new Date(nowMs).toISOString(),
        expiresAt: new Date(nowMs + LOGIN_LOCKOUT_DURATION_MS + LOGIN_LOCKOUT_WINDOW_MS).toISOString(),
      },
      true
    );
  } catch {
    // Non-fatal index write
  }
}

async function rateDocPath(prefix: HourlyRatePrefix, key: string): Promise<string> {
  const digest = await sha256Hex(`${prefix}:${String(key || "").trim().toLowerCase()}`);
  return `authThrottle/rate_${prefix}_${digest.slice(0, 32)}`;
}

export interface LockoutCheckResult {
  locked: boolean;
  retryAfterSec: number;
  lockedUntil: number;
  failCount: number;
}

export async function checkLoginLockout(
  store: ThrottleStore,
  uid: string,
  nowMs: number = Date.now(),
  opts?: LockoutContextOptions
): Promise<LockoutCheckResult> {
  if (!uid && !opts?.identifier) {
    return { locked: false, retryAfterSec: 0, lockedUntil: 0, failCount: 0 };
  }
  try {
    const path = await resolveLockDocPath(uid || opts?.identifier || "", opts);
    const doc = await store.getDoc(path);
    if (!doc) {
      return { locked: false, retryAfterSec: 0, lockedUntil: 0, failCount: 0 };
    }
    const lockedUntil = Number(doc.lockedUntil || 0);
    if (lockedUntil > nowMs) {
      const retryAfterSec = Math.max(1, Math.ceil((lockedUntil - nowMs) / MS_PER_SECOND));
      return {
        locked: true,
        retryAfterSec,
        lockedUntil,
        failCount: Number(doc.failCount || LOGIN_LOCKOUT_MAX_FAILS),
      };
    }
    const recentFails = Array.isArray(doc.failTimestamps)
      ? doc.failTimestamps.filter(
          (t: any) => typeof t === "number" && Number.isFinite(t) && nowMs - t <= LOGIN_LOCKOUT_WINDOW_MS
        )
      : [];
    return {
      locked: false,
      retryAfterSec: 0,
      lockedUntil: 0,
      failCount: recentFails.length,
    };
  } catch {
    return { locked: false, retryAfterSec: 0, lockedUntil: 0, failCount: 0 };
  }
}

export async function recordLoginFailure(
  store: ThrottleStore,
  uid: string,
  nowMs: number = Date.now(),
  opts?: LockoutContextOptions
): Promise<{
  locked: boolean;
  retryAfterSec: number;
  lockedUntil: number;
  failCount: number;
  remainingAttempts: number;
}> {
  if (!uid && !opts?.identifier) {
    return {
      locked: false,
      retryAfterSec: 0,
      lockedUntil: 0,
      failCount: 1,
      remainingAttempts: LOGIN_LOCKOUT_MAX_FAILS - 1,
    };
  }
  const path = await resolveLockDocPath(uid || opts?.identifier || "", opts);
  let recentFails: number[] = [];
  let existingLockedUntil = 0;

  try {
    const existing = await store.getDoc(path);
    if (existing) {
      existingLockedUntil = Number(existing.lockedUntil || 0);
      if (existingLockedUntil > nowMs) {
        const retryAfterSec = Math.max(1, Math.ceil((existingLockedUntil - nowMs) / MS_PER_SECOND));
        return {
          locked: true,
          retryAfterSec,
          lockedUntil: existingLockedUntil,
          failCount: Number(existing.failCount || LOGIN_LOCKOUT_MAX_FAILS),
          remainingAttempts: 0,
        };
      }
      if (Array.isArray(existing.failTimestamps)) {
        recentFails = existing.failTimestamps.filter(
          (t: any) => typeof t === "number" && Number.isFinite(t) && nowMs - t <= LOGIN_LOCKOUT_WINDOW_MS
        );
      }
    }
  } catch {
    recentFails = [];
  }

  recentFails.push(nowMs);
  const failCount = recentFails.length;
  const shouldLock = failCount >= LOGIN_LOCKOUT_MAX_FAILS;
  const lockedUntil = shouldLock ? nowMs + LOGIN_LOCKOUT_DURATION_MS : 0;
  const retryAfterSec = shouldLock ? Math.ceil(LOGIN_LOCKOUT_DURATION_MS / MS_PER_SECOND) : 0;

  await store
    .setDoc(
      path,
      {
        uid: uid || null,
        ipBucket: opts?.ip ? buildIpBucket(opts.ip) : null,
        failTimestamps: recentFails.slice(-LOGIN_LOCKOUT_MAX_FAILS),
        failCount,
        lockedUntil,
        updatedAt: new Date(nowMs).toISOString(),
        expiresAt: new Date(nowMs + LOGIN_LOCKOUT_DURATION_MS + LOGIN_LOCKOUT_WINDOW_MS).toISOString(),
      },
      true
    )
    .catch(() => {});

  if (uid && opts?.ip) {
    await registerLockPathForUid(store, uid, path, nowMs);
  }

  return {
    locked: shouldLock,
    retryAfterSec,
    lockedUntil,
    failCount,
    remainingAttempts: Math.max(0, LOGIN_LOCKOUT_MAX_FAILS - failCount),
  };
}

export async function clearLoginLockout(
  store: ThrottleStore,
  uid: string,
  opts?: LockoutContextOptions
): Promise<void> {
  if (!uid && !opts?.identifier) return;
  const deletions: Array<Promise<any>> = [];
  if (uid) {
    deletions.push(store.deleteDoc(legacyLockDocPath(uid)).catch(() => {}));
    try {
      const idx = await store.getDoc(lockIndexDocPath(uid));
      if (idx && Array.isArray(idx.paths)) {
        for (const p of idx.paths) {
          if (typeof p === "string" && p.startsWith("authThrottle/")) {
            deletions.push(store.deleteDoc(p).catch(() => {}));
          }
        }
      }
      deletions.push(store.deleteDoc(lockIndexDocPath(uid)).catch(() => {}));
    } catch {
      // Ignore missing index
    }
  }
  if (opts?.ip) {
    const ctxPath = await resolveLockDocPath(uid || opts.identifier || "", opts);
    deletions.push(store.deleteDoc(ctxPath).catch(() => {}));
  }
  await Promise.allSettled(deletions);
}

export interface HourlyRateResult {
  allowed: boolean;
  remainingSec: number;
  count: number;
  limit: number;
  reason?: "cooldown" | "hourly_limit";
  scope?: "identifier" | "ip";
  error?: string;
  nextAllowedAt?: number;
}

export async function checkAndConsumeHourlyRate(
  store: ThrottleStore,
  prefix: HourlyRatePrefix,
  key: string,
  opts?: {
    cooldownMs?: number;
    maxPerHour?: number;
    nowMs?: number;
    consume?: boolean;
  }
): Promise<HourlyRateResult> {
  const nowMs = opts?.nowMs ?? Date.now();
  const maxPerHour = opts?.maxPerHour ?? HOURLY_RATE_LIMIT_MAX;
  const cooldownMs = opts?.cooldownMs ?? 0;
  const consume = opts?.consume !== false;

  if (!key || !key.trim()) {
    return { allowed: true, remainingSec: 0, count: 0, limit: maxPerHour };
  }

  const path = await rateDocPath(prefix, key);
  let timestamps: number[] = [];

  try {
    const existing = await store.getDoc(path);
    if (existing && Array.isArray(existing.timestamps)) {
      timestamps = existing.timestamps.filter(
        (t: any) =>
          typeof t === "number" &&
          Number.isFinite(t) &&
          nowMs - t < HOURLY_RATE_LIMIT_WINDOW_MS &&
          t <= nowMs + CLOCK_SKEW_TOLERANCE_MS
      );
    }
  } catch {
    timestamps = [];
  }

  // Cooldown check (e.g., 60 seconds between resends)
  if (cooldownMs > 0 && timestamps.length > 0) {
    const lastTs = timestamps[timestamps.length - 1];
    const elapsed = nowMs - lastTs;
    if (elapsed < cooldownMs) {
      const remainingSec = Math.max(1, Math.ceil((cooldownMs - elapsed) / MS_PER_SECOND));
      return {
        allowed: false,
        remainingSec,
        count: timestamps.length,
        limit: maxPerHour,
        reason: "cooldown",
        nextAllowedAt: lastTs + cooldownMs,
        error: `Please wait ${remainingSec} seconds before trying again.`,
      };
    }
  }

  // Rolling 1-hour max cap check (5/hr)
  if (timestamps.length >= maxPerHour) {
    const oldest = timestamps[0];
    const remainingSec = Math.max(
      1,
      Math.ceil((oldest + HOURLY_RATE_LIMIT_WINDOW_MS - nowMs) / MS_PER_SECOND)
    );
    return {
      allowed: false,
      remainingSec,
      count: timestamps.length,
      limit: maxPerHour,
      reason: "hourly_limit",
      nextAllowedAt: oldest + HOURLY_RATE_LIMIT_WINDOW_MS,
      error: `Maximum ${maxPerHour} requests per hour reached. Please try again later.`,
    };
  }

  if (consume) {
    const nextTimestamps = [...timestamps, nowMs];
    await store
      .setDoc(
        path,
        {
          prefix,
          timestamps: nextTimestamps,
          count: nextTimestamps.length,
          updatedAt: new Date(nowMs).toISOString(),
          expiresAt: new Date(nowMs + HOURLY_RATE_LIMIT_WINDOW_MS).toISOString(),
        },
        true
      )
      .catch(() => {});

    return {
      allowed: true,
      remainingSec: cooldownMs > 0 ? Math.ceil(cooldownMs / MS_PER_SECOND) : 0,
      count: nextTimestamps.length,
      limit: maxPerHour,
      nextAllowedAt: cooldownMs > 0 ? nowMs + cooldownMs : undefined,
    };
  }

  return {
    allowed: true,
    remainingSec: 0,
    count: timestamps.length,
    limit: maxPerHour,
  };
}

export async function checkAndConsumeDualHourlyRate(
  store: ThrottleStore,
  prefix: HourlyRatePrefix,
  identifierKey: string,
  rawIp: string | undefined | null,
  opts?: {
    cooldownMs?: number;
    maxPerHour?: number;
    ipMaxPerHour?: number;
    ipCooldownMs?: number;
    nowMs?: number;
    consume?: boolean;
  }
): Promise<HourlyRateResult> {
  const nowMs = opts?.nowMs ?? Date.now();
  const maxPerHour = opts?.maxPerHour ?? HOURLY_RATE_LIMIT_MAX;
  const ipMaxPerHour = opts?.ipMaxPerHour ?? maxPerHour;
  const cooldownMs = opts?.cooldownMs ?? 0;
  const ipCooldownMs = opts?.ipCooldownMs ?? cooldownMs;
  const ipKey = `ip:${buildIpBucket(rawIp)}`;
  const idKey = identifierKey && identifierKey.trim() ? `id:${identifierKey.trim().toLowerCase()}` : "";

  const [idCheck, ipCheck] = await Promise.all([
    idKey
      ? checkAndConsumeHourlyRate(store, prefix, idKey, { cooldownMs, maxPerHour, nowMs, consume: false })
      : Promise.resolve<HourlyRateResult>({ allowed: true, remainingSec: 0, count: 0, limit: maxPerHour }),
    checkAndConsumeHourlyRate(store, prefix, ipKey, {
      cooldownMs: ipCooldownMs,
      maxPerHour: ipMaxPerHour,
      nowMs,
      consume: false,
    }),
  ]);

  if (!idCheck.allowed) {
    return { ...idCheck, scope: "identifier" };
  }
  if (!ipCheck.allowed) {
    return { ...ipCheck, scope: "ip" };
  }

  if (opts?.consume !== false) {
    const [idConsumed] = await Promise.all([
      idKey
        ? checkAndConsumeHourlyRate(store, prefix, idKey, { cooldownMs, maxPerHour, nowMs, consume: true })
        : Promise.resolve<HourlyRateResult>({ allowed: true, remainingSec: 0, count: 0, limit: maxPerHour }),
      checkAndConsumeHourlyRate(store, prefix, ipKey, {
        cooldownMs: ipCooldownMs,
        maxPerHour: ipMaxPerHour,
        nowMs,
        consume: true,
      }),
    ]);
    return { ...idConsumed, scope: "identifier" };
  }

  return { ...idCheck, scope: "identifier" };
}
