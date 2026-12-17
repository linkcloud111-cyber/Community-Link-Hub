import { corsPreflightResponse, jsonResponse, type Env } from "./email-change/_common";
import { firestoreGetDoc, firestoreListCollection } from "./email-change/_firestore";
import { handleAdminFirestoreError } from "./admin/_admin-common";

export async function onRequestOptions(context?: {
  request?: Request;
  env?: Env;
}): Promise<Response> {
  return corsPreflightResponse(context?.request, context?.env, "GET, OPTIONS", "Content-Type");
}

export async function onRequestGet(context: {
  request: Request;
  env: Env;
}): Promise<Response> {
  const { request, env } = context;

  try {
    const siteSettings = await firestoreGetDoc("settings/site", env).catch(() => null);
    if (siteSettings && siteSettings.announcementsEnabled === false) {
      return jsonResponse(
        {
          success: true,
          announcements: [],
          disabled: true,
          timestamp: new Date().toISOString(),
        },
        200,
        { "Cache-Control": "public, max-age=30" },
        request,
        env
      );
    }

    const all = await firestoreListCollection("announcements", env, 100);
    const now = Date.now();

    const active = all.filter((item: any) => {
      if (item.enabled === false) return false;
      if (item.startAt) {
        const start = new Date(item.startAt).getTime();
        if (!isNaN(start) && start > now) return false;
      }
      if (item.endAt) {
        const end = new Date(item.endAt).getTime();
        if (!isNaN(end) && end < now) return false;
      }
      return true;
    });

    active.sort((a: any, b: any) => {
      const pDiff = (b.priority ?? 10) - (a.priority ?? 10);
      if (pDiff !== 0) return pDiff;
      const tA = a.startAt ? new Date(a.startAt).getTime() : 0;
      const tB = b.startAt ? new Date(b.startAt).getTime() : 0;
      if (tB !== tA) return tB - tA;
      return String(a.id).localeCompare(String(b.id));
    });

    return jsonResponse(
      {
        success: true,
        announcements: active,
        timestamp: new Date().toISOString(),
      },
      200,
      { "Cache-Control": "public, max-age=60" },
      request,
      env
    );
  } catch (err: any) {
    return handleAdminFirestoreError(err, "Failed to load announcements", request, env);
  }
}
