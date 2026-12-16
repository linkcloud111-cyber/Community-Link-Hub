#!/usr/bin/env node
"use strict";

/**
 * Phase F6 Verification Suite — Location Cascade, Custom City Request Flow & LOC-01 Edge SEO Guard
 */

const assert = require("assert");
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
    define: { "import.meta.env": "{}" },
    alias: { "@": path.join(ROOT, "artifacts/linkcloud/src") },
  });
  return out;
}

function createMemoryStore(initial = {}) {
  const docs = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
  let seq = 1;
  return {
    docs,
    async getDoc(p) {
      const v = docs.get(p);
      return v === undefined ? null : JSON.parse(JSON.stringify(v));
    },
    async setDoc(p, d, merge = true) {
      if (merge && docs.has(p)) docs.set(p, { ...docs.get(p), ...JSON.parse(JSON.stringify(d)) });
      else docs.set(p, JSON.parse(JSON.stringify(d)));
    },
    async deleteDoc(p) {
      docs.delete(p);
    },
    async addDoc(col, d) {
      const id = `doc_${seq++}`;
      docs.set(`${col}/${id}`, JSON.parse(JSON.stringify(d)));
      return id;
    },
  };
}

async function main() {
  const locCoreBundle = bundleModule("artifacts/linkcloud/src/server/locations-core.ts", "f6-loc-core");
  const edgeSeoBundle = bundleModule("artifacts/linkcloud/src/lib/edge-seo.ts", "f6-edge-seo");
  const locCore = require(locCoreBundle);
  const edgeSeo = require(edgeSeoBundle);

  let passed = 0;
  let failed = 0;
  const tests = [];
  const test = (name, fn) => tests.push({ name, fn });

  const sampleGroup = {
    id: "grp_1",
    name: "Tech Builders India",
    platform: "WhatsApp",
    categoryName: "Technology",
    language: "English",
    state: "Kerala",
    district: "Ernakulam",
    city: "Kochi",
    description: "A moderated community for software builders and learners across India.",
    status: "approved",
    hidden: false,
    linkStatus: "active",
  };

  // 1. LOC-01: edge-seo.ts hides group.state when showGroupLocation === false or stateFilterEnabled === false or group.showGroupLocation === false or state disabled
  test("LOC-01: edge-seo emits state when visible & enabled", () => {
    const res = edgeSeo.buildEdgeSeoForRequest({
      requestUrl: "https://community-link-hub.pages.dev/groups/grp_1",
      rawSettings: { showGroupLocation: true, filterSettings: { stateFilterEnabled: true } },
      group: sampleGroup,
    });
    assert.strictEqual(res.status, 200);
    assert(res.fallbackHtml.includes("Kerala"), "Expected Kerala in fallbackHtml when enabled");
  });

  test("LOC-01: edge-seo suppresses group.state when siteSettings.showGroupLocation === false", () => {
    const res = edgeSeo.buildEdgeSeoForRequest({
      requestUrl: "https://community-link-hub.pages.dev/groups/grp_1",
      rawSettings: { showGroupLocation: false, filterSettings: { stateFilterEnabled: true } },
      group: sampleGroup,
    });
    assert(!res.fallbackHtml.includes("Kerala"), "Leaked Kerala when showGroupLocation === false");
  });

  test("LOC-01: edge-seo suppresses group.state when stateFilterEnabled === false", () => {
    const res = edgeSeo.buildEdgeSeoForRequest({
      requestUrl: "https://community-link-hub.pages.dev/groups/grp_1",
      rawSettings: { showGroupLocation: true, filterSettings: { stateFilterEnabled: false } },
      group: sampleGroup,
    });
    assert(!res.fallbackHtml.includes("Kerala"), "Leaked Kerala when stateFilterEnabled === false");
  });

  test("LOC-01: edge-seo suppresses group.state when group.showGroupLocation === false", () => {
    const res = edgeSeo.buildEdgeSeoForRequest({
      requestUrl: "https://community-link-hub.pages.dev/groups/grp_1",
      rawSettings: { showGroupLocation: true, filterSettings: { stateFilterEnabled: true } },
      group: { ...sampleGroup, showGroupLocation: false },
    });
    assert(!res.fallbackHtml.includes("Kerala"), "Leaked Kerala when group.showGroupLocation === false");
  });

  test("LOC-01: edge-seo suppresses group.state when state is in disabledLocations", () => {
    const res = edgeSeo.buildEdgeSeoForRequest({
      requestUrl: "https://community-link-hub.pages.dev/groups/grp_1",
      rawSettings: { showGroupLocation: true, filterSettings: { stateFilterEnabled: true } },
      disabledLocations: { states: [{ id: "kerala", name: "Kerala", enabled: false }] },
      group: sampleGroup,
    });
    assert(!res.fallbackHtml.includes("Kerala"), "Leaked Kerala when state is disabled");
  });

  // 2. submitCityRequest validation, deduplication, and rate limiting
  test("submitCityRequest validates required State, District, City and blocks HTML", async () => {
    const store = createMemoryStore();
    assert.strictEqual((await locCore.submitCityRequest({ store, state: "", district: "Pune", cityName: "Baramati" })).status, 400);
    assert.strictEqual((await locCore.submitCityRequest({ store, state: "Maharashtra", district: "", cityName: "Baramati" })).status, 400);
    assert.strictEqual((await locCore.submitCityRequest({ store, state: "Maharashtra", district: "Pune", cityName: "A" })).status, 400);
    assert.strictEqual((await locCore.submitCityRequest({ store, state: "Maharashtra", district: "Pune", cityName: "<script>" })).status, 400);
  });

  test("submitCityRequest persists normalized request and deduplicates repeat pending requests (case-insensitive)", async () => {
    const store = createMemoryStore();
    const t0 = 1700020000000;
    const r1 = await locCore.submitCityRequest({
      store,
      state: "Maharashtra",
      district: "Pune",
      cityName: "  New   Town  ",
      uid: "u1",
      email: "User@Gmail.com",
      nowMs: t0,
    });
    assert.strictEqual(r1.ok, true);
    assert.strictEqual(r1.duplicate, false);
    const saved = await store.getDoc(`cityRequests/${r1.id}`);
    assert.strictEqual(saved.cityName, "New Town");
    assert.strictEqual(saved.status, "pending");
    assert.strictEqual(saved.requestedByEmail, "user@gmail.com");

    const r2 = await locCore.submitCityRequest({
      store,
      state: "maharashtra",
      district: "pune",
      cityName: "new town",
      uid: "u1",
      nowMs: t0 + 15_000,
    });
    assert.strictEqual(r2.ok, true);
    assert.strictEqual(r2.duplicate, true);
    assert.strictEqual(r2.id, r1.id);
  });

  test("submitCityRequest returns duplicate=true if active city already exists", async () => {
    const store = createMemoryStore({
      "cities/kerala-ernakulam-kochi": { name: "Kochi", enabled: true, status: "active" },
    });
    const r = await locCore.submitCityRequest({
      store,
      state: "Kerala",
      district: "Ernakulam",
      cityName: "Kochi",
      uid: "u2",
      nowMs: 1700030000000,
    });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.duplicate, true);
  });

  test("submitCityRequest rate limits excessive requests per IP (5/hr)", async () => {
    const store = createMemoryStore();
    const base = 1700040000000;
    for (let i = 1; i <= 5; i++) {
      const ok = await locCore.submitCityRequest({
        store,
        state: "Kerala",
        district: "Ernakulam",
        cityName: `Town ${i}`,
        clientIp: "203.0.113.77",
        nowMs: base + i * 20_000,
      });
      assert.strictEqual(ok.ok, true, `Request #${i} should pass`);
    }
    const blocked = await locCore.submitCityRequest({
      store,
      state: "Kerala",
      district: "Ernakulam",
      cityName: "Town 6",
      clientIp: "203.0.113.77",
      nowMs: base + 120_000,
    });
    assert.strictEqual(blocked.ok, false);
    assert.strictEqual(blocked.status, 429);
  });

  // 3. Static contracts for strict cascade, single toggle, and queue UI
  test("Strict State > District > City cascade & CityRequestInline wired in forms + single Group card location toggle", () => {
    const src = (rel) => fs.readFileSync(path.join(ROOT, "artifacts/linkcloud/src", rel), "utf8");
    for (const rel of [
      "pages/submit.tsx",
      "pages/dashboard-submit.tsx",
      "pages/dashboard-edit.tsx",
      "components/dashboard/EditProfileModal.tsx",
    ]) {
      const text = src(rel);
      assert(text.includes("Select District First"), `${rel} missing 'Select District First' prompt`);
      assert(text.includes("CityRequestInline"), `${rel} missing CityRequestInline`);
      assert(!text.includes("activeStates"), `${rel} must not use activeStates`);
    }
    const adminGroups = src("pages/admin-groups.tsx");
    assert(adminGroups.includes("editGroup.state && editGroup.district"), "admin-groups.tsx missing strict district guard");

    const adminLoc = src("pages/admin-locations.tsx");
    assert(adminLoc.includes("Custom City Approval Queue"), "admin-locations.tsx missing City Requests queue");
    assert(adminLoc.includes("approveCityRequestFirestore"), "admin-locations.tsx missing approveCityRequestFirestore");
    assert(adminLoc.includes("rejectCityRequestFirestore"), "admin-locations.tsx missing rejectCityRequestFirestore");

    const adminSettings = src("pages/admin-settings.tsx");
    assert(adminSettings.includes('title="Group card location"'), "admin-settings.tsx missing Group card location toggle");
    const toggleMatches = adminSettings.match(/showGroupLocation:\s*s\.showGroupLocation/g) || [];
    assert.strictEqual(toggleMatches.length, 1, `Expected exactly 1 showGroupLocation toggle, found ${toggleMatches.length}`);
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

  fs.rmSync(locCoreBundle, { force: true });
  fs.rmSync(edgeSeoBundle, { force: true });

  console.log(`\nF6 LOCATION SUITE: ${passed}/${tests.length} PASSED (${failed} FAILED)`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
