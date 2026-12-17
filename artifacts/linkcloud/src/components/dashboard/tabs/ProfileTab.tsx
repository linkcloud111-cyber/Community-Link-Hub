import {
  User,
  Mail,
  Phone,
  Calendar,
  MapPin,
  CheckCircle2,
  ShieldAlert,
  Edit3,
  Globe,
  Sparkles,
  Camera,
  Copy,
  Check,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { UserProfile } from "@/lib/types";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { useAuth } from "@/contexts/AuthContext";
import { computeProfileCompletion } from "@/lib/auth-policy";
import { formatIndianMobileDisplay } from "@/lib/utils";
import { formatLocation } from "@/lib/location-utils";
import {
  EmailVerificationTooltip,
  EmailVerificationHelperText,
} from "@/components/dashboard/EmailVerificationHelper";

interface ProfileTabProps {
  profile: UserProfile | null;
  email: string | null;
  isEmailVerified: boolean;
  pendingEmail?: string | null;
  onEditProfile: () => void;
  onOpenEmailModal: () => void;
  onOpenPhoneModal: () => void;
  onCheckEmailStatus: () => void;
}

export function ProfileTab({
  profile,
  email,
  isEmailVerified,
  pendingEmail,
  onEditProfile,
  onOpenEmailModal,
  onOpenPhoneModal,
  onCheckEmailStatus,
}: ProfileTabProps) {
  const { settings } = useSiteSettings();
  const { isWebmaster } = useAuth();
  const canEditProfile = Boolean(isWebmaster || settings?.profileEditingEnabled !== false);
  const displayName = profile?.displayName || "User";
  const userEmail = profile?.email || email || "No email";
  const activePendingEmail = pendingEmail || profile?.pendingEmail;
  const userPhone = profile?.phone || "";
  const isPhoneVerified = Boolean(profile?.phoneVerified);
  const [copiedUid, setCopiedUid] = useState(false);
  const accountUid = profile?.accountUid || (profile?.uid ? `linkcloud${profile.uid.slice(0, 5)}` : "");
  const username = profile?.username ? String(profile.username).trim().toLowerCase() : "";
  const completion = computeProfileCompletion(profile ? { ...profile, email: userEmail, emailVerified: isEmailVerified } : null);

  const handleCopyAccountUid = async () => {
    if (!accountUid) return;
    try {
      await navigator.clipboard.writeText(accountUid);
      setCopiedUid(true);
      toast.success("Account ID copied");
      window.setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      toast.error("Unable to copy Account ID.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 flex items-center justify-center text-purple-600 dark:text-purple-400 flex-shrink-0">
            <User className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Profile Details</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Personal information, contact credentials, and verified demographic records
            </p>
          </div>
        </div>

        {canEditProfile ? (
          <button
            type="button"
            onClick={onEditProfile}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 transition shadow-sm self-start sm:self-auto"
          >
            <Edit3 className="w-4 h-4" />
            <span>Edit Profile</span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/50 self-start sm:self-auto">
            Profile editing paused by Webmaster
          </span>
        )}
      </div>

      {/* Profile Overview Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-6">
        {/* Avatar & Main Identity */}
        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 pb-6 border-b border-slate-100 dark:border-slate-800">
          <div className="relative group">
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-purple-100 dark:bg-purple-950 border-2 border-purple-200 dark:border-purple-800 overflow-hidden flex items-center justify-center font-bold text-2xl text-purple-700 dark:text-purple-300 shadow-sm flex-shrink-0">
              {profile?.photoURL ? (
                <img src={profile.photoURL} alt="" className="w-full h-full object-cover" />
              ) : (
                displayName.slice(0, 2).toUpperCase() || "US"
              )}
            </div>
            {canEditProfile && (
              <button
                type="button"
                onClick={onEditProfile}
                className="absolute -bottom-1 -right-1 min-w-[44px] min-h-[44px] flex items-center justify-center bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs shadow transition"
                title="Change Avatar"
                aria-label="Change Avatar"
              >
                <Camera className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="space-y-1.5 text-center sm:text-left flex-1">
            <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
              <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                {displayName}
              </h3>
              <span className="text-xs px-2.5 py-0.5 rounded-full font-bold bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 uppercase">
                {profile?.role || "USER"}
              </span>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl">
              {profile?.bio || "No bio added yet. Add a short bio to introduce yourself to communities."}
            </p>

            <div className="flex flex-col items-center sm:items-start gap-1.5 pt-1 text-xs text-slate-500 dark:text-slate-400">
              {username && (
                <div className="flex items-center gap-1.5 flex-wrap justify-center sm:justify-start">
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    Username: @{username}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    — also a sign-in ID
                  </span>
                </div>
              )}
              <div className="flex items-center gap-2 flex-wrap justify-center sm:justify-start">
                <span className="font-mono text-purple-600 dark:text-purple-400 font-semibold">
                  UID: {accountUid || "Pending"}
                </span>
                {accountUid && (
                  <button
                    type="button"
                    onClick={handleCopyAccountUid}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                    aria-label="Copy Account ID"
                  >
                    {copiedUid ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                        <span>Account ID copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                )}
              </div>
              <div className="w-full max-w-xs pt-1 space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-600 dark:text-slate-300">Profile completion</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    {completion.filled}/{completion.total} complete
                  </span>
                </div>
                <progress
                  value={completion.filled}
                  max={completion.total}
                  aria-label={`Profile completion ${completion.filled} of ${completion.total}`}
                  className="h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-slate-200 dark:[&::-webkit-progress-bar]:bg-slate-800 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-purple-600 [&::-moz-progress-bar]:bg-purple-600"
                />
              </div>
            </div>
          </div>
        </div>

        {/* 2-Column Info Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Email Verification Box */}
          <div id="lc_profile_email_box" className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/60 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Email Address
                </span>
                <EmailVerificationTooltip side="right" />
              </div>
              {activePendingEmail ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300">
                  <ShieldAlert className="w-3 h-3" /> Change Pending
                </span>
              ) : isEmailVerified ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" /> Verified
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300">
                  <ShieldAlert className="w-3 h-3" /> Not verified
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-white truncate max-w-[200px]">
                {userEmail}
              </span>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                {(!isEmailVerified || activePendingEmail) && (
                  <button
                    type="button"
                    onClick={onCheckEmailStatus}
                    className="min-h-[44px] px-2 text-xs font-bold text-amber-700 dark:text-amber-300 hover:underline inline-flex items-center"
                  >
                    Check Status
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenEmailModal}
                  className="min-h-[44px] px-2 text-xs font-bold text-purple-600 dark:text-purple-400 hover:underline inline-flex items-center"
                >
                  {activePendingEmail ? "View Request" : "Change Email"}
                </button>
              </div>
            </div>

            {activePendingEmail ? (
              <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 space-y-1">
                <p className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">
                  Verification link sent to: <span className="font-semibold text-slate-900 dark:text-white">{activePendingEmail}</span>
                </p>
                <p className="text-[10px] text-amber-700 dark:text-amber-400">
                  Click the link in Gmail and then click "Check Status" to complete the email change.
                </p>
              </div>
            ) : (
              <EmailVerificationHelperText variant="compact" />
            )}
          </div>

          {/* Mobile Verification Box */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/60 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Mobile Number
              </span>
              {isPhoneVerified ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" /> Verified
                </span>
              ) : userPhone ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300">
                  <ShieldAlert className="w-3 h-3" /> Not verified
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">Not verified</span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-white truncate max-w-[180px]">
                {userPhone ? formatIndianMobileDisplay(userPhone) : "No mobile number linked"}
              </span>
              <button
                type="button"
                onClick={onOpenPhoneModal}
                className="min-h-[44px] px-2 text-xs font-bold text-purple-600 dark:text-purple-400 hover:underline inline-flex items-center flex-shrink-0"
              >
                {userPhone ? "Update Mobile" : "+ Link Mobile"}
              </button>
            </div>
          </div>

          {/* Date of Birth */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/60 space-y-1">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
              Date of Birth
            </span>
            <span className="text-sm font-semibold text-slate-900 dark:text-white">
              {profile?.dob || "Not provided"}
            </span>
          </div>

          {/* Location Details */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/60 space-y-1">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
              Location (State / District / City)
            </span>
            <span className="text-sm font-semibold text-slate-900 dark:text-white">
              {formatLocation(
                { city: profile?.city, district: profile?.district, state: profile?.state },
                { includeCountry: true, countryFallback: "India", fallback: "India" }
              )}
            </span>
          </div>
        </div>

        {/* Address */}
        {profile?.address && (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/60 space-y-1">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
              Full Residential Address
            </span>
            <p className="text-xs text-slate-800 dark:text-slate-200">{profile.address}</p>
          </div>
        )}
      </div>
    </div>
  );
}
