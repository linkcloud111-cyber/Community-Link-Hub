import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { BLOCKED_BANNER_STORAGE_KEY, useAuth } from "@/contexts/AuthContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import {
  loginUser,
  loginWithIdentifierPassword,
  signInUserWithGoogle,
  signInWithMobileOTP,
  verifyOTP,
  setAuthRememberMe,
  formatAuthError,
  logout,
  type ConfirmationResult,
} from "@/lib/auth";
import {
  FIREBASE_NATIVE_LINK_VALIDITY_TEXT,
  MS_PER_SECOND,
  OTP_LENGTH,
  OTP_TTL_MS,
  RESEND_COOLDOWN_SEC,
  detectLoginIdentifier,
  formatDurationMmSs,
} from "@/lib/auth-policy";
import {
  validateIndianMobile,
  formatIndianMobileDisplay,
} from "@/lib/utils";
import { SmartIdentifierInput } from "@/components/auth/SmartIdentifierInput";
import { PhoneInput } from "@/components/ui/phone-input";
import { usePageSEO } from "@/lib/page-meta";
import { toast } from "sonner";
import {
  Cloud,
  Lock,
  Phone,
  ArrowRight,
  Loader2,
  Eye,
  EyeOff,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Globe,
  Copy,
  User as UserIcon,
  Clock,
} from "lucide-react";
import { FcGoogle } from "react-icons/fc";

function getSafeRedirectTarget(): string {
  if (typeof window === "undefined") return "/dashboard";
  const raw = new URLSearchParams(window.location.search).get("redirect") || "";
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
  if (raw.startsWith("/login") || raw.startsWith("/register") || raw.startsWith("/verify-email")) {
    return "/dashboard";
  }
  return raw;
}

export default function Login() {
  usePageSEO({
    title: "Sign In",
    description: "Sign in to your LinkCloud account to submit and manage community group listings.",
    canonicalPath: "/login",
    noIndex: true,
    noFollow: true,
  });
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Field touched state for live validation
  const [identifierTouched, setIdentifierTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Custom Error States for sequential step validation
  const [customEmailError, setCustomEmailError] = useState<string | null>(null);
  const [customPasswordError, setCustomPasswordError] = useState<string | null>(null);

  // OTP state
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [timer, setTimer] = useState(0);
  const [otpExpiresIn, setOtpExpiresIn] = useState(0);

  // Forgot Password Modal state
  const [forgotModalOpen, setForgotModalOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotEmailTouched, setForgotEmailTouched] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSuccess, setForgotSuccess] = useState(false);
  const [forgotCooldown, setForgotCooldown] = useState(0);

  // Forgot Username / User ID Modal state
  const [forgotUidModalOpen, setForgotUidModalOpen] = useState(false);
  const [forgotUidIdentifier, setForgotUidIdentifier] = useState("");
  const [forgotUidTouched, setForgotUidTouched] = useState(false);
  const [forgotUidLoading, setForgotUidLoading] = useState(false);
  const [forgotUidSuccess, setForgotUidSuccess] = useState(false);
  const [forgotUidCooldown, setForgotUidCooldown] = useState(0);

  // Structured moderation / lockout / verification notice
  const [accountNotice, setAccountNotice] = useState<{
    kind: "suspended" | "banned" | "deleted" | "locked" | "unverified";
    title?: string;
    message: string;
    reason?: string;
    suspendedUntil?: string | null;
    suspensionDuration?: string | null;
    decisionId?: string | null;
    appealReference?: string | null;
    retryAfter?: number;
  } | null>(null);

  // OAuth Domain Notice Modal state
  const [oauthModalOpen, setOauthModalOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [, setLocation] = useLocation();
  const { user, profile, isWebmaster, loading: authLoading, pendingEmail, restrictedAccount } = useAuth();
  const { settings } = useSiteSettings();

  useEffect(() => {
    if (timer <= 0) return;
    const interval = setInterval(() => {
      setTimer((t) => (t > 1 ? t - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [timer]);

  useEffect(() => {
    if (!otpSent || otpExpiresIn <= 0) return;
    const interval = setInterval(() => {
      setOtpExpiresIn((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [otpSent, otpExpiresIn]);

  useEffect(() => {
    if (forgotCooldown <= 0) return;
    const interval = setInterval(() => {
      setForgotCooldown((c) => (c > 1 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [forgotCooldown]);

  useEffect(() => {
    if (forgotUidCooldown <= 0) return;
    const interval = setInterval(() => {
      setForgotUidCooldown((c) => (c > 1 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [forgotUidCooldown]);

  // Read & clear blocked account banner passed via sessionStorage
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.sessionStorage.getItem(BLOCKED_BANNER_STORAGE_KEY);
      if (raw) {
        window.sessionStorage.removeItem(BLOCKED_BANNER_STORAGE_KEY);
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && typeof parsed.message === "string") {
          const rawKind = String(parsed.status || parsed.kind || "").toLowerCase();
          const kind =
            rawKind === "banned" || rawKind === "deleted" || rawKind === "locked" || rawKind === "unverified"
              ? rawKind
              : "suspended";
          setAccountNotice({
            kind,
            title: typeof parsed.title === "string" ? parsed.title : undefined,
            message: parsed.message,
            reason: typeof parsed.reason === "string" ? parsed.reason : undefined,
            suspendedUntil: parsed.suspendedUntil ?? null,
            suspensionDuration: typeof parsed.suspensionDuration === "string" ? parsed.suspensionDuration : null,
            decisionId: typeof parsed.decisionId === "string" ? parsed.decisionId : null,
            appealReference: typeof parsed.appealReference === "string" ? parsed.appealReference : null,
            retryAfter: typeof parsed.retryAfterSec === "number" ? parsed.retryAfterSec : parsed.retryAfter,
          });
        }
      }
    } catch {
      // ignore storage/parse errors
    }
  }, []);

  // Sync live restrictedAccount from AuthContext
  useEffect(() => {
    if (!restrictedAccount) return;
    const rawKind = String(restrictedAccount.status || "").toLowerCase();
    const kind =
      rawKind === "banned" || rawKind === "deleted" || rawKind === "locked"
        ? rawKind
        : "suspended";
    setAccountNotice({
      kind,
      title: restrictedAccount.title,
      message: restrictedAccount.reason || "Your account is currently restricted.",
      reason: restrictedAccount.reason ?? undefined,
      suspendedUntil:
        typeof restrictedAccount.suspendedUntil === "string"
          ? restrictedAccount.suspendedUntil
          : null,
      suspensionDuration: restrictedAccount.suspensionDuration ?? null,
      decisionId: restrictedAccount.decisionId ?? null,
      appealReference: restrictedAccount.appealReference ?? null,
      retryAfter: restrictedAccount.retryAfterSec ?? undefined,
    });
  }, [restrictedAccount]);

  // Prefill saved/remembered email or ?email= hint on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    const hint = new URLSearchParams(window.location.search).get("email") || "";
    if (hint && !identifier) {
      setIdentifier(hint);
      return;
    }
    try {
      const saved =
        window.localStorage.getItem("saved_email") ||
        window.localStorage.getItem("remember_me_email");
      if (saved && !identifier) {
        setIdentifier(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Redirect if already logged in
  useEffect(() => {
    if (authLoading) return;
    if (user) {
      if (isWebmaster) {
        toast.error("This is a Webmaster account. Please sign in from the Webmaster Login page.");
        logout();
        setLocation("/webmaster/login");
      } else {
        const isGoogleAccount = Boolean(user.providerData?.some((p) => p.providerId === "google.com"));
        const isPhoneOtpAccount = Boolean(!user.email && !profile?.email && (profile?.phoneVerified || user.phoneNumber));
        if (user.emailVerified || profile?.emailVerified || isGoogleAccount || isPhoneOtpAccount) {
          setLocation(getSafeRedirectTarget());
        } else {
          setLocation("/verify-email");
        }
      }
    }
  }, [user, profile, isWebmaster, authLoading, pendingEmail, setLocation]);

  if (authLoading || user) {
    return null;
  }

  // Feature flag checks from Webmaster settings
  const emailLoginEnabled = settings?.emailLoginEnabled !== false;
  const mobileOtpLoginEnabled = settings?.mobileOtpLoginEnabled !== false;
  const googleLoginEnabled = settings?.googleLoginEnabled !== false;

  // Detect input type using unified auth-policy detector (Username / Gmail / +91 Mobile)
  const mobileOnlyMode = !emailLoginEnabled && mobileOtpLoginEnabled;
  const detectedIdentifier = detectLoginIdentifier(identifier.trim());
  const mobileCheck = validateIndianMobile(identifier);
  const isMobile =
    mobileOnlyMode ||
    (detectedIdentifier.kind === "mobile" && mobileCheck.valid);

  let identifierError: string | null = null;
  let isIdentifierValid = false;

  if (mobileOnlyMode) {
    isIdentifierValid = mobileCheck.valid && !customEmailError;
    if (customEmailError) {
      identifierError = customEmailError;
    } else if (identifierTouched || submitted) {
      if (!identifier.trim() || !mobileCheck.valid) {
        identifierError = "Enter a valid 10-digit Indian mobile number.";
      }
    }
  } else {
    isIdentifierValid = detectedIdentifier.kind !== "invalid" && !customEmailError;
    if (customEmailError) {
      identifierError = customEmailError;
    } else if (identifierTouched || submitted) {
      if (!identifier.trim()) {
        identifierError = "Enter your username, Gmail address, or +91 mobile number.";
      } else if (detectedIdentifier.kind === "invalid") {
        identifierError =
          detectedIdentifier.error || "Enter a valid username, Gmail address, or +91 mobile number.";
      }
    }
  }

  const isPasswordValid = password.length >= 1 && !customPasswordError;
  let passwordError: string | null = null;

  if (customPasswordError) {
    passwordError = customPasswordError;
  } else if (passwordTouched || submitted) {
    if (!password) {
      passwordError = "Please enter your password.";
    }
  }

  // Forgot password validation (username, Gmail, or +91 mobile)
  const forgotDetected = detectLoginIdentifier(forgotEmail.trim());
  const forgotEmailError = forgotEmailTouched
    ? !forgotEmail.trim()
      ? "Enter your username, Gmail address, or +91 mobile number."
      : forgotDetected.kind === "invalid"
      ? forgotDetected.error || "Enter a valid username, Gmail address, or +91 mobile number."
      : null
    : null;

  // Forgot username validation (Gmail or +91 mobile)
  const forgotUidDetected = detectLoginIdentifier(forgotUidIdentifier.trim());
  const forgotUidValid =
    forgotUidDetected.kind === "email" || forgotUidDetected.kind === "mobile";
  const forgotUidError = forgotUidTouched
    ? !forgotUidIdentifier.trim()
      ? "Enter your registered Gmail address or +91 mobile number."
      : !forgotUidValid
      ? "Enter a valid @gmail.com address or 10-digit +91 mobile number."
      : null
    : null;

  const handleRememberChange = (checked: boolean) => {
    setRememberMe(checked);
    setAuthRememberMe(checked);
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!emailLoginEnabled) {
      toast.error("Password sign-in is currently disabled by the webmaster.");
      return;
    }
    setSubmitted(true);
    setIdentifierTouched(true);
    setPasswordTouched(true);
    setCustomEmailError(null);
    setCustomPasswordError(null);
    setAccountNotice(null);

    if (!identifier.trim()) {
      const msg = "Enter your username, Gmail address, or +91 mobile number.";
      setCustomEmailError(msg);
      toast.error(msg);
      return;
    }

    if (detectedIdentifier.kind === "invalid") {
      const msg =
        detectedIdentifier.error || "Enter a valid username, Gmail address, or +91 mobile number.";
      setCustomEmailError(msg);
      toast.error(msg);
      return;
    }

    if (!password) {
      setCustomPasswordError("Please enter your password.");
      toast.error("Please enter your password.");
      return;
    }

    setLoading(true);
    try {
      await setAuthRememberMe(rememberMe);

      // DEV-02: Gmail + password stays on Firebase client SDK; username & mobile go through server-mediated route
      const u =
        detectedIdentifier.kind === "email"
          ? await loginUser(detectedIdentifier.normalized, password)
          : await loginWithIdentifierPassword(detectedIdentifier.normalized, password, "user");

      if (rememberMe && typeof window !== "undefined") {
        const emailToSave = (
          u.email ||
          (detectedIdentifier.kind === "email" ? detectedIdentifier.normalized : "")
        ).toLowerCase();
        if (emailToSave) {
          try {
            window.localStorage.setItem("saved_email", emailToSave);
            window.localStorage.setItem("remember_me_email", emailToSave);
            window.localStorage.setItem("user_email", emailToSave);
          } catch {
            // ignore storage errors
          }
        }
      }

      const isPhoneOnly = !u.email;
      const isGoogleLinked = Boolean(u.providerData?.some((p) => p.providerId === "google.com"));
      if (u.emailVerified || isPhoneOnly || isGoogleLinked) {
        toast.success("Welcome back to LinkCloud!");
        setLocation(getSafeRedirectTarget());
      } else {
        toast.info("Please verify your Gmail address before signing in.");
        setLocation("/verify-email");
      }
    } catch (error: any) {
      const errCode = String(error?.code || "");
      const errMsg = String(error?.message || "");

      if (
        errCode === "ACCOUNT_LOCKED" ||
        error?.status === 423 ||
        error?.status === 429 ||
        errCode === "auth/too-many-requests" ||
        errMsg.includes("too-many-requests")
      ) {
        const lockMsg =
          errCode === "auth/too-many-requests" || errMsg.includes("too-many-requests")
            ? "Too many failed sign-in attempts. Access is temporarily paused. Please wait and try again or reset your password."
            : errMsg || "Too many failed sign-in attempts. Please wait and try again.";
        setAccountNotice({
          kind: "locked",
          title: error?.title || "Sign-In Temporarily Locked",
          message: lockMsg,
          retryAfter: error?.retryAfter,
        });
        toast.error(lockMsg);
        return;
      }
      if (errCode === "ACCOUNT_SUSPENDED") {
        setAccountNotice({
          kind: "suspended",
          title: error?.title || "Account Temporarily Suspended",
          message: errMsg,
          reason: error?.reason,
          suspendedUntil: error?.suspendedUntil,
          suspensionDuration: error?.suspensionDuration,
          decisionId: error?.decisionId,
          appealReference: error?.appealReference,
        });
        toast.error(errMsg);
        return;
      }
      if (errCode === "ACCOUNT_BANNED") {
        setAccountNotice({
          kind: "banned",
          title: error?.title || "Account Permanently Banned",
          message: errMsg,
          reason: error?.reason,
          decisionId: error?.decisionId,
          appealReference: error?.appealReference,
        });
        toast.error(errMsg);
        return;
      }
      if (errCode === "ACCOUNT_DELETED") {
        setAccountNotice({
          kind: "deleted",
          title: error?.title || "Account Deleted",
          message: errMsg,
          reason: error?.reason,
        });
        toast.error(errMsg);
        return;
      }
      if (errCode === "EMAIL_UNVERIFIED") {
        setAccountNotice({
          kind: "unverified",
          title: "Email Verification Required",
          message: errMsg,
        });
        toast.error(errMsg);
        return;
      }
      if (errCode === "auth/network-request-failed" || errMsg.includes("network-request-failed")) {
        toast.error("Network connection issue. Please check your internet connection.");
        return;
      }
      if (
        errMsg.startsWith("This is a Webmaster account") ||
        errMsg.startsWith("Your LinkCloud account") ||
        errMsg.includes("disabled by the webmaster")
      ) {
        setCustomPasswordError(errMsg);
        toast.error(errMsg);
        return;
      }

      const friendlyMsg = formatAuthError(
        error,
        "Incorrect credentials or password. Please try again.",
        detectedIdentifier.kind === "mobile" ? "mobile_otp" : "email_password"
      );
      setCustomEmailError(null);
      setCustomPasswordError(friendlyMsg);
      toast.error(friendlyMsg);
    } finally {
      setLoading(false);
    }
  };

  const handleSendOTP = async () => {
    if (!mobileOtpLoginEnabled) {
      toast.error("Mobile OTP login is currently disabled by the webmaster.");
      return;
    }
    setSubmitted(true);
    setIdentifierTouched(true);

    if (!mobileCheck.valid) {
      setCustomEmailError("Enter a valid 10-digit Indian mobile number.");
      toast.error("Enter a valid 10-digit Indian mobile number.");
      return;
    }

    setLoading(true);
    try {
      await setAuthRememberMe(rememberMe);
      const res = await signInWithMobileOTP(mobileCheck.formatted, "recaptcha-container");
      setConfirmationResult(res);
      setOtpSent(true);
      setOtpCode("");
      setTimer(RESEND_COOLDOWN_SEC);
      setOtpExpiresIn(Math.floor(OTP_TTL_MS / MS_PER_SECOND));
      toast.success("OTP sent to your mobile number!");
    } catch (error: any) {
      toast.error(formatAuthError(error, "Unable to send OTP right now. Please try again.", "mobile_otp"));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmationResult || otpExpiresIn <= 0) {
      toast.error("OTP expired. Please request a new one.");
      return;
    }
    if (!otpCode || otpCode.trim().length < OTP_LENGTH) {
      toast.error("Invalid OTP. Please try again.");
      return;
    }
    setLoading(true);
    try {
      await verifyOTP(confirmationResult, otpCode.trim());
      toast.success("Mobile OTP verified successfully!");
      setLocation(getSafeRedirectTarget());
    } catch (error: any) {
      toast.error(formatAuthError(error, "Invalid OTP. Please try again.", "mobile_otp"));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (!googleLoginEnabled) {
      toast.error("Google sign-in is currently disabled by the webmaster.");
      return;
    }
    setLoading(true);
    try {
      await setAuthRememberMe(rememberMe);
      await signInUserWithGoogle();
      toast.success("Welcome to LinkCloud!");
      setLocation(getSafeRedirectTarget());
    } catch (error: any) {
      if (error?.message && error.message.startsWith("This is a Webmaster account")) {
        return;
      }
      const msg = error?.message || "";
      if (msg.includes("unauthorized") || msg.includes("Authorized Domains") || msg.includes("unauthorized-domain")) {
        setOauthModalOpen(true);
      } else {
        toast.error(formatAuthError(error, "Failed to sign in with Google.", "google"));
      }
    } finally {
      setLoading(false);
    }
  };

  const submitPasswordResetRequest = async () => {
    setForgotEmailTouched(true);
    if (forgotDetected.kind === "invalid") {
      toast.error(forgotDetected.error || "Enter a valid username, Gmail address, or +91 mobile number.");
      return;
    }
    if (forgotLoading || forgotCooldown > 0) return;
    setForgotLoading(true);
    try {
      const res = await fetch("/api/auth/request-password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: forgotDetected.normalized }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 429 && typeof data?.retryAfter === "number") {
          setForgotCooldown(Math.ceil(data.retryAfter));
        }
        toast.error(data?.error || "Unable to process password reset request right now.");
        return;
      }
      setForgotCooldown(RESEND_COOLDOWN_SEC);
      setForgotSuccess(true);
      toast.success("Reset request received. Check your email.");
    } catch {
      toast.error("Unable to process password reset request right now.");
    } finally {
      setForgotLoading(false);
    }
  };

  const handleSendPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitPasswordResetRequest();
  };

  const submitRecoverUsernameRequest = async () => {
    setForgotUidTouched(true);
    if (!forgotUidValid) {
      toast.error("Enter a valid @gmail.com address or 10-digit +91 mobile number.");
      return;
    }
    if (forgotUidCooldown > 0 || forgotUidLoading) return;
    setForgotUidLoading(true);
    try {
      const res = await fetch("/api/auth/recover-username", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: forgotUidDetected.normalized }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 429 && typeof data?.retryAfter === "number") {
          setForgotUidCooldown(Math.ceil(data.retryAfter));
        }
        toast.error(data?.error || "Unable to send sign-in details right now.");
        return;
      }
      setForgotUidCooldown(RESEND_COOLDOWN_SEC);
      setForgotUidSuccess(true);
      toast.success("Request received. Check your email.");
    } catch {
      toast.error("Unable to send sign-in details right now.");
    } finally {
      setForgotUidLoading(false);
    }
  };

  const handleRecoverUserId = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitRecoverUsernameRequest();
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center p-4 sm:p-6 bg-gradient-to-b from-background via-muted/20 to-background">
      {/* Invisible container for Firebase Phone Recaptcha */}
      <div id="recaptcha-container"></div>

      <div className="w-full max-w-md">
        <div className="bg-card/80 backdrop-blur-xl border border-border rounded-3xl p-6 sm:p-8 shadow-2xl relative overflow-hidden transition-all">
          <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-primary via-blue-500 to-indigo-600" />

          {/* Header */}
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10 text-primary mb-4 shadow-inner">
              <Cloud className="w-9 h-9" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Welcome Back</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {emailLoginEnabled && mobileOtpLoginEnabled
                ? "Sign in with username, Gmail, or +91 mobile number"
                : emailLoginEnabled
                ? "Sign in with username, Gmail, or mobile password"
                : mobileOtpLoginEnabled
                ? "Sign in with Mobile OTP to manage communities"
                : googleLoginEnabled
                ? "Sign in with Google to manage communities"
                : "Member sign-in is temporarily paused by the webmaster"}
            </p>
          </div>

          {/* Account Status / Lockout / Moderation Notice */}
          {accountNotice && (
            <div
              role="alert"
              aria-live="assertive"
              className={`mb-5 p-3.5 rounded-2xl border text-xs space-y-1.5 ${
                accountNotice.kind === "banned" || accountNotice.kind === "deleted"
                  ? "bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200"
                  : accountNotice.kind === "suspended"
                  ? "bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200"
                  : accountNotice.kind === "locked"
                  ? "bg-orange-50 dark:bg-orange-950/40 border-orange-300 dark:border-orange-800 text-orange-800 dark:text-orange-200"
                  : "bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-800 text-blue-800 dark:text-blue-200"
              }`}
            >
              <p className="font-bold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  {accountNotice.title ||
                    (accountNotice.kind === "banned"
                      ? "Account Permanently Banned"
                      : accountNotice.kind === "deleted"
                      ? "Account Deleted"
                      : accountNotice.kind === "suspended"
                      ? "Account Temporarily Suspended"
                      : accountNotice.kind === "locked"
                      ? "Sign-In Temporarily Locked"
                      : "Email Verification Required")}
                </span>
              </p>
              <p className="leading-relaxed">{accountNotice.message}</p>
              {accountNotice.reason && (
                <p>
                  <strong>Reason:</strong> {accountNotice.reason}
                </p>
              )}
              {accountNotice.suspensionDuration && (
                <p>
                  <strong>Duration:</strong> {accountNotice.suspensionDuration}
                </p>
              )}
              {accountNotice.suspendedUntil && (
                <p>
                  <strong>Suspended Until:</strong>{" "}
                  {new Date(accountNotice.suspendedUntil).toLocaleString()}
                </p>
              )}
              {accountNotice.decisionId && (
                <p className="font-mono text-[11px]">
                  <strong>Decision ID:</strong> {accountNotice.decisionId}
                </p>
              )}
              {accountNotice.appealReference && (
                <p className="font-mono text-[11px]">
                  <strong>Appeal Ref:</strong> {accountNotice.appealReference}
                </p>
              )}
            </div>
          )}

          {/* Single Smart Input Section */}
          <div className="space-y-5">
            {!emailLoginEnabled && !mobileOtpLoginEnabled && !googleLoginEnabled && (
              <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs text-center font-medium">
                All user sign-in methods are currently paused by the webmaster. Please check back later.
              </div>
            )}

            {(emailLoginEnabled || mobileOtpLoginEnabled) && (
            <>
            {/* Unified Smart Identifier Input */}
            {mobileOnlyMode ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="login-identifier"
                  className="block text-sm font-medium text-foreground"
                >
                  Mobile Number (+91)
                </label>
                <PhoneInput
                  id="login-identifier"
                  value={identifier}
                  disabled={otpSent || loading}
                  onBlur={() => setIdentifierTouched(true)}
                  onChange={(_, meta) => {
                    setIdentifier(meta.raw10);
                    setCustomEmailError(null);
                    setCustomPasswordError(null);
                    setOtpSent(false);
                    setConfirmationResult(null);
                    setIdentifierTouched(true);
                  }}
                  placeholder="Enter 10-digit mobile number"
                  showInlineError={false}
                  showSuccessCheck={Boolean((identifierTouched || submitted) && !identifierError && isIdentifierValid)}
                  error={(identifierTouched || submitted) && identifierError ? identifierError : null}
                />
                {identifierError && (
                  <p role="alert" className="text-xs font-medium text-destructive px-1 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" /> {identifierError}
                  </p>
                )}
              </div>
            ) : (
              <SmartIdentifierInput
                id="login-identifier"
                label="Username, Gmail, or Mobile"
                value={identifier}
                required
                disabled={otpSent || loading}
                autoComplete="username"
                onBlur={() => setIdentifierTouched(true)}
                onChange={(nextVal) => {
                  setIdentifier(nextVal);
                  setCustomEmailError(null);
                  setCustomPasswordError(null);
                  setOtpSent(false);
                  setConfirmationResult(null);
                  setIdentifierTouched(true);
                }}
                error={(identifierTouched || submitted) ? identifierError : null}
                placeholder="username, you@gmail.com, or 9876543210"
              />
            )}

            {/* IF EMAIL/PASSWORD OR MOBILE OTP PRE-SEND MODE */}
            {!otpSent && (
              <form
                onSubmit={(e) => {
                  if (!emailLoginEnabled && mobileOtpLoginEnabled) {
                    e.preventDefault();
                    handleSendOTP();
                    return;
                  }
                  handleEmailLogin(e);
                }}
                className="space-y-4"
                noValidate
              >
                {emailLoginEnabled && (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap justify-between items-center gap-2 px-1">
                      <label
                        htmlFor="login-password"
                        className="text-sm font-medium text-foreground"
                      >
                        Password
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setForgotUidModalOpen(true);
                            setForgotUidSuccess(false);
                            setForgotUidTouched(false);
                            setForgotUidIdentifier(
                              detectedIdentifier.kind === "email" || detectedIdentifier.kind === "mobile"
                                ? identifier
                                : ""
                            );
                          }}
                          className="text-xs font-medium text-muted-foreground hover:text-primary hover:underline min-h-[44px] px-1 inline-flex items-center"
                        >
                          Forgot Username?
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotModalOpen(true);
                            setForgotSuccess(false);
                            setForgotEmailTouched(false);
                            setForgotEmail(identifier.trim());
                          }}
                          className="text-xs font-medium text-primary hover:underline min-h-[44px] px-1 inline-flex items-center"
                        >
                          Forgot Password?
                        </button>
                      </div>
                    </div>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-3.5 w-5 h-5 text-muted-foreground" />
                      <input
                        id="login-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        required={!isMobile}
                        value={password}
                        disabled={loading}
                        onBlur={() => setPasswordTouched(true)}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setCustomPasswordError(null);
                          setPasswordTouched(true);
                        }}
                        className={`w-full min-h-[44px] pl-11 pr-16 py-2.5 bg-background/50 border rounded-xl text-sm outline-none transition-all placeholder:text-muted-foreground/60 ${
                          passwordTouched || submitted
                            ? passwordError
                              ? "border-destructive focus:ring-2 focus:ring-destructive"
                              : isPasswordValid
                              ? "border-emerald-500 focus:ring-2 focus:ring-emerald-500"
                              : "border-border focus:ring-2 focus:ring-primary"
                            : "border-border focus:ring-2 focus:ring-primary"
                        }`}
                        placeholder="••••••••"
                      />

                      {/* Status icon and Toggle */}
                      <div className="absolute right-0.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                        {(passwordTouched || submitted) && passwordError && (
                          <AlertCircle className="w-5 h-5 text-destructive" />
                        )}
                        {(passwordTouched || submitted) && !passwordError && isPasswordValid && (
                          <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                        )}
                        <button
                          type="button"
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          onClick={() => setShowPassword(!showPassword)}
                          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                        </button>
                      </div>
                    </div>

                    {/* Password Error Text */}
                    {passwordError && (
                      <p role="alert" className="text-xs font-medium text-destructive px-1 flex items-center gap-1 animate-in fade-in">
                        <AlertCircle className="w-3.5 h-3.5" /> {passwordError}
                      </p>
                    )}
                  </div>
                )}

                {/* Remember Me Option */}
                <div className="flex items-center justify-between px-1 py-1">
                  <label
                    htmlFor="login-remember-me"
                    className="flex items-center gap-2 cursor-pointer text-xs font-medium text-muted-foreground select-none min-h-[44px]"
                  >
                    <input
                      id="login-remember-me"
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => handleRememberChange(e.target.checked)}
                      className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
                    />
                    Remember Me on this device
                  </label>
                </div>

                {/* Submit Button */}
                {isMobile ? (
                  <div className="space-y-2.5">
                    {emailLoginEnabled && (
                      <button
                        type="submit"
                        disabled={loading || !mobileCheck.valid || !password}
                        className="w-full min-h-[44px] py-3 px-4 bg-foreground text-background font-semibold text-sm rounded-xl hover:bg-foreground/90 transition-all flex items-center justify-center gap-2 group shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {loading ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <>
                            Sign In with Password <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                          </>
                        )}
                      </button>
                    )}
                    {mobileOtpLoginEnabled ? (
                      <button
                        type="button"
                        onClick={handleSendOTP}
                        disabled={loading || !mobileCheck.valid}
                        className={`w-full min-h-[44px] py-3 px-4 font-semibold text-sm rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed ${
                          password && emailLoginEnabled
                            ? "bg-muted text-foreground border border-border hover:bg-muted/80"
                            : "bg-primary text-primary-foreground hover:bg-primary/90 shadow-lg shadow-primary/20"
                        }`}
                      >
                        {loading ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <>
                            <Phone className="w-4 h-4" /> Send Mobile OTP <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                      </button>
                    ) : !emailLoginEnabled ? (
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs text-center font-medium">
                        Mobile OTP login is currently disabled by the webmaster. Please sign in with your Gmail address.
                      </div>
                    ) : null}
                  </div>
                ) : emailLoginEnabled ? (
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[44px] py-3 px-4 bg-foreground text-background font-semibold text-sm rounded-xl hover:bg-foreground/90 transition-all flex items-center justify-center gap-2 group shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {loading ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <>
                        Sign In <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                      </>
                    )}
                  </button>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs text-center font-medium">
                    Email &amp; Password login is currently disabled by the webmaster.
                  </div>
                )}
              </form>
            )}

            {/* IF MOBILE OTP SENT MODE */}
            {otpSent && (
              <form onSubmit={handleVerifyOTP} className="space-y-4 animate-in fade-in slide-in-from-top-2">
                <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-xl text-xs text-blue-700 dark:text-blue-300 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 flex-shrink-0" />
                      Enter OTP
                    </span>
                    <span
                      aria-live="polite"
                      className={`inline-flex items-center gap-1 font-mono font-semibold ${
                        otpExpiresIn <= 0 ? "text-destructive" : ""
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      {otpExpiresIn > 0
                        ? `Expires in ${formatDurationMmSs(otpExpiresIn)}`
                        : "Expired"}
                    </span>
                  </div>
                  <p>
                    OTP code sent to <strong className="tabular-nums">{formatIndianMobileDisplay(identifier)}</strong>
                  </p>
                </div>

                {otpExpiresIn <= 0 && (
                  <div role="alert" className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-xs text-destructive font-medium">
                    This OTP has expired. Tap Resend OTP to receive a new code.
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="login-otp-input"
                    className="block text-sm font-medium text-foreground px-1"
                  >
                    Enter 6-Digit OTP
                  </label>
                  <div className="relative">
                    <KeyRound className="absolute left-3.5 top-3.5 w-5 h-5 text-primary" />
                    <input
                      id="login-otp-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      maxLength={OTP_LENGTH}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH))}
                      className="w-full min-h-[44px] pl-11 pr-4 py-2.5 bg-background/50 border border-border rounded-xl text-center font-mono text-lg tracking-widest focus:ring-2 focus:ring-primary outline-none"
                      placeholder="123456"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={timer > 0 || loading}
                    onClick={handleSendOTP}
                    className="min-h-[44px] text-xs font-semibold text-primary disabled:text-muted-foreground hover:underline inline-flex items-center"
                  >
                    {timer > 0 ? `Resend OTP in ${timer}s` : "Resend OTP"}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setOtpCode("");
                      setOtpExpiresIn(0);
                      setConfirmationResult(null);
                    }}
                    className="min-h-[44px] text-xs font-medium text-muted-foreground hover:text-foreground inline-flex items-center"
                  >
                    Use password instead
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading || otpExpiresIn <= 0 || otpCode.length < OTP_LENGTH}
                  className="w-full min-h-[44px] py-3 px-4 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition-all flex items-center justify-center gap-2 shadow-lg shadow-primary/20 disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <>Verify and Sign In <ArrowRight className="w-4 h-4" /></>
                  )}
                </button>
              </form>
            )}
            </>
            )}

            {/* Google Sign In */}
            {googleLoginEnabled && (
              <>
                {(emailLoginEnabled || mobileOtpLoginEnabled) && (
                  <div className="relative my-6">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-border"></div>
                    </div>
                    <div className="relative flex justify-center text-xs">
                      <span className="px-3 bg-card text-muted-foreground font-medium uppercase tracking-wider">
                        Or Continue With
                      </span>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={loading}
                  className="w-full min-h-[44px] py-3 px-4 bg-background border border-border font-semibold text-sm rounded-xl hover:bg-muted/50 transition-all flex items-center justify-center gap-3 shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  <FcGoogle className="w-5 h-5" /> Continue with Google
                </button>
              </>
            )}

            {/* Sign Up Redirect */}
            {settings?.userRegistrationEnabled !== false ? (
              <p className="text-center mt-6 text-sm text-muted-foreground">
                Don&apos;t have an account?{" "}
                <Link
                  href={getSafeRedirectTarget() !== "/dashboard" ? `/register?redirect=${encodeURIComponent(getSafeRedirectTarget())}` : "/register"}
                  className="font-semibold text-primary hover:underline inline-flex items-center min-h-[44px]"
                >
                  Create Account
                </Link>
              </p>
            ) : (
              <p className="text-center mt-6 text-xs text-muted-foreground">
                New user registrations are currently closed by webmaster.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* FORGOT PASSWORD MODAL */}
      {forgotModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="forgot-password-title"
        >
          <div className="bg-card border border-border rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl relative animate-in fade-in zoom-in-95">
            <button
              type="button"
              aria-label="Close Reset Password modal"
              onClick={() => {
                setForgotModalOpen(false);
                setForgotSuccess(false);
              }}
              className="absolute top-3 right-3 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-muted-foreground hover:text-foreground rounded-full"
            >
              ✕
            </button>

            <div className="text-center mb-6">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary/10 text-primary mb-3">
                <KeyRound className="w-6 h-6" />
              </div>
              <h2 id="forgot-password-title" className="text-xl font-bold">
                {forgotSuccess ? "Check your email" : "Reset Password"}
              </h2>
              {!forgotSuccess && (
                <p className="text-xs text-muted-foreground mt-1">
                  Enter your username, Gmail address, or +91 mobile number. We will send a reset link if an active account matches.
                </p>
              )}
            </div>

            {forgotSuccess ? (
              <div className="space-y-4 py-2" aria-live="polite">
                <p className="text-xs text-muted-foreground text-center leading-relaxed">
                  If an active LinkCloud account matches those details, a password reset link has been sent to the registered Gmail address. The link is {FIREBASE_NATIVE_LINK_VALIDITY_TEXT}.
                </p>
                <ol className="space-y-2.5 p-3.5 rounded-2xl bg-muted/40 border border-border text-xs text-foreground">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-primary/15 text-primary font-bold inline-flex items-center justify-center shrink-0">1</span>
                    <span>Open your Gmail inbox (and check Spam or Promotions if needed).</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-primary/15 text-primary font-bold inline-flex items-center justify-center shrink-0">2</span>
                    <span>Select the password reset link to open LinkCloud Account Security.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-primary/15 text-primary font-bold inline-flex items-center justify-center shrink-0">3</span>
                    <span>Set a strong new password and sign back in with it.</span>
                  </li>
                </ol>
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={forgotLoading || forgotCooldown > 0}
                    onClick={submitPasswordResetRequest}
                    className="w-full min-h-[44px] py-2.5 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 disabled:opacity-50"
                  >
                    {forgotLoading
                      ? "Sending..."
                      : forgotCooldown > 0
                      ? `Resend link in ${forgotCooldown}s`
                      : "Resend link"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotModalOpen(false);
                      setForgotSuccess(false);
                    }}
                    className="w-full min-h-[44px] py-2.5 bg-muted text-foreground font-semibold text-sm rounded-xl hover:bg-muted/80"
                  >
                    Return to Sign In
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSendPasswordReset} className="space-y-4">
                <SmartIdentifierInput
                  id="forgot-password-email"
                  label="Username, Gmail, or Mobile"
                  value={forgotEmail}
                  required
                  autoComplete="username"
                  onBlur={() => setForgotEmailTouched(true)}
                  onChange={(nextVal) => {
                    setForgotEmail(nextVal);
                    setForgotEmailTouched(true);
                  }}
                  error={forgotEmailError}
                  helperText={`Reset links are ${FIREBASE_NATIVE_LINK_VALIDITY_TEXT}.`}
                />

                <button
                  type="submit"
                  disabled={forgotLoading || forgotCooldown > 0 || forgotDetected.kind === "invalid"}
                  className="w-full min-h-[44px] py-3 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {forgotLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : forgotCooldown > 0 ? (
                    `Wait ${forgotCooldown}s`
                  ) : (
                    "Send Reset Link"
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* FORGOT USERNAME MODAL */}
      {forgotUidModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="forgot-username-title"
        >
          <div className="bg-card border border-border rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl relative animate-in fade-in zoom-in-95">
            <button
              type="button"
              onClick={() => {
                setForgotUidModalOpen(false);
                setForgotUidSuccess(false);
              }}
              aria-label="Close Forgot Username modal"
              className="absolute top-3 right-3 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-muted-foreground hover:text-foreground rounded-full"
            >
              ✕
            </button>

            <div className="text-center mb-6">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary/10 text-primary mb-3">
                <UserIcon className="w-6 h-6" />
              </div>
              <h2 id="forgot-username-title" className="text-xl font-bold">
                {forgotUidSuccess ? "Check your email" : "Recover Sign-in Details"}
              </h2>
              {!forgotUidSuccess && (
                <p className="text-xs text-muted-foreground mt-1">
                  Enter your registered Gmail address or +91 mobile number to receive your username by email.
                </p>
              )}
            </div>

            {forgotUidSuccess ? (
              <div className="text-center space-y-4 py-2" aria-live="polite">
                <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                <p className="text-xs text-muted-foreground leading-relaxed">
                  If a verified, active LinkCloud account matches those details, your sign-in details have been emailed to the registered Gmail address.
                </p>
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={forgotUidLoading || forgotUidCooldown > 0}
                    onClick={submitRecoverUsernameRequest}
                    className="w-full min-h-[44px] py-2.5 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 disabled:opacity-50"
                  >
                    {forgotUidLoading
                      ? "Sending..."
                      : forgotUidCooldown > 0
                      ? `Resend in ${forgotUidCooldown}s`
                      : "Resend"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotUidModalOpen(false);
                      setForgotUidSuccess(false);
                    }}
                    className="w-full min-h-[44px] py-2.5 bg-muted text-foreground font-semibold text-sm rounded-xl hover:bg-muted/80"
                  >
                    Return to Sign In
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleRecoverUserId} className="space-y-4">
                <SmartIdentifierInput
                  id="forgot-username-identifier"
                  label="Registered Gmail or +91 Mobile"
                  value={forgotUidIdentifier}
                  allowUsername={false}
                  required
                  autoComplete="email"
                  onBlur={() => setForgotUidTouched(true)}
                  onChange={(nextVal) => {
                    setForgotUidIdentifier(nextVal);
                    setForgotUidTouched(true);
                  }}
                  error={forgotUidError}
                />

                <button
                  type="submit"
                  disabled={forgotUidLoading || forgotUidCooldown > 0 || !forgotUidValid}
                  className="w-full min-h-[44px] py-3 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {forgotUidLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : forgotUidCooldown > 0 ? (
                    `Wait ${forgotUidCooldown}s`
                  ) : (
                    "Email My Sign-in Details"
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* OAUTH DOMAIN NOTICE MODAL */}
      {oauthModalOpen && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl relative animate-in fade-in zoom-in-95">
            <button
              type="button"
              onClick={() => setOauthModalOpen(false)}
              className="absolute top-4 right-4 p-2 text-muted-foreground hover:text-foreground rounded-full"
            >
              ✕
            </button>

            <div className="text-center mb-6">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 mb-3">
                <Globe className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-bold">Google Sign-In Domain Notice</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Google OAuth requires this preview domain to be registered in Firebase Console.
              </p>
            </div>

            <div className="space-y-4">
              <div className="bg-muted/50 border border-border rounded-xl p-3.5 space-y-2 text-xs">
                <div className="text-muted-foreground font-medium">Current Domain:</div>
                <div className="flex items-center justify-between gap-2 bg-background p-2.5 rounded-lg border border-border font-mono text-foreground break-all select-all">
                  <span>{typeof window !== "undefined" ? window.location.hostname : "preview domain"}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window !== "undefined") {
                        navigator.clipboard.writeText(window.location.hostname);
                        toast.success("Domain copied to clipboard!");
                      }
                    }}
                    className="p-1.5 hover:bg-muted rounded-md text-primary shrink-0"
                    title="Copy domain"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  To enable Google popup login here, add this domain in Firebase Console → <strong>Authentication</strong> → <strong>Settings</strong> → <strong>Authorized domains</strong>.
                </p>
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOauthModalOpen(false);
                    const emailInput = document.querySelector('input[type="text"], input[type="email"]') as HTMLInputElement;
                    if (emailInput) emailInput.focus();
                  }}
                  className="w-full py-3 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition-all flex items-center justify-center gap-2"
                >
                  Sign In with Email & Password
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
