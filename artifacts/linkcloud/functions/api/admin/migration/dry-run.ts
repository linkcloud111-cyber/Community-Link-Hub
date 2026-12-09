import { corsPreflightResponse, jsonResponse, type Env } from "../../email-change/_common";
import { firestoreGetDoc } from "../../email-change/_firestore";
import { handleAdminFirestoreError, requireWebmasterAuth } from "../_admin-common";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "GET, OPTIONS");
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  const auth = await requireWebmasterAuth(request, env);
  if (!auth.valid) {
    return auth.response!;
  }

  try {
    const sequenceData = await firestoreGetDoc("counters/userSequence", env);

    const report = {
      dryRun: true,
      timestamp: new Date().toISOString(),
      sequence: sequenceData || { currentNumber: 100, prefix: "linkcloud" },
      status: "READY_FOR_SEQUENTIAL_PROVISIONING",
    };

    return jsonResponse(
      {
        success: true,
        report,
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to run migration dry-run", request, env);
  }
}
