#!/usr/bin/env node
/**
 * LinkCloud Pack T (T1-T5) Offline Verification Suite (Mocked Network Only)
 * Run: node scripts/test-tpack-t1-t5.cjs
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const esbuild = require("esbuild");

const ROOT = path.resolve(__dirname, "..");
const APP_ROOT = path.join(ROOT, "artifacts/linkcloud");

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function loadTs(relPath, extraGlobals = {}) {
  const fullPath = path.resolve(APP_ROOT, relPath);
  const res = esbuild.buildSync({
    entryPoints: [fullPath],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    loader: { ".json": "json" },
  });
  const mod = { exports: {} };
  const sandbox = {
    module: mod,
    exports: mod.exports,
    require,
    console,
    Date,
    Math,
    JSON,
    URL,
    URLSearchParams,
    Map,
    Set,
    RegExp,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Promise,
    Error,
    Uint8Array,
    TextEncoder,
    TextDecoder,
    AbortController,
    setTimeout,
    clearTimeout,
    Buffer,
    btoa: (s) => Buffer.from(String(s), "binary").toString("base64"),
    atob: (s) => Buffer.from(String(s), "base64").toString("binary"),
    crypto: globalThis.crypto,
    fetch: extraGlobals.fetch || (async () => { throw new Error("Unmocked fetch forbidden in tests"); }),
    ...extraGlobals,
  };
  vm.runInNewContext(res.outputFiles[0].text, sandbox, { filename: fullPath });
  return mod.exports;
}

function createMemoryStore(initial = {}) {
  const docs = new Map();
  let seq = 1;
  for (const [k, v] of Object.entries(initial)) {
    docs.set(k, JSON.parse(JSON.stringify(v)));
  }
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  return {
    docs,
    async getDoc(p) {
      return docs.has(p) ? clone(docs.get(p)) : null;
    },
    async setDoc(p, data, merge = false) {
      if (merge && docs.has(p)) {
        docs.set(p, { ...docs.get(p), ...clone(data) });
      } else {
        docs.set(p, clone(data));
      }
    },
    async createDocIfAbsent(p, data) {
      if (docs.has(p)) return "exists";
      docs.set(p, clone(data));
      return "created";
    },
    async addDoc(col, data) {
      const id = `${col.replace(/\//g, "_")}_${seq++}`;
      docs.set(`${col}/${id}`, { id, ...clone(data) });
      return id;
    },
    async deleteDoc(p) {
      docs.delete(p);
    },
    async listCollection(col, maxDocs = 200) {
      const out = [];
      const prefix = `${col}/`;
      for (const [k, v] of docs.entries()) {
        if (k.startsWith(prefix) && !k.slice(prefix.length).includes("/")) {
          out.push({ id: k.slice(prefix.length), ...clone(v) });
          if (out.length >= maxDocs) break;
        }
      }
      return out;
    },
    async runQueryField(col, field, op, value, limit = 100) {
      const list = await this.listCollection(col, 1000);
      const filtered = list.filter((d) =>
        op === "EQUAL" ? d[field] === value : Array.isArray(value) && value.includes(d[field])
      );
      return filtered.slice(0, limit);
    },
    async incrementQuotaField(docPath, fieldsData, counterField, timestampField, delta = 1) {
      const prev = docs.get(docPath) || { ...clone(fieldsData), [counterField]: 0 };
      docs.set(docPath, {
        ...prev,
        [counterField]: Number(prev[counterField] || 0) + delta,
        [timestampField]: new Date().toISOString(),
      });
    },
  };
}

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}: ${err.message}`);
    failures.push(`${name}: ${err.message}`);
    failed++;
  }
}

(async () => {
  console.log("=== Pack T (T1–T5) Verification Suite ===\n");

  // ---------------------------------------------------------------------------
  // T1: Submission Mode (Selected vs Effective)
  // ---------------------------------------------------------------------------
  console.log("--- T1: Submission Mode (Selected vs Effective) ---");

  await test("T1.1 describeSubmissionModeState covers all 4 combinations with exact summary", () => {
    const mod = loadTs("src/lib/submission-availability.ts");
    assert.strictEqual(
      typeof mod.describeSubmissionModeState,
      "function",
      "Expected describeSubmissionModeState helper"
    );

    const closed = mod.describeSubmissionModeState("closed", false);
    assert.strictEqual(closed.selectedMode, "closed");
    assert.strictEqual(closed.effectiveMode, "closed");
    assert.strictEqual(closed.availability, "closed");
    assert.strictEqual(closed.needsAttention, false);

    const signin = mod.describeSubmissionModeState("signin", false);
    assert.strictEqual(signin.selectedMode, "signin");
    assert.strictEqual(signin.effectiveMode, "signin");
    assert.strictEqual(signin.availability, "signin");
    assert.strictEqual(signin.needsAttention, false);

    const pubReady = mod.describeSubmissionModeState("public", true);
    assert.strictEqual(pubReady.selectedMode, "public");
    assert.strictEqual(pubReady.effectiveMode, "public");
    assert.strictEqual(pubReady.availability, "public-ready");
    assert.strictEqual(pubReady.needsAttention, false);

    const pubUnconf = mod.describeSubmissionModeState("public", false);
    assert.strictEqual(pubUnconf.selectedMode, "public");
    assert.strictEqual(pubUnconf.effectiveMode, "signin");
    assert.strictEqual(pubUnconf.availability, "public-unconfigured");
    assert.strictEqual(pubUnconf.needsAttention, true);
    assert.match(pubUnconf.summary, /Selected:\s*Public visitor/i);
    assert.match(pubUnconf.summary, /Effective now:\s*Sign-in required/i);
    assert.match(pubUnconf.summary, /Turnstile keys missing/i);
    assert.match(pubUnconf.summary, /automatically/i);
  });

  await test("T1.2 Public CTA + nav target align effective mode across all 4 combinations", () => {
    const mod = loadTs("src/lib/submission-availability.ts");
    // Q1 contract: public-unconfigured hides guest Submit CTA, routes direct clicks to /login?redirect=%2Fsubmit
    assert.strictEqual(mod.shouldShowPublicSubmitCta("public-unconfigured", false, false), false);
    assert.strictEqual(mod.shouldShowPublicSubmitCta("public-unconfigured", true, false), true);
    assert.strictEqual(mod.shouldShowPublicSubmitCta("public-unconfigured", false, true), true);
    assert.strictEqual(
      mod.getSubmissionNavTarget("public-unconfigured", false, false),
      "/login?redirect=%2Fsubmit"
    );
    assert.strictEqual(
      mod.getSubmissionNavTarget("signin", false, false),
      "/login?redirect=%2Fsubmit"
    );
    assert.strictEqual(mod.shouldShowPublicSubmitCta("closed", false, false), false);
    assert.strictEqual(mod.getSubmissionNavTarget("closed", false, false), "/groups");
    assert.strictEqual(mod.shouldShowPublicSubmitCta("public-ready", false, false), true);
    assert.strictEqual(mod.getSubmissionNavTarget("public-ready", false, false), "/submit");
  });

  await test("T1.3 Settings > Submissions displays selected + effective readout & links to readiness checklist", () => {
    const settingsSrc = read("artifacts/linkcloud/src/pages/admin-settings.tsx");
    assert.match(settingsSrc, /describeSubmissionModeState/, "admin-settings should use describeSubmissionModeState");
    assert.match(settingsSrc, /id="environment-readiness-checklist"/, "readiness checklist anchor missing");
    assert.match(settingsSrc, /#environment-readiness-checklist/, "link to readiness checklist missing");
  });

  await test("T1.4 Public /submit, home CTA, navbar, footer drive UI from effective availability without error wording", () => {
    const submitSrc = read("artifacts/linkcloud/src/pages/submit.tsx");
    const homeSrc = read("artifacts/linkcloud/src/pages/home.tsx");
    const navSrc = read("artifacts/linkcloud/src/components/navbar.tsx");
    const footerSrc = read("artifacts/linkcloud/src/components/footer.tsx");
    const mod = loadTs("src/lib/submission-availability.ts");

    assert.match(navSrc, /shouldShowPublicSubmitCta\(\s*submissionAvailability/);
    assert.match(footerSrc, /shouldShowPublicSubmitCta\(\s*submissionAvailability/);
    assert.match(homeSrc, /getSubmissionNavTarget\(\s*submissionAvailability/);
    assert.match(submitSrc, /submissionAvailability === "closed"/);
    assert.doesNotMatch(
      submitSrc,
      /submissionMode === "closed"/,
      "submit.tsx should check effective availability instead of raw submissionMode"
    );
    assert.doesNotMatch(
      mod.SUBMISSION_AVAILABILITY_COPY["public-unconfigured"].message,
      /turnstile|error|broken|missing|key/i,
      "visitor copy must stay neutral without error wording"
    );
  });

  // ---------------------------------------------------------------------------
  // T2: Provider Blocked Handling
  // ---------------------------------------------------------------------------
  console.log("\n--- T2: Provider Blocked Handling ---");

  await test("T2.1 classifyProviderError distinguishes 401/403/blocked (terminal), 429, and 5xx", () => {
    const mail = loadTs("src/lib/mail-core.ts");
    assert.strictEqual(typeof mail.classifyProviderError, "function", "Expected classifyProviderError");

    const c401 = mail.classifyProviderError(401, "Invalid API key");
    assert.strictEqual(c401.category, "provider_blocked");
    assert.strictEqual(c401.retryable, false);

    const c403 = mail.classifyProviderError(403, "Account temporarily blocked");
    assert.strictEqual(c403.category, "provider_blocked");
    assert.strictEqual(c403.retryable, false);

    const cMsg = mail.classifyProviderError(400, "Your account has been suspended");
    assert.strictEqual(cMsg.category, "provider_blocked");
    assert.strictEqual(cMsg.retryable, false);

    const c429 = mail.classifyProviderError(429, "Too many requests");
    assert.strictEqual(c429.category, "rate_limited");
    assert.strictEqual(c429.retryable, true);

    const c503 = mail.classifyProviderError(503, "Service unavailable");
    assert.strictEqual(c503.category, "transient");
    assert.strictEqual(c503.retryable, true);
  });

  await test("T2.2 Mocked 401/403 triggers terminal provider_blocked (never retried), persists providerHealth, notifies webmaster once per 24h", async () => {
    let fetchCalls = 0;
    const mockFetch = async () => {
      fetchCalls++;
      return {
        ok: false,
        status: 403,
        text: async () => "Account temporarily blocked due to review",
        json: async () => ({ ErrorMessage: "Account temporarily blocked due to review" }),
      };
    };
    const mail = loadTs("src/lib/mail-core.ts", { fetch: mockFetch });
    const store = createMemoryStore({
      "settings/site": { emailProvider: "resend" },
      "users/wm_1": { email: "owner@example.com", role: "webmaster" },
    });
    const env = {
      RESEND_API_KEY: "re_test_mock_key",
      RESEND_FROM_EMAIL: "noreply@linkcloud.example",
      WEBMASTER_UID: "wm_1",
    };

    const r1 = await mail.sendMail(store, env, {
      event: "email_change_verification",
      to: "user@example.com",
      subject: "Verify",
      html: "<p>Hi</p>",
      text: "Hi",
      uid: "u1",
      critical: true,
      isForced: true,
    });
    assert.strictEqual(r1.sent, false);
    assert.strictEqual(r1.reason, "provider_blocked");
    assert.strictEqual(r1.retryable, false);
    assert.strictEqual(r1.queued, false);
    assert.strictEqual(fetchCalls, 1);

    const health = await store.getDoc("mail_state/provider_health");
    assert.ok(health, "Expected mail_state/provider_health to be persisted");
    assert.strictEqual(health.state, "provider_blocked");
    assert.strictEqual(health.provider, "resend");
    assert.ok(health.since);

    // Optional mail while blocked must be skipped WITHOUT hitting provider fetch
    const rOpt = await mail.sendMail(store, env, {
      event: "group_approved",
      to: "member@example.com",
      subject: "Approved",
      html: "<p>Yay</p>",
      text: "Yay",
      uid: "u2",
      critical: false,
      isForced: false,
    });
    assert.strictEqual(rOpt.skipped, true);
    assert.strictEqual(rOpt.reason, "provider_blocked");
    assert.strictEqual(fetchCalls, 1, "Optional email should not call blocked provider");

    // Second essential mail while blocked fails loudly with provider_blocked, zero duplicate notification
    const rEss2 = await mail.sendMail(store, env, {
      event: "email_change_verification",
      to: "user2@example.com",
      subject: "Verify 2",
      html: "<p>Hi</p>",
      text: "Hi",
      uid: "u3",
      critical: true,
      isForced: true,
    });
    assert.strictEqual(rEss2.sent, false);
    assert.strictEqual(rEss2.reason, "provider_blocked");
    assert.strictEqual(rEss2.status, "failed");

    const notifs = await store.listCollection("notifications", 50);
    const blockedAlerts = notifs.filter((n) => String(n.id).startsWith("notif_sys_mail_blocked_"));
    assert.strictEqual(blockedAlerts.length, 1, "Webmaster must be notified at most once per 24h");
  });

  await test("T2.3 Mocked 429 and 5xx are queued for retry (NOT provider_blocked)", async () => {
    for (const status of [429, 502]) {
      const mockFetch = async () => ({
        ok: false,
        status,
        text: async () => "Temporary error",
        json: async () => ({ ErrorMessage: "Temporary error" }),
      });
      const mail = loadTs("src/lib/mail-core.ts", { fetch: mockFetch });
      const store = createMemoryStore({ "settings/site": { emailProvider: "resend" } });
      const env = {
        RESEND_API_KEY: "re_test_mock_key",
        RESEND_FROM_EMAIL: "noreply@linkcloud.example",
      };
      const res = await mail.sendMail(store, env, {
        event: "group_approved",
        to: "member@example.com",
        subject: "Approved",
        html: "<p>Ok</p>",
        text: "Ok",
      });
      assert.strictEqual(res.queued, true, `Expected HTTP ${status} to be queued`);
      assert.strictEqual(res.retryable, true);
      assert.notStrictEqual(res.reason, "provider_blocked");
      assert.strictEqual(await store.getDoc("mail_state/provider_health"), null);
    }
  });

  await test("T2.4 Successful admin test email clears providerHealth", async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ id: "msg_ok_123" }),
      text: async () => '{"id":"msg_ok_123"}',
    });
    const mail = loadTs("src/lib/mail-core.ts", { fetch: mockFetch });
    const store = createMemoryStore({
      "settings/site": { emailProvider: "resend" },
      "mail_state/provider_health": {
        state: "provider_blocked",
        provider: "resend",
        reason: "HTTP 403: temporarily blocked",
        since: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-20T00:00:00.000Z",
      },
    });
    const env = {
      RESEND_API_KEY: "re_test_mock_key",
      RESEND_FROM_EMAIL: "noreply@linkcloud.example",
    };

    const testRes = await mail.sendWebmasterTestEmail(
      store,
      env,
      "wm_1",
      "owner@example.com"
    );
    assert.strictEqual(testRes.ok, true);
    const healthAfter = await store.getDoc("mail_state/provider_health");
    assert.strictEqual(healthAfter?.state, "healthy");
  });

  await test("T2.5 Essential email-change endpoints return 503 on provider_blocked (incl. dev-email-change.ts)", () => {
    const cfReq = read("artifacts/linkcloud/functions/api/email-change/request.ts");
    const cfResend = read("artifacts/linkcloud/functions/api/email-change/resend.ts");
    const devEc = read("artifacts/linkcloud/src/server/dev-email-change.ts");

    assert.match(cfReq, /provider_blocked/, "CF email-change/request must return friendly 503 on provider_blocked");
    assert.match(cfResend, /provider_blocked/, "CF email-change/resend must return friendly 503 on provider_blocked");
    assert.match(
      devEc,
      /sendJson\(\s*res,[\s\S]{0,400}503,\s*req\s*\)/,
      "dev-email-change.ts must return 503 instead of 200 success when !mailResult.sent"
    );
  });

  await test("T2.6 Settings > Email & Readiness show red banner, switch asks ConfirmDialog, audit logs provider transition", () => {
    const settingsSrc = read("artifacts/linkcloud/src/pages/admin-settings.tsx");
    const cfSettingsSrc = read("artifacts/linkcloud/functions/api/admin/settings.ts");
    const nodeAdminSrc = read("artifacts/linkcloud/src/server/admin-api.ts");

    assert.match(settingsSrc, /provider_blocked/, "admin-settings should display provider_blocked banner");
    assert.match(
      settingsSrc,
      /Firebase verify and reset emails are not affected/i,
      "banner must mention Firebase verify and reset emails are unaffected"
    );
    assert.match(
      settingsSrc,
      /pendingEmailProvider|ConfirmDialog[\s\S]{0,600}emailProvider|Switch email provider/i,
      "switching email provider must ask confirmation"
    );
    assert.match(cfSettingsSrc, /EMAIL_PROVIDER_CHANGED/, "CF admin settings must audit emailProvider transitions");
    assert.match(nodeAdminSrc, /EMAIL_PROVIDER_CHANGED/, "Node admin settings must audit emailProvider transitions");
  });

  // ---------------------------------------------------------------------------
  // T3: Truthful Stored Copy Warning & metaKeywords
  // ---------------------------------------------------------------------------
  console.log("\n--- T3: Truthful Stored Copy Warning & metaKeywords ---");

  await test("T3.1 scanStoredCopyForClaims flags unverifiable claims & non-empty metaKeywords without auto-editing", () => {
    const cc = loadTs("src/lib/content-check.ts");
    const sample = {
      siteName: "LinkCloud",
      siteDescription: "The #1 leading directory with thousands of verified communities.",
      heroSubtitle: "Best guaranteed groups across India.",
      metaKeywords: "whatsapp groups, telegram channels",
    };
    const report = cc.scanStoredCopyForClaims(sample);
    assert.ok(Array.isArray(report.findings) && report.findings.length >= 4);
    assert.strictEqual(report.metaKeywordsWarning, true);
    assert.ok(report.findings.every((f) => typeof f.suggestedReplacement === "string" && f.suggestedReplacement.length > 0));
    // Must not mutate input
    assert.strictEqual(sample.siteDescription, "The #1 leading directory with thousands of verified communities.");

    const clean = cc.scanStoredCopyForClaims({
      siteName: "LinkCloud",
      siteDescription: "A moderated directory of public community links organized by topic and location.",
      metaKeywords: "",
    });
    assert.strictEqual(clean.findings.length, 0);
    assert.strictEqual(clean.metaKeywordsWarning, false);
  });

  await test("T3.2 Empty metaKeywords emits NO <meta name='keywords'> on head metadata", () => {
    const seoHead = loadTs("src/lib/seo-head-core.ts");
    const defaults = loadTs("src/lib/default-site-settings.ts");
    assert.strictEqual(
      defaults.DEFAULT_SITE_SETTINGS.metaKeywords,
      "",
      "DEFAULT_SITE_SETTINGS.metaKeywords must default to empty string"
    );
    const meta = seoHead.resolveDocumentHeadMetadata({
      location: "/",
      settings: { ...defaults.DEFAULT_SITE_SETTINGS, metaKeywords: "" },
    });
    assert.strictEqual(meta.keywords, "", "Empty metaKeywords must not fall back to hardcoded keywords");
    const edge = loadTs("src/lib/edge-seo.ts");
    const html = `<!doctype html><html><head><title>Old</title></head><body><div id="root"></div></body></html>`;
    const out = edge.injectEdgeSeoIntoHtml(html, { head: meta });
    assert.doesNotMatch(out, /name=["']keywords["']/i, "Edge HTML must omit <meta name='keywords'> when empty");
  });

  await test("T3.3 Admin Settings mounts non-blocking Content check panel", () => {
    const settingsSrc = read("artifacts/linkcloud/src/pages/admin-settings.tsx");
    assert.match(settingsSrc, /scanStoredCopyForClaims/);
    assert.match(settingsSrc, /Content check/i);
  });

  // ---------------------------------------------------------------------------
  // T4: Listing Labels & Duplicate Brand Suffix
  // ---------------------------------------------------------------------------
  console.log("\n--- T4: Listing Labels & Duplicate Brand Suffix ---");

  await test("T4.1 rankActiveCategoriesByGroupCount filters 0-group categories and ranks descending", () => {
    const sb = loadTs("src/lib/seo-builder.ts");
    assert.strictEqual(typeof sb.rankActiveCategoriesByGroupCount, "function");

    const cats = [
      { id: "c_alpha", name: "Alpha", slug: "alpha", status: "active", displayOrder: 1 },
      { id: "c_tech", name: "Technology", slug: "technology", status: "active", displayOrder: 2 },
      { id: "c_edu", name: "Education", slug: "education", status: "active", displayOrder: 3 },
      { id: "c_zero", name: "Zero", slug: "zero", status: "active", displayOrder: 4 },
    ];
    const groups = [
      { id: "g1", status: "approved", hidden: false, categoryId: "c_edu" },
      { id: "g2", status: "approved", hidden: false, categoryId: "c_edu" },
      { id: "g3", status: "approved", hidden: false, categoryId: "c_tech" },
      { id: "g4", status: "pending", hidden: false, categoryId: "c_alpha" },
      { id: "g5", status: "approved", hidden: true, categoryId: "c_zero" },
    ];

    const ranked = sb.rankActiveCategoriesByGroupCount(cats, groups);
    assert.strictEqual(
      JSON.stringify(ranked.map((r) => [r.category.id, r.groupCount])),
      JSON.stringify([
        ["c_edu", 2],
        ["c_tech", 1],
      ])
    );
    assert.strictEqual(JSON.stringify(sb.rankActiveCategoriesByGroupCount(cats, [])), "[]");
  });

  await test("T4.2 Hub & landing titles never duplicate brand suffix (edge + client)", () => {
    const seoHead = loadTs("src/lib/seo-head-core.ts");
    const head = seoHead.resolveDocumentHeadMetadata({
      location: "/platforms/whatsapp",
      settings: { siteName: "LinkCloud" },
      page: {
        title: "WhatsApp Communities & Groups",
        subtitle: "LinkCloud Directory",
      },
    });
    const matches = (head.pageTitle.match(/LinkCloud/g) || []).length;
    assert.strictEqual(matches, 1, `Expected single brand mention in title, got: ${head.pageTitle}`);

    const landingSrc = read("artifacts/linkcloud/src/pages/directory-landing.tsx");
    const edgeSrc = read("artifacts/linkcloud/src/lib/edge-seo.ts");
    assert.doesNotMatch(landingSrc, /subtitle:\s*`\$\{siteName\} Directory`/);
    assert.doesNotMatch(edgeSrc, /Popular Categories/);
    assert.doesNotMatch(edgeSrc, /subtitle:\s*`\$\{siteName\} Directory`/);
  });

  await test("T4.3 Home & hub hide empty category sections and rank by real counts", () => {
    const homeSrc = read("artifacts/linkcloud/src/pages/home.tsx");
    const landingSrc = read("artifacts/linkcloud/src/pages/directory-landing.tsx");
    const edgeSrc = read("artifacts/linkcloud/src/lib/edge-seo.ts");

    assert.match(homeSrc, /rankActiveCategoriesByGroupCount/);
    assert.match(landingSrc, /rankActiveCategoriesByGroupCount/);
    assert.match(edgeSrc, /rankActiveCategoriesByGroupCount/);
  });

  // ---------------------------------------------------------------------------
  // T5: Verification Readiness
  // ---------------------------------------------------------------------------
  console.log("\n--- T5: Verification Readiness ---");

  await test("T5.1 evaluateVerificationReadiness masks saved token & never leaks raw env value", () => {
    const r = loadTs("src/lib/readiness.ts");
    assert.strictEqual(typeof r.maskVerificationToken, "function");
    assert.strictEqual(typeof r.evaluateVerificationReadiness, "function");

    const masked = r.maskVerificationToken("google5e0c132c682138aa");
    assert.ok(masked.startsWith("goog"), `Expected first 4 chars preserved, got ${masked}`);
    assert.ok(!masked.includes("132c682138aa"), "Full token must never be exposed");

    const fromEnv = r.evaluateVerificationReadiness({
      settingsToken: "",
      envToken: "super_secret_env_token_123456",
    });
    assert.strictEqual(fromEnv.edgeEmits, true);
    assert.strictEqual(fromEnv.source, "env");
    assert.strictEqual(fromEnv.settingsConfigured, false);
    assert.strictEqual(fromEnv.envConfigured, true);
    assert.ok(!JSON.stringify(fromEnv).includes("super_secret_env_token_123456"));

    const fromSettings = r.evaluateVerificationReadiness({
      settingsToken: "abcd1234567890",
      envToken: "env_token_hidden",
    });
    assert.strictEqual(fromSettings.edgeEmits, true);
    assert.strictEqual(fromSettings.source, "settings");
    assert.ok(!JSON.stringify(fromSettings).includes("abcd1234567890"));
    assert.ok(!JSON.stringify(fromSettings).includes("env_token_hidden"));
  });

  await test("T5.2 google-site-verification tag emitted exactly once & survives Restore Default", () => {
    const edge = loadTs("src/lib/edge-seo.ts");
    const reset = loadTs("src/lib/reset-manifest.ts");
    assert.ok(
      reset.TIER3_PROTECTED_SITE_SETTINGS_KEYS.includes("googleSiteVerification"),
      "googleSiteVerification must survive Restore Default"
    );

    const html = `<!doctype html><html><head><title>Old</title><meta name="google-site-verification" content="old-token" /></head><body><div id="root"></div></body></html>`;
    const seoHead = loadTs("src/lib/seo-head-core.ts");
    const head = seoHead.resolveDocumentHeadMetadata({
      location: "/",
      settings: { siteName: "LinkCloud", googleSiteVerification: "tok_single_verify_999" },
    });
    const rewritten = edge.injectEdgeSeoIntoHtml(html, { head });
    const tagMatches = rewritten.match(/name="google-site-verification"/gi) || [];
    assert.strictEqual(tagMatches.length, 1, `Expected exactly 1 verification meta tag, got ${tagMatches.length}`);
  });

  await test("T5.3 Admin Settings SEO tab displays masked saved token & edge emission readout", () => {
    const settingsSrc = read("artifacts/linkcloud/src/pages/admin-settings.tsx");
    assert.match(settingsSrc, /evaluateVerificationReadiness|readinessReport\?\.verification/);
    assert.match(settingsSrc, /maskVerificationToken/);
  });

  console.log(`\n=== Pack T Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) {
    process.exit(1);
  }
})();
