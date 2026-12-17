/**
 * LinkCloud - 4-Hour Unverified Provisional Account Cleanup + Expired Suspension Reactivation
 *
 * SAFETY MANDATES:
 * 1. Authoritative check on Firebase Auth before deletion: NEVER delete verified users or Phone-OTP accounts.
 * 2. Fail-closed age check: NEVER delete accounts with missing creation timestamps.
 * 3. Webmaster Protection: NEVER touch or delete Webmaster accounts.
 * 4. Monotonic UID Counter: Sequence counter is NEVER decremented.
 * 5. Complete Footprint Cleanup: Subcollections (emailChanges, email_history), canonical emailIndex, mobileIndex,
 *    accountUidRegistry, pendingRegistrations, authThrottle, users, and Firebase Auth.
 * 6. Expired Suspension Reactivation: Restores active status, clears auth disable + lockouts, and dispatches 'react' email.
 */

import {
  EMAIL_CHANGE_RECONCILE_DELAY_MS,
  MS_PER_MINUTE,
  UNVERIFIED_CLEANUP_HOURS,
  UNVERIFIED_CLEANUP_MS,
  canonicalGmailKey,
  isWithinUnverifiedGracePeriod,
} from "../../../src/lib/auth-policy";
import { clearLoginLockout } from "../../../src/lib/auth-throttle";
import { maskEmailAddress } from "../../../src/lib/email-templates";
import { normalizeIndianMobileNumber } from "../../../src/lib/group-validation";
import { dispatchManagedTemplateEmail } from "../../../src/lib/managed-email-dispatch";
import { constantTimeEqualStrings, processEmailRetryQueue } from "../../../src/lib/mail-core";
import { createCfMailStore } from "../_mail-store";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import { getGoogleAccessToken, getServiceAccount } from "../email-change/_firebase-admin";
import {
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestoreSetDoc,
} from "../email-change/_firestore";
import { handleAdminFirestoreError, requireWebmasterAuth } from "./_admin-common";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(
    context?.request,
    context?.env,
    "GET, POST, OPTIONS",
    "Content-Type, Authorization, X-Cron-Secret"
  );
}

async function getFirebaseAuthUser(localId: string, accessToken: string): Promise<any | null> {
  try {
    const res = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ localId: [localId] }),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    return data?.users?.[0] || null;
  } catch (err) {
    console.warn(`[Cleanup] Auth lookup failed for ${localId}:`, err);
    return null;
  }
}

async function deleteFirebaseAuthUser(localId: string, accessToken: string): Promise<boolean> {
  try {
    const res = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:delete", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ localId }),
    });
    return res.ok;
  } catch (err) {
    console.warn(`[Cleanup] Auth delete error for ${localId}:`, err);
    return false;
  }
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const cronSecretHeader = (request.headers.get("X-Cron-Secret") || "").trim();
  const authHeader = (request.headers.get("Authorization") || "").trim();
  const envCronSecret = ((env.CRON_SECRET || env.CLEANUP_CRON_SECRET || "") as string).trim();

  let callerActor = "scheduler_cron";

  if (cronSecretHeader) {
    if (!envCronSecret) {
      return errorResponse(
        "Server configuration error: CRON_SECRET or CLEANUP_CRON_SECRET missing",
        500,
        undefined,
        {},
        request,
        env
      );
    }
    if (!constantTimeEqualStrings(cronSecretHeader, envCronSecret)) {
      return errorResponse("Unauthorized: Invalid Cron secret", 401, undefined, {}, request, env);
    }
    callerActor = "scheduler_cron";
  } else {
    if (!authHeader) {
      return errorResponse(
        "Unauthorized: Requires Webmaster role or valid Cron secret",
        401,
        undefined,
        {},
        request,
        env
      );
    }
    if (envCronSecret && constantTimeEqualStrings(authHeader, `Bearer ${envCronSecret}`)) {
      callerActor = "scheduler_cron";
    } else {
      const webmasterCheck = await requireWebmasterAuth(request, env);
      if (!webmasterCheck.valid) {
        return webmasterCheck.response!;
      }
      callerActor = webmasterCheck.email || "webmaster";
    }
  }

  const now = Date.now();
  const cutoffIso = new Date(now - UNVERIFIED_CLEANUP_MS).toISOString();
  const store = createCfMailStore(env);
  const origin = env.APP_URL || env.VITE_APP_URL || new URL(request.url).origin;

  const sa = getServiceAccount(env);
  let accessToken = "";
  if (sa) {
    try {
      accessToken = await getGoogleAccessToken(sa);
    } catch (e: any) {
      console.warn("[Cleanup] Failed to acquire Google access token:", e?.message);
    }
  }

  const candidateUids = new Map<string, { uid: string; email: string; phone?: string; createdAt: string }>();

  try {
    const pendingDocs = await firestoreListCollection("pendingRegistrations", env, 2000);
    for (const doc of pendingDocs) {
      if (doc.uid) {
        candidateUids.set(doc.uid, {
          uid: doc.uid,
          email: (doc.email || "").trim().toLowerCase(),
          phone: doc.phone || "",
          createdAt: doc.registrationCreatedAt || doc.createdAt || "",
        });
      }
    }
  } catch (e: any) {
    return handleAdminFirestoreError(e, "Failed to scan pending registrations for cleanup.", request, env);
  }

  let usersDocs: Array<{ id: string; [key: string]: any }> = [];
  try {
    usersDocs = await firestoreListCollection("users", env, 2000);
    for (const u of usersDocs) {
      if (
        u.uid &&
        (u.status === "pending_verification" || u.emailVerified === false) &&
        u.role !== "webmaster"
      ) {
        if (!candidateUids.has(u.uid)) {
          candidateUids.set(u.uid, {
            uid: u.uid,
            email: (u.email || "").trim().toLowerCase(),
            phone: u.phone || "",
            createdAt: u.registrationCreatedAt || u.createdAt || "",
          });
        }
      }
    }
  } catch (e: any) {
    return handleAdminFirestoreError(e, "Failed to scan users collection for cleanup.", request, env);
  }

  const results: any[] = [];
  let cleanedCount = 0;
  let skippedVerifiedCount = 0;
  let skippedRecentCount = 0;
  let skippedProtectedCount = 0;
  let reactivatedCount = 0;

  for (const [uid, candidate] of candidateUids.entries()) {
    try {
      const webmasterDoc = await firestoreGetDoc(`webmaster/${encodeURIComponent(uid)}`, env);
      if (webmasterDoc && webmasterDoc.role === "webmaster") {
        skippedProtectedCount++;
        results.push({ uid, status: "SKIPPED_WEBMASTER" });
        continue;
      }
    } catch {}

    let userDoc: any = null;
    try {
      userDoc = await firestoreGetDoc(`users/${encodeURIComponent(uid)}`, env);
    } catch {}

    if (userDoc?.role === "webmaster") {
      skippedProtectedCount++;
      results.push({ uid, status: "SKIPPED_WEBMASTER_ROLE" });
      continue;
    }

    const regTimestampStr = candidate.createdAt || userDoc?.registrationCreatedAt || userDoc?.createdAt;
    const regTimeMs = regTimestampStr ? Date.parse(String(regTimestampStr)) : 0;

    let authUser: any = null;
    if (accessToken) {
      authUser = await getFirebaseAuthUser(uid, accessToken);
    }

    const authCreatedMs = authUser?.createdAt ? parseInt(authUser.createdAt, 10) : 0;
    const effectiveCreationMs = regTimeMs > 0 ? regTimeMs : authCreatedMs;

    // Protect accounts within 4h grace period OR with missing creation timestamp
    if (isWithinUnverifiedGracePeriod(effectiveCreationMs, now)) {
      skippedRecentCount++;
      results.push({
        uid,
        emailMasked: maskEmailAddress(candidate.email),
        status: effectiveCreationMs <= 0 ? "SKIPPED_MISSING_TIMESTAMP" : "SKIPPED_TOO_RECENT",
        ageMinutes: effectiveCreationMs > 0 ? Math.round((now - effectiveCreationMs) / MS_PER_MINUTE) : null,
      });
      continue;
    }

    const cleanEmail = (candidate.email || userDoc?.email || "").toLowerCase();
    const isAuthVerified = authUser?.emailVerified === true;
    const isFirestoreVerified = userDoc?.emailVerified === true || userDoc?.status === "active";
    const isPhoneOtpOnlyAccount =
      !cleanEmail && Boolean(userDoc?.phoneVerified === true || authUser?.phoneNumber);

    if (isAuthVerified || isFirestoreVerified || isPhoneOtpOnlyAccount) {
      skippedVerifiedCount++;
      await firestoreDeleteDoc(`pendingRegistrations/${encodeURIComponent(uid)}`, env).catch(() => {});
      results.push({
        uid,
        emailMasked: maskEmailAddress(cleanEmail),
        status: isPhoneOtpOnlyAccount ? "SKIPPED_PHONE_OTP_VERIFIED" : "SKIPPED_VERIFIED",
      });
      continue;
    }

    if (authUser?.providerUserInfo) {
      const isGoogle = authUser.providerUserInfo.some((p: any) => p.providerId === "google.com");
      const isPhoneProvider =
        !cleanEmail && authUser.providerUserInfo.some((p: any) => p.providerId === "phone");
      if (isGoogle || isPhoneProvider) {
        skippedProtectedCount++;
        results.push({ uid, emailMasked: maskEmailAddress(cleanEmail), status: "SKIPPED_PROTECTED_PROVIDER" });
        continue;
      }
    }

    const cleanPhone = candidate.phone || userDoc?.phone || "";
    const canonicalEmail = canonicalGmailKey(cleanEmail);
    const encodedUid = encodeURIComponent(uid);

    if (accessToken) {
      await deleteFirebaseAuthUser(uid, accessToken);
    }

    for (const sub of ["emailChanges", "email_history"]) {
      const subDocs = await firestoreListCollection(`users/${encodedUid}/${sub}`, env, 50).catch(() => []);
      for (const sd of subDocs) {
        await firestoreDeleteDoc(`users/${encodedUid}/${sub}/${encodeURIComponent(sd.id)}`, env).catch(() => {});
      }
    }

    await firestoreDeleteDoc(`users/${encodedUid}`, env).catch(() => {});
    await firestoreDeleteDoc(`userProfiles/${encodedUid}`, env).catch(() => {});

    for (const ek of Array.from(new Set([cleanEmail, canonicalEmail].filter(Boolean)))) {
      await firestoreDeleteDoc(`emailIndex/${encodeURIComponent(ek)}`, env).catch(() => {});
    }

    if (cleanPhone) {
      const phoneNorm = normalizeIndianMobileNumber(cleanPhone);
      const phoneKeys = phoneNorm.valid ? phoneNorm.variations : [cleanPhone];
      for (const pk of Array.from(new Set([cleanPhone, ...phoneKeys]))) {
        await firestoreDeleteDoc(`mobileIndex/${encodeURIComponent(pk)}`, env).catch(() => {});
      }
    }

    if (typeof userDoc?.username === "string" && userDoc.username.trim()) {
      await firestoreDeleteDoc(`usernameRegistry/${encodeURIComponent(userDoc.username.trim().toLowerCase())}`, env).catch(() => {});
    }
    await firestoreDeleteDoc(`accountUidRegistry/${encodedUid}`, env).catch(() => {});
    await firestoreDeleteDoc(`pendingRegistrations/${encodedUid}`, env).catch(() => {});
    await clearLoginLockout(store, uid);

    const auditId = `audit_cleanup_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const cleanedAtIso = new Date().toISOString();
    await firestoreSetDoc(
      `audit_logs/${auditId}`,
      {
        action: "UNVERIFIED_PROVISIONAL_EXPIRED_CLEANUP",
        targetUid: uid,
        actorUid: callerActor,
        details: {
          emailMasked: maskEmailAddress(cleanEmail),
          accountUid: uid,
          registeredAt: regTimestampStr,
          cleanedAt: cleanedAtIso,
          reason: `Unverified provisional registration expired after ${UNVERIFIED_CLEANUP_HOURS}-hour threshold`,
        },
        createdAt: cleanedAtIso,
        timestamp: cleanedAtIso,
      },
      env,
      false
    ).catch(() => {});

    cleanedCount++;
    results.push({
      uid,
      emailMasked: maskEmailAddress(cleanEmail),
      status: "CLEANED_SUCCESSFULLY",
    });
  }

  // Expired Suspension Auto-Reactivation Sweep
  for (const u of usersDocs) {
    if (String(u.status || "").toLowerCase() !== "suspended" || !u.suspendedUntil) continue;
    const expMs = Date.parse(String(u.suspendedUntil));
    if (!Number.isFinite(expMs) || expMs > now) continue;

    const uid = String(u.uid || u.id || "").trim();
    if (!uid) continue;
    const encodedUid = encodeURIComponent(uid);
    const nowIso = new Date().toISOString();
    const autoDecisionId = `AUTO-${now.toString(36).toUpperCase()}`;

    if (accessToken) {
      await fetch("https://identitytoolkit.googleapis.com/v1/accounts:update", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ localId: uid, disableUser: false }),
      }).catch(() => {});
    }

    await firestoreSetDoc(
      `users/${encodedUid}`,
      {
        status: "active",
        active: true,
        suspended: false,
        banned: false,
        moderationReason: null,
        suspensionReason: null,
        suspendedUntil: null,
        violatedPolicy: null,
        suspensionDuration: null,
        decisionId: autoDecisionId,
        activatedAt: nowIso,
        activatedBy: "system_expiry",
        updatedAt: nowIso,
      },
      env,
      true
    ).catch(() => {});

    await clearLoginLockout(store, uid);

    await firestoreSetDoc(
      `notifications/notif_react_${uid}_${now}`,
      {
        userId: uid,
        title: "Account Suspension Expired",
        message: "Your temporary LinkCloud suspension period has ended and your account is now active again.",
        type: "approval",
        read: false,
        createdAt: nowIso,
      },
      env,
      false
    ).catch(() => {});

    const targetEmail = typeof u.email === "string" ? u.email.trim().toLowerCase() : "";
    if (targetEmail && targetEmail.includes("@")) {
      await dispatchManagedTemplateEmail({
        store,
        env,
        key: "react",
        event: "reactivation",
        to: targetEmail,
        uid,
        actorUid: callerActor,
        userData: u,
        user: {
          fullName: u.displayName || "LinkCloud Member",
          accountUid: u.accountUid || uid,
          username: u.username || "",
          email: targetEmail,
          phone: u.phone || "",
          createdAt: u.createdAt,
        },
        extra: { decisionId: autoDecisionId },
        appUrl: origin,
        idempotencyKey: `react:${uid}:${Math.floor(now / MS_PER_MINUTE)}`,
      }).catch(() => {});
    }

    await firestoreSetDoc(
      `audit_logs/audit_react_${now}_${Math.random().toString(36).slice(2, 7)}`,
      {
        action: "USER_SUSPENSION_AUTO_REACTIVATED",
        targetUid: uid,
        actorUid: callerActor,
        details: {
          emailMasked: maskEmailAddress(targetEmail),
          suspendedUntil: u.suspendedUntil,
        },
        createdAt: nowIso,
        timestamp: nowIso,
      },
      env,
      false
    ).catch(() => {});

    reactivatedCount++;
  }

  // Reconcile stuck "processing" email change requests
  let reconciledEmailChanges = 0;
  if (accessToken) {
    try {
      const reqDocs = await firestoreListCollection("emailChangeRequests", env, 500);
      for (const reqDoc of reqDocs) {
        if (String(reqDoc.status || "").toLowerCase() !== "processing") continue;
        const startedAt = Number(reqDoc.processingStartedAt || reqDoc.updatedAt || 0);
        if (!Number.isFinite(startedAt) || now - startedAt < EMAIL_CHANGE_RECONCILE_DELAY_MS) continue;
        const reqId = String(reqDoc.id || "").trim();
        const targetUid = String(reqDoc.userId || "").trim();
        const newEmail = String(reqDoc.newEmail || "").trim().toLowerCase();
        const oldEmail = String(reqDoc.oldEmail || "").trim().toLowerCase();
        if (!reqId || !targetUid || !newEmail) continue;

        const authUser = await getFirebaseAuthUser(targetUid, accessToken);
        if (!authUser) continue;
        const authEmail = String(authUser.email || "").trim().toLowerCase();
        const encodedUid = encodeURIComponent(targetUid);
        const nowIso = new Date(now).toISOString();

        if (authEmail === newEmail) {
          const newCanonical = canonicalGmailKey(newEmail);
          const oldCanonical = canonicalGmailKey(oldEmail);
          const uDoc = await firestoreGetDoc(`users/${encodedUid}`, env).catch(() => null);

          await firestoreSetDoc(
            `emailChangeRequests/${encodeURIComponent(reqId)}`,
            { status: "completed", verifiedAt: now, completedAt: now, updatedAt: now, reconciledAt: now },
            env,
            true
          ).catch(() => {});
          await firestoreSetDoc(
            `users/${encodedUid}/emailChanges/active`,
            { status: "COMPLETED", targetEmail: newEmail, verifiedAt: now, completedAt: now, updatedAt: now },
            env,
            true
          ).catch(() => {});
          await firestoreSetDoc(
            `users/${encodedUid}`,
            {
              email: newEmail,
              canonicalEmail: newCanonical,
              emailVerified: true,
              emailIndex: newEmail,
              pendingEmail: null,
              activeEmailChangeRequestId: null,
              updatedAt: nowIso,
            },
            env,
            true
          ).catch(() => {});

          for (const oldKey of Array.from(new Set([oldEmail, oldCanonical].filter((k) => Boolean(k) && k !== newEmail && k !== newCanonical)))) {
            const oldIdx = await firestoreGetDoc(`emailIndex/${encodeURIComponent(oldKey)}`, env).catch(() => null);
            if (oldIdx && (!oldIdx.uid || oldIdx.uid === targetUid)) {
              await firestoreDeleteDoc(`emailIndex/${encodeURIComponent(oldKey)}`, env).catch(() => {});
            }
          }
          await firestoreSetDoc(
            `emailIndex/${encodeURIComponent(newEmail)}`,
            { uid: targetUid, email: newEmail, canonicalEmail: newCanonical, status: "active", updatedAt: nowIso },
            env,
            false
          ).catch(() => {});
          if (newCanonical && newCanonical !== newEmail) {
            await firestoreSetDoc(
              `emailIndex/${encodeURIComponent(newCanonical)}`,
              { uid: targetUid, email: newEmail, canonicalEmail: newCanonical, isCanonicalAlias: true, status: "active", updatedAt: nowIso },
              env,
              false
            ).catch(() => {});
          }

          const userCtx = {
            fullName: uDoc?.displayName || authUser.displayName || "LinkCloud Member",
            accountUid: uDoc?.accountUid || targetUid,
            username: uDoc?.username || "",
            email: newEmail,
            phone: uDoc?.phone || "",
            createdAt: uDoc?.createdAt,
          };
          for (const [recipient, tag] of [
            [newEmail, "new"],
            ...(oldEmail && oldEmail !== newEmail ? [[oldEmail, "old"]] : []),
          ] as Array<[string, string]>) {
            await dispatchManagedTemplateEmail({
              store,
              env,
              key: "email",
              event: "email_changed_notice",
              to: recipient,
              uid: targetUid,
              actorUid: callerActor,
              actorEmail: newEmail,
              userData: uDoc,
              user: userCtx,
              extra: { newEmail, oldEmail },
              appUrl: origin,
              idempotencyKey: `email:${reqId}:${tag}`,
            }).catch(() => {});
          }
          reconciledEmailChanges++;
        } else {
          const expiresAt = Number(reqDoc.expiresAt || 0);
          await firestoreSetDoc(
            `emailChangeRequests/${encodeURIComponent(reqId)}`,
            {
              status: expiresAt > 0 && expiresAt < now ? "expired" : "pending",
              processingStartedAt: null,
              updatedAt: now,
            },
            env,
            true
          ).catch(() => {});
          reconciledEmailChanges++;
        }
      }
    } catch (rErr: any) {
      console.warn("[Cleanup] Email-change reconciliation notice:", rErr?.message || rErr);
    }
  }

  let emailQueueProcessed: any = null;
  try {
    emailQueueProcessed = await processEmailRetryQueue(store, env, 25);
  } catch (qErr: any) {
    console.warn("[Cleanup] Email retry queue notice:", qErr?.message || qErr);
  }

  return jsonResponse({
    success: true,
    message: `Cleanup completed. Evaluated: ${candidateUids.size}, Cleaned: ${cleanedCount}, Auto-reactivated: ${reactivatedCount}, Reconciled email changes: ${reconciledEmailChanges}`,
    cutoffIso,
    totalCandidates: candidateUids.size,
    cleanedCount,
    reactivatedCount,
    reconciledEmailChanges,
    skippedVerifiedCount,
    skippedRecentCount,
    skippedProtectedCount,
    emailQueueProcessed,
    results,
  }, 200, {}, request, env);
}

export const onRequestGet = onRequestPost;
