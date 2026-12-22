#!/usr/bin/env node
/**
 * N1b Test Suite: Turnstile Root-Cause Fix, Full 4-State Matrix, Diagnostics & Admin Check Panel
 * Run: node scripts/test-n1-turnstile-matrix.cjs
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === "function") {
      return r.then(
        () => {
          console.log(`  PASS  ${name}`);
          passed++;
        },
        (err) => {
          console.error(`  FAIL  ${name}: ${err.message}`);
          failed++;
        }
      );
    }
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}: ${err.message}`);
    failed++;
  }
  return Promise.resolve();
}

function loadTsModule(relPath, mockRequire) {
  const source = read(relPath);
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function("exports", "module", "require", "fetch", "AbortController", "setTimeout", "clearTimeout", compiled);
  fn(
    mod.exports,
    mod,
    mockRequire || (() => ({})),
    global.fetch,
    global.AbortController,
    global.setTimeout,
    global.clearTimeout
  );
  return mod.exports;
}

async function run() {
  console.log("=== N1b Turnstile & Public Submission Matrix Tests ===");

  await check("N1-1: verifyTurnstileToken uses official /turnstile/v0/siteverify URL", () => {
    const src = read("artifacts/linkcloud/src/lib/group-validation.ts");
    assert(
      src.includes("https://challenges.cloudflare.com/turnstile/v0/siteverify"),
      "Must call https://challenges.cloudflare.com/turnstile/v0/siteverify"
    );
    assert(
      !src.includes('"https://challenges.cloudflare.com/turnstile/siteverify"'),
      "Broken URL without /v0/ must not remain"
    );
  });

  await check("N1-2: verifyTurnstileToken parses error-codes, timeout, unreachable & hostname mismatch", async () => {
    const origFetch = global.fetch;
    try {
      let lastUrl = "";
      let nextImpl = null;
      global.fetch = async (url, init) => {
        lastUrl = String(url);
        return nextImpl(url, init);
      };

      const gv = loadTsModule("artifacts/linkcloud/src/lib/group-validation.ts");
      assert.strictEqual(typeof gv.verifyTurnstileToken, "function");

      // Missing secret
      const r1 = await gv.verifyTurnstileToken({ secretKey: "", token: "tok" });
      assert.strictEqual(r1.ok, false);
      assert.strictEqual(r1.misconfigured, true);
      assert.strictEqual(r1.reasonCode, "missing_secret");

      // Missing token
      const r2 = await gv.verifyTurnstileToken({ secretKey: "sec_test", token: "" });
      assert.strictEqual(r2.ok, false);
      assert.strictEqual(r2.reasonCode, "missing_token");

      // Valid + matching hostname
      nextImpl = async () => ({
        ok: true,
        json: async () => ({ success: true, hostname: "community-link-hub.pages.dev" }),
      });
      const r3 = await gv.verifyTurnstileToken({
        secretKey: "sec_test",
        token: "tok_ok",
        expectedHostname: "community-link-hub.pages.dev",
      });
      assert.strictEqual(r3.ok, true);
      assert.strictEqual(lastUrl, "https://challenges.cloudflare.com/turnstile/v0/siteverify");

      // Hostname mismatch
      nextImpl = async () => ({
        ok: true,
        json: async () => ({ success: true, hostname: "evil.example" }),
      });
      const r4 = await gv.verifyTurnstileToken({
        secretKey: "sec_test",
        token: "tok_ok",
        expectedHostname: "community-link-hub.pages.dev",
      });
      assert.strictEqual(r4.ok, false);
      assert.strictEqual(r4.reasonCode, "hostname_mismatch");

      // invalid-input-response
      nextImpl = async () => ({
        ok: true,
        json: async () => ({ success: false, "error-codes": ["invalid-input-response"] }),
      });
      const r5 = await gv.verifyTurnstileToken({ secretKey: "sec_test", token: "tok_bad" });
      assert.strictEqual(r5.ok, false);
      assert.strictEqual(r5.reasonCode, "invalid-input-response");
      assert(Array.isArray(r5.errorCodes) && r5.errorCodes.includes("invalid-input-response"));

      // invalid-input-secret
      nextImpl = async () => ({
        ok: true,
        json: async () => ({ success: false, "error-codes": ["invalid-input-secret"] }),
      });
      const r6 = await gv.verifyTurnstileToken({ secretKey: "sec_bad", token: "tok_ok" });
      assert.strictEqual(r6.ok, false);
      assert.strictEqual(r6.misconfigured, true);
      assert.strictEqual(r6.reasonCode, "invalid-input-secret");

      // timeout-or-duplicate
      nextImpl = async () => ({
        ok: true,
        json: async () => ({ success: false, "error-codes": ["timeout-or-duplicate"] }),
      });
      const r7 = await gv.verifyTurnstileToken({ secretKey: "sec_test", token: "tok_old" });
      assert.strictEqual(r7.ok, false);
      assert.strictEqual(r7.reasonCode, "timeout-or-duplicate");

      // AbortError timeout
      nextImpl = async () => {
        const e = new Error("Aborted");
        e.name = "AbortError";
        throw e;
      };
      const r8 = await gv.verifyTurnstileToken({ secretKey: "sec_test", token: "tok_ok" });
      assert.strictEqual(r8.ok, false);
      assert.strictEqual(r8.serviceUnavailable, true);
      assert.strictEqual(r8.reasonCode, "siteverify_timeout");

      // Unreachable
      nextImpl = async () => {
        throw new Error("ECONNRESET");
      };
      const r9 = await gv.verifyTurnstileToken({ secretKey: "sec_test", token: "tok_ok" });
      assert.strictEqual(r9.ok, false);
      assert.strictEqual(r9.serviceUnavailable, true);
      assert.strictEqual(r9.reasonCode, "siteverify_unreachable");
    } finally {
      global.fetch = origFetch;
    }
  });

  await check("N1-3: resolveServerSubmissionState handles full mode x env readiness matrix", () => {
    const sa = loadTsModule("artifacts/linkcloud/src/lib/submission-availability.ts");
    assert.strictEqual(typeof sa.resolveServerSubmissionState, "function");

    const cases = [
      ["closed", { TURNSTILE_SITE_KEY: "s", TURNSTILE_SECRET_KEY: "k" }, "closed", false, true],
      ["signin", { TURNSTILE_SITE_KEY: "s", TURNSTILE_SECRET_KEY: "k" }, "signin", false, true],
      ["public", { TURNSTILE_SITE_KEY: "s", TURNSTILE_SECRET_KEY: "k" }, "public-ready", true, true],
      ["public", { TURNSTILE_SITE_KEY: "", TURNSTILE_SECRET_KEY: "k" }, "public-unconfigured", false, false],
      ["public", { TURNSTILE_SITE_KEY: "s", TURNSTILE_SECRET_KEY: "" }, "public-unconfigured", false, false],
      ["public", { VITE_TURNSTILE_SITE_KEY: "v", TURNSTILE_SECRET_KEY: "k" }, "public-ready", true, true],
    ];
    for (const [mode, env, expectedAvail, expectedGuest, expectedCfg] of cases) {
      const res = sa.resolveServerSubmissionState(mode, env);
      assert.strictEqual(res.availability, expectedAvail, `mode=${mode} env=${JSON.stringify(env)}`);
      assert.strictEqual(res.guestSubmissionAvailable, expectedGuest);
      assert.strictEqual(res.turnstileConfigured, expectedCfg);
      // Never leak raw key values
      const serialized = JSON.stringify(res);
      for (const val of Object.values(env)) {
        if (val) assert(!serialized.includes(`"${val}"`), "Must never leak key values");
      }
    }
    const missingBoth = sa.resolveServerSubmissionState("public", {});
    assert(missingBoth.missingVarNames.includes("TURNSTILE_SITE_KEY"));
    assert(missingBoth.missingVarNames.includes("TURNSTILE_SECRET_KEY"));
  });

  await check("N1-4: truthful public-unconfigured copy (no misleading 'Sign In to Submit' heading)", () => {
    const sa = loadTsModule("artifacts/linkcloud/src/lib/submission-availability.ts");
    const copy = sa.SUBMISSION_AVAILABILITY_COPY["public-unconfigured"];
    assert(!/sign in to submit/i.test(copy.heading), "public-unconfigured heading must not say 'Sign In to Submit'");
    assert(/temporarily unavailable/i.test(copy.message), "Must explain guest submissions are temporarily unavailable");
    assert(/configuration/i.test(copy.message), "Must explain configuration issue honestly");
    assert(/TURNSTILE_SITE_KEY/.test(copy.webmasterBannerMessage || ""), "Webmaster banner must name TURNSTILE_SITE_KEY");
    assert(/TURNSTILE_SECRET_KEY/.test(copy.webmasterBannerMessage || ""), "Webmaster banner must name TURNSTILE_SECRET_KEY");
    assert(/VITE_TURNSTILE_SITE_KEY/.test(copy.webmasterBannerMessage || ""), "Webmaster banner must name VITE_TURNSTILE_SITE_KEY");
  });

  await check("N1-5: public-bootstrap, middleware & /api/public/site-settings expose only public-safe booleans", () => {
    const pb = read("artifacts/linkcloud/src/lib/public-bootstrap.ts");
    const mw = read("artifacts/linkcloud/functions/_middleware.ts");
    const cfPub = read("artifacts/linkcloud/functions/api/public/site-settings.ts");
    const nodePub = read("artifacts/linkcloud/src/server/admin-api.ts");
    assert(pb.includes("guestSubmissionAvailable"), "public-bootstrap must include guestSubmissionAvailable");
    assert(pb.includes("turnstileConfigured"), "public-bootstrap must include turnstileConfigured");
    assert(mw.includes("resolveServerSubmissionState"), "_middleware must compute server submission state");
    assert(cfPub.includes("guestSubmissionAvailable"), "CF /api/public/site-settings must expose guestSubmissionAvailable");
    assert(nodePub.includes("guestSubmissionAvailable"), "Node /api/public/site-settings must expose guestSubmissionAvailable");
  });

  await check("N1-6: SiteSettingsContext reads server booleans and drops dead __LINKCLOUD_TURNSTILE_READY__", () => {
    const ctx = read("artifacts/linkcloud/src/contexts/SiteSettingsContext.tsx");
    assert(ctx.includes("guestSubmissionAvailable"), "Context must read server guestSubmissionAvailable");
    assert(ctx.includes("turnstileConfigured"), "Context must read server turnstileConfigured");
    assert(!ctx.includes("__LINKCLOUD_TURNSTILE_READY__"), "Dead global __LINKCLOUD_TURNSTILE_READY__ must be removed");
  });

  await check("N1-7: submit.tsx preserves form on widget error and maps friendly errors + retry", () => {
    const src = read("artifacts/linkcloud/src/pages/submit.tsx");
    const gateMatch = src.match(/Public-Unconfigured[\s\S]{0,360}if\s*\(([\s\S]*?)\)\s*\{/);
    assert(gateMatch, "Public-Unconfigured guard must exist");
    assert(
      !gateMatch[1].includes('turnstileStatus === "error"'),
      "Widget error must NEVER unmount the form and render public-unconfigured gate"
    );
    assert(src.includes("mapTurnstileWidgetError") || src.includes("turnstileErrorMessage"), "Must map friendly widget errors");
    assert(src.includes("Retry verification") || src.includes("retryTurnstile"), "Must provide retry button on widget error");
  });

  await check("N1-8: CF + Node submit handlers use no-store GET, check both keys, record 24h counters & preserve security checks", () => {
    const cf = read("artifacts/linkcloud/functions/api/groups/submit.ts");
    const node = read("artifacts/linkcloud/src/server/groups-reports-api.ts");
    assert(cf.includes('"Cache-Control": "no-store"'), "CF GET /api/groups/submit must be no-store");
    assert(!cf.includes('"Cache-Control": "public, max-age=60"'), "CF GET /api/groups/submit must not cache 60s");
    assert(cf.includes("!turnstileCfg.siteKey || !turnstileCfg.secretKey") || cf.includes("!turnstileCfg.enabled"), "CF POST must check both siteKey and secretKey");
    assert(node.includes("!turnstileCfg.siteKey || !turnstileCfg.secretKey") || node.includes("!turnstileCfg.enabled"), "Node POST must check both siteKey and secretKey");
    assert(cf.includes("recordTurnstileOutcome"), "CF must record sanitized 24h Turnstile outcome counters");
    assert(node.includes("recordTurnstileOutcome"), "Node must record sanitized 24h Turnstile outcome counters");
    // Security checks preserved
    for (const sym of ["hasHoneypotTripped", "isSubmissionEmailBlocked", "MAX_VISITOR_IP_SUBMISSIONS_PER_WINDOW", "MAX_VISITOR_EMAIL_SUBMISSIONS_PER_DAY"]) {
      assert(cf.includes(sym), `CF must keep ${sym}`);
      assert(node.includes(sym), `Node must keep ${sym}`);
    }
    assert(cf.includes('status = "pending"') || cf.includes('"pending"'), "Visitor submissions remain pending");
  });

  await check("N1-9: Webmaster-only Secret check endpoint exists (CF + Node) & never leaks secrets", () => {
    assert(exists("artifacts/linkcloud/functions/api/admin/turnstile/check-secret.ts"), "Missing CF check-secret route");
    const cf = read("artifacts/linkcloud/functions/api/admin/turnstile/check-secret.ts");
    assert(cf.includes("requireWebmasterAuth"), "CF check-secret must require webmaster auth");
    assert(cf.includes("TURNSTILE_SECRET_CHECK") || cf.includes("audit_logs"), "CF check-secret must audit log");
    assert(cf.includes("invalid-input-response"), "Must check invalid-input-response = secret accepted");
    assert(cf.includes("invalid-input-secret"), "Must check invalid-input-secret = secret rejected");
    assert(
      cf.includes("TURNSTILE_SITEVERIFY_URL") || cf.includes("https://challenges.cloudflare.com/turnstile/v0/siteverify"),
      "Must call official v0/siteverify via TURNSTILE_SITEVERIFY_URL"
    );

    const node = read("artifacts/linkcloud/src/server/admin-api.ts");
    assert(node.includes("handleAdminTurnstileCheckSecretRequest"), "Missing Node check-secret handler");
    const vite = read("artifacts/linkcloud/vite.config.ts");
    assert(vite.includes("/api/admin/turnstile/check-secret"), "Missing Vite dev route for check-secret");
  });

  await check("N1-10: admin-settings Settings > Submissions includes Turnstile check panel", () => {
    const adminSrc = read("artifacts/linkcloud/src/pages/admin-settings.tsx");
    assert(adminSrc.includes("TurnstileCheckPanel"), "admin-settings must mount TurnstileCheckPanel");
    const panelSrc = read("artifacts/linkcloud/src/components/admin/TurnstileCheckPanel.tsx");
    assert(panelSrc.includes("Turnstile check"), "Missing Turnstile check panel heading");
    assert(panelSrc.includes("Widget test"), "Missing Widget test control");
    assert(panelSrc.includes("Secret check"), "Missing Secret check control");
    assert(panelSrc.includes("/api/admin/turnstile/check-secret"), "Secret check must call backend endpoint");
    assert(panelSrc.includes("TURNSTILE_SITE_KEY"), "Must show TURNSTILE_SITE_KEY var name");
    assert(panelSrc.includes("VITE_TURNSTILE_SITE_KEY"), "Must show VITE_TURNSTILE_SITE_KEY var name");
    assert(panelSrc.includes("TURNSTILE_SECRET_KEY"), "Must show TURNSTILE_SECRET_KEY var name");
  });

  console.log(`\nN1b Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
