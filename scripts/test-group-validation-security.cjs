const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { EventEmitter } = require("events");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD GROUP VALIDATION, ANTI-TAMPER, PII ISOLATION & RULES PARITY SUITE ===");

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

function createNodeReq(method, url, headers = {}, jsonBody) {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = { ...headers };
  req.socket = { remoteAddress: "127.0.0.1" };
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

  const bundleSimple = async (relPath, tag) => {
    const out = path.join(repoRoot, `.tmp-gv-${tag}-${Date.now()}.cjs`);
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
    const [groupValMod, defaultSettingsMod, settingsValMod] = await Promise.all([
      bundleSimple("src/lib/group-validation.ts", "gval"),
      bundleSimple("src/lib/default-site-settings.ts", "defs"),
      bundleSimple("src/lib/settings-validation.ts", "sval"),
    ]);

    const { DEFAULT_SITE_SETTINGS } = defaultSettingsMod;
    const optionALimits = groupValMod.getGroupLimits({
      groupNameMaxLength: 150,
      groupTaglineMaxLength: 200,
      groupDescriptionMaxLength: 2000,
      groupRulesMaxLength: 2000,
      maxTagsPerGroup: 25,
      submissionMode: "signin",
      autoApproveGroups: false,
    });

    const baseValidPayload = () => ({
      name: "Pune Developers Hub",
      tagline: "Verified coding and hiring community",
      platform: "WhatsApp",
      categoryId: "cat-tech",
      categoryName: "Technology",
      contentType: "General Discussion",
      description: "A moderated technical community sharing open roles and coding workshops.",
      language: "English",
      state: "Maharashtra",
      district: "Pune",
      city: "Pune",
      rules: "No spam links or unsolicited promotions.",
      minimumAge: "18+",
      joinUrl: "https://chat.whatsapp.com/ValidInviteCode123",
      logoUrl: "/logos/community.png",
      tags: ["tech", "coding", "pune"],
    });

    // 1. Per-tag length, count, blanks, duplicates, and Option A 25-tag max
    {
      const exactly30 = "a".repeat(30);
      const over30 = "a".repeat(31);
      const r30 = groupValMod.parseAndValidateTags([exactly30], { required: true, maxTags: 25 });
      const r31 = groupValMod.parseAndValidateTags([over30], { required: true, maxTags: 25 });
      check(r30.valid === true && r31.valid === false, "1a. Per-tag max length: 30 chars accepted, 31 chars rejected");

      const exactly25 = Array.from({ length: 25 }, (_, i) => `tag_${i + 1}`);
      const over25 = Array.from({ length: 26 }, (_, i) => `tag_${i + 1}`);
      const r25 = groupValMod.parseAndValidateTags(exactly25, { required: true, maxTags: optionALimits.maxTags });
      const r26 = groupValMod.parseAndValidateTags(over25, { required: true, maxTags: optionALimits.maxTags });
      check(r25.valid === true && r26.valid === false, "1b. Option A tag count limit: 25 tags accepted, 26 tags rejected");

      const emptyMid = groupValMod.parseAndValidateTags("ai, ,web", { required: true, maxTags: 25 });
      const dupCase = groupValMod.parseAndValidateTags("Tech, tech", { required: true, maxTags: 25 });
      const nonStrArr = groupValMod.parseAndValidateTags(["tech", 123], { required: true, maxTags: 25 });
      check(
        !emptyMid.valid && !dupCase.valid && !nonStrArr.valid,
        "1c. Rejects blank tag entries, case-insensitive duplicates, and non-string tag items"
      );
    }

    // 2. Minimum description & upper Option A bounds
    {
      const shortDesc = baseValidPayload();
      shortDesc.description = "Too short text."; // 15 chars < 20
      const resShort = groupValMod.validateServerGroupSubmissionPayload(shortDesc, optionALimits);

      const min20Desc = baseValidPayload();
      min20Desc.description = "12345678901234567890"; // 20 chars
      const resMin20 = groupValMod.validateServerGroupSubmissionPayload(min20Desc, optionALimits);

      const max2000Desc = baseValidPayload();
      max2000Desc.description = "d".repeat(2000);
      const resMax2000 = groupValMod.validateServerGroupSubmissionPayload(max2000Desc, optionALimits);

      const over2000Desc = baseValidPayload();
      over2000Desc.description = "d".repeat(2001);
      const resOver2000 = groupValMod.validateServerGroupSubmissionPayload(over2000Desc, optionALimits);

      check(
        !resShort.valid && resMin20.valid && resMax2000.valid && !resOver2000.valid,
        "2a. Description bounds: rejects <20 chars and >2000 chars; accepts 20..2000 chars"
      );

      const fsSource = fs.readFileSync(path.join(appRoot, "src/lib/firestore.ts"), "utf8");
      const updateGroupSlice = fsSource.slice(fsSource.indexOf("export async function updateGroup"), fsSource.indexOf("export async function deleteGroup"));
      check(
        updateGroupSlice.includes("cleanDesc.length < MIN_GROUP_DESCRIPTION_LENGTH"),
        "2b. Client updateGroup() enforces MIN_GROUP_DESCRIPTION_LENGTH parity"
      );
    }

    // 3. Optional tagline & Option A bounds (name 150, tagline 200, rules 2000, location <= 100)
    {
      const emptyTagline = baseValidPayload();
      emptyTagline.tagline = "";
      const omittedTagline = baseValidPayload();
      delete omittedTagline.tagline;
      const maxTagline = baseValidPayload();
      maxTagline.tagline = "t".repeat(200);
      const overTagline = baseValidPayload();
      overTagline.tagline = "t".repeat(201);
      const nonStringTagline = baseValidPayload();
      nonStringTagline.tagline = { text: "bad" };

      check(
        groupValMod.validateServerGroupSubmissionPayload(emptyTagline, optionALimits).valid &&
          groupValMod.validateServerGroupSubmissionPayload(omittedTagline, optionALimits).valid &&
          groupValMod.validateServerGroupSubmissionPayload(maxTagline, optionALimits).valid &&
          !groupValMod.validateServerGroupSubmissionPayload(overTagline, optionALimits).valid &&
          !groupValMod.validateServerGroupSubmissionPayload(nonStringTagline, optionALimits).valid,
        "3a. Tagline: optional blank/omitted accepted, 200 chars accepted, 201 or non-string rejected"
      );

      const maxName = baseValidPayload();
      maxName.name = "n".repeat(150);
      const overName = baseValidPayload();
      overName.name = "n".repeat(151);
      const maxRules = baseValidPayload();
      maxRules.rules = "r".repeat(2000);
      const overRules = baseValidPayload();
      overRules.rules = "r".repeat(2001);

      check(
        groupValMod.validateServerGroupSubmissionPayload(maxName, optionALimits).valid &&
          !groupValMod.validateServerGroupSubmissionPayload(overName, optionALimits).valid &&
          groupValMod.validateServerGroupSubmissionPayload(maxRules, optionALimits).valid &&
          !groupValMod.validateServerGroupSubmissionPayload(overRules, optionALimits).valid,
        "3b. Option A name (150) & rules (2000) limits enforced"
      );
    }

    // 4. Missing required fields & malformed values
    {
      const requiredFields = ["name", "platform", "categoryId", "description", "state", "district", "city", "joinUrl", "tags"];
      const allRejected = requiredFields.every((field) => {
        const p = baseValidPayload();
        delete p[field];
        return !groupValMod.validateServerGroupSubmissionPayload(p, optionALimits).valid;
      });
      check(allRejected, "4a. Missing any required field is rejected strictly");

      const xssJoin = baseValidPayload();
      xssJoin.joinUrl = "javascript:alert(1)";
      const xssLogo = baseValidPayload();
      xssLogo.logoUrl = "javascript:alert(1)";
      const dataLogo = baseValidPayload();
      dataLogo.logoUrl = "data:text/html,<script>alert(1)</script>";
      const longState = baseValidPayload();
      longState.state = "S".repeat(101);
      const nonStringRules = baseValidPayload();
      nonStringRules.rules = ["rule1"];
      const logoReqPayload = baseValidPayload();
      logoReqPayload.logoUrl = "";
      const logoReqLimits = { ...optionALimits, requireGroupLogo: true };

      check(
        !groupValMod.validateServerGroupSubmissionPayload(xssJoin, optionALimits).valid &&
          !groupValMod.validateServerGroupSubmissionPayload(xssLogo, optionALimits).valid &&
          !groupValMod.validateServerGroupSubmissionPayload(dataLogo, optionALimits).valid &&
          !groupValMod.validateServerGroupSubmissionPayload(longState, optionALimits).valid &&
          !groupValMod.validateServerGroupSubmissionPayload(nonStringRules, optionALimits).valid &&
          !groupValMod.validateServerGroupSubmissionPayload(logoReqPayload, logoReqLimits).valid,
        "4b. Rejects javascript:/data: URLs, >100 location chars, non-string optional fields, and missing required logo"
      );
    }

    // 5. Mocked Node /api/groups/submit end-to-end execution (Auth, Paused Switch, Anti-Tamper, PII Isolation, AutoApprove Cache Invalidation)
    {
      let seoCachesInvalidated = 0;
      const writtenDocs = [];
      let currentSiteSettings = {
        submissionMode: "signin",
        autoApproveGroups: false,
        groupNameMaxLength: 150,
        groupTaglineMaxLength: 200,
        groupDescriptionMaxLength: 2000,
        groupRulesMaxLength: 2000,
        maxTagsPerGroup: 25,
      };
      let dupExists = false;

      const nodeSubmitOut = path.join(repoRoot, `.tmp-gv-node-submit-${Date.now()}.cjs`);
      tmpFiles.push(nodeSubmitOut);

      await esbuild.build({
        entryPoints: [path.join(appRoot, "src/server/groups-reports-api.ts")],
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node22",
        outfile: nodeSubmitOut,
        plugins: [
          {
            name: "mock-node-submit-deps",
            setup(build) {
              build.onResolve({ filter: /^\.\/admin-api\.ts$/ }, () => ({ path: "mock-admin-api", namespace: "mock" }));
              build.onResolve({ filter: /^firebase-admin\/auth$/ }, () => ({ path: "mock-fb-auth", namespace: "mock" }));
              build.onResolve({ filter: /^firebase-admin\/firestore$/ }, () => ({ path: "mock-fb-fs", namespace: "mock" }));
              build.onResolve({ filter: /^\.\/seo-endpoints\.ts$/ }, () => ({ path: "mock-seo-ep", namespace: "mock" }));

              build.onLoad({ filter: /^mock-admin-api$/, namespace: "mock" }, () => ({
                contents: `exports.getFirebaseAdminApp = () => ({ name: "mock-app" });`,
                loader: "js",
              }));
              build.onLoad({ filter: /^mock-fb-auth$/, namespace: "mock" }, () => ({
                contents: `
                  exports.getAuth = () => ({
                    verifyIdToken: async (tok) => {
                      if (tok === "user.id.token") return { uid: "user_123", email: "member@example.com" };
                      throw new Error("Invalid token");
                    }
                  });
                `,
                loader: "js",
              }));
              build.onLoad({ filter: /^mock-fb-fs$/, namespace: "mock" }, () => ({
                contents: `
                  exports.FieldValue = { serverTimestamp: () => "SERVER_TS", increment: (n) => n };
                  exports.getFirestore = () => globalThis.__MOCK_NODE_FS__;
                `,
                loader: "js",
              }));
              build.onLoad({ filter: /^mock-seo-ep$/, namespace: "mock" }, () => ({
                contents: `exports.invalidateNodeSeoCaches = () => { globalThis.__MOCK_SEO_INV__(); };`,
                loader: "js",
              }));
            },
          },
        ],
      });

      globalThis.__MOCK_SEO_INV__ = () => {
        seoCachesInvalidated++;
      };
      globalThis.__MOCK_NODE_FS__ = {
        doc(p) {
          return {
            path: p,
            async get() {
              if (p === "settings/site") return { exists: true, data: () => currentSiteSettings };
              return { exists: false, data: () => null };
            },
          };
        },
        collection(col) {
          return {
            doc(id) {
              return {
                path: `${col}/${id}`,
                async get() {
                  if (col === "users" && id === "user_123") {
                    return { exists: true, data: () => ({ displayName: "Aarav", email: "member@example.com", status: "active" }) };
                  }
                  if (col === "categories" && id === "cat-tech") {
                    return { exists: true, data: () => ({ id: "cat-tech", name: "Technology", enabled: true }) };
                  }
                  return { exists: false, data: () => null };
                },
              };
            },
            where() {
              return {
                limit() {
                  return {
                    async get() {
                      return { empty: !dupExists, docs: [] };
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
              writtenDocs.push(...ops);
            },
          };
        },
      };

      const { handleGroupSubmitRequest } = require(nodeSubmitOut);

      // Guest rejected 401
      const guestReq = createNodeReq("POST", "/api/groups/submit", {}, baseValidPayload());
      const guestRes = createNodeRes();
      await handleGroupSubmitRequest(guestReq, guestRes);
      check(guestRes.read().status === 401, "5a. Node /api/groups/submit rejects guest with 401");

      // Malformed non-string optional field rejected 400
      const malReq = createNodeReq(
        "POST",
        "/api/groups/submit",
        { authorization: "Bearer user.id.token" },
        { ...baseValidPayload(), tagline: 99999 }
      );
      const malRes = createNodeRes();
      await handleGroupSubmitRequest(malReq, malRes);
      check(malRes.read().status === 400, "5b. Node /api/groups/submit rejects non-string malformed tagline with 400");

      // Submissions paused 403
      currentSiteSettings.submissionMode = "closed";
      const pausedReq = createNodeReq(
        "POST",
        "/api/groups/submit",
        { authorization: "Bearer user.id.token" },
        baseValidPayload()
      );
      const pausedRes = createNodeRes();
      await handleGroupSubmitRequest(pausedReq, pausedRes);
      check(pausedRes.read().status === 403, "5c. Node /api/groups/submit blocks non-webmaster when submissionMode='closed'");

      // Re-enable + Anti-tamper + PII isolation check
      currentSiteSettings.submissionMode = "signin";
      currentSiteSettings.autoApproveGroups = false;
      const tamperReq = createNodeReq(
        "POST",
        "/api/groups/submit",
        { authorization: "Bearer user.id.token" },
        {
          ...baseValidPayload(),
          status: "approved",
          featured: true,
          pinned: true,
          hidden: true,
          viewsCount: 9999,
          joinCount: 8888,
          reportCount: 77,
          submittedBy: "attacker_uid",
          submittedByEmail: "spoof@evil.com",
        }
      );
      const tamperRes = createNodeRes();
      await handleGroupSubmitRequest(tamperReq, tamperRes);
      const tamperOut = tamperRes.read();
      const groupWrite = writtenDocs.find((d) => d.path.startsWith("groups/"));
      const ownerWrite = writtenDocs.find((d) => d.path.startsWith("groupOwnership/"));
      check(
        tamperOut.status === 200 &&
          tamperOut.json?.status === "pending" &&
          groupWrite &&
          groupWrite.data.status === "pending" &&
          groupWrite.data.featured === false &&
          groupWrite.data.pinned === false &&
          groupWrite.data.hidden === false &&
          groupWrite.data.viewsCount === 0 &&
          groupWrite.data.joinCount === 0 &&
          groupWrite.data.reportCount === 0 &&
          groupWrite.data.submittedBy === undefined &&
          groupWrite.data.submittedByEmail === undefined &&
          groupWrite.data.submittedByName === undefined &&
          ownerWrite &&
          ownerWrite.data.submittedBy === "user_123" &&
          ownerWrite.data.submittedByEmail === "member@example.com",
        "5d. Node /api/groups/submit enforces anti-tamper defaults & isolates submitter UID/PII into groupOwnership"
      );

      // Auto-approve invalidates Node SEO caches
      writtenDocs.length = 0;
      currentSiteSettings.autoApproveGroups = true;
      const autoReq = createNodeReq(
        "POST",
        "/api/groups/submit",
        { authorization: "Bearer user.id.token" },
        baseValidPayload()
      );
      const autoRes = createNodeRes();
      await handleGroupSubmitRequest(autoReq, autoRes);
      check(
        autoRes.read().status === 200 &&
          autoRes.read().json?.status === "approved" &&
          seoCachesInvalidated === 1,
        "5e. Node /api/groups/submit invalidates SEO/sitemap caches when auto-approved"
      );

      delete globalThis.__MOCK_NODE_FS__;
      delete globalThis.__MOCK_SEO_INV__;
    }

    // 6. Mocked Cloudflare Functions /api/groups/submit execution
    {
      let cfCachePurged = false;
      const cfWrites = [];
      const cfSubmitOut = path.join(repoRoot, `.tmp-gv-cf-submit-${Date.now()}.cjs`);
      tmpFiles.push(cfSubmitOut);

      await esbuild.build({
        entryPoints: [path.join(appRoot, "functions/api/groups/submit.ts")],
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node22",
        outfile: cfSubmitOut,
        plugins: [
          {
            name: "mock-cf-submit-deps",
            setup(build) {
              build.onResolve({ filter: /_firebase-admin$/ }, () => ({ path: "mock-cf-fb-admin", namespace: "mock" }));
              build.onResolve({ filter: /_firestore$/ }, () => ({ path: "mock-cf-firestore", namespace: "mock" }));
              build.onResolve({ filter: /_cache$/ }, () => ({ path: "mock-cf-cache", namespace: "mock" }));

              build.onLoad({ filter: /^mock-cf-fb-admin$/, namespace: "mock" }, () => ({
                contents: `
                  exports.getServiceAccount = () => ({ project_id: "linkcloud-5bb2f" });
                  exports.verifyFirebaseIdToken = async (tok) => {
                    if (tok === "cf.user.token") return { uid: "cf_uid_1", email: "cf@example.com" };
                    throw new Error("bad token");
                  };
                `,
                loader: "js",
              }));
              build.onLoad({ filter: /^mock-cf-firestore$/, namespace: "mock" }, () => ({
                contents: `
                  exports.firestoreGetDoc = async (p) => globalThis.__MOCK_CF_GET__(p);
                  exports.firestoreSetDoc = async (p, d) => { globalThis.__MOCK_CF_WRITES__.push({ path: p, data: d }); };
                  exports.firestoreAddDoc = async (col, d) => { globalThis.__MOCK_CF_WRITES__.push({ path: col + "/mock", data: d }); return "mock_doc_id"; };
                  exports.firestoreRunQueryField = async () => [];
                `,
                loader: "js",
              }));
              build.onLoad({ filter: /^mock-cf-cache$/, namespace: "mock" }, () => ({
                contents: `
                  exports.purgeCfSitemapEdgeCache = async () => { globalThis.__MOCK_CF_PURGE__(); };
                  exports.invalidateCfDirectoryCaches = async () => { globalThis.__MOCK_CF_PURGE__(); };
                `,
                loader: "js",
              }));
            },
          },
        ],
      });

      globalThis.__MOCK_CF_WRITES__ = cfWrites;
      globalThis.__MOCK_CF_PURGE__ = () => {
        cfCachePurged = true;
      };
      globalThis.__MOCK_CF_GET__ = async (p) => {
        if (p === "users/cf_uid_1") return { displayName: "CF User", email: "cf@example.com", status: "active" };
        if (p === "categories/cat-tech") return { id: "cat-tech", name: "Technology", enabled: true };
        if (p === "settings/site") {
          return {
            submissionMode: "signin",
            autoApproveGroups: true,
            groupNameMaxLength: 150,
            groupTaglineMaxLength: 200,
            groupDescriptionMaxLength: 2000,
            groupRulesMaxLength: 2000,
            maxTagsPerGroup: 25,
          };
        }
        return null;
      };

      const { onRequestPost } = require(cfSubmitOut);
      const cfReq = new Request("https://community-link-hub.pages.dev/api/groups/submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer cf.user.token",
        },
        body: JSON.stringify({
          ...baseValidPayload(),
          featured: true,
          pinned: true,
          viewsCount: 500,
        }),
      });
      const cfRes = await onRequestPost({ request: cfReq, env: {} });
      const cfJson = await cfRes.json();
      const cfGroup = cfWrites.find((w) => w.path.startsWith("groups/"));
      const cfOwner = cfWrites.find((w) => w.path.startsWith("groupOwnership/"));

      const cfBadReq = new Request("https://community-link-hub.pages.dev/api/groups/submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer cf.user.token",
        },
        body: JSON.stringify({
          ...baseValidPayload(),
          logoUrl: "javascript:alert(1)",
        }),
      });
      const cfBadRes = await onRequestPost({ request: cfBadReq, env: {} });

      check(
        cfRes.status === 200 &&
          cfJson.status === "approved" &&
          cfCachePurged === true &&
          cfGroup?.data?.featured === false &&
          cfGroup?.data?.viewsCount === 0 &&
          cfGroup?.data?.submittedByEmail === undefined &&
          cfOwner?.data?.submittedByEmail === "cf@example.com" &&
          cfBadRes.status === 400,
        "6. Cloudflare /api/groups/submit parity: anti-tamper, PII isolation, unsafe logoUrl rejection & edge cache purge"
      );

      delete globalThis.__MOCK_CF_WRITES__;
      delete globalThis.__MOCK_CF_PURGE__;
      delete globalThis.__MOCK_CF_GET__;
    }

    // 7. Static Read-Only Client vs Server vs Applet Rules vs Root Rules Audit
    {
      const rootRules = fs.readFileSync(path.join(repoRoot, "firestore.rules"), "utf8");
      const appRules = fs.readFileSync(path.join(appRoot, "firestore.rules"), "utf8");
      const defaultsMatch =
        DEFAULT_SITE_SETTINGS.groupNameMaxLength === 100 &&
        DEFAULT_SITE_SETTINGS.groupTaglineMaxLength === 120 &&
        DEFAULT_SITE_SETTINGS.groupDescriptionMaxLength === 500 &&
        DEFAULT_SITE_SETTINGS.groupRulesMaxLength === 1000 &&
        DEFAULT_SITE_SETTINGS.maxTagsPerGroup === 10;

      const upperCapsMatch =
        groupValMod.MAX_GROUP_NAME_UPPER === 150 &&
        groupValMod.MAX_GROUP_TAGLINE_UPPER === 200 &&
        groupValMod.MAX_GROUP_DESCRIPTION_UPPER === 2000 &&
        groupValMod.MAX_GROUP_RULES_UPPER === 2000 &&
        groupValMod.MAX_GROUP_TAGS_UPPER === 25;

      const bothRulesMatchOptionA =
        appRules.includes("incoming().name.size() <= 150") &&
        appRules.includes("incoming().tagline.size() <= 200") &&
        appRules.includes("incoming().description.size() <= 2000") &&
        appRules.includes("incoming().rules.size() <= 2000") &&
        appRules.includes("incoming().tags.size() <= 25") &&
        rootRules === appRules;

      const bothDefaultDenyCms =
        !rootRules.includes("match /cms_pages") && !appRules.includes("match /cms_pages");

      check(
        defaultsMatch && upperCapsMatch && bothRulesMatchOptionA && bothDefaultDenyCms,
        "7. Client/Server/Rules audit: Root & Applet rules byte-identical and match Option A (150/200/2000/2000/25); both default-deny cms_*"
      );
    }
  } finally {
    for (const f of tmpFiles) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Test suite fatal error:", err);
  process.exit(1);
});
