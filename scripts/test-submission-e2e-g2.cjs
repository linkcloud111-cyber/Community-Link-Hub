/**
 * LinkCloud — G2 Public Submission End-to-End Suite (CF Handler + Mocked Turnstile + SEO)
 * Verifies all 3 submissionMode values (closed, signin, public), maintenanceMode,
 * Turnstile pass/fail/missing-secret (503 friendly error + 24h webmaster alert),
 * honeypot, blocked email/domain, daily email limit (3/24h -> 429), duplicate joinUrl (409),
 * requireGroupLogo (400), autoApproveGroups (ignored for visitor -> pending; honored for authed),
 * acknowledgement email logged in mail_logs, and noindex on /submit, /dashboard/submit, /dashboard/edit/:id.
 */
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD G2 PUBLIC SUBMISSION E2E SUITE ===");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");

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

const tmpFiles = [];
async function bundle(relPath, tag, withCfMocks) {
  const out = path.join(repoRoot, `.tmp-g2-${tag}-${Date.now()}.cjs`);
  tmpFiles.push(out);
  await esbuild.build({
    entryPoints: [path.join(appRoot, relPath)],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node22",
    outfile: out,
    plugins: withCfMocks
      ? [
          {
            name: "g2-mock",
            setup(build) {
              build.onResolve({ filter: /email-change\/_firestore$/ }, () => ({ path: "fs", namespace: "m" }));
              build.onResolve({ filter: /email-change\/_firebase-admin$/ }, () => ({ path: "fa", namespace: "m" }));
              build.onResolve({ filter: /admin\/_admin-common$/ }, () => ({ path: "ac", namespace: "m" }));
              build.onResolve({ filter: /_cache$/ }, () => ({ path: "sm", namespace: "m" }));
              build.onLoad({ filter: /.*/, namespace: "m" }, (args) => {
                if (args.path === "sm") return { contents: "module.exports = { purgeCfSitemapEdgeCache: async () => {}, invalidateCfDirectoryCaches: async () => {} };" };
                return { contents: `module.exports = globalThis.__G2_MOCK__.${args.path};` };
              });
            },
          },
        ]
      : [],
  });
  return require(out);
}

let ipSeq = 10;
function nextIp() {
  ipSeq++;
  return `198.51.100.${ipSeq}`;
}

function makeGroupPayload(overrides = {}) {
  const rand = Math.random().toString(36).slice(2, 10);
  return {
    name: `Pune Builders ${rand}`,
    tagline: "Verified builder community in Pune",
    platform: "WhatsApp",
    categoryId: "technology",
    categoryName: "Technology",
    contentType: "General Discussion",
    description: "Active community sharing verified engineering events, workshops, and local meetups.",
    language: "Hindi",
    state: "Maharashtra",
    district: "Pune",
    city: "Pune",
    rules: "No spam or affiliate promotions.",
    minimumAge: "18+",
    joinUrl: `https://chat.whatsapp.com/G2Valid${rand}XYZ123`,
    logoUrl: "https://res.cloudinary.com/demo-cloud/image/upload/v1/linkcloud/group-logos/logo.png",
    tags: ["tech", "pune"],
    ...overrides,
  };
}

async function run() {
  const origFetch = globalThis.fetch;
  const docs = new Map();
  const added = [];
  const usedUrls = new Set();

  const seedBase = () => {
    docs.clear();
    added.length = 0;
    usedUrls.clear();
    docs.set("categories/technology", { name: "Technology", slug: "technology", status: "active", enabled: true });
    docs.set("platforms/whatsapp", { name: "WhatsApp", slug: "whatsapp", status: "active", enabled: true });
    docs.set("contentTypes/general", { name: "General Discussion", status: "active", enabled: true });
    docs.set("languages/hindi", { name: "Hindi", status: "active", enabled: true });
    docs.set("states/mh", { name: "Maharashtra", status: "active", enabled: true });
    docs.set("districts/pune", { name: "Pune", stateName: "Maharashtra", status: "active", enabled: true });
    docs.set("cities/pune", { name: "Pune", stateName: "Maharashtra", districtName: "Pune", status: "active", enabled: true });
    docs.set("users/u1", { displayName: "Aarav Sharma", email: "aarav@gmail.com", status: "active", role: "user", emailVerified: true });
    docs.set("users/wm1", { displayName: "Webmaster", email: "owner@gmail.com", status: "active", role: "webmaster", emailVerified: true });
    docs.set("webmaster/wm1", { active: true, email: "owner@gmail.com" });
    docs.set("settings/site", {
      siteName: "LinkCloud",
      submissionMode: "public",
      submissionsClosedMessage: "Paused for review.",
      blockedSubmissionEmails: ["spam@gmail.com", "@blocked-domain.org"],
      autoApproveGroups: false,
      requireGroupLogo: false,
      maintenanceMode: false,
      emailProvider: "off",
    });
  };

  globalThis.__G2_MOCK__ = {
    fs: {
      async firestoreGetDoc(p) {
        return docs.has(p) ? JSON.parse(JSON.stringify(docs.get(p))) : null;
      },
      async firestoreSetDoc(p, d, _e, merge) {
        const prev = merge && docs.has(p) ? docs.get(p) : {};
        docs.set(p, { ...prev, ...d });
        if (p.startsWith("groups/") && d.joinUrl) usedUrls.add(d.joinUrl);
      },
      async firestoreAddDoc(col, d) {
        const id = `doc_${added.length + 1}`;
        added.push({ col, id, d });
        docs.set(`${col}/${id}`, d);
        if (col === "groups" && d.joinUrl) usedUrls.add(d.joinUrl);
        return id;
      },
      async firestoreDeleteDoc(p) {
        docs.delete(p);
      },
      async firestoreListCollection(col) {
        const out = [];
        for (const [k, v] of docs.entries()) {
          if (k.startsWith(`${col}/`)) out.push({ id: k.slice(col.length + 1), ...v });
        }
        return out;
      },
      async firestoreRunQueryField(col, field, _op, val) {
        if (col === "groups" && (field === "joinUrl" || field === "normalizedJoinUrl") && usedUrls.has(val)) {
          return [{ id: "existing_1", joinUrl: val }];
        }
        const out = [];
        for (const [k, v] of docs.entries()) {
          if (k.startsWith(`${col}/`) && v[field] === val) out.push({ id: k.slice(col.length + 1), ...v });
        }
        return out;
      },
      async firestoreIncrementField() {},
      async firestoreUpsertWithIncrement() { return 1; },
      async firestoreGetDocWithMeta(p) {
        return docs.has(p) ? { exists: true, data: docs.get(p), updateTime: new Date().toISOString() } : { exists: false, data: null };
      },
      async firestoreCommitWrites() {},
      buildFirestoreDocResourceName: (p) => `projects/linkcloud-test-mock/databases/(default)/documents/${p}`,
    },
    fa: {
      getServiceAccount(env) {
        return env && env.FIREBASE_SERVICE_ACCOUNT_KEY ? JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_KEY) : null;
      },
      async verifyFirebaseIdToken(t) {
        if (t === "a.b.user") return { uid: "u1", email: "aarav@gmail.com" };
        if (t === "a.b.wm") return { uid: "wm1", email: "owner@gmail.com" };
        throw new Error("bad token");
      },
      async getGoogleAccessToken() { return "tok"; },
    },
    ac: {
      isFirestoreQuotaError: () => false,
      isFirestoreTransientError: () => false,
      handleAdminFirestoreError: () => new Response(JSON.stringify({ error: "db" }), { status: 500 }),
      requireWebmasterAuth: async () => ({ valid: false, response: new Response("401", { status: 401 }) }),
    },
  };

  const baseEnv = {
    FIREBASE_SERVICE_ACCOUNT_KEY: JSON.stringify({
      project_id: "linkcloud-test-mock",
      client_email: "svc@linkcloud-test-mock.iam.gserviceaccount.com",
      private_key: "-----BEGIN PRIVATE KEY-----\nMOCK\n-----END PRIVATE KEY-----\n",
    }),
    WEBMASTER_UID: "wm1",
    TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
    TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
  };

  try {
    const submitMod = await bundle("functions/api/groups/submit.ts", "submit", true);
    const edgeSeoMod = await bundle("src/lib/edge-seo.ts", "eseo", false);
    const defsMod = await bundle("src/lib/default-site-settings.ts", "defs", false);

    let turnstileShouldPass = true;
    globalThis.fetch = async (url) => {
      if (String(url).includes("challenges.cloudflare.com/turnstile")) {
        return new Response(JSON.stringify({ success: turnstileShouldPass }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected external fetch in G2: ${url}`);
    };

    const callSubmit = (body, opts = {}) =>
      submitMod.onRequestPost({
        request: new Request("https://community-link-hub.pages.dev/api/groups/submit", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "CF-Connecting-IP": opts.ip || nextIp(),
            ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
          },
          body: JSON.stringify(body),
        }),
        env: opts.env || baseEnv,
      });

    // 1. maintenanceMode -> 503 for visitor & member, allowed for webmaster
    seedBase();
    docs.get("settings/site").maintenanceMode = true;
    let r = await callSubmit(makeGroupPayload());
    check(r.status === 503, `maintenanceMode blocks visitor with 503 (got ${r.status})`);
    r = await callSubmit(makeGroupPayload(), { token: "a.b.user" });
    check(r.status === 503, `maintenanceMode blocks member with 503 (got ${r.status})`);

    // 2. submissionMode = closed -> 403 with custom message; webmaster bypasses
    seedBase();
    docs.get("settings/site").submissionMode = "closed";
    r = await callSubmit(makeGroupPayload(), { token: "a.b.user" });
    let j = await r.json();
    check(r.status === 403 && j.error === "Paused for review.", `closed mode blocks member with custom message (got ${r.status}: ${j.error})`);
    r = await callSubmit(makeGroupPayload(), { token: "a.b.wm" });
    check(r.status === 200 || r.status === 201, `closed mode allows webmaster bypass (got ${r.status})`);

    // 3. submissionMode = signin -> anon 401, member 200
    seedBase();
    docs.get("settings/site").submissionMode = "signin";
    r = await callSubmit(makeGroupPayload());
    check(r.status === 401, `signin mode rejects anonymous with 401 (got ${r.status})`);
    r = await callSubmit(makeGroupPayload(), { token: "a.b.user" });
    check(r.status === 200 || r.status === 201, `signin mode allows signed-in member (got ${r.status})`);

    // 4. submissionMode = public: missing Turnstile secret -> 503 friendly error (no secret leak)
    seedBase();
    const visitorBase = {
      ...makeGroupPayload(),
      submitterName: "Priya Nair",
      submitterEmail: "priya.nair@gmail.com",
      visitorConsent: true,
      turnstileToken: "mock-turnstile-token-value",
    };
    const noTsEnv = { ...baseEnv, TURNSTILE_SECRET_KEY: "" };
    r = await callSubmit(visitorBase, { env: noTsEnv });
    j = await r.json();
    check(
      r.status === 503 && j.code === "VISITOR_VERIFICATION_UNAVAILABLE" && !JSON.stringify(j).includes("TURNSTILE_SECRET_KEY"),
      `missing TURNSTILE_SECRET_KEY fails closed with friendly 503 (got ${r.status})`
    );
    const hasAlertNotif = [...docs.keys()].some((k) => k.startsWith("notifications/")) || added.some((a) => a.col === "notifications");
    check(hasAlertNotif, "missing TURNSTILE_SECRET_KEY writes webmaster alert notification");

    // 5. Turnstile siteverify failure -> 400
    seedBase();
    turnstileShouldPass = false;
    r = await callSubmit({ ...visitorBase, joinUrl: "https://chat.whatsapp.com/FailTs1234567890" });
    check(r.status === 400, `failed Turnstile token returns 400 (got ${r.status})`);
    turnstileShouldPass = true;

    // 6. Honeypot tripped -> 400
    r = await callSubmit({ ...visitorBase, website: "https://spam.invalid" });
    check(r.status === 400, `honeypot field trips with 400 (got ${r.status})`);

    // 7. Blocked email & blocked domain -> 403
    r = await callSubmit({ ...visitorBase, submitterEmail: "spam@gmail.com" });
    check(r.status === 403, `blocked exact email returns 403 (got ${r.status})`);
    r = await callSubmit({ ...visitorBase, submitterEmail: "anyone@blocked-domain.org" });
    check(r.status === 403, `blocked domain returns 403 (got ${r.status})`);

    // 8. requireGroupLogo = true rejects missing logoUrl -> 400
    docs.get("settings/site").requireGroupLogo = true;
    r = await callSubmit({ ...visitorBase, logoUrl: "" });
    check(r.status === 400, `requireGroupLogo=true rejects blank logoUrl with 400 (got ${r.status})`);
    docs.get("settings/site").requireGroupLogo = false;

    // 9. Public visitor success -> pending even if autoApproveGroups=true; duplicate joinUrl -> 409; mail_logs recorded
    docs.get("settings/site").autoApproveGroups = true;
    const dupUrl = "https://chat.whatsapp.com/DupCheck1234567890AB";
    added.length = 0;
    r = await callSubmit({ ...visitorBase, joinUrl: dupUrl });
    j = await r.json();
    const createdGroup = [...docs.entries()].find(([k, v]) => k.startsWith("groups/") && v.joinUrl === dupUrl)?.[1];
    check(
      (r.status === 200 || r.status === 201) && createdGroup?.status === "pending",
      `visitor submission succeeds and stays pending even when autoApproveGroups=true (status=${r.status}, groupStatus=${createdGroup?.status})`
    );
    const hasAckMailLog =
      added.some((a) => a.col === "mail_logs") ||
      [...docs.keys()].some((k) => k.startsWith("mail_logs/"));
    check(hasAckMailLog, "visitor submission records acknowledgement attempt in mail_logs");

    r = await callSubmit({ ...visitorBase, joinUrl: dupUrl, submitterEmail: "other.person@gmail.com" });
    check(r.status === 409, `duplicate joinUrl returns 409 (got ${r.status})`);

    // Signed-in member honors autoApproveGroups=true
    const memUrl = "https://chat.whatsapp.com/MemberAuto1234567890";
    r = await callSubmit(makeGroupPayload({ joinUrl: memUrl }), { token: "a.b.user" });
    const memGroup = [...docs.entries()].find(([k, v]) => k.startsWith("groups/") && v.joinUrl === memUrl)?.[1];
    check(
      (r.status === 200 || r.status === 201) && memGroup?.status === "approved",
      `authenticated member submission honors autoApproveGroups=true (status=${r.status}, groupStatus=${memGroup?.status})`
    );

    // 10. Visitor daily email limit (3/24h -> 4th returns 429)
    seedBase();
    const limitedEmail = "daily.cap@gmail.com";
    for (let i = 1; i <= 3; i++) {
      const ok = await callSubmit({
        ...makeGroupPayload({ joinUrl: `https://chat.whatsapp.com/DailyCap${i}ABCDEFGH` }),
        submitterName: "Daily Tester",
        submitterEmail: limitedEmail,
        visitorConsent: true,
        turnstileToken: `tok-${i}`,
      });
      if (ok.status !== 200 && ok.status !== 201) {
        check(false, `visitor submission #${i} under daily limit succeeded`, `got ${ok.status}`);
      }
    }
    const fourth = await callSubmit({
      ...makeGroupPayload({ joinUrl: "https://chat.whatsapp.com/DailyCap4ABCDEFGH" }),
      submitterName: "Daily Tester",
      submitterEmail: limitedEmail,
      visitorConsent: true,
      turnstileToken: "tok-4",
    });
    check(fourth.status === 429, `4th visitor submission from same email in 24h returns 429 (got ${fourth.status})`);

    // 11. SEO noindex exclusions for /submit, /dashboard/submit, /dashboard/edit/:id
    for (const p of ["/submit", "/dashboard/submit", "/dashboard/edit/grp_123"]) {
      const built = edgeSeoMod.buildEdgeSeoForRequest({
        requestUrl: `https://community-link-hub.pages.dev${p}`,
        rawSettings: defsMod.DEFAULT_SITE_SETTINGS,
        envOrigin: "https://community-link-hub.pages.dev",
      });
      const headStr = typeof built.head === "string" ? built.head : JSON.stringify(built.head || "");
      const robotsTag = `${String(built.headers?.["X-Robots-Tag"] || "")} ${headStr}`.toLowerCase();
      check(
        robotsTag.includes("noindex"),
        `Edge SEO marks ${p} as noindex (got "${robotsTag}")`
      );
    }
  } finally {
    globalThis.fetch = origFetch;
    delete globalThis.__G2_MOCK__;
    for (const f of tmpFiles) fs.rmSync(f, { force: true });
  }

  console.log(`\nG2 SUMMARY: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("G2 suite crashed:", err);
  process.exit(1);
});
