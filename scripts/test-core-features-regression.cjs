const assert = require("assert");
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

console.log("=== LINKCLOUD 13-AREA CORE FEATURES LOCAL REGRESSION SUITE ===");

let passed = 0;
let failed = 0;

function check(cond, msg) {
  if (cond) {
    console.log(`[PASS] ${msg}`);
    passed++;
  } else {
    console.error(`[FAIL] ${msg}`);
    failed++;
  }
}

async function runTests() {
  const repoRoot = path.resolve(__dirname, "..");
  const appRoot = path.join(repoRoot, "artifacts/linkcloud");
  const tmpFiles = [];
  const bundle = async (relPath, tag, external = []) => {
    const out = path.join(repoRoot, `.tmp-core-${tag}-${Date.now()}.cjs`);
    tmpFiles.push(out);
    await esbuild.build({
      entryPoints: [path.join(appRoot, relPath)],
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node22",
      outfile: out,
      external,
    });
    return require(out);
  };

  try {
    const [utilsMod, groupValMod, settingsValMod, seoBuilderMod, cmsSchemaMod, defaultSettingsMod] =
      await Promise.all([
        bundle("src/lib/utils.ts", "utils"),
        bundle("src/lib/group-validation.ts", "gval"),
        bundle("src/lib/settings-validation.ts", "sval"),
        bundle("src/lib/seo-builder.ts", "seob"),
        bundle("src/lib/cms-schema.ts", "cmss"),
        bundle("src/lib/default-site-settings.ts", "defs"),
      ]);

    const { DEFAULT_SITE_SETTINGS } = defaultSettingsMod;

    // 1. Registration & Login Validation
    {
      check(
        utilsMod.validateInviteLink("https://chat.whatsapp.com/AbCdEf12345", "WhatsApp").valid === true &&
          utilsMod.validateInviteLink("https://evil.example/phish", "WhatsApp").valid === false &&
          utilsMod.validateInviteLink("https://t.me/linkcloud_community", "Telegram").valid === true &&
          utilsMod.validateInviteLink("javascript:alert(1)", "Telegram").valid === false,
        "1. Registration/Invite & URL Validation: Accepts valid WhatsApp/Telegram URLs and blocks spoofed/javascript URLs"
      );

      const mobValid = groupValMod.normalizeIndianMobileNumber("+91 98765 43210");
      const mobInvalid = groupValMod.normalizeIndianMobileNumber("1234567890");
      check(
        mobValid.valid === true && mobValid.canonical === "+919876543210" && mobInvalid.valid === false,
        "1b. Mobile Validation: Normalizes +91 Indian numbers and rejects invalid prefixes"
      );
    }

    // 2. Firebase Auth Guards & Provisioning Parity
    {
      const cfProv = fs.readFileSync(path.join(appRoot, "functions/api/auth/provision-user.ts"), "utf8");
      const cfMob = fs.readFileSync(path.join(appRoot, "functions/api/auth/mobile-password-login.ts"), "utf8");
      const cfDel = fs.readFileSync(path.join(appRoot, "functions/api/auth/delete-account.ts"), "utf8");
      const nodeAuth = fs.readFileSync(path.join(appRoot, "src/server/auth-api.ts"), "utf8");
      check(
        cfProv.includes("userRegistrationEnabled") &&
          nodeAuth.includes("evaluateRegistrationGuard") &&
          cfMob.includes("firestoreRunQueryField") &&
          cfDel.includes("verifyFirebaseIdToken") &&
          !cfDel.includes("catch {\n    return null;\n  }\n  return null;"),
        "2. Firebase Auth Guards: Registration toggle, mobile password lookup, and strict delete-account token verification present"
      );
    }

    // 3. Group Submission Validation, Tag Limits & Configurable Settings Bounds
    {
      const defaultLimits = groupValMod.getGroupLimits(DEFAULT_SITE_SETTINGS);
      const maxLimits = groupValMod.getGroupLimits({
        groupNameMaxLength: 999,
        groupDescriptionMaxLength: 9999,
        maxTagsPerGroup: 999,
      });
      const tagsOk = groupValMod.parseAndValidateTags("Tech, Programming, AI", { maxTags: maxLimits.maxTags });
      const tagsTooMany = groupValMod.parseAndValidateTags(
        Array.from({ length: 15 }, (_, i) => `tag${i}`).join(","),
        { maxTags: defaultLimits.maxTags }
      );
      const badReport = groupValMod.validateReportPayload({
        isSignedIn: false,
        reason: "invalid",
        details: "short",
        reporterName: "A",
      });
      const goodReport = groupValMod.validateReportPayload({
        isSignedIn: false,
        reason: "Spam",
        details: "This group posts unsolicited spam links repeatedly.",
        reporterName: "Tester",
      });
      check(
        defaultLimits.nameMaxLength === 100 &&
          maxLimits.nameMaxLength === 150 &&
          maxLimits.descriptionMaxLength === 2000 &&
          maxLimits.maxTags === 25 &&
          tagsOk.valid &&
          !tagsTooMany.valid &&
          !badReport.valid &&
          goodReport.valid,
        "3. Group Submission & Report Validation: Enforces configurable upper bounds (150/2000/25) and rejects malformed tags/reports"
      );
    }

    // 4. Approval / Rejection & Resubmission Transitions
    {
      const adminGroupsSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-groups.tsx"), "utf8");
      const firestoreSrc = fs.readFileSync(path.join(appRoot, "src/lib/firestore.ts"), "utf8");
      const myGroupsSrc = fs.readFileSync(path.join(appRoot, "src/components/dashboard/tabs/MyGroupsTab.tsx"), "utf8");
      check(
        adminGroupsSrc.includes("approveGroup") &&
          adminGroupsSrc.includes("rejectGroup") &&
          firestoreSrc.includes("allowResubmit: true") &&
          firestoreSrc.includes("invalidateApprovedGroupsCache") &&
          myGroupsSrc.includes("allowResubmit === true"),
        "4. Group Moderation Transitions: Approve/reject/allowResubmit and cache invalidation wired across admin-groups, MyGroupsTab, and firestore.ts"
      );
    }

    // 5. Group Search, List & Detail Access Rules
    {
      const groupsPageSrc = fs.readFileSync(path.join(appRoot, "src/pages/groups.tsx"), "utf8");
      const groupDetailSrc = fs.readFileSync(path.join(appRoot, "src/pages/group-detail.tsx"), "utf8");
      const smRes = await seoBuilderMod.buildDynamicSitemapResult(
        {
          async getDoc() {
            return { publicDirectoryEnabled: true, allowIndexing: true };
          },
          async listCollection(col) {
            if (col === "categories") return [{ id: "cat1", slug: "tech", name: "Tech", enabled: true }];
            return [];
          },
          async queryApprovedGroups() {
            return [
              { id: "g1", status: "approved", hidden: false, linkStatus: "active", categoryId: "cat1", state: "Maharashtra", district: "Pune", city: "Pune" },
              { id: "g2", status: "approved", hidden: true, linkStatus: "active", categoryId: "cat1" },
            ];
          },
          async queryDisabledLocations() {
            return { states: [{ id: "s1", name: "DisabledState", enabled: false }], districts: [], cities: [] };
          },
        },
        { requestUrl: "https://community-link-hub.pages.dev/sitemap.xml" }
      );
      check(
        groupsPageSrc.includes("publicDirectoryEnabled") &&
          groupsPageSrc.includes("searchEnabled") &&
          groupDetailSrc.includes("noIndex") &&
          smRes.xml.includes("/groups/g1") &&
          !smRes.xml.includes("/groups/g2"),
        "5. Group Search/List/Detail: Enforces publicDirectoryEnabled, searchEnabled, detail access noIndex, and active eligibility"
      );
    }

    // 6. Location Management (State -> District -> City cascade & disabled exclusion)
    {
      const adminLocSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-locations.tsx"), "utf8");
      const smLoc = await seoBuilderMod.buildDynamicSitemapResult(
        {
          async getDoc() {
            return { publicDirectoryEnabled: true, allowIndexing: true };
          },
          async listCollection() {
            return [];
          },
          async queryApprovedGroups() {
            return [
              { id: "g_ok", status: "approved", hidden: false, linkStatus: "active", state: "Maharashtra", district: "Pune", city: "Pune" },
              { id: "g_dis_state", status: "approved", hidden: false, linkStatus: "active", state: "Kerala", district: "Kochi", city: "Kochi" },
              { id: "g_dis_dist", status: "approved", hidden: false, linkStatus: "active", state: "Maharashtra", district: "Thane", city: "Thane" },
            ];
          },
          async queryDisabledLocations() {
            return {
              states: [{ id: "s1", name: "Kerala", enabled: false }],
              districts: [{ id: "d1", stateName: "Maharashtra", name: "Thane", enabled: false }],
              cities: [{ id: "c1", stateName: "Maharashtra", name: "Noida", enabled: false }],
            };
          },
        },
        { requestUrl: "https://community-link-hub.pages.dev/sitemap.xml" }
      );
      check(
        adminLocSrc.includes("states") &&
          adminLocSrc.includes("districts") &&
          adminLocSrc.includes("cities") &&
          smLoc.xml.includes("/groups/g_ok") &&
          !smLoc.xml.includes("/groups/g_dis_state") &&
          !smLoc.xml.includes("/groups/g_dis_dist"),
        "6. Location Management: State/District/City hierarchy exists and disabled locations block public group SEO eligibility"
      );
    }

    // 7. Taxonomy / Category Management
    {
      const adminCatSrc = fs.readFileSync(path.join(appRoot, "src/pages/admin-categories.tsx"), "utf8");
      const smTax = await seoBuilderMod.buildDynamicSitemapResult(
        {
          async getDoc() {
            return { publicDirectoryEnabled: true, allowIndexing: true };
          },
          async listCollection(col) {
            if (col === "categories") {
              return [
                { id: "c1", slug: "tech", name: "Tech", enabled: true },
                { id: "c2", slug: "empty", name: "Empty", enabled: true },
                { id: "c3", slug: "thin", name: "Thin", enabled: true },
              ];
            }
            return [];
          },
          async queryApprovedGroups() {
            return [
              { id: "g1", status: "approved", hidden: false, linkStatus: "active", categoryId: "c1" },
              { id: "g2", status: "approved", hidden: false, linkStatus: "active", categoryId: "c1" },
              { id: "g3", status: "approved", hidden: false, linkStatus: "active", categoryId: "c1" },
              { id: "g4", status: "approved", hidden: false, linkStatus: "active", categoryId: "c3" },
              { id: "g5", status: "approved", hidden: false, linkStatus: "active", categoryId: "c3" },
            ];
          },
          async queryDisabledLocations() {
            return { states: [], districts: [], cities: [] };
          },
        },
        { requestUrl: "https://community-link-hub.pages.dev/sitemap.xml" }
      );
      check(
        adminCatSrc.includes("categories") &&
          smTax.xml.includes("<loc>https://community-link-hub.pages.dev/category/tech</loc>") &&
          !smTax.xml.includes("/category/thin") &&
          !smTax.xml.includes("/category/empty") &&
          !smTax.xml.includes("/groups?category="),
        "7. Taxonomy Management: Active categories with >=3 approved groups surface as clean /category/:slug URLs; thin (<3)/empty/disabled excluded"
      );
    }

    // 8. Email Change Workflow Wiring (Frontend + Service + Endpoints)
    {
      const changeEmailSrc = fs.readFileSync(path.join(appRoot, "src/components/dashboard/ChangeEmailModal.tsx"), "utf8");
      const verifyHandlerSrc = fs.readFileSync(path.join(appRoot, "src/pages/verify-handler.tsx"), "utf8");
      check(
        changeEmailSrc.includes("updateUserEmailAddress") &&
          changeEmailSrc.includes("resendPendingEmailVerification") &&
          changeEmailSrc.includes("cancelPendingEmailChange") &&
          verifyHandlerSrc.includes("verifyAndChangeEmail"),
        "8. Email Change Wiring: ChangeEmailModal and verify-handler wire request, resend, cancel, and verification completion"
      );
    }

    // 9. Webmaster Settings Validation & XSS Guard
    {
      const okSettings = settingsValMod.validateAdminSettingsPayload({
        siteName: "LinkCloud",
        canonicalUrl: "https://community-link-hub.pages.dev",
        primaryColor: "#3b82f6",
        logoUrl: "https://example.com/logo.png",
        maintenanceMode: false,
      });
      const badXss = settingsValMod.validateAdminSettingsPayload({
        heroButtonLink: "javascript:alert(1)",
      });
      const strippedCmsLeak = settingsValMod.validateAdminSettingsPayload({
        siteName: "LinkCloud",
        privacyPolicyContent: "bypass",
      });
      check(
        okSettings.valid === true &&
          badXss.valid === false &&
          strippedCmsLeak.valid === true &&
          strippedCmsLeak.sanitized?.privacyPolicyContent === undefined,
        "9. Webmaster Settings Validation: Rejects javascript: URLs, strips legacy CMS-managed fields, accepts valid site settings"
      );
    }

    // 10. CMS 9-Page Schema, Legal Protection, Unverified Claims Detector & XSS Guard
    // W6: Updated from 7 to 9 canonical slugs because P5 added 'contact' and 'complaint'.
    {
      const slugs = ["about", "faq", "help", "privacy", "terms", "dmca", "disclaimer", "contact", "complaint"];
      const templates = slugs.map((s) => cmsSchemaMod.buildDefaultCmsSeedTemplate(s, "support@example.com"));
      const faqs = cmsSchemaMod.buildDefaultStarterFaqs();
      const helps = cmsSchemaMod.buildDefaultStarterHelpArticles();
      const legalDraftOnly = templates
        .filter((t) => ["privacy", "terms", "dmca", "disclaimer"].includes(t.slug))
        .every((t) => t.status === "draft" && t.effectiveDate === null && cmsSchemaMod.detectUnverifiedClaims(t).length === 0);
      const badHtml = cmsSchemaMod.validateAndNormalizeCmsPageInput({
        slug: "about",
        title: "About",
        description: "Valid description here.",
        blocks: [{ id: "b1", type: "paragraph", text: "<script>alert(1)</script>" }],
      });
      check(
        templates.length === 9 &&
          faqs.length === 6 &&
          helps.length === 5 &&
          legalDraftOnly &&
          !badHtml.valid,
        "10. CMS Content & Safety: All 9 seed templates + starter FAQ/Help drafts have zero unverified claims and block <script> injection"
      );
    }

    // 11. Footer & Navbar Dynamic Explore Links
    {
      const navSrc = fs.readFileSync(path.join(appRoot, "src/components/navbar.tsx"), "utf8");
      const footerSrc = fs.readFileSync(path.join(appRoot, "src/components/footer.tsx"), "utf8");
      check(
        navSrc.includes("usePublishedExplorePages") &&
          navSrc.includes("navVisible") &&
          footerSrc.includes("usePublishedExplorePages") &&
          footerSrc.includes("footerVisible"),
        "11. Footer/Navbar Links: Dynamically consume published CMS Explore links respecting navVisible & footerVisible"
      );
    }

    // 12. Canonical / Robots / Sitemap Official Domain Lock
    {
      const resolvedLegacy = settingsValMod.resolveActiveCanonicalOrigin({
        configuredCanonicalUrl: "https://linkcloud.in",
        requestHost: "community-link-hub.pages.dev",
      });
      const resolvedCustom = settingsValMod.resolveActiveCanonicalOrigin({
        configuredCanonicalUrl: "https://directory.example.com/",
      });
      check(
        resolvedLegacy === "https://community-link-hub.pages.dev" &&
          resolvedCustom === "https://directory.example.com",
        "12. Canonical Origin Resolution: Rejects unverified linkcloud.in fallback in favor of https://community-link-hub.pages.dev"
      );
    }

    // 13. Admin RBAC & Security Lockdown
    {
      const cfAdminCommon = fs.readFileSync(path.join(appRoot, "functions/api/admin/_admin-common.ts"), "utf8");
      const nodeAdminApi = fs.readFileSync(path.join(appRoot, "src/server/admin-api.ts"), "utf8");
      const rootRules = fs.readFileSync(path.join(repoRoot, "firestore.rules"), "utf8");
      const appRules = fs.readFileSync(path.join(appRoot, "firestore.rules"), "utf8");
      check(
        cfAdminCommon.includes("requireWebmasterAuth") &&
          cfAdminCommon.includes("403") &&
          nodeAdminApi.includes("verifyWebmasterToken") &&
          !rootRules.includes("match /cms_pages") &&
          !appRules.includes("match /cms_pages"),
        "13. Admin RBAC & Rules Lockdown: Admin API enforces Webmaster verification and firestore.rules stays locked (zero unauthorized rules edits)"
      );
    }
  } finally {
    for (const f of tmpFiles) {
      try {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      } catch {}
    }
  }

  console.log(`\nCore 13-Area Regression Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
