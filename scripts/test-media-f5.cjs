#!/usr/bin/env node
"use strict";

/**
 * Phase F5 Verification Suite — ₹0 Cloudinary-Only Signed Media CRUD
 * Tests media-core.ts & cloudinary.ts offline via esbuild + mocked fetch/store.
 */

const assert = require("assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { buildSync } = require("esbuild");

const ROOT = path.resolve(__dirname, "..");

function bundleModule(entryRelative, prefix) {
  const out = path.join(ROOT, `.tmp-${prefix}-${process.pid}.cjs`);
  buildSync({
    entryPoints: [path.join(ROOT, entryRelative)],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: out,
    logLevel: "silent",
    define: {
      "import.meta.env": "{}",
    },
    alias: {
      "@": path.join(ROOT, "artifacts/linkcloud/src"),
    },
  });
  return out;
}

function createMemoryStore(initial = {}) {
  const docs = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
  const collections = new Map();
  let seq = 1;
  return {
    docs,
    collections,
    async getDoc(docPath) {
      const val = docs.get(docPath);
      return val === undefined ? null : JSON.parse(JSON.stringify(val));
    },
    async setDoc(docPath, data, merge = true) {
      if (merge && docs.has(docPath)) {
        docs.set(docPath, { ...docs.get(docPath), ...JSON.parse(JSON.stringify(data)) });
      } else {
        docs.set(docPath, JSON.parse(JSON.stringify(data)));
      }
    },
    async deleteDoc(docPath) {
      docs.delete(docPath);
    },
    async addDoc(colPath, data) {
      const id = `doc_${seq++}`;
      const list = collections.get(colPath) || [];
      list.push({ id, ...JSON.parse(JSON.stringify(data)) });
      collections.set(colPath, list);
      docs.set(`${colPath}/${id}`, JSON.parse(JSON.stringify(data)));
      return id;
    },
  };
}

function makeJsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
    async text() {
      return JSON.stringify(body);
    },
  };
}

async function main() {
  const mediaBundle = bundleModule("artifacts/linkcloud/src/server/media-core.ts", "f5-media-core");
  const media = require(mediaBundle);

  const clientBundle = bundleModule("artifacts/linkcloud/src/lib/cloudinary.ts", "f5-cloudinary-client");
  const client = require(clientBundle);

  let passed = 0;
  let failed = 0;
  const tests = [];
  function test(name, fn) {
    tests.push({ name, fn });
  }

  const baseEnv = {
    CLOUDINARY_CLOUD_NAME: "demo-cloud",
    CLOUDINARY_API_KEY: "1234567890",
    CLOUDINARY_API_SECRET: "super-secret-signing-value",
    TURNSTILE_SITE_KEY: "ts-site-key",
    TURNSTILE_SECRET_KEY: "ts-secret-key",
  };

  // 1. extractCloudinaryPublicId & isValidManagedPublicId
  test("extractCloudinaryPublicId handles plain ID, standard URL, transformed URL, non-Cloudinary URL", () => {
    assert.strictEqual(
      media.extractCloudinaryPublicId("linkcloud/avatars/u1/avatar_1_abc"),
      "linkcloud/avatars/u1/avatar_1_abc"
    );
    assert.strictEqual(
      media.extractCloudinaryPublicId("linkcloud/avatars/u1/avatar_1_abc.webp"),
      "linkcloud/avatars/u1/avatar_1_abc"
    );
    assert.strictEqual(
      media.extractCloudinaryPublicId(
        "https://res.cloudinary.com/demo-cloud/image/upload/v1700000/linkcloud/groups/u2/logo_99.png"
      ),
      "linkcloud/groups/u2/logo_99"
    );
    assert.strictEqual(
      media.extractCloudinaryPublicId(
        "https://res.cloudinary.com/demo-cloud/image/upload/c_limit,w_800,q_auto,f_auto/v123/linkcloud/groups/u2/logo_99.webp?v=2#top"
      ),
      "linkcloud/groups/u2/logo_99"
    );
    assert.strictEqual(
      media.extractCloudinaryPublicId("https://images.unsplash.com/photo-123"),
      ""
    );
    assert.strictEqual(media.extractCloudinaryPublicId(""), "");
    assert.strictEqual(client.extractCloudinaryPublicId("linkcloud/site/banner.jpg"), "linkcloud/site/banner");
  });

  test("isValidManagedPublicId accepts valid linkcloud/* and rejects traversal/outside", () => {
    assert.strictEqual(media.isValidManagedPublicId("linkcloud/avatars/user_1/a.png".replace(".png", "")), true);
    assert.strictEqual(media.isValidManagedPublicId("linkcloud/groups/visitors/logo_1_ab"), true);
    assert.strictEqual(media.isValidManagedPublicId("linkcloud/avatars/../secret"), false);
    assert.strictEqual(media.isValidManagedPublicId("other/avatars/u1/a"), false);
    assert.strictEqual(media.isValidManagedPublicId("/linkcloud/avatars/u1/a"), false);
    assert.strictEqual(media.isValidManagedPublicId("linkcloud\\avatars\\u1"), false);
  });

  // 2. buildCloudinarySignature
  test("buildCloudinarySignature matches exact SHA-1 of sorted k=v pairs + apiSecret", async () => {
    const params = {
      timestamp: 1700000000,
      folder: "linkcloud/avatars/u1",
      allowed_formats: "jpg,jpeg,png,webp",
      public_id: "avatar_1_abc",
    };
    const expected = crypto
      .createHash("sha1")
      .update("allowed_formats=jpg,jpeg,png,webp&folder=linkcloud/avatars/u1&public_id=avatar_1_abc&timestamp=1700000000mysecret")
      .digest("hex");
    const actual = await media.buildCloudinarySignature(params, "mysecret");
    assert.strictEqual(actual, expected);
  });

  // 3. signMediaUpload fail-closed checks
  test("signMediaUpload blocks with 503 when uploadsPaused === true", async () => {
    const store = createMemoryStore({
      "settings/site": { cloudinarySettings: { enabled: true, uploadsPaused: true, uploadsPausedReason: "Paused for test" } },
    });
    const res = await media.signMediaUpload({
      store,
      env: baseEnv,
      kind: "avatar",
      uid: "u1",
      contentType: "image/png",
      fileSize: 1024,
    });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 503);
    assert.strictEqual(res.code, "UPLOADS_PAUSED");
    assert.strictEqual(res.error, "Paused for test");
  });

  test("signMediaUpload blocks with 503 when enabled === false", async () => {
    const store = createMemoryStore({
      "settings/site": { cloudinarySettings: { enabled: false, cloudName: "demo-cloud" } },
    });
    const res = await media.signMediaUpload({
      store,
      env: baseEnv,
      kind: "group_logo",
      uid: "u1",
      contentType: "image/png",
      fileSize: 1024,
    });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 503);
    assert.strictEqual(res.code, "UPLOADS_DISABLED");
  });

  test("signMediaUpload blocks with 503 when server secrets are missing", async () => {
    const store = createMemoryStore({ "settings/site": { cloudinarySettings: { enabled: true } } });
    const res = await media.signMediaUpload({
      store,
      env: { CLOUDINARY_CLOUD_NAME: "demo-cloud" },
      kind: "avatar",
      uid: "u1",
      contentType: "image/png",
      fileSize: 1024,
    });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.status, 503);
    assert.strictEqual(res.code, "MEDIA_NOT_CONFIGURED");
  });

  test("signMediaUpload enforces RBAC for site_asset and avatar", async () => {
    const store = createMemoryStore({ "settings/site": { cloudinarySettings: { enabled: true } } });
    const r1 = await media.signMediaUpload({ store, env: baseEnv, kind: "site_asset", uid: "u1", isWebmaster: false });
    assert.strictEqual(r1.ok, false);
    assert.strictEqual(r1.status, 403);

    const r2 = await media.signMediaUpload({ store, env: baseEnv, kind: "avatar", uid: null });
    assert.strictEqual(r2.ok, false);
    assert.strictEqual(r2.status, 401);

    const r3 = await media.signMediaUpload({ store, env: baseEnv, kind: "site_asset", uid: "wm1", isWebmaster: true, contentType: "image/webp", fileSize: 2048 });
    assert.strictEqual(r3.ok, true);
    assert.strictEqual(r3.data.folder, "linkcloud/site");
  });

  test("signMediaUpload rejects avatar > 1 MB, group_logo > 2 MB, and SVG", async () => {
    const store = createMemoryStore({ "settings/site": { cloudinarySettings: { enabled: true } } });
    const bigAvatar = await media.signMediaUpload({
      store,
      env: baseEnv,
      kind: "avatar",
      uid: "u1",
      contentType: "image/jpeg",
      fileSize: 1024 * 1024 + 1,
    });
    assert.strictEqual(bigAvatar.ok, false);
    assert.strictEqual(bigAvatar.status, 400);
    assert.strictEqual(bigAvatar.code, "FILE_TOO_LARGE");

    const bigLogo = await media.signMediaUpload({
      store,
      env: baseEnv,
      kind: "group_logo",
      uid: "u1",
      contentType: "image/png",
      fileSize: 2 * 1024 * 1024 + 1,
    });
    assert.strictEqual(bigLogo.ok, false);
    assert.strictEqual(bigLogo.status, 400);

    const svg = await media.signMediaUpload({
      store,
      env: baseEnv,
      kind: "avatar",
      uid: "u1",
      contentType: "image/svg+xml",
      fileSize: 500,
    });
    assert.strictEqual(svg.ok, false);
    assert.strictEqual(svg.status, 400);
    assert.strictEqual(svg.code, "INVALID_FILE_TYPE");

    // Client validator parity
    assert.strictEqual(client.validateImageFile({ size: 1024 * 1024 + 1, type: "image/png" }, { kind: "avatar" }).valid, false);
    assert.strictEqual(client.validateImageFile({ size: 900 * 1024, type: "image/png" }, { kind: "avatar" }).valid, true);
  });

  test("signMediaUpload returns valid signature & user-scoped folder for authenticated user", async () => {
    const store = createMemoryStore({ "settings/site": { cloudinarySettings: { enabled: true } } });
    const nowMs = 1700000000000;
    const res = await media.signMediaUpload({
      store,
      env: baseEnv,
      kind: "avatar",
      uid: "user_42",
      contentType: "image/webp",
      fileSize: 400000,
      nowMs,
    });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.data.folder, "linkcloud/avatars/user_42");
    assert(res.data.fullPublicId.startsWith("linkcloud/avatars/user_42/avatar_"));
    assert.strictEqual(res.data.apiKey, "1234567890");
    assert.strictEqual(res.data.maxBytes, 1024 * 1024);
    assert.strictEqual(res.data.visitorTurnstileGrant, undefined);
    const expectedSig = await media.buildCloudinarySignature(
      {
        allowed_formats: res.data.allowedFormats,
        folder: res.data.folder,
        public_id: res.data.publicId,
        timestamp: res.data.timestamp,
      },
      baseEnv.CLOUDINARY_API_SECRET
    );
    assert.strictEqual(res.data.signature, expectedSig);
  });

  // 4. Visitor group_logo + Turnstile + single-use grant
  test("Visitor group_logo rejected when submissionMode !== public, or missing Turnstile, succeeds with mocked Turnstile & issues single-use IP-bound grant", async () => {
    const closedStore = createMemoryStore({
      "settings/site": { submissionMode: "authenticated", cloudinarySettings: { enabled: true } },
    });
    const rClosed = await media.signMediaUpload({
      store: closedStore,
      env: baseEnv,
      kind: "group_logo",
      uid: null,
      clientIp: "203.0.113.10",
    });
    assert.strictEqual(rClosed.ok, false);
    assert.strictEqual(rClosed.status, 401);

    const pubStore = createMemoryStore({
      "settings/site": { submissionMode: "public", allowPublicSubmissions: true, cloudinarySettings: { enabled: true } },
    });
    const rNoTs = await media.signMediaUpload({
      store: pubStore,
      env: baseEnv,
      kind: "group_logo",
      uid: null,
      clientIp: "203.0.113.10",
    });
    assert.strictEqual(rNoTs.ok, false);
    assert.strictEqual(rNoTs.status, 400);
    assert.strictEqual(rNoTs.code, "TURNSTILE_REQUIRED");

    const origFetch = global.fetch;
    global.fetch = async (url) => {
      if (String(url).includes("challenges.cloudflare.com/turnstile")) {
        return makeJsonResponse({ success: true });
      }
      throw new Error(`Unexpected live fetch to ${url}`);
    };
    try {
      const nowMs = 1700001000000;
      const rOk = await media.signMediaUpload({
        store: pubStore,
        env: baseEnv,
        kind: "group_logo",
        uid: null,
        clientIp: "203.0.113.10",
        turnstileToken: "valid-mock-token",
        contentType: "image/png",
        fileSize: 50000,
        nowMs,
      });
      assert.strictEqual(rOk.ok, true);
      assert.strictEqual(rOk.data.folder, "linkcloud/groups/visitors");
      assert(typeof rOk.data.visitorTurnstileGrant === "string" && rOk.data.visitorTurnstileGrant.length >= 32);

      // Mismatched IP rejected (grant stays unconsumed for right IP? check)
      const wrongIp = await media.consumeVisitorTurnstileGrant({
        store: pubStore,
        grant: rOk.data.visitorTurnstileGrant,
        clientIp: "198.51.100.2",
        nowMs: nowMs + 1000,
      });
      assert.strictEqual(wrongIp, false);

      // Matching IP accepted once
      const rightIp = await media.consumeVisitorTurnstileGrant({
        store: pubStore,
        grant: rOk.data.visitorTurnstileGrant,
        clientIp: "203.0.113.10",
        nowMs: nowMs + 1000,
      });
      assert.strictEqual(rightIp, true);

      // Replay rejected
      const replay = await media.consumeVisitorTurnstileGrant({
        store: pubStore,
        grant: rOk.data.visitorTurnstileGrant,
        clientIp: "203.0.113.10",
        nowMs: nowMs + 2000,
      });
      assert.strictEqual(replay, false);

      // Expired grant rejected
      const rOk2 = await media.signMediaUpload({
        store: pubStore,
        env: baseEnv,
        kind: "group_logo",
        uid: null,
        clientIp: "203.0.113.10",
        turnstileToken: "valid-mock-token-2",
        nowMs,
      });
      const expired = await media.consumeVisitorTurnstileGrant({
        store: pubStore,
        grant: rOk2.data.visitorTurnstileGrant,
        clientIp: "203.0.113.10",
        nowMs: nowMs + 6 * 60 * 1000,
      });
      assert.strictEqual(expired, false);
    } finally {
      global.fetch = origFetch;
    }
  });

  // 5. deleteMediaAssetAuthorized
  test("deleteMediaAssetAuthorized enforces prefix ownership, webmaster override, and rejects invalid paths", async () => {
    const store = createMemoryStore({ "settings/site": {} });
    const destroyCalls = [];
    const mockFetch = async (url, init) => {
      destroyCalls.push({ url: String(url), body: String(init?.body || "") });
      return makeJsonResponse({ result: "ok" });
    };

    // Owner deleting own avatar -> ok
    const own = await media.deleteMediaAssetAuthorized({
      store,
      env: baseEnv,
      publicIdOrUrl: "linkcloud/avatars/u1/avatar_1",
      uid: "u1",
      isWebmaster: false,
      fetchFn: mockFetch,
    });
    assert.strictEqual(own.ok, true);
    assert.strictEqual(destroyCalls.length, 1);

    // Non-owner deleting u2 -> 403
    const other = await media.deleteMediaAssetAuthorized({
      store,
      env: baseEnv,
      publicIdOrUrl: "linkcloud/avatars/u2/avatar_2",
      uid: "u1",
      isWebmaster: false,
      fetchFn: mockFetch,
    });
    assert.strictEqual(other.ok, false);
    assert.strictEqual(other.status, 403);

    // Webmaster deleting u2 -> ok
    const wm = await media.deleteMediaAssetAuthorized({
      store,
      env: baseEnv,
      publicIdOrUrl: "https://res.cloudinary.com/demo-cloud/image/upload/v1/linkcloud/groups/u2/logo_2.png",
      uid: "wm1",
      isWebmaster: true,
      fetchFn: mockFetch,
    });
    assert.strictEqual(wm.ok, true);
    assert.strictEqual(destroyCalls.length, 2);

    // Traversal -> 400
    const bad = await media.deleteMediaAssetAuthorized({
      store,
      env: baseEnv,
      publicIdOrUrl: "linkcloud/avatars/../etc",
      uid: "wm1",
      isWebmaster: true,
      fetchFn: mockFetch,
    });
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.status, 400);

    // Outside linkcloud via Cloudinary URL -> 400
    const outside = await media.deleteMediaAssetAuthorized({
      store,
      env: baseEnv,
      publicIdOrUrl: "https://res.cloudinary.com/demo-cloud/image/upload/v1/foreign/pic.png",
      uid: "wm1",
      isWebmaster: true,
      fetchFn: mockFetch,
    });
    assert.strictEqual(outside.ok, false);
    assert.strictEqual(outside.status, 400);

    // Non-managed external URL -> skipped
    const skip = await media.deleteMediaAssetAuthorized({
      store,
      env: baseEnv,
      publicIdOrUrl: "https://example.com/pic.png",
      uid: "u1",
      isWebmaster: false,
      fetchFn: mockFetch,
    });
    assert.strictEqual(skip.ok, true);
    assert.strictEqual(skip.skipped, true);
  });

  // 6. getCloudinaryUsage caching & threshold alerts
  test("getCloudinaryUsage handles unconfigured, 15m cache, forceRefresh, 70% warning dedup, and 90% auto-pause", async () => {
    const store = createMemoryStore({ "settings/site": { cloudinarySettings: { enabled: true, uploadsPaused: false } } });
    const unconf = await media.getCloudinaryUsage({ store, env: {} });
    assert.strictEqual(unconf.configured, false);

    let fetchCount = 0;
    let currentPct = 40;
    const mockFetch = async () => {
      fetchCount++;
      return makeJsonResponse({
        plan: "Free",
        credits: { usage: (25 * currentPct) / 100, limit: 25, used_percent: currentPct },
        storage: { usage: 1024 * 1024 * 50, used_percent: 10 },
        bandwidth: { usage: 1024 * 1024 * 120, used_percent: 15 },
        transformations: { usage: 500, used_percent: 5 },
        resources: 88,
      });
    };

    const t0 = 1700010000000;
    const s1 = await media.getCloudinaryUsage({ store, env: baseEnv, nowMs: t0, fetchFn: mockFetch });
    assert.strictEqual(s1.configured, true);
    assert.strictEqual(s1.cached, false);
    assert.strictEqual(s1.alertLevel, "ok");
    assert.strictEqual(fetchCount, 1);

    // Within 15m -> cached
    const s2 = await media.getCloudinaryUsage({ store, env: baseEnv, nowMs: t0 + 5 * 60 * 1000, fetchFn: mockFetch });
    assert.strictEqual(s2.cached, true);
    assert.strictEqual(fetchCount, 1);

    // forceRefresh at 72% -> warning audit log once per 24h
    currentPct = 72;
    const s3 = await media.getCloudinaryUsage({ store, env: baseEnv, nowMs: t0 + 6 * 60 * 1000, forceRefresh: true, fetchFn: mockFetch });
    assert.strictEqual(s3.cached, false);
    assert.strictEqual(s3.alertLevel, "warning");
    assert.strictEqual(fetchCount, 2);
    assert.strictEqual((store.collections.get("audit_logs") || []).length, 1);

    // Another forceRefresh 1 hour later still at 72% -> NO duplicate warning
    await media.getCloudinaryUsage({ store, env: baseEnv, nowMs: t0 + 60 * 60 * 1000, forceRefresh: true, fetchFn: mockFetch });
    assert.strictEqual((store.collections.get("audit_logs") || []).length, 1);

    // Cross 92% -> auto-pause & flips settings/site.cloudinarySettings.uploadsPaused = true
    currentPct = 92;
    const s4 = await media.getCloudinaryUsage({ store, env: baseEnv, nowMs: t0 + 2 * 60 * 60 * 1000, forceRefresh: true, fetchFn: mockFetch });
    assert.strictEqual(s4.alertLevel, "paused");
    assert.strictEqual(s4.uploadsPaused, true);
    assert.strictEqual(s4.autoPausedTriggered, true);
    const updatedSite = await store.getDoc("settings/site");
    assert.strictEqual(updatedSite.cloudinarySettings.uploadsPaused, true);
    assert.strictEqual((store.collections.get("audit_logs") || []).length, 2);
  });

  // 7. Static source assertions
  test("Static checks: zero firebase/storage in src/, no Firebase Storage in admin-settings.tsx, deferred upload in submit.tsx", () => {
    const srcRoot = path.join(ROOT, "artifacts/linkcloud/src");
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (fs.statSync(full).isDirectory()) walk(full);
        else if (entry.endsWith(".ts") || entry.endsWith(".tsx")) {
          const text = fs.readFileSync(full, "utf8");
          assert(!text.includes("firebase/storage"), `Found firebase/storage in ${full}`);
        }
      }
    };
    walk(srcRoot);

    const adminSettings = fs.readFileSync(path.join(srcRoot, "pages/admin-settings.tsx"), "utf8");
    assert(!adminSettings.includes("Firebase Storage"), "admin-settings.tsx still mentions Firebase Storage");
    assert(!adminSettings.includes("CLOUDINARY_API_SECRET"), "admin-settings.tsx leaks CLOUDINARY_API_SECRET literal");
    assert(!adminSettings.includes("api_secret"), "admin-settings.tsx leaks api_secret literal");
    assert(adminSettings.includes("uploadsPaused"), "admin-settings.tsx missing Emergency Upload Pause toggle");
    assert(adminSettings.includes("/api/media/usage"), "admin-settings.tsx missing /api/media/usage monitor");

    const submitPage = fs.readFileSync(path.join(srcRoot, "pages/submit.tsx"), "utf8");
    assert(submitPage.includes("pendingLogoFile"), "submit.tsx missing deferred pendingLogoFile state");
    assert(submitPage.includes("URL.createObjectURL"), "submit.tsx missing local preview URL.createObjectURL");
    assert(submitPage.includes("URL.revokeObjectURL"), "submit.tsx missing URL.revokeObjectURL cleanup");
  });

  for (const t of tests) {
    try {
      await t.fn();
      passed++;
      console.log(`[PASS] ${t.name}`);
    } catch (err) {
      failed++;
      console.error(`[FAIL] ${t.name}: ${err.message}`);
    }
  }

  fs.rmSync(mediaBundle, { force: true });
  fs.rmSync(clientBundle, { force: true });

  console.log(`\nF5 MEDIA SUITE: ${passed}/${tests.length} PASSED (${failed} FAILED)`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
