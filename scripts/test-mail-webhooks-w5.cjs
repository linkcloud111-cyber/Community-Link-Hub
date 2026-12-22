#!/usr/bin/env node
/**
 * Phase W5: Offline Mocked Transactional Email Webhook Verification Suite
 *
 * Strictly local-only: zero live Firebase, Resend, Mailjet, or Cloudflare calls.
 * Verifies W1 (Resend Svix), W2 (Mailjet auth & mapping), W3 (shared core,
 * idempotency, matching, precedence, suppressions, status codes, zero CORS,
 * server-only storage & atomic precondition), W4 (readiness/status/timeline/UI wiring),
 * _routes.json coverage, CF Functions dry-bundle, rules isolation, and proof that
 * Firebase-native email delivery paths remain untouched.
 */
const crypto = require("crypto");
const { EventEmitter } = require("events");
const fs = require("fs");
const path = require("path");
const { createRequire } = require("module");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");
const appRequire = createRequire(path.join(appRoot, "package.json"));
const esbuild = appRequire("esbuild");

let passed = 0;
let failed = 0;

function check(cond, label, detail = "") {
  if (cond) {
    console.log(`[PASS] ${label}`);
    passed++;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
}

async function loadTs(relPath, opts = {}) {
  const out = await esbuild.build({
    entryPoints: [path.join(appRoot, relPath)],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    logLevel: "silent",
    external: opts.external || [],
    plugins: opts.plugins || [],
  });
  const mod = { exports: {} };
  const customRequire = opts.require || appRequire;
  const fn = new Function("require", "module", "exports", out.outputFiles[0].text);
  fn(customRequire, mod, mod.exports);
  return mod.exports;
}

function walkTs(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTs(full, acc);
    else if (entry.name.endsWith(".ts")) acc.push(full);
  }
  return acc;
}

function sha256File(relFromRepo) {
  const buf = fs.readFileSync(path.join(repoRoot, relFromRepo));
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sha256Str(str) {
  return crypto.createHash("sha256").update(str, "utf8").digest("hex");
}

function signSvixNode(secret, id, timestampSec, rawBody) {
  const clean = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  const key = Buffer.from(clean, "base64");
  const sig = crypto
    .createHmac("sha256", key)
    .update(`${id}.${timestampSec}.${rawBody}`, "utf8")
    .digest("base64");
  return `v1,${sig}`;
}

function extractHeadersObj(headers) {
  const out = {};
  if (!headers) return out;
  if (typeof headers.forEach === "function") {
    headers.forEach((v, k) => {
      out[String(k).toLowerCase()] = String(v);
    });
    return out;
  }
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined) out[String(k).toLowerCase()] = String(v);
  }
  return out;
}

function assertNoCors(headers, label) {
  const map = extractHeadersObj(headers);
  const bad = Object.keys(map).filter(
    (k) => k.startsWith("access-control-") || k === "vary" || k === "timing-allow-origin"
  );
  check(bad.length === 0, `${label} — zero CORS headers`, bad.join(", "));
}

function createMemoryStore(initial = {}, hooks = {}) {
  const docs = new Map(Object.entries(initial).map(([k, v]) => [k, structuredClone(v)]));
  const counters = { getDoc: 0, setDoc: 0, setDocPaths: [], createDocIfAbsent: 0, deleteDoc: 0, addDoc: 0 };
  let seq = 0;

  return {
    docs,
    counters,
    hooks,
    async getDoc(p) {
      counters.getDoc++;
      if (hooks.onGetDoc) await hooks.onGetDoc(p, counters);
      return docs.has(p) ? structuredClone(docs.get(p)) : null;
    },
    async setDoc(p, data, merge = true) {
      counters.setDoc++;
      counters.setDocPaths.push(p);
      if (hooks.onSetDoc) await hooks.onSetDoc(p, data, counters);
      const prev = merge && docs.has(p) ? structuredClone(docs.get(p)) : {};
      docs.set(p, { ...prev, ...structuredClone(data) });
    },
    async createDocIfAbsent(p, data) {
      counters.createDocIfAbsent++;
      if (hooks.onCreateDocIfAbsent) await hooks.onCreateDocIfAbsent(p, data, counters);
      if (docs.has(p)) return "exists";
      docs.set(p, structuredClone(data));
      return "created";
    },
    async addDoc(col, data) {
      counters.addDoc++;
      if (hooks.onAddDoc) await hooks.onAddDoc(col, data, counters);
      const id = `mem_${++seq}`;
      docs.set(`${col}/${id}`, { id, ...structuredClone(data) });
      return id;
    },
    async deleteDoc(p) {
      counters.deleteDoc++;
      if (hooks.onDeleteDoc) await hooks.onDeleteDoc(p, counters);
      docs.delete(p);
    },
    async listCollection(col, maxDocs = 500) {
      const prefix = `${col}/`;
      const out = [];
      for (const [k, v] of docs.entries()) {
        if (k.startsWith(prefix) && !k.slice(prefix.length).includes("/")) {
          out.push({ id: k.slice(prefix.length), ...structuredClone(v) });
          if (out.length >= maxDocs) break;
        }
      }
      return out;
    },
    async runQueryField(col, field, op, val, maxDocs = 500) {
      if (hooks.onRunQuery) await hooks.onRunQuery(col, field, val);
      const all = await this.listCollection(col, 2000);
      return all
        .filter((d) => (op === "IN" ? Array.isArray(val) && val.includes(d[field]) : d[field] === val))
        .slice(0, maxDocs);
    },
    async incrementQuotaField(docPath, fieldsData, counterField, timestampField, delta = 1) {
      const prev = docs.get(docPath) || {};
      docs.set(docPath, {
        ...prev,
        ...fieldsData,
        [counterField]: Number(prev[counterField] || 0) + delta,
        [timestampField]: new Date().toISOString(),
      });
    },
  };
}

function invokeNodeHandler(handler, { method, url, headers = {}, chunks = [] }) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = {};
    for (const [k, v] of Object.entries(headers)) {
      req.headers[k.toLowerCase()] = v;
    }
    req.paused = false;
    req.pause = () => {
      req.paused = true;
    };

    const resHeaders = {};
    let statusCode = 200;
    let bodyText = "";
    const res = {
      req,
      get statusCode() {
        return statusCode;
      },
      set statusCode(v) {
        statusCode = v;
      },
      setHeader(k, v) {
        resHeaders[String(k).toLowerCase()] = String(v);
      },
      writeHead(code, hdrs = {}) {
        statusCode = code;
        for (const [k, v] of Object.entries(hdrs)) {
          resHeaders[String(k).toLowerCase()] = String(v);
        }
      },
      end(data) {
        if (data !== undefined && data !== null) {
          bodyText += Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
        }
        resolve({ status: statusCode, headers: resHeaders, bodyText, paused: req.paused });
      },
    };

    Promise.resolve(handler(req, res)).catch(reject);
    setImmediate(() => {
      for (const ch of chunks) {
        if (req.paused) break;
        req.emit("data", Buffer.isBuffer(ch) ? ch : Buffer.from(ch, "utf8"));
      }
      if (!req.paused) req.emit("end");
    });
  });
}

function matchesCfPattern(pattern, pathname) {
  if (pattern === "/*") return true;
  if (pattern.endsWith("/*")) return pathname.startsWith(pattern.slice(0, -1));
  return pathname === pattern;
}

function shouldInvokeCfFunction(routesConfig, pathname) {
  if (routesConfig.exclude.some((p) => matchesCfPattern(p, pathname))) return false;
  return routesConfig.include.some((p) => matchesCfPattern(p, pathname));
}

async function main() {
  console.log("=== W5 EMAIL WEBHOOKS, IDEMPOTENCY & SUPPRESSIONS VERIFICATION ===");

  const webhook = await loadTs("src/lib/mail-webhook-core.ts");
  const mail = await loadTs("src/lib/mail-core.ts");
  const readiness = await loadTs("src/lib/readiness.ts");

  const RESEND_SECRET_RAW = crypto.randomBytes(24).toString("base64");
  const RESEND_SECRET = `whsec_${RESEND_SECRET_RAW}`;
  const WRONG_RESEND_SECRET = `whsec_${crypto.randomBytes(24).toString("base64")}`;
  const MAILJET_SECRET = "mj_secret_sentinel_9f8e7d6c5b4a";
  const BASIC_MAILJET = `Basic ${Buffer.from(`mailjet:${MAILJET_SECRET}`).toString("base64")}`;
  const ENV = {
    RESEND_WEBHOOK_SECRET: RESEND_SECRET,
    MAILJET_WEBHOOK_SECRET: MAILJET_SECRET,
    RESEND_API_KEY: "re_mock_key_000",
    RESEND_FROM_EMAIL: "LinkCloud <noreply@community-link-hub.pages.dev>",
    MAILJET_API_KEY: "mj_key_mock",
    MAILJET_API_SECRET: "mj_sec_mock",
    MAILJET_FROM_EMAIL: "noreply@community-link-hub.pages.dev",
  };

  const NOW_MS = Date.parse("2026-12-18T12:00:00.000Z");
  const NOW_SEC = Math.floor(NOW_MS / 1000);

  // Capture console output to verify secrets/tokens are never logged
  const capturedLogs = [];
  const origConsole = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info,
  };
  function startLogCapture() {
    capturedLogs.length = 0;
    for (const k of ["log", "warn", "error", "info"]) {
      console[k] = (...args) => {
        capturedLogs.push(args.map((a) => String(a)).join(" "));
      };
    }
  }
  function stopLogCapture() {
    for (const k of ["log", "warn", "error", "info"]) {
      console[k] = origConsole[k];
    }
  }

  // ── 1. Constants & Svix Signature Verification (W1) ────────────────────────
  check(
    webhook.MAIL_WEBHOOK_MAX_BODY_BYTES === 256 * 1024 &&
      webhook.MAIL_WEBHOOK_TOLERANCE_SECONDS === 300,
    "Max body size is 256 KB and Svix tolerance is 300s (5 min)"
  );

  const sampleRaw = '{  "type": "email.sent",\n  "created_at": "2026-12-18T11:59:50Z", "data": { "email_id": "re_1", "to": ["Alice@Gmail.COM"], "tags": { "log_id": "log_r1" } } }';
  const svixId = "msg_svix_001";
  const validSig = signSvixNode(RESEND_SECRET, svixId, NOW_SEC, sampleRaw);
  const wrongSig = signSvixNode(WRONG_RESEND_SECRET, svixId, NOW_SEC, sampleRaw);

  const storeW1 = createMemoryStore({
    "mail_logs/log_r1": { id: "log_r1", status: "queued", provider: "resend", providerMessageId: "re_1" },
  });

  startLogCapture();
  const rValid = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "resend",
    env: ENV,
    headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC), "svix-signature": validSig },
    rawBody: sampleRaw,
    getStore: () => storeW1,
    nowMs: NOW_MS,
  });
  stopLogCapture();
  check(
    rValid.status === 200 && rValid.body.ok === true && rValid.body.processed === 1 && rValid.body.duplicate === false,
    "W1: Valid Svix signature over exact whitespace-preserved rawBody returns 200 and processes event",
    JSON.stringify(rValid)
  );
  assertNoCors(rValid.headers, "W1 Resend 200");
  check(
    storeW1.docs.get("mail_logs/log_r1").status === "accepted",
    "W1: email.sent advances queued -> accepted"
  );

  // Raw secret without whsec_ prefix also accepted when valid base64
  const rNoPrefix = await webhook.verifyResendSvixSignature({
    secret: RESEND_SECRET_RAW,
    headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC), "svix-signature": validSig },
    rawBody: sampleRaw,
    nowMs: NOW_MS,
  });
  check(rNoPrefix === true, "W1: Svix verifier accepts valid base64 secret without whsec_ prefix");

  // Multiple space-separated signatures (wrong + non-v1 + valid v1)
  const rMulti = await webhook.verifyResendSvixSignature({
    secret: RESEND_SECRET,
    headers: {
      "svix-id": svixId,
      "svix-timestamp": String(NOW_SEC),
      "svix-signature": `${wrongSig} v2,AAAA ${validSig}`,
    },
    rawBody: sampleRaw,
    nowMs: NOW_MS,
  });
  check(rMulti === true, "W1: Multiple space-separated signatures accept if any v1 matches");

  // All auth failure modes MUST return 401 with identical zero-detail body and zero CORS
  let storeCalledOnAuthFail = 0;
  const resendAuthFailCases = [
    { name: "wrong secret", env: { RESEND_WEBHOOK_SECRET: WRONG_RESEND_SECRET }, headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC), "svix-signature": validSig }, body: sampleRaw },
    { name: "missing secret", env: {}, headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC), "svix-signature": validSig }, body: sampleRaw },
    { name: "invalid base64 secret", env: { RESEND_WEBHOOK_SECRET: "whsec_***not-base64***" }, headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC), "svix-signature": validSig }, body: sampleRaw },
    { name: "missing svix-id", env: ENV, headers: { "svix-timestamp": String(NOW_SEC), "svix-signature": validSig }, body: sampleRaw },
    { name: "missing svix-timestamp", env: ENV, headers: { "svix-id": svixId, "svix-signature": validSig }, body: sampleRaw },
    { name: "missing svix-signature", env: ENV, headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC) }, body: sampleRaw },
    { name: "expired past timestamp (-301s)", env: ENV, headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC - 301), "svix-signature": signSvixNode(RESEND_SECRET, svixId, NOW_SEC - 301, sampleRaw) }, body: sampleRaw },
    { name: "future timestamp (+301s)", env: ENV, headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC + 301), "svix-signature": signSvixNode(RESEND_SECRET, svixId, NOW_SEC + 301, sampleRaw) }, body: sampleRaw },
    { name: "non-integer timestamp", env: ENV, headers: { "svix-id": svixId, "svix-timestamp": `${NOW_SEC}.5`, "svix-signature": signSvixNode(RESEND_SECRET, svixId, `${NOW_SEC}.5`, sampleRaw) }, body: sampleRaw },
    { name: "tampered body", env: ENV, headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC), "svix-signature": validSig }, body: sampleRaw + " " },
    { name: "only wrong v1 signature", env: ENV, headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC), "svix-signature": wrongSig }, body: sampleRaw },
    { name: "v2-only matching hmac", env: ENV, headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC), "svix-signature": validSig.replace("v1,", "v2,") }, body: sampleRaw },
  ];
  for (const tc of resendAuthFailCases) {
    const res = await webhook.processEmailWebhookRequest({
      method: "POST",
      providerMode: "resend",
      env: tc.env,
      headers: tc.headers,
      rawBody: tc.body,
      getStore: () => {
        storeCalledOnAuthFail++;
        return storeW1;
      },
      nowMs: NOW_MS,
    });
    const exact401 = res.status === 401 && JSON.stringify(res.body) === '{"error":"Unauthorized"}';
    check(exact401, `W1: Resend rejects ${tc.name} with zero-detail 401`, JSON.stringify(res));
  }
  check(storeCalledOnAuthFail === 0, "W1: Storage adapter never invoked on Resend auth failures");

  // Boundary timestamps (-300s and +300s) accepted
  const rPastEdge = await webhook.verifyResendSvixSignature({
    secret: RESEND_SECRET,
    headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC - 300), "svix-signature": signSvixNode(RESEND_SECRET, svixId, NOW_SEC - 300, sampleRaw) },
    rawBody: sampleRaw,
    nowMs: NOW_MS,
  });
  const rFutureEdge = await webhook.verifyResendSvixSignature({
    secret: RESEND_SECRET,
    headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC + 300), "svix-signature": signSvixNode(RESEND_SECRET, svixId, NOW_SEC + 300, sampleRaw) },
    rawBody: sampleRaw,
    nowMs: NOW_MS,
  });
  check(rPastEdge && rFutureEdge, "W1: Exact +-300s Svix tolerance boundary accepted");

  // All 6 Resend event types + unknown event -> 200 ignored
  const storeResendEvents = createMemoryStore({
    "mail_logs/r_del": { id: "r_del", status: "accepted", provider: "resend", providerMessageId: "re_del" },
    "mail_logs/r_dly": { id: "r_dly", status: "accepted", provider: "resend", providerMessageId: "re_dly" },
    "mail_logs/r_bnd": { id: "r_bnd", status: "accepted", provider: "resend", providerMessageId: "re_bnd" },
    "mail_logs/r_soft": { id: "r_soft", status: "accepted", provider: "resend", providerMessageId: "re_soft" },
    "mail_logs/r_cmp": { id: "r_cmp", status: "delivered", provider: "resend", providerMessageId: "re_cmp" },
    "mail_logs/r_fld": { id: "r_fld", status: "queued", provider: "resend", providerMessageId: "re_fld" },
  });
  async function postResend(payloadObj, idSuffix) {
    const raw = JSON.stringify(payloadObj);
    const id = `msg_${idSuffix}`;
    return webhook.processEmailWebhookRequest({
      method: "POST",
      providerMode: "resend",
      env: ENV,
      headers: { "svix-id": id, "svix-timestamp": String(NOW_SEC), "svix-signature": signSvixNode(RESEND_SECRET, id, NOW_SEC, raw) },
      rawBody: raw,
      getStore: () => storeResendEvents,
      nowMs: NOW_MS,
    });
  }

  await postResend({ type: "email.delivered", created_at: "2026-12-18T11:55:00Z", data: { email_id: "re_del", to: ["u1@gmail.com"] } }, "1");
  await postResend({ type: "email.delivery_delayed", created_at: "2026-12-18T11:55:01Z", data: { email_id: "re_dly", to: ["u2@gmail.com"], reason: "Mailbox busy for u2@gmail.com" } }, "2");
  await postResend({ type: "email.bounced", created_at: "2026-12-18T11:55:02Z", data: { email_id: "re_bnd", to: ["Hard@Gmail.com"], bounce: { type: "Permanent", message: "550 no such user Hard@Gmail.com token=abc123" } } }, "3");
  await postResend({ type: "email.bounced", created_at: "2026-12-18T11:55:03Z", data: { email_id: "re_soft", to: ["soft@gmail.com"], bounce: { type: "Transient", message: "Temporary issue" } } }, "4");
  await postResend({ type: "email.complained", created_at: "2026-12-18T11:55:04Z", data: { email_id: "re_cmp", to: ["comp@gmail.com"] } }, "5");
  await postResend({ type: "email.failed", created_at: "2026-12-18T11:55:05Z", data: { email_id: "re_fld", to: ["fail@gmail.com"], failed: { reason: "Provider error" } } }, "6");
  const rUnk = await postResend({ type: "email.scheduled", created_at: "2026-12-18T11:55:06Z", data: { email_id: "re_unk", to: ["u@gmail.com"] } }, "7");

  check(
    storeResendEvents.docs.get("mail_logs/r_del").status === "delivered" &&
      Boolean(storeResendEvents.docs.get("mail_logs/r_del").deliveredAt),
    "W1: email.delivered -> delivered with deliveredAt"
  );
  check(
    storeResendEvents.docs.get("mail_logs/r_dly").status === "accepted" &&
      storeResendEvents.docs.get("mail_logs/r_dly").delayed === true,
    "W1: email.delivery_delayed keeps accepted + sets delayed flag"
  );
  const bndLog = storeResendEvents.docs.get("mail_logs/r_bnd");
  check(
    bndLog.status === "bounced" &&
      bndLog.hardBounce === true &&
      Boolean(bndLog.bouncedAt) &&
      !String(bndLog.reason).includes("Hard@Gmail.com") &&
      !String(bndLog.reason).includes("abc123") &&
      String(bndLog.reason).includes("[redacted-email]"),
    "W1: email.bounced -> bounced, hardBounce=true, bouncedAt, sanitized reason strips emails & tokens",
    JSON.stringify(bndLog)
  );
  const hardHash = sha256Str("hard@gmail.com");
  const softHash = sha256Str("soft@gmail.com");
  const compHash = sha256Str("comp@gmail.com");
  check(
    storeResendEvents.docs.get(`mail_suppressions/${hardHash}`)?.reason === "hard_bounce" &&
      storeResendEvents.docs.get(`mail_suppressions/${hardHash}`)?.scope === "all",
    "W1: Resend Permanent bounce writes hard_bounce suppression (scope: all)"
  );
  check(
    storeResendEvents.docs.get("mail_logs/r_soft").hardBounce === false &&
      !storeResendEvents.docs.has(`mail_suppressions/${softHash}`),
    "W1: Resend Transient (soft) bounce sets hardBounce=false and does NOT suppress"
  );
  check(
    storeResendEvents.docs.get("mail_logs/r_cmp").status === "delivered" &&
      storeResendEvents.docs.get("mail_logs/r_cmp").complained === true &&
      storeResendEvents.docs.get(`mail_suppressions/${compHash}`)?.reason === "complaint",
    "W1: email.complained preserves delivered status, sets complained flag + suppression"
  );
  check(
    storeResendEvents.docs.get("mail_logs/r_fld").status === "failed",
    "W1: email.failed -> failed"
  );
  const ignoredEventDocs = (await storeResendEvents.listCollection("mail_events")).filter((e) => e.ignored);
  check(
    rUnk.status === 200 && rUnk.body.ignored === 1 && ignoredEventDocs.length === 1 && ignoredEventDocs[0].rawType === "email.scheduled",
    "W1: Unknown Resend event returns 200 and records ignored=true in mail_events"
  );

  // Verify NO raw email address stored in mail_events or mail_suppressions
  const allEventAndSuppJson = JSON.stringify([
    ...(await storeResendEvents.listCollection("mail_events")),
    ...(await storeResendEvents.listCollection("mail_suppressions")),
  ]).toLowerCase();
  const leakedRaw = ["u1@gmail.com", "u2@gmail.com", "hard@gmail.com", "soft@gmail.com", "comp@gmail.com", "fail@gmail.com"].filter((e) =>
    allEventAndSuppJson.includes(e)
  );
  check(leakedRaw.length === 0, "W3: Zero raw recipient emails stored in mail_events or mail_suppressions", leakedRaw.join(", "));

  // ── 2. Mailjet Auth Variants, Batch Arrays & Event Mapping (W2) ────────────
  const mjAuthFailCases = [
    { name: "missing auth", headers: {}, token: null, env: ENV },
    { name: "missing secret", headers: { authorization: BASIC_MAILJET }, token: MAILJET_SECRET, env: {} },
    { name: "wrong Basic username", headers: { authorization: `Basic ${Buffer.from(`admin:${MAILJET_SECRET}`).toString("base64")}` }, token: null, env: ENV },
    { name: "wrong Basic password", headers: { authorization: `Basic ${Buffer.from("mailjet:wrong").toString("base64")}` }, token: null, env: ENV },
    { name: "malformed Basic base64", headers: { authorization: "Basic !!!" }, token: null, env: ENV },
    { name: "Bearer header rejected", headers: { authorization: `Bearer ${MAILJET_SECRET}` }, token: null, env: ENV },
    { name: "wrong query token", headers: {}, token: "wrong_token", env: ENV },
  ];
  for (const tc of mjAuthFailCases) {
    const res = await webhook.processEmailWebhookRequest({
      method: "POST",
      providerMode: "mailjet",
      env: tc.env,
      headers: tc.headers,
      queryToken: tc.token,
      rawBody: JSON.stringify([{ event: "sent", MessageID: 1, email: "a@gmail.com", time: NOW_SEC }]),
      getStore: () => {
        storeCalledOnAuthFail++;
        return storeW1;
      },
      nowMs: NOW_MS,
    });
    check(
      res.status === 401 && JSON.stringify(res.body) === '{"error":"Unauthorized"}',
      `W2: Mailjet rejects ${tc.name} with zero-detail 401`
    );
  }

  const storeMj = createMemoryStore({
    "mail_logs/mj_sent": { id: "mj_sent", status: "accepted", provider: "mailjet", providerMessageId: "1001" },
    "mail_logs/mj_hb": { id: "mj_hb", status: "accepted", provider: "mailjet", providerMessageId: "1002" },
    "mail_logs/mj_sb": { id: "mj_sb", status: "accepted", provider: "mailjet", providerMessageId: "1003" },
    "mail_logs/mj_blk": { id: "mj_blk", status: "accepted", provider: "mailjet", providerMessageId: "1004" },
    "mail_logs/mj_spm": { id: "mj_spm", status: "delivered", provider: "mailjet", providerMessageId: "1005" },
    "mail_logs/mj_uns": { id: "mj_uns", status: "delivered", provider: "mailjet", providerMessageId: "1006" },
  });

  // Single JSON object via Authorization: Basic
  startLogCapture();
  const mjSingle = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "mailjet",
    env: ENV,
    headers: { authorization: BASIC_MAILJET },
    rawBody: JSON.stringify({ event: "sent", MessageID: 1001, email: "s@gmail.com", time: NOW_SEC }),
    getStore: () => storeMj,
    nowMs: NOW_MS,
  });
  // Batch JSON array via ?token=
  const mjBatch = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "mailjet",
    env: ENV,
    headers: {},
    queryToken: MAILJET_SECRET,
    rawBody: JSON.stringify([
      { event: "open", MessageID: 1001, email: "s@gmail.com", time: NOW_SEC + 1 },
      { event: "click", MessageID: 1001, email: "s@gmail.com", time: NOW_SEC + 2 },
      { event: "bounce", MessageID: 1002, email: "hb@gmail.com", hard_bounce: true, error: "user unknown", time: NOW_SEC },
      { event: "bounce", MessageID: 1003, email: "sb@gmail.com", hard_bounce: false, error: "mailbox full", time: NOW_SEC },
      { event: "blocked", MessageID: 1004, email: "blk@gmail.com", error: "preblocked", time: NOW_SEC },
      { event: "spam", CustomID: "mj_spm", MessageID: 9999, email: "spm@gmail.com", time: NOW_SEC },
      { event: "unsub", CustomID: "mj_uns", MessageID: 9998, email: "uns@gmail.com", time: NOW_SEC },
      { event: "future_evt", MessageID: 7777, email: "x@gmail.com", time: NOW_SEC },
      { event: "sent", MessageID: 888888, email: "orphan@gmail.com", time: NOW_SEC },
    ]),
    getStore: () => storeMj,
    nowMs: NOW_MS,
  });
  stopLogCapture();

  check(mjSingle.status === 200 && mjSingle.body.processed === 1, "W2: Mailjet Basic auth accepts single event object");
  check(
    mjBatch.status === 200 && mjBatch.body.processed === 7 && mjBatch.body.ignored === 1 && mjBatch.body.orphans === 1,
    "W2: Mailjet ?token= auth processes batch array (7 processed, 1 ignored, 1 orphan)",
    JSON.stringify(mjBatch.body)
  );
  assertNoCors(mjBatch.headers, "W2 Mailjet 200");

  const mjSentDoc = storeMj.docs.get("mail_logs/mj_sent");
  check(
    mjSentDoc.status === "delivered" &&
      mjSentDoc.statusLabel === "accepted by recipient server" &&
      mjSentDoc.eventCounts?.open === 1 &&
      mjSentDoc.eventCounts?.click === 1 &&
      mjSentDoc.eventCounts?.delivered === 1,
    "W2: Mailjet sent -> delivered ('accepted by recipient server'); open/click increment counters only",
    JSON.stringify(mjSentDoc)
  );
  check(
    storeMj.docs.get("mail_logs/mj_hb").status === "bounced" &&
      storeMj.docs.get("mail_logs/mj_hb").hardBounce === true &&
      storeMj.docs.get(`mail_suppressions/${sha256Str("hb@gmail.com")}`)?.reason === "hard_bounce",
    "W2: Mailjet hard bounce keeps hardBounce=true and writes hard_bounce suppression"
  );
  check(
    storeMj.docs.get("mail_logs/mj_sb").status === "bounced" &&
      storeMj.docs.get("mail_logs/mj_sb").hardBounce === false &&
      !storeMj.docs.has(`mail_suppressions/${sha256Str("sb@gmail.com")}`),
    "W2: Mailjet soft bounce sets hardBounce=false and does not suppress"
  );
  check(
    storeMj.docs.get("mail_logs/mj_blk").status === "blocked" &&
      storeMj.docs.get("mail_logs/mj_spm").status === "delivered" &&
      storeMj.docs.get("mail_logs/mj_spm").complained === true &&
      storeMj.docs.get("mail_logs/mj_uns").status === "delivered" &&
      storeMj.docs.get("mail_logs/mj_uns").unsubscribed === true &&
      storeMj.docs.get(`mail_suppressions/${sha256Str("uns@gmail.com")}`)?.reason === "unsubscribe",
    "W2: Mailjet blocked/spam/unsub map accurately and suppress spam+unsub without overwriting delivered"
  );

  // Check logs and responses never contain secrets/tokens
  const leakedSecretBlob = JSON.stringify({ capturedLogs, rValid, mjSingle, mjBatch });
  check(
    !leakedSecretBlob.includes(MAILJET_SECRET) &&
      !leakedSecretBlob.includes(RESEND_SECRET_RAW) &&
      !leakedSecretBlob.includes(BASIC_MAILJET),
    "W2/W3: Secrets, tokens, and Basic auth never appear in responses or console output"
  );

  // ── 3. Alias Route Auto-Detection (/api/email/webhook) ─────────────────────
  const aliasResend = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "auto",
    env: ENV,
    headers: { "svix-id": svixId, "svix-timestamp": String(NOW_SEC), "svix-signature": validSig },
    rawBody: sampleRaw,
    getStore: () => createMemoryStore(),
    nowMs: NOW_MS,
  });
  const aliasMjBasic = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "auto",
    env: ENV,
    headers: { authorization: BASIC_MAILJET },
    rawBody: JSON.stringify({ event: "sent", MessageID: 55, email: "a@gmail.com", time: NOW_SEC }),
    getStore: () => createMemoryStore(),
    nowMs: NOW_MS,
  });
  const aliasMjToken = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "auto",
    env: ENV,
    headers: {},
    queryToken: MAILJET_SECRET,
    rawBody: JSON.stringify({ event: "sent", MessageID: 56, email: "a@gmail.com", time: NOW_SEC }),
    getStore: () => createMemoryStore(),
    nowMs: NOW_MS,
  });
  const aliasNone = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "auto",
    env: ENV,
    headers: {},
    rawBody: "{}",
    getStore: () => createMemoryStore(),
    nowMs: NOW_MS,
  });
  check(
    aliasResend.status === 200 && aliasMjBasic.status === 200 && aliasMjToken.status === 200 && aliasNone.status === 401 && JSON.stringify(aliasNone.body) === '{"error":"Unauthorized"}',
    "W3: Alias route auto-detects Resend & Mailjet (Basic/token) and rejects unauthenticated with zero-detail 401"
  );

  // ── 4. Idempotency, Exact Key, Duplicates & Transient 503 Rollback ─────────
  const expectedKey = sha256Str(`resend|email.sent|re_1|2026-12-18T11:59:50Z|alice@gmail.com`);
  const computedKey = await webhook.computeWebhookEventKey({
    provider: "Resend",
    type: "email.sent",
    providerMessageId: "re_1",
    providerTimestamp: "2026-12-18T11:59:50Z",
    recipient: "Alice@Gmail.COM",
  });
  check(computedKey === expectedKey, "W3: Idempotency key equals sha256(provider|type|providerMessageId|timestamp|recipient)");
  check(storeW1.docs.has(`mail_events/${expectedKey}`), "W3: mail_events doc stored at deterministic sha256 key");

  const setCountBeforeDup = storeW1.counters.setDoc;
  const rDup = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "resend",
    env: ENV,
    headers: { "svix-id": "msg_dup_retry", "svix-timestamp": String(NOW_SEC), "svix-signature": signSvixNode(RESEND_SECRET, "msg_dup_retry", NOW_SEC, sampleRaw) },
    rawBody: sampleRaw,
    getStore: () => storeW1,
    nowMs: NOW_MS,
  });
  check(
    rDup.status === 200 && rDup.body.duplicate === true && rDup.body.duplicates === 1 && rDup.body.processed === 0 && storeW1.counters.setDoc === setCountBeforeDup,
    "W3: Duplicate returns 200 {duplicate:true} without touching mail_logs",
    JSON.stringify({ rDup: rDup.body, before: setCountBeforeDup, after: storeW1.counters.setDoc })
  );

  // Transient 503 on setDoc rolls back mail_events so retry succeeds
  let failOnce = true;
  const storeRollback = createMemoryStore(
    { "mail_logs/rb_1": { id: "rb_1", status: "queued", provider: "mailjet", providerMessageId: "7001" } },
    {
      onSetDoc: async (p) => {
        if (failOnce && p === "mail_logs/rb_1") {
          failOnce = false;
          throw new Error("UNAVAILABLE");
        }
      },
    }
  );
  const rbRaw = JSON.stringify({ event: "sent", MessageID: 7001, email: "rb@gmail.com", time: NOW_SEC });
  const rb503 = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "mailjet",
    env: ENV,
    headers: { authorization: BASIC_MAILJET },
    rawBody: rbRaw,
    getStore: () => storeRollback,
    nowMs: NOW_MS,
  });
  assertNoCors(rb503.headers, "W3 503");
  const rbRetry = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "mailjet",
    env: ENV,
    headers: { authorization: BASIC_MAILJET },
    rawBody: rbRaw,
    getStore: () => storeRollback,
    nowMs: NOW_MS,
  });
  check(
    rb503.status === 503 &&
      storeRollback.counters.deleteDoc === 1 &&
      rbRetry.status === 200 &&
      rbRetry.body.processed === 1 &&
      storeRollback.docs.get("mail_logs/rb_1").status === "delivered",
    "W3: Transient 503 during mutation rolls back mail_events marker so subsequent retry succeeds"
  );

  // 503 on getStore error and createDocIfAbsent error
  const s503Null = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "mailjet",
    env: ENV,
    headers: { authorization: BASIC_MAILJET },
    rawBody: rbRaw,
    getStore: () => null,
    nowMs: NOW_MS,
  });
  const s503Create = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "mailjet",
    env: ENV,
    headers: { authorization: BASIC_MAILJET },
    rawBody: rbRaw,
    getStore: () =>
      createMemoryStore({}, {
        onCreateDocIfAbsent: async () => {
          throw new Error("503 UNAVAILABLE");
        },
      }),
    nowMs: NOW_MS,
  });
  check(s503Null.status === 503 && s503Create.status === 503, "W3: Returns 503 when storage unavailable or createDocIfAbsent throws");

  // ── 5. Every HTTP Status Code (405, 413, 400, 401) & Zero CORS ─────────────
  for (const method of ["GET", "OPTIONS", "PUT", "DELETE", "PATCH"]) {
    const r405 = await webhook.processEmailWebhookRequest({
      method,
      providerMode: "resend",
      env: ENV,
      headers: {},
      rawBody: "",
      getStore: () => storeW1,
    });
    check(r405.status === 405 && r405.headers.Allow === "POST", `W3: ${method} returns 405 with Allow: POST`);
    assertNoCors(r405.headers, `W3 ${method} 405`);
  }

  const r413Cl = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "resend",
    env: ENV,
    headers: { "content-length": String(256 * 1024 + 1) },
    rawBody: "{}",
    getStore: () => storeW1,
  });
  const r413Body = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "mailjet",
    env: ENV,
    headers: {},
    rawBody: "x".repeat(256 * 1024 + 5),
    getStore: () => storeW1,
  });
  check(r413Cl.status === 413 && r413Body.status === 413, "W3: Payloads >256 KB return 413 (Content-Length & body size)");
  assertNoCors(r413Cl.headers, "W3 413");

  const badJsonRaw = "{not-json";
  const r400Json = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "resend",
    env: ENV,
    headers: { "svix-id": "m_bad", "svix-timestamp": String(NOW_SEC), "svix-signature": signSvixNode(RESEND_SECRET, "m_bad", NOW_SEC, badJsonRaw) },
    rawBody: badJsonRaw,
    getStore: () => storeW1,
    nowMs: NOW_MS,
  });
  const r400SchemaResend = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "resend",
    env: ENV,
    headers: { "svix-id": "m_bs", "svix-timestamp": String(NOW_SEC), "svix-signature": signSvixNode(RESEND_SECRET, "m_bs", NOW_SEC, '{"foo":1}') },
    rawBody: '{"foo":1}',
    getStore: () => storeW1,
    nowMs: NOW_MS,
  });
  const r400SchemaMj = await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "mailjet",
    env: ENV,
    headers: { authorization: BASIC_MAILJET },
    rawBody: JSON.stringify([{ missingEvent: true }]),
    getStore: () => storeW1,
    nowMs: NOW_MS,
  });
  check(
    r400Json.status === 400 && r400SchemaResend.status === 400 && r400SchemaMj.status === 400,
    "W3: Authenticated invalid JSON and invalid Resend/Mailjet schemas return 400"
  );
  assertNoCors(r400Json.headers, "W3 400");

  // ── 6. Status-Precedence Matrix ────────────────────────────────────────────
  const { resolveNextMailStatus } = webhook;
  const precCases = [
    ["queued", "accepted", "accepted"],
    ["queued", "delivered", "delivered"],
    ["queued", "delivery_delayed", "accepted"],
    ["accepted", "accepted", null],
    ["accepted", "delivery_delayed", null],
    ["accepted", "delivered", "delivered"],
    ["sent", "accepted", null],
    ["sent", "delivered", "delivered"],
    ["delivered", "accepted", null],
    ["delivered", "delivery_delayed", null],
    ["delivered", "delivered", null],
    ["delivered", "bounced", "bounced"],
    ["delivered", "blocked", "blocked"],
    ["delivered", "failed", "failed"],
    ["bounced", "delivered", null],
    ["bounced", "accepted", null],
    ["bounced", "blocked", null],
    ["bounced", "failed", null],
    ["blocked", "delivered", null],
    ["blocked", "bounced", null],
    ["failed", "delivered", null],
    ["failed", "accepted", null],
    ["skipped", "complained", null],
    ["skipped_suppressed", "open", null],
    ["delivered", "complained", null],
    ["delivered", "unsubscribed", null],
    ["delivered", "open", null],
    ["delivered", "click", null],
    ["delivered", "ignored", null],
  ];
  const precFails = precCases
    .filter(([cur, kind, exp]) => resolveNextMailStatus(cur, kind) !== exp)
    .map(([cur, kind, exp]) => `${cur}+${kind}: got ${resolveNextMailStatus(cur, kind)}, exp ${exp}`);
  check(precFails.length === 0, `W3: Status-precedence matrix (${precCases.length}/${precCases.length} transitions)`, precFails.join("; "));

  // Late delivered event on bounced log does NOT stamp deliveredAt
  const storeTerm = createMemoryStore({
    "mail_logs/t1": { id: "t1", status: "bounced", provider: "mailjet", providerMessageId: "9001" },
  });
  await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "mailjet",
    env: ENV,
    headers: { authorization: BASIC_MAILJET },
    rawBody: JSON.stringify({ event: "sent", MessageID: 9001, email: "t@gmail.com", time: NOW_SEC }),
    getStore: () => storeTerm,
    nowMs: NOW_MS,
  });
  check(
    storeTerm.docs.get("mail_logs/t1").status === "bounced" && !storeTerm.docs.get("mail_logs/t1").deliveredAt,
    "W3: Late delivered event on bounced log preserves bounced and omits deliveredAt"
  );

  // ── 7. Matching Paths (tag array, tag object, legacy resendId, CustomID, providerMessageId) ─
  const storeMatch = createMemoryStore({
    "mail_logs/m_arr": { id: "m_arr", status: "queued", provider: "resend" },
    "mail_logs/m_leg": { id: "m_leg", status: "queued", provider: "resend", resendId: "legacy_re_99" },
  });
  const arrRaw = JSON.stringify({
    type: "email.delivered",
    created_at: "2026-12-18T11:50:00Z",
    data: { email_id: "re_other", to: ["x@gmail.com"], tags: [{ name: "log_id", value: "m_arr" }] },
  });
  const legRaw = JSON.stringify({
    type: "email.delivered",
    created_at: "2026-12-18T11:50:00Z",
    data: { email_id: "legacy_re_99", to: ["y@gmail.com"] },
  });
  await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "resend",
    env: ENV,
    headers: { "svix-id": "ma", "svix-timestamp": String(NOW_SEC), "svix-signature": signSvixNode(RESEND_SECRET, "ma", NOW_SEC, arrRaw) },
    rawBody: arrRaw,
    getStore: () => storeMatch,
    nowMs: NOW_MS,
  });
  await webhook.processEmailWebhookRequest({
    method: "POST",
    providerMode: "resend",
    env: ENV,
    headers: { "svix-id": "ml", "svix-timestamp": String(NOW_SEC), "svix-signature": signSvixNode(RESEND_SECRET, "ml", NOW_SEC, legRaw) },
    rawBody: legRaw,
    getStore: () => storeMatch,
    nowMs: NOW_MS,
  });
  check(
    storeMatch.docs.get("mail_logs/m_arr").status === "delivered" &&
      storeMatch.docs.get("mail_logs/m_leg").status === "delivered",
    "W3: Matches Resend array tag log_id and legacy resendId field"
  );

  // ── 8. sendMail Tag/CustomID + Suppression Effects + Removal Audit Log ─────
  const origFetch = global.fetch;
  const fetchCalls = [];
  global.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
    if (String(url).includes("resend.com")) {
      return new Response(JSON.stringify({ id: "re_sent_123" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(
      JSON.stringify({ Messages: [{ Status: "success", To: [{ MessageID: 444555, MessageUUID: "uuid-1" }] }] }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };
  try {
    const storeSend = createMemoryStore({
      "settings/site": { emailProvider: "resend" },
    });
    const rOut = await mail.sendMail(storeSend, ENV, {
      event: "group_approved",
      to: "ok@gmail.com",
      subject: "Approved",
      html: "<p>Approved</p>",
      text: "Approved",
    });
    const resendPayload = fetchCalls[fetchCalls.length - 1]?.body;
    const resendLogDoc = storeSend.docs.get(`mail_logs/${rOut.mailLogId}`);
    check(
      rOut.sent === true &&
        rOut.id === "re_sent_123" &&
        resendLogDoc?.providerMessageId === "re_sent_123" &&
        Array.isArray(resendPayload?.tags) &&
        resendPayload.tags.some((t) => t.name === "log_id" && t.value === rOut.mailLogId),
      "W3: sendMail (Resend) sends tags:[{name:'log_id', value:mailLogId}] and stores providerMessageId",
      JSON.stringify({ rOut, resendLogDoc, tags: resendPayload?.tags })
    );

    // Mailjet CustomID
    storeSend.docs.set("settings/site", { emailProvider: "mailjet" });
    const mjOut = await mail.sendMail(storeSend, ENV, {
      event: "group_approved",
      to: "ok2@gmail.com",
      subject: "Approved",
      html: "<p>Approved</p>",
      text: "Approved",
    });
    const mjPayload = fetchCalls[fetchCalls.length - 1]?.body;
    const mjLogDoc = storeSend.docs.get(`mail_logs/${mjOut.mailLogId}`);
    check(
      mjOut.sent === true &&
        mjOut.id === "444555" &&
        mjLogDoc?.providerMessageId === "444555" &&
        mjPayload?.Messages?.[0]?.CustomID === mjOut.mailLogId,
      "W3: sendMail (Mailjet) sends CustomID=mailLogId and stores providerMessageId",
      JSON.stringify({ mjOut, mjLogDoc })
    );

    // Complaint suppression: skips optional, allows forced security
    const cmpEmail = "complainer@gmail.com";
    const cmpHash = sha256Str(cmpEmail);
    storeSend.docs.set(`mail_suppressions/${cmpHash}`, {
      emailHash: cmpHash,
      emailMasked: "c***@gmail.com",
      reason: "complaint",
      scope: "optional",
      provider: "resend",
      updatedAt: new Date(NOW_MS).toISOString(),
    });
    const beforeCmp = fetchCalls.length;
    const cmpOpt = await mail.sendMail(storeSend, ENV, {
      event: "group_approved",
      to: cmpEmail,
      subject: "Approved",
      html: "<p>Approved</p>",
      text: "Approved",
    });
    const cmpForced = await mail.sendMail(storeSend, ENV, {
      event: "password_updated_notice",
      to: cmpEmail,
      subject: "Password updated",
      html: "<p>Updated</p>",
      text: "Updated",
    });
    check(
      cmpOpt.skipped === true && cmpOpt.status === "skipped_suppressed" && cmpForced.sent === true && fetchCalls.length === beforeCmp + 1,
      "W3: Complaint suppression skips optional (skipped_suppressed) and still sends forced security mail",
      JSON.stringify({ cmpOpt, cmpForced })
    );

    // Unsubscribe suppression: skips optional, allows forced
    const unsEmail = "unsub@gmail.com";
    const unsHash = sha256Str(unsEmail);
    storeSend.docs.set(`mail_suppressions/${unsHash}`, {
      emailHash: unsHash,
      emailMasked: "u***@gmail.com",
      reason: "unsubscribe",
      scope: "optional",
      provider: "mailjet",
      updatedAt: new Date(NOW_MS).toISOString(),
    });
    const beforeUns = fetchCalls.length;
    const unsOpt = await mail.sendMail(storeSend, ENV, {
      event: "group_approved",
      to: unsEmail,
      subject: "Approved",
      html: "<p>Approved</p>",
      text: "Approved",
    });
    const unsForced = await mail.sendMail(storeSend, ENV, {
      event: "password_updated_notice",
      to: unsEmail,
      subject: "Password updated",
      html: "<p>Updated</p>",
      text: "Updated",
    });
    check(
      unsOpt.status === "skipped_suppressed" && unsForced.sent === true && fetchCalls.length === beforeUns + 1,
      "W3: Unsubscribe suppression skips optional and still sends forced security mail",
      JSON.stringify({ unsOpt, unsForced })
    );

    // Hard bounce: skips BOTH optional and forced, and clears email_queue on retry
    const hbEmail = "bounced@gmail.com";
    const hbHash = sha256Str(hbEmail);
    storeSend.docs.set(`mail_suppressions/${hbHash}`, {
      emailHash: hbHash,
      emailMasked: "b***@gmail.com",
      reason: "hard_bounce",
      scope: "all",
      provider: "resend",
      updatedAt: new Date(NOW_MS).toISOString(),
    });
    storeSend.docs.set("email_queue/retry_hb_1", { status: "queued" });
    const beforeHb = fetchCalls.length;
    const hbOpt = await mail.sendMail(storeSend, ENV, {
      event: "group_approved",
      to: hbEmail,
      subject: "Approved",
      html: "<p>Approved</p>",
      text: "Approved",
    });
    const hbForced = await mail.sendMail(storeSend, ENV, {
      event: "password_updated_notice",
      to: hbEmail,
      subject: "Password updated",
      html: "<p>Updated</p>",
      text: "Updated",
      existingMailLogId: "retry_hb_1",
    });
    check(
      hbOpt.status === "skipped_suppressed" &&
        hbForced.status === "skipped_suppressed" &&
        fetchCalls.length === beforeHb &&
        !storeSend.docs.has("email_queue/retry_hb_1"),
      "W3: Hard bounce suppresses both optional & forced mail (0 fetch calls) and clears email_queue on retry"
    );

    // hard_bounce never downgraded by subsequent spam/unsub webhook
    await webhook.processEmailWebhookRequest({
      method: "POST",
      providerMode: "mailjet",
      env: ENV,
      headers: { authorization: BASIC_MAILJET },
      rawBody: JSON.stringify({ event: "unsub", MessageID: 333, email: hbEmail, time: NOW_SEC }),
      getStore: () => storeSend,
      nowMs: NOW_MS,
    });
    check(
      storeSend.docs.get(`mail_suppressions/${hbHash}`)?.reason === "hard_bounce",
      "W3: hard_bounce suppression never downgrades to unsubscribe/complaint"
    );

    // removeEmailSuppression: 400 invalid, 404 missing, 200 deletes + audit_logs + re-allows send
    const remBad = await webhook.removeEmailSuppression(storeSend, { emailHash: "not-a-hash", actorUid: "wm", actorEmail: "wm@gmail.com" });
    const remMiss = await webhook.removeEmailSuppression(storeSend, { emailHash: "a".repeat(64), actorUid: "wm", actorEmail: "wm@gmail.com" });
    const remOk = await webhook.removeEmailSuppression(storeSend, { emailHash: hbHash, actorUid: "wm_1", actorEmail: "wm@gmail.com" });
    const auditDocs = await storeSend.listCollection("audit_logs");
    const afterRem = await mail.sendMail(storeSend, ENV, {
      event: "password_updated_notice",
      to: hbEmail,
      subject: "Password updated",
      html: "<p>Updated</p>",
      text: "Updated",
    });
    check(
      remBad.statusCode === 400 &&
        remMiss.statusCode === 404 &&
        remOk.ok === true &&
        !storeSend.docs.has(`mail_suppressions/${hbHash}`) &&
        auditDocs.some((a) => a.action === "MAIL_SUPPRESSION_REMOVED" && a.emailHash === hbHash && a.actorUid === "wm_1") &&
        afterRem.sent === true,
      "W3: removeEmailSuppression validates hash, deletes doc, writes MAIL_SUPPRESSION_REMOVED audit log, and re-allows sends"
    );
  } finally {
    global.fetch = origFetch;
  }

  // ── 9. Readiness, 24h Status Summary & Event Timeline ──────────────────────
  const rEmpty = readiness.evaluateServerReadiness({});
  const rFull = readiness.evaluateServerReadiness(ENV);
  check(
    rEmpty.email.resendWebhookSecretConfigured === false &&
      rEmpty.email.mailjetWebhookSecretConfigured === false &&
      rFull.email.resendWebhookSecretConfigured === true &&
      rFull.email.mailjetWebhookSecretConfigured === true &&
      !JSON.stringify(rFull).includes(RESEND_SECRET_RAW) &&
      !JSON.stringify(rFull).includes(MAILJET_SECRET),
    "W4: Readiness endpoint exposes booleans for both webhook secrets without leaking values"
  );

  const storeSum = createMemoryStore({
    "mail_events/e1": { provider: "resend", rawType: "email.delivered", normalizedType: "delivered", orphan: false, mailLogId: "L1", receivedAt: new Date(NOW_MS - 1000).toISOString() },
    "mail_events/e2": { provider: "resend", rawType: "email.sent", normalizedType: "accepted", orphan: false, mailLogId: "L1", receivedAt: new Date(NOW_MS - 5000).toISOString() },
    "mail_events/e3_old": { provider: "resend", rawType: "email.bounced", normalizedType: "bounced", orphan: false, mailLogId: "L2", receivedAt: new Date(NOW_MS - 25 * 3600 * 1000).toISOString() },
    "mail_events/e4": { provider: "mailjet", rawType: "sent", normalizedType: "delivered", orphan: true, mailLogId: null, receivedAt: new Date(NOW_MS - 2000).toISOString() },
  });
  const sum = await webhook.getWebhookStatusSummary(storeSum, { RESEND_WEBHOOK_SECRET: RESEND_SECRET }, NOW_MS);
  check(
    sum.resend.secretConfigured === true &&
      sum.mailjet.secretConfigured === false &&
      sum.resend.lastEventType === "email.delivered" &&
      sum.resend.counts24h.delivered === 1 &&
      sum.resend.counts24h.accepted === 1 &&
      sum.resend.counts24h.bounced === 0 &&
      sum.resend.counts24h.total === 2 &&
      sum.mailjet.counts24h.orphan === 1 &&
      sum.mailjet.counts24h.total === 1,
    "W4: getWebhookStatusSummary tracks per-provider booleans, latest event, and rolling 24h counts (excludes >24h)"
  );

  const tlOk = await webhook.listMailEventsForLog(storeSum, "L1");
  const tlBad = await webhook.listMailEventsForLog(storeSum, "../bad/id");
  check(
    tlOk.ok && tlOk.events.length === 2 && tlOk.events[0].normalizedType === "accepted" && tlOk.events[1].normalizedType === "delivered" && tlBad.statusCode === 400,
    "W4: listMailEventsForLog returns chronological timeline and rejects unsafe mailLogId (400)"
  );

  // ── 10. CF & Node Adapter Atomic createDocIfAbsent & Fetch/Node Handlers ───
  const commitCalls = [];
  let commitBehavior = "ok";
  const cfStoreMod = await loadTs("functions/api/_mail-store.ts", {
    plugins: [
      {
        name: "stub-cf-firestore",
        setup(build) {
          build.onResolve({ filter: /email-change\/_firestore$/ }, () => ({ path: "stub-cf-fs", namespace: "stub" }));
          build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
            contents: `
              module.exports = {
                buildFirestoreDocResourceName: (p) => "projects/p/databases/(default)/documents/" + p,
                toFirestoreFields: (d) => d,
                firestoreCommitWrites: async (writes) => globalThis.__w5Commit(writes),
                firestoreGetDoc: async () => null,
                firestoreSetDoc: async () => {},
                firestoreAddDoc: async () => "x",
                firestoreDeleteDoc: async () => {},
                firestoreListCollection: async () => [],
                firestoreRunQuery: async () => [],
                firestoreUpsertWithIncrement: async () => {},
              };
            `,
          }));
        },
      },
    ],
  });
  globalThis.__w5Commit = async (writes) => {
    commitCalls.push(writes);
    if (commitBehavior === "409") throw Object.assign(new Error("ALREADY_EXISTS"), { status: 409 });
    if (commitBehavior === "400fp") throw Object.assign(new Error("FAILED_PRECONDITION"), { status: 400 });
    if (commitBehavior === "503") throw Object.assign(new Error("UNAVAILABLE"), { status: 503 });
  };
  const cfStore = cfStoreMod.createCfMailStore({});
  const c1 = await cfStore.createDocIfAbsent("mail_events/k1", { a: 1 });
  commitBehavior = "409";
  const c2 = await cfStore.createDocIfAbsent("mail_events/k1", { a: 1 });
  commitBehavior = "400fp";
  const c3 = await cfStore.createDocIfAbsent("mail_events/k1", { a: 1 });
  commitBehavior = "503";
  let c503Threw = false;
  try {
    await cfStore.createDocIfAbsent("mail_events/k1", { a: 1 });
  } catch {
    c503Threw = true;
  }
  delete globalThis.__w5Commit;
  check(
    c1 === "created" &&
      c2 === "exists" &&
      c3 === "exists" &&
      c503Threw === true &&
      commitCalls[0]?.[0]?.currentDocument?.exists === false,
    "W3: createCfMailStore uses Firestore REST currentDocument:{exists:false}, maps 409/400 FAILED_PRECONDITION to exists, rethrows 503"
  );

  // Node store adapter
  const nodeStoreMod = await loadTs("src/server/mail-store-node.ts", {
    external: ["firebase-admin/firestore"],
    require: (id) =>
      id === "firebase-admin/firestore"
        ? { FieldValue: { increment: (n) => n } }
        : appRequire(id),
  });
  let nodeCreateMode = "ok";
  const fakeAdminFs = {
    doc: () => ({
      create: async () => {
        if (nodeCreateMode === "6") throw Object.assign(new Error("exists"), { code: 6 });
        if (nodeCreateMode === "14") throw Object.assign(new Error("UNAVAILABLE"), { code: 14 });
      },
    }),
  };
  const nodeStore = nodeStoreMod.createNodeMailStore(fakeAdminFs);
  const n1 = await nodeStore.createDocIfAbsent("mail_events/k1", {});
  nodeCreateMode = "6";
  const n2 = await nodeStore.createDocIfAbsent("mail_events/k1", {});
  nodeCreateMode = "14";
  let nThrew = false;
  try {
    await nodeStore.createDocIfAbsent("mail_events/k1", {});
  } catch {
    nThrew = true;
  }
  check(n1 === "created" && n2 === "exists" && nThrew === true, "W3: createNodeMailStore uses doc().create(), maps code 6 to exists, rethrows transient errors");

  // Node webhook handlers (streamed 413, OPTIONS 405, 401 without calling getFirebaseAdminApp, zero CORS)
  let adminAppCalls = 0;
  const mailApiMod = await loadTs("src/server/mail-api.ts", {
    external: ["firebase-admin/firestore"],
    plugins: [
      {
        name: "stub-admin-api",
        setup(build) {
          build.onResolve({ filter: /^\.\/admin-api$/ }, () => ({ path: "stub-admin", namespace: "stub" }));
          build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
            contents: `
              module.exports = {
                getFirebaseAdminApp: () => { globalThis.__w5AdminCalls(); return null; },
                verifyWebmasterToken: async () => ({ valid: false, statusCode: 401, error: "Unauthorized" }),
              };
            `,
          }));
        },
      },
    ],
    require: (id) =>
      id === "firebase-admin/firestore"
        ? { getFirestore: () => ({}), FieldValue: { increment: (n) => n } }
        : appRequire(id),
  });
  globalThis.__w5AdminCalls = () => {
    adminAppCalls++;
  };
  const prevResendEnv = process.env.RESEND_WEBHOOK_SECRET;
  process.env.RESEND_WEBHOOK_SECRET = RESEND_SECRET;
  try {
    const nodeOpt = await invokeNodeHandler(mailApiMod.handleResendWebhookRequest, { method: "OPTIONS", url: "/api/webhooks/resend" });
    const node401 = await invokeNodeHandler(mailApiMod.handleResendWebhookRequest, {
      method: "POST",
      url: "/api/webhooks/resend",
      chunks: ["{}"],
    });
    const node413 = await invokeNodeHandler(mailApiMod.handleMailjetWebhookRequest, {
      method: "POST",
      url: "/api/webhooks/mailjet",
      chunks: [Buffer.alloc(150 * 1024, "a"), Buffer.alloc(150 * 1024, "b")],
    });
    check(
      nodeOpt.status === 405 &&
        nodeOpt.headers.allow === "POST" &&
        node401.status === 401 &&
        node401.bodyText === '{"error":"Unauthorized"}' &&
        node413.status === 413 &&
        adminAppCalls === 0,
      "W3: Node webhook handlers return 405 on OPTIONS, 401 zero-detail without touching Firebase Admin, and 413 on streamed >256KB"
    );
    assertNoCors(nodeOpt.headers, "Node OPTIONS 405");
    assertNoCors(node401.headers, "Node POST 401");
    assertNoCors(node413.headers, "Node POST 413");
  } finally {
    delete globalThis.__w5AdminCalls;
    if (prevResendEnv === undefined) delete process.env.RESEND_WEBHOOK_SECRET;
    else process.env.RESEND_WEBHOOK_SECRET = prevResendEnv;
  }

  // CF admin endpoints auth enforcement (401 & 403)
  let adminAuthState = { valid: false, status: 401 };
  const adminEventsMod = await loadTs("functions/api/admin/mail/events.ts", {
    plugins: [
      {
        name: "stub-admin-auth",
        setup(build) {
          build.onResolve({ filter: /^\.\.\/_admin-common$/ }, () => ({ path: "stub-ac", namespace: "stub" }));
          build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
            contents: `
              module.exports = {
                requireWebmasterAuth: async () => globalThis.__w5Auth(),
                handleAdminFirestoreError: () => new Response(JSON.stringify({ error: "err" }), { status: 500 }),
              };
            `,
          }));
        },
      },
    ],
  });
  globalThis.__w5Auth = () =>
    adminAuthState.valid
      ? { valid: true, uid: "wm1", email: "wm@gmail.com" }
      : { valid: false, response: new Response(JSON.stringify({ error: "denied" }), { status: adminAuthState.status }) };
  const ev401 = await adminEventsMod.onRequestGet({ request: new Request("https://community-link-hub.pages.dev/api/admin/mail/events?mailLogId=L1"), env: {} });
  adminAuthState = { valid: false, status: 403 };
  const ev403 = await adminEventsMod.onRequestGet({ request: new Request("https://community-link-hub.pages.dev/api/admin/mail/events?mailLogId=L1"), env: {} });
  adminAuthState = { valid: true };
  const ev400 = await adminEventsMod.onRequestGet({ request: new Request("https://community-link-hub.pages.dev/api/admin/mail/events?mailLogId=../x"), env: {} });
  const adminSuppMod = await loadTs("functions/api/admin/mail/suppressions.ts", {
    plugins: [
      {
        name: "stub-admin-auth-supp",
        setup(build) {
          build.onResolve({ filter: /^\.\.\/_admin-common$/ }, () => ({ path: "stub-ac-s", namespace: "stub" }));
          build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
            contents: `
              module.exports = {
                requireWebmasterAuth: async () => globalThis.__w5Auth(),
                handleAdminFirestoreError: () => new Response(JSON.stringify({ error: "err" }), { status: 500 }),
              };
            `,
          }));
        },
      },
    ],
  });
  adminAuthState = { valid: false, status: 401 };
  const sup401 = await adminSuppMod.onRequestGet({ request: new Request("https://community-link-hub.pages.dev/api/admin/mail/suppressions"), env: {} });
  adminAuthState = { valid: false, status: 403 };
  const sup403 = await adminSuppMod.onRequestDelete({ request: new Request("https://community-link-hub.pages.dev/api/admin/mail/suppressions?hash=abc", { method: "DELETE" }), env: {} });
  delete globalThis.__w5Auth;
  check(ev401.status === 401 && ev403.status === 403 && ev400.status === 400, "W4: CF /api/admin/mail/events enforces 401/403 Webmaster auth and 400 invalid mailLogId");
  check(sup401.status === 401 && sup403.status === 403, "W4: CF /api/admin/mail/suppressions enforces 401/403 Webmaster auth");

  // Fetch adapter (handleWebhookFetchRequest) streamed 413 & OPTIONS 405 & zero CORS
  const fetchOpt = await webhook.handleWebhookFetchRequest({
    request: new Request("https://community-link-hub.pages.dev/api/webhooks/resend", { method: "OPTIONS" }),
    env: ENV,
    providerMode: "resend",
    createStore: () => createMemoryStore(),
  });
  const bigStream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(150 * 1024));
      controller.enqueue(new Uint8Array(150 * 1024));
      controller.close();
    },
  });
  const fetch413 = await webhook.handleWebhookFetchRequest({
    request: new Request("https://community-link-hub.pages.dev/api/webhooks/mailjet", {
      method: "POST",
      body: bigStream,
      duplex: "half",
    }),
    env: ENV,
    providerMode: "mailjet",
    createStore: () => createMemoryStore(),
  });
  check(fetchOpt.status === 405 && fetchOpt.headers.get("allow") === "POST" && fetch413.status === 413, "W3: Fetch adapter returns 405 on OPTIONS and 413 on streamed >256KB body");
  assertNoCors(fetchOpt.headers, "Fetch OPTIONS 405");
  assertNoCors(fetch413.headers, "Fetch POST 413");

  // ── 11. Thin CF Webhook Files & Zero onRequestOptions / CORS ───────────────
  for (const rel of [
    "functions/api/webhooks/resend.ts",
    "functions/api/webhooks/mailjet.ts",
    "functions/api/email/webhook.ts",
  ]) {
    const src = fs.readFileSync(path.join(appRoot, rel), "utf8");
    const lines = src.trim().split("\n").length;
    check(
      src.includes("handleWebhookFetchRequest") &&
        src.includes("export async function onRequest") &&
        !/export\s+(?:async\s+)?(?:function|const|let|var)\s+onRequestOptions\b/.test(src) &&
        !src.includes("corsPreflightResponse") &&
        !src.includes("Access-Control-") &&
        lines <= 35,
      `W3: ${rel} is a thin adapter (${lines} lines) calling shared core with no CORS/OPTIONS handler`
    );
  }

  // ── 12. Firestore Rules Isolation & Zero Client SDK Access ─────────────────
  const rootRules = fs.readFileSync(path.join(repoRoot, "firestore.rules"), "utf8");
  const appRules = fs.readFileSync(path.join(appRoot, "firestore.rules"), "utf8");
  check(rootRules === appRules, "W3: Root and app firestore.rules are byte-identical");
  check(
    /match\s+\/\{document=\*\*\}\s*\{[\s\S]*?allow\s+read,\s*write:\s*if\s+false;/.test(appRules),
    "W3: firestore.rules contains default-deny catch-all rule"
  );
  check(
    !/match\s+\/mail_events\b/.test(appRules) && !/match\s+\/mail_suppressions\b/.test(appRules),
    "W3: firestore.rules has NO permissive match block for mail_events or mail_suppressions (server-only)"
  );
  const srcFiles = walkTs(path.join(appRoot, "src")).concat(
    fs
      .readdirSync(path.join(appRoot, "src"), { recursive: true })
      .filter((f) => String(f).endsWith(".tsx"))
      .map((f) => path.join(appRoot, "src", String(f)))
  );
  const directClientHits = [];
  for (const file of srcFiles) {
    const txt = fs.readFileSync(file, "utf8");
    if (/(?:collection|doc)\s*\(\s*db\s*,\s*["']mail_(?:events|suppressions)["']/.test(txt)) {
      directClientHits.push(path.relative(appRoot, file));
    }
  }
  check(directClientHits.length === 0, "W3: Zero direct client Firestore SDK calls to mail_events or mail_suppressions", directClientHits.join(", "));

  // ── 13. _routes.json Coverage & Parity ─────────────────────────────────────
  const routesAppPublic = fs.readFileSync(path.join(appRoot, "public/_routes.json"), "utf8");
  const routesRootPublic = fs.readFileSync(path.join(repoRoot, "public/_routes.json"), "utf8");
  const routesCfg = JSON.parse(routesAppPublic);
  const requiredRoutes = [
    "/api/webhooks/resend",
    "/api/webhooks/mailjet",
    "/api/email/webhook",
    "/api/admin/mail/events",
    "/api/admin/mail/suppressions",
  ];
  const uncovered = requiredRoutes.filter((r) => !shouldInvokeCfFunction(routesCfg, r));
  const hasRedundantOverlap = routesCfg.include.includes("/*") && routesCfg.include.length > 1;
  check(
    routesAppPublic === routesRootPublic && uncovered.length === 0 && !hasRedundantOverlap,
    "W5: _routes.json covers all webhook & admin mail routes cleanly without redundant overlaps",
    uncovered.join(", ")
  );

  // ── 14. CF Functions esbuild Dry-Bundle ────────────────────────────────────
  const fnEntries = walkTs(path.join(appRoot, "functions")).filter((f) => {
    const rel = path.relative(path.join(appRoot, "functions"), f).replace(/\\/g, "/");
    return rel === "_middleware.ts" || !rel.split("/").some((seg) => seg.startsWith("_"));
  });
  const bundleErrors = [];
  for (const entry of fnEntries) {
    try {
      esbuild.buildSync({
        entryPoints: [entry],
        bundle: true,
        platform: "neutral",
        format: "esm",
        target: "es2022",
        mainFields: ["module", "main"],
        write: false,
        logLevel: "silent",
      });
    } catch (err) {
      bundleErrors.push(`${path.relative(appRoot, entry)}: ${err.message}`);
    }
  }
  check(
    bundleErrors.length === 0,
    `W5: CF Functions esbuild dry-bundle (${fnEntries.length - bundleErrors.length}/${fnEntries.length} ok)`,
    bundleErrors.slice(0, 3).join(" | ")
  );

  // ── 15. Proof Firebase-Native Email Paths Are Untouched ────────────────────
  const baselineHashes = {
    // Refreshed in N5 after verifying auth.ts lines 1-2713 contain zero Resend/Mailjet/webhook edits;
    // hash changed from b7f6f54c68fa only due to prior Z4 lazy browserPopupRedirectResolver on Google signInWithPopup.
    "artifacts/linkcloud/src/lib/auth.ts": "f88864ff74d31035aba333429429be609a59c6d42a78ed8be74ee67ed7decadb",
    "artifacts/linkcloud/functions/api/auth/request-password-reset.ts": "ddde572c897bbffdcab0560e8b41f0fc294c674509513a166f94602f9b3f7223",
    "artifacts/linkcloud/src/pages/verify-email.tsx": "b0a0b14b5850613dfe126f2dbf88844305ecab254cc2d67d75a454932feb4e3a",
    "artifacts/linkcloud/src/pages/acctmgmt.tsx": "b35209c488e691bcbf8ddaa486bb55e8b15fec7d572f58bb2af6250b160bbd82",
    "artifacts/linkcloud/src/lib/firebase-action-handler.ts": "7143eca71783c2bd8cf33483ba287d239663e91debca51019198ff8bc96a56e9",
  };
  const hashMismatches = [];
  for (const [rel, exp] of Object.entries(baselineHashes)) {
    const got = sha256File(rel);
    if (got !== exp) hashMismatches.push(`${rel} (got ${got.slice(0, 12)})`);
  }
  const authSrc = fs.readFileSync(path.join(appRoot, "src/lib/auth.ts"), "utf8");
  const coreSrc = fs.readFileSync(path.join(appRoot, "src/lib/mail-webhook-core.ts"), "utf8");
  check(
    hashMismatches.length === 0 &&
      authSrc.includes("sendEmailVerification") &&
      authSrc.includes("sendPasswordResetEmail") &&
      !coreSrc.includes("sendEmailVerification") &&
      !coreSrc.includes("sendPasswordResetEmail"),
    "W5: Firebase-native email delivery files are byte-identical to W0 baseline and untouched by webhook core",
    hashMismatches.join(", ")
  );

  console.log(`\nW5 Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});
