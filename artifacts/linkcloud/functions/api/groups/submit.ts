import {
  getGroupLimits,
  validateServerGroupSubmissionPayload,
} from "../../../src/lib/group-validation";
import { isPublicSubmissionsAllowed } from "../../../src/lib/default-site-settings";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";
import { jsonResponse, errorResponse, type Env } from "../email-change/_common";
import { getServiceAccount, verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import {
  firestoreGetDoc,
  firestoreSetDoc,
  firestoreRunQueryField,
} from "../email-change/_firestore";
import { handleAdminFirestoreError } from "../admin/_admin-common";
import { purgeCfSitemapEdgeCache } from "../../sitemap.xml";

export async function onRequestOptions(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  });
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

  // 1. Strict authentication required — visitors/guests can NEVER submit a group
  const authHeader = request.headers.get("Authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!idToken) {
    return errorResponse("Authentication required. Please sign in to submit a group.", 401);
  }

  let decoded: { uid: string; email?: string };
  try {
    decoded = await verifyFirebaseIdToken(idToken, env);
  } catch {
    return errorResponse("Invalid or expired session. Please sign in again to submit a group.", 401);
  }

  const serviceAccount = getServiceAccount(env);
  if (!serviceAccount) {
    return errorResponse("Group submission service is temporarily unavailable.", 503);
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload.", 400);
  }

  const uid = decoded.uid;

  try {
    // 2. Check Webmaster status & active account status
    const [webmasterDoc, userDoc, siteSettings] = await Promise.all([
      firestoreGetDoc(`webmaster/${uid}`, env),
      firestoreGetDoc(`users/${uid}`, env),
      firestoreGetDoc("settings/site", env),
    ]);

    const isWebmaster = Boolean(
      isConfiguredServerWebmasterUid(uid, env) ||
        userDoc?.role === "webmaster" ||
        (webmasterDoc && webmasterDoc.active !== false)
    );

    if (
      userDoc &&
      (userDoc.status === "suspended" ||
        userDoc.status === "banned" ||
        userDoc.status === "deleted" ||
        userDoc.suspended === true ||
        userDoc.banned === true)
    ) {
      return errorResponse("Your account is restricted from submitting groups.", 403);
    }

    // 3. Enforce Webmaster allowPublicSubmissions toggle (with legacy fallback read)
    if (!isWebmaster) {
      if (!isPublicSubmissionsAllowed(siteSettings)) {
        const pausedMsg =
          typeof siteSettings?.submissionsClosedMessage === "string" &&
          siteSettings.submissionsClosedMessage.trim()
            ? siteSettings.submissionsClosedMessage.trim()
            : "Link submissions are temporarily paused by Webmaster.";
        return errorResponse(pausedMsg, 403);
      }
    }

    const limits = getGroupLimits(siteSettings);

    // 4. Validate required fields & configurable character/tag rules strictly
    const validated = validateServerGroupSubmissionPayload(body, limits);
    if (!validated.valid || !validated.data) {
      return errorResponse(validated.error || "Invalid group submission payload.", 400);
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

    // 5. Duplicate invite link check
    const existingByUrl = await firestoreRunQueryField("groups", "joinUrl", "EQUAL", joinUrl, env, 1);
    if (existingByUrl.length > 0) {
      return errorResponse("This Invite Link has already been submitted to LinkCloud.", 409);
    }

    const groupId = generateDocId("grp");
    const nowIso = new Date().toISOString();
    const safeStatus =
      (isWebmaster && body.status === "approved") || limits.autoApproveGroups
        ? "approved"
        : "pending";
    const submitterName = String(
      userDoc?.displayName || body.submittedByName || decoded.email || "User"
    ).slice(0, 100);
    const submitterEmail = String(userDoc?.email || decoded.email || "").slice(0, 150);
    const publicContactPhone =
      userDoc?.showPhonePublicly === true &&
      userDoc?.phoneVerified === true &&
      typeof userDoc?.phone === "string" &&
      userDoc.phone.trim()
        ? userDoc.phone.trim().slice(0, 30)
        : "";

    // 6. Create public group document (no unconsented PII) + protected /groupOwnership
    await firestoreSetDoc(
      `groups/${groupId}`,
      {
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
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      env,
      false
    );

    await firestoreSetDoc(
      `groupOwnership/${groupId}`,
      {
        groupId,
        submittedBy: uid,
        ownerUid: uid,
        submittedByName: submitterName,
        submittedByEmail: submitterEmail,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      env,
      false
    ).catch((ownErr) => {
      console.warn("[Cloudflare Groups] Ownership doc creation warning:", ownErr?.message);
    });

    if (safeStatus === "approved") {
      await purgeCfSitemapEdgeCache(request.url).catch(() => {});
    }

    return jsonResponse({
      success: true,
      id: groupId,
      groupId,
      status: safeStatus,
    });
  } catch (err: any) {
    console.error("[Cloudflare Groups] Group submission error:", err?.message || "unexpected");
    return handleAdminFirestoreError(err, "Failed to submit group. Please try again.");
  }
}
