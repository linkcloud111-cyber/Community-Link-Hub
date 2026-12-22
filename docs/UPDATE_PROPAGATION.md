# LinkCloud Update Propagation & Cache Policy (P6)

Single reference describing how Webmaster edits and moderation actions propagate from Firestore through Cloudflare Pages Functions, `caches.default`, `/api/public/site-settings`, `/robots.txt`, `/sitemap.xml`, and browser storage.

**Single TTL & Key Source:** `artifacts/linkcloud/src/lib/cache-policy.ts`  
**Shared CF Invalidation Helper (non-route):** `artifacts/linkcloud/functions/_cache.ts`  
**Shared Node SEO Invalidation Helper:** `artifacts/linkcloud/src/server/seo-endpoints.ts`  
**Client Version Guard:** `artifacts/linkcloud/src/lib/public-bootstrap.ts` (`PUBLIC_SETTINGS_ALLOWLIST_KEYS`, `normalizeSettingsVersion`, `shouldAcceptIncomingSettings`)

---

## 1. Authoritative Cache TTL Constants (`CACHE_TTL_SECONDS`)

| Constant | Seconds | Duration | Used By |
| :--- | ---: | :--- | :--- |
| `ROBOTS_MAX_AGE` | `300` | 5 minutes | `GET /robots.txt` `max-age` |
| `ROBOTS_SWR` | `900` | 15 minutes | `GET /robots.txt` `stale-while-revalidate` |
| `SITEMAP_MAX_AGE` | `600` | 10 minutes | `GET /sitemap.xml` `max-age` |
| `SITEMAP_SWR` | `3600` | 1 hour | `GET /sitemap.xml` `stale-while-revalidate` |
| `SITEMAP_STALE_MAX_AGE` | `86400` | 24 hours | `GET /sitemap.xml` last-known-good `stale-if-error` retention |
| `SITEMAP_DEGRADED_MAX_AGE` | `60` | 1 minute | Degraded/partial `GET /sitemap.xml` `max-age` |
| `SITEMAP_DEGRADED_SWR` | `300` | 5 minutes | Degraded/partial `GET /sitemap.xml` `stale-while-revalidate` |
| `EDGE_SETTINGS_MAX_AGE` | `60` | 1 minute | Edge middleware `settings:site:v2` cache |
| `EDGE_DATA_MAX_AGE` | `300` | 5 minutes | Edge middleware `dir:snapshot:*`, `loc:disabled:v1`, `cms:page:*` |
| `PUBLIC_SETTINGS_MAX_AGE` | `60` | 1 minute | `GET /api/public/site-settings` `max-age` |
| `PUBLIC_SETTINGS_SWR` | `300` | 5 minutes | `GET /api/public/site-settings` `stale-while-revalidate` |

Client `localStorage` fallback caches (in `src/lib/public-bootstrap.ts` and `src/lib/theme-policy.ts`):
- `lc_cached_site_settings`: stores last normalized `SiteSettings` with ISO-normalized `updatedAt`; superseded immediately by any newer or equal `updatedAt` (edge bootstrap, `/api/public/site-settings`, Firestore `onSnapshot`, or cross-tab `storage` event) and guarded by `shouldAcceptIncomingSettings` so a strictly older response never reverts newer settings.
- `lc_cached_theme_policy`: synced alongside `SiteSettings` via `writeCachedThemePolicy`.
- `lc_cached_home_feed_v1`: `HOME_FEED_CACHE_TTL_MINUTES = 10` (600 s).

---

## 2. Editable Item -> Propagation Matrix

| Editable Item | Authoritative Doc / Collection | Save / Mutation Path | Primary Consumers | Invalidation / Versioning | Max Staleness (Same POP) | Max Staleness (Remote POP) | Open Browser Tab |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Site Settings & Global SEO** | `settings/site` | `POST /api/admin/settings`, `POST /api/admin/settings/reset` | Edge SSR (`_middleware.ts`), `GET /api/public/site-settings`, `SiteSettingsContext`, `sitemap.xml` | Writes ISO `updatedAt`; calls `invalidateCfSettingsCaches` (purges `settings:site:v2`, `dir:snapshot*`, `/api/public/site-settings`, `/sitemap.xml`, `/robots.txt`). `dir:snapshot` keys are versioned by `settings.updatedAt`. Non-fatal if `cache.delete` fails. | Immediate on next request | Up to `60s` (`EDGE_SETTINGS_MAX_AGE` / `PUBLIC_SETTINGS_MAX_AGE`), plus SWR window if edge serves stale while revalidating | Real-time via Firestore `onSnapshot` (plus cross-tab `storage` event) |
| **Theme Policy** | `settings/site.themePolicy` | `POST /api/admin/settings` | Inline head pre-paint script, `SiteSettingsContext` | Same as Site Settings (`updatedAt` + `invalidateCfSettingsCaches`) | Immediate on next request | Up to `60s` | Real-time via Firestore `onSnapshot` (no flash or load toast) |
| **CMS Pages** (`about`, `faq`, `help`, `privacy`, `terms`, `dmca`, `disclaimer`, `contact`, `complaint`) | `cms_pages/{slug}` | `POST /api/admin/cms/{publish,unpublish,page,draft}` | `GET /api/cms/pages`, Edge SSR (`_middleware.ts`), `sitemap.xml`, client `usePublishedCmsPage` | Calls `invalidateCfCmsCaches(request.url, slug)` (purges `cms:page:{slug}` + `/sitemap.xml` + `/robots.txt`) | Immediate on next request | Up to `300s` (`EDGE_DATA_MAX_AGE`) for HTML SSR; `600s` for sitemap | On navigation / reload |
| **FAQs & Help Articles** | `faqs/*`, `help_articles/*` | Admin CMS CRUD endpoints | `/faq`, `/help`, homepage FAQ preview, Edge SSR | `invalidateCfCmsCaches` / `EDGE_DATA_MAX_AGE` | Immediate (same POP) to `300s` | Up to `300s` (`EDGE_DATA_MAX_AGE`) | On navigation / reload |
| **Groups (Submit / Approve / Reject / Hide / Edit / Delete)** | `groups/{id}` (+ `groupOwnership/{id}`) | `POST /api/groups/submit`, `POST /api/admin/groups/mutate`, `POST /api/admin/counters/recount` | Edge SSR directory snapshots, `/groups`, `/groups/:id`, `sitemap.xml`, admin overview/badges | Calls `invalidateCfDirectoryCaches` (purges `dir:snapshot*`, `loc:disabled:v1`, `/sitemap.xml`, `/robots.txt`). Client emits `lc-admin-stats-invalidated` for instant admin refresh. | Immediate on next request | Up to `300s` (`EDGE_DATA_MAX_AGE`) for list snapshots; `0s` for `/groups/:id` (direct fetch) | Immediate in acting admin console; on reload/refresh for public list |
| **Taxonomy & Locations** | `categories/*`, `platforms/*`, `states/*`, `districts/*`, `cities/*` | Admin Taxonomy / Locations actions | `TaxonomyContext`, `LocationContext`, Edge SSR, `sitemap.xml` | `TaxonomyContext` / `LocationContext` real-time `onSnapshot`; edge snapshots expire at `EDGE_DATA_MAX_AGE` (or earlier when `settings.updatedAt` bumps) | Immediate in SPA; up to `300s` edge SSR | Up to `300s` (`EDGE_DATA_MAX_AGE`) | Real-time via `onSnapshot` |
| **Announcements** | `announcements/*` | `POST /api/admin/announcements` | `GET /api/announcements`, `AnnouncementBanner` | `Cache-Control: public, max-age=60` | Up to `60s` | Up to `60s` | On next load |
| **`/robots.txt`** | Static policy in `src/lib/cache-policy.ts` + `functions/robots.txt.ts` | Settings / CMS / directory purge or deploy | Search crawlers | `purgeCfRobotsEdgeCache` (Firebase-free route) | Immediate on purge | Up to `300s` (`ROBOTS_MAX_AGE`) + `900s` SWR | N/A |
| **`/sitemap.xml`** | Computed by `src/lib/seo-builder.ts` | Settings / CMS / directory mutation | Search crawlers | `purgeCfSitemapEdgeCache` (clears isolate map, `/sitemap.xml`, `/__cache/sitemap-last-good.xml`, `/robots.txt`) | Immediate on purge | Up to `600s` (`SITEMAP_MAX_AGE`) + `3600s` SWR (`60s` if degraded) | N/A |
| **Email Templates & Quotas** | `email_templates/*`, `settings/site.emailQuotaSettings` | Admin Notifications / Settings | Server-side `mail-core.ts` dispatch | Read directly server-side on dispatch | Immediate | Immediate | Immediate in studio |

---

## 3. Zero-Waterfall Versioned Snapshot Strategy

On directory routes (`/`, `/groups`, `/category/:slug`, `/platform/:slug`, `/state/:slug`, `/district/:slug`), `functions/_middleware.ts`:
1. Synchronously peeks `settings:site:v2` from the local isolate `Map` (`peekIsolateCacheValue`, zero network I/O) to obtain a `hintedVersion` (`settings.updatedAt`).
2. Fetches `settings:site:v2` and the directory snapshot key (`dir:snapshot:home:v4:<version>` or `dir:snapshot:v4:<version>`) **in parallel** via `Promise.all` — preserving zero sequential RTT waterfall on cold or matching-warm requests.
3. After `Promise.all` resolves:
   - If the snapshot was just fetched fresh and `settings.updatedAt` returned a newer `liveVersion`, it primes the new versioned key (`primeCachedJson`) without issuing a second Firestore read.
   - If the snapshot came from a cached entry whose version differed from `liveVersion` (for example, on a remote POP where `settings:site:v2` expired at `60s` while the older `dir:snapshot` still had TTL remaining out of `300s`), it fetches once under the new versioned key so visitors do not wait up to `300s` for the old directory snapshot to expire.

---

## 4. Cloudflare Cache API Per-POP Scoping Note

Cloudflare Pages Functions expose `caches.default` and per-worker isolate `Map` storage, **both of which are strictly scoped to the single Cloudflare data center (POP) and isolate handling the request**. Calling `invalidateCfSettingsCaches`, `invalidateCfDirectoryCaches`, `invalidateCfCmsCaches`, `purgeCfSitemapEdgeCache`, or `purgeCfRobotsEdgeCache`:
- Clears the current isolate and current POP's `caches.default` immediately.
- Does **not** broadcast a global purge to other Cloudflare POPs (which requires a zone-level Cloudflare API token and paid/custom DNS zone configuration).
- Remote POPs converge automatically via the bounded TTLs in §1 and `settings.updatedAt` cache-key versioning in §3.

---

## 5. Deploy Version Check, `_headers` & List Freshness (K4)

1. **`/version.json` deploy check:**
   - Every Vite production build generates `dist/version.json` (`{ version, builtAt }`).
   - `public/_headers` serves `/version.json` with `Cache-Control: no-store`, and `/`, `/index.html`, `/google5e0c132c682138aa.html`, and `/google5e0c132c682138aa` with `Cache-Control: no-cache, must-revalidate`. Hashed `/assets/*` bundles remain `public, max-age=31536000, immutable`.
   - `UpdateAvailableBanner` polls `/version.json` (`cache: "no-store"`) on window `focus`, `visibilitychange`, and every 3 minutes, displaying a non-blocking `"Update available. Refresh"` banner (never auto-reloads while a form is open).
2. **Webmaster & Member List Freshness (`useFreshList` + `ListFreshnessBar`):**
   - `admin-groups`, `admin-users`, `admin-reports`, and member `dashboard` display a `"Last updated"` timestamp plus a manual **Refresh** button.
   - Lists refresh automatically after every mutation, on window `focus`/`visibilitychange`, and on browser `online` reconnect (with a 5-second throttle for focus refreshes).

---

## 6. Security Headers, `/llms.txt` & Static Parity (`Z3` / `Z6`)

1. **Single source of truth for security headers:**
   - `artifacts/linkcloud/src/lib/security-headers.ts` defines `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy` (`strict-origin-when-cross-origin`, overridden to `no-referrer` on `/acctmgmt`), `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, and `Content-Security-Policy-Report-Only` (Report-Only only; no enforced CSP or fake HSTS preload).
   - Edge SSR (`src/lib/edge-seo.ts`) applies headers via `buildDocumentSecurityHeaders`; static asset headers in `artifacts/linkcloud/public/_headers` and `public/_headers` are generated and verified via:
     ```bash
     node scripts/sync-headers.cjs --check
     ```
2. **`/llms.txt` & `robots.txt` parity:**
   - `/llms.txt` is stored identically in `artifacts/linkcloud/public/llms.txt` and `public/llms.txt` and excluded in all 4 copies of `_routes.json` (plus `functions/_middleware.ts` enforces `text/plain; charset=utf-8` if routed).
   - `Allow: /llms.txt` must stay identical across `artifacts/linkcloud/src/lib/seo-builder.ts`, `artifacts/linkcloud/public/robots.txt`, and `public/robots.txt` (enforced by `scripts/test-gsc-verification-v7.cjs`).
   - Missing non-HTML static files (e.g. `/.well-known/ard.json`, `/ai-catalog.json`) are probed via `env.ASSETS.fetch` in `functions/_middleware.ts` and return genuine `404 text/plain; charset=utf-8` (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`) rather than SPA `200 index.html`.

---

## 7. Submission Readiness & Bootstrap Booleans (Pack N)
1. **`GET /api/groups/submit` returns `Cache-Control: no-store`** so changes to `submissionMode` or Cloudflare Turnstile environment variables are reflected immediately without waiting for stale edge caches.
2. **Public bootstrap booleans:** `functions/_middleware.ts` (`public-bootstrap.ts`) and `GET /api/public/site-settings` compute `resolveServerSubmissionState` server-side and expose only public-safe booleans (`guestSubmissionAvailable`, `turnstileConfigured`, `effectiveSubmissionMode`). The client no longer guesses readiness from a dead `window.__LINKCLOUD_TURNSTILE_READY__` flag.
3. **`VITE_TURNSTILE_SITE_KEY` build-time note:** Changing `VITE_TURNSTILE_SITE_KEY` in Cloudflare Pages requires a **redeploy** so the updated public site key is baked into the Vite bundle and served fresh after `/version.json` update banner refresh.
