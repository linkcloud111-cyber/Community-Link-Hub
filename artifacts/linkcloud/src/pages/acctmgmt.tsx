import React, { useState, useEffect, useCallback, useRef } from "react";
import { useLocation, Link } from "wouter";
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  XCircle,
  Loader2,
  ArrowRight,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  Mail,
  WifiOff,
  ServerCrash,
  HelpCircle,
  RotateCcw,
  Cloud,
  Check,
} from "lucide-react";
import { toast } from "sonner";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/contexts/AuthContext";
import { usePageSEO } from "@/lib/page-meta";
import {
  parseAccountActionParams,
  inspectAccountAction,
  submitPasswordReset,
  confirmVerifiedEmailAction,
  confirmRecoverEmailAction,
  confirmEmailChangeAction,
  requestFreshResetLink,
  evaluatePasswordPolicy,
  maskEmailAddress,
  type ActionInspectionResult,
  type ActionScreenState,
  type AccountActionMode,
  type ActionHandlerDeps,
} from "@/lib/firebase-action-handler";

export default function AcctMgmtPage() {
  usePageSEO({
    title: "Account Management",
    description:
      "Manage LinkCloud account security actions including email verification, password reset, email change confirmation, and email recovery.",
    canonicalPath: "/acctmgmt",
    noIndex: true,
    noFollow: true,
  });

  const [, setLocation] = useLocation();
  const { user, isWebmaster, refreshProfile, startSessionHandoff, endSessionHandoff } =
    useAuth();

  const [screen, setScreen] = useState<ActionScreenState>("loading");
  const [mode, setMode] = useState<AccountActionMode>("unknown");
  const [title, setTitle] = useState<string>("Validating Account Request");
  const [message, setMessage] = useState<string>(
    "Checking your secure verification link..."
  );
  const [inspection, setInspection] = useState<ActionInspectionResult | null>(null);
  const [safeContinueUrl, setSafeContinueUrl] = useState<string | null>(null);

  // Email summaries (masked when rendered for security)
  const [targetEmail, setTargetEmail] = useState<string>("");
  const [oldEmail, setOldEmail] = useState<string>("");
  const [newEmail, setNewEmail] = useState<string>("");
  const [restoredEmail, setRestoredEmail] = useState<string>("");

  // Password Reset form states
  const [newPassword, setNewPassword] = useState<string>("");
  const [confirmPassword, setConfirmPassword] = useState<string>("");
  const [showNewPassword, setShowNewPassword] = useState<boolean>(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState<boolean>(false);
  const [resetInlineError, setResetInlineError] = useState<string | null>(null);
  const [submittingAction, setSubmittingAction] = useState<boolean>(false);

  // Expired Reset -> Request New Link form
  const [requestResetEmail, setRequestResetEmail] = useState<string>("");
  const [requestResetPending, setRequestResetPending] = useState<boolean>(false);
  const [requestResetFeedback, setRequestResetFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const inspectingRef = useRef(false);
  const hasAutoInspectedRef = useRef(false);
  const initialSearchRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof document === "undefined") return;
    let meta = document.head.querySelector<HTMLMetaElement>('meta[name="referrer"]');
    const existed = Boolean(meta);
    const previousContent = meta?.getAttribute("content") ?? null;
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "referrer";
      document.head.appendChild(meta);
    }
    meta.content = "no-referrer";
    return () => {
      if (!meta) return;
      if (!existed) {
        meta.remove();
      } else if (previousContent !== null) {
        meta.content = previousContent;
      } else {
        meta.removeAttribute("content");
      }
    };
  }, []);

  const buildDeps = useCallback(
    (): ActionHandlerDeps => ({
      refreshProfileFn: refreshProfile,
      startSessionHandoffFn: startSessionHandoff,
      endSessionHandoffFn: endSessionHandoff,
      runtimeOrigin:
        typeof window !== "undefined"
          ? window.location.origin
          : "https://community-link-hub.pages.dev",
    }),
    [refreshProfile, startSessionHandoff, endSessionHandoff]
  );

  const runInspection = useCallback(async () => {
    if (typeof window === "undefined" || inspectingRef.current) return;
    inspectingRef.current = true;
    setScreen("loading");
    setTitle("Validating Account Request");
    setMessage("Checking your secure verification link...");
    setResetInlineError(null);

    try {
      const currentSearch = window.location.search || "";
      const hasSensitiveParamInWindow = /[?&](oobCode|token|reqId|apiKey)=/.test(currentSearch);
      const rawSearch =
        initialSearchRef.current !== null && !hasSensitiveParamInWindow
          ? initialSearchRef.current
          : currentSearch;
      initialSearchRef.current = rawSearch;

      const parsed = parseAccountActionParams(rawSearch);

      // Defense-in-depth (PARTB-02): scrub single-use tokens from address bar / history after reading
      if (currentSearch) {
        const cleanParams = new URLSearchParams(currentSearch);
        let modified = false;
        for (const sensitiveKey of ["oobCode", "token", "reqId", "apiKey"]) {
          if (cleanParams.has(sensitiveKey)) {
            cleanParams.delete(sensitiveKey);
            modified = true;
          }
        }
        if (modified && typeof window.history?.replaceState === "function") {
          const remaining = cleanParams.toString();
          const cleanUrl = `${window.location.pathname}${remaining ? `?${remaining}` : ""}${window.location.hash || ""}`;
          window.history.replaceState({}, document.title, cleanUrl);
        }
      }

      setMode(parsed.mode);

      const res = await inspectAccountAction(parsed, buildDeps());
      setInspection(res);
      setScreen(res.screen);
      setTitle(res.title);
      setMessage(res.message);
      setSafeContinueUrl(res.safeContinueUrl);
      setTargetEmail(res.email || "");
      setOldEmail(res.oldEmail || "");
      setNewEmail(res.newEmail || "");
      setRestoredEmail(res.restoredEmail || "");
      if (res.email) {
        setRequestResetEmail(res.email);
      }
    } catch {
      setScreen("unexpected_error");
      setTitle("Something Went Wrong");
      setMessage(
        "We could not validate your account link right now. Please try again or return to LinkCloud."
      );
    } finally {
      inspectingRef.current = false;
    }
  }, [buildDeps]);

  useEffect(() => {
    if (hasAutoInspectedRef.current) return;
    hasAutoInspectedRef.current = true;
    runInspection();
  }, [runInspection]);

  const handleContinueNavigation = () => {
    if (safeContinueUrl) {
      if (safeContinueUrl.startsWith("/")) {
        setLocation(safeContinueUrl);
      } else {
        window.location.assign(safeContinueUrl);
      }
      return;
    }

    if (user || auth.currentUser) {
      setLocation(isWebmaster ? "/webmaster/dashboard" : "/dashboard?tab=profile");
    } else {
      const loginHint = newEmail || restoredEmail || targetEmail || "";
      setLocation(
        loginHint ? `/login?email=${encodeURIComponent(loginHint)}` : "/login"
      );
    }
  };

  const handleConfirmAction = async () => {
    if (!inspection || submittingAction) return;
    setSubmittingAction(true);

    try {
      let result;
      if (inspection.mode === "verifyEmail") {
        result = await confirmVerifiedEmailAction(inspection, buildDeps());
      } else if (inspection.mode === "recoverEmail") {
        result = await confirmRecoverEmailAction(inspection, buildDeps());
      } else if (inspection.mode === "verifyAndChangeEmail") {
        result = await confirmEmailChangeAction(inspection, buildDeps());
      } else {
        setScreen("unsupported");
        setTitle("Unsupported Account Action");
        setMessage("This account operation is not supported.");
        return;
      }

      setScreen(result.screen);
      setTitle(result.title);
      setMessage(result.message);
      setSafeContinueUrl(result.safeContinueUrl);
      if (result.email) setTargetEmail(result.email);
      if (result.oldEmail) setOldEmail(result.oldEmail);
      if (result.newEmail) setNewEmail(result.newEmail);
      if (result.restoredEmail) setRestoredEmail(result.restoredEmail);

      if (result.screen === "success") {
        toast.success(result.title);
      } else if (result.screen === "already_completed") {
        toast.info(result.title);
      }
    } catch {
      setScreen("unexpected_error");
      setTitle("Something Went Wrong");
      setMessage("Could not process your request. Please try again.");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handlePasswordResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingAction || !inspection?.oobCode) return;

    const policy = evaluatePasswordPolicy(newPassword, confirmPassword);
    if (!policy.valid) {
      setResetInlineError(policy.error || "Please meet all password requirements.");
      toast.error(policy.error || "Please meet all password requirements.");
      return;
    }

    setResetInlineError(null);
    setSubmittingAction(true);

    try {
      const result = await submitPasswordReset(
        inspection.oobCode,
        newPassword,
        confirmPassword,
        inspection.email,
        safeContinueUrl,
        buildDeps()
      );

      if (result.inlineError && result.screen === "reset_form") {
        setResetInlineError(result.inlineError);
        toast.error(result.inlineError);
        return;
      }

      setScreen(result.screen);
      setTitle(result.title);
      setMessage(result.message);
      setSafeContinueUrl(result.safeContinueUrl);

      if (result.screen === "success") {
        setNewPassword("");
        setConfirmPassword("");
        toast.success("Password updated successfully.");
      }
    } catch {
      setScreen("unexpected_error");
      setTitle("Password Reset Failed");
      setMessage("An unexpected error occurred while resetting your password.");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleRequestFreshResetLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (requestResetPending) return;
    setRequestResetPending(true);
    setRequestResetFeedback(null);
    try {
      const res = await requestFreshResetLink(requestResetEmail, buildDeps());
      setRequestResetFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        toast.success("Reset link request processed.");
      } else {
        toast.error(res.message);
      }
    } finally {
      setRequestResetPending(false);
    }
  };

  const passwordPolicy = evaluatePasswordPolicy(newPassword, confirmPassword);
  const isSignedIn = Boolean(user || auth.currentUser);
  const strengthColors = [
    "bg-muted",
    "bg-rose-500",
    "bg-amber-500",
    "bg-blue-500",
    "bg-emerald-500",
  ];

  return (
    <div
      id="lc_acctmgmt_root"
      className="min-h-[75vh] flex items-center justify-center px-4 py-8 sm:py-12"
    >
      <div className="w-full max-w-lg">
        <div
          aria-live="polite"
          className="rounded-xl border border-border bg-card shadow-sm overflow-hidden"
        >
          {/* Consistent Brand Header Bar */}
          <div className="flex items-center justify-between gap-3 px-5 py-4 sm:px-6 border-b border-border bg-muted/30">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 text-foreground hover:opacity-90 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
            >
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-primary/10 text-primary">
                <Cloud className="w-4 h-4" />
              </span>
              <span className="text-sm font-semibold tracking-tight">
                LinkCloud Account Security
              </span>
            </Link>
            <span className="text-xs font-medium text-muted-foreground">
              {mode !== "unknown" ? mode : "Action"}
            </span>
          </div>

          <div className="p-5 sm:p-6 space-y-6">
            {/* 1. INITIAL LOADING STATE */}
            {screen === "loading" && (
              <div
                id="lc_acctmgmt_loading"
                className="py-8 text-center space-y-4"
              >
                <div className="inline-flex items-center justify-center w-14 h-14 rounded-xl bg-primary/10 text-primary">
                  <Loader2 className="w-7 h-7 animate-spin" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    {title}
                  </h1>
                  <p className="text-sm text-muted-foreground">{message}</p>
                </div>
              </div>
            )}

            {/* 2. PASSWORD RESET SCREEN */}
            {screen === "reset_form" && (
              <div id="lc_acctmgmt_reset_form" className="space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-primary/10 text-primary">
                    <Lock className="w-5 h-5" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    Set New Password
                  </h1>
                  <p className="text-sm text-muted-foreground">
                    Create a strong new password
                    {targetEmail ? (
                      <>
                        {" "}
                        for{" "}
                        <span className="font-mono font-semibold text-foreground">
                          {maskEmailAddress(targetEmail)}
                        </span>
                      </>
                    ) : (
                      " for your LinkCloud account"
                    )}
                    .
                  </p>
                </div>

                {resetInlineError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 p-3.5 rounded-lg border border-destructive/40 bg-destructive/10 text-sm text-destructive"
                  >
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>{resetInlineError}</span>
                  </div>
                )}

                <form
                  onSubmit={handlePasswordResetSubmit}
                  className="space-y-4"
                  noValidate
                >
                  <div className="space-y-1.5">
                    <label
                      htmlFor="acctmgmt-new-password"
                      className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      New Password
                    </label>
                    <div className="relative">
                      <input
                        id="acctmgmt-new-password"
                        name="newPassword"
                        type={showNewPassword ? "text" : "password"}
                        autoComplete="new-password"
                        required
                        value={newPassword}
                        onChange={(e) => {
                          setNewPassword(e.target.value);
                          if (resetInlineError) setResetInlineError(null);
                        }}
                        placeholder="Minimum 8 characters"
                        className="w-full min-h-[44px] pl-3.5 pr-12 py-2.5 rounded-lg border border-input bg-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((prev) => !prev)}
                        aria-label={
                          showNewPassword
                            ? "Hide new password"
                            : "Show new password"
                        }
                        className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        {showNewPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Strength Meter */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold uppercase tracking-wide text-muted-foreground">
                        Password Strength
                      </span>
                      <span
                        className={
                          passwordPolicy.score >= 4
                            ? "font-semibold text-emerald-600 dark:text-emerald-400"
                            : passwordPolicy.score === 3
                            ? "font-semibold text-blue-600 dark:text-blue-400"
                            : "font-semibold text-muted-foreground"
                        }
                      >
                        {newPassword.length > 0
                          ? passwordPolicy.strengthLabel
                          : "Enter password"}
                      </span>
                    </div>
                    <div
                      className="grid grid-cols-4 gap-1.5"
                      aria-hidden="true"
                    >
                      {[1, 2, 3, 4].map((level) => (
                        <div
                          key={level}
                          className={`h-1.5 rounded-full transition-colors ${
                            passwordPolicy.score >= level
                              ? strengthColors[passwordPolicy.score]
                              : "bg-muted"
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Live Requirements Checklist */}
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-3.5 rounded-lg border border-border bg-muted/30 text-xs">
                    {[
                      { ok: passwordPolicy.minLength, label: "At least 8 characters" },
                      { ok: passwordPolicy.hasUpper, label: "One uppercase letter (A-Z)" },
                      { ok: passwordPolicy.hasLower, label: "One lowercase letter (a-z)" },
                      { ok: passwordPolicy.hasNumber, label: "One number (0-9)" },
                      { ok: passwordPolicy.hasSpecial, label: "One special character" },
                      { ok: passwordPolicy.matchesConfirm, label: "Passwords match" },
                    ].map((rule) => (
                      <li
                        key={rule.label}
                        className={`flex items-center gap-2 ${
                          rule.ok
                            ? "text-emerald-600 dark:text-emerald-400 font-medium"
                            : "text-muted-foreground"
                        }`}
                      >
                        <Check
                          className={`w-3.5 h-3.5 shrink-0 ${
                            rule.ok ? "opacity-100" : "opacity-30"
                          }`}
                        />
                        <span>{rule.label}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="acctmgmt-confirm-password"
                      className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      Confirm New Password
                    </label>
                    <div className="relative">
                      <input
                        id="acctmgmt-confirm-password"
                        name="confirmPassword"
                        type={showConfirmPassword ? "text" : "password"}
                        autoComplete="new-password"
                        required
                        value={confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.target.value);
                          if (resetInlineError) setResetInlineError(null);
                        }}
                        placeholder="Re-enter your new password"
                        className="w-full min-h-[44px] pl-3.5 pr-12 py-2.5 rounded-lg border border-input bg-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={
                          showConfirmPassword
                            ? "Hide confirmation password"
                            : "Show confirmation password"
                        }
                        className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        {showConfirmPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submittingAction || !passwordPolicy.valid}
                    className="w-full min-h-[44px] py-2.5 px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {submittingAction ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Updating Password...</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        <span>Update Password</span>
                      </>
                    )}
                  </button>
                </form>
              </div>
            )}

            {/* 3. EMAIL VERIFICATION CONFIRMATION SCREEN */}
            {screen === "confirm_verify_email" && (
              <div id="lc_acctmgmt_confirm_verify" className="space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-primary/10 text-primary">
                    <Mail className="w-5 h-5" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    {title}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {message}
                  </p>
                </div>

                {targetEmail && (
                  <div className="p-4 rounded-lg border border-border bg-muted/30 flex items-center justify-between gap-3 text-sm">
                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Email to Verify
                    </span>
                    <span className="font-mono font-semibold text-foreground break-all">
                      {maskEmailAddress(targetEmail)}
                    </span>
                  </div>
                )}

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    disabled={submittingAction}
                    onClick={handleConfirmAction}
                    className="w-full min-h-[44px] py-2.5 px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {submittingAction ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Verifying Email...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Confirm &amp; Verify Email</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocation(isSignedIn ? "/dashboard" : "/login")}
                    className="w-full min-h-[44px] py-2.5 px-5 rounded-lg border border-border bg-background text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted/40 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* 4. EMAIL RECOVERY CONFIRMATION SCREEN */}
            {screen === "confirm_recover_email" && (
              <div id="lc_acctmgmt_confirm_recover" className="space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    {title}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {message}
                  </p>
                </div>

                {(restoredEmail || oldEmail) && (
                  <div className="p-4 rounded-lg border border-border bg-muted/30 space-y-2.5 text-sm">
                    {restoredEmail && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Email to Restore
                        </span>
                        <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 break-all">
                          {maskEmailAddress(restoredEmail)}
                        </span>
                      </div>
                    )}
                    {oldEmail && (
                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-border">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Unauthorized Change
                        </span>
                        <span className="font-mono text-muted-foreground break-all">
                          {maskEmailAddress(oldEmail)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="p-3.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-foreground leading-relaxed">
                  After restoring your previous email address, reset your password if you did not authorize the change.
                </div>

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    disabled={submittingAction}
                    onClick={handleConfirmAction}
                    className="w-full min-h-[44px] py-2.5 px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {submittingAction ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Restoring Previous Email...</span>
                      </>
                    ) : (
                      <>
                        <RotateCcw className="w-4 h-4" />
                        <span>Restore Previous Email</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocation("/")}
                    className="w-full min-h-[44px] py-2.5 px-5 rounded-lg border border-border bg-background text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted/40 transition cursor-pointer"
                  >
                    Return Home
                  </button>
                </div>
              </div>
            )}

            {/* 5. EMAIL CHANGE CONFIRMATION SCREEN */}
            {screen === "confirm_email_change" && (
              <div id="lc_acctmgmt_confirm_email_change" className="space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-primary/10 text-primary">
                    <Mail className="w-5 h-5" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    {title}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {message}
                  </p>
                </div>

                {(oldEmail || newEmail) && (
                  <div className="p-4 rounded-lg border border-border bg-muted/30 space-y-2.5 text-sm">
                    {oldEmail && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Current Email
                        </span>
                        <span className="font-mono text-muted-foreground break-all">
                          {maskEmailAddress(oldEmail)}
                        </span>
                      </div>
                    )}
                    {newEmail && (
                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-border">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          New Primary Email
                        </span>
                        <span className="font-mono font-semibold text-primary break-all">
                          {maskEmailAddress(newEmail)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    disabled={submittingAction}
                    onClick={handleConfirmAction}
                    className="w-full min-h-[44px] py-2.5 px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    {submittingAction ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Updating Email Address...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Confirm &amp; Update Email</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLocation(
                        isSignedIn ? "/dashboard?tab=profile" : "/login"
                      )
                    }
                    className="w-full min-h-[44px] py-2.5 px-5 rounded-lg border border-border bg-background text-sm font-medium text-muted-foreground hover:text-foreground hover:bg-muted/40 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* 6. SUCCESS SCREEN */}
            {screen === "success" && (
              <div id="lc_acctmgmt_success" className="space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    {title}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {message}
                  </p>
                </div>

                {(oldEmail || newEmail || restoredEmail || targetEmail) && (
                  <div className="p-4 rounded-lg border border-border bg-muted/30 space-y-2 text-sm">
                    {oldEmail && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Previous Email
                        </span>
                        <span className="font-mono text-muted-foreground break-all">
                          {maskEmailAddress(oldEmail)}
                        </span>
                      </div>
                    )}
                    {(newEmail || restoredEmail || targetEmail) && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          {restoredEmail ? "Restored Email" : "Active Email"}
                        </span>
                        <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 break-all">
                          {maskEmailAddress(
                            newEmail || restoredEmail || targetEmail
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {mode === "recoverEmail" && (
                  <div className="p-3.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-foreground space-y-2">
                    <p className="font-semibold">Recommended Security Step</p>
                    <p className="text-muted-foreground leading-relaxed">
                      If you did not authorize the recent email change, sign in and reset your password immediately to protect your account.
                    </p>
                  </div>
                )}

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleContinueNavigation}
                    className="w-full min-h-[44px] py-2.5 px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>
                      {safeContinueUrl
                        ? "Continue"
                        : isSignedIn
                        ? "Return to Dashboard"
                        : "Sign In to LinkCloud"}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* 7. INVALID ACTION CODE SCREEN */}
            {screen === "invalid" && (
              <div id="lc_acctmgmt_invalid" className="space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-destructive/10 text-destructive">
                    <XCircle className="w-6 h-6" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    {title}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {message}
                  </p>
                </div>

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setLocation(
                        isSignedIn ? "/dashboard?tab=profile" : "/login"
                      )
                    }
                    className="w-full min-h-[44px] py-2.5 px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>
                      {isSignedIn ? "Go to Dashboard" : "Return to Sign In"}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* 8. EXPIRED ACTION CODE SCREEN */}
            {screen === "expired" && (
              <div id="lc_acctmgmt_expired" className="space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    {title}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {message}
                  </p>
                </div>

                {mode === "resetPassword" && (
                  <form
                    onSubmit={handleRequestFreshResetLink}
                    className="p-4 rounded-lg border border-border bg-muted/30 space-y-3"
                  >
                    <label
                      htmlFor="acctmgmt-reset-request-email"
                      className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      Registered Email Address
                    </label>
                    <input
                      id="acctmgmt-reset-request-email"
                      type="email"
                      required
                      value={requestResetEmail}
                      onChange={(e) => setRequestResetEmail(e.target.value)}
                      placeholder="name@gmail.com"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-input bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                    {requestResetFeedback && (
                      <p
                        className={`text-xs ${
                          requestResetFeedback.ok
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-destructive"
                        }`}
                      >
                        {requestResetFeedback.text}
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={requestResetPending}
                      className="w-full min-h-[44px] py-2.5 px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      {requestResetPending ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Sending Reset Link...</span>
                        </>
                      ) : (
                        <>
                          <Mail className="w-4 h-4" />
                          <span>Request New Reset Link</span>
                        </>
                      )}
                    </button>
                  </form>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setLocation(
                      isSignedIn ? "/dashboard?tab=profile" : "/login"
                    )
                  }
                  className="w-full min-h-[44px] py-2.5 px-5 rounded-lg border border-border bg-background text-sm font-medium text-foreground hover:bg-muted/40 transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>
                    {isSignedIn
                      ? "Return to Profile Settings"
                      : "Back to Sign In"}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* 9. UNSUPPORTED ACTION SCREEN */}
            {screen === "unsupported" && (
              <div id="lc_acctmgmt_unsupported" className="space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-muted text-muted-foreground">
                    <HelpCircle className="w-6 h-6" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    {title}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {message}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setLocation("/login")}
                    className="min-h-[44px] py-2.5 px-4 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition cursor-pointer"
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocation("/")}
                    className="min-h-[44px] py-2.5 px-4 rounded-lg border border-border bg-background text-foreground font-medium text-sm hover:bg-muted/40 transition cursor-pointer"
                  >
                    Return Home
                  </button>
                </div>
              </div>
            )}

            {/* 10. NETWORK ERROR SCREEN */}
            {screen === "network_error" && (
              <div id="lc_acctmgmt_network_error" className="space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                    <WifiOff className="w-6 h-6" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    {title}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {message}
                  </p>
                </div>

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    onClick={runInspection}
                    className="w-full min-h-[44px] py-2.5 px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Retry Validation</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocation("/")}
                    className="w-full min-h-[44px] py-2.5 px-5 rounded-lg border border-border bg-background text-sm font-medium text-muted-foreground hover:text-foreground transition cursor-pointer"
                  >
                    Return Home
                  </button>
                </div>
              </div>
            )}

            {/* 11. FIREBASE SERVICE ERROR SCREEN */}
            {screen === "service_error" && (
              <div id="lc_acctmgmt_service_error" className="space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-destructive/10 text-destructive">
                    <ServerCrash className="w-6 h-6" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    {title}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {message}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={runInspection}
                    className="min-h-[44px] py-2.5 px-4 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Try Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocation("/contact")}
                    className="min-h-[44px] py-2.5 px-4 rounded-lg border border-border bg-background text-foreground font-medium text-sm hover:bg-muted/40 transition cursor-pointer"
                  >
                    Contact Support
                  </button>
                </div>
              </div>
            )}

            {/* 12. ALREADY COMPLETED ACTION SCREEN */}
            {screen === "already_completed" && (
              <div id="lc_acctmgmt_already_completed" className="space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-primary/10 text-primary">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    {title}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {message}
                  </p>
                </div>

                {(oldEmail || newEmail || targetEmail) && (
                  <div className="p-4 rounded-lg border border-border bg-muted/30 space-y-2 text-sm">
                    {oldEmail && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Previous Email
                        </span>
                        <span className="font-mono text-muted-foreground break-all">
                          {maskEmailAddress(oldEmail)}
                        </span>
                      </div>
                    )}
                    {(newEmail || targetEmail) && (
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Account Email
                        </span>
                        <span className="font-mono font-semibold text-foreground break-all">
                          {maskEmailAddress(newEmail || targetEmail)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleContinueNavigation}
                  className="w-full min-h-[44px] py-2.5 px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>
                    {safeContinueUrl
                      ? "Continue"
                      : isSignedIn
                      ? "Go to Dashboard"
                      : "Sign In to LinkCloud"}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* 13. UNEXPECTED ERROR SCREEN */}
            {screen === "unexpected_error" && (
              <div id="lc_acctmgmt_unexpected_error" className="space-y-5">
                <div className="space-y-2">
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-lg bg-destructive/10 text-destructive">
                    <AlertCircle className="w-6 h-6" />
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                    {title}
                  </h1>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    {message}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={runInspection}
                    className="min-h-[44px] py-2.5 px-4 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition cursor-pointer"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocation("/")}
                    className="min-h-[44px] py-2.5 px-4 rounded-lg border border-border bg-background text-foreground font-medium text-sm hover:bg-muted/40 transition cursor-pointer"
                  >
                    Return Home
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
