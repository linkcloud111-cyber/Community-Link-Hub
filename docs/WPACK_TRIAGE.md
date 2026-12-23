# LinkCloud W-Pack Triage & Checkpoint (`docs/WPACK_TRIAGE.md`)

**Date:** 2026-12-23  
**Mode:** Local only (no deploy, no live Firestore reads/writes, no dependency changes, no publishing/approval of legal pages).  
**Git Status:** `.git` absent in snapshot (`fatal: not a git repository (or any of the parent directories): .git`). Phase checkpoints are tracked strictly in `PROGRESS.md`.

---

## W0 Baseline Verification

| Check | Status | Notes |
| :--- | :--- | :--- |
| Root `npm run typecheck` | PASS | Exit `0` |
| Workspace `npm --prefix artifacts/linkcloud run typecheck` | PASS | Exit `0` |
| `node scripts/sync-rules.cjs --check` | PASS | `31,868` B identical across root and `artifacts/linkcloud` |
| Build (`dist/`) | PASS | `3.7M` (`68` assets) |
| CF Functions dry-bundle | PASS | `83` routes + `_middleware.ts` = `84/84` bundled |

---

## Triage Findings (`file:line` Evidence)

### (a) Empty / Incomplete "On this page" TOC & Public Draft Summaries
- **`artifacts/linkcloud/src/components/cms/PublishedCmsPageView.tsx:125-139`**: `tocItems` skipped `notice` and `faq_item` blocks and depended strictly on raw `block.id` matching `CmsBlockRenderer.tsx` rather than generating stable canonical slug anchors from real section headings across both languages. Any block lacking a heading or using non-matching IDs yielded empty or broken TOC links; Webmaster preview did not reuse the same TOC builder.
- **`artifacts/linkcloud/src/lib/cms-schema.ts:686-690`**: `isInternalDraftEditorialSubtitle` only guarded client rendering in `PublishedCmsPageView.tsx:119`; legacy draft eyebrows/subtitles still leaked through the public API response and edge SSR metadata.
- **`artifacts/linkcloud/src/lib/cms-schema.ts:663-681`**: `isInternalDraftEditorialNoticeBlock` only matched `type === "notice"` blocks in React client rendering, missing internal editorial phrases in `paragraph`, `heading`, `bullet_list`, `subtitle`, `description`, or Hindi equivalents (`ड्राफ्ट कानूनी`, `ड्राफ्ट गोपनीयता`, `ड्राफ्ट अस्वीकरण`, `ड्राफ्ट कॉपीराइट`, `मालिक की समीक्षा आवश्यक`, `confirm designated privacy/grievance contact details`).

### (b) BUG-02: Public Projection & Edge Shell Verbatim Output
- **`artifacts/linkcloud/src/server/cms-core.ts:516-555`**: `handlePublicGetCmsPage` omitted `reviewStatus`/`internalReviewNotes`, but returned `page.subtitle`, `page.description`, `page.blocks`, `page.subtitleHi`, `page.descriptionHi`, and `page.blocksHi` **verbatim** without removing legacy internal editorial blocks/eyebrows or resolving Owner Facts tokens.
- **`artifacts/linkcloud/src/lib/edge-seo.ts:1109-1135`**: `buildEdgeSeoForRequest` emitted `page.title`, `page.subtitle`, `page.description`, SEO metadata, and `page.blocks.slice(0, 12)` **verbatim** into edge SSR HTML for any published CMS page, exposing legacy v11/v12 internal draft text to crawlers and non-JS visitors.
- **`artifacts/linkcloud/src/server/cms-core.ts:437-461`**: Explore list projection (`?list=explore`) also returned `subtitle`, `description`, and `seo` without internal-text sanitization.

### (c) W6 Audit Items Reproduced
1. **`artifacts/linkcloud/functions/_middleware.ts:131-162`**: `isNonHtmlStaticFilePath` (`:131`) executes **before** `shouldBypassEdgeMiddleware` (`:160`), intercepting `/assets/*.js` and `/favicon.svg` through `env.ASSETS.fetch` instead of bypassing immediately (`test-edge-middleware.cjs` #7 failed `9/10` with `bypassOk: false`).
2. **`scripts/test-firestore-security-behavior.cjs:17,33-38`**: Connects to live Firestore via `firebase-applet-config.json` and logs `[PASS - REJECTED]` on **any** error (not strictly `permission-denied`), contradicting `PROGRESS.md:5`. `test-3-identity-authorization.cjs` and `test-webmaster-panel-behavior.cjs` also hit live Firestore without an explicit opt-in env flag.
3. **Stale Offline Tests:**
   - `scripts/test-submission-modes.cjs:432,536-643`: Deletes `TURNSTILE_SITE_KEY` at `:432` and restores only `TURNSTILE_SECRET_KEY` for `3d–3g`, causing `503` after N1b fail-closed Turnstile (`10/14`).
   - `scripts/test-bulk-import-b8.cjs`: Hardcodes `firestore.rules` byte size `30,903` B instead of checking hardened rule content (`31,868` B, `50/51`).
   - `scripts/test-core-features-regression.cjs` (#10): Hardcodes `7` CMS templates instead of `9` canonical slugs (`13/14`).
   - `scripts/test-perf-stability-p7.cjs` (`8a`): Static regex fails on `group-card.tsx:110-116` spread `{...buildResponsiveCloudinaryImageProps(...)}` even though `cloudinary.ts:169-170` sets `width`/`height` (`11/12`).
   - `scripts/test-duplicates-placeholders-g4.cjs`: Flags intentional `@media print` hex literals (`src/index.css:422-450`), warning strings (`cms-schema.ts:595`, `CmsPageEditorModal.tsx:511`), `dummy` comment (`check-secret.ts:36`), and `example.com` placeholders (`ComplaintTab.tsx:277`, `complaint.tsx:468`) (`8/10`).
   - `scripts/test-prehydration-and-hero-h2-h3.cjs` (`H3-2`): Cold load with aborted network renders default headline in loading `sr-only <h1>` (`hasDefaultHeadline: true`, `5/6`).
4. **Silent `onSnapshot` error handler**: `artifacts/linkcloud/src/contexts/LocationContext.tsx:435` uses empty `() => {}`; `artifacts/linkcloud/src/lib/firestore.ts:3897` announcements listener must be verified.
5. **ESLint**: Not installed (`package.json` maps `"lint"` to `tsc --build`). Per W6 rules, **no install** performed; recorded as an owner decision.

---

## W-Pack Execution Plan
- **W1**: Single shared server+client sanitizer (`src/lib/legal-content.ts`) applied across public CMS API, explore list, edge shell, SEO/JSON-LD, sitemap descriptions, and client render; regression test on old v11/v12 fixtures.
- **W2**: Webmaster-only Owner Facts store (`settings/legal_owner_facts`), `/api/admin/cms/owner-facts` (Node + CF), token resolver (`{{operatorName}}`, `{{contactEmail}}`, `{{grievanceContact}}`, `{{jurisdiction}}`, `{{minimumAge}}`, `{{breachNotification}}`, `{{effectiveDate}}`), confirmed-email gate, and missing-facts preview.
- **W3**: Complete, code-verified bilingual EN/HI templates (`src/lib/legal-templates.ts`) for Privacy, Terms, DMCA/Copyright, and Disclaimer (draft, `owner_review_required`, `effectiveDate: null`).
- **W4**: Shared canonical slug & TOC builder (`buildCmsTocItems`, `getBlockAnchorId`) reused by public page, edge shell, and Webmaster preview.
- **W5**: Premium legal page UI (hero, breadcrumb, reading progress bar, sticky/collapsible TOC, numbered section cards, copyable anchor links, real-content Key Points, related policy cards, back-to-top, print layout, Devanagari stack, 360/390/430 px mobile).
- **W6**: Middleware bypass order fix, live-test safety flags & `permission-denied` assertion, stale test fixes with written reasons, `LocationContext`/`firestore.ts` `onSnapshot` error callbacks, and `PROGRESS.md` reconciliation.
- **W7**: Read-only Live Content Health check in Settings → Legal Pages using shared computation.
- **W8**: Full offline/mocked verification & documentation updates.
