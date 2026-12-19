/**
 * Central Webmaster Configuration
 *
 * Authorization MUST primarily use:
 *   1) `/webmaster/{uid}` collection check (active !== false && role === 'webmaster')
 *   2) Firebase Auth custom claims (`token.role === 'webmaster'`)
 *   3) `/users/{uid}.role === 'webmaster'` with `status === 'active'`
 *
 * Hardcoded personal UIDs and account IDs are strictly banned from both client
 * bundles and server source code. Server/Cloudflare routes read `WEBMASTER_UID`
 * and `BOOTSTRAP_ACCOUNT_UID` exclusively from runtime environment variables.
 */

export const SYSTEM_WEBMASTER_ACTOR = "system-webmaster";

export interface WebmasterEnvLike {
  WEBMASTER_UID?: string;
  BOOTSTRAP_ACCOUNT_UID?: string;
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

/**
 * Transitional hardcoded fallbacks have been retired (SEC-04). Always false.
 */
export function isTransitionalWebmasterFallbackEnabled(_env?: WebmasterEnvLike): boolean {
  return false;
}

/**
 * Resolves the authoritative server-side Webmaster UID strictly from `WEBMASTER_UID` env.
 * Returns "" if not configured.
 */
export function resolveServerWebmasterUid(env?: WebmasterEnvLike): string {
  return (
    (env?.WEBMASTER_UID ? String(env.WEBMASTER_UID).trim() : "") ||
    readNodeProcessEnv("WEBMASTER_UID")
  );
}

/**
 * Resolves the bootstrap `accountUid` for the root Webmaster account strictly from env.
 * Returns "" if not configured.
 */
export function resolveBootstrapAccountUid(env?: WebmasterEnvLike): string {
  return (
    (env?.BOOTSTRAP_ACCOUNT_UID ? String(env.BOOTSTRAP_ACCOUNT_UID).trim() : "") ||
    readNodeProcessEnv("BOOTSTRAP_ACCOUNT_UID")
  );
}

/**
 * Server-side check for whether a UID matches the configured `WEBMASTER_UID`.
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
 * Client-side UID env checks are retired (SEC-03) so personal UIDs are never
 * embedded in frontend bundles. Authorization always comes from Firestore/claims.
 */
export function isClientConfiguredWebmasterUid(_uid: string | null | undefined): boolean {
  return false;
}

/**
 * Resolves a safe audit/display actor email without using dummy local domains.
 */
export function resolveWebmasterActorEmail(email?: string | null): string {
  const clean = typeof email === "string" ? email.trim() : "";
  return clean || SYSTEM_WEBMASTER_ACTOR;
}
