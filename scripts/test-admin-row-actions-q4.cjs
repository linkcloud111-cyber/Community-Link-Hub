#!/usr/bin/env node
/**
 * Q4 Test Suite: Shared AdminRowActions Component & Touch Targets
 * Run: node scripts/test-admin-row-actions-q4.cjs
 */
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let passed = 0;
let failed = 0;

function check(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}: ${err.message}`);
    failed++;
  }
}

console.log("=== Q4 AdminRowActions Tests ===");

const compPath = path.join(ROOT, "artifacts/linkcloud/src/components/admin/AdminRowActions.tsx");

check("Q4-1: AdminRowActions.tsx exists with <=3 primary cap, labeled More menu, ConfirmDialog, 44px touch targets", () => {
  assert(fs.existsSync(compPath), "Missing src/components/admin/AdminRowActions.tsx");
  const src = read("artifacts/linkcloud/src/components/admin/AdminRowActions.tsx");
  assert(src.includes("MAX_PRIMARY_ACTIONS = 3"), "Must cap primary inline actions to 3");
  assert(src.includes("More"), "Must render labeled 'More' menu trigger");
  assert(src.includes("ConfirmDialog"), "Must guard destructive actions behind ConfirmDialog");
  assert(src.includes("min-h-[44px]") && src.includes("min-w-[44px]"), "Must enforce 44px touch targets");
  assert(src.includes("aria-label="), "Must provide aria-label on actions");
  assert(src.includes('role="menu"'), "Must expose accessible menu role");
});

check("Q4-2: AdminConsoleUI icon button size meets 44px touch target", () => {
  const src = read("artifacts/linkcloud/src/components/admin/AdminConsoleUI.tsx");
  assert(src.includes('icon: "h-11 w-11 p-0"'), "AdminConsoleUI icon size must be h-11 w-11 (44px)");
});

check("Q4-3: admin-groups.tsx uses AdminRowActions & clarifies approved group reject label", () => {
  const src = read("artifacts/linkcloud/src/pages/admin-groups.tsx");
  assert(src.includes("AdminRowActions"), "admin-groups.tsx must use AdminRowActions");
  assert(src.includes("Revoke Approval"), "Approved group should use unambiguous 'Revoke Approval' label instead of bare red X");
});

check("Q4-4: All remaining admin list pages import AdminRowActions", () => {
  const pages = [
    "artifacts/linkcloud/src/pages/admin-users.tsx",
    "artifacts/linkcloud/src/pages/admin-reports.tsx",
    "artifacts/linkcloud/src/pages/admin-contacts.tsx",
    "artifacts/linkcloud/src/pages/admin-locations.tsx",
    "artifacts/linkcloud/src/pages/admin-categories.tsx",
  ];
  for (const rel of pages) {
    const src = read(rel);
    assert(src.includes("AdminRowActions"), `${rel} must use AdminRowActions`);
  }
});

console.log(`\nQ4 Summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
