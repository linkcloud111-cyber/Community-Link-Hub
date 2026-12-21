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
    heading: "Sign In to Submit",
    message:
      "Sign in or create an account to submit your community and track its review status.",
    ctaLabel: null,
    secondaryCtaLabel: "Create Account",
    serverErrorMessage:
      "Please sign in to your account to submit your community.",
    webmasterBannerTitle: "Visitor verification is not configured",
    webmasterBannerMessage:
      "Public submission mode is selected, but Cloudflare Turnstile keys are missing. Visitors see the standard sign-in path until Turnstile is configured, or switch mode to Sign-in required.",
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

export function resolveSubmissionAvailability(
  mode: SubmissionMode,
  turnstileReady?: boolean | null
): SubmissionAvailabilityState {
  if (mode === "closed") return "closed";
  if (mode === "signin") return "signin";
  if (mode === "public" && turnstileReady === true) return "public-ready";
  return "public-unconfigured";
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
