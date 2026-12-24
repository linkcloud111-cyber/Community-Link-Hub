import fs from 'fs';
import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv, type Plugin } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';

const REQUIRED_BUILD_FIREBASE_ENV = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
] as const;

function firebaseEnvGuardPlugin(): Plugin {
  return {
    name: 'firebase-env-guard',
    apply: 'build',
    configResolved(config) {
      const loaded = loadEnv(config.mode, config.root, 'VITE_');
      const isValid = (key: string) => {
        const raw = String(process.env[key] ?? loaded[key] ?? '').trim();
        return (
          raw.length > 0 &&
          raw !== 'undefined' &&
          !raw.includes('YOUR_') &&
          !raw.includes('REPLACE_ME') &&
          !raw.includes('Dummy') &&
          (key !== 'VITE_FIREBASE_API_KEY' || raw.length >= 10)
        );
      };
      const missing = REQUIRED_BUILD_FIREBASE_ENV.filter((k) => !isValid(k));
      if (missing.length === 0) return;
      const msg =
        `[Firebase] Missing required build environment variables: ${missing.join(', ')}. ` +
        `Hardcoded Firebase fallbacks have been removed; set VITE_FIREBASE_* in Cloudflare Pages before deploying.`;
      const strictEnv =
        (process.env.CF_PAGES === '1' ||
          process.env.CI === 'true' ||
          process.env.REQUIRE_FIREBASE_ENV === '1') &&
        process.env.ALLOW_MISSING_FIREBASE_ENV !== '1';
      if (strictEnv) {
        throw new Error(msg);
      }
      console.warn(msg + ' (Proceeding in local sandbox mode; app renders configuration screen unless a localhost test config is injected.)');
    },
  };
}

const GOOGLE_VERIFICATION_FILENAME_RE = /^google[0-9a-f]{16}\.html$/i;

function buildVersionJsonPlugin(): Plugin {
  return {
    name: 'build-version-json',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(import.meta.dirname, 'dist');
      if (!fs.existsSync(distDir)) return;
      const nowIso = new Date().toISOString();
      const version = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const payload = JSON.stringify({ version, builtAt: nowIso }, null, 2) + '\n';
      fs.writeFileSync(path.join(distDir, 'version.json'), payload, 'utf8');
    },
  };
}

function gscVerificationGuardPlugin(): Plugin {
  return {
    name: 'gsc-verification-guard',
    apply: 'build',
    closeBundle() {
      const publicDir = path.resolve(import.meta.dirname, 'public');
      const distDir = path.resolve(import.meta.dirname, 'dist');
      if (!fs.existsSync(publicDir)) return;
      const gscFiles = fs
        .readdirSync(publicDir)
        .filter((name) => /^google.*\.html$/i.test(name))
        .sort();
      for (const name of gscFiles) {
        if (!GOOGLE_VERIFICATION_FILENAME_RE.test(name)) {
          throw new Error(
            `[GSC Guard] Unexpected Google verification filename format: ${name}`
          );
        }
        const srcPath = path.join(publicDir, name);
        const dstPath = path.join(distDir, name);
        const expected = `google-site-verification: ${name}`;
        const srcContent = fs.readFileSync(srcPath, 'utf8');
        if (
          srcContent !== expected &&
          srcContent !== `${expected}\n` &&
          srcContent !== `${expected}\r\n`
        ) {
          throw new Error(
            `[GSC Guard] Invalid content in ${srcPath}. Expected exact single line: "${expected}"`
          );
        }
        if (!fs.existsSync(dstPath)) {
          throw new Error(
            `[GSC Guard] Missing verification file in build output: ${dstPath}`
          );
        }
        const dstContent = fs.readFileSync(dstPath, 'utf8');
        if (dstContent !== srcContent) {
          throw new Error(
            `[GSC Guard] Verification file mismatch between ${srcPath} and ${dstPath}`
          );
        }
      }
    },
  };
}

function adminApiPlugin(): Plugin {
  return {
    name: 'admin-api-plugin',
    apply: 'serve',
    configureServer(server) {
      let handlersPromise: Promise<Record<string, any>> | null = null;
      const getHandlers = () => {
        if (!handlersPromise) {
          handlersPromise = Promise.all([
            server.ssrLoadModule('/src/server/admin-api.ts'),
            server.ssrLoadModule('/src/server/dev-email-change.ts'),
            server.ssrLoadModule('/src/server/auth-api.ts'),
            server.ssrLoadModule('/src/server/groups-reports-api.ts'),
            server.ssrLoadModule('/src/server/telemetry-api.ts'),
            server.ssrLoadModule('/src/server/cms-api.ts'),
            server.ssrLoadModule('/src/server/seo-endpoints.ts'),
            server.ssrLoadModule('/src/server/notify-api.ts'),
            server.ssrLoadModule('/src/server/mail-api.ts'),
            server.ssrLoadModule('/src/server/media-api.ts'),
            server.ssrLoadModule('/src/server/locations-api.ts'),
            server.ssrLoadModule('/src/server/bulk-import-api.ts'),
          ]).then(([adminMod, emailMod, authMod, groupsMod, telemetryMod, cmsMod, seoMod, notifyMod, mailMod, mediaMod, locationsMod, bulkImportMod]) => ({
            handleAdminUserStatusRequest: adminMod.handleAdminUserStatusRequest,
            handleAdminUserUpdateRequest: adminMod.handleAdminUserUpdateRequest,
            handleAdminUserDeleteRequest: adminMod.handleAdminUserDeleteRequest,
            handleAdminUserRejectDeletionRequest: adminMod.handleAdminUserRejectDeletionRequest,
            handleAdminBackfillUsernamesRequest: adminMod.handleAdminBackfillUsernamesRequest,
            handleAdminReissueUsernameRequest: adminMod.handleAdminReissueUsernameRequest,
            handleAdminUnlockThrottleRequest: adminMod.handleAdminUnlockThrottleRequest,
            handleAdminStatsRequest: adminMod.handleAdminStatsRequest,
            handleAdminReadinessRequest: adminMod.handleAdminReadinessRequest,
            handleAdminMigrationDryRunRequest: adminMod.handleAdminMigrationDryRunRequest,
            handleAdminCleanupUnverifiedRequest: adminMod.handleAdminCleanupUnverifiedRequest,
            handleAdminMigrateGroupOwnershipRequest: adminMod.handleAdminMigrateGroupOwnershipRequest,
            handleAdminCountersRecountRequest: adminMod.handleAdminCountersRecountRequest,
            handleAdminGroupMutateRequest: adminMod.handleAdminGroupMutateRequest,
            handleAdminSettingsGetRequest: adminMod.handleAdminSettingsGetRequest,
            handleAdminSettingsUpdateRequest: adminMod.handleAdminSettingsUpdateRequest,
            handleAdminSettingsResetRequest: adminMod.handleAdminSettingsResetRequest,
            handleAnnouncementsGetRequest: adminMod.handleAnnouncementsGetRequest,
            handlePublicSiteSettingsGetRequest: adminMod.handlePublicSiteSettingsGetRequest,
            handleAdminAnnouncementsListRequest: adminMod.handleAdminAnnouncementsListRequest,
            handleAdminAnnouncementCreateRequest: adminMod.handleAdminAnnouncementCreateRequest,
            handleAdminAnnouncementUpdateRequest: adminMod.handleAdminAnnouncementUpdateRequest,
            handleAdminAnnouncementDeleteRequest: adminMod.handleAdminAnnouncementDeleteRequest,
            handleDevEmailChangeRequest: emailMod.handleDevEmailChangeRequest,
            handleDevEmailChangeResend: emailMod.handleDevEmailChangeResend,
            handleDevEmailChangeVerify: emailMod.handleDevEmailChangeVerify,
            handleDevEmailChangeSessionRefresh: emailMod.handleDevEmailChangeSessionRefresh,
            handleDevEmailChangeCancel: emailMod.handleDevEmailChangeCancel,
            handleAuthProvisionUser: authMod.handleAuthProvisionUser,
            handleAuthProvisionGoogleUser: authMod.handleAuthProvisionGoogleUser,
            handleAuthProvisionPhoneUser: authMod.handleAuthProvisionPhoneUser,
            handleAuthCheckRegistration: authMod.handleAuthCheckRegistration,
            handleAuthMobilePasswordLogin: authMod.handleAuthMobilePasswordLogin,
            handleAuthRecoverUsername: authMod.handleAuthRecoverUsername,
            handleAuthEnsureUsername: authMod.handleAuthEnsureUsername,
            handleAuthRequestPasswordReset: authMod.handleAuthRequestPasswordReset,
            handleAuthPasswordResetConfirmed: authMod.handleAuthPasswordResetConfirmed,
            handleAuthActivity: authMod.handleAuthActivity,
            handleAuthSecurityEvent: authMod.handleAuthSecurityEvent,
            handleAuthDeleteAccount: authMod.handleAuthDeleteAccount,
            handleProfileSyncPhoneRequest: authMod.handleProfileSyncPhoneRequest,
            handleProfileSyncDisplayNameRequest: authMod.handleProfileSyncDisplayNameRequest,
            handleGroupDetailRequest: groupsMod.handleGroupDetailRequest,
            handleGroupSubmitRequest: groupsMod.handleGroupSubmitRequest,
            handleReportSubmitRequest: groupsMod.handleReportSubmitRequest,
            handleContactSubmitRequest: groupsMod.handleContactSubmitRequest,
            handleComplaintSubmitRequest: groupsMod.handleComplaintSubmitRequest,
            handleTelemetryVisitorHit: telemetryMod.handleTelemetryVisitorHit,
            handleTelemetrySearchQuery: telemetryMod.handleTelemetrySearchQuery,
            handleTelemetryTurnstileError: telemetryMod.handleTelemetryTurnstileError,
            handlePublicCmsPagesGetRequest: cmsMod.handlePublicCmsPagesGetRequest,
            handlePublicFaqsGetRequest: cmsMod.handlePublicFaqsGetRequest,
            handlePublicHelpArticlesGetRequest: cmsMod.handlePublicHelpArticlesGetRequest,
            handleAdminCmsPagesGetRequest: cmsMod.handleAdminCmsPagesGetRequest,
            handleAdminCmsDraftSaveRequest: cmsMod.handleAdminCmsDraftSaveRequest,
            handleAdminCmsPublishRequest: cmsMod.handleAdminCmsPublishRequest,
            handleAdminCmsUnpublishRequest: cmsMod.handleAdminCmsUnpublishRequest,
            handleAdminCmsDeleteRequest: cmsMod.handleAdminCmsDeleteRequest,
            handleAdminCmsVersionsRequest: cmsMod.handleAdminCmsVersionsRequest,
            handleAdminCmsRestoreRequest: cmsMod.handleAdminCmsRestoreRequest,
            handleAdminCmsSeedRequest: cmsMod.handleAdminCmsSeedRequest,
            handleAdminCmsRefreshRequest: cmsMod.handleAdminCmsRefreshRequest,
            handleAdminLegalOwnerFactsRequest: cmsMod.handleAdminLegalOwnerFactsRequest,
            handleAdminFaqsRequest: cmsMod.handleAdminFaqsRequest,
            handleAdminHelpArticlesRequest: cmsMod.handleAdminHelpArticlesRequest,
            handleDynamicRobotsRequest: seoMod.handleDynamicRobotsRequest,
            handleDynamicSitemapRequest: seoMod.handleDynamicSitemapRequest,
            handleAdminNotifyUserRequest: notifyMod.handleAdminNotifyUserRequest,
            handleResendWebhookRequest: mailMod.handleResendWebhookRequest,
            handleMailjetWebhookRequest: mailMod.handleMailjetWebhookRequest,
            handleEmailWebhookRequest: mailMod.handleEmailWebhookRequest,
            handleAdminMailStatusRequest: mailMod.handleAdminMailStatusRequest,
            handleAdminMailTestRequest: mailMod.handleAdminMailTestRequest,
            handleAdminMailRetryRequest: mailMod.handleAdminMailRetryRequest,
            handleAdminMailEventsRequest: mailMod.handleAdminMailEventsRequest,
            handleAdminMailSuppressionsRequest: mailMod.handleAdminMailSuppressionsRequest,
            handleAdminEmailTemplatesRequest: mailMod.handleAdminEmailTemplatesRequest,
            handleMediaSignRequest: mediaMod.handleMediaSignRequest,
            handleMediaDeleteRequest: mediaMod.handleMediaDeleteRequest,
            handleMediaUsageRequest: mediaMod.handleMediaUsageRequest,
            handleLocationRequestCity: locationsMod.handleLocationRequestCity,
            handleAdminGroupsImportRequest: bulkImportMod.handleAdminGroupsImportRequest,
            handleAdminGroupsBulkActionRequest: bulkImportMod.handleAdminGroupsBulkActionRequest,
            handleAdminGroupsImportBatchesRequest: bulkImportMod.handleAdminGroupsImportBatchesRequest,
            handleAdminGroupsImportRollbackRequest: bulkImportMod.handleAdminGroupsImportRollbackRequest,
            handleAdminTurnstileCheckSecretRequest: adminMod.handleAdminTurnstileCheckSecretRequest,
            handleAdminNotificationsDedupRequest: adminMod.handleAdminNotificationsDedupRequest,
            handleAdminRetentionRunRequest: adminMod.handleAdminRetentionRunRequest,
          })).catch((err) => {
            handlersPromise = null;
            throw err;
          });
        }
        return handlersPromise;
      };

      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0];
        if (!url || (!url.startsWith('/api/') && url !== '/robots.txt' && url !== '/sitemap.xml')) {
          return next();
        }
        getHandlers()
          .then((h) => {
            if (url === '/robots.txt') {
              return h.handleDynamicRobotsRequest(req, res);
            }
            if (url === '/sitemap.xml') {
              return h.handleDynamicSitemapRequest(req, res);
            }
            if (url === '/api/announcements') {
              return h.handleAnnouncementsGetRequest(req, res);
            }
            if (url === '/api/public/site-settings') {
              return h.handlePublicSiteSettingsGetRequest(req, res);
            }
            if (url === '/api/cms/pages') {
              return h.handlePublicCmsPagesGetRequest(req, res);
            }
            if (url === '/api/faqs') {
              return h.handlePublicFaqsGetRequest(req, res);
            }
            if (url === '/api/help-articles') {
              return h.handlePublicHelpArticlesGetRequest(req, res);
            }
            if (url === '/api/admin/cms/pages') {
              return h.handleAdminCmsPagesGetRequest(req, res);
            }
            if (url === '/api/admin/cms/draft') {
              return h.handleAdminCmsDraftSaveRequest(req, res);
            }
            if (url === '/api/admin/cms/publish') {
              return h.handleAdminCmsPublishRequest(req, res);
            }
            if (url === '/api/admin/cms/unpublish') {
              return h.handleAdminCmsUnpublishRequest(req, res);
            }
            if (url === '/api/admin/cms/page') {
              return h.handleAdminCmsDeleteRequest(req, res);
            }
            if (url === '/api/admin/cms/versions') {
              return h.handleAdminCmsVersionsRequest(req, res);
            }
            if (url === '/api/admin/cms/restore') {
              return h.handleAdminCmsRestoreRequest(req, res);
            }
            if (url === '/api/admin/cms/seed') {
              return h.handleAdminCmsSeedRequest(req, res);
            }
            if (url === '/api/admin/cms/refresh') {
              return h.handleAdminCmsRefreshRequest(req, res);
            }
            if (url === '/api/admin/cms/owner-facts') {
              return h.handleAdminLegalOwnerFactsRequest(req, res);
            }
            if (url === '/api/admin/faqs') {
              return h.handleAdminFaqsRequest(req, res);
            }
            if (url === '/api/admin/help-articles') {
              return h.handleAdminHelpArticlesRequest(req, res);
            }
            if (url === '/api/admin/announcements') {
              if (req.method === 'GET') {
                return h.handleAdminAnnouncementsListRequest(req, res);
              }
              if (req.method === 'POST') {
                return h.handleAdminAnnouncementCreateRequest(req, res);
              }
              if (req.method === 'PUT' || req.method === 'PATCH') {
                return h.handleAdminAnnouncementUpdateRequest(req, res);
              }
              if (req.method === 'DELETE') {
                return h.handleAdminAnnouncementDeleteRequest(req, res);
              }
            }
            if (url === '/api/admin/settings') {
              if (req.method === 'GET') {
                return h.handleAdminSettingsGetRequest(req, res);
              }
              return h.handleAdminSettingsUpdateRequest(req, res);
            }
            if (url === '/api/admin/settings/reset') {
              return h.handleAdminSettingsResetRequest(req, res);
            }
            if (url === '/api/admin/users/status') {
              return h.handleAdminUserStatusRequest(req, res);
            }
            if (url === '/api/admin/users/update') {
              return h.handleAdminUserUpdateRequest(req, res);
            }
            if (url === '/api/admin/users/delete') {
              return h.handleAdminUserDeleteRequest(req, res);
            }
            if (url === '/api/admin/users/reject-deletion') {
              return h.handleAdminUserRejectDeletionRequest(req, res);
            }
            if (url === '/api/admin/users/backfill-usernames') {
              return h.handleAdminBackfillUsernamesRequest(req, res);
            }
            if (url === '/api/admin/users/reissue-username') {
              return h.handleAdminReissueUsernameRequest(req, res);
            }
            if (url === '/api/admin/users/unlock-throttle') {
              return h.handleAdminUnlockThrottleRequest(req, res);
            }
            if (url === '/api/admin/notify-user') {
              return h.handleAdminNotifyUserRequest(req, res);
            }
            if (url === '/api/webhooks/resend') {
              return h.handleResendWebhookRequest(req, res);
            }
            if (url === '/api/webhooks/mailjet') {
              return h.handleMailjetWebhookRequest(req, res);
            }
            if (url === '/api/email/webhook') {
              return h.handleEmailWebhookRequest(req, res);
            }
            if (url === '/api/admin/mail/status') {
              return h.handleAdminMailStatusRequest(req, res);
            }
            if (url === '/api/admin/mail/test') {
              return h.handleAdminMailTestRequest(req, res);
            }
            if (url === '/api/admin/mail/retry') {
              return h.handleAdminMailRetryRequest(req, res);
            }
            if (url === '/api/admin/mail/events') {
              return h.handleAdminMailEventsRequest(req, res);
            }
            if (url === '/api/admin/mail/suppressions') {
              return h.handleAdminMailSuppressionsRequest(req, res);
            }
            if (url === '/api/admin/email-templates') {
              return h.handleAdminEmailTemplatesRequest(req, res);
            }
            if (url === '/api/media/sign') {
              return h.handleMediaSignRequest(req, res);
            }
            if (url === '/api/media/delete') {
              return h.handleMediaDeleteRequest(req, res);
            }
            if (url === '/api/media/usage') {
              return h.handleMediaUsageRequest(req, res);
            }
            if (url === '/api/locations/request-city') {
              return h.handleLocationRequestCity(req, res);
            }
            if (url === '/api/profile/sync-phone') {
              return h.handleProfileSyncPhoneRequest(req, res);
            }
            if (url === '/api/profile/sync-display-name') {
              return h.handleProfileSyncDisplayNameRequest(req, res);
            }
            if (url === '/api/admin/stats') {
              return h.handleAdminStatsRequest(req, res);
            }
            if (url === '/api/admin/readiness') {
              return h.handleAdminReadinessRequest(req, res);
            }
            if (url === '/api/admin/turnstile/check-secret') {
              return h.handleAdminTurnstileCheckSecretRequest(req, res);
            }
            if (url === '/api/admin/migration/dry-run') {
              return h.handleAdminMigrationDryRunRequest(req, res);
            }
            if (url === '/api/admin/cleanup-unverified') {
              return h.handleAdminCleanupUnverifiedRequest(req, res);
            }
            if (url === '/api/admin/groups/migrate-ownership') {
              return h.handleAdminMigrateGroupOwnershipRequest(req, res);
            }
            if (url === '/api/admin/counters/recount') {
              return h.handleAdminCountersRecountRequest(req, res);
            }
            if (url === '/api/admin/groups/mutate') {
              return h.handleAdminGroupMutateRequest(req, res);
            }
            if (url === '/api/admin/groups/import') {
              return h.handleAdminGroupsImportRequest(req, res);
            }
            if (url === '/api/admin/groups/bulk') {
              return h.handleAdminGroupsBulkActionRequest(req, res);
            }
            if (url === '/api/admin/groups/import-batches') {
              return h.handleAdminGroupsImportBatchesRequest(req, res);
            }
            if (url === '/api/admin/groups/import-rollback') {
              return h.handleAdminGroupsImportRollbackRequest(req, res);
            }
            if (url === '/api/admin/notifications/dedup') {
              return h.handleAdminNotificationsDedupRequest(req, res);
            }
            if (url === '/api/admin/retention/run') {
              return h.handleAdminRetentionRunRequest(req, res);
            }
            if (url === '/api/auth/check-registration') {
              return h.handleAuthCheckRegistration(req, res);
            }
            if (url === '/api/auth/mobile-password-login') {
              return h.handleAuthMobilePasswordLogin(req, res);
            }
            if (url === '/api/auth/recover-username') {
              return h.handleAuthRecoverUsername(req, res);
            }
            if (url === '/api/auth/ensure-username') {
              return h.handleAuthEnsureUsername(req, res);
            }
            if (url === '/api/auth/request-password-reset') {
              return h.handleAuthRequestPasswordReset(req, res);
            }
            if (url === '/api/auth/password-reset-confirmed') {
              return h.handleAuthPasswordResetConfirmed(req, res);
            }
            if (url === '/api/auth/activity') {
              return h.handleAuthActivity(req, res);
            }
            if (url === '/api/auth/security-event') {
              return h.handleAuthSecurityEvent(req, res);
            }
            if (url === '/api/auth/delete-account') {
              return h.handleAuthDeleteAccount(req, res);
            }
            if (url === '/api/auth/provision-user') {
              return h.handleAuthProvisionUser(req, res);
            }
            if (url === '/api/auth/provision-google-user') {
              return h.handleAuthProvisionGoogleUser(req, res);
            }
            if (url === '/api/auth/provision-phone-user') {
              return h.handleAuthProvisionPhoneUser(req, res);
            }
            if (url === '/api/groups/detail') {
              return h.handleGroupDetailRequest(req, res);
            }
            if (url === '/api/groups/submit') {
              return h.handleGroupSubmitRequest(req, res);
            }
            if (url === '/api/reports/submit') {
              return h.handleReportSubmitRequest(req, res);
            }
            if (url === '/api/contacts/submit') {
              return h.handleContactSubmitRequest(req, res);
            }
            if (url === '/api/complaints/submit') {
              return h.handleComplaintSubmitRequest(req, res);
            }
            if (url === '/api/email-change/request') {
              return h.handleDevEmailChangeRequest(req, res);
            }
            if (url === '/api/email-change/resend') {
              return h.handleDevEmailChangeResend(req, res);
            }
            if (url === '/api/email-change/verify') {
              return h.handleDevEmailChangeVerify(req, res);
            }
            if (url === '/api/email-change/session-refresh') {
              return h.handleDevEmailChangeSessionRefresh(req, res);
            }
            if (url === '/api/email-change/cancel') {
              return h.handleDevEmailChangeCancel(req, res);
            }
            if (url === '/api/telemetry/visitor-hit') {
              return h.handleTelemetryVisitorHit(req, res);
            }
            if (url === '/api/telemetry/search-query') {
              return h.handleTelemetrySearchQuery(req, res);
            }
            if (url === '/api/telemetry/turnstile-error') {
              return h.handleTelemetryTurnstileError(req, res);
            }
            return next();
          })
          .catch(next);
      });
    },
  };
}

const port = 3000;
const basePath = process.env.BASE_PATH || '/';

export default defineConfig(async ({ command }) => ({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    ...(command === 'build'
      ? [firebaseEnvGuardPlugin(), gscVerificationGuardPlugin(), buildVersionJsonPlugin()]
      : [adminApiPlugin()]),
    ...(process.env.NODE_ENV !== 'production'
      ? [runtimeErrorOverlay()]
      : []),
    ...(process.env.NODE_ENV !== 'production' &&
    process.env.REPL_ID !== undefined
      ? [
          await import('@replit/vite-plugin-cartographer').then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, '..'),
            }),
          ),
          await import('@replit/vite-plugin-dev-banner').then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      '@assets': path.resolve(
        import.meta.dirname,
        '..',
        '..',
        'attached_assets',
      ),
    },
    dedupe: ['react', 'react-dom'],
  },
  root: path.resolve(import.meta.dirname),
  optimizeDeps: {
    include: ['recharts', 'lucide-react', 'wouter', 'sonner', 'framer-motion'],
  },
  esbuild:
    command === 'build'
      ? {
          pure: ['console.log', 'console.info', 'console.debug'],
        }
      : undefined,
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('/src/lib/india-data') ||
            id.includes('/src/lib/default-taxonomies') ||
            id.includes('/src/lib/taxonomy-visuals')
          ) {
            return 'app-static-data';
          }
          if (!id.includes('node_modules')) {
            return;
          }
          // React core runtime
          if (id.includes('react/') || id.includes('react-dom/') || id.includes('scheduler')) {
            return 'vendor-react';
          }
          // Firebase partitioned to isolate firestore/webchannel from auth/core
          if (id.includes('@firebase/firestore') || id.includes('firebase/firestore') || id.includes('webchannel-wrapper')) {
            return 'vendor-firebase-firestore';
          }
          if (id.includes('@firebase/auth') || id.includes('firebase/auth')) {
            return 'vendor-firebase-auth';
          }
          if (id.includes('firebase')) {
            return 'vendor-firebase-core';
          }
          // Recharts and all its sub-dependencies (d3, victory-vendor, recharts-scale)
          if (id.includes('recharts') || id.includes('d3-') || id.includes('victory-vendor') || id.includes('recharts-scale')) {
            return 'vendor-recharts';
          }
          // Framer Motion and all motion primitives (motion-dom, motion-utils)
          if (id.includes('framer-motion') || id.includes('motion-dom') || id.includes('motion-utils')) {
            return 'vendor-framer';
          }
          // Icon libraries
          if (id.includes('lucide-react') || id.includes('react-icons')) {
            return 'vendor-icons';
          }
          // Radix and dialog/input UI primitives
          if (id.includes('@radix-ui') || id.includes('vaul') || id.includes('cmdk') || id.includes('embla-carousel') || id.includes('input-otp')) {
            return 'vendor-ui';
          }
          // Form handling & validation schemas
          if (id.includes('react-hook-form') || id.includes('@hookform') || id.includes('zod')) {
            return 'vendor-forms';
          }
          // Core utilities (query client, routing, theme, styling, notifications)
          if (id.includes('@tanstack') || id.includes('wouter') || id.includes('next-themes') || id.includes('sonner') || id.includes('clsx') || id.includes('tailwind-merge') || id.includes('class-variance-authority')) {
            return 'vendor-core';
          }
        },
      },
    },
  },
  server: {
    port,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
    fs: {
      strict: true,
    },
  },
  preview: {
    port,
    host: '0.0.0.0',
    allowedHosts: true,
  },
}));
