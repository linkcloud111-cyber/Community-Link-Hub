import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { User, onAuthStateChanged, signOut as firebaseSignOut, type ConfirmationResult } from "firebase/auth";
import { auth, db } from "../lib/firebase";
import { doc, onSnapshot } from "firebase/firestore";
import {
  getUserProfile,
  upsertUserProfile,
  logAuditEvent,
} from "../lib/firestore";
import {
  checkWebmasterCollection,
  checkAndSyncEmailChangeStatus as checkAndSyncEmailAuth,
  loginUser,
  registerWithEmail,
  signInWithGoogle as signInWithGoogleAuth,
  signInWithMobileOTP as signInWithMobileOTPAuth,
  verifyOTP as verifyOTPAuth,
  loginWebmaster as loginWebmasterAuth,
  logout as logoutAuth,
  logAuthEvent,
  extractAuthErrorCode,
  type EmailVerificationSyncResult,
} from "../lib/auth";
import { isClientConfiguredWebmasterUid } from "../lib/webmaster-config";
import { formatBlockedAccountMessage } from "../lib/auth-policy";
import type { RestrictedAccountInfo, UserProfile } from "../lib/types";
import { toast } from "sonner";

export const BLOCKED_BANNER_STORAGE_KEY = "linkcloud_blocked_banner";

function formatSuspendedUntilValue(raw: any): string | number | null {
  if (!raw) return null;
  if (typeof raw?.toDate === "function") {
    return raw.toDate().toISOString();
  }
  if (typeof raw?.seconds === "number") {
    return new Date(raw.seconds * 1000).toISOString();
  }
  if (typeof raw === "number" || typeof raw === "string") {
    return raw;
  }
  return null;
}

export function extractRestrictedAccount(profileData: Partial<UserProfile> | Record<string, any> | null | undefined): RestrictedAccountInfo | null {
  if (!profileData) return null;
  const rawStatus = String(profileData.status || "").toLowerCase();
  let status: RestrictedAccountInfo["status"] | null = null;
  if (rawStatus === "banned" || profileData.banned === true) {
    status = "banned";
  } else if (rawStatus === "suspended" || profileData.suspended === true) {
    status = "suspended";
  } else if (rawStatus === "deleted") {
    status = "deleted";
  }
  if (!status) return null;

  const fallbackReason =
    status === "banned"
      ? "Your LinkCloud account has been permanently banned due to policy violations."
      : status === "suspended"
      ? "Your LinkCloud account has been suspended by the Webmaster."
      : "Your LinkCloud account has been permanently deleted.";

  const reason =
    (typeof profileData.moderationReason === "string" && profileData.moderationReason.trim()) ||
    (typeof profileData.suspensionReason === "string" && profileData.suspensionReason.trim()) ||
    (typeof profileData.banReason === "string" && profileData.banReason.trim()) ||
    (typeof profileData.deletionReason === "string" && profileData.deletionReason.trim()) ||
    fallbackReason;

  const suspendedUntil = status === "suspended" ? formatSuspendedUntilValue(profileData.suspendedUntil) : null;
  const suspensionDuration =
    typeof profileData.suspensionDuration === "string" && profileData.suspensionDuration.trim()
      ? profileData.suspensionDuration.trim()
      : null;
  const decisionId =
    typeof profileData.decisionId === "string" && profileData.decisionId.trim()
      ? profileData.decisionId.trim()
      : null;
  const appealReference =
    typeof profileData.appealReference === "string" && profileData.appealReference.trim()
      ? profileData.appealReference.trim()
      : null;
  const formatted = formatBlockedAccountMessage(status, {
    reason,
    suspendedUntil: suspendedUntil != null ? String(suspendedUntil) : null,
    suspensionDuration,
    decisionId,
    appealReference,
  });

  return {
    status,
    title: formatted.title,
    reason,
    suspendedUntil,
    suspensionDuration,
    decisionId,
    appealReference,
  };
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  isWebmaster: boolean;
  pendingEmail: string | null;
  restrictedAccount: RestrictedAccountInfo | null;
  clearRestrictedAccount: () => void;
  isSessionHandoff: boolean;
  startSessionHandoff: () => void;
  endSessionHandoff: () => void;
  refreshProfile: () => Promise<void>;
  login: (email: string, password: string, remember?: boolean) => Promise<User>;
  register: (data: {
    fullName: string;
    dob: string;
    email: string;
    phone: string;
    password: string;
  }) => Promise<User>;
  loginWithGoogle: (mode?: "login" | "register") => Promise<User>;
  sendMobileOTP: (phone: string, containerId?: string) => Promise<ConfirmationResult>;
  verifyMobileOTP: (confirmationResult: ConfirmationResult, code: string) => Promise<User>;
  loginAsWebmaster: (email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  checkAndSyncEmailChangeStatus: (options?: {
    manual?: boolean;
    targetPendingEmail?: string | null;
  }) => Promise<EmailVerificationSyncResult>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  profile: null,
  loading: true,
  isWebmaster: false,
  pendingEmail: null,
  restrictedAccount: null,
  clearRestrictedAccount: () => {},
  isSessionHandoff: false,
  startSessionHandoff: () => {},
  endSessionHandoff: () => {},
  refreshProfile: async () => {},
  login: async () => {
    throw new Error("AuthContext not initialized");
  },
  register: async () => {
    throw new Error("AuthContext not initialized");
  },
  loginWithGoogle: async () => {
    throw new Error("AuthContext not initialized");
  },
  sendMobileOTP: async () => {
    throw new Error("AuthContext not initialized");
  },
  verifyMobileOTP: async () => {
    throw new Error("AuthContext not initialized");
  },
  loginAsWebmaster: async () => {
    throw new Error("AuthContext not initialized");
  },
  logout: async () => {},
  checkAndSyncEmailChangeStatus: async () => ({
    status: "pending",
    message: "Your email verification is still pending.",
  }),
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [restrictedAccount, setRestrictedAccount] = useState<RestrictedAccountInfo | null>(null);
  const [isWebmasterAuthorized, setIsWebmasterAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isSessionHandoff, setIsSessionHandoff] = useState<boolean>(() => {
    if (typeof window !== "undefined" && window.sessionStorage) {
      const flag = window.sessionStorage.getItem("linkcloud_session_handoff") === "true";
      if (!flag) return false;
      const startedAt = Number(window.sessionStorage.getItem("linkcloud_session_handoff_ts") || 0);
      // Expire stale handoff markers (>15s) so interrupted reloads never trap users in an infinite spinner
      if (!startedAt || Date.now() - startedAt > 15000) {
        try {
          window.sessionStorage.removeItem("linkcloud_session_handoff");
          window.sessionStorage.removeItem("linkcloud_session_handoff_ts");
        } catch {}
        return false;
      }
      return true;
    }
    return false;
  });
  const isSessionHandoffRef = React.useRef(isSessionHandoff);
  const pendingHandoffNullRef = React.useRef(false);
  const handoffStartedInTabRef = React.useRef(false);
  const forcingRestrictedSignOutRef = React.useRef(false);
  const hadProfileForUidRef = React.useRef<string | null>(null);
  const ensuredUsernameRef = React.useRef<Set<string>>(new Set());
  const checkedSuspensionExpiryRef = React.useRef<Set<string>>(new Set());

  useEffect(() => {
    isSessionHandoffRef.current = isSessionHandoff;
  }, [isSessionHandoff]);

  const clearRestrictedAccount = useCallback(() => {
    forcingRestrictedSignOutRef.current = false;
    setRestrictedAccount(null);
  }, []);

  const cancelPendingEmailChangeBestEffort = useCallback(async () => {
    try {
      if (auth && typeof auth === "object" && "app" in auth && auth.currentUser) {
        const token = await auth.currentUser.getIdToken().catch(() => "");
        if (token) {
          await fetch("/api/email-change/cancel", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({}),
          }).catch(() => {});
        }
      }
    } catch {}
  }, []);

  const enforceRestrictedSignOut = useCallback(async (info: RestrictedAccountInfo) => {
    forcingRestrictedSignOutRef.current = true;
    hadProfileForUidRef.current = null;
    setRestrictedAccount(info);
    const formatted = formatBlockedAccountMessage(info.status, {
      reason: info.reason,
      suspendedUntil: info.suspendedUntil != null ? String(info.suspendedUntil) : null,
      suspensionDuration: info.suspensionDuration,
      decisionId: info.decisionId,
      appealReference: info.appealReference,
      retryAfterSec: info.retryAfterSec ?? undefined,
    });
    if (typeof window !== "undefined" && window.sessionStorage) {
      try {
        window.sessionStorage.setItem(
          BLOCKED_BANNER_STORAGE_KEY,
          JSON.stringify({
            status: info.status,
            title: info.title || formatted.title,
            reason: info.reason,
            message: formatted.message,
            decisionId: info.decisionId || null,
            appealReference: info.appealReference || null,
            suspendedUntil: info.suspendedUntil ?? null,
            suspensionDuration: info.suspensionDuration || null,
            retryAfterSec: info.retryAfterSec ?? null,
          })
        );
      } catch {}
    }
    await cancelPendingEmailChangeBestEffort();
    setUser(null);
    setProfile(null);
    setPendingEmail(null);
    setIsWebmasterAuthorized(false);
    try {
      if (auth && typeof auth === "object" && "app" in auth && auth.currentUser) {
        await firebaseSignOut(auth);
      }
    } catch (err) {
      console.warn("[AUTH ENFORCEMENT] Sign-out error on restricted account:", err);
    }
    if (typeof window !== "undefined") {
      const path = window.location.pathname.replace(/\/+$/, "") || "/";
      if (path !== "/login" && path !== "/webmaster/login" && path !== "/acctmgmt") {
        window.location.replace("/login");
      }
    }
  }, [cancelPendingEmailChangeBestEffort]);

  const startSessionHandoff = useCallback(() => {
    handoffStartedInTabRef.current = true;
    pendingHandoffNullRef.current = false;
    setIsSessionHandoff(true);
    isSessionHandoffRef.current = true;
    if (typeof window !== "undefined" && window.sessionStorage) {
      window.sessionStorage.setItem("linkcloud_session_handoff", "true");
      window.sessionStorage.setItem("linkcloud_session_handoff_ts", String(Date.now()));
    }
  }, []);

  const endSessionHandoff = useCallback(() => {
    handoffStartedInTabRef.current = false;
    setIsSessionHandoff(false);
    isSessionHandoffRef.current = false;
    if (typeof window !== "undefined" && window.sessionStorage) {
      window.sessionStorage.removeItem("linkcloud_session_handoff");
      window.sessionStorage.removeItem("linkcloud_session_handoff_ts");
    }
    const currentAuthUser =
      auth && typeof auth === "object" && "app" in auth ? auth.currentUser : null;
    if (pendingHandoffNullRef.current && !currentAuthUser) {
      pendingHandoffNullRef.current = false;
      setUser(null);
      setProfile(null);
      setPendingEmail(null);
      setIsWebmasterAuthorized(false);
    } else {
      pendingHandoffNullRef.current = false;
    }
  }, []);

  // If a page reload inherited an in-flight handoff marker (<15s old), auto-expire it on schedule
  useEffect(() => {
    if (!isSessionHandoff || handoffStartedInTabRef.current) return;
    let remainingMs = 15000;
    if (typeof window !== "undefined" && window.sessionStorage) {
      const startedAt = Number(window.sessionStorage.getItem("linkcloud_session_handoff_ts") || 0);
      if (startedAt > 0) {
        remainingMs = Math.max(0, 15000 - (Date.now() - startedAt));
      }
    }
    const timer = window.setTimeout(() => {
      pendingHandoffNullRef.current = true;
      endSessionHandoff();
    }, remainingMs);
    return () => window.clearTimeout(timer);
  }, [isSessionHandoff, endSessionHandoff]);

  const initialAuthResolvedRef = React.useRef(false);

  // Stable fetchAndCheckProfile
  const fetchAndCheckProfile = useCallback(async (uid: string, authUserEmail?: string | null, isEmailVerified?: boolean) => {
    try {
      let p = await getUserProfile(uid);
      let restriction = extractRestrictedAccount(p);
      if (restriction?.status === "suspended" && restriction.suspendedUntil != null) {
        const expMs = Date.parse(String(restriction.suspendedUntil));
        if (Number.isFinite(expMs) && expMs <= Date.now() && !checkedSuspensionExpiryRef.current.has(uid)) {
          checkedSuspensionExpiryRef.current.add(uid);
          try {
            const token = auth?.currentUser?.uid === uid ? await auth.currentUser.getIdToken(true) : "";
            if (token) {
              const checkRes = await fetch("/api/auth/security-event", {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                body: JSON.stringify({ action: "check_suspension" }),
              });
              const checkData: any = await checkRes.json().catch(() => ({}));
              if (checkRes.ok && checkData?.reactivated === true) {
                p = await getUserProfile(uid);
                restriction = extractRestrictedAccount(p);
              }
            }
          } catch {}
        }
      }
      if (restriction) {
        console.warn(`[AUTH PROFILE] User ${uid} account status is ${restriction.status}; enforcing signOut.`);
        await enforceRestrictedSignOut(restriction);
        return null;
      }

      const pendingKey = `pending_email_${uid}`;
      const savedPending = typeof window !== "undefined" && window.localStorage ? window.localStorage.getItem(pendingKey) : null;

      // Case 1: Initial profile creation if document missing in Firestore
      if (!p && authUserEmail) {
        const cleanEmail = authUserEmail.toLowerCase();
        await upsertUserProfile(uid, {
          email: cleanEmail,
          emailVerified: Boolean(isEmailVerified),
          pendingEmail: null,
          status: isEmailVerified ? "active" : "pending_verification",
        });
        p = {
          uid,
          displayName: "USER",
          email: cleanEmail,
          phone: "",
          photoURL: "",
          role: "user",
          status: isEmailVerified ? "active" : "pending_verification",
          groupCount: 0,
          createdAt: null as any,
          emailVerified: Boolean(isEmailVerified),
        };
      }
      // Email verified boolean updated for existing matching email
      else if (p && isEmailVerified && !p.emailVerified) {
        await upsertUserProfile(uid, {
          emailVerified: true,
        });
        p = {
          ...p,
          emailVerified: true,
        };
        await logAuditEvent("Email Verified", `Email verified for ${p.email}`, p.email || "", uid);
      }

      // Check and preserve active pending email state
      const currentActivePending =
        (p?.pendingEmail && p.pendingEmail.toLowerCase() !== authUserEmail?.toLowerCase())
          ? p.pendingEmail
          : (savedPending && savedPending.toLowerCase() !== authUserEmail?.toLowerCase())
          ? savedPending
          : null;

      if (currentActivePending) {
        setPendingEmail(currentActivePending);
        if (typeof window !== "undefined" && window.localStorage) {
          window.localStorage.setItem(pendingKey, currentActivePending);
        }
      } else {
        setPendingEmail(null);
        if (typeof window !== "undefined" && window.localStorage) {
          window.localStorage.removeItem(pendingKey);
        }
      }

      // Check Webmaster authorization via collection, claims, or build-time env
      const isWebmasterDoc = await checkWebmasterCollection(uid);
      let hasWebmasterClaim = false;
      try {
        if (auth.currentUser && auth.currentUser.uid === uid) {
          const tokenRes = await auth.currentUser.getIdTokenResult();
          hasWebmasterClaim = tokenRes?.claims?.role === "webmaster";
        }
      } catch {}

      const resolvedWebmaster = Boolean(
        isWebmasterDoc || hasWebmasterClaim || p?.role === "webmaster" || isClientConfiguredWebmasterUid(uid)
      );
      setIsWebmasterAuthorized(resolvedWebmaster);

      if (resolvedWebmaster) {
        if (p) {
          p = { ...p, role: "webmaster", status: "active" };
        } else {
          p = {
            uid,
            displayName: "WEBMASTER",
            email: authUserEmail || "",
            phone: "",
            photoURL: "",
            role: "webmaster",
            status: "active",
            groupCount: 0,
            createdAt: null as any,
          };
        }
      }

      setRestrictedAccount(null);
      forcingRestrictedSignOutRef.current = false;

      setProfile((prev) => {
        if (prev && JSON.stringify(prev) === JSON.stringify(p)) {
          return prev;
        }
        return p;
      });
      return p;
    } catch (err) {
      console.warn("[FIRESTORE SYNC] Notice: fetchAndCheckProfile non-fatal error:", err);
      return null;
    }
  }, [enforceRestrictedSignOut]);

  const refreshProfile = useCallback(async () => {
    if (auth.currentUser) {
      if (!isSessionHandoffRef.current) {
        try {
          await auth.currentUser.reload().catch(() => {});
        } catch (err) {
          console.warn("[AUTH CONTEXT] refreshProfile non-fatal reload warning:", err);
        }
      }
      const updatedUser = auth.currentUser;
      if (updatedUser) {
        const checked = await fetchAndCheckProfile(updatedUser.uid, updatedUser.email, updatedUser.emailVerified);
        if (!checked) return;
        const clonedUser = Object.assign(Object.create(Object.getPrototypeOf(updatedUser)), updatedUser);
        setUser(clonedUser);
      }
    } else if (user?.uid) {
      await fetchAndCheckProfile(user.uid, user.email, user.emailVerified);
    }
  }, [user?.uid, user?.email, user?.emailVerified, fetchAndCheckProfile]);

  // If user opens an oobCode action link on another route, forward to canonical /acctmgmt handler
  useEffect(() => {
    if (typeof window === "undefined") return;
    const currentPath = window.location.pathname.replace(/\/+$/, "") || "/";
    if (
      currentPath === "/acctmgmt" ||
      currentPath === "/verify-handler" ||
      currentPath === "/email-action"
    ) {
      return;
    }
    const urlParams = new URLSearchParams(window.location.search);
    const oobCode = urlParams.get("oobCode");
    const mode = urlParams.get("mode");

    if (oobCode && (mode === "verifyAndChangeEmail" || mode === "verifyEmail" || mode === "resetPassword" || mode === "recoverEmail")) {
      window.location.href = `/acctmgmt${window.location.search}`;
    }
  }, []);

  // Lazily ensure immutable username for existing accounts that lack one
  useEffect(() => {
    if (!user?.uid || !profile || profile.username || profile.status === "deleted") return;
    if (ensuredUsernameRef.current.has(user.uid)) return;
    ensuredUsernameRef.current.add(user.uid);
    let cancelled = false;
    (async () => {
      try {
        const token = auth?.currentUser?.uid === user.uid ? await auth.currentUser.getIdToken() : "";
        if (!token || cancelled) return;
        const res = await fetch("/api/auth/ensure-username", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({}),
        });
        const data: any = await res.json().catch(() => ({}));
        if (!cancelled && res.ok && typeof data?.username === "string" && data.username.trim()) {
          const assigned = data.username.trim();
          setProfile((prev) => (prev && prev.uid === user.uid ? { ...prev, username: assigned } : prev));
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.uid, profile?.username, profile?.status]);

  // Live onSnapshot enforcement: immediately sign out active sessions if account gets suspended/banned/deleted
  useEffect(() => {
    const targetDocId = profile?.firestoreDocumentId || user?.uid;
    if (!targetDocId || !db || typeof db !== "object" || !("app" in db)) return;
    if (profile?.uid === user?.uid) {
      hadProfileForUidRef.current = targetDocId;
    }

    let unsubscribe = () => {};
    try {
      unsubscribe = onSnapshot(
        doc(db, "users", targetDocId),
        (snap) => {
          if (!snap.exists()) {
            if (hadProfileForUidRef.current === targetDocId && !forcingRestrictedSignOutRef.current) {
              const deletedInfo = extractRestrictedAccount({ status: "deleted" });
              if (deletedInfo) {
                toast.error(deletedInfo.reason);
                void enforceRestrictedSignOut(deletedInfo);
              }
            }
            return;
          }
          hadProfileForUidRef.current = targetDocId;
          const liveData = snap.data();
          const restriction = extractRestrictedAccount(liveData);
          if (restriction) {
            if (restriction.status === "suspended" && restriction.suspendedUntil != null && user?.uid) {
              const expMs = Date.parse(String(restriction.suspendedUntil));
              if (Number.isFinite(expMs) && expMs <= Date.now() && !checkedSuspensionExpiryRef.current.has(user.uid)) {
                checkedSuspensionExpiryRef.current.add(user.uid);
                void (async () => {
                  try {
                    const token = auth?.currentUser ? await auth.currentUser.getIdToken(true) : "";
                    if (token) {
                      const checkRes = await fetch("/api/auth/security-event", {
                        method: "POST",
                        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                        body: JSON.stringify({ action: "check_suspension" }),
                      });
                      const checkData: any = await checkRes.json().catch(() => ({}));
                      if (checkRes.ok && checkData?.reactivated === true) {
                        return;
                      }
                    }
                  } catch {}
                  toast.error(restriction.reason);
                  await enforceRestrictedSignOut(restriction);
                })();
                return;
              }
            }
            toast.error(restriction.reason);
            void enforceRestrictedSignOut(restriction);
          }
        },
        (err) => {
          console.warn("[AUTH LIVE LISTENER] Non-fatal notice:", err?.code || err?.message);
        }
      );
    } catch {}

    return () => {
      try {
        unsubscribe();
      } catch {}
    };
  }, [user?.uid, profile?.uid, profile?.firestoreDocumentId, enforceRestrictedSignOut]);

  useEffect(() => {
    let unsubscribe = () => {};
    try {
      if (auth && typeof auth === "object" && "app" in auth) {
        unsubscribe = onAuthStateChanged(
          auth,
          async (firebaseUser) => {
            if (!initialAuthResolvedRef.current) {
              setLoading(true);
            }
            if (firebaseUser) {
              forcingRestrictedSignOutRef.current = false;
              try {
                await firebaseUser.getIdToken(false);
              } catch (tokenErr: any) {
                console.warn("[AUTH TOKEN] Auth token reload notice:", tokenErr);
                await logAuthEvent({
                  event: "AUTH_TOKEN_RELOAD_FAILURE",
                  method: "session",
                  context: "general",
                  outcome: "failure",
                  error: tokenErr,
                  errorCode: extractAuthErrorCode(tokenErr),
                  uid: firebaseUser.uid,
                  identifier: firebaseUser.email || firebaseUser.phoneNumber,
                });
              }

              // Fetch Firestore profile and enforce account status before exposing session
              const validProfile = await fetchAndCheckProfile(firebaseUser.uid, firebaseUser.email, firebaseUser.emailVerified);
              if (forcingRestrictedSignOutRef.current || (!validProfile && !auth.currentUser)) {
                initialAuthResolvedRef.current = true;
                setLoading(false);
                return;
              }

              setUser((prev) => {
                if (
                  prev &&
                  prev.uid === firebaseUser.uid &&
                  prev.email === firebaseUser.email &&
                  prev.emailVerified === firebaseUser.emailVerified
                ) {
                  return prev;
                }
                return firebaseUser;
              });
              if (isSessionHandoffRef.current) {
                pendingHandoffNullRef.current = false;
                endSessionHandoff();
              }
            } else if (isSessionHandoffRef.current) {
              pendingHandoffNullRef.current = true;
            } else if (auth.currentUser && !forcingRestrictedSignOutRef.current) {
              pendingHandoffNullRef.current = false;
              setUser(auth.currentUser);
            } else {
              pendingHandoffNullRef.current = false;
              setUser(null);
              setProfile(null);
              setPendingEmail(null);
              setIsWebmasterAuthorized(false);
            }
            initialAuthResolvedRef.current = true;
            setLoading(false);
          },
          (err) => {
            console.warn("[AUTH STATE] Auth state change error:", err);
            logAuthEvent({
              event: "AUTH_STATE_CHANGED_ERROR",
              method: "session",
              context: "general",
              outcome: "failure",
              error: err,
              errorCode: extractAuthErrorCode(err),
            }).catch(() => {});
            initialAuthResolvedRef.current = true;
            setLoading(false);
          }
        );
      } else {
        setLoading(false);
      }
    } catch (err) {
      console.warn("[AUTH STATE] Firebase auth state listener setup failed:", err);
      setLoading(false);
    }
    return () => {
      try {
        unsubscribe();
      } catch {}
    };
  }, [fetchAndCheckProfile, endSessionHandoff]);

  const checkAndSyncEmailChangeStatus = useCallback(
    async (options?: { manual?: boolean; targetPendingEmail?: string | null; caller?: string }): Promise<EmailVerificationSyncResult> => {
      const result = await checkAndSyncEmailAuth({ ...options, caller: options?.caller || "AuthContext" });
      if (result.status === "success" && auth.currentUser) {
        const refreshed = auth.currentUser;
        if (refreshed) {
          const clonedUser = Object.assign(Object.create(Object.getPrototypeOf(refreshed)), refreshed);
          setUser(clonedUser);
          setPendingEmail(null);
          if (typeof window !== "undefined" && window.localStorage && refreshed.uid) {
            window.localStorage.removeItem(`pending_email_${refreshed.uid}`);
            window.localStorage.removeItem(`pending_email_req_${refreshed.uid}`);
            window.localStorage.removeItem(`pending_email_expires_${refreshed.uid}`);
          }
          if (refreshed.uid) {
            await fetchAndCheckProfile(refreshed.uid, result.verifiedEmail || refreshed.email, refreshed.emailVerified);
          }
        }
      }
      return result;
    },
    [fetchAndCheckProfile]
  );

  const login = useCallback(async (email: string, password: string, _remember: boolean = true): Promise<User> => {
    clearRestrictedAccount();
    try {
      const loggedInUser = await loginUser(email, password);
      await logAuthEvent({
        event: "AUTH_CONTEXT_LOGIN_SUCCESS",
        method: "email_password",
        context: "email_password",
        outcome: "success",
        uid: loggedInUser.uid,
        identifier: email,
        portal: "user",
      });
      await fetchAndCheckProfile(loggedInUser.uid, loggedInUser.email, loggedInUser.emailVerified);
      return loggedInUser;
    } catch (err: any) {
      await logAuthEvent({
        event: "AUTH_CONTEXT_LOGIN_FAILURE",
        method: "email_password",
        context: "email_password",
        outcome: "failure",
        error: err,
        errorCode: extractAuthErrorCode(err),
        identifier: email,
        portal: "user",
      });
      throw err;
    }
  }, [fetchAndCheckProfile, clearRestrictedAccount]);

  const register = useCallback(async (data: {
    fullName: string;
    dob: string;
    email: string;
    phone: string;
    password: string;
  }): Promise<User> => {
    clearRestrictedAccount();
    try {
      const registeredUser = await registerWithEmail(data);
      await logAuthEvent({
        event: "AUTH_CONTEXT_SIGNUP_SUCCESS",
        method: "registration",
        context: "email_password",
        outcome: "success",
        uid: registeredUser.uid,
        identifier: data.email,
        portal: "user",
      });
      await fetchAndCheckProfile(registeredUser.uid, registeredUser.email, registeredUser.emailVerified);
      return registeredUser;
    } catch (err: any) {
      await logAuthEvent({
        event: "AUTH_CONTEXT_SIGNUP_FAILURE",
        method: "registration",
        context: "email_password",
        outcome: "failure",
        error: err,
        errorCode: extractAuthErrorCode(err),
        identifier: data.email,
        portal: "user",
      });
      throw err;
    }
  }, [fetchAndCheckProfile, clearRestrictedAccount]);

  const loginWithGoogle = useCallback(async (mode: "login" | "register" = "login"): Promise<User> => {
    clearRestrictedAccount();
    try {
      const googleUser = await signInWithGoogleAuth();
      await logAuthEvent({
        event: mode === "register" ? "AUTH_CONTEXT_GOOGLE_SIGNUP_SUCCESS" : "AUTH_CONTEXT_GOOGLE_LOGIN_SUCCESS",
        method: "google",
        context: "google",
        outcome: "success",
        uid: googleUser.uid,
        identifier: googleUser.email,
        portal: "user",
      });
      await fetchAndCheckProfile(googleUser.uid, googleUser.email, googleUser.emailVerified);
      return googleUser;
    } catch (err: any) {
      await logAuthEvent({
        event: mode === "register" ? "AUTH_CONTEXT_GOOGLE_SIGNUP_FAILURE" : "AUTH_CONTEXT_GOOGLE_LOGIN_FAILURE",
        method: "google",
        context: "google",
        outcome: "failure",
        error: err,
        errorCode: extractAuthErrorCode(err),
        portal: "user",
      });
      throw err;
    }
  }, [fetchAndCheckProfile, clearRestrictedAccount]);

  const sendMobileOTP = useCallback(async (phone: string, containerId: string = "recaptcha-container"): Promise<ConfirmationResult> => {
    try {
      const confirmationResult = await signInWithMobileOTPAuth(phone, containerId);
      await logAuthEvent({
        event: "AUTH_CONTEXT_OTP_SEND_SUCCESS",
        method: "mobile_otp",
        context: "mobile_otp",
        outcome: "success",
        identifier: phone,
        portal: "user",
      });
      return confirmationResult;
    } catch (err: any) {
      await logAuthEvent({
        event: "AUTH_CONTEXT_OTP_SEND_FAILURE",
        method: "mobile_otp",
        context: "mobile_otp",
        outcome: "failure",
        error: err,
        errorCode: extractAuthErrorCode(err),
        identifier: phone,
        portal: "user",
      });
      throw err;
    }
  }, []);

  const verifyMobileOTP = useCallback(async (confirmationResult: ConfirmationResult, code: string): Promise<User> => {
    clearRestrictedAccount();
    try {
      const verifiedUser = await verifyOTPAuth(confirmationResult, code);
      await logAuthEvent({
        event: "AUTH_CONTEXT_OTP_LOGIN_SUCCESS",
        method: "mobile_otp",
        context: "mobile_otp",
        outcome: "success",
        uid: verifiedUser.uid,
        identifier: verifiedUser.phoneNumber,
        portal: "user",
      });
      await fetchAndCheckProfile(verifiedUser.uid, verifiedUser.email, verifiedUser.emailVerified);
      return verifiedUser;
    } catch (err: any) {
      await logAuthEvent({
        event: "AUTH_CONTEXT_OTP_LOGIN_FAILURE",
        method: "mobile_otp",
        context: "mobile_otp",
        outcome: "failure",
        error: err,
        errorCode: extractAuthErrorCode(err),
        portal: "user",
      });
      throw err;
    }
  }, [fetchAndCheckProfile, clearRestrictedAccount]);

  const loginAsWebmaster = useCallback(async (email: string, password: string): Promise<User> => {
    clearRestrictedAccount();
    try {
      const wmUser = await loginWebmasterAuth(email, password);
      await logAuthEvent({
        event: "AUTH_CONTEXT_WEBMASTER_LOGIN_SUCCESS",
        method: "email_password",
        context: "email_password",
        outcome: "success",
        uid: wmUser.uid,
        identifier: email,
        portal: "webmaster",
      });
      await fetchAndCheckProfile(wmUser.uid, wmUser.email, wmUser.emailVerified);
      return wmUser;
    } catch (err: any) {
      await logAuthEvent({
        event: "AUTH_CONTEXT_WEBMASTER_LOGIN_FAILURE",
        method: "email_password",
        context: "email_password",
        outcome: "failure",
        error: err,
        errorCode: extractAuthErrorCode(err),
        identifier: email,
        portal: "webmaster",
      });
      throw err;
    }
  }, [fetchAndCheckProfile, clearRestrictedAccount]);

  const logout = useCallback(async (): Promise<void> => {
    const activeUid = auth.currentUser?.uid || user?.uid || null;
    const activeIdentifier = auth.currentUser?.email || auth.currentUser?.phoneNumber || user?.email || null;
    clearRestrictedAccount();
    hadProfileForUidRef.current = null;
    if (pendingEmail) {
      await cancelPendingEmailChangeBestEffort();
    }
    try {
      await logoutAuth();
      setUser(null);
      setProfile(null);
      setPendingEmail(null);
      setIsWebmasterAuthorized(false);
      await logAuthEvent({
        event: "AUTH_CONTEXT_LOGOUT",
        method: "session",
        context: "general",
        outcome: "success",
        uid: activeUid,
        identifier: activeIdentifier,
      });
    } catch (err: any) {
      await logAuthEvent({
        event: "AUTH_CONTEXT_LOGOUT",
        method: "session",
        context: "general",
        outcome: "failure",
        error: err,
        errorCode: extractAuthErrorCode(err),
        uid: activeUid,
        identifier: activeIdentifier,
      });
      throw err;
    }
  }, [user?.uid, user?.email, pendingEmail, clearRestrictedAccount, cancelPendingEmailChangeBestEffort]);

  const activeUid = user?.uid || auth.currentUser?.uid;
  const checkIsWebmaster =
    isWebmasterAuthorized ||
    profile?.role === "webmaster" ||
    isClientConfiguredWebmasterUid(activeUid);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        isWebmaster: Boolean(checkIsWebmaster),
        pendingEmail,
        restrictedAccount,
        clearRestrictedAccount,
        isSessionHandoff,
        startSessionHandoff,
        endSessionHandoff,
        refreshProfile,
        login,
        register,
        loginWithGoogle,
        sendMobileOTP,
        verifyMobileOTP,
        loginAsWebmaster,
        logout,
        checkAndSyncEmailChangeStatus,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

