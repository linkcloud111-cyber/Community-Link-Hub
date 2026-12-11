# LinkCloud — SEO Keyword Map & Search Intent Architecture

**Canonical Origin:** `https://community-link-hub.pages.dev`  
**Rule of 1:** One search intent cluster = one canonical URL (`1:1`). Never emit multiple competing indexable routes for the same query intent, never generate thin/doorway pages, and never publish unverified counts, ratings, or affiliation claims.

---

## 1. Canonical Route-to-Intent Map

| Canonical Route | Page Type & Hub | Primary English Keyword Cluster | Hindi / Hinglish Search Intent | Index Policy & Threshold |
| :--- | :--- | :--- | :--- | :--- |
| `/` | Homepage (`Home`) | `indian public community groups directory`, `join public groups online india`, `whatsapp telegram discord groups directory india` | `india public groups directory`, `indian community group join link` | `index, follow` (always canonical `https://community-link-hub.pages.dev/`) |
| `/groups` | Public Directory (`GroupsPage`) | `browse public groups india`, `search community invite links` | `online group search india`, `category wise public group list` | `index, follow` **only on clean `/groups`**; parameterized filters (`?q=`, `?sort=`, `?featured=`, multi-filters) -> `noindex, follow`, canonical `/groups`; single `?category=` / `?platform=` -> canonicalizes to `/category/:slug` / `/platform/:slug` |
| `/category/:slug` | Category Hub (`DirectoryLanding`) | `<category> public groups india`, `<category> community invite links` (e.g., `education public groups india`, `tech coding community groups`) | `<category> group link india`, `<category> community kaise join kare` | `index, follow` + `CollectionPage` + `ItemList` **only when active approved groups >= `MIN_INDEXABLE_GROUPS` (`3`)**; `< 3` -> `noindex, follow` and omitted from `sitemap.xml` |
| `/platform/:slug` | Platform Hub (`DirectoryLanding`) | `public <platform> groups india`, `<platform> community links directory` (e.g., `public whatsapp groups india`, `telegram channels directory india`) | `<platform> group link kaise milega`, `<platform> public group directory` | `index, follow` **only when active approved groups >= `MIN_INDEXABLE_GROUPS` (`3`)**; explicit non-affiliation with WhatsApp, Meta, Telegram, Discord, Signal, or Google |
| `/state/:slug` | State Hub (`DirectoryLanding`) | `<state> community groups india`, `public groups in <state>` (e.g., `maharashtra community groups`, `delhi public groups`) | `<state> ke public groups`, `<state> city community link` | `index, follow` **only when location is enabled and active approved groups >= `MIN_INDEXABLE_GROUPS` (`3`)** |
| `/district/:slug` | District Hub (`DirectoryLanding`) | `<district> public community groups`, `local <district> groups directory` | `<district> local group link`, `<district> community directory` | `index, follow` **only when location is enabled and active approved groups >= `MIN_INDEXABLE_GROUPS` (`3`)** |
| `/groups/:id` | Group Detail (`GroupDetailPage`) | `<group-name> community rules and invite overview` | `<group-name> group details aur rules` | `index, follow` only when `status === "approved"`, `linkStatus !== "inactive"`, `hidden !== true`, and state/district/city/category/platform enabled; otherwise HTTP `404` + `noindex, nofollow` |
| `/faq` | Frequently Asked Questions | `linkcloud faq`, `how public group directory works`, `is linkcloud free and safe` | `group submit aur report kaise kare`, `linkcloud kya hai faq` | `index, follow` only when published in `cms_pages/faq` (`BreadcrumbList` + `FAQPage` when published FAQs exist) |
| `/help` | Help & Safety Guides | `how to verify group invite links`, `community submission safety guide` | `safe community group join guide`, `broken invite link report guide` | `index, follow` only when published in `cms_pages/help` |
| `/about` | Platform Mission & Editorial Policy | `about linkcloud`, `independent public community directory india` | `linkcloud ke baare mein`, `non-affiliated directory platform` | `index, follow` only when published in `cms_pages/about` |
| `/contact` | Support Desk | `contact linkcloud webmaster`, `directory listing support inquiry` | `linkcloud support contact`, `listing help desk` | `index, follow` (`ContactPage` / `BreadcrumbList`) |
| `/complaint` | Grievance & Takedown Portal | `report spam group link`, `copyright takedown request linkcloud`, `file directory grievance` | `fake ya broken group report kaise kare`, `group link removal complaint` | `index, follow` (`BreadcrumbList`) |

---

## 2. Non-Indexable Routes (Strictly Excluded from Keyword Targeting)

The following routes MUST never target search keywords, MUST emit `noindex, nofollow`, and MUST stay out of `/sitemap.xml`:
- **Auth & Account Actions:** `/login`, `/register`, `/verify-email`, `/acctmgmt`, `/verify-handler`, `/email-action`, `/reset-password`
- **Member & Webmaster Consoles:** `/dashboard`, `/my-groups`, `/profile`, `/settings`, `/favorites`, `/notifications`, `/submit`, `/webmaster/*`, `/admin/*`
- **Search / Sort / Multi-Filter Combinations:** Any `/groups?...` URL containing `?q=`, `?sort=`, `?featured=true`, `?state=&district=`, or multiple active filters (`noindex, follow`, canonical pointing to `/groups`).
- **Thin Taxonomy Hubs:** Any `/category/:slug`, `/platform/:slug`, `/state/:slug`, or `/district/:slug` with fewer than `MIN_INDEXABLE_GROUPS` (`3`) eligible active approved groups (`noindex, follow`, omitted from `/sitemap.xml`).

---

## 3. Editorial & Anti-Cannibalization Rules

1. **Non-Affiliation Clarity:** Every platform hub (`/platform/whatsapp`, `/platform/telegram`, `/platform/discord`, etc.), Help guide, and FAQ clearly states that LinkCloud is an independent public index of user-submitted links and is **not affiliated with, endorsed by, or sponsored by WhatsApp, Meta, Telegram, Discord, Signal, or Google**.
2. **Evidence-Only Copy:** Never claim unverified counts (e.g., `"thousands of groups"`, `"10,000+ active links"`), fabricated star ratings, or guaranteed external moderation inside messaging apps.
3. **Draft-First Publishing:** New editorial guides and Hindi/Hinglish FAQ entries created in code (`buildSeoGuideHelpDrafts()`, `buildSeoBilingualFaqDrafts()`) always start with `status: "draft"` and remain hidden from `/api/faqs`, `/api/help-articles`, `/sitemap.xml`, and public Edge SSR until explicitly reviewed and published by the Webmaster.
