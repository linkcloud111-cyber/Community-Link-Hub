import {
  HOURLY_RATE_LIMIT_MAX,
  HOURLY_RATE_LIMIT_WINDOW_MS,
  LOGIN_LOCKOUT_DURATION_MS,
  LOGIN_LOCKOUT_MAX_FAILS,
  LOGIN_LOCKOUT_WINDOW_MS,
} from "./auth-policy";
import { sha256Hex } from "./group-validation";

export type HourlyRatePrefix = "reg" | "rst" | "fu" | "chg" | "mchg" | "lotp";

export interface ThrottleStore {
  getDoc: (path: string) => Promise<Record<string, any> | null>;
  setDoc: (path: string, data: Record<string, any>, merge?: boolean) => Promise<void>;
  deleteDoc: (path: string) => Promise<void>;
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

function lockDocPath(uid: string): string {
  const safeUid = encodeURIComponent(String(uid || "").trim());
  return `authThrottle/lock_${safeUid}`;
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
  nowMs: number = Date.now()
): Promise<LockoutCheckResult> {
  if (!uid) {
    return { locked: false, retryAfterSec: 0, lockedUntil: 0, failCount: 0 };
  }
  try {
    const doc = await store.getDoc(lockDocPath(uid));
    if (!doc) {
      return { locked: false, retryAfterSec: 0, lockedUntil: 0, failCount: 0 };
    }
    const lockedUntil = Number(doc.lockedUntil || 0);
    if (lockedUntil > nowMs) {
      const retryAfterSec = Math.max(1, Math.ceil((lockedUntil - nowMs) / 1000));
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
  nowMs: number = Date.now()
): Promise<{
  locked: boolean;
  retryAfterSec: number;
  lockedUntil: number;
  failCount: number;
  remainingAttempts: number;
}> {
  if (!uid) {
    return {
      locked: false,
      retryAfterSec: 0,
      lockedUntil: 0,
      failCount: 1,
      remainingAttempts: LOGIN_LOCKOUT_MAX_FAILS - 1,
    };
  }
  const path = lockDocPath(uid);
  let recentFails: number[] = [];
  let existingLockedUntil = 0;

  try {
    const existing = await store.getDoc(path);
    if (existing) {
      existingLockedUntil = Number(existing.lockedUntil || 0);
      if (existingLockedUntil > nowMs) {
        const retryAfterSec = Math.max(1, Math.ceil((existingLockedUntil - nowMs) / 1000));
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
  const retryAfterSec = shouldLock ? Math.ceil(LOGIN_LOCKOUT_DURATION_MS / 1000) : 0;

  await store
    .setDoc(
      path,
      {
        uid,
        failTimestamps: recentFails.slice(-LOGIN_LOCKOUT_MAX_FAILS),
        failCount,
        lockedUntil,
        updatedAt: new Date(nowMs).toISOString(),
        expiresAt: new Date(nowMs + LOGIN_LOCKOUT_DURATION_MS + LOGIN_LOCKOUT_WINDOW_MS).toISOString(),
      },
      true
    )
    .catch(() => {});

  return {
    locked: shouldLock,
    retryAfterSec,
    lockedUntil,
    failCount,
    remainingAttempts: Math.max(0, LOGIN_LOCKOUT_MAX_FAILS - failCount),
  };
}

export async function clearLoginLockout(store: ThrottleStore, uid: string): Promise<void> {
  if (!uid) return;
  await store.deleteDoc(lockDocPath(uid)).catch(() => {});
}

export interface HourlyRateResult {
  allowed: boolean;
  remainingSec: number;
  count: number;
  limit: number;
  reason?: "cooldown" | "hourly_limit";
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
          t <= nowMs + 60_000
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
      const remainingSec = Math.max(1, Math.ceil((cooldownMs - elapsed) / 1000));
      return {
        allowed: false,
        remainingSec,
        count: timestamps.length,
        limit: maxPerHour,
        reason: "cooldown",
        nextAllowedAt: lastTs + cooldownMs,
        error: `Please wait ${remainingSec} seconds before requesting another email.`,
      };
    }
  }

  // Rolling 1-hour max cap check (5/hr)
  if (timestamps.length >= maxPerHour) {
    const oldest = timestamps[0];
    const remainingSec = Math.max(
      1,
      Math.ceil((oldest + HOURLY_RATE_LIMIT_WINDOW_MS - nowMs) / 1000)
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
      remainingSec: cooldownMs > 0 ? Math.ceil(cooldownMs / 1000) : 0,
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
