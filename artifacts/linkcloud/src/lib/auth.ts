import {
  signInWithEmailAndPassword,
  fetchSignInMethodsForEmail,
  signInWithPopup,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signOut as firebaseSignOut,
  updateProfile,
  onAuthStateChanged,
  sendPasswordResetEmail,
  sendEmailVerification,
  signInWithPhoneNumber,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  updatePassword,
  updateEmail,
  signInWithCustomToken,
  reload,
  getAuth,
  EmailAuthProvider,
  PhoneAuthProvider,
  linkWithCredential,
  updatePhoneNumber,
  reauthenticateWithCredential,
  type User,
  type Auth,
  type ConfirmationResult,
  type ActionCodeSettings,
} from "firebase/auth";
import { auth, db, getConfiguredFirebaseAuthDomain, setupRecaptcha } from "./firebase";
import { toast } from "sonner";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  serverTimestamp,
  updateDoc,
  deleteField,
} from "firebase/firestore";
import {
  getUserProfile,
  upsertUserProfile,
  recordDeletedAccountTombstone,
  logEmailChangeHistory,
  updateEmailHistoryStatus,
  logAuditEvent,
  generateUniqueAccountUid,
  ensureUserAccountUid,
  getSiteSettings,
} from "./firestore";
import { isClientConfiguredWebmasterUid } from "./webmaster-config";
import type { EmailChangeRequest } from "./types";
import {
  validateGmailAddress,
  validatePasswordStrength,
  validateFullName,
  validateDob,
  validateIndianMobile,
  validateRealEmailStructure,
  STRICT_EMAIL_REGEX,
} from "./utils";
import {
  TOKEN_TTL_MS,
  RESEND_COOLDOWN_MS,
  HOURLY_RATE_LIMIT_MAX,
  HOURLY_RATE_LIMIT_WINDOW_MS,
  MS_PER_SECOND,
  detectLoginIdentifier,
  formatBlockedAccountMessage,
  getClientDeviceInfo,
} from "./auth-policy";

const googleProvider = new GoogleAuthProvider();

export function getAppBaseUrl(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }
  return import.meta.env.VITE_APP_URL || "";
}

/**
 * @deprecated Email Change flow uses custom Cloudflare / Resend verification API exclusively.
 * Firebase verifyBeforeUpdateEmail has been permanently decoupled and disabled.
 */
export async function safeVerifyBeforeUpdateEmail(
  _user: User,
  _newEmail: string,
  _continuePath: string
): Promise<void> {
  console.warn("[EMAIL CHANGE] safeVerifyBeforeUpdateEmail is deprecated and disabled. Email change flow uses /api/email-change/request exclusively.");
}

export async function safeSendEmailVerification(
  user: User,
  continuePath: string
): Promise<void> {
  const origin = getAppBaseUrl();
  const authDomain = auth.config?.authDomain || getConfiguredFirebaseAuthDomain();
  const targetUser = auth.currentUser || user;

  try {
    await targetUser.getIdToken(true);
  } catch (tErr) {
    console.warn("[EMAIL VERIFY] Token pre-refresh warning in safeSendEmailVerification:", tErr);
  }

  const execSend = async (actionSettings?: ActionCodeSettings) => {
    try {
      if (actionSettings) {
        await sendEmailVerification(targetUser, actionSettings);
      } else {
        await sendEmailVerification(targetUser);
      }
    } catch (err: any) {
      if (isSessionExpired(err)) {
        console.warn("[EMAIL VERIFY] Token expired during sendEmailVerification. Refreshing token and retrying...");
        await targetUser.getIdToken(true);
        if (actionSettings) {
          await sendEmailVerification(targetUser, actionSettings);
        } else {
          await sendEmailVerification(targetUser);
        }
      } else {
        throw err;
      }
    }
  };

  try {
    const settings: ActionCodeSettings = {
      url: `${origin}${continuePath}`,
      handleCodeInApp: true,
    };
    await execSend(settings);
    return;
  } catch (err: any) {
    const code = err?.code || "";
    const msg = String(err?.message || "");
    if (code !== "auth/unauthorized-continue-uri" && !msg.includes("unauthorized-continue-uri")) {
      throw err;
    }
  }

  if (authDomain) {
    try {
      const settings: ActionCodeSettings = {
        url: `https://${authDomain}${continuePath}`,
        handleCodeInApp: true,
      };
      await execSend(settings);
      return;
    } catch (err: any) {
      const code = err?.code || "";
      const msg = String(err?.message || "");
      if (code !== "auth/unauthorized-continue-uri" && !msg.includes("unauthorized-continue-uri")) {
        throw err;
      }
    }
  }

  await execSend();
}

export async function safeSendPasswordResetEmail(
  authInstance: Auth,
  email: string,
  continuePath: string
): Promise<void> {
  const origin = getAppBaseUrl();
  const authDomain = authInstance.config?.authDomain || getConfiguredFirebaseAuthDomain();

  try {
    const settings: ActionCodeSettings = {
      url: `${origin}${continuePath}`,
      handleCodeInApp: true,
    };
    await sendPasswordResetEmail(authInstance, email, settings);
    return;
  } catch (err: any) {
    const code = err?.code || "";
    const msg = String(err?.message || "");
    if (code !== "auth/unauthorized-continue-uri" && !msg.includes("unauthorized-continue-uri")) {
      throw err;
    }
  }

  if (authDomain) {
    try {
      const settings: ActionCodeSettings = {
        url: `https://${authDomain}${continuePath}`,
        handleCodeInApp: true,
      };
      await sendPasswordResetEmail(authInstance, email, settings);
      return;
    } catch (err: any) {
      const code = err?.code || "";
      const msg = String(err?.message || "");
      if (code !== "auth/unauthorized-continue-uri" && !msg.includes("unauthorized-continue-uri")) {
        throw err;
      }
    }
  }

  await sendPasswordResetEmail(authInstance, email);
}

export function isSessionExpired(error: any): boolean {
  if (!error) return false;
  const code = error.code || "";
  const msg = typeof error.message === "string" ? error.message : String(error);
  return (
    code === "auth/user-token-expired" ||
    code === "auth/id-token-expired" ||
    code === "auth/session-expired" ||
    msg.includes("user-token-expired") ||
    msg.includes("id-token-expired") ||
    msg.includes("token-expired") ||
    msg.includes("session-expired")
  );
}

import { getFriendlyAuthErrorMessage, type AuthErrorContext } from "./auth-errors";
export { getFriendlyAuthErrorMessage, FIREBASE_AUTH_ERROR_MAP, type AuthErrorContext } from "./auth-errors";
import {
  logAuthEvent,
  getAuthEventLogs,
  extractAuthErrorCode,
  type AuthEventLogRecord,
  type AuthEventMethod,
  type AuthEventOutcome,
  type AuthFailureType,
} from "./auth-logger";
export {
  logAuthEvent,
  getAuthEventLogs,
  extractAuthErrorCode,
  type AuthEventLogRecord,
  type AuthEventMethod,
  type AuthEventOutcome,
  type AuthFailureType,
};

export function formatAuthError(
  error: any,
  fallback?: string,
  context: AuthErrorContext = "general"
): string {
  return getFriendlyAuthErrorMessage(error, fallback, context);
}

export async function logout(reason = "User initiated logout"): Promise<void> {
  const currentUid = auth.currentUser?.uid ?? null;
  const currentEmail = auth.currentUser?.email ?? null;
  console.warn("[AUTH SIGNOUT]", {
    reason,
    uid: currentUid,
    email: currentEmail,
  });
  try {
    await logAuthEvent({
      event: "LOGOUT",
      method: "session",
      context: "general",
      outcome: "success",
      uid: currentUid,
      identifier: currentEmail,
    });
    if (auth.currentUser) {
      try {
        const idToken = await auth.currentUser.getIdToken();
        if (idToken) {
          await fetch("/api/email-change/cancel", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${idToken}`,
            },
          }).catch(() => {});
        }
      } catch {}
    }
    if (typeof window !== "undefined" && window.localStorage) {
      try {
        const keysToRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (k && (k.startsWith("pending_email_") || k.startsWith("linkcloud_submit_draft"))) {
            keysToRemove.push(k);
          }
        }
        keysToRemove.forEach((k) => window.localStorage.removeItem(k));
        window.localStorage.removeItem("linkcloud_submit_draft");
      } catch {}
    }
    await firebaseSignOut(auth);
  } catch (err) {
    console.warn("Logout error:", err);
  }
}

export async function refreshToken(userInstance?: User | null): Promise<string | null> {
  const targetUser = userInstance || auth.currentUser;
  if (!targetUser) return null;
  try {
    const token = await targetUser.getIdToken(false);
    return token;
  } catch (err: any) {
    console.warn("[AUTH TOKEN] Token refresh non-fatal warning:", err?.message || err);
    return null;
  }
}

export async function refreshUser(userInstance?: User | null): Promise<User | null> {
  const targetUser = userInstance || auth.currentUser;
  if (!targetUser) return null;
  try {
    await targetUser.reload();
    return auth.currentUser || targetUser;
  } catch (err: any) {
    console.warn("[AUTH RELOAD] User reload non-fatal warning:", err?.message || err);
    return auth.currentUser || targetUser;
  }
}

export async function reauthenticate(user: User, pass: string): Promise<User> {
  try {
    await user.reload().catch(() => {});
    if (!user.email) throw new Error("Email address required for reauthentication.");
    const cred = EmailAuthProvider.credential(user.email, pass);
    const result = await reauthenticateWithCredential(user, cred);
    return result.user;
  } catch (err: any) {
    const code = err?.code || "";
    const msg = String(err?.message || "");
    if (
      code === "auth/wrong-password" ||
      code === "auth/invalid-credential" ||
      msg.includes("wrong-password") ||
      msg.includes("invalid-credential")
    ) {
      throw new Error("Incorrect current password.");
    }
    throw new Error(formatAuthError(err));
  }
}

export async function setAuthRememberMe(remember: boolean): Promise<void> {
  try {
    if (auth && typeof auth === "object" && "app" in auth) {
      await setPersistence(
        auth,
        remember ? browserLocalPersistence : browserSessionPersistence
      );
    }
  } catch (err) {
    console.warn("Failed to set auth persistence:", err);
  }
}

export async function signInUserWithGoogle(): Promise<User> {
  try {
    const siteSettings = await getSiteSettings().catch(() => null);
    if (siteSettings?.googleLoginEnabled === false) {
      throw new Error("Google sign-in is currently disabled by the webmaster.");
    }
    const result = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
    const u = result.user;

    const isWebmasterDoc = await checkWebmasterCollection(u.uid);
    const existingProfile = await getUserProfile(u.uid);

    if (isWebmasterDoc || existingProfile?.role === "webmaster") {
      await firebaseSignOut(auth);
      toast.error("This is a Webmaster account. Please sign in from the Webmaster Login page.");
      if (typeof window !== "undefined") {
        window.location.href = "/webmaster/login";
      }
      throw new Error("This is a Webmaster account. Please sign in from the Webmaster Login page.");
    }

    if (existingProfile) {
      if (existingProfile.status === "suspended") {
        await firebaseSignOut(auth);
        throw new Error("Your LinkCloud account has been suspended. Please contact the Webmaster.");
      }
      if (existingProfile.status === "banned") {
        await firebaseSignOut(auth);
        throw new Error("Your LinkCloud account has been permanently banned. Please contact the Webmaster.");
      }
      if (existingProfile.status === "deleted") {
        await firebaseSignOut(auth);
        throw new Error("Account not found. Your previous LinkCloud account has been permanently deleted. Please create a new account.");
      }
      await logAuthEvent({
        event: "USER_GOOGLE_LOGIN",
        method: "google",
        context: "google",
        outcome: "success",
        uid: u.uid,
        identifier: u.email,
        portal: "user",
      });
      return u;
    } else {
      // Provision canonical sequential user via server API
      const idToken = await u.getIdToken();
      const response = await fetch("/api/auth/provision-google-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });
      const resData = await response.json().catch(() => ({}));
      if (response.ok && resData?.customToken) {
        const cred = await signInWithCustomToken(auth, resData.customToken);
        await logAuthEvent({
          event: "USER_GOOGLE_PROVISION_LOGIN",
          method: "google",
          context: "google",
          outcome: "success",
          uid: cred.user.uid,
          identifier: cred.user.email,
          portal: "user",
        });
        return cred.user;
      }

      await firebaseSignOut(auth);
      throw new Error(resData?.error || "Please register first. This Google account is not registered with LinkCloud.");
    }
  } catch (err: any) {
    await logAuthEvent({
      event: "USER_GOOGLE_LOGIN",
      method: "google",
      context: "google",
      outcome: "failure",
      error: err,
      portal: "user",
    });
    if (
      err.message &&
      (err.message.includes("register first") ||
        err.message.includes("currently disabled by the webmaster") ||
        err.message.startsWith("This is a Webmaster account") ||
        err.message.startsWith("Your LinkCloud account") ||
        err.message.startsWith("Account not found"))
    ) {
      throw err;
    }
    throw new Error(formatAuthError(err, "Failed to sign in with Google.", "google"));
  }
}

export const signInWithGoogle = signInUserWithGoogle;

export async function checkWebmasterCollection(uid: string): Promise<boolean> {
  try {
    if (!db || typeof db !== "object" || !("app" in db) || !uid) {
      return false;
    }

    // Read Firestore document: /webmaster/{uid}
    const webmasterDocRef = doc(db, "webmaster", uid);
    const webmasterDocSnap = await getDoc(webmasterDocRef);

    if (webmasterDocSnap.exists()) {
      const data = webmasterDocSnap.data();
      const isActive = data.active === true || data.active === "true" || data.status === "active";
      const isRoleWebmaster = data.role === "webmaster";
      if (isActive && isRoleWebmaster) {
        return true;
      }
    }

    // Secondary check: verify user profile record
    try {
      const userProfile = await getUserProfile(uid);
      if (userProfile && userProfile.role === "webmaster" && userProfile.status === "active") {
        return true;
      }
    } catch {
      // ignore
    }

    return false;
  } catch (err: any) {
    console.warn("Error reading webmaster status in Firestore:", err?.code || "N/A", err?.message || err);
    return false;
  }
}

export async function loginWebmaster(email: string, password: string): Promise<User> {
  const cleanEmail = email.trim().toLowerCase();
  
  if (!cleanEmail) {
    throw new Error("Please enter your Webmaster email address.");
  }
  
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(cleanEmail)) {
    throw new Error("Please enter a valid email address.");
  }

  if (!password) {
    throw new Error("Please enter your password.");
  }

  try {
    const result = await signInWithEmailAndPassword(auth, cleanEmail, password);
    const u = result.user;
    const uid = u.uid;

    const isWebmasterDoc = await checkWebmasterCollection(uid);
    const existingProfile = await getUserProfile(uid);
    const isAuthorized = Boolean(
      (isWebmasterDoc || isClientConfiguredWebmasterUid(uid)) &&
      (!existingProfile || existingProfile.role === "webmaster")
    );

    if (!isAuthorized) {
      console.warn("User is not authorized in webmaster document. Signing out immediately.");
      await firebaseSignOut(auth);
      throw new Error("This account is not authorized to access the Webmaster Portal.");
    }

    if (
      existingProfile &&
      (existingProfile.status === "suspended" ||
        String(existingProfile.status) === "inactive" ||
        existingProfile.status === "banned" ||
        existingProfile.status === "deleted" ||
        existingProfile.suspended === true ||
        existingProfile.banned === true)
    ) {
      await firebaseSignOut(auth);
      throw new Error("Your Webmaster account is currently inactive.");
    }

    try {
      await upsertUserProfile(uid, {
        uid,
        email: u.email?.toLowerCase() || cleanEmail,
        status: "active",
        updatedAt: new Date().toISOString(),
      });
    } catch (upsertErr) {
      console.warn("[AUTH] Notice: auxiliary login timestamp update notice:", upsertErr);
    }

    await logAuthEvent({
      event: "WEBMASTER_EMAIL_LOGIN",
      method: "email_password",
      context: "email_password",
      outcome: "success",
      uid,
      identifier: cleanEmail,
      portal: "webmaster",
    });

    return u;
  } catch (err: any) {
    await logAuthEvent({
      event: "WEBMASTER_EMAIL_LOGIN",
      method: "email_password",
      context: "email_password",
      outcome: "failure",
      error: err,
      identifier: cleanEmail,
      portal: "webmaster",
    });
    if (err.message && (
      err.message.includes("not authorized") ||
      err.message.includes("inactive") ||
      err.message.includes("valid email") ||
      err.message.includes("enter your")
    )) {
      throw err;
    }
    const formatted = formatAuthError(err, "Incorrect email or password. Please try again.", "email_password");
    throw new Error(formatted);
  }
}

export const signInAsWebmaster = loginWebmaster;

export async function loginWebmasterWithMobileOTP(
  phone: string,
  containerId: string = "webmaster-recaptcha-container"
): Promise<ConfirmationResult> {
  const clean = phone.trim().replace(/\s+/g, "");
  const mobileCheck = validateIndianMobile(clean);
  if (!mobileCheck.valid) {
    throw new Error(mobileCheck.error || "Please enter a valid 10-digit Indian mobile number.");
  }

  let formattedPhone = clean;
  if (!formattedPhone.startsWith("+")) {
    if (formattedPhone.length === 10) {
      formattedPhone = `+91${formattedPhone}`;
    } else {
      formattedPhone = `+${formattedPhone}`;
    }
  }

  const verifier = setupRecaptcha(containerId);
  if (!verifier) {
    throw new Error("Failed to initialize reCAPTCHA security verifier. Please refresh and try again.");
  }

  try {
    const res = await signInWithPhoneNumber(auth, formattedPhone, verifier);
    await logAuthEvent({
      event: "WEBMASTER_OTP_SEND",
      method: "mobile_otp",
      context: "mobile_otp",
      outcome: "success",
      identifier: formattedPhone,
      portal: "webmaster",
    });
    return res;
  } catch (err: any) {
    await logAuthEvent({
      event: "WEBMASTER_OTP_SEND",
      method: "mobile_otp",
      context: "mobile_otp",
      outcome: "failure",
      error: err,
      identifier: formattedPhone,
      portal: "webmaster",
    });
    throw new Error(formatAuthError(err, "Failed to send verification code. Please try again.", "mobile_otp"));
  }
}

export async function verifyWebmasterOTP(
  confirmationResult: ConfirmationResult,
  code: string
): Promise<User> {
  const cleanCode = code.trim();
  if (!cleanCode || cleanCode.length < 6) {
    throw new Error("Please enter a valid 6-digit verification code.");
  }

  try {
    const result = await confirmationResult.confirm(cleanCode);
    let u = result.user;

    const isDirectWebmaster = Boolean(
      isClientConfiguredWebmasterUid(u.uid) || (await checkWebmasterCollection(u.uid))
    );
    if (!isDirectWebmaster) {
      try {
        const idToken = await u.getIdToken();
        const res = await fetch("/api/auth/provision-phone-user", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
        });
        const data = await res.json();
        if (res.ok && data?.customToken) {
          const cred = await signInWithCustomToken(auth, data.customToken);
          u = cred.user;
        }
      } catch (exErr) {
        console.warn("[Webmaster Phone Login] Token exchange notice:", exErr);
      }
    }

    // Comprehensive Webmaster Authorization Verification
    const isAuthorized = Boolean(
      isDirectWebmaster ||
      isClientConfiguredWebmasterUid(u.uid) ||
      (await checkWebmasterCollection(u.uid))
    );
    const userProfile = await getUserProfile(u.uid);

    if (!isAuthorized || (userProfile && userProfile.role !== "webmaster")) {
      await firebaseSignOut(auth);
      throw new Error("This account is not authorized to access the Webmaster Portal.");
    }

    if (
      userProfile &&
      (userProfile.status === "suspended" ||
        String(userProfile.status) === "inactive" ||
        userProfile.status === "banned" ||
        userProfile.status === "deleted" ||
        userProfile.suspended === true ||
        userProfile.banned === true)
    ) {
      await firebaseSignOut(auth);
      throw new Error("Your Webmaster account is currently inactive.");
    }

    await upsertUserProfile(u.uid, {
      uid: u.uid,
      status: "active",
      updatedAt: new Date().toISOString(),
    });

    await logAuthEvent({
      event: "WEBMASTER_OTP_VERIFY",
      method: "mobile_otp",
      context: "mobile_otp",
      outcome: "success",
      uid: u.uid,
      identifier: u.phoneNumber,
      portal: "webmaster",
    });

    return u;
  } catch (err: any) {
    await logAuthEvent({
      event: "WEBMASTER_OTP_VERIFY",
      method: "mobile_otp",
      context: "mobile_otp",
      outcome: "failure",
      error: err,
      portal: "webmaster",
    });
    if (err.message && (
      err.message.includes("not authorized") ||
      err.message.includes("inactive") ||
      err.message.includes("valid 6-digit")
    )) {
      throw err;
    }
    throw new Error(formatAuthError(err, "Invalid OTP. Please try again.", "mobile_otp"));
  }
}

export async function loginWebmasterWithMobilePassword(
  phone: string,
  password: string
): Promise<User> {
  return await loginWithMobilePassword(phone, password, "webmaster");
}

export async function signInWebmasterGoogle(): Promise<User> {
  try {
    const result = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver);
    const u = result.user;
    const uid = u.uid;

    const isWebmasterDoc = await checkWebmasterCollection(uid);
    const existingProfile = await getUserProfile(uid);
    const isAuthorized = Boolean(isWebmasterDoc || existingProfile?.role === "webmaster");

    if (!isAuthorized) {
      console.warn("User is not authorized in webmaster document. Signing out immediately.");
      await firebaseSignOut(auth);
      throw new Error("This account is not authorized to access the Webmaster Portal.");
    }

    if (
      existingProfile &&
      (existingProfile.status === "suspended" ||
        String(existingProfile.status) === "inactive" ||
        existingProfile.status === "banned" ||
        existingProfile.status === "deleted" ||
        existingProfile.suspended === true ||
        existingProfile.banned === true)
    ) {
      await firebaseSignOut(auth);
      throw new Error("Your Webmaster account is currently inactive.");
    }

    await upsertUserProfile(uid, {
      uid,
      email: u.email?.toLowerCase() || "",
      status: "active",
      updatedAt: new Date().toISOString(),
    });

    await logAuthEvent({
      event: "WEBMASTER_GOOGLE_LOGIN",
      method: "google",
      context: "google",
      outcome: "success",
      uid,
      identifier: u.email,
      portal: "webmaster",
    });

    return u;
  } catch (err: any) {
    await logAuthEvent({
      event: "WEBMASTER_GOOGLE_LOGIN",
      method: "google",
      context: "google",
      outcome: "failure",
      error: err,
      portal: "webmaster",
    });
    if (err.message && (
      err.message.includes("not authorized") ||
      err.message.includes("inactive")
    )) {
      throw err;
    }
    const formatted = formatAuthError(err, "Google sign-in failed. Please try again.", "google");
    throw new Error(formatted);
  }
}

export async function loginUser(email: string, password: string): Promise<User> {
  const gmailCheck = validateGmailAddress(email);
  if (!gmailCheck.valid) {
    throw new Error(gmailCheck.error || "Please enter a valid Gmail address (@gmail.com).");
  }

  try {
    const siteSettings = await getSiteSettings().catch(() => null);
    if (siteSettings?.emailLoginEnabled === false) {
      throw new Error("Email & Password login is currently disabled by the webmaster.");
    }
    const result = await signInWithEmailAndPassword(auth, gmailCheck.cleanEmail, password);
    const u = result.user;

    await u.reload().catch(() => {});

    // Check if user is a Webmaster
    const isWebmasterDoc = await checkWebmasterCollection(u.uid);
    const profile = await getUserProfile(u.uid);

    if (isWebmasterDoc || profile?.role === "webmaster") {
      await firebaseSignOut(auth);
      toast.error("This is a Webmaster account. Please sign in from the Webmaster Login page.");
      if (typeof window !== "undefined") {
        window.location.href = "/webmaster/login";
      }
      throw new Error("This is a Webmaster account. Please sign in from the Webmaster Login page.");
    }

    if (profile) {
      let activeProfile = profile;
      if (activeProfile.status === "suspended") {
        const expRaw = (activeProfile as any).suspendedUntil;
        const expMs = expRaw ? Date.parse(String(typeof expRaw?.toDate === "function" ? expRaw.toDate().toISOString() : expRaw)) : NaN;
        let reactivated = false;
        if (Number.isFinite(expMs) && expMs <= Date.now()) {
          try {
            const idToken = await u.getIdToken(true);
            const checkRes = await fetch("/api/auth/security-event", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({ action: "check_suspension" }),
            });
            const checkData: any = await checkRes.json().catch(() => ({}));
            if (checkRes.ok && checkData?.reactivated === true) {
              reactivated = true;
              const refreshedProfile = await getUserProfile(u.uid);
              if (refreshedProfile) activeProfile = refreshedProfile;
            }
          } catch {}
        }
        if (!reactivated) {
          const reason = (activeProfile as any).moderationReason || (activeProfile as any).suspensionReason || "";
          const suspendedUntil = expRaw ? (typeof expRaw?.toDate === "function" ? expRaw.toDate().toISOString() : String(expRaw)) : null;
          const suspensionDuration = (activeProfile as any).suspensionDuration || null;
          const decisionId = (activeProfile as any).decisionId || null;
          const formatted = formatBlockedAccountMessage("suspended", {
            reason,
            suspendedUntil,
            suspensionDuration,
            decisionId,
          });
          await firebaseSignOut(auth);
          const blockedErr: any = new Error(formatted.message);
          blockedErr.code = "ACCOUNT_SUSPENDED";
          blockedErr.title = formatted.title;
          blockedErr.reason = reason;
          blockedErr.suspendedUntil = suspendedUntil;
          blockedErr.suspensionDuration = suspensionDuration;
          blockedErr.decisionId = decisionId;
          throw blockedErr;
        }
      }
      if (activeProfile.status === "banned") {
        const reason = (activeProfile as any).moderationReason || (activeProfile as any).banReason || "";
        const decisionId = (activeProfile as any).decisionId || null;
        const appealReference = (activeProfile as any).appealReference || null;
        const formatted = formatBlockedAccountMessage("banned", {
          reason,
          decisionId,
          appealReference,
        });
        await firebaseSignOut(auth);
        const blockedErr: any = new Error(formatted.message);
        blockedErr.code = "ACCOUNT_BANNED";
        blockedErr.title = formatted.title;
        blockedErr.reason = reason;
        blockedErr.decisionId = decisionId;
        blockedErr.appealReference = appealReference;
        throw blockedErr;
      }
      if (activeProfile.status === "deleted") {
        const formatted = formatBlockedAccountMessage("deleted");
        await firebaseSignOut(auth);
        const blockedErr: any = new Error(formatted.message);
        blockedErr.code = "ACCOUNT_DELETED";
        blockedErr.title = formatted.title;
        throw blockedErr;
      }
    }

    if (u.email) {
      const cleanEmail = u.email.toLowerCase();
      await upsertUserProfile(u.uid, {
        email: cleanEmail,
        emailVerified: u.emailVerified,
        pendingEmail: null,
        status: u.emailVerified ? "active" : "pending_verification",
      });
      syncEmailToLocalStorage(u.uid, cleanEmail);
    }

    if (!u.emailVerified) {
      await upsertUserProfile(u.uid, { emailVerified: false, status: "pending_verification" });
      await firebaseSignOut(auth);
      throw new Error("Your email address is pending verification. Please verify your email before logging in.");
    }

    await logAuthEvent({
      event: "USER_EMAIL_LOGIN",
      method: "email_password",
      context: "email_password",
      outcome: "success",
      uid: u.uid,
      identifier: gmailCheck.cleanEmail,
      portal: "user",
    });

    return u;
  } catch (err: any) {
    await logAuthEvent({
      event: "USER_EMAIL_LOGIN",
      method: "email_password",
      context: "email_password",
      outcome: "failure",
      error: err,
      identifier: gmailCheck.cleanEmail,
      portal: "user",
    });
    if (
      err?.code === "ACCOUNT_SUSPENDED" ||
      err?.code === "ACCOUNT_BANNED" ||
      err?.code === "ACCOUNT_DELETED" ||
      (err.message &&
        (err.message.includes("currently disabled by the webmaster") ||
          err.message.startsWith("This is a Webmaster account") ||
          err.message.startsWith("Your LinkCloud account") ||
          err.message.startsWith("Account not found") ||
          err.message.startsWith("Your email address is pending verification") ||
          err.message.includes("Gmail")))
    ) {
      throw err;
    }
    const formattedError: any = new Error(
      formatAuthError(err, "Incorrect email or password. Please try again.", "email_password")
    );
    if (err?.code) formattedError.code = err.code;
    throw formattedError;
  }
}

export const signInWithEmail = loginUser;

export async function loginWithIdentifierPassword(
  identifier: string,
  password: string,
  portal: "user" | "webmaster" = "user"
): Promise<User> {
  const detected = detectLoginIdentifier(identifier);
  if (detected.kind === "invalid") {
    throw new Error(detected.error || "Enter a valid User ID, Gmail address, or +91 mobile number.");
  }
  if (!password) {
    throw new Error("Please enter your password.");
  }

  try {
    if (portal === "user") {
      const siteSettings = await getSiteSettings().catch(() => null);
      if (siteSettings?.emailLoginEnabled === false) {
        throw new Error("Password sign-in is currently disabled by the webmaster.");
      }
    }

    const res = await fetch("/api/auth/mobile-password-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: detected.normalized,
        password,
        portal,
      }),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data?.customToken) {
      const err: any = new Error(
        data?.error || "Incorrect credentials or password. Please try again."
      );
      err.status = res.status;
      if (data?.code) err.code = data.code;
      if (data?.title) err.title = data.title;
      if (data?.reason) err.reason = data.reason;
      if (data?.suspendedUntil) err.suspendedUntil = data.suspendedUntil;
      if (data?.suspensionDuration) err.suspensionDuration = data.suspensionDuration;
      if (data?.decisionId) err.decisionId = data.decisionId;
      if (data?.appealReference) err.appealReference = data.appealReference;
      const retryAfter = res.headers.get("Retry-After");
      if (typeof data?.retryAfter === "number") {
        err.retryAfter = data.retryAfter;
      } else if (retryAfter) {
        err.retryAfter = parseInt(retryAfter, 10);
      }
      throw err;
    }

    const cred = await signInWithCustomToken(auth, data.customToken);
    const u = cred.user;
    await u.reload().catch(() => {});

    const isWebmasterDoc = await checkWebmasterCollection(u.uid);
    const profile = await getUserProfile(u.uid);
    const accountIsWebmaster = Boolean(isWebmasterDoc || profile?.role === "webmaster");

    if (portal === "webmaster" && !accountIsWebmaster) {
      await firebaseSignOut(auth);
      throw new Error("This account is not authorized to access the Webmaster Portal.");
    }

    if (portal === "user" && accountIsWebmaster) {
      await firebaseSignOut(auth);
      toast.error("This is a Webmaster account. Please sign in from the Webmaster Login page.");
      if (typeof window !== "undefined") {
        window.location.href = "/webmaster/login";
      }
      throw new Error("This is a Webmaster account. Please sign in from the Webmaster Login page.");
    }

    if (profile) {
      if (profile.status === "suspended") {
        await firebaseSignOut(auth);
        const suspErr: any = new Error(
          portal === "webmaster"
            ? "Your Webmaster account is currently inactive."
            : "Your LinkCloud account has been suspended. Please contact the Webmaster."
        );
        suspErr.code = "ACCOUNT_SUSPENDED";
        suspErr.reason = profile.moderationReason || profile.suspensionReason;
        suspErr.suspendedUntil = profile.suspendedUntil;
        throw suspErr;
      }
      if (profile.status === "banned") {
        await firebaseSignOut(auth);
        const banErr: any = new Error(
          portal === "webmaster"
            ? "Your Webmaster account is currently inactive."
            : "Your LinkCloud account has been permanently banned. Please contact the Webmaster."
        );
        banErr.code = "ACCOUNT_BANNED";
        banErr.reason = profile.moderationReason || profile.banReason;
        banErr.decisionId = profile.decisionId;
        banErr.appealReference = profile.appealReference;
        throw banErr;
      }
      if (profile.status === "deleted") {
        await firebaseSignOut(auth);
        throw new Error("Account not found. Please verify your credentials or create a new account.");
      }
    }

    await logAuthEvent({
      event:
        portal === "webmaster"
          ? "WEBMASTER_PASSWORD_LOGIN"
          : detected.kind === "mobile"
          ? "USER_MOBILE_PASSWORD_LOGIN"
          : detected.kind === "username"
          ? "USER_ID_PASSWORD_LOGIN"
          : "USER_EMAIL_LOGIN",
      method: detected.kind === "mobile" ? "mobile_password" : "email_password",
      context: "email_password",
      outcome: "success",
      uid: u.uid,
      identifier: detected.normalized,
      portal,
    });

    return u;
  } catch (err: any) {
    await logAuthEvent({
      event: portal === "webmaster" ? "WEBMASTER_PASSWORD_LOGIN" : "USER_PASSWORD_LOGIN",
      method: detected.kind === "mobile" ? "mobile_password" : "email_password",
      context: "email_password",
      outcome: "failure",
      error: err,
      identifier: detected.normalized,
      portal,
    });
    throw err;
  }
}

export async function loginWithMobilePassword(
  phone: string,
  password: string,
  portal: "user" | "webmaster" = "user"
): Promise<User> {
  const mobileCheck = validateIndianMobile(phone);
  if (!mobileCheck.valid) {
    throw new Error("Invalid mobile number. Please check and try again.");
  }
  return loginWithIdentifierPassword(mobileCheck.formatted, password, portal);
}

export async function signInWithMobileOTP(
  phone: string,
  containerId: string = "recaptcha-container"
): Promise<ConfirmationResult> {
  const clean = phone.trim().replace(/\s+/g, "");
  const mobileCheck = validateIndianMobile(clean);
  if (!mobileCheck.valid) {
    throw new Error("Invalid mobile number. Please check and try again.");
  }

  try {
    const siteSettings = await getSiteSettings().catch(() => null);
    if (siteSettings?.mobileOtpLoginEnabled === false) {
      throw new Error("Mobile OTP login is currently disabled by the webmaster.");
    }
    let formattedPhone = clean;
    if (!formattedPhone.startsWith("+")) {
      if (formattedPhone.length === 10) {
        formattedPhone = `+91${formattedPhone}`;
      } else {
        formattedPhone = `+${formattedPhone}`;
      }
    }

    const verifier = setupRecaptcha(containerId);
    if (!verifier) {
      throw new Error("Failed to initialize reCAPTCHA verifier.");
    }

    const res = await signInWithPhoneNumber(auth, formattedPhone, verifier);
    await logAuthEvent({
      event: "USER_OTP_SEND",
      method: "mobile_otp",
      context: "mobile_otp",
      outcome: "success",
      identifier: formattedPhone,
      portal: "user",
    });
    return res;
  } catch (err: any) {
    await logAuthEvent({
      event: "USER_OTP_SEND",
      method: "mobile_otp",
      context: "mobile_otp",
      outcome: "failure",
      error: err,
      identifier: clean,
      portal: "user",
    });
    throw new Error(formatAuthError(err, "Invalid mobile number. Please check and try again.", "mobile_otp"));
  }
}

export async function sendPhoneLinkOTP(
  phone: string,
  containerId: string = "phone-modal-recaptcha"
): Promise<ConfirmationResult> {
  const clean = phone.trim().replace(/\s+/g, "");
  const mobileCheck = validateIndianMobile(clean);
  if (!mobileCheck.valid) {
    throw new Error("Invalid mobile number. Please check and try again.");
  }
  if (!auth.currentUser) {
    throw new Error("Please sign in again before verifying a mobile number.");
  }

  let formattedPhone = clean;
  if (!formattedPhone.startsWith("+")) {
    if (formattedPhone.length === 10) {
      formattedPhone = `+91${formattedPhone}`;
    } else {
      formattedPhone = `+${formattedPhone}`;
    }
  }

  try {
    const verifier = setupRecaptcha(containerId);
    if (!verifier) {
      throw new Error("Failed to initialize reCAPTCHA verifier.");
    }
    const res = await signInWithPhoneNumber(auth, formattedPhone, verifier);
    await logAuthEvent({
      event: "USER_PHONE_LINK_OTP_SEND",
      method: "mobile_otp",
      context: "mobile_otp",
      outcome: "success",
      uid: auth.currentUser.uid,
      identifier: formattedPhone,
      portal: "user",
    });
    return res;
  } catch (err: any) {
    await logAuthEvent({
      event: "USER_PHONE_LINK_OTP_SEND",
      method: "mobile_otp",
      context: "mobile_otp",
      outcome: "failure",
      error: err,
      uid: auth.currentUser?.uid || null,
      identifier: clean,
      portal: "user",
    });
    throw new Error(formatAuthError(err, "Invalid mobile number. Please check and try again.", "mobile_otp"));
  }
}

export async function linkMobileWithOTP(
  confirmationResult: ConfirmationResult,
  code: string
): Promise<User> {
  const targetUser = auth.currentUser;
  if (!targetUser) {
    throw new Error("Your session expired. Please sign in again before linking your mobile number.");
  }

  const cred = PhoneAuthProvider.credential(confirmationResult.verificationId, code.trim());
  const alreadyHasPhoneProvider = targetUser.providerData.some(
    (p) => p.providerId === "phone"
  );

  try {
    if (alreadyHasPhoneProvider) {
      await updatePhoneNumber(targetUser, cred);
    } else {
      try {
        await linkWithCredential(targetUser, cred);
      } catch (linkErr: any) {
        if (linkErr?.code === "auth/provider-already-linked") {
          await updatePhoneNumber(targetUser, cred);
        } else {
          throw linkErr;
        }
      }
    }

    await targetUser.getIdToken(true).catch(() => {});
    await targetUser.reload().catch(() => {});

    await logAuthEvent({
      event: "USER_PHONE_LINK_VERIFY",
      method: "mobile_otp",
      context: "mobile_otp",
      outcome: "success",
      uid: targetUser.uid,
      identifier: targetUser.phoneNumber,
      portal: "user",
    });

    return auth.currentUser || targetUser;
  } catch (err: any) {
    await logAuthEvent({
      event: "USER_PHONE_LINK_VERIFY",
      method: "mobile_otp",
      context: "mobile_otp",
      outcome: "failure",
      error: err,
      uid: targetUser.uid,
      portal: "user",
    });
    throw err;
  }
}

export async function verifyOTP(
  confirmationResult: ConfirmationResult,
  code: string
): Promise<User> {
  try {
    const result = await confirmationResult.confirm(code);
    const u = result.user;

    const isWebmasterDoc = await checkWebmasterCollection(u.uid);
    const profile = await getUserProfile(u.uid);

    if (isWebmasterDoc || profile?.role === "webmaster") {
      await firebaseSignOut(auth);
      toast.error("This is a Webmaster account. Please sign in from the Webmaster Login page.");
      if (typeof window !== "undefined") {
        window.location.href = "/webmaster/login";
      }
      throw new Error("This is a Webmaster account. Please sign in from the Webmaster Login page.");
    }

    if (profile) {
      if (profile.status === "suspended") {
        await firebaseSignOut(auth);
        throw new Error("Your LinkCloud account has been suspended. Please contact the Webmaster.");
      }
      if (profile.status === "banned") {
        await firebaseSignOut(auth);
        throw new Error("Your LinkCloud account has been permanently banned. Please contact the Webmaster.");
      }
      if (profile.status === "deleted") {
        await firebaseSignOut(auth);
        throw new Error("Account not found. Your previous LinkCloud account has been permanently deleted. Please create a new account.");
      }
      await logAuthEvent({
        event: "USER_OTP_VERIFY",
        method: "mobile_otp",
        context: "mobile_otp",
        outcome: "success",
        uid: u.uid,
        identifier: u.phoneNumber,
        portal: "user",
      });
      return u;
    } else {
      // Provision canonical sequential user via server API
      const idToken = await u.getIdToken();
      const response = await fetch("/api/auth/provision-phone-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      });
      const resData = await response.json().catch(() => ({}));
      if (response.ok && resData?.customToken) {
        const cred = await signInWithCustomToken(auth, resData.customToken);
        await logAuthEvent({
          event: "USER_OTP_PROVISION_LOGIN",
          method: "mobile_otp",
          context: "mobile_otp",
          outcome: "success",
          uid: cred.user.uid,
          identifier: cred.user.phoneNumber,
          portal: "user",
        });
        return cred.user;
      }

      await firebaseSignOut(auth);
      throw new Error(resData?.error || "Failed to provision canonical Phone user session. Please try again.");
    }
  } catch (err: any) {
    await logAuthEvent({
      event: "USER_OTP_VERIFY",
      method: "mobile_otp",
      context: "mobile_otp",
      outcome: "failure",
      error: err,
      portal: "user",
    });
    if (
      err.message &&
      (err.message.startsWith("Your LinkCloud account") ||
        err.message.startsWith("Account not found") ||
        err.message.startsWith("This is a Webmaster account"))
    ) {
      throw err;
    }
    throw new Error(formatAuthError(err, "Invalid OTP. Please try again.", "mobile_otp"));
  }
}

export async function registerWithEmail(data: {
  fullName: string;
  dob: string;
  email: string;
  phone: string;
  password: string;
}): Promise<User> {
  const { fullName, dob, email, phone, password } = data;

  // 1. Validate Full Name
  const nameCheck = validateFullName(fullName);
  if (!nameCheck.valid) {
    throw new Error(nameCheck.error || "Full Name must contain at least 3 letters.");
  }

  // 2. Validate DOB (Age >= 18)
  const dobCheck = validateDob(dob);
  if (!dobCheck.valid) {
    throw new Error(dobCheck.error || "You must be at least 18 years old.");
  }

  // 3. Validate Gmail Address
  const gmailCheck = validateGmailAddress(email);
  if (!gmailCheck.valid) {
    throw new Error(gmailCheck.error || "Only Gmail addresses are allowed.");
  }

  // 4. Validate Indian Mobile
  const phoneCheck = validateIndianMobile(phone);
  if (!phoneCheck.valid) {
    throw new Error(phoneCheck.error || "Enter a valid Indian mobile number.");
  }

  // 5. Validate Password Strength
  const passCheck = validatePasswordStrength(password);
  if (!passCheck.valid) {
    throw new Error(passCheck.error || "Password must contain uppercase, lowercase, number and special character.");
  }

  // Server-side /api/auth/provision-user enforces email & mobile uniqueness atomically
  // All validations passed! Provision canonical sequential user via server API
  try {
    const response = await fetch("/api/auth/provision-user", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: fullName.trim(),
        dob,
        email: gmailCheck.cleanEmail,
        phone: phoneCheck.formatted,
        password,
      }),
    });

    const resData = await response.json().catch(() => ({}));
    if (!response.ok || !resData?.customToken) {
      throw new Error(resData?.error || "Registration failed on server. Please try again.");
    }

    const cred = await signInWithCustomToken(auth, resData.customToken);
    const u = cred.user;

    try {
      await safeSendEmailVerification(u, `/acctmgmt?mode=verifyEmail&uid=${u.uid}`);
    } catch (err) {
      console.warn("Could not send verification email:", err);
    }

    await logAuthEvent({
      event: "USER_REGISTER",
      method: "registration",
      context: "email_password",
      outcome: "success",
      uid: u.uid,
      identifier: gmailCheck.cleanEmail,
      portal: "user",
    });

    return u;
  } catch (err: any) {
    await logAuthEvent({
      event: "USER_REGISTER",
      method: "registration",
      context: "email_password",
      outcome: "failure",
      error: err,
      identifier: gmailCheck.cleanEmail,
      portal: "user",
    });
    throw new Error(formatAuthError(err));
  }
}

export async function sendPasswordResetLink(email: string): Promise<void> {
  const cleanEmail = email ? email.trim() : "";
  if (!cleanEmail) {
    throw new Error("Please enter your email address.");
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(cleanEmail)) {
    throw new Error("Please enter a valid email address.");
  }

  // Client-side rate limiting backup to prevent accidental rapid double-submits
  if (typeof window !== "undefined" && window.localStorage) {
    const storageKey = `pwd_reset_timestamps_${cleanEmail.toLowerCase()}`;
    const raw = window.localStorage.getItem(storageKey);
    let timestamps: number[] = [];
    try {
      if (raw) timestamps = JSON.parse(raw);
    } catch {}

    const now = Date.now();
    const pastHourTimestamps = timestamps.filter((t) => now - t < HOURLY_RATE_LIMIT_WINDOW_MS);

    const lastSent = pastHourTimestamps[pastHourTimestamps.length - 1];
    if (lastSent && now - lastSent < RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - lastSent)) / MS_PER_SECOND);
      const cooldownErr: any = new Error(
        `Please wait ${waitSec} seconds before requesting another password reset link.`
      );
      cooldownErr.status = 429;
      cooldownErr.retryAfter = waitSec;
      throw cooldownErr;
    }

    if (pastHourTimestamps.length >= HOURLY_RATE_LIMIT_MAX) {
      const limitErr: any = new Error(
        `Maximum ${HOURLY_RATE_LIMIT_MAX} password reset requests per hour limit reached. Please try again later.`
      );
      limitErr.status = 429;
      throw limitErr;
    }

    try {
      // Authoritative server-side cooldown & 5/hr limiter check
      const rateRes = await fetch("/api/auth/security-event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_rate_check", email: cleanEmail }),
      }).catch(() => null);

      if (rateRes && !rateRes.ok) {
        const rateData: any = await rateRes.json().catch(() => ({}));
        if (rateRes.status === 429 || rateRes.status === 400) {
          const rateErr: any = new Error(
            rateData?.error || "Too many password reset requests. Please try again shortly."
          );
          rateErr.status = rateRes.status;
          if (typeof rateData?.retryAfter === "number") {
            rateErr.retryAfter = rateData.retryAfter;
          }
          throw rateErr;
        }
      }

      await safeSendPasswordResetEmail(auth, cleanEmail, `/acctmgmt?mode=resetPassword`);
      pastHourTimestamps.push(now);
      window.localStorage.setItem(storageKey, JSON.stringify(pastHourTimestamps));

      await logAuthEvent({
        event: "PASSWORD_RESET_REQUEST",
        method: "password_reset",
        context: "password_reset",
        outcome: "success",
        identifier: cleanEmail,
      });
    } catch (err: any) {
      await logAuthEvent({
        event: "PASSWORD_RESET_REQUEST",
        method: "password_reset",
        context: "password_reset",
        outcome: "failure",
        error: err,
        identifier: cleanEmail,
      });
      if (err?.status === 429 || err?.status === 400) {
        throw err;
      }
      const code = err?.code || "";
      const msg = String(err?.message || "");
      if (code === "auth/too-many-requests" || msg.includes("too-many-requests")) {
        throw new Error("Too many password reset requests. Please wait a few minutes before trying again.");
      }
      if (code === "auth/user-not-found") {
        // Account enumeration defense: Suppress existence disclosure to external callers
        return;
      }
      throw new Error(formatAuthError(err, "Unable to process password reset request. Please try again.", "password_reset"));
    }
  } else {
    try {
      await safeSendPasswordResetEmail(auth, cleanEmail, `/acctmgmt?mode=resetPassword`);
      await logAuthEvent({
        event: "PASSWORD_RESET_REQUEST",
        method: "password_reset",
        context: "password_reset",
        outcome: "success",
        identifier: cleanEmail,
      });
    } catch (err: any) {
      await logAuthEvent({
        event: "PASSWORD_RESET_REQUEST",
        method: "password_reset",
        context: "password_reset",
        outcome: "failure",
        error: err,
        identifier: cleanEmail,
      });
      const code = err?.code || "";
      if (code === "auth/user-not-found") {
        return; // Suppress enumeration
      }
      throw new Error(formatAuthError(err, "Unable to process password reset request. Please try again.", "password_reset"));
    }
  }
}

export async function resendVerificationEmail(user: User): Promise<void> {
  const targetUser = auth.currentUser || user;
  let idToken = "";
  try {
    idToken = await targetUser.getIdToken(true);
  } catch (tokenErr) {
    console.warn("[EMAIL RESEND] Token force-refresh notice in resendVerificationEmail:", tokenErr);
  }

  if (idToken) {
    try {
      const rateRes = await fetch("/api/auth/security-event", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ action: "verify_rate_check" }),
      });
      if (rateRes.status === 429) {
        const rateData: any = await rateRes.json().catch(() => ({}));
        const retryHeader = rateRes.headers.get("Retry-After");
        const retryAfter =
          typeof rateData?.retryAfter === "number"
            ? rateData.retryAfter
            : retryHeader
            ? parseInt(retryHeader, 10)
            : undefined;
        const rateErr: any = new Error(
          rateData?.error ||
            `Maximum ${HOURLY_RATE_LIMIT_MAX} verification emails per hour limit reached. Please try again later.`
        );
        rateErr.status = 429;
        if (typeof retryAfter === "number" && Number.isFinite(retryAfter)) {
          rateErr.retryAfter = retryAfter;
        }
        throw rateErr;
      }
    } catch (rateErr: any) {
      if (rateErr?.status === 429) throw rateErr;
    }
  }

  if (typeof window !== "undefined" && window.localStorage) {
    const storageKey = `resend_email_timestamps_${targetUser.uid}`;
    const raw = window.localStorage.getItem(storageKey);
    let timestamps: number[] = [];
    try {
      if (raw) timestamps = JSON.parse(raw);
    } catch {}

    const now = Date.now();
    const pastHourTimestamps = timestamps.filter((t) => now - t < HOURLY_RATE_LIMIT_WINDOW_MS);

    const lastSent = pastHourTimestamps[pastHourTimestamps.length - 1];
    if (lastSent && now - lastSent < RESEND_COOLDOWN_MS) {
      const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - lastSent)) / MS_PER_SECOND);
      throw new Error(`Please wait ${waitSec} seconds before requesting another verification email.`);
    }

    if (pastHourTimestamps.length >= HOURLY_RATE_LIMIT_MAX) {
      throw new Error(
        `Maximum ${HOURLY_RATE_LIMIT_MAX} verification emails per hour limit reached. Please try again later.`
      );
    }

    try {
      await safeSendEmailVerification(targetUser, `/acctmgmt?mode=verifyEmail&uid=${targetUser.uid}`);
      pastHourTimestamps.push(now);
      window.localStorage.setItem(storageKey, JSON.stringify(pastHourTimestamps));
      await logAuditEvent("Resent Verification Email", `Resent verification email to ${targetUser.email}`, targetUser.email || "", targetUser.uid);
    } catch (err: any) {
      const code = err?.code || "";
      const msg = String(err?.message || "");
      if (code === "auth/too-many-requests" || msg.includes("too-many-requests")) {
        throw new Error("Too many requests. Please wait a few minutes before trying again.");
      }
      throw new Error(formatAuthError(err, "Unable to verify email address. Please request a new verification link.", "email_verification"));
    }
  } else {
    try {
      await safeSendEmailVerification(targetUser, `/acctmgmt?mode=verifyEmail&uid=${targetUser.uid}`);
    } catch (err: any) {
      throw new Error(formatAuthError(err, "Unable to verify email address. Please request a new verification link.", "email_verification"));
    }
  }
}

export async function updateUserPassword(
  user: User,
  currentPass: string,
  newPass: string,
  portal: "webmaster" | "user" = "user"
): Promise<void> {
  if (!currentPass || !currentPass.trim()) {
    throw new Error("Current password is required.");
  }
  if (!newPass || !newPass.trim()) {
    throw new Error("New password is required.");
  }
  if (currentPass === newPass) {
    throw new Error("New password must be different from your current password.");
  }

  const passCheck = validatePasswordStrength(newPass, {
    email: user.email || undefined,
    displayName: user.displayName || undefined,
    phone: user.phoneNumber || undefined,
  });
  if (!passCheck.valid) {
    throw new Error(passCheck.error || "New password does not meet requirements.");
  }

  try {
    await user.reload().catch(() => {});
    await user.getIdToken(true);
    if (!user.email) throw new Error("Email address required to update password.");
    const cred = EmailAuthProvider.credential(user.email, currentPass);
    await reauthenticateWithCredential(user, cred);
    await updatePassword(user, newPass);
    try {
      const freshToken = await user.getIdToken(true);
      if (freshToken) {
        await fetch("/api/auth/security-event", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${freshToken}`,
          },
          body: JSON.stringify({ action: "password_updated", ...getClientDeviceInfo() }),
        }).catch(() => {});
      }
    } catch {}
    await logAuthEvent({
      event: "PASSWORD_CHANGED",
      method: "password_change",
      context: "email_password",
      outcome: "success",
      uid: user.uid,
      identifier: user.email,
      portal,
    });
  } catch (err: any) {
    await logAuthEvent({
      event: "PASSWORD_CHANGED",
      method: "password_change",
      context: "email_password",
      outcome: "failure",
      error: err,
      uid: user.uid,
      identifier: user.email,
      portal,
    });
    const code = err?.code || "";
    const msg = String(err?.message || "");
    if (
      code === "auth/wrong-password" ||
      code === "auth/invalid-credential" ||
      msg.includes("wrong-password") ||
      msg.includes("invalid-credential")
    ) {
      throw new Error("Incorrect current password. Please re-enter your existing password.");
    }
    if (code === "auth/requires-recent-login" || msg.includes("requires-recent-login")) {
      throw new Error("Your session requires recent verification. Please sign in again and retry.");
    }
    if (code === "auth/user-token-expired" || msg.includes("token-expired")) {
      throw new Error("Your session has expired. Please sign in again.");
    }
    if (code === "auth/too-many-requests" || msg.includes("too-many-requests")) {
      throw new Error("Too many failed attempts. Please wait a few minutes before trying again.");
    }
    if (code === "auth/weak-password" || msg.includes("weak-password")) {
      throw new Error("The chosen password is too weak. Please use a stronger combination of letters, numbers, and symbols.");
    }
    throw new Error(formatAuthError(err));
  }
}

export async function changePassword(
  currentPass: string,
  newPass: string,
  portal: "webmaster" | "user" = "user"
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error("Authentication required. Please sign in to update your password.");
  }
  return updateUserPassword(currentUser, currentPass, newPass, portal);
}

export { TOKEN_TTL_MS, RESEND_COOLDOWN_MS };

export async function getActiveEmailChangeRequest(userId: string): Promise<EmailChangeRequest | null> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return null;

    // Check user's direct active email change document first
    try {
      const userActiveRef = doc(db, `users/${userId}/emailChanges`, "active");
      const userActiveSnap = await getDoc(userActiveRef);
      if (userActiveSnap.exists()) {
        const d = userActiveSnap.data();
        const rawStatus = String(d.status || "").toLowerCase();
        return {
          requestId: d.requestId || `req_${userId}_${d.createdAt || Date.now()}`,
          userId,
          oldEmail: d.oldEmail || "",
          newEmail: d.targetEmail || d.newEmail || "",
          status: (rawStatus === "verified" ? "verified" : rawStatus === "cancelled" ? "cancelled" : rawStatus === "superseded" ? "superseded" : rawStatus === "expired" ? "expired" : "pending") as any,
          createdAt: d.createdAt || Date.now(),
          expiresAt: d.expiresAt || (Date.now() + TOKEN_TTL_MS),
          version: d.version || 1,
          updatedAt: d.updatedAt || Date.now(),
        };
      }
    } catch (uErr) {
      console.warn("[EMAIL REQUEST] User active doc check notice:", uErr);
    }

    const reqsRef = collection(db, "emailChangeRequests");
    const q = query(
      reqsRef,
      where("userId", "==", userId)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    
    // Sort docs by createdAt desc to get the most recent request
    const docs = snap.docs.map(d => ({ requestId: d.id, ...d.data() } as EmailChangeRequest));
    docs.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return docs[0] || null;
  } catch (err) {
    console.warn("[EMAIL REQUEST] Error fetching active email change request:", err);
    return null;
  }
}

export async function getEmailChangeRequestById(requestId: string): Promise<EmailChangeRequest | null> {
  try {
    if (!db || typeof db !== "object" || !("app" in db)) return null;
    const docRef = doc(db, "emailChangeRequests", requestId);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      return { requestId: snap.id, ...snap.data() } as EmailChangeRequest;
    }
    return null;
  } catch (err) {
    console.warn("[EMAIL REQUEST] Error fetching email change request by id:", err);
    return null;
  }
}

export async function markActiveEmailRequestExpired(userId: string): Promise<void> {
  try {
    if (!db || typeof db !== "object" || !("app" in db) || !userId) return;
    // emailChangeRequests is strictly server-managed (SEC-01); only update the owner's local projection.
    await setDoc(
      doc(db, `users/${userId}/emailChanges`, "active"),
      { status: "EXPIRED", updatedAt: Date.now() },
      { merge: true }
    ).catch(() => {});
  } catch (err) {
    console.warn("[EMAIL REQUEST] Error marking request as expired:", err);
  }
}

export async function invalidateUserPendingEmailRequests(_userId: string, _exceptRequestId?: string): Promise<void> {
  // Superseded/cancelled transitions on emailChangeRequests are performed atomically server-side
  // inside /api/email-change/{request,resend,cancel} (SEC-01).
}

export async function updateUserEmailAddress(
  user: User,
  newEmail: string,
  currentPass: string,
  displayName?: string
): Promise<{ requestId: string; expiresAt: number; newEmail: string; nextAllowedAt?: number }> {
  const targetUser = auth.currentUser || user;
  try {
    await targetUser.getIdToken(true);
  } catch (tokenErr) {
    console.warn("[EMAIL CHANGE] Token force-refresh notice:", tokenErr);
  }

  const cleanInput = newEmail ? newEmail.trim().toLowerCase() : "";
  if (!cleanInput || !STRICT_EMAIL_REGEX.test(cleanInput)) {
    throw new Error("Please enter a valid, active email address.");
  }

  const gmailCheck = validateGmailAddress(newEmail);
  if (!gmailCheck.valid) {
    throw new Error(gmailCheck.error || "Please enter a valid, active email address.");
  }

  if (displayName && displayName.trim()) {
    try {
      await updateProfile(user, { displayName: displayName.trim() });
      await upsertUserProfile(user.uid, { displayName: displayName.trim() });
    } catch (e) {
      console.warn("Failed to sync displayName before sending verification email:", e);
    }
  }

  try {
    await user.reload().catch(() => {});
  } catch (e) {
    console.warn("User reload failed before email update:", e);
  }

  if (!user.email) {
    throw new Error("Current email address is required.");
  }

  if (user.email.toLowerCase() === gmailCheck.cleanEmail.toLowerCase()) {
    throw new Error("New email must be different from your current email.");
  }

  // Authoritative uniqueness check is performed server-side by /api/email-change/request (HTTP 409)

  // 1. Re-authenticate user with current password
  try {
    const cred = EmailAuthProvider.credential(user.email, currentPass);
    await reauthenticateWithCredential(user, cred);
  } catch (err: any) {
    console.warn("[EMAIL CHANGE] Re-authentication error:", err?.code || err?.message);
    await logAuthEvent({
      event: "EMAIL_CHANGE_REQUEST",
      method: "email_change",
      context: "email_password",
      outcome: "failure",
      error: err,
      uid: user.uid,
      identifier: gmailCheck.cleanEmail,
      portal: "user",
    });
    const code = err?.code || "";
    const msg = String(err?.message || "");
    if (
      code === "auth/wrong-password" ||
      code === "auth/invalid-credential" ||
      code === "auth/invalid-login-credentials" ||
      msg.includes("wrong-password") ||
      msg.includes("invalid-credential") ||
      msg.includes("invalid-login-credentials")
    ) {
      throw new Error("Incorrect password. Please enter your current password and try again.");
    }
    if (code === "auth/requires-recent-login" || msg.includes("requires-recent-login")) {
      throw new Error("Please sign in again to continue.");
    }
    if (code === "auth/invalid-email" || msg.includes("invalid-email")) {
      throw new Error("Please enter a valid, active email address.");
    }
    throw new Error(formatAuthError(err));
  }

  // 2. Invalidate all previous pending requests before creating new one
  await invalidateUserPendingEmailRequests(user.uid);

  // 3. Send verification email via custom server API (/api/email-change/request) exclusively
  // Server is the authoritative creator of the email-change request and active document
  let customApiRequestId = "";
  let customApiExpiresAt = 0;
  let customApiNextAllowedAt = 0;

  try {
    const idToken = await user.getIdToken();
    const res = await fetch("/api/email-change/request", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        newEmail: gmailCheck.cleanEmail.toLowerCase(),
        currentEmail: user.email?.toLowerCase(),
      }),
    });

    if (res.ok) {
      const data: any = await res.json();
      if (data.success) {
        customApiRequestId = data.requestId;
        customApiExpiresAt = data.expiresAt;
        customApiNextAllowedAt = data.nextAllowedAt;
      }
    } else {
      const errData: any = await res.json().catch(() => ({}));
      if (res.status === 429) {
        const retryAfterHeader = res.headers.get("Retry-After");
        const retryAfterNum = typeof errData.retryAfter === "number"
          ? errData.retryAfter
          : retryAfterHeader
          ? parseInt(retryAfterHeader, 10)
          : undefined;
        const err: any = new Error(errData.error || "Please wait before requesting another verification email.");
        err.status = 429;
        err.retryAfter = typeof retryAfterNum === "number" && !isNaN(retryAfterNum) ? retryAfterNum : undefined;
        throw err;
      }
      if (res.status === 409) {
        throw new Error("This Gmail is already registered.");
      }
      throw new Error(errData.error || `Unable to send verification email (${res.status}). Please try again.`);
    }
  } catch (apiErr: any) {
    console.error("[EMAIL REQUEST] Custom server email dispatch failed:", apiErr);
    throw apiErr;
  }

  const now = Date.now();
  const finalRequestId = customApiRequestId || `req_${user.uid}_${now}`;
  const finalExpiresAt = customApiExpiresAt || (now + TOKEN_TTL_MS);
  const finalNextAllowedAt = customApiNextAllowedAt || (now + RESEND_COOLDOWN_MS);

  // 4. Store pending email & request reference locally and in user profile
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(`pending_email_${user.uid}`, gmailCheck.cleanEmail.toLowerCase());
      window.localStorage.setItem(`pending_email_req_${user.uid}`, finalRequestId);
      window.localStorage.setItem(`pending_email_expires_${user.uid}`, String(finalExpiresAt));
      window.localStorage.setItem(`resend_email_change_${user.uid}`, String(finalNextAllowedAt));
    }
    await upsertUserProfile(user.uid, {
      pendingEmail: gmailCheck.cleanEmail.toLowerCase(),
      activeEmailChangeRequestId: finalRequestId,
    });
    await logEmailChangeHistory({
      uid: user.uid,
      oldEmail: user.email.toLowerCase(),
      newEmail: gmailCheck.cleanEmail.toLowerCase(),
      changedOn: null,
      device: typeof navigator !== "undefined" ? navigator.userAgent : "Browser",
      status: "pending",
    });
    await logAuditEvent("Verification Sent", `Verification email sent to ${gmailCheck.cleanEmail}`, user.email, user.uid);
    await logAuthEvent({
      event: "EMAIL_CHANGE_REQUEST",
      method: "email_change",
      context: "email_verification",
      outcome: "success",
      uid: user.uid,
      identifier: gmailCheck.cleanEmail,
      portal: "user",
    });
  } catch (e) {
    console.warn("[EMAIL CHANGE] Failed to update pending user logs:", e);
  }

  return {
    requestId: finalRequestId,
    expiresAt: finalExpiresAt,
    newEmail: gmailCheck.cleanEmail.toLowerCase(),
    nextAllowedAt: finalNextAllowedAt,
  };
}

export async function resendPendingEmailVerification(
  user: User,
  pendingEmail: string
): Promise<{ requestId: string; expiresAt: number; newEmail: string; nextAllowedAt?: number }> {
  const targetUser = auth.currentUser || user;
  try {
    await targetUser.getIdToken(true);
  } catch (tokenErr) {
    console.warn("[EMAIL RESEND] Token force-refresh notice:", tokenErr);
  }

  const cleanInput = pendingEmail ? pendingEmail.trim().toLowerCase() : "";
  if (!cleanInput || !STRICT_EMAIL_REGEX.test(cleanInput)) {
    throw new Error("Please enter a valid, active email address.");
  }

  const gmailCheck = validateGmailAddress(pendingEmail);
  if (!gmailCheck.valid) {
    throw new Error(gmailCheck.error || "Please enter a valid, active email address.");
  }

  // Check if active request is already verified
  const activeReq = await getActiveEmailChangeRequest(user.uid);
  if (activeReq && activeReq.status === "verified") {
    throw new Error("Email verification has already been completed. Please click 'Refresh Verification Status' to finish the email change.");
  }

  // 60-second cooldown check in localStorage
  if (typeof window !== "undefined" && window.localStorage) {
    const cooldownKey = `resend_email_change_${user.uid}`;
    const storedVal = Number(window.localStorage.getItem(cooldownKey) || 0);
    const now = Date.now();
    let remaining = 0;
    if (storedVal > now) {
      remaining = Math.ceil((storedVal - now) / 1000);
    } else if (storedVal > 0 && now - storedVal < RESEND_COOLDOWN_MS) {
      remaining = Math.ceil((RESEND_COOLDOWN_MS - (now - storedVal)) / MS_PER_SECOND);
    }
    if (remaining > 0) {
      const err: any = new Error(`Please wait ${remaining}s before requesting another verification email.`);
      err.status = 429;
      err.retryAfter = remaining;
      throw err;
    }
  }

  // Send verification email via custom server API (/api/email-change/resend) exclusively
  let resendRequestId = "";
  let resendExpiresAt = 0;
  let resendNextAllowedAt = 0;

  try {
    const idToken = await targetUser.getIdToken();
    const res = await fetch("/api/email-change/resend", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        pendingEmail: gmailCheck.cleanEmail.toLowerCase(),
        uid: targetUser.uid,
      }),
    });

    if (res.ok) {
      const data: any = await res.json();
      if (data.success) {
        resendRequestId = data.requestId;
        resendExpiresAt = data.expiresAt;
        resendNextAllowedAt = data.nextAllowedAt;
      }
    } else {
      const errData: any = await res.json().catch(() => ({}));
      if (res.status === 429) {
        const retryAfterHeader = res.headers.get("Retry-After");
        const retryAfterNum = typeof errData.retryAfter === "number"
          ? errData.retryAfter
          : retryAfterHeader
          ? parseInt(retryAfterHeader, 10)
          : undefined;
        const err: any = new Error(errData.error || "Please wait before requesting another verification email.");
        err.status = 429;
        err.retryAfter = typeof retryAfterNum === "number" && !isNaN(retryAfterNum) ? retryAfterNum : undefined;
        throw err;
      }
      throw new Error(errData.error || `Unable to resend verification email (${res.status}). Please try again.`);
    }
  } catch (apiErr: any) {
    console.error("[EMAIL RESEND] Custom server resend failed:", apiErr);
    throw apiErr;
  }

  // Invalidate previous requests as superseded
  const prevVersion = activeReq?.version || 1;
  await invalidateUserPendingEmailRequests(user.uid);

  // Create new active request with 5-minute TTL
  const now = Date.now();
  const requestId = resendRequestId || `req_${user.uid}_${now}`;
  const expiresAt = resendExpiresAt || (now + TOKEN_TTL_MS);
  const finalNextAllowedAt = resendNextAllowedAt || (now + RESEND_COOLDOWN_MS);

  const newReqDoc: EmailChangeRequest = {
    requestId,
    userId: user.uid,
    oldEmail: user.email?.toLowerCase() || "",
    newEmail: gmailCheck.cleanEmail.toLowerCase(),
    status: "pending",
    createdAt: now,
    expiresAt,
    version: prevVersion + 1,
    updatedAt: now,
  };

  try {
    const activeDocRef = doc(db, `users/${user.uid}/emailChanges`, "active");
    // emailChangeRequests is strictly server-managed via /api/email-change/resend (SEC-01).
    await setDoc(activeDocRef, {
      version: newReqDoc.version,
      status: "PENDING",
      targetEmail: gmailCheck.cleanEmail.toLowerCase(),
      createdAt: now,
      expiresAt,
      requestId,
      updatedAt: now,
    });
  } catch (e) {
    console.warn("[EMAIL RESEND] Error saving new request doc:", e);
  }

  if (typeof window !== "undefined" && window.localStorage) {
    window.localStorage.setItem(`resend_email_change_${targetUser.uid}`, String(finalNextAllowedAt));
    window.localStorage.setItem(`pending_email_${targetUser.uid}`, gmailCheck.cleanEmail.toLowerCase());
    window.localStorage.setItem(`pending_email_req_${targetUser.uid}`, requestId);
    window.localStorage.setItem(`pending_email_expires_${targetUser.uid}`, String(expiresAt));
  }
  await upsertUserProfile(targetUser.uid, {
    pendingEmail: gmailCheck.cleanEmail.toLowerCase(),
    activeEmailChangeRequestId: requestId,
  });
  await logAuditEvent("Verification Resent", `Verification email resent to ${gmailCheck.cleanEmail}`, targetUser.email || "", targetUser.uid);

  return {
    requestId,
    expiresAt,
    newEmail: gmailCheck.cleanEmail.toLowerCase(),
    nextAllowedAt: finalNextAllowedAt,
  };
}

let globalCancelCounter = 0;

export async function cancelPendingEmailChange(user: User, pendingEmail?: string | null): Promise<void> {
  const invocationId = `cancel_${++globalCancelCounter}_${Date.now()}`;
  try {
    // Check if active request is already verified
    const activeReq = await getActiveEmailChangeRequest(user.uid);
    if (activeReq && activeReq.status === "verified") {
      throw new Error("Email verification has already been completed. Please click 'Refresh Verification Status' to finish the email change.");
    }

    // 1. Mark active request as cancelled in Firestore and via server API
    try {
      const idToken = await user.getIdToken();
      await fetch("/api/email-change/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
      }).catch((e) => console.warn("[EMAIL CANCEL] Server API notice:", e));
    } catch (tokenErr) {
      console.warn("[EMAIL CANCEL] Token retrieval notice:", tokenErr);
    }

    // emailChangeRequests cancellation is executed server-side via /api/email-change/cancel (SEC-01).

    try {
      await setDoc(doc(db, `users/${user.uid}/emailChanges`, "active"), {
        status: "CANCELLED",
        updatedAt: Date.now(),
      }, { merge: true }).catch(() => {});
    } catch (cErr) {
      console.warn("[EMAIL CANCEL] Active doc cancellation notice:", cErr);
    }

    // Also mark any other pending requests for this user as cancelled
    await invalidateUserPendingEmailRequests(user.uid);

    // 2. Clear localStorage
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.removeItem(`pending_email_${user.uid}`);
      window.localStorage.removeItem(`pending_email_req_${user.uid}`);
      window.localStorage.removeItem(`pending_email_expires_${user.uid}`);
      window.localStorage.removeItem(`resend_email_change_${user.uid}`);
    }

    // 3. Clear user profile
    await upsertUserProfile(user.uid, {
      pendingEmail: null,
      activeEmailChangeRequestId: null,
    });

    if (pendingEmail) {
      await updateEmailHistoryStatus(user.uid, pendingEmail, "cancelled");
    }
    await logAuditEvent("Cancelled", `Email change request cancelled for ${user.email}`, user.email || "", user.uid);
  } catch (e: any) {
    console.warn(`[EMAIL CANCEL] invocation=${invocationId} result=error:`, e);
    throw e;
  }
}

export async function checkIsEmailRegistered(_email: string, _currentUid?: string): Promise<boolean> {
  // Client-side /emailIndex and /users enumeration is disabled for privacy protection.
  // Authoritative uniqueness checks are enforced server-side on registration and email-change APIs.
  return false;
}

export function syncEmailToLocalStorage(uid: string, newEmail: string): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  const cleanEmail = newEmail.trim().toLowerCase();
  try {
    window.localStorage.removeItem(`pending_email_${uid}`);
    window.localStorage.removeItem(`pending_email_req_${uid}`);
    window.localStorage.removeItem(`pending_email_expires_${uid}`);
    window.localStorage.removeItem(`resend_email_change_${uid}`);
    window.localStorage.setItem("saved_email", cleanEmail);
    window.localStorage.setItem("remember_me_email", cleanEmail);
    window.localStorage.setItem("user_email", cleanEmail);
  } catch (e) {
    console.warn("Failed to sync email to localStorage:", e);
  }
}

/**
 * Idempotently synchronize Firestore, emailIndex, emailHistory, local storage, audit logs, and notification
 * when an email change is completed in Firebase Auth.
 */
export async function commitEmailChangeInFirestore(
  uid: string,
  newEmail: string,
  oldEmail?: string | null
): Promise<{ success: boolean; newEmail: string }> {
  const cleanNewEmail = newEmail.trim().toLowerCase();
  const cleanOldEmail = oldEmail ? oldEmail.trim().toLowerCase() : null;

  // 1. Get current profile to preserve account UID
  const p = await getUserProfile(uid);
  const effectiveOldEmail = cleanOldEmail || (p?.email ? p.email.trim().toLowerCase() : null);

  // 2. Update user profile document in Firestore
  await upsertUserProfile(uid, {
    email: cleanNewEmail,
    emailVerified: true,
    pendingEmail: null,
    activeEmailChangeRequestId: null,
    status: "active",
  });

  try {
    const userDocRef = doc(db, "users", uid);
    await updateDoc(userDocRef, {
      email: cleanNewEmail,
      pendingEmail: deleteField(),
    }).catch(() => {});
  } catch (uErr) {
    console.warn("Notice: userDocRef update in commitEmailChangeInFirestore:", uErr);
  }

  // Mark direct active emailChanges doc as COMPLETED (emailChangeRequests is managed server-side by /api/email-change/verify)
  try {
    const userActiveRef = doc(db, `users/${uid}/emailChanges`, "active");
    await updateDoc(userActiveRef, {
      status: "COMPLETED",
      updatedAt: Date.now(),
    }).catch(() => {});
  } catch (compErr) {
    console.warn("Notice: marking active email change as COMPLETED:", compErr);
  }

  // 3. Sync to localStorage & wipe all pending keys
  syncEmailToLocalStorage(uid, cleanNewEmail);

  // 4. Update email history
  try {
    await updateEmailHistoryStatus(uid, cleanNewEmail, "verified");
  } catch (e) {
    console.warn("Notice: email history status update:", e);
  }

  // 5. emailIndex is synchronized server-side by /api/email-change/verify

  // 6. Idempotent Notification & Audit Log
  try {
    const fromEmail = effectiveOldEmail || "previous email";
    await logAuditEvent(
      "Email Changed",
      `Email changed from ${fromEmail} to ${cleanNewEmail}`,
      cleanNewEmail,
      uid
    );
  } catch (e) {
    console.warn("Notice: audit log on email change:", e);
  }

  return { success: true, newEmail: cleanNewEmail };
}

export interface EmailVerificationSyncResult {
  status: "success" | "pending" | "expired" | "cancelled" | "superseded" | "error";
  message: string;
  verifiedEmail?: string;
}

let activeSyncPromise: Promise<EmailVerificationSyncResult> | null = null;
let globalSyncCounter = 0;

/**
 * Centralized email change status verification & synchronization function.
 * Used ONLY by the user's manual "Refresh Status" button.
 */
export async function checkAndSyncEmailChangeStatus(
  options?: {
    manual?: boolean;
    targetPendingEmail?: string | null;
    caller?: string;
  }
): Promise<EmailVerificationSyncResult> {
  const manual = Boolean(options?.manual);
  const _caller = options?.caller || "direct";
  if (activeSyncPromise) {
    try {
      const res = await activeSyncPromise;
      if (manual && res.status === "pending") {
        toast.info(res.message || "Your email verification is still pending.");
      }
      return res;
    } catch {
      // Allow re-run if previous promise errored
    }
  }

  const syncOperation = (async (): Promise<EmailVerificationSyncResult> => {
    try {
      const currentUser = auth.currentUser;
      const uid = currentUser?.uid;
      if (!uid) {
        const msg = "Unable to check verification status. Please sign in again.";
        if (manual) toast.error(msg);
        return { status: "error", message: msg };
      }

      const pendingKey = `pending_email_${uid}`;
      const savedPending =
        options?.targetPendingEmail ||
        (typeof window !== "undefined" && window.localStorage
          ? window.localStorage.getItem(pendingKey)
          : null);

      // Check active request from Firestore (strictly READ-ONLY)
      const activeReq = await getActiveEmailChangeRequest(uid);
      const now = Date.now();

      // If user has no pending email in local state or active request, check current email verification status
      if (!activeReq && !savedPending) {
        const profile = await getUserProfile(uid);
        if (profile?.emailVerified === true) {
          const successMsg = "Email verified successfully";
          if (manual) toast.success(successMsg);
          return {
            status: "success",
            message: successMsg,
            verifiedEmail: profile?.email ? profile.email.trim().toLowerCase() : "",
          };
        } else {
          const pendingMsg = "Verification is still pending. Please click the link in your email and try again.";
          if (manual) toast.info(pendingMsg);
          return {
            status: "pending",
            message: pendingMsg,
          };
        }
      }

      // 1. Check cancelled (READ-ONLY)
      if (activeReq && activeReq.status === "cancelled") {
        console.warn("[EMAIL SYNC READ-ONLY] Request has been cancelled");
        const msg = "Verification link cancelled.";
        if (manual) toast.error(msg);
        return { status: "cancelled", message: msg };
      }

      // 2. Check superseded (READ-ONLY)
      if (activeReq && activeReq.status === "superseded") {
        console.warn("[EMAIL SYNC READ-ONLY] Request was superseded by a newer request");
        const msg = "This is an older verification link. Please use the latest link.";
        if (manual) toast.error(msg);
        return { status: "superseded", message: msg };
      }

      // 3. Check expiration (READ-ONLY)
      if (activeReq && (activeReq.status === "expired" || (activeReq.status === "pending" && now > activeReq.expiresAt))) {
        console.warn("[EMAIL SYNC READ-ONLY] Request has expired (5-minute TTL elapsed)");
        const msg = "Verification link expired. Please send a new verification link.";
        if (manual) toast.error(msg);
        return { status: "expired", message: msg };
      }

      // 4. Check completed / verified: request fresh session via Custom Token
      if (activeReq && (activeReq.status === "completed" || activeReq.status === "verified")) {
        const targetVerifiedEmail = (activeReq.newEmail || savedPending || "").trim().toLowerCase();

        try {
          const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : "";
          if (idToken) {
            const res = await fetch("/api/email-change/session-refresh", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                uid,
                requestId: activeReq.requestId,
              }),
            });
            const data = await res.json();
            if (res.ok && data?.customToken) {
              await signInWithCustomToken(auth, data.customToken);
            }
          }
        } catch (tokErr) {
          console.warn("[EMAIL SYNC READ-ONLY] Session refresh token notice:", tokErr);
        }

        // Clean up local storage tracking
        if (typeof window !== "undefined" && window.localStorage) {
          try {
            window.localStorage.removeItem(`pending_email_${uid}`);
            window.localStorage.removeItem(`pending_email_req_${uid}`);
            window.localStorage.removeItem(`pending_email_expires_${uid}`);
            window.localStorage.removeItem(`resend_email_change_${uid}`);
          } catch {}
        }

        const successMsg = "Email updated successfully";
        if (manual) {
          toast.success(successMsg);
        }
        return {
          status: "success",
          message: successMsg,
          verifiedEmail: targetVerifiedEmail,
        };
      }

      // Still pending
      const pendingMsg = "Verification is still pending. Please click the link in your email and try again.";
      if (manual) {
        toast.info(pendingMsg);
      }
      return {
        status: "pending",
        message: pendingMsg,
      };
    } catch (err: any) {
      console.error("[EMAIL SYNC READ-ONLY] Error in checkAndSyncEmailChangeStatus:", err);
      const errorMsg = "Unable to check verification status. Please check your internet connection and try again.";
      if (manual) {
        toast.error(errorMsg);
      }
      return {
        status: "error",
        message: errorMsg,
      };
    }
  })();

  activeSyncPromise = syncOperation;

  try {
    return await syncOperation;
  } finally {
    activeSyncPromise = null;
  }
}

export async function deleteUserAccount(
  user: User,
  currentPass: string
): Promise<void> {
  try {
    await user.reload().catch(() => {});
  } catch (e) {
    console.warn("User reload failed before delete:", e);
  }

  if (!user.email) throw new Error("Email address required to delete account.");

  try {
    const cred = EmailAuthProvider.credential(user.email, currentPass);
    await reauthenticateWithCredential(user, cred);

    const idToken = await user.getIdToken(true);
    const res = await fetch("/api/auth/delete-account", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        reason: "Self Direct Permanent Deletion",
      }),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      throw new Error(data?.error || "Failed to delete account on server. Please try again.");
    }

    await firebaseSignOut(auth).catch(() => {});
  } catch (err: any) {
    const code = err?.code || "";
    const msg = String(err?.message || "");
    if (
      code === "auth/wrong-password" ||
      code === "auth/invalid-credential" ||
      msg.includes("wrong-password") ||
      msg.includes("invalid-credential")
    ) {
      throw new Error("Incorrect current password.");
    }
    throw new Error(formatAuthError(err));
  }
}

export async function signOut(): Promise<void> {
  await logout();
}

// 1. Initiate Email Change Process via custom decoupled flow
export const handleUpdateEmailSecure = async (newEmail: string, currentPassword?: string) => {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("No user logged in.");
  }
  if (!currentPassword) {
    throw new Error("Current password is required.");
  }

  // Route to the authoritative decoupled flow
  await updateUserEmailAddress(user, newEmail, currentPassword);
  return { success: true, message: "Verification link sent successfully." };
};

// 1.5 Resend Verification Email with custom decoupled flow
export const resendVerificationEmailSecure = async (pendingEmail?: string) => {
  const user = auth.currentUser;
  if (!user) {
    throw new Error("No user logged in.");
  }
  await resendPendingEmailVerification(user, pendingEmail || user.email || "");
  return { success: true, message: "Verification email resent successfully." };
};

// 2. Check Verification Status securely with Timer Validation
export const verifyAndCompleteFlow = async () => {
  const user = auth.currentUser;
  if (!user) return { status: false, message: "User not found." };

  // Check if link expired via local storage timer logic
  const expiresAt = localStorage.getItem("email_verify_expires");
  const currentTime = new Date().getTime();

  if (expiresAt && currentTime > parseInt(expiresAt, 10)) {
    return { 
      status: false, 
      expired: true, 
      message: "Verification link has expired. Please request a new one." 
    };
  }

  // Reload user profile to fetch latest verification status from Firebase servers
  await reload(user);

  if (user.emailVerified) {
    // Clear expiration tracker on success
    localStorage.removeItem("email_verify_expires");
    return { status: true, message: "Email verified successfully!" };
  } else {
    return { status: false, message: "Email is not verified yet. Please check your inbox." };
  }
};

// Fixed & Robust Verification and Navigation Handler
export const handleFinalVerificationCheck = async (navigate?: (path: string) => void) => {
  const user = auth.currentUser;
  
  if (!user) {
    // Agar user hi nahi hai tabhi login par bhejein
    if (navigate) {
      navigate("/login");
    } else if (typeof window !== "undefined") {
      window.location.href = "/login";
    }
    return;
  }

  try {
    // 1. Forcefully refresh user state from Firebase servers
    await reload(user);
    
    // 2. Double-check verification flag directly from the reloaded instance
    if (user.emailVerified) {
      // Clean up local storage tracker
      if (typeof window !== "undefined") {
        localStorage.removeItem("email_verify_expires");
      }
      
      // Update Firestore user record to active
      try {
        await updateDoc(doc(db, "users", user.uid), {
          emailVerified: true,
          status: "active",
          updatedAt: new Date(),
        });
      } catch {
        await upsertUserProfile(user.uid, {
          emailVerified: true,
          status: "active",
        }).catch(() => {});
      }

      // Sonner success toast notification
      toast.success("Email verified successfully! Redirecting to your dashboard...");

      // Force direct navigation to dashboard without hitting auth guards unequipped
      if (typeof window !== "undefined") {
        window.location.href = "/dashboard?tab=profile";
      } else if (navigate) {
        navigate("/dashboard?tab=profile");
      }
    } else {
      toast.info("Email is still not verified. Please check your inbox and click the verification link first.");
    }
  } catch (error) {
    console.error("Verification check failed:", error);
    toast.error("An error occurred while checking verification status. Please try again.");
  }
};

export { onAuthStateChanged, auth, validateRealEmailStructure };
export type { User, ConfirmationResult };
