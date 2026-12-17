import {
  canonicalGmailKey,
  UNVERIFIED_CLEANUP_MS,
  validateAdultDob,
  validateStrictGmail,
  validateStrongPassword,
} from "../../../src/lib/auth-policy";
import { checkAndConsumeHourlyRate } from "../../../src/lib/auth-throttle";
import { maskEmailAddress } from "../../../src/lib/email-templates";
import { normalizeIndianMobileNumber, validateFullName } from "../../../src/lib/group-validation";
import { createCfMailStore } from "../_mail-store";
import { createCfUsernameStore } from "../_username-store";
import { reserveUniqueUsername } from "../../../src/server/username-core";
import { corsPreflightResponse, errorResponse, jsonResponse, type Env } from "../email-change/_common";
import {
  adminCreateCustomToken,
  getGoogleAccessToken,
  getServiceAccount,
} from "../email-change/_firebase-admin";
import { firestoreDeleteDoc, firestoreGetDoc, firestoreSetDoc } from "../email-change/_firestore";
import { allocateNextSequentialUidRest } from "./_sequence";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS");
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400, undefined, {}, request, env);
  }

  // Enforce Webmaster userRegistrationEnabled flag server-side (strict fail-closed)
  try {
    const siteSettings = await firestoreGetDoc("settings/site", env);
    if (!siteSettings || typeof siteSettings !== "object" || siteSettings.userRegistrationEnabled !== true) {
      return errorResponse("New user registrations are currently closed by the webmaster.", 403, undefined, {}, request, env);
    }
  } catch (err) {
    console.error("[Cloudflare Auth] Failed to verify userRegistrationEnabled setting:", err);
    return errorResponse("Unable to verify registration availability. Please try again.", 503, undefined, {}, request, env);
  }

  const sa = getServiceAccount(env);
  if (!sa) {
    return errorResponse(
      "Registration service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
      503,
      undefined,
      {},
      request,
      env
    );
  }

  const { fullName, dob, email, phone, password } = body;

  const nameCheck = validateFullName(typeof fullName === "string" ? fullName : "");
  if (!nameCheck.valid) {
    return errorResponse(nameCheck.error || "Invalid Full Name.", 400, undefined, {}, request, env);
  }
  const cleanName = nameCheck.formatted;

  const dobCheck = validateAdultDob(typeof dob === "string" ? dob : "");
  if (!dobCheck.valid) {
    return errorResponse(dobCheck.error || "You must be at least 18 years old.", 400, undefined, {}, request, env);
  }

  const gmailCheck = validateStrictGmail(typeof email === "string" ? email : "");
  if (!gmailCheck.valid) {
    return errorResponse(gmailCheck.error || "Only valid personal Gmail addresses (@gmail.com) are allowed.", 400, undefined, {}, request, env);
  }
  const cleanEmail = gmailCheck.cleanEmail;
  const canonicalEmail = gmailCheck.canonicalKey;

  const phoneNorm = normalizeIndianMobileNumber(typeof phone === "string" ? phone : "");
  if (!phoneNorm.valid) {
    return errorResponse(phoneNorm.error || "Enter a valid 10-digit Indian mobile number.", 400, undefined, {}, request, env);
  }
  const cleanPhone = phoneNorm.canonical;

  const passCheck = validateStrongPassword(typeof password === "string" ? password : "", {
    email: cleanEmail,
    displayName: cleanName,
    phone: cleanPhone,
  });
  if (!passCheck.valid) {
    return errorResponse(passCheck.error || "Password does not meet security requirements.", 400, undefined, {}, request, env);
  }

  const store = createCfMailStore(env);
  const rate = await checkAndConsumeHourlyRate(store, "reg", canonicalEmail);
  if (!rate.allowed) {
    return errorResponse(
      rate.error || "Too many registration attempts. Please try again later.",
      429,
      { retryAfter: rate.remainingSec },
      { "Retry-After": String(rate.remainingSec) },
      request,
      env
    );
  }

  let createdAuthUid = "";
  let reservedUsername = "";
  let accessToken = "";

  try {
    const SAFE_CONFLICT_MSG =
      "Unable to complete registration with the provided details. If you already have an account, please sign in.";

    // Check banned emails / banned phones and canonical Gmail duplicates
    const [bannedExact, bannedCanon, bannedPhone, existingExact, existingCanon] = await Promise.all([
      firestoreGetDoc(`bannedEmails/${encodeURIComponent(cleanEmail)}`, env).catch(() => null),
      canonicalEmail !== cleanEmail
        ? firestoreGetDoc(`bannedEmails/${encodeURIComponent(canonicalEmail)}`, env).catch(() => null)
        : Promise.resolve(null),
      firestoreGetDoc(`bannedPhones/${encodeURIComponent(cleanPhone)}`, env).catch(() => null),
      firestoreGetDoc(`emailIndex/${encodeURIComponent(cleanEmail)}`, env).catch(() => null),
      canonicalEmail !== cleanEmail
        ? firestoreGetDoc(`emailIndex/${encodeURIComponent(canonicalEmail)}`, env).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (bannedExact || bannedCanon || bannedPhone) {
      return errorResponse("This email or mobile number is not eligible for registration.", 403, undefined, {}, request, env);
    }

    if ((existingExact && existingExact.status !== "deleted") || (existingCanon && existingCanon.status !== "deleted")) {
      return errorResponse(SAFE_CONFLICT_MSG, 409, undefined, {}, request, env);
    }

    for (const variation of phoneNorm.variations) {
      const existingPhone = await firestoreGetDoc(`mobileIndex/${encodeURIComponent(variation)}`, env).catch(() => null);
      if (existingPhone && existingPhone.status !== "deleted") {
        return errorResponse(SAFE_CONFLICT_MSG, 409, undefined, {}, request, env);
      }
    }

    // 2. Atomically allocate sequential UID via Firestore preconditions
    const candidateUid = await allocateNextSequentialUidRest(env);
    const nowIso = new Date().toISOString();

    // 3. Create Firebase Auth user with exact UID (FAIL CLOSED on failure!)
    accessToken = await getGoogleAccessToken(sa);
    const authRes = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signUp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        localId: candidateUid,
        email: cleanEmail,
        password,
        displayName: cleanName,
      }),
    });

    if (!authRes.ok) {
      const errData: any = await authRes.json().catch(() => ({}));
      const errMsg = String(errData?.error?.message || "");
      if (errMsg.includes("EMAIL_EXISTS")) {
        return errorResponse(SAFE_CONFLICT_MSG, 409, undefined, {}, request, env);
      }
      if (errMsg.includes("WEAK_PASSWORD")) {
        return errorResponse("Password is too weak. Please choose a stronger password.", 400, undefined, {}, request, env);
      }
      throw new Error(`IdentityToolkit signUp failed: ${errMsg || authRes.status}`);
    }

    createdAuthUid = candidateUid;

    // 3b. Atomically reserve unique immutable username in usernameRegistry
    const usernameAdapter = createCfUsernameStore(env);
    reservedUsername = await reserveUniqueUsername(usernameAdapter, cleanName, candidateUid, candidateUid);

    // 4. Create Firestore user document and indexes
    await firestoreSetDoc(
      `users/${encodeURIComponent(candidateUid)}`,
      {
        uid: candidateUid,
        accountUid: candidateUid,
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
      },
      env,
      false
    );

    await firestoreSetDoc(
      `pendingRegistrations/${encodeURIComponent(candidateUid)}`,
      {
        uid: candidateUid,
        email: cleanEmail,
        canonicalEmail,
        phone: cleanPhone,
        registrationCreatedAt: nowIso,
        expiresAt: new Date(Date.now() + UNVERIFIED_CLEANUP_MS).toISOString(),
        status: "pending_verification",
      },
      env,
      false
    );

    await firestoreSetDoc(
      `accountUidRegistry/${encodeURIComponent(candidateUid)}`,
      {
        accountUid: candidateUid,
        firebaseUid: candidateUid,
        status: "active",
        createdAt: nowIso,
      },
      env,
      true
    );

    await firestoreSetDoc(
      `emailIndex/${encodeURIComponent(cleanEmail)}`,
      {
        uid: candidateUid,
        email: cleanEmail,
        canonicalEmail,
        createdAt: nowIso,
      },
      env,
      false
    );

    if (canonicalEmail !== cleanEmail) {
      await firestoreSetDoc(
        `emailIndex/${encodeURIComponent(canonicalEmail)}`,
        {
          uid: candidateUid,
          email: cleanEmail,
          canonicalEmail,
          isCanonicalAlias: true,
          createdAt: nowIso,
        },
        env,
        false
      );
    }

    await firestoreSetDoc(
      `mobileIndex/${encodeURIComponent(cleanPhone)}`,
      {
        uid: candidateUid,
        phone: cleanPhone,
        createdAt: nowIso,
      },
      env,
      false
    );

    // 5. Audit log (no raw PII)
    const auditId = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    await firestoreSetDoc(
      `audit_logs/${encodeURIComponent(auditId)}`,
      {
        action: "USER_PROVISIONED",
        targetUid: candidateUid,
        actorUid: "system",
        details: {
          emailMasked: maskEmailAddress(cleanEmail),
          accountUid: candidateUid,
        },
        createdAt: nowIso,
        timestamp: nowIso,
      },
      env,
      false
    );

    // 6. Create custom token
    const customToken = await adminCreateCustomToken(env, candidateUid, {
      accountUid: candidateUid,
      role: "user",
    });

    return jsonResponse(
      {
        success: true,
        uid: candidateUid,
        accountUid: candidateUid,
        username: reservedUsername,
        customToken,
        message: "User successfully provisioned with canonical UID.",
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    // Roll back Firebase Auth user & partial Firestore docs if provisioning failed partway
    if (createdAuthUid && accessToken) {
      await fetch("https://identitytoolkit.googleapis.com/v1/accounts:delete", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ localId: createdAuthUid }),
      }).catch(() => {});
      await Promise.allSettled([
        firestoreDeleteDoc(`users/${encodeURIComponent(createdAuthUid)}`, env),
        firestoreDeleteDoc(`pendingRegistrations/${encodeURIComponent(createdAuthUid)}`, env),
        firestoreDeleteDoc(`emailIndex/${encodeURIComponent(cleanEmail)}`, env),
        canonicalEmail !== cleanEmail
          ? firestoreDeleteDoc(`emailIndex/${encodeURIComponent(canonicalEmail)}`, env)
          : Promise.resolve(),
        firestoreDeleteDoc(`mobileIndex/${encodeURIComponent(cleanPhone)}`, env),
        reservedUsername
          ? firestoreDeleteDoc(`usernameRegistry/${encodeURIComponent(reservedUsername)}`, env)
          : Promise.resolve(),
      ]);
    }

    const msg = String(err?.message || "");
    const isTransient =
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("Quota exceeded") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("DEADLINE_EXCEEDED") ||
      msg.includes("429") ||
      msg.includes("503");
    console.error("[Cloudflare Auth] User provision failure:", msg || "unexpected");
    return errorResponse(
      isTransient
        ? "Registration service is temporarily busy. Please try again in a moment."
        : "Unable to complete registration. Please try again later.",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
