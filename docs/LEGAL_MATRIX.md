# LinkCloud Legal & Regulatory Mapping Matrix (`docs/LEGAL_MATRIX.md`)

> **Important Notice:** This matrix maps engineering controls to general statutory themes for owner review only. It is **NOT legal advice** and makes **NO claim of legal compliance**. Every statutory interpretation item requires confirmation by qualified counsel (`LEGAL REVIEW REQUIRED`).

| Framework / Theme | Relevant Area in LinkCloud | Current Codebase State | Status / Owner Action |
| :--- | :--- | :--- | :--- |
| **DPDP Act 2023 & Rules** — Notice & transparency | `/privacy` draft discloses Firebase, Cloudflare Hosting & Turnstile, optional Cloudinary, single active email provider (`resend`/`mailjet`/`off`), Google Fonts, exact `localStorage` keys & server log collections | Implemented in **DRAFT** template (`src/lib/cms-schema.ts`) | **LEGAL REVIEW REQUIRED** — verify notice language & statutory effective dates |
| **DPDP Act 2023 & Rules** — Children / age threshold | Terms & Privacy placeholders for minimum age / verifiable parental consent | Marked `OWNER REVIEW REQUIRED` (no invented age claim) | **LEGAL REVIEW REQUIRED** |
| **DPDP Act 2023 & Rules** — Data principal rights (access/correction/erasure) | `/dashboard` profile edits, pending submission removal, account deletion request flow, `/contact` & `/complaint` | Technical flows present; formal response timelines unverified | **LEGAL REVIEW REQUIRED** |
| **DPDP Act 2023 & Rules** — Breach reporting | Privacy mentions incident assessment without inventing timelines; `docs/INCIDENT_RESPONSE.md` planned in L6 | Draft wording only | **LEGAL REVIEW REQUIRED** |
| **DPDP Act 2023 & Rules** — Retention & storage limitation | `src/lib/retention-policy.ts` defaults complaints/reports/contacts cleanup to `enabled: false` | Safe default (no accidental deletion) | Owner decision needed before enabling cleanup |
| **IT Act 2000 & IT Rules 2021** — Intermediary notice & grievance mechanism | `/complaint` portal with `GRV-*` IDs, category/listing/evidence links workflow (upgraded in L5), Webmaster moderation | Technical portal present; designated Grievance Officer identity/address missing | **OWNER REVIEW REQUIRED / LEGAL REVIEW REQUIRED** |
| **IT Act 2000 & IT Rules 2021** — Prohibited content & takedown notice | Terms prohibit unlawful/phishing/spam/copyright-infringing links; Report button & `/complaint` | Technical flows present; statutory SLA timelines NOT promised | **LEGAL REVIEW REQUIRED** |
| **Copyright Act 1957 (India) & Neutral DMCA Context** | `/dmca` draft covers scope, notice elements, temporary restriction, counter-notice, repeat infringer, abusive notices, and explicit disclaimer of no US-registered DMCA agent | Implemented in **DRAFT** template | **LEGAL REVIEW REQUIRED** |
| **Consumer / Liability Fairness** | `/disclaimer` avoids blanket liability waiver ("nothing excludes liability that cannot legally be excluded") and adds scam-awareness guidance | Implemented in **DRAFT** template | **LEGAL REVIEW REQUIRED** |
| **Accessibility & Bilingual Support** | EN / हिन्दी toggle on `/help` and `PublishedCmsPageView`, sticky/collapsible TOC, `@media print` styles, breadcrumb navigation | Implemented locally | Complete legal review before publishing Hindi translations |


| **W-Pack Public Output & Owner Facts (`W1–W7`)** | Shared `src/lib/legal-content.ts` + `src/lib/legal-templates.ts` + `settings/legal_owner_facts` (Webmaster-only API) | Implemented locally; live Firestore unchanged; all 4 templates remain **DRAFT** | Owner must confirm real facts & legal counsel review before publishing |
