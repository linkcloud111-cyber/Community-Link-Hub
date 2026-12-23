# LinkCloud Legal Review Checklist (`docs/LEGAL_REVIEW_CHECKLIST.md`)

> **Disclaimer:** This checklist is an engineering readiness aid only. It is **NOT legal advice**. Qualified legal counsel must review all four legal documents before any of them are switched from **DRAFT** to **Published**.

## Pre-Publish Owner Decisions (ALL Currently `OWNER REVIEW REQUIRED`)

- [ ] **Operator / Legal Entity Name:** Confirm individual operator or registered entity name to display in Footer, Privacy Policy, Terms & Conditions, and Disclaimer.
- [ ] **Active Monitored Contact & Grievance Email:** Replace any empty, placeholder (`@example.*`), or inactive legacy (`linkcloud.in`) email address in Contact Settings and legal templates.
- [ ] **Grievance Officer / Contact Designation:** Confirm whether a designated Grievance Officer name/email/address is required under IT Rules 2021 / DPDP Act 2023 (**`LEGAL REVIEW REQUIRED`**).
- [ ] **Governing Law & Jurisdiction:** Specify applicable governing law, city/state courts, and dispute process in Terms & Conditions and Disclaimer.
- [ ] **Effective Date:** Leave `effectiveDate` empty while pages remain **DRAFT**. Set genuine effective dates only on final approved publication.
- [ ] **Minimum Age & Parental Consent:** Confirm age eligibility rules and verifiable parental consent applicability under DPDP Act 2023 (**`LEGAL REVIEW REQUIRED`**).
- [ ] **Data Retention Windows:** Decide whether and when to enable automated cleanup for `complaints`, `reports`, and `contacts` (currently **disabled by default**).
- [ ] **Email Provider Disclosure:** Confirm active single email mode (`resend`, `mailjet`, or `off`) matches the live environment when publishing Privacy Policy.
- [ ] **Breach Notification Procedure & Timelines:** Confirm internal escalation path and statutory reporting obligations (**`LEGAL REVIEW REQUIRED`**).
- [ ] **Copyright & Counter-Notice Review:** Confirm Indian Copyright Act 1957 / IT Rules 2021 alignment and that no false claim of a US-registered DMCA agent appears.

## Draft Page Verification

| Page | Route | Current Status | Hindi Draft Included | Verified Uninvented Placeholders |
| :--- | :--- | :--- | :--- | :--- |
| Privacy Policy | `/privacy` | **DRAFT** | Yes (`blocksHi`) | Entity, email, jurisdiction, effective date, age, breach timelines |
| Terms & Conditions | `/terms` | **DRAFT** | Yes (`blocksHi`) | Entity, minimum age, jurisdiction, effective date |
| Copyright & DMCA | `/dmca` | **DRAFT** | Yes (`blocksHi`) | Email, response timelines, statutory review, no fake US agent claim |
| Legal Disclaimer | `/disclaimer` | **DRAFT** | Yes (`blocksHi`) | Entity, jurisdiction, fair non-blanket liability wording |

## Editor Safeguards Verified

- `detectUnverifiedClaims()` warns Webmasters about:
  - Absolute security claims (`100% secure`, `unhackable`, `military-grade encryption`)
  - Unverified telephone numbers / street addresses
  - Inactive legacy domain (`linkcloud.in`)
  - Placeholder emails (`@example.*`)
  - Remaining `OWNER REVIEW REQUIRED` markers
- `CmsPageEditorModal` additionally flags missing, placeholder, or legacy `supportEmail` values for legal pages.
- All 4 legal pages remain **DRAFT** by default and are never auto-published by seeding or restore.


## W-Pack Upgrades Verified Locally
- **Single-source public sanitization (`W1`):** API (`cms-core.ts`), Edge (`edge-seo.ts` / `_middleware.ts`), and Client (`PublishedCmsPageView.tsx`) all run `sanitizeAndResolvePublicCmsPage` so internal EN/HI draft notices and private `reviewStatus` / `internalReviewNotes` never reach public visitors even for older live revisions (`v11`/`v12`).
- **Owner Facts single source (`W2`):** Verify all 7 optional tokens (`operatorName`, `contactEmail`, `grievanceContact`, `jurisdiction`, `minimumAge`, `breachNotification`, `effectiveDate`) inside **Webmaster → Legal Pages → Owner Facts** before approving or publishing any legal page.
- **Expanded bilingual drafts (`W3`):** `src/lib/legal-templates.ts` provides complete EN/HI parity (`privacy` 15, `terms` 20, `dmca` 11, `disclaimer` 14 sections), all locked to `status: "draft"`, `reviewStatus: "owner_review_required"`, and `effectiveDate: null`.
- **Shared Live Content Health (`W7`):** `computeLegalPageLiveHealth` flags raw stored notices, placeholder contacts, EN/HI TOC parity, missing Owner Facts, and verifies sanitizer output cleanliness.
