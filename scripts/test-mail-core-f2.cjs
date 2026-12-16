#!/usr/bin/env node
/**
 * Phase F2: Offline Unified Mail Core Verification Suite
 * Exercises src/lib/mail-core.ts with an in-memory MailStoreAdapter and mocked fetch.
 */
const path = require("path");
const { createRequire } = require("module");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");
const appRequire = createRequire(path.join(appRoot, "package.json"));
const esbuild = appRequire("esbuild");

function loadTs(relPath) {
  const out = esbuild.buildSync({
    entryPoints: [path.join(appRoot, relPath)],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    logLevel: "silent",
  });
  const mod = { exports: {} };
  const fn = new Function("require", "module", "exports", out.outputFiles[0].text);
  fn(appRequire, mod, mod.exports);
  return mod.exports;
}

function createMemoryStore(initial = {}) {
  const docs = new Map(Object.entries(initial).map(([k, v]) => [k, { ...v }]));
  let seq = 0;
  return {
    docs,
    async getDoc(p) {
      return docs.has(p) ? { ...docs.get(p) } : null;
    },
    async setDoc(p, data, merge = true) {
      const prev = merge && docs.has(p) ? docs.get(p) : {};
      docs.set(p, { ...prev, ...data });
    },
    async addDoc(col, data) {
      const id = `mem_${++seq}`;
      docs.set(`${col}/${id}`, { ...data });
      return id;
    },
    async deleteDoc(p) {
      docs.delete(p);
    },
    async listCollection(col, maxDocs = 100) {
      const prefix = `${col}/`;
      const out = [];
      for (const [k, v] of docs.entries()) {
        if (k.startsWith(prefix) && !k.slice(prefix.length).includes("/")) {
          out.push({ id: k.slice(prefix.length), ...v });
          if (out.length >= maxDocs) break;
        }
      }
      return out;
    },
    async runQueryField(col, field, op, val, maxDocs = 100) {
      const all = await this.listCollection(col, 500);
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

async function main() {
  console.log("=== F2 MAIL CORE VERIFICATION ===");
  const mail = loadTs("src/lib/mail-core.ts");

  // 1. Canonical retry/quota constants
  check(
    mail.EMAIL_RETRY_MIN_DELAY_MS === 15 * 60 * 1000 &&
      mail.EMAIL_MAX_ATTEMPTS === 3 &&
      mail.WEBMASTER_TEST_EMAIL_DAILY_LIMIT === 3,
    "Retry delay (15m), max attempts (3), and webmaster daily test cap (3) match policy"
  );

  // 2. Provider configuration checks
  check(
    mail.isProviderConfigured("off", {}) === false &&
      mail.isProviderConfigured("resend", { RESEND_API_KEY: "re_test" }) === true &&
      mail.isProviderConfigured("mailjet", {
        MAILJET_API_KEY: "k",
        MAILJET_API_SECRET: "s",
        MAILJET_FROM_EMAIL: "noreply@example.com",
      }) === true &&
      mail.isProviderConfigured("mailjet", { MAILJET_API_KEY: "k", MAILJET_API_SECRET: "s" }) === false &&
      mail.isProviderConfigured("mailjet", { MAILJET_API_KEY: "k" }) === false,
    "isProviderConfigured accurately checks Resend and Mailjet credentials (incl. Mailjet sender email)"
  );

  const origFetch = global.fetch;
  try {
    // 3. Provider = off skips without HTTP call
    let calls = [];
    global.fetch = async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response("{}", { status: 200 });
    };
    const offStore = createMemoryStore({ "settings/site": { emailProvider: "off" } });
    const offRes = await mail.sendMail(offStore, { RESEND_API_KEY: "re_test" }, {
      event: "registration_welcome",
      to: "user@gmail.com",
      subject: "Welcome",
      html: "<p>Hi</p>",
      text: "Hi",
      isForced: true,
    });
    check(offRes.skipped === true && calls.length === 0, "emailProvider='off' skips delivery with zero HTTP calls");

    // 4. Resend 500 does NOT fall back to Mailjet even when Mailjet keys exist
    calls = [];
    global.fetch = async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ message: "server error" }), { status: 500 });
    };
    const rsStore = createMemoryStore({ "settings/site": { emailProvider: "resend" } });
    const rsRes = await mail.sendMail(
      rsStore,
      {
        RESEND_API_KEY: "re_test",
        RESEND_FROM_EMAIL: "LinkCloud <noreply@example.com>",
        MAILJET_API_KEY: "mj_key",
        MAILJET_API_SECRET: "mj_sec",
      },
      {
        event: "registration_welcome",
        to: "user@gmail.com",
        subject: "Welcome",
        html: "<p>Hi</p>",
        text: "Hi",
        isForced: true,
      }
    );
    check(
      rsRes.sent === false && calls.length === 1 && calls[0].includes("resend.com"),
      "Strict single-provider: Resend 500 never falls back to Mailjet",
      `calls=${JSON.stringify(calls)}`
    );

    // 5. Mailjet success sends strictly to api.mailjet.com and records mail_logs + emailQuota
    calls = [];
    global.fetch = async (url) => {
      calls.push(String(url));
      return new Response(
        JSON.stringify({ Messages: [{ Status: "success", To: [{ MessageUUID: "uuid-1", MessageID: 123 }] }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };
    const mjStore = createMemoryStore({ "settings/site": { emailProvider: "mailjet" } });
    const mjEnv = {
      MAILJET_API_KEY: "mj_key",
      MAILJET_API_SECRET: "mj_sec",
      MAILJET_FROM_EMAIL: "noreply@example.com",
      RESEND_API_KEY: "re_test",
    };
    const mjRes = await mail.sendMail(mjStore, mjEnv, {
      event: "email_changed_notice",
      to: "person@gmail.com",
      subject: "Email Changed",
      html: "<p>Changed</p>",
      text: "Changed",
      isForced: true,
      idempotencyKey: "idem-test-1",
    });
    const logs = await mjStore.listCollection("mail_logs");
    const quotas = await mjStore.listCollection("emailQuota");
    check(
      mjRes.sent === true &&
        calls.length === 1 &&
        calls[0].includes("mailjet.com") &&
        logs.length === 1 &&
        !JSON.stringify(logs[0]).includes("person@gmail.com") &&
        quotas.length >= 1,
      "Mailjet send succeeds strictly via api.mailjet.com, masks recipient in mail_logs, and increments emailQuota"
    );

    // 6. Idempotency key prevents duplicate send
    const dupRes = await mail.sendMail(mjStore, mjEnv, {
      event: "email_changed_notice",
      to: "person@gmail.com",
      subject: "Email Changed",
      html: "<p>Changed</p>",
      text: "Changed",
      isForced: true,
      idempotencyKey: "idem-test-1",
    });
    check(
      dupRes.duplicate === true && calls.length === 1,
      "Idempotency key deduplicates repeated sendMail invocation without second HTTP call"
    );

    // 7. Missing API key fails closed cleanly
    calls = [];
    const missStore = createMemoryStore({ "settings/site": { emailProvider: "resend" } });
    const missRes = await mail.sendMail(missStore, {}, {
      event: "registration_welcome",
      to: "user@gmail.com",
      subject: "Hi",
      html: "<p>Hi</p>",
      text: "Hi",
      isForced: true,
    });
    check(missRes.sent === false && calls.length === 0, "Missing provider API key fails closed with zero HTTP calls");

    // 8. Resend success path
    calls = [];
    global.fetch = async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ id: "re_msg_42" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    const rsOkStore = createMemoryStore({ "settings/site": { emailProvider: "resend" } });
    const rsOk = await mail.sendMail(
      rsOkStore,
      { RESEND_API_KEY: "re_live_mock", RESEND_FROM_EMAIL: "LinkCloud <noreply@example.com>" },
      {
        event: "username_recovery",
        to: "member@gmail.com",
        subject: "Your User ID",
        html: "<p>linkcloud101</p>",
        text: "linkcloud101",
        isForced: true,
      }
    );
    check(
      rsOk.sent === true && rsOk.id === "re_msg_42" && calls.length === 1 && calls[0].includes("resend.com"),
      "Resend send succeeds and records provider message ID"
    );
  } finally {
    global.fetch = origFetch;
  }

  console.log(`\nF2 Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
