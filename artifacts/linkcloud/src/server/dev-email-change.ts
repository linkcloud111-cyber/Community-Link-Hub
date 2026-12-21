import type { IncomingMessage, ServerResponse } from "http";
import crypto from "crypto";
import { getFirebaseAdminApp } from "./admin-api.ts";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

import {
  MS_PER_SECOND,
  RESEND_COOLDOWN_MS,
  SESSION_REFRESH_MAX_AGE_MS,
  SESSION_REFRESH_MAX_PER_UID,
  SESSION_REFRESH_WINDOW_MS,
  TOKEN_TTL_MINUTES,
  TOKEN_TTL_MS,
  canonicalGmailKey,
  validateNewGmailStrict,
} from "../lib/auth-policy.ts";
import {
  checkAndConsumeHourlyRate,
  createNodeThrottleStore,
} from "../lib/auth-throttle.ts";
import { buildCorsHeaders } from "../lib/cors-config.ts";
import { buildEmailChangeVerificationEmail, maskEmailAddress } from "../lib/email-templates.ts";
import { dispatchManagedTemplateEmail } from "../lib/managed-email-dispatch.ts";
import { createNodeMailStore } from "./mail-store-node.ts";
import { buildDeterministicNotificationId } from "../lib/notifications-core.ts";
import { sendMail } from "../lib/mail-core.ts";

export { TOKEN_TTL_MS, RESEND_COOLDOWN_MS };
const nodeRefreshRateMap = new Map<string, number[]>();

function checkNodeRefreshLimit(key: string, now: number): boolean {
  const cutoff = now - SESSION_REFRESH_WINDOW_MS;
  const recent = (nodeRefreshRateMap.get(key) || []).filter((ts) => ts >= cutoff);
  if (recent.length >= SESSION_REFRESH_MAX_PER_UID) {
    nodeRefreshRateMap.set(key, recent);
    return false;
  }
  recent.push(now);
  nodeRefreshRateMap.set(key, recent);
  return true;
}

function sendJson(res: ServerResponse, data: any, status = 200, req?: IncomingMessage) {
  const cors = buildCorsHeaders({
    requestOrigin: typeof req?.headers?.origin === "string" ? req.headers.origin : undefined,
    requestUrl: req?.url,
    methods: "GET, POST, OPTIONS",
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

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function isTransientFirestoreError(err: any): boolean {
  const code = Number(err?.code);
  const msg = String(err?.message || "");
  return (
    code === 8 ||
    code === 14 ||
    code === 4 ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("DEADLINE_EXCEEDED") ||
    msg.includes("Quota exceeded")
  );
}

export async function handleDevEmailChangeRequest(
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

  const authHeader = req.headers["authorization"] || "";
  if (!authHeader.startsWith("Bearer ")) {
    sendJson(res, { error: "Authentication required: Missing Bearer token." }, 401);
    return;
  }

  const idToken = authHeader.replace("Bearer ", "").trim();
  if (!idToken || idToken.split(".").length !== 3) {
    sendJson(res, { error: "Authentication failed: Invalid Bearer token." }, 401, req);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Server authentication service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY)." }, 503, req);
    return;
  }

  let uid = "";
  let currentAuthEmail = "";
  try {
    const decoded = await getAuth(app).verifyIdToken(idToken);
    uid = decoded.uid;
    currentAuthEmail = decoded.email || "";
  } catch (e: any) {
    sendJson(res, { error: `Authentication failed: ${e.message}` }, 401);
    return;
  }

  const body = await parseBody(req);
  let rawTargetEmail = (body.newEmail || body.pendingEmail || "").trim().toLowerCase();
  let newEmail = rawTargetEmail;
  currentAuthEmail = currentAuthEmail || (body.currentEmail || "").trim().toLowerCase();

  const firestore = app ? getFirestore(app) : null;

  if (!rawTargetEmail && firestore) {
    try {
      const activeSnap = await firestore
        .collection("users")
        .doc(uid)
        .collection("emailChanges")
        .doc("active")
        .get();
      if (activeSnap.exists) {
        const activeTarget = String(activeSnap.data()?.targetEmail || "").trim().toLowerCase();
        if (activeTarget) {
          rawTargetEmail = activeTarget;
          newEmail = activeTarget;
        }
      }
    } catch (activeErr) {
      console.warn("[Dev Server] active pending email lookup note:", activeErr);
    }
  }

  const gmailCheck = validateNewGmailStrict(rawTargetEmail, currentAuthEmail);
  if (!gmailCheck.valid) {
    sendJson(res, { error: gmailCheck.error || "Only personal Gmail addresses (@gmail.com) are supported." }, 400);
    return;
  }
  newEmail = gmailCheck.cleanEmail;
  const canonicalEmail = gmailCheck.canonicalKey;

  const now = Date.now();

  // Check email uniqueness in emailIndex (exact & canonical) and bannedEmails
  if (firestore) {
    try {
      const [exactIdx, canonIdx, bannedExact, bannedCanon] = await Promise.all([
        firestore.collection("emailIndex").doc(newEmail).get(),
        canonicalEmail !== newEmail ? firestore.collection("emailIndex").doc(canonicalEmail).get() : Promise.resolve(null),
        firestore.collection("bannedEmails").doc(newEmail).get(),
        canonicalEmail !== newEmail ? firestore.collection("bannedEmails").doc(canonicalEmail).get() : Promise.resolve(null),
      ]);

      if (bannedExact.exists || bannedCanon?.exists) {
        sendJson(res, { error: "This Gmail address is restricted and cannot be used." }, 403);
        return;
      }

      if (
        (exactIdx.exists && exactIdx.data()?.uid && exactIdx.data()?.uid !== uid && exactIdx.data()?.status !== "deleted") ||
        (canonIdx?.exists && canonIdx.data()?.uid && canonIdx.data()?.uid !== uid && canonIdx.data()?.status !== "deleted")
      ) {
        sendJson(res, { error: "This Gmail address is already registered to another account." }, 409);
        return;
      }

      // Check durable 60s cooldown + 5/hr chg:{uid} rate cap
      const chgRate = await checkAndConsumeHourlyRate(createNodeThrottleStore(firestore), "chg", uid, {
        cooldownMs: RESEND_COOLDOWN_MS,
        nowMs: now,
      });
      if (!chgRate.allowed) {
        res.setHeader("Retry-After", String(chgRate.remainingSec));
        sendJson(
          res,
          {
            success: false,
            error: chgRate.error || `Please wait ${chgRate.remainingSec}s before requesting another verification email.`,
            retryAfter: chgRate.remainingSec,
          },
          429
        );
        return;
      }

      const recentReqs = await firestore
        .collection("emailChangeRequests")
        .where("userId", "==", uid)
        .orderBy("createdAt", "desc")
        .limit(1)
        .get();

      if (!recentReqs.empty) {
        const lastCreated = recentReqs.docs[0].data().createdAtMs || recentReqs.docs[0].data().createdAt || 0;
        if (now - lastCreated < RESEND_COOLDOWN_MS) {
          const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - lastCreated)) / MS_PER_SECOND);
          res.setHeader("Retry-After", String(waitSec));
          sendJson(
            res,
            {
              success: false,
              error: `Please wait ${waitSec}s before requesting another verification email.`,
              retryAfter: waitSec,
            },
            429
          );
          return;
        }
      }
    } catch (cdErr: any) {
      if (isTransientFirestoreError(cdErr)) {
        sendJson(res, { error: "Email verification service is temporarily busy. Please try again in a moment." }, 503);
        return;
      }
      console.warn("[Dev Server] Cooldown/index check note:", cdErr);
    }
  }

  // Generate secure token and hash it (raw token is never stored in DB)
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const requestId = `req_${uid}_${now}`;
  const expiresAt = now + TOKEN_TTL_MS;

  if (firestore) {
    try {
      // Invalidate any existing pending requests for this user
      const existingPending = await firestore
        .collection("emailChangeRequests")
        .where("userId", "==", uid)
        .where("status", "==", "pending")
        .get();

      const batch = firestore.batch();
      existingPending.forEach((doc) => {
        batch.update(doc.ref, { status: "superseded", supersededAt: new Date().toISOString() });
      });

      // Save new request with hashed token
      const newReqRef = firestore.collection("emailChangeRequests").doc(requestId);
      batch.set(newReqRef, {
        requestId,
        userId: uid,
        oldEmail: currentAuthEmail,
        newEmail,
        tokenHash,
        expiresAt,
        expiresAtIso: new Date(expiresAt).toISOString(),
        createdAt: now,
        createdAtMs: now,
        updatedAt: now,
        status: "pending",
      });

      const activeRef = firestore.collection("users").doc(uid).collection("emailChanges").doc("active");
      batch.set(activeRef, {
        requestId,
        status: "PENDING",
        targetEmail: newEmail,
        createdAt: now,
        expiresAt,
        updatedAt: now,
      });

      const reqNotifId = buildDeterministicNotificationId({
        userId: uid,
        type: "email_change_requested",
        entityId: requestId,
        transition: "requested",
      });
      const notifRef = firestore.collection("notifications").doc(reqNotifId);
      batch.set(notifRef, {
        userId: uid,
        title: "Email Change Requested",
        message: `A verification link has been sent to ${newEmail}. Please verify within ${TOKEN_TTL_MINUTES} minutes to finalize your email change.`,
        type: "system",
        entityId: requestId,
        transition: "requested",
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      });

      await batch.commit();
    } catch (saveErr: any) {
      console.error("[Dev Server] Failed to save emailChangeRequest to Firestore:", saveErr);
      const transient = isTransientFirestoreError(saveErr);
      sendJson(
        res,
        {
          error: transient
            ? "Email verification service is temporarily busy. Please try again in a moment."
            : "Unable to create email verification request. Please try again.",
        },
        transient ? 503 : 500
      );
      return;
    }
  } else {
    sendJson(res, { error: "Database service unavailable." }, 503);
    return;
  }

  const rawHost = Array.isArray(req.headers["host"]) ? req.headers["host"][0] : req.headers["host"] || "localhost:3000";
  const forwardedProto = Array.isArray(req.headers["x-forwarded-proto"])
    ? req.headers["x-forwarded-proto"][0]
    : req.headers["x-forwarded-proto"];
  const isLocalHost =
    rawHost.includes("localhost") ||
    rawHost.startsWith("127.0.0.1") ||
    rawHost.startsWith("[::1]");
  const protocol = forwardedProto?.split(",")[0]?.trim() || (isLocalHost ? "http" : "https");
  const origin = `${protocol}://${rawHost}`;
  const verificationLink = `${origin}/acctmgmt?mode=verifyAndChangeEmail&reqId=${requestId}&uid=${uid}&token=${rawToken}`;

  const allowDevLink =
    process.env.NODE_ENV !== "production" &&
    process.env.ALLOW_DEV_VERIFICATION_LINK === "true";

  const built = buildEmailChangeVerificationEmail({
    verificationLink,
    newEmail,
    expiresInMinutes: TOKEN_TTL_MINUTES,
    appUrl: origin,
  });

  const mailResult = await sendMail(createNodeMailStore(firestore), process.env as any, {
    event: "email_change_verification",
    to: newEmail,
    subject: built.subject,
    html: built.html,
    text: built.text,
    uid,
    actorUid: uid,
    actorEmail: currentAuthEmail,
    isForced: true,
    critical: true,
    skipQueueInsert: true,
    maxAttempts: 1,
    idempotencyKey: `lc-email-change-${requestId}`,
  });

  if (!mailResult.sent && !allowDevLink) {
    console.warn(`[Dev Server] Email-change delivery failed (${mailResult.reason}):`, mailResult.errorSummary);
    await Promise.allSettled([
      firestore.collection("emailChangeRequests").doc(requestId).set({ status: "cancelled", updatedAt: Date.now() }, { merge: true }),
      firestore.collection("users").doc(uid).collection("emailChanges").doc("active").set({ status: "CANCELLED", updatedAt: Date.now() }, { merge: true }),
    ]);
    const isBlocked = mailResult.reason === "provider_blocked";
    const isUnavail =
      isBlocked ||
      mailResult.reason === "not_configured" ||
      mailResult.reason === "provider_off" ||
      mailResult.status === "skipped_quota";
    sendJson(
      res,
      {
        error: isBlocked
          ? "Email delivery is currently paused by the email provider. Please try again later."
          : isUnavail
          ? "Email delivery service is currently unavailable. Please try again later."
          : `Failed to send verification email: ${mailResult.errorSummary || "Delivery error"}`,
        reason: mailResult.reason,
      },
      503,
      req
    );
    return;
  }

  sendJson(res, {
    success: true,
    requestId,
    expiresAt,
    newEmail,
    nextAllowedAt: now + RESEND_COOLDOWN_MS,
    ...(allowDevLink ? { devVerificationLink: verificationLink } : {}),
    message: `Verification email sent. Link is valid for ${TOKEN_TTL_MINUTES} minutes.`,
  });
}

export async function handleDevEmailChangeResend(
  req: IncomingMessage,
  res: ServerResponse
) {
  // Resend uses identical logic with cooldown check and newly minted token
  return handleDevEmailChangeRequest(req, res);
}

export async function handleDevEmailChangeVerify(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "GET" && req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use GET or POST." }, 405, req);
    return;
  }

  const isGet = req.method === "GET";
  let reqId = "";
  let rawToken = "";
  let uid = "";
  if (isGet) {
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    reqId = (parsedUrl.searchParams.get("reqId") || parsedUrl.searchParams.get("requestId") || "").trim();
    rawToken = (parsedUrl.searchParams.get("token") || parsedUrl.searchParams.get("oobCode") || "").trim();
    uid = (parsedUrl.searchParams.get("uid") || "").trim();
  } else {
    const body = await parseBody(req);
    reqId = (body.reqId || body.requestId || "").trim();
    rawToken = (body.token || body.rawToken || "").trim();
    uid = (body.uid || "").trim();
  }

  if (!reqId || !rawToken) {
    sendJson(res, { error: "Missing required parameters: reqId and token are required." }, 400, req);
    return;
  }

  const app = getFirebaseAdminApp();
  const firestore = app ? getFirestore(app) : null;
  const now = Date.now();

  if (!firestore || !app) {
    sendJson(res, { error: "Database service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY)." }, 503, req);
    return;
  }

  try {
    const reqDoc = await firestore.collection("emailChangeRequests").doc(reqId).get();
    if (!reqDoc.exists) {
      sendJson(res, { error: "Invalid or expired verification request." }, 404, req);
      return;
    }

    const reqData = reqDoc.data()!;
    if (uid && reqData.userId && uid !== reqData.userId) {
      sendJson(res, { error: "This verification link does not belong to the requested account." }, 403, req);
      return;
    }

    const reqStatus = String(reqData.status || "").toLowerCase();
    if (reqStatus === "cancelled") {
      sendJson(res, { error: "This email change request has been cancelled.", details: { code: "cancelled" } }, 410, req);
      return;
    }
    if (reqStatus === "superseded") {
      sendJson(res, { error: "A newer verification email was dispatched.", details: { code: "superseded" } }, 410, req);
      return;
    }

    // Verify token hash BEFORE returning completed status
    const expectedHash = hashToken(rawToken);
    if (!reqData.tokenHash || reqData.tokenHash !== expectedHash) {
      sendJson(res, { error: "Invalid verification token." }, 403, req);
      return;
    }

    if (reqStatus === "verified" || reqStatus === "completed") {
      sendJson(res, {
        success: true,
        alreadyCompleted: true,
        verified: true,
        completed: true,
        uid: reqData.userId,
        oldEmail: reqData.oldEmail,
        newEmail: reqData.newEmail,
        message: "Email change already completed.",
      }, 200, req);
      return;
    }

    if (isGet) {
      if (reqStatus === "expired" || reqData.expiresAt < now) {
        sendJson(res, { error: "This verification link has expired. Please request a new one.", details: { code: "expired" } }, 410, req);
        return;
      }
      sendJson(res, {
        success: true,
        readOnly: true,
        requiresPostConfirmation: true,
        verified: false,
        completed: false,
        status: reqData.status || "pending",
        uid: reqData.userId,
        oldEmail: reqData.oldEmail,
        newEmail: reqData.newEmail,
        message: "Verification link is valid. Confirm via POST to apply the email change.",
      }, 200, req);
      return;
    }

    if (reqStatus === "expired" || reqData.expiresAt < now) {
      await reqDoc.ref.update({ status: "expired", updatedAt: now });
      sendJson(res, { error: "This verification link has expired. Please request a new one.", details: { code: "expired" } }, 410, req);
      return;
    }

    const targetUid = reqData.userId;
    const oldEmail = (reqData.oldEmail || "").trim().toLowerCase();
    const newEmail = (reqData.newEmail || "").trim().toLowerCase();
    const newCanonical = canonicalGmailKey(newEmail);
    const oldCanonical = canonicalGmailKey(oldEmail);

    // 1. Mark processing checkpoint before updating Firebase Auth user
    await reqDoc.ref.update({
      status: "processing",
      processingStartedAt: now,
      updatedAt: now,
    }).catch(() => {});

    let customToken = "";
    try {
      const auth = getAuth(app);
      await auth.updateUser(targetUid, {
        email: newEmail,
        emailVerified: true,
      });
      customToken = await auth.createCustomToken(targetUid);
    } catch (authErr: any) {
      console.error("[Dev Server] Auth updateUser error:", authErr?.message || authErr);
      if (authErr?.code === "auth/email-already-exists") {
        await reqDoc.ref.update({
          status: "failed",
          error: "address_taken",
          updatedAt: Date.now(),
        }).catch(() => {});
        sendJson(res, { error: "This Gmail address is already linked to another account.", details: { code: "address_taken" } }, 409, req);
        return;
      }
      const transient = isTransientFirestoreError(authErr);
      sendJson(
        res,
        {
          error: transient
            ? "Authentication service is temporarily busy. Please try again in a moment."
            : `Failed to update authentication email: ${authErr?.message || "Unknown error"}`,
        },
        transient ? 503 : 500
      );
      return;
    }

    const userDocRef = firestore.collection("users").doc(targetUid);
    const userDocSnap = await userDocRef.get().catch(() => null);
    const userData = userDocSnap?.exists ? userDocSnap.data() || {} : null;

    // 2. Update Firestore documents atomically
    const batch = firestore.batch();

    // Mark request completed
    batch.update(reqDoc.ref, {
      status: "completed",
      verifiedAt: now,
      completedAt: now,
      updatedAt: now,
    });

    const activeRef = firestore.collection("users").doc(targetUid).collection("emailChanges").doc("active");
    batch.set(
      activeRef,
      {
        status: "COMPLETED",
        targetEmail: newEmail,
        verifiedAt: now,
        completedAt: now,
        updatedAt: now,
      },
      { merge: true }
    );

    // Update /users/{uid} and clear pending flags
    batch.set(
      userDocRef,
      {
        email: newEmail,
        canonicalEmail: newCanonical,
        emailVerified: true,
        emailIndex: newEmail,
        pendingEmail: null,
        activeEmailChangeRequestId: null,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    // Update /emailIndex (delete old exact & canonical if owned by targetUid)
    for (const oldKey of Array.from(new Set([oldEmail, oldCanonical].filter((k) => Boolean(k) && k !== newEmail && k !== newCanonical)))) {
      const oldIdxSnap = await firestore.collection("emailIndex").doc(oldKey).get().catch(() => null);
      if (oldIdxSnap?.exists && (!oldIdxSnap.data()?.uid || oldIdxSnap.data()?.uid === targetUid)) {
        batch.delete(oldIdxSnap.ref);
      }
    }
    batch.set(firestore.collection("emailIndex").doc(newEmail), {
      uid: targetUid,
      email: newEmail,
      canonicalEmail: newCanonical,
      status: "active",
      updatedAt: new Date().toISOString(),
    });
    if (newCanonical && newCanonical !== newEmail) {
      batch.set(firestore.collection("emailIndex").doc(newCanonical), {
        uid: targetUid,
        email: newEmail,
        canonicalEmail: newCanonical,
        isCanonicalAlias: true,
        status: "active",
        updatedAt: new Date().toISOString(),
      });
    }

    // Add /users/{uid}/email_history
    const historyRef = userDocRef.collection("email_history").doc();
    batch.set(historyRef, {
      oldEmail,
      newEmail,
      timestamp: new Date().toISOString(),
      requestId: reqId,
      verifiedVia: "server_dev_verify",
    });

    const verNotifId = buildDeterministicNotificationId({
      userId: targetUid,
      type: "email_change_verified",
      entityId: reqId || targetUid,
      transition: "verified",
    });
    const notifRef = firestore.collection("notifications").doc(verNotifId);
    batch.set(notifRef, {
      userId: targetUid,
      title: "Email Address Verified & Updated",
      message: `Your account email has been verified and permanently changed to ${newEmail}.`,
      type: "system",
      entityId: reqId || targetUid,
      transition: "verified",
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();

    console.log(`[Dev Server] Verified and updated email -> ${maskEmailAddress(newEmail)}`);

    // Dispatch "email" managed confirmation template to BOTH newEmail and oldEmail
    const mailStore = createNodeMailStore(firestore);
    const origin = process.env.APP_URL || process.env.VITE_APP_URL || "http://localhost:3000";
    const userCtx = {
      fullName: userData?.displayName || "LinkCloud Member",
      accountUid: userData?.accountUid || targetUid,
      username: userData?.username || "",
      email: newEmail,
      phone: userData?.phone || "",
      createdAt: userData?.createdAt,
    };

    const dispatchConfirm = async (recipient: string, tag: string) => {
      if (!recipient || !recipient.includes("@")) return;
      await dispatchManagedTemplateEmail({
        store: mailStore,
        env: process.env as any,
        key: "email",
        event: "email_changed_notice",
        to: recipient,
        uid: targetUid,
        actorUid: targetUid,
        actorEmail: newEmail,
        userData,
        user: userCtx,
        extra: { newEmail, oldEmail },
        appUrl: origin,
        idempotencyKey: `email:${reqId}:${tag}`,
      }).catch(() => {});
    };

    await dispatchConfirm(newEmail, "new");
    if (oldEmail && oldEmail !== newEmail) {
      await dispatchConfirm(oldEmail, "old");
    }

    sendJson(res, {
      success: true,
      verified: true,
      completed: true,
      uid: targetUid,
      oldEmail,
      newEmail,
      customToken,
      message: "New email address verified and updated successfully!",
    });
  } catch (err: any) {
    console.error("[Dev Server] Verification error:", err);
    const transient = isTransientFirestoreError(err);
    sendJson(
      res,
      {
        error: transient
          ? "Verification service is temporarily busy. Please try again in a moment."
          : err?.message || "Failed to process verification.",
      },
      transient ? 503 : 500
    );
  }
}

export async function handleDevEmailChangeSessionRefresh(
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

  const authHeader = req.headers["authorization"] || "";
  if (!authHeader.startsWith("Bearer ")) {
    sendJson(res, { error: "Authentication required: Missing Bearer token." }, 401);
    return;
  }
  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken || idToken.split(".").length !== 3) {
    sendJson(res, { error: "Authentication failed: Invalid Bearer token." }, 401, req);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Authentication service is temporarily unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY)." }, 503, req);
    return;
  }

  let decodedUid = "";
  try {
    const decoded = await getAuth(app).verifyIdToken(idToken);
    decodedUid = decoded.uid;
  } catch (authErr: any) {
    sendJson(res, { error: `Authentication failed: ${authErr.message}` }, 401, req);
    return;
  }

  const body = await parseBody(req);
  const uid = (body.uid || decodedUid || "").trim();
  const reqId = (body.reqId || body.requestId || "").trim();

  if (!uid) {
    sendJson(res, { error: "Missing required parameter: uid." }, 400, req);
    return;
  }
  if (decodedUid !== uid) {
    sendJson(res, { error: "Forbidden: Authenticated user does not match requested uid." }, 403, req);
    return;
  }

  try {
    const firestore = getFirestore(app);
    let isCompleted = false;
    let newEmail = "";
    const now = Date.now();
    if (!checkNodeRefreshLimit(`uid:${uid}`, now)) {
      res.setHeader("Retry-After", "60");
      sendJson(res, { error: "Too many session refresh requests. Please wait a few minutes before retrying." }, 429, req);
      return;
    }
    const MAX_REFRESH_WINDOW_MS = SESSION_REFRESH_MAX_AGE_MS;

    if (reqId) {
      const reqSnap = await firestore.collection("emailChangeRequests").doc(reqId).get();
      const reqData = reqSnap.data();
      const st = String(reqData?.status || "").toLowerCase();
      const verifiedAtMs = typeof reqData?.verifiedAt === "number" ? reqData.verifiedAt : (reqData?.verifiedAt ? new Date(reqData.verifiedAt).getTime() : 0);
      if (
        reqSnap.exists &&
        reqData?.userId === uid &&
        (st === "completed" || st === "verified") &&
        (!verifiedAtMs || now - verifiedAtMs <= MAX_REFRESH_WINDOW_MS)
      ) {
        isCompleted = true;
        newEmail = reqData?.newEmail || "";
      }
    }

    if (!isCompleted) {
      const activeSnap = await firestore.collection("users").doc(uid).collection("emailChanges").doc("active").get();
      const activeData = activeSnap.data();
      const st = String(activeData?.status || "").toLowerCase();
      const verifiedAtMs = typeof activeData?.verifiedAt === "number" ? activeData.verifiedAt : (activeData?.verifiedAt ? new Date(activeData.verifiedAt).getTime() : 0);
      if (
        activeSnap.exists &&
        (st === "completed" || st === "verified") &&
        (!verifiedAtMs || now - verifiedAtMs <= MAX_REFRESH_WINDOW_MS)
      ) {
        isCompleted = true;
        newEmail = activeData?.targetEmail || activeData?.newEmail || "";
      }
    }

    if (!isCompleted) {
      sendJson(res, { error: "No recently completed email change request found for this account." }, 404);
      return;
    }

    const customToken = await getAuth(app).createCustomToken(uid);
    sendJson(res, {
      success: true,
      uid,
      newEmail,
      customToken,
      message: "Fresh session custom token generated successfully.",
    });
  } catch (err: any) {
    console.error("[Dev Server] createCustomToken error:", err);
    const transient = isTransientFirestoreError(err);
    sendJson(
      res,
      {
        error: transient
          ? "Session refresh service is temporarily busy. Please try again in a moment."
          : err?.message || "Failed to create custom token",
      },
      transient ? 503 : 500
    );
  }
}

export async function handleDevEmailChangeCancel(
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

  const authHeader = req.headers["authorization"] || "";
  if (!authHeader.startsWith("Bearer ")) {
    sendJson(res, { error: "Authentication required: Missing Bearer token." }, 401);
    return;
  }
  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken) {
    sendJson(res, { error: "Authentication required: Empty Bearer token." }, 401);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Server authentication service unavailable." }, 503);
    return;
  }

  let uid = "";
  try {
    const decoded = await getAuth(app).verifyIdToken(idToken);
    uid = decoded.uid;
  } catch (authErr: any) {
    sendJson(res, { error: `Authentication failed: ${authErr.message}` }, 401);
    return;
  }

  const body = await parseBody(req);
  const reqId = (body.reqId || body.requestId || "").trim();
  const firestore = getFirestore(app);
  const now = Date.now();

  try {
    const activeRef = firestore.collection("users").doc(uid).collection("emailChanges").doc("active");
    const activeSnap = await activeRef.get();
    const targetReqId = reqId || activeSnap.data()?.requestId || "";

    let alreadyCancelled =
      String(activeSnap.data()?.status || "").toUpperCase() === "CANCELLED" ||
      String(activeSnap.data()?.status || "").toLowerCase() === "cancelled";

    if (targetReqId) {
      const reqRef = firestore.collection("emailChangeRequests").doc(targetReqId);
      const reqSnap = await reqRef.get();
      if (reqSnap.exists) {
        const reqData = reqSnap.data()!;
        if (reqData.userId !== uid) {
          sendJson(res, { error: "Forbidden: Cannot cancel another user's email change request." }, 403);
          return;
        }
        const st = String(reqData.status || "").toLowerCase();
        if (st === "verified" || st === "completed") {
          sendJson(res, { error: "Email change has already been verified and cannot be cancelled." }, 400);
          return;
        }
        if (st === "cancelled" || st === "canceled") {
          alreadyCancelled = true;
        } else {
          await reqRef.update({ status: "cancelled", updatedAt: now, cancelledAt: new Date().toISOString() });
        }
      }
    }

    await activeRef.set({ status: "CANCELLED", updatedAt: now }, { merge: true });
    await firestore.collection("users").doc(uid).set(
      {
        pendingEmail: null,
        activeEmailChangeRequestId: null,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    if (!alreadyCancelled) {
      const cancelNotifId = buildDeterministicNotificationId({
        userId: uid,
        type: "email_change_cancelled",
        entityId: targetReqId || "active",
        transition: "cancelled",
      });
      const cancelNotifRef = firestore.collection("notifications").doc(cancelNotifId);
      const payload = {
        userId: uid,
        title: "Email Change Cancelled",
        message: "Your pending email address change request has been cancelled.",
        type: "system",
        entityId: targetReqId || "active",
        transition: "cancelled",
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      };
      if (typeof cancelNotifRef.create === "function") {
        await cancelNotifRef.create(payload).catch(() => {});
      } else {
        await cancelNotifRef.set(payload, { merge: false }).catch(() => {});
      }
    }

    sendJson(res, {
      success: true,
      message: "Email change cancelled.",
    });
  } catch (err: any) {
    console.error("[Dev Server] Cancel email change error:", err);
    const transient = isTransientFirestoreError(err);
    sendJson(
      res,
      {
        error: transient
          ? "Service is temporarily busy. Please try again in a moment."
          : err?.message || "Failed to cancel email change.",
      },
      transient ? 503 : 500
    );
  }
}
