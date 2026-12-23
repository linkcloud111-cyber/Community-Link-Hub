import type { IncomingMessage, ServerResponse } from "http";
import fs from "fs";
import path from "path";
import { getFirebaseAdminApp } from "./admin-api.ts";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import {
  AUTH_CHECK_BURST_MAX_ATTEMPTS,
  CLOCK_SKEW_TOLERANCE_MS,
  DEFAULT_APP_URL,
  IP_BURST_WINDOW_MS,
  MOBILE_LOGIN_IP_MAX_ATTEMPTS,
  MOBILE_LOGIN_PHONE_MAX_ATTEMPTS,
  MOBILE_LOGIN_PHONE_WINDOW_MS,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  PASSWORD_RESET_RECENT_WINDOW_MS,
  RESEND_COOLDOWN_MS,
  UNVERIFIED_CLEANUP_MS,
  canonicalGmailKey,
  detectLoginIdentifier,
  formatBlockedAccountMessage,
  validateAdultDob,
  validateStrictGmail,
  validateStrongPassword,
} from "../lib/auth-policy.ts";
import {
  checkAndConsumeDualHourlyRate,
  checkAndConsumeHourlyRate,
  checkLoginLockout,
  clearLoginLockout,
  createNodeThrottleStore,
  recordLoginFailure,
} from "../lib/auth-throttle.ts";
import { maskEmailAddress } from "../lib/email-templates.ts";
import {
  GROUP_OWNERSHIP_FIELD_KEYS,
  normalizeIndianMobileNumber,
  validateFullName,
} from "../lib/group-validation.ts";
import { dispatchManagedTemplateEmail } from "../lib/managed-email-dispatch.ts";
import { destroyCloudinaryPublicIdServer } from "./media-core.ts";
import {
  isConfiguredServerWebmasterUid,
  resolveBootstrapAccountUid,
  resolveServerWebmasterUid,
} from "../lib/webmaster-config.ts";
import { buildCorsHeaders } from "../lib/cors-config.ts";
import { createNodeMailStore } from "./mail-store-node.ts";
import { ensureUserUsername, reserveUniqueUsername } from "./username-core.ts";
import { createNodeUsernameStore } from "./username-store-node.ts";

function sendJson(
  res: ServerResponse,
  data: any,
  status = 200,
  req?: IncomingMessage,
  methods = "POST, OPTIONS"
) {
  const effectiveReq = req || (res as any).req;
  const cors = buildCorsHeaders({
    requestOrigin: typeof effectiveReq?.headers?.origin === "string" ? effectiveReq.headers.origin : undefined,
    requestUrl: effectiveReq?.url,
    env: process.env as any,
    methods,
    allowHeaders: "Content-Type, Authorization",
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

/**
 * Atomically allocates the next canonical sequential UID (linkcloud101, linkcloud102, ...)
 * using the Firestore document /counters/userSequence.
 */
export async function allocateNextSequentialUid(): Promise<string> {
  const app = getFirebaseAdminApp();
  if (!app) {
    throw new Error("Firebase Admin SDK is not initialized.");
  }

  const firestore = getFirestore(app);
  const counterRef = firestore.collection("counters").doc("userSequence");

  const allocatedUid = await firestore.runTransaction(async (tx) => {
    const counterSnap = await tx.get(counterRef);
    let currentNumber = 100;
    let prefix = "linkcloud";

    if (counterSnap.exists) {
      const data = counterSnap.data() || {};
      currentNumber = typeof data.currentNumber === "number" ? data.currentNumber : 100;
      prefix = data.prefix || "linkcloud";
    }

    let nextNumber = currentNumber + 1;
    let candidateUid = `${prefix}${nextNumber}`;

    // Verify candidate is not already registered
    let registryRef = firestore.collection("accountUidRegistry").doc(candidateUid);
    let registrySnap = await tx.get(registryRef);

    while (registrySnap.exists) {
      nextNumber++;
      candidateUid = `${prefix}${nextNumber}`;
      registryRef = firestore.collection("accountUidRegistry").doc(candidateUid);
      registrySnap = await tx.get(registryRef);
    }

    // Update sequence counter atomically
    tx.set(
      counterRef,
      {
        currentNumber: nextNumber,
        prefix,
        updatedAt: new Date().toISOString(),
        updatedBy: "system_provisioner",
      },
      { merge: true }
    );

    // Reserve candidate UID in registry
    tx.set(registryRef, {
      accountUid: candidateUid,
      firebaseUid: candidateUid,
      status: "reserved",
      allocatedAt: new Date().toISOString(),
    });

    return candidateUid;
  });

  return allocatedUid;
}

/**
 * Fail-closed evaluator for the Webmaster `userRegistrationEnabled` flag.
 * Only strictly boolean `true` permits new account creation.
 * Missing, null, false, or malformed values fail closed with HTTP 403.
 */
export function evaluateRegistrationGuard(siteSettings: unknown): {
  allowed: boolean;
  status?: number;
  error?: string;
} {
  if (
    !siteSettings ||
    typeof siteSettings !== "object" ||
    Array.isArray(siteSettings) ||
    (siteSettings as Record<string, unknown>).userRegistrationEnabled !== true
  ) {
    return {
      allowed: false,
      status: 403,
      error: "New user registrations are currently closed by the webmaster.",
    };
  }
  return { allowed: true };
}

export async function handleAuthProvisionUser(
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

  const body = await parseBody(req);
  const { fullName, dob, email, phone, password } = body;

  // Enforce Webmaster userRegistrationEnabled setting server-side (strict fail-closed)
  const adminAppForSettings = getFirebaseAdminApp();
  if (!adminAppForSettings) {
    sendJson(res, { error: "Registration service is temporarily unavailable. Please try again." }, 503);
    return;
  }

  try {
    const siteSnap = await getFirestore(adminAppForSettings).doc("settings/site").get();
    const guard = evaluateRegistrationGuard(siteSnap.exists ? siteSnap.data() : null);
    if (!guard.allowed) {
      sendJson(res, { error: guard.error }, guard.status || 403);
      return;
    }
  } catch (err) {
    console.error("[Auth API] Failed to verify userRegistrationEnabled setting:", err);
    sendJson(res, { error: "Unable to verify registration availability. Please try again." }, 503);
    return;
  }

  // 1. Validations
  const nameCheck = validateFullName(typeof fullName === "string" ? fullName : "");
  if (!nameCheck.valid) {
    sendJson(res, { error: nameCheck.error || "Invalid Full Name." }, 400);
    return;
  }
  const cleanName = nameCheck.formatted;

  const dobCheck = validateAdultDob(typeof dob === "string" ? dob : "");
  if (!dobCheck.valid) {
    sendJson(res, { error: dobCheck.error || "You must be at least 18 years old." }, 400);
    return;
  }

  const gmailCheck = validateStrictGmail(typeof email === "string" ? email : "");
  if (!gmailCheck.valid) {
    sendJson(res, { error: gmailCheck.error || "Only valid personal Gmail addresses (@gmail.com) are allowed." }, 400);
    return;
  }
  const cleanEmail = gmailCheck.cleanEmail;
  const canonicalEmail = gmailCheck.canonicalKey;

  const phoneNorm = normalizeIndianMobileNumber(typeof phone === "string" ? phone : "");
  if (!phoneNorm.valid) {
    sendJson(res, { error: phoneNorm.error || "Enter a valid 10-digit Indian mobile number." }, 400);
    return;
  }
  const cleanPhone = phoneNorm.canonical;

  const passCheck = validateStrongPassword(typeof password === "string" ? password : "", {
    email: cleanEmail,
    displayName: cleanName,
    phone: cleanPhone,
  });
  if (!passCheck.valid) {
    sendJson(res, { error: passCheck.error || "Password does not meet security requirements." }, 400);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Server authentication service unavailable." }, 503);
    return;
  }

  const auth = getAuth(app);
  const firestore = getFirestore(app);
  const throttleStore = createNodeThrottleStore(firestore);

  const regRate = await checkAndConsumeHourlyRate(throttleStore, "reg", canonicalEmail);
  if (!regRate.allowed) {
    res.setHeader("Retry-After", String(regRate.remainingSec));
    sendJson(
      res,
      {
        error: regRate.error || "Too many registration attempts. Please try again later.",
        retryAfter: regRate.remainingSec,
      },
      429
    );
    return;
  }

  let createdAuthUid = "";
  let reservedUsername = "";

  try {
    // 2. Banned + Duplicate checks in Firestore indexes (unified safe 409 prevents email/phone enumeration)
    const SAFE_CONFLICT_MSG =
      "Unable to complete registration with the provided details. If you already have an account, please sign in.";

    const [bannedExact, bannedCanon, bannedPhone, emailIndexSnap, canonIndexSnap] = await Promise.all([
      firestore.collection("bannedEmails").doc(cleanEmail).get(),
      canonicalEmail !== cleanEmail ? firestore.collection("bannedEmails").doc(canonicalEmail).get() : Promise.resolve(null),
      firestore.collection("bannedPhones").doc(cleanPhone).get(),
      firestore.collection("emailIndex").doc(cleanEmail).get(),
      canonicalEmail !== cleanEmail ? firestore.collection("emailIndex").doc(canonicalEmail).get() : Promise.resolve(null),
    ]);

    if (bannedExact.exists || bannedCanon?.exists || bannedPhone.exists) {
      sendJson(res, { error: "This email or mobile number is not eligible for registration." }, 403);
      return;
    }

    const emailIndexRef = firestore.collection("emailIndex").doc(cleanEmail);
    if (
      (emailIndexSnap.exists && emailIndexSnap.data()?.status !== "deleted") ||
      (canonIndexSnap?.exists && canonIndexSnap.data()?.status !== "deleted")
    ) {
      sendJson(res, { error: SAFE_CONFLICT_MSG }, 409);
      return;
    }

    for (const variation of phoneNorm.variations) {
      const mobileSnap = await firestore.collection("mobileIndex").doc(variation).get();
      if (mobileSnap.exists && mobileSnap.data()?.status !== "deleted") {
        sendJson(res, { error: SAFE_CONFLICT_MSG }, 409);
        return;
      }
    }

    const mobileIndexRef = firestore.collection("mobileIndex").doc(cleanPhone);

    // Check Firebase Auth duplicate
    try {
      const existingUser = await auth.getUserByEmail(cleanEmail);
      if (existingUser) {
        sendJson(res, { error: SAFE_CONFLICT_MSG }, 409);
        return;
      }
    } catch (authLookupErr: any) {
      if (authLookupErr?.code !== "auth/user-not-found") {
        console.warn("[Auth API] Auth lookup note:", authLookupErr.message);
      }
    }

    // 3. Atomically allocate next sequential UID
    const canonicalUid = await allocateNextSequentialUid();

    // 4. Create user in Firebase Auth with exact canonical UID (fail closed)
    await auth.createUser({
      uid: canonicalUid,
      email: cleanEmail,
      password,
      displayName: cleanName,
      emailVerified: false,
      disabled: false,
    });
    createdAuthUid = canonicalUid;
    reservedUsername = await reserveUniqueUsername(
      createNodeUsernameStore(app),
      cleanName,
      canonicalUid,
      canonicalUid
    );

    const nowIso = new Date().toISOString();

    // 5. Create Firestore documents atomically using batch
    const batch = firestore.batch();

    // /users/{canonicalUid}
    const userDocRef = firestore.collection("users").doc(canonicalUid);
    batch.set(userDocRef, {
      uid: canonicalUid,
      accountUid: canonicalUid,
      username: reservedUsername,
      displayName: cleanName,
      dob,
      email: cleanEmail,
      canonicalEmail,
      phone: cleanPhone,
      photoURL: "",
      emailVerified: false,
      phoneVerified: false,
      role: "user",
      status: "pending_verification",
      groupCount: 0,
      registrationCreatedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // /pendingRegistrations/{canonicalUid}
    const pendingRegRef = firestore.collection("pendingRegistrations").doc(canonicalUid);
    batch.set(pendingRegRef, {
      uid: canonicalUid,
      email: cleanEmail,
      canonicalEmail,
      phone: cleanPhone,
      registrationCreatedAt: nowIso,
      expiresAt: new Date(Date.now() + UNVERIFIED_CLEANUP_MS).toISOString(),
      status: "pending_verification",
    });

    // /emailIndex/{email} + canonical alias if different
    batch.set(emailIndexRef, {
      uid: canonicalUid,
      email: cleanEmail,
      canonicalEmail,
      createdAt: nowIso,
    });
    if (canonicalEmail !== cleanEmail) {
      batch.set(firestore.collection("emailIndex").doc(canonicalEmail), {
        uid: canonicalUid,
        email: cleanEmail,
        canonicalEmail,
        isCanonicalAlias: true,
        createdAt: nowIso,
      });
    }

    // /mobileIndex/{phone}
    batch.set(mobileIndexRef, {
      uid: canonicalUid,
      phone: cleanPhone,
      createdAt: nowIso,
    });

    // Update /accountUidRegistry/{canonicalUid} to active
    const registryRef = firestore.collection("accountUidRegistry").doc(canonicalUid);
    batch.set(
      registryRef,
      {
        accountUid: canonicalUid,
        firebaseUid: canonicalUid,
        status: "active",
        activatedAt: nowIso,
      },
      { merge: true }
    );

    // /audit_logs/{logId} (masked PII)
    const auditLogRef = firestore.collection("audit_logs").doc();
    batch.set(auditLogRef, {
      action: "USER_PROVISIONED",
      targetUid: canonicalUid,
      actorUid: "system",
      details: {
        emailMasked: maskEmailAddress(cleanEmail),
        accountUid: canonicalUid,
      },
      createdAt: nowIso,
      timestamp: nowIso,
    });

    await batch.commit();

    // 6. Mint custom token for client sign-in
    const customToken = await auth.createCustomToken(canonicalUid, {
      accountUid: canonicalUid,
      role: "user",
    });

    console.log("[Auth API] Successfully provisioned canonical user:", {
      emailMasked: maskEmailAddress(cleanEmail),
    });

    sendJson(res, {
      success: true,
      uid: canonicalUid,
      accountUid: canonicalUid,
      username: reservedUsername,
      customToken,
      message: "User successfully provisioned with canonical UID.",
    });
  } catch (err: any) {
    if (createdAuthUid) {
      await auth.deleteUser(createdAuthUid).catch(() => {});
      await Promise.allSettled([
        firestore.collection("users").doc(createdAuthUid).delete(),
        firestore.collection("pendingRegistrations").doc(createdAuthUid).delete(),
        firestore.collection("emailIndex").doc(cleanEmail).delete(),
        canonicalEmail !== cleanEmail ? firestore.collection("emailIndex").doc(canonicalEmail).delete() : Promise.resolve(),
        firestore.collection("mobileIndex").doc(cleanPhone).delete(),
        reservedUsername ? firestore.collection("usernameRegistry").doc(reservedUsername).delete() : Promise.resolve(),
      ]);
    }
    const msg = String(err?.message ?? "");
    const code = Number(err?.code);
    const isTransient =
      code === 8 ||
      code === 14 ||
      code === 4 ||
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("Quota exceeded") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("DEADLINE_EXCEEDED");
    console.error("[Auth API] User provisioning error:", msg || err);
    sendJson(
      res,
      {
        success: false,
        error: isTransient
          ? "Registration service is temporarily busy. Please try again in a moment."
          : "Unable to complete registration. Please try again later.",
      },
      isTransient ? 503 : 500
    );
  }
}

export async function handleAuthProvisionGoogleUser(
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

  const body = await parseBody(req);
  const { idToken } = body;

  if (!idToken || typeof idToken !== "string" || !idToken.trim()) {
    sendJson(res, { error: "Missing required idToken." }, 400);
    return;
  }

  const normalizedIdToken = idToken.trim();
  if (normalizedIdToken.split(".").length !== 3) {
    sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Server authentication service unavailable." }, 503);
    return;
  }

  const auth = getAuth(app);
  const firestore = getFirestore(app);

  let decoded: any;
  try {
    decoded = await auth.verifyIdToken(normalizedIdToken);
  } catch (verifyErr: any) {
    const vMsg = String(verifyErr?.message ?? "");
    const vCode = Number(verifyErr?.code);
    const isTransientVerify =
      vCode === 8 ||
      vCode === 14 ||
      vCode === 4 ||
      vMsg.includes("RESOURCE_EXHAUSTED") ||
      vMsg.includes("UNAVAILABLE") ||
      vMsg.includes("DEADLINE_EXCEEDED");
    if (isTransientVerify) {
      sendJson(
        res,
        {
          success: false,
          error: "Authentication service is temporarily busy. Please try again in a moment.",
        },
        503
      );
      return;
    }
    sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401);
    return;
  }

  try {
    const googleEmail = (decoded.email || "").trim().toLowerCase();
    const googleName = decoded.name || decoded.displayName || "Google User";
    const googlePicture = decoded.picture || "";

    if (!googleEmail) {
      sendJson(res, { error: "Google account does not contain a verified email." }, 400);
      return;
    }

    // Check if user exists in emailIndex or users collection
    const emailIndexRef = firestore.collection("emailIndex").doc(googleEmail);
    const emailIndexSnap = await emailIndexRef.get();

    if (emailIndexSnap.exists) {
      const existingUid = emailIndexSnap.data()?.uid;
      if (existingUid) {
        const [userSnap, wmSnap] = await Promise.all([
          firestore.collection("users").doc(existingUid).get(),
          firestore.collection("webmaster").doc(existingUid).get(),
        ]);
        const userData = userSnap.exists ? userSnap.data() || {} : {};
        const status = String(userData.status || "active");
        if (
          status === "deleted" ||
          status === "suspended" ||
          status === "banned" ||
          userData.suspended === true ||
          userData.banned === true
        ) {
          const isDeleted = status === "deleted";
          const isBanned = status === "banned" || userData.banned === true;
          const kind = isDeleted ? "deleted" : isBanned ? "banned" : "suspended";
          const reason = isBanned
            ? userData.banReason || userData.moderationReason || "Policy violation"
            : userData.suspensionReason || userData.moderationReason || "Temporary moderation hold";
          const blocked = formatBlockedAccountMessage(kind, {
            decisionId: userData.decisionId || null,
            appealReference: userData.appealReference || null,
            suspendedUntil: userData.suspendedUntil || null,
            suspensionDuration: userData.suspensionDuration || null,
            reason,
          });
          sendJson(
            res,
            {
              success: false,
              error: blocked.message,
              code: isDeleted ? "ACCOUNT_DELETED" : isBanned ? "ACCOUNT_BANNED" : "ACCOUNT_SUSPENDED",
              title: blocked.title,
              reason: isDeleted ? undefined : reason,
              suspendedUntil: isBanned || isDeleted ? null : userData.suspendedUntil || null,
              suspensionDuration: isBanned || isDeleted ? null : userData.suspensionDuration || null,
              decisionId: isBanned ? userData.decisionId || null : null,
              appealReference: isBanned ? userData.appealReference || null : null,
            },
            403
          );
          return;
        }
        const isWebmaster = Boolean(
          isConfiguredServerWebmasterUid(existingUid, process.env) ||
            userData.role === "webmaster" ||
            (wmSnap.exists && wmSnap.data()?.active !== false)
        );
        if (!isWebmaster) {
          const siteSnap = await firestore.doc("settings/site").get();
          const siteData = siteSnap.exists ? siteSnap.data() : null;
          if (siteData && siteData.googleLoginEnabled === false) {
            sendJson(
              res,
              {
                success: false,
                error: "Google sign-in is currently disabled by the webmaster.",
                code: "AUTH_METHOD_DISABLED",
              },
              403
            );
            return;
          }
        }
        const customToken = await auth.createCustomToken(existingUid, {
          accountUid: userData.accountUid || existingUid,
          role: isWebmaster ? "webmaster" : "user",
        });
        sendJson(res, {
          success: true,
          uid: existingUid,
          customToken,
          isNew: false,
        });
        return;
      }
    }

    // Registration-First Rule: If Google identity is not registered in LinkCloud, reject
    sendJson(
      res,
      {
        success: false,
        error: "Please register first. This Google account is not registered with LinkCloud.",
        code: "ACCOUNT_NOT_REGISTERED",
      },
      403
    );
    return;
  } catch (err: any) {
    const msg = String(err?.message ?? "");
    const code = Number(err?.code);
    const isTransient =
      code === 8 ||
      code === 14 ||
      code === 4 ||
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("DEADLINE_EXCEEDED");
    console.error("[Auth API] Google provision error:", msg || err);
    sendJson(
      res,
      {
        success: false,
        error: isTransient
          ? "Authentication service is temporarily busy. Please try again in a moment."
          : "Authentication failed. Please try again.",
      },
      isTransient ? 503 : 500
    );
  }
}

export async function handleAuthProvisionPhoneUser(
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

  const body = await parseBody(req);
  const { idToken } = body;

  if (!idToken || typeof idToken !== "string" || !idToken.trim()) {
    sendJson(res, { error: "Missing required idToken." }, 400);
    return;
  }

  const normalizedIdToken = idToken.trim();
  if (normalizedIdToken.split(".").length !== 3) {
    sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Server authentication service unavailable." }, 503);
    return;
  }

  const auth = getAuth(app);
  const firestore = getFirestore(app);
  const throttleStore = createNodeThrottleStore(firestore);

  let decoded: any;
  try {
    decoded = await auth.verifyIdToken(normalizedIdToken);
  } catch (verifyErr: any) {
    const vMsg = String(verifyErr?.message ?? "");
    const vCode = Number(verifyErr?.code);
    const isTransientVerify =
      vCode === 8 ||
      vCode === 14 ||
      vCode === 4 ||
      vMsg.includes("RESOURCE_EXHAUSTED") ||
      vMsg.includes("Quota exceeded") ||
      vMsg.includes("UNAVAILABLE") ||
      vMsg.includes("DEADLINE_EXCEEDED");
    if (isTransientVerify) {
      sendJson(
        res,
        {
          success: false,
          error: "Authentication service is temporarily busy. Please try again in a moment.",
        },
        503
      );
      return;
    }
    sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401);
    return;
  }

  let createdAuthUid = "";
  let reservedUsername = "";
  let phoneNumber = "";
  const clientIp =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    "local";

  try {
    const rawPhone = (decoded.phone_number || "").trim();
    const phoneNorm = normalizeIndianMobileNumber(rawPhone);
    phoneNumber = phoneNorm.valid ? phoneNorm.canonical : rawPhone;

    if (!phoneNumber) {
      sendJson(res, { error: "Phone number not verified in authentication token." }, 400);
      return;
    }

    const otpRate = await checkAndConsumeDualHourlyRate(throttleStore, "lotp", phoneNumber, clientIp);
    if (!otpRate.allowed) {
      res.setHeader("Retry-After", String(otpRate.remainingSec));
      sendJson(
        res,
        {
          success: false,
          error: otpRate.error || "Too many mobile OTP sign-in requests. Please try again later.",
          retryAfter: otpRate.remainingSec,
        },
        429
      );
      return;
    }

    const bannedPhoneSnap = await firestore.collection("bannedPhones").doc(phoneNumber).get();
    if (bannedPhoneSnap.exists) {
      sendJson(res, { success: false, error: "This mobile number is restricted and cannot sign in." }, 403);
      return;
    }

    // Check if phone exists in mobileIndex
    const variations = phoneNorm.valid ? phoneNorm.variations : [phoneNumber];
    let existingIndexData: any = null;
    for (const v of variations) {
      const idxSnap = await firestore.collection("mobileIndex").doc(v).get();
      if (idxSnap.exists && idxSnap.data()?.uid && idxSnap.data()?.status !== "deleted") {
        existingIndexData = idxSnap.data();
        break;
      }
    }

    if (existingIndexData?.uid) {
      const existingUid = String(existingIndexData.uid).trim();
      const [userSnap, wmSnap] = await Promise.all([
        firestore.collection("users").doc(existingUid).get(),
        firestore.collection("webmaster").doc(existingUid).get(),
      ]);
      const userData = userSnap.exists ? userSnap.data() || {} : {};
      const status = String(userData.status || "active");
      if (
        status === "deleted" ||
        status === "suspended" ||
        status === "banned" ||
        userData.suspended === true ||
        userData.banned === true
      ) {
        const isDeleted = status === "deleted";
        const isBanned = status === "banned" || userData.banned === true;
        const kind = isDeleted ? "deleted" : isBanned ? "banned" : "suspended";
        const reason = isBanned
          ? userData.banReason || userData.moderationReason || "Policy violation"
          : userData.suspensionReason || userData.moderationReason || "Temporary moderation hold";
        const blocked = formatBlockedAccountMessage(kind, {
          decisionId: userData.decisionId || null,
          appealReference: userData.appealReference || null,
          suspendedUntil: userData.suspendedUntil || null,
          suspensionDuration: userData.suspensionDuration || null,
          reason,
        });
        sendJson(
          res,
          {
            success: false,
            error: blocked.message,
            code: isDeleted ? "ACCOUNT_DELETED" : isBanned ? "ACCOUNT_BANNED" : "ACCOUNT_SUSPENDED",
            title: blocked.title,
            reason: isDeleted ? undefined : reason,
            suspendedUntil: isBanned || isDeleted ? null : userData.suspendedUntil || null,
            suspensionDuration: isBanned || isDeleted ? null : userData.suspensionDuration || null,
            decisionId: isBanned ? userData.decisionId || null : null,
            appealReference: isBanned ? userData.appealReference || null : null,
          },
          403
        );
        return;
      }
      const isWebmaster = Boolean(
        isConfiguredServerWebmasterUid(existingUid, process.env) ||
          userData.role === "webmaster" ||
          (wmSnap.exists && wmSnap.data()?.active !== false)
      );
      if (!isWebmaster) {
        const siteSnap = await firestore.doc("settings/site").get();
        const siteData = siteSnap.exists ? siteSnap.data() : null;
        if (siteData && siteData.mobileOtpLoginEnabled === false) {
          sendJson(
            res,
            {
              success: false,
              error: "Mobile OTP login is currently disabled by the webmaster.",
              code: "AUTH_METHOD_DISABLED",
            },
            403
          );
          return;
        }
      }
      const customToken = await auth.createCustomToken(existingUid, {
        accountUid: existingIndexData.accountUid || userData.accountUid || existingUid,
        role: isWebmaster ? "webmaster" : "user",
      });
      sendJson(res, {
        success: true,
        uid: existingUid,
        accountUid: existingIndexData.accountUid || userData.accountUid || existingUid,
        username: userData.username || undefined,
        customToken,
        isNew: false,
      });
      return;
    }

    // Check if phone matches canonical Webmaster (never locked out by auth toggles)
    const canonicalWebmasterUid = resolveServerWebmasterUid(process.env);
    const bootstrapAccountUid = resolveBootstrapAccountUid(process.env);
    const webmasterDoc = await firestore.collection("users").doc(canonicalWebmasterUid).get();
    if (webmasterDoc.exists) {
      const wmPhone = webmasterDoc.data()?.phone || "";
      if (wmPhone && (wmPhone === phoneNumber || wmPhone.replace(/\D/g, "") === phoneNumber.replace(/\D/g, ""))) {
        const customToken = await auth.createCustomToken(canonicalWebmasterUid, {
          accountUid: bootstrapAccountUid,
          role: "webmaster",
        });
        sendJson(res, {
          success: true,
          uid: canonicalWebmasterUid,
          accountUid: bootstrapAccountUid,
          customToken,
          isNew: false,
        });
        return;
      }
    }

    // Enforce Webmaster mobileOtpLoginEnabled & userRegistrationEnabled before creating a new phone user (strict fail-closed)
    try {
      const siteSnap = await firestore.doc("settings/site").get();
      const siteData = siteSnap.exists ? siteSnap.data() : null;
      if (siteData && siteData.mobileOtpLoginEnabled === false) {
        sendJson(
          res,
          {
            success: false,
            error: "Mobile OTP login is currently disabled by the webmaster.",
            code: "AUTH_METHOD_DISABLED",
          },
          403
        );
        return;
      }
      const guard = evaluateRegistrationGuard(siteData);
      if (!guard.allowed) {
        sendJson(res, { success: false, error: guard.error }, guard.status || 403);
        return;
      }
    } catch (guardErr) {
      console.error("[Auth API] Failed to verify userRegistrationEnabled for phone signup:", guardErr);
      sendJson(res, { success: false, error: "Unable to verify registration availability. Please try again." }, 503);
      return;
    }

    // Allocate canonical sequential UID
    const canonicalUid = await allocateNextSequentialUid();
    const nowIso = new Date().toISOString();

    // Clean up temporary phone user FIRST so phoneNumber can be bound cleanly to canonicalUid
    if (decoded.uid && decoded.uid !== canonicalUid) {
      await auth.deleteUser(decoded.uid).catch((delErr: any) => {
        console.warn("[Auth API] Temporary phone user cleanup note:", delErr?.message);
      });
    }

    // Create user in Firebase Auth with canonical UID (fail closed!)
    await auth.createUser({
      uid: canonicalUid,
      phoneNumber,
      displayName: `User ${phoneNumber.slice(-4)}`,
      disabled: false,
    });
    createdAuthUid = canonicalUid;
    reservedUsername = await reserveUniqueUsername(
      createNodeUsernameStore(app),
      `User ${phoneNumber.slice(-4)}`,
      canonicalUid,
      canonicalUid
    );

    const batch = firestore.batch();

    // Create /users/{canonicalUid}
    const userDocRef = firestore.collection("users").doc(canonicalUid);
    batch.set(userDocRef, {
      uid: canonicalUid,
      accountUid: canonicalUid,
      username: reservedUsername,
      displayName: `User ${phoneNumber.slice(-4)}`,
      email: "",
      phone: phoneNumber,
      photoURL: "",
      emailVerified: false,
      phoneVerified: true,
      role: "user",
      status: "active",
      groupCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // /mobileIndex/{phone}
    const mobileIndexRef = firestore.collection("mobileIndex").doc(phoneNumber);
    batch.set(mobileIndexRef, {
      uid: canonicalUid,
      phone: phoneNumber,
      createdAt: nowIso,
    });

    // Update /accountUidRegistry/{canonicalUid}
    const registryRef = firestore.collection("accountUidRegistry").doc(canonicalUid);
    batch.set(
      registryRef,
      {
        accountUid: canonicalUid,
        firebaseUid: canonicalUid,
        status: "active",
        activatedAt: nowIso,
      },
      { merge: true }
    );

    // Audit log
    const auditLogRef = firestore.collection("audit_logs").doc();
    batch.set(auditLogRef, {
      action: "USER_PROVISIONED_PHONE",
      targetUid: canonicalUid,
      actorUid: "system",
      details: { accountUid: canonicalUid },
      createdAt: nowIso,
      timestamp: nowIso,
    });

    await batch.commit();

    const customToken = await auth.createCustomToken(canonicalUid, {
      accountUid: canonicalUid,
      role: "user",
    });

    sendJson(res, {
      success: true,
      uid: canonicalUid,
      accountUid: canonicalUid,
      username: reservedUsername,
      customToken,
      isNew: true,
    });
  } catch (err: any) {
    if (createdAuthUid) {
      await auth.deleteUser(createdAuthUid).catch(() => {});
      await Promise.allSettled([
        firestore.collection("users").doc(createdAuthUid).delete(),
        phoneNumber ? firestore.collection("mobileIndex").doc(phoneNumber).delete() : Promise.resolve(),
        reservedUsername ? firestore.collection("usernameRegistry").doc(reservedUsername).delete() : Promise.resolve(),
      ]);
    }
    const msg = String(err?.message ?? "");
    const code = Number(err?.code);
    const isTransient =
      code === 8 ||
      code === 14 ||
      code === 4 ||
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("Quota exceeded") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("DEADLINE_EXCEEDED");
    console.error("[Auth API] Phone provision error:", msg || err);
    sendJson(
      res,
      {
        success: false,
        error: isTransient
          ? "Authentication service is temporarily busy. Please try again in a moment."
          : "Unable to complete phone authentication. Please try again.",
      },
      isTransient ? 503 : 500
    );
  }
}

interface RateLimitRecord {
  count: number;
  resetAt: number;
}
const devRateLimitMap = new Map<string, RateLimitRecord>();
const DEV_RATE_LIMIT_WINDOW_MS = IP_BURST_WINDOW_MS;
const DEV_MAX_REQUESTS_PER_WINDOW = AUTH_CHECK_BURST_MAX_ATTEMPTS;

function isDevRateLimited(ip: string): boolean {
  const now = Date.now();
  const record = devRateLimitMap.get(ip);
  if (!record || record.resetAt <= now) {
    devRateLimitMap.set(ip, { count: 1, resetAt: now + DEV_RATE_LIMIT_WINDOW_MS });
    if (devRateLimitMap.size > 1000) {
      for (const [key, val] of devRateLimitMap.entries()) {
        if (val.resetAt <= now) devRateLimitMap.delete(key);
      }
    }
    return false;
  }
  record.count++;
  return record.count > DEV_MAX_REQUESTS_PER_WINDOW;
}

export async function handleAuthCheckRegistration(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    const cors = buildCorsHeaders({
      requestOrigin: typeof req.headers.origin === "string" ? req.headers.origin : undefined,
      requestUrl: req.url,
      env: process.env as any,
      methods: "POST, OPTIONS",
      allowHeaders: "Content-Type, Authorization",
    });
    res.writeHead(204, cors);
    res.end();
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed" }, 405);
    return;
  }

  const clientIp = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.socket?.remoteAddress || "local";
  if (isDevRateLimited(clientIp)) {
    sendJson(res, { error: "Too many requests. Please try again later." }, 429);
    return;
  }

  // Unauthenticated account-existence lookup is permanently disabled to prevent
  // Gmail enumeration via response body, status, or Firestore timing side-channels.
  sendJson(
    res,
    {
      error: "Account lookup is disabled to protect user privacy. Please sign in or reset your password directly.",
    },
    403
  );
}

const mobileIpRateLimitMap = new Map<string, { count: number; resetAt: number }>();
const mobilePhoneIpRateLimitMap = new Map<string, { count: number; resetAt: number }>();
const MOBILE_IP_WINDOW_MS = IP_BURST_WINDOW_MS;
const MOBILE_IP_MAX = MOBILE_LOGIN_IP_MAX_ATTEMPTS;
const MOBILE_PHONE_WINDOW_MS = MOBILE_LOGIN_PHONE_WINDOW_MS;
const MOBILE_PHONE_MAX = MOBILE_LOGIN_PHONE_MAX_ATTEMPTS;

function isMobileRateLimited(
  map: Map<string, { count: number; resetAt: number }>,
  key: string,
  max: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const entry = map.get(key);
  if (!entry || entry.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    if (map.size > 2000) {
      for (const [k, v] of map.entries()) {
        if (v.resetAt <= now) map.delete(k);
      }
    }
    return false;
  }
  entry.count++;
  return entry.count > max;
}

function resolveFirebaseWebApiKey(): string {
  const envKey = process.env.FIREBASE_WEB_API_KEY || process.env.VITE_FIREBASE_API_KEY;
  if (envKey && envKey.trim().length > 10) return envKey.trim();
  try {
    const cfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      if (parsed?.apiKey) return String(parsed.apiKey);
    }
    const nestedCfgPath = path.resolve(process.cwd(), "artifacts/linkcloud/firebase-applet-config.json");
    if (fs.existsSync(nestedCfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(nestedCfgPath, "utf8"));
      if (parsed?.apiKey) return String(parsed.apiKey);
    }
  } catch {
    // ignore
  }
  return "";
}

const GENERIC_AUTH_FAILURE_MSG = "Invalid credentials. Please check your User ID, Gmail, or mobile number and password.";

export async function handleAuthMobilePasswordLogin(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405);
    return;
  }

  const clientIp =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    "local";

  if (isMobileRateLimited(mobileIpRateLimitMap, clientIp, MOBILE_IP_MAX, MOBILE_IP_WINDOW_MS)) {
    sendJson(res, { success: false, error: "Too many login attempts. Please wait a minute and try again." }, 429);
    return;
  }

  const body = await parseBody(req);
  const rawIdentifier =
    typeof body.identifier === "string" && body.identifier.trim()
      ? body.identifier
      : typeof body.mobile === "string" && body.mobile.trim()
      ? body.mobile
      : typeof body.phone === "string"
      ? body.phone
      : "";
  const password = typeof body.password === "string" ? body.password : "";
  const portal = body.portal === "webmaster" ? "webmaster" : "user";

  const detected = detectLoginIdentifier(rawIdentifier);
  if (detected.kind === "invalid") {
    sendJson(res, { success: false, error: detected.error || "Please enter a valid User ID, Gmail, or +91 mobile number." }, 400);
    return;
  }
  if (!password) {
    sendJson(res, { success: false, error: "Please enter your password." }, 400);
    return;
  }

  const phoneIpKey = `${clientIp}:${detected.normalized.toLowerCase()}`;
  if (isMobileRateLimited(mobilePhoneIpRateLimitMap, phoneIpKey, MOBILE_PHONE_MAX, MOBILE_PHONE_WINDOW_MS)) {
    sendJson(res, { success: false, error: "Too many login attempts for this account. Please try again later." }, 429);
    return;
  }

  const app = getFirebaseAdminApp();
  const webApiKey = resolveFirebaseWebApiKey();
  if (!app || !webApiKey) {
    sendJson(res, { success: false, error: "Authentication service is temporarily unavailable." }, 503);
    return;
  }

  const adminAuth = getAuth(app);
  const firestore = getFirestore(app);
  const throttleStore = createNodeThrottleStore(firestore);
  const mailStore = createNodeMailStore(firestore);

  try {
    // 1. Resolve UID by identifier kind (mobile, email, or username/accountUid)
    let resolvedUid = "";
    let prefetchedUserData: Record<string, any> | null = null;

    if (detected.kind === "mobile" && detected.mobileVariations) {
      for (const variation of detected.mobileVariations) {
        const snap = await firestore.collection("mobileIndex").doc(variation).get();
        if (snap.exists && snap.data()?.uid && snap.data()?.status !== "deleted") {
          resolvedUid = String(snap.data()!.uid).trim();
          break;
        }
      }
      if (!resolvedUid) {
        const usersSnap = await firestore
          .collection("users")
          .where("phone", "in", detected.mobileVariations)
          .limit(3)
          .get();
        const activeDoc = usersSnap.docs.find((d) => d.data()?.status !== "deleted");
        if (activeDoc) {
          resolvedUid = String(activeDoc.data()?.uid || activeDoc.id).trim();
          prefetchedUserData = activeDoc.data() || null;
        }
      }
    } else if (detected.kind === "email") {
      const exactIdx = await firestore.collection("emailIndex").doc(detected.normalized).get();
      if (exactIdx.exists && exactIdx.data()?.uid && exactIdx.data()?.status !== "deleted") {
        resolvedUid = String(exactIdx.data()!.uid).trim();
      }
      if (!resolvedUid && detected.canonicalEmail && detected.canonicalEmail !== detected.normalized) {
        const canonIdx = await firestore.collection("emailIndex").doc(detected.canonicalEmail).get();
        if (canonIdx.exists && canonIdx.data()?.uid && canonIdx.data()?.status !== "deleted") {
          resolvedUid = String(canonIdx.data()!.uid).trim();
        }
      }
      if (!resolvedUid) {
        const usersSnap = await firestore.collection("users").where("email", "==", detected.normalized).limit(3).get();
        const activeDoc = usersSnap.docs.find((d) => d.data()?.status !== "deleted");
        if (activeDoc) {
          resolvedUid = String(activeDoc.data()?.uid || activeDoc.id).trim();
          prefetchedUserData = activeDoc.data() || null;
        }
      }
    } else if (detected.kind === "username") {
      const lowerHandle = detected.normalized.toLowerCase();
      const unameSnap = await firestore.collection("usernameRegistry").doc(lowerHandle).get().catch(() => null);
      if (unameSnap?.exists && unameSnap.data()?.status === "active" && unameSnap.data()?.uid) {
        resolvedUid = String(unameSnap.data()!.uid).trim();
      }
      if (!resolvedUid) {
        const byUname = await firestore.collection("users").where("username", "==", lowerHandle).limit(3).get().catch(() => null);
        const activeUname = byUname?.docs.find((d) => d.data()?.status !== "deleted");
        if (activeUname) {
          resolvedUid = String(activeUname.data()?.uid || activeUname.id).trim();
          prefetchedUserData = activeUname.data() || null;
        }
      }
      const candidates = Array.from(
        new Set([detected.normalized, lowerHandle, detected.normalized.toUpperCase()])
      );
      if (!resolvedUid) {
        for (const candidate of candidates) {
          const regSnap = await firestore.collection("accountUidRegistry").doc(candidate).get();
          if (regSnap.exists && regSnap.data()?.status !== "deleted") {
            resolvedUid = String(regSnap.data()?.firebaseUid || regSnap.data()?.uid || candidate).trim();
            break;
          }
        }
      }
      if (!resolvedUid) {
        const usersSnap = await firestore
          .collection("users")
          .where("accountUid", "in", candidates.slice(0, 10))
          .limit(3)
          .get();
        const activeDoc = usersSnap.docs.find((d) => d.data()?.status !== "deleted");
        if (activeDoc) {
          resolvedUid = String(activeDoc.data()?.uid || activeDoc.id).trim();
          prefetchedUserData = activeDoc.data() || null;
        }
      }
      if (!resolvedUid) {
        const directSnap = await firestore.collection("users").doc(detected.normalized).get();
        if (directSnap.exists && directSnap.data()?.status !== "deleted") {
          resolvedUid = String(directSnap.data()?.uid || detected.normalized).trim();
          prefetchedUserData = directSnap.data() || null;
        }
      }
    }

    if (!resolvedUid) {
      sendJson(res, { success: false, error: GENERIC_AUTH_FAILURE_MSG }, 401);
      return;
    }

    // 2. Enforce durable 15-minute IP-bucketed lockout if >= 5 wrong passwords in last 15m
    const lockOpts = { ip: clientIp, identifier: detected.normalized };
    const lockCheck = await checkLoginLockout(throttleStore, resolvedUid, Date.now(), lockOpts);
    if (lockCheck.locked) {
      const blocked = formatBlockedAccountMessage("locked", { retryAfterSec: lockCheck.retryAfterSec });
      res.setHeader("Retry-After", String(lockCheck.retryAfterSec));
      sendJson(
        res,
        {
          success: false,
          error: blocked.message,
          title: blocked.title,
          code: "ACCOUNT_LOCKED",
          retryAfter: lockCheck.retryAfterSec,
        },
        423
      );
      return;
    }

    let userData =
      prefetchedUserData ||
      (await firestore
        .collection("users")
        .doc(resolvedUid)
        .get()
        .then((s) => (s.exists ? s.data() || {} : null)));

    let authRecord: { email?: string; disabled?: boolean; emailVerified?: boolean } | null = null;
    try {
      const rec = await adminAuth.getUser(resolvedUid);
      authRecord = { email: rec.email, disabled: rec.disabled, emailVerified: rec.emailVerified };
    } catch {
      authRecord = null;
    }

    let authEmail = String(authRecord?.email || userData?.email || "")
      .trim()
      .toLowerCase();

    // 3. Inline auto-unsuspend if suspension duration already expired
    const currentStatus = String(userData?.status || "active").toLowerCase();
    if (currentStatus === "suspended" && userData?.suspendedUntil) {
      const expMs = Date.parse(String(userData.suspendedUntil));
      if (Number.isFinite(expMs) && expMs <= Date.now()) {
        const autoNow = Date.now();
        const nowIso = new Date(autoNow).toISOString();
        const autoDecisionId = `AUTO-${autoNow.toString(36).toUpperCase()}`;
        await adminAuth.updateUser(resolvedUid, { disabled: false }).catch(() => {});
        await firestore
          .collection("users")
          .doc(resolvedUid)
          .set(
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
            { merge: true }
          )
          .catch(() => {});
        await clearLoginLockout(throttleStore, resolvedUid, lockOpts);
        if (authRecord) authRecord.disabled = false;
        userData = {
          ...(userData || {}),
          status: "active",
          active: true,
          suspended: false,
          banned: false,
          suspendedUntil: null,
          moderationReason: null,
          violatedPolicy: null,
          suspensionDuration: null,
          decisionId: autoDecisionId,
        };
        if (authEmail) {
          const origin = process.env.APP_URL || process.env.VITE_APP_URL || "http://localhost:3000";
          await dispatchManagedTemplateEmail({
            store: mailStore,
            env: process.env as any,
            key: "react",
            event: "reactivation",
            to: authEmail,
            uid: resolvedUid,
            actorUid: "system_expiry",
            userData,
            user: {
              fullName: userData?.displayName || "LinkCloud Member",
              accountUid: userData?.accountUid || resolvedUid,
              username: userData?.username || "",
              email: authEmail,
              phone: userData?.phone || "",
              createdAt: userData?.createdAt,
            },
            extra: { decisionId: autoDecisionId },
            appUrl: origin,
            idempotencyKey: `react:${resolvedUid}:${Math.floor(autoNow / MS_PER_MINUTE)}`,
          }).catch(() => {});
        }
      }
    }

    if (!authEmail) {
      sendJson(res, { success: false, error: GENERIC_AUTH_FAILURE_MSG }, 401);
      return;
    }

    // 4. Verify password using Firebase Authentication Identity Toolkit REST API
    const signInRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(webApiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: authEmail,
          password,
          returnSecureToken: false,
        }),
      }
    );

    const effectiveStatus = String(userData?.status || "active").toLowerCase();

    if (!signInRes.ok) {
      const errData: any = await signInRes.json().catch(() => ({}));
      const errMsg = String(errData?.error?.message || "");
      if (errMsg.includes("USER_DISABLED")) {
        if (effectiveStatus === "banned" || userData?.banned === true) {
          const blocked = formatBlockedAccountMessage("banned", {
            decisionId: userData?.decisionId || null,
            appealReference: userData?.appealReference || null,
          });
          sendJson(
            res,
            {
              success: false,
              error: blocked.message,
              title: blocked.title,
              code: "ACCOUNT_BANNED",
              reason: userData?.banReason || userData?.moderationReason || "Policy violation",
              decisionId: userData?.decisionId || null,
              appealReference: userData?.appealReference || null,
            },
            403
          );
          return;
        }
        if (effectiveStatus === "suspended" || userData?.suspended === true) {
          const reason = userData?.suspensionReason || userData?.moderationReason || "Temporary moderation hold";
          const blocked = formatBlockedAccountMessage("suspended", {
            suspendedUntil: userData?.suspendedUntil || null,
            suspensionDuration: userData?.suspensionDuration || null,
            reason,
          });
          sendJson(
            res,
            {
              success: false,
              error: blocked.message,
              title: blocked.title,
              code: "ACCOUNT_SUSPENDED",
              reason,
              suspendedUntil: userData?.suspendedUntil || null,
              suspensionDuration: userData?.suspensionDuration || null,
            },
            403
          );
          return;
        }
        sendJson(res, { success: false, error: GENERIC_AUTH_FAILURE_MSG }, 401);
        return;
      }
      if (errMsg.includes("TOO_MANY_ATTEMPTS_TRY_LATER")) {
        sendJson(res, { success: false, error: "Too many login attempts. Please try again later." }, 429);
        return;
      }

      const failRes = await recordLoginFailure(throttleStore, resolvedUid, Date.now(), lockOpts);
      if (failRes.locked) {
        const blocked = formatBlockedAccountMessage("locked", { retryAfterSec: failRes.retryAfterSec });
        res.setHeader("Retry-After", String(failRes.retryAfterSec));
        sendJson(
          res,
          {
            success: false,
            error: blocked.message,
            title: blocked.title,
            code: "ACCOUNT_LOCKED",
            retryAfter: failRes.retryAfterSec,
          },
          423
        );
        return;
      }
      sendJson(res, { success: false, error: GENERIC_AUTH_FAILURE_MSG }, 401);
      return;
    }

    // 5. Enforce account status after password succeeds
    if (effectiveStatus === "deleted") {
      const blocked = formatBlockedAccountMessage("deleted");
      sendJson(res, { success: false, error: blocked.message, title: blocked.title, code: "ACCOUNT_DELETED" }, 403);
      return;
    }
    if (effectiveStatus === "banned" || userData?.banned === true) {
      const blocked = formatBlockedAccountMessage("banned", {
        decisionId: userData?.decisionId || null,
        appealReference: userData?.appealReference || null,
      });
      sendJson(
        res,
        {
          success: false,
          error: blocked.message,
          title: blocked.title,
          code: "ACCOUNT_BANNED",
          reason: userData?.banReason || userData?.moderationReason || "Policy violation",
          decisionId: userData?.decisionId || null,
          appealReference: userData?.appealReference || null,
        },
        403
      );
      return;
    }
    if (effectiveStatus === "suspended" || userData?.suspended === true || authRecord?.disabled === true) {
      const reason = userData?.suspensionReason || userData?.moderationReason || "Temporary moderation hold";
      const blocked = formatBlockedAccountMessage("suspended", {
        suspendedUntil: userData?.suspendedUntil || null,
        suspensionDuration: userData?.suspensionDuration || null,
        reason,
      });
      sendJson(
        res,
        {
          success: false,
          error: blocked.message,
          title: blocked.title,
          code: "ACCOUNT_SUSPENDED",
          reason,
          suspendedUntil: userData?.suspendedUntil || null,
          suspensionDuration: userData?.suspensionDuration || null,
        },
        403
      );
      return;
    }

    // Require email verification for email/password signups when pending_verification
    const isAuthEmailVerified = authRecord?.emailVerified === true;
    const isFirestoreVerified = userData?.emailVerified === true || userData?.phoneVerified === true;
    if (!isAuthEmailVerified && !isFirestoreVerified && effectiveStatus === "pending_verification") {
      sendJson(
        res,
        {
          success: false,
          error: "Your email address is not verified yet. Check your Gmail inbox for the verification link.",
          code: "EMAIL_UNVERIFIED",
        },
        403
      );
      return;
    }

    // 6. Enforce portal role isolation
    const wmSnap = await firestore.collection("webmaster").doc(resolvedUid).get();
    const isWebmaster = Boolean(
      isConfiguredServerWebmasterUid(resolvedUid, process.env) ||
        userData?.role === "webmaster" ||
        (wmSnap.exists && wmSnap.data()?.active !== false)
    );

    if (portal === "webmaster" && !isWebmaster) {
      sendJson(res, { success: false, error: "This account is not authorized to access the Webmaster Portal." }, 403);
      return;
    }
    if (portal === "user" && isWebmaster) {
      sendJson(res, { success: false, error: "This is a Webmaster account. Please sign in from the Webmaster Login page." }, 403);
      return;
    }

    if (portal === "user" && !isWebmaster) {
      const siteSnap = await firestore.doc("settings/site").get();
      const siteData = siteSnap.exists ? siteSnap.data() : null;
      if (siteData && siteData.emailLoginEnabled === false) {
        sendJson(
          res,
          {
            success: false,
            error: "Password sign-in is currently disabled by the webmaster.",
            code: "AUTH_METHOD_DISABLED",
          },
          403
        );
        return;
      }
    }

    await clearLoginLockout(throttleStore, resolvedUid, lockOpts);

    let resolvedUsername = typeof userData?.username === "string" ? userData.username.trim().toLowerCase() : "";
    if (!resolvedUsername && userData) {
      const ensured = await ensureUserUsername(createNodeUsernameStore(app), resolvedUid, userData).catch(() => null);
      if (ensured?.username) resolvedUsername = ensured.username;
    }

    const customToken = await adminAuth.createCustomToken(resolvedUid, {
      accountUid: userData?.accountUid || resolvedUid,
      role: isWebmaster ? "webmaster" : "user",
    });

    sendJson(res, {
      success: true,
      customToken,
      uid: resolvedUid,
      accountUid: userData?.accountUid || resolvedUid,
      username: resolvedUsername || undefined,
    });
  } catch (err: any) {
    const msg = String(err?.message ?? "");
    const code = Number(err?.code);
    const isTransient =
      code === 8 ||
      code === 14 ||
      code === 4 ||
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("DEADLINE_EXCEEDED");
    console.error("[Auth API] Identifier password login error:", msg || "unexpected");
    sendJson(
      res,
      {
        success: false,
        error: isTransient
          ? "Authentication service is temporarily busy. Please try again in a moment."
          : "Unable to process login request. Please try again.",
      },
      isTransient ? 503 : 500
    );
  }
}

export async function handleAuthDeleteAccount(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405);
    return;
  }

  const authHeader = String(req.headers.authorization || "");
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken) {
    sendJson(res, { success: false, error: "Authentication required." }, 401);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { success: false, error: "Account deletion service is temporarily unavailable." }, 503);
    return;
  }

  const adminAuth = getAuth(app);
  const firestore = getFirestore(app);

  let decoded: { uid: string; email?: string };
  try {
    decoded = await adminAuth.verifyIdToken(idToken);
  } catch {
    sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401);
    return;
  }

  const uid = decoded.uid;

  try {
    const [wmSnap, userSnap] = await Promise.all([
      firestore.collection("webmaster").doc(uid).get(),
      firestore.collection("users").doc(uid).get(),
    ]);
    const userData = userSnap.exists ? userSnap.data() || {} : null;

    if (
      isConfiguredServerWebmasterUid(uid, process.env) ||
      userData?.role === "webmaster" ||
      (wmSnap.exists && wmSnap.data()?.active !== false)
    ) {
      sendJson(res, { success: false, error: "Security Protection: Webmaster accounts cannot be self-deleted." }, 403);
      return;
    }

    const email = String(userData?.email || decoded.email || "").trim().toLowerCase();
    const canonicalEmail = canonicalGmailKey(email);
    const phone = String(userData?.phone || "").trim();
    const accountUid = userData?.accountUid || uid;
    const nowIso = new Date().toISOString();

    const batch = firestore.batch();

    // 1. Anonymize groups submitted by user (consult both collections for legacy + new docs)
    const [groupsSnap, ownershipSnap] = await Promise.all([
      firestore.collection("groups").where("submittedBy", "==", uid).get(),
      firestore.collection("groupOwnership").where("submittedBy", "==", uid).get(),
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
          updatedAt: FieldValue.serverTimestamp(),
        };
        for (const key of GROUP_OWNERSHIP_FIELD_KEYS) {
          updatePayload[key] = FieldValue.delete();
        }
        batch.update(gRef, updatePayload);
      }
      batch.delete(firestore.collection("groupOwnership").doc(gId));
    }

    // 2. Delete favorites, notifications, mark deletionRequests completed, complaints/contacts by email, subcollections
    const [favsSnap, notifSnap, delReqsSnap] = await Promise.all([
      firestore.collection("favorites").where("userId", "==", uid).get(),
      firestore.collection("notifications").where("userId", "==", uid).get(),
      firestore.collection("deletionRequests").where("uid", "==", uid).get(),
    ]);
    favsSnap.docs.forEach((d) => batch.delete(d.ref));
    notifSnap.docs.forEach((d) => batch.delete(d.ref));
    delReqsSnap.docs.forEach((d) =>
      batch.set(d.ref, { status: "completed", completedAt: nowIso, updatedAt: nowIso }, { merge: true })
    );

    if (email) {
      const [compsSnap, contsSnap] = await Promise.all([
        firestore.collection("complaints").where("email", "==", email).get(),
        firestore.collection("contacts").where("email", "==", email).get(),
      ]);
      compsSnap.docs.forEach((d) => batch.delete(d.ref));
      contsSnap.docs.forEach((d) => batch.delete(d.ref));
    }

    for (const sub of ["emailChanges", "email_history"]) {
      const subSnap = await firestore.collection("users").doc(uid).collection(sub).get();
      subSnap.docs.forEach((d) => batch.delete(d.ref));
    }

    // 3. Registry & tombstone
    if (accountUid) {
      batch.set(
        firestore.collection("accountUidRegistry").doc(accountUid),
        {
          accountUid,
          firebaseUid: uid,
          status: "deleted",
          deletedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    }

    batch.set(
      firestore.collection("deletedAccounts").doc(accountUid),
      {
        accountUid,
        status: "permanently_deleted",
        deletedAt: FieldValue.serverTimestamp(),
        deletedBy: uid,
        deletedByEmail: maskEmailAddress(email),
        reason: "Self Direct Permanent Deletion",
        deletionType: "direct_user_delete",
        reRegistrationAllowed: true,
      },
      { merge: true }
    );

    // 4. Clean up identity indexes server-side (canonical + exact + mobile variations)
    for (const ek of Array.from(new Set([email, canonicalEmail].filter(Boolean)))) {
      batch.delete(firestore.collection("emailIndex").doc(ek));
    }
    if (phone) {
      const norm = normalizeIndianMobileNumber(phone);
      const keys = norm.valid ? norm.variations : [phone];
      for (const k of Array.from(new Set([phone, ...keys]))) {
        batch.delete(firestore.collection("mobileIndex").doc(k));
      }
    }

    if (typeof userData?.username === "string" && userData.username.trim()) {
      batch.delete(firestore.collection("usernameRegistry").doc(userData.username.trim().toLowerCase()));
    }
    batch.delete(firestore.collection("pendingRegistrations").doc(uid));
    batch.delete(firestore.collection("authThrottle").doc(`lock_${uid}`));
    batch.delete(firestore.collection("users").doc(uid));

    batch.set(firestore.collection("audit_logs").doc(), {
      action: "USER_SELF_DELETED",
      targetUid: uid,
      actorUid: uid,
      details: { accountUid, emailMasked: maskEmailAddress(email) },
      createdAt: nowIso,
      timestamp: nowIso,
    });

    await batch.commit();
    await clearLoginLockout(createNodeThrottleStore(firestore), uid).catch(() => {});

    const selfAvatar =
      (typeof userData?.avatarPublicId === "string" && userData.avatarPublicId) ||
      (typeof userData?.photoURL === "string" && userData.photoURL) ||
      "";
    if (selfAvatar) {
      await destroyCloudinaryPublicIdServer({ publicIdOrUrl: selfAvatar, env: process.env as any }).catch(() => {});
    }

    try {
      await adminAuth.deleteUser(uid);
    } catch (authErr: any) {
      console.warn("[Auth API] Self-delete Firebase Auth user cleanup notice:", authErr?.message);
    }

    // 5. Single "del" confirmation email after Auth & Firestore purge succeed
    if (email && email.includes("@")) {
      const origin = process.env.APP_URL || process.env.VITE_APP_URL || "http://localhost:3000";
      await dispatchManagedTemplateEmail({
        store: createNodeMailStore(firestore),
        env: process.env as any,
        key: "del",
        event: "account_deleted",
        to: email,
        uid,
        actorUid: uid,
        actorEmail: email,
        userData,
        user: {
          fullName: userData?.displayName || "Former Member",
          accountUid,
          username: userData?.username || "",
          email,
          phone,
          createdAt: userData?.createdAt,
        },
        extra: { reason: "Self-initiated permanent account deletion" },
        appUrl: origin,
        idempotencyKey: `del:${uid}`,
      }).catch(() => {});
    }

    sendJson(res, { success: true });
  } catch (err: any) {
    const msg = String(err?.message ?? "");
    const code = Number(err?.code);
    const isTransient =
      code === 8 ||
      code === 14 ||
      code === 4 ||
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("Quota exceeded") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("DEADLINE_EXCEEDED");
    console.error("[Auth API] Self-delete error:", msg || "unexpected");
    sendJson(
      res,
      {
        success: false,
        error: isTransient
          ? "Account deletion service is temporarily busy. Please try again in a moment."
          : "Failed to delete account. Please try again.",
      },
      isTransient ? 503 : 500
    );
  }
}

export async function handleProfileSyncPhoneRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405);
    return;
  }

  const authHeader = String(req.headers.authorization || "");
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken) {
    sendJson(res, { success: false, error: "Authentication required." }, 401);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { success: false, error: "Phone sync service is temporarily unavailable." }, 503);
    return;
  }

  const adminAuth = getAuth(app);
  const firestore = getFirestore(app);

  let decoded: { uid: string; email?: string; phone_number?: string };
  try {
    decoded = (await adminAuth.verifyIdToken(idToken)) as any;
  } catch {
    sendJson(res, { success: false, error: "Invalid or expired session token." }, 401);
    return;
  }

  const uid = decoded.uid;
  const body = await parseBody(req);
  const rawPhone = typeof body.phone === "string" ? body.phone.trim() : "";
  const norm = normalizeIndianMobileNumber(rawPhone);
  if (!norm.valid) {
    sendJson(res, { success: false, error: "Please enter a valid 10-digit Indian mobile number." }, 400);
    return;
  }

  try {
    const userRef = firestore.collection("users").doc(uid);
    const userSnap = await userRef.get();
    if (!userSnap.exists) {
      sendJson(res, { success: false, error: "User profile was not found." }, 404);
      return;
    }

    const userData = userSnap.data() || {};
    const existingStatus = String(userData.status || "active").toLowerCase();
    if (
      existingStatus === "suspended" ||
      existingStatus === "banned" ||
      existingStatus === "deleted" ||
      userData.suspended === true ||
      userData.banned === true
    ) {
      sendJson(res, { success: false, error: "Restricted accounts cannot modify profile contact details." }, 403);
      return;
    }

    const wmSnap = await firestore.collection("webmaster").doc(uid).get();
    const isWebmaster = Boolean(
      isConfiguredServerWebmasterUid(uid, process.env) ||
        userData.role === "webmaster" ||
        (wmSnap.exists && wmSnap.data()?.active !== false)
    );

    if (!isWebmaster) {
      const siteSnap = await firestore.doc("settings/site").get().catch(() => null);
      const siteSettings = siteSnap?.exists ? siteSnap.data() : null;
      if (siteSettings?.maintenanceMode === true) {
        sendJson(
          res,
          { success: false, error: "LinkCloud is currently under maintenance. Please try again shortly.", code: "MAINTENANCE_MODE" },
          503,
          req
        );
        return;
      }
      if (siteSettings && siteSettings.profileEditingEnabled === false) {
        sendJson(
          res,
          { success: false, error: "Profile editing is currently disabled by the webmaster.", code: "PROFILE_EDITING_DISABLED" },
          403,
          req
        );
        return;
      }
    }

    const tokenPhoneRaw = typeof decoded.phone_number === "string" ? decoded.phone_number.trim() : "";
    const tokenNorm = tokenPhoneRaw ? normalizeIndianMobileNumber(tokenPhoneRaw) : null;
    const tokenProvesPhone = Boolean(tokenNorm?.valid && tokenNorm.canonical === norm.canonical);

    // AUTH-01: Mobile number changes strictly require OTP verification unless executed by Webmaster
    if (!tokenProvesPhone && !isWebmaster) {
      sendJson(
        res,
        {
          success: false,
          error: "Mobile number changes require SMS OTP verification.",
          code: "MOBILE_OTP_REQUIRED",
        },
        403
      );
      return;
    }

    if (!isWebmaster) {
      const mchgRate = await checkAndConsumeHourlyRate(createNodeThrottleStore(firestore), "mchg", uid, {
        cooldownMs: RESEND_COOLDOWN_MS,
      });
      if (!mchgRate.allowed) {
        res.setHeader("Retry-After", String(mchgRate.remainingSec));
        sendJson(
          res,
          {
            success: false,
            error: mchgRate.error || "Too many mobile number changes in the past hour. Please try again later.",
            retryAfter: mchgRate.remainingSec,
          },
          429
        );
        return;
      }
    }

    const bannedPhoneSnap = await firestore.collection("bannedPhones").doc(norm.canonical).get();
    if (bannedPhoneSnap.exists) {
      sendJson(res, { success: false, error: "This mobile number is restricted and cannot be linked." }, 403);
      return;
    }

    for (const variation of norm.variations) {
      const idxSnap = await firestore.collection("mobileIndex").doc(variation).get();
      if (idxSnap.exists) {
        const idxUid = String(idxSnap.data()?.uid || "");
        if (idxUid && idxUid !== uid && idxSnap.data()?.status !== "deleted") {
          sendJson(res, { success: false, error: "This mobile number is already registered with another LinkCloud account." }, 409);
          return;
        }
      }
    }

    const nowIso = new Date().toISOString();
    const prevPhone = typeof userData.phone === "string" ? userData.phone.trim() : "";
    const prevNorm = prevPhone ? normalizeIndianMobileNumber(prevPhone) : null;
    const oldKeys = new Set<string>();
    if (prevPhone) oldKeys.add(prevPhone);
    if (prevNorm?.valid) {
      for (const v of prevNorm.variations) oldKeys.add(v);
    }

    const batch = firestore.batch();
    for (const oldKey of oldKeys) {
      if (oldKey && oldKey !== norm.canonical) {
        const oldIdxSnap = await firestore.collection("mobileIndex").doc(oldKey).get();
        if (oldIdxSnap.exists) {
          const oldOwner = String(oldIdxSnap.data()?.uid || "");
          if (!oldOwner || oldOwner === uid) {
            batch.delete(oldIdxSnap.ref);
          }
        }
      }
    }

    batch.set(
      firestore.collection("mobileIndex").doc(norm.canonical),
      {
        uid,
        phone: norm.canonical,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    const phoneChanged = !prevNorm?.valid || prevNorm.canonical !== norm.canonical;
    const nextPhoneVerified = tokenProvesPhone ? true : phoneChanged ? false : Boolean(userData.phoneVerified);
    const nextStatus =
      existingStatus === "pending_verification" && nextPhoneVerified ? "active" : userData.status || "active";

    batch.set(
      userRef,
      {
        phone: norm.canonical,
        phoneVerified: nextPhoneVerified,
        status: nextStatus,
        updatedAt: nowIso,
      },
      { merge: true }
    );

    if (nextPhoneVerified && userData.emailVerified === true) {
      batch.delete(firestore.collection("pendingRegistrations").doc(uid));
    }

    await batch.commit();

    const targetEmail = String(userData.email || decoded.email || "").trim().toLowerCase();
    if (phoneChanged && targetEmail && targetEmail.includes("@")) {
      const origin = process.env.APP_URL || process.env.VITE_APP_URL || "http://localhost:3000";
      await dispatchManagedTemplateEmail({
        store: createNodeMailStore(firestore),
        env: process.env as any,
        key: "mobile",
        event: "mobile_changed_notice",
        to: targetEmail,
        uid,
        actorUid: uid,
        actorEmail: targetEmail,
        userData,
        user: {
          fullName: userData.displayName || "LinkCloud Member",
          accountUid: userData.accountUid || uid,
          username: userData.username || "",
          email: targetEmail,
          phone: norm.canonical,
          createdAt: userData.createdAt,
        },
        extra: {
          newMobile: norm.canonical,
          oldMobile: prevNorm?.canonical || prevPhone || "",
        },
        appUrl: origin,
        idempotencyKey: `mobile:${uid}:${norm.canonical}:${Math.floor(Date.now() / MS_PER_MINUTE)}`,
      }).catch(() => {});

      await firestore.collection("notifications").add({
        userId: uid,
        title: "Mobile Number Verified & Updated",
        message: `Your verified mobile number has been updated to ${norm.canonical}.`,
        type: "system",
        read: false,
        createdAt: nowIso,
      }).catch(() => {});

      await firestore.collection("audit_logs").add({
        action: "MOBILE_NUMBER_UPDATED",
        targetUid: uid,
        actorUid: uid,
        details: {
          emailMasked: maskEmailAddress(targetEmail),
          otpVerified: tokenProvesPhone,
        },
        createdAt: nowIso,
        timestamp: nowIso,
      }).catch(() => {});
    }

    sendJson(res, {
      success: true,
      phone: norm.canonical,
      phoneVerified: nextPhoneVerified,
    });
  } catch (err: any) {
    const errMsg = String(err?.message ?? "");
    console.error("[Auth API] Phone sync error:", errMsg || "unexpected");
    sendJson(res, { success: false, error: "Failed to synchronize mobile number. Please try again." }, 500);
  }
}

export async function handleAuthRecoverUsername(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }

  const body = await parseBody(req);
  const rawInput =
    typeof body.identifier === "string" && body.identifier.trim()
      ? body.identifier.trim()
      : typeof body.email === "string" && body.email.trim()
      ? body.email.trim()
      : typeof body.gmail === "string" && body.gmail.trim()
      ? body.gmail.trim()
      : typeof body.phone === "string" && body.phone.trim()
      ? body.phone.trim()
      : "";

  const isEmailAttempt = rawInput.includes("@");
  const gmailCheck = isEmailAttempt ? validateStrictGmail(rawInput) : null;
  const phoneNorm = !isEmailAttempt ? normalizeIndianMobileNumber(rawInput) : null;

  if ((isEmailAttempt && !gmailCheck?.valid) || (!isEmailAttempt && !phoneNorm?.valid)) {
    sendJson(res, { error: "Please enter a valid @gmail.com address or 10-digit +91 mobile number." }, 400, req);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Recovery service unavailable." }, 503, req);
    return;
  }

  const clientIp =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    "local";
  const identifierKey = gmailCheck?.valid ? gmailCheck.canonicalKey : phoneNorm!.canonical;
  const firestore = getFirestore(app);
  const throttleStore = createNodeThrottleStore(firestore);
  const mailStore = createNodeMailStore(firestore);

  try {
    const rate = await checkAndConsumeDualHourlyRate(throttleStore, "fu", identifierKey, clientIp, {
      cooldownMs: RESEND_COOLDOWN_MS,
    });
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.remainingSec));
      sendJson(
        res,
        {
          error: rate.error || `Please wait ${rate.remainingSec} seconds before requesting again.`,
          retryAfter: rate.remainingSec,
          reason: rate.reason,
        },
        429,
        req
      );
      return;
    }

    let resolvedUid = "";
    let userData: Record<string, any> | null = null;
    if (gmailCheck?.valid) {
      const exactSnap = await firestore.collection("emailIndex").doc(gmailCheck.cleanEmail).get();
      if (exactSnap.exists && exactSnap.data()?.uid && exactSnap.data()?.status !== "deleted") {
        resolvedUid = String(exactSnap.data()!.uid).trim();
      }
      if (!resolvedUid && gmailCheck.canonicalKey !== gmailCheck.cleanEmail) {
        const canonSnap = await firestore.collection("emailIndex").doc(gmailCheck.canonicalKey).get();
        if (canonSnap.exists && canonSnap.data()?.uid && canonSnap.data()?.status !== "deleted") {
          resolvedUid = String(canonSnap.data()!.uid).trim();
        }
      }
      if (!resolvedUid) {
        const usersSnap = await firestore.collection("users").where("email", "==", gmailCheck.cleanEmail).limit(3).get();
        const active = usersSnap.docs.find((d) => d.data()?.status !== "deleted");
        if (active) {
          resolvedUid = String(active.data()?.uid || active.id).trim();
          userData = active.data() || null;
        }
      }
    } else if (phoneNorm?.valid) {
      for (const variation of phoneNorm.variations) {
        const snap = await firestore.collection("mobileIndex").doc(variation).get();
        if (snap.exists && snap.data()?.uid && snap.data()?.status !== "deleted") {
          resolvedUid = String(snap.data()!.uid).trim();
          break;
        }
      }
      if (!resolvedUid) {
        const usersSnap = await firestore.collection("users").where("phone", "in", phoneNorm.variations).limit(3).get();
        const active = usersSnap.docs.find((d) => d.data()?.status !== "deleted");
        if (active) {
          resolvedUid = String(active.data()?.uid || active.id).trim();
          userData = active.data() || null;
        }
      }
    }

    if (resolvedUid) {
      if (!userData) {
        const userSnap = await firestore.collection("users").doc(resolvedUid).get();
        userData = userSnap.exists ? userSnap.data() || {} : null;
      }
      const status = String(userData?.status || "").toLowerCase();
      const isEligible = Boolean(
        userData &&
          status === "active" &&
          userData.emailVerified === true &&
          userData.suspended !== true &&
          userData.banned !== true
      );
      if (isEligible && userData) {
        let resolvedUsername = typeof userData.username === "string" ? userData.username.trim().toLowerCase() : "";
        if (!resolvedUsername) {
          const ensured = await ensureUserUsername(createNodeUsernameStore(app), resolvedUid, userData).catch(() => null);
          if (ensured?.username) resolvedUsername = ensured.username;
        }
        const accountUid = String(userData.accountUid || userData.uid || resolvedUid).trim();
        const targetEmail = String(userData.email || gmailCheck?.cleanEmail || "").trim().toLowerCase();
        if (targetEmail && targetEmail.includes("@")) {
          const origin = process.env.APP_URL || process.env.VITE_APP_URL || DEFAULT_APP_URL;
          const minuteBucket = Math.floor(Date.now() / RESEND_COOLDOWN_MS);
          await dispatchManagedTemplateEmail({
            store: mailStore,
            env: process.env as any,
            key: "username",
            event: "username_recovery",
            to: targetEmail,
            uid: resolvedUid,
            actorUid: "system",
            userData,
            user: {
              fullName: userData.displayName || "LinkCloud Member",
              accountUid,
              username: resolvedUsername,
              email: targetEmail,
              phone: userData.phone || "",
              createdAt: userData.createdAt,
            },
            extra: { maskMobile: true },
            appUrl: origin,
            idempotencyKey: `fu:${canonicalGmailKey(targetEmail)}:${minuteBucket}`,
          }).catch(() => {});

          const nowIso = new Date().toISOString();
          await firestore.collection("audit_logs").add({
            action: "USERNAME_RECOVERY_SENT",
            targetUid: resolvedUid,
            actorUid: "system",
            details: { emailMasked: maskEmailAddress(targetEmail), via: gmailCheck?.valid ? "email" : "mobile" },
            createdAt: nowIso,
            timestamp: nowIso,
          }).catch(() => {});
        }
      }
    }

    sendJson(
      res,
      {
        success: true,
        nextAllowedAt: rate.nextAllowedAt || Date.now() + RESEND_COOLDOWN_MS,
        message: "If a verified, active LinkCloud account matches those details, your sign-in details have been emailed.",
      },
      200,
      req
    );
  } catch (err: any) {
    console.error("[Auth API] Recover username error:", err?.code || err?.name || "unexpected");
    sendJson(res, { error: "Unable to process recovery request right now." }, 500, req);
  }
}

export async function handleAuthSecurityEvent(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Security event service unavailable." }, 503, req);
    return;
  }

  const body = await parseBody(req);
  const action = String(body.action || "").trim();
  const origin = process.env.APP_URL || process.env.VITE_APP_URL || DEFAULT_APP_URL;
  const firestore = getFirestore(app);
  const throttleStore = createNodeThrottleStore(firestore);
  const mailStore = createNodeMailStore(firestore);
  const clientIp =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    "local";

  if (action === "reset_rate_check") {
    const rawEmail = typeof body.email === "string" ? body.email : "";
    const gmailCheck = validateStrictGmail(rawEmail);
    if (!gmailCheck.valid) {
      sendJson(res, { error: gmailCheck.error || "Please enter a valid @gmail.com address." }, 400, req);
      return;
    }

    const rate = await checkAndConsumeDualHourlyRate(throttleStore, "rst", gmailCheck.canonicalKey, clientIp, {
      cooldownMs: RESEND_COOLDOWN_MS,
    });
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.remainingSec));
      sendJson(
        res,
        {
          error: rate.error || `Please wait ${rate.remainingSec} seconds before requesting another reset link.`,
          retryAfter: rate.remainingSec,
        },
        429,
        req
      );
      return;
    }

    sendJson(res, { success: true, nextAllowedAt: rate.nextAllowedAt || Date.now() + RESEND_COOLDOWN_MS }, 200, req);
    return;
  }

  const authHeader = String(req.headers.authorization || "");
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken || idToken.split(".").length !== 3) {
    sendJson(res, { error: "Authentication required." }, 401, req);
    return;
  }

  const adminAuth = getAuth(app);
  let decoded: { uid: string; email?: string; email_verified?: boolean };
  try {
    decoded = (await adminAuth.verifyIdToken(idToken)) as any;
  } catch {
    sendJson(res, { error: "Invalid or expired session token." }, 401, req);
    return;
  }

  const uid = decoded.uid;
  const nowIso = new Date().toISOString();

  try {
    const userSnap = await firestore.collection("users").doc(uid).get();
    const userData = userSnap.exists ? userSnap.data() || {} : null;
    const targetEmail = String(userData?.email || decoded.email || "").trim().toLowerCase();

    if (action === "verify_rate_check") {
      const rate = await checkAndConsumeDualHourlyRate(throttleStore, "vrf", uid, clientIp, {
        cooldownMs: RESEND_COOLDOWN_MS,
      });
      if (!rate.allowed) {
        res.setHeader("Retry-After", String(rate.remainingSec));
        sendJson(
          res,
          {
            error: rate.error || `Please wait ${rate.remainingSec} seconds before requesting another verification link.`,
            retryAfter: rate.remainingSec,
            reason: rate.reason,
          },
          429,
          req
        );
        return;
      }
      sendJson(res, { success: true, nextAllowedAt: rate.nextAllowedAt || Date.now() + RESEND_COOLDOWN_MS }, 200, req);
      return;
    }

    if (action === "check_suspension") {
      const curStatus = String(userData?.status || "active").toLowerCase();
      if (curStatus === "suspended" && userData?.suspendedUntil) {
        const expMs = Date.parse(String(userData.suspendedUntil));
        if (Number.isFinite(expMs) && expMs <= Date.now()) {
          await adminAuth.updateUser(uid, { disabled: false }).catch(() => {});
          await firestore.collection("users").doc(uid).set(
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
              activatedAt: nowIso,
              activatedBy: "system_expiry",
              updatedAt: nowIso,
            },
            { merge: true }
          ).catch(() => {});
          await clearLoginLockout(throttleStore, uid);
          const autoDecisionId = `AUTO-${userData.decisionId || uid} (automatic review at the end of the suspension period)`;
          if (targetEmail && targetEmail.includes("@")) {
            await dispatchManagedTemplateEmail({
              store: mailStore,
              env: process.env as any,
              key: "react",
              event: "reactivation",
              to: targetEmail,
              uid,
              actorUid: "system_expiry",
              userData,
              user: {
                fullName: userData?.displayName || "LinkCloud Member",
                accountUid: userData?.accountUid || uid,
                username: userData?.username || "",
                email: targetEmail,
                phone: userData?.phone || "",
                createdAt: userData?.createdAt,
              },
              extra: { decisionId: autoDecisionId },
              appUrl: origin,
              idempotencyKey: `react:${uid}:${Math.floor(Date.now() / MS_PER_MINUTE)}`,
            }).catch(() => {});
          }
          sendJson(res, { success: true, reactivated: true, status: "active" }, 200, req);
          return;
        }
      }
      sendJson(res, { success: true, reactivated: false, status: curStatus }, 200, req);
      return;
    }

    if (action === "registration_verified") {
      let emailVerified = decoded.email_verified === true || userData?.emailVerified === true;
      if (!emailVerified) {
        const authRec = await adminAuth.getUser(uid).catch(() => null);
        emailVerified = authRec?.emailVerified === true;
      }
      if (!emailVerified) {
        sendJson(res, { error: "Email address is not verified yet." }, 400, req);
        return;
      }

      const nextStatus =
        !userData?.status || userData.status === "pending_verification" ? "active" : userData.status;

      await firestore.collection("users").doc(uid).set(
        {
          emailVerified: true,
          status: nextStatus,
          active: nextStatus === "active",
          updatedAt: nowIso,
        },
        { merge: true }
      );
      await firestore.collection("pendingRegistrations").doc(uid).delete().catch(() => {});

      let resolvedUsername = typeof userData?.username === "string" ? userData.username.trim().toLowerCase() : "";
      if (!resolvedUsername && userData) {
        const ensured = await ensureUserUsername(createNodeUsernameStore(app), uid, userData).catch(() => null);
        if (ensured?.username) resolvedUsername = ensured.username;
      }

      let mailResult: any = null;
      if (targetEmail) {
        mailResult = await dispatchManagedTemplateEmail({
          store: mailStore,
          env: process.env as any,
          key: "reg",
          event: "registration_welcome",
          to: targetEmail,
          uid,
          actorUid: uid,
          actorEmail: targetEmail,
          userData,
          user: {
            fullName: userData?.displayName || "LinkCloud Member",
            accountUid: userData?.accountUid || uid,
            username: resolvedUsername,
            email: targetEmail,
            phone: userData?.phone || "",
            createdAt: userData?.createdAt,
          },
          appUrl: origin,
          idempotencyKey: `reg:${uid}`,
        }).catch(() => null);
      }

      sendJson(res, { success: true, verified: true, welcomeEmailSent: Boolean(mailResult?.sent) }, 200, req);
      return;
    }

    if (action === "password_updated" || action === "password_reset_completed") {
      await clearLoginLockout(throttleStore, uid);
      const deviceName = typeof body.deviceName === "string" ? body.deviceName.trim().slice(0, 80) : "";
      const browserName = typeof body.browserName === "string" ? body.browserName.trim().slice(0, 80) : "";
      const userAgent = String(req.headers["user-agent"] || "");

      let mailResult: any = null;
      if (targetEmail) {
        mailResult = await dispatchManagedTemplateEmail({
          store: mailStore,
          env: process.env as any,
          key: action === "password_reset_completed" ? "reset" : "pwupd",
          event:
            action === "password_reset_completed"
              ? "password_reset_notice"
              : "password_updated_notice",
          to: targetEmail,
          uid,
          actorUid: uid,
          actorEmail: targetEmail,
          userData,
          user: {
            fullName: userData?.displayName || "LinkCloud Member",
            accountUid: userData?.accountUid || uid,
            username: userData?.username || "",
            email: targetEmail,
            phone: userData?.phone || "",
            createdAt: userData?.createdAt,
          },
          extra: {
            deviceName: deviceName || undefined,
            browserName: browserName || undefined,
            userAgent: userAgent || undefined,
          },
          appUrl: origin,
          idempotencyKey: `${action}:${uid}:${Math.floor(Date.now() / MS_PER_MINUTE)}`,
        }).catch(() => null);
      }

      await firestore.collection("notifications").add({
        userId: uid,
        title: action === "password_reset_completed" ? "Password Reset Completed" : "Password Changed Successfully",
        message:
          action === "password_reset_completed"
            ? "Your LinkCloud account password was reset. Any active sign-in lockout has been cleared."
            : "Your LinkCloud account password has been updated. If this was not you, reset your password immediately.",
        type: "system",
        read: false,
        createdAt: nowIso,
      }).catch(() => {});

      await firestore.collection("audit_logs").add({
        action: action === "password_reset_completed" ? "PASSWORD_RESET_COMPLETED" : "PASSWORD_UPDATED",
        targetUid: uid,
        actorUid: uid,
        details: { emailMasked: maskEmailAddress(targetEmail) },
        createdAt: nowIso,
        timestamp: nowIso,
      }).catch(() => {});

      sendJson(res, { success: true, lockoutCleared: true, emailSent: Boolean(mailResult?.sent) }, 200, req);
      return;
    }

    sendJson(res, { error: "Unsupported security event action." }, 400, req);
  } catch (err: any) {
    console.error("[Auth API] Security event error:", err?.code || err?.name || "unexpected");
    sendJson(res, { error: "Failed to process security event." }, 500, req);
  }
}

export async function handleAuthEnsureUsername(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const authHeader = String(req.headers.authorization || "");
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken || idToken.split(".").length !== 3) {
    sendJson(res, { error: "Authentication required." }, 401, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Service unavailable." }, 503, req);
    return;
  }
  try {
    const decoded = await getAuth(app).verifyIdToken(idToken);
    const result = await ensureUserUsername(createNodeUsernameStore(app), decoded.uid);
    if (!result) {
      sendJson(res, { error: "User profile not found." }, 404, req);
      return;
    }
    sendJson(res, { success: true, username: result.username, created: result.created }, 200, req);
  } catch (err: any) {
    const code = String(err?.code ?? "");
    if (code.startsWith("auth/")) {
      sendJson(res, { error: "Invalid or expired session token." }, 401, req);
      return;
    }
    sendJson(res, { error: "Unable to assign username right now." }, 500, req);
  }
}

export async function handleAuthRequestPasswordReset(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const body = await parseBody(req);
  const rawIdentifier =
    typeof body.identifier === "string" ? body.identifier : typeof body.email === "string" ? body.email : "";
  const detected = detectLoginIdentifier(rawIdentifier);
  if (detected.kind === "invalid") {
    sendJson(res, { error: detected.error || "Enter a valid username, Gmail address, or +91 mobile number." }, 400, req);
    return;
  }
  const app = getFirebaseAdminApp();
  const webApiKey = resolveFirebaseWebApiKey();
  if (!app || !webApiKey) {
    sendJson(res, { error: "Password reset service is temporarily unavailable." }, 503, req);
    return;
  }
  const clientIp =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    "local";
  const identifierKey =
    detected.kind === "email" ? detected.canonicalEmail || detected.normalized : detected.normalized.toLowerCase();
  const firestore = getFirestore(app);
  const throttleStore = createNodeThrottleStore(firestore);

  try {
    const rate = await checkAndConsumeDualHourlyRate(throttleStore, "rst", identifierKey, clientIp, {
      cooldownMs: RESEND_COOLDOWN_MS,
    });
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.remainingSec));
      sendJson(
        res,
        {
          error: rate.error || `Please wait ${rate.remainingSec} seconds before requesting another reset link.`,
          retryAfter: rate.remainingSec,
          reason: rate.reason,
        },
        429,
        req
      );
      return;
    }

    let resolvedUid = "";
    let userData: Record<string, any> | null = null;
    if (detected.kind === "email") {
      const exact = await firestore.collection("emailIndex").doc(detected.normalized).get();
      if (exact.exists && exact.data()?.uid && exact.data()?.status !== "deleted") {
        resolvedUid = String(exact.data()!.uid).trim();
      }
      if (!resolvedUid && detected.canonicalEmail && detected.canonicalEmail !== detected.normalized) {
        const canon = await firestore.collection("emailIndex").doc(detected.canonicalEmail).get();
        if (canon.exists && canon.data()?.uid && canon.data()?.status !== "deleted") {
          resolvedUid = String(canon.data()!.uid).trim();
        }
      }
      if (!resolvedUid) {
        const snap = await firestore.collection("users").where("email", "==", detected.normalized).limit(3).get();
        const active = snap.docs.find((d) => d.data()?.status !== "deleted");
        if (active) {
          resolvedUid = String(active.data()?.uid || active.id).trim();
          userData = active.data() || null;
        }
      }
    } else if (detected.kind === "mobile" && detected.mobileVariations) {
      for (const v of detected.mobileVariations) {
        const snap = await firestore.collection("mobileIndex").doc(v).get();
        if (snap.exists && snap.data()?.uid && snap.data()?.status !== "deleted") {
          resolvedUid = String(snap.data()!.uid).trim();
          break;
        }
      }
      if (!resolvedUid) {
        const snap = await firestore.collection("users").where("phone", "in", detected.mobileVariations).limit(3).get();
        const active = snap.docs.find((d) => d.data()?.status !== "deleted");
        if (active) {
          resolvedUid = String(active.data()?.uid || active.id).trim();
          userData = active.data() || null;
        }
      }
    } else if (detected.kind === "username") {
      const lower = detected.normalized.toLowerCase();
      const uReg = await firestore.collection("usernameRegistry").doc(lower).get();
      if (uReg.exists && uReg.data()?.status === "active" && uReg.data()?.uid) {
        resolvedUid = String(uReg.data()!.uid).trim();
      }
      if (!resolvedUid) {
        const snap = await firestore.collection("users").where("username", "==", lower).limit(3).get();
        const active = snap.docs.find((d) => d.data()?.status !== "deleted");
        if (active) {
          resolvedUid = String(active.data()?.uid || active.id).trim();
          userData = active.data() || null;
        }
      }
      if (!resolvedUid) {
        for (const c of Array.from(new Set([detected.normalized, lower, detected.normalized.toUpperCase()]))) {
          const aReg = await firestore.collection("accountUidRegistry").doc(c).get();
          if (aReg.exists && aReg.data()?.status !== "deleted") {
            resolvedUid = String(aReg.data()?.firebaseUid || aReg.data()?.uid || c).trim();
            break;
          }
        }
      }
    }

    if (resolvedUid) {
      if (!userData) {
        const snap = await firestore.collection("users").doc(resolvedUid).get();
        userData = snap.exists ? snap.data() || {} : null;
      }
      const status = String(userData?.status || "active").toLowerCase();
      if (userData && status !== "deleted" && status !== "banned" && userData.banned !== true) {
        let targetEmail = typeof userData.email === "string" ? userData.email.trim().toLowerCase() : "";
        if (!targetEmail) {
          const rec = await getAuth(app).getUser(resolvedUid).catch(() => null);
          if (rec?.email) targetEmail = rec.email.trim().toLowerCase();
        }
        if (targetEmail && targetEmail.includes("@")) {
          const baseOrigin = (process.env.APP_URL || process.env.VITE_APP_URL || DEFAULT_APP_URL).replace(/\/+$/, "");
          await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(webApiKey)}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                requestType: "PASSWORD_RESET",
                email: targetEmail,
                continueUrl: `${baseOrigin}/acctmgmt?mode=resetPassword`,
                canHandleCodeInApp: false,
              }),
            }
          ).catch(() => {});
        }
      }
    }

    sendJson(
      res,
      {
        success: true,
        nextAllowedAt: rate.nextAllowedAt || Date.now() + RESEND_COOLDOWN_MS,
        message: "If an active LinkCloud account matches those details, a password reset email has been sent.",
      },
      200,
      req
    );
  } catch (err: any) {
    console.error("[Auth API] request-password-reset error:", err?.code || err?.name || "unexpected");
    sendJson(res, { error: "Unable to process password reset request right now." }, 500, req);
  }
}

export async function handleAuthPasswordResetConfirmed(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { error: "Method not allowed. Use POST." }, 405, req);
    return;
  }
  const body = await parseBody(req);
  const rawEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!rawEmail || !rawEmail.includes("@")) {
    sendJson(res, { error: "A valid email address is required." }, 400, req);
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { success: true }, 200, req);
    return;
  }
  const gmailCheck = validateStrictGmail(rawEmail);
  const identifierKey = gmailCheck.valid ? gmailCheck.canonicalKey : canonicalGmailKey(rawEmail) || rawEmail;
  const clientIp =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    "local";
  const firestore = getFirestore(app);
  const throttleStore = createNodeThrottleStore(firestore);

  try {
    const rate = await checkAndConsumeDualHourlyRate(throttleStore, "rstc", identifierKey, clientIp, {
      maxPerHour: 10,
      ipMaxPerHour: 15,
    });
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.remainingSec));
      sendJson(res, { error: "Too many requests. Please try again later.", retryAfter: rate.remainingSec }, 429, req);
      return;
    }

    const adminAuth = getAuth(app);
    const authUser = await adminAuth.getUserByEmail(rawEmail).catch(() => null);
    if (!authUser?.uid) {
      sendJson(res, { success: true }, 200, req);
      return;
    }
    const uid = authUser.uid;
    const rawUpdated = (authUser as any).metadata?.lastRefreshTime || (authUser as any).tokensValidAfterTime;
    const passwordUpdatedAtMs = Number((authUser as any).passwordUpdatedAt || (rawUpdated ? Date.parse(rawUpdated) : 0));
    const nowMs = Date.now();
    if (
      !Number.isFinite(passwordUpdatedAtMs) ||
      passwordUpdatedAtMs <= 0 ||
      nowMs - passwordUpdatedAtMs > PASSWORD_RESET_RECENT_WINDOW_MS ||
      passwordUpdatedAtMs > nowMs + CLOCK_SKEW_TOLERANCE_MS
    ) {
      sendJson(res, { success: true }, 200, req);
      return;
    }

    await adminAuth.revokeRefreshTokens(uid).catch(() => {});
    await clearLoginLockout(throttleStore, uid);

    const userSnap = await firestore.collection("users").doc(uid).get().catch(() => null);
    const userData = userSnap?.exists ? userSnap.data() || {} : null;
    const targetEmail = String(userData?.email || authUser.email || rawEmail).trim().toLowerCase();
    const origin = (process.env.APP_URL || process.env.VITE_APP_URL || DEFAULT_APP_URL).replace(/\/+$/, "");
    const nowIso = new Date(nowMs).toISOString();
    const deviceName = typeof body.deviceName === "string" ? body.deviceName.slice(0, 80) : undefined;
    const browserName = typeof body.browserName === "string" ? body.browserName.slice(0, 80) : undefined;

    if (targetEmail && targetEmail.includes("@")) {
      await dispatchManagedTemplateEmail({
        store: createNodeMailStore(firestore),
        env: process.env as any,
        key: "reset",
        event: "password_reset_notice",
        to: targetEmail,
        uid,
        actorUid: uid,
        actorEmail: targetEmail,
        userData,
        user: {
          fullName: userData?.displayName || authUser.displayName || "LinkCloud Member",
          accountUid: userData?.accountUid || uid,
          username: userData?.username || "",
          email: targetEmail,
          phone: userData?.phone || "",
          createdAt: userData?.createdAt,
        },
        extra: { deviceName, browserName, userAgent: String(req.headers["user-agent"] || "") || undefined },
        appUrl: origin,
        idempotencyKey: `reset:${uid}:${Math.floor(passwordUpdatedAtMs / MS_PER_SECOND)}`,
      }).catch(() => {});
    }

    await firestore.collection("audit_logs").add({
      action: "PASSWORD_RESET_COMPLETED",
      targetUid: uid,
      actorUid: uid,
      details: { emailMasked: maskEmailAddress(targetEmail), tokensRevoked: true },
      createdAt: nowIso,
      timestamp: nowIso,
    }).catch(() => {});

    await firestore.collection("auth_event_logs").doc(`evt_rst_${uid}_${passwordUpdatedAtMs}`).set(
      {
        event: "PASSWORD_RESET_COMPLETED",
        uid,
        method: "password_reset",
        outcome: "success",
        deviceName,
        browserName,
        createdAt: nowIso,
        timestamp: nowIso,
      },
      { merge: true }
    ).catch(() => {});

    sendJson(res, { success: true }, 200, req);
  } catch (err: any) {
    console.error("[Auth API] password-reset-confirmed error:", err?.code || err?.name || "unexpected");
    sendJson(res, { success: true }, 200, req);
  }
}

export async function handleAuthActivity(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req, "GET, OPTIONS");
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, { error: "Method not allowed. Use GET." }, 405, req, "GET, OPTIONS");
    return;
  }
  const authHeader = String(req.headers.authorization || "");
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken || idToken.split(".").length !== 3) {
    sendJson(res, { error: "Authentication required." }, 401, req, "GET, OPTIONS");
    return;
  }
  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { error: "Activity service unavailable." }, 503, req, "GET, OPTIONS");
    return;
  }
  let decoded: { uid: string };
  try {
    decoded = await getAuth(app).verifyIdToken(idToken);
  } catch {
    sendJson(res, { error: "Invalid or expired authentication token." }, 401, req, "GET, OPTIONS");
    return;
  }
  try {
    const snap = await getFirestore(app)
      .collection("auth_event_logs")
      .where("uid", "==", decoded.uid)
      .limit(100)
      .get();
    const toMs = (v: any) => {
      if (!v) return 0;
      if (typeof v?.toMillis === "function") return v.toMillis();
      if (typeof v === "number") return v;
      if (typeof v === "string") {
        const p = Date.parse(v);
        return Number.isFinite(p) ? p : 0;
      }
      return 0;
    };
    const items = snap.docs
      .map((d) => {
        const r = d.data() || {};
        const tsMs = toMs(r.timestamp) || toMs(r.timestampIso) || toMs(r.createdAt);
        return {
          id: d.id,
          event: String(r.event || "ACCOUNT_ACTIVITY"),
          method: typeof r.method === "string" ? r.method : "",
          outcome: typeof r.outcome === "string" ? r.outcome : "success",
          deviceName: typeof r.deviceName === "string" ? r.deviceName : "",
          browserName: typeof r.browserName === "string" ? r.browserName : "",
          userAgent: typeof r.userAgent === "string" ? r.userAgent.slice(0, 120) : "",
          timestamp: tsMs > 0 ? new Date(tsMs).toISOString() : "",
          tsMs,
        };
      })
      .sort((a, b) => b.tsMs - a.tsMs)
      .slice(0, 50)
      .map(({ tsMs: _t, ...rest }) => rest);
    sendJson(res, { success: true, items }, 200, req, "GET, OPTIONS");
  } catch {
    sendJson(res, { error: "Unable to load account activity right now." }, 500, req, "GET, OPTIONS");
  }
}

export async function handleProfileSyncDisplayNameRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (req.method === "OPTIONS") {
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, { success: false, error: "Method not allowed. Use POST." }, 405, req);
    return;
  }

  const authHeader = String(req.headers.authorization || "");
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken) {
    sendJson(res, { success: false, error: "Authentication required." }, 401, req);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { success: false, error: "Profile sync service is temporarily unavailable." }, 503, req);
    return;
  }

  const adminAuth = getAuth(app);
  const firestore = getFirestore(app);

  let decoded: { uid: string };
  try {
    decoded = (await adminAuth.verifyIdToken(idToken)) as any;
  } catch {
    sendJson(res, { success: false, error: "Invalid or expired session token." }, 401, req);
    return;
  }

  const body = await parseBody(req);
  const nameCheck = validateFullName(typeof body?.displayName === "string" ? body.displayName : "");
  if (!nameCheck.valid) {
    sendJson(res, { success: false, error: nameCheck.error || "Please enter a valid full name." }, 400, req);
    return;
  }

  const uid = decoded.uid;
  try {
    const userRef = firestore.collection("users").doc(uid);
    const [userSnap, wmSnap] = await Promise.all([
      userRef.get(),
      firestore.collection("webmaster").doc(uid).get().catch(() => null),
    ]);
    if (!userSnap.exists) {
      sendJson(res, { success: false, error: "User profile was not found." }, 404, req);
      return;
    }

    const userData = userSnap.data() || {};
    const existingStatus = String(userData.status || "active").toLowerCase();
    if (
      existingStatus === "suspended" ||
      existingStatus === "banned" ||
      existingStatus === "deleted" ||
      userData.suspended === true ||
      userData.banned === true
    ) {
      sendJson(res, { success: false, error: "Restricted accounts cannot modify profile details." }, 403, req);
      return;
    }

    const isWebmaster = Boolean(
      isConfiguredServerWebmasterUid(uid, process.env) ||
        userData.role === "webmaster" ||
        (wmSnap?.exists && wmSnap.data()?.active !== false)
    );

    if (!isWebmaster) {
      const siteSnap = await firestore.doc("settings/site").get().catch(() => null);
      const siteSettings = siteSnap?.exists ? siteSnap.data() : null;
      if (siteSettings?.maintenanceMode === true) {
        sendJson(
          res,
          { success: false, error: "LinkCloud is currently under maintenance. Please try again shortly.", code: "MAINTENANCE_MODE" },
          503,
          req
        );
        return;
      }
      if (siteSettings && siteSettings.profileEditingEnabled === false) {
        sendJson(
          res,
          { success: false, error: "Profile editing is currently disabled by the webmaster.", code: "PROFILE_EDITING_DISABLED" },
          403,
          req
        );
        return;
      }
    }

    const previousDisplayName = typeof userData.displayName === "string" ? userData.displayName.trim() : "";
    await adminAuth.updateUser(uid, { displayName: nameCheck.formatted });
    const nowIso = new Date().toISOString();
    await userRef.set({ displayName: nameCheck.formatted, updatedAt: nowIso }, { merge: true });

    if (previousDisplayName !== nameCheck.formatted) {
      const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await Promise.all([
        firestore.collection("audit_logs").doc(`audit_name_${suffix}`).set({
          action: "USER_DISPLAY_NAME_UPDATED",
          targetUid: uid,
          actorUid: uid,
          details: {
            previousDisplayName,
            nextDisplayName: nameCheck.formatted,
            authSynced: true,
          },
          createdAt: nowIso,
          timestamp: nowIso,
        }).catch(() => {}),
        firestore.collection("auth_event_logs").doc(`evt_name_${suffix}`).set({
          uid,
          event: "DISPLAY_NAME_UPDATED",
          outcome: "success",
          timestampIso: nowIso,
          createdAt: nowIso,
        }).catch(() => {}),
      ]);
    }

    sendJson(res, { success: true, displayName: nameCheck.formatted, authSynced: true }, 200, req);
  } catch {
    sendJson(res, { success: false, error: "Failed to update display name." }, 500, req);
  }
}



