import type { Env } from "./api/email-change/_common";
import {
  firestoreGetDoc,
  firestoreListCollection,
  firestoreRunQueryField,
} from "./api/email-change/_firestore";
import {
  buildEdgeSeoForRequest,
  classifyEdgeRoute,
  injectEdgeSeoIntoHtml,
  isNonHtmlStaticFilePath,
  normalizeEdgePathname,
  shouldBypassEdgeMiddleware,
  type EdgeSeoContextInput,
} from "../src/lib/edge-seo";
import {
  buildPublicBootstrapSnapshot,
  normalizeSettingsVersion,
} from "../src/lib/public-bootstrap";
import {
  buildLocationDisabledSets,
  isApprovedPublicActiveGroup,
  type SeoStorageAdapter,
} from "../src/lib/seo-builder";
import { CACHE_TTL_MS, EDGE_CACHE_KEYS } from "../src/lib/cache-policy";
import { resolveServerSubmissionState } from "../src/lib/submission-availability";
import {
  peekIsolateCacheValue,
  primeCachedJson,
  readCachedJson,
  resetEdgeMiddlewareCachesForTests,
} from "./_cache";

export interface PagesEnv extends Env {
  ASSETS?: {
    fetch: (input: Request | string, init?: RequestInit) => Promise<Response>;
  };
}

export interface PagesMiddlewareContext {
  request: Request;
  env: PagesEnv;
  next: () => Promise<Response>;
}

export { resetEdgeMiddlewareCachesForTests };

export function createCfEdgeStorage(env: PagesEnv): SeoStorageAdapter {
  const mergeUnique = (
    a: Array<{ id: string; [k: string]: any }>,
    b: Array<{ id: string; [k: string]: any }>
  ) => {
    const map = new Map<string, { id: string; [k: string]: any }>();
    for (const d of [...a, ...b]) {
      if (d?.id) map.set(d.id, d);
    }
    return Array.from(map.values());
  };

  return {
    getDoc: (path) => firestoreGetDoc(path, env),
    listCollection: (col, limit) => firestoreListCollection(col, env, limit),
    queryApprovedGroups: () =>
      firestoreRunQueryField("groups", "status", "EQUAL", "approved", env, 500),
    queryDisabledLocations: async () => {
      const [s1, s2, d1, d2, c1, c2] = await Promise.all([
        firestoreRunQueryField("states", "enabled", "EQUAL", false, env, 200),
        firestoreRunQueryField("states", "status", "EQUAL", "disabled", env, 200),
        firestoreRunQueryField("districts", "enabled", "EQUAL", false, env, 500),
        firestoreRunQueryField("districts", "status", "EQUAL", "disabled", env, 500),
        firestoreRunQueryField("cities", "enabled", "EQUAL", false, env, 500),
        firestoreRunQueryField("cities", "status", "EQUAL", "disabled", env, 500),
      ]);
      return {
        states: mergeUnique(s1, s2),
        districts: mergeUnique(d1, d2),
        cities: mergeUnique(c1, c2),
      };
    },
  };
}

function acceptsHtmlNavigation(request: Request): boolean {
  const accept = (request.headers.get("Accept") || "").toLowerCase();
  if (!accept) return true;
  return (
    accept.includes("text/html") ||
    accept.includes("application/xhtml+xml") ||
    accept.includes("*/*")
  );
}

async function fetchBaseHtmlShell(
  request: Request,
  env: PagesEnv,
  next: () => Promise<Response>
): Promise<Response> {
  if (env?.ASSETS && typeof env.ASSETS.fetch === "function") {
    const indexUrl = new URL("/index.html", request.url);
    const shellReq = new Request(indexUrl.toString(), { method: "GET" });
    const assetRes = await env.ASSETS.fetch(shellReq);
    if (assetRes && assetRes.ok) {
      return assetRes;
    }
  }
  return next();
}

export async function handleEdgeMiddlewareRequest(
  request: Request,
  env: PagesEnv,
  next: () => Promise<Response>,
  storageOverride?: SeoStorageAdapter
): Promise<Response> {
  const method = (request.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return next();
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(request.url);
  } catch {
    return next();
  }

  const cleanPathname = normalizeEdgePathname(parsedUrl.pathname);

  // Serve real static files cleanly; convert missing non-HTML files (e.g. /.well-known/ard.json,
  // /ai-catalog.json) into genuine HTTP 404 responses instead of Cloudflare Pages SPA index.html fallback.
  if (isNonHtmlStaticFilePath(cleanPathname)) {
    const assetRes =
      env?.ASSETS && typeof env.ASSETS.fetch === "function"
        ? await env.ASSETS.fetch(request).catch(() => null)
        : await next().catch(() => null);
    const ct = (assetRes?.headers?.get("Content-Type") || "").toLowerCase();
    const isSpaFallbackHtml = Boolean(assetRes && assetRes.ok && ct.includes("text/html"));
    if (!assetRes || assetRes.status === 404 || isSpaFallbackHtml) {
      return new Response(method === "HEAD" ? null : "Not Found\n", {
        status: 404,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    if (cleanPathname === "/llms.txt") {
      const outHeaders = new Headers(assetRes.headers);
      outHeaders.set("Content-Type", "text/plain; charset=utf-8");
      outHeaders.set("X-Content-Type-Options", "nosniff");
      return new Response(method === "HEAD" ? null : assetRes.body, {
        status: assetRes.status,
        headers: outHeaders,
      });
    }
    return assetRes;
  }

  if (shouldBypassEdgeMiddleware(parsedUrl.pathname)) {
    return next();
  }

  if (!acceptsHtmlNavigation(request)) {
    return next();
  }

  let baseHtml = "";
  let baseResponse: Response | null = null;
  try {
    baseResponse = await fetchBaseHtmlShell(request, env, next);
    if (!baseResponse.ok) {
      return baseResponse;
    }
    const ct = (baseResponse.headers.get("Content-Type") || "").toLowerCase();
    if (ct && !ct.includes("text/html")) {
      return baseResponse;
    }
    baseHtml = await baseResponse.text();
    if (!baseHtml || !baseHtml.includes("</head>")) {
      return new Response(method === "HEAD" ? null : baseHtml, {
        status: baseResponse.status,
        headers: baseResponse.headers,
      });
    }
  } catch (shellErr: any) {
    console.warn("[Edge SEO] Base shell fetch fail-open:", shellErr?.message || shellErr);
    return next();
  }

  const route = classifyEdgeRoute(parsedUrl.pathname);
  const storage = storageOverride || createCfEdgeStorage(env);
  const useCaches = !storageOverride;

  try {
    const settingsPromise = readCachedJson<{ ok: boolean; value: Record<string, any> | null }>(
      EDGE_CACHE_KEYS.SETTINGS_SITE,
      async () => {
        try {
          const doc = await storage.getDoc("settings/site");
          return { ok: true, value: doc };
        } catch (err: any) {
          console.warn("[Edge SEO] settings/site read degraded:", err?.message || err);
          return { ok: false, value: null };
        }
      },
      useCaches,
      CACHE_TTL_MS.EDGE_SETTINGS,
      (res) => res.ok
    );

    const contextInput: EdgeSeoContextInput = {
      requestUrl: request.url,
      hostHeader: request.headers.get("Host"),
      forwardedProto: request.headers.get("X-Forwarded-Proto"),
      envOrigin: env.APP_URL || env.SITE_URL || env.VITE_APP_URL || null,
      envGoogleSiteVerification: env.GOOGLE_SITE_VERIFICATION || null,
      rawSettings: null,
    };

    const isDirectorySnapshotRoute =
      route.kind === "home" ||
      route.kind === "directory" ||
      route.kind === "category_landing" ||
      route.kind === "platform_landing" ||
      route.kind === "state_landing" ||
      route.kind === "district_landing";

    let settingsOk = false;
    let groupsOk = false;
    let faqsOk = false;

    if (isDirectorySnapshotRoute) {
      const isHome = route.kind === "home";
      const hintedSettings = useCaches
        ? peekIsolateCacheValue<{ ok: boolean; value: Record<string, any> | null }>(
            EDGE_CACHE_KEYS.SETTINGS_SITE
          )
        : null;
      const hintedVersion = hintedSettings?.ok
        ? normalizeSettingsVersion(hintedSettings.value?.updatedAt)
        : null;
      const resolveSnapshotKey = (version: string | null) =>
        isHome
          ? EDGE_CACHE_KEYS.dirSnapshotHomeVersioned(version)
          : EDGE_CACHE_KEYS.dirSnapshotVersioned(version);
      const hintedKey = resolveSnapshotKey(hintedVersion);

      let snapshotFetchedFresh = false;
      const loadDirectorySnapshot = async () => {
        snapshotFetchedFresh = true;
        const [
          categoriesRes,
          platformsRes,
          statesRes,
          districtsRes,
          groupsRes,
          disabledLocRes,
          faqsRes,
        ] = await Promise.allSettled([
          storage.listCollection("categories", 200),
          storage.listCollection("platforms", 100),
          storage.listCollection("states", 200),
          isHome ? Promise.resolve([]) : storage.listCollection("districts", 1500),
          storage.queryApprovedGroups
            ? storage.queryApprovedGroups()
            : storage.listCollection("groups", 500),
          storage.queryDisabledLocations
            ? storage.queryDisabledLocations()
            : Promise.resolve({ states: [], districts: [], cities: [] }),
          isHome ? storage.listCollection("faqs", 100) : Promise.resolve([]),
        ]);
        return {
          categories: categoriesRes.status === "fulfilled" ? categoriesRes.value : [],
          platforms: platformsRes.status === "fulfilled" ? platformsRes.value : [],
          states: statesRes.status === "fulfilled" ? statesRes.value : [],
          districts: districtsRes.status === "fulfilled" ? districtsRes.value : [],
          recentGroups: groupsRes.status === "fulfilled" ? groupsRes.value : [],
          disabledLocations:
            disabledLocRes.status === "fulfilled"
              ? disabledLocRes.value
              : { states: [], districts: [], cities: [] },
          faqs: faqsRes.status === "fulfilled" ? faqsRes.value : [],
          groupsOk: groupsRes.status === "fulfilled",
          faqsOk: isHome && faqsRes.status === "fulfilled",
          hasAnySuccess:
            categoriesRes.status === "fulfilled" ||
            platformsRes.status === "fulfilled" ||
            statesRes.status === "fulfilled" ||
            groupsRes.status === "fulfilled",
        };
      };

      const [settingsRes, initialSnapshot] = await Promise.all([
        settingsPromise,
        readCachedJson(
          hintedKey,
          loadDirectorySnapshot,
          useCaches,
          CACHE_TTL_MS.EDGE_DATA,
          (snap) => snap.hasAnySuccess
        ),
      ]);
      let snapshot = initialSnapshot;
      const liveVersion = settingsRes.ok
        ? normalizeSettingsVersion(settingsRes.value?.updatedAt)
        : null;
      if (useCaches && liveVersion && liveVersion !== hintedVersion) {
        const liveKey = resolveSnapshotKey(liveVersion);
        if (snapshotFetchedFresh && snapshot.hasAnySuccess) {
          await primeCachedJson(liveKey, snapshot, CACHE_TTL_MS.EDGE_DATA);
        } else if (!snapshotFetchedFresh) {
          snapshot = await readCachedJson(
            liveKey,
            loadDirectorySnapshot,
            true,
            CACHE_TTL_MS.EDGE_DATA,
            (snap) => snap.hasAnySuccess
          );
        }
      }

      settingsOk = settingsRes.ok;
      contextInput.rawSettings = settingsRes.ok ? settingsRes.value : null;
      contextInput.categories = snapshot.categories;
      contextInput.platforms = snapshot.platforms;
      contextInput.states = snapshot.states;
      contextInput.districts = snapshot.districts;
      contextInput.recentGroups = snapshot.recentGroups;
      contextInput.disabledLocations = snapshot.disabledLocations;
      groupsOk = Boolean(snapshot.groupsOk);
      if (isHome) {
        contextInput.faqs = snapshot.faqs;
        faqsOk = Boolean(snapshot.faqsOk);
      }
    } else if (route.kind === "group_detail" && route.id) {
      const [settingsRes, groupRes, disabledLocRes] = await Promise.allSettled([
        settingsPromise,
        storage.getDoc(`groups/${route.id}`),
        readCachedJson(
          EDGE_CACHE_KEYS.DISABLED_LOCATIONS,
          async () =>
            storage.queryDisabledLocations
              ? storage.queryDisabledLocations()
              : { states: [], districts: [], cities: [] },
          useCaches
        ),
      ]);
      if (settingsRes.status === "fulfilled") {
        settingsOk = settingsRes.value.ok;
        contextInput.rawSettings = settingsRes.value.ok ? settingsRes.value.value : null;
      }
      // If group read threw an infrastructure error (not 404 null), fail open rather than false 404
      if (groupRes.status === "rejected") {
        console.warn("[Edge SEO] Group fetch fail-open:", groupRes.reason?.message || groupRes.reason);
        return new Response(method === "HEAD" ? null : baseHtml, {
          status: 200,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            Vary: "Accept",
          },
        });
      }
      contextInput.group = groupRes.value;
      contextInput.disabledLocations =
        disabledLocRes.status === "fulfilled"
          ? disabledLocRes.value
          : { states: [], districts: [], cities: [] };
    } else if (route.kind === "cms_page" && route.slug) {
      const slug = route.slug;
      const [settingsRes, cmsData] = await Promise.all([
        settingsPromise,
        readCachedJson(
          EDGE_CACHE_KEYS.cmsPage(slug),
          async () => {
            const [pageRes, faqsRes, ownerFactsRes] = await Promise.allSettled([
              storage.getDoc(`cms_pages/${slug}`),
              slug === "faq" ? storage.listCollection("faqs", 100) : Promise.resolve([]),
              storage.getDoc("settings/legal_owner_facts"),
            ]);
            return {
              cmsPage: pageRes.status === "fulfilled" ? pageRes.value : null,
              faqs: faqsRes.status === "fulfilled" ? faqsRes.value : [],
              ownerFacts: ownerFactsRes.status === "fulfilled" ? ownerFactsRes.value : null,
            };
          },
          useCaches
        ),
      ]);
      settingsOk = settingsRes.ok;
      contextInput.rawSettings = settingsRes.ok ? settingsRes.value : null;
      contextInput.cmsPage = cmsData.cmsPage;
      contextInput.faqs = cmsData.faqs;
      contextInput.ownerFacts = cmsData.ownerFacts || null;
    } else if (route.kind === "contact" || route.kind === "complaint") {
      const slug = route.kind;
      const [settingsRes, cmsPage] = await Promise.all([
        settingsPromise,
        readCachedJson(
          EDGE_CACHE_KEYS.cmsPage(slug),
          async () => {
            try {
              return await storage.getDoc(`cms_pages/${slug}`);
            } catch {
              return null;
            }
          },
          useCaches
        ),
      ]);
      settingsOk = settingsRes.ok;
      contextInput.rawSettings = settingsRes.ok ? settingsRes.value : null;
      contextInput.cmsPage = cmsPage;
    } else {
      const settingsRes = await settingsPromise;
      settingsOk = settingsRes.ok;
      contextInput.rawSettings = settingsRes.ok ? settingsRes.value : null;
    }

    const built = buildEdgeSeoForRequest(contextInput);
    const isHomeRoute = built.route.kind === "home";
    let activeGroupsForHome: Array<Record<string, any>> | null = null;
    if (isHomeRoute && groupsOk && Array.isArray(contextInput.recentGroups)) {
      const { disabledStateSet, disabledDistrictSet, disabledCitySet } = buildLocationDisabledSets(
        contextInput.disabledLocations
      );
      activeGroupsForHome = contextInput.recentGroups.filter((g) =>
        isApprovedPublicActiveGroup(g, disabledStateSet, disabledDistrictSet, disabledCitySet)
      );
    }

    const serverSubmission = resolveServerSubmissionState(
      settingsOk ? contextInput.rawSettings?.submissionMode : "signin",
      env as unknown as Record<string, unknown>
    );

    const bootstrap = buildPublicBootstrapSnapshot({
      rawSettings: settingsOk ? contextInput.rawSettings : null,
      categories: contextInput.categories ?? null,
      platforms: contextInput.platforms ?? null,
      states: contextInput.states ?? null,
      approvedGroups: activeGroupsForHome,
      faqs: isHomeRoute && faqsOk ? contextInput.faqs ?? null : null,
      includeHomeFeed: isHomeRoute && (groupsOk || faqsOk),
      guestSubmissionAvailable: serverSubmission.guestSubmissionAvailable,
      turnstileConfigured: serverSubmission.turnstileConfigured,
    });

    const renderedHtml = injectEdgeSeoIntoHtml(baseHtml, {
      head: built.head,
      fallbackHtml: built.fallbackHtml,
      referrerPolicy: built.referrerPolicy,
      bootstrap,
    });

    const outHeaders = new Headers(baseResponse.headers);
    outHeaders.delete("Content-Length");
    outHeaders.delete("ETag");
    for (const [k, v] of Object.entries(built.headers)) {
      outHeaders.set(k, v);
    }
    if (!settingsOk) {
      outHeaders.set("Cache-Control", "no-store");
    }
    if (built.status === 503) {
      if (!outHeaders.has("Retry-After")) {
        outHeaders.set("Retry-After", "3600");
      }
      outHeaders.set("Cache-Control", "no-store");
    }

    return new Response(method === "HEAD" ? null : renderedHtml, {
      status: built.status,
      headers: outHeaders,
    });
  } catch (err: any) {
    console.warn("[Edge SEO] Middleware fail-open recovery:", err?.message || err);
    const fallbackHeaders = new Headers(baseResponse.headers);
    fallbackHeaders.set("Content-Type", "text/html; charset=utf-8");
    fallbackHeaders.set("Cache-Control", "no-store");
    return new Response(method === "HEAD" ? null : baseHtml, {
      status: 200,
      headers: fallbackHeaders,
    });
  }
}

export async function onRequest(context: PagesMiddlewareContext): Promise<Response> {
  return handleEdgeMiddlewareRequest(context.request, context.env, context.next);
}
