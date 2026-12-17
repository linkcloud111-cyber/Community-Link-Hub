const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD EMAIL CHANGE WORKFLOW & _FIRESTORE REGRESSION SUITE ===");

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    console.log(`[PASS] ${msg}`);
    passed++;
  } else {
    console.error(`[FAIL] ${msg}`);
    failed++;
  }
}

function generateTestServiceAccount() {
  const { privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  return JSON.stringify({
    project_id: "linkcloud-test-local",
    client_email: "test-sa@linkcloud-test-local.iam.gserviceaccount.com",
    private_key: privateKey,
  });
}

function createFirestoreRestSimulator() {
  const docs = new Map();
  const calls = [];
  let fault = null; // { targetPrefix, status, message, code }
  let resendFault = false;
  let authUpdateFault = null; // { status, text }
  const sentEmails = [];
  const authUsers = new Map([
    ["user_1", { localId: "user_1", email: "olduser@gmail.com", emailVerified: true }],
    ["user_2", { localId: "user_2", email: "other@gmail.com", emailVerified: true }],
  ]);
  const validTokens = new Map([
    ["tok.user.1", "user_1"],
    ["tok.user.2", "user_2"],
  ]);

  function toFsFields(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) {
      if (v === undefined) continue;
      if (v === null) out[k] = { nullValue: null };
      else if (typeof v === "string") out[k] = { stringValue: v };
      else if (typeof v === "boolean") out[k] = { booleanValue: v };
      else if (typeof v === "number") {
        out[k] = Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
      } else if (Array.isArray(v)) {
        out[k] = {
          arrayValue: {
            values: v.map((i) =>
              typeof i === "number"
                ? Number.isInteger(i)
                  ? { integerValue: String(i) }
                  : { doubleValue: i }
                : { stringValue: String(i) }
            ),
          },
        };
      } else if (typeof v === "object") {
        out[k] = { mapValue: { fields: toFsFields(v) } };
      }
    }
    return out;
  }

  function fromFsVal(v) {
    if (!v || typeof v !== "object") return undefined;
    if ("stringValue" in v) return v.stringValue;
    if ("integerValue" in v) return parseInt(v.integerValue, 10);
    if ("doubleValue" in v) return parseFloat(v.doubleValue);
    if ("booleanValue" in v) return v.booleanValue;
    if ("nullValue" in v) return null;
    if ("mapValue" in v) return fromFsFields(v.mapValue.fields);
    if ("arrayValue" in v) return (v.arrayValue.values || []).map(fromFsVal);
    return undefined;
  }

  function fromFsFields(fields) {
    const out = {};
    for (const [k, v] of Object.entries(fields || {})) {
      const val = fromFsVal(v);
      if (val !== undefined) out[k] = val;
    }
    return out;
  }

  const fakeFetch = async (url, init = {}) => {
    const u = String(url);
    const method = (init.method || "GET").toUpperCase();
    calls.push({ url: u, method });

    if (u.startsWith("https://oauth2.googleapis.com/token")) {
      return new Response(JSON.stringify({ access_token: "mock-google-access-token", expires_in: 3600 }), {
        status: 200,
      });
    }

    if (u.startsWith("https://identitytoolkit.googleapis.com/v1/accounts:lookup")) {
      const body = JSON.parse(init.body || "{}");
      const uid = validTokens.get(body.idToken);
      if (!uid) {
        return new Response(JSON.stringify({ error: { message: "INVALID_ID_TOKEN" } }), { status: 400 });
      }
      return new Response(JSON.stringify({ users: [authUsers.get(uid)] }), { status: 200 });
    }

    if (u.startsWith("https://identitytoolkit.googleapis.com/v1/accounts:update")) {
      const body = JSON.parse(init.body || "{}");
      if (authUpdateFault) {
        return new Response(authUpdateFault.text, { status: authUpdateFault.status });
      }
      const cur = authUsers.get(body.localId) || { localId: body.localId };
      authUsers.set(body.localId, { ...cur, email: body.email, emailVerified: true });
      return new Response(JSON.stringify(authUsers.get(body.localId)), { status: 200 });
    }

    if (u.startsWith("https://api.resend.com/emails")) {
      if (resendFault) {
        return new Response(JSON.stringify({ message: "Resend temporary error" }), { status: 500 });
      }
      const payload = JSON.parse(init.body || "{}");
      sentEmails.push(payload);
      return new Response(JSON.stringify({ id: `email_${sentEmails.length}` }), { status: 200 });
    }

    // Firestore REST
    const fsMatch = u.match(/\/databases\/\(default\)\/documents(.*)$/);
    if (!fsMatch) {
      throw new Error(`Unexpected external fetch blocked in test: ${u}`);
    }

    const tail = fsMatch[1];
    if (fault && (!fault.targetPrefix || tail.includes(fault.targetPrefix))) {
      return new Response(fault.message, { status: fault.status });
    }

    if (tail === ":commit") {
      const body = JSON.parse(init.body || "{}");
      for (const w of body.writes || []) {
        if (w.transform) {
          const docPath = w.transform.document.split("/documents/")[1];
          const cur = docs.get(docPath) || {};
          for (const ft of w.transform.fieldTransforms || []) {
            const inc = parseInt(ft.increment?.integerValue || "0", 10);
            cur[ft.fieldPath] = (Number(cur[ft.fieldPath]) || 0) + inc;
          }
          docs.set(docPath, cur);
        }
      }
      return new Response(JSON.stringify({ writeResults: [{}] }), { status: 200 });
    }

    if (tail === ":runQuery") {
      const body = JSON.parse(init.body || "{}");
      const sq = body.structuredQuery || {};
      const col = sq.from?.[0]?.collectionId;
      const fp = sq.where?.fieldFilter?.field?.fieldPath;
      const op = sq.where?.fieldFilter?.op;
      const fv = sq.where?.fieldFilter?.value;
      const matchVal = fv?.stringValue ?? fv?.booleanValue;
      const rows = [];
      for (const [k, v] of docs.entries()) {
        if (!k.startsWith(`${col}/`) || k.slice(col.length + 1).includes("/")) continue;
        if (op === "EQUAL" && v[fp] !== matchVal) continue;
        rows.push({
          document: {
            name: `projects/linkcloud-test-local/databases/(default)/documents/${k}`,
            fields: toFsFields(v),
          },
        });
      }
      return new Response(JSON.stringify(rows.slice(0, sq.limit || 100)), { status: 200 });
    }

    const [docPathOnly] = tail.split("?");
    const docPath = docPathOnly
      .replace(/^\/+/, "")
      .split("/")
      .map((seg) => {
        try {
          return decodeURIComponent(seg);
        } catch {
          return seg;
        }
      })
      .join("/");

    if (method === "GET") {
      if (!docs.has(docPath)) {
        return new Response(JSON.stringify({ error: { code: 404, message: "NOT_FOUND" } }), { status: 404 });
      }
      return new Response(
        JSON.stringify({
          name: `projects/linkcloud-test-local/databases/(default)/documents/${docPath}`,
          fields: toFsFields(docs.get(docPath)),
        }),
        { status: 200 }
      );
    }

    if (method === "PATCH") {
      const payload = JSON.parse(init.body || "{}");
      const next = fromFsFields(payload.fields);
      const cur = docs.get(docPath) || {};
      docs.set(docPath, { ...cur, ...next });
      return new Response(JSON.stringify({ name: docPath, fields: toFsFields(docs.get(docPath)) }), { status: 200 });
    }

    if (method === "DELETE") {
      docs.delete(docPath);
      return new Response("{}", { status: 200 });
    }

    throw new Error(`Unhandled Firestore REST method: ${method} ${docPath}`);
  };

  return {
    docs,
    calls,
    sentEmails,
    authUsers,
    fakeFetch,
    setFault(next) {
      fault = next;
    },
    setResendFault(flag) {
      resendFault = flag;
    },
    setAuthUpdateFault(next) {
      authUpdateFault = next;
    },
  };
}

async function runTests() {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const tmpFiles = [];
  const bundle = async (relPath, tag) => {
    const out = path.join(repoRoot, `.tmp-ec-${tag}-${Date.now()}.cjs`);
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

  const origFetch = global.fetch;
  try {
    const [fsHelper, reqMod, verifyMod, resendMod, cancelMod, refreshMod] = await Promise.all([
      bundle("functions/api/email-change/_firestore.ts", "fs"),
      bundle("functions/api/email-change/request.ts", "req"),
      bundle("functions/api/email-change/verify.ts", "ver"),
      bundle("functions/api/email-change/resend.ts", "res"),
      bundle("functions/api/email-change/cancel.ts", "can"),
      bundle("functions/api/email-change/session-refresh.ts", "ref"),
    ]);

    const sim = createFirestoreRestSimulator();
    global.fetch = sim.fakeFetch;

    const env = {
      FIREBASE_SERVICE_ACCOUNT_KEY: generateTestServiceAccount(),
      FIREBASE_PROJECT_ID: "linkcloud-test-local",
      RESEND_API_KEY: "re_test_mock_key",
      RESEND_FROM_EMAIL: "noreply@linkcloud-test.invalid",
      APP_URL: "https://community-link-hub.pages.dev",
    };

    // Seed initial user docs & emailIndex
    sim.docs.set("users/user_1", { uid: "user_1", email: "olduser@gmail.com" });
    sim.docs.set("emailIndex/olduser@gmail.com", { uid: "user_1", email: "olduser@gmail.com" });
    sim.docs.set("emailIndex/takenuser@gmail.com", { uid: "user_2", email: "takenuser@gmail.com" });

    // 1. Auth & validation guards
    {
      const unauth = await reqMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/request", {
          method: "POST",
          body: JSON.stringify({ newEmail: "new@gmail.com" }),
        }),
        env,
      });
      const nonGmail = await reqMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/request", {
          method: "POST",
          headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
          body: JSON.stringify({ newEmail: "user@yahoo.com" }),
        }),
        env,
      });
      const sameEmail = await reqMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/request", {
          method: "POST",
          headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
          body: JSON.stringify({ newEmail: "olduser@gmail.com" }),
        }),
        env,
      });
      const takenEmail = await reqMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/request", {
          method: "POST",
          headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
          body: JSON.stringify({ newEmail: "takenuser@gmail.com" }),
        }),
        env,
      });
      check(
        unauth.status === 401 &&
          nonGmail.status === 400 &&
          sameEmail.status === 400 &&
          takenEmail.status === 409,
        "Request Guards: Enforces 401 unauth, 400 non-Gmail, 400 same-email, and 409 emailIndex conflict"
      );
    }

    // 2. Resend email delivery failure cleanly rolls back request + active state without throwing
    {
      sim.setResendFault(true);
      const resFail = await reqMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/request", {
          method: "POST",
          headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
          body: JSON.stringify({ newEmail: "failmail@gmail.com" }),
        }),
        env,
      });
      sim.setResendFault(false);
      const activeDoc = sim.docs.get("users/user_1/emailChanges/active");
      check(
        resFail.status === 500 && activeDoc?.status === "CANCELLED",
        "Request Resend Rollback: Resend delivery failure returns 500 and cancels request + active status"
      );
      // Reset cooldown timestamp so next valid request proceeds (shift authThrottle timestamps past 60s)
      sim.docs.delete("users/user_1/emailChanges/active");
      for (const [k, v] of sim.docs.entries()) {
        if (k.startsWith("authThrottle/") && Array.isArray(v?.timestamps)) {
          sim.docs.set(k, { ...v, timestamps: v.timestamps.map((t) => t - 65000) });
        }
      }
    }

    // 3. Valid request -> cooldown 429 -> resend after cooldown -> verify old link 410 superseded -> verify new link 200 -> idempotent replay & wrong token 403 -> session refresh
    {
      const rOk = await reqMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/request", {
          method: "POST",
          headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
          body: JSON.stringify({ newEmail: "freshuser@gmail.com" }),
        }),
        env,
      });
      const jOk = await rOk.json();
      assert.strictEqual(rOk.status, 200);
      const link1Match = sim.sentEmails[0].html.match(/reqId=([^&"]+)&(?:amp;)?uid=([^&"]+)&(?:amp;)?token=([^"&<\s]+)/);
      assert(link1Match, "Verification link extracted from Resend email");
      const [, reqId1, , token1] = link1Match;

      // Cooldown enforcement
      const cdRes = await resendMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/resend", {
          method: "POST",
          headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
          body: JSON.stringify({ pendingEmail: "freshuser@gmail.com" }),
        }),
        env,
      });
      check(
        cdRes.status === 429 && Number(cdRes.headers.get("retry-after")) >= 1,
        "Cooldown Guard: Immediate resend returns 429 with Retry-After header"
      );

      // Advance active timestamp past 60s cooldown & trigger resend
      const active = sim.docs.get("users/user_1/emailChanges/active");
      sim.docs.set("users/user_1/emailChanges/active", { ...active, createdAt: Date.now() - 65000 });
      for (const [k, v] of sim.docs.entries()) {
        if (k.startsWith("authThrottle/") && Array.isArray(v?.timestamps)) {
          sim.docs.set(k, { ...v, timestamps: v.timestamps.map((t) => t - 65000) });
        }
      }
      const rResend = await resendMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/resend", {
          method: "POST",
          headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
          body: JSON.stringify({ pendingEmail: "freshuser@gmail.com" }),
        }),
        env,
      });
      assert.strictEqual(rResend.status, 200);
      const link2Match = sim.sentEmails[1].html.match(/reqId=([^&"]+)&(?:amp;)?uid=([^&"]+)&(?:amp;)?token=([^"&<\s]+)/);
      const [, reqId2, , token2] = link2Match;

      // Old superseded link must return 410
      const oldVerify = await verifyMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reqId: reqId1, uid: "user_1", token: token1 }),
        }),
        env,
      });
      // Wrong uid -> 403, wrong token -> 403
      const wrongUid = await verifyMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reqId: reqId2, uid: "user_2", token: token2 }),
        }),
        env,
      });
      const badToken = await verifyMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reqId: reqId2, uid: "user_1", token: "forged_token_value" }),
        }),
        env,
      });
      check(
        oldVerify.status === 410 && wrongUid.status === 403 && badToken.status === 403,
        "Verify Security: Superseded token 410, UID mismatch 403, invalid token hash 403"
      );

      // Verify valid latest token
      const okVerify = await verifyMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reqId: reqId2, uid: "user_1", token: token2 }),
        }),
        env,
      });
      const okVerifyJson = await okVerify.json();
      check(
        okVerify.status === 200 &&
          okVerifyJson.completed === true &&
          okVerifyJson.newEmail === "freshuser@gmail.com" &&
          typeof okVerifyJson.customToken === "string" &&
          okVerifyJson.customToken.split(".").length === 3 &&
          sim.authUsers.get("user_1").email === "freshuser@gmail.com" &&
          !sim.docs.has("emailIndex/olduser@gmail.com") &&
          sim.docs.get("emailIndex/freshuser@gmail.com")?.uid === "user_1",
        "Verify Completion: Updates Auth email, Firestore user + active status, cleans old emailIndex, sets new emailIndex, mints customToken"
      );

      // Replay of completed request rejects forged tokens & returns idempotent success with valid token
      const replayForged = await verifyMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reqId: reqId2, uid: "user_1", token: "wrong_token" }),
        }),
        env,
      });
      const replayValid = await verifyMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reqId: reqId2, uid: "user_1", token: token2 }),
        }),
        env,
      });
      const replayValidJson = await replayValid.json();
      check(
        replayForged.status === 403 &&
          replayValid.status === 200 &&
          replayValidJson.alreadyCompleted === true &&
          replayValidJson.verified === true &&
          replayValidJson.completed === true &&
          replayValidJson.uid === "user_1",
        "Verify Replay Protection: Rejects wrong token on completed request (403); valid token returns alreadyCompleted with uid/verified/completed"
      );

      // Cancel completed request must be rejected with 400; cancelling another user's request -> 403
      const cancelCompleted = await cancelMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/cancel", {
          method: "POST",
          headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
          body: JSON.stringify({ reqId: reqId2 }),
        }),
        env,
      });
      const cancelCrossUser = await cancelMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/cancel", {
          method: "POST",
          headers: { Authorization: "Bearer tok.user.2", "Content-Type": "application/json" },
          body: JSON.stringify({ reqId: reqId2 }),
        }),
        env,
      });
      check(
        cancelCompleted.status === 400 && cancelCrossUser.status === 403,
        "Cancel Ownership & State Guards: Blocks cross-user cancel (403) and cancelling completed request (400)"
      );

      // Session refresh: wrong UID -> 403, valid user -> 200 customToken
      const refWrongUid = await refreshMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/session-refresh", {
          method: "POST",
          headers: { Authorization: "Bearer tok.user.2", "Content-Type": "application/json" },
          body: JSON.stringify({ uid: "user_1", reqId: reqId2 }),
        }),
        env,
      });
      const refValid = await refreshMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/session-refresh", {
          method: "POST",
          headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
          body: JSON.stringify({ uid: "user_1", reqId: reqId2 }),
        }),
        env,
      });
      check(
        refWrongUid.status === 403 && refValid.status === 200 && Boolean((await refValid.json()).customToken),
        "Session Refresh: Rejects UID mismatch (403) and returns fresh customToken for completed request (200)"
      );
    }

    // 4. Expired link -> 410 + Active pending cancel -> 200
    {
      sim.docs.set("emailChangeRequests/req_exp_1", {
        requestId: "req_exp_1",
        userId: "user_1",
        newEmail: "exp@gmail.com",
        tokenHash: crypto.createHash("sha256").update("tok_exp_1").digest("hex"),
        status: "pending",
        createdAt: Date.now() - 400000,
        expiresAt: Date.now() - 1000,
      });
      const expRes = await verifyMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reqId: "req_exp_1", uid: "user_1", token: "tok_exp_1" }),
        }),
        env,
      });
      check(
        expRes.status === 410 && sim.docs.get("emailChangeRequests/req_exp_1")?.status === "expired",
        "Expiry Check: Expired token returns 410 and marks request status='expired'"
      );

      sim.docs.set("emailChangeRequests/req_can_1", {
        requestId: "req_can_1",
        userId: "user_1",
        newEmail: "cancelme@gmail.com",
        tokenHash: "abc",
        status: "pending",
      });
      sim.docs.set("users/user_1/emailChanges/active", {
        requestId: "req_can_1",
        status: "PENDING",
        targetEmail: "cancelme@gmail.com",
        createdAt: Date.now() - 40000,
      });
      const canOk = await cancelMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/email-change/cancel", {
          method: "POST",
          headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
          body: JSON.stringify({}),
        }),
        env,
      });
      check(
        canOk.status === 200 &&
          sim.docs.get("emailChangeRequests/req_can_1")?.status === "cancelled" &&
          sim.docs.get("users/user_1/emailChanges/active")?.status === "CANCELLED",
        "Cancel Flow: Cancels pending request doc and active state cleanly"
      );
    }

    // 5. _firestore.ts 429/503 HTTP 503 Propagation & ZERO Retry Loops across all 5 endpoints + helpers
    {
      sim.setFault({ status: 429, message: "RESOURCE_EXHAUSTED: Quota exceeded" });

      const callsBefore = sim.calls.length;
      let errThrown = null;
      try {
        await fsHelper.firestoreIncrementField("stats/metrics", "hits", 1, env);
      } catch (e) {
        errThrown = e;
      }
      const fsCallsOnError = sim.calls.slice(callsBefore).filter((c) => c.url.includes("firestore.googleapis.com"));
      check(
        errThrown && errThrown.status === 429 && fsCallsOnError.length === 1,
        "_firestore Increment & Zero Retry Loops: Preserves HTTP 429 .status and makes strictly 1 attempt (no retry loop)"
      );

      // Ensure ALL 5 endpoints return 503 when Firestore returns 429
      const [eReq, eVer, eRes, eCan, eRef] = await Promise.all([
        reqMod.onRequestPost({
          request: new Request("https://community-link-hub.pages.dev/api/email-change/request", {
            method: "POST",
            headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
            body: JSON.stringify({ newEmail: "busyuser@gmail.com" }),
          }),
          env,
        }),
        verifyMod.onRequestPost({
          request: new Request("https://community-link-hub.pages.dev/api/email-change/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ reqId: "req_1", uid: "user_1", token: "tok" }),
          }),
          env,
        }),
        resendMod.onRequestPost({
          request: new Request("https://community-link-hub.pages.dev/api/email-change/resend", {
            method: "POST",
            headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
            body: JSON.stringify({ pendingEmail: "busyuser@gmail.com" }),
          }),
          env,
        }),
        cancelMod.onRequestPost({
          request: new Request("https://community-link-hub.pages.dev/api/email-change/cancel", {
            method: "POST",
            headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
            body: JSON.stringify({}),
          }),
          env,
        }),
        refreshMod.onRequestPost({
          request: new Request("https://community-link-hub.pages.dev/api/email-change/session-refresh", {
            method: "POST",
            headers: { Authorization: "Bearer tok.user.1", "Content-Type": "application/json" },
            body: JSON.stringify({ uid: "user_1" }),
          }),
          env,
        }),
      ]);
      sim.setFault(null);
      check(
        [eReq, eVer, eRes, eCan, eRef].every((r) => r.status === 503),
        "All 5 Email-Change Endpoints (request, verify, resend, cancel, session-refresh) map Firestore 429 cleanly to HTTP 503"
      );

      // Verify zero retry/backoff loops exist in _firestore.ts source
      // (allow the single AbortController request timeout setTimeout(() => controller.abort(), ...))
      const fsSrc = fs.readFileSync(path.join(appRoot, "functions/api/email-change/_firestore.ts"), "utf8");
      const fsWithoutAbortTimer = fsSrc.replace(
        /setTimeout\(\s*\(\)\s*=>\s*controller\.abort\(\)\s*,\s*timeoutMs\s*\)/g,
        "__ABORT_TIMEOUT__"
      );
      check(
        !/setTimeout|retry|backoff|attempts\s*</i.test(fsWithoutAbortTimer),
        "_firestore.ts Zero Retry Guard: No backoff/retry loops found in source (AbortController timeout permitted)"
      );
    }

    // 6. Client auth.ts & Dev server source parity
    {
      const devSrc = fs.readFileSync(path.join(appRoot, "src/server/dev-email-change.ts"), "utf8");
      const authSrc = fs.readFileSync(path.join(appRoot, "src/lib/auth.ts"), "utf8");
      const policySrc = fs.readFileSync(path.join(appRoot, "src/lib/auth-policy.ts"), "utf8");
      check(
        devSrc.includes("isTransientFirestoreError") &&
          devSrc.includes("503") &&
          authSrc.includes("RESEND_COOLDOWN_MS") &&
          authSrc.includes("TOKEN_TTL_MS") &&
          authSrc.includes('from "./auth-policy"') &&
          policySrc.includes("export const RESEND_COOLDOWN_SEC = 60;") &&
          policySrc.includes("export const RESEND_COOLDOWN_MS = RESEND_COOLDOWN_SEC * MS_PER_SECOND;"),
        "Dev & Service Parity: dev-email-change.ts handles transient quota 503 across all handlers & auth.ts uses single auth-policy 60s cooldown"
      );
    }
  } finally {
    global.fetch = origFetch;
    for (const f of tmpFiles) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {}
    }
  }

  console.log(`\nEmail Change Regression Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
