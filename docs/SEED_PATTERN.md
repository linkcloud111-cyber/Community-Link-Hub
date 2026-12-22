# LinkCloud Seed & Restore Pattern (`docs/SEED_PATTERN.md`)

**Status:** L2 Canonical Pattern (Owner Decision #1 — explicit restore only, no automatic resurrection)

## 1. Core Policy

1. **No automatic resurrection on reload.** Opening Settings > FAQs or Settings > Help Center (`GET /api/admin/faqs`, `GET /api/admin/help-articles`) **never** recreates deleted default items.
2. **Explicit Webmaster-only restore.** Missing default items are recreated only when an authenticated Webmaster explicitly clicks **Restore Missing Defaults** and confirms the warning dialog (`POST /api/admin/faqs` or `POST /api/admin/help-articles` with `{ action: "restore-missing-defaults" }`).
3. **Never overwrite existing or custom items.** Restore runs create-if-absent (`createDocIfAbsent` / `.create()`) using stable IDs (`default-faq-001`..`025`, `default-help-001`..`024`). Existing edited default items and custom items are skipped untouched.
4. **Always Draft + Enabled, never auto-published.** Recreated default FAQs and Help Center articles always start as `status: "draft"` and `enabled: true`. Only Webmaster-published + enabled items appear publicly.
5. **Concurrency safe & idempotent.** An in-isolate promise guard (`activeFaqSeedRun` / `activeHelpSeedRun`) plus atomic `createDocIfAbsent` prevents duplicate records or duplicate audit entries during concurrent clicks.
6. **Audit logged.** Every restore that creates missing items writes an `audit_logs` record (`FAQ Default Restored` or `Help Article Default Restored`) with actor UID/email, created IDs, skipped count, failed count, and timestamp.
7. **Zero auto-seed on public routes.** Public `GET /api/faqs` and `GET /api/help-articles` never invoke any seed or restore code.

## 2. System-by-System Inventory

| Domain | Source Module | Stable IDs / Marker | Trigger | Safe Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **Default Hindi FAQs (25)** | `src/lib/default-faqs-seed.ts` | `default-faq-001`..`025` / `seedMarkers/default_faqs_v1` | Explicit Webmaster button (`POST /api/admin/faqs`, `action: "restore-missing-defaults"`) | Draft + Enabled, create-if-absent, preserves edits & custom FAQs, audit logged |
| **Default Bilingual Help Articles (24)** | `src/lib/default-help-articles-seed.ts` | `default-help-001`..`024` / `seedMarkers/default_help_articles_v1` | Explicit Webmaster button (`POST /api/admin/help-articles`, `action: "restore-missing-defaults"`) | Draft + Enabled, create-if-absent, preserves edits, custom articles & audience permissions, audit logged |
| **Optional SEO Drafts (4 FAQs + Guides)** | `src/lib/cms-schema.ts` (`buildSeoBilingualFaqDrafts`, `buildSeoGuideHelpDrafts`) | `faq_seo_bilingual_1..4` | Explicit `POST /api/admin/cms/seed` with `{ includeSeoDrafts: true }` | Opt-in only; never run automatically; kept distinct from the 25 default Hindi FAQs |
| **Starter CMS Legal/Info Pages** | `src/lib/cms-schema.ts` | `about`, `faq`, `help`, `privacy`, `terms`, `dmca`, `disclaimer` | Explicit `POST /api/admin/cms/seed` (`dryRun` supported) | Draft only; legal pages stay Draft until owner review & publish |
| **Locations (States / Districts / Cities)** | `src/lib/firestore.ts` (`seedDefaultLocations`) | `states`, `districts`, `cities` | Explicit button in `admin-locations.tsx` | Explicit action only; creates missing defaults without overwriting |
| **Categories & Platforms** | `src/lib/firestore.ts` | `categories`, `platforms` | Explicit button in `admin-categories.tsx` | Explicit action only; creates missing defaults without overwriting |

## 3. Reconciling `buildSeoBilingualFaqDrafts()`

- `buildSeoBilingualFaqDrafts()` (`src/lib/cms-schema.ts`) returns 4 supplemental bilingual SEO drafts (`faq_seo_bilingual_1`..`4`).
- It is **not** called during FAQ listing, FAQ restore, or public reads.
- It is executed only when a Webmaster explicitly passes `includeSeoDrafts: true` to `POST /api/admin/cms/seed`, and is covered by `scripts/test-seo-keyword-drafts.cjs`.
- Therefore it does **not** conflict with the 25 default Hindi FAQs (`default-faq-001`..`025`).

## 4. API & Client Contract

- `GET /api/admin/faqs` returns `{ success: true, faqs, missingDefaultCount, missingDefaultIds }` (read-only).
- `POST /api/admin/faqs` with `{ action: "restore-missing-defaults" }` runs `handleAdminRestoreMissingDefaultFaqs` and returns `{ success: true, createdCount, skippedCount, failedCount, alreadyCompleted, restoredIds, missingDefaultCount, missingDefaultIds, message }`.
- `GET /api/admin/help-articles` returns `{ success: true, articles, missingDefaultCount, missingDefaultIds }` (read-only).
- `POST /api/admin/help-articles` with `{ action: "restore-missing-defaults" }` runs `handleAdminRestoreMissingDefaultHelpArticles` and returns `{ success: true, createdCount, skippedCount, failedCount, alreadyCompleted, restoredIds, missingDefaultCount, missingDefaultIds, message }`.

## 5. Preserved Systems

- **Universal Help Center Bulk Actions** (sequential chunks of `10`, max `100` unique IDs, deterministic `auditId`, `auditFailedIds` reporting, HTTP `207`, retry & resume) remain **completely untouched** and separate from restore/seed logic.
