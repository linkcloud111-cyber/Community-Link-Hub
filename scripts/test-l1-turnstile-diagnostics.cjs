#!/usr/bin/env node
/**
 * L1 Turnstile Diagnostics Follow-Up Test Suite
 * Run: node scripts/test-l1-turnstile-diagnostics.cjs
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === "function") {
      return r.then(
        () => { console.log(`  PASS  ${name}`); passed++; },
        (e) => { console.error(`  FAIL  ${name}: ${e.message}`); failed++; }
      );
    }
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (e) {
    console.error(`  FAIL  ${name}: ${e.message}`);
    failed++;
  }
  return Promise.resolve();
}

function loadTs(relPath, customRequire) {
  const src = read(relPath);
  const compiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function("exports", "module", "require", compiled);
  fn(mod.exports, mod, customRequire || (() => ({})));
  return mod.exports;
}

const subAvail = loadTs("artifacts/linkcloud/src/lib/submission-availability.ts");

(async () => {
  console.log("=== L1 Turnstile Diagnostics Test Suite ===");

  await check("L1-1: Webmaster widget error mapping covers 110200, 110100, 110110, 400020, 400070, 200500, 110600, 110620, 300x, 600x", () => {
    assert.ok(subAvail.mapTurnstileWidgetErrorForWebmaster("110200").includes("Hostname Management"));
    assert.ok(subAvail.mapTurnstileWidgetErrorForWebmaster("110100").includes("site key"));
    assert.ok(subAvail.mapTurnstileWidgetErrorForWebmaster("110110").includes("site key"));
    assert.ok(subAvail.mapTurnstileWidgetErrorForWebmaster("400020").includes("site key"));
    assert.ok(subAvail.mapTurnstileWidgetErrorForWebmaster("400070").includes("disabled"));
    assert.ok(subAvail.mapTurnstileWidgetErrorForWebmaster("200500").includes("iframe blocked"));
    assert.ok(subAvail.mapTurnstileWidgetErrorForWebmaster("110600").includes("timed out"));
    assert.ok(subAvail.mapTurnstileWidgetErrorForWebmaster("110620").includes("timed out"));
    assert.ok(subAvail.mapTurnstileWidgetErrorForWebmaster("300010").includes("300x"));
    assert.ok(subAvail.mapTurnstileWidgetErrorForWebmaster("600010").includes("600x"));
  });

  await check("L1-2: Guest error copy stays truthful and never leaks internal Cloudflare dashboard details", () => {
    const guest110200 = subAvail.mapTurnstileWidgetError("110200");
    assert.ok(!guest110200.includes("Hostname Management"));
    assert.ok(!guest110200.includes("TURNSTILE_SECRET_KEY"));
    assert.ok(guest110200.toLowerCase().includes("sign in"));
  });

  await check("L1-3: Numeric allowlist strictly rejects non-numeric strings, tokens & unknown codes", () => {
    assert.strictEqual(subAvail.normalizeTurnstileWidgetErrorCode("110200"), "110200");
    assert.strictEqual(subAvail.normalizeTurnstileWidgetErrorCode(110200), "110200");
    assert.strictEqual(subAvail.normalizeTurnstileWidgetErrorCode("300099"), "300099");
    assert.strictEqual(subAvail.normalizeTurnstileWidgetErrorCode("600099"), "600099");
    assert.strictEqual(subAvail.normalizeTurnstileWidgetErrorCode("999999"), null);
    assert.strictEqual(subAvail.normalizeTurnstileWidgetErrorCode("script_blocked"), null);
    assert.strictEqual(subAvail.normalizeTurnstileWidgetErrorCode("0x4AAAA_token"), null);
    assert.strictEqual(subAvail.normalizeTurnstileWidgetErrorCode(""), null);
    assert.strictEqual(subAvail.turnstileWidgetErrorOutcomeKey("110200"), "widget_error_110200");
    assert.strictEqual(subAvail.turnstileWidgetErrorOutcomeKey("300020"), "widget_error_300x");
    assert.strictEqual(subAvail.turnstileWidgetErrorOutcomeKey("600010"), "widget_error_600x");
    assert.strictEqual(subAvail.formatTurnstileOutcomeLabel("widget_error_110200"), "widget error 110200");
  });

  await check("L1-4: 24-hour diagnostics doc counts and sanitizes widget_error_110200", () => {
    const now = Date.now();
    const d1 = subAvail.buildNextTurnstileDiagnosticsDoc(null, "widget_error_110200", now);
    const d2 = subAvail.buildNextTurnstileDiagnosticsDoc(d1, "widget_error_110200", now + 1000);
    const s = subAvail.sanitizeTurnstileDiagnosticsDoc(d2, now + 2000);
    assert.strictEqual(s.counts.widget_error_110200, 2);
    assert.strictEqual(s.total, 2);
  });

  await check("L1-5: Public /api/telemetry/turnstile-error rejects tokens/extra fields, non-allowlisted codes & rate limits", async () => {
    let storedDoc = null;
    const endpoint = loadTs("artifacts/linkcloud/functions/api/telemetry/turnstile-error.ts", (id) => {
      if (id.includes("_common")) {
        return {
          corsPreflightResponse: () => new Response(null, { status: 204 }),
          jsonResponse: (body, status = 200) => new Response(JSON.stringify(body), { status }),
          errorResponse: (error, status = 400) => new Response(JSON.stringify({ success: false, error }), { status }),
        };
      }
      if (id.includes("_firebase-admin")) return { getServiceAccount: () => ({ client_email: "mock" }) };
      if (id.includes("_firestore")) {
        return {
          firestoreGetDoc: async () => storedDoc,
          firestoreSetDoc: async (_p, data) => { storedDoc = data; },
        };
      }
      if (id.includes("submission-availability")) return subAvail;
      return {};
    });

    const mkReq = (body, ip = "198.51.100.10") =>
      new Request("https://community-link-hub.pages.dev/api/telemetry/turnstile-error", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-connecting-ip": ip },
        body: JSON.stringify(body),
      });

    // Reject token/user data
    const rToken = await endpoint.onRequestPost({ request: mkReq({ code: "110200", token: "secret-tok" }), env: {} });
    assert.strictEqual(rToken.status, 400);
    const rEmail = await endpoint.onRequestPost({ request: mkReq({ code: "110200", email: "a@b.com" }), env: {} });
    assert.strictEqual(rEmail.status, 400);
    // Reject non-allowlisted code
    const rBadCode = await endpoint.onRequestPost({ request: mkReq({ code: "999999" }), env: {} });
    assert.strictEqual(rBadCode.status, 400);
    assert.strictEqual(storedDoc, null);

    // Accept valid allowlisted code
    const rOk = await endpoint.onRequestPost({ request: mkReq({ code: "110200" }, "198.51.100.20"), env: {} });
    assert.strictEqual(rOk.status, 200);
    assert.strictEqual(storedDoc.counts.widget_error_110200, 1);

    // Rate limit enforcement (10/min/IP)
    endpoint._resetTurnstileErrorRateLimitForTests();
    let hit429 = false;
    for (let i = 0; i < 12; i++) {
      const r = await endpoint.onRequestPost({ request: mkReq({ code: "110200" }, "198.51.100.30"), env: {} });
      if (r.status === 429) hit429 = true;
    }
    assert.strictEqual(hit429, true, "Rate limit must return 429 after 10 requests/min/IP");
  });

  await check("L1-6: TurnstileCheckPanel and /submit wire webmaster mapping & telemetry endpoint", () => {
    const panel = read("artifacts/linkcloud/src/components/admin/TurnstileCheckPanel.tsx");
    assert.ok(panel.includes("mapTurnstileWidgetErrorForWebmaster"));
    assert.ok(panel.includes("formatTurnstileOutcomeLabel"));
    const submit = read("artifacts/linkcloud/src/pages/submit.tsx");
    assert.ok(submit.includes("/api/telemetry/turnstile-error"));
    assert.ok(submit.includes("normalizeTurnstileWidgetErrorCode"));
  });

  console.log(`\nL1 Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
