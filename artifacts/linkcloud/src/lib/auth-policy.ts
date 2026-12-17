import {
  normalizeIndianMobileNumber,
  sanitizeString,
  STRICT_EMAIL_REGEX,
} from "./group-validation";

// Base time units (single source of truth)
export const MS_PER_SECOND = 1000;
export const SECONDS_PER_MINUTE = 60;
export const MINUTES_PER_HOUR = 60;
export const HOURS_PER_DAY = 24;
export const MS_PER_MINUTE = SECONDS_PER_MINUTE * MS_PER_SECOND;
export const MS_PER_HOUR = MINUTES_PER_HOUR * MS_PER_MINUTE;
export const MS_PER_DAY = HOURS_PER_DAY * MS_PER_HOUR;
export const CLOCK_SKEW_TOLERANCE_MS = MS_PER_MINUTE;

/**
 * Lifetime for LinkCloud-owned tokens and codes ONLY:
 * - Email change verification token
 * - Mobile number change OTP
 * - Mobile sign-in OTP
 *
 * NOTE: Firebase-native action links (verify email, reset password) have lifetimes
 * controlled exclusively by Firebase and MUST NOT reference any minute/hour constant.
 * Always use FIREBASE_NATIVE_LINK_VALIDITY_TEXT for those flows.
 */
export const TOKEN_TTL_MINUTES = 5;
export const TOKEN_TTL_MS = TOKEN_TTL_MINUTES * MS_PER_MINUTE;

/**
 * Exact wording for Firebase-native email action links (verify email, reset password).
 */
export const FIREBASE_NATIVE_LINK_VALIDITY_TEXT = "valid for a limited time and works once";

// Unverified provisional account auto-cleanup (must match cleanup job & verify screen)
export const UNVERIFIED_CLEANUP_HOURS = 4;
export const UNVERIFIED_CLEANUP_MS = UNVERIFIED_CLEANUP_HOURS * MS_PER_HOUR;
export const UNVERIFIED_VERIFY_NOTICE = `Please verify within ${UNVERIFIED_CLEANUP_HOURS} hours. Unverified accounts are removed automatically after ${UNVERIFIED_CLEANUP_HOURS} hours.`;

// Resend cooldown & hourly rate caps
export const RESEND_COOLDOWN_SEC = 60;
export const RESEND_COOLDOWN_MS = RESEND_COOLDOWN_SEC * MS_PER_SECOND;
export const HOURLY_RATE_LIMIT_MAX = 5;
export const HOURLY_RATE_LIMIT_WINDOW_MS = MS_PER_HOUR;

// Durable login lockout (server-mediated sign-in routes)
export const LOGIN_LOCKOUT_MAX_FAILS = 5;
export const LOGIN_LOCKOUT_WINDOW_MINUTES = 15;
export const LOGIN_LOCKOUT_WINDOW_MS = LOGIN_LOCKOUT_WINDOW_MINUTES * MS_PER_MINUTE;
export const LOGIN_LOCKOUT_DURATION_MINUTES = 15;
export const LOGIN_LOCKOUT_DURATION_MS = LOGIN_LOCKOUT_DURATION_MINUTES * MS_PER_MINUTE;

// IP burst rate limits (edge isolate & Node dev guards)
export const IP_BURST_WINDOW_MS = MS_PER_MINUTE;
export const IP_BURST_MAX_ATTEMPTS = 30;
export const AUTH_CHECK_BURST_MAX_ATTEMPTS = 20;
export const MOBILE_LOGIN_IP_MAX_ATTEMPTS = 25;
export const MOBILE_LOGIN_PHONE_WINDOW_MS = TOKEN_TTL_MS;
export const MOBILE_LOGIN_PHONE_MAX_ATTEMPTS = 10;

// OTP policy (own codes / Firebase phone OTP UI expiry)
export const OTP_LENGTH = 6;
export const OTP_TTL_MINUTES = TOKEN_TTL_MINUTES;
export const OTP_TTL_MS = TOKEN_TTL_MS;
export const OTP_MAX_ATTEMPTS = 5;

// Password policy & recent-reset verification window
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_STRONG_LENGTH = 12;
export const PASSWORD_RESET_RECENT_WINDOW_MINUTES = 2;
export const PASSWORD_RESET_RECENT_WINDOW_MS = PASSWORD_RESET_RECENT_WINDOW_MINUTES * MS_PER_MINUTE;

// Identity & profile limits
export const MIN_ACCOUNT_AGE_YEARS = 18;
export const MAX_ACCOUNT_AGE_YEARS = 120;
export const FULL_NAME_MIN_LENGTH = 2;
export const FULL_NAME_MAX_LENGTH = 60;
export const USERNAME_MIN_LENGTH = 4;
export const USERNAME_MAX_LENGTH = 24;
export const USERNAME_BASE_MAX_LENGTH = 14;
export const USERNAME_REGEX = /^[a-z][a-z0-9_]{3,23}$/;
export const PROFILE_COMPLETION_TOTAL_FIELDS = 9;

// Account deletion & moderation
export const DELETION_REJECT_COOLDOWN_DAYS = 7;
export const DELETION_REJECT_COOLDOWN_MS = DELETION_REJECT_COOLDOWN_DAYS * MS_PER_DAY;
export const DELETION_REASON_MAX_LENGTH = 200;
export const MODERATION_REASON_MIN_LENGTH = 10;

export const MODERATION_POLICIES = [
  "Terms of Service",
  "Community Guidelines",
  "Platform policies",
] as const;

export type ModerationPolicy = (typeof MODERATION_POLICIES)[number];

export const SUSPENSION_DURATION_OPTIONS = [
  { value: "24h", label: "24 hours", ms: MS_PER_DAY },
  { value: "7d", label: "7 days", ms: 7 * MS_PER_DAY },
  { value: "30d", label: "30 days", ms: 30 * MS_PER_DAY },
  { value: "90d", label: "90 days", ms: 90 * MS_PER_DAY },
] as const;

export const SUSPENSION_PRESETS = [
  "24h",
  "3d",
  "7d",
  "30d",
  "90d",
  "indefinite",
  "custom",
] as const;

export type SuspensionPreset = (typeof SUSPENSION_PRESETS)[number];

// Mail delivery & template editor limits
export const MAIL_MAX_ATTEMPTS = 3;
export const MAIL_RETRY_INTERVAL_MINUTES = 15;
export const MAIL_RETRY_MIN_DELAY_MS = MAIL_RETRY_INTERVAL_MINUTES * MS_PER_MINUTE;
export const EMAIL_SUBJECT_MAX_LENGTH = 150;
export const EMAIL_BODY_MAX_LENGTH = 6000;
export const WEBMASTER_TEST_EMAIL_DAILY_LIMIT = 3;

// Email change reconciliation & session refresh
export const EMAIL_CHANGE_RECONCILE_DELAY_SECONDS = 30;
export const EMAIL_CHANGE_RECONCILE_DELAY_MS = EMAIL_CHANGE_RECONCILE_DELAY_SECONDS * MS_PER_SECOND;
export const SESSION_REFRESH_WINDOW_MINUTES = 10;
export const SESSION_REFRESH_WINDOW_MS = SESSION_REFRESH_WINDOW_MINUTES * MS_PER_MINUTE;
export const SESSION_REFRESH_MAX_AGE_MS = MS_PER_DAY;
export const SESSION_REFRESH_MAX_PER_UID = 5;
export const SESSION_REFRESH_MAX_PER_IP = 10;

// Avatar defaults
export const AVATAR_MAX_BYTES = 1024 * 1024;
export const AVATAR_ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
export const AVATAR_PRESET_COLORS = [
  "#6d28d9",
  "#1d6fe6",
  "#0f9b6e",
  "#e08a00",
  "#d63384",
  "#7c4dff",
] as const;

export const DEFAULT_APP_URL = "https://community-link-hub.pages.dev";

export const COMMON_WEAK_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "password@1",
  "password@123",
  "pass@123",
  "admin@123",
  "admin123",
  "welcome@123",
  "welcome123",
  "linkcloud",
  "linkcloud123",
  "linkcloud@123",
  "qwerty123",
  "qwerty@123",
  "12345678",
  "123456789",
  "abc@1234",
  "test@123",
  "india@123",
  "user@123",
  "changeme1!",
  "p@ssword1",
  "p@ssw0rd",
  "aa123456!",
]);

export function formatDurationMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / SECONDS_PER_MINUTE);
  const secs = safe % SECONDS_PER_MINUTE;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function canonicalGmailKey(email: string | undefined | null): string {
  const clean = sanitizeString(email).toLowerCase();
  if (!clean) return "";
  const atIdx = clean.indexOf("@");
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (domain === "gmail.com" || domain === "googlemail.com") {
    const plusIdx = local.indexOf("+");
    const baseLocal = (plusIdx >= 0 ? local.slice(0, plusIdx) : local).replace(/\./g, "");
    return `${baseLocal}@gmail.com`;
  }
  return clean;
}

export interface GmailValidationResult {
  valid: boolean;
  cleanEmail: string;
  canonicalKey: string;
  error?: string;
}

export function validateStrictGmail(email: string): GmailValidationResult {
  if (!email || !email.trim()) {
    return {
      valid: false,
      cleanEmail: "",
      canonicalKey: "",
      error: "Please enter a valid, active email address.",
    };
  }

  const cleanEmail = email.trim().toLowerCase();
  const canonicalKey = canonicalGmailKey(cleanEmail);

  if (!STRICT_EMAIL_REGEX.test(cleanEmail)) {
    return {
      valid: false,
      cleanEmail,
      canonicalKey,
      error: "Please enter a valid, active email address.",
    };
  }

  const parts = cleanEmail.split("@");
  if (parts.length !== 2) {
    return {
      valid: false,
      cleanEmail,
      canonicalKey,
      error: "Please enter a valid, active email address.",
    };
  }

  const [localPart, domainPart] = parts;

  if (domainPart !== "gmail.com") {
    return {
      valid: false,
      cleanEmail,
      canonicalKey,
      error: "Only @gmail.com email addresses are allowed.",
    };
  }

  const GMAIL_LOCAL_REGEX = /^[a-z0-9._]+$/;
  if (!GMAIL_LOCAL_REGEX.test(localPart)) {
    return {
      valid: false,
      cleanEmail,
      canonicalKey,
      error: "Please enter a valid, active email address.",
    };
  }

  if (localPart.length < 6 || localPart.length > 30) {
    return {
      valid: false,
      cleanEmail,
      canonicalKey,
      error: "Please enter a valid Gmail address (6-30 characters).",
    };
  }

  const firstChar = localPart.charAt(0);
  const lastChar = localPart.charAt(localPart.length - 1);
  if (!/[a-z0-9]/.test(firstChar) || !/[a-z0-9]/.test(lastChar)) {
    return {
      valid: false,
      cleanEmail,
      canonicalKey,
      error: "Please enter a valid, active email address.",
    };
  }

  if (/[\._]{2,}/.test(localPart)) {
    return {
      valid: false,
      cleanEmail,
      canonicalKey,
      error: "Please enter a valid, active email address.",
    };
  }

  return { valid: true, cleanEmail, canonicalKey };
}

export function validateNewGmailStrict(
  newEmailInput: string,
  currentEmail?: string | null
): {
  valid: boolean;
  cleanEmail: string;
  canonicalKey: string;
  error?: string;
  isCurrent?: boolean;
} {
  const base = validateStrictGmail(newEmailInput);
  if (!base.valid) {
    return base;
  }

  const currentClean = (currentEmail || "").trim().toLowerCase();
  const currentCanonical = canonicalGmailKey(currentClean);
  if (
    (currentClean && base.cleanEmail === currentClean) ||
    (currentCanonical && base.canonicalKey === currentCanonical)
  ) {
    return {
      valid: false,
      cleanEmail: base.cleanEmail,
      canonicalKey: base.canonicalKey,
      isCurrent: true,
      error: "New email must be different from your current email.",
    };
  }

  return base;
}

export interface PasswordContextHints {
  email?: string;
  name?: string;
  displayName?: string;
  username?: string;
  accountUid?: string;
  phone?: string;
}

export function isCommonOrRepeatedPassword(password: string): boolean {
  if (!password) return false;
  const lower = password.toLowerCase();
  const alphaDigitsOnly = lower.replace(/[^a-z0-9]/g, "");
  if (COMMON_WEAK_PASSWORDS.has(lower) || COMMON_WEAK_PASSWORDS.has(alphaDigitsOnly)) {
    return true;
  }
  if (/password|12345|012345|234567|345678|456789|abcdef|qwerty|asdfgh|zxcvbn/i.test(lower)) {
    return true;
  }
  if (/(.)\1{3}/i.test(password)) {
    return true;
  }
  return false;
}

export interface PasswordStrengthRule {
  id: string;
  label: string;
  met: boolean;
}

export interface PasswordStrengthResult {
  level: 0 | 1 | 2 | 3;
  label: "Not set" | "Weak" | "Medium" | "Strong";
  percent: 0 | 33 | 66 | 100;
  rules: PasswordStrengthRule[];
}

export function getPasswordStrength(password: string): PasswordStrengthResult {
  const p = String(password || "");
  const rules: PasswordStrengthRule[] = [
    { id: "len", label: `${PASSWORD_MIN_LENGTH}+ characters`, met: p.length >= PASSWORD_MIN_LENGTH },
    { id: "upper", label: "1 uppercase", met: /[A-Z]/.test(p) },
    { id: "lower", label: "1 lowercase", met: /[a-z]/.test(p) },
    { id: "digit", label: "1 number", met: /[0-9]/.test(p) },
    { id: "special", label: "1 special character", met: /[^A-Za-z0-9]/.test(p) },
  ];

  if (!p) {
    return { level: 0, label: "Not set", percent: 0, rules };
  }

  const metCount = rules.filter((r) => r.met).length;
  const weak = isCommonOrRepeatedPassword(p);
  if (metCount <= 2) {
    return { level: 1, label: "Weak", percent: 33, rules };
  }
  if (metCount < rules.length || weak) {
    return { level: 2, label: "Medium", percent: 66, rules };
  }
  return { level: 3, label: "Strong", percent: 100, rules };
}

export function validateStrongPassword(
  password: string,
  context?: PasswordContextHints
): { valid: boolean; error?: string } {
  if (!password) {
    return { valid: false, error: "Password is required." };
  }

  if (password.length < PASSWORD_MIN_LENGTH) {
    return {
      valid: false,
      error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`,
    };
  }

  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSpecial = /[^a-zA-Z0-9]/.test(password);

  if (!hasUpper || !hasLower || !hasDigit || !hasSpecial) {
    return {
      valid: false,
      error: "Password must contain uppercase, lowercase, number and special character.",
    };
  }

  const lower = password.toLowerCase();
  const alphaDigitsOnly = lower.replace(/[^a-z0-9]/g, "");

  if (COMMON_WEAK_PASSWORDS.has(lower) || COMMON_WEAK_PASSWORDS.has(alphaDigitsOnly)) {
    return {
      valid: false,
      error: "This password is too common and easy to guess. Choose a stronger password.",
    };
  }

  if (/(.)\1{3}/i.test(password)) {
    return {
      valid: false,
      error: "Avoid 4 or more repeated characters in a row in your password.",
    };
  }

  if (/012345|123456|234567|345678|456789|abcdef|qwerty|asdfgh|zxcvbn/i.test(lower)) {
    return {
      valid: false,
      error: "Avoid predictable sequences like 123456 or qwerty in your password.",
    };
  }

  if (context) {
    const emailLocal = (context.email || "").trim().toLowerCase().split("@")[0];
    if (emailLocal && emailLocal.length >= 4 && lower.includes(emailLocal)) {
      return {
        valid: false,
        error: "Password must not contain your email username.",
      };
    }

    const usernameClean = (context.username || "").trim().toLowerCase();
    if (usernameClean && usernameClean.length >= 4 && lower.includes(usernameClean)) {
      return {
        valid: false,
        error: "Password must not contain your username.",
      };
    }

    const uidClean = (context.accountUid || "").trim().toLowerCase();
    if (uidClean && uidClean.length >= 4 && lower.includes(uidClean)) {
      return {
        valid: false,
        error: "Password must not contain your User ID.",
      };
    }

    const fullName = context.displayName || context.name || "";
    const nameTokens = fullName
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .map((t) => t.replace(/[^a-z0-9]/g, ""))
      .filter((t) => t.length >= 4);
    for (const token of nameTokens) {
      if (lower.includes(token)) {
        return {
          valid: false,
          error: "Password must not contain your name.",
        };
      }
    }

    const phoneDigits = (context.phone || "").replace(/\D/g, "").slice(-10);
    if (phoneDigits.length === 10 && lower.includes(phoneDigits)) {
      return {
        valid: false,
        error: "Password must not contain your mobile number.",
      };
    }
  }

  return { valid: true };
}

export function validateAdultDob(
  dob: string
): { valid: boolean; age?: number; error?: string } {
  if (!dob || !dob.trim()) {
    return { valid: false, error: "Date of birth is required." };
  }

  const parts = dob.trim().split("-");
  if (parts.length !== 3) {
    return { valid: false, error: "Please enter a valid date of birth." };
  }
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  if (isNaN(year) || isNaN(month) || isNaN(day)) {
    return { valid: false, error: "Please enter a valid date of birth." };
  }

  const birthDate = new Date(year, month, day);
  if (
    birthDate.getFullYear() !== year ||
    birthDate.getMonth() !== month ||
    birthDate.getDate() !== day
  ) {
    return { valid: false, error: "Please enter a valid date of birth." };
  }

  const today = new Date();
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (birthDate > todayMidnight || year < 1900) {
    return { valid: false, error: "Please enter a valid date of birth." };
  }

  let age = today.getFullYear() - birthDate.getFullYear();
  const m = today.getMonth() - birthDate.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }

  if (age < MIN_ACCOUNT_AGE_YEARS) {
    return { valid: false, age, error: `You must be at least ${MIN_ACCOUNT_AGE_YEARS} years old.` };
  }

  if (age > MAX_ACCOUNT_AGE_YEARS) {
    return { valid: false, age, error: "Please enter a valid date of birth." };
  }

  return { valid: true, age };
}

export function generateUsernameCandidate(fullName: string): string {
  const base =
    String(fullName || "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, USERNAME_BASE_MAX_LENGTH) || "user";
  const prefix = /^[a-z]/.test(base) ? base : `u${base}`.slice(0, USERNAME_BASE_MAX_LENGTH);

  let suffixNum = 0;
  const cryptoObj = typeof globalThis !== "undefined" ? (globalThis as any).crypto : undefined;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    cryptoObj.getRandomValues(buf);
    suffixNum = 1000 + (buf[0] % 9000);
  } else {
    suffixNum = 1000 + Math.floor(Math.random() * 9000);
  }
  return `${prefix}${String(suffixNum)}`;
}

export function normalizeUsername(raw: string | undefined | null): string {
  return sanitizeString(raw).replace(/^@+/, "").toLowerCase();
}

export function isValidUsername(raw: string | undefined | null): boolean {
  return USERNAME_REGEX.test(normalizeUsername(raw));
}

export function normalizeAccountUidInput(raw: string | undefined | null): string {
  return sanitizeString(raw).replace(/^@+/, "");
}

export type SmartIdentifierMode = "empty" | "mobile" | "email" | "username";

export interface SmartIdentifierMeta {
  mode: SmartIdentifierMode;
  badge: string;
  normalizedValue: string;
  normalizedDigits: string;
  isValidMobile: boolean;
  showIndiaPrefix: boolean;
}

export function getSmartIdentifierMeta(rawInput: string): SmartIdentifierMeta {
  const raw = String(rawInput ?? "");
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      mode: "empty",
      badge: "",
      normalizedValue: "",
      normalizedDigits: "",
      isValidMobile: false,
      showIndiaPrefix: false,
    };
  }

  const looksNumeric = /^[\d\s+\-]*$/.test(raw);
  if (looksNumeric) {
    let digits = raw.replace(/\D/g, "");
    if ((trimmed.startsWith("+") || digits.length >= 12) && digits.startsWith("91")) {
      digits = digits.slice(2);
    }
    digits = digits.slice(0, 10);
    if (digits.length > 0) {
      return {
        mode: "mobile",
        badge: "Mobile detected",
        normalizedValue: digits,
        normalizedDigits: digits,
        isValidMobile: /^[6-9]\d{9}$/.test(digits),
        showIndiaPrefix: true,
      };
    }
  }

  if (trimmed.includes("@") && !trimmed.startsWith("@")) {
    return {
      mode: "email",
      badge: "Gmail mode",
      normalizedValue: raw,
      normalizedDigits: "",
      isValidMobile: false,
      showIndiaPrefix: false,
    };
  }

  return {
    mode: "username",
    badge: "Username mode",
    normalizedValue: raw,
    normalizedDigits: "",
    isValidMobile: false,
    showIndiaPrefix: false,
  };
}

export type LoginIdentifierKind = "email" | "mobile" | "username" | "invalid";

export interface DetectedLoginIdentifier {
  kind: LoginIdentifierKind;
  normalized: string;
  canonicalEmail?: string;
  mobileVariations?: string[];
  error?: string;
}

export function detectLoginIdentifier(rawInput: string): DetectedLoginIdentifier {
  const raw = sanitizeString(rawInput);
  if (!raw) {
    return {
      kind: "invalid",
      normalized: "",
      error: "Enter your username, Gmail address, or +91 mobile number.",
    };
  }

  // 1. Starts with '@' without domain -> username handle
  if (raw.startsWith("@") && !raw.slice(1).includes("@")) {
    const handle = normalizeAccountUidInput(raw);
    if (/^[a-z0-9_.-]{3,64}$/i.test(handle)) {
      return {
        kind: "username",
        normalized: handle,
      };
    }
    return {
      kind: "invalid",
      normalized: handle,
      error: "Please enter a valid username or User ID.",
    };
  }

  if (raw.includes("@")) {
    const gmailCheck = validateStrictGmail(raw);
    if (!gmailCheck.valid) {
      return {
        kind: "invalid",
        normalized: gmailCheck.cleanEmail,
        canonicalEmail: gmailCheck.canonicalKey,
        error: gmailCheck.error || "Please enter a valid @gmail.com address.",
      };
    }
    return {
      kind: "email",
      normalized: gmailCheck.cleanEmail,
      canonicalEmail: gmailCheck.canonicalKey,
    };
  }

  // 2. Numeric / '+91' mobile number check
  const strippedPhoneCandidate = raw.replace(/[\s\-\(\)]/g, "");
  if (/^(\+?91|0)?\d{10,12}$/.test(strippedPhoneCandidate) || /^\+/.test(strippedPhoneCandidate)) {
    const mobileCheck = normalizeIndianMobileNumber(raw);
    if (!mobileCheck.valid) {
      return {
        kind: "invalid",
        normalized: raw,
        error: mobileCheck.error || "Please enter a valid 10-digit Indian mobile number.",
      };
    }
    return {
      kind: "mobile",
      normalized: mobileCheck.canonical,
      mobileVariations: mobileCheck.variations,
    };
  }

  // 3. Username or legacy Account UID
  const handle = normalizeAccountUidInput(raw);
  if (/^[a-z0-9][a-z0-9_.-]{2,63}$/i.test(handle)) {
    return {
      kind: "username",
      normalized: handle,
    };
  }

  return {
    kind: "invalid",
    normalized: raw,
    error: "Enter a valid username, @gmail.com address, or 10-digit +91 mobile number.",
  };
}

export function isWithinUnverifiedGracePeriod(
  creationMs: number,
  nowMs: number = Date.now()
): boolean {
  // Fail closed when timestamp is missing/corrupt: never delete unknown-age accounts automatically.
  if (!Number.isFinite(creationMs) || creationMs <= 0) {
    return true;
  }
  return nowMs - creationMs < UNVERIFIED_CLEANUP_MS;
}

export function computeSuspensionEndIso(
  duration: SuspensionPreset,
  customDateIso?: string | null,
  nowMs: number = Date.now()
): string | null {
  if (duration === "24h") return new Date(nowMs + MS_PER_DAY).toISOString();
  if (duration === "3d") return new Date(nowMs + 3 * MS_PER_DAY).toISOString();
  if (duration === "7d") return new Date(nowMs + 7 * MS_PER_DAY).toISOString();
  if (duration === "30d") return new Date(nowMs + 30 * MS_PER_DAY).toISOString();
  if (duration === "90d") return new Date(nowMs + 90 * MS_PER_DAY).toISOString();
  if (duration === "custom" && customDateIso) {
    const parsed = new Date(customDateIso);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

export function parseSuspensionDurationLabel(presetOrLabel?: string | null): string {
  const raw = String(presetOrLabel || "").trim();
  if (!raw) return "Temporary";
  const match = SUSPENSION_DURATION_OPTIONS.find(
    (o) => o.value === raw.toLowerCase() || o.label.toLowerCase() === raw.toLowerCase()
  );
  if (match) return match.label;
  if (raw.toLowerCase() === "3d") return "3 days";
  if (raw.toLowerCase() === "indefinite") return "Indefinite";
  return raw;
}

function formatBlockedDateEnIn(isoOrMs?: string | number | null): string {
  if (!isoOrMs) return "further notice";
  const ms = typeof isoOrMs === "number" ? isoOrMs : Date.parse(String(isoOrMs));
  if (!Number.isFinite(ms)) return String(isoOrMs);
  try {
    return new Date(ms).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "long",
      year: "numeric",
    });
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export type BlockedAccountKind = "banned" | "suspended" | "deleted" | "locked";

export function formatBlockedAccountMessage(
  kind: BlockedAccountKind,
  opts?: {
    decisionId?: string | null;
    appealReference?: string | null;
    suspendedUntil?: string | number | null;
    suspensionDuration?: string | null;
    reason?: string | null;
    retryAfterSec?: number | null;
  }
): { title: string; message: string } {
  if (kind === "banned") {
    const hasRefs = Boolean(opts?.decisionId || opts?.appealReference);
    const refText = hasRefs
      ? ` Reference ID ${opts?.decisionId || "N/A"}. Appeal reference ${opts?.appealReference || "N/A"}.`
      : "";
    return {
      title: "Account permanently banned",
      message: `Your account was permanently banned after an administrative review.${refText} To appeal, use the official LinkCloud support channel.`,
    };
  }
  if (kind === "suspended") {
    const untilText = formatBlockedDateEnIn(opts?.suspendedUntil);
    const durText = opts?.suspensionDuration
      ? ` (${parseSuspensionDurationLabel(opts.suspensionDuration)})`
      : "";
    const reasonText = (opts?.reason || "").trim() || "Policy review";
    return {
      title: "Account temporarily suspended",
      message: `Your account is suspended until ${untilText}${durText}. Reason: ${reasonText}. Do not create another account to bypass a suspension.`,
    };
  }
  if (kind === "deleted") {
    return {
      title: "Account deleted",
      message:
        "Your LinkCloud account was permanently deleted after your request was approved by the Webmaster.",
    };
  }
  const wait = formatDurationMmSs(opts?.retryAfterSec ?? LOGIN_LOCKOUT_DURATION_MINUTES * SECONDS_PER_MINUTE);
  return {
    title: "Account temporarily locked",
    message: `Too many wrong passwords. Try again in ${wait} or reset your password.`,
  };
}

export function computeProfileCompletion(profile: Record<string, any> | null | undefined): {
  filled: number;
  total: number;
  percent: number;
} {
  const p = profile || {};
  const checks = [
    Boolean(String(p.displayName || p.name || "").trim()),
    Boolean(String(p.username || "").trim()),
    Boolean(String(p.email || "").trim() && p.emailVerified !== false),
    Boolean(String(p.phone || "").trim() && p.phoneVerified === true),
    Boolean(String(p.dob || "").trim()),
    Boolean(String(p.state || "").trim()),
    Boolean(String(p.district || p.city || "").trim()),
    Boolean(String(p.bio || "").trim()),
    Boolean(String(p.photoURL || p.avatarUrl || "").trim() || String(p.gender || "").trim()),
  ];
  const filled = checks.filter(Boolean).length;
  const total = PROFILE_COMPLETION_TOTAL_FIELDS;
  return {
    filled,
    total,
    percent: Math.round((filled / total) * 100),
  };
}

export function getClientDeviceInfo(): { deviceName: string; browserName: string } {
  const ua = typeof navigator !== "undefined" ? String(navigator.userAgent || "") : "";
  if (!ua) return { deviceName: "Web Browser", browserName: "LinkCloud Web" };
  const deviceName = /iPhone|iPad/i.test(ua)
    ? "iPhone / iPad"
    : /Android/i.test(ua)
    ? "Android phone"
    : /Windows/i.test(ua)
    ? "Windows computer"
    : /Mac/i.test(ua)
    ? "Mac computer"
    : /Linux/i.test(ua)
    ? "Linux computer"
    : "Web device";
  const browserName = /Edg\//.test(ua)
    ? "Microsoft Edge"
    : /OPR\//.test(ua)
    ? "Opera"
    : /Firefox\//.test(ua)
    ? "Firefox"
    : /Chrome\//.test(ua)
    ? "Google Chrome"
    : /Safari\//.test(ua)
    ? "Safari"
    : "Web browser";
  return { deviceName, browserName };
}
