/**
 * K-Pack TDD Regression Suite (K1 - K5)
 * Verifies:
 *  - K1: Official Channels single module, strict https:// per-platform validation,
 *        master + per-channel switches, empty block suppression, footer/contact/about/JSON-LD sameAs parity
 *  - K2: Truthful global copy scanner (defaults, fallbacks, templates, index.html, edge-seo)
 *  - K3: Visitor submit flow (draft sessionStorage 24h TTL, mode x auth matrix,
 *        no "17. Final Submit", auth/validation before upload, progress steps, top-layer toast z-index)
 *  - K4: Always current info (version.json build output, _headers revalidation,
 *        UpdateAvailableBanner, useFreshList/ListFreshnessBar, UPDATE_PROPAGATION.md)
 *  - K5: Email self-check table in Settings > Email & docs/LIVE_TEST_SCRIPT.md
 *
 * Strictly offline & mocked. Zero live calls.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const esbuild = require("esbuild");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "artifacts/linkcloud/src");

function readRel(rel) {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

function loadTsModule(relPath) {
  const abs = path.join(ROOT, relPath);
  const res = esbuild.buildSync({
    entryPoints: [abs],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    logLevel: "silent",
    alias: { "@": SRC },
  });
  const code = res.outputFiles[0].text;
  const mod = { exports: {} };
  const fn = new Function("require", "module", "exports", "__filename", "__dirname", code);
  fn(require, mod, mod.exports, abs, path.dirname(abs));
  return mod.exports;
}

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    results.push({ name, ok: false, error: err && err.message ? err.message : String(err) });
    console.log(`  [FAIL] ${name} :: ${err && err.message ? err.message : String(err)}`);
  }
}

(async () => {
  console.log("=== K-PACK TDD VERIFICATION SUITE (K1 - K5) ===");

  // K1: Official Channels single module & switches
  await test("K1-1: social-channels.ts enforces strict https:// & platform hosts, master & per-channel switches", () => {
    const mod = loadTsModule("artifacts/linkcloud/src/lib/social-channels.ts");
    assert.equal(typeof mod.resolveOfficialChannels, "function");
    assert.equal(typeof mod.validateOfficialChannelUrl, "function");
    assert.equal(mod.OFFICIAL_CHANNELS.length, 9);

    // Rejects #, http://, placeholders, empty, wrong host
    assert.equal(mod.validateOfficialChannelUrl("whatsapp", "#").valid, false);
    assert.equal(mod.validateOfficialChannelUrl("whatsapp", "http://whatsapp.com/channel/abc").valid, false);
    assert.equal(mod.validateOfficialChannelUrl("whatsapp", "https://example.com/channel/abc").valid, false);
    assert.equal(mod.validateOfficialChannelUrl("whatsapp", "https://evil.com/whatsapp").valid, false);
    assert.equal(mod.validateOfficialChannelUrl("whatsapp", "https://whatsapp.com/channel/0029VaAbCdEf").valid, true);
    assert.equal(mod.validateOfficialChannelUrl("telegram", "https://t.me/linkcloud_india").valid, true);
    assert.equal(mod.validateOfficialChannelUrl("twitter", "https://x.com/linkcloud").valid, true);
    assert.equal(mod.validateOfficialChannelUrl("twitter", "https://twitter.com/linkcloud").valid, true);
    assert.equal(mod.validateOfficialChannelUrl("youtube", "https://youtube.com/@linkcloud").valid, true);
    assert.equal(mod.validateOfficialChannelUrl("github", "https://github.com/linkcloud").valid, true);

    // Blank defaults yield empty list
    assert.deepEqual(mod.resolveOfficialChannels({}), []);

    // Master switch OFF hides all channels even with valid URLs
    const sample = {
      whatsappUrl: "https://whatsapp.com/channel/0029VaTest",
      telegramUrl: "https://t.me/linkcloud_test",
      youtubeUrl: "https://evil.example/notyoutube",
      officialChannelsEnabled: false,
    };
    assert.deepEqual(mod.resolveOfficialChannels(sample), []);

    // Master ON + per-channel toggle hides disabled channel & invalid host
    const partial = mod.resolveOfficialChannels({
      ...sample,
      officialChannelsEnabled: true,
      officialChannelsVisibility: { whatsapp: false, telegram: true, youtube: true },
    });
    assert.equal(partial.length, 1);
    assert.equal(partial[0].key, "telegram");
  });

  await test("K1-2: Settings schema, bootstrap, reset manifest, footer, contact, about, SEO sameAs share social-channels.ts", () => {
    const types = readRel("artifacts/linkcloud/src/lib/types.ts");
    const defaults = readRel("artifacts/linkcloud/src/lib/default-site-settings.ts");
    const validation = readRel("artifacts/linkcloud/src/lib/settings-validation.ts");
    const bootstrap = readRel("artifacts/linkcloud/src/lib/public-bootstrap.ts");
    const reset = readRel("artifacts/linkcloud/src/lib/reset-manifest.ts");
    const footer = readRel("artifacts/linkcloud/src/components/footer.tsx");
    const contact = readRel("artifacts/linkcloud/src/pages/contact.tsx");
    const about = readRel("artifacts/linkcloud/src/pages/about.tsx");
    const seoHead = readRel("artifacts/linkcloud/src/lib/seo-head-core.ts");
    const adminSettings = readRel("artifacts/linkcloud/src/pages/admin-settings.tsx");

    for (const [label, src] of [
      ["types.ts", types],
      ["default-site-settings.ts", defaults],
      ["settings-validation.ts", validation],
      ["public-bootstrap.ts", bootstrap],
      ["reset-manifest.ts", reset],
    ]) {
      assert.match(src, /officialChannelsEnabled/, `${label} missing officialChannelsEnabled`);
      assert.match(src, /officialChannelsVisibility/, `${label} missing officialChannelsVisibility`);
    }

    assert.match(footer, /OfficialChannelsBlock/, "footer must use OfficialChannelsBlock");
    assert.match(contact, /OfficialChannelsBlock/, "contact must use OfficialChannelsBlock");
    assert.match(about, /OfficialChannelsBlock/, "about must use OfficialChannelsBlock");
    assert.match(seoHead, /resolveOfficialChannels/, "seo-head-core must use resolveOfficialChannels for sameAs");
    assert.match(adminSettings, /officialChannelsEnabled/, "admin-settings must expose master switch");
    assert.match(adminSettings, /OfficialChannelsBlock/, "admin-settings must render live preview");
  });

  // K2: Truthful global copy scanner
  await test("K2-1: Defaults, fallbacks, templates, index.html, and edge-seo contain zero unverifiable marketing claims", () => {
    const filesToScan = [
      "artifacts/linkcloud/index.html",
      "artifacts/linkcloud/src/lib/default-site-settings.ts",
      "artifacts/linkcloud/src/lib/format.ts",
      "artifacts/linkcloud/src/lib/edge-seo.ts",
      "artifacts/linkcloud/src/lib/seo-head-core.ts",
      "artifacts/linkcloud/src/lib/email-design.ts",
      "artifacts/linkcloud/src/components/footer.tsx",
      "artifacts/linkcloud/src/components/dashboard/RecentGroups.tsx",
      "artifacts/linkcloud/src/components/navbar.tsx",
      "artifacts/linkcloud/src/pages/home.tsx",
      "artifacts/linkcloud/src/pages/groups.tsx",
      "artifacts/linkcloud/src/pages/group-detail.tsx",
      "artifacts/linkcloud/src/pages/submit.tsx",
      "artifacts/linkcloud/src/pages/register.tsx",
    ];
    const forbidden = [
      /india'?s\s+leading/i,
      /\bleading\s+(?:verified|platform|directory|hub|community)/i,
      /#1\b/i,
      /\bnumber\s+one\b/i,
      /\bthousands\s+of\b/i,
      /\bmillions\s+of\b/i,
      /\blargest\b/i,
      /\btrusted\s+by\b/i,
      /\bverified\s+(?:communit|group|link|director|platform|seeker|member)/i,
    ];
    const hits = [];
    for (const rel of filesToScan) {
      const lines = readRel(rel).split("\n");
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
        for (const rx of forbidden) {
          if (rx.test(line)) {
            hits.push(`${rel}:${idx + 1}: ${trimmed.slice(0, 120)}`);
          }
        }
      });
    }
    assert.deepEqual(hits, [], `Unverifiable claim copy found:\n${hits.join("\n")}`);
  });

  await test("K2-2: Footer description is driven by single editable key settings.footerDescription", () => {
    const footer = readRel("artifacts/linkcloud/src/components/footer.tsx");
    const adminSettings = readRel("artifacts/linkcloud/src/pages/admin-settings.tsx");
    const defaults = readRel("artifacts/linkcloud/src/lib/default-site-settings.ts");
    assert.match(footer, /settings\?\.footerDescription/);
    assert.match(adminSettings, /footerDescription/);
    assert.match(defaults, /footerDescription:/);
  });

  // K3: Visitor submit flow
  await test("K3-1: submit-draft.ts saves form content only in sessionStorage with 24h TTL and clear", () => {
    const mod = loadTsModule("artifacts/linkcloud/src/lib/submit-draft.ts");
    const store = new Map();
    const fakeStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
    const now = 1_700_000_000_000;
    mod.saveSubmitDraft(
      {
        form: { name: "Pune Tech Devs", joinUrl: "https://t.me/punetech" },
        submitterName: "Asha Rao",
        submitterEmail: "asha@gmail.com",
        termsAccepted: true,
        password: "should-never-be-stored",
        turnstileToken: "should-never-be-stored",
      },
      fakeStorage,
      now
    );
    const raw = fakeStorage.getItem(mod.SUBMIT_DRAFT_STORAGE_KEY);
    assert.ok(raw && !raw.includes("should-never-be-stored"), "Draft must strip secrets/tokens");

    // Valid within 24h
    const loaded = mod.loadSubmitDraft(fakeStorage, now + 23 * 60 * 60 * 1000);
    assert.equal(loaded.form.name, "Pune Tech Devs");
    assert.equal(loaded.submitterName, "Asha Rao");

    // Expired after 24h
    assert.equal(mod.loadSubmitDraft(fakeStorage, now + 25 * 60 * 60 * 1000), null);
    assert.equal(fakeStorage.getItem(mod.SUBMIT_DRAFT_STORAGE_KEY), null);

    // Clear removes draft
    mod.saveSubmitDraft({ form: { name: "Keep Me" } }, fakeStorage, now);
    mod.clearSubmitDraft(fakeStorage);
    assert.equal(mod.loadSubmitDraft(fakeStorage, now), null);
  });

  await test("K3-2: submit.tsx removes '17.' prefix, orders auth check BEFORE upload, shows progress steps & session-expired dialog", () => {
    const submit = readRel("artifacts/linkcloud/src/pages/submit.tsx");
    const previewModal = readRel("artifacts/linkcloud/src/components/GroupSubmissionPreviewModal.tsx");
    const sonner = readRel("artifacts/linkcloud/src/components/ui/sonner.tsx");

    assert.equal(submit.includes("17. Final Submit"), false, "Must remove '17. Final Submit'");
    assert.match(submit, /submitLabel="Submit for review"/, "Final button must be 'Submit for review'");
    assert.equal(submit.includes("16. Preview & Confirm Submission"), false, "Must remove '16.' prefix");
    assert.match(submit, /saveSubmitDraft/, "submit.tsx must save draft on session expiry");
    assert.match(submit, /loadSubmitDraft/, "submit.tsx must restore draft after sign-in");
    assert.match(submit, /clearSubmitDraft/, "submit.tsx must clear draft after submit");
    assert.match(submit, /sessionExpiredOpen/, "submit.tsx must render session-expired sign-in dialog");

    // Auth token check must occur strictly before uploadMediaToCloudinary
    const authIdx = submit.indexOf("getIdToken(true)");
    const uploadIdx = submit.indexOf("uploadMediaToCloudinary(");
    assert.ok(authIdx > 0 && uploadIdx > 0 && authIdx < uploadIdx, "Auth check must run BEFORE Cloudinary upload");

    // Progress steps inside GroupSubmissionPreviewModal
    assert.match(previewModal, /submitStage|progressLabel|steps/i, "Preview modal must display submission progress");
    // Top-layer toast z-index above modal-shell z-[60]
    assert.match(sonner, /zIndex:\s*9999|z-\[9999\]/, "Toaster must render above modal shell (z-[60])");
  });

  // K4: Always current information
  await test("K4-1: version.json exists in dist, _headers enforces no-cache revalidation on index.html & version.json", () => {
    const versionPath = path.join(ROOT, "artifacts/linkcloud/dist/version.json");
    assert.ok(fs.existsSync(versionPath), "artifacts/linkcloud/dist/version.json must exist after build");
    const ver = JSON.parse(fs.readFileSync(versionPath, "utf8"));
    assert.ok(typeof ver.version === "string" && ver.version.length >= 6, "version.json must contain version string");

    const headersPath = path.join(ROOT, "artifacts/linkcloud/public/_headers");
    assert.ok(fs.existsSync(headersPath), "artifacts/linkcloud/public/_headers must exist");
    const headers = fs.readFileSync(headersPath, "utf8");
    assert.match(headers, /\/index\.html[\s\S]*Cache-Control:.*no-cache.*must-revalidate/i);
    assert.match(headers, /\/version\.json[\s\S]*Cache-Control:.*no-store/i);
  });

  await test("K4-2: UpdateAvailableBanner, useFreshList/ListFreshnessBar, and UPDATE_PROPAGATION.md are wired", () => {
    const app = readRel("artifacts/linkcloud/src/App.tsx");
    const banner = readRel("artifacts/linkcloud/src/components/UpdateAvailableBanner.tsx");
    const adminGroups = readRel("artifacts/linkcloud/src/pages/admin-groups.tsx");
    const adminUsers = readRel("artifacts/linkcloud/src/pages/admin-users.tsx");
    const adminReports = readRel("artifacts/linkcloud/src/pages/admin-reports.tsx");
    const dashboard = readRel("artifacts/linkcloud/src/pages/dashboard.tsx");
    const doc = readRel("docs/UPDATE_PROPAGATION.md");

    assert.match(app, /UpdateAvailableBanner/, "App.tsx must mount UpdateAvailableBanner");
    assert.match(banner, /Update available\. Refresh/, "Banner must say 'Update available. Refresh'");
    assert.match(banner, /version\.json/, "Banner must check /version.json");
    assert.match(banner, /visibilitychange|focus/, "Banner must check on focus/visibility");

    for (const [label, src] of [
      ["admin-groups.tsx", adminGroups],
      ["admin-users.tsx", adminUsers],
      ["admin-reports.tsx", adminReports],
      ["dashboard.tsx", dashboard],
    ]) {
      assert.match(src, /useFreshList/, `${label} must use useFreshList`);
      assert.match(src, /ListFreshnessBar/, `${label} must render ListFreshnessBar`);
    }

    assert.match(doc, /version\.json/);
    assert.match(doc, /_headers/);
    assert.match(doc, /Last updated/i);
  });

  // K5: Email self-check table & LIVE_TEST_SCRIPT.md
  await test("K5-1: Settings > Email mounts EmailSelfCheckTable with Firebase-native disclosure, status, error reason & send test", () => {
    const adminSettings = readRel("artifacts/linkcloud/src/pages/admin-settings.tsx");
    const table = readRel("artifacts/linkcloud/src/components/admin/EmailSelfCheckTable.tsx");
    assert.match(adminSettings, /EmailSelfCheckTable/, "admin-settings must mount EmailSelfCheckTable in Email tab");
    assert.match(table, /Email self-check/i);
    assert.match(table, /sent by Firebase, status not visible here/i);
    assert.match(table, /fetchAdminMailStatus/);
    assert.match(table, /sendAdminTestEmail/);
    assert.match(table, /accepted|delivered|bounced|failed|skipped/i);
  });

  await test("K5-2: docs/LIVE_TEST_SCRIPT.md covers all roles, devices, flows, providers, spam checks & failure info", () => {
    const script = readRel("docs/LIVE_TEST_SCRIPT.md");
    for (const keyword of [
      /visitor/i,
      /member/i,
      /webmaster/i,
      /mobile/i,
      /desktop/i,
      /sign-?up/i,
      /google|gmail/i,
      /otp/i,
      /forgot password/i,
      /forgot username/i,
      /change email/i,
      /change mobile/i,
      /change password/i,
      /delete request/i,
      /notification/i,
      /group submit/i,
      /official channels/i,
      /location/i,
      /spam/i,
      /firebase/i,
    ]) {
      assert.match(script, keyword, `LIVE_TEST_SCRIPT.md missing coverage for ${keyword}`);
    }
  });

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\nK-Pack TDD Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
})();
