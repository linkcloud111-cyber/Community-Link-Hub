#!/usr/bin/env node
/**
 * Q7 TDD test: Home critical path trims framer-motion, extracts pure slugify helper
 * from firestore.ts, and updates docs/DEPENDENCY_PLAN.md with the 37 unused packages.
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

console.log("=== Q7 Home Critical Path & Dependency Plan Tests ===");

check("Q7-1: pure slugify helper extracted to src/lib/slugify.ts and used by TaxonomyContext", () => {
  if (!exists("artifacts/linkcloud/src/lib/slugify.ts")) {
    throw new Error("Missing pure src/lib/slugify.ts");
  }
  const tax = read("artifacts/linkcloud/src/contexts/TaxonomyContext.tsx");
  if (!tax.includes('@/lib/slugify')) {
    throw new Error("TaxonomyContext.tsx must import slugify from @/lib/slugify");
  }
});

check("Q7-2: home.tsx and group-card.tsx do not import framer-motion", () => {
  const home = read("artifacts/linkcloud/src/pages/home.tsx");
  const card = read("artifacts/linkcloud/src/components/group-card.tsx");
  if (home.includes("framer-motion")) {
    throw new Error("home.tsx still imports framer-motion");
  }
  if (card.includes("framer-motion")) {
    throw new Error("group-card.tsx still imports framer-motion");
  }
});

check("Q7-3: dist/index.html does not preload vendor-framer", () => {
  const htmlPath = path.join(root, "artifacts/linkcloud/dist/index.html");
  if (!fs.existsSync(htmlPath)) {
    throw new Error("dist/index.html missing — build first");
  }
  const html = fs.readFileSync(htmlPath, "utf8");
  if (html.includes("vendor-framer")) {
    throw new Error("dist/index.html still preloads vendor-framer chunk on /");
  }
});

check("Q7-4: docs/DEPENDENCY_PLAN.md documents the 37 deferred unused dependencies", () => {
  const doc = read("docs/DEPENDENCY_PLAN.md");
  if (!doc.includes("37") || !doc.includes("@radix-ui/react-accordion") || !doc.includes("next-themes")) {
    throw new Error("docs/DEPENDENCY_PLAN.md missing deferred 37 unused dependency inventory");
  }
});

console.log(`Q7 Summary: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
