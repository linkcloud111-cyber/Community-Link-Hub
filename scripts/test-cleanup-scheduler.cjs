const assert = require("assert");
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD CLEANUP SCHEDULER WORKER OFFLINE TEST SUITE ===");

let passed = 0;
let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`[PASS] ${name}`);
  } catch (err) {
    failed++;
    console.error(`[FAIL] ${name}:`, err.message || err);
  }
}

async function run() {
  const repoRoot = path.resolve(__dirname, "..");
  const workerDir = path.join(repoRoot, "artifacts/linkcloud/workers/cleanup-scheduler");
  const entry = path.join(workerDir, "src/index.ts");
  const wranglerPath = path.join(workerDir, "wrangler.toml");
  const tmpFile = path.join(repoRoot, `.tmp-cleanup-worker-${Date.now()}.cjs`);

  try {
    await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node22",
      outfile: tmpFile,
    });

    const worker = require(tmpFile).default;

    await check("1. wrangler.toml defines */15 * * * * cron schedule and cleanup target", async () => {
      const toml = fs.readFileSync(wranglerPath, "utf8");
      assert(toml.includes("*/15 * * * *"), "Missing 15-min cron schedule");
      assert(toml.includes("/api/admin/cleanup-unverified"), "Missing cleanup endpoint URL");
    });

    await check("2. scheduled() fails closed without making network call when CRON_SECRET missing", async () => {
      let called = false;
      const origFetch = globalThis.fetch;
      globalThis.fetch = async () => {
        called = true;
        return new Response("{}", { status: 200 });
      };
      try {
        const waited = [];
        await worker.scheduled(
          { scheduledTime: Date.now(), cron: "*/15 * * * *" },
          { CRON_SECRET: "" },
          { waitUntil: (p) => waited.push(p), passThroughOnException() {} }
        );
        await Promise.all(waited);
        assert.strictEqual(called, false, "fetch must NOT run without CRON_SECRET");
      } finally {
        globalThis.fetch = origFetch;
      }
    });

    await check("3. scheduled() invokes cleanup POST with X-Cron-Secret header", async () => {
      let capturedUrl = "";
      let capturedInit = null;
      const origFetch = globalThis.fetch;
      globalThis.fetch = async (url, init) => {
        capturedUrl = String(url);
        capturedInit = init;
        return new Response(JSON.stringify({ success: true, cleanedCount: 0 }), { status: 200 });
      };
      try {
        const waited = [];
        await worker.scheduled(
          { scheduledTime: Date.now(), cron: "*/15 * * * *" },
          {
            CRON_SECRET: "  test-cron-secret-value  ",
            CLEANUP_ENDPOINT_URL: "https://example-preview.pages.dev/api/admin/cleanup-unverified",
          },
          { waitUntil: (p) => waited.push(p), passThroughOnException() {} }
        );
        await Promise.all(waited);
        assert.strictEqual(capturedUrl, "https://example-preview.pages.dev/api/admin/cleanup-unverified");
        assert.strictEqual(capturedInit.method, "POST");
        assert.strictEqual(capturedInit.headers["X-Cron-Secret"], "test-cron-secret-value");
      } finally {
        globalThis.fetch = origFetch;
      }
    });

    await check("4. fetch() /health reports status without leaking secrets", async () => {
      const res = await worker.fetch(new Request("https://worker.local/health"), {
        CRON_SECRET: "super-secret-never-leak",
      });
      const text = await res.text();
      assert.strictEqual(res.status, 200);
      assert(!text.includes("super-secret-never-leak"), "Secret leaked in /health response");
      const json = JSON.parse(text);
      assert.strictEqual(json.hasSecret, true);
      assert.strictEqual(json.schedule, "*/15 * * * * (Every 15 minutes, UTC)");
    });
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }

  console.log(`\nCleanup Scheduler Worker Tests: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
