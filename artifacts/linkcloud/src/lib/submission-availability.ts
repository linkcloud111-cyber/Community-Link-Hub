import type { SubmissionMode } from "./types";

/**
 * Single source of truth for submission availability state and user-facing copy.
 * Combines SiteSettings.submissionMode with server readiness (Turnstile configuration).
 */
export type SubmissionAvailabilityState =
  | "closed"
  | "signin"
  | "public-ready"
  | "public-unconfigured";

export interface SubmissionAvailabilityCopyEntry {
  heading: string;
  message: string;
  ctaLabel: string | null;
  secondaryCtaLabel: string | null;
  serverErrorMessage: string;
  webmasterBannerTitle?: string;
  webmasterBannerMessage?: string;
}

export const SUBMISSION_AVAILABILITY_COPY: Record<
  SubmissionAvailabilityState,
  SubmissionAvailabilityCopyEntry
> = {
  closed: {
    heading: "Submissions Closed",
    message: "Community submissions are currently closed.",
    ctaLabel: "Browse Directory",
    secondaryCtaLabel: null,
    serverErrorMessage: "Community submissions are currently closed.",
  },
  signin: {
    heading: "Sign In to Submit",
    message:
      "Sign in or create an account to submit your community and track its review status.",
    ctaLabel: "Sign In",
    secondaryCtaLabel: "Create Account",
    serverErrorMessage: "Authentication required. Please sign in to submit a group.",
  },
  "public-ready": {
    heading: "Submit Your Community",
    message:
      "Share your public community link for review. Signed-in members can track and edit submissions from their dashboard.",
    ctaLabel: "Submit Group",
    secondaryCtaLabel: null,
    serverErrorMessage: "",
  },
  "public-unconfigured": {
    heading: "Guest Submissions Unavailable",
    message:
      "Guest submissions are temporarily unavailable because of a site configuration issue. Please sign in or create an account to submit your community.",
    ctaLabel: null,
    secondaryCtaLabel: "Create Account",
    serverErrorMessage:
      "Guest submissions are temporarily unavailable because of a site configuration issue. Please sign in or create an account to submit your community.",
    webmasterBannerTitle: "Visitor verification is not configured",
    webmasterBannerMessage:
      "Public submission mode is selected, but Cloudflare Turnstile bindings are incomplete. Verify TURNSTILE_SITE_KEY (runtime plain text), VITE_TURNSTILE_SITE_KEY (build-time plain text, requires redeploy), and TURNSTILE_SECRET_KEY (runtime secret) in Cloudflare Pages.",
  },
};

export const SUBMISSION_MODE_LABELS: Record<SubmissionMode, string> = {
  closed: "Closed",
  signin: "Sign-in required",
  public: "Public visitor",
};

export interface SubmissionModeDescriptor {
  selectedMode: SubmissionMode;
  effectiveMode: SubmissionMode;
  availability: SubmissionAvailabilityState;
  selectedLabel: string;
  effectiveLabel: string;
  reason: string;
  summary: string;
  needsAttention: boolean;
}

export interface ServerSubmissionState {
  selectedMode: SubmissionMode;
  effectiveMode: SubmissionMode;
  availability: SubmissionAvailabilityState;
  guestSubmissionAvailable: boolean;
  turnstileConfigured: boolean;
  siteKeyConfigured: boolean;
  secretKeyConfigured: boolean;
  missingVarNames: string[];
}

export const TURNSTILE_SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify" as const;

export const TURNSTILE_DIAGNOSTICS_DOC_PATH = "mail_state/turnstile_diagnostics" as const;

export const TURNSTILE_DIAGNOSTICS_WINDOW_MS = 24 * 60 * 60 * 1000;

export const TURNSTILE_OUTCOME_KEYS = [
  "ok",
  "missing_site_key",
  "missing_secret",
  "missing_token",
  "siteverify_unreachable",
  "siteverify_timeout",
  "invalid-input-secret",
  "invalid-input-response",
  "timeout-or-duplicate",
  "bad-request",
  "internal-error",
  "hostname_mismatch",
  "widget_error_110200",
  "widget_error_110100",
  "widget_error_110110",
  "widget_error_400020",
  "widget_error_400070",
  "widget_error_200500",
  "widget_error_110600",
  "widget_error_110620",
  "widget_error_300x",
  "widget_error_600x",
  "other_error",
] as const;

/** Strict numeric allowlist for public Turnstile widget error telemetry (no tokens, no strings). */
export const TURNSTILE_WIDGET_ERROR_ALLOWED_CODES = [
  "110200",
  "110100",
  "110110",
  "400020",
  "400070",
  "200500",
  "110600",
  "110620",
  "300010",
  "300020",
  "300030",
  "600010",
] as const;

export function normalizeTurnstileWidgetErrorCode(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!/^\d{6}$/.test(s)) return null;
  if ((TURNSTILE_WIDGET_ERROR_ALLOWED_CODES as readonly string[]).includes(s)) {
    return s;
  }
  if (s.startsWith("300")) return s;
  if (s.startsWith("600")) return s;
  return null;
}

export function turnstileWidgetErrorOutcomeKey(raw: unknown): TurnstileOutcomeKey | null {
  const code = normalizeTurnstileWidgetErrorCode(raw);
  if (!code) return null;
  if (code === "110200") return "widget_error_110200";
  if (code === "110100") return "widget_error_110100";
  if (code === "110110") return "widget_error_110110";
  if (code === "400020") return "widget_error_400020";
  if (code === "400070") return "widget_error_400070";
  if (code === "200500") return "widget_error_200500";
  if (code === "110600") return "widget_error_110600";
  if (code === "110620") return "widget_error_110620";
  if (code.startsWith("300")) return "widget_error_300x";
  if (code.startsWith("600")) return "widget_error_600x";
  return null;
}

export function formatTurnstileOutcomeLabel(key: string): string {
  if (key.startsWith("widget_error_")) {
    return `widget error ${key.slice("widget_error_".length)}`;
  }
  return key;
}

export type TurnstileOutcomeKey = (typeof TURNSTILE_OUTCOME_KEYS)[number];

export interface TurnstileDiagnosticsSummary {
  windowStartIso: string;
  updatedAt: string;
  counts: Record<string, number>;
  total: number;
}

function isNonEmptyString(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export function resolveSubmissionAvailability(
  mode: SubmissionMode,
  turnstileReady?: boolean | null
): SubmissionAvailabilityState {
  if (mode === "closed") return "closed";
  if (mode === "signin") return "signin";
  if (mode === "public" && turnstileReady === true) return "public-ready";
  return "public-unconfigured";
}

/**
 * Single server-side effective mode & Turnstile readiness resolver.
 * Never returns raw key or secret values — booleans and variable NAMES only.
 */
export function resolveServerSubmissionState(
  rawMode: unknown,
  env: Record<string, unknown> | null | undefined
): ServerSubmissionState {
  const modeStr = String(rawMode || "signin").trim().toLowerCase();
  const selectedMode: SubmissionMode =
    modeStr === "closed" || modeStr === "public" || modeStr === "signin"
      ? modeStr
      : "signin";
  const e = env || {};
  const siteKeyConfigured =
    isNonEmptyString(e.TURNSTILE_SITE_KEY) || isNonEmptyString(e.VITE_TURNSTILE_SITE_KEY);
  const secretKeyConfigured = isNonEmptyString(e.TURNSTILE_SECRET_KEY);
  const turnstileConfigured = siteKeyConfigured && secretKeyConfigured;
  const missingVarNames: string[] = [];
  if (!siteKeyConfigured) missingVarNames.push("TURNSTILE_SITE_KEY");
  if (!secretKeyConfigured) missingVarNames.push("TURNSTILE_SECRET_KEY");

  const availability = resolveSubmissionAvailability(selectedMode, turnstileConfigured);
  const effectiveMode: SubmissionMode =
    availability === "public-unconfigured" ? "signin" : selectedMode;

  return {
    selectedMode,
    effectiveMode,
    availability,
    guestSubmissionAvailable: availability === "public-ready",
    turnstileConfigured,
    siteKeyConfigured,
    secretKeyConfigured,
    missingVarNames,
  };
}

export function normalizeTurnstileOutcomeKey(raw: unknown): TurnstileOutcomeKey {
  const k = String(raw || "").trim();
  if ((TURNSTILE_OUTCOME_KEYS as readonly string[]).includes(k)) {
    return k as TurnstileOutcomeKey;
  }
  return "other_error";
}

export function buildNextTurnstileDiagnosticsDoc(
  existing: Record<string, any> | null | undefined,
  outcome: unknown,
  nowMs: number = Date.now()
): Record<string, any> {
  const safeKey = normalizeTurnstileOutcomeKey(outcome);
  const existingStartMs = Number(existing?.windowStartMs || 0);
  const resetWindow = !existingStartMs || nowMs - existingStartMs >= TURNSTILE_DIAGNOSTICS_WINDOW_MS;
  const windowStartMs = resetWindow ? nowMs : existingStartMs;
  const prevCounts =
    !resetWindow && existing?.counts && typeof existing.counts === "object"
      ? existing.counts
      : {};
  const nextCounts: Record<string, number> = {};
  for (const key of TURNSTILE_OUTCOME_KEYS) {
    const val = Number(prevCounts[key] || 0);
    if (Number.isFinite(val) && val > 0) {
      nextCounts[key] = Math.floor(val);
    }
  }
  nextCounts[safeKey] = (nextCounts[safeKey] || 0) + 1;
  const nowIso = new Date(nowMs).toISOString();
  return {
    windowStartMs,
    windowStartIso: new Date(windowStartMs).toISOString(),
    counts: nextCounts,
    lastOutcome: safeKey,
    updatedAt: nowIso,
  };
}

export function sanitizeTurnstileDiagnosticsDoc(
  doc: Record<string, any> | null | undefined,
  nowMs: number = Date.now()
): TurnstileDiagnosticsSummary | null {
  if (!doc || typeof doc !== "object") return null;
  const windowStartMs = Number(doc.windowStartMs || 0);
  if (!windowStartMs || nowMs - windowStartMs >= TURNSTILE_DIAGNOSTICS_WINDOW_MS) {
    return {
      windowStartIso: new Date(nowMs).toISOString(),
      updatedAt: typeof doc.updatedAt === "string" ? doc.updatedAt : "",
      counts: {},
      total: 0,
    };
  }
  const rawCounts = doc.counts && typeof doc.counts === "object" ? doc.counts : {};
  const counts: Record<string, number> = {};
  let total = 0;
  for (const key of TURNSTILE_OUTCOME_KEYS) {
    const v = Math.floor(Number(rawCounts[key] || 0));
    if (Number.isFinite(v) && v > 0) {
      counts[key] = v;
      total += v;
    }
  }
  return {
    windowStartIso:
      typeof doc.windowStartIso === "string"
        ? doc.windowStartIso
        : new Date(windowStartMs).toISOString(),
    updatedAt: typeof doc.updatedAt === "string" ? doc.updatedAt : "",
    counts,
    total,
  };
}

export function mapTurnstileWidgetError(code?: string | number | null): string {
  const c = String(code || "").trim();
  if (c === "script_blocked") {
    return "The verification widget could not load. An ad blocker or firewall may be blocking challenges.cloudflare.com. Allow it or try again, or sign in to submit.";
  }
  if (c === "110200" || c === "110100" || c === "110110" || c === "domain_not_allowed") {
    return "Verification is not enabled for this domain yet. Please retry in a moment or sign in to submit your community.";
  }
  if (c === "expired" || c === "timeout-or-duplicate") {
    return "The verification check expired and is refreshing automatically. Please complete it again before submitting.";
  }
  if (c === "300010" || c === "300020" || c === "300030") {
    return "The verification check could not finish. Please retry verification or sign in to submit.";
  }
  return "Verification could not be completed right now. Your form is saved here — click Retry verification, or sign in to submit.";
}

/**
 * Webmaster-only precise diagnostics for Cloudflare Turnstile widget error codes.
 * Never exposes secrets or token values.
 */
export function mapTurnstileWidgetErrorForWebmaster(code?: string | number | null): string {
  const c = String(code ?? "").trim();
  if (c === "110200") {
    return "Error 110200 — Domain not authorized: add this hostname in Cloudflare Turnstile Hostname Management (e.g. community-link-hub.pages.dev).";
  }
  if (c === "110100" || c === "110110" || c === "400020") {
    return `Error ${c} — Invalid or unknown site key: verify VITE_TURNSTILE_SITE_KEY (build-time, redeploy required) and TURNSTILE_SITE_KEY match the active Cloudflare Turnstile widget.`;
  }
  if (c === "400070") {
    return "Error 400070 — Site key disabled: re-enable the widget in the Cloudflare Turnstile dashboard or configure a new active site key.";
  }
  if (c === "200500") {
    return "Error 200500 — Turnstile iframe blocked: a browser extension, CSP rule, or network firewall prevented challenges.cloudflare.com from loading.";
  }
  if (c === "110600" || c === "110620") {
    return `Error ${c} — Verification challenge timed out: reload the widget and retry (or check client network latency).`;
  }
  if (/^300\d{3}$/.test(c)) {
    return `Error ${c} — Generic Turnstile client challenge failure (300x family). Reload the widget or inspect browser console/network.`;
  }
  if (/^600\d{3}$/.test(c)) {
    return `Error ${c} — Generic Turnstile challenge error (600x family). Reload the widget or check Cloudflare Turnstile status.`;
  }
  if (c === "script_blocked") {
    return "Script blocked — challenges.cloudflare.com/turnstile/v0/api.js could not load (ad blocker, firewall, or CSP).";
  }
  if (c === "missing_site_key") {
    return "Site key missing — set VITE_TURNSTILE_SITE_KEY (build-time, redeploy) and TURNSTILE_SITE_KEY (runtime).";
  }
  return `Widget error code: ${c || "unknown"}. Verify Turnstile site key and Hostname Management in Cloudflare.`;
}

export function describeSubmissionModeState(
  selectedMode: SubmissionMode,
  turnstileReady?: boolean | null
): SubmissionModeDescriptor {
  const availability = resolveSubmissionAvailability(selectedMode, turnstileReady);
  const effectiveMode: SubmissionMode =
    availability === "public-unconfigured" ? "signin" : selectedMode;
  const selectedLabel = SUBMISSION_MODE_LABELS[selectedMode] || SUBMISSION_MODE_LABELS.signin;
  const effectiveLabel = SUBMISSION_MODE_LABELS[effectiveMode] || SUBMISSION_MODE_LABELS.signin;

  if (availability === "public-unconfigured") {
    const reason = "Turnstile keys missing. Public starts automatically once the keys are present.";
    return {
      selectedMode,
      effectiveMode,
      availability,
      selectedLabel,
      effectiveLabel,
      reason,
      summary: `Selected: ${selectedLabel}. Effective now: ${effectiveLabel}. Reason: ${reason}`,
      needsAttention: true,
    };
  }

  const reason =
    availability === "closed"
      ? "Community submissions are paused."
      : availability === "public-ready"
      ? "Turnstile verification is configured."
      : "Members must sign in before submitting.";

  return {
    selectedMode,
    effectiveMode,
    availability,
    selectedLabel,
    effectiveLabel,
    reason,
    summary: `Selected: ${selectedLabel}. Effective now: ${effectiveLabel}.`,
    needsAttention: false,
  };
}

export function shouldRenderVisitorQuickSubmitForm(
  state: SubmissionAvailabilityState,
  isSignedIn: boolean
): boolean {
  if (isSignedIn) return false;
  return state === "public-ready";
}

export function shouldShowPublicSubmitCta(
  state: SubmissionAvailabilityState,
  isSignedIn: boolean,
  isWebmaster: boolean
): boolean {
  if (isWebmaster) return true;
  if (state === "closed") return false;
  if (state === "public-unconfigured" && !isSignedIn) return false;
  return true;
}

export function getSubmissionNavTarget(
  state: SubmissionAvailabilityState,
  isSignedIn: boolean,
  isWebmaster: boolean
): string {
  if (isWebmaster) return "/submit";
  if (state === "closed") return "/groups";
  if ((state === "signin" || state === "public-unconfigured") && !isSignedIn) {
    return "/login?redirect=%2Fsubmit";
  }
  return "/submit";
}

/**
 * Deterministic UTC daily notification ID so repeated unconfigured requests
 * or reloads create at most one webmaster alert per day.
 */
export function buildTurnstileUnconfiguredAlertId(
  nowMs: number = Date.now(),
  recipientUid?: string
): string {
  const d = new Date(nowMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const suffix = recipientUid ? `_${recipientUid}` : "";
  return `notif_sys_turnstile_unconfigured_${yyyy}${mm}${dd}${suffix}`;
}
