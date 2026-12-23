const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { EventEmitter } = require("events");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD SUBMISSION MODES (P1-P4) OFFLINE VERIFICATION SUITE ===");

let passed = 0;
let failed = 0;

function check(cond, msg, detail) {
  if (cond) {
    console.log(`[PASS] ${msg}`);
    passed++;
  } else {
    console.error(`[FAIL] ${msg}${detail ? ` -> ${detail}` : ""}`);
    failed++;
  }
}

function createNodeReq(method, url, headers = {}, jsonBody, ip = "198.51.100.1") {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = { "x-forwarded-for": ip, ...headers };
  req.socket = { remoteAddress: ip };
  process.nextTick(() => {
    if (jsonBody !== undefined) {
      req.emit("data", typeof jsonBody === "string" ? jsonBody : JSON.stringify(jsonBody));
    }
    req.emit("end");
  });
  return req;
}

function createNodeRes() {
  const resHeaders = {};
  let rawBody = "";
  const res = {
    statusCode: 200,
    finished: false,
    setHeader(k, v) {
      resHeaders[String(k).toLowerCase()] = v;
    },
    getHeader(k) {
      return resHeaders[String(k).toLowerCase()];
    },
    end(chunk) {
      if (chunk) rawBody += String(chunk);
      res.finished = true;
    },
    read() {
      let json = null;
      try {
        json = JSON.parse(rawBody);
      } catch {}
      return { status: res.statusCode, headers: resHeaders, body: rawBody, json };
    },
  };
  return res;
}

async function runTests() {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const tmpFiles = [];
  const origFetch = globalThis.fetch;
  const origResendKey = process.env.RESEND_API_KEY;
  const origTurnstileSite = process.env.TURNSTILE_SITE_KEY;
  const origTurnstileSecret = process.env.TURNSTILE_SECRET_KEY;

  const bundleSimple = async (relPath, tag) => {
    const out = path.join(repoRoot, `.tmp-sm-${tag}-${Date.now()}.cjs`);
    tmpFiles.push(out);
    await esbuild.build({
      entryPoints: [path.join(appRoot, relPath)],
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node22",
      outfile: out,
    });
    return require(out);
  };

  try {
    const [defaultSettingsMod, settingsValMod, groupValMod] = await Promise.all([
      bundleSimple("src/lib/default-site-settings.ts", "defs"),
      bundleSimple("src/lib/settings-validation.ts", "sval"),
      bundleSimple("src/lib/group-validation.ts", "gval"),
    ]);

    const { DEFAULT_SITE_SETTINGS, resolveSubmissionMode } = defaultSettingsMod;

    // ---------------------------------------------------------
    // 1. P1: SubmissionMode Resolution & Legacy Migration
    // ---------------------------------------------------------
    check(
      DEFAULT_SITE_SETTINGS.submissionMode === "signin" &&
        resolveSubmissionMode({}) === "signin" &&
        resolveSubmissionMode({ submissionMode: "closed" }) === "closed" &&
        resolveSubmissionMode({ submissionMode: "signin" }) === "signin" &&
        resolveSubmissionMode({ submissionMode: "public" }) === "public" &&
        resolveSubmissionMode({ allowPublicSubmissions: true }) === "signin" &&
        resolveSubmissionMode({ allowPublicSubmissions: false }) === "closed" &&
        resolveSubmissionMode({ submissionsEnabled: false }) === "closed" &&
        resolveSubmissionMode({ groupSubmissionEnabled: false }) === "closed" &&
        resolveSubmissionMode({ submissionMode: "public", allowPublicSubmissions: false }) === "public",
      "1a. resolveSubmissionMode maps canonical values, defaults to 'signin', and migrates legacy keys safely"
    );

    const sanitizedLegacy = settingsValMod.validateAdminSettingsPayload({
      allowPublicSubmissions: true,
      submissionsEnabled: false,
      groupSubmissionEnabled: true,
      blockedSubmissionEmails: [" Spam@Example.COM ", "tempmail.com", "tempmail.com"],
    });
    check(
      sanitizedLegacy.valid === true &&
        sanitizedLegacy.sanitized.submissionMode === "signin" &&
        sanitizedLegacy.sanitized.allowPublicSubmissions === undefined &&
        sanitizedLegacy.sanitized.submissionsEnabled === undefined &&
        sanitizedLegacy.sanitized.groupSubmissionEnabled === undefined &&
        Array.isArray(sanitizedLegacy.sanitized.blockedSubmissionEmails) &&
        sanitizedLegacy.sanitized.blockedSubmissionEmails.length === 2 &&
        sanitizedLegacy.sanitized.blockedSubmissionEmails.includes("spam@example.com") &&
        sanitizedLegacy.sanitized.blockedSubmissionEmails.includes("tempmail.com"),
      "1b. validateSiteSettingsUpdate strips legacy submission keys and normalizes/dedupes blockedSubmissionEmails"
    );

    // ---------------------------------------------------------
    // 2. P3: Unicode Full Name & Email Blocklist Matching
    // ---------------------------------------------------------
    const hiSingle = groupValMod.validateFullName("तुषार");
    const hiMulti = groupValMod.validateFullName("तुषार   शर्मा");
    const enLower = groupValMod.validateFullName("  rahul sharma ");
    const enInitials = groupValMod.validateFullName("A. K. O'Connor");
    const badDigits = groupValMod.validateFullName("तुषार123");
    const badAsciiDigits = groupValMod.validateFullName("Rahul 123");
    const badSymbols = groupValMod.validateFullName("Rahul @#$");
    const badSingleChar = groupValMod.validateFullName("त");

    check(
      hiSingle.valid &&
        hiSingle.formatted === "तुषार" &&
        hiMulti.valid &&
        hiMulti.formatted === "तुषार शर्मा" &&
        enLower.valid &&
        enLower.formatted === "RAHUL SHARMA" &&
        enInitials.valid &&
        enInitials.formatted === "A. K. O'CONNOR" &&
        !badDigits.valid &&
        !badAsciiDigits.valid &&
        !badSymbols.valid &&
        !badSingleChar.valid,
      "2a. Unicode validateFullName accepts Hindi/Indic & Latin names, uppercases ASCII only, rejects digits/symbols"
    );

    check(
      groupValMod.isSubmissionEmailBlocked("Spam@Example.com", ["spam@example.com"]) &&
        groupValMod.isSubmissionEmailBlocked("user@tempmail.com", ["tempmail.com"]) &&
        groupValMod.isSubmissionEmailBlocked("user@sub.tempmail.com", ["@tempmail.com"]) &&
        !groupValMod.isSubmissionEmailBlocked("user@not-tempmail.com", ["tempmail.com"]),
      "2b. isSubmissionEmailBlocked matches exact email, exact domain, and subdomains safely"
    );

    // ---------------------------------------------------------
    // 3. P3: Node & Cloudflare /api/groups/submit Full Mode & Anti-Spam Matrix
    // ---------------------------------------------------------
    const basePayload = (overrides = {}) => ({
      name: "Pune Builders Community",
      tagline: "Verified builder community",
      platform: "WhatsApp",
      categoryId: "technology",
      categoryName: "Technology",
      contentType: "General Discussion",
      description: "Active community sharing verified engineering events and local meetups.",
      language: "Hindi",
      state: "Maharashtra",
      district: "Pune",
      city: "Pune",
      rules: "No spam or affiliate promotions.",
      minimumAge: "18+",
      joinUrl: `https://chat.whatsapp.com/ValidCode_${Math.random().toString(36).slice(2, 10)}`,
      logoUrl: "/logos/pune-builders.png",
      tags: ["tech", "pune"],
      ...overrides,
    });

    const store = new Map();
    const mailLogs = [];
    const usedUrls = new Set();
    let siteSettings = {
      submissionMode: "public",
      submissionsClosedMessage: "Submissions paused for maintenance window.",
      autoApproveGroups: false,
      blockedSubmissionEmails: ["banned@spam.com", "throwaway.org"],
    };

    const nodeSubmitOut = path.join(repoRoot, `.tmp-sm-node-${Date.now()}.cjs`);
    const cfSubmitOut = path.join(repoRoot, `.tmp-sm-cf-${Date.now()}.cjs`);
    tmpFiles.push(nodeSubmitOut, cfSubmitOut);

    await Promise.all([
      esbuild.build({
        entryPoints: [path.join(appRoot, "src/server/groups-reports-api.ts")],
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node22",
        outfile: nodeSubmitOut,
        plugins: [
          {
            name: "mock-sm-node",
            setup(build) {
              build.onResolve({ filter: /^\.\/admin-api\.ts$/ }, () => ({ path: "mock-admin-api", namespace: "mock" }));
              build.onResolve({ filter: /^firebase-admin\/auth$/ }, () => ({ path: "mock-fb-auth", namespace: "mock" }));
              build.onResolve({ filter: /^firebase-admin\/firestore$/ }, () => ({ path: "mock-fb-fs", namespace: "mock" }));
              build.onResolve({ filter: /^\.\/seo-endpoints\.ts$/ }, () => ({ path: "mock-seo", namespace: "mock" }));

              build.onLoad({ filter: /^mock-admin-api$/, namespace: "mock" }, () => ({
                contents: `exports.getFirebaseAdminApp = () => ({ name: "mock" });`,
                loader: "js",
              }));
              build.onLoad({ filter: /^mock-fb-auth$/, namespace: "mock" }, () => ({
                contents: `
                  exports.getAuth = () => ({
                    verifyIdToken: async (t) => {
                      if (t === "active.user.tok") return { uid: "u_active", email: "user@example.com" };
                      if (t === "suspended.user.tok") return { uid: "u_susp", email: "susp@example.com" };
                      if (t === "webmaster.wm.tok") return { uid: "wm_uid", email: "wm@example.com" };
                      throw new Error("bad token");
                    }
                  });
                `,
                loader: "js",
              }));
              build.onLoad({ filter: /^mock-fb-fs$/, namespace: "mock" }, () => ({
                contents: `
                  exports.FieldValue = { serverTimestamp: () => "SERVER_TS", increment: (n) => n };
                  exports.getFirestore = () => globalThis.__SM_NODE_FS__;
                `,
                loader: "js",
              }));
              build.onLoad({ filter: /^mock-seo$/, namespace: "mock" }, () => ({
                contents: `exports.invalidateNodeSeoCaches = () => {};`,
                loader: "js",
              }));
            },
          },
        ],
      }),
      esbuild.build({
        entryPoints: [path.join(appRoot, "functions/api/groups/submit.ts")],
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node22",
        outfile: cfSubmitOut,
        plugins: [
          {
            name: "mock-sm-cf",
            setup(build) {
              build.onResolve({ filter: /_firebase-admin$/ }, () => ({ path: "mock-cf-auth", namespace: "mock" }));
              build.onResolve({ filter: /_firestore$/ }, () => ({ path: "mock-cf-fs", namespace: "mock" }));
              build.onResolve({ filter: /_cache$/ }, () => ({ path: "mock-cf-sm", namespace: "mock" }));

              build.onLoad({ filter: /^mock-cf-auth$/, namespace: "mock" }, () => ({
                contents: `
                  exports.getServiceAccount = () => ({ project_id: "linkcloud-5bb2f" });
                  exports.verifyFirebaseIdToken = async (t) => {
                    if (t === "active.user.tok") return { uid: "u_active", email: "user@example.com" };
                    if (t === "suspended.user.tok") return { uid: "u_susp", email: "susp@example.com" };
                    if (t === "webmaster.wm.tok") return { uid: "wm_uid", email: "wm@example.com" };
                    throw new Error("bad token");
                  };
                `,
                loader: "js",
              }));
              build.onLoad({ filter: /^mock-cf-fs$/, namespace: "mock" }, () => ({
                contents: `
                  exports.firestoreGetDoc = async (p) => globalThis.__SM_CF_GET__(p);
                  exports.firestoreSetDoc = async (p, d) => { globalThis.__SM_CF_SET__(p, d); };
                  exports.firestoreAddDoc = async (c, d) => { globalThis.__SM_CF_ADD__(c, d); return "log_1"; };
                  exports.firestoreRunQueryField = async (c, f, op, v) => globalThis.__SM_CF_QUERY__(c, f, v);
                `,
                loader: "js",
              }));
              build.onLoad({ filter: /^mock-cf-sm$/, namespace: "mock" }, () => ({
                contents: `exports.purgeCfSitemapEdgeCache = async () => {}; exports.invalidateCfDirectoryCaches = async () => {};`,
                loader: "js",
              }));
            },
          },
        ],
      }),
    ]);

    let disabledLanguageName = "";
    let customPlatformInvitePattern = "";

    const getDocImpl = (docPath) => {
      if (docPath === "settings/site") return siteSettings;
      if (docPath === "webmaster/wm_uid") return { role: "webmaster", active: true };
      if (docPath === "users/u_active") return { displayName: "Aarav", email: "user@example.com", status: "active" };
      if (docPath === "users/u_susp") return { displayName: "Bad User", email: "susp@example.com", status: "suspended" };
      if (docPath === "categories/technology") return { id: "technology", name: "Technology", enabled: true };
      if (docPath === "categories/disabled-cat") return { id: "disabled-cat", name: "Disabled", enabled: false };
      return store.get(docPath) || null;
    };

    const queryImpl = (col, field, val) => {
      if (col === "groups" && field === "joinUrl" && usedUrls.has(val)) {
        return [{ joinUrl: val }];
      }
      if (col === "languages" && disabledLanguageName && val === disabledLanguageName) {
        return [{ name: disabledLanguageName, enabled: false }];
      }
      if (col === "platforms" && customPlatformInvitePattern) {
        return [{ name: "WhatsApp", enabled: true, invitePattern: customPlatformInvitePattern }];
      }
      return [];
    };

    globalThis.__SM_NODE_FS__ = {
      doc(p) {
        return {
          path: p,
          async get() {
            const data = getDocImpl(p);
            return data ? { exists: true, data: () => data } : { exists: false, data: () => null };
          },
        };
      },
      collection(col) {
        return {
          doc(id) {
            const p = `${col}/${id}`;
            return {
              path: p,
              async get() {
                const data = getDocImpl(p);
                return data ? { exists: true, data: () => data } : { exists: false, data: () => null };
              },
              async set(d) {
                store.set(p, d);
              },
            };
          },
          async add(d) {
            if (col === "mail_logs") mailLogs.push(d);
            return { id: `auto_${mailLogs.length}` };
          },
          where(field, _op, val) {
            return {
              limit() {
                return {
                  async get() {
                    const items = queryImpl(col, field, val);
                    return {
                      empty: items.length === 0,
                      docs: items.map((item) => ({ data: () => item })),
                    };
                  },
                };
              },
            };
          },
        };
      },
      batch() {
        const ops = [];
        return {
          set(ref, data) {
            ops.push({ path: ref.path, data });
          },
          async commit() {
            for (const op of ops) {
              store.set(op.path, op.data);
              if (op.path.startsWith("groups/") && op.data.joinUrl) {
                usedUrls.add(op.data.joinUrl);
              }
            }
          },
        };
      },
    };

    globalThis.__SM_CF_GET__ = async (p) => getDocImpl(p);
    globalThis.__SM_CF_SET__ = async (p, d) => {
      store.set(p, d);
      if (p.startsWith("groups/") && d.joinUrl) usedUrls.add(d.joinUrl);
    };
    globalThis.__SM_CF_ADD__ = async (col, d) => {
      if (col === "mail_logs") mailLogs.push(d);
    };
    globalThis.__SM_CF_QUERY__ = async (col, field, val) => queryImpl(col, field, val);

    const nodeApi = require(nodeSubmitOut);
    const cfApi = require(cfSubmitOut);

    // 3a. GET /api/groups/submit Turnstile config (Node & CF)
    delete process.env.TURNSTILE_SITE_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;
    const nodeGetReq1 = createNodeReq("GET", "/api/groups/submit");
    const nodeGetRes1 = createNodeRes();
    await nodeApi.handleGroupSubmitRequest(nodeGetReq1, nodeGetRes1);
    const cfGetRes1 = await cfApi.onRequestGet({ request: new Request("https://example.com/api/groups/submit"), env: {} });
    const cfGetJson1 = await cfGetRes1.json();

    process.env.TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
    process.env.TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";
    const nodeGetReq2 = createNodeReq("GET", "/api/groups/submit");
    const nodeGetRes2 = createNodeRes();
    await nodeApi.handleGroupSubmitRequest(nodeGetReq2, nodeGetRes2);
    const cfGetRes2 = await cfApi.onRequestGet({
      request: new Request("https://example.com/api/groups/submit"),
      env: { TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "secret_123" },
    });
    const cfGetJson2 = await cfGetRes2.json();

    check(
      nodeGetRes1.read().json?.turnstileEnabled === false &&
        cfGetJson1.turnstileEnabled === false &&
        nodeGetRes2.read().json?.turnstileEnabled === true &&
        nodeGetRes2.read().json?.turnstileSiteKey === "1x00000000000000000000AA" &&
        cfGetJson2.turnstileEnabled === true &&
        cfGetJson2.turnstileSiteKey === "1x00000000000000000000AA",
      "3a. GET /api/groups/submit Turnstile config parity (disabled vs enabled)"
    );
    delete process.env.TURNSTILE_SITE_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;

    // 3b. submissionMode="closed" blocks visitors & signed-in users with custom message; allows Webmaster
    siteSettings.submissionMode = "closed";
    const closedVisReq = createNodeReq("POST", "/api/groups/submit", {}, basePayload({
      submitterName: "तुषार शर्मा",
      submitterEmail: "tushar@example.com",
      visitorConsent: true,
    }));
    const closedVisRes = createNodeRes();
    await nodeApi.handleGroupSubmitRequest(closedVisReq, closedVisRes);

    const closedUserRes = await cfApi.onRequestPost({
      request: new Request("https://example.com/api/groups/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer active.user.tok" },
        body: JSON.stringify(basePayload()),
      }),
      env: {},
    });
    const closedUserJson = await closedUserRes.json();

    const closedWmReq = createNodeReq(
      "POST",
      "/api/groups/submit",
      { authorization: "Bearer webmaster.wm.tok" },
      basePayload({ status: "approved" })
    );
    const closedWmRes = createNodeRes();
    await nodeApi.handleGroupSubmitRequest(closedWmReq, closedWmRes);

    check(
      closedVisRes.read().status === 403 &&
        closedVisRes.read().json?.error === "Submissions paused for maintenance window." &&
        closedUserRes.status === 403 &&
        closedUserJson.error === "Submissions paused for maintenance window." &&
        closedWmRes.read().status === 200 &&
        closedWmRes.read().json?.status === "approved",
      "3b. submissionMode='closed' blocks visitor/member with custom message (403) while allowing Webmaster (200)"
    );

    // 3c. submissionMode="signin" blocks visitor (401), suspended user (403), allows active user (200)
    siteSettings.submissionMode = "signin";
    const signinVisReq = createNodeReq("POST", "/api/groups/submit", {}, basePayload());
    const signinVisRes = createNodeRes();
    await nodeApi.handleGroupSubmitRequest(signinVisReq, signinVisRes);

    const suspRes = await cfApi.onRequestPost({
      request: new Request("https://example.com/api/groups/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer suspended.user.tok" },
        body: JSON.stringify(basePayload()),
      }),
      env: {},
    });

    const activeRes = await cfApi.onRequestPost({
      request: new Request("https://example.com/api/groups/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer active.user.tok" },
        body: JSON.stringify(basePayload()),
      }),
      env: {},
    });

    check(
      signinVisRes.read().status === 401 &&
        suspRes.status === 403 &&
        activeRes.status === 200,
      "3c. submissionMode='signin' rejects visitor (401) & suspended user (403), accepts active user (200)"
    );

    // 3d. Fail-closed Turnstile when TURNSTILE_SECRET_KEY missing + validation guards when configured
    siteSettings.submissionMode = "public";
    delete process.env.TURNSTILE_SECRET_KEY;

    const visBase = (extra = {}) =>
      basePayload({
        submitterName: "तुषार शर्मा",
        submitterEmail: "tushar.sharma@example.com",
        visitorConsent: true,
        turnstileToken: "valid_ts_tok",
        ...extra,
      });

    const nodeUnconfReq = createNodeReq("POST", "/api/groups/submit", {}, visBase(), "203.0.113.9");
    const nodeUnconfRes = createNodeRes();
    await nodeApi.handleGroupSubmitRequest(nodeUnconfReq, nodeUnconfRes);

    const cfUnconfRes = await cfApi.onRequestPost({
      request: new Request("https://example.com/api/groups/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9" },
        body: JSON.stringify(visBase()),
      }),
      env: {},
    });

    check(
      nodeUnconfRes.read().status === 503 && cfUnconfRes.status === 503,
      "3d-0. Public visitor mode fails closed (503) in both Node and Cloudflare when TURNSTILE_SECRET_KEY is missing"
    );

    process.env.TURNSTILE_SITE_KEY = "1x00000000000000000000AA";
    process.env.TURNSTILE_SECRET_KEY = "secret_test_key";
    let turnstileShouldPass = true;
    globalThis.fetch = async (url) => {
      if (String(url).includes("challenges.cloudflare.com/turnstile/v0/siteverify")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: turnstileShouldPass,
            hostname: "example.com",
            ...(turnstileShouldPass ? {} : { "error-codes": ["invalid-input-response"] }),
          }),
        };
      }
      if (String(url).includes("api.resend.com/emails")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ id: "resend_msg_99" }),
          json: async () => ({ id: "resend_msg_99" }),
        };
      }
      return origFetch(url);
    };

    const hpReq = createNodeReq("POST", "/api/groups/submit", {}, visBase({ website: "https://bot.spam" }), "203.0.113.10");
    const hpRes = createNodeRes();
    await nodeApi.handleGroupSubmitRequest(hpReq, hpRes);

    const noConsentRes = await cfApi.onRequestPost({
      request: new Request("https://example.com/api/groups/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.11" },
        body: JSON.stringify(visBase({ visitorConsent: false })),
      }),
      env: { TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "secret_test_key" },
    });

    const blockedExactReq = createNodeReq("POST", "/api/groups/submit", {}, visBase({ submitterEmail: "Banned@Spam.com" }), "203.0.113.12");
    const blockedExactRes = createNodeRes();
    await nodeApi.handleGroupSubmitRequest(blockedExactReq, blockedExactRes);

    const blockedDomainRes = await cfApi.onRequestPost({
      request: new Request("https://example.com/api/groups/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.13" },
        body: JSON.stringify(visBase({ submitterEmail: "abc@throwaway.org" })),
      }),
      env: { TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "secret_test_key" },
    });

    const disabledCatReq = createNodeReq("POST", "/api/groups/submit", {}, visBase({ categoryId: "disabled-cat" }), "203.0.113.14");
    const disabledCatRes = createNodeRes();
    await nodeApi.handleGroupSubmitRequest(disabledCatReq, disabledCatRes);

    disabledLanguageName = "Hindi";
    const disabledLangRes = await cfApi.onRequestPost({
      request: new Request("https://example.com/api/groups/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.15" },
        body: JSON.stringify(visBase({ language: "Hindi" })),
      }),
      env: { TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "secret_test_key" },
    });
    disabledLanguageName = "";

    customPlatformInvitePattern = "^https://chat\\.whatsapp\\.com/CUSTOM_[A-Z0-9]+$";
    const badPatReq = createNodeReq("POST", "/api/groups/submit", {}, visBase(), "203.0.113.16");
    const badPatRes = createNodeRes();
    await nodeApi.handleGroupSubmitRequest(badPatReq, badPatRes);
    customPlatformInvitePattern = "";

    check(
      hpRes.read().status === 400 &&
        noConsentRes.status === 400 &&
        blockedExactRes.read().status === 403 &&
        blockedDomainRes.status === 403 &&
        disabledCatRes.read().status === 400 &&
        disabledLangRes.status === 400 &&
        badPatRes.read().status === 400,
      "3d. Public visitor mode rejects honeypot (400), missing consent (400), blocked email/domain (403), disabled taxonomy (400), and bad invitePattern (400)"
    );

    // 3e. Turnstile enforcement when secret key is configured (mocked fetch)
    turnstileShouldPass = false;

    const tsMissingRes = await cfApi.onRequestPost({
      request: new Request("https://example.com/api/groups/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.17" },
        body: JSON.stringify(visBase({ turnstileToken: "" })),
      }),
      env: { TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "secret_test_key" },
    });

    const tsFailRes = await cfApi.onRequestPost({
      request: new Request("https://example.com/api/groups/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.18" },
        body: JSON.stringify(visBase({ turnstileToken: "bad_ts_tok" })),
      }),
      env: { TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "secret_test_key" },
    });

    turnstileShouldPass = true;
    const tsPassRes = await cfApi.onRequestPost({
      request: new Request("https://example.com/api/groups/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.19" },
        body: JSON.stringify(visBase({ turnstileToken: "valid_ts_tok", submitterEmail: "turnstile.ok@example.com" })),
      }),
      env: { TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "secret_test_key" },
    });

    check(
      tsMissingRes.status === 400 && tsFailRes.status === 400 && tsPassRes.status === 200,
      "3e. Turnstile verification enforces missing token (400), failed siteverify (400), and passing siteverify (200)"
    );

    // 3f. Valid Visitor Submission: PII isolation, anti-tamper, forced pending (even with autoApproveGroups=true), Resend mock + mail_logs
    siteSettings.autoApproveGroups = true;
    delete process.env.RESEND_API_KEY;
    mailLogs.length = 0;

    const visTamperReq = createNodeReq(
      "POST",
      "/api/groups/submit",
      {},
      visBase({
        submitterName: "तुषार   शर्मा",
        submitterEmail: "Visitor.One@Example.COM",
        submitterPhone: "9876543210",
        status: "approved",
        featured: true,
        pinned: true,
        hidden: true,
        viewsCount: 5000,
        joinCount: 1000,
        reportCount: 99,
      }),
      "203.0.113.20"
    );
    const visTamperRes = createNodeRes();
    await nodeApi.handleGroupSubmitRequest(visTamperReq, visTamperRes);
    const visTamperOut = visTamperRes.read();
    const gDoc1 = store.get(`groups/${visTamperOut.json?.id}`);
    const oDoc1 = store.get(`groupOwnership/${visTamperOut.json?.id}`);

    // Now test mocked Resend email delivery on second visitor submission
    process.env.RESEND_API_KEY = "re_mock_123";

    const visResendReq = createNodeReq(
      "POST",
      "/api/groups/submit",
      {},
      visBase({ submitterName: "rahul sharma", submitterEmail: "Visitor.Two@Example.COM" }),
      "203.0.113.21"
    );
    const visResendRes = createNodeRes();
    await nodeApi.handleGroupSubmitRequest(visResendReq, visResendRes);
    delete process.env.RESEND_API_KEY;

    check(
      visTamperOut.status === 200 &&
        visTamperOut.json?.status === "pending" &&
        visTamperOut.json?.submitterType === "visitor" &&
        gDoc1?.status === "pending" &&
        gDoc1?.submittedBy === undefined &&
        gDoc1?.submitterType === "visitor" &&
        gDoc1?.publicContactPhone === "" &&
        gDoc1?.featured === false &&
        gDoc1?.pinned === false &&
        gDoc1?.hidden === false &&
        gDoc1?.viewsCount === 0 &&
        gDoc1?.submittedByEmail === undefined &&
        gDoc1?.submittedByName === undefined &&
        oDoc1?.submittedBy === "" &&
        oDoc1?.submittedByName === "तुषार शर्मा" &&
        oDoc1?.submittedByEmail === "visitor.one@example.com" &&
        oDoc1?.submitterType === "visitor" &&
        mailLogs.length === 2 &&
        mailLogs[0].event === "group_submitted" &&
        mailLogs[0].status === "skipped" &&
        mailLogs[0].reason === "not_configured" &&
        mailLogs[1].event === "group_submitted" &&
        (mailLogs[1].status === "accepted" || mailLogs[1].status === "sent") &&
        mailLogs[1].resendId === "resend_msg_99",
      "3f. Visitor submission forces pending & zeroed metrics, isolates PII to groupOwnership, and logs skipped/sent ack emails"
    );

    // 3g. Rate limits: Email 3/24h (4th -> 429) and IP 5/10m (6th -> 429)
    const rateEmail = "ratelimit.user@example.com";
    const emailStatuses = [];
    for (let i = 0; i < 4; i++) {
      const rReq = createNodeReq(
        "POST",
        "/api/groups/submit",
        {},
        visBase({ submitterEmail: rateEmail }),
        `203.0.113.${30 + i}`
      );
      const rRes = createNodeRes();
      await nodeApi.handleGroupSubmitRequest(rReq, rRes);
      emailStatuses.push(rRes.read().status);
    }

    const burstIp = "203.0.113.99";
    const ipStatuses = [];
    for (let i = 0; i < 6; i++) {
      const iRes = await cfApi.onRequestPost({
        request: new Request("https://example.com/api/groups/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": burstIp },
          body: JSON.stringify(visBase({ submitterEmail: `ipburst_${i}@example.com` })),
        }),
        env: { TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "secret_test_key" },
      });
      ipStatuses.push(iRes.status);
    }

    delete process.env.TURNSTILE_SITE_KEY;
    delete process.env.TURNSTILE_SECRET_KEY;

    check(
      emailStatuses.slice(0, 3).every((s) => s === 200) &&
        emailStatuses[3] === 429 &&
        ipStatuses.slice(0, 5).every((s) => s === 200) &&
        ipStatuses[5] === 429,
      "3g. Rate limits enforce Email 3/24h (429 on 4th) and IP 5/10m (429 on 6th)"
    );

    // ---------------------------------------------------------
    // 4. P1-P4 Static & Wiring Parity Checks (UI, Moderation, Glossary, Rules)
    // ---------------------------------------------------------
    const firestoreSrc = fs.readFileSync(path.join(appRoot, "src/lib/firestore.ts"), "utf8");
    const adminGroupsSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-groups.tsx"), "utf8");
    const adminSettingsSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-settings.tsx"), "utf8");
    const submitSrc = fs.readFileSync(path.join(appRoot, "src/pages/submit.tsx"), "utf8");
    const seoBuilderSrc = fs.readFileSync(path.join(appRoot, "src/lib/seo-builder.ts"), "utf8");
    const glossaryDoc = fs.readFileSync(path.join(repoRoot, "docs/GLOSSARY.md"), "utf8");
    const rootRules = fs.readFileSync(path.join(repoRoot, "firestore.rules"), "utf8");
    const appRules = fs.readFileSync(path.join(appRoot, "firestore.rules"), "utf8");

    check(
      firestoreSrc.includes('collection(db, "groupOwnership")') &&
        firestoreSrc.includes("resolveGroupSubmitterInfo") &&
        firestoreSrc.includes("blockSubmissionEmailAdmin") &&
        firestoreSrc.includes("sendAdminTransactionalEmail") &&
        adminGroupsSrc.includes('"visitor"') &&
        adminGroupsSrc.includes("Visitor submissions") &&
        adminGroupsSrc.includes("blockSubmissionEmailAdmin") &&
        adminSettingsSrc.includes("blockedSubmissionEmails") &&
        adminSettingsSrc.includes("submissionMode"),
      "4a. Webmaster moderation joins groupOwnership, emails visitors safely, and exposes Visitor filter + Block email UI"
    );

    check(
      submitSrc.includes("visitorConsent") &&
        submitSrc.includes("FullNameInput") &&
        submitSrc.includes("turnstileSiteKey") &&
        seoBuilderSrc.includes('"/submit"') &&
        glossaryDoc.includes("submissionMode") &&
        glossaryDoc.includes("blockedSubmissionEmails") &&
        glossaryDoc.includes("groupOwnership") &&
        rootRules === appRules &&
        rootRules.includes("submissionRateLimits") &&
        rootRules.includes("submissionMode in ['signin', 'public']"),
      "4b. /submit visitor flow, SEO /submit exclusions, GLOSSARY.md, and byte-identical firestore.rules verified"
    );
  } finally {
    globalThis.fetch = origFetch;
    if (origResendKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = origResendKey;
    if (origTurnstileSite === undefined) delete process.env.TURNSTILE_SITE_KEY;
    else process.env.TURNSTILE_SITE_KEY = origTurnstileSite;
    if (origTurnstileSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = origTurnstileSecret;

    delete globalThis.__SM_NODE_FS__;
    delete globalThis.__SM_CF_GET__;
    delete globalThis.__SM_CF_SET__;
    delete globalThis.__SM_CF_ADD__;
    delete globalThis.__SM_CF_QUERY__;

    for (const f of tmpFiles) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }

  console.log(`\nSubmission Modes Suite Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Submission modes test fatal error:", err);
  process.exit(1);
});
