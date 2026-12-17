import {
  applyActionCode,
  checkActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
  signInWithCustomToken,
  signOut as firebaseSignOut,
  reload,
  type Auth,
  type User,
} from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import { auth, db } from "./firebase";
import {
  commitEmailChangeInFirestore,
  logAuthEvent,
  sendPasswordResetLink,
} from "./auth";
import {
  FIREBASE_NATIVE_LINK_VALIDITY_TEXT,
  TOKEN_TTL_MINUTES,
  TOKEN_TTL_MS,
  getClientDeviceInfo,
} from "./auth-policy";
import { upsertUserProfile } from "./firestore";
import type { EmailChangeRequest } from "./types";
import { hasDisallowedUrlScheme } from "./settings-validation";
import { validatePasswordStrength } from "./utils";

export type AccountActionMode =
  | "resetPassword"
  | "verifyEmail"
  | "recoverEmail"
  | "verifyAndChangeEmail"
  | "signIn"
  | "unknown";

export type ActionScreenState =
  | "loading"
  | "reset_form"
  | "confirm_verify_email"
  | "confirm_recover_email"
  | "confirm_email_change"
  | "success"
  | "invalid"
  | "expired"
  | "unsupported"
  | "network_error"
  | "service_error"
  | "already_completed"
  | "unexpected_error";

export interface ParsedAccountActionParams {
  mode: AccountActionMode;
  rawMode: string;
  oobCode: string;
  apiKey: string;
  continueUrl: string;
  lang: string;
  token: string;
  reqId: string;
  uid: string;
  email: string;
}

export interface ContinueUrlValidationResult {
  safe: boolean;
  url: string | null;
  reason?: string;
}

export interface PasswordPolicyEvaluation {
  valid: boolean;
  minLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  matchesConfirm: boolean;
  score: number; // 0..4
  strengthLabel: "Too Weak" | "Weak" | "Fair" | "Good" | "Strong";
  error?: string;
}

export interface MappedActionError {
  screen:
    | "invalid"
    | "expired"
    | "network_error"
    | "service_error"
    | "already_completed"
    | "unexpected_error";
  code: string;
  title: string;
  message: string;
  isWeakPassword?: boolean;
}

export interface ActionInspectionResult {
  screen: ActionScreenState;
  mode: AccountActionMode;
  title: string;
  message: string;
  email?: string;
  oldEmail?: string;
  newEmail?: string;
  restoredEmail?: string;
  overwrittenEmail?: string;
  safeContinueUrl: string | null;
  flowType?: "custom" | "firebase";
  reqId?: string;
  uid?: string;
  token?: string;
  oobCode?: string;
  alreadyCompletedReason?: "verified" | "completed" | "cancelled" | "superseded";
  activeReqDoc?: EmailChangeRequest | null;
}

export interface ActionExecutionResult {
  screen: ActionScreenState;
  mode: AccountActionMode;
  title: string;
  message: string;
  email?: string;
  oldEmail?: string;
  newEmail?: string;
  restoredEmail?: string;
  safeContinueUrl: string | null;
  inlineError?: string;
  alreadyCompletedReason?: "verified" | "completed" | "cancelled" | "superseded";
}

export interface ActionHandlerDeps {
  auth?: Auth;
  getCurrentUser?: () => User | null;
  checkActionCodeFn?: (code: string) => Promise<{ operation?: string; data?: { email?: string | null; previousEmail?: string | null } }>;
  applyActionCodeFn?: (code: string) => Promise<void>;
  verifyPasswordResetCodeFn?: (code: string) => Promise<string>;
  confirmPasswordResetFn?: (code: string, newPassword: string) => Promise<void>;
  reloadUserFn?: (user: User) => Promise<void>;
  signInWithCustomTokenFn?: (customToken: string) => Promise<void>;
  upsertUserProfileFn?: (uid: string, data: Record<string, any>) => Promise<void>;
  commitEmailChangeFn?: (uid: string, newEmail: string, oldEmail?: string | null) => Promise<{ success: boolean; newEmail: string }>;
  refreshProfileFn?: () => Promise<void>;
  startSessionHandoffFn?: () => void;
  endSessionHandoffFn?: () => void;
  sendPasswordResetLinkFn?: (email: string) => Promise<void>;
  logAuthEventFn?: (entry: Record<string, any>) => Promise<void>;
  lookupEmailChangeRequestFn?: (reqId: string, uid: string) => Promise<EmailChangeRequest | null>;
  verifyCustomEmailChangeFn?: (payload: {
    reqId: string;
    token: string;
    uid: string;
  }) => Promise<{
    ok: boolean;
    status: number;
    data: Record<string, any>;
  }>;
  clearLocalPendingKeysFn?: (uid: string) => void;
  notifySecurityEventFn?: (action: "registration_verified" | "password_reset_completed") => Promise<void>;
  notifyPasswordResetConfirmedFn?: (email: string) => Promise<void>;
  signOutFn?: () => Promise<void>;
  runtimeOrigin?: string;
}

const TRUSTED_ACTION_ORIGINS = new Set([
  "https://community-link-hub.pages.dev",
  "https://linkcloud-5bb2f.firebaseapp.com",
  "https://linkcloud-5bb2f.web.app",
]);

const SELF_ACTION_HANDLER_PATHS = new Set([
  "/acctmgmt",
  "/verify-handler",
  "/email-action",
]);

function normalizePathOnly(pathname: string): string {
  const clean = (pathname || "/").split("?")[0].split("#")[0].replace(/\/+$/, "");
  return clean || "/";
}

export function maskEmailAddress(email?: string | null): string {
  const raw = String(email || "").trim();
  if (!raw || !raw.includes("@")) return raw;
  const [local, domain] = raw.split("@");
  if (!local || !domain) return raw;
  if (local.length <= 2) {
    return `${local[0] || "*"}***@${domain}`;
  }
  const start = local.slice(0, 2);
  const end = local.slice(-1);
  return `${start}***${end}@${domain}`;
}

export function parseAccountActionParams(search: string): ParsedAccountActionParams {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  const rawMode = (params.get("mode") || "").trim();

  let mode: AccountActionMode = "unknown";
  if (rawMode === "resetPassword") mode = "resetPassword";
  else if (rawMode === "verifyEmail") mode = "verifyEmail";
  else if (rawMode === "recoverEmail") mode = "recoverEmail";
  else if (rawMode === "verifyAndChangeEmail") mode = "verifyAndChangeEmail";
  else if (rawMode === "signIn") mode = "signIn";

  return {
    mode,
    rawMode,
    oobCode: (params.get("oobCode") || "").trim(),
    apiKey: (params.get("apiKey") || "").trim(),
    continueUrl: (params.get("continueUrl") || "").trim(),
    lang: (params.get("lang") || "en").trim() || "en",
    token: (params.get("token") || "").trim(),
    reqId: (params.get("reqId") || params.get("requestId") || "").trim(),
    uid: (params.get("uid") || "").trim(),
    email: (params.get("email") || "").trim(),
  };
}

/**
 * Validates continueUrl strictly against an internal/trusted allowlist.
 * Blocks open redirects, javascript:/data: protocols, //evil.com, and self-loops onto /acctmgmt.
 */
export function validateContinueUrl(
  rawUrl: string | null | undefined,
  runtimeOrigin?: string
): ContinueUrlValidationResult {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) {
    return { safe: false, url: null, reason: "empty" };
  }
  if (hasDisallowedUrlScheme(trimmed)) {
    return { safe: false, url: null, reason: "disallowed_scheme" };
  }

  // Internal relative path check
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
      return { safe: false, url: null, reason: "protocol_relative" };
    }
    const cleanPath = normalizePathOnly(trimmed);
    if (SELF_ACTION_HANDLER_PATHS.has(cleanPath)) {
      return { safe: false, url: null, reason: "self_loop" };
    }
    return { safe: true, url: trimmed };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { safe: false, url: null, reason: "non_http_protocol" };
    }

    const originLower = parsed.origin.toLowerCase();
    const runtimeLower = runtimeOrigin
      ? (() => {
          try {
            return new URL(runtimeOrigin).origin.toLowerCase();
          } catch {
            return "";
          }
        })()
      : "";

    const isAllowedOrigin =
      TRUSTED_ACTION_ORIGINS.has(originLower) ||
      (Boolean(runtimeLower) && originLower === runtimeLower);

    if (!isAllowedOrigin) {
      return { safe: false, url: null, reason: "untrusted_origin" };
    }

    // Disallow http on production non-localhost hosts
    const hostLower = parsed.hostname.toLowerCase();
    const isLocalHost =
      hostLower === "localhost" || hostLower === "127.0.0.1" || hostLower === "[::1]";
    if (parsed.protocol === "http:" && !isLocalHost) {
      return { safe: false, url: null, reason: "insecure_http" };
    }

    const cleanPath = normalizePathOnly(parsed.pathname);
    if (SELF_ACTION_HANDLER_PATHS.has(cleanPath)) {
      return { safe: false, url: null, reason: "self_loop" };
    }

    const pathAndQuery = `${parsed.pathname || "/"}${parsed.search}${parsed.hash}`;
    // If runtimeOrigin matches or is an internal LinkCloud host, normalize safely
    if (runtimeLower && originLower === runtimeLower) {
      return { safe: true, url: pathAndQuery };
    }
    return { safe: true, url: `${parsed.origin}${pathAndQuery}` };
  } catch {
    return { safe: false, url: null, reason: "malformed_url" };
  }
}

export function evaluatePasswordPolicy(
  password: string,
  confirmPassword: string
): PasswordPolicyEvaluation {
  const minLength = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[^a-zA-Z0-9]/.test(password);
  const matchesConfirm = confirmPassword.length > 0 && password === confirmPassword;

  const passedCriteria = [minLength, hasUpper, hasLower, hasNumber, hasSpecial].filter(Boolean).length;
  const extraLengthBonus = password.length >= 12 ? 1 : 0;
  let score = 0;
  if (password.length === 0) score = 0;
  else if (passedCriteria <= 2) score = 1;
  else if (passedCriteria <= 3) score = 2;
  else if (passedCriteria === 4 || (passedCriteria === 5 && !extraLengthBonus)) score = 3;
  else score = 4;

  const labels: Array<PasswordPolicyEvaluation["strengthLabel"]> = [
    "Too Weak",
    "Weak",
    "Fair",
    "Good",
    "Strong",
  ];

  const baseCheck = validatePasswordStrength(password);
  let error = baseCheck.error;
  if (baseCheck.valid && !matchesConfirm) {
    error = "Passwords do not match.";
  }

  return {
    valid: baseCheck.valid && matchesConfirm,
    minLength,
    hasUpper,
    hasLower,
    hasNumber,
    hasSpecial,
    matchesConfirm,
    score,
    strengthLabel: labels[score],
    error,
  };
}

export function mapActionError(
  err: unknown,
  mode: AccountActionMode
): MappedActionError {
  const errObj = typeof err === "object" && err !== null ? (err as Record<string, any>) : {};
  const rawCode = typeof errObj.code === "string" ? errObj.code.toLowerCase().trim() : "";
  const rawMessage =
    typeof errObj.message === "string"
      ? errObj.message
      : typeof err === "string"
      ? err
      : "";
  const lowerMsg = rawMessage.toLowerCase();
  const status = Number(errObj.status || 0);

  if (rawCode === "auth/weak-password" || lowerMsg.includes("weak-password")) {
    return {
      screen: "invalid",
      code: "auth/weak-password",
      title: "Weak Password",
      message:
        "Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.",
      isWeakPassword: true,
    };
  }

  if (
    rawCode === "auth/expired-action-code" ||
    lowerMsg.includes("expired-action-code") ||
    errObj.detailsCode === "expired" ||
    status === 410 && lowerMsg.includes("expired")
  ) {
    const expiredMessages: Record<AccountActionMode, string> = {
      resetPassword:
        "This password reset link has expired. Request a fresh link below to set a new password.",
      verifyEmail:
        "This email verification link has expired. Use the option below to send a new verification link.",
      recoverEmail:
        "This email recovery link has expired. Sign in or contact LinkCloud support if your email was changed unexpectedly.",
      verifyAndChangeEmail:
        `This verification link has expired (email change links are valid for ${TOKEN_TTL_MINUTES} minutes). Request a new one from your Profile Settings.`,
      signIn: "This link has expired.",
      unknown: "This action link has expired.",
    };
    return {
      screen: "expired",
      code: "auth/expired-action-code",
      title: "Action Link Expired",
      message: expiredMessages[mode],
    };
  }

  if (
    rawCode === "auth/network-request-failed" ||
    lowerMsg.includes("network-request-failed") ||
    lowerMsg.includes("failed to fetch") ||
    lowerMsg.includes("networkerror") ||
    lowerMsg.includes("network request failed")
  ) {
    return {
      screen: "network_error",
      code: "auth/network-request-failed",
      title: "Network Connection Issue",
      message:
        "We could not reach authentication servers. Check your internet connection and retry.",
    };
  }

  if (
    rawCode === "auth/too-many-requests" ||
    rawCode === "auth/internal-error" ||
    rawCode === "auth/app-deleted" ||
    rawCode === "auth/invalid-api-key" ||
    rawCode === "auth/api-key-not-valid" ||
    rawCode === "auth/user-disabled" ||
    rawCode === "auth/operation-not-allowed" ||
    status === 503 ||
    status === 500 ||
    lowerMsg.includes("too-many-requests") ||
    lowerMsg.includes("internal-error") ||
    lowerMsg.includes("user-disabled")
  ) {
    let message =
      "The authentication service is temporarily busy. Please wait a moment and try again.";
    let title = "Service Temporarily Unavailable";

    if (rawCode === "auth/user-disabled" || lowerMsg.includes("user-disabled")) {
      title = "Account Disabled";
      message = "This account has been disabled. Please contact LinkCloud support for assistance.";
    } else if (rawCode === "auth/too-many-requests" || lowerMsg.includes("too-many-requests")) {
      title = "Too Many Attempts";
      message =
        "Too many authentication attempts were detected. Please wait a few minutes and try again.";
    } else if (rawCode === "auth/operation-not-allowed") {
      title = "Action Not Enabled";
      message = "This account operation is currently disabled.";
    }

    return {
      screen: "service_error",
      code: rawCode || "service_error",
      title,
      message,
    };
  }

  if (
    rawCode === "auth/invalid-action-code" ||
    rawCode === "auth/user-not-found" ||
    rawCode === "auth/invalid-credential" ||
    lowerMsg.includes("invalid-action-code") ||
    lowerMsg.includes("user-not-found")
  ) {
    const invalidMessages: Record<AccountActionMode, string> = {
      resetPassword:
        "This password reset link is invalid or has already been used. Request a fresh link below to continue.",
      verifyEmail:
        "This email verification link is invalid or has already been used. Use the option below to send a new verification link.",
      recoverEmail:
        "This email recovery link is invalid or has already been used.",
      verifyAndChangeEmail:
        "This email change verification link is invalid, mismatched, or has already been used.",
      signIn: "This link is invalid.",
      unknown: "This action link is invalid or missing a required verification code.",
    };
    return {
      screen: "invalid",
      code: rawCode || "auth/invalid-action-code",
      title: "Invalid or Used Link",
      message: invalidMessages[mode],
    };
  }

  return {
    screen: "unexpected_error",
    code: rawCode || "unexpected_error",
    title: "Something Went Wrong",
    message:
      "We could not complete your account action right now. Please try again or return to LinkCloud.",
  };
}

async function defaultLookupEmailChangeRequest(
  reqId: string,
  uid: string
): Promise<EmailChangeRequest | null> {
  if (reqId) {
    try {
      const snap = await getDoc(doc(db, "emailChangeRequests", reqId));
      if (snap.exists()) {
        return { requestId: snap.id, ...snap.data() } as EmailChangeRequest;
      }
    } catch {
      // Fallback below
    }
  }

  if (!reqId && uid) {
    try {
      const activeSnap = await getDoc(doc(db, `users/${uid}/emailChanges`, "active"));
      if (activeSnap.exists()) {
        const uData = activeSnap.data();
        const rawStatus = String(uData.status || "").toLowerCase();
        return {
          requestId: uData.requestId || `req_${uid}`,
          userId: uid,
          oldEmail: uData.oldEmail || "",
          newEmail: uData.targetEmail || uData.newEmail || "",
          status: (rawStatus === "verified" || rawStatus === "completed"
            ? rawStatus
            : rawStatus === "cancelled"
            ? "cancelled"
            : rawStatus === "superseded"
            ? "superseded"
            : rawStatus === "expired"
            ? "expired"
            : "pending") as EmailChangeRequest["status"],
          createdAt: uData.createdAt || Date.now(),
          expiresAt: uData.expiresAt || Date.now() + TOKEN_TTL_MS,
          version: uData.version || 1,
          updatedAt: uData.updatedAt || Date.now(),
        };
      }
    } catch {
      // Fallback below
    }

    try {
      const q = query(collection(db, "emailChangeRequests"), where("userId", "==", uid));
      const qSnap = await getDocs(q);
      if (!qSnap.empty) {
        const sorted = qSnap.docs
          .map((d) => ({ requestId: d.id, ...d.data() } as EmailChangeRequest))
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        return sorted[0];
      }
    } catch {
      // ignore
    }
  }

  return null;
}

function createDefaultDeps(overrides?: ActionHandlerDeps): Required<ActionHandlerDeps> {
  const activeAuth = overrides?.auth || auth;
  return {
    auth: activeAuth,
    getCurrentUser: overrides?.getCurrentUser || (() => activeAuth?.currentUser || null),
    checkActionCodeFn:
      overrides?.checkActionCodeFn || ((code: string) => checkActionCode(activeAuth, code)),
    applyActionCodeFn:
      overrides?.applyActionCodeFn || ((code: string) => applyActionCode(activeAuth, code)),
    verifyPasswordResetCodeFn:
      overrides?.verifyPasswordResetCodeFn ||
      ((code: string) => verifyPasswordResetCode(activeAuth, code)),
    confirmPasswordResetFn:
      overrides?.confirmPasswordResetFn ||
      ((code: string, pw: string) => confirmPasswordReset(activeAuth, code, pw)),
    reloadUserFn:
      overrides?.reloadUserFn ||
      (async (user: User) => {
        await reload(user);
      }),
    signInWithCustomTokenFn:
      overrides?.signInWithCustomTokenFn ||
      (async (customToken: string) => {
        await signInWithCustomToken(activeAuth, customToken);
      }),
    upsertUserProfileFn:
      overrides?.upsertUserProfileFn ||
      (async (uid: string, data: Record<string, any>) => {
        await upsertUserProfile(uid, data as any);
      }),
    commitEmailChangeFn:
      overrides?.commitEmailChangeFn ||
      ((uid: string, newEmail: string, oldEmail?: string | null) =>
        commitEmailChangeInFirestore(uid, newEmail, oldEmail)),
    refreshProfileFn: overrides?.refreshProfileFn || (async () => {}),
    startSessionHandoffFn: overrides?.startSessionHandoffFn || (() => {}),
    endSessionHandoffFn: overrides?.endSessionHandoffFn || (() => {}),
    sendPasswordResetLinkFn:
      overrides?.sendPasswordResetLinkFn || ((email: string) => sendPasswordResetLink(email)),
    logAuthEventFn:
      overrides?.logAuthEventFn || ((entry: Record<string, any>) => logAuthEvent(entry as any)),
    lookupEmailChangeRequestFn:
      overrides?.lookupEmailChangeRequestFn || defaultLookupEmailChangeRequest,
    verifyCustomEmailChangeFn:
      overrides?.verifyCustomEmailChangeFn ||
      (async (payload) => {
        const res = await fetch("/api/email-change/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        return { ok: res.ok, status: res.status, data };
      }),
      clearLocalPendingKeysFn:
      overrides?.clearLocalPendingKeysFn ||
      ((uid: string) => {
        if (typeof window !== "undefined" && window.localStorage && uid) {
          try {
            window.localStorage.removeItem(`pending_email_${uid}`);
            window.localStorage.removeItem(`pending_email_req_${uid}`);
            window.localStorage.removeItem(`pending_email_expires_${uid}`);
            window.localStorage.removeItem(`resend_email_change_${uid}`);
          } catch {
            // ignore storage errors
          }
        }
      }),
    notifySecurityEventFn:
      overrides?.notifySecurityEventFn ||
      (async (action) => {
        try {
          const current = activeAuth?.currentUser;
          if (!current || typeof current.getIdToken !== "function") return;
          const idToken = await current.getIdToken(true);
          if (!idToken) return;
          await fetch("/api/auth/security-event", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ action }),
          }).catch(() => {});
        } catch {
          // best-effort security notification
        }
      }),
    notifyPasswordResetConfirmedFn:
      overrides?.notifyPasswordResetConfirmedFn ||
      (async (email: string) => {
        try {
          const clean = String(email || "").trim().toLowerCase();
          if (!clean) return;
          await fetch("/api/auth/password-reset-confirmed", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: clean, ...getClientDeviceInfo() }),
          }).catch(() => {});
        } catch {
          // best-effort security notification
        }
      }),
    signOutFn:
      overrides?.signOutFn ||
      (async () => {
        await firebaseSignOut(activeAuth);
      }),
    runtimeOrigin:
      overrides?.runtimeOrigin ??
      (typeof window !== "undefined" ? window.location.origin : "https://community-link-hub.pages.dev"),
  };
}

/**
 * Step 1: Read-only inspection of the action parameters.
 * NEVER executes destructive/one-time mutations (`applyActionCode`, `confirmPasswordReset`,
 * or `/api/email-change/verify`) during inspection so email link scanners/pre-fetchers cannot consume tokens.
 */
export async function inspectAccountAction(
  params: ParsedAccountActionParams,
  overrides?: ActionHandlerDeps
): Promise<ActionInspectionResult> {
  const deps = createDefaultDeps(overrides);
  const { url: safeContinueUrl } = validateContinueUrl(params.continueUrl, deps.runtimeOrigin);

  // If mode query param was omitted (e.g., forwarded from /verify-email?oobCode=...), infer safely
  if (params.mode === "unknown" && !params.rawMode) {
    if (params.reqId || params.token) {
      return inspectAccountAction(
        { ...params, mode: "verifyAndChangeEmail" },
        overrides
      );
    }
    if (params.oobCode) {
      try {
        const info = await deps.checkActionCodeFn(params.oobCode);
        const op = String(info?.operation || "").toUpperCase();
        if (op === "PASSWORD_RESET") {
          return inspectAccountAction(
            { ...params, mode: "resetPassword" },
            overrides
          );
        }
        if (op === "RECOVER_EMAIL") {
          return inspectAccountAction(
            { ...params, mode: "recoverEmail" },
            overrides
          );
        }
        if (op === "VERIFY_AND_CHANGE_EMAIL") {
          return inspectAccountAction(
            { ...params, mode: "verifyAndChangeEmail" },
            overrides
          );
        }
        if (op === "VERIFY_EMAIL") {
          const currentUser = deps.getCurrentUser();
          const targetEmail = info?.data?.email || currentUser?.email || params.email || "";
          return {
            screen: "confirm_verify_email",
            mode: "verifyEmail",
            title: "Confirm Email Verification",
            message:
              "Click the confirmation button below to verify your email address and activate your LinkCloud account.",
            email: targetEmail,
            oobCode: params.oobCode,
            uid: params.uid || currentUser?.uid || "",
            safeContinueUrl,
          };
        }
      } catch (err) {
        const mapped = mapActionError(err, "verifyEmail");
        return {
          screen: mapped.screen,
          mode: "verifyEmail",
          title: mapped.title,
          message: mapped.message,
          safeContinueUrl,
        };
      }
    }
  }

  // Unsupported or missing action mode
  if (params.mode === "unknown" || params.mode === "signIn") {
    return {
      screen: "unsupported",
      mode: params.mode,
      title:
        params.mode === "signIn"
          ? "Unsupported Sign-In Link"
          : "Unsupported Account Action",
      message:
        params.mode === "signIn"
          ? "Email-link sign-in is not enabled on LinkCloud. Please sign in using your password, Mobile OTP, or Google account."
          : "This account action URL is missing a valid action mode or is not supported by LinkCloud.",
      safeContinueUrl,
    };
  }

  // 1. resetPassword -> verifyPasswordResetCode (non-destructive verification of code)
  if (params.mode === "resetPassword") {
    if (!params.oobCode) {
      return {
        screen: "invalid",
        mode: "resetPassword",
        title: "Missing Reset Code",
        message: "No password reset verification code was found in this link.",
        safeContinueUrl,
      };
    }

    try {
      const email = await deps.verifyPasswordResetCodeFn(params.oobCode);
      void Promise.resolve(
        deps.logAuthEventFn({
          event: "ACCTMGMT_RESET_CODE_VERIFIED",
          method: "password_reset",
          context: "password_reset",
          outcome: "success",
          identifier: email,
        })
      ).catch(() => {});

      return {
        screen: "reset_form",
        mode: "resetPassword",
        title: "Set New Password",
        message: "Choose a strong new password for your LinkCloud account.",
        email,
        oobCode: params.oobCode,
        safeContinueUrl,
      };
    } catch (err) {
      void Promise.resolve(
        deps.logAuthEventFn({
          event: "ACCTMGMT_RESET_CODE_VERIFIED",
          method: "password_reset",
          context: "password_reset",
          outcome: "failure",
          error: err,
        })
      ).catch(() => {});
      const mapped = mapActionError(err, "resetPassword");
      return {
        screen: mapped.screen,
        mode: "resetPassword",
        title: mapped.title,
        message: mapped.message,
        safeContinueUrl,
      };
    }
  }

  // 2. verifyEmail -> checkActionCode first, then render explicit user confirmation screen
  if (params.mode === "verifyEmail") {
    if (!params.oobCode) {
      return {
        screen: "invalid",
        mode: "verifyEmail",
        title: "Missing Verification Code",
        message: "No email verification code was found in this link.",
        safeContinueUrl,
      };
    }

    try {
      const info = await deps.checkActionCodeFn(params.oobCode);
      const currentUser = deps.getCurrentUser();
      const targetEmail = info?.data?.email || currentUser?.email || params.email || "";

      return {
        screen: "confirm_verify_email",
        mode: "verifyEmail",
        title: "Confirm Email Verification",
        message:
          "Click the confirmation button below to verify your email address and activate your LinkCloud account.",
        email: targetEmail,
        oobCode: params.oobCode,
        uid: params.uid || currentUser?.uid || "",
        safeContinueUrl,
      };
    } catch (err) {
      const mapped = mapActionError(err, "verifyEmail");
      const currentUser = deps.getCurrentUser();
      if (mapped.screen === "invalid" && currentUser) {
        try {
          await deps.reloadUserFn(currentUser);
        } catch {
          // ignore
        }
        const refreshed = deps.getCurrentUser();
        if (refreshed?.emailVerified) {
          return {
            screen: "already_completed",
            mode: "verifyEmail",
            title: "Email Already Verified",
            message:
              "Your email address has already been verified. You can continue using your LinkCloud account.",
            email: refreshed.email || "",
            alreadyCompletedReason: "verified",
            safeContinueUrl,
          };
        }
      }

      return {
        screen: mapped.screen,
        mode: "verifyEmail",
        title: mapped.title,
        message: mapped.message,
        safeContinueUrl,
      };
    }
  }

  // 3. recoverEmail -> checkActionCode first, show restored email & require explicit confirmation
  if (params.mode === "recoverEmail") {
    if (!params.oobCode) {
      return {
        screen: "invalid",
        mode: "recoverEmail",
        title: "Missing Recovery Code",
        message: "No email recovery code was found in this link.",
        safeContinueUrl,
      };
    }

    try {
      const info = await deps.checkActionCodeFn(params.oobCode);
      const restoredEmail = info?.data?.email || "";
      const overwrittenEmail = info?.data?.previousEmail || "";

      return {
        screen: "confirm_recover_email",
        mode: "recoverEmail",
        title: "Confirm Email Address Recovery",
        message:
          "Proceeding will restore your previous account email address and revoke the unauthorized change.",
        restoredEmail,
        overwrittenEmail,
        oobCode: params.oobCode,
        safeContinueUrl,
      };
    } catch (err) {
      const mapped = mapActionError(err, "recoverEmail");
      return {
        screen: mapped.screen,
        mode: "recoverEmail",
        title: mapped.title,
        message: mapped.message,
        safeContinueUrl,
      };
    }
  }

  // 4. verifyAndChangeEmail -> Supports BOTH custom token links AND native Firebase oobCode links
  const currentUser = deps.getCurrentUser();
  const isCustomTokenFlow = Boolean(params.token || params.reqId);

  if (!isCustomTokenFlow && !params.oobCode) {
    return {
      screen: "invalid",
      mode: "verifyAndChangeEmail",
      title: "Invalid Verification Link",
      message: "No verification code or token was provided in this email change link.",
      safeContinueUrl,
    };
  }

  if (isCustomTokenFlow) {
    if (!params.reqId || !params.token) {
      return {
        screen: "invalid",
        mode: "verifyAndChangeEmail",
        title: "Malformed Email Change Link",
        message: "This email change link is incomplete. Please request a fresh verification email.",
        safeContinueUrl,
      };
    }

    const targetUid = params.uid || currentUser?.uid || "";
    const reqDoc = await deps.lookupEmailChangeRequestFn(params.reqId, targetUid);

    if (reqDoc) {
      if (params.uid && reqDoc.userId && params.uid !== reqDoc.userId) {
        return {
          screen: "invalid",
          mode: "verifyAndChangeEmail",
          title: "Account Mismatch",
          message: "This verification link does not belong to the specified account.",
          safeContinueUrl,
        };
      }
      if (currentUser && reqDoc.userId && currentUser.uid !== reqDoc.userId) {
        return {
          screen: "invalid",
          mode: "verifyAndChangeEmail",
          title: "Different Signed-In Account",
          message:
            "You are currently signed in to a different LinkCloud account than this verification link targets. Sign out or open this link in the target session.",
          safeContinueUrl,
        };
      }

      const now = Date.now();
      if (reqDoc.status === "cancelled") {
        return {
          screen: "already_completed",
          mode: "verifyAndChangeEmail",
          title: "Email Change Cancelled",
          message: "This email change request was previously cancelled and is no longer active.",
          alreadyCompletedReason: "cancelled",
          oldEmail: reqDoc.oldEmail,
          newEmail: reqDoc.newEmail,
          safeContinueUrl,
        };
      }
      if (reqDoc.status === "superseded") {
        return {
          screen: "already_completed",
          mode: "verifyAndChangeEmail",
          title: "Link Replaced by Newer Request",
          message:
            "A newer verification link was sent for your email change. Please open the latest email in your inbox.",
          alreadyCompletedReason: "superseded",
          oldEmail: reqDoc.oldEmail,
          newEmail: reqDoc.newEmail,
          safeContinueUrl,
        };
      }
      if (reqDoc.status === "completed" || reqDoc.status === "verified") {
        return {
          screen: "already_completed",
          mode: "verifyAndChangeEmail",
          title: "Email Change Already Completed",
          message: "This email address update has already been verified and applied to your account.",
          alreadyCompletedReason: "completed",
          oldEmail: reqDoc.oldEmail,
          newEmail: reqDoc.newEmail,
          safeContinueUrl,
        };
      }
      if ((reqDoc.status as string) === "failed") {
        const failureReason = String((reqDoc as any).failureReason || "");
        return {
          screen: "invalid",
          mode: "verifyAndChangeEmail",
          title:
            failureReason === "address_taken"
              ? "Email Address Already Registered"
              : "Email Change Could Not Be Completed",
          message:
            failureReason === "address_taken"
              ? "This Gmail is already registered to another account. Please choose a different Gmail address in Profile Settings."
              : "This email change could not be completed. Please submit a new request from Profile Settings.",
          oldEmail: reqDoc.oldEmail,
          newEmail: reqDoc.newEmail,
          safeContinueUrl,
        };
      }
      if (reqDoc.status === "expired" || (reqDoc.expiresAt && now > reqDoc.expiresAt)) {
        return {
          screen: "expired",
          mode: "verifyAndChangeEmail",
          title: "Verification Link Expired",
          message:
            `This email change verification link has expired (links are valid for ${TOKEN_TTL_MINUTES} minutes). Request a new link from Profile Settings.`,
          oldEmail: reqDoc.oldEmail,
          newEmail: reqDoc.newEmail,
          safeContinueUrl,
        };
      }
    }

    return {
      screen: "confirm_email_change",
      mode: "verifyAndChangeEmail",
      title: "Confirm Email Address Change",
      message:
        "Confirm below to update your LinkCloud primary sign-in email address.",
      flowType: "custom",
      reqId: params.reqId,
      uid: targetUid,
      token: params.token,
      oldEmail: reqDoc?.oldEmail || currentUser?.email || "",
      newEmail: reqDoc?.newEmail || params.email || "",
      activeReqDoc: reqDoc,
      safeContinueUrl,
    };
  }

  // Native Firebase oobCode verifyAndChangeEmail branch
  try {
    const info = await deps.checkActionCodeFn(params.oobCode);
    const newEmail = info?.data?.email || params.email || "";
    const oldEmail = info?.data?.previousEmail || currentUser?.email || "";

    return {
      screen: "confirm_email_change",
      mode: "verifyAndChangeEmail",
      title: "Confirm Email Address Change",
      message:
        "Confirm below to apply your new email address to your LinkCloud account.",
      flowType: "firebase",
      oobCode: params.oobCode,
      uid: params.uid || currentUser?.uid || "",
      oldEmail,
      newEmail,
      safeContinueUrl,
    };
  } catch (err) {
    const mapped = mapActionError(err, "verifyAndChangeEmail");
    return {
      screen: mapped.screen,
      mode: "verifyAndChangeEmail",
      title: mapped.title,
      message: mapped.message,
      safeContinueUrl,
    };
  }
}

export async function submitPasswordReset(
  oobCode: string,
  newPassword: string,
  confirmPassword: string,
  email: string | undefined,
  continueUrl: string | null,
  overrides?: ActionHandlerDeps
): Promise<ActionExecutionResult> {
  const deps = createDefaultDeps(overrides);
  const policy = evaluatePasswordPolicy(newPassword, confirmPassword);
  if (!policy.valid) {
    return {
      screen: "reset_form",
      mode: "resetPassword",
      title: "Validation Error",
      message: policy.error || "Please satisfy all password requirements.",
      email,
      safeContinueUrl: continueUrl,
      inlineError: policy.error || "Please satisfy all password requirements.",
    };
  }

  try {
    await deps.confirmPasswordResetFn(oobCode, newPassword);
    if (email && (overrides?.notifyPasswordResetConfirmedFn || typeof window !== "undefined")) {
      void Promise.resolve(deps.notifyPasswordResetConfirmedFn(email)).catch(() => {});
    }
    if (deps.getCurrentUser()) {
      await Promise.resolve(deps.signOutFn()).catch(() => {});
    }
    void Promise.resolve(
      deps.logAuthEventFn({
        event: "ACCTMGMT_PASSWORD_RESET_COMPLETED",
        method: "password_reset",
        context: "password_reset",
        outcome: "success",
        identifier: email || null,
      })
    ).catch(() => {});

    return {
      screen: "success",
      mode: "resetPassword",
      title: "Password Updated Successfully",
      message:
        "For your security you were signed out. Sign in with your new password.",
      email,
      safeContinueUrl: continueUrl,
    };
  } catch (err) {
    void Promise.resolve(
      deps.logAuthEventFn({
        event: "ACCTMGMT_PASSWORD_RESET_COMPLETED",
        method: "password_reset",
        context: "password_reset",
        outcome: "failure",
        error: err,
        identifier: email || null,
      })
    ).catch(() => {});

    const mapped = mapActionError(err, "resetPassword");
    if (mapped.isWeakPassword) {
      return {
        screen: "reset_form",
        mode: "resetPassword",
        title: "Weak Password",
        message: mapped.message,
        email,
        safeContinueUrl: continueUrl,
        inlineError: mapped.message,
      };
    }

    return {
      screen: mapped.screen,
      mode: "resetPassword",
      title: mapped.title,
      message: mapped.message,
      email,
      safeContinueUrl: continueUrl,
    };
  }
}

export async function confirmVerifiedEmailAction(
  inspection: ActionInspectionResult,
  overrides?: ActionHandlerDeps
): Promise<ActionExecutionResult> {
  const deps = createDefaultDeps(overrides);
  const oobCode = inspection.oobCode || "";
  if (!oobCode) {
    return {
      screen: "invalid",
      mode: "verifyEmail",
      title: "Missing Verification Code",
      message: "No email verification code was provided.",
      safeContinueUrl: inspection.safeContinueUrl,
    };
  }

  try {
    await deps.applyActionCodeFn(oobCode);

    // Only reload & sync if user is ALREADY signed in. NEVER auto-login a logged-out user.
    const currentUser = deps.getCurrentUser();
    if (currentUser) {
      try {
        await deps.reloadUserFn(currentUser);
      } catch {
        // non-fatal reload warning
      }
      await deps
        .upsertUserProfileFn(currentUser.uid, {
          emailVerified: true,
          status: "active",
        })
        .catch(() => {});
      await deps.refreshProfileFn().catch(() => {});
      void Promise.resolve(deps.notifySecurityEventFn("registration_verified")).catch(() => {});
    }

    void Promise.resolve(
      deps.logAuthEventFn({
        event: "ACCTMGMT_EMAIL_VERIFIED",
        method: "email_verification",
        context: "email_verification",
        outcome: "success",
        uid: currentUser?.uid || inspection.uid || null,
        identifier: inspection.email || currentUser?.email || null,
      })
    ).catch(() => {});

    return {
      screen: "success",
      mode: "verifyEmail",
      title: "Email Address Verified",
      message:
        "Your LinkCloud email address has been verified successfully.",
      email: inspection.email || currentUser?.email || undefined,
      safeContinueUrl: inspection.safeContinueUrl,
    };
  } catch (err) {
    void Promise.resolve(
      deps.logAuthEventFn({
        event: "ACCTMGMT_EMAIL_VERIFIED",
        method: "email_verification",
        context: "email_verification",
        outcome: "failure",
        error: err,
        uid: deps.getCurrentUser()?.uid || inspection.uid || null,
      })
    ).catch(() => {});

    const mapped = mapActionError(err, "verifyEmail");
    const currentUser = deps.getCurrentUser();
    if (mapped.screen === "invalid" && currentUser) {
      try {
        await deps.reloadUserFn(currentUser);
      } catch {
        // ignore
      }
      const refreshed = deps.getCurrentUser();
      if (refreshed?.emailVerified) {
        return {
          screen: "already_completed",
          mode: "verifyEmail",
          title: "Email Already Verified",
          message:
            "Your email address is already verified. No further action is required.",
          email: refreshed.email || inspection.email,
          alreadyCompletedReason: "verified",
          safeContinueUrl: inspection.safeContinueUrl,
        };
      }
    }

    return {
      screen: mapped.screen,
      mode: "verifyEmail",
      title: mapped.title,
      message: mapped.message,
      safeContinueUrl: inspection.safeContinueUrl,
    };
  }
}

export async function confirmRecoverEmailAction(
  inspection: ActionInspectionResult,
  overrides?: ActionHandlerDeps
): Promise<ActionExecutionResult> {
  const deps = createDefaultDeps(overrides);
  const oobCode = inspection.oobCode || "";
  if (!oobCode) {
    return {
      screen: "invalid",
      mode: "recoverEmail",
      title: "Missing Recovery Code",
      message: "No email recovery code was provided.",
      safeContinueUrl: inspection.safeContinueUrl,
    };
  }

  try {
    await deps.applyActionCodeFn(oobCode);

    const currentUser = deps.getCurrentUser();
    if (currentUser) {
      try {
        await deps.reloadUserFn(currentUser);
      } catch {
        // ignore transient refresh failure
      }
      if (inspection.restoredEmail) {
        await deps
          .upsertUserProfileFn(currentUser.uid, {
            email: inspection.restoredEmail.toLowerCase(),
            emailVerified: true,
            pendingEmail: null,
          })
          .catch(() => {});
      }
      await deps.refreshProfileFn().catch(() => {});
    }

    void Promise.resolve(
      deps.logAuthEventFn({
        event: "ACCTMGMT_EMAIL_RECOVERED",
        method: "email_change",
        context: "email_verification",
        outcome: "success",
        uid: currentUser?.uid || null,
        identifier: inspection.restoredEmail || null,
      })
    ).catch(() => {});

    return {
      screen: "success",
      mode: "recoverEmail",
      title: "Previous Email Address Restored",
      message:
        "Your previous email address has been restored. For account security, we strongly recommend resetting your password right away.",
      restoredEmail: inspection.restoredEmail,
      oldEmail: inspection.overwrittenEmail,
      safeContinueUrl: inspection.safeContinueUrl,
    };
  } catch (err) {
    void Promise.resolve(
      deps.logAuthEventFn({
        event: "ACCTMGMT_EMAIL_RECOVERED",
        method: "email_change",
        context: "email_verification",
        outcome: "failure",
        error: err,
      })
    ).catch(() => {});

    const mapped = mapActionError(err, "recoverEmail");
    return {
      screen: mapped.screen,
      mode: "recoverEmail",
      title: mapped.title,
      message: mapped.message,
      safeContinueUrl: inspection.safeContinueUrl,
    };
  }
}

export async function confirmEmailChangeAction(
  inspection: ActionInspectionResult,
  overrides?: ActionHandlerDeps
): Promise<ActionExecutionResult> {
  const deps = createDefaultDeps(overrides);
  const currentUser = deps.getCurrentUser();

  if (inspection.flowType === "custom") {
    const reqId = inspection.reqId || "";
    const token = inspection.token || "";
    const uid = inspection.uid || currentUser?.uid || "";

    if (!reqId || !token) {
      return {
        screen: "invalid",
        mode: "verifyAndChangeEmail",
        title: "Invalid Email Change Link",
        message: "Missing verification parameters for this email change request.",
        safeContinueUrl: inspection.safeContinueUrl,
      };
    }

    try {
      const result = await deps.verifyCustomEmailChangeFn({ reqId, token, uid });
      const data = result.data || {};

      if (!result.ok) {
        const errCode = data?.details?.code || data?.code || "";
        if (errCode === "address_taken" || result.status === 409) {
          return {
            screen: "invalid",
            mode: "verifyAndChangeEmail",
            title: "Email Address Already Registered",
            message:
              data?.error ||
              "This Gmail is already registered to another account.",
            safeContinueUrl: inspection.safeContinueUrl,
          };
        }
        if (errCode === "cancelled") {
          return {
            screen: "already_completed",
            mode: "verifyAndChangeEmail",
            title: "Email Change Cancelled",
            message: "This email change request was cancelled and cannot be completed.",
            alreadyCompletedReason: "cancelled",
            safeContinueUrl: inspection.safeContinueUrl,
          };
        }
        if (errCode === "superseded") {
          return {
            screen: "already_completed",
            mode: "verifyAndChangeEmail",
            title: "Verification Link Replaced",
            message:
              "A newer verification link was sent for this email change. Please use your latest email.",
            alreadyCompletedReason: "superseded",
            safeContinueUrl: inspection.safeContinueUrl,
          };
        }
        if (errCode === "expired" || result.status === 410) {
          return {
            screen: "expired",
            mode: "verifyAndChangeEmail",
            title: "Verification Link Expired",
            message:
              "This verification link has expired. Return to LinkCloud Profile Settings to send a fresh link.",
            safeContinueUrl: inspection.safeContinueUrl,
          };
        }
        if (result.status === 503 || result.status === 500) {
          return {
            screen: "service_error",
            mode: "verifyAndChangeEmail",
            title: "Verification Service Unavailable",
            message:
              data?.error ||
              "Our email verification service is temporarily busy. Please try again in a moment.",
            safeContinueUrl: inspection.safeContinueUrl,
          };
        }
        return {
          screen: "invalid",
          mode: "verifyAndChangeEmail",
          title: "Invalid or Used Link",
          message:
            data?.error ||
            "This verification link is invalid, mismatched, or has already been used.",
          safeContinueUrl: inspection.safeContinueUrl,
        };
      }

      const finalNewEmail = String(data.newEmail || inspection.newEmail || "").trim();
      const finalOldEmail = String(data.oldEmail || inspection.oldEmail || "").trim();
      const finalUid = String(data.uid || uid || "").trim();

      if (finalUid) {
        deps.clearLocalPendingKeysFn(finalUid);
      }

      // Only transition an active session (never auto-sign-in someone who is intentionally logged out unless customToken corresponds to active session or matches verification handoff)
      if (data.customToken && currentUser && (!finalUid || currentUser.uid === finalUid)) {
        try {
          deps.startSessionHandoffFn();
          await deps.signInWithCustomTokenFn(data.customToken);
          await deps.refreshProfileFn();
        } catch {
          // Non-fatal: email change already succeeded server-side
        } finally {
          deps.endSessionHandoffFn();
        }
      }

      if (data.alreadyCompleted) {
        return {
          screen: "already_completed",
          mode: "verifyAndChangeEmail",
          title: "Email Change Already Completed",
          message:
            "Your LinkCloud email address change has already been verified and updated.",
          oldEmail: finalOldEmail || undefined,
          newEmail: finalNewEmail || undefined,
          alreadyCompletedReason: "completed",
          safeContinueUrl: inspection.safeContinueUrl,
        };
      }

      return {
        screen: "success",
        mode: "verifyAndChangeEmail",
        title: "Email Address Updated",
        message:
          "Your primary LinkCloud email address has been verified and updated successfully.",
        oldEmail: finalOldEmail || undefined,
        newEmail: finalNewEmail || undefined,
        safeContinueUrl: inspection.safeContinueUrl,
      };
    } catch (err) {
      const mapped = mapActionError(err, "verifyAndChangeEmail");
      return {
        screen: mapped.screen,
        mode: "verifyAndChangeEmail",
        title: mapped.title,
        message: mapped.message,
        safeContinueUrl: inspection.safeContinueUrl,
      };
    }
  }

  // Native Firebase oobCode verifyAndChangeEmail flow
  const oobCode = inspection.oobCode || "";
  if (!oobCode) {
    return {
      screen: "invalid",
      mode: "verifyAndChangeEmail",
      title: "Missing Verification Code",
      message: "No verification code was found in this email change link.",
      safeContinueUrl: inspection.safeContinueUrl,
    };
  }

  try {
    await deps.applyActionCodeFn(oobCode);

    const activeUser = deps.getCurrentUser();
    const targetEmail = inspection.newEmail || "";
    const previousEmail = inspection.oldEmail || activeUser?.email || "";

    if (activeUser && targetEmail) {
      try {
        await deps.reloadUserFn(activeUser);
      } catch {
        // non-fatal
      }
      // Preserve activeUser.uid strictly (never create duplicate account document)
      await deps
        .commitEmailChangeFn(activeUser.uid, targetEmail, previousEmail)
        .catch(() => {});
      await deps.refreshProfileFn().catch(() => {});
    }

    return {
      screen: "success",
      mode: "verifyAndChangeEmail",
      title: "Email Address Updated",
      message:
        "Your email address change has been confirmed and applied to your LinkCloud account.",
      oldEmail: previousEmail || undefined,
      newEmail: targetEmail || undefined,
      safeContinueUrl: inspection.safeContinueUrl,
    };
  } catch (err) {
    const mapped = mapActionError(err, "verifyAndChangeEmail");
    return {
      screen: mapped.screen,
      mode: "verifyAndChangeEmail",
      title: mapped.title,
      message: mapped.message,
      safeContinueUrl: inspection.safeContinueUrl,
    };
  }
}

export async function requestFreshResetLink(
  email: string,
  overrides?: ActionHandlerDeps
): Promise<{ ok: boolean; message: string; retryAfter?: number }> {
  const clean = String(email || "").trim();
  if (!clean) {
    return { ok: false, message: "Please enter your registered email address." };
  }
  const genericSuccess = `If an active account exists for that email address, a new password reset link has been sent. The link is ${FIREBASE_NATIVE_LINK_VALIDITY_TEXT}.`;

  if (overrides?.sendPasswordResetLinkFn) {
    try {
      await overrides.sendPasswordResetLinkFn(clean);
      return { ok: true, message: genericSuccess };
    } catch (err: any) {
      const mapped = mapActionError(err, "resetPassword");
      return {
        ok: false,
        message: err?.message || mapped.message,
      };
    }
  }

  try {
    const res = await fetch("/api/auth/request-password-reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: clean }),
    });
    const data: Record<string, any> = await res.json().catch(() => ({}));
    if (!res.ok) {
      const retryAfter =
        typeof data?.retryAfter === "number" && data.retryAfter > 0
          ? Math.ceil(data.retryAfter)
          : undefined;
      return {
        ok: false,
        message:
          typeof data?.error === "string" && data.error.trim()
            ? data.error
            : res.status === 429 && retryAfter
            ? `Please wait ${retryAfter} seconds before requesting another reset link.`
            : "We could not send a new reset link right now. Please try again shortly.",
        retryAfter,
      };
    }
    return { ok: true, message: genericSuccess };
  } catch (err: any) {
    const mapped = mapActionError(err, "resetPassword");
    return {
      ok: false,
      message: mapped.message,
    };
  }
}
