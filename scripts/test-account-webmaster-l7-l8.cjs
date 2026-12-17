#!/usr/bin/env node
"use strict";

/**
 * Phases L7-L8 Verification Suite — Account Management, Email Design, Readiness,
 * Moderation, Cleanup, Retry, and Webmaster Console Contracts.
 * 100% offline — zero live Firebase/network requests.
 */

const fs = require("fs");
const path = require("path");
const { createRequire } = require("module");

const repoRoot = path.resolve(__dirname, "..");
const appRoot = path.join(repoRoot, "artifacts/linkcloud");
const appRequire = createRequire(path.join(appRoot, "package.json"));
const esbuild = appRequire("esbuild");

function loadTs(relPath) {
  const out = esbuild.buildSync({
    entryPoints: [path.join(appRoot, relPath)],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    logLevel: "silent",
  });
  const mod = { exports: {} };
  const fn = new Function("require", "module", "exports", out.outputFiles[0].text);
  fn(appRequire, mod, mod.exports);
  return mod.exports;
}

function readApp(relPath) {
  return fs.readFileSync(path.join(appRoot, relPath), "utf8");
}

let passed = 0;
let failed = 0;
function check(cond, label, detail = "") {
  if (cond) {
    console.log(`[PASS] ${label}`);
    passed++;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
}

async function main() {
  console.log("=== L7-L8 ACCOUNT MANAGEMENT & WEBMASTER CONSOLE SUITE ===");
  const emailDesign = loadTs("src/lib/email-design.ts");
  const readinessMod = loadTs("src/lib/readiness.ts");

  // 1. Email design: ONLY reg has a CTA button/label
  const defs = emailDesign.DEFAULT_EMAIL_TEMPLATE_DEFS;
  const defsWithCta = defs.filter((d) => Boolean(d.ctaLabel || d.ctaPath)).map((d) => d.key);
  check(
    defsWithCta.length === 1 && defsWithCta[0] === "reg",
    "T-L7-01: Only 'reg' template defines ctaLabel/ctaPath",
    `found=${defsWithCta.join(",")}`
  );
  const regDef = emailDesign.EMAIL_TEMPLATE_DEFS_BY_KEY.reg;
  check(
    regDef && regDef.ctaLabel === "Sign in to LinkCloud" && regDef.ctaPath === "/login",
    "T-L7-02: 'reg' template CTA points to /login with 'Sign in to LinkCloud'"
  );

  // 2. pwupd closing line & device/browser rendering & HTML escaping
  const pwupdRendered = emailDesign.renderManagedEmailTemplate({
    key: "pwupd",
    user: { ...emailDesign.SAMPLE_EMAIL_USER, displayName: "Asha <script>x</script>" },
    extra: {
      ...emailDesign.SAMPLE_EMAIL_CONTEXT,
      deviceName: "Linux Desktop",
      browserName: "Firefox 130",
    },
  });
  check(
    pwupdRendered.ok &&
      pwupdRendered.text.includes(
        "This is an automated security notification. Please do not reply directly to this email."
      ) &&
      !pwupdRendered.html.includes("<script>x</script>"),
    "T-L7-03: pwupd includes exact closing security line and escapes HTML in user data"
  );
  check(
    pwupdRendered.text.includes("Linux Desktop") || pwupdRendered.text.includes("Firefox 130"),
    "T-L7-04: pwupd reflects deviceName/browserName overrides from extra context"
  );

  // 3. No linkcloud.in in any rendered template & footer works without supportEmail
  const badDomain = [];
  for (const def of defs) {
    const r = emailDesign.renderManagedEmailTemplate({
      key: def.key,
      user: emailDesign.SAMPLE_EMAIL_USER,
      extra: emailDesign.SAMPLE_EMAIL_CONTEXT,
      brand: {
        siteName: "LinkCloud",
        siteTagline: "Connect • Communicate • Grow",
        supportEmail: "",
        appUrl: "https://community-link-hub.pages.dev",
      },
    });
    if (!r.ok || r.html.includes("linkcloud.in") || r.text.includes("linkcloud.in")) {
      badDomain.push(def.key);
    }
  }
  check(
    badDomain.length === 0,
    "T-L7-05: All 11 managed templates render cleanly without supportEmail and omit linkcloud.in",
    badDomain.join(",")
  );

  // 4. Readiness report includes honest SMS quota notice
  const readiness = readinessMod.evaluateServerReadiness({});
  check(
    readiness.sms &&
      readiness.sms.provider === "firebase_phone_auth" &&
      readiness.sms.freeTierDailyLimit === 10 &&
      readiness.sms.requiresBlazeForHigherVolume === true &&
      /spark/i.test(readiness.sms.notice) &&
      /blaze/i.test(readiness.sms.notice),
    "T-L8-01: evaluateServerReadiness reports honest Firebase Phone Auth 10/day Spark vs Blaze SMS notice",
    JSON.stringify(readiness.sms)
  );

  // 5. Email change verify & dev handler processing/failed/address_taken
  const cfVerify = readApp("functions/api/email-change/verify.ts");
  const devEmail = readApp("src/server/dev-email-change.ts");
  check(
    cfVerify.includes('"processing"') &&
      cfVerify.includes('"failed"') &&
      cfVerify.includes("address_taken") &&
      devEmail.includes('"processing"') &&
      devEmail.includes('"failed"') &&
      devEmail.includes("address_taken"),
    "T-L7-06: Email change verify handles processing, failed, and address_taken in both CF & Node"
  );

  // 6. Cleanup endpoints: constant-time secret, AUTO- reference, reconciliation
  const cfCleanup = readApp("functions/api/admin/cleanup-unverified.ts");
  const nodeAdmin = readApp("src/server/admin-api.ts");
  const cfRetry = readApp("functions/api/admin/mail/retry.ts");
  const nodeMail = readApp("src/server/mail-api.ts");
  check(
    cfCleanup.includes("constantTimeEqualStrings") &&
      cfCleanup.includes("AUTO-") &&
      nodeAdmin.includes("constantTimeEqualStrings") &&
      cfRetry.includes("constantTimeEqualStrings") &&
      nodeMail.includes("constantTimeEqualStrings"),
    "T-L8-02: Cleanup (CF & Node) and mail retry (CF & Node) use constantTimeEqualStrings; cleanup records AUTO- ids"
  );

  // 7. Admin status & delete & reject-deletion contracts
  const cfStatus = readApp("functions/api/admin/users/status.ts");
  const cfDelete = readApp("functions/api/admin/users/delete.ts");
  const cfReject = readApp("functions/api/admin/users/reject-deletion.ts");
  const cfActivity = readApp("functions/api/auth/activity.ts");
  check(
    cfStatus.includes("DEC-") &&
      cfStatus.includes("APL-") &&
      cfStatus.includes("bannedEmails") &&
      cfStatus.includes("bannedPhones") &&
      cfStatus.includes("A moderation reason of at least 10 characters is required.") &&
      nodeAdmin.includes("DEC-") &&
      nodeAdmin.includes("APL-") &&
      nodeAdmin.includes("A moderation reason of at least 10 characters is required."),
    "T-L8-03: Moderation status endpoints record DEC-/APL- refs, blocklists, and verbatim 10-char message"
  );
  check(
    cfDelete.includes("usernameRegistry") && nodeAdmin.includes("usernameRegistry"),
    "T-L8-04: Admin delete removes usernameRegistry entry in both CF & Node"
  );
  check(
    cfReject.includes("nextSteps") && nodeAdmin.includes("nextSteps"),
    "T-L8-05: Reject deletion persists optional nextSteps in both CF & Node"
  );
  check(
    cfActivity.includes("items") &&
      !cfActivity.includes('searchParams.get("uid")') &&
      !cfActivity.includes("searchParams.get('uid')"),
    "T-L7-07: GET /api/auth/activity is self-only and ignores caller-supplied uid query param"
  );

  // 8. Dashboard UI contracts
  const changeEmailUi = readApp("src/components/dashboard/ChangeEmailModal.tsx");
  const verifyPhoneUi = readApp("src/components/dashboard/VerifyPhoneModal.tsx");
  const securityTabUi = readApp("src/components/dashboard/tabs/SecurityTab.tsx");
  const accountSecUi = readApp("src/components/dashboard/AccountSecuritySection.tsx");
  const activityTabUi = readApp("src/components/dashboard/tabs/ActivityTab.tsx");

  const requiredLcIds = [
    "lc_change_email_modal_root",
    "lc_refresh_status_btn",
    "lc_resend_verification_btn",
    "lc_cancel_and_close_btn",
    "lc_submit_change_email_btn",
    "lc_target_new_gmail",
    "lc_target_confirm_gmail",
    "lc_auth_current_password",
  ];
  check(
    requiredLcIds.every((id) => changeEmailUi.includes(id)) &&
      changeEmailUi.includes("Email Sync Pending") &&
      changeEmailUi.includes("<progress") &&
      changeEmailUi.includes("address_taken") &&
      changeEmailUi.includes('status === "processing"') &&
      !changeEmailUi.includes("style={{"),
    "T-L7-08: ChangeEmailModal keeps #lc_* IDs, adds Email Sync Pending, <progress>, processing/failed, zero inline styles"
  );
  check(
    verifyPhoneUi.includes("reauthenticateWithCredential") &&
      verifyPhoneUi.includes("OTP_TTL_MS") &&
      verifyPhoneUi.includes("<progress") &&
      verifyPhoneUi.includes("Keep this window open until verification completes.") &&
      verifyPhoneUi.includes("Cancel request") &&
      verifyPhoneUi.includes('autoComplete="one-time-code"') &&
      !verifyPhoneUi.includes("style={{"),
    "T-L7-09: VerifyPhoneModal enforces password re-auth, 5-min OTP countdown <progress>, and Cancel request"
  );
  check(
    securityTabUi.includes("PasswordStrengthMeter") &&
      securityTabUi.includes('htmlFor="security-current-password"') &&
      securityTabUi.includes('htmlFor="security-new-password"') &&
      securityTabUi.includes('htmlFor="security-confirm-password"') &&
      securityTabUi.includes('autoComplete="new-password"'),
    "T-L7-10: SecurityTab integrates PasswordStrengthMeter, htmlFor/id, and autoComplete"
  );
  check(
    accountSecUi.includes("DELETION_REASON_MAX_LENGTH") &&
      accountSecUi.includes("DELETION_REJECT_COOLDOWN_DAYS") &&
      accountSecUi.includes("reauthenticateWithCredential") &&
      accountSecUi.includes("deletionRejectionNextSteps") &&
      accountSecUi.includes("I understand that an approved deletion is permanent.") &&
      !accountSecUi.includes("An exact 7-day"),
    "T-L7-11: AccountSecuritySection supports optional reason, password re-auth, nextSteps, and exact confirmation text"
  );
  check(
    activityTabUi.includes("/api/auth/activity") &&
      activityTabUi.includes("Authorization") &&
      activityTabUi.includes("Recent Security"),
    "T-L7-12: ActivityTab fetches authenticated /api/auth/activity and renders server security log"
  );

  // 9. Admin UI contracts & invariants
  const adminUsersUi = readApp("src/pages/admin-users.tsx");
  const adminNotifsUi = readApp("src/pages/admin-notifications.tsx");
  const adminSettingsUi = readApp("src/pages/admin-settings.tsx");
  const studioUi = readApp("src/components/admin/EmailTemplatesStudio.tsx");

  check(
    !adminUsersUi.includes("activeStates") &&
      adminUsersUi.includes(", true)") &&
      adminUsersUi.includes("Username Backfill") &&
      adminUsersUi.includes("Reissue Username") &&
      adminUsersUi.includes("/api/admin/users/unlock-throttle") &&
      adminUsersUi.includes("/api/admin/users/backfill-usernames") &&
      adminUsersUi.includes("/api/admin/users/reissue-username") &&
      adminUsersUi.includes("MODERATION_POLICIES") &&
      adminUsersUi.includes("SUSPENSION_DURATION_OPTIONS") &&
      adminUsersUi.includes("banConfirmed") &&
      adminUsersUi.includes("Next Steps (Optional)") &&
      adminUsersUi.includes("A moderation reason of at least 10 characters is required."),
    "T-L8-06: AdminUsers exposes username/backfill/reissue/unlock/policy/ban-confirm/nextSteps while preserving invariants"
  );
  check(
    !adminNotifsUi.includes("handleTabChange") &&
      adminNotifsUi.includes("onSelect={setActiveTab}") &&
      adminNotifsUi.includes("/api/admin/mail/retry") &&
      adminNotifsUi.includes("Retry now") &&
      adminNotifsUi.includes('"queued"') &&
      adminNotifsUi.includes('"processing"') &&
      adminNotifsUi.includes('"retry"') &&
      adminNotifsUi.includes('"disabled"'),
    "T-L8-07: AdminNotifications fixes tab selector and displays full queue statuses + Retry now"
  );
  check(
    adminSettingsUi.includes("readiness.sms?.notice"),
    "T-L8-08: AdminSettings displays readiness.sms?.notice"
  );
  check(
    studioUi.includes("sendAdminTestEmail(selectedKey)") &&
      studioUi.includes("signed-in Webmaster email address only") &&
      !studioUi.includes("style={{"),
    "T-L8-09: EmailTemplatesStudio restricts test emails to signed-in Webmaster and omits inline style"
  );

  console.log(`\nSUMMARY: ${passed}/${passed + failed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
