import {
  MAX_SUPPORT_FORM_PER_IP,
  SUPPORT_FORM_IP_WINDOW_MS,
  filterWindowTimestamps,
  hasHoneypotTripped,
  sha256Hex,
  validateContactPayload,
} from "../../../src/lib/group-validation";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";
import {
  corsPreflightResponse,
  errorResponse,
  jsonResponse,
  type Env,
} from "../email-change/_common";
import { getServiceAccount, verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import { firestoreGetDoc, firestoreSetDoc } from "../email-change/_firestore";
import { handleAdminFirestoreError } from "../admin/_admin-common";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS");
}

function generateContactId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `cnt_${Date.now().toString(36)}_${hex}`;
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const authHeader = request.headers.get("Authorization") || "";
  const serviceAccount = getServiceAccount(env);
  let uid = "";

  if (authHeader) {
    if (!authHeader.startsWith("Bearer ")) {
      return errorResponse("Invalid authentication token.", 401, undefined, {}, request, env);
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.split(".").length !== 3) {
      return errorResponse("Invalid authentication token.", 401, undefined, {}, request, env);
    }
    if (!serviceAccount) {
      return errorResponse(
        "Contact service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
        503,
        undefined,
        {},
        request,
        env
      );
    }
    try {
      const decoded = await verifyFirebaseIdToken(idToken, env);
      uid = decoded.uid;
    } catch {
      return errorResponse("Invalid or expired authentication token.", 401, undefined, {}, request, env);
    }
  }

  if (!serviceAccount) {
    return errorResponse(
      "Contact service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
      503,
      undefined,
      {},
      request,
      env
    );
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload.", 400, undefined, {}, request, env);
  }

  if (hasHoneypotTripped(body)) {
    return errorResponse("Submission could not be processed.", 400, undefined, {}, request, env);
  }

  const validation = validateContactPayload(body);
  if (!validation.valid || !validation.cleanData) {
    return errorResponse(
      validation.error || "Invalid contact form payload.",
      400,
      undefined,
      {},
      request,
      env
    );
  }

  const clientIp =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "edge-unknown";

  try {
    const [siteSettings, webmasterDoc, userDoc] = await Promise.all([
      firestoreGetDoc("settings/site", env),
      uid ? firestoreGetDoc(`webmaster/${uid}`, env) : Promise.resolve(null),
      uid ? firestoreGetDoc(`users/${uid}`, env) : Promise.resolve(null),
    ]);

    const isWebmaster = Boolean(
      uid &&
        (isConfiguredServerWebmasterUid(uid, env) ||
          userDoc?.role === "webmaster" ||
          (webmasterDoc && webmasterDoc.active !== false))
    );

    if (!isWebmaster && siteSettings?.maintenanceMode === true) {
      return errorResponse(
        (typeof siteSettings?.maintenanceMessage === "string" && siteSettings.maintenanceMessage.trim()) ||
          "LinkCloud is currently under maintenance. Please try again shortly.",
        503,
        { code: "MAINTENANCE_MODE" },
        {},
        request,
        env
      );
    }

    if (!isWebmaster && siteSettings && siteSettings.contactFormEnabled === false) {
      return errorResponse(
        "Contact support form is temporarily disabled by Webmaster.",
        403,
        undefined,
        {},
        request,
        env
      );
    }

    const nowMs = Date.now();
    const ipHash = await sha256Hex(clientIp);
    const ipBucketId = `contact_ip_${ipHash}`;
    const ipLimitDoc = await firestoreGetDoc(`submissionRateLimits/${ipBucketId}`, env).catch(
      () => null
    );
    const recentIp = filterWindowTimestamps(
      ipLimitDoc?.timestamps,
      SUPPORT_FORM_IP_WINDOW_MS,
      nowMs
    );
    if (recentIp.length >= MAX_SUPPORT_FORM_PER_IP) {
      return errorResponse(
        "Too many messages sent. Please wait before trying again.",
        429,
        undefined,
        {},
        request,
        env
      );
    }

    const contactId = generateContactId();
    const nowIso = new Date(nowMs).toISOString();

    await firestoreSetDoc(
      `contacts/${contactId}`,
      {
        name: validation.cleanData.name,
        email: validation.cleanData.email,
        phone: validation.cleanData.phone,
        subject: validation.cleanData.subject,
        message: validation.cleanData.message,
        status: "unread",
        ...(uid ? { submittedBy: uid } : {}),
        createdAt: nowIso,
      },
      env,
      false
    );

    await firestoreSetDoc(
      `submissionRateLimits/${ipBucketId}`,
      { type: "contact_ip", timestamps: [...recentIp, nowIso], updatedAt: nowIso },
      env,
      true
    ).catch(() => {});

    return jsonResponse({ success: true, id: contactId }, 200, {}, request, env);
  } catch (err: any) {
    console.error("[Cloudflare Contacts] Submit error:", err?.message || "unexpected");
    return handleAdminFirestoreError(err, "Failed to send message. Please try again.", request, env);
  }
}
