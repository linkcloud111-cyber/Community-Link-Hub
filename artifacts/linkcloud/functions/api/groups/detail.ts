import {
  normalizeLegacyTagsArray,
  toPublicGroupDto,
} from "../../../src/lib/group-validation";
import { isConfiguredServerWebmasterUid } from "../../../src/lib/webmaster-config";
import {
  corsPreflightResponse,
  errorResponse,
  jsonResponse,
  type Env,
} from "../email-change/_common";
import { getServiceAccount, verifyFirebaseIdToken } from "../email-change/_firebase-admin";
import { firestoreGetDoc } from "../email-change/_firestore";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "GET, OPTIONS");
}

function isSafeGroupId(id: string): boolean {
  return /^[A-Za-z0-9_-]{2,128}$/.test(id);
}

/**
 * Role-scoped group detail endpoint (`GET /api/groups/detail?id=<groupId>`).
 * - Public / non-owner: strict allowlisted DTO only, zero ownership metadata.
 * - Verified owner (non-webmaster): allowlisted DTO + owner status fields + `isOwner: true`,
 *   WITHOUT `ownership` metadata or raw `Submitter UID`/email/name.
 * - Verified webmaster: allowlisted DTO + `ownership` record resolved from `groupOwnership/{id}`.
 */
export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  let groupId = "";
  try {
    groupId = (new URL(request.url).searchParams.get("id") || "").trim();
  } catch {
    return errorResponse("Invalid request URL.", 400, undefined, {}, request, env);
  }
  if (!isSafeGroupId(groupId)) {
    return errorResponse("Invalid group identifier.", 400, undefined, {}, request, env);
  }

  const serviceAccount = getServiceAccount(env);
  if (!serviceAccount) {
    return errorResponse(
      "Group detail service unavailable.",
      503,
      { code: "SERVICE_UNAVAILABLE" },
      { "Cache-Control": "no-store" },
      request,
      env
    );
  }

  const authHeader = request.headers.get("Authorization") || "";
  let callerUid = "";
  if (authHeader) {
    if (!authHeader.startsWith("Bearer ")) {
      return errorResponse("Invalid authentication token.", 401, undefined, { "Cache-Control": "no-store" }, request, env);
    }
    const idToken = authHeader.slice(7).trim();
    if (!idToken || idToken.split(".").length !== 3) {
      return errorResponse("Invalid authentication token.", 401, undefined, { "Cache-Control": "no-store" }, request, env);
    }
    try {
      const decoded = await verifyFirebaseIdToken(idToken, env);
      callerUid = decoded.uid;
    } catch {
      return errorResponse("Invalid or expired authentication token.", 401, undefined, { "Cache-Control": "no-store" }, request, env);
    }
  }

  try {
    const [groupDoc, ownDoc, siteSettings, userDoc, wmDoc] = await Promise.all([
      firestoreGetDoc(`groups/${groupId}`, env),
      callerUid ? firestoreGetDoc(`groupOwnership/${groupId}`, env).catch(() => null) : Promise.resolve(null),
      firestoreGetDoc("settings/site", env).catch(() => null),
      callerUid ? firestoreGetDoc(`users/${callerUid}`, env).catch(() => null) : Promise.resolve(null),
      callerUid ? firestoreGetDoc(`webmaster/${callerUid}`, env).catch(() => null) : Promise.resolve(null),
    ]);

    if (!groupDoc) {
      return errorResponse("Community not found.", 404, undefined, { "Cache-Control": "no-store" }, request, env);
    }

    const isWebmaster = Boolean(
      callerUid &&
        (isConfiguredServerWebmasterUid(callerUid, env) ||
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
      return errorResponse(
        "Access restricted.",
        403,
        { restricted: true },
        { "Cache-Control": "no-store" },
        request,
        env
      );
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

    const cacheControl = callerUid ? "private, no-store" : "public, max-age=30, stale-while-revalidate=120";
    return jsonResponse(payload, 200, { "Cache-Control": cacheControl, Vary: "Authorization" }, request, env);
  } catch (err: any) {
    console.error("[Cloudflare Groups] Detail error:", err?.name || "Error");
    return errorResponse("Failed to load community details.", 500, undefined, { "Cache-Control": "no-store" }, request, env);
  }
}
