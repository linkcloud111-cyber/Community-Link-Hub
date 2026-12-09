import {
  DEFAULT_CATEGORIES,
  DEFAULT_PLATFORMS,
} from "../../../src/lib/default-taxonomies";
import {
  normalizeBlockedSubmissionEmails,
  resolveSubmissionMode,
} from "../../../src/lib/default-site-settings";
import {
  buildTransactionalEmail,
  maskEmailAddress,
  sendResendEmailWithRetry,
} from "../../../src/lib/email-templates";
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
  validateServerGroupSubmissionPayload,
  validateVisitorEmail,
  verifyTurnstileToken,
} from "../../../src/lib/group-validation";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";
import { jsonResponse, errorResponse, corsPreflightResponse, type Env } from "../email-change/_common";
import { getServiceAccount, verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import {
  firestoreAddDoc,
  firestoreGetDoc,
  firestoreRunQueryField,
  firestoreSetDoc,
} from "../email-change/_firestore";
import { handleAdminFirestoreError } from "../admin/_admin-common";
import { purgeCfSitemapEdgeCache } from "../../sitemap.xml";

const cfIpBurstMap = new Map<string, number[]>();

function checkIsolateIpBurst(ip: string, nowMs: number): boolean {
  const cutoff = nowMs - VISITOR_IP_WINDOW_MS;
  const recent = (cfIpBurstMap.get(ip) || []).filter((ts) => ts >= cutoff);
  if (recent.length >= MAX_VISITOR_IP_SUBMISSIONS_PER_WINDOW) {
    cfIpBurstMap.set(ip, recent);
    return false;
  }
  recent.push(nowMs);
  cfIpBurstMap.set(ip, recent);
  return true;
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get("CF-Connecting-IP");
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const xff = request.headers.get("X-Forwarded-For");
  if (xff && xff.trim()) return xff.split(",")[0].trim();
  return "local";
}

function resolveTurnstileConfig(env: Env): { siteKey: string; secretKey: string; enabled: boolean } {
  const siteKey = String(env.TURNSTILE_SITE_KEY || env.VITE_TURNSTILE_SITE_KEY || "").trim();
  const secretKey = String(env.TURNSTILE_SECRET_KEY || "").trim();
  return {
    siteKey,
    secretKey,
    enabled: Boolean(siteKey && secretKey),
  };
}

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "GET, POST, OPTIONS");
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const cfg = resolveTurnstileConfig(context.env);
  return jsonResponse(
    {
      success: true,
      turnstileEnabled: cfg.enabled,
      turnstileSiteKey: cfg.siteKey,
    },
    200,
    { "Cache-Control": "public, max-age=60" },
    context.request,
    context.env
  );
}

function generateDocId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;
  const fail = (msg: string, status = 400, details?: any) =>
    errorResponse(msg, status, details, {}, request, env);
  const ok = (data: any, status = 200) =>
    jsonResponse(data, status, {}, request, env);

  // Verify Bearer token FIRST when Authorization header is present (401 before 503)
  const authHeader = request.headers.get("Authorization") || "";
  let decoded: { uid: string; email?: string } | null = null;
  if (authHeader) {
    if (!authHeader.startsWith("Bearer ")) {
      return fail("Invalid or expired session. Please sign in again to submit a group.", 401);
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.split(".").length !== 3) {
      return fail("Invalid or expired session. Please sign in again to submit a group.", 401);
    }
    if (!getServiceAccount(env)) {
      return fail(
        "Group submission service is temporarily unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
        503
      );
    }
    try {
      decoded = await verifyFirebaseIdToken(idToken, env);
    } catch {
      return fail("Invalid or expired session. Please sign in again to submit a group.", 401);
    }
  }

  const serviceAccount = getServiceAccount(env);
  if (!serviceAccount) {
    return errorResponse(
      "Group submission service is temporarily unavailable (missing FIREBASE_SERVICE_ACCOUNT_KEY).",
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
    return errorResponse("Invalid JSON payload.", 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return errorResponse("Invalid group submission payload.", 400);
  }

  const uid = decoded?.uid || "";
  const clientIp = getClientIp(request);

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

    if (
      uid &&
      userDoc &&
      (userDoc.status === "suspended" ||
        userDoc.status === "banned" ||
        userDoc.status === "deleted" ||
        userDoc.suspended === true ||
        userDoc.banned === true)
    ) {
      return errorResponse("Your account is restricted from submitting groups.", 403);
    }

    const mode = resolveSubmissionMode(siteSettings);
    if (!isWebmaster) {
      if (mode === "closed") {
        const pausedMsg =
          typeof siteSettings?.submissionsClosedMessage === "string" &&
          siteSettings.submissionsClosedMessage.trim()
            ? siteSettings.submissionsClosedMessage.trim()
            : "Link submissions are temporarily paused by Webmaster.";
        return errorResponse(pausedMsg, 403);
      }
      if (mode === "signin" && !uid) {
        return errorResponse("Authentication required. Please sign in to submit a group.", 401);
      }
    }

    const isVisitor = !uid;
    let visitorName = "";
    let visitorEmail = "";
    let emailBucketId = "";
    let existingEmailTimestamps: string[] = [];

    if (isVisitor) {
      // Honeypot silent/neutral check
      if (hasHoneypotTripped(body)) {
        return errorResponse("Submission could not be processed.", 400);
      }

      const nameCheck = validateFullName(
        typeof body.submitterName === "string" ? body.submitterName : ""
      );
      if (!nameCheck.valid) {
        return errorResponse(nameCheck.error || "Please enter your valid full name.", 400);
      }
      visitorName = nameCheck.formatted;

      const emailCheck = validateVisitorEmail(body.submitterEmail);
      if (!emailCheck.valid) {
        return errorResponse(emailCheck.error || "Please enter a valid email address.", 400);
      }
      visitorEmail = emailCheck.cleanEmail;

      if (body.visitorConsent !== true) {
        return errorResponse(
          "Please agree to the LinkCloud Terms & Conditions and Privacy Policy.",
          400
        );
      }

      const blockedList = normalizeBlockedSubmissionEmails(siteSettings?.blockedSubmissionEmails);
      if (isSubmissionEmailBlocked(visitorEmail, blockedList)) {
        return errorResponse("Unable to process submission with this email address.", 403);
      }

      // Fail closed in public visitor mode when TURNSTILE_SECRET_KEY is not configured
      const turnstileCfg = resolveTurnstileConfig(env);
      if (!turnstileCfg.secretKey) {
        return errorResponse(
          "Anonymous visitor submissions are temporarily unavailable (missing TURNSTILE_SECRET_KEY).",
          503,
          undefined,
          {},
          request,
          env
        );
      }
      const tsCheck = await verifyTurnstileToken({
        secretKey: turnstileCfg.secretKey,
        token: typeof body.turnstileToken === "string" ? body.turnstileToken : "",
        remoteIp: clientIp,
      });
      if (!tsCheck.ok) {
        return errorResponse(
          tsCheck.error || "Security verification failed.",
          tsCheck.misconfigured ? 503 : 400,
          undefined,
          {},
          request,
          env
        );
      }

      const nowMs = Date.now();
      if (!checkIsolateIpBurst(clientIp, nowMs)) {
        return errorResponse(
          "Too many submissions from your network. Please wait a few minutes and try again.",
          429
        );
      }

      const [ipHash, emailHash] = await Promise.all([
        sha256Hex(clientIp),
        sha256Hex(visitorEmail),
      ]);
      const ipBucketId = `ip_${ipHash}`;
      emailBucketId = `email_${emailHash}`;

      const [ipLimitDoc, emailLimitDoc] = await Promise.all([
        firestoreGetDoc(`submissionRateLimits/${ipBucketId}`, env).catch(() => null),
        firestoreGetDoc(`submissionRateLimits/${emailBucketId}`, env).catch(() => null),
      ]);

      const recentIp = filterWindowTimestamps(ipLimitDoc?.timestamps, VISITOR_IP_WINDOW_MS, nowMs);
      if (recentIp.length >= MAX_VISITOR_IP_SUBMISSIONS_PER_WINDOW) {
        return errorResponse(
          "Too many submissions from your network. Please wait a few minutes and try again.",
          429
        );
      }

      existingEmailTimestamps = filterWindowTimestamps(
        emailLimitDoc?.timestamps,
        VISITOR_EMAIL_WINDOW_MS,
        nowMs
      );
      if (existingEmailTimestamps.length >= MAX_VISITOR_EMAIL_SUBMISSIONS_PER_DAY) {
        return errorResponse(
          "This email address has reached the 24-hour limit of 3 community submissions.",
          429
        );
      }

      // Record IP hit so spam attempts consume IP burst budget
      const nowIsoForIp = new Date(nowMs).toISOString();
      await firestoreSetDoc(
        `submissionRateLimits/${ipBucketId}`,
        {
          type: "ip",
          timestamps: [...recentIp, nowIsoForIp],
          updatedAt: nowIsoForIp,
        },
        env,
        true
      ).catch(() => {});
    }

    const limits = getGroupLimits(siteSettings);
    const validated = validateServerGroupSubmissionPayload(body, limits);
    if (!validated.valid || !validated.data) {
      return errorResponse(validated.error || "Invalid group submission payload.", 400);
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

    // Validate active taxonomy & location & platform invitePattern against Firestore
    const [
      categoryDoc,
      platformDocs,
      contentTypeDocs,
      languageDocs,
      stateDocs,
      districtDocs,
      cityDocs,
      existingByUrl,
    ] = await Promise.all([
      firestoreGetDoc(`categories/${categoryId}`, env).catch(() => null),
      firestoreRunQueryField("platforms", "name", "EQUAL", platform, env, 5).catch(() => []),
      firestoreRunQueryField("contentTypes", "name", "EQUAL", contentType, env, 5).catch(() => []),
      firestoreRunQueryField("languages", "name", "EQUAL", language, env, 5).catch(() => []),
      firestoreRunQueryField("states", "name", "EQUAL", state, env, 5).catch(() => []),
      firestoreRunQueryField("districts", "name", "EQUAL", district, env, 20).catch(() => []),
      firestoreRunQueryField("cities", "name", "EQUAL", city, env, 20).catch(() => []),
      firestoreRunQueryField("groups", "joinUrl", "EQUAL", joinUrl, env, 1),
    ]);

    if (categoryDoc && isRecordDisabled(categoryDoc)) {
      return errorResponse("Selected category is currently disabled.", 400);
    }
    if (!categoryDoc) {
      const inDefaults = DEFAULT_CATEGORIES.some((c) => c.id === categoryId);
      if (!inDefaults) {
        return errorResponse("Selected category is invalid or unavailable.", 400);
      }
    }

    const matchedPlatform = platformDocs.find(
      (p) =>
        String(p.name || "").trim().toLowerCase() === platform.toLowerCase() ||
        normalizePlatformKey(String(p.name || "")) === normalizePlatformKey(platform)
    );
    if (matchedPlatform && isRecordDisabled(matchedPlatform)) {
      return errorResponse("Selected platform is currently disabled.", 400);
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
      return errorResponse(linkCheck.error || "Invalid invite link format.", 400);
    }

    const matchedCt = contentTypeDocs.find(
      (c) => String(c.name || "").trim().toLowerCase() === contentType.toLowerCase()
    );
    if (matchedCt && isRecordDisabled(matchedCt)) {
      return errorResponse("Selected content type is currently disabled.", 400);
    }

    const matchedLang = languageDocs.find(
      (l) => String(l.name || "").trim().toLowerCase() === language.toLowerCase()
    );
    if (matchedLang && isRecordDisabled(matchedLang)) {
      return errorResponse("Selected language is currently disabled.", 400);
    }

    const matchedState = stateDocs.find(
      (s) => String(s.name || "").trim().toLowerCase() === state.toLowerCase()
    );
    if (matchedState && isRecordDisabled(matchedState)) {
      return errorResponse("Selected state is currently disabled.", 400);
    }

    const matchedDistrict = districtDocs.find(
      (d) =>
        String(d.name || "").trim().toLowerCase() === district.toLowerCase() &&
        (!d.stateName || String(d.stateName).trim().toLowerCase() === state.toLowerCase())
    );
    if (matchedDistrict && isRecordDisabled(matchedDistrict)) {
      return errorResponse("Selected district is currently disabled.", 400);
    }

    const matchedCity = cityDocs.find(
      (c) =>
        String(c.name || "").trim().toLowerCase() === city.toLowerCase() &&
        (!c.stateName || String(c.stateName).trim().toLowerCase() === state.toLowerCase()) &&
        (!c.districtName || String(c.districtName).trim().toLowerCase() === district.toLowerCase())
    );
    if (matchedCity && isRecordDisabled(matchedCity)) {
      return errorResponse("Selected city is currently disabled.", 400);
    }

    if (existingByUrl.length > 0) {
      return errorResponse("This Invite Link has already been submitted to LinkCloud.", 409);
    }

    const groupId = generateDocId("grp");
    const nowIso = new Date().toISOString();

    const submitterType: "visitor" | "user" = isVisitor ? "visitor" : "user";
    const safeStatus: "pending" | "approved" = isVisitor
      ? "pending"
      : (isWebmaster && body.status === "approved") || limits.autoApproveGroups
      ? "approved"
      : "pending";

    const resolvedName = isVisitor
      ? visitorName
      : String(userDoc?.displayName || body.submittedByName || decoded?.email || "User").slice(
          0,
          100
        );
    const resolvedEmail = isVisitor
      ? visitorEmail
      : String(userDoc?.email || decoded?.email || "").slice(0, 150);
    const publicContactPhone =
      !isVisitor &&
      userDoc?.showPhonePublicly === true &&
      userDoc?.phoneVerified === true &&
      typeof userDoc?.phone === "string" &&
      userDoc.phone.trim()
        ? userDoc.phone.trim().slice(0, 30)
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
      timestampValue: nowIso,
    });

    await firestoreSetDoc(`groups/${groupId}`, groupDoc, env, false);
    await firestoreSetDoc(`groupOwnership/${groupId}`, ownershipDoc, env, false).catch((ownErr) => {
      console.warn("[Cloudflare Groups] Ownership doc creation warning:", ownErr?.message);
    });

    if (isVisitor && emailBucketId) {
      await firestoreSetDoc(
        `submissionRateLimits/${emailBucketId}`,
        {
          type: "email",
          timestamps: [...existingEmailTimestamps, nowIso],
          updatedAt: nowIso,
        },
        env,
        true
      ).catch(() => {});

      // Send acknowledgement email to visitor with graceful not_configured fallback + mail_logs
      const appUrl =
        env.APP_URL || env.SITE_URL || env.VITE_APP_URL || "https://community-link-hub.pages.dev";
      const apiKey = env.RESEND_API_KEY;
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
            env.RESEND_FROM_EMAIL || env.MAIL_FROM || "LinkCloud <noreply@resend.dev>",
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

      await firestoreAddDoc(
        "mail_logs",
        {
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
        },
        env
      ).catch(() => {});
    }

    if (safeStatus === "approved") {
      await purgeCfSitemapEdgeCache(request.url).catch(() => {});
    }

    return ok({
      success: true,
      id: groupId,
      groupId,
      status: safeStatus,
      submitterType,
    });
  } catch (err: any) {
    console.error("[Cloudflare Groups] Group submission error:", err?.message || "unexpected");
    return handleAdminFirestoreError(err, "Failed to submit group. Please try again.", request, env);
  }
}
