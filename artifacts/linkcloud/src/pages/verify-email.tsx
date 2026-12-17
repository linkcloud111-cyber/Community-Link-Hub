import React, { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/contexts/AuthContext";
import { auth, db } from "@/lib/firebase";
import { doc, updateDoc } from "firebase/firestore";
import { resendVerificationEmail, signOut } from "@/lib/auth";
import {
  FIREBASE_NATIVE_LINK_VALIDITY_TEXT,
  RESEND_COOLDOWN_SEC,
  UNVERIFIED_VERIFY_NOTICE,
} from "@/lib/auth-policy";
import { upsertUserProfile } from "@/lib/firestore";
import { usePageSEO } from "@/lib/page-meta";
import { toast } from "sonner";
import {
  Mail,
  RefreshCw,
  LogOut,
  Send,
  Loader2,
  AlertCircle,
} from "lucide-react";

export default function VerifyEmailPage() {
  usePageSEO({
    title: "Verify Email Address",
    description: "Verify your LinkCloud account email address.",
    canonicalPath: "/verify-email",
    noIndex: true,
    noFollow: true,
  });
  const { user, profile, isWebmaster, refreshProfile, loading: authLoading } = useAuth();
  const [, setLocation] = useLocation();

  const [resending, setResending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  // 1. Unconditionally forward any action link (?oobCode=, ?token=, ?reqId=, or action mode) to /acctmgmt
  useEffect(() => {
    if (typeof window === "undefined") return;
    const urlParams = new URLSearchParams(window.location.search);
    const oobCode = urlParams.get("oobCode");
    const mode = urlParams.get("mode");
    const token = urlParams.get("token");
    const reqId = urlParams.get("reqId");

    if (
      oobCode ||
      token ||
      reqId ||
      mode === "verifyAndChangeEmail" ||
      mode === "verifyEmail" ||
      mode === "resetPassword" ||
      mode === "recoverEmail"
    ) {
      setLocation(`/acctmgmt${window.location.search}`);
    }
  }, [setLocation]);

  // 2. Redirect logic for standard verify-email view (when no action params are present)
  useEffect(() => {
    if (authLoading) return;

    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get("oobCode") || urlParams.get("token") || urlParams.get("reqId")) {
        return;
      }
    }

    const activeAuthUser = user || auth.currentUser;
    const isGoogleAccount = Boolean(
      activeAuthUser?.providerData?.some((p) => p.providerId === "google.com")
    );
    const isPhoneOtpAccount = Boolean(
      !activeAuthUser?.email &&
        !profile?.email &&
        (profile?.phoneVerified || activeAuthUser?.phoneNumber)
    );

    const isVerified = Boolean(
      user?.emailVerified ||
      auth.currentUser?.emailVerified ||
      profile?.emailVerified ||
      isGoogleAccount ||
      isPhoneOtpAccount ||
      isWebmaster
    );

    if (!user && !auth.currentUser) {
      setLocation("/login");
    } else if (isVerified) {
      setLocation(isWebmaster ? "/webmaster/dashboard" : "/dashboard?tab=profile");
    }
  }, [user, profile, isWebmaster, authLoading, setLocation]);

  // 3. Cooldown timer effect
  useEffect(() => {
    if (cooldown <= 0) return;
    const interval = setInterval(() => {
      setCooldown((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [cooldown]);

  if (authLoading || (!user && !auth.currentUser)) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // Handle Resend Verification Email
  const handleResend = async () => {
    const targetUser = user || auth.currentUser;
    if (cooldown > 0 || resending || !targetUser) return;
    setResending(true);
    try {
      await resendVerificationEmail(targetUser);
      setCooldown(RESEND_COOLDOWN_SEC);
      toast.success(`Verification email sent to ${targetUser.email}! Please check your inbox and spam folder.`);
    } catch (err: any) {
      console.error(err);
      toast.error(err.message || "Failed to send verification email. Please try again later.");
    } finally {
      setResending(false);
    }
  };

  // Handle Refresh Verification Status
  const handleRefreshVerification = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        toast.error("Session not found. Please log in again.");
        setLocation("/login");
        return;
      }

      // 1. Firebase se latest user state reload karein
      await currentUser.reload();

      // 2. Check karein ki email verified hai ya nahi
      if (currentUser.emailVerified) {
        // Firestore database ko update karein
        try {
          await updateDoc(doc(db, "users", currentUser.uid), {
            emailVerified: true,
            status: "active",
            updatedAt: new Date(),
          });
        } catch (dbErr) {
          console.warn("Notice: updateDoc in handleRefreshVerification:", dbErr);
          await upsertUserProfile(currentUser.uid, {
            emailVerified: true,
            status: "active",
          }).catch(() => {});
        }

        try {
          const idToken = await currentUser.getIdToken(true);
          if (idToken) {
            await fetch("/api/auth/security-event", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({ action: "registration_verified" }),
            }).catch(() => {});
          }
        } catch {}

        await refreshProfile();
        toast.success("Email verified successfully!");

        // 3. Seedha Dashboard Profile page par bhej dein (No Login Page)
        setLocation(isWebmaster ? "/webmaster/dashboard" : "/dashboard?tab=profile");
      } else {
        toast.info("Email not verified yet. Please check your inbox or spam folder.");
      }
    } catch (error: any) {
      console.error("Error refreshing verification status:", error);
      toast.error("Something went wrong. Please try again.");
    } finally {
      setChecking(false);
    }
  };

  const handleRefreshStatus = handleRefreshVerification;

  // Handle Logout
  const handleLogout = async () => {
    try {
      await signOut();
      toast.success("Logged out successfully.");
      setLocation("/login");
    } catch (err: any) {
      toast.error(err.message || "Failed to logout.");
    }
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center p-4 sm:p-6 bg-gradient-to-b from-background via-muted/20 to-background py-12">
      <div className="w-full max-w-lg">
        <div className="bg-card/90 backdrop-blur-xl border border-border rounded-3xl p-6 sm:p-10 shadow-2xl relative overflow-hidden text-center">
          <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-amber-500 via-orange-500 to-red-500" />

          {/* Icon */}
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-3xl bg-amber-500/10 text-amber-500 mb-6 shadow-inner relative">
            <Mail className="w-10 h-10" />
            <div className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-amber-500 text-white flex items-center justify-center text-xs font-extrabold shadow-sm">
              !
            </div>
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight mb-2">
            Verify your email
          </h1>
          <p className="text-sm text-muted-foreground max-w-md mx-auto mb-6">
            We sent a link to{" "}
            <strong className="text-foreground font-semibold break-all">
              {user?.email || profile?.email || "your email address"}
            </strong>
            . Your dashboard unlocks after you confirm it.
          </p>

          {/* 3-Step Tracker */}
          <ol className="grid grid-cols-3 gap-2 text-left mb-6" aria-label="Verification steps">
            <li className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              1. Account created
            </li>
            <li className="rounded-xl bg-primary/10 border border-primary/30 p-2.5 text-[11px] font-semibold text-primary">
              2. Open the link in your email
            </li>
            <li className="rounded-xl bg-muted/60 border border-border p-2.5 text-[11px] font-medium text-muted-foreground">
              3. Tap Refresh verification status
            </li>
          </ol>

          {/* Check Your Inbox Banner */}
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 sm:p-5 text-left mb-8 space-y-2">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-bold text-sm">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <span>Check your inbox</span>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Open the email and click the verification link to unlock full access to LinkCloud. This link is{" "}
              <strong className="text-foreground font-semibold">{FIREBASE_NATIVE_LINK_VALIDITY_TEXT}</strong>.
            </p>
            <p className="text-xs text-amber-800 dark:text-amber-300 font-medium leading-relaxed">
              {UNVERIFIED_VERIFY_NOTICE}
            </p>
            <p className="text-[11px] text-muted-foreground/80 italic pt-1">
              Didn&apos;t find it? Make sure to check your spam or junk folder. Verified accounts are never removed.
            </p>
          </div>

          {/* Action Buttons */}
          <div className="space-y-3">
            <button
              type="button"
              onClick={handleRefreshStatus}
              disabled={checking}
              className="w-full min-h-[44px] py-3.5 px-6 rounded-xl bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition shadow-lg shadow-primary/20 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {checking ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Checking Status...
                </>
              ) : (
                <>
                  <RefreshCw className="w-4 h-4" /> Refresh Verification Status
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleResend}
              disabled={resending || cooldown > 0}
              className="w-full min-h-[44px] py-3.5 px-6 rounded-xl bg-secondary text-secondary-foreground font-semibold text-sm hover:bg-secondary/80 transition border border-border flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {resending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Sending Email...
                </>
              ) : cooldown > 0 ? (
                <>
                  <Send className="w-4 h-4" /> Resend in {cooldown}s
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" /> Resend Verification Email
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full min-h-[44px] py-3 px-6 rounded-xl bg-background border border-border text-muted-foreground hover:text-foreground hover:bg-muted/50 font-medium text-xs transition flex items-center justify-center gap-2"
            >
              <LogOut className="w-3.5 h-3.5" /> Logout & Sign in with another account
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
