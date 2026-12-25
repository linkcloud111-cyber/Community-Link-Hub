# LinkCloud Bilingual (English / Hindi) Coverage Matrix

**Last Verified:** Local X1–X6 verification pass (`node scripts/test-bilingual-x1-x4.cjs` — `24 passed, 0 failed`).
**Scope:** Local source templates, default seed data, single-source coverage helpers, public rendering components, and Webmaster indicators. Zero live Firestore reads/writes performed; nothing published or deployed.

## 1. CMS Page Templates (9 / 9 Complete)

All 9 CMS templates include English and Hindi `title`, `subtitle`, `description`, structured `blocks` / `blocksHi`, and `seo.seoTitle` / `seo.seoTitleHi` / `seo.seoDescription` / `seo.seoDescriptionHi` / `seo.seoKeywords` / `seo.seoKeywordsHi`. Legal pages remain `draft` and require explicit owner review and confirmed owner facts before publishing.

| Slug | Route | EN Blocks | HI Blocks | EN Headings | HI Headings | Missing EN | Missing HI | Empty HI Blocks | Identical HI===EN (non-allowlisted) |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `about` | `/about` | 7 | 7 | 7 | 7 | 0 | 0 | 0 | 0 |
| `faq` | `/faq` | 4 | 4 | 4 | 4 | 0 | 0 | 0 | 0 |
| `help` | `/help` | 4 | 4 | 4 | 4 | 0 | 0 | 0 | 0 |
| `contact` | `/contact` | 2 | 2 | 2 | 2 | 0 | 0 | 0 | 0 |
| `complaint` | `/complaint` | 2 | 2 | 2 | 2 | 0 | 0 | 0 | 0 |
| `privacy` | `/privacy` | 15 | 15 | 15 | 15 | 0 | 0 | 0 | 0 |
| `terms` | `/terms` | 20 | 20 | 20 | 20 | 0 | 0 | 0 | 0 |
| `dmca` | `/dmca` | 11 | 11 | 11 | 11 | 0 | 0 | 0 | 0 |
| `disclaimer` | `/disclaimer` | 14 | 14 | 14 | 14 | 0 | 0 | 0 | 0 |

## 2. Default Seed Collections

| Collection | Total | Missing EN | Missing HI | Missing `categoryHi` | Identical HI===EN | Parity Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| Default FAQs (`default-faq-001`..`025`) | 25 | 0 | 0 | 0 | 0 | Complete (`DEFAULT_FAQ_SEED_VERSION = 1`, `DEFAULT_FAQ_BILINGUAL_REVISION = 2`, draft + enabled) |
| Default Help Articles (`default-help-001`..`024`) | 24 | 0 | 0 | 0 | 0 | Complete (`stepsHi` & `troubleshootingHi` exact count match, draft + enabled) |

## 3. Public Visitor UI Surfaces & SEO

| Surface | File(s) | Status | Notes |
| :--- | :--- | :--- | :--- |
| Global Navbar & Language Switcher | `src/components/navbar.tsx`, `src/components/LanguageSwitcher.tsx` | Complete | All nav links, skip link, submit CTA, and sign-out toast localized EN/HI |
| Global Footer (4 Groups) | `src/components/footer.tsx` | Complete | Explore, LinkCloud, Support, Legal groups + copyright + LanguageSwitcher |
| Published CMS Pages & Legal View | `src/components/cms/PublishedCmsPageView.tsx` | Complete | Switches blocks, headings, TOC, metadata, and `usePageSEO` (`seoTitleHi`/`seoDescriptionHi`/`seoKeywordsHi`) |
| Homepage FAQ Section & JSON-LD | `src/pages/home.tsx` | Complete | Uses `getLocalizedFaqContent(f, lang)` for accordion and `buildHomePageJsonLd` |
| Public FAQ Page & JSON-LD | `src/pages/faq.tsx` | Complete | Uses `getLocalizedFaqContent(f, lang)`, bilingual search, localized category filters, localized `FAQPage` JSON-LD |
| Help Center Page | `src/pages/help.tsx` | Complete | Uses `getLocalizedHelpCategory`, bilingual search including `categoryHi`, localized SEO |
| 404 Not Found Page | `src/pages/not-found.tsx` | Complete | Heading, description, badge, SEO, and buttons localized EN/HI |

## 4. Webmaster Console Language & Coverage Tooling

- **Webmaster UI chrome remains 100% professional English** (verified by `test-content-management-relocation.cjs` check `4c`).
- Single-source coverage helper: `artifacts/linkcloud/src/lib/i18n-coverage.ts` (including `LATIN_BRAND_AND_TECH_ALLOWLIST`, `getCmsPageTranslationCoverage`, `getFaqTranslationCoverage`, `getHelpArticleTranslationCoverage`, `matchesCoverageFilter`).
- `CmsPagesManager.tsx`: per-card `EN` / `HI` chips + `All Languages / Missing Hindi / Missing English / EN + HI Complete` filter + summary missing counts.
- `CmsPageEditorModal.tsx`: `Load Clean EN/HI Template` enabled for all 9 CMS slugs (draft-only confirm dialog; `owner_review_required` reset applies to legal pages only) + Hindi SEO inputs.
- `LegalOwnerFactsPanel.tsx`: Live Content Health table displays `missingEnFields` and `missingHiFields` alongside EN/HI TOC counts.
- `admin-settings.tsx` → FAQ Management: summary coverage badges, `EN` / `HI` row chips, coverage filter, bilingual search, **English | Hindi** tabs in Add/Edit/Preview modal, and dry-run + apply **Fill Missing Translations** tool (strictly unedited seeded defaults only).
- `admin-settings.tsx` → Help Center Article Management: summary coverage badges, `EN` / `HI` row chips, coverage filter, bilingual search including `categoryHi`, and `Category (Hindi)` field in the Hindi editor tab.

## 5. Responsive Verification (EN & HI)

- Verified via headless Chromium (`scripts/test-bilingual-x1-x4.cjs`) at **`360px`**, **`390px`**, and **`430px`** across all 10 key public routes (`/`, `/about`, `/faq`, `/help`, `/contact`, `/complaint`, `/privacy`, `/terms`, `/dmca`, `/disclaimer`) in both **English** and **Hindi**: **0 horizontal overflows**.
- Verified `/faq` renders localized copy with matching `<html lang="en">` / `<html lang="hi">`.

## 6. Owner-Only Items (Not Done Locally)

- Live Firestore seed / dry-run `Fill Missing Translations` execution on existing production FAQ records.
- Confirming real Legal Owner Facts (operator name, monitored email, grievance contact, jurisdiction, minimum age, breach notice policy, effective dates).
- Publishing or approving any draft legal/CMS/FAQ/Help content in production.
- Deploying to Cloudflare Pages (with production `VITE_FIREBASE_*` environment variables).
