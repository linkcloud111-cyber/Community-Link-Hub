import { validateFullName } from "../../../src/lib/group-validation";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";
import {
  corsPreflightResponse,
  errorResponse,
  getServiceAccount,
  jsonResponse,
  type Env,
} from "../email-change/_common";
import { getGoogleAccessToken, verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import { firestoreGetDoc, firestoreSetDoc } from "../email-change/_firestore";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS");
}

/**
 * POST /api/profile/sync-display-name
 * Synchronizes a member's full name to BOTH Firebase Auth (so %DISPLAY_NAME% works in
 * Firebase-native verification/reset emails) and Firestore `users/{uid}`, recording an
 * `audit_logs` entry and enforcing `maintenanceMode` and `profileEditingEnabled`.
 */
export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const authHeader = request.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return errorResponse("Authentication required.", 401, undefined, {}, request, env);
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.split(".").length !== 3) {
    return errorResponse("Authentication required.", 401, undefined, {}, request, env);
  }

  const sa = getServiceAccount(env);
  if (!sa) {
    return errorResponse(
      "Profile sync service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
      503,
      undefined,
      {},
      request,
      env
    );
  }

  let decoded: { uid: string; email?: string };
  try {
    decoded = await verifyFirebaseIdToken(idToken, env);
  } catch {
    return errorResponse("Invalid or expired session token.", 401, undefined, {}, request, env);
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload.", 400, undefined, {}, request, env);
  }

  const nameCheck = validateFullName(
    typeof body?.displayName === "string" ? body.displayName : ""
  );
  if (!nameCheck.valid) {
    return errorResponse(
      nameCheck.error || "Please enter a valid full name.",
      400,
      undefined,
      {},
      request,
      env
    );
  }

  const uid = decoded.uid;
  const encodedUid = encodeURIComponent(uid);

  try {
    const [userDoc, wmDoc] = await Promise.all([
      firestoreGetDoc(`users/${encodedUid}`, env),
      firestoreGetDoc(`webmaster/${encodedUid}`, env).catch(() => null),
    ]);

    if (!userDoc) {
      return errorResponse("User profile was not found.", 404, undefined, {}, request, env);
    }

    const existingStatus = String(userDoc.status || "active").toLowerCase();
    if (
      existingStatus === "suspended" ||
      existingStatus === "banned" ||
      existingStatus === "deleted" ||
      userDoc.suspended === true ||
      userDoc.banned === true
    ) {
      return errorResponse(
        "Restricted accounts cannot modify profile details.",
        403,
        undefined,
        {},
        request,
        env
      );
    }

    const isWebmaster = Boolean(
      isConfiguredServerWebmasterUid(uid, env as Record<string, string | undefined>) ||
        userDoc.role === "webmaster" ||
        (wmDoc && wmDoc.active !== false)
    );

    if (!isWebmaster) {
      const siteSettings = await firestoreGetDoc("settings/site", env).catch(() => null);
      if (siteSettings?.maintenanceMode === true) {
        return errorResponse(
          "LinkCloud is currently under maintenance. Please try again shortly.",
          503,
          { code: "MAINTENANCE_MODE" },
          {},
          request,
          env
        );
      }
      if (siteSettings && siteSettings.profileEditingEnabled === false) {
        return errorResponse(
          "Profile editing is currently disabled by the webmaster.",
          403,
          { code: "PROFILE_EDITING_DISABLED" },
          {},
          request,
          env
        );
      }
    }

    const previousDisplayName =
      typeof userDoc.displayName === "string" ? userDoc.displayName.trim() : "";

    const accessToken = await getGoogleAccessToken(sa);
    const updateRes = await fetch(
      "https://identitytoolkit.googleapis.com/v1/accounts:update",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          localId: uid,
          displayName: nameCheck.formatted,
        }),
      }
    );

    if (!updateRes.ok) {
      return errorResponse(
        "Unable to sync display name with authentication service.",
        updateRes.status >= 500 ? 503 : 502,
        undefined,
        {},
        request,
        env
      );
    }

    const nowIso = new Date().toISOString();
    await firestoreSetDoc(
      `users/${encodedUid}`,
      {
        displayName: nameCheck.formatted,
        updatedAt: nowIso,
      },
      env,
      true
    );

    if (previousDisplayName !== nameCheck.formatted) {
      const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await Promise.all([
        firestoreSetDoc(
          `audit_logs/audit_name_${suffix}`,
          {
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
          },
          env,
          false
        ).catch(() => {}),
        firestoreSetDoc(
          `auth_event_logs/evt_name_${suffix}`,
          {
            uid,
            event: "DISPLAY_NAME_UPDATED",
            outcome: "success",
            timestampIso: nowIso,
            createdAt: nowIso,
          },
          env,
          false
        ).catch(() => {}),
      ]);
    }

    return jsonResponse(
      {
        success: true,
        displayName: nameCheck.formatted,
        authSynced: true,
      },
      200,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  } catch (err: any) {
    const msg = String(err?.message || "");
    const isTransient =
      msg.includes("RESOURCE_EXHAUSTED") ||
      msg.includes("UNAVAILABLE") ||
      msg.includes("429") ||
      msg.includes("503");
    return errorResponse(
      isTransient
        ? "Profile sync service is temporarily busy. Please try again."
        : "Failed to update display name.",
      isTransient ? 503 : 500,
      undefined,
      {},
      request,
      env
    );
  }
}
