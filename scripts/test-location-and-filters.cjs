/**
 * LINKCLOUD — LOCATION VISIBILITY (3 LAYERS) & DIRECTORY FILTERS TEST SUITE
 *
 * Offline verification covering AUDIT_REPORT_2.md C-01..C-04, D-01..D-02 & M-02:
 * 1. `formatLocation` & `formatPublicGroupLocation`:
 *    - showGroupLocation === false hides all public location output
 *    - filterSettings (state/district/cityFilterEnabled === false) hides only disabled levels
 *    - Disabled LocationContext taxonomy hierarchy cascades cleanly (State OFF -> hides State/District/City; District OFF -> hides District/City)
 * 2. `computeDirectoryAvailableLocations`:
 *    - State Filter ON & no State selected -> District & City disabled
 *    - State Filter OFF (D-01 deadlock fix) -> District & City remain UNLOCKED across all active locations of active states
 * 3. Approved group retention & form vs public location source contracts:
 *    - `fetchApprovedGroupsBundle` in firestore.ts never drops approved groups in disabled locations
 *    - Forms (`submit`, `dashboard-submit`, `dashboard-edit`, `EditProfileModal`, `admin-groups`, `admin-users`) use `states` + `includeDisabled = true`
 *    - `groups.tsx` uses `useDirectoryFilters`, hides empty mobile Filters button, and contains zero orphan filter keys
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD LOCATION VISIBILITY & DIRECTORY FILTERS TEST SUITE ===");

let passed = 0;
let failed = 0;

function check(condition, message) {
  if (condition) {
    console.log(`[PASS] ${message}`);
    passed++;
  } else {
    console.error(`[FAIL] ${message}`);
    failed++;
  }
}

function loadTsModule(appRoot, relPath) {
  const tmpOut = path.join(
    os.tmpdir(),
    `lc-loc-${path.basename(relPath, ".ts")}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.cjs`
  );
  esbuild.buildSync({
    entryPoints: [path.join(appRoot, relPath)],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile: tmpOut,
    logLevel: "silent",
  });
  try {
    return require(tmpOut);
  } finally {
    try {
      fs.unlinkSync(tmpOut);
    } catch {}
  }
}

async function run() {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const locMod = loadTsModule(appRoot, "src/lib/location-utils.ts");

  const sampleLoc = { city: "Kochi", district: "Ernakulam", state: "Kerala" };

  // 1. Canonical formatting without stray commas
  check(
    locMod.formatLocation(sampleLoc) === "Kochi, Ernakulam, Kerala" &&
      locMod.formatLocation({ city: "", district: "", state: "Kerala" }) === "Kerala" &&
      locMod.formatLocation({ city: "", district: "", state: "" }, { fallback: "All India" }) === "All India" &&
      locMod.formatLocation(sampleLoc, { includeCountry: true, countryFallback: "India" }) ===
        "Kochi, Ernakulam, Kerala, India",
    "formatLocation avoids stray commas and normalizes empty/country variants consistently"
  );

  // 2. Layer 1: showGroupLocation === false hides all public display
  check(
    locMod.formatPublicGroupLocation(sampleLoc, { showGroupLocation: false, filterSettings: {} }) === "",
    "showGroupLocation=false masks all location parts in public cards, detail headers, and SEO"
  );

  // 3. Layer 2: Directory filter toggle levels
  check(
    locMod.formatPublicGroupLocation(sampleLoc, {
      showGroupLocation: true,
      filterSettings: { cityFilterEnabled: false, districtFilterEnabled: true, stateFilterEnabled: true },
    }) === "Ernakulam, Kerala" &&
      locMod.formatPublicGroupLocation(sampleLoc, {
        showGroupLocation: true,
        filterSettings: { cityFilterEnabled: false, districtFilterEnabled: false, stateFilterEnabled: false },
      }) === "",
    "Disabled location filter switches mask matching location levels on public surfaces"
  );

  // 4. Layer 3: Disabled LocationContext taxonomy hierarchy cascade
  const taxAllActive = {
    isStateEnabled: () => true,
    isDistrictEnabled: () => true,
    isCityEnabled: () => true,
  };
  const taxCityOff = { ...taxAllActive, isCityEnabled: () => false };
  const taxDistrictOff = { ...taxAllActive, isDistrictEnabled: () => false };
  const taxStateOff = { ...taxAllActive, isStateEnabled: () => false };

  check(
    locMod.formatPublicGroupLocation(sampleLoc, { showGroupLocation: true }, taxCityOff) ===
      "Ernakulam, Kerala" &&
      locMod.formatPublicGroupLocation(sampleLoc, { showGroupLocation: true }, taxDistrictOff) ===
        "Kerala" &&
      locMod.formatPublicGroupLocation(sampleLoc, { showGroupLocation: true }, taxStateOff) === "",
    "Disabled LocationContext states/districts/cities cascade cleanly (state OFF hides all; district OFF hides district+city)"
  );

  // 5. D-01: State Filter OFF unblocks District & City dropdowns
  const mockDistricts = [
    { id: "d1", stateName: "Kerala", name: "Ernakulam", slug: "ernakulam", enabled: true },
    { id: "d2", stateName: "DisabledState", name: "OldDist", slug: "old-dist", enabled: true },
  ];
  const mockCities = [
    { id: "c1", stateName: "Kerala", districtName: "Ernakulam", name: "Kochi", slug: "kochi", enabled: true },
    { id: "c2", stateName: "Maharashtra", districtName: "Pune", name: "Pune", slug: "pune", enabled: true },
  ];
  const getDistrictsForState = (st) => mockDistricts.filter((d) => d.stateName === st);
  const getCitiesForDistrict = (st, dist) =>
    mockCities.filter((c) => c.stateName === st && (!dist || c.districtName === dist));
  const isStateEnabled = (st) => st !== "DisabledState";
  const isDistrictEnabled = () => true;

  const stateOnNoSelection = locMod.computeDirectoryAvailableLocations({
    isStateFilterEnabled: true,
    isDistrictFilterEnabled: true,
    selectedState: "",
    selectedDistrict: "",
    activeDistricts: mockDistricts,
    activeCities: mockCities,
    getDistrictsForState,
    getCitiesForDistrict,
    isStateEnabled,
    isDistrictEnabled,
  });

  const stateOffResult = locMod.computeDirectoryAvailableLocations({
    isStateFilterEnabled: false,
    isDistrictFilterEnabled: true,
    selectedState: "",
    selectedDistrict: "Ernakulam",
    activeDistricts: mockDistricts,
    activeCities: mockCities,
    getDistrictsForState,
    getCitiesForDistrict,
    isStateEnabled,
    isDistrictEnabled,
  });

  check(
    stateOnNoSelection.districtDisabled === true &&
      stateOnNoSelection.cityDisabled === true &&
      stateOffResult.districtDisabled === false &&
      stateOffResult.cityDisabled === false &&
      stateOffResult.districts.length === 1 &&
      stateOffResult.districts[0].name === "Ernakulam" &&
      stateOffResult.cities.length === 1 &&
      stateOffResult.cities[0].name === "Kochi",
    "computeDirectoryAvailableLocations unblocks District & City when stateFilterEnabled=false and respects disabled states"
  );

  // 6. Source code structural contracts (C-03, C-04, D-01, D-02)
  const firestoreSrc = fs.readFileSync(path.join(appRoot, "src/lib/firestore.ts"), "utf8");
  const groupsSrc = fs.readFileSync(path.join(appRoot, "src/pages/groups.tsx"), "utf8");
  const hookSrc = fs.readFileSync(path.join(appRoot, "src/hooks/useDirectoryFilters.ts"), "utf8");

  check(
    !firestoreSrc.includes("disabledStateSet") &&
      firestoreSrc.includes("docs.filter((g) => g.hidden !== true)"),
    "fetchApprovedGroupsBundle retains all approved non-hidden groups even when a location is disabled"
  );

  const formFiles = [
    "src/pages/submit.tsx",
    "src/pages/dashboard-submit.tsx",
    "src/pages/dashboard-edit.tsx",
    "src/components/dashboard/EditProfileModal.tsx",
    "src/pages/admin-groups.tsx",
    "src/pages/admin-users.tsx",
  ];
  const allFormsUseAllLocations = formFiles.every((rel) => {
    const src = fs.readFileSync(path.join(appRoot, rel), "utf8");
    return !src.includes("activeStates") && src.includes(", true)");
  });
  check(
    allFormsUseAllLocations,
    "All 6 submission/edit/admin form files expose all locations (states + includeDisabled=true) while public directory stays active-only"
  );

  check(
    groupsSrc.includes("useDirectoryFilters") &&
      groupsSrc.includes("hasAnyDropdownFilter && (") &&
      !groupsSrc.includes("verifiedFilterEnabled") &&
      !groupsSrc.includes("approvalStatusFilterEnabled") &&
      hookSrc.includes("computeDirectoryAvailableLocations"),
    "groups.tsx delegates to useDirectoryFilters, hides mobile Filters when all dropdowns OFF, and strips orphan filter keys"
  );

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
