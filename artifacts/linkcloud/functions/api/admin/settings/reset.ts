import { corsPreflightResponse, jsonResponse, errorResponse, type Env } from "../../email-change/_common";
import { firestoreGetDoc, firestoreSetDoc } from "../../email-change/_firestore";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";
import {
  buildResetExecutionPlan,
  isAllowlistedResetField,
  isProtectedTier3Field,
  validateResetRequestPayload,
  verifyRestoredSiteDoc,
} from "../../../../src/lib/reset-manifest";
import { resolveWebmasterActorEmail } from "../../../../src/lib/webmaster-config";
import { invalidateCfSettingsCaches } from "../../../_cache";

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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON payload.", 400, undefined, {}, request, env);
  }

  const validation = validateResetRequestPayload(body);
  if (!validation.valid || !validation.data) {
    return errorResponse(validation.error || "Invalid settings reset payload.", 400, undefined, {}, request, env);
  }

  const { groups, includeSubmissionMode, operationId } = validation.data;
  const completedAuditDocId = `reset_${operationId}`;
  const completedAuditPath = `audit_logs/${completedAuditDocId}`;
  const actorEmail = resolveWebmasterActorEmail(auth.email);
  const actorUid = auth.uid || "webmaster";

  try {
    // 1. Idempotency check: if this operationId already completed, return stored result without re-mutating
    const existingOp = await firestoreGetDoc(completedAuditPath, env);
    if (existingOp && existingOp.status === "completed") {
      return jsonResponse({
        success: true,
        idempotentReplay: true,
        status: "completed",
        operationId,
        auditId: completedAuditDocId,
        groupsRequested: existingOp.groupsRequested || groups,
        includeSubmissionMode: Boolean(existingOp.includeSubmissionMode),
        restoredKeys: Array.isArray(existingOp.restoredKeys) ? existingOp.restoredKeys : [],
        skippedKeys: Array.isArray(existingOp.skippedKeys) ? existingOp.skippedKeys : [],
        failedKeys: [],
        verificationResult: existingOp.verificationResult || {
          passed: true,
          verifiedCount: Array.isArray(existingOp.restoredKeys) ? existingOp.restoredKeys.length : 0,
          mismatchedKeys: [],
        },
        updatedAt: existingOp.timestamp || existingOp.createdAt,
        message: "Settings restore already completed for this operation.",
      }, 200, {}, request, env);
    }

    // 2. Build strict allowlisted field-level patch
    const plan = buildResetExecutionPlan(validation.data);
    for (const key of Object.keys(plan.patch)) {
      if (!isAllowlistedResetField(key) || isProtectedTier3Field(key)) {
        return errorResponse(`Security guard: Field '${key}' is not allowlisted for reset.`, 500, undefined, {}, request, env);
      }
    }

    const nowIso = new Date().toISOString();
    const updatePayload: Record<string, any> = {
      ...plan.patch,
      updatedAt: nowIso,
      updatedByUid: actorUid,
      updatedByEmail: actorEmail,
    };

    // 3. Field-level REST PATCH via updateMask (never whole-doc overwrite or delete)
    try {
      await firestoreSetDoc("settings/site", updatePayload, env, true);
    } catch (writeErr: any) {
      const failAuditId = `audit_reset_fail_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      try {
        await firestoreSetDoc(
          `audit_logs/${failAuditId}`,
          {
            action: "Settings Reset Failed",
            details: `Settings reset write failed for ${plan.targetKeys.length} key(s): ${writeErr?.message || "Firestore write error"}`,
            operationId,
            adminUid: actorUid,
            adminEmail: actorEmail,
            actorUid,
            actorEmail,
            groupsRequested: groups,
            includeSubmissionMode,
            restoredKeys: [],
            skippedKeys: plan.skippedKeys,
            failedKeys: plan.targetKeys,
            status: "failed",
            outcome: "failure",
            createdAt: nowIso,
            timestamp: nowIso,
          },
          env,
          false
        );
      } catch {
        // Primary error response below already reports failure
      }
      return handleAdminFirestoreError(writeErr, "Failed to apply settings reset patch.", request, env);
    }

    // 4. Re-read settings/site and verify every targeted key equals its manifest default
    const afterDoc = await firestoreGetDoc("settings/site", env);
    const verification = verifyRestoredSiteDoc(afterDoc, plan.targetKeys);

    // Purge edge/isolate caches regardless because settings/site was patched (non-fatal)
    try {
      await invalidateCfSettingsCaches(request.url);
    } catch (cacheErr: unknown) {
      const errName =
        cacheErr && typeof cacheErr === "object" && "name" in cacheErr
          ? String((cacheErr as { name?: unknown }).name || "Error")
          : "Error";
      console.warn(`[Admin Settings Reset] Non-fatal cache invalidation failure: ${errName}`);
    }

    if (!verification.passed) {
      const failedKeys = verification.mismatchedKeys.map((m) => m.key);
      const partialAuditId = `audit_reset_partial_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      let auditWritten = true;
      try {
        await firestoreSetDoc(
          `audit_logs/${partialAuditId}`,
          {
            action: "Settings Reset Failed",
            details: `Partial failure: ${verification.verifiedKeys.length} restored, ${failedKeys.length} mismatched after verification.`,
            operationId,
            adminUid: actorUid,
            adminEmail: actorEmail,
            actorUid,
            actorEmail,
            groupsRequested: groups,
            includeSubmissionMode,
            restoredKeys: verification.verifiedKeys,
            skippedKeys: plan.skippedKeys,
            failedKeys,
            status: "partial_failure",
            outcome: "failure",
            verificationResult: {
              passed: false,
              verifiedCount: verification.verifiedKeys.length,
              mismatchedKeys: verification.mismatchedKeys,
            },
            createdAt: nowIso,
            timestamp: nowIso,
          },
          env,
          false
        );
      } catch {
        auditWritten = false;
      }

      return jsonResponse(
        {
          success: false,
          status: "partial_failure",
          auditWritten,
          operationId,
          restoredKeys: verification.verifiedKeys,
          skippedKeys: plan.skippedKeys,
          failedKeys,
          verificationResult: verification,
          error:
            "Post-reset verification failed on one or more settings. You can safely retry using the same operation ID.",
        },
        500,
        {},
        request,
        env
      );
    }

    // 5. Persist tamper-proof completion audit log (fail-closed if audit log write fails)
    const auditRecord = {
      action: "Settings Restored",
      details: `Restored ${verification.verifiedKeys.length} default setting(s) across ${groups.length} group(s)${
        includeSubmissionMode ? " + submissionMode -> signin" : ""
      }`,
      operationId,
      adminUid: actorUid,
      adminEmail: actorEmail,
      actorUid,
      actorEmail,
      groupsRequested: groups,
      includeSubmissionMode,
      restoredKeys: verification.verifiedKeys,
      skippedKeys: plan.skippedKeys,
      failedKeys: [],
      status: "completed",
      outcome: "success",
      verificationResult: {
        passed: true,
        verifiedCount: verification.verifiedKeys.length,
        mismatchedKeys: [],
      },
      createdAt: nowIso,
      timestamp: nowIso,
    };

    try {
      await firestoreSetDoc(completedAuditPath, auditRecord, env, false);
    } catch (auditErr: any) {
      return jsonResponse(
        {
          success: false,
          status: "audit_failed",
          auditWritten: false,
          operationId,
          restoredKeys: verification.verifiedKeys,
          skippedKeys: plan.skippedKeys,
          failedKeys: [],
          verificationResult: {
            passed: true,
            verifiedCount: verification.verifiedKeys.length,
            mismatchedKeys: [],
          },
          error: `Settings were restored, but audit log persistence failed (${auditErr?.message || "Firestore error"}). Retry safely to record completion.`,
        },
        500,
        {},
        request,
        env
      );
    }

    return jsonResponse({
      success: true,
      idempotentReplay: false,
      status: "completed",
      operationId,
      auditId: completedAuditDocId,
      groupsRequested: groups,
      includeSubmissionMode,
      restoredKeys: verification.verifiedKeys,
      skippedKeys: plan.skippedKeys,
      failedKeys: [],
      verificationResult: {
        passed: true,
        verifiedCount: verification.verifiedKeys.length,
        mismatchedKeys: [],
      },
      updatedAt: nowIso,
      message: `Restored ${verification.verifiedKeys.length} Webmaster setting(s) to default.`,
    }, 200, {}, request, env);
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to restore default settings.", request, env);
  }
}
