import {
  corsPreflightResponse,
  errorResponse,
  jsonResponse,
  type Env,
} from "../../email-change/_common";
import {
  firestoreDeleteDoc,
  firestoreListCollection,
  firestoreSetDoc,
} from "../../email-change/_firestore";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import {
  DEDUP_CONFIRMATION_PHRASE,
  computeNotificationDedupPlan,
  type NotificationDedupRecord,
} from "../../../../src/lib/notifications-core";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "POST, OPTIONS");
}

export async function onRequestPost(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload.", 400, undefined, {}, request, env);
  }

  const dryRun = body?.dryRun !== false;
  const maxScan = Math.min(Math.max(Number(body?.maxScan || 1000), 10), 2000);
  const maxDeletes = Math.min(Math.max(Number(body?.maxDeletes || 500), 1), 1000);

  if (!dryRun && String(body?.confirmationPhrase || "").trim() !== DEDUP_CONFIRMATION_PHRASE) {
    return errorResponse(
      `Confirmation phrase required. Enter "${DEDUP_CONFIRMATION_PHRASE}" to apply deduplication.`,
      400,
      undefined,
      {},
      request,
      env
    );
  }

  try {
    const rawDocs = await firestoreListCollection("notifications", env, maxScan);
    const docs: NotificationDedupRecord[] = rawDocs.map((d: any) => ({
      id: String(d.id || ""),
      userId: d.userId,
      uid: d.uid,
      type: d.type,
      title: d.title,
      message: d.message,
      entityId: d.entityId,
      transition: d.transition,
      createdAt: d.createdAt,
      read: d.read,
    }));

    const plan = computeNotificationDedupPlan(docs);

    if (dryRun) {
      return jsonResponse(
        {
          success: true,
          dryRun: true,
          confirmationPhrase: DEDUP_CONFIRMATION_PHRASE,
          ...plan,
          deletedCount: 0,
        },
        200,
        { "Cache-Control": "no-store" },
        request,
        env
      );
    }

    const targets = plan.toDeleteIds.slice(0, maxDeletes);
    let deletedCount = 0;
    for (const id of targets) {
      await firestoreDeleteDoc(`notifications/${id}`, env);
      deletedCount += 1;
    }

    const nowIso = new Date().toISOString();
    await firestoreSetDoc(
      `audit_logs/notif_dedup_${Date.now().toString(36)}`,
      {
        action: "NOTIFICATIONS_DEDUP_APPLIED",
        category: "maintenance",
        actorUid: auth.uid || "webmaster",
        actorEmail: resolveWebmasterActorEmail(auth.email),
        targetType: "notifications",
        summary: `Removed ${deletedCount} duplicate notification(s) across ${plan.groupsWithDuplicates} group(s) (kept oldest).`,
        details: `Scanned ${plan.scanned}, kept ${plan.keptCount}, deleted ${deletedCount}.`,
        createdAt: nowIso,
        timestamp: nowIso,
      },
      env,
      false
    ).catch(() => {});

    return jsonResponse(
      {
        success: true,
        dryRun: false,
        scanned: plan.scanned,
        groupsWithDuplicates: plan.groupsWithDuplicates,
        keptCount: plan.keptCount,
        deletedCount,
        remainingDuplicates: Math.max(0, plan.toDeleteIds.length - deletedCount),
      },
      200,
      { "Cache-Control": "no-store" },
      request,
      env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to deduplicate notifications.", request, env);
  }
}
