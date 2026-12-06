import type { IncomingMessage, ServerResponse } from "http";
import crypto from "crypto";
import { getFirebaseAdminApp } from "./admin-api.ts";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import {
  getGroupLimits,
  validateReportPayload,
  validateServerGroupSubmissionPayload,
} from "../lib/group-validation.ts";
import { isPublicSubmissionsAllowed } from "../lib/default-site-settings.ts";
import { invalidateNodeSeoCaches } from "./seo-endpoints.ts";
import { isConfiguredServerWebmasterUid } from "../lib/webmaster-config.ts";

function isTransientFirestoreError(err: any): boolean {
  const code = Number(err?.code);
  const msg = String(err?.message || "");
  return (
    code === 8 ||
    code === 14 ||
    code === 4 ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("Quota exceeded") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("DEADLINE_EXCEEDED")
  );
}

function sendJson(res: ServerResponse, data: any, status = 200) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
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

function getBearerToken(req: IncomingMessage): string {
  const authHeader = String(req.headers.authorization || "");
  return authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
}

// Process-local sliding-window rate limiting maps for Node dev server.
// Note: Equivalent Cloudflare Pages Functions enforce isolate-local limits on edge.
const ipReportRateMap = new Map<string, { count: number; resetAt: number }>();
const groupCooldownMap = new Map<string, number>();

const REPORT_WINDOW_MS = 10 * 60 * 1000;
const MAX_REPORTS_PER_IP = 10;
const DUPLICATE_GROUP_COOLDOWN_MS = 10 * 60 * 1000;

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
  groupCooldownMap.set(key, now + DUPLICATE_GROUP_COOLDOWN_MS);
  if (groupCooldownMap.size > 2000) {
    for (const [k, v] of groupCooldownMap.entries()) {
      if (v <= now) groupCooldownMap.delete(k);
    }
  }
  return true;
}

export async function handleGroupSubmitRequest(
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

  const idToken = getBearerToken(req);
  if (!idToken) {
    sendJson(res, { success: false, error: "Authentication required. Please sign in to submit a group." }, 401);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { success: false, error: "Group submission service is temporarily unavailable." }, 503);
    return;
  }

  const adminAuth = getAuth(app);
  const firestore = getFirestore(app);

  let decoded: { uid: string; email?: string };
  try {
    decoded = await adminAuth.verifyIdToken(idToken);
  } catch {
    sendJson(res, { success: false, error: "Invalid or expired session. Please sign in again to submit a group." }, 401);
    return;
  }

  const body = await parseBody(req);
  const uid = decoded.uid;

  try {
    const [webmasterSnap, userSnap, siteSnap] = await Promise.all([
      firestore.collection("webmaster").doc(uid).get(),
      firestore.collection("users").doc(uid).get(),
      firestore.doc("settings/site").get(),
    ]);

    const userData = userSnap.exists ? userSnap.data() || {} : null;
    const webmasterData = webmasterSnap.exists ? webmasterSnap.data() || {} : null;
    const siteSettings = siteSnap.exists ? siteSnap.data() || {} : null;

    const isWebmaster = Boolean(
      isConfiguredServerWebmasterUid(uid, process.env) ||
        userData?.role === "webmaster" ||
        (webmasterData && webmasterData.active !== false)
    );

    if (
      userData &&
      (userData.status === "suspended" ||
        userData.status === "banned" ||
        userData.status === "deleted" ||
        userData.suspended === true ||
        userData.banned === true)
    ) {
      sendJson(res, { success: false, error: "Your account is restricted from submitting groups." }, 403);
      return;
    }

    if (!isWebmaster) {
      if (!isPublicSubmissionsAllowed(siteSettings)) {
        const pausedMsg =
          typeof siteSettings?.submissionsClosedMessage === "string" &&
          siteSettings.submissionsClosedMessage.trim()
            ? siteSettings.submissionsClosedMessage.trim()
            : "Link submissions are temporarily paused by Webmaster.";
        sendJson(res, { success: false, error: pausedMsg }, 403);
        return;
      }
    }

    const limits = getGroupLimits(siteSettings);

    const validated = validateServerGroupSubmissionPayload(body, limits);
    if (!validated.valid || !validated.data) {
      sendJson(res, { success: false, error: validated.error || "Invalid group submission payload." }, 400);
      return;
    }

    const {
      name,
      tagline,
      platform,
      categoryId,
      categoryName,
      contentType,
      description,
      language,
      state,
      district,
      city,
      rules,
      minimumAge,
      joinUrl,
      logoUrl,
      tags,
    } = validated.data;

    const dupSnap = await firestore.collection("groups").where("joinUrl", "==", joinUrl).limit(1).get();
    if (!dupSnap.empty) {
      sendJson(res, { success: false, error: "This Invite Link has already been submitted to LinkCloud." }, 409);
      return;
    }

    const groupId = `grp_${Date.now().toString(36)}_${crypto.randomBytes(6).toString("hex")}`;
    const safeStatus =
      (isWebmaster && body.status === "approved") || limits.autoApproveGroups
        ? "approved"
        : "pending";
    const submitterName = String(
      userData?.displayName || body.submittedByName || decoded.email || "User"
    ).slice(0, 100);
    const submitterEmail = String(userData?.email || decoded.email || "").slice(0, 150);
    const publicContactPhone =
      userData?.showPhonePublicly === true &&
      userData?.phoneVerified === true &&
      typeof userData?.phone === "string" &&
      userData.phone.trim()
        ? userData.phone.trim().slice(0, 30)
        : "";

    const batch = firestore.batch();
    batch.set(firestore.collection("groups").doc(groupId), {
      name,
      tagline,
      platform,
      categoryId,
      categoryName,
      contentType,
      logoUrl,
      description,
      language,
      state,
      district,
      city,
      rules,
      minimumAge,
      tags,
      joinUrl,
      publicContactPhone,
      submittedBy: uid,
      status: safeStatus,
      featured: false,
      pinned: false,
      hidden: false,
      trending: false,
      viewsCount: 0,
      joinCount: 0,
      reportCount: 0,
      memberCount: 0,
      linkStatus: "Active",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    batch.set(firestore.collection("groupOwnership").doc(groupId), {
      groupId,
      submittedBy: uid,
      ownerUid: uid,
      submittedByName: submitterName,
      submittedByEmail: submitterEmail,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();

    if (safeStatus === "approved") {
      invalidateNodeSeoCaches();
    }

    sendJson(res, {
      success: true,
      id: groupId,
      groupId,
      status: safeStatus,
    });
  } catch (err: any) {
    const isTransient = isTransientFirestoreError(err);
    console.error("[Groups API] Submit group error:", err?.message || "unexpected");
    sendJson(
      res,
      {
        success: false,
        error: isTransient
          ? "Database service is temporarily busy. Please try again in a moment."
          : "Failed to submit group. Please try again.",
      },
      isTransient ? 503 : 500
    );
  }
}

export async function handleReportSubmitRequest(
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

  if (!checkIpRateLimit(clientIp)) {
    sendJson(res, { success: false, error: "Too many reports submitted. Please try again later." }, 429);
    return;
  }

  const body = await parseBody(req);
  const groupId = typeof body.groupId === "string" ? body.groupId.trim() : "";
  if (!groupId || groupId.length > 128) {
    sendJson(res, { success: false, error: "Valid groupId is required." }, 400);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    sendJson(res, { success: false, error: "Reporting service is temporarily unavailable." }, 503);
    return;
  }

  const adminAuth = getAuth(app);
  const firestore = getFirestore(app);

  const idToken = getBearerToken(req);
  let authenticatedUid = "";
  let authenticatedName = "";

  if (idToken) {
    try {
      const decoded = await adminAuth.verifyIdToken(idToken);
      authenticatedUid = decoded.uid;
      const userSnap = await firestore.collection("users").doc(authenticatedUid).get();
      const userData = userSnap.exists ? userSnap.data() : null;
      authenticatedName = String(
        userData?.displayName || decoded.email || "Registered User"
      ).slice(0, 100);
    } catch {
      sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401);
      return;
    }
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
    sendJson(res, { success: false, error: firstError, fieldErrors: validation.errors }, 400);
    return;
  }

  try {
    const [siteSnap, groupSnap] = await Promise.all([
      firestore.doc("settings/site").get(),
      firestore.collection("groups").doc(groupId).get(),
    ]);

    const siteSettings = siteSnap.exists ? siteSnap.data() : null;
    if (siteSettings && siteSettings.reportSystemEnabled === false) {
      sendJson(res, { success: false, error: "Abuse reporting is currently disabled by the webmaster." }, 403);
      return;
    }

    if (!groupSnap.exists) {
      sendJson(res, { success: false, error: "Target group was not found." }, 404);
      return;
    }

    const cooldownKey = `${authenticatedUid || clientIp}:${groupId}`;
    if (!checkDuplicateCooldown(cooldownKey)) {
      sendJson(
        res,
        {
          success: false,
          error: "You have already reported this group recently. Please wait before submitting again.",
        },
        429
      );
      return;
    }

    const groupData = groupSnap.data() || {};
    const reportId = `rep_${Date.now().toString(36)}_${crypto.randomBytes(6).toString("hex")}`;

    const batch = firestore.batch();
    batch.set(firestore.collection("reports").doc(reportId), {
      groupId,
      groupName: String(groupData.name || body.groupName || "Community Group").slice(0, 150),
      reportedBy: authenticatedUid,
      reportedByName: authenticatedUid ? authenticatedName : validation.cleanData.reporterName,
      reason: validation.cleanData.reason,
      details: validation.cleanData.details,
      status: "pending",
      createdAt: FieldValue.serverTimestamp(),
    });
    batch.update(firestore.collection("groups").doc(groupId), {
      reportCount: FieldValue.increment(1),
    });
    await batch.commit();

    sendJson(res, {
      success: true,
      id: reportId,
    });
  } catch (err: any) {
    const isTransient = isTransientFirestoreError(err);
    console.error("[Reports API] Submit report error:", err?.message || "unexpected");
    sendJson(
      res,
      {
        success: false,
        error: isTransient
          ? "Database service is temporarily busy. Please try again in a moment."
          : "Failed to submit report. Please try again.",
      },
      isTransient ? 503 : 500
    );
  }
}
