import {
  DUPLICATE_REPORT_COOLDOWN_MS,
  MAX_REPORTS_PER_IP,
  REPORT_IP_WINDOW_MS,
  filterWindowTimestamps,
  sha256Hex,
  validateReportPayload,
} from "../../../src/lib/group-validation";
import {
  corsPreflightResponse,
  errorResponse,
  jsonResponse,
  type Env,
} from "../email-change/_common";
import { getServiceAccount, verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import {
  firestoreGetDoc,
  firestoreIncrementField,
  firestoreSetDoc,
} from "../email-change/_firestore";
import { handleAdminFirestoreError } from "../admin/_admin-common";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS");
}

// Isolate-local sliding-window fast-path + durable Firestore submissionRateLimits buckets.
const ipReportRateMap = new Map<string, { count: number; resetAt: number }>();
const groupCooldownMap = new Map<string, number>();

const REPORT_WINDOW_MS = REPORT_IP_WINDOW_MS;

function checkIpRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = ipReportRateMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    ipReportRateMap.set(ip, { count: 1, resetAt: now + REPORT_WINDOW_MS });
    if (ipReportRateMap.size > 2000) {
      for (const [k, v] of ipReportRateMap.entries()) {
        if (v.resetAt <= now) ipReportRateMap.delete(k);
      }
    }
    return true;
  }
  if (entry.count >= MAX_REPORTS_PER_IP) return false;
  entry.count++;
  return true;
}

function checkDuplicateCooldown(key: string): boolean {
  const now = Date.now();
  const expiresAt = groupCooldownMap.get(key);
  if (expiresAt && expiresAt > now) {
    return false;
  }
  groupCooldownMap.set(key, now + DUPLICATE_REPORT_COOLDOWN_MS);
  if (groupCooldownMap.size > 2000) {
    for (const [k, v] of groupCooldownMap.entries()) {
      if (v <= now) groupCooldownMap.delete(k);
    }
  }
  return true;
}

function generateReportId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `rep_${Date.now().toString(36)}_${hex}`;
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const clientIp =
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "edge-unknown";

  if (!checkIpRateLimit(clientIp)) {
    return errorResponse(
      "Too many reports submitted. Please try again later.",
      429,
      undefined,
      {},
      request,
      env
    );
  }

  // Token-First check BEFORE SA check (401 before 503)
  const authHeader = request.headers.get("Authorization") || "";
  const serviceAccount = getServiceAccount(env);
  let authenticatedUid = "";
  let authenticatedName = "";

  if (authHeader) {
    if (!authHeader.startsWith("Bearer ")) {
      return errorResponse("Invalid or expired authentication token.", 401, undefined, {}, request, env);
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.split(".").length !== 3) {
      return errorResponse("Invalid or expired authentication token.", 401, undefined, {}, request, env);
    }
    if (!serviceAccount) {
      return errorResponse(
        "Reporting service is temporarily unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
        503,
        undefined,
        {},
        request,
        env
      );
    }
    try {
      const decoded = await verifyFirebaseIdToken(idToken, env);
      authenticatedUid = decoded.uid;
      const userDoc = await firestoreGetDoc(`users/${authenticatedUid}`, env);
      authenticatedName = String(userDoc?.displayName || decoded.email || "Registered User").slice(0, 100);
    } catch {
      return errorResponse("Invalid or expired authentication token.", 401, undefined, {}, request, env);
    }
  }

  if (!serviceAccount) {
    return errorResponse(
      "Reporting service is temporarily unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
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

  const groupId = typeof body.groupId === "string" ? body.groupId.trim() : "";
  if (!groupId || groupId.length > 128) {
    return errorResponse("Valid groupId is required.", 400, undefined, {}, request, env);
  }

  const validation = validateReportPayload({
    isSignedIn: Boolean(authenticatedUid),
    reporterName: body.reportedByName,
    reason: body.reason,
    details: body.details,
  });

  if (!validation.valid) {
    const firstError =
      validation.errors.reporterName ||
      validation.errors.reason ||
      validation.errors.details ||
      "Please complete all required report fields.";
    return errorResponse(firstError, 400, { fieldErrors: validation.errors }, {}, request, env);
  }

  try {
    const [siteSettings, groupDoc] = await Promise.all([
      firestoreGetDoc("settings/site", env),
      firestoreGetDoc(`groups/${groupId}`, env),
    ]);

    if (siteSettings && siteSettings.maintenanceMode === true) {
      return errorResponse(
        (typeof siteSettings.maintenanceMessage === "string" && siteSettings.maintenanceMessage.trim()) ||
          "LinkCloud is currently under maintenance. Please try again shortly.",
        503,
        { code: "MAINTENANCE_MODE" },
        {},
        request,
        env
      );
    }

    if (siteSettings && siteSettings.reportSystemEnabled === false) {
      return errorResponse(
        "Abuse reporting is currently disabled by the webmaster.",
        403,
        undefined,
        {},
        request,
        env
      );
    }

    if (!groupDoc) {
      return errorResponse("Target group was not found.", 404, undefined, {}, request, env);
    }

    const cooldownKey = `${authenticatedUid || clientIp}:${groupId}`;
    if (!checkDuplicateCooldown(cooldownKey)) {
      return errorResponse(
        "You have already reported this group recently. Please wait before submitting again.",
        429,
        undefined,
        {},
        request,
        env
      );
    }

    const nowMs = Date.now();
    const [ipHash, cdHash] = await Promise.all([
      sha256Hex(clientIp),
      sha256Hex(cooldownKey),
    ]);
    const ipBucketId = `report_ip_${ipHash}`;
    const cdBucketId = `report_cd_${cdHash}`;

    const [ipLimitDoc, cdLimitDoc] = await Promise.all([
      firestoreGetDoc(`submissionRateLimits/${ipBucketId}`, env).catch(() => null),
      firestoreGetDoc(`submissionRateLimits/${cdBucketId}`, env).catch(() => null),
    ]);

    const recentIp = filterWindowTimestamps(ipLimitDoc?.timestamps, REPORT_IP_WINDOW_MS, nowMs);
    if (recentIp.length >= MAX_REPORTS_PER_IP) {
      return errorResponse(
        "Too many reports submitted. Please try again later.",
        429,
        undefined,
        {},
        request,
        env
      );
    }

    const recentCd = filterWindowTimestamps(
      cdLimitDoc?.timestamps,
      DUPLICATE_REPORT_COOLDOWN_MS,
      nowMs
    );
    if (recentCd.length > 0) {
      return errorResponse(
        "You have already reported this group recently. Please wait before submitting again.",
        429,
        undefined,
        {},
        request,
        env
      );
    }

    const reportId = generateReportId();
    const nowIso = new Date(nowMs).toISOString();

    await firestoreSetDoc(
      `reports/${reportId}`,
      {
        groupId,
        groupName: String(groupDoc.name || body.groupName || "Community Group").slice(0, 150),
        reportedBy: authenticatedUid,
        reportedByName: authenticatedUid ? authenticatedName : validation.cleanData.reporterName,
        reason: validation.cleanData.reason,
        details: validation.cleanData.details,
        status: "pending",
        createdAt: nowIso,
      },
      env,
      false
    );

    await Promise.all([
      firestoreIncrementField(`groups/${groupId}`, "reportCount", 1, env).catch(() => {}),
      firestoreSetDoc(
        `submissionRateLimits/${ipBucketId}`,
        { type: "report_ip", timestamps: [...recentIp, nowIso], updatedAt: nowIso },
        env,
        true
      ).catch(() => {}),
      firestoreSetDoc(
        `submissionRateLimits/${cdBucketId}`,
        { type: "report_cooldown", timestamps: [nowIso], updatedAt: nowIso },
        env,
        true
      ).catch(() => {}),
    ]);

    return jsonResponse(
      {
        success: true,
        id: reportId,
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    console.error("[Cloudflare Reports] Submit report error:", err?.message || "unexpected");
    return handleAdminFirestoreError(err, "Failed to submit report. Please try again.", request, env);
  }
}
