import { corsPreflightResponse, jsonResponse, errorResponse, type Env } from "../../email-change/_common";
import { getServiceAccount, getGoogleAccessToken } from "../../email-change/_firebase-admin";
import {
  firestoreGetDoc,
  firestoreSetDoc,
  firestoreDeleteDoc,
  firestoreListCollection,
} from "../../email-change/_firestore";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";
import { normalizeIndianMobileNumber, validateFullName } from "../../../../src/lib/group-validation";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";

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

  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  const callerUid = auth.uid!;
  const callerEmail = resolveWebmasterActorEmail(auth.email);

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload", 400, undefined, {}, request, env);
  }

  const targetUid = typeof body.uid === "string" ? body.uid.trim() : "";
  if (!targetUid) {
    return errorResponse("Missing or invalid 'uid' parameter.", 400, undefined, {}, request, env);
  }
  const encodedTargetUid = encodeURIComponent(targetUid);

  try {
    const existingUser = await firestoreGetDoc(`users/${encodedTargetUid}`, env);
    if (!existingUser) {
      return errorResponse(`User document for UID '${targetUid}' was not found.`, 404, undefined, {}, request, env);
    }

    const nowIso = new Date().toISOString();

    // Optional explicit Role management (promote to webmaster / demote to user)
    if (body.role === "webmaster" || body.role === "user") {
      const nextRole: "webmaster" | "user" = body.role;
      const currentRole = existingUser.role === "webmaster" ? "webmaster" : "user";

      if (nextRole !== currentRole) {
        if (targetUid === callerUid && nextRole !== "webmaster") {
          return errorResponse(
            "Self-Protection: You cannot demote your own active Webmaster account.",
            403,
            undefined,
            {},
            request,
            env
          );
        }

        if (nextRole === "user") {
          const activeWebmasters = await firestoreListCollection("webmaster", env, 50);
          const activeCount = activeWebmasters.filter(
            (doc) => doc.active !== false && (doc.role === "webmaster" || !doc.role)
          ).length;
          if (activeCount <= 1) {
            return errorResponse(
              "Last-Webmaster Safeguard: At least one active Webmaster must remain in the system.",
              403,
              undefined,
              {},
              request,
              env
            );
          }
        }

        if (nextRole === "webmaster") {
          await firestoreSetDoc(
            `webmaster/${encodedTargetUid}`,
            {
              uid: targetUid,
              email: existingUser.email || "",
              role: "webmaster",
              active: true,
              promotedBy: callerUid,
              promotedByEmail: callerEmail,
              updatedAt: nowIso,
            },
            env,
            true
          );
        } else {
          await firestoreDeleteDoc(`webmaster/${encodedTargetUid}`, env);
        }

        await firestoreSetDoc(
          `users/${encodedTargetUid}`,
          {
            role: nextRole,
            updatedAt: nowIso,
          },
          env,
          true
        );

      // Sync custom claim if service account configured
      const sa = getServiceAccount(env);
      if (sa) {
        try {
          const accessToken = await getGoogleAccessToken(sa);
          await fetch("https://identitytoolkit.googleapis.com/v1/accounts:update", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              localId: targetUid,
              customAttributes: JSON.stringify({
                role: nextRole,
                accountUid: existingUser.accountUid || targetUid,
              }),
            }),
          });
        } catch (err: any) {
          console.warn("[CF Admin User Update] Custom claims sync notice:", err?.message || err);
        }
      }

      const auditId = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      await firestoreSetDoc(
        `audit_logs/${auditId}`,
        {
          action: "USER_ROLE_CHANGED",
          targetUid,
          actorUid: callerUid,
          actorEmail: callerEmail,
          details: `Changed user ${targetUid} role from ${currentRole} to ${nextRole}`,
          createdAt: nowIso,
          timestamp: nowIso,
        },
        env,
        false
      );

      if (body.roleOnly === true) {
        return jsonResponse(
          {
            success: true,
            uid: targetUid,
            role: nextRole,
            timestamp: nowIso,
          },
          200,
          {},
          request,
          env
        );
      }
    } else if (body.roleOnly === true) {
      return jsonResponse({ success: true, uid: targetUid, role: currentRole, timestamp: nowIso }, 200, {}, request, env);
    }
  }

  // Validate profile edit fields
  const nameCheck = validateFullName(typeof body.displayName === "string" ? body.displayName : "");
  if (!nameCheck.valid) {
    return errorResponse(nameCheck.error || "Invalid Full Name.", 400, undefined, {}, request, env);
  }

  const rawPhone = typeof body.phone === "string" ? body.phone.trim() : "";
  let canonicalPhone = "";
  if (rawPhone) {
    const phoneNorm = normalizeIndianMobileNumber(rawPhone);
    if (!phoneNorm.valid) {
      return errorResponse("Please enter a valid 10-digit Indian mobile number.", 400, undefined, {}, request, env);
    }
    canonicalPhone = phoneNorm.canonical;

    // Duplicate mobileIndex check across all variations
    for (const variation of phoneNorm.variations) {
      const existingIdx = await firestoreGetDoc(`mobileIndex/${encodeURIComponent(variation)}`, env);
      if (existingIdx && existingIdx.uid && String(existingIdx.uid) !== targetUid) {
        return errorResponse("This mobile number is already registered with another LinkCloud user.", 409, undefined, {}, request, env);
      }
    }

    // Remove obsolete mobileIndex keys owned by targetUid
    const prevPhone = typeof existingUser.phone === "string" ? existingUser.phone.trim() : "";
    const prevNorm = prevPhone ? normalizeIndianMobileNumber(prevPhone) : null;
    const oldKeys = new Set<string>();
    if (prevPhone) oldKeys.add(prevPhone);
    if (prevNorm?.valid) {
      for (const v of prevNorm.variations) oldKeys.add(v);
    }
    for (const oldKey of oldKeys) {
      if (oldKey && oldKey !== canonicalPhone) {
        const oldIdx = await firestoreGetDoc(`mobileIndex/${encodeURIComponent(oldKey)}`, env);
        if (oldIdx && (!oldIdx.uid || String(oldIdx.uid) === targetUid)) {
          await firestoreDeleteDoc(`mobileIndex/${encodeURIComponent(oldKey)}`, env);
        }
      }
    }

    await firestoreSetDoc(
      `mobileIndex/${encodeURIComponent(canonicalPhone)}`,
      {
        uid: targetUid,
        phone: canonicalPhone,
        updatedAt: nowIso,
      },
      env,
      true
    );
  } else {
    // Clearing phone -> delete old mobileIndex owned by targetUid
    const prevPhone = typeof existingUser.phone === "string" ? existingUser.phone.trim() : "";
    const prevNorm = prevPhone ? normalizeIndianMobileNumber(prevPhone) : null;
    const oldKeys = new Set<string>();
    if (prevPhone) oldKeys.add(prevPhone);
    if (prevNorm?.valid) {
      for (const v of prevNorm.variations) oldKeys.add(v);
    }
    for (const oldKey of oldKeys) {
      if (oldKey) {
        const oldIdx = await firestoreGetDoc(`mobileIndex/${encodeURIComponent(oldKey)}`, env);
        if (oldIdx && (!oldIdx.uid || String(oldIdx.uid) === targetUid)) {
          await firestoreDeleteDoc(`mobileIndex/${encodeURIComponent(oldKey)}`, env);
        }
      }
    }
  }

  const prevNorm = typeof existingUser.phone === "string" && existingUser.phone.trim()
    ? normalizeIndianMobileNumber(existingUser.phone.trim())
    : null;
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

  await firestoreSetDoc(`users/${encodedTargetUid}`, updates, env, true);

  // Sync Firebase Auth displayName cleanly if service account configured
  const sa = getServiceAccount(env);
  if (sa) {
    try {
      const accessToken = await getGoogleAccessToken(sa);
      await fetch("https://identitytoolkit.googleapis.com/v1/accounts:update", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          localId: targetUid,
          displayName: nameCheck.formatted,
        }),
      });
    } catch {
      // Non-fatal
    }
  }

  const auditId = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  await firestoreSetDoc(
    `audit_logs/${auditId}`,
    {
      action: "USER_PROFILE_UPDATED",
      targetUid,
      actorUid: callerUid,
      actorEmail: callerEmail,
      details: `Webmaster updated profile details for user ${targetUid}`,
      createdAt: nowIso,
      timestamp: nowIso,
    },
    env,
    false
  );

  return jsonResponse(
    {
      success: true,
      uid: targetUid,
      user: updates,
      timestamp: nowIso,
    },
    200,
    {},
    request,
    env
  );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to update user profile.", request, env);
  }
}
