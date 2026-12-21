import { buildCorsHeaders } from "../../../src/lib/cors-config";

export interface Env {
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  RESEND_WEBHOOK_SECRET?: string;
  MAIL_FROM?: string;
  MAILJET_API_KEY?: string;
  MAILJET_API_SECRET?: string;
  MAILJET_FROM_EMAIL?: string;
  MAILJET_FROM_NAME?: string;
  MAILJET_WEBHOOK_SECRET?: string;
  CLOUDINARY_CLOUD_NAME?: string;
  VITE_CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  FIREBASE_SERVICE_ACCOUNT_KEY?: string;
  FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  FIREBASE_WEB_API_KEY?: string;
  VITE_FIREBASE_API_KEY?: string;
  APP_URL?: string;
  SITE_URL?: string;
  VITE_APP_URL?: string;
  CRON_SECRET?: string;
  CLEANUP_CRON_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  VITE_TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  WEBMASTER_UID?: string;
  BOOTSTRAP_ACCOUNT_UID?: string;
  ALLOW_TRANSITIONAL_WEBMASTER_FALLBACK?: string;
  BULK_IMPORT_DISABLED?: string;
  GOOGLE_SITE_VERIFICATION?: string;
}

export function corsPreflightResponse(
  request?: Request,
  env?: Env,
  methods = "GET, POST, OPTIONS",
  allowHeaders = "Content-Type, Authorization"
): Response {
  return new Response(null, {
    status: 204,
    headers: buildCorsHeaders({
      requestOrigin: request?.headers?.get("Origin"),
      requestUrl: request?.url,
      env,
      methods,
      allowHeaders,
    }),
  });
}

export function jsonResponse(
  data: any,
  status = 200,
  extraHeaders: Record<string, string> = {},
  request?: Request,
  env?: Env
): Response {
  const cors = buildCorsHeaders({
    requestOrigin: request?.headers?.get("Origin"),
    requestUrl: request?.url,
    env,
  });
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...cors,
      ...extraHeaders,
    },
  });
}

export function errorResponse(
  error: string,
  status = 400,
  details?: any,
  extraHeaders: Record<string, string> = {},
  request?: Request,
  env?: Env
): Response {
  const body: Record<string, any> = { success: false, error };
  if (details) {
    if (typeof details === "object" && !Array.isArray(details)) {
      Object.assign(body, details);
    } else {
      body.details = details;
    }
  }
  return jsonResponse(body, status, extraHeaders, request, env);
}

export function generateSecureToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function hashToken(token: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(token);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function getServiceAccount(env: Env): any {
  if (!env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    return null;
  }
  try {
    return typeof env.FIREBASE_SERVICE_ACCOUNT_KEY === "string"
      ? JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_KEY)
      : env.FIREBASE_SERVICE_ACCOUNT_KEY;
  } catch (err) {
    console.error("[SERVICE ACCOUNT] Failed to parse JSON:", err);
    return null;
  }
}
