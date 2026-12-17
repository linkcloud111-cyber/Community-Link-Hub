import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Clock,
  ShieldCheck,
  CheckCircle2,
  User,
  Layers,
  Loader2,
  AlertCircle,
  Monitor,
  RefreshCw,
} from "lucide-react";
import { auth } from "@/lib/firebase";
import type { UserProfile, Group, Notification } from "@/lib/types";

interface SecurityActivityItem {
  id: string;
  event: string;
  method?: string;
  outcome?: string;
  deviceName?: string;
  browserName?: string;
  timestamp?: string;
  timestampIso?: string;
}

const SECURITY_EVENT_LABELS: Record<string, string> = {
  LOGIN_SUCCESS: "Signed In",
  LOGIN_FAILED: "Failed Sign-In Attempt",
  LOGIN_LOCKED: "Sign-In Temporarily Locked",
  LOGOUT: "Signed Out",
  REGISTER_SUCCESS: "Account Registered",
  PASSWORD_CHANGED: "Password Changed",
  PASSWORD_RESET_REQUESTED: "Password Reset Requested",
  PASSWORD_RESET_COMPLETED: "Password Reset Completed",
  ACCTMGMT_PASSWORD_RESET_COMPLETED: "Password Reset",
  ACCTMGMT_EMAIL_VERIFIED: "Email Verified",
  EMAIL_VERIFIED: "Email Verified",
  EMAIL_CHANGE_REQUESTED: "Email Change Requested",
  EMAIL_CHANGED: "Email Address Updated",
  EMAIL_CHANGE_CANCELLED: "Email Change Cancelled",
  PHONE_UPDATED: "Mobile Number Updated",
  PHONE_VERIFIED: "Mobile Number Verified",
  USERNAME_REISSUED: "Username Reissued",
  ACCOUNT_SUSPENDED: "Account Suspended",
  ACCOUNT_UNSUSPENDED: "Account Reactivated",
  ACCOUNT_BANNED: "Account Banned",
  ACCOUNT_UNBANNED: "Account Unbanned",
  DELETION_REQUESTED: "Deletion Requested",
  DELETION_REJECTED: "Deletion Request Rejected",
  DELETION_CANCELLED: "Deletion Request Cancelled",
};

function formatSecurityEventLabel(event: string): string {
  const key = String(event || "").trim().toUpperCase();
  if (!key) return "Security Event";
  if (SECURITY_EVENT_LABELS[key]) return SECURITY_EVENT_LABELS[key];
  return key
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

interface ActivityTabProps {
  profile: UserProfile | null;
  groups: Group[];
  notifications: Notification[];
}

export function ActivityTab({ profile, groups, notifications }: ActivityTabProps) {
  const [securityItems, setSecurityItems] = useState<SecurityActivityItem[]>([]);
  const [securityLoading, setSecurityLoading] = useState<boolean>(true);
  const [securityError, setSecurityError] = useState<string | null>(null);

  const loadSecurityActivity = useCallback(async (isCancelled?: () => boolean) => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      if (!isCancelled?.()) {
        setSecurityItems([]);
        setSecurityError(null);
        setSecurityLoading(false);
      }
      return;
    }

    if (!isCancelled?.()) {
      setSecurityLoading(true);
      setSecurityError(null);
    }

    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch("/api/auth/activity", {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.success) {
        throw new Error(payload?.error || "Unable to load security activity.");
      }
      if (!isCancelled?.()) {
        setSecurityItems(Array.isArray(payload.items) ? payload.items : []);
      }
    } catch (err: any) {
      if (!isCancelled?.()) {
        setSecurityError(err?.message || "Unable to load security activity right now.");
      }
    } finally {
      if (!isCancelled?.()) {
        setSecurityLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadSecurityActivity(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadSecurityActivity, profile?.uid]);
  const formatDate = (timestamp: any) => {
    if (!timestamp) return "Recent";
    try {
      const d =
        timestamp.toDate?.() ||
        (timestamp.seconds ? new Date(timestamp.seconds * 1000) : new Date(timestamp));
      return new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(d);
    } catch {
      return "Recent";
    }
  };

  // Build events
  const events = [];

  if (profile?.createdAt) {
    events.push({
      id: "account-created",
      title: "Account Created & Registered",
      desc: `Joined LinkCloud with permanent identifier ${profile.accountUid || "UID"}`,
      time: profile.createdAt,
      icon: User,
      color: "text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/60",
    });
  }

  if (profile?.emailVerified) {
    events.push({
      id: "email-verified",
      title: "Email Address Verified",
      desc: `Primary authentication email (${profile.email}) successfully verified`,
      time: profile.updatedAt || profile.createdAt,
      icon: ShieldCheck,
      color: "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60",
    });
  }

  if (profile?.phoneVerified) {
    events.push({
      id: "phone-verified",
      title: "Mobile Number Verified via OTP",
      desc: `Secure 2FA contact verified (${profile.phone})`,
      time: profile.updatedAt || profile.createdAt,
      icon: CheckCircle2,
      color: "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60",
    });
  }

  groups.slice(0, 5).forEach((grp) => {
    events.push({
      id: `group-${grp.id}`,
      title: `Submitted Group "${grp.name}"`,
      desc: `Platform: ${grp.platform} • Status: ${grp.status.toUpperCase()}`,
      time: grp.createdAt,
      icon: Layers,
      color: "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60",
    });
  });

  notifications.slice(0, 5).forEach((notif) => {
    events.push({
      id: `notif-${notif.id}`,
      title: notif.title || "Account Notification",
      desc: notif.message || "Recent system or moderation update",
      time: notif.createdAt,
      icon: Clock,
      color: "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60",
    });
  });

  const toMillis = (ts: any) => {
    if (!ts) return 0;
    if (typeof ts?.toMillis === "function") return ts.toMillis();
    if (typeof ts?.seconds === "number") return ts.seconds * 1000;
    const parsed = new Date(ts).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
  };
  events.sort((a, b) => toMillis(b.time) - toMillis(a.time));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 flex items-center justify-center text-purple-600 dark:text-purple-400 flex-shrink-0">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">My Account Activity</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Audit log of logins, profile modifications, group submissions, and security milestones
            </p>
          </div>
        </div>
      </div>

      {/* Recent Security & Sign-In Activity (Server Log) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-purple-50 dark:bg-purple-950/60 flex items-center justify-center text-purple-600 dark:text-purple-400 flex-shrink-0">
              <Monitor className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Recent Security &amp; Sign-In Activity
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Latest server-recorded sign-ins and account security actions
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={securityLoading}
            onClick={() => void loadSecurityActivity()}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 disabled:opacity-50 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${securityLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>

        {securityLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500 dark:text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-purple-600" />
            <span>Loading security activity...</span>
          </div>
        ) : securityError ? (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
            <span>{securityError}</span>
          </div>
        ) : securityItems.length === 0 ? (
          <div className="text-center py-6 text-xs text-slate-500 dark:text-slate-400">
            No sign-in or security events recorded yet.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            {securityItems.map((item) => {
              const outcomeLower = String(item.outcome || "").toLowerCase();
              const isFailure = outcomeLower === "failure" || outcomeLower === "failed" || outcomeLower === "denied" || outcomeLower === "blocked";
              const isSuccess = outcomeLower === "success" || outcomeLower === "ok";
              const deviceParts = [item.browserName, item.deviceName].filter(Boolean);
              const metaParts = [
                item.method ? `Method: ${item.method}` : null,
                deviceParts.length > 0 ? deviceParts.join(" • ") : null,
              ].filter(Boolean);
              const ts = item.timestampIso || item.timestamp;

              return (
                <div
                  key={item.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {formatSecurityEventLabel(item.event)}
                      </span>
                      {item.outcome && (
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                            isFailure
                              ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800"
                              : isSuccess
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                              : "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
                          }`}
                        >
                          {item.outcome}
                        </span>
                      )}
                    </div>
                    {metaParts.length > 0 && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {metaParts.join(" — ")}
                      </p>
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-slate-400 flex-shrink-0">
                    {formatDate(ts)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Timeline Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white pb-2 border-b border-slate-100 dark:border-slate-800">
          Account Milestones &amp; Notifications
        </h3>
        {events.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-500 dark:text-slate-400">
            No recent account activity recorded yet.
          </div>
        ) : (
        <div className="space-y-6 relative before:absolute before:inset-0 before:left-4 before:h-full before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
          {events.map((evt) => {
            const Icon = evt.icon;
            return (
              <div key={evt.id} className="relative flex items-start gap-4 group">
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 z-10 border border-slate-200 dark:border-slate-700 ${evt.color}`}
                >
                  <Icon className="w-4 h-4" />
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/60 flex-1 space-y-1">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                      {evt.title}
                    </h4>
                    <span className="text-[10px] text-slate-400 font-medium">
                      {formatDate(evt.time)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{evt.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
        )}
      </div>
    </div>
  );
}
