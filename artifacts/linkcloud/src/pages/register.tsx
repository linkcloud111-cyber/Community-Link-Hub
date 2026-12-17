import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { registerWithEmail, formatAuthError } from "@/lib/auth";
import { MIN_ACCOUNT_AGE_YEARS, PASSWORD_MIN_LENGTH } from "@/lib/auth-policy";
import { usePublishedCmsPage } from "@/lib/cms-client";
import {
  validateGmailAddress,
  validatePasswordStrength,
  validateFullName,
  validateDob,
  validateIndianMobile,
} from "@/lib/utils";
import { PasswordStrengthMeter } from "@/components/auth/PasswordStrengthMeter";
import CmsBlockRenderer from "@/components/cms/CmsBlockRenderer";
import { FullNameInput } from "@/components/ui/full-name-input";
import { PhoneInput } from "@/components/ui/phone-input";
import { usePageSEO } from "@/lib/page-meta";
import { toast } from "sonner";
import {
  Cloud,
  Calendar,
  Mail,
  Lock,
  ArrowRight,
  Loader2,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  X,
} from "lucide-react";

function LegalDocumentModal({
  slug,
  onClose,
}: {
  slug: "privacy" | "terms";
  onClose: () => void;
}) {
  const { page, published, loading } = usePublishedCmsPage(slug);
  const fallbackTitle = slug === "privacy" ? "Privacy Policy" : "Terms & Conditions";
  const pageHref = slug === "privacy" ? "/privacy" : "/terms";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
    >
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border">
          <h2 id="legal-modal-title" className="text-lg font-bold text-foreground">
            {published && page?.title ? page.title : fallbackTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${fallbackTitle}`}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4 text-sm">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-muted-foreground">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
              <span className="text-xs">Loading {fallbackTitle}...</span>
            </div>
          ) : published && page ? (
            <>
              {page.description && (
                <p className="text-xs text-muted-foreground leading-relaxed border-b border-border pb-3">
                  {page.description}
                </p>
              )}
              <CmsBlockRenderer blocks={page.blocks} />
            </>
          ) : (
            <div className="p-4 rounded-xl border border-border bg-muted/40 space-y-2 text-xs text-muted-foreground">
              <p className="font-semibold text-foreground">
                {fallbackTitle} is currently unavailable.
              </p>
              <p className="leading-relaxed">
                This published document could not be loaded right now. You can also view it directly on the{" "}
                <Link href={pageHref} className="text-primary font-semibold hover:underline">
                  {fallbackTitle} page
                </Link>
                .
              </p>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-border flex items-center justify-between gap-3 bg-muted/20">
          <Link
            href={pageHref}
            className="min-h-[44px] inline-flex items-center text-xs font-semibold text-primary hover:underline"
          >
            Open full page
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function getSafeRedirectTarget(): string {
  if (typeof window === "undefined") return "/dashboard";
  const raw = new URLSearchParams(window.location.search).get("redirect") || "";
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
  if (raw.startsWith("/login") || raw.startsWith("/register") || raw.startsWith("/verify-email")) {
    return "/dashboard";
  }
  return raw;
}

export default function Register() {
  usePageSEO({
    title: "Create Account",
    description: "Create a free LinkCloud account to submit and manage verified community group listings.",
    canonicalPath: "/register",
    noIndex: true,
    noFollow: true,
  });
  const [fullName, setFullName] = useState("");
  const [dob, setDob] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);

  // Custom error states for duplicate check errors
  const [customEmailError, setCustomEmailError] = useState<string | null>(null);
  const [customPhoneError, setCustomPhoneError] = useState<string | null>(null);

  // Field touched state for inline errors
  const [touched, setTouched] = useState({
    fullName: false,
    dob: false,
    email: false,
    phone: false,
    password: false,
    confirmPassword: false,
    agreeTerms: false,
  });
  const [submitted, setSubmitted] = useState(false);
  const [legalModalSlug, setLegalModalSlug] = useState<"privacy" | "terms" | null>(null);

  const [loading, setLoading] = useState(false);
  const [, setLocation] = useLocation();
  const { user, isWebmaster, loading: authLoading } = useAuth();
  const { settings } = useSiteSettings();

  // Redirect if already logged in
  useEffect(() => {
    if (!authLoading && user) {
      if (isWebmaster) {
        setLocation("/webmaster/dashboard");
      } else if (user.emailVerified) {
        setLocation(getSafeRedirectTarget());
      } else {
        setLocation("/verify-email");
      }
    }
  }, [user, isWebmaster, authLoading, setLocation]);

  if (authLoading || user) {
    return null;
  }

  if (settings?.userRegistrationEnabled === false) {
    return (
      <div className="min-h-[85vh] flex items-center justify-center p-4 sm:p-6 bg-gradient-to-b from-background via-muted/20 to-background py-10">
        <div className="w-full max-w-md">
          <div className="bg-card/80 backdrop-blur-xl border border-border rounded-3xl p-6 sm:p-8 shadow-2xl relative overflow-hidden text-center space-y-4">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-500 mb-2">
              <Lock className="w-8 h-8" />
            </div>
            <h1 className="text-2xl font-bold">Registration Temporarily Paused</h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              New account registrations are currently paused by the webmaster for database review. Existing community members can still sign in to their dashboard.
            </p>
            <div className="pt-2">
              <Link
                href={getSafeRedirectTarget() !== "/dashboard" ? `/login?redirect=${encodeURIComponent(getSafeRedirectTarget())}` : "/login"}
                className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition inline-block"
              >
                Go to Sign In
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Real-time Validations
  const nameVal = validateFullName(fullName);
  const fullNameError = (touched.fullName || submitted) && !nameVal.valid ? nameVal.error : null;

  const dobVal = validateDob(dob);
  const dobError = (touched.dob || submitted) && !dobVal.valid ? dobVal.error : null;

  const emailVal = validateGmailAddress(email);
  const emailError = customEmailError || ((touched.email || submitted) && !emailVal.valid ? (emailVal.error || "Only Gmail addresses are allowed.") : null);

  const phoneVal = validateIndianMobile(phone);
  const phoneError = customPhoneError || ((touched.phone || submitted) && !phoneVal.valid ? (phoneVal.error || "Enter a valid Indian mobile number.") : null);

  const passVal = validatePasswordStrength(password, {
    email: email.trim(),
    displayName: nameVal.formatted,
    phone,
  });
  const passwordError = (touched.password || submitted) && !passVal.valid ? (passVal.error || "Password must contain uppercase, lowercase, number and special character.") : null;

  const confirmMatch = confirmPassword.length > 0 && confirmPassword === password;
  const confirmPasswordError = (touched.confirmPassword || submitted)
    ? (!confirmPassword ? "Please confirm your password." : (!confirmMatch ? "Passwords do not match." : null))
    : null;

  const termsError = (touched.agreeTerms || submitted) && !agreeTerms ? "You must accept Terms & Privacy Policy." : null;

  // Form Overall Validity
  const isFormValid =
    nameVal.valid &&
    dobVal.valid &&
    emailVal.valid &&
    phoneVal.valid &&
    passVal.valid &&
    confirmMatch &&
    agreeTerms;

  const handleBlur = (field: keyof typeof touched) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setTouched({
      fullName: true,
      dob: true,
      email: true,
      phone: true,
      password: true,
      confirmPassword: true,
      agreeTerms: true,
    });

    // STRICT GUARD: Do NOT create Firebase Auth user if ANY validation fails!
    if (!nameVal.valid) {
      toast.error(nameVal.error || "Full Name must contain at least 2 letters.");
      return;
    }
    if (!dobVal.valid) {
      toast.error(dobVal.error || "You must be at least 18 years old.");
      return;
    }
    if (!emailVal.valid) {
      toast.error(emailVal.error || "Only Gmail addresses are allowed.");
      return;
    }
    if (!phoneVal.valid) {
      toast.error(phoneVal.error || "Enter a valid Indian mobile number.");
      return;
    }
    if (!passVal.valid) {
      toast.error(passVal.error || "Password must contain uppercase, lowercase, number and special character.");
      return;
    }
    if (password !== confirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }
    if (!agreeTerms) {
      toast.error("You must accept Terms & Privacy Policy.");
      return;
    }

    setCustomEmailError(null);
    setCustomPhoneError(null);
    setLoading(true);
    try {
      await registerWithEmail({
        fullName: nameVal.formatted,
        dob,
        email: email.trim(),
        phone: phoneVal.formatted,
        password,
      });

      toast.success("Account created successfully! Verification link sent to your Gmail.");
      setLocation("/verify-email");
    } catch (error: any) {
      console.error("Registration error:", error);
      const friendlyMsg = formatAuthError(error, "Failed to create account. Please try again.");
      const lower = friendlyMsg.toLowerCase();
      if (lower.includes("mobile") || lower.includes("phone")) {
        setCustomPhoneError(friendlyMsg);
        toast.error(friendlyMsg);
      } else if (lower.includes("email") || lower.includes("registered") || lower.includes("gmail")) {
        setCustomEmailError(friendlyMsg);
        toast.error(friendlyMsg);
      } else {
        toast.error(friendlyMsg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center p-4 sm:p-6 bg-gradient-to-b from-background via-muted/20 to-background py-10">
      <div className="w-full max-w-xl">
        <div className="bg-card/80 backdrop-blur-xl border border-border rounded-3xl p-6 sm:p-8 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-primary via-blue-500 to-indigo-600" />

          {/* Header */}
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary/10 text-primary mb-4 shadow-inner">
              <Cloud className="w-9 h-9" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Create an Account</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Join LinkCloud to submit and manage your community listings
            </p>
          </div>

          <form onSubmit={handleRegister} className="space-y-5" noValidate>
            {/* Full Name & DOB */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Full Name */}
              <div className="space-y-1.5">
                <label
                  htmlFor="register-full-name"
                  className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1"
                >
                  Full Name *
                </label>
                <FullNameInput
                  id="register-full-name"
                  value={fullName}
                  onChange={setFullName}
                  onBlur={() => handleBlur("fullName")}
                  placeholder="Enter your full name"
                  error={fullNameError}
                  showSuccessCheck={Boolean(touched.fullName && nameVal.valid)}
                  showInlineError={false}
                />
                {fullNameError && (
                  <p className="text-xs text-destructive font-medium px-1 flex items-center gap-1.5 mt-1">
                    <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" /> {fullNameError}
                  </p>
                )}
              </div>

              {/* Date of Birth */}
              <div className="space-y-1.5">
                <label
                  htmlFor="register-dob"
                  className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1 flex justify-between"
                >
                  <span>Date of Birth *</span>
                  <span className="text-[10px] text-muted-foreground lowercase font-normal">(Min {MIN_ACCOUNT_AGE_YEARS} yrs)</span>
                </label>
                <div className="relative">
                  <Calendar className="absolute left-3.5 top-3.5 w-5 h-5 text-muted-foreground" />
                  <input
                    id="register-dob"
                    aria-label="Date of Birth"
                    type="date"
                    autoComplete="bday"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    onBlur={() => handleBlur("dob")}
                    className={`w-full min-h-[44px] pl-11 pr-4 py-2.5 bg-background/50 border rounded-xl text-sm focus:ring-2 outline-none transition ${
                      dobError
                        ? "border-destructive focus:ring-destructive"
                        : touched.dob && dobVal.valid
                        ? "border-emerald-500 focus:ring-emerald-500"
                        : "border-border focus:ring-primary"
                    }`}
                  />
                  {touched.dob && dobVal.valid && (
                    <CheckCircle2 className="absolute right-3.5 top-3.5 w-5 h-5 text-emerald-500" />
                  )}
                </div>
                {dobError && (
                  <p className="text-xs text-destructive font-medium px-1 flex items-center gap-1.5 mt-1">
                    <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" /> {dobError}
                  </p>
                )}
              </div>
            </div>

            {/* Gmail & Indian Mobile */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Gmail Address */}
              <div className="space-y-1.5">
                <label
                  htmlFor="register-email"
                  className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1 flex justify-between"
                >
                  <span>Gmail Address *</span>
                  <span className="text-[10px] text-primary font-medium">@gmail.com only</span>
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-3.5 w-5 h-5 text-muted-foreground" />
                  <input
                    id="register-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setCustomEmailError(null);
                    }}
                    onBlur={() => handleBlur("email")}
                    className={`w-full min-h-[44px] pl-11 pr-4 py-2.5 bg-background/50 border rounded-xl text-sm focus:ring-2 outline-none transition ${
                      emailError
                        ? "border-destructive focus:ring-destructive"
                        : touched.email && emailVal.valid
                        ? "border-emerald-500 focus:ring-emerald-500"
                        : "border-border focus:ring-primary"
                    }`}
                    placeholder="Enter your Gmail address"
                  />
                  {touched.email && emailVal.valid && (
                    <CheckCircle2 className="absolute right-3.5 top-3.5 w-5 h-5 text-emerald-500" />
                  )}
                </div>
                {emailError && (
                  <div className="text-xs text-destructive font-medium px-1 flex items-center justify-between gap-1.5 mt-1">
                    <span className="flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" /> {emailError}
                    </span>
                    {emailError.includes("registered") && (
                      <Link href="/login" className="text-primary hover:underline font-bold text-xs whitespace-nowrap">
                        Sign in →
                      </Link>
                    )}
                  </div>
                )}
              </div>

              {/* Mobile Number */}
              <div className="space-y-1.5">
                <label
                  htmlFor="register-phone"
                  className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1 flex justify-between"
                >
                  <span>Mobile Number *</span>
                  <span className="text-[10px] text-muted-foreground font-medium">10 Digits (India)</span>
                </label>
                <PhoneInput
                  id="register-phone"
                  required
                  value={phone}
                  onChange={(val) => {
                    setPhone(val);
                    setCustomPhoneError(null);
                  }}
                  onBlur={() => handleBlur("phone")}
                  showInlineError={false}
                  showSuccessCheck={Boolean(touched.phone && phoneVal.valid)}
                  error={phoneError}
                  placeholder="Enter 10-digit mobile number"
                />
                {phoneError && (
                  <div className="text-xs text-destructive font-medium px-1 flex items-center justify-between gap-1.5 mt-1">
                    <span className="flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" /> {phoneError}
                    </span>
                    {phoneError.includes("registered") && (
                      <Link href="/login" className="text-primary hover:underline font-bold text-xs whitespace-nowrap">
                        Sign in →
                      </Link>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Password & Confirm Password */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Password */}
              <div className="space-y-1.5">
                <label
                  htmlFor="register-password"
                  className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1"
                >
                  Password *
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3.5 w-5 h-5 text-muted-foreground" />
                  <input
                    id="register-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onBlur={() => handleBlur("password")}
                    className={`w-full min-h-[44px] pl-11 pr-12 py-2.5 bg-background/50 border rounded-xl text-sm focus:ring-2 outline-none transition ${
                      passwordError
                        ? "border-destructive focus:ring-destructive"
                        : touched.password && passVal.valid
                        ? "border-emerald-500 focus:ring-emerald-500"
                        : "border-border focus:ring-primary"
                    }`}
                    placeholder={`Min ${PASSWORD_MIN_LENGTH} characters`}
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                {passwordError && (
                  <p className="text-xs text-destructive font-medium px-1 flex items-center gap-1.5 mt-1">
                    <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" /> {passwordError}
                  </p>
                )}
              </div>

              {/* Confirm Password */}
              <div className="space-y-1.5">
                <label
                  htmlFor="register-confirm-password"
                  className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1"
                >
                  Confirm Password *
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3.5 w-5 h-5 text-muted-foreground" />
                  <input
                    id="register-confirm-password"
                    type={showConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    onBlur={() => handleBlur("confirmPassword")}
                    className={`w-full min-h-[44px] pl-11 pr-16 py-2.5 bg-background/50 border rounded-xl text-sm focus:ring-2 outline-none transition ${
                      confirmPasswordError
                        ? "border-destructive focus:ring-destructive"
                        : touched.confirmPassword && confirmMatch
                        ? "border-emerald-500 focus:ring-emerald-500"
                        : "border-border focus:ring-primary"
                    }`}
                    placeholder="Repeat password"
                  />
                  <div className="absolute right-0.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                    {touched.confirmPassword && confirmMatch && (
                      <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                    )}
                    <button
                      type="button"
                      aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>
                {confirmPasswordError && (
                  <p className="text-xs text-destructive font-medium px-1 flex items-center gap-1.5 mt-1">
                    <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" /> {confirmPasswordError}
                  </p>
                )}
              </div>
            </div>

            {/* Password Strength Visual Indicator */}
            {password && (
              <PasswordStrengthMeter
                password={password}
                className="bg-muted/30 p-3.5 rounded-xl border border-border"
              />
            )}

            {/* Terms & Privacy Checkbox */}
            <div className="pt-2 px-1 space-y-1">
              <label
                htmlFor="register-agree-terms"
                className="flex items-start gap-3 cursor-pointer text-xs font-medium text-muted-foreground select-none min-h-[44px] py-1"
              >
                <input
                  id="register-agree-terms"
                  type="checkbox"
                  checked={agreeTerms}
                  onChange={(e) => {
                    setAgreeTerms(e.target.checked);
                    setTouched((prev) => ({ ...prev, agreeTerms: true }));
                  }}
                  className="mt-1 w-4 h-4 rounded border-border text-primary focus:ring-primary shrink-0"
                />
                <span className="leading-relaxed">
                  I agree to the{" "}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setLegalModalSlug("privacy");
                    }}
                    className="text-primary font-semibold hover:underline inline-flex items-center min-h-[28px]"
                  >
                    Privacy Policy
                  </button>{" "}
                  and{" "}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setLegalModalSlug("terms");
                    }}
                    className="text-primary font-semibold hover:underline inline-flex items-center min-h-[28px]"
                  >
                    Terms &amp; Conditions
                  </button>{" "}
                  of LinkCloud.
                </span>
              </label>
              {termsError && (
                <p role="alert" className="text-xs text-destructive font-medium px-1 flex items-center gap-1.5 mt-1">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" /> {termsError}
                </p>
              )}
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={loading || !isFormValid}
              className="w-full min-h-[44px] py-3 px-4 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition-all flex items-center justify-center gap-2 shadow-lg shadow-primary/20 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Validating &amp; Creating Account...</span>
                </>
              ) : (
                <>
                  <span>Create Account</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            {/* Login Link */}
            <p className="text-center mt-6 text-sm text-muted-foreground">
              Already have an account?{" "}
              <Link
                href={getSafeRedirectTarget() !== "/dashboard" ? `/login?redirect=${encodeURIComponent(getSafeRedirectTarget())}` : "/login"}
                className="font-semibold text-primary hover:underline inline-flex items-center min-h-[44px]"
              >
                Sign In
              </Link>
            </p>
          </form>
        </div>
      </div>

      {legalModalSlug && (
        <LegalDocumentModal
          slug={legalModalSlug}
          onClose={() => setLegalModalSlug(null)}
        />
      )}
    </div>
  );
}
