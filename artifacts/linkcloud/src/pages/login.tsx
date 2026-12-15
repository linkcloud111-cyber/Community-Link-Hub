import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import {
  loginWithIdentifierPassword,
  loginWithMobilePassword,
  signInUserWithGoogle,
  signInWithMobileOTP,
  verifyOTP,
  sendPasswordResetLink,
  setAuthRememberMe,
  formatAuthError,
  logout,
  type ConfirmationResult,
} from "@/lib/auth";
import {
  detectLoginIdentifier,
  RESEND_COOLDOWN_SEC,
} from "@/lib/auth-policy";
import {
  validateGmailAddress,
  validateIndianMobile,
  formatIndianMobileDisplay,
  getFailedLoginAttempts,
  recordFailedLoginAttempt,
  clearFailedLoginAttempts,
} from "@/lib/utils";
import { PhoneInput } from "@/components/ui/phone-input";
import { usePageSEO } from "@/lib/page-meta";
import { toast } from "sonner";
import {
  Cloud,
  Mail,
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
  const [loginInputMethod, setLoginInputMethod] = useState<"email" | "mobile">("email");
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

  // Forgot Password Modal state
  const [forgotModalOpen, setForgotModalOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotEmailTouched, setForgotEmailTouched] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSuccess, setForgotSuccess] = useState(false);

  // Forgot User ID Modal state
  const [forgotUidModalOpen, setForgotUidModalOpen] = useState(false);
  const [forgotUidEmail, setForgotUidEmail] = useState("");
  const [forgotUidEmailTouched, setForgotUidEmailTouched] = useState(false);
  const [forgotUidLoading, setForgotUidLoading] = useState(false);
  const [forgotUidSuccess, setForgotUidSuccess] = useState(false);
  const [forgotUidCooldown, setForgotUidCooldown] = useState(0);

  // Structured moderation / lockout / verification notice
  const [accountNotice, setAccountNotice] = useState<{
    kind: "suspended" | "banned" | "locked" | "unverified";
    message: string;
    reason?: string;
    suspendedUntil?: string | null;
    decisionId?: string | null;
    appealReference?: string | null;
    retryAfter?: number;
  } | null>(null);

  // OAuth Domain Notice Modal state
  const [oauthModalOpen, setOauthModalOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [, setLocation] = useLocation();
  const { user, profile, isWebmaster, loading: authLoading, pendingEmail } = useAuth();
  const { settings } = useSiteSettings();

  useEffect(() => {
    let interval: any = null;
    if (timer > 0) {
      interval = setInterval(() => {
        setTimer((t) => t - 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [timer]);

  useEffect(() => {
    if (forgotUidCooldown <= 0) return;
    const interval = setInterval(() => {
      setForgotUidCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [forgotUidCooldown]);

  // Prefill saved/remembered email on mount
  useEffect(() => {
    if (typeof window !== "undefined" && window.localStorage) {
      const saved = window.localStorage.getItem("saved_email") || window.localStorage.getItem("remember_me_email");
      if (saved && !identifier) {
        setIdentifier(saved);
      }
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

  // Detect input type using unified auth-policy detector (User ID / Gmail / +91 Mobile)
  const detectedIdentifier = detectLoginIdentifier(identifier.trim());
  const mobileCheck = validateIndianMobile(identifier);
  const isMobile =
    (!emailLoginEnabled && mobileOtpLoginEnabled) ||
    (mobileOtpLoginEnabled &&
      (loginInputMethod === "mobile" || detectedIdentifier.kind === "mobile"));
  const isEmail = !isMobile;

  let identifierError: string | null = null;
  let isIdentifierValid = false;

  if (loginInputMethod === "mobile" || (!emailLoginEnabled && mobileOtpLoginEnabled)) {
    isIdentifierValid = mobileCheck.valid && !customEmailError;
    if (customEmailError) {
      identifierError = customEmailError;
    } else if (identifierTouched || submitted) {
      if (!identifier.trim()) identifierError = "Invalid mobile number. Please check and try again.";
      else if (!mobileCheck.valid) identifierError = "Invalid mobile number. Please check and try again.";
    }
  } else {
    isIdentifierValid = detectedIdentifier.kind !== "invalid" && !customEmailError;
    if (customEmailError) {
      identifierError = customEmailError;
    } else if (identifierTouched || submitted) {
      if (!identifier.trim()) {
        identifierError = "Enter your User ID, Gmail address, or +91 mobile number.";
      } else if (detectedIdentifier.kind === "invalid") {
        identifierError =
          detectedIdentifier.error || "Enter a valid User ID, Gmail address, or +91 mobile number.";
      }
    }
  }

  const isPasswordValid = password.length >= 1 && !customPasswordError;
  let passwordError: string | null = null;

  // Rule: Never show both login ID error and password error at the same time.
  // Rule: Always validate login ID first, then password.
  if (customPasswordError) {
    passwordError = customPasswordError;
  } else if (passwordTouched || submitted) {
    if (!password) {
      passwordError = "Please enter your password.";
    }
  }

  const isFormValid = isIdentifierValid && isPasswordValid && !loading;

  // Forgot password / User ID validation
  const forgotGmailCheck = validateGmailAddress(forgotEmail);
  const forgotEmailError = forgotEmailTouched
    ? (!forgotEmail.trim()
      ? "Email is required."
      : !forgotEmail.includes("@")
      ? "Enter a valid Gmail address."
      : !forgotEmail.toLowerCase().endsWith("@gmail.com")
      ? "Only @gmail.com addresses are allowed."
      : forgotGmailCheck.error || "Enter a valid Gmail address.")
    : null;

  const forgotUidGmailCheck = validateGmailAddress(forgotUidEmail);
  const forgotUidEmailError = forgotUidEmailTouched
    ? (!forgotUidEmail.trim()
      ? "Email is required."
      : !forgotUidEmail.includes("@")
      ? "Enter a valid Gmail address."
      : !forgotUidEmail.toLowerCase().endsWith("@gmail.com")
      ? "Only @gmail.com addresses are allowed."
      : forgotUidGmailCheck.error || "Enter a valid Gmail address.")
    : null;

  const handleRememberChange = (checked: boolean) => {
    setRememberMe(checked);
    setAuthRememberMe(checked);
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!emailLoginEnabled) {
      toast.error("Email & Password login is currently disabled by the webmaster.");
      return;
    }
    setSubmitted(true);
    setIdentifierTouched(true);
    setPasswordTouched(true);
    setCustomEmailError(null);
    setCustomPasswordError(null);
    setAccountNotice(null);

    if (loginInputMethod === "mobile" || detectedIdentifier.kind === "mobile") {
      // 1. Check if Mobile format is valid
      const mobileCheckResult = validateIndianMobile(identifier.trim());
      if (!mobileCheckResult.valid) {
        setCustomEmailError("Invalid mobile number. Please check and try again.");
        toast.error("Invalid mobile number. Please check and try again.");
        return;
      }

      if (!password) {
        setCustomPasswordError("Please enter your password.");
        toast.error("Please enter your password.");
        return;
      }

      const lockoutKey = `mobile:${mobileCheckResult.formatted}`;
      const lockout = getFailedLoginAttempts(lockoutKey);
      if (lockout.isLocked) {
        const mins = Math.ceil(lockout.remainingSec / 60);
        const lockMsg = `Too many failed login attempts. Please try again in ${mins} minute${mins > 1 ? "s" : ""}.`;
        setAccountNotice({ kind: "locked", message: lockMsg, retryAfter: lockout.remainingSec });
        toast.error(lockMsg);
        return;
      }

      setLoading(true);

      try {
        await setAuthRememberMe(rememberMe);
        const u = await loginWithMobilePassword(mobileCheckResult.formatted, password, "user");
        clearFailedLoginAttempts(lockoutKey);

        const isPhoneOnly = !u.email;
        const isGoogleLinked = Boolean(u.providerData?.some((p) => p.providerId === "google.com"));
        if (u.emailVerified || isPhoneOnly || isGoogleLinked) {
          toast.success("Welcome back to LinkCloud!");
          setLocation(getSafeRedirectTarget());
        } else {
          toast.info("Please verify your email address to access LinkCloud.");
          setLocation("/verify-email");
        }
      } catch (error: any) {
        console.warn("Mobile password login failed:", error?.status || error?.code || error?.message);
        const errCode = error?.code || "";
        const errMsg = String(error?.message || "");
        if (errCode === "ACCOUNT_LOCKED" || error?.status === 423 || error?.status === 429) {
          setAccountNotice({
            kind: "locked",
            message: errMsg,
            retryAfter: error?.retryAfter,
          });
          setCustomPasswordError(errMsg);
          toast.error(errMsg);
          return;
        }
        if (errCode === "ACCOUNT_SUSPENDED") {
          setAccountNotice({
            kind: "suspended",
            message: errMsg,
            reason: error?.reason,
            suspendedUntil: error?.suspendedUntil,
          });
          setCustomPasswordError(errMsg);
          toast.error(errMsg);
          return;
        }
        if (errCode === "ACCOUNT_BANNED") {
          setAccountNotice({
            kind: "banned",
            message: errMsg,
            reason: error?.reason,
            decisionId: error?.decisionId,
            appealReference: error?.appealReference,
          });
          setCustomPasswordError(errMsg);
          toast.error(errMsg);
          return;
        }
        if (errCode === "EMAIL_UNVERIFIED") {
          setAccountNotice({ kind: "unverified", message: errMsg });
          setCustomPasswordError(errMsg);
          toast.error(errMsg);
          return;
        }
        if (
          errMsg.startsWith("This is a Webmaster account") ||
          errMsg.startsWith("Your LinkCloud account")
        ) {
          setCustomPasswordError(errMsg);
          toast.error(errMsg);
          return;
        }
        recordFailedLoginAttempt(lockoutKey);
        const genericMsg = "Invalid mobile number or password.";
        setCustomPasswordError(genericMsg);
        toast.error(genericMsg);
      } finally {
        setLoading(false);
      }
    } else {
      if (!identifier.trim()) {
        setCustomEmailError("Enter your User ID, Gmail address, or +91 mobile number.");
        toast.error("Enter your User ID, Gmail address, or +91 mobile number.");
        return;
      }

      if (detectedIdentifier.kind === "invalid") {
        const msg =
          detectedIdentifier.error || "Enter a valid User ID, Gmail address, or +91 mobile number.";
        setCustomEmailError(msg);
        toast.error(msg);
        return;
      }

      if (!password) {
        setCustomPasswordError("Please enter your password.");
        toast.error("Please enter your password.");
        return;
      }

      const lockoutKey = `${detectedIdentifier.kind}:${detectedIdentifier.normalized}`;
      const lockout = getFailedLoginAttempts(lockoutKey);
      if (lockout.isLocked) {
        const mins = Math.ceil(lockout.remainingSec / 60);
        const lockMsg = `Account locked due to 5 failed login attempts. Please try again in ${mins} minute${mins > 1 ? "s" : ""}.`;
        setAccountNotice({ kind: "locked", message: lockMsg, retryAfter: lockout.remainingSec });
        toast.error(lockMsg);
        return;
      }

      setLoading(true);

      try {
        await setAuthRememberMe(rememberMe);

        const u = await loginWithIdentifierPassword(detectedIdentifier.normalized, password, "user");
        clearFailedLoginAttempts(lockoutKey);

        if (rememberMe && typeof window !== "undefined" && window.localStorage) {
          const emailToSave = (u.email || (detectedIdentifier.kind === "email" ? detectedIdentifier.normalized : "")).toLowerCase();
          if (emailToSave) {
            window.localStorage.setItem("saved_email", emailToSave);
            window.localStorage.setItem("remember_me_email", emailToSave);
            window.localStorage.setItem("user_email", emailToSave);
          }
        }

        const isPhoneOnly = !u.email;
        const isGoogleLinked = Boolean(u.providerData?.some((p) => p.providerId === "google.com"));
        if (u.emailVerified || isPhoneOnly || isGoogleLinked) {
          toast.success("Login successful.");
          setLocation(getSafeRedirectTarget());
        } else {
          toast.info("Please verify your Gmail address before signing in.");
          setLocation("/verify-email");
        }
      } catch (error: any) {
        console.warn("Login attempt failed:", error?.status || error?.code || error?.message);

        const errCode = error?.code || "";
        const errMsg = String(error?.message || "");

        if (errCode === "ACCOUNT_LOCKED" || error?.status === 423 || error?.status === 429) {
          setAccountNotice({
            kind: "locked",
            message: errMsg,
            retryAfter: error?.retryAfter,
          });
          setCustomPasswordError(errMsg);
          toast.error(errMsg);
          return;
        }
        if (errCode === "ACCOUNT_SUSPENDED") {
          setAccountNotice({
            kind: "suspended",
            message: errMsg,
            reason: error?.reason,
            suspendedUntil: error?.suspendedUntil,
          });
          setCustomPasswordError(errMsg);
          toast.error(errMsg);
          return;
        }
        if (errCode === "ACCOUNT_BANNED") {
          setAccountNotice({
            kind: "banned",
            message: errMsg,
            reason: error?.reason,
            decisionId: error?.decisionId,
            appealReference: error?.appealReference,
          });
          setCustomPasswordError(errMsg);
          toast.error(errMsg);
          return;
        }
        if (errCode === "EMAIL_UNVERIFIED") {
          setAccountNotice({ kind: "unverified", message: errMsg });
          setCustomPasswordError(errMsg);
          toast.error(errMsg);
          return;
        }
        if (errCode === "auth/too-many-requests" || errMsg.includes("too-many-requests")) {
          toast.error("Too many failed attempts. Access temporarily disabled. Try again later or reset your password.");
          return;
        }
        if (errCode === "auth/network-request-failed" || errMsg.includes("network-request-failed")) {
          toast.error("Network connection issue. Please check your internet connection.");
          return;
        }
        if (errCode === "auth/user-token-expired" || errMsg.includes("token-expired")) {
          toast.error("Your session has expired. Please login again.");
          return;
        }
        if (
          errMsg.startsWith("This is a Webmaster account") ||
          errMsg.startsWith("Your LinkCloud account") ||
          errMsg.startsWith("Account not found") ||
          errMsg.startsWith("Your email address is pending verification") ||
          errMsg.includes("disabled by the webmaster")
        ) {
          setCustomPasswordError(errMsg);
          toast.error(errMsg);
          return;
        }

        const friendlyMsg = formatAuthError(
          error,
          "Incorrect credentials or password. Please try again.",
          "email_password"
        );
        setCustomEmailError(null);
        setCustomPasswordError(friendlyMsg);
        toast.error(friendlyMsg);
        recordFailedLoginAttempt(lockoutKey);
      } finally {
        setLoading(false);
      }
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
      setCustomEmailError("Invalid mobile number. Please check and try again.");
      toast.error("Invalid mobile number. Please check and try again.");
      return;
    }

    setLoading(true);
    try {
      await setAuthRememberMe(rememberMe);
      const res = await signInWithMobileOTP(identifier.trim(), "recaptcha-container");
      setConfirmationResult(res);
      setOtpSent(true);
      setTimer(RESEND_COOLDOWN_SEC);
      toast.success("OTP sent to your mobile number!");
    } catch (error: any) {
      console.error("OTP send error:", error);
      toast.error(formatAuthError(error, "Invalid mobile number. Please check and try again.", "mobile_otp"));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmationResult) {
      toast.error("OTP expired. Please request a new one.");
      return;
    }
    if (!otpCode || otpCode.length < 6) {
      toast.error("Invalid OTP. Please try again.");
      return;
    }
    setLoading(true);
    try {
      await verifyOTP(confirmationResult, otpCode.trim());
      toast.success("Mobile OTP verified successfully!");
      setLocation(getSafeRedirectTarget());
    } catch (error: any) {
      console.error("OTP verify error:", error);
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
      console.error("Google login error:", error);
      if (error?.message && error.message.startsWith("This is a Webmaster account")) {
        // Stop execution, error toast and redirect already performed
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

  const handleSendPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotEmailTouched(true);
    if (!forgotGmailCheck.valid) {
      toast.error(forgotGmailCheck.error || "Please enter a valid registered Gmail address.");
      return;
    }
    setForgotLoading(true);
    try {
      await sendPasswordResetLink(forgotGmailCheck.cleanEmail);
      setForgotSuccess(true);
      toast.success("Password reset email sent! Check your inbox.");
    } catch (error: any) {
      toast.error(formatAuthError(error, "Failed to send password reset link.", "password_reset"));
    } finally {
      setForgotLoading(false);
    }
  };

  const handleRecoverUserId = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotUidEmailTouched(true);
    if (!forgotUidGmailCheck.valid) {
      toast.error(forgotUidGmailCheck.error || "Please enter a valid registered Gmail address.");
      return;
    }
    if (forgotUidCooldown > 0 || forgotUidLoading) return;
    setForgotUidLoading(true);
    try {
      const res = await fetch("/api/auth/recover-username", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: forgotUidGmailCheck.cleanEmail }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 429 && typeof data?.retryAfter === "number") {
          setForgotUidCooldown(data.retryAfter);
        }
        toast.error(data?.error || "Unable to send User ID reminder right now.");
        return;
      }
      setForgotUidCooldown(RESEND_COOLDOWN_SEC);
      setForgotUidSuccess(true);
      toast.success(data?.message || "If an account exists, your User ID has been emailed.");
    } catch {
      toast.error("Unable to send User ID reminder right now.");
    } finally {
      setForgotUidLoading(false);
    }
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
                ? "Sign in with User ID, Gmail, or +91 Mobile Number"
                : emailLoginEnabled
                ? "Sign in with User ID, Gmail, or Mobile Password"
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
              className={`mb-5 p-3.5 rounded-2xl border text-xs space-y-1.5 ${
                accountNotice.kind === "banned"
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
                  {accountNotice.kind === "banned"
                    ? "Account Permanently Banned"
                    : accountNotice.kind === "suspended"
                    ? "Account Temporarily Suspended"
                    : accountNotice.kind === "locked"
                    ? "Sign-In Temporarily Locked"
                    : "Email Verification Required"}
                </span>
              </p>
              <p className="leading-relaxed">{accountNotice.message}</p>
              {accountNotice.reason && (
                <p>
                  <strong>Reason:</strong> {accountNotice.reason}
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
            {/* Input label & mode switcher */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap justify-between items-center gap-2 px-1">
                <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {(!emailLoginEnabled && mobileOtpLoginEnabled) || loginInputMethod === "mobile"
                    ? "Mobile Number (+91)"
                    : emailLoginEnabled && mobileOtpLoginEnabled
                    ? "User ID, Gmail, or Mobile"
                    : "User ID or Gmail Address"}
                </label>
                {emailLoginEnabled && mobileOtpLoginEnabled && !otpSent && (
                  <div className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => {
                        setLoginInputMethod("email");
                        setIdentifier("");
                        setCustomEmailError(null);
                        setIdentifierTouched(false);
                        setAccountNotice(null);
                      }}
                      className={`min-h-[36px] px-2.5 py-1.5 rounded transition ${
                        loginInputMethod !== "mobile"
                          ? "bg-background text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      User ID / Gmail
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLoginInputMethod("mobile");
                        setIdentifier("");
                        setCustomEmailError(null);
                        setIdentifierTouched(false);
                        setAccountNotice(null);
                      }}
                      className={`min-h-[36px] px-2.5 py-1.5 rounded transition ${
                        loginInputMethod === "mobile"
                          ? "bg-background text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Mobile (+91)
                    </button>
                  </div>
                )}
              </div>

              {(!emailLoginEnabled && mobileOtpLoginEnabled) || (mobileOtpLoginEnabled && loginInputMethod === "mobile") ? (
                <PhoneInput
                  id="login-mobile-input"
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
              ) : (
                <div className="relative">
                  {detectedIdentifier.kind === "mobile" ? (
                    <Phone className="absolute left-3.5 top-3.5 w-5 h-5 text-blue-500" />
                  ) : detectedIdentifier.kind === "username" ? (
                    <UserIcon className="absolute left-3.5 top-3.5 w-5 h-5 text-primary" />
                  ) : (
                    <Mail className="absolute left-3.5 top-3.5 w-5 h-5 text-primary" />
                  )}
                  <input
                    type="text"
                    required
                    value={identifier}
                    disabled={otpSent || loading}
                    onBlur={() => setIdentifierTouched(true)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setIdentifier(val);
                      setCustomEmailError(null);
                      setCustomPasswordError(null);
                      setOtpSent(false);
                      setConfirmationResult(null);
                      setIdentifierTouched(true);
                    }}
                    className={`w-full pl-11 pr-10 py-3 bg-background/50 border rounded-xl text-sm outline-none transition-all placeholder:text-muted-foreground/60 ${
                      identifierTouched || submitted
                        ? identifierError
                          ? "border-destructive focus:ring-2 focus:ring-destructive"
                          : isIdentifierValid
                          ? "border-emerald-500 focus:ring-2 focus:ring-emerald-500"
                          : "border-border focus:ring-2 focus:ring-primary"
                        : "border-border focus:ring-2 focus:ring-primary"
                    }`}
                    placeholder={
                      emailLoginEnabled && mobileOtpLoginEnabled
                        ? "Enter User ID, @gmail.com, or +91 mobile"
                        : "Enter User ID or @gmail.com"
                    }
                  />

                  {/* Right Status Icon */}
                  <div className="absolute right-3.5 top-3.5">
                    {(identifierTouched || submitted) && identifierError && (
                      <AlertCircle className="w-5 h-5 text-destructive" />
                    )}
                    {(identifierTouched || submitted) && !identifierError && isIdentifierValid && (
                      <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                    )}
                  </div>
                </div>
              )}

              {/* Error Helper Text */}
              {identifierError && (
                <p className="text-xs font-medium text-destructive px-1 flex items-center gap-1 animate-in fade-in">
                  <AlertCircle className="w-3.5 h-3.5" /> {identifierError}
                </p>
              )}
            </div>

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
                      <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Password
                      </label>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            setForgotUidModalOpen(true);
                            setForgotUidEmail(detectedIdentifier.kind === "email" ? detectedIdentifier.normalized : "");
                          }}
                          className="text-xs font-medium text-muted-foreground hover:text-primary hover:underline min-h-[40px] px-1 inline-flex items-center"
                        >
                          Forgot User ID?
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotModalOpen(true);
                            setForgotEmail(detectedIdentifier.kind === "email" ? detectedIdentifier.normalized : "");
                          }}
                          className="text-xs font-medium text-primary hover:underline min-h-[40px] px-1 inline-flex items-center"
                        >
                          Forgot Password?
                        </button>
                      </div>
                    </div>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-3.5 w-5 h-5 text-muted-foreground" />
                      <input
                        type={showPassword ? "text" : "password"}
                        required={!isMobile}
                        value={password}
                        disabled={loading}
                        onBlur={() => setPasswordTouched(true)}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setCustomPasswordError(null);
                          setPasswordTouched(true);
                        }}
                        className={`w-full pl-11 pr-16 py-3 bg-background/50 border rounded-xl text-sm outline-none transition-all placeholder:text-muted-foreground/60 ${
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
                      <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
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
                          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                        </button>
                      </div>
                    </div>

                    {/* Password Error Text */}
                    {passwordError && (
                      <p className="text-xs font-medium text-destructive px-1 flex items-center gap-1 animate-in fade-in">
                        <AlertCircle className="w-3.5 h-3.5" /> {passwordError}
                      </p>
                    )}
                  </div>
                )}

                {/* Remember Me Option */}
                <div className="flex items-center justify-between px-1 py-1">
                  <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-muted-foreground select-none">
                    <input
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
                        className="w-full py-3.5 px-4 bg-foreground text-background font-semibold text-sm rounded-xl hover:bg-foreground/90 transition-all flex items-center justify-center gap-2 group shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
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
                        className={`w-full py-3 px-4 font-semibold text-sm rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed ${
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
                    className="w-full py-3.5 px-4 bg-foreground text-background font-semibold text-sm rounded-xl hover:bg-foreground/90 transition-all flex items-center justify-center gap-2 group shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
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
                    Email & Password login is currently disabled by the webmaster.
                  </div>
                )}
              </form>
            )}

            {/* IF MOBILE OTP SENT MODE */}
            {otpSent && (
              <form onSubmit={handleVerifyOTP} className="space-y-4 animate-in fade-in slide-in-from-top-2">
                <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-xl text-xs text-blue-600 dark:text-blue-400 flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 flex-shrink-0" />
                  <span>OTP code sent to <strong className="tabular-nums">{formatIndianMobileDisplay(identifier)}</strong></span>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
                    Enter 6-Digit OTP
                  </label>
                  <div className="relative">
                    <KeyRound className="absolute left-3.5 top-3.5 w-5 h-5 text-primary" />
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      className="w-full pl-11 pr-4 py-3 bg-background/50 border border-border rounded-xl text-center font-mono text-lg tracking-widest focus:ring-2 focus:ring-primary outline-none"
                      placeholder="123456"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={timer > 0 || loading}
                    onClick={handleSendOTP}
                    className="text-xs font-semibold text-primary disabled:text-muted-foreground hover:underline"
                  >
                    {timer > 0 ? `Resend OTP in ${timer}s` : "Resend OTP"}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOtpSent(false);
                      setConfirmationResult(null);
                    }}
                    className="text-xs font-medium text-muted-foreground hover:text-foreground"
                  >
                    Change Number
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading || otpCode.length < 6}
                  className="w-full py-3.5 px-4 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition-all flex items-center justify-center gap-2 shadow-lg shadow-primary/20 disabled:opacity-50"
                >
                  {loading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <>Verify & Login <ArrowRight className="w-4 h-4" /></>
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
                  className="w-full py-3 px-4 bg-background border border-border font-semibold text-sm rounded-xl hover:bg-muted/50 transition-all flex items-center justify-center gap-3 shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  <FcGoogle className="w-5 h-5" /> Continue with Google
                </button>
              </>
            )}

            {/* Sign Up Redirect */}
            {settings?.userRegistrationEnabled !== false ? (
              <p className="text-center mt-6 text-sm text-muted-foreground">
                Don't have an account?{" "}
                <Link
                  href={getSafeRedirectTarget() !== "/dashboard" ? `/register?redirect=${encodeURIComponent(getSafeRedirectTarget())}` : "/register"}
                  className="font-semibold text-primary hover:underline"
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
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl relative animate-in fade-in zoom-in-95">
            <button
              type="button"
              onClick={() => {
                setForgotModalOpen(false);
                setForgotSuccess(false);
              }}
              className="absolute top-4 right-4 p-2 text-muted-foreground hover:text-foreground rounded-full"
            >
              ✕
            </button>

            <div className="text-center mb-6">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary/10 text-primary mb-3">
                <KeyRound className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-bold">Reset Password</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Enter your registered Gmail address. We will send a secure password reset link.
              </p>
            </div>

            {forgotSuccess ? (
              <div className="text-center space-y-4 py-4">
                <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                  Password Reset Email Sent!
                </p>
                <p className="text-xs text-muted-foreground">
                  Please check your email inbox and follow the instructions to create a new password.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setForgotModalOpen(false);
                    setForgotSuccess(false);
                  }}
                  className="w-full py-2.5 bg-muted text-foreground font-semibold text-sm rounded-xl hover:bg-muted/80"
                >
                  Return to Sign In
                </button>
              </div>
            ) : (
              <form onSubmit={handleSendPasswordReset} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
                    Registered Gmail Address
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-3.5 w-5 h-5 text-muted-foreground" />
                    <input
                      type="email"
                      required
                      value={forgotEmail}
                      onBlur={() => setForgotEmailTouched(true)}
                      onChange={(e) => {
                        setForgotEmail(e.target.value);
                        setForgotEmailTouched(true);
                      }}
                      className={`w-full pl-11 pr-10 py-3 bg-background border rounded-xl text-sm outline-none transition-all ${
                        forgotEmailTouched
                          ? forgotEmailError
                            ? "border-destructive focus:ring-2 focus:ring-destructive"
                            : forgotGmailCheck.valid
                            ? "border-emerald-500 focus:ring-2 focus:ring-emerald-500"
                            : "border-border focus:ring-2 focus:ring-primary"
                          : "border-border focus:ring-2 focus:ring-primary"
                      }`}
                      placeholder="you@gmail.com"
                    />
                    <div className="absolute right-3.5 top-3.5">
                      {forgotEmailTouched && forgotEmailError && (
                        <AlertCircle className="w-5 h-5 text-destructive" />
                      )}
                      {forgotEmailTouched && !forgotEmailError && forgotGmailCheck.valid && (
                        <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                      )}
                    </div>
                  </div>

                  {forgotEmailError && (
                    <p className="text-xs font-medium text-destructive px-1 flex items-center gap-1 animate-in fade-in">
                      <AlertCircle className="w-3.5 h-3.5" /> {forgotEmailError}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={forgotLoading || !forgotGmailCheck.valid}
                  className="w-full py-3 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {forgotLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    "Send Reset Link"
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* FORGOT USER ID MODAL */}
      {forgotUidModalOpen && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl relative animate-in fade-in zoom-in-95">
            <button
              type="button"
              onClick={() => {
                setForgotUidModalOpen(false);
                setForgotUidSuccess(false);
              }}
              aria-label="Close Forgot User ID modal"
              className="absolute top-4 right-4 p-2 text-muted-foreground hover:text-foreground rounded-full min-w-[40px] min-h-[40px] inline-flex items-center justify-center"
            >
              ✕
            </button>

            <div className="text-center mb-6">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary/10 text-primary mb-3">
                <UserIcon className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-bold">Recover User ID</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Enter your registered Gmail address to receive your LinkCloud User ID by email.
              </p>
            </div>

            {forgotUidSuccess ? (
              <div className="text-center space-y-4 py-4">
                <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
                <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                  Recovery Request Processed
                </p>
                <p className="text-xs text-muted-foreground">
                  If a LinkCloud account is registered with that Gmail address, your User ID reminder has been dispatched.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setForgotUidModalOpen(false);
                    setForgotUidSuccess(false);
                  }}
                  className="w-full py-2.5 bg-muted text-foreground font-semibold text-sm rounded-xl hover:bg-muted/80"
                >
                  Return to Sign In
                </button>
              </div>
            ) : (
              <form onSubmit={handleRecoverUserId} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
                    Registered Gmail Address
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-3.5 w-5 h-5 text-muted-foreground" />
                    <input
                      type="email"
                      required
                      value={forgotUidEmail}
                      onBlur={() => setForgotUidEmailTouched(true)}
                      onChange={(e) => {
                        setForgotUidEmail(e.target.value);
                        setForgotUidEmailTouched(true);
                      }}
                      className={`w-full pl-11 pr-10 py-3 bg-background border rounded-xl text-sm outline-none transition-all ${
                        forgotUidEmailTouched
                          ? forgotUidEmailError
                            ? "border-destructive focus:ring-2 focus:ring-destructive"
                            : forgotUidGmailCheck.valid
                            ? "border-emerald-500 focus:ring-2 focus:ring-emerald-500"
                            : "border-border focus:ring-2 focus:ring-primary"
                          : "border-border focus:ring-2 focus:ring-primary"
                      }`}
                      placeholder="you@gmail.com"
                    />
                    <div className="absolute right-3.5 top-3.5">
                      {forgotUidEmailTouched && forgotUidEmailError && (
                        <AlertCircle className="w-5 h-5 text-destructive" />
                      )}
                      {forgotUidEmailTouched && !forgotUidEmailError && forgotUidGmailCheck.valid && (
                        <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                      )}
                    </div>
                  </div>
                  {forgotUidEmailError && (
                    <p className="text-xs font-medium text-destructive px-1 flex items-center gap-1 animate-in fade-in">
                      <AlertCircle className="w-3.5 h-3.5" /> {forgotUidEmailError}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={forgotUidLoading || forgotUidCooldown > 0 || !forgotUidGmailCheck.valid}
                  className="w-full py-3 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {forgotUidLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : forgotUidCooldown > 0 ? (
                    `Wait ${forgotUidCooldown}s`
                  ) : (
                    "Email My User ID"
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
