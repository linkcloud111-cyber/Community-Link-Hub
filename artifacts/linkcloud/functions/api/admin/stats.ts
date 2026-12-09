import { corsPreflightResponse, jsonResponse, type Env } from "../email-change/_common";
import { firestoreGetDoc } from "../email-change/_firestore";
import { handleAdminFirestoreError, requireWebmasterAuth } from "./_admin-common";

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
    const userSequence = await firestoreGetDoc("counters/userSequence", env);

    return jsonResponse(
      {
        success: true,
        stats: {
          userSequence: userSequence || { currentNumber: 100, prefix: "linkcloud" },
        },
        timestamp: new Date().toISOString(),
      },
      200,
      {},
      request,
      env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to load admin stats", request, env);
  }
}
