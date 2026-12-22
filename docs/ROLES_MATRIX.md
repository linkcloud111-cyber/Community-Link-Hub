# LinkCloud Roles & Access Matrix (`docs/ROLES_MATRIX.md`)

**Status:** L4 Verified from actual route guards, backend handlers, and local `firestore.rules`.  
**Deployment Note:** Local `firestore.rules` hardening for `/faqs` and `/help_articles` is **LOCAL ONLY** and has **not** been deployed to live Firebase.

## 1. Roles Defined in Codebase

| Role | Identification Mechanism | Client Route Guard | Server Auth Check |
| :--- | :--- | :--- | :--- |
| **Visitor (Public)** | Unauthenticated (`request.auth == null`) | Public pages (`/`, `/groups`, `/faq`, `/help`, `/submit`, `/contact`, `/complaint`, `/privacy`, `/terms`, `/dmca`, `/disclaimer`) | Optional Bearer fails closed to `"public"` |
| **Registered Member** | Signed-in Firebase Auth user with active profile (`isActiveUser()`) | `/dashboard`, `/dashboard/submit`, `/dashboard/favorites`, `/dashboard/profile` | Valid Firebase ID token verified server-side |
| **Webmaster (Admin)** | `webmaster/{uid}` active doc OR `users/{uid}.role == 'webmaster'` active/non-suspended/non-banned | `/admin/*` routes (`ProtectedAdminRoute`) | `requireWebmasterAuth` (CF) / `requireAdmin` (Node) |

## 2. Resource Access Matrix

| Resource / Action | Visitor (Public) | Registered Member | Webmaster (Admin) | Enforcement Layer |
| :--- | :--- | :--- | :--- | :--- |
| Approved public groups | Read | Read | Read / Write / Moderate | `firestore.rules` + API |
| Public submission (`/submit`) | Conditional (only when `submissionMode == "public"` + Turnstile verified) | Allowed (when enabled) | Allowed | CF & Node submit endpoints + rate limits |
| Published Legal CMS pages (`/privacy`, `/terms`, `/dmca`, `/disclaimer`) | Read published & enabled only | Read published & enabled only | Read/Write Draft, Publish, Unpublish, Restore | `/api/cms/pages` + `/api/admin/cms/*` |
| Draft Legal CMS pages | **Denied** | **Denied** | Allowed | Server API + `firestore.rules` |
| `/faqs` (published + enabled) | Read | Read | Read / Write / Bulk / Restore | `/api/faqs` + L4 `firestore.rules` |
| `/faqs` (draft or disabled) | **Denied** | **Denied** | Allowed | `/api/faqs` + L4 `firestore.rules` |
| `/help_articles` (`public`, published + enabled) | Read | Read | Read / Write / Bulk / Restore | `/api/help-articles` + L4 `firestore.rules` |
| `/help_articles` (`member`, published + enabled) | **Denied** | Read | Read / Write / Bulk / Restore | `/api/help-articles` (optional Bearer, `Vary: Authorization`, `private, no-store`) + L4 `firestore.rules` |
| `/help_articles` (`webmaster`, draft, or disabled) | **Denied** | **Denied** | Allowed | `/api/help-articles` + `/api/admin/help-articles` + L4 `firestore.rules` |
| Restore Missing Defaults (FAQs / Help) | **Denied (401/403)** | **Denied (403)** | Allowed (explicit POST + ConfirmDialog) | `POST /api/admin/faqs` & `POST /api/admin/help-articles` |
| Help Center Bulk Actions (chunks of 10, max 100) | **Denied (401/403)** | **Denied (403)** | Allowed | `PUT /api/admin/help-articles` |
| Complaints (`complaints/*`, `GRV-*`) | Submit only (rate-limited + honeypot + Turnstile when configured); **no read** | Submit only; **no list/read of others** | Read / Update workflow / Reviewer notes / Audit log | `/api/complaints/submit` + `firestore.rules` + `/admin/contacts` |
| Group Reports (`reports/*`) | Submit per rules | Submit per rules | Read / Review / Dismiss | `firestore.rules` + `/admin/reports` |
| Contact Messages (`contacts/*`) | Submit only; **no read** | Submit only; **no read** | Read / Resolve | `/api/contacts/submit` + `firestore.rules` |
| Audit Logs (`audit_logs/*`) & Auth Logs | **Denied** | **Denied** | Read (server-managed writes) | `firestore.rules` |
| Turnstile Error Telemetry (`POST /api/telemetry/turnstile-error`) | Write numeric allowlisted code only (10/min/IP, `<=256B`, no extra fields) | Same | Read 24h aggregate counters via admin check | CF Function + `mail_state/turnstile_diagnostics` |
| Secret Check (`POST /api/admin/turnstile/check-secret`) | **Denied** | **Denied** | Allowed (5/min/uid, audit-logged, never returns secrets) | CF & Node admin routes |

## 3. L4 Security Hardening Summary (Local Only)

- **Before L4:** `/faqs/{faqId}` and `/help_articles/{articleId}` both allowed `allow read: if true;`.
- **After L4 (local `firestore.rules`):**
  - Verified zero client components call `getFAQs()` or `getHelpArticles()` directly (all pages use server API endpoints).
  - `/faqs/{faqId}` requires `isWebmaster()` OR (`enabled != false` AND `status == 'published'`).
  - `/help_articles/{articleId}` requires `isWebmaster()` OR (`enabled != false` AND `status == 'published'` AND (`audience == 'public'` OR (`audience == 'member'` AND `isActiveUser()`))).
  - Synced byte-identically to `artifacts/linkcloud/firestore.rules` via `scripts/sync-rules.cjs`.
