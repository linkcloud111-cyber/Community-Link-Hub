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
} from "../../../src/lib/email-templates";
import { createCfMailStore } from "../_mail-store";
import {
  dispatchTurnstileAlertEmailsToWebmasters,
  sendMail,
} from "../../../src/lib/mail-core";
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
import {
  BLOCKED_LINKS_COLLECTION,
  GROUP_LINKS_COLLECTION,
  computeInviteLinkHash,
  normalizeInviteLink,
} from "../../../src/lib/link-index";
import { isConfiguredServerWebmasterUid, resolveServerWebmasterUid } from "../../../src/lib/webmaster-config";
import { jsonResponse, errorResponse, corsPreflightResponse, type Env } from "../email-change/_common";
import { getServiceAccount, verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import {
  firestoreAddDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestoreRunQueryField,
  firestoreSetDoc,
} from "../email-change/_firestore";
import { handleAdminFirestoreError } from "../admin/_admin-common";
import { invalidateCfDirectoryCaches } from "../../_cache";
import { consumeVisitorTurnstileGrant } from "../../../src/server/media-core";
import { computeGroupCounterDeltas } from "../../../src/lib/counting";
import { applyCounterDeltasNonNegative } from "../../../src/server/group-counters-core";
import {
  SUBMISSION_AVAILABILITY_COPY,
  TURNSTILE_DIAGNOSTICS_DOC_PATH,
  buildNextTurnstileDiagnosticsDoc,
  buildTurnstileUnconfiguredAlertId,
  resolveServerSubmissionState,
} from "../../../src/lib/submission-availability";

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
      siteKeyConfigured: Boolean(cfg.siteKey),
      secretKeyConfigured: Boolean(cfg.secretKey),
    },
    200,
    { "Cache-Control": "no-store" },
    context.request,
    context.env
  );
}

async function recordTurnstileOutcome(outcome: string, env: Env): Promise<void> {
  try {
    const prev = await firestoreGetDoc(TURNSTILE_DIAGNOSTICS_DOC_PATH, env).catch(() => null);
    const next = buildNextTurnstileDiagnosticsDoc(prev, outcome);
    await firestoreSetDoc(TURNSTILE_DIAGNOSTICS_DOC_PATH, next, env, false);
  } catch {
    // Non-blocking sanitized counter write
  }
}

function generateDocId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

const TURNSTILE_ALERT_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const FRIENDLY_VISITOR_UNAVAILABLE_MSG =
  SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].serverErrorMessage;

async function notifyWebmasterTurnstileUnavailableOnce24h(
  reason: string,
  env: Env
): Promise<void> {
  try {
    const markerId = "submissionRateLimits/alert_turnstile_unavailable_24h";
    const existing = await firestoreGetDoc(markerId, env).catch(() => null);
    const nowMs = Date.now();
    const lastMs = Number(existing?.lastNotifiedMs || 0);
    if (lastMs > 0 && nowMs - lastMs < TURNSTILE_ALERT_COOLDOWN_MS) {
      return;
    }
    const nowIso = new Date(nowMs).toISOString();
    await firestoreSetDoc(
      markerId,
      {
        type: "system_alert",
        alertKey: "turnstile_unavailable",
        reason,
        lastNotifiedMs: nowMs,
        lastNotifiedAt: nowIso,
        updatedAt: nowIso,
      },
      env,
      true
    );
    await firestoreAddDoc(
      "audit_logs",
      {
        action: "system_alert_visitor_verification_unavailable",
        actorUid: "system",
        actorEmail: "",
        reason,
        createdAt: nowIso,
      },
      env
    ).catch(() => {});

    const webmasterDocs = await firestoreListCollection("webmaster", env, 10).catch(() => []);
    const targetUids = new Set<string>();
    for (const wm of webmasterDocs) {
      if (wm?.active !== false && typeof wm?.id === "string" && wm.id) {
        targetUids.add(wm.id);
      }
    }
    const configuredUid = resolveServerWebmasterUid(env as any);
    if (configuredUid) targetUids.add(configuredUid);
    for (const wmUid of targetUids) {
      const alertDocId = buildTurnstileUnconfiguredAlertId(nowMs, wmUid);
      await firestoreSetDoc(
        `notifications/${alertDocId}`,
        {
          userId: wmUid,
          type: "system_alert",
          title: SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].webmasterBannerTitle || "Visitor verification is not configured",
          message:
            SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].webmasterBannerMessage ||
            "Public submission mode is selected, but Cloudflare Turnstile keys are missing.",
          read: false,
          createdAt: nowIso,
        },
        env,
        true
      ).catch(() => {});
    }

    await dispatchTurnstileAlertEmailsToWebmasters(
      createCfMailStore(env),
      env,
      reason,
      targetUids
    );
  } catch {
    // Non-blocking telemetry/alert failure
  }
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
    return fail("Invalid JSON payload.", 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail("Invalid group submission payload.", 400);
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
      return fail("Your account is restricted from submitting groups.", 403);
    }

    const mode = resolveSubmissionMode(siteSettings);
    if (!isWebmaster) {
      if (siteSettings?.maintenanceMode === true) {
        const maintMsg =
          typeof siteSettings?.maintenanceMessage === "string" &&
          siteSettings.maintenanceMessage.trim()
            ? siteSettings.maintenanceMessage.trim()
            : "LinkCloud is currently under maintenance. Please try again shortly.";
        return fail(maintMsg, 503, { code: "MAINTENANCE_MODE" });
      }
      if (mode === "closed") {
        const pausedMsg =
          typeof siteSettings?.submissionsClosedMessage === "string" &&
          siteSettings.submissionsClosedMessage.trim()
            ? siteSettings.submissionsClosedMessage.trim()
            : "Link submissions are temporarily paused by Webmaster.";
        return fail(pausedMsg, 403);
      }
      if (mode === "signin" && !uid) {
        return fail("Authentication required. Please sign in to submit a group.", 401);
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
        return fail("Submission could not be processed.", 400);
      }

      const nameCheck = validateFullName(
        typeof body.submitterName === "string" ? body.submitterName : ""
      );
      if (!nameCheck.valid) {
        return fail(nameCheck.error || "Please enter your valid full name.", 400);
      }
      visitorName = nameCheck.formatted;

      const emailCheck = validateVisitorEmail(body.submitterEmail);
      if (!emailCheck.valid) {
        return fail(emailCheck.error || "Please enter a valid email address.", 400);
      }
      visitorEmail = emailCheck.cleanEmail;

      if (body.visitorConsent !== true) {
        return fail("Please agree to the LinkCloud Terms & Conditions and Privacy Policy.", 400);
      }

      const blockedList = normalizeBlockedSubmissionEmails(siteSettings?.blockedSubmissionEmails);
      if (isSubmissionEmailBlocked(visitorEmail, blockedList)) {
        return fail("Unable to process submission with this email address.", 403);
      }

      // Fail closed in public visitor mode when TURNSTILE_SITE_KEY or TURNSTILE_SECRET_KEY is missing or unavailable
      const turnstileCfg = resolveTurnstileConfig(env);
      const serverState = resolveServerSubmissionState(mode, env as unknown as Record<string, unknown>);
      if (!turnstileCfg.siteKey || !turnstileCfg.secretKey) {
        const missingReason = !turnstileCfg.secretKey ? "missing_secret" : "missing_site_key";
        await Promise.allSettled([
          recordTurnstileOutcome(missingReason, env),
          notifyWebmasterTurnstileUnavailableOnce24h(
            serverState.missingVarNames.join(",") || missingReason,
            env
          ),
        ]);
        return fail(FRIENDLY_VISITOR_UNAVAILABLE_MSG, 503, {
          code: "VISITOR_VERIFICATION_UNAVAILABLE",
          signInUrl: "/login?redirect=%2Fsubmit",
        });
      }
      const grantRaw = typeof body.turnstileGrant === "string" ? body.turnstileGrant.trim() : "";
      let grantedByMediaSign = false;
      if (grantRaw) {
        grantedByMediaSign = await consumeVisitorTurnstileGrant({
          store: createCfMailStore(env),
          grant: grantRaw,
          clientIp,
        });
      }
      if (!grantedByMediaSign) {
        const requestHost = new URL(request.url).hostname;
        const tsCheck = await verifyTurnstileToken({
          secretKey: turnstileCfg.secretKey,
          token: typeof body.turnstileToken === "string" ? body.turnstileToken : "",
          remoteIp: clientIp,
          expectedHostname: requestHost,
        });
        if (!tsCheck.ok) {
          await recordTurnstileOutcome(tsCheck.reasonCode || "other_error", env);
          if (tsCheck.misconfigured || tsCheck.serviceUnavailable) {
            await notifyWebmasterTurnstileUnavailableOnce24h(
              tsCheck.reasonCode ||
                (tsCheck.misconfigured ? "misconfigured" : "turnstile_siteverify_unavailable"),
              env
            );
            return fail(FRIENDLY_VISITOR_UNAVAILABLE_MSG, 503, {
              code: "VISITOR_VERIFICATION_UNAVAILABLE",
              signInUrl: "/login?redirect=%2Fsubmit",
            });
          }
          return fail(tsCheck.error || "Verification check did not pass. Please retry.", 400);
        }
        await recordTurnstileOutcome("ok", env);
      }

      const nowMs = Date.now();
      if (!checkIsolateIpBurst(clientIp, nowMs)) {
        return fail(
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
        return fail(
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
        return fail(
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
      return fail(validated.error || "Invalid group submission payload.", 400);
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

    const normalizedSubmitLink = normalizeInviteLink(joinUrl);
    const submitLinkHash = normalizedSubmitLink
      ? await computeInviteLinkHash(normalizedSubmitLink)
      : "";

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
      existingLinkIndexDoc,
      blockedLinkDoc,
    ] = await Promise.all([
      firestoreGetDoc(`categories/${categoryId}`, env).catch(() => null),
      firestoreRunQueryField("platforms", "name", "EQUAL", platform, env, 5).catch(() => []),
      firestoreRunQueryField("contentTypes", "name", "EQUAL", contentType, env, 5).catch(() => []),
      firestoreRunQueryField("languages", "name", "EQUAL", language, env, 5).catch(() => []),
      firestoreRunQueryField("states", "name", "EQUAL", state, env, 5).catch(() => []),
      firestoreRunQueryField("districts", "name", "EQUAL", district, env, 20).catch(() => []),
      firestoreRunQueryField("cities", "name", "EQUAL", city, env, 20).catch(() => []),
      firestoreRunQueryField("groups", "joinUrl", "EQUAL", joinUrl, env, 1),
      submitLinkHash
        ? firestoreGetDoc(`${GROUP_LINKS_COLLECTION}/${submitLinkHash}`, env).catch(() => null)
        : Promise.resolve(null),
      submitLinkHash
        ? firestoreGetDoc(`${BLOCKED_LINKS_COLLECTION}/${submitLinkHash}`, env).catch(() => null)
        : Promise.resolve(null),
    ]);

    if (categoryDoc && isRecordDisabled(categoryDoc)) {
      return fail("Selected category is currently disabled.", 400);
    }
    if (!categoryDoc) {
      const inDefaults = DEFAULT_CATEGORIES.some((c) => c.id === categoryId);
      if (!inDefaults) {
        return fail("Selected category is invalid or unavailable.", 400);
      }
    }

    const matchedPlatform = platformDocs.find(
      (p) =>
        String(p.name || "").trim().toLowerCase() === platform.toLowerCase() ||
        normalizePlatformKey(String(p.name || "")) === normalizePlatformKey(platform)
    );
    if (matchedPlatform && isRecordDisabled(matchedPlatform)) {
      return fail("Selected platform is currently disabled.", 400);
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
      return fail(linkCheck.error || "Invalid invite link format.", 400);
    }

    const matchedCt = contentTypeDocs.find(
      (c) => String(c.name || "").trim().toLowerCase() === contentType.toLowerCase()
    );
    if (matchedCt && isRecordDisabled(matchedCt)) {
      return fail("Selected content type is currently disabled.", 400);
    }

    const matchedLang = languageDocs.find(
      (l) => String(l.name || "").trim().toLowerCase() === language.toLowerCase()
    );
    if (matchedLang && isRecordDisabled(matchedLang)) {
      return fail("Selected language is currently disabled.", 400);
    }

    const matchedState = stateDocs.find(
      (s) => String(s.name || "").trim().toLowerCase() === state.toLowerCase()
    );
    if (matchedState && isRecordDisabled(matchedState)) {
      return fail("Selected state is currently disabled.", 400);
    }

    const matchedDistrict = districtDocs.find(
      (d) =>
        String(d.name || "").trim().toLowerCase() === district.toLowerCase() &&
        (!d.stateName || String(d.stateName).trim().toLowerCase() === state.toLowerCase())
    );
    if (matchedDistrict && isRecordDisabled(matchedDistrict)) {
      return fail("Selected district is currently disabled.", 400);
    }

    const matchedCity = cityDocs.find(
      (c) =>
        String(c.name || "").trim().toLowerCase() === city.toLowerCase() &&
        (!c.stateName || String(c.stateName).trim().toLowerCase() === state.toLowerCase()) &&
        (!c.districtName || String(c.districtName).trim().toLowerCase() === district.toLowerCase())
    );
    if (matchedCity && isRecordDisabled(matchedCity)) {
      return fail("Selected city is currently disabled.", 400);
    }

    if (blockedLinkDoc) {
      return fail("This Invite Link is not allowed on LinkCloud.", 409);
    }

    if (existingByUrl.length > 0 || existingLinkIndexDoc) {
      return fail("This Invite Link has already been submitted to LinkCloud.", 409);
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
        getDoc: (docPath) => firestoreGetDoc(docPath, env),
        setDocMerge: (docPath, data) => firestoreSetDoc(docPath, data, env, true),
        listCollection: (col, maxDocs) => firestoreListCollection(col, env, maxDocs),
      },
      createDeltas,
      nowIso
    ).catch(() => {});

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

      // Send acknowledgement email to visitor via unified mail-core (handles not_configured/off/quota/retry/mail_logs)
      const appUrl =
        env.APP_URL || env.SITE_URL || env.VITE_APP_URL || "https://community-link-hub.pages.dev";
      const built = buildTransactionalEmail({
        event: "group_submitted",
        recipientName: visitorName,
        groupName: validated.data.name,
        appUrl,
      });
      await sendMail(createCfMailStore(env), env, {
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
      await invalidateCfDirectoryCaches(request.url).catch(() => {});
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
