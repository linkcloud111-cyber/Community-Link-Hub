#!/usr/bin/env node
/**
 * P7 Offline Test Suite — Performance & Stability
 *
 * Verifies:
 * 1. admin-settings.tsx lazy-loads CmsPageEditorModal via React.lazy + Suspense (gated by editingCmsPage)
 *    with NO static default import.
 * 2. admin-notifications.tsx lazy-loads EmailTemplatesStudio via React.lazy + Suspense
 *    with NO static default import.
 * 3. src/server/telemetry-api.ts calls .unref?.() (or .unref()) on its cleanup setInterval.
 * 4. App.tsx resets RouteErrorBoundary on route change (key={normalizedLocation}) and offers a
 *    non-reload Try Again recovery handler.
 * 5. group-detail.tsx guards async fetch with abort/cancel cleanup and exposes a retry action on error.
 * 6. All 9 onSnapshot listeners across src/ (SiteSettingsContext, TaxonomyContext x4, AuthContext,
 *    LocationContext x2, firestore.ts) attach an error callback AND return/invoke unsubscribe cleanup.
 * 7. Every setInterval in src/ has a matching clearInterval in the same file (or .unref on server timers).
 * 8. group-card.tsx sets explicit width, height, loading="lazy", and decoding="async" on group logo <img>.
 * 9. index.html uses Google Fonts display=swap with preconnect hints.
 * 10. docs/FIREBASE_FREE_PLAN.md reflects the updated robots.txt TTL (max-age=300), documents estimated
 *     Firestore reads per page view, records before/after local mocked build bundle sizes, and directs
 *     the owner to run pagespeed.web.dev after deploy (without fabricated PageSpeed scores).
 */

const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");

let passed = 0;
let failed = 0;

function check(cond, label, detail = "") {
  if (cond) {
    passed++;
    console.log(`  PASS: ${label}`);
  } else {
    failed++;
    console.error(`  FAIL: ${label}${detail ? ` :: ${detail}` : ""}`);
  }
}

function readRel(p) {
  return fs.readFileSync(path.join(repoRoot, p), "utf8");
}

function main() {
  console.log("=== P7 Performance & Stability Verification ===");

  // 1. Lazy CmsPageEditorModal
  const adminSettings = readRel("artifacts/linkcloud/src/pages/admin-settings.tsx");
  const hasStaticCmsEditor = /^import\s+CmsPageEditorModal\s+from\s+["']@\/components\/cms\/CmsPageEditorModal["']/m.test(
    adminSettings
  );
  const hasLazyCmsEditor = /lazy\(\s*\(\)\s*=>\s*import\(\s*["']@\/components\/cms\/CmsPageEditorModal["']\s*\)\s*\)/.test(
    adminSettings
  );
  const hasSuspenseCmsEditor = /editingCmsPage\s*&&\s*[\s\S]{0,120}<Suspense[\s\S]{0,120}<CmsPageEditorModal/.test(
    adminSettings
  );
  check(
    !hasStaticCmsEditor && hasLazyCmsEditor && hasSuspenseCmsEditor,
    "1a. admin-settings.tsx lazy-loads CmsPageEditorModal inside Suspense gated by editingCmsPage",
    JSON.stringify({ hasStaticCmsEditor, hasLazyCmsEditor, hasSuspenseCmsEditor })
  );

  // 2. Lazy EmailTemplatesStudio
  const adminNotif = readRel("artifacts/linkcloud/src/pages/admin-notifications.tsx");
  const hasStaticEmailStudio = /^import\s+EmailTemplatesStudio\s+from\s+["']@\/components\/admin\/EmailTemplatesStudio["']/m.test(
    adminNotif
  );
  const hasLazyEmailStudio = /lazy\(\s*\(\)\s*=>\s*import\(\s*["']@\/components\/admin\/EmailTemplatesStudio["']\s*\)\s*\)/.test(
    adminNotif
  );
  const hasSuspenseEmailStudio = /<Suspense[\s\S]{0,160}<EmailTemplatesStudio/.test(adminNotif);
  check(
    !hasStaticEmailStudio && hasLazyEmailStudio && hasSuspenseEmailStudio,
    "2a. admin-notifications.tsx lazy-loads EmailTemplatesStudio inside Suspense",
    JSON.stringify({ hasStaticEmailStudio, hasLazyEmailStudio, hasSuspenseEmailStudio })
  );

  // 3. telemetry-api.ts interval .unref()
  const telemetry = readRel("artifacts/linkcloud/src/server/telemetry-api.ts");
  check(
    telemetry.includes("setInterval(") && /\.unref\?\.\(\)|\.unref\(\)/.test(telemetry),
    "3a. telemetry-api.ts calls .unref()/.unref?.() on its rate-limit cleanup interval"
  );

  // 4. App.tsx RouteErrorBoundary key={normalizedLocation} + non-reload Try Again
  const appSrc = readRel("artifacts/linkcloud/src/App.tsx");
  check(
    appSrc.includes("RouteErrorBoundary") &&
      /RouteErrorBoundary\s+key=\{normalizedLocation\}/.test(appSrc) &&
      appSrc.includes("Try Again"),
    "4a. App.tsx resets RouteErrorBoundary with key={normalizedLocation} and exposes Try Again"
  );

  // 5. group-detail.tsx abort/cancel + retry
  const detailSrc = readRel("artifacts/linkcloud/src/pages/group-detail.tsx");
  check(
    (detailSrc.includes("AbortController") || detailSrc.includes("cancelled") || detailSrc.includes("isCancelled")) &&
      /Retry|Try Again|loadGroup|retryNonce/i.test(detailSrc),
    "5a. group-detail.tsx guards async loading with cancellation/abort and supports retry"
  );

  // 6. All onSnapshot listeners have error callback and unsubscribe cleanup
  const snapSpecs = [
    { file: "artifacts/linkcloud/src/contexts/SiteSettingsContext.tsx", count: 1, cleanups: ["unsub"] },
    { file: "artifacts/linkcloud/src/contexts/TaxonomyContext.tsx", count: 4, cleanups: ["unsubCats()", "unsubPlats()", "unsubCts()", "unsubLangs()"] },
    { file: "artifacts/linkcloud/src/contexts/AuthContext.tsx", count: 1, cleanups: ["unsubscribe()"] },
    { file: "artifacts/linkcloud/src/contexts/LocationContext.tsx", count: 2, cleanups: ["unsubStates()", "unsubMeta()"] },
    { file: "artifacts/linkcloud/src/lib/firestore.ts", count: 1, cleanups: ["unsubscribe()"] },
  ];
  let snapIssues = [];
  for (const spec of snapSpecs) {
    const src = readRel(spec.file);
    const lines = src.split("\n");
    const hits = [];
    lines.forEach((l, i) => {
      if (l.includes("onSnapshot(")) hits.push(i);
    });
    if (hits.length !== spec.count) {
      snapIssues.push(`${spec.file}: expected ${spec.count} onSnapshot, got ${hits.length}`);
    }
    for (const idx of hits) {
      const windowText = lines.slice(idx, idx + 65).join("\n");
      const hasErrCb = /,\s*(?:async\s*)?\((?:err|error|)\)\s*=>/.test(windowText);
      if (!hasErrCb) {
        snapIssues.push(`${spec.file}:${idx + 1} missing error callback`);
      }
    }
    for (const c of spec.cleanups) {
      if (!src.includes(c)) snapIssues.push(`${spec.file} missing cleanup ${c}`);
    }
  }
  check(
    snapIssues.length === 0,
    "6a. All 9 onSnapshot listeners across src/ include error callbacks and unsubscribe cleanup",
    snapIssues.join("; ")
  );

  // 7. Every setInterval has clearInterval >= count (or .unref)
  const intervalFiles = [
    "artifacts/linkcloud/src/components/dashboard/tabs/SettingsTab.tsx",
    "artifacts/linkcloud/src/components/dashboard/VerifyPhoneModal.tsx",
    "artifacts/linkcloud/src/components/dashboard/ChangeEmailModal.tsx",
    "artifacts/linkcloud/src/components/dashboard/AccountSecuritySection.tsx",
    "artifacts/linkcloud/src/components/announcement-banner.tsx",
    "artifacts/linkcloud/src/pages/acctmgmt.tsx",
    "artifacts/linkcloud/src/pages/login.tsx",
    "artifacts/linkcloud/src/pages/webmaster-login.tsx",
    "artifacts/linkcloud/src/pages/admin-settings.tsx",
    "artifacts/linkcloud/src/pages/verify-email.tsx",
    "artifacts/linkcloud/src/server/telemetry-api.ts",
  ];
  const intIssues = [];
  for (const f of intervalFiles) {
    const src = readRel(f);
    const si = (src.match(/setInterval\(/g) || []).length;
    const ci = (src.match(/clearInterval\(/g) || []).length;
    const ur = (src.match(/\.unref\?\.\(\)|\.unref\(\)/g) || []).length;
    if (ci + ur < si) intIssues.push(`${f}: set=${si}, clear=${ci}, unref=${ur}`);
  }
  check(
    intIssues.length === 0,
    "7a. Every setInterval across src/ has matching clearInterval or .unref()",
    intIssues.join("; ")
  );

  // 8. group-card.tsx image attributes (W6: accepts spread from buildResponsiveCloudinaryImageProps returning width/height)
  const cardSrc = readRel("artifacts/linkcloud/src/components/group-card.tsx");
  const cloudSrc = readRel("artifacts/linkcloud/src/lib/cloudinary.ts");
  const hasDirectDims = cardSrc.includes("width={56}") && cardSrc.includes("height={56}");
  const hasHelperDims =
    cardSrc.includes("buildResponsiveCloudinaryImageProps(group.logoUrl, 56, 56") &&
    /\bwidth\b/.test(cloudSrc) &&
    /\bheight\b/.test(cloudSrc);
  check(
    (hasDirectDims || hasHelperDims) &&
      cardSrc.includes('loading="lazy"') &&
      cardSrc.includes('decoding="async"'),
    "8a. group-card.tsx sets explicit width/height (via buildResponsiveCloudinaryImageProps), loading='lazy', and decoding='async'"
  );

  // 9. index.html fonts display=swap + preconnect
  const indexHtml = readRel("artifacts/linkcloud/index.html");
  check(
    indexHtml.includes('rel="preconnect"') && indexHtml.includes("display=swap"),
    "9a. index.html uses font preconnect and display=swap"
  );

  // 10. docs/FIREBASE_FREE_PLAN.md updated
  const freePlan = readRel("docs/FIREBASE_FREE_PLAN.md");
  check(
    freePlan.includes("max-age=300") &&
      !freePlan.includes("max-age=3600, stale-while-revalidate=86400") &&
      freePlan.includes("pagespeed.web.dev") &&
      freePlan.includes("Per-Page-View") &&
      freePlan.includes("CmsPageEditorModal") &&
      freePlan.includes("EmailTemplatesStudio"),
    "10a. docs/FIREBASE_FREE_PLAN.md has synced robots TTL, per-page-view read estimates, bundle split table, and pagespeed.web.dev owner note"
  );
  // Ensure no fabricated PageSpeed/Lighthouse numeric score claim (e.g. "PageSpeed score: 98" or "Lighthouse 95/100")
  check(
    !/(?:pagespeed|lighthouse)\s*(?:score\s*[:=]?\s*)?\d{2,3}\b/i.test(freePlan),
    "10b. docs/FIREBASE_FREE_PLAN.md does not claim any fabricated PageSpeed/Lighthouse score"
  );

  // 11. Built dist check (when artifacts/linkcloud/dist/assets exists)
  const assetsDir = path.join(appRoot, "dist/assets");
  if (fs.existsSync(assetsDir)) {
    const files = fs.readdirSync(assetsDir);
    const hasCmsEditorChunk = files.some((f) => f.startsWith("CmsPageEditorModal-") && f.endsWith(".js"));
    const hasEmailStudioChunk = files.some((f) => f.startsWith("EmailTemplatesStudio-") && f.endsWith(".js"));
    check(
      hasCmsEditorChunk && hasEmailStudioChunk,
      "11a. dist/assets contains separate async chunks for CmsPageEditorModal and EmailTemplatesStudio",
      JSON.stringify({ hasCmsEditorChunk, hasEmailStudioChunk })
    );
  } else {
    check(false, "11a. artifacts/linkcloud/dist/assets exists for chunk verification");
  }

  console.log(`\nP7 Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main();
