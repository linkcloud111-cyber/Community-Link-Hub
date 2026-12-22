# Default Hindi FAQ Seed Plan (`docs/FAQ_SEED_PLAN.md`)

**Date:** 2026-12-21  
**Scope:** N2 — 25 default FAQs in simple, professional Hindi (Devanagari) with English UI labels in brackets where helpful.

---

## Architecture & Single Source

- **Seed module (single source):** `artifacts/linkcloud/src/lib/default-faqs-seed.ts`
  - Exports `DEFAULT_FAQ_SEED_VERSION = 1`, `DEFAULT_FAQ_SEED_MARKER_PATH = "seedMarkers/default_faqs_v1"`, and `DEFAULT_HINDI_FAQS` (`25` items, IDs `default-faq-001` to `default-faq-025`).
  - Each record has `id`, `seedKey`, `seedVersion`, `question`, `answer`, `category`, `sortOrder` (`1..25`), `enabled: true`, `status: "draft"`.
- **Server-only marker:** `seedMarkers/default_faqs_v1` (protected by default-deny in `firestore.rules`; ZERO new `SiteSettings` keys added; `DEFAULT_SITE_SETTINGS` stays at 99 keys).
- **Execution trigger:** `handleAdminListFaqs(storage, actor)` in `artifacts/linkcloud/src/server/cms-core.ts` — shared by both Cloudflare Pages Functions (`functions/api/admin/faqs.ts`) and Node dev server (`src/server/cms-api.ts`). Runs **only** on verified-webmaster requests (`requireWebmasterAuth` / `requireAdmin`).
- **Idempotency & safety:**
  - Always checks all 25 stable default IDs (`default-faq-001`..`default-faq-025`) on verified-webmaster `Settings > FAQs` loads; if any default FAQ document is missing (including deleted defaults), it is automatically recreated with its original stable ID and default content (`Draft` + `Enabled`), and the recreation is recorded in `audit_logs` (`FAQ Default Auto-Seed Recreated`).
  - Existing FAQs (including edited default FAQs) and custom FAQs are never overwritten, deleted, or recreated.
  - Atomic `createDocIfAbsent` (`firestoreCreateDocIfAbsent` on CF, `doc.create` on Node) + module-level concurrency coalescing prevent duplicate writes or duplicate audit logs across parallel requests.
  - Partial-failure safe: writes `completed: true` only after all 25 items succeed (or are skipped as already present); when nothing is missing and the marker is already completed, no marker write or audit log is emitted.
- **Initial state:** Every seeded FAQ starts **`Draft` (`status: "draft"`) + `Enabled` (`enabled: true`)** so nothing goes live publicly until the Webmaster reviews and publishes selected items.
- **4-Way public visibility rule:** `/faq`, homepage FAQ section (`home.tsx`), JSON-LD (`buildFaqPageJsonLd`), and edge middleware (`edge-seo.ts` / `public-bootstrap.ts`) show **only** `enabled !== false && status !== "draft"`.
- **Admin controls (`admin-settings.tsx` FAQs tab):**
  - Per-item: `Enabled`/`Disabled` toggle, `Published`/`Draft` status selector, Edit Q/A, Category, Sort Order, Up/Down reorder, `Preview`, and Delete.
  - Batch: Multi-select checkboxes + **`Publish selected`** and **`Disable selected`** with confirmation dialog, affected counts, and audit logs.

---

## Topic Order (`default-faq-001` to `default-faq-025`)

1. LinkCloud क्या है?
2. LinkCloud का उपयोग कैसे करें?
3. क्या LinkCloud पर ग्रुप खोजना मुफ्त है?
4. ग्रुप या कम्युनिटी कैसे खोजें?
5. कौन-कौन से प्लेटफॉर्म के ग्रुप मिलते हैं? (WhatsApp, Telegram, Discord, आदि)
6. Category, State, District और City से ग्रुप कैसे फ़िल्टर करें?
7. ग्रुप में कैसे शामिल (Join) हों?
8. अगर किसी ग्रुप का इनवाइट लिंक काम नहीं कर रहा हो तो क्या करें?
9. किसी ग्रुप को Favorite/Save कैसे करें?
10. क्या बिना अकाउंट बनाए ग्रुप देख सकते हैं?
11. अकाउंट कैसे बनाएं और ईमेल सत्यापित (Verify) कैसे करें?
12. मोबाइल नंबर या यूज़रनेम से लॉगिन कैसे करें?
13. पासवर्ड भूल जाने पर रीसेट कैसे करें?
14. अपना ग्रुप या कम्युनिटी LinkCloud पर कैसे सबमिट (Submit Group) करें?
15. ग्रुप सबमिट करते समय कौन-सी जानकारी और नियम ज़रूरी हैं?
16. सबमिट किए गए ग्रुप की समीक्षा (Review) में कितना समय लगता है? *(No fixed time promised!)*
17. सबमिट किया गया ग्रुप अस्वीकृत (Reject) क्यों हो सकता है?
18. अपने सबमिट किए गए ग्रुप का स्टेटस कैसे देखें और एडिट कैसे करें?
19. गलत, स्पैम या टूटे हुए लिंक की रिपोर्ट (Report) कैसे करें?
20. शिकायत (Complaint) या कॉपीराइट (DMCA) नोटिस कैसे दर्ज करें?
21. क्या LinkCloud किसी ग्रुप की सुरक्षा सुनिश्चित करता है? *(Explicitly NO safety guarantee!)*
22. क्या LinkCloud ग्रुप एडमिन या ओनर की पहचान की पुष्टि करता है? *(Explicitly NO owner identity verification!)*
23. LinkCloud मेरी व्यक्तिगत जानकारी (Privacy) कैसे उपयोग और सुरक्षित रखता है? *(Matches actual Privacy Policy & links `/privacy`)*
24. अपना ईमेल या मोबाइल नंबर कैसे बदलें और अकाउंट कैसे डिलीट करें?
25. किसी अन्य प्रश्न या सहायता के लिए Webmaster से संपर्क कैसे करें?

---

## Content Truth Rules

- Only real existing routes are referenced: `/`, `/groups`, `/submit`, `/login`, `/register`, `/verify-email`, `/dashboard`, `/my-groups`, `/favorites`, `/contact`, `/complaint`, `/dmca`, `/disclaimer`, `/privacy`, `/terms`, `/help`, `/faq`, `/about`.
- Forbidden words banned in every Q/A: `guarantee`, `100%`, `instant`, `verified owner`, `within 24 hours`.
- Q16 states review duration depends on queue volume and moderation checks (no fixed SLA).
- Q21 and Q22 explicitly state LinkCloud does not guarantee safety of external groups and does not verify group owners' real-world identities.
- Q23 matches LinkCloud's actual data handling (account email/profile, submitted listing data, security/rate-limit logs, no selling of data) and references `/privacy`.
