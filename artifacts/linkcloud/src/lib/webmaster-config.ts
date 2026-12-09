/**
 * Central Webmaster Configuration & Transitional Bootstrap Helpers
 *
 * Authorization MUST primarily use:
 *   1) `/webmaster/{uid}` collection check (active !== false && role === 'webmaster')
 *   2) Firebase Auth custom claims (`token.role === 'webmaster'`)
 *   3) `/users/{uid}.role === 'webmaster'` with `status === 'active'`
 *
 * Hardcoded personal UIDs and account IDs are banned from client bundles.
 * Server/Cloudflare routes read `WEBMASTER_UID` and `BOOTSTRAP_ACCOUNT_UID`
 * from environment variables first, with a single isolated transitional fallback
 * documented for live data continuity until owner cleanup.
 */

export const SYSTEM_WEBMASTER_ACTOR = "system-webmaster";

/**
 * TRANSITIONAL SERVER-ONLY FALLBACK (Explicit Opt-In via env):
 * Disabled by default. Only active when `ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK=true`
 * is explicitly configured while `/webmaster/{uid}` and custom claims are migrated.
 */
const TRANSITIONAL_WEBMASTER_UID_FALLBACK = "OXGYTyWBcdYNcHkWyXPbOvVlV2h1";
const TRANSITIONAL_BOOTSTRAP_ACCOUNT_UID_FALLBACK = "linkcloud334520";

export interface WebmasterEnvLike {
  WEBMASTER_UID?: string;
  BOOTSTRAP_ACCOUNT_UID?: string;
  VITE_WEBMASTER_UID?: string;
  ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK?: string;
  [key: string]: any;
}

function readNodeProcessEnv(key: string): string {
  try {
    if (typeof process !== "undefined" && process?.env?.[key]) {
      return String(process.env[key]).trim();
    }
  } catch {}
  return "";
}

export function isTransitionalWebmasterFallbackEnabled(env?: WebmasterEnvLike): boolean {
  const raw =
    (env?.ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK
      ? String(env.ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK).trim()
      : "") || readNodeProcessEnv("ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK");
  return raw.toLowerCase() === "true";
}

/**
 * Resolves the authoritative server-side Webmaster UID from `WEBMASTER_UID` env.
 * Returns "" unless `WEBMASTER_UID` is configured or transitional fallback is explicitly opted in.
 */
export function resolveServerWebmasterUid(env?: WebmasterEnvLike): string {
  const fromEnv =
    (env?.WEBMASTER_UID ? String(env.WEBMASTER_UID).trim() : "") ||
    readNodeProcessEnv("WEBMASTER_UID");
  if (fromEnv) return fromEnv;
  return isTransitionalWebmasterFallbackEnabled(env)
    ? TRANSITIONAL_WEBMASTER_UID_FALLBACK
    : "";
}

/**
 * Resolves the bootstrap `accountUid` for the root Webmaster account from env.
 * Returns "" unless `BOOTSTRAP_ACCOUNT_UID` is configured or transitional fallback is explicitly opted in.
 */
export function resolveBootstrapAccountUid(env?: WebmasterEnvLike): string {
  const fromEnv =
    (env?.BOOTSTRAP_ACCOUNT_UID ? String(env.BOOTSTRAP_ACCOUNT_UID).trim() : "") ||
    readNodeProcessEnv("BOOTSTRAP_ACCOUNT_UID");
  if (fromEnv) return fromEnv;
  return isTransitionalWebmasterFallbackEnabled(env)
    ? TRANSITIONAL_BOOTSTRAP_ACCOUNT_UID_FALLBACK
    : "";
}

/**
 * Server-side check for whether a UID matches the configured `WEBMASTER_UID`
 * (or opted-in transitional fallback during migration).
 */
export function isConfiguredServerWebmasterUid(
  uid: string | null | undefined,
  env?: WebmasterEnvLike
): boolean {
  if (!uid) return false;
  const configured = resolveServerWebmasterUid(env);
  if (!configured) return false;
  return uid === configured;
}

/**
 * Client-side env check: reads ONLY optional `VITE_WEBMASTER_UID` if supplied at build time.
 * Never embeds personal UIDs in frontend bundles.
 */
export function isClientConfiguredWebmasterUid(uid: string | null | undefined): boolean {
  if (!uid) return false;
  try {
    const viteUid = (import.meta as any)?.env?.VITE_WEBMASTER_UID;
    if (typeof viteUid === "string" && viteUid.trim()) {
      return uid === viteUid.trim();
    }
  } catch {}
  return false;
}

/**
 * Resolves a safe audit/display actor email without using dummy local domains.
 */
export function resolveWebmasterActorEmail(email?: string | null): string {
  const clean = typeof email === "string" ? email.trim() : "";
  return clean || SYSTEM_WEBMASTER_ACTOR;
}
