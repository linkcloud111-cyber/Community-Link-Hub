import type { IncomingMessage, ServerResponse } from "http";
import crypto from "crypto";
import { getFirebaseAdminApp } from "./admin-api.ts";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_PLATFORMS,
} from "../lib/default-taxonomies.ts";
import {
  normalizeBlockedSubmissionEmails,
  resolveSubmissionMode,
} from "../lib/default-site-settings.ts";
import {
  buildTransactionalEmail,
  maskEmailAddress,
  sendResendEmailWithRetry,
} from "../lib/email-templates.ts";
import {
  MAX_VISITOR_EMAIL_SUBMISSIONS_PER_DAY,
  MAX_VISITOR_IP_SUBMISSIONS_PER_WINDOW,
  VISITOR_EMAIL_WINDOW_MS,
  VISITOR_IP_WINDOW_MS,
  buildSubmissionDocuments,
  filterWindowTimestamps,
  getGroupLimits,
  hasHoneypotTripped,
  isRecordDisabled,
  isSubmissionEmailBlocked,
  normalizePlatformKey,
  sha256Hex,
  validateFullName,
  validateInviteLink,
  validateReportPayload,
  validateServerGroupSubmissionPayload,
  validateVisitorEmail,
  verifyTurnstileToken,
} from "../lib/group-validation.ts";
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
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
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

function getClientIp(req: IncomingMessage): string {
  const cfIp = req.headers["cf-connecting-ip"];
  if (typeof cfIp === "string" && cfIp.trim()) return cfIp.trim();
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) return xff.split(",")[0].trim();
  return req.socket?.remoteAddress || "local";
}

function resolveNodeTurnstileConfig(): { siteKey: string; secretKey: string; enabled: boolean } {
  const siteKey = String(
    process.env.TURNSTILE_SITE_KEY || process.env.VITE_TURNSTILE_SITE_KEY || ""
  ).trim();
  const secretKey = String(process.env.TURNSTILE_SECRET_KEY || "").trim();
  return {
    siteKey,
    secretKey,
    enabled: Boolean(siteKey && secretKey),
  };
}

// Process-local sliding-window rate limiting maps for Node dev server.
// Note: Equivalent Cloudflare Pages Functions enforce isolate-local limits on edge.
const ipReportRateMap = new Map<string, { count: number; resetAt: number }>();
const ipVisitorRateMap = new Map<string, number[]>();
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

function checkNodeVisitorIpBurst(ip: string, nowMs: number): boolean {
  const cutoff = nowMs - VISITOR_IP_WINDOW_MS;
  const recent = (ipVisitorRateMap.get(ip) || []).filter((ts) => ts >= cutoff);
  if (recent.length >= MAX_VISITOR_IP_SUBMISSIONS_PER_WINDOW) {
    ipVisitorRateMap.set(ip, recent);
    return false;
  }
  recent.push(nowMs);
  ipVisitorRateMap.set(ip, recent);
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

  if (req.method === "GET") {
    const cfg = resolveNodeTurnstileConfig();
    sendJson(res, {
      success: true,
      turnstileEnabled: cfg.enabled,
      turnstileSiteKey: cfg.siteKey,
    });
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, { success: false, error: "Method not allowed. Use GET or POST." }, 405);
    return;
  }

  const authHeader = String(req.headers.authorization || "");
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (authHeader && !idToken) {
    sendJson(res, { success: false, error: "Invalid or expired session. Please sign in again to submit a group." }, 401);
    return;
  }

  const app = getFirebaseAdminApp();
  let decoded: { uid: string; email?: string } | null = null;
  if (idToken) {
    if (!app) {
      sendJson(res, { success: false, error: "Invalid or expired session. Please sign in again to submit a group." }, 401);
      return;
    }
    try {
      decoded = await getAuth(app).verifyIdToken(idToken);
    } catch {
      sendJson(res, { success: false, error: "Invalid or expired session. Please sign in again to submit a group." }, 401);
      return;
    }
  }

  if (!app) {
    sendJson(res, { success: false, error: "Group submission service is temporarily unavailable." }, 503);
    return;
  }

  const firestore = getFirestore(app);

  const body = await parseBody(req);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    sendJson(res, { success: false, error: "Invalid group submission payload." }, 400);
    return;
  }

  const uid = decoded?.uid || "";
  const clientIp = getClientIp(req);

  try {
    const [siteSnap, webmasterSnap, userSnap] = await Promise.all([
      firestore.doc("settings/site").get(),
      uid ? firestore.collection("webmaster").doc(uid).get() : Promise.resolve(null),
      uid ? firestore.collection("users").doc(uid).get() : Promise.resolve(null),
    ]);

    const userData = userSnap && userSnap.exists ? userSnap.data() || {} : null;
    const webmasterData = webmasterSnap && webmasterSnap.exists ? webmasterSnap.data() || {} : null;
    const siteSettings = siteSnap.exists ? siteSnap.data() || {} : null;

    const isWebmaster = Boolean(
      uid &&
        (isConfiguredServerWebmasterUid(uid, process.env) ||
          userData?.role === "webmaster" ||
          (webmasterData && webmasterData.active !== false))
    );

    if (
      uid &&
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

    const mode = resolveSubmissionMode(siteSettings);
    if (!isWebmaster) {
      if (mode === "closed") {
        const pausedMsg =
          typeof siteSettings?.submissionsClosedMessage === "string" &&
          siteSettings.submissionsClosedMessage.trim()
            ? siteSettings.submissionsClosedMessage.trim()
            : "Link submissions are temporarily paused by Webmaster.";
        sendJson(res, { success: false, error: pausedMsg }, 403);
        return;
      }
      if (mode === "signin" && !uid) {
        sendJson(res, { success: false, error: "Authentication required. Please sign in to submit a group." }, 401);
        return;
      }
    }

    const isVisitor = !uid;
    let visitorName = "";
    let visitorEmail = "";
    let emailBucketId = "";
    let existingEmailTimestamps: string[] = [];

    if (isVisitor) {
      if (hasHoneypotTripped(body)) {
        sendJson(res, { success: false, error: "Submission could not be processed." }, 400);
        return;
      }

      const nameCheck = validateFullName(
        typeof body.submitterName === "string" ? body.submitterName : ""
      );
      if (!nameCheck.valid) {
        sendJson(res, { success: false, error: nameCheck.error || "Please enter your valid full name." }, 400);
        return;
      }
      visitorName = nameCheck.formatted;

      const emailCheck = validateVisitorEmail(body.submitterEmail);
      if (!emailCheck.valid) {
        sendJson(res, { success: false, error: emailCheck.error || "Please enter a valid email address." }, 400);
        return;
      }
      visitorEmail = emailCheck.cleanEmail;

      if (body.visitorConsent !== true) {
        sendJson(res, { success: false, error: "Please agree to the LinkCloud Terms & Conditions and Privacy Policy." }, 400);
        return;
      }

      const blockedList = normalizeBlockedSubmissionEmails(siteSettings?.blockedSubmissionEmails);
      if (isSubmissionEmailBlocked(visitorEmail, blockedList)) {
        sendJson(res, { success: false, error: "Unable to process submission with this email address." }, 403);
        return;
      }

      const turnstileCfg = resolveNodeTurnstileConfig();
      if (turnstileCfg.secretKey) {
        const tsCheck = await verifyTurnstileToken({
          secretKey: turnstileCfg.secretKey,
          token: typeof body.turnstileToken === "string" ? body.turnstileToken : "",
          remoteIp: clientIp,
        });
        if (!tsCheck.ok) {
          sendJson(res, { success: false, error: tsCheck.error || "Security verification failed." }, 400);
          return;
        }
      }

      const nowMs = Date.now();
      if (!checkNodeVisitorIpBurst(clientIp, nowMs)) {
        sendJson(
          res,
          { success: false, error: "Too many submissions from your network. Please wait a few minutes and try again." },
          429
        );
        return;
      }

      const [ipHash, emailHash] = await Promise.all([
        sha256Hex(clientIp),
        sha256Hex(visitorEmail),
      ]);
      const ipBucketId = `ip_${ipHash}`;
      emailBucketId = `email_${emailHash}`;

      const [ipLimitSnap, emailLimitSnap] = await Promise.all([
        firestore.collection("submissionRateLimits").doc(ipBucketId).get().catch(() => null),
        firestore.collection("submissionRateLimits").doc(emailBucketId).get().catch(() => null),
      ]);

      const recentIp = filterWindowTimestamps(
        ipLimitSnap && ipLimitSnap.exists ? ipLimitSnap.data()?.timestamps : [],
        VISITOR_IP_WINDOW_MS,
        nowMs
      );
      if (recentIp.length >= MAX_VISITOR_IP_SUBMISSIONS_PER_WINDOW) {
        sendJson(
          res,
          { success: false, error: "Too many submissions from your network. Please wait a few minutes and try again." },
          429
        );
        return;
      }

      existingEmailTimestamps = filterWindowTimestamps(
        emailLimitSnap && emailLimitSnap.exists ? emailLimitSnap.data()?.timestamps : [],
        VISITOR_EMAIL_WINDOW_MS,
        nowMs
      );
      if (existingEmailTimestamps.length >= MAX_VISITOR_EMAIL_SUBMISSIONS_PER_DAY) {
        sendJson(
          res,
          { success: false, error: "This email address has reached the 24-hour limit of 3 community submissions." },
          429
        );
        return;
      }

      const nowIsoForIp = new Date(nowMs).toISOString();
      await firestore
        .collection("submissionRateLimits")
        .doc(ipBucketId)
        .set({ type: "ip", timestamps: [...recentIp, nowIsoForIp], updatedAt: nowIsoForIp }, { merge: true })
        .catch(() => {});
    }

    const limits = getGroupLimits(siteSettings);

    const validated = validateServerGroupSubmissionPayload(body, limits);
    if (!validated.valid || !validated.data) {
      sendJson(res, { success: false, error: validated.error || "Invalid group submission payload." }, 400);
      return;
    }

    const {
      categoryId,
      platform,
      contentType,
      language,
      state,
      district,
      city,
      joinUrl,
    } = validated.data;

    const [
      categorySnap,
      platformSnap,
      contentTypeSnap,
      languageSnap,
      stateSnap,
      districtSnap,
      citySnap,
      dupSnap,
    ] = await Promise.all([
      firestore.collection("categories").doc(categoryId).get().catch(() => null),
      firestore.collection("platforms").where("name", "==", platform).limit(5).get().catch(() => null),
      firestore.collection("contentTypes").where("name", "==", contentType).limit(5).get().catch(() => null),
      firestore.collection("languages").where("name", "==", language).limit(5).get().catch(() => null),
      firestore.collection("states").where("name", "==", state).limit(5).get().catch(() => null),
      firestore.collection("districts").where("name", "==", district).limit(20).get().catch(() => null),
      firestore.collection("cities").where("name", "==", city).limit(20).get().catch(() => null),
      firestore.collection("groups").where("joinUrl", "==", joinUrl).limit(1).get(),
    ]);

    if (categorySnap && categorySnap.exists && isRecordDisabled(categorySnap.data())) {
      sendJson(res, { success: false, error: "Selected category is currently disabled." }, 400);
      return;
    }
    if (!categorySnap || !categorySnap.exists) {
      const inDefaults = DEFAULT_CATEGORIES.some((c) => c.id === categoryId);
      if (!inDefaults) {
        sendJson(res, { success: false, error: "Selected category is invalid or unavailable." }, 400);
        return;
      }
    }

    const platformDocs = Array.isArray(platformSnap?.docs) ? platformSnap.docs.map((d) => d.data()) : [];
    const matchedPlatform = platformDocs.find(
      (p) =>
        String(p.name || "").trim().toLowerCase() === platform.toLowerCase() ||
        normalizePlatformKey(String(p.name || "")) === normalizePlatformKey(platform)
    );
    if (matchedPlatform && isRecordDisabled(matchedPlatform)) {
      sendJson(res, { success: false, error: "Selected platform is currently disabled." }, 400);
      return;
    }
    const defaultPlatform = DEFAULT_PLATFORMS.find(
      (p) => normalizePlatformKey(p.name) === normalizePlatformKey(platform)
    );
    const customInvitePattern =
      (typeof matchedPlatform?.invitePattern === "string" && matchedPlatform.invitePattern) ||
      defaultPlatform?.invitePattern ||
      "";
    const linkCheck = validateInviteLink(joinUrl, platform, customInvitePattern);
    if (!linkCheck.valid) {
      sendJson(res, { success: false, error: linkCheck.error || "Invalid invite link format." }, 400);
      return;
    }

    const contentTypeDocs = Array.isArray(contentTypeSnap?.docs) ? contentTypeSnap.docs.map((d) => d.data()) : [];
    const matchedCt = contentTypeDocs.find(
      (c) => String(c.name || "").trim().toLowerCase() === contentType.toLowerCase()
    );
    if (matchedCt && isRecordDisabled(matchedCt)) {
      sendJson(res, { success: false, error: "Selected content type is currently disabled." }, 400);
      return;
    }

    const languageDocs = Array.isArray(languageSnap?.docs) ? languageSnap.docs.map((d) => d.data()) : [];
    const matchedLang = languageDocs.find(
      (l) => String(l.name || "").trim().toLowerCase() === language.toLowerCase()
    );
    if (matchedLang && isRecordDisabled(matchedLang)) {
      sendJson(res, { success: false, error: "Selected language is currently disabled." }, 400);
      return;
    }

    const stateDocs = Array.isArray(stateSnap?.docs) ? stateSnap.docs.map((d) => d.data()) : [];
    const matchedState = stateDocs.find(
      (s) => String(s.name || "").trim().toLowerCase() === state.toLowerCase()
    );
    if (matchedState && isRecordDisabled(matchedState)) {
      sendJson(res, { success: false, error: "Selected state is currently disabled." }, 400);
      return;
    }

    const districtDocs = Array.isArray(districtSnap?.docs) ? districtSnap.docs.map((d) => d.data()) : [];
    const matchedDistrict = districtDocs.find(
      (d) =>
        String(d.name || "").trim().toLowerCase() === district.toLowerCase() &&
        (!d.stateName || String(d.stateName).trim().toLowerCase() === state.toLowerCase())
    );
    if (matchedDistrict && isRecordDisabled(matchedDistrict)) {
      sendJson(res, { success: false, error: "Selected district is currently disabled." }, 400);
      return;
    }

    const cityDocs = Array.isArray(citySnap?.docs) ? citySnap.docs.map((d) => d.data()) : [];
    const matchedCity = cityDocs.find(
      (c) =>
        String(c.name || "").trim().toLowerCase() === city.toLowerCase() &&
        (!c.stateName || String(c.stateName).trim().toLowerCase() === state.toLowerCase()) &&
        (!c.districtName || String(c.districtName).trim().toLowerCase() === district.toLowerCase())
    );
    if (matchedCity && isRecordDisabled(matchedCity)) {
      sendJson(res, { success: false, error: "Selected city is currently disabled." }, 400);
      return;
    }

    if (dupSnap && !dupSnap.empty) {
      sendJson(res, { success: false, error: "This Invite Link has already been submitted to LinkCloud." }, 409);
      return;
    }

    const groupId = `grp_${Date.now().toString(36)}_${crypto.randomBytes(6).toString("hex")}`;
    const submitterType: "visitor" | "user" = isVisitor ? "visitor" : "user";
    const safeStatus: "pending" | "approved" = isVisitor
      ? "pending"
      : (isWebmaster && body.status === "approved") || limits.autoApproveGroups
      ? "approved"
      : "pending";
    const resolvedName = isVisitor
      ? visitorName
      : String(userData?.displayName || body.submittedByName || decoded?.email || "User").slice(
          0,
          100
        );
    const resolvedEmail = isVisitor
      ? visitorEmail
      : String(userData?.email || decoded?.email || "").slice(0, 150);
    const publicContactPhone =
      !isVisitor &&
      userData?.showPhonePublicly === true &&
      userData?.phoneVerified === true &&
      typeof userData?.phone === "string" &&
      userData.phone.trim()
        ? userData.phone.trim().slice(0, 30)
        : "";

    const { groupDoc, ownershipDoc } = buildSubmissionDocuments({
      groupId,
      validated: validated.data,
      submitterType,
      submittedByUid: uid,
      submitterName: resolvedName,
      submitterEmail: resolvedEmail,
      publicContactPhone,
      status: safeStatus,
      timestampValue: FieldValue.serverTimestamp(),
    });

    const batch = firestore.batch();
    batch.set(firestore.collection("groups").doc(groupId), groupDoc);
    batch.set(firestore.collection("groupOwnership").doc(groupId), ownershipDoc);
    if (isVisitor && emailBucketId) {
      const nowIso = new Date().toISOString();
      batch.set(
        firestore.collection("submissionRateLimits").doc(emailBucketId),
        {
          type: "email",
          timestamps: [...existingEmailTimestamps, nowIso],
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }
    await batch.commit();

    if (isVisitor) {
      const nowIso = new Date().toISOString();
      const appUrl =
        process.env.APP_URL ||
        process.env.SITE_URL ||
        process.env.VITE_APP_URL ||
        "https://community-link-hub.pages.dev";
      const apiKey = process.env.RESEND_API_KEY;
      let mailStatus: "sent" | "skipped" | "failed" = "skipped";
      let mailReason = "not_configured";
      let resendId: string | null = null;
      let errorSummary: string | undefined;

      if (apiKey && apiKey.trim()) {
        const built = buildTransactionalEmail({
          event: "group_submitted",
          recipientName: visitorName,
          groupName: validated.data.name,
          appUrl,
        });
        const emailResult = await sendResendEmailWithRetry({
          apiKey,
          from:
            process.env.RESEND_FROM_EMAIL ||
            process.env.MAIL_FROM ||
            "LinkCloud <noreply@resend.dev>",
          to: visitorEmail,
          subject: built.subject,
          html: built.html,
          text: built.text,
          idempotencyKey: `lc-group-submitted-${groupId}`,
        });
        if (emailResult.sent) {
          mailStatus = "sent";
          mailReason = "delivered";
          resendId = emailResult.id || null;
        } else if (emailResult.skipped) {
          mailStatus = "skipped";
          mailReason = emailResult.reason || "skipped";
        } else {
          mailStatus = "failed";
          mailReason = "provider_error";
          errorSummary = emailResult.errorSummary || "Delivery failed";
        }
      }

      await firestore
        .collection("mail_logs")
        .add({
          event: "group_submitted",
          uid: null,
          groupId,
          recipientMasked: maskEmailAddress(visitorEmail),
          isForced: false,
          actorUid: "visitor",
          actorEmail: "",
          status: mailStatus,
          reason: mailReason,
          ...(resendId ? { resendId } : {}),
          ...(errorSummary ? { errorSummary } : {}),
          createdAt: nowIso,
        })
        .catch(() => {});
    }

    if (safeStatus === "approved") {
      invalidateNodeSeoCaches();
    }

    sendJson(res, {
      success: true,
      id: groupId,
      groupId,
      status: safeStatus,
      submitterType,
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

  const authHeader = String(req.headers.authorization || "");
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (authHeader && !idToken) {
    sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401);
    return;
  }

  const app = getFirebaseAdminApp();
  let authenticatedUid = "";
  let authenticatedName = "";

  if (idToken) {
    if (!app) {
      sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401);
      return;
    }
    try {
      const decoded = await getAuth(app).verifyIdToken(idToken);
      authenticatedUid = decoded.uid;
      const userSnap = await getFirestore(app).collection("users").doc(authenticatedUid).get();
      const userData = userSnap.exists ? userSnap.data() : null;
      authenticatedName = String(
        userData?.displayName || decoded.email || "Registered User"
      ).slice(0, 100);
    } catch {
      sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401);
      return;
    }
  }

  if (!app) {
    sendJson(res, { success: false, error: "Reporting service is temporarily unavailable." }, 503);
    return;
  }

  const firestore = getFirestore(app);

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
