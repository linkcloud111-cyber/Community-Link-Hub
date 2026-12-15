import {
  normalizeIndianMobileNumber,
  sanitizeString,
  STRICT_EMAIL_REGEX,
} from "./group-validation";

export const EMAIL_ACTION_LINK_TTL_MS = 5 * 60 * 1000; // 5 minutes (LNK)
export const EMAIL_ACTION_LINK_TTL_MINUTES = 5;
export const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds (CD)
export const RESEND_COOLDOWN_SEC = 60;
export const LOGIN_LOCKOUT_MAX_FAILS = 5;
export const LOGIN_LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const LOGIN_LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
export const HOURLY_RATE_LIMIT_MAX = 5;
export const HOURLY_RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const UNVERIFIED_CLEANUP_MS = 4 * 60 * 60 * 1000; // 4 hours (H4)
export const DELETION_REJECT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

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
  displayName?: string;
  accountUid?: string;
  phone?: string;
}

export function validateStrongPassword(
  password: string,
  context?: PasswordContextHints
): { valid: boolean; error?: string } {
  if (!password) {
    return { valid: false, error: "Password is required." };
  }

  if (password.length < 8) {
    return { valid: false, error: "Password must be at least 8 characters long." };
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

  // Reject simple sequential patterns like 123456 or qwerty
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

    const uidClean = (context.accountUid || "").trim().toLowerCase();
    if (uidClean && uidClean.length >= 4 && lower.includes(uidClean)) {
      return {
        valid: false,
        error: "Password must not contain your User ID.",
      };
    }

    const nameTokens = (context.displayName || "")
      .trim()
      .toLowerCase()
      .split(/\s+/)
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

  if (age < 18) {
    return { valid: false, age, error: "You must be at least 18 years old." };
  }

  return { valid: true, age };
}

export function normalizeAccountUidInput(raw: string | undefined | null): string {
  const clean = sanitizeString(raw).replace(/^@+/, "");
  return clean;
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
      error: "Enter your User ID, Gmail address, or +91 mobile number.",
    };
  }

  // 1. Contains '@' -> treat as Email (unless starts with '@username' without domain)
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
      error: "Please enter a valid User ID.",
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

  // 3. Account UID / User ID (e.g., "linkcloud101", "LC1234", "uid_...", "ajitkumar1493")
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
    error: "Enter a valid User ID, @gmail.com address, or 10-digit +91 mobile number.",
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
  if (duration === "24h") return new Date(nowMs + 24 * 60 * 60 * 1000).toISOString();
  if (duration === "3d") return new Date(nowMs + 3 * 24 * 60 * 60 * 1000).toISOString();
  if (duration === "7d") return new Date(nowMs + 7 * 24 * 60 * 60 * 1000).toISOString();
  if (duration === "30d") return new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString();
  if (duration === "90d") return new Date(nowMs + 90 * 24 * 60 * 60 * 1000).toISOString();
  if (duration === "custom" && customDateIso) {
    const parsed = new Date(customDateIso);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}
