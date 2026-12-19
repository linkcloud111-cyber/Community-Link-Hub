#!/usr/bin/env node
/**
 * Q6 TDD test: Plain-language filterable Webmaster audit log, formula-safe CSV
 * exports across admin pages, security-only member ActivityTab, and docs/UX_FEEDBACK.md.
 */
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(root, rel));

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.log(`  FAIL  ${name}: ${err.message}`);
    failed++;
  }
}

console.log("=== Q6 Audit Log, Member Activity & UX Feedback Tests ===");

check("Q6-1: admin-settings.tsx has filterable plain-language Webmaster audit log + CSV export", () => {
  const src = read("artifacts/linkcloud/src/pages/admin-settings.tsx");
  if (!src.includes("auditActionFilter") || !src.includes("auditActorFilter") || !src.includes("auditDateFilter")) {
    throw new Error("Missing actor/action/date audit log filter state");
  }
  if (!src.includes("buildCsvDocument") && !src.includes("escapeCsvCell")) {
    throw new Error("admin-settings.tsx must use formula-safe CSV export from @/lib/csv");
  }
  if (!src.includes("Export CSV") || !src.includes("before") && !src.includes("previousValue")) {
    throw new Error("Missing Export CSV button or before/after audit display");
  }
});

check("Q6-2: admin-reports.tsx and admin-users.tsx use formula-safe escapeCsvCell", () => {
  const reports = read("artifacts/linkcloud/src/pages/admin-reports.tsx");
  const users = read("artifacts/linkcloud/src/pages/admin-users.tsx");
  if (!reports.includes('from "@/lib/csv"') || !reports.includes("escapeCsvCell(")) {
    throw new Error("admin-reports.tsx CSV export must use escapeCsvCell from @/lib/csv");
  }
  if (!users.includes('from "@/lib/csv"') || !users.includes("escapeCsvCell(")) {
    throw new Error("admin-users.tsx CSV export must use escapeCsvCell from @/lib/csv");
  }
});

check("Q6-3: ActivityTab.tsx focuses on security-relevant events (no duplicate group/notification feeds)", () => {
  const src = read("artifacts/linkcloud/src/components/dashboard/tabs/ActivityTab.tsx");
  if (src.includes("groups.slice(0, 5)") || src.includes("notifications.slice(0, 5)")) {
    throw new Error("ActivityTab.tsx should not duplicate non-security group/notification lists");
  }
  if (!src.includes("/api/auth/activity") || !src.includes("SECURITY_EVENT_LABELS")) {
    throw new Error("ActivityTab.tsx must keep server-recorded security events");
  }
});

check("Q6-4: docs/UX_FEEDBACK.md exists with core feedback guarantees", () => {
  if (!exists("docs/UX_FEEDBACK.md")) {
    throw new Error("docs/UX_FEEDBACK.md missing");
  }
  const doc = read("docs/UX_FEEDBACK.md").toLowerCase();
  for (const term of ["pending", "success", "failure", "rollback", "double", "silent"]) {
    if (!doc.includes(term)) {
      throw new Error(`docs/UX_FEEDBACK.md missing section covering '${term}'`);
    }
  }
});

console.log(`Q6 Summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
