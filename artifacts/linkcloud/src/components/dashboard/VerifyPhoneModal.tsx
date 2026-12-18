import { useState, useEffect } from "react";
import { Phone, X, Loader2, ArrowLeft, RotateCw, Clock, Eye, EyeOff, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { EmailAuthProvider, reauthenticateWithCredential, type User, type ConfirmationResult } from "firebase/auth";
import { auth } from "@/lib/firebase";
import type { UserProfile } from "@/lib/types";
import { validateNewMobile, cleanMobileInput, formatIndianMobileDisplay } from "@/lib/utils";
import { sendPhoneLinkOTP, linkMobileWithOTP } from "@/lib/auth";
import { syncUserPhoneBackend } from "@/lib/firestore";
import { PhoneInput } from "@/components/ui/phone-input";
import { useScrollLock } from "@/lib/scroll-lock";
import {
  MS_PER_SECOND,
  OTP_LENGTH,
  OTP_TTL_MS,
  RESEND_COOLDOWN_SEC,
  formatDurationMmSs,
} from "@/lib/auth-policy";

interface VerifyPhoneModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  profile: UserProfile | null;
  onSuccess?: () => Promise<void> | void;
}

type FieldStatus = "neutral" | "valid" | "invalid";

export function VerifyPhoneModal({
  isOpen,
  onClose,
  user,
  profile,
  onSuccess,
}: VerifyPhoneModalProps) {
  useScrollLock(isOpen);
  const currentPhone = profile?.phone || user?.phoneNumber || "";
  const activeAuthUser = user || auth.currentUser;
  const isPasswordUser = Boolean(
    activeAuthUser?.providerData?.some((p) => p.providerId === "password") &&
      activeAuthUser?.email
  );
  const otpTotalSeconds = Math.floor(OTP_TTL_MS / MS_PER_SECOND);

  // Step 1 states (Inputs start completely EMPTY on open)
  const [phone, setPhone] = useState("");
  const [confirmPhone, setConfirmPhone] = useState("");
  const [touchedPhone, setTouchedPhone] = useState(false);
  const [touchedConfirm, setTouchedConfirm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Step 2 states
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [otpExpiresIn, setOtpExpiresIn] = useState(0);

  // Loading state
  const [loading, setLoading] = useState(false);

  // Reset all state when modal opens or closes
  useEffect(() => {
    const reset = () => {
      setPhone("");
      setConfirmPhone("");
      setTouchedPhone(false);
      setTouchedConfirm(false);
      setCurrentPassword("");
      setShowCurrentPassword(false);
      setPasswordError(null);
      setOtpSent(false);
      setOtpCode("");
      setConfirmationResult(null);
      setCooldown(0);
      setOtpExpiresIn(0);
      setLoading(false);
    };
    if (isOpen) {
      reset();
    }
    return reset;
  }, [isOpen]);

  // Cooldown countdown timer (strictly 60 seconds)
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, MS_PER_SECOND);
    return () => clearInterval(timer);
  }, [cooldown]);

  // OTP expiration countdown timer (5 minutes)
  useEffect(() => {
    if (!otpSent || otpExpiresIn <= 0) return;
    const timer = setInterval(() => {
      setOtpExpiresIn((prev) => (prev > 0 ? prev - 1 : 0));
    }, MS_PER_SECOND);
    return () => clearInterval(timer);
  }, [otpSent, otpExpiresIn]);

  if (!isOpen) return null;

  // Real-time Validations
  const phoneCheck = validateNewMobile(phone, currentPhone);

  let phoneStatus: FieldStatus = "neutral";
  let phoneError: string | null = null;
  if (touchedPhone || phone.length > 0) {
    if (!phone.trim()) {
      phoneStatus = "invalid";
      phoneError = "Mobile number is required.";
    } else if (!phoneCheck.valid) {
      phoneStatus = "invalid";
      phoneError = phoneCheck.error || "Please enter a valid 10-digit Indian mobile number.";
    } else {
      phoneStatus = "valid";
    }
  }

  let confirmStatus: FieldStatus = "neutral";
  let confirmError: string | null = null;
  if (touchedConfirm || confirmPhone.length > 0) {
    if (!confirmPhone.trim()) {
      confirmStatus = "invalid";
      confirmError = "Please confirm your mobile number.";
    } else if (cleanMobileInput(confirmPhone) !== cleanMobileInput(phone)) {
      confirmStatus = "invalid";
      confirmError = "Mobile numbers do not match.";
    } else if (phoneStatus === "valid") {
      confirmStatus = "valid";
    } else {
      confirmStatus = "neutral";
    }
  }

  const isStep1Valid =
    phoneStatus === "valid" &&
    confirmStatus === "valid" &&
    (!isPasswordUser || currentPassword.length > 0) &&
    !loading;

  const handleClose = () => {
    if (loading) return;
    setPhone("");
    setConfirmPhone("");
    setTouchedPhone(false);
    setTouchedConfirm(false);
    setCurrentPassword("");
    setShowCurrentPassword(false);
    setPasswordError(null);
    setOtpSent(false);
    setOtpCode("");
    setConfirmationResult(null);
    setCooldown(0);
    setOtpExpiresIn(0);
    onClose();
  };

  // Handle Send OTP
  const handleSendOTP = async (e: React.FormEvent) => {
    e.preventDefault();

    setTouchedPhone(true);
    setTouchedConfirm(true);
    setPasswordError(null);

    const check = validateNewMobile(phone, currentPhone);
    if (!check.valid) {
      toast.error("Invalid mobile number. Please check and try again.");
      return;
    }

    if (cleanMobileInput(confirmPhone) !== cleanMobileInput(phone)) {
      toast.error("Mobile numbers do not match.");
      return;
    }

    if (isPasswordUser && !currentPassword) {
      setPasswordError("Please enter your current password to continue.");
      return;
    }

    setLoading(true);
    try {
      if (isPasswordUser && activeAuthUser?.email) {
        const credential = EmailAuthProvider.credential(
          activeAuthUser.email,
          currentPassword
        );
        await reauthenticateWithCredential(activeAuthUser, credential);
      }

      const res = await sendPhoneLinkOTP(check.formatted, "phone-modal-recaptcha");
      setConfirmationResult(res);
      setCurrentPassword("");
      setShowCurrentPassword(false);
      setPasswordError(null);
      setOtpCode("");
      setOtpSent(true);
      setCooldown(RESEND_COOLDOWN_SEC);
      setOtpExpiresIn(otpTotalSeconds);
      toast.success(`OTP sent to ${formatIndianMobileDisplay(check.formatted)}`);
    } catch (err: any) {
      const code = err?.code || "";
      if (
        code === "auth/wrong-password" ||
        code === "auth/invalid-credential" ||
        code === "auth/invalid-login-credentials"
      ) {
        setPasswordError("Incorrect current password. Please try again.");
        toast.error("Incorrect current password.");
      } else if (code === "auth/too-many-requests") {
        toast.error("Too many attempts. Please wait a few minutes and try again.");
      } else {
        toast.error(err?.message || "Invalid mobile number. Please check and try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  // Handle Resend OTP
  const handleResendOTP = async () => {
    if (cooldown > 0 || loading) return;
    const check = validateNewMobile(phone, currentPhone);
    if (!check.valid) return;

    setLoading(true);
    try {
      const res = await sendPhoneLinkOTP(check.formatted, "phone-modal-recaptcha");
      setConfirmationResult(res);
      setOtpCode("");
      setCooldown(RESEND_COOLDOWN_SEC);
      setOtpExpiresIn(otpTotalSeconds);
      toast.success(`New OTP code sent to ${formatIndianMobileDisplay(check.formatted)}`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to resend OTP code.");
    } finally {
      setLoading(false);
    }
  };

  // Handle Verify OTP
  const handleVerifyOTP = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmationResult || otpExpiresIn <= 0) {
      toast.error("OTP expired. Please request a new code.");
      return;
    }
    if (!otpCode || otpCode.trim().length < OTP_LENGTH) {
      toast.error("Invalid OTP. Please try again.");
      return;
    }

    setLoading(true);
    try {
      const linkedUser = await linkMobileWithOTP(confirmationResult, otpCode.trim());
      const targetUid = linkedUser?.uid || user?.uid;
      if (targetUid) {
        const check = validateNewMobile(phone, currentPhone);
        const formattedSaved = check.formatted;
        await syncUserPhoneBackend(formattedSaved);
      }

      if (onSuccess) {
        await onSuccess();
      }

      // Single success toast
      toast.success("Mobile number verified and linked successfully!");
      handleClose();
    } catch (err: any) {
      const code = err?.code || "";
      if (code === "auth/credential-already-in-use" || code === "auth/phone-number-already-exists") {
        toast.error("This mobile number is already linked to another LinkCloud account.");
      } else if (code === "auth/requires-recent-login") {
        toast.error("For your security, please sign out and sign in again before changing your linked mobile number.");
      } else if (code === "auth/code-expired") {
        toast.error("OTP code expired. Please resend a new code.");
      } else if (code === "auth/invalid-verification-code") {
        toast.error("Incorrect 6-digit OTP code. Please check and try again.");
      } else {
        toast.error(err?.message || "Invalid OTP. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4 overflow-hidden overscroll-contain">
      {/* Invisible reCAPTCHA container for Phone Auth */}
      <div id="phone-modal-recaptcha"></div>

      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm transition-opacity"
        onClick={handleClose}
      />

      {/* Modal Container */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="lc_verify_phone_title"
        className="relative w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl z-10 p-5 sm:p-6 space-y-4 lc-modal-panel-h overflow-y-auto overscroll-contain animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-purple-50 dark:bg-purple-950/70 flex items-center justify-center text-purple-600 dark:text-purple-400 flex-shrink-0">
              <Phone className="w-4 h-4" />
            </div>
            <div>
              <h3 id="lc_verify_phone_title" className="text-base font-bold text-slate-900 dark:text-white">
                Verify Indian Mobile
              </h3>
              <p className="text-xs text-slate-500">10-digit number (+91)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={loading}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Current Mobile Reference Box */}
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/60 space-y-0.5">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
            Current Mobile:
          </span>
          <span className="text-xs font-bold text-slate-900 dark:text-white">
            {currentPhone ? formatIndianMobileDisplay(currentPhone) : "No mobile number linked"}
          </span>
        </div>

        {/* Step 1: Input Mobile Number */}
        {!otpSent ? (
          <form onSubmit={handleSendOTP} autoComplete="off" className="space-y-4">
            {/* Field 1: Mobile Number with fixed +91 prefix */}
            <div className="space-y-1">
              <label
                htmlFor="lc_target_new_phone"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                Mobile Number <span className="text-rose-500">*</span>
              </label>
              <PhoneInput
                id="lc_target_new_phone"
                name="lc_target_new_phone"
                required
                value={phone}
                onChange={(val) => {
                  setPhone(val);
                  if (!touchedPhone) setTouchedPhone(true);
                }}
                onBlur={() => setTouchedPhone(true)}
                error={phoneStatus === "invalid" ? phoneError : null}
                showSuccessCheck={phoneStatus === "valid"}
                showInlineError={true}
                placeholder="Enter 10-digit mobile number"
              />
            </div>

            {/* Field 2: Confirm Mobile Number with fixed +91 prefix */}
            <div className="space-y-1">
              <label
                htmlFor="lc_target_confirm_phone"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                Confirm Mobile Number <span className="text-rose-500">*</span>
              </label>
              <PhoneInput
                id="lc_target_confirm_phone"
                name="lc_target_confirm_phone"
                required
                value={confirmPhone}
                onChange={(val) => {
                  setConfirmPhone(val);
                  if (!touchedConfirm) setTouchedConfirm(true);
                }}
                onBlur={() => setTouchedConfirm(true)}
                error={confirmStatus === "invalid" ? confirmError : null}
                showSuccessCheck={confirmStatus === "valid"}
                showInlineError={true}
                placeholder="Re-enter 10-digit mobile number"
              />
            </div>

            {/* Field 3: Current password (password-linked accounts) */}
            {isPasswordUser && (
              <div className="space-y-1">
                <label
                  htmlFor="lc_phone_current_password"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  Current password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    id="lc_phone_current_password"
                    type={showCurrentPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value);
                      if (passwordError) setPasswordError(null);
                    }}
                    placeholder="Enter your current password"
                    aria-invalid={Boolean(passwordError)}
                    aria-describedby={passwordError ? "lc_phone_password_error" : undefined}
                    className={`w-full min-h-[44px] pl-3.5 pr-12 py-2.5 rounded-xl text-sm border bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                      passwordError
                        ? "border-rose-500 focus:ring-rose-500"
                        : "border-slate-200 dark:border-slate-700 focus:ring-purple-600"
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword((prev) => !prev)}
                    className="absolute right-0 top-0 min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-lg"
                    aria-label={showCurrentPassword ? "Hide current password" : "Show current password"}
                  >
                    {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {passwordError && (
                  <p
                    id="lc_phone_password_error"
                    role="alert"
                    className="text-[11px] font-medium text-rose-600 dark:text-rose-400 flex items-center gap-1"
                  >
                    <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
                    <span>{passwordError}</span>
                  </p>
                )}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={loading}
                onClick={handleClose}
                className="min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={!isStep1Valid || loading}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed transition shadow-sm"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Sending OTP...</span>
                  </>
                ) : (
                  <span>Send OTP Code</span>
                )}
              </button>
            </div>
          </form>
        ) : (
          /* Step 2: Input 6-digit OTP */
          <form onSubmit={handleVerifyOTP} className="space-y-4">
            <div className="p-3 rounded-xl bg-purple-50/70 dark:bg-purple-950/40 border border-purple-200/70 dark:border-purple-800/50 space-y-2 text-xs text-purple-900 dark:text-purple-200">
              <div className="flex items-center justify-between gap-2">
                <span>
                  Enter the {OTP_LENGTH}-digit code sent via SMS to{" "}
                  <span className="font-bold">{formatIndianMobileDisplay(phone)}</span>
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[11px] font-bold flex-shrink-0 ${
                    otpExpiresIn <= 0
                      ? "bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300"
                      : "bg-purple-100 dark:bg-purple-900 text-purple-800 dark:text-purple-200"
                  }`}
                >
                  <Clock className="w-3 h-3" />
                  {otpExpiresIn <= 0 ? "Expired" : `Expires in ${formatDurationMmSs(otpExpiresIn)}`}
                </span>
              </div>
              <progress
                value={Math.max(0, otpExpiresIn)}
                max={otpTotalSeconds}
                aria-label="OTP code time remaining"
                className="w-full h-1.5 rounded-full overflow-hidden accent-purple-600 [&::-webkit-progress-bar]:bg-purple-200/70 dark:[&::-webkit-progress-bar]:bg-purple-900/60 [&::-webkit-progress-value]:bg-purple-600 [&::-moz-progress-bar]:bg-purple-600"
              />
              <p className="text-[11px] text-purple-700 dark:text-purple-300">
                Keep this window open until verification completes.
              </p>
            </div>

            {otpExpiresIn <= 0 && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-800 dark:text-rose-200 flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
                <span>This verification code has expired. Tap Resend code to request a new one.</span>
              </div>
            )}

            <div className="space-y-1">
              <label
                htmlFor="lc_phone_otp_input"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                {OTP_LENGTH}-Digit OTP Code <span className="text-rose-500">*</span>
              </label>
              <input
                id="lc_phone_otp_input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={OTP_LENGTH}
                required
                autoFocus
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH))}
                placeholder="123456"
                className="w-full min-h-[48px] px-3.5 py-3 rounded-xl text-center font-mono tracking-widest text-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:ring-2 focus:ring-purple-600 focus:outline-none"
              />
            </div>

            {/* Resend code with 60s cooldown */}
            <div className="flex items-center justify-between text-xs px-1">
              <span className="text-slate-500">Didn't receive code?</span>
              {cooldown > 0 ? (
                <span className="text-slate-400 font-medium">
                  Resend in <span className="font-bold text-purple-600 dark:text-purple-400">{cooldown}s</span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleResendOTP}
                  className="min-h-[44px] px-2 inline-flex items-center gap-1 font-bold text-purple-600 hover:text-purple-700 dark:text-purple-400 dark:hover:text-purple-300 transition"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Resend code</span>
                </button>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtpCode("");
                    setOtpExpiresIn(0);
                    setConfirmationResult(null);
                  }}
                  disabled={loading}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={loading}
                  className="min-h-[44px] inline-flex items-center justify-center px-3.5 py-2.5 rounded-xl text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-800 transition"
                >
                  Cancel request
                </button>
              </div>

              <button
                type="submit"
                disabled={loading || otpExpiresIn <= 0 || otpCode.trim().length < OTP_LENGTH}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition shadow-sm"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <span>Verify & Link Number</span>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
