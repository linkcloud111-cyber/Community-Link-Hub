import type { IncomingMessage, ServerResponse } from "http";
import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { validateAdminSettingsPayload } from "../lib/settings-validation";
import {
  buildResetExecutionPlan,
  isAllowlistedResetField,
  isProtectedTier3Field,
  validateResetRequestPayload,
  verifyRestoredSiteDoc,
} from "../lib/reset-manifest";
import {
  DELETION_REJECT_COOLDOWN_MS,
  EMAIL_CHANGE_RECONCILE_DELAY_MS,
  MS_PER_MINUTE,
  UNVERIFIED_CLEANUP_HOURS,
  UNVERIFIED_CLEANUP_MS,
  canonicalGmailKey,
  isWithinUnverifiedGracePeriod,
  parseSuspensionDurationLabel,
} from "../lib/auth-policy";
import { clearLoginLockout, createNodeThrottleStore } from "../lib/auth-throttle";
import { maskEmailAddress } from "../lib/email-templates";
import {
  GROUP_OWNERSHIP_FIELD_KEYS,
  normalizeIndianMobileNumber,
  validateFullName,
} from "../lib/group-validation";
import { dispatchManagedTemplateEmail } from "../lib/managed-email-dispatch";
import { resolveWebmasterActorEmail } from "../lib/webmaster-config";
import { buildCorsHeaders } from "../lib/cors-config";
import { invalidateNodeSeoCaches } from "./seo-endpoints";
import { destroyCloudinaryPublicIdServer } from "./media-core";
import { evaluateServerReadiness } from "../lib/readiness";
import { createNodeMailStore } from "./mail-store-node";
import { constantTimeEqualStrings, processEmailRetryQueue } from "../lib/mail-core";
import { backfillUsernames, reissueUsername } from "./username-core";
import { createNodeUsernameStore } from "./username-store-node";
import { runGroupOwnershipMigrationCore } from "./group-ownership-migration-core";
import {
  runAdminCountersRecountCore,
  runAdminGroupMutateCore,
  type GroupCountersStore,
} from "./group-counters-core";
import {
  DEDUP_CONFIRMATION_PHRASE,
  computeNotificationDedupPlan,
  type NotificationDedupRecord,
} from "../lib/notifications-core";
import { pickPublicSiteSettings } from "../lib/public-bootstrap";
import { CACHE_CONTROL_HEADERS } from "../lib/cache-policy";
import { DEFAULT_THEME_POLICY, normalizeThemePolicy } from "../lib/theme-policy";
import { runDataRetentionCore } from "./retention-core";
import {
  TURNSTILE_DIAGNOSTICS_DOC_PATH,
  TURNSTILE_SITEVERIFY_URL,
  buildNextTurnstileDiagnosticsDoc,
  resolveServerSubmissionState,
  sanitizeTurnstileDiagnosticsDoc,
} from "../lib/submission-availability";

let adminApp: App | null = null;

export function getFirebaseAdminApp(): App | null {
  if (adminApp) return adminApp;
  const existingApps = getApps();
  if (existingApps.length > 0 && existingApps[0]) {
    adminApp = existingApps[0];
    return adminApp;
  }

  try {
    const projectId =
      process.env.VITE_FIREBASE_PROJECT_ID ||
      process.env.FIREBASE_PROJECT_ID ||
      "linkcloud-5bb2f";

    let credential;
    if (process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
      try {
        const sa = typeof process.env.FIREBASE_SERVICE_ACCOUNT_KEY === "string"
          ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_KEY)
          : process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
        credential = cert(sa);
      } catch (saErr) {
        console.warn("[Firebase Admin SDK] Could not parse FIREBASE_SERVICE_ACCOUNT_KEY:", saErr);
      }
    }

    adminApp = initializeApp({
      projectId,
      ...(credential ? { credential } : {}),
    });
    return adminApp;
  } catch (err) {
    console.warn("[Firebase Admin SDK] Initialization notice:", err);
    return null;
  }
}

function sendJson(res: ServerResponse, data: any, status = 200, req?: IncomingMessage) {
  const effectiveReq = req || (res as any).req;
  const cors = buildCorsHeaders({
    requestOrigin: typeof effectiveReq?.headers?.origin === "string" ? effectiveReq.headers.origin : undefined,
    requestUrl: effectiveReq?.url,
    env: process.env as any,
    methods: "GET, POST, OPTIONS",
    allowHeaders: "Content-Type, Authorization, X-Cron-Secret",
  });
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  for (const [k, v] of Object.entries(cors)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(data));
}

function parseBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(body || "{}"));
      } catch {
        resolve({});
      }
    });
  });
}

function isFirestoreQuotaError(err: any): boolean {
  const code = Number(err?.code);
  const msg = String(err?.message || err || "");
  return (
    code === 8 ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("Quota exceeded")
  );
}

function isFirestoreTransientError(err: any): boolean {
  const code = Number(err?.code);
  const msg = String(err?.message || err || "");
  return (
    isFirestoreQuotaError(err) ||
    code === 14 ||
    code === 4 ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("DEADLINE_EXHAUSTED") ||
    msg.includes("DEADLINE_EXCEEDED")
  );
}

function sendAdminError(res: ServerResponse, err: any, fallbackMessage: string) {
  if (isFirestoreQuotaError(err)) {
    sendJson(
      res,
      {
        error:
          "Firestore daily quota exceeded. Daily quota resets tomorrow; please try again later or check your Firebase Spark/Blaze plan.",
      },
      503
    );
    return;
  }
  if (isFirestoreTransientError(err)) {
    sendJson(
      res,
      {
        error: "Database service is temporarily unavailable. Please try again shortly.",
      },
      503
    );
    return;
  }
  sendJson(res, { error: err?.message || fallbackMessage }, 500);
}

const WEBMASTER_ROLE_CACHE_TTL_MS = 60_000;
const webmasterRoleCache = new Map<string, number>();
const inFlightRoleChecks = new Map<string, Promise<boolean>>();

async function resolveWebmasterAuthorityInFirestore(
  app: App,
  uid: string
): Promise<boolean> {
  const now = Date.now();
  const cachedExpiry = webmasterRoleCache.get(uid);
  if (cachedExpiry && cachedExpiry > now) {
    return true;
  }
  if (cachedExpiry) {
    webmasterRoleCache.delete(uid);
  }

  const pending = inFlightRoleChecks.get(uid);
  if (pending) {
    return pending;
  }

  const checkPromise = (async () => {
    const firestore = getFirestore(app);

    // 1. Check /webmaster/{uid}
    const webmasterDoc = await firestore.collection("webmaster").doc(uid).get();
    if (webmasterDoc.exists) {
      const data = webmasterDoc.data() || {};
      if (data.active !== false && (data.role === "webmaster" || !data.role)) {
        if (webmasterRoleCache.size >= 50) {
          webmasterRoleCache.clear();
        }
        webmasterRoleCache.set(uid, Date.now() + WEBMASTER_ROLE_CACHE_TTL_MS);
        return true;
      }
    }

    // 2. Check /users/{uid}
    const userDoc = await firestore.collection("users").doc(uid).get();
    if (userDoc.exists) {
      const data = userDoc.data() || {};
      if (data.role === "webmaster" && data.status === "active") {
        if (webmasterRoleCache.size >= 50) {
          webmasterRoleCache.clear();
        }
        webmasterRoleCache.set(uid, Date.now() + WEBMASTER_ROLE_CACHE_TTL_MS);
        return true;
      }
    }

    return false;
  })().finally(() => {
    inFlightRoleChecks.delete(uid);
  });

  inFlightRoleChecks.set(uid, checkPromise);
  return checkPromise;
}

/**
 * Verifies that the incoming request has a valid Firebase ID Token
 * and that the token belongs to an authorized Webmaster.
 */
export async function verifyWebmasterToken(
  req: IncomingMessage
): Promise<{
  valid: boolean;
  uid?: string;
  email?: string;
  error?: string;
  statusCode?: number;
}> {
  const authHeader = req.headers["authorization"] || "";
  if (!authHeader.startsWith("Bearer ")) {
    return {
      valid: false,
      error: "Authentication required: Missing Bearer token.",
      statusCode: 401,
    };
  }

  const idToken = authHeader.replace("Bearer ", "").trim();
  if (!idToken || idToken.split(".").length !== 3) {
    return {
      valid: false,
      error: "Authentication required: Empty or malformed Bearer token.",
      statusCode: 401,
    };
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    return {
      valid: false,
      error: "Server authentication service unavailable (check FIREBASE_SERVICE_ACCOUNT_KEY).",
      statusCode: 503,
    };
  }

  let uid: string;
  let email = "";
  try {
    const auth = getAuth(app);
    const decoded = await auth.verifyIdToken(idToken);
    uid = decoded.uid;
    email = decoded.email || "";
  } catch (err: any) {
    console.warn("[Admin API] Token verification failed:", err?.message || err);
    return {
      valid: false,
      error: "Invalid or expired authentication token.",
      statusCode: 401,
    };
  }

  try {
    const isAuthorized = await resolveWebmasterAuthorityInFirestore(app, uid);
    if (isAuthorized) {
      return { valid: true, uid, email };
    }

    return {
      valid: false,
      error: "Forbidden: Webmaster authority required.",
      statusCode: 403,
    };
  } catch (err: any) {
    if (isFirestoreQuotaError(err)) {
      console.warn(
        "[Admin API] Firestore quota exceeded during Webmaster verification:",
        err?.message || err
      );
      return {
        valid: false,
        error:
          "Firestore daily quota exceeded. Daily quota resets tomorrow; please wait or check your Firebase Spark/Blaze plan usage.",
        statusCode: 503,
      };
    }

    if (isFirestoreTransientError(err)) {
      console.warn(
        "[Admin API] Firestore temporarily unavailable during Webmaster verification:",
        err?.message || err
      );
      return {
        valid: false,
        error:
          "Database service is temporarily unavailable while verifying Webmaster permissions. Please try again shortly.",
        statusCode: 503,
      };
    }

    console.warn("[Admin API] Webmaster authority lookup failed:", err?.message || err);
    return {
      valid: false,
      error: "Unable to verify Webmaster permissions at this time.",
      statusCode: 503,
    };
  }
}

export async function handleAdminUserStatusRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405);
    return;
  }

  // 1. Verify Webmaster authorization
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401);
    return;
  }

  const callerUid = authResult.uid!;
  const callerEmail = resolveWebmasterActorEmail(authResult.email);

  const data = await parseBody(req);
  const { uid: targetUid, status } = data;
  const rawReason = typeof data.reason === "string" ? data.reason.trim() : "";
  const rawPolicy = typeof data.violatedPolicy === "string" ? data.violatedPolicy.trim().slice(0, 120) : "";
  const rawDuration = typeof data.suspensionDuration === "string" ? data.suspensionDuration.trim().slice(0, 60) : "";
  const rawSuspendedUntil =
    typeof data.suspendedUntil === "string" && data.suspendedUntil.trim()
      ? data.suspendedUntil.trim()
      : null;

  if (!targetUid || typeof targetUid !== "string") {
    sendJson(res, { error: "Missing or invalid 'uid' parameter." }, 400);
    return;
  }

  const shouldDisable = status === "suspended" || status === "banned";
  if (shouldDisable && rawReason.length < 10) {
    sendJson(res, { error: "A moderation reason of at least 10 characters is required." }, 400);
    return;
  }

  // 2. Enforce Self-Protection
  if (
    targetUid === callerUid &&
    (status === "suspended" || status === "banned" || status === "deleted")
  ) {
    sendJson(
      res,
      { error: "Self-Protection: You cannot suspend, ban, or deactivate your active Webmaster account." },
      403
    );
    return;
  }

  const app = getFirebaseAdminApp()!;
  const auth = getAuth(app);
  const firestore = getFirestore(app);

  try {
    // Check if target user is also a webmaster
    const targetWebmasterDoc = await firestore.collection("webmaster").doc(targetUid).get();
    const targetUserDoc = await firestore.collection("users").doc(targetUid).get();
    const isTargetWebmaster = Boolean(
      (targetWebmasterDoc.exists && (targetWebmasterDoc.data()?.role === "webmaster" || targetWebmasterDoc.data()?.active === true)) ||
      (targetUserDoc.exists && targetUserDoc.data()?.role === "webmaster")
    );

    if (isTargetWebmaster) {
      // Last-Webmaster safeguard check
      const webmastersSnap = await firestore.collection("webmaster").get();
      const activeCount = webmastersSnap.docs.filter((d) => {
        const docData = d.data();
        return docData.active !== false && (docData.role === "webmaster" || !docData.role);
      }).length;

      if (activeCount <= 1) {
        sendJson(
          res,
          { error: "Forbidden: Cannot deactivate or alter the status of the last remaining active Webmaster account in the system." },
          403
        );
        return;
      }

      sendJson(
        res,
        { error: "Security Protection: You cannot alter the status of a protected Webmaster account." },
        403
      );
      return;
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const refStamp = `${targetUid.slice(0, 8).toUpperCase()}-${String(nowMs).slice(-6)}`;
    const decisionId =
      status === "banned" || status === "suspended"
        ? `DEC-${refStamp}`
        : undefined;
    const appealReference = status === "banned" ? `APL-${refStamp}` : undefined;
    const durationLabel = rawDuration ? parseSuspensionDurationLabel(rawDuration) : "";

    let authUpdated = false;

    try {
      await auth.updateUser(targetUid, { disabled: shouldDisable });
      if (shouldDisable) {
        await auth.revokeRefreshTokens(targetUid);
      }
      authUpdated = true;
    } catch (authErr: any) {
      console.warn(`[Admin API] Auth update notice for ${targetUid}:`, authErr.message);
    }

    const userRef = firestore.collection("users").doc(targetUid);
    const updateFields: Record<string, any> = {
      status,
      active: status === "active",
      suspended: status === "suspended",
      banned: status === "banned",
      updatedAt: nowIso,
      statusUpdatedBy: callerEmail,
      statusUpdatedAt: nowIso,
      moderatedBy: callerUid,
    };

    const throttleStore = createNodeThrottleStore(firestore);
    const targetUserData = targetUserDoc.exists ? targetUserDoc.data() || {} : null;
    const targetEmail = typeof targetUserData?.email === "string" ? targetUserData.email.trim().toLowerCase() : "";
    const targetCanonicalEmail = targetEmail ? canonicalGmailKey(targetEmail) : "";
    const targetPhone = typeof targetUserData?.phone === "string" ? targetUserData.phone.trim() : "";

    if (status === "suspended") {
      updateFields.moderationReason = rawReason;
      updateFields.suspensionReason = rawReason;
      updateFields.violatedPolicy = rawPolicy || null;
      updateFields.suspensionDuration = rawDuration || null;
      updateFields.suspendedUntil = rawSuspendedUntil;
      updateFields.suspendedAt = nowIso;
      updateFields.decisionId = decisionId;
      updateFields.pendingEmail = null;
      updateFields.activeEmailChangeRequestId = null;
    } else if (status === "banned") {
      updateFields.moderationReason = rawReason;
      updateFields.banReason = rawReason;
      updateFields.violatedPolicy = rawPolicy || null;
      updateFields.suspensionDuration = null;
      updateFields.suspendedUntil = null;
      updateFields.bannedAt = nowIso;
      updateFields.decisionId = decisionId;
      updateFields.appealReference = appealReference;
      updateFields.pendingEmail = null;
      updateFields.activeEmailChangeRequestId = null;

      for (const ek of Array.from(new Set([targetEmail, targetCanonicalEmail].filter(Boolean)))) {
        await firestore
          .collection("bannedEmails")
          .doc(ek)
          .set({ uid: targetUid, email: targetEmail, decisionId, bannedAt: nowIso, reason: rawReason }, { merge: true })
          .catch(() => {});
      }
      if (targetPhone) {
        const pNorm = normalizeIndianMobileNumber(targetPhone);
        const pKey = pNorm.valid ? pNorm.canonical : targetPhone;
        await firestore
          .collection("bannedPhones")
          .doc(pKey)
          .set({ uid: targetUid, phone: pKey, decisionId, bannedAt: nowIso, reason: rawReason }, { merge: true })
          .catch(() => {});
      }
    } else if (status === "active") {
      updateFields.moderationReason = null;
      updateFields.suspensionReason = null;
      updateFields.banReason = null;
      updateFields.violatedPolicy = null;
      updateFields.suspensionDuration = null;
      updateFields.suspendedUntil = null;
      updateFields.activatedAt = nowIso;
      await clearLoginLockout(throttleStore, targetUid);

      for (const ek of Array.from(new Set([targetEmail, targetCanonicalEmail].filter(Boolean)))) {
        await firestore.collection("bannedEmails").doc(ek).delete().catch(() => {});
      }
      if (targetPhone) {
        const pNorm = normalizeIndianMobileNumber(targetPhone);
        const pKeys = pNorm.valid ? pNorm.variations : [targetPhone];
        for (const pk of Array.from(new Set([targetPhone, ...pKeys]))) {
          await firestore.collection("bannedPhones").doc(pk).delete().catch(() => {});
        }
      }
    }

    if (shouldDisable) {
      await firestore
        .collection("users")
        .doc(targetUid)
        .collection("emailChanges")
        .doc("active")
        .set({ status: "CANCELLED", cancelledReason: `account_${status}`, updatedAt: nowMs }, { merge: true })
        .catch(() => {});
      const pendingReqsSnap = await firestore
        .collection("emailChangeRequests")
        .where("userId", "==", targetUid)
        .limit(10)
        .get()
        .catch(() => null);
      if (pendingReqsSnap) {
        for (const reqDoc of pendingReqsSnap.docs) {
          const reqData = reqDoc.data();
          if (reqData?.status === "pending" || reqData?.status === "processing") {
            await reqDoc.ref.set({ status: "cancelled", updatedAt: nowMs }, { merge: true }).catch(() => {});
          }
        }
      }
    }

    await userRef.set(updateFields, { merge: true });
    webmasterRoleCache.delete(targetUid);

    const notifTitle =
      status === "suspended"
        ? "Account Suspended"
        : status === "banned"
        ? "Account Banned"
        : "Account Re-activated";
    const notifMessage =
      status === "suspended"
        ? `Your account has been suspended. Reason: ${rawReason}${rawSuspendedUntil ? ` (Until: ${new Date(rawSuspendedUntil).toLocaleString()})` : " (Indefinite)"}.`
        : status === "banned"
        ? `Your account has been permanently banned. Reason: ${rawReason}.`
        : "Your LinkCloud account has been restored to active status by Webmaster.";

    await firestore.collection("notifications").add({
      userId: targetUid,
      title: notifTitle,
      message: notifMessage,
      type: status === "active" ? "approval" : "rejection",
      read: false,
      createdAt: nowIso,
    });

    await firestore.collection("audit_logs").add({
      action: shouldDisable ? (status === "banned" ? "USER_BANNED" : "USER_SUSPENDED") : "USER_STATUS_UPDATED",
      targetUid,
      actorUid: callerUid,
      actorEmail: callerEmail,
      details: {
        newStatus: status,
        disabled: shouldDisable,
        reason: rawReason || undefined,
        suspendedUntil: rawSuspendedUntil || undefined,
        actorEmail: callerEmail,
      },
      createdAt: nowIso,
      timestamp: nowIso,
    });

    let emailDispatched = false;
    if (targetEmail && (status === "suspended" || status === "banned" || status === "active")) {
      const origin = process.env.APP_URL || process.env.VITE_APP_URL || "http://localhost:3000";
      const key = status === "suspended" ? "susp" : status === "banned" ? "ban" : "react";
      const event = status === "suspended" ? "suspension" : status === "banned" ? "ban" : "reactivation";
      const mailRes = await dispatchManagedTemplateEmail({
        store: createNodeMailStore(firestore),
        env: process.env as any,
        key,
        event,
        to: targetEmail,
        uid: targetUid,
        actorUid: callerUid,
        actorEmail: callerEmail,
        userData: targetUserData,
        user: {
          fullName: targetUserData?.displayName || "LinkCloud Member",
          accountUid: targetUserData?.accountUid || targetUid,
          username: targetUserData?.username || "",
          email: targetEmail,
          phone: targetUserData?.phone || "",
          createdAt: targetUserData?.createdAt,
        },
        extra: {
          reason: rawReason,
          violatedPolicy: rawPolicy,
          suspensionDuration: durationLabel,
          suspendedUntil: rawSuspendedUntil || "",
          decisionId: decisionId || "",
          appealReference: appealReference || "",
        },
        appUrl: origin,
        idempotencyKey: `${event}:${targetUid}:${Math.floor(nowMs / MS_PER_MINUTE)}`,
      }).catch(() => null);
      emailDispatched = Boolean(mailRes?.sent || mailRes?.queued);
    }

    sendJson(res, {
      success: true,
      uid: targetUid,
      status,
      disabled: shouldDisable,
      authUpdated,
      emailDispatched,
      decisionId,
      appealReference,
      timestamp: nowIso,
    });
  } catch (err: any) {
    console.error("[Admin API] Failed to update user status:", err);
    sendAdminError(res, err, "Failed to update user status.");
  }
}


export async function handleAdminUserUpdateRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405);
    return;
  }

  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401);
    return;
  }

  const callerUid = authResult.uid!;
  const callerEmail = resolveWebmasterActorEmail(authResult.email);
  const body = await parseBody(req);
  const targetUid = typeof body.uid === "string" ? body.uid.trim() : "";

  if (!targetUid) {
    sendJson(res, { error: "Missing or invalid 'uid' parameter." }, 400);
    return;
  }

  const app = getFirebaseAdminApp()!;
  const adminAuth = getAuth(app);
  const firestore = getFirestore(app);

  try {
    const userRef = firestore.collection("users").doc(targetUid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      sendJson(res, { error: `User document for UID '${targetUid}' was not found.` }, 404);
      return;
    }

    const existingUser = userSnap.data() || {};
    const nowIso = new Date().toISOString();

    if (body.role === "webmaster" || body.role === "user") {
      const nextRole: "webmaster" | "user" = body.role;
      const currentRole = existingUser.role === "webmaster" ? "webmaster" : "user";

      if (nextRole !== currentRole) {
        if (targetUid === callerUid && nextRole !== "webmaster") {
          sendJson(
            res,
            { error: "Self-Protection: You cannot demote your own active Webmaster account." },
            403
          );
          return;
        }

        if (nextRole === "user") {
          const webmastersSnap = await firestore.collection("webmaster").get();
          const activeCount = webmastersSnap.docs.filter((d) => {
            const docData = d.data();
            return docData.active !== false && (docData.role === "webmaster" || !docData.role);
          }).length;
          if (activeCount <= 1) {
            sendJson(
              res,
              { error: "Last-Webmaster Safeguard: At least one active Webmaster must remain in the system." },
              403
            );
            return;
          }
        }

        if (nextRole === "webmaster") {
          await firestore.collection("webmaster").doc(targetUid).set(
            {
              uid: targetUid,
              email: existingUser.email || "",
              role: "webmaster",
              active: true,
              promotedBy: callerUid,
              promotedByEmail: callerEmail,
              updatedAt: nowIso,
            },
            { merge: true }
          );
        } else {
          await firestore.collection("webmaster").doc(targetUid).delete();
        }

        await userRef.set({ role: nextRole, updatedAt: nowIso }, { merge: true });
        webmasterRoleCache.delete(targetUid);

        try {
          await adminAuth.setCustomUserClaims(targetUid, {
            role: nextRole,
            accountUid: existingUser.accountUid || targetUid,
          });
        } catch (err: any) {
          console.warn("[Admin API] Custom claims sync notice:", err?.message || err);
        }

        await firestore.collection("audit_logs").add({
          action: "USER_ROLE_CHANGED",
          targetUid,
          actorUid: callerUid,
          actorEmail: callerEmail,
          details: `Changed user ${targetUid} role from ${currentRole} to ${nextRole}`,
          createdAt: nowIso,
          timestamp: nowIso,
        });

        if (body.roleOnly === true) {
          sendJson(res, { success: true, uid: targetUid, role: nextRole, timestamp: nowIso });
          return;
        }
      } else if (body.roleOnly === true) {
        sendJson(res, { success: true, uid: targetUid, role: currentRole, timestamp: nowIso });
        return;
      }
    }

    const nameCheck = validateFullName(typeof body.displayName === "string" ? body.displayName : "");
    if (!nameCheck.valid) {
      sendJson(res, { error: nameCheck.error || "Invalid Full Name." }, 400);
      return;
    }

    const rawPhone = typeof body.phone === "string" ? body.phone.trim() : "";
    let canonicalPhone = "";
    const batch = firestore.batch();

    const prevPhone = typeof existingUser.phone === "string" ? existingUser.phone.trim() : "";
    const prevNorm = prevPhone ? normalizeIndianMobileNumber(prevPhone) : null;
    const oldKeys = new Set<string>();
    if (prevPhone) oldKeys.add(prevPhone);
    if (prevNorm?.valid) {
      for (const v of prevNorm.variations) oldKeys.add(v);
    }

    if (rawPhone) {
      const phoneNorm = normalizeIndianMobileNumber(rawPhone);
      if (!phoneNorm.valid) {
        sendJson(res, { error: "Please enter a valid 10-digit Indian mobile number." }, 400);
        return;
      }
      canonicalPhone = phoneNorm.canonical;

      for (const variation of phoneNorm.variations) {
        const idxSnap = await firestore.collection("mobileIndex").doc(variation).get();
        if (idxSnap.exists) {
          const idxUid = String(idxSnap.data()?.uid || "");
          if (idxUid && idxUid !== targetUid) {
            sendJson(res, { error: "This mobile number is already registered with another LinkCloud user." }, 409);
            return;
          }
        }
      }

      for (const oldKey of oldKeys) {
        if (oldKey && oldKey !== canonicalPhone) {
          const oldIdxSnap = await firestore.collection("mobileIndex").doc(oldKey).get();
          if (oldIdxSnap.exists) {
            const oldOwner = String(oldIdxSnap.data()?.uid || "");
            if (!oldOwner || oldOwner === targetUid) {
              batch.delete(oldIdxSnap.ref);
            }
          }
        }
      }

      batch.set(
        firestore.collection("mobileIndex").doc(canonicalPhone),
        {
          uid: targetUid,
          phone: canonicalPhone,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    } else {
      for (const oldKey of oldKeys) {
        if (oldKey) {
          const oldIdxSnap = await firestore.collection("mobileIndex").doc(oldKey).get();
          if (oldIdxSnap.exists) {
            const oldOwner = String(oldIdxSnap.data()?.uid || "");
            if (!oldOwner || oldOwner === targetUid) {
              batch.delete(oldIdxSnap.ref);
            }
          }
        }
      }
    }

    const phoneChanged = canonicalPhone !== (prevNorm?.valid ? prevNorm.canonical : existingUser.phone || "");
    const updates: Record<string, any> = {
      displayName: nameCheck.formatted,
      phone: canonicalPhone,
      dob: typeof body.dob === "string" ? body.dob.trim() : existingUser.dob || "",
      address: typeof body.address === "string" ? body.address.trim() : existingUser.address || "",
      state: typeof body.state === "string" ? body.state.trim() : existingUser.state || "",
      district: typeof body.district === "string" ? body.district.trim() : existingUser.district || "",
      city: typeof body.city === "string" ? body.city.trim() : existingUser.city || "",
      bio: typeof body.bio === "string" ? body.bio.trim() : existingUser.bio || "",
      updatedAt: nowIso,
    };
    if (phoneChanged && !canonicalPhone) {
      updates.phoneVerified = false;
    }

    batch.set(userRef, updates, { merge: true });
    batch.set(firestore.collection("audit_logs").doc(), {
      action: "USER_PROFILE_UPDATED",
      targetUid,
      actorUid: callerUid,
      actorEmail: callerEmail,
      details: `Webmaster updated profile details for user ${targetUid}`,
      createdAt: nowIso,
      timestamp: nowIso,
    });
    await batch.commit();

    try {
      await adminAuth.updateUser(targetUid, { displayName: nameCheck.formatted });
    } catch {
      // Non-fatal
    }

    sendJson(res, {
      success: true,
      uid: targetUid,
      user: updates,
      timestamp: nowIso,
    });
  } catch (err: any) {
    console.error("[Admin API] Failed to update user profile:", err);
    sendAdminError(res, err, "Failed to update user profile.");
  }
}

export async function handleAdminUserDeleteRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405);
    return;
  }

  // 1. Verify Webmaster authorization
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401);
    return;
  }

  const callerUid = authResult.uid!;
  const callerEmail = resolveWebmasterActorEmail(authResult.email);

  const data = await parseBody(req);
  const { uid: targetUid } = data;
  const requestId = typeof data.requestId === "string" ? data.requestId.trim() : "";
  const reason = (typeof data.reason === "string" && data.reason.trim()) || "Webmaster administrative deletion";
  const emailEvent = data.emailEvent === "deletion_approved" ? "deletion_approved" : "account_deleted";

  if (!targetUid || typeof targetUid !== "string") {
    sendJson(res, { error: "Missing or invalid 'uid' parameter." }, 400);
    return;
  }

  if (targetUid === callerUid) {
    sendJson(
      res,
      { error: "Self-Protection: You cannot delete your active Webmaster account." },
      403
    );
    return;
  }

  const app = getFirebaseAdminApp()!;
  const auth = getAuth(app);
  const firestore = getFirestore(app);

  try {
    const targetWebmasterDoc = await firestore.collection("webmaster").doc(targetUid).get();
    const targetUserDoc = await firestore.collection("users").doc(targetUid).get();
    const isTargetWebmaster = Boolean(
      (targetWebmasterDoc.exists && (targetWebmasterDoc.data()?.role === "webmaster" || targetWebmasterDoc.data()?.active === true)) ||
      (targetUserDoc.exists && targetUserDoc.data()?.role === "webmaster")
    );

    if (isTargetWebmaster) {
      const webmastersSnap = await firestore.collection("webmaster").get();
      const activeCount = webmastersSnap.docs.filter((d) => {
        const docData = d.data();
        return docData.active !== false && (docData.role === "webmaster" || !docData.role);
      }).length;

      if (activeCount <= 1) {
        sendJson(
          res,
          { error: "Forbidden: Cannot delete the last remaining active Webmaster account in the system." },
          403
        );
        return;
      }

      sendJson(
        res,
        { error: "Security Protection: Webmaster accounts cannot be deleted through the user management API." },
        403
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const userDocRef = firestore.collection("users").doc(targetUid);
    const userData = targetUserDoc.exists ? targetUserDoc.data() || {} : {};

    const targetEmail = typeof userData.email === "string" ? userData.email.trim().toLowerCase() : "";
    const targetCanonicalEmail = canonicalGmailKey(targetEmail);
    const targetPhone = typeof userData.phone === "string" ? userData.phone.trim() : "";
    const targetAccountUid = userData.accountUid || targetUid;

    // 1. Delete from Firebase Auth FIRST (fail closed if non-404 error)
    let authDeleted = false;
    try {
      await auth.deleteUser(targetUid);
      authDeleted = true;
    } catch (authErr: any) {
      if (authErr?.code === "auth/user-not-found") {
        authDeleted = true;
      } else {
        sendJson(
          res,
          { error: "Unable to delete user authentication record right now. Firestore data was left intact." },
          502
        );
        return;
      }
    }

    const batch = firestore.batch();

    // 2. Anonymize groups & delete groupOwnership (consult both collections for legacy + new docs)
    const [groupsSnap, ownershipSnap] = await Promise.all([
      firestore.collection("groups").where("submittedBy", "==", targetUid).get(),
      firestore.collection("groupOwnership").where("submittedBy", "==", targetUid).get(),
    ]);
    const affectedGroupIds = new Set<string>();
    const existingGroupDocs = new Map<string, FirebaseFirestore.DocumentReference>();
    for (const gDoc of groupsSnap.docs) {
      affectedGroupIds.add(gDoc.id);
      existingGroupDocs.set(gDoc.id, gDoc.ref);
    }
    for (const oDoc of ownershipSnap.docs) {
      affectedGroupIds.add(oDoc.id);
    }
    for (const gId of affectedGroupIds) {
      const gRef = existingGroupDocs.get(gId) || firestore.collection("groups").doc(gId);
      const exists = existingGroupDocs.has(gId) || (await gRef.get().then((s) => s.exists).catch(() => false));
      if (exists) {
        const updatePayload: Record<string, any> = {
          submitterDeleted: true,
          publicContactPhone: "",
          updatedAt: nowIso,
        };
        for (const key of GROUP_OWNERSHIP_FIELD_KEYS) {
          updatePayload[key] = FieldValue.delete();
        }
        batch.update(gRef, updatePayload);
      }
      batch.delete(firestore.collection("groupOwnership").doc(gId));
    }

    // 3. Purge favorites, notifications, deletionRequests, complaints, contacts, subcollections
    const [favsSnap, notifSnap, delReqsSnap] = await Promise.all([
      firestore.collection("favorites").where("userId", "==", targetUid).get(),
      firestore.collection("notifications").where("userId", "==", targetUid).get(),
      firestore.collection("deletionRequests").where("uid", "==", targetUid).get(),
    ]);
    favsSnap.docs.forEach((d) => batch.delete(d.ref));
    notifSnap.docs.forEach((d) => batch.delete(d.ref));
    delReqsSnap.docs.forEach((d) =>
      batch.set(
        d.ref,
        {
          status: "completed",
          completedAt: nowIso,
          approvedAt: nowIso,
          approvedBy: callerUid,
          approvedByEmail: callerEmail,
          reviewedAt: nowIso,
          reviewedBy: callerUid,
          reviewedByEmail: callerEmail,
          updatedAt: nowIso,
        },
        { merge: true }
      )
    );
    if (requestId && !delReqsSnap.docs.some((d) => d.id === requestId)) {
      batch.set(
        firestore.collection("deletionRequests").doc(requestId),
        {
          status: "completed",
          completedAt: nowIso,
          approvedAt: nowIso,
          approvedBy: callerUid,
          approvedByEmail: callerEmail,
          reviewedAt: nowIso,
          reviewedBy: callerUid,
          reviewedByEmail: callerEmail,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    if (targetEmail) {
      const [compsSnap, contsSnap] = await Promise.all([
        firestore.collection("complaints").where("email", "==", targetEmail).get(),
        firestore.collection("contacts").where("email", "==", targetEmail).get(),
      ]);
      compsSnap.docs.forEach((d) => batch.delete(d.ref));
      contsSnap.docs.forEach((d) => batch.delete(d.ref));
    }

    for (const sub of ["emailChanges", "email_history"]) {
      const subSnap = await firestore.collection("users").doc(targetUid).collection(sub).get();
      subSnap.docs.forEach((d) => batch.delete(d.ref));
    }

    if (targetAccountUid) {
      batch.set(
        firestore.collection("accountUidRegistry").doc(targetAccountUid),
        {
          accountUid: targetAccountUid,
          firebaseUid: targetUid,
          status: "deleted",
          deletedAt: nowIso,
        },
        { merge: true }
      );
    }

    batch.set(
      firestore.collection("deletedAccounts").doc(targetAccountUid),
      {
        accountUid: targetAccountUid,
        status: "permanently_deleted",
        deletedAt: nowIso,
        deletedBy: callerUid,
        deletedByEmail: callerEmail,
        reason,
        deletionType: requestId ? "webmaster_approved" : "webmaster_direct_delete",
        reRegistrationAllowed: true,
      },
      { merge: true }
    );

    for (const ek of Array.from(new Set([targetEmail, targetCanonicalEmail].filter(Boolean)))) {
      batch.delete(firestore.collection("emailIndex").doc(ek));
    }
    if (targetPhone) {
      const phoneNorm = normalizeIndianMobileNumber(targetPhone);
      const phoneKeys = phoneNorm.valid ? phoneNorm.variations : [targetPhone];
      for (const pk of Array.from(new Set([targetPhone, ...phoneKeys]))) {
        batch.delete(firestore.collection("mobileIndex").doc(pk));
      }
    }

    const targetUsername = typeof userData.username === "string" ? userData.username.trim().toLowerCase() : "";
    if (targetUsername) {
      batch.delete(firestore.collection("usernameRegistry").doc(targetUsername));
    }
    batch.delete(userDocRef);
    batch.delete(firestore.collection("pendingRegistrations").doc(targetUid));
    batch.delete(firestore.collection("authThrottle").doc(`lock_${targetUid}`));

    batch.set(firestore.collection("audit_logs").doc(), {
      action: requestId ? "USER_DELETION_APPROVED" : "USER_DELETED_ADMIN",
      targetUid,
      actorUid: callerUid,
      details: {
        targetAccountUid,
        emailMasked: maskEmailAddress(targetEmail),
        actorEmail: callerEmail,
        reason,
      },
      createdAt: nowIso,
      timestamp: nowIso,
    });

    const targetAvatar =
      (typeof userData.avatarPublicId === "string" && userData.avatarPublicId) ||
      (typeof userData.photoURL === "string" && userData.photoURL) ||
      "";

    await batch.commit();
    await clearLoginLockout(createNodeThrottleStore(firestore), targetUid).catch(() => {});
    webmasterRoleCache.delete(targetUid);
    if (targetAvatar) {
      await destroyCloudinaryPublicIdServer({ publicIdOrUrl: targetAvatar, env: process.env as any }).catch(() => {});
    }

    let emailDispatched = false;
    if (targetEmail && targetEmail.includes("@")) {
      const origin = process.env.APP_URL || process.env.VITE_APP_URL || "http://localhost:3000";
      const mailRes = await dispatchManagedTemplateEmail({
        store: createNodeMailStore(firestore),
        env: process.env as any,
        key: "del",
        event: emailEvent,
        to: targetEmail,
        uid: targetUid,
        actorUid: callerUid,
        actorEmail: callerEmail,
        userData,
        user: {
          fullName: userData.displayName || "Former Member",
          accountUid: targetAccountUid,
          username: userData.username || "",
          email: targetEmail,
          phone: targetPhone,
          createdAt: userData.createdAt,
        },
        extra: { reason, requestId, approvedBy: callerEmail },
        appUrl: origin,
        idempotencyKey: `del:${targetUid}`,
      }).catch(() => null);
      emailDispatched = Boolean(mailRes?.sent || mailRes?.queued);
    }

    sendJson(res, {
      success: true,
      uid: targetUid,
      authDeleted,
      emailDispatched,
      timestamp: nowIso,
    });
  } catch (err: any) {
    console.error("[Admin API] Failed to delete user:", err);
    sendAdminError(res, err, "Failed to delete user.");
  }
}

export async function handleAdminUserRejectDeletionRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }

  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401, req);
    return;
  }

  const callerUid = authResult.uid!;
  const callerEmail = resolveWebmasterActorEmail(authResult.email);
  const body = await parseBody(req);
  const requestId = typeof body.requestId === "string" ? body.requestId.trim() : "";
  const targetUid = typeof body.uid === "string" ? body.uid.trim() : "";
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  const nextSteps = typeof body.nextSteps === "string" ? body.nextSteps.trim().slice(0, 500) : "";

  if (!requestId || !targetUid) {
    sendJson(res, { error: "Missing requestId or uid." }, 400, req);
    return;
  }
  if (reason.length < 10) {
    sendJson(res, { error: "Please provide a rejection reason of at least 10 characters." }, 400, req);
    return;
  }

  const app = getFirebaseAdminApp()!;
  const firestore = getFirestore(app);

  try {
    const [reqSnap, userSnap] = await Promise.all([
      firestore.collection("deletionRequests").doc(requestId).get(),
      firestore.collection("users").doc(targetUid).get(),
    ]);

    if (!reqSnap.exists) {
      sendJson(res, { error: `Deletion request record '${requestId}' was not found.` }, 404, req);
      return;
    }

    const userData = userSnap.exists ? userSnap.data() || {} : null;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const cooldownUntilIso = new Date(nowMs + DELETION_REJECT_COOLDOWN_MS).toISOString();

    const batch = firestore.batch();
    batch.set(
      reqSnap.ref,
      {
        status: "rejected",
        rejectedAt: nowIso,
        rejectedBy: callerUid,
        rejectedByEmail: callerEmail,
        reviewedAt: nowIso,
        reviewedBy: callerUid,
        reviewedByEmail: callerEmail,
        rejectionReason: reason,
        nextSteps: nextSteps || null,
        cooldownUntil: cooldownUntilIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    if (userSnap.exists) {
      batch.set(
        userSnap.ref,
        {
          deletionRequested: false,
          deletionStatus: "rejected",
          deletionRejectedAt: nowIso,
          deletionRejectionReason: reason,
          deletionRejectionNextSteps: nextSteps || null,
          deletionCooldownUntil: cooldownUntilIso,
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    batch.set(firestore.collection("notifications").doc(), {
      userId: targetUid,
      title: "Account Deletion Request Rejected",
      message: `Your account deletion request was reviewed and rejected. Reason: ${reason}. You may submit a new request after 7 days.`,
      type: "rejection",
      read: false,
      createdAt: nowIso,
    });

    const targetEmail = typeof userData?.email === "string" ? userData.email.trim().toLowerCase() : "";
    batch.set(firestore.collection("audit_logs").doc(), {
      action: "USER_DELETION_REJECTED",
      targetUid,
      actorUid: callerUid,
      details: {
        requestId,
        emailMasked: maskEmailAddress(targetEmail),
        reason,
      },
      createdAt: nowIso,
      timestamp: nowIso,
    });

    await batch.commit();

    let emailDispatched = false;
    if (targetEmail && targetEmail.includes("@")) {
      const origin = process.env.APP_URL || process.env.VITE_APP_URL || "http://localhost:3000";
      const mailRes = await dispatchManagedTemplateEmail({
        store: createNodeMailStore(firestore),
        env: process.env as any,
        key: "delrej",
        event: "deletion_rejected",
        to: targetEmail,
        uid: targetUid,
        actorUid: callerUid,
        actorEmail: callerEmail,
        userData,
        user: {
          fullName: userData?.displayName || "LinkCloud Member",
          accountUid: userData?.accountUid || targetUid,
          username: userData?.username || "",
          email: targetEmail,
          phone: userData?.phone || "",
          createdAt: userData?.createdAt,
        },
        extra: { reason, nextSteps, requestId, reviewedBy: callerEmail },
        appUrl: origin,
        idempotencyKey: `delrej:${requestId}`,
      }).catch(() => null);
      emailDispatched = Boolean(mailRes?.sent || mailRes?.queued);
    }

    sendJson(
      res,
      {
        success: true,
        requestId,
        uid: targetUid,
        cooldownUntil: cooldownUntilIso,
        emailDispatched,
      },
      200,
      req
    );
  } catch (err: any) {
    console.error("[Admin API] Reject deletion request error:", err);
    sendAdminError(res, err, "Failed to reject deletion request.");
  }
}

export async function handleAdminStatsRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, { error: "Method not allowed. Use GET." }, 405);
    return;
  }

  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401);
    return;
  }

  const app = getFirebaseAdminApp()!;
  const firestore = getFirestore(app);

  try {
    const [usersSnap, groupsSnap, reportsSnap, complaintsSnap, counterSnap] = await Promise.all([
      firestore.collection("users").count().get(),
      firestore.collection("groups").count().get(),
      firestore.collection("reports").count().get(),
      firestore.collection("complaints").count().get(),
      firestore.collection("counters").doc("userSequence").get(),
    ]);

    const userSequence = counterSnap.exists ? counterSnap.data() : { currentNumber: 100, prefix: "linkcloud" };

    sendJson(res, {
      success: true,
      stats: {
        totalUsers: usersSnap.data().count,
        totalGroups: groupsSnap.data().count,
        totalReports: reportsSnap.data().count,
        totalComplaints: complaintsSnap.data().count,
        userSequence,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error("[Admin API] Failed to fetch stats:", err);
    sendAdminError(res, err, "Failed to fetch stats.");
  }
}

export async function handleAdminReadinessRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, { error: "Method not allowed. Use GET." }, 405, req);
    return;
  }

  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401, req);
    return;
  }

  const readiness = evaluateServerReadiness(process.env);
  try {
    const app = getFirebaseAdminApp();
    if (app) {
      const firestore = getFirestore(app);
      const [settingsSnap, healthSnap, turnstileDiagSnap] = await Promise.all([
        firestore.collection("settings").doc("site").get().catch(() => null),
        firestore.doc("mail_state/provider_health").get().catch(() => null),
        firestore.doc(TURNSTILE_DIAGNOSTICS_DOC_PATH).get().catch(() => null),
      ]);
      const siteData = settingsSnap?.exists ? settingsSnap.data() : null;
      const healthData = healthSnap?.exists ? healthSnap.data() : null;
      readiness.turnstileDiagnostics = sanitizeTurnstileDiagnosticsDoc(
        turnstileDiagSnap?.exists ? (turnstileDiagSnap.data() as Record<string, any>) : null
      );
      const settingsToken =
        typeof siteData?.googleSiteVerification === "string"
          ? siteData.googleSiteVerification.trim()
          : "";
      const envToken =
        typeof process.env.GOOGLE_SITE_VERIFICATION === "string"
          ? process.env.GOOGLE_SITE_VERIFICATION.trim()
          : "";
      readiness.verification = {
        settingsConfigured: settingsToken.length > 0,
        settingsMasked:
          settingsToken.length > 4
            ? `${settingsToken.slice(0, 4)}••••`
            : settingsToken.length > 0
            ? "••••"
            : "",
        envConfigured: envToken.length > 0,
        edgeEmits: settingsToken.length > 0 || envToken.length > 0,
        source: settingsToken.length > 0 ? "settings" : envToken.length > 0 ? "env" : "none",
      };
      if (
        healthData &&
        (healthData.state === "healthy" || healthData.state === "provider_blocked")
      ) {
        readiness.providerHealth = {
          state: healthData.state,
          provider:
            healthData.provider === "resend" ||
            healthData.provider === "mailjet" ||
            healthData.provider === "off"
              ? healthData.provider
              : "resend",
          reason: typeof healthData.reason === "string" ? healthData.reason : "",
          since: typeof healthData.since === "string" ? healthData.since : null,
          updatedAt: typeof healthData.updatedAt === "string" ? healthData.updatedAt : "",
        };
      } else {
        readiness.providerHealth = null;
      }
    }
  } catch {
    // Non-fatal: return env-only readiness if Firestore unavailable
  }

  res.setHeader("Cache-Control", "no-store");
  sendJson(
    res,
    {
      success: true,
      readiness,
      timestamp: new Date().toISOString(),
    },
    200,
    req
  );
}

/**
 * Migration Dry-Run Endpoint: Scans Firestore, detects legacy UIDs, orphaned records,
 * and inconsistencies WITHOUT modifying any production data.
 */
export async function handleAdminMigrationDryRunRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, { error: "Method not allowed. Use GET." }, 405);
    return;
  }

  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401);
    return;
  }

  const app = getFirebaseAdminApp()!;
  const firestore = getFirestore(app);

  try {
    const usersSnap = await firestore.collection("users").get();
    const groupsSnap = await firestore.collection("groups").get();
    const counterSnap = await firestore.collection("counters").doc("userSequence").get();
    const emailIndexSnap = await firestore.collection("emailIndex").get();
    const mobileIndexSnap = await firestore.collection("mobileIndex").get();
    const registrySnap = await firestore.collection("accountUidRegistry").get();

    const userIds = new Set<string>();
    const legacyUids: string[] = [];
    const canonicalUids: string[] = [];
    const duplicateEmails = new Map<string, number>();
    const duplicatePhones = new Map<string, number>();

    const usersWithoutIndex: string[] = [];
    const indexedEmails = new Set<string>();
    const indexedPhones = new Set<string>();

    emailIndexSnap.forEach((doc) => indexedEmails.add(doc.id.toLowerCase()));
    mobileIndexSnap.forEach((doc) => indexedPhones.add(doc.id));

    usersSnap.forEach((doc) => {
      const data = doc.data();
      const uid = doc.id;
      userIds.add(uid);

      if (/^linkcloud\d+$/.test(uid)) {
        canonicalUids.push(uid);
      } else {
        legacyUids.push(uid);
      }

      if (data.email) {
        const e = data.email.toLowerCase();
        duplicateEmails.set(e, (duplicateEmails.get(e) || 0) + 1);
        if (!indexedEmails.has(e)) {
          usersWithoutIndex.push(uid);
        }
      }

      if (data.phone) {
        duplicatePhones.set(data.phone, (duplicatePhones.get(data.phone) || 0) + 1);
      }
    });

    // Check orphan groups
    const orphanedGroups: string[] = [];
    groupsSnap.forEach((doc) => {
      const data = doc.data();
      if (data.submittedBy && !userIds.has(data.submittedBy)) {
        orphanedGroups.push(doc.id);
      }
    });

    const sequenceData = counterSnap.exists
      ? counterSnap.data()
      : { currentNumber: 100, prefix: "linkcloud" };

    const report = {
      dryRun: true,
      timestamp: new Date().toISOString(),
      summary: {
        totalUsers: usersSnap.size,
        totalGroups: groupsSnap.size,
        canonicalUidCount: canonicalUids.length,
        legacyUidCount: legacyUids.length,
        indexedEmailCount: emailIndexSnap.size,
        indexedPhoneCount: mobileIndexSnap.size,
        registryCount: registrySnap.size,
        orphanedGroupCount: orphanedGroups.length,
        unindexedUserCount: usersWithoutIndex.length,
      },
      sequence: sequenceData,
      legacyUids: legacyUids.slice(0, 50),
      orphanedGroupSample: orphanedGroups.slice(0, 20),
      unindexedUserSample: usersWithoutIndex.slice(0, 20),
      status: "READY_FOR_SEQUENTIAL_PROVISIONING",
    };

    sendJson(res, { success: true, report });
  } catch (err: any) {
    console.error("[Admin API] Dry-run error:", err);
    sendAdminError(res, err, "Failed to perform migration dry-run.");
  }
}

export async function handleAdminCleanupUnverifiedRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    const cors = buildCorsHeaders({
      requestOrigin: typeof req.headers.origin === "string" ? req.headers.origin : undefined,
      requestUrl: req.url,
      env: process.env as any,
      methods: "POST, OPTIONS",
      allowHeaders: "Content-Type, Authorization, X-Cron-Secret",
    });
    res.writeHead(204, cors);
    res.end();
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed" }, 405, req);
    return;
  }

  try {
    const authHeader = (req.headers.authorization || "").trim();
    const cronSecretHeader = (
      (Array.isArray(req.headers["x-cron-secret"])
        ? req.headers["x-cron-secret"][0]
        : req.headers["x-cron-secret"]) || ""
    ).trim();
    const envCronSecret = (process.env.CRON_SECRET || process.env.CLEANUP_CRON_SECRET || "").trim();

    let callerActor = "scheduler_cron";

    if (cronSecretHeader) {
      if (!envCronSecret) {
        sendJson(res, { error: "Server configuration error: CRON_SECRET or CLEANUP_CRON_SECRET missing" }, 500, req);
        return;
      }

      if (!constantTimeEqualStrings(cronSecretHeader, envCronSecret)) {
        sendJson(res, { error: "Unauthorized: Invalid Cron secret" }, 401, req);
        return;
      }

      callerActor = "scheduler_cron";
    } else {
      if (!authHeader) {
        sendJson(res, { error: "Unauthorized: Requires Webmaster role or valid Cron secret" }, 401);
        return;
      }

      if (envCronSecret && constantTimeEqualStrings(authHeader, `Bearer ${envCronSecret}`)) {
        callerActor = "scheduler_cron";
      } else {
        const auth = await verifyWebmasterToken(req);
        if (!auth.valid) {
          sendJson(res, { error: auth.error || "Webmaster authentication required" }, auth.statusCode || 403);
          return;
        }
        callerActor = auth.email || "webmaster";
      }
    }

    const app = getFirebaseAdminApp()!;
    const auth = getAuth(app);
    const firestore = getFirestore(app);
    const throttleStore = createNodeThrottleStore(firestore);
    const mailStore = createNodeMailStore(firestore);
    const now = Date.now();
    const cutoffIso = new Date(now - UNVERIFIED_CLEANUP_MS).toISOString();
    const origin = process.env.APP_URL || process.env.VITE_APP_URL || "http://localhost:3000";

    const candidateUids = new Map<string, { uid: string; email: string; phone?: string; createdAt: string }>();

    // 1. Check pendingRegistrations
    try {
      const pendingSnap = await firestore.collection("pendingRegistrations").get();
      pendingSnap.forEach((doc) => {
        const d = doc.data();
        candidateUids.set(doc.id, {
          uid: doc.id,
          email: (d.email || "").trim().toLowerCase(),
          phone: d.phone || "",
          createdAt: d.registrationCreatedAt || d.createdAt || "",
        });
      });
    } catch (e) {
      console.warn("[Admin API] pendingRegistrations read note:", e);
    }

    // 2. Check users collection (unverified OR emailVerified === false)
    try {
      const usersSnap = await firestore.collection("users").get();
      usersSnap.forEach((doc) => {
        const d = doc.data();
        if (
          (d.status === "pending_verification" || d.emailVerified === false) &&
          d.role !== "webmaster" &&
          !candidateUids.has(doc.id)
        ) {
          candidateUids.set(doc.id, {
            uid: doc.id,
            email: (d.email || "").trim().toLowerCase(),
            phone: d.phone || "",
            createdAt: d.registrationCreatedAt || d.createdAt || "",
          });
        }
      });
    } catch (e) {
      console.warn("[Admin API] users query note:", e);
    }

    let cleanedCount = 0;
    let skippedVerifiedCount = 0;
    let skippedRecentCount = 0;
    let skippedProtectedCount = 0;
    let reactivatedCount = 0;
    const results: any[] = [];

    for (const [uid, candidate] of candidateUids.entries()) {
      const webmasterDoc = await firestore.collection("webmaster").doc(uid).get();
      if (webmasterDoc.exists && webmasterDoc.data()?.role === "webmaster") {
        skippedProtectedCount++;
        results.push({ uid, status: "SKIPPED_WEBMASTER" });
        continue;
      }

      const userDocSnap = await firestore.collection("users").doc(uid).get();
      const userData = userDocSnap.data();
      if (userData?.role === "webmaster") {
        skippedProtectedCount++;
        results.push({ uid, status: "SKIPPED_WEBMASTER_ROLE" });
        continue;
      }

      const regTimestampStr = candidate.createdAt || userData?.registrationCreatedAt || userData?.createdAt;
      const regTimeMs = regTimestampStr ? Date.parse(String(regTimestampStr)) : 0;

      let authUser: any = null;
      try {
        authUser = await auth.getUser(uid);
      } catch {
        // user may not exist in auth
      }

      const authCreatedMs = authUser?.metadata?.creationTime
        ? new Date(authUser.metadata.creationTime).getTime()
        : 0;
      const effectiveCreationMs = regTimeMs > 0 ? regTimeMs : authCreatedMs;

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

      const cleanEmail = (candidate.email || userData?.email || "").toLowerCase();
      const isPhoneOtpOnlyAccount =
        !cleanEmail && Boolean(userData?.phoneVerified === true || authUser?.phoneNumber);

      if (authUser?.emailVerified === true || userData?.emailVerified === true || userData?.status === "active" || isPhoneOtpOnlyAccount) {
        skippedVerifiedCount++;
        await firestore.collection("pendingRegistrations").doc(uid).delete().catch(() => {});
        results.push({
          uid,
          emailMasked: maskEmailAddress(cleanEmail),
          status: isPhoneOtpOnlyAccount ? "SKIPPED_PHONE_OTP_VERIFIED" : "SKIPPED_VERIFIED",
        });
        continue;
      }

      const isGoogle = authUser?.providerData?.some((p: any) => p.providerId === "google.com");
      const isPhoneProvider = !cleanEmail && authUser?.providerData?.some((p: any) => p.providerId === "phone");
      if (isGoogle || isPhoneProvider) {
        skippedProtectedCount++;
        results.push({ uid, emailMasked: maskEmailAddress(cleanEmail), status: "SKIPPED_PROTECTED_PROVIDER" });
        continue;
      }

      const cleanPhone = candidate.phone || userData?.phone || "";
      const canonicalEmail = canonicalGmailKey(cleanEmail);

      if (authUser) {
        await auth.deleteUser(uid).catch((err: any) => {
          console.warn(`[Admin API] Auth delete notice for ${uid}:`, err.message);
        });
      }

      const batch = firestore.batch();
      for (const sub of ["emailChanges", "email_history"]) {
        const subSnap = await firestore.collection("users").doc(uid).collection(sub).get();
        subSnap.docs.forEach((d) => batch.delete(d.ref));
      }
      batch.delete(firestore.collection("users").doc(uid));
      batch.delete(firestore.collection("userProfiles").doc(uid));
      for (const ek of Array.from(new Set([cleanEmail, canonicalEmail].filter(Boolean)))) {
        batch.delete(firestore.collection("emailIndex").doc(ek));
      }
      if (cleanPhone) {
        const phoneNorm = normalizeIndianMobileNumber(cleanPhone);
        const phoneKeys = phoneNorm.valid ? phoneNorm.variations : [cleanPhone];
        for (const pk of Array.from(new Set([cleanPhone, ...phoneKeys]))) {
          batch.delete(firestore.collection("mobileIndex").doc(pk));
        }
      }
      const cleanUsername = typeof userData?.username === "string" ? userData.username.trim().toLowerCase() : "";
      if (cleanUsername) {
        batch.delete(firestore.collection("usernameRegistry").doc(cleanUsername));
      }
      batch.delete(firestore.collection("accountUidRegistry").doc(uid));
      batch.delete(firestore.collection("pendingRegistrations").doc(uid));
      batch.delete(firestore.collection("authThrottle").doc(`lock_${uid}`));

      const cleanedNowIso = new Date().toISOString();
      const auditRef = firestore.collection("audit_logs").doc();
      batch.set(auditRef, {
        action: "UNVERIFIED_PROVISIONAL_EXPIRED_CLEANUP",
        targetUid: uid,
        actorUid: callerActor,
        details: {
          emailMasked: maskEmailAddress(cleanEmail),
          accountUid: uid,
          registeredAt: regTimestampStr,
          cleanedAt: cleanedNowIso,
          reason: `Unverified provisional registration expired after ${UNVERIFIED_CLEANUP_HOURS}-hour threshold`,
        },
        createdAt: cleanedNowIso,
        timestamp: cleanedNowIso,
      });

      await batch.commit();
      await clearLoginLockout(throttleStore, uid).catch(() => {});

      cleanedCount++;
      results.push({ uid, emailMasked: maskEmailAddress(cleanEmail), status: "CLEANED_SUCCESSFULLY" });
    }

    // Expired Suspension Auto-Reactivation Sweep
    try {
      const suspendedSnap = await firestore.collection("users").where("status", "==", "suspended").get();
      for (const docSnap of suspendedSnap.docs) {
        const u = docSnap.data();
        if (!u.suspendedUntil) continue;
        const expMs = Date.parse(String(u.suspendedUntil));
        if (!Number.isFinite(expMs) || expMs > now) continue;

        const uid = String(u.uid || docSnap.id).trim();
        const nowIso = new Date().toISOString();
        const autoDecisionId = `AUTO-${now.toString(36).toUpperCase()}`;
        await auth.updateUser(uid, { disabled: false }).catch(() => {});
        await docSnap.ref.set(
          {
            status: "active",
            active: true,
            suspended: false,
            banned: false,
            moderationReason: null,
            suspensionReason: null,
            violatedPolicy: null,
            suspensionDuration: null,
            suspendedUntil: null,
            decisionId: autoDecisionId,
            activatedAt: nowIso,
            activatedBy: "system_expiry",
            updatedAt: nowIso,
          },
          { merge: true }
        );
        await clearLoginLockout(throttleStore, uid);

        await firestore.collection("notifications").add({
          userId: uid,
          title: "Account Suspension Expired",
          message: "Your temporary LinkCloud suspension period has ended and your account is now active again.",
          type: "approval",
          read: false,
          createdAt: nowIso,
        }).catch(() => {});

        const targetEmail = typeof u.email === "string" ? u.email.trim().toLowerCase() : "";
        if (targetEmail && targetEmail.includes("@")) {
          await dispatchManagedTemplateEmail({
            store: mailStore,
            env: process.env as any,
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

        await firestore.collection("audit_logs").add({
          action: "USER_SUSPENSION_AUTO_REACTIVATED",
          targetUid: uid,
          actorUid: callerActor,
          details: {
            emailMasked: maskEmailAddress(targetEmail),
            suspendedUntil: u.suspendedUntil,
            decisionId: autoDecisionId,
          },
          createdAt: nowIso,
          timestamp: nowIso,
        }).catch(() => {});

        reactivatedCount++;
      }
    } catch (reactErr) {
      console.warn("[Admin API] Expired suspension sweep note:", reactErr);
    }

    // Reconcile stuck "processing" email change requests
    let reconciledEmailChanges = 0;
    try {
      const reqSnap = await firestore
        .collection("emailChangeRequests")
        .where("status", "==", "processing")
        .limit(500)
        .get();
      for (const reqDocSnap of reqSnap.docs) {
        const reqDoc = reqDocSnap.data() || {};
        const startedAt = Number(reqDoc.processingStartedAt || reqDoc.updatedAt || 0);
        if (!Number.isFinite(startedAt) || now - startedAt < EMAIL_CHANGE_RECONCILE_DELAY_MS) continue;
        const reqId = reqDocSnap.id;
        const targetUid = String(reqDoc.userId || "").trim();
        const newEmail = String(reqDoc.newEmail || "").trim().toLowerCase();
        const oldEmail = String(reqDoc.oldEmail || "").trim().toLowerCase();
        if (!reqId || !targetUid || !newEmail) continue;

        let authUser: any = null;
        try {
          authUser = await auth.getUser(targetUid);
        } catch {
          continue;
        }
        const authEmail = String(authUser?.email || "").trim().toLowerCase();
        const nowIso = new Date(now).toISOString();

        if (authEmail === newEmail) {
          const newCanonical = canonicalGmailKey(newEmail);
          const oldCanonical = canonicalGmailKey(oldEmail);
          const uSnap = await firestore.collection("users").doc(targetUid).get().catch(() => null);
          const uDoc = uSnap?.exists ? uSnap.data() || {} : null;

          const rBatch = firestore.batch();
          rBatch.set(
            reqDocSnap.ref,
            { status: "completed", verifiedAt: now, completedAt: now, updatedAt: now, reconciledAt: now },
            { merge: true }
          );
          rBatch.set(
            firestore.collection("users").doc(targetUid).collection("emailChanges").doc("active"),
            { status: "COMPLETED", targetEmail: newEmail, verifiedAt: now, completedAt: now, updatedAt: now },
            { merge: true }
          );
          rBatch.set(
            firestore.collection("users").doc(targetUid),
            {
              email: newEmail,
              canonicalEmail: newCanonical,
              emailVerified: true,
              emailIndex: newEmail,
              pendingEmail: null,
              activeEmailChangeRequestId: null,
              updatedAt: nowIso,
            },
            { merge: true }
          );
          for (const oldKey of Array.from(new Set([oldEmail, oldCanonical].filter((k) => Boolean(k) && k !== newEmail && k !== newCanonical)))) {
            const oldIdxSnap = await firestore.collection("emailIndex").doc(oldKey).get().catch(() => null);
            const oldIdx = oldIdxSnap?.exists ? oldIdxSnap.data() : null;
            if (oldIdx && (!oldIdx.uid || oldIdx.uid === targetUid)) {
              rBatch.delete(firestore.collection("emailIndex").doc(oldKey));
            }
          }
          rBatch.set(firestore.collection("emailIndex").doc(newEmail), {
            uid: targetUid,
            email: newEmail,
            canonicalEmail: newCanonical,
            status: "active",
            updatedAt: nowIso,
          });
          if (newCanonical && newCanonical !== newEmail) {
            rBatch.set(firestore.collection("emailIndex").doc(newCanonical), {
              uid: targetUid,
              email: newEmail,
              canonicalEmail: newCanonical,
              isCanonicalAlias: true,
              status: "active",
              updatedAt: nowIso,
            });
          }
          await rBatch.commit().catch(() => {});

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
              store: mailStore,
              env: process.env as any,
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
          await reqDocSnap.ref
            .set(
              {
                status: expiresAt > 0 && expiresAt < now ? "expired" : "pending",
                processingStartedAt: null,
                updatedAt: now,
              },
              { merge: true }
            )
            .catch(() => {});
          reconciledEmailChanges++;
        }
      }
    } catch (rErr: any) {
      console.warn("[Admin API] Email-change reconciliation notice:", rErr?.message || rErr);
    }

    let emailQueueProcessed: any = null;
    try {
      emailQueueProcessed = await processEmailRetryQueue(
        mailStore,
        process.env as any,
        25
      );
    } catch (qErr: any) {
      console.warn("[Admin API] Email retry queue notice:", qErr?.message || qErr);
    }

    sendJson(res, {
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
    });
  } catch (err: any) {
    console.error("[Admin API] Cleanup error:", err);
    sendAdminError(res, err, "Failed to execute cleanup.");
  }
}

/**
 * GET /api/admin/settings
 * Retrieves public or administrative site settings
 */
export async function handleAdminSettingsGetRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, { error: "Method not allowed. Use GET." }, 405);
    return;
  }

  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error || "Unauthorized" }, authResult.statusCode || 401);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore service unavailable." }, 503);
    return;
  }

  try {
    const firestore = getFirestore(app);
    const snap = await firestore.collection("settings").doc("site").get();
    if (!snap.exists) {
      sendJson(res, { success: true, settings: null });
      return;
    }
    sendJson(res, { success: true, settings: snap.data() });
  } catch (err: any) {
    console.warn("[Admin API] Settings fetch error:", err?.message || err);
    const isQuota = isFirestoreQuotaError(err);
    sendJson(
      res,
      {
        error: isQuota
          ? "Firestore daily quota exceeded. Daily quota resets tomorrow; please try again later."
          : "Failed to retrieve settings.",
      },
      isQuota ? 503 : 500
    );
  }
}

/**
 * POST /api/admin/settings
 * Updates site settings with strict validation, Webmaster authentication, and audit logging
 */
export async function handleAdminSettingsUpdateRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "POST" && req.method !== "PUT") {
    sendJson(res, { error: "Method not allowed. Use POST or PUT." }, 405);
    return;
  }

  // 1. Verify Webmaster authorization
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401);
    return;
  }

  // 2. Parse & validate body via shared isomorphic validator (identical to Cloudflare)
  const body = await parseBody(req);
  const validation = validateAdminSettingsPayload(body);
  if (!validation.valid || !validation.sanitized) {
    sendJson(res, { error: validation.error || "Invalid settings payload." }, 400);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore service unavailable." }, 503);
    return;
  }

  try {
    const firestore = getFirestore(app);
    const nowIso = new Date().toISOString();

    const updatePayload = {
      ...validation.sanitized,
      updatedAt: nowIso,
      updatedByUid: authResult.uid,
      updatedByEmail: authResult.email,
    };

    const siteSettingsRef = firestore.collection("settings").doc("site");
    const prevSnap = await siteSettingsRef.get().catch(() => null);
    const prevProvider = String(prevSnap?.data()?.emailProvider || "resend").toLowerCase();
    const nextProvider =
      typeof (validation.sanitized as any).emailProvider === "string"
        ? String((validation.sanitized as any).emailProvider).toLowerCase()
        : prevProvider;
    const providerChanged = prevProvider !== nextProvider;

    // Atomic batch write: settings/site (merge preserves legacy compatibility fields) and audit_logs
    const batch = firestore.batch();

    // 1. settings/site
    batch.set(siteSettingsRef, updatePayload, { merge: true });

    // 2. Append tamper-proof audit log (explicit action on emailProvider change)
    const auditRef = firestore.collection("audit_logs").doc();
    batch.set(auditRef, {
      action: providerChanged ? "EMAIL_PROVIDER_CHANGED" : "Settings Changed",
      details: providerChanged
        ? `Email provider changed from ${prevProvider} to ${nextProvider} via Webmaster API`
        : "Updated platform settings & global SEO configuration via Webmaster API",
      ...(providerChanged ? { previousProvider: prevProvider, newProvider: nextProvider } : {}),
      adminUid: authResult.uid || "webmaster",
      adminEmail: resolveWebmasterActorEmail(authResult.email),
      actorUid: authResult.uid || "webmaster",
      actorEmail: resolveWebmasterActorEmail(authResult.email),
      createdAt: nowIso,
      timestamp: nowIso,
    });

    await batch.commit();
    invalidateNodeSeoCaches();

    sendJson(res, {
      success: true,
      message: "Webmaster settings saved successfully.",
      updatedAt: nowIso,
    });
  } catch (err: any) {
    console.error("[Admin API] Failed to save settings:", err);
    const isQuota = isFirestoreQuotaError(err);
    sendJson(
      res,
      {
        error: isQuota
          ? "Firestore daily quota exceeded. Daily quota resets tomorrow; please try again later."
          : err?.message || "Failed to persist settings.",
      },
      isQuota ? 503 : 500
    );
  }
}

/**
 * POST /api/admin/settings/reset
 * Restores selected Tier 2 (and optional opt-in submissionMode) fields to defaults
 * via field-level mergeFields updates, re-read verification, idempotent operationId, and audit_logs.
 */
export async function handleAdminSettingsResetRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405);
    return;
  }

  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error || "Unauthorized" }, authResult.statusCode || 401);
    return;
  }

  const body = await parseBody(req);
  const validation = validateResetRequestPayload(body);
  if (!validation.valid || !validation.data) {
    sendJson(res, { error: validation.error || "Invalid settings reset payload." }, 400);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore service unavailable." }, 503);
    return;
  }

  const { groups, includeSubmissionMode, operationId } = validation.data;
  const completedAuditDocId = `reset_${operationId}`;
  const actorEmail = resolveWebmasterActorEmail(authResult.email);
  const actorUid = authResult.uid || "webmaster";

  try {
    const firestore = getFirestore(app);
    const completedAuditRef = firestore.collection("audit_logs").doc(completedAuditDocId);

    // 1. Idempotency check
    const existingOpSnap = await completedAuditRef.get();
    if (existingOpSnap.exists) {
      const existingOp = existingOpSnap.data() || {};
      if (existingOp.status === "completed") {
        sendJson(res, {
          success: true,
          idempotentReplay: true,
          status: "completed",
          operationId,
          auditId: completedAuditDocId,
          groupsRequested: existingOp.groupsRequested || groups,
          includeSubmissionMode: Boolean(existingOp.includeSubmissionMode),
          restoredKeys: Array.isArray(existingOp.restoredKeys) ? existingOp.restoredKeys : [],
          skippedKeys: Array.isArray(existingOp.skippedKeys) ? existingOp.skippedKeys : [],
          failedKeys: [],
          verificationResult: existingOp.verificationResult || {
            passed: true,
            verifiedCount: Array.isArray(existingOp.restoredKeys) ? existingOp.restoredKeys.length : 0,
            mismatchedKeys: [],
          },
          updatedAt: existingOp.timestamp || existingOp.createdAt,
          message: "Settings restore already completed for this operation.",
        });
        return;
      }
    }

    // 2. Allowlist plan
    const plan = buildResetExecutionPlan(validation.data);
    for (const key of Object.keys(plan.patch)) {
      if (!isAllowlistedResetField(key) || isProtectedTier3Field(key)) {
        sendJson(res, { error: `Security guard: Field '${key}' is not allowlisted for reset.` }, 500);
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const updatePayload: Record<string, any> = {
      ...plan.patch,
      updatedAt: nowIso,
      updatedByUid: actorUid,
      updatedByEmail: actorEmail,
    };

    const siteSettingsRef = firestore.collection("settings").doc("site");

    // 3. Field-level update via mergeFields (never whole-doc overwrite or collection delete)
    try {
      await siteSettingsRef.set(updatePayload, {
        mergeFields: Object.keys(updatePayload),
      });
    } catch (writeErr: any) {
      try {
        await firestore.collection("audit_logs").add({
          action: "Settings Reset Failed",
          details: `Settings reset write failed for ${plan.targetKeys.length} key(s): ${writeErr?.message || "Firestore write error"}`,
          operationId,
          adminUid: actorUid,
          adminEmail: actorEmail,
          actorUid,
          actorEmail,
          groupsRequested: groups,
          includeSubmissionMode,
          restoredKeys: [],
          skippedKeys: plan.skippedKeys,
          failedKeys: plan.targetKeys,
          status: "failed",
          outcome: "failure",
          createdAt: nowIso,
          timestamp: nowIso,
        });
      } catch {
        // ignore secondary audit error on write failure
      }
      sendAdminError(res, writeErr, "Failed to apply settings reset patch.");
      return;
    }

    // 4. Re-read & verify
    const afterSnap = await siteSettingsRef.get();
    const afterDoc = afterSnap.exists ? (afterSnap.data() as Record<string, unknown>) : null;
    const verification = verifyRestoredSiteDoc(afterDoc, plan.targetKeys);
    invalidateNodeSeoCaches();

    if (!verification.passed) {
      const failedKeys = verification.mismatchedKeys.map((m) => m.key);
      let auditWritten = true;
      try {
        await firestore.collection("audit_logs").add({
          action: "Settings Reset Failed",
          details: `Partial failure: ${verification.verifiedKeys.length} restored, ${failedKeys.length} mismatched after verification.`,
          operationId,
          adminUid: actorUid,
          adminEmail: actorEmail,
          actorUid,
          actorEmail,
          groupsRequested: groups,
          includeSubmissionMode,
          restoredKeys: verification.verifiedKeys,
          skippedKeys: plan.skippedKeys,
          failedKeys,
          status: "partial_failure",
          outcome: "failure",
          verificationResult: {
            passed: false,
            verifiedCount: verification.verifiedKeys.length,
            mismatchedKeys: verification.mismatchedKeys,
          },
          createdAt: nowIso,
          timestamp: nowIso,
        });
      } catch {
        auditWritten = false;
      }

      sendJson(
        res,
        {
          success: false,
          status: "partial_failure",
          auditWritten,
          operationId,
          restoredKeys: verification.verifiedKeys,
          skippedKeys: plan.skippedKeys,
          failedKeys,
          verificationResult: verification,
          error:
            "Post-reset verification failed on one or more settings. You can safely retry using the same operation ID.",
        },
        500
      );
      return;
    }

    // 5. Persist completion audit log (fail-closed)
    try {
      await completedAuditRef.set({
        action: "Settings Restored",
        details: `Restored ${verification.verifiedKeys.length} default setting(s) across ${groups.length} group(s)${
          includeSubmissionMode ? " + submissionMode -> signin" : ""
        }`,
        operationId,
        adminUid: actorUid,
        adminEmail: actorEmail,
        actorUid,
        actorEmail,
        groupsRequested: groups,
        includeSubmissionMode,
        restoredKeys: verification.verifiedKeys,
        skippedKeys: plan.skippedKeys,
        failedKeys: [],
        status: "completed",
        outcome: "success",
        verificationResult: {
          passed: true,
          verifiedCount: verification.verifiedKeys.length,
          mismatchedKeys: [],
        },
        createdAt: nowIso,
        timestamp: nowIso,
      });
    } catch (auditErr: any) {
      sendJson(
        res,
        {
          success: false,
          status: "audit_failed",
          auditWritten: false,
          operationId,
          restoredKeys: verification.verifiedKeys,
          skippedKeys: plan.skippedKeys,
          failedKeys: [],
          verificationResult: {
            passed: true,
            verifiedCount: verification.verifiedKeys.length,
            mismatchedKeys: [],
          },
          error: `Settings were restored, but audit log persistence failed (${auditErr?.message || "Firestore error"}). Retry safely to record completion.`,
        },
        500
      );
      return;
    }

    sendJson(res, {
      success: true,
      idempotentReplay: false,
      status: "completed",
      operationId,
      auditId: completedAuditDocId,
      groupsRequested: groups,
      includeSubmissionMode,
      restoredKeys: verification.verifiedKeys,
      skippedKeys: plan.skippedKeys,
      failedKeys: [],
      verificationResult: {
        passed: true,
        verifiedCount: verification.verifiedKeys.length,
        mismatchedKeys: [],
      },
      updatedAt: nowIso,
      message: `Restored ${verification.verifiedKeys.length} Webmaster setting(s) to default.`,
    });
  } catch (err: any) {
    console.error("[Admin API] Settings reset failed:", err);
    sendAdminError(res, err, "Failed to restore default settings.");
  }
}

// ─── Website-Wide Announcements API Handlers ──────────────────────────────────

function validateAnnouncementPayload(body: any): { valid: boolean; error?: string; cleaned?: any } {
  if (!body || typeof body !== "object") {
    return { valid: false, error: "Malformed payload: Expected JSON object." };
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) {
    return { valid: false, error: "Announcement title is required." };
  }
  if (title.length > 100) {
    return { valid: false, error: "Announcement title cannot exceed 100 characters." };
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) {
    return { valid: false, error: "Announcement message is required." };
  }
  if (message.length > 500) {
    return { valid: false, error: "Announcement message cannot exceed 500 characters." };
  }

  const validTypes = ["info", "announcement", "important", "warning", "maintenance", "success"];
  const type = validTypes.includes(body.type) ? body.type : "announcement";

  const validDisplayModes = ["banner", "ticker", "static", "scrolling"];
  const displayMode = validDisplayModes.includes(body.displayMode) ? body.displayMode : "banner";

  const priority = typeof body.priority === "number" && !isNaN(body.priority)
    ? Math.max(1, Math.min(100, Math.floor(body.priority)))
    : 10;

  const enabled = body.enabled !== false;
  const dismissible = body.dismissible !== false;

  let actionLabel = typeof body.actionLabel === "string" ? body.actionLabel.trim() : undefined;
  if (actionLabel && actionLabel.length > 50) {
    return { valid: false, error: "Action button label cannot exceed 50 characters." };
  }

  let actionUrl = typeof body.actionUrl === "string" ? body.actionUrl.trim() : undefined;
  if (actionUrl) {
    if (actionUrl.length > 300) {
      return { valid: false, error: "Action URL cannot exceed 300 characters." };
    }
    const sanitizedUrl = actionUrl.replace(/[\x00-\x1F\x7F\s]+/g, "").toLowerCase();
    if (
      sanitizedUrl.startsWith("javascript:") ||
      sanitizedUrl.startsWith("data:") ||
      sanitizedUrl.startsWith("vbscript:") ||
      sanitizedUrl.startsWith("file:")
    ) {
      return { valid: false, error: "Disallowed protocol in Action URL." };
    }
    try {
      const decodedUrl = decodeURIComponent(sanitizedUrl).replace(/[\x00-\x1F\x7F\s]+/g, "").toLowerCase();
      if (
        decodedUrl.startsWith("javascript:") ||
        decodedUrl.startsWith("data:") ||
        decodedUrl.startsWith("vbscript:") ||
        decodedUrl.startsWith("file:")
      ) {
        return { valid: false, error: "Disallowed protocol in Action URL." };
      }
    } catch {}
  }

  let startAt = body.startAt ? String(body.startAt).trim() : null;
  let endAt = body.endAt ? String(body.endAt).trim() : null;

  if (startAt) {
    const startTime = new Date(startAt).getTime();
    if (isNaN(startTime)) {
      return { valid: false, error: "Invalid startAt date format." };
    }
  }

  if (endAt) {
    const endTime = new Date(endAt).getTime();
    if (isNaN(endTime)) {
      return { valid: false, error: "Invalid endAt date format." };
    }
    if (startAt) {
      const startTime = new Date(startAt).getTime();
      if (endTime <= startTime) {
        return { valid: false, error: "Schedule end date must be after start date." };
      }
    }
  }

  return {
    valid: true,
    cleaned: {
      title,
      message,
      type,
      displayMode,
      priority,
      enabled,
      dismissible,
      actionLabel: actionLabel || null,
      actionUrl: actionUrl || null,
      startAt: startAt || null,
      endAt: endAt || null,
    },
  };
}

/**
 * GET /api/public/site-settings
 * Public read-only endpoint returning only allowlisted non-secret `settings/site` fields
 * and canonical `themePolicy`.
 */
export async function handlePublicSiteSettingsGetRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, { error: "Method not allowed. Use GET." }, 405);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    res.setHeader("Cache-Control", "no-store");
    sendJson(
      res,
      {
        success: false,
        hasSettings: false,
        settings: null,
        themePolicy: { ...DEFAULT_THEME_POLICY },
        error: "Firestore unavailable.",
      },
      503
    );
    return;
  }

  try {
    const firestore = getFirestore(app);
    const snap = await firestore.doc("settings/site").get();
    const raw = snap.exists ? (snap.data() as Record<string, any>) : null;
    const hasSettings = Boolean(raw && typeof raw === "object");
    const settings = hasSettings ? pickPublicSiteSettings(raw) : null;
    const themePolicy = hasSettings
      ? normalizeThemePolicy(raw)
      : { ...DEFAULT_THEME_POLICY };
    const serverSubmission = resolveServerSubmissionState(raw?.submissionMode, process.env);
    res.setHeader("Cache-Control", CACHE_CONTROL_HEADERS.PUBLIC_SETTINGS);
    sendJson(res, {
      success: true,
      hasSettings,
      settings,
      themePolicy,
      guestSubmissionAvailable: serverSubmission.guestSubmissionAvailable,
      turnstileConfigured: serverSubmission.turnstileConfigured,
      effectiveSubmissionMode: serverSubmission.effectiveMode,
      timestamp: new Date().toISOString(),
    });
  } catch {
    res.setHeader("Cache-Control", "no-store");
    sendJson(
      res,
      {
        success: false,
        hasSettings: false,
        settings: null,
        themePolicy: { ...DEFAULT_THEME_POLICY },
        error: "Unable to load public site settings.",
      },
      500
    );
  }
}

/**
 * GET /api/announcements
 * Public endpoint for retrieving currently active announcements
 */
export async function handleAnnouncementsGetRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, { error: "Method not allowed. Use GET." }, 405);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503);
    return;
  }

  try {
    const firestore = getFirestore(app);
    const siteSnap = await firestore.doc("settings/site").get().catch(() => null);
    if (siteSnap?.exists && siteSnap.data()?.announcementsEnabled === false) {
      sendJson(res, { success: true, announcements: [], disabled: true });
      return;
    }
    const snap = await firestore
      .collection("announcements")
      .where("enabled", "==", true)
      .limit(100)
      .get();

    const now = Date.now();
    const announcements: any[] = [];

    snap.forEach((doc) => {
      const data = doc.data();
      const item: Record<string, any> = {
        id: doc.id,
        ...data,
      };

      if (item.startAt) {
        const start = new Date(item.startAt).getTime();
        if (!isNaN(start) && start > now) return;
      }
      if (item.endAt) {
        const end = new Date(item.endAt).getTime();
        if (!isNaN(end) && end < now) return;
      }

      announcements.push(item);
    });

    announcements.sort((a, b) => {
      const pDiff = (b.priority ?? 10) - (a.priority ?? 10);
      if (pDiff !== 0) return pDiff;
      const tA = a.startAt ? new Date(a.startAt).getTime() : 0;
      const tB = b.startAt ? new Date(b.startAt).getTime() : 0;
      if (tB !== tA) return tB - tA;
      return String(a.id).localeCompare(String(b.id));
    });

    sendJson(res, { success: true, announcements });
  } catch (err: any) {
    console.error("[Admin API] Failed to fetch announcements:", err);
    sendAdminError(res, err, "Failed to retrieve announcements.");
  }
}

/**
 * GET /api/admin/announcements
 * Webmaster endpoint to list ALL announcements (including disabled/expired)
 */
export async function handleAdminAnnouncementsListRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }

  const auth = await verifyWebmasterToken(req);
  if (!auth.valid) {
    sendJson(res, { error: auth.error }, auth.statusCode || 401);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503);
    return;
  }

  try {
    const firestore = getFirestore(app);
    const snap = await firestore.collection("announcements").limit(200).get();
    const items: any[] = [];
    snap.forEach((doc) => {
      items.push({ id: doc.id, ...doc.data() });
    });

    items.sort((a, b) => {
      const pDiff = (b.priority ?? 10) - (a.priority ?? 10);
      if (pDiff !== 0) return pDiff;
      return String(a.id).localeCompare(String(b.id));
    });

    sendJson(res, { success: true, announcements: items });
  } catch (err: any) {
    console.error("[Admin API] Announcements list error:", err);
    const isQuota = isFirestoreQuotaError(err);
    sendJson(
      res,
      {
        error: isQuota
          ? "Firestore daily quota exceeded. Daily quota resets tomorrow; please try again later."
          : "Failed to list announcements.",
      },
      isQuota ? 503 : 500
    );
  }
}

/**
 * POST /api/admin/announcements
 * Webmaster creates a new announcement
 */
export async function handleAdminAnnouncementCreateRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }

  const auth = await verifyWebmasterToken(req);
  if (!auth.valid) {
    sendJson(res, { error: auth.error }, auth.statusCode || 401);
    return;
  }

  const body = await parseBody(req);
  const validation = validateAnnouncementPayload(body);
  if (!validation.valid) {
    sendJson(res, { error: validation.error }, 400);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503);
    return;
  }

  try {
    const firestore = getFirestore(app);
    const nowIso = new Date().toISOString();
    const cleaned = validation.cleaned!;

    const docData = {
      ...cleaned,
      createdAt: nowIso,
      updatedAt: nowIso,
      createdBy: auth.uid || "webmaster",
      updatedBy: auth.uid || "webmaster",
    };

    const docRef = await firestore.collection("announcements").add(docData);

    // Audit log
    await firestore.collection("audit_logs").add({
      action: "Announcement Created",
      details: `Created site-wide announcement: "${cleaned.title}" [${cleaned.type}, ${cleaned.displayMode}, priority ${cleaned.priority}]`,
      actorUid: auth.uid || "webmaster",
      actorEmail: resolveWebmasterActorEmail(auth.email),
      createdAt: nowIso,
      timestamp: nowIso,
    });

    sendJson(res, {
      success: true,
      message: "Announcement created successfully.",
      id: docRef.id,
      announcement: { id: docRef.id, ...docData },
    });
  } catch (err: any) {
    console.error("[Admin API] Create announcement error:", err);
    sendAdminError(res, err, "Failed to create announcement.");
  }
}

/**
 * PUT/PATCH /api/admin/announcements
 * Webmaster updates an existing announcement
 */
export async function handleAdminAnnouncementUpdateRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }

  const auth = await verifyWebmasterToken(req);
  if (!auth.valid) {
    sendJson(res, { error: auth.error }, auth.statusCode || 401);
    return;
  }

  const body = await parseBody(req);
  const id = body.id || (req.url?.includes("id=") ? new URLSearchParams(req.url.split("?")[1]).get("id") : null);
  if (!id || typeof id !== "string") {
    sendJson(res, { error: "Announcement ID is required." }, 400);
    return;
  }

  const validation = validateAnnouncementPayload(body);
  if (!validation.valid) {
    sendJson(res, { error: validation.error }, 400);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503);
    return;
  }

  try {
    const firestore = getFirestore(app);
    const docRef = firestore.collection("announcements").doc(id);
    const existing = await docRef.get();
    if (!existing.exists) {
      sendJson(res, { error: "Announcement not found." }, 404);
      return;
    }

    const nowIso = new Date().toISOString();
    const cleaned = validation.cleaned!;

    const updateData = {
      ...cleaned,
      updatedAt: nowIso,
      updatedBy: auth.uid || "webmaster",
    };

    await docRef.set(updateData, { merge: true });

    // Audit log
    await firestore.collection("audit_logs").add({
      action: "Announcement Updated",
      details: `Updated site-wide announcement "${cleaned.title}" (ID: ${id})`,
      actorUid: auth.uid || "webmaster",
      actorEmail: resolveWebmasterActorEmail(auth.email),
      createdAt: nowIso,
      timestamp: nowIso,
    });

    sendJson(res, {
      success: true,
      message: "Announcement updated successfully.",
      announcement: { id, ...updateData },
    });
  } catch (err: any) {
    console.error("[Admin API] Update announcement error:", err);
    sendAdminError(res, err, "Failed to update announcement.");
  }
}

/**
 * DELETE /api/admin/announcements
 * Webmaster deletes an announcement
 */
export async function handleAdminAnnouncementDeleteRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }

  const auth = await verifyWebmasterToken(req);
  if (!auth.valid) {
    sendJson(res, { error: auth.error }, auth.statusCode || 401);
    return;
  }

  const body = await parseBody(req);
  const id = body.id || (req.url?.includes("id=") ? new URLSearchParams(req.url.split("?")[1]).get("id") : null);
  if (!id || typeof id !== "string") {
    sendJson(res, { error: "Announcement ID is required for deletion." }, 400);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503);
    return;
  }

  try {
    const firestore = getFirestore(app);
    const docRef = firestore.collection("announcements").doc(id);
    const existing = await docRef.get();
    if (!existing.exists) {
      sendJson(res, { error: "Announcement not found." }, 404);
      return;
    }

    const title = existing.data()?.title || id;
    await docRef.delete();

    // Audit log
    const deletedAtIso = new Date().toISOString();
    await firestore.collection("audit_logs").add({
      action: "Announcement Deleted",
      details: `Deleted site-wide announcement "${title}" (ID: ${id})`,
      actorUid: auth.uid || "webmaster",
      actorEmail: resolveWebmasterActorEmail(auth.email),
      createdAt: deletedAtIso,
      timestamp: deletedAtIso,
    });

    sendJson(res, {
      success: true,
      message: "Announcement deleted successfully.",
    });
  } catch (err: any) {
    console.error("[Admin API] Delete announcement error:", err);
    sendAdminError(res, err, "Failed to delete announcement.");
  }
}

export async function handleAdminBackfillUsernamesRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503, req);
    return;
  }
  const body = await parseBody(req);
  const dryRun = body?.dryRun !== false;
  const limit = Number.isFinite(Number(body?.limit)) ? Number(body.limit) : 500;
  try {
    const adapter = createNodeUsernameStore(app);
    const summary = await backfillUsernames(adapter, {
      dryRun,
      actorUid: authResult.uid!,
      actorEmail: resolveWebmasterActorEmail(authResult.email),
      limit,
    });
    sendJson(res, { success: true, ...summary }, 200, req);
  } catch (err: any) {
    console.error("[Admin API] Backfill usernames error:", err);
    sendAdminError(res, err, "Failed to backfill usernames.");
  }
}

export async function handleAdminReissueUsernameRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503, req);
    return;
  }
  const body = await parseBody(req);
  const targetUid = typeof body?.uid === "string" ? body.uid.trim() : "";
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 200) : "";
  if (!targetUid) {
    sendJson(res, { error: "Missing or invalid 'uid' parameter." }, 400, req);
    return;
  }
  try {
    const adapter = createNodeUsernameStore(app);
    const result = await reissueUsername(adapter, {
      uid: targetUid,
      actorUid: authResult.uid!,
      actorEmail: resolveWebmasterActorEmail(authResult.email),
      reason,
    });
    sendJson(res, { success: true, ...result }, 200, req);
  } catch (err: any) {
    const msg = String(err?.message || "");
    if (msg.includes("not found")) {
      sendJson(res, { error: msg }, 404, req);
      return;
    }
    console.error("[Admin API] Reissue username error:", err);
    sendAdminError(res, err, "Failed to reissue username.");
  }
}

export async function handleAdminUnlockThrottleRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503, req);
    return;
  }
  const body = await parseBody(req);
  const targetUid = typeof body?.uid === "string" ? body.uid.trim() : "";
  if (!targetUid) {
    sendJson(res, { error: "Missing or invalid 'uid' parameter." }, 400, req);
    return;
  }
  try {
    const firestore = getFirestore(app);
    const userSnap = await firestore.collection("users").doc(targetUid).get();
    if (!userSnap.exists) {
      sendJson(res, { error: "User account not found." }, 404, req);
      return;
    }
    const userData = userSnap.data() || {};
    await clearLoginLockout(createNodeThrottleStore(firestore), targetUid);
    const nowIso = new Date().toISOString();
    await firestore.collection("audit_logs").add({
      action: "USER_LOGIN_THROTTLE_UNLOCKED",
      targetUid,
      actorUid: authResult.uid!,
      details: {
        actorEmail: resolveWebmasterActorEmail(authResult.email),
        accountUid: userData.accountUid || targetUid,
      },
      createdAt: nowIso,
      timestamp: nowIso,
    }).catch(() => {});
    sendJson(res, { success: true, uid: targetUid, unlocked: true }, 200, req);
  } catch (err: any) {
    console.error("[Admin API] Unlock throttle error:", err);
    sendAdminError(res, err, "Failed to unlock login throttle.");
  }
}

export async function handleAdminMigrateGroupOwnershipRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503, req);
    return;
  }
  const body = await parseBody(req);
  try {
    const firestore = getFirestore(app);
    const result = await runGroupOwnershipMigrationCore(
      {
        listGroups: async (maxDocs) => {
          const snap = await firestore.collection("groups").limit(maxDocs).get();
          return snap.docs.map((d) => ({ ...(d.data() || {}), id: d.id }));
        },
        getOwnership: async (groupId) => {
          const snap = await firestore.collection("groupOwnership").doc(groupId).get();
          return snap.exists ? ((snap.data() || {}) as Record<string, any>) : null;
        },
        upsertOwnership: async (groupId, data) => {
          await firestore.collection("groupOwnership").doc(groupId).set(data, { merge: true });
        },
        stripOwnershipFields: async (groupId, setData, deleteFields) => {
          const patch: Record<string, any> = { ...setData };
          for (const key of deleteFields) {
            patch[key] = FieldValue.delete();
          }
          await firestore.collection("groups").doc(groupId).update(patch);
        },
        writeAuditLog: async (docId, data) => {
          await firestore.collection("audit_logs").doc(docId).set(data);
        },
        invalidateCaches: async () => {
          invalidateNodeSeoCaches();
        },
      },
      {
        uid: authResult.uid || "webmaster",
        email: resolveWebmasterActorEmail(authResult.email),
      },
      body
    );
    sendJson(res, result.body, result.status, req);
  } catch (err: any) {
    console.error("[Admin API] Group ownership migration error:", err?.name || "Error");
    sendAdminError(res, err, "Failed to run group ownership migration.");
  }
}

function createNodeGroupCountersStore(firestore: ReturnType<typeof getFirestore>): GroupCountersStore {
  return {
    getDoc: async (docPath) => {
      const snap = await firestore.doc(docPath).get();
      return snap.exists ? ((snap.data() || {}) as Record<string, any>) : null;
    },
    setDocMerge: async (docPath, data) => {
      await firestore.doc(docPath).set(data, { merge: true });
    },
    deleteDoc: async (docPath) => {
      await firestore.doc(docPath).delete();
    },
    listCollection: async (col, maxDocs) => {
      const snap = await firestore.collection(col).limit(maxDocs).get();
      return snap.docs.map((d) => ({ ...(d.data() || {}), id: d.id }));
    },
    writeAuditLog: async (docId, data) => {
      await firestore.collection("audit_logs").doc(docId).set(data);
    },
    invalidateCaches: async () => {
      invalidateNodeSeoCaches();
    },
  };
}

export async function handleAdminCountersRecountRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503, req);
    return;
  }
  const body = await parseBody(req);
  try {
    const result = await runAdminCountersRecountCore(
      createNodeGroupCountersStore(getFirestore(app)),
      {
        uid: authResult.uid || "webmaster",
        email: resolveWebmasterActorEmail(authResult.email),
      },
      body
    );
    sendJson(res, result.body, result.status, req);
  } catch (err: any) {
    console.error("[Admin API] Counter recount error:", err?.name || "Error");
    sendAdminError(res, err, "Failed to recount directory counters.");
  }
}

export async function handleAdminGroupMutateRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503, req);
    return;
  }
  const body = await parseBody(req);
  try {
    const result = await runAdminGroupMutateCore(
      createNodeGroupCountersStore(getFirestore(app)),
      {
        uid: authResult.uid || "webmaster",
        email: resolveWebmasterActorEmail(authResult.email),
      },
      body
    );
    sendJson(res, result.body, result.status, req);
  } catch (err: any) {
    console.error("[Admin API] Group mutate error:", err?.name || "Error");
    sendAdminError(res, err, "Failed to update group state.");
  }
}

export async function handleAdminNotificationsDedupRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503, req);
    return;
  }
  const body = await parseBody(req);
  const dryRun = body?.dryRun !== false;
  const maxScan = Math.min(Math.max(Number(body?.maxScan || 1000), 10), 2000);
  const maxDeletes = Math.min(Math.max(Number(body?.maxDeletes || 500), 1), 1000);

  if (!dryRun && String(body?.confirmationPhrase || "").trim() !== DEDUP_CONFIRMATION_PHRASE) {
    sendJson(
      res,
      { error: `Confirmation phrase required. Enter "${DEDUP_CONFIRMATION_PHRASE}" to apply deduplication.` },
      400,
      req
    );
    return;
  }

  try {
    const db = getFirestore(app);
    const snap = await db.collection("notifications").limit(maxScan).get();
    const docs: NotificationDedupRecord[] = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Record<string, any>),
    }));
    const plan = computeNotificationDedupPlan(docs);

    if (dryRun) {
      sendJson(
        res,
        {
          success: true,
          dryRun: true,
          confirmationPhrase: DEDUP_CONFIRMATION_PHRASE,
          ...plan,
          deletedCount: 0,
        },
        200,
        req
      );
      return;
    }

    const targets = plan.toDeleteIds.slice(0, maxDeletes);
    let deletedCount = 0;
    for (const id of targets) {
      await db.collection("notifications").doc(id).delete();
      deletedCount += 1;
    }

    const nowIso = new Date().toISOString();
    await db
      .collection("audit_logs")
      .doc(`notif_dedup_${Date.now().toString(36)}`)
      .set({
        action: "NOTIFICATIONS_DEDUP_APPLIED",
        category: "maintenance",
        actorUid: authResult.uid || "webmaster",
        actorEmail: resolveWebmasterActorEmail(authResult.email),
        targetType: "notifications",
        summary: `Removed ${deletedCount} duplicate notification(s) across ${plan.groupsWithDuplicates} group(s) (kept oldest).`,
        details: `Scanned ${plan.scanned}, kept ${plan.keptCount}, deleted ${deletedCount}.`,
        createdAt: nowIso,
        timestamp: nowIso,
      })
      .catch(() => {});

    sendJson(
      res,
      {
        success: true,
        dryRun: false,
        scanned: plan.scanned,
        groupsWithDuplicates: plan.groupsWithDuplicates,
        keptCount: plan.keptCount,
        deletedCount,
        remainingDuplicates: Math.max(0, plan.toDeleteIds.length - deletedCount),
      },
      200,
      req
    );
  } catch (err: any) {
    console.error("[Admin API] Notification dedup error:", err?.name || "Error");
    sendAdminError(res, err, "Failed to deduplicate notifications.");
  }
}

export async function handleAdminRetentionRunRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Firestore unavailable." }, 503, req);
    return;
  }
  const body = await parseBody(req);
  try {
    const db = getFirestore(app);
    const siteSnap = await db.collection("settings").doc("site").get().catch(() => null);
    const siteData = siteSnap?.exists ? siteSnap.data() : null;
    const mergedBody = {
      ...body,
      policy: body?.policy || siteData?.dataRetentionPolicy,
    };
    const result = await runDataRetentionCore(
      {
        listCollection: async (col, maxDocs) => {
          const snap = await db.collection(col).limit(maxDocs).get();
          return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, any>) }));
        },
        deleteDoc: async (col, id) => {
          await db.collection(col).doc(id).delete();
        },
        writeAuditLog: async (docId, data) => {
          await db.collection("audit_logs").doc(docId).set(data);
        },
      },
      {
        uid: authResult.uid || "webmaster",
        email: resolveWebmasterActorEmail(authResult.email),
      },
      mergedBody
    );
    sendJson(res, result.body, result.status, req);
  } catch (err: any) {
    console.error("[Admin API] Data retention error:", err?.name || "Error");
    sendAdminError(res, err, "Failed to run data retention cleanup.");
  }
}

const nodeSecretCheckRateMap = new Map<string, number[]>();

/**
 * POST /api/admin/turnstile/check-secret
 * Webmaster-only Secret check: sends a deliberately invalid response to Cloudflare's
 * /turnstile/v0/siteverify endpoint and interprets invalid-input-response (accepted)
 * vs invalid-input-secret (rejected). Never exposes secrets or tokens.
 */
export async function handleAdminTurnstileCheckSecretRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }

  const authResult = await verifyWebmasterToken(req);
  if (!authResult.valid) {
    sendJson(res, { error: authResult.error }, authResult.statusCode || 401, req);
    return;
  }

  const nowMs = Date.now();
  const actorUid = authResult.uid || "webmaster";
  const recent = (nodeSecretCheckRateMap.get(actorUid) || []).filter((ts) => ts >= nowMs - 60_000);
  if (recent.length >= 5) {
    nodeSecretCheckRateMap.set(actorUid, recent);
    res.setHeader("Cache-Control", "no-store");
    sendJson(
      res,
      {
        success: false,
        status: "rate_limited",
        error: "Please wait a moment before running another Secret check.",
      },
      429,
      req
    );
    return;
  }
  recent.push(nowMs);
  nodeSecretCheckRateMap.set(actorUid, recent);

  const secret = String(process.env.TURNSTILE_SECRET_KEY || "").trim();
  const siteKeyConfigured = Boolean(
    String(process.env.TURNSTILE_SITE_KEY || process.env.VITE_TURNSTILE_SITE_KEY || "").trim()
  );
  if (!secret) {
    res.setHeader("Cache-Control", "no-store");
    sendJson(
      res,
      {
        success: false,
        status: "missing_secret",
        secretAccepted: false,
        siteKeyConfigured,
        secretKeyConfigured: false,
        message: "TURNSTILE_SECRET_KEY is not set in runtime environment variables.",
      },
      200,
      req
    );
    return;
  }

  let status: "accepted" | "rejected" | "timeout" | "unreachable" | "unexpected" = "unexpected";
  let errorCodes: string[] = [];
  let message = "Unable to verify Turnstile secret status right now.";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const form = new URLSearchParams();
    form.set("secret", secret);
    form.set("response", "__linkcloud_secret_check_invalid__");
    const resp = await fetch(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
      signal: controller.signal,
    });
    if (!resp.ok) {
      status = "unreachable";
      message = `Cloudflare siteverify returned HTTP ${resp.status}.`;
    } else {
      const data: any = await resp.json().catch(() => ({}));
      errorCodes = Array.isArray(data?.["error-codes"])
        ? data["error-codes"].map((c: unknown) => String(c || "").trim()).filter(Boolean)
        : [];
      if (errorCodes.includes("invalid-input-secret") || errorCodes.includes("missing-input-secret")) {
        status = "rejected";
        message = "TURNSTILE_SECRET_KEY was rejected by Cloudflare (invalid-input-secret).";
      } else if (errorCodes.includes("invalid-input-response")) {
        status = "accepted";
        message = "TURNSTILE_SECRET_KEY was accepted by Cloudflare (expected invalid-input-response for test probe).";
      } else {
        status = "unexpected";
        message = errorCodes.length
          ? `Unexpected response from Cloudflare: ${errorCodes.join(", ")}`
          : "Unexpected response from Cloudflare siteverify.";
      }
    }
  } catch (err: any) {
    if (err?.name === "AbortError") {
      status = "timeout";
      message = "Cloudflare siteverify timed out after 6 seconds.";
    } else {
      status = "unreachable";
      message = "Cloudflare siteverify could not be reached from this runtime.";
    }
  } finally {
    clearTimeout(timer);
  }

  let diagnostics = null;
  try {
    const app = getFirebaseAdminApp();
    if (app) {
      const firestore = getFirestore(app);
      const diagRef = firestore.doc(TURNSTILE_DIAGNOSTICS_DOC_PATH);
      const prevSnap = await diagRef.get().catch(() => null);
      const prevData = prevSnap?.exists ? (prevSnap.data() as Record<string, any>) : null;
      if (status !== "accepted") {
        const outcomeKey =
          status === "rejected"
            ? "invalid-input-secret"
            : status === "timeout"
            ? "siteverify_timeout"
            : status === "unreachable"
            ? "siteverify_unreachable"
            : "other_error";
        const next = buildNextTurnstileDiagnosticsDoc(prevData, outcomeKey, nowMs);
        await diagRef.set(next).catch(() => {});
        diagnostics = sanitizeTurnstileDiagnosticsDoc(next, nowMs);
      } else {
        diagnostics = sanitizeTurnstileDiagnosticsDoc(prevData, nowMs);
      }
      await firestore.collection("audit_logs").add({
        action: "TURNSTILE_SECRET_CHECK",
        actorUid,
        status,
        errorCodes,
        endpoint: TURNSTILE_SITEVERIFY_URL,
        createdAt: new Date(nowMs).toISOString(),
      }).catch(() => {});
    }
  } catch {
    // Non-fatal
  }

  res.setHeader("Cache-Control", "no-store");
  sendJson(
    res,
    {
      success: true,
      status,
      secretAccepted: status === "accepted",
      siteKeyConfigured,
      secretKeyConfigured: true,
      errorCodes,
      message,
      diagnostics,
    },
    200,
    req
  );
}



