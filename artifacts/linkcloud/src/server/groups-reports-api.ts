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
} from "../lib/email-templates.ts";
import { createNodeMailStore } from "./mail-store-node.ts";
import {
  dispatchTurnstileAlertEmailsToWebmasters,
  sendMail,
} from "../lib/mail-core.ts";
import {
  MAX_VISITOR_EMAIL_SUBMISSIONS_PER_DAY,
  MAX_VISITOR_IP_SUBMISSIONS_PER_WINDOW,
  VISITOR_EMAIL_WINDOW_MS,
  VISITOR_IP_WINDOW_MS,
  REPORT_IP_WINDOW_MS,
  MAX_REPORTS_PER_IP,
  DUPLICATE_REPORT_COOLDOWN_MS,
  SUPPORT_FORM_IP_WINDOW_MS,
  MAX_SUPPORT_FORM_PER_IP,
  buildSubmissionDocuments,
  filterWindowTimestamps,
  getGroupLimits,
  hasHoneypotTripped,
  isRecordDisabled,
  isSubmissionEmailBlocked,
  normalizeLegacyTagsArray,
  normalizePlatformKey,
  sha256Hex,
  toPublicGroupDto,
  validateComplaintPayload,
  validateContactPayload,
  validateFullName,
  validateInviteLink,
  validateReportPayload,
  validateServerGroupSubmissionPayload,
  validateVisitorEmail,
  verifyTurnstileToken,
} from "../lib/group-validation.ts";
import { invalidateNodeSeoCaches } from "./seo-endpoints.ts";
import { resolveServerWebmasterUid, isConfiguredServerWebmasterUid } from "../lib/webmaster-config.ts";
import { buildCorsHeaders } from "../lib/cors-config.ts";
import { consumeVisitorTurnstileGrant } from "./media-core.ts";
import { computeGroupCounterDeltas } from "../lib/counting.ts";
import { applyCounterDeltasNonNegative } from "./group-counters-core.ts";
import {
  SUBMISSION_AVAILABILITY_COPY,
  TURNSTILE_DIAGNOSTICS_DOC_PATH,
  buildNextTurnstileDiagnosticsDoc,
  buildTurnstileUnconfiguredAlertId,
  resolveServerSubmissionState,
} from "../lib/submission-availability.ts";

const TURNSTILE_ALERT_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const FRIENDLY_VISITOR_UNAVAILABLE_MSG =
  SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].serverErrorMessage;

async function notifyNodeWebmasterTurnstileUnavailableOnce24h(
  firestore: ReturnType<typeof getFirestore>,
  reason: string
): Promise<void> {
  try {
    const markerRef = firestore.collection("submissionRateLimits").doc("alert_turnstile_unavailable_24h");
    const snap = await markerRef.get().catch(() => null);
    const nowMs = Date.now();
    const lastMs = snap && snap.exists ? Number(snap.data()?.lastNotifiedMs || 0) : 0;
    if (lastMs > 0 && nowMs - lastMs < TURNSTILE_ALERT_COOLDOWN_MS) {
      return;
    }
    const nowIso = new Date(nowMs).toISOString();
    await markerRef.set(
      {
        type: "system_alert",
        alertKey: "turnstile_unavailable",
        reason,
        lastNotifiedMs: nowMs,
        lastNotifiedAt: nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await firestore
      .collection("audit_logs")
      .add({
        action: "system_alert_visitor_verification_unavailable",
        actorUid: "system",
        actorEmail: "",
        reason,
        createdAt: nowIso,
      })
      .catch(() => {});

    const wmSnap = await firestore.collection("webmaster").limit(10).get().catch(() => null);
    const targetUids = new Set<string>();
    if (wmSnap && Array.isArray(wmSnap.docs)) {
      for (const doc of wmSnap.docs) {
        if (doc.data()?.active !== false) {
          targetUids.add(doc.id);
        }
      }
    }
    const configuredUid = resolveServerWebmasterUid(process.env as any);
    if (configuredUid) targetUids.add(configuredUid);
    for (const wmUid of targetUids) {
      const alertDocId = buildTurnstileUnconfiguredAlertId(nowMs, wmUid);
      const notifRef = firestore.collection("notifications").doc(alertDocId);
      const payload = {
        userId: wmUid,
        type: "system_alert",
        title:
          SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].webmasterBannerTitle ||
          "Visitor verification is not configured",
        message:
          SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].webmasterBannerMessage ||
          "Public submission mode is selected, but Cloudflare Turnstile keys are missing.",
        read: false,
        createdAt: nowIso,
      };
      if (typeof notifRef.create === "function") {
        await notifRef.create(payload).catch(() => {});
      } else {
        await notifRef.set(payload, { merge: true }).catch(() => {});
      }
    }

    await dispatchTurnstileAlertEmailsToWebmasters(
      createNodeMailStore(firestore),
      process.env as any,
      reason,
      targetUids
    );
  } catch {
    // Non-blocking alert failure
  }
}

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

function sendJson(res: ServerResponse, data: any, status = 200, req?: IncomingMessage) {
  const cors = buildCorsHeaders({
    requestOrigin: typeof req?.headers?.origin === "string" ? req.headers.origin : undefined,
    requestUrl: req?.url,
    env: process.env as any,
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
const ipReportRateMap = new Map<string, { count: number; resetAt: number }>();
const ipVisitorRateMap = new Map<string, number[]>();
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
  groupCooldownMap.set(key, now + DUPLICATE_REPORT_COOLDOWN_MS);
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
    sendJson(res, {}, 204, req);
    return;
  }

  if (req.method === "GET") {
    const cfg = resolveNodeTurnstileConfig();
    res.setHeader("Cache-Control", "no-store");
    sendJson(
      res,
      {
        success: true,
        turnstileEnabled: cfg.enabled,
        turnstileSiteKey: cfg.siteKey,
        siteKeyConfigured: Boolean(cfg.siteKey),
        secretKeyConfigured: Boolean(cfg.secretKey),
      },
      200,
      req
    );
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, { success: false, error: "Method not allowed. Use GET or POST." }, 405, req);
    return;
  }

  const authHeader = String(req.headers.authorization || "");
  let decoded: { uid: string; email?: string } | null = null;
  const app = getFirebaseAdminApp();
  if (authHeader) {
    if (!authHeader.startsWith("Bearer ")) {
      sendJson(res, { success: false, error: "Invalid or expired session. Please sign in again to submit a group." }, 401, req);
      return;
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.split(".").length !== 3) {
      sendJson(res, { success: false, error: "Invalid or expired session. Please sign in again to submit a group." }, 401, req);
      return;
    }
    if (!app) {
      sendJson(
        res,
        {
          success: false,
          error: "Group submission service is temporarily unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
        },
        503,
        req
      );
      return;
    }
    try {
      decoded = await getAuth(app).verifyIdToken(idToken);
    } catch {
      sendJson(res, { success: false, error: "Invalid or expired session. Please sign in again to submit a group." }, 401, req);
      return;
    }
  }

  if (!app) {
    sendJson(
      res,
      {
        success: false,
        error: "Group submission service is temporarily unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
      },
      503,
      req
    );
    return;
  }

  const firestore = getFirestore(app);

  const body = await parseBody(req);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    sendJson(res, { success: false, error: "Invalid group submission payload." }, 400, req);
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
      sendJson(res, { success: false, error: "Your account is restricted from submitting groups." }, 403, req);
      return;
    }

    const mode = resolveSubmissionMode(siteSettings);
    if (!isWebmaster) {
      if (siteSettings?.maintenanceMode === true) {
        const maintMsg =
          typeof siteSettings?.maintenanceMessage === "string" &&
          siteSettings.maintenanceMessage.trim()
            ? siteSettings.maintenanceMessage.trim()
            : "LinkCloud is currently under maintenance. Please try again shortly.";
        sendJson(res, { success: false, error: maintMsg, code: "MAINTENANCE_MODE" }, 503, req);
        return;
      }
      if (mode === "closed") {
        const pausedMsg =
          typeof siteSettings?.submissionsClosedMessage === "string" &&
          siteSettings.submissionsClosedMessage.trim()
            ? siteSettings.submissionsClosedMessage.trim()
            : "Link submissions are temporarily paused by Webmaster.";
        sendJson(res, { success: false, error: pausedMsg }, 403, req);
        return;
      }
      if (mode === "signin" && !uid) {
        sendJson(res, { success: false, error: "Authentication required. Please sign in to submit a group." }, 401, req);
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
        sendJson(res, { success: false, error: "Submission could not be processed." }, 400, req);
        return;
      }

      const nameCheck = validateFullName(
        typeof body.submitterName === "string" ? body.submitterName : ""
      );
      if (!nameCheck.valid) {
        sendJson(res, { success: false, error: nameCheck.error || "Please enter your valid full name." }, 400, req);
        return;
      }
      visitorName = nameCheck.formatted;

      const emailCheck = validateVisitorEmail(body.submitterEmail);
      if (!emailCheck.valid) {
        sendJson(res, { success: false, error: emailCheck.error || "Please enter a valid email address." }, 400, req);
        return;
      }
      visitorEmail = emailCheck.cleanEmail;

      if (body.visitorConsent !== true) {
        sendJson(res, { success: false, error: "Please agree to the LinkCloud Terms & Conditions and Privacy Policy." }, 400, req);
        return;
      }

      const blockedList = normalizeBlockedSubmissionEmails(siteSettings?.blockedSubmissionEmails);
      if (isSubmissionEmailBlocked(visitorEmail, blockedList)) {
        sendJson(res, { success: false, error: "Unable to process submission with this email address." }, 403, req);
        return;
      }

      const turnstileCfg = resolveNodeTurnstileConfig();
      const serverState = resolveServerSubmissionState(mode, process.env);
      const recordTurnstileOutcome = async (outcome: string) => {
        try {
          const ref = firestore.doc(TURNSTILE_DIAGNOSTICS_DOC_PATH);
          const snap = await ref.get().catch(() => null);
          const next = buildNextTurnstileDiagnosticsDoc(
            snap?.exists ? (snap.data() as Record<string, any>) : null,
            outcome
          );
          await ref.set(next);
        } catch {
          // Non-blocking sanitized counter write
        }
      };

      if (!turnstileCfg.siteKey || !turnstileCfg.secretKey) {
        const missingReason = !turnstileCfg.secretKey ? "missing_secret" : "missing_site_key";
        await Promise.allSettled([
          recordTurnstileOutcome(missingReason),
          notifyNodeWebmasterTurnstileUnavailableOnce24h(
            firestore,
            serverState.missingVarNames.join(",") || missingReason
          ),
        ]);
        sendJson(
          res,
          {
            success: false,
            error: FRIENDLY_VISITOR_UNAVAILABLE_MSG,
            code: "VISITOR_VERIFICATION_UNAVAILABLE",
            signInUrl: "/login?redirect=%2Fsubmit",
          },
          503,
          req
        );
        return;
      }
      const grantRaw = typeof body.turnstileGrant === "string" ? body.turnstileGrant.trim() : "";
      let grantedByMediaSign = false;
      if (grantRaw) {
        grantedByMediaSign = await consumeVisitorTurnstileGrant({
          store: createNodeMailStore(firestore),
          grant: grantRaw,
          clientIp,
        });
      }
      if (!grantedByMediaSign) {
        const hostHeader = String(req.headers.host || "").split(":")[0].trim();
        const tsCheck = await verifyTurnstileToken({
          secretKey: turnstileCfg.secretKey,
          token: typeof body.turnstileToken === "string" ? body.turnstileToken : "",
          remoteIp: clientIp,
          expectedHostname: hostHeader,
        });
        if (!tsCheck.ok) {
          await recordTurnstileOutcome(tsCheck.reasonCode || "other_error");
          if (tsCheck.misconfigured || tsCheck.serviceUnavailable) {
            await notifyNodeWebmasterTurnstileUnavailableOnce24h(
              firestore,
              tsCheck.reasonCode ||
                (tsCheck.misconfigured ? "misconfigured" : "turnstile_siteverify_unavailable")
            );
            sendJson(
              res,
              {
                success: false,
                error: FRIENDLY_VISITOR_UNAVAILABLE_MSG,
                code: "VISITOR_VERIFICATION_UNAVAILABLE",
                signInUrl: "/login?redirect=%2Fsubmit",
              },
              503,
              req
            );
            return;
          }
          sendJson(
            res,
            { success: false, error: tsCheck.error || "Verification check did not pass. Please retry." },
            400,
            req
          );
          return;
        }
        await recordTurnstileOutcome("ok");
      }

      const nowMs = Date.now();
      if (!checkNodeVisitorIpBurst(clientIp, nowMs)) {
        sendJson(
          res,
          { success: false, error: "Too many submissions from your network. Please wait a few minutes and try again." },
          429,
          req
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
          429,
          req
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
          429,
          req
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
      sendJson(res, { success: false, error: validated.error || "Invalid group submission payload." }, 400, req);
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
      sendJson(res, { success: false, error: "Selected category is currently disabled." }, 400, req);
      return;
    }
    if (!categorySnap || !categorySnap.exists) {
      const inDefaults = DEFAULT_CATEGORIES.some((c) => c.id === categoryId);
      if (!inDefaults) {
        sendJson(res, { success: false, error: "Selected category is invalid or unavailable." }, 400, req);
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
      sendJson(res, { success: false, error: "Selected platform is currently disabled." }, 400, req);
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
      sendJson(res, { success: false, error: linkCheck.error || "Invalid invite link format." }, 400, req);
      return;
    }

    const contentTypeDocs = Array.isArray(contentTypeSnap?.docs) ? contentTypeSnap.docs.map((d) => d.data()) : [];
    const matchedCt = contentTypeDocs.find(
      (c) => String(c.name || "").trim().toLowerCase() === contentType.toLowerCase()
    );
    if (matchedCt && isRecordDisabled(matchedCt)) {
      sendJson(res, { success: false, error: "Selected content type is currently disabled." }, 400, req);
      return;
    }

    const languageDocs = Array.isArray(languageSnap?.docs) ? languageSnap.docs.map((d) => d.data()) : [];
    const matchedLang = languageDocs.find(
      (l) => String(l.name || "").trim().toLowerCase() === language.toLowerCase()
    );
    if (matchedLang && isRecordDisabled(matchedLang)) {
      sendJson(res, { success: false, error: "Selected language is currently disabled." }, 400, req);
      return;
    }

    const stateDocs = Array.isArray(stateSnap?.docs) ? stateSnap.docs.map((d) => d.data()) : [];
    const matchedState = stateDocs.find(
      (s) => String(s.name || "").trim().toLowerCase() === state.toLowerCase()
    );
    if (matchedState && isRecordDisabled(matchedState)) {
      sendJson(res, { success: false, error: "Selected state is currently disabled." }, 400, req);
      return;
    }

    const districtDocs = Array.isArray(districtSnap?.docs) ? districtSnap.docs.map((d) => d.data()) : [];
    const matchedDistrict = districtDocs.find(
      (d) =>
        String(d.name || "").trim().toLowerCase() === district.toLowerCase() &&
        (!d.stateName || String(d.stateName).trim().toLowerCase() === state.toLowerCase())
    );
    if (matchedDistrict && isRecordDisabled(matchedDistrict)) {
      sendJson(res, { success: false, error: "Selected district is currently disabled." }, 400, req);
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
      sendJson(res, { success: false, error: "Selected city is currently disabled." }, 400, req);
      return;
    }

    if (dupSnap && !dupSnap.empty) {
      sendJson(res, { success: false, error: "This Invite Link has already been submitted to LinkCloud." }, 409, req);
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

    const createDeltas = computeGroupCounterDeltas(null, {
      id: groupId,
      status: safeStatus,
      hidden: false,
      categoryId,
      platform,
      state,
      district,
      city,
      ownerUid: isVisitor ? "" : uid,
    });
    await applyCounterDeltasNonNegative(
      {
        getDoc: async (docPath) => {
          const snap = await firestore.doc(docPath).get();
          return snap.exists ? ((snap.data() || {}) as Record<string, any>) : null;
        },
        setDocMerge: async (docPath, data) => {
          await firestore.doc(docPath).set(data, { merge: true });
        },
        listCollection: async (col, maxDocs) => {
          const snap = await firestore.collection(col).limit(maxDocs).get();
          return snap.docs.map((d) => ({ ...(d.data() || {}), id: d.id }));
        },
      },
      createDeltas,
      new Date().toISOString()
    ).catch(() => {});

    if (isVisitor) {
      const appUrl =
        process.env.APP_URL ||
        process.env.SITE_URL ||
        process.env.VITE_APP_URL ||
        "https://community-link-hub.pages.dev";
      const built = buildTransactionalEmail({
        event: "group_submitted",
        recipientName: visitorName,
        groupName: validated.data.name,
        appUrl,
      });
      await sendMail(createNodeMailStore(firestore), process.env as any, {
        event: "group_submitted",
        to: visitorEmail,
        recipientName: visitorName,
        groupId,
        subject: built.subject,
        html: built.html,
        text: built.text,
        uid: null,
        actorUid: "visitor",
        actorEmail: "",
        isForced: false,
        critical: false,
        idempotencyKey: `lc-group-submitted-${groupId}`,
      }).catch(() => {});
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
    }, 200, req);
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
      isTransient ? 503 : 500,
      req
    );
  }
}

export async function handleReportSubmitRequest(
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

  const clientIp = getClientIp(req);
  if (!checkIpRateLimit(clientIp)) {
    sendJson(res, { success: false, error: "Too many reports submitted. Please try again later." }, 429, req);
    return;
  }

  // Token-First check BEFORE checking server SA config (401 before 503)
  const authHeader = String(req.headers.authorization || "");
  const app = getFirebaseAdminApp();
  let authenticatedUid = "";
  let authenticatedName = "";

  if (authHeader) {
    if (!authHeader.startsWith("Bearer ")) {
      sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401, req);
      return;
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.split(".").length !== 3) {
      sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401, req);
      return;
    }
    if (!app) {
      sendJson(
        res,
        { success: false, error: "Reporting service is temporarily unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY)." },
        503,
        req
      );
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
      sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401, req);
      return;
    }
  }

  if (!app) {
    sendJson(
      res,
      { success: false, error: "Reporting service is temporarily unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY)." },
      503,
      req
    );
    return;
  }

  const body = await parseBody(req);
  const groupId = typeof body.groupId === "string" ? body.groupId.trim() : "";
  if (!groupId || groupId.length > 128) {
    sendJson(res, { success: false, error: "Valid groupId is required." }, 400, req);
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
    sendJson(res, { success: false, error: firstError, fieldErrors: validation.errors }, 400, req);
    return;
  }

  try {
    const [siteSnap, groupSnap] = await Promise.all([
      firestore.doc("settings/site").get(),
      firestore.collection("groups").doc(groupId).get(),
    ]);

    const siteSettings = siteSnap.exists ? siteSnap.data() : null;
    if (siteSettings && siteSettings.maintenanceMode === true) {
      sendJson(
        res,
        {
          success: false,
          error:
            (typeof siteSettings.maintenanceMessage === "string" && siteSettings.maintenanceMessage.trim()) ||
            "LinkCloud is currently under maintenance. Please try again shortly.",
          code: "MAINTENANCE_MODE",
        },
        503,
        req
      );
      return;
    }
    if (siteSettings && siteSettings.reportSystemEnabled === false) {
      sendJson(res, { success: false, error: "Abuse reporting is currently disabled by the webmaster." }, 403, req);
      return;
    }

    if (!groupSnap.exists) {
      sendJson(res, { success: false, error: "Target group was not found." }, 404, req);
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
        429,
        req
      );
      return;
    }

    // Durable Firestore rate limits across restarts / multiple instances
    const nowMs = Date.now();
    const [ipHash, cdHash] = await Promise.all([
      sha256Hex(clientIp),
      sha256Hex(cooldownKey),
    ]);
    const ipBucketId = `report_ip_${ipHash}`;
    const cdBucketId = `report_cd_${cdHash}`;

    const [ipLimitSnap, cdLimitSnap] = await Promise.all([
      firestore.collection("submissionRateLimits").doc(ipBucketId).get().catch(() => null),
      firestore.collection("submissionRateLimits").doc(cdBucketId).get().catch(() => null),
    ]);

    const recentIp = filterWindowTimestamps(
      ipLimitSnap && ipLimitSnap.exists ? ipLimitSnap.data()?.timestamps : [],
      REPORT_IP_WINDOW_MS,
      nowMs
    );
    if (recentIp.length >= MAX_REPORTS_PER_IP) {
      sendJson(res, { success: false, error: "Too many reports submitted. Please try again later." }, 429, req);
      return;
    }

    const recentCd = filterWindowTimestamps(
      cdLimitSnap && cdLimitSnap.exists ? cdLimitSnap.data()?.timestamps : [],
      DUPLICATE_REPORT_COOLDOWN_MS,
      nowMs
    );
    if (recentCd.length > 0) {
      sendJson(
        res,
        {
          success: false,
          error: "You have already reported this group recently. Please wait before submitting again.",
        },
        429,
        req
      );
      return;
    }

    const groupData = groupSnap.data() || {};
    const reportId = `rep_${Date.now().toString(36)}_${crypto.randomBytes(6).toString("hex")}`;
    const nowIso = new Date(nowMs).toISOString();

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
    batch.set(
      firestore.collection("submissionRateLimits").doc(ipBucketId),
      { type: "report_ip", timestamps: [...recentIp, nowIso], updatedAt: nowIso },
      { merge: true }
    );
    batch.set(
      firestore.collection("submissionRateLimits").doc(cdBucketId),
      { type: "report_cooldown", timestamps: [nowIso], updatedAt: nowIso },
      { merge: true }
    );
    await batch.commit();

    sendJson(res, {
      success: true,
      id: reportId,
    }, 200, req);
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
      isTransient ? 503 : 500,
      req
    );
  }
}

export async function handleContactSubmitRequest(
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
  const app = getFirebaseAdminApp();
  let uid = "";
  if (authHeader) {
    if (!authHeader.startsWith("Bearer ")) {
      sendJson(res, { success: false, error: "Invalid authentication token." }, 401, req);
      return;
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.split(".").length !== 3) {
      sendJson(res, { success: false, error: "Invalid authentication token." }, 401, req);
      return;
    }
    if (!app) {
      sendJson(
        res,
        { success: false, error: "Contact service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY)." },
        503,
        req
      );
      return;
    }
    try {
      const decoded = await getAuth(app).verifyIdToken(idToken);
      uid = decoded.uid;
    } catch {
      sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401, req);
      return;
    }
  }

  if (!app) {
    sendJson(
      res,
      { success: false, error: "Contact service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY)." },
      503,
      req
    );
    return;
  }

  const body = await parseBody(req);
  if (hasHoneypotTripped(body)) {
    sendJson(res, { success: false, error: "Submission could not be processed." }, 400, req);
    return;
  }

  const validation = validateContactPayload(body);
  if (!validation.valid || !validation.cleanData) {
    sendJson(res, { success: false, error: validation.error || "Invalid contact form payload." }, 400, req);
    return;
  }

  const firestore = getFirestore(app);
  const clientIp = getClientIp(req);

  try {
    const [siteSnap, webmasterSnap, userSnap] = await Promise.all([
      firestore.doc("settings/site").get(),
      uid ? firestore.collection("webmaster").doc(uid).get() : Promise.resolve(null),
      uid ? firestore.collection("users").doc(uid).get() : Promise.resolve(null),
    ]);
    const siteSettings = siteSnap.exists ? siteSnap.data() : null;
    const isWebmaster = Boolean(
      uid &&
        (isConfiguredServerWebmasterUid(uid, process.env) ||
          userSnap?.data()?.role === "webmaster" ||
          (webmasterSnap?.exists && webmasterSnap.data()?.active !== false))
    );

    if (!isWebmaster && siteSettings?.maintenanceMode === true) {
      sendJson(
        res,
        {
          success: false,
          error:
            (typeof siteSettings?.maintenanceMessage === "string" && siteSettings.maintenanceMessage.trim()) ||
            "LinkCloud is currently under maintenance. Please try again shortly.",
          code: "MAINTENANCE_MODE",
        },
        503,
        req
      );
      return;
    }

    if (!isWebmaster && siteSettings && siteSettings.contactFormEnabled === false) {
      sendJson(res, { success: false, error: "Contact support form is temporarily disabled by Webmaster." }, 403, req);
      return;
    }

    const nowMs = Date.now();
    const ipHash = await sha256Hex(clientIp);
    const ipBucketId = `contact_ip_${ipHash}`;
    const ipLimitSnap = await firestore.collection("submissionRateLimits").doc(ipBucketId).get().catch(() => null);
    const recentIp = filterWindowTimestamps(
      ipLimitSnap && ipLimitSnap.exists ? ipLimitSnap.data()?.timestamps : [],
      SUPPORT_FORM_IP_WINDOW_MS,
      nowMs
    );
    if (recentIp.length >= MAX_SUPPORT_FORM_PER_IP) {
      sendJson(res, { success: false, error: "Too many messages sent. Please wait before trying again." }, 429, req);
      return;
    }

    const contactId = `cnt_${Date.now().toString(36)}_${crypto.randomBytes(6).toString("hex")}`;
    const nowIso = new Date(nowMs).toISOString();
    const batch = firestore.batch();
    batch.set(firestore.collection("contacts").doc(contactId), {
      name: validation.cleanData.name,
      email: validation.cleanData.email,
      phone: validation.cleanData.phone,
      subject: validation.cleanData.subject,
      message: validation.cleanData.message,
      status: "unread",
      ...(uid ? { submittedBy: uid } : {}),
      createdAt: FieldValue.serverTimestamp(),
    });
    batch.set(
      firestore.collection("submissionRateLimits").doc(ipBucketId),
      { type: "contact_ip", timestamps: [...recentIp, nowIso], updatedAt: nowIso },
      { merge: true }
    );
    await batch.commit();

    sendJson(res, { success: true, id: contactId }, 200, req);
  } catch (err: any) {
    const isTransient = isTransientFirestoreError(err);
    sendJson(
      res,
      {
        success: false,
        error: isTransient
          ? "Database service is temporarily busy. Please try again shortly."
          : "Failed to send message. Please try again.",
      },
      isTransient ? 503 : 500,
      req
    );
  }
}

export async function handleComplaintSubmitRequest(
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
  const app = getFirebaseAdminApp();
  let uid = "";
  if (authHeader) {
    if (!authHeader.startsWith("Bearer ")) {
      sendJson(res, { success: false, error: "Invalid authentication token." }, 401, req);
      return;
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.split(".").length !== 3) {
      sendJson(res, { success: false, error: "Invalid authentication token." }, 401, req);
      return;
    }
    if (!app) {
      sendJson(
        res,
        { success: false, error: "Complaint service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY)." },
        503,
        req
      );
      return;
    }
    try {
      const decoded = await getAuth(app).verifyIdToken(idToken);
      uid = decoded.uid;
    } catch {
      sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401, req);
      return;
    }
  }

  if (!app) {
    sendJson(
      res,
      { success: false, error: "Complaint service unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY)." },
      503,
      req
    );
    return;
  }

  const body = await parseBody(req);
  if (hasHoneypotTripped(body)) {
    sendJson(res, { success: false, error: "Submission could not be processed." }, 400, req);
    return;
  }

  const validation = validateComplaintPayload({ ...body, isSignedIn: Boolean(uid) });
  if (!validation.valid || !validation.cleanData) {
    sendJson(res, { success: false, error: validation.error || "Invalid grievance payload." }, 400, req);
    return;
  }

  const firestore = getFirestore(app);
  const clientIp = getClientIp(req);

  try {
    const [siteSnap, webmasterSnap, userSnap] = await Promise.all([
      firestore.doc("settings/site").get(),
      uid ? firestore.collection("webmaster").doc(uid).get() : Promise.resolve(null),
      uid ? firestore.collection("users").doc(uid).get() : Promise.resolve(null),
    ]);
    const siteSettings = siteSnap.exists ? siteSnap.data() : null;
    const isWebmaster = Boolean(
      uid &&
        (isConfiguredServerWebmasterUid(uid, process.env) ||
          userSnap?.data()?.role === "webmaster" ||
          (webmasterSnap?.exists && webmasterSnap.data()?.active !== false))
    );

    if (!isWebmaster && siteSettings?.maintenanceMode === true) {
      sendJson(
        res,
        {
          success: false,
          error:
            (typeof siteSettings?.maintenanceMessage === "string" && siteSettings.maintenanceMessage.trim()) ||
            "LinkCloud is currently under maintenance. Please try again shortly.",
          code: "MAINTENANCE_MODE",
        },
        503,
        req
      );
      return;
    }

    if (!isWebmaster && siteSettings && siteSettings.complaintSystemEnabled === false) {
      sendJson(
        res,
        { success: false, error: "Grievance and complaint submissions are temporarily disabled by Webmaster." },
        403,
        req
      );
      return;
    }

    const nowMs = Date.now();
    const ipHash = await sha256Hex(clientIp);
    const ipBucketId = `complaint_ip_${ipHash}`;
    const ipLimitSnap = await firestore.collection("submissionRateLimits").doc(ipBucketId).get().catch(() => null);
    const recentIp = filterWindowTimestamps(
      ipLimitSnap && ipLimitSnap.exists ? ipLimitSnap.data()?.timestamps : [],
      SUPPORT_FORM_IP_WINDOW_MS,
      nowMs
    );
    if (recentIp.length >= MAX_SUPPORT_FORM_PER_IP) {
      sendJson(res, { success: false, error: "Too many complaints submitted. Please wait before trying again." }, 429, req);
      return;
    }

    const complaintId = `GRV-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const nowIso = new Date(nowMs).toISOString();
    const batch = firestore.batch();
    batch.set(firestore.collection("complaints").doc(complaintId), {
      name: validation.cleanData.name,
      email: validation.cleanData.email,
      phone: validation.cleanData.phone,
      category: validation.cleanData.category,
      ...(validation.cleanData.listingRef ? { listingRef: validation.cleanData.listingRef } : {}),
      ...(validation.cleanData.evidenceLinks.length > 0
        ? { evidenceLinks: validation.cleanData.evidenceLinks }
        : {}),
      subject: validation.cleanData.subject,
      message: validation.cleanData.message,
      status: "received",
      ...(uid ? { submittedBy: uid } : {}),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    batch.set(
      firestore.collection("submissionRateLimits").doc(ipBucketId),
      { type: "complaint_ip", timestamps: [...recentIp, nowIso], updatedAt: nowIso },
      { merge: true }
    );
    await batch.commit();

    sendJson(res, { success: true, id: complaintId }, 200, req);
  } catch (err: any) {
    const isTransient = isTransientFirestoreError(err);
    sendJson(
      res,
      {
        success: false,
        error: isTransient
          ? "Database service is temporarily busy. Please try again shortly."
          : "Failed to submit complaint. Please try again.",
      },
      isTransient ? 503 : 500,
      req
    );
  }
}

export async function handleGroupDetailRequest(
  req: IncomingMessage,
  res: ServerResponse
) {
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    sendJson(res, {}, 204, req);
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, { success: false, error: "Method not allowed. Use GET." }, 405, req);
    return;
  }

  let groupId = "";
  try {
    const parsed = new URL(req.url || "/", "http://localhost");
    groupId = (parsed.searchParams.get("id") || "").trim();
  } catch {
    sendJson(res, { success: false, error: "Invalid request URL." }, 400, req);
    return;
  }
  if (!/^[A-Za-z0-9_-]{2,128}$/.test(groupId)) {
    sendJson(res, { success: false, error: "Invalid group identifier." }, 400, req);
    return;
  }

  const app = getFirebaseAdminApp();
  if (!app) {
    res.setHeader("Cache-Control", "no-store");
    sendJson(res, { success: false, code: "SERVICE_UNAVAILABLE", error: "Group detail service unavailable." }, 503, req);
    return;
  }

  const authHeader = typeof req.headers.authorization === "string" ? req.headers.authorization : "";
  let callerUid = "";
  if (authHeader) {
    if (!authHeader.startsWith("Bearer ")) {
      res.setHeader("Cache-Control", "no-store");
      sendJson(res, { success: false, error: "Invalid authentication token." }, 401, req);
      return;
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.split(".").length !== 3) {
      res.setHeader("Cache-Control", "no-store");
      sendJson(res, { success: false, error: "Invalid authentication token." }, 401, req);
      return;
    }
    try {
      const decoded = await getAuth(app).verifyIdToken(idToken);
      callerUid = decoded.uid;
    } catch {
      res.setHeader("Cache-Control", "no-store");
      sendJson(res, { success: false, error: "Invalid or expired authentication token." }, 401, req);
      return;
    }
  }

  try {
    const firestore = getFirestore(app);
    const [groupSnap, ownSnap, siteSnap, userSnap, wmSnap] = await Promise.all([
      firestore.collection("groups").doc(groupId).get(),
      callerUid ? firestore.collection("groupOwnership").doc(groupId).get().catch(() => null) : Promise.resolve(null),
      firestore.collection("settings").doc("site").get().catch(() => null),
      callerUid ? firestore.collection("users").doc(callerUid).get().catch(() => null) : Promise.resolve(null),
      callerUid ? firestore.collection("webmaster").doc(callerUid).get().catch(() => null) : Promise.resolve(null),
    ]);

    if (!groupSnap.exists) {
      res.setHeader("Cache-Control", "no-store");
      sendJson(res, { success: false, error: "Community not found." }, 404, req);
      return;
    }

    const groupDoc = (groupSnap.data() || {}) as Record<string, any>;
    const ownDoc = ownSnap && ownSnap.exists ? ((ownSnap.data() || {}) as Record<string, any>) : null;
    const siteSettings = siteSnap && siteSnap.exists ? ((siteSnap.data() || {}) as Record<string, any>) : null;
    const userDoc = userSnap && userSnap.exists ? ((userSnap.data() || {}) as Record<string, any>) : null;
    const wmDoc = wmSnap && wmSnap.exists ? ((wmSnap.data() || {}) as Record<string, any>) : null;

    const isWebmaster = Boolean(
      callerUid &&
        (isConfiguredServerWebmasterUid(callerUid, process.env as any) ||
          userDoc?.role === "webmaster" ||
          (wmDoc && wmDoc.active !== false))
    );

    const legacyUid = String(
      groupDoc.submittedBy ||
        groupDoc.submitterUid ||
        groupDoc.ownerUid ||
        groupDoc.ownerId ||
        groupDoc.userId ||
        ""
    ).trim();
    const resolvedOwnerUid = String(ownDoc?.submittedBy || ownDoc?.ownerUid || legacyUid || "").trim();
    const isOwner = Boolean(callerUid && resolvedOwnerUid && resolvedOwnerUid !== "deleted" && resolvedOwnerUid === callerUid);

    const isApprovedPublic = groupDoc.status === "approved" && groupDoc.hidden !== true;
    const directoryPaused = siteSettings?.publicDirectoryEnabled === false;

    if ((!isApprovedPublic || directoryPaused) && !isOwner && !isWebmaster) {
      res.setHeader("Cache-Control", "no-store");
      sendJson(res, { success: false, restricted: true, error: "Access restricted." }, 403, req);
      return;
    }

    const normalizedRaw = {
      ...groupDoc,
      id: groupDoc.id || groupId,
      tags: normalizeLegacyTagsArray(groupDoc.tags),
      linkStatus:
        typeof groupDoc.linkStatus === "string" && groupDoc.linkStatus.trim().toLowerCase() === "inactive"
          ? "inactive"
          : "active",
    };

    const viewerRole: "public" | "owner" | "webmaster" = isWebmaster
      ? "webmaster"
      : isOwner
        ? "owner"
        : "public";

    const dto = toPublicGroupDto(normalizedRaw, {
      includeOwnerStatus: viewerRole === "owner" || viewerRole === "webmaster",
    });

    const payload: Record<string, any> = {
      success: true,
      viewerRole,
      isOwner,
      group: dto,
    };

    if (isWebmaster) {
      payload.ownership = {
        groupId,
        submittedBy: resolvedOwnerUid === "deleted" ? "" : resolvedOwnerUid,
        submittedByName: String(ownDoc?.submittedByName || groupDoc.submittedByName || "").trim(),
        submittedByEmail: String(ownDoc?.submittedByEmail || groupDoc.submittedByEmail || "").trim(),
        submitterType:
          ownDoc?.submitterType === "visitor" || groupDoc.submitterType === "visitor" || !resolvedOwnerUid
            ? "visitor"
            : "user",
      };
    }

    res.setHeader("Cache-Control", callerUid ? "private, no-store" : "public, max-age=30, stale-while-revalidate=120");
    res.setHeader("Vary", "Authorization");
    sendJson(res, payload, 200, req);
  } catch (err: any) {
    console.error("[Node Groups] Detail error:", err?.name || "Error");
    res.setHeader("Cache-Control", "no-store");
    sendJson(res, { success: false, error: "Failed to load community details." }, 500, req);
  }
}

