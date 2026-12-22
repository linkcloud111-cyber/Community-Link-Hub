#!/usr/bin/env node
/**
 * L5 Test Suite: Complaint & Copyright Workflow + Retention Policy Fixes
 * Run: node scripts/test-l5-complaints-retention.cjs
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function loadTsModule(rel) {
  const src = read(rel);
  const compiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function("exports", "module", "require", compiled)(mod.exports, mod, (id) => {
    if (id.includes("retention-policy")) {
      return loadTsModule("artifacts/linkcloud/src/lib/retention-policy.ts");
    }
    return {};
  });
  return mod.exports;
}

let passed = 0;
let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}: ${err.message}`);
    failed++;
  }
}

(async () => {
  console.log("=== L5 Complaint & Copyright Workflow + Retention Tests ===");

  const gv = loadTsModule("artifacts/linkcloud/src/lib/group-validation.ts");
  const rp = loadTsModule("artifacts/linkcloud/src/lib/retention-policy.ts");
  const rc = loadTsModule("artifacts/linkcloud/src/server/retention-core.ts");

  await check("L5-1: 12 complaint categories & 8-stage workflow statuses with legacy compatibility", () => {
    assert.strictEqual(gv.COMPLAINT_CATEGORIES.length, 12, "Must define exactly 12 complaint categories");
    assert(gv.COMPLAINT_CATEGORIES.includes("Copyright Infringement"));
    assert(gv.COMPLAINT_CATEGORIES.includes("Counter-Notice"));
    assert(gv.COMPLAINT_CATEGORIES.includes("Listing Removal Appeal"));
    assert(gv.COMPLAINT_CATEGORIES.includes("Other"));

    const keys = gv.COMPLAINT_WORKFLOW_STATUSES.map((s) => s.key);
    assert.deepStrictEqual(keys, [
      "received",
      "acknowledged",
      "under_review",
      "more_info_required",
      "action_taken",
      "rejected_with_reason",
      "resolved",
      "closed",
    ]);

    for (const legacy of ["pending", "investigating", "reviewed", "dismissed"]) {
      assert(gv.ALL_VALID_COMPLAINT_STATUSES.has(legacy), `Must accept legacy status ${legacy}`);
      assert(gv.getComplaintStatusLabel(legacy).length > 0, `Must label legacy status ${legacy}`);
    }

    assert.strictEqual(gv.isComplaintTerminalStatus("resolved"), true);
    assert.strictEqual(gv.isComplaintTerminalStatus("closed"), true);
    assert.strictEqual(gv.isComplaintTerminalStatus("rejected_with_reason"), true);
    assert.strictEqual(gv.isComplaintTerminalStatus("dismissed"), true);
    assert.strictEqual(gv.isComplaintTerminalStatus("received"), false);
    assert.strictEqual(gv.isComplaintTerminalStatus("under_review"), false);
  });

  await check("L5-2: strict https:// evidence link validator rejects unsafe schemes, >5 links, and >500 chars", () => {
    const ok = gv.parseAndValidateEvidenceLinks(
      "https://example.com/a\nhttps://example.com/b\nhttps://example.com/a"
    );
    assert.strictEqual(ok.valid, true);
    assert.deepStrictEqual(ok.links, ["https://example.com/a", "https://example.com/b"]);

    const empty = gv.parseAndValidateEvidenceLinks("");
    assert.strictEqual(empty.valid, true);
    assert.deepStrictEqual(empty.links, []);

    for (const bad of [
      "http://example.com/insecure",
      "javascript:alert(1)",
      "data:text/html,<h1>x</h1>",
      "file:///etc/passwd",
      "https://user:pass@example.com/secret",
      "https://example.com/<script>",
      "https://localhost/internal",
      `https://example.com/${"a".repeat(500)}`,
    ]) {
      const res = gv.parseAndValidateEvidenceLinks([bad]);
      assert.strictEqual(res.valid, false, `Must reject unsafe/invalid evidence link: ${bad}`);
    }

    const tooMany = gv.parseAndValidateEvidenceLinks([
      "https://example.com/1",
      "https://example.com/2",
      "https://example.com/3",
      "https://example.com/4",
      "https://example.com/5",
      "https://example.com/6",
    ]);
    assert.strictEqual(tooMany.valid, false, "Must reject more than 5 evidence links");
  });

  await check("L5-3: validateListingRef accepts plain IDs / https URLs and rejects unsafe schemes & oversized strings", () => {
    assert.strictEqual(gv.validateListingRef("").valid, true);
    assert.strictEqual(gv.validateListingRef("GRV-ABC123-FF00").valid, true);
    assert.strictEqual(gv.validateListingRef("https://community-link-hub.pages.dev/group/abc").valid, true);
    assert.strictEqual(gv.validateListingRef("javascript:alert(1)").valid, false);
    assert.strictEqual(gv.validateListingRef("http://insecure.example.com/group").valid, false);
    assert.strictEqual(gv.validateListingRef("x".repeat(301)).valid, false);
  });

  await check("L5-4: validateComplaintPayload aligns subject<=150 / message<=1500 & enforces category/evidence", () => {
    const base = {
      name: "Asha Verma",
      email: "asha@gmail.com",
      phone: "9876543210",
      subject: "Copyright claim on listing",
      message: "This listing copies our original community artwork without permission.",
      category: "Copyright Infringement",
      listingRef: "grp_12345",
      evidenceLinks: ["https://example.com/original"],
    };
    const valid = gv.validateComplaintPayload(base);
    assert.strictEqual(valid.valid, true, valid.error);
    assert.strictEqual(valid.cleanData.category, "Copyright Infringement");
    assert.strictEqual(valid.cleanData.listingRef, "grp_12345");
    assert.deepStrictEqual(valid.cleanData.evidenceLinks, ["https://example.com/original"]);

    const legacy = gv.validateComplaintPayload({
      name: base.name,
      email: base.email,
      phone: base.phone,
      subject: base.subject,
      message: base.message,
    });
    assert.strictEqual(legacy.valid, true, "Legacy payload without category must remain accepted");
    assert.strictEqual(legacy.cleanData.category, "Other");

    assert.strictEqual(
      gv.validateComplaintPayload({ ...base, category: "Not A Real Category" }).valid,
      false,
      "Must reject unknown category"
    );
    assert.strictEqual(
      gv.validateComplaintPayload({ ...base, subject: "s".repeat(151) }).valid,
      false,
      "Subject must enforce <=150 chars matching firestore.rules"
    );
    assert.strictEqual(
      gv.validateComplaintPayload({ ...base, message: "m".repeat(1501) }).valid,
      false,
      "Message must enforce <=1500 chars matching firestore.rules"
    );
    assert.strictEqual(
      gv.validateComplaintPayload({ ...base, evidenceLinks: ["javascript:alert(1)"] }).valid,
      false
    );
  });

  await check("L5-5: both CF & Node submit endpoints persist workflow fields, status 'received', GRV-* ID, honeypot & rate limits", () => {
    const cf = read("artifacts/linkcloud/functions/api/complaints/submit.ts");
    const node = read("artifacts/linkcloud/src/server/groups-reports-api.ts");
    for (const [label, src] of [["CF submit", cf], ["Node submit", node]]) {
      assert(src.includes("validateComplaintPayload"), `${label} must call validateComplaintPayload`);
      assert(src.includes("hasHoneypotTripped"), `${label} must keep honeypot check`);
      assert(src.includes("MAX_SUPPORT_FORM_PER_IP"), `${label} must keep IP rate limit`);
      assert(src.includes("GRV-"), `${label} must keep GRV-* ID format`);
      assert(src.includes("category: validation.cleanData.category"), `${label} must persist category`);
      assert(src.includes("listingRef: validation.cleanData.listingRef"), `${label} must persist listingRef`);
      assert(src.includes("evidenceLinks: validation.cleanData.evidenceLinks"), `${label} must persist evidenceLinks`);
      assert(src.includes('status: "received"'), `${label} must default status to received`);
    }
  });

  await check("L5-6: retention-policy uses exact cityRequests & contacts collections with complaints/reports/contacts OFF", async () => {
    assert.strictEqual(rp.DEFAULT_RETENTION_POLICY.resolvedCityRequests.collection, "cityRequests");
    assert.strictEqual(rp.DEFAULT_RETENTION_POLICY.resolvedContacts.collection, "contacts");
    assert.strictEqual(rp.DEFAULT_RETENTION_POLICY.resolvedContacts.enabled, false);
    assert.strictEqual(rp.DEFAULT_RETENTION_POLICY.resolvedComplaints.enabled, false);
    assert.strictEqual(rp.DEFAULT_RETENTION_POLICY.resolvedReports.enabled, false);

    // Confirm retention-core treats rejected_with_reason as resolved when explicitly enabled
    const oldIso = new Date(Date.UTC(2025, 0, 1)).toISOString();
    const nowMs = Date.UTC(2026, 11, 22);
    const store = {
      listCollection: async (col) =>
        col === "complaints"
          ? [
              { id: "c1", status: "rejected_with_reason", createdAt: oldIso },
              { id: "c2", status: "under_review", createdAt: oldIso },
            ]
          : [],
      deleteDoc: async () => {},
      writeAuditLog: async () => {},
    };
    const dry = await rc.runDataRetentionCore(
      store,
      { uid: "wm1", email: "wm@example.com" },
      {
        dryRun: true,
        nowMs,
        policy: {
          rateLimits: { enabled: false },
          telemetryRaw: { enabled: false },
          authEventLogs: { enabled: false },
          mailEvents: { enabled: false },
          mailLogs: { enabled: false },
          readNotifications: { enabled: false },
          unreadNotifications: { enabled: false },
          resolvedCityRequests: { enabled: false },
          auditLogs: { enabled: false },
          resolvedComplaints: { enabled: true, days: 180 },
        },
      }
    );
    assert.strictEqual(dry.body.totalEligible, 1, "Only rejected_with_reason should be eligible, not under_review");
  });

  await check("L5-7: UI & audit safety (no file uploads, no unverified 48h SLA, safe links, PII-free audit log)", () => {
    const complaintPage = read("artifacts/linkcloud/src/pages/complaint.tsx");
    const adminPage = read("artifacts/linkcloud/src/pages/admin-contacts.tsx");
    const firestoreSrc = read("artifacts/linkcloud/src/lib/firestore.ts");

    assert(!complaintPage.includes('type="file"'), "Complaint form must NOT include public file uploads");
    assert(!complaintPage.includes("48 business hours"), "Complaint form must NOT claim unverified 48h SLA");
    assert(complaintPage.includes("COMPLAINT_CATEGORIES"), "Complaint form must use 12 categories");
    assert(complaintPage.includes("parseAndValidateEvidenceLinks"), "Complaint form must validate evidence links");

    assert(adminPage.includes("isSafeHttpsUrl"), "Admin console must re-check https:// before rendering evidence links");
    assert(adminPage.includes('rel="noopener noreferrer"'), "External evidence links must use rel=noopener noreferrer");
    assert(adminPage.includes("reviewerNotes"), "Admin console must expose reviewer notes");
    assert(adminPage.includes("actionTaken"), "Admin console must expose action taken");
    assert(adminPage.includes("COMPLAINT_WORKFLOW_STATUSES"), "Admin console must support 8-stage workflow");

    assert(firestoreSrc.includes('"Complaint Updated"'), "updateComplaintStatus must log Complaint Updated audit event");
    assert(firestoreSrc.includes("resolvedAt = serverTimestamp()"), "Must set resolvedAt on terminal complaint transitions");
    // Ensure Complaint Updated audit string does not dump complaint message or email
    const match = firestoreSrc.match(/logAuditEvent\(\s*"Complaint Updated",\s*`([^`]+)`/);
    assert(match, "Missing Complaint Updated audit log template");
    assert(!match[1].includes("email") && !match[1].includes("message"), "Complaint audit log must stay PII-free");
  });

  console.log(`\nL5 Summary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
