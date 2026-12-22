# LinkCloud Data Retention Policy & Technical Schedule

> **Single Source of Truth:** All collection names, defaults, bounds, and protected lists below match `artifacts/linkcloud/src/lib/retention-policy.ts` and `artifacts/linkcloud/src/server/retention-core.ts` verbatim.
>
> **Important:** Automated deletion does **not** run in the background without configuration; Webmaster runs **Dry Run** previews first and explicitly confirms apply actions in **Settings > System > Data Retention**. All applies are capped at **`500` deletes per run** (`DEFAULT_RETENTION_MAX_DELETES_PER_RUN`), process **oldest-first**, skip any document with `legalHold: true`, and write a PII-free `DATA_RETENTION_RUN` summary to `audit_logs`.
>
> **Legal Retention Notice:** Statutory retention periods (for tax, copyright disputes, grievance records, or DPDP erasure requests) require owner/legal review — **`OWNER REVIEW REQUIRED`**.

---

## 1. Exact Retention Rules (`DEFAULT_RETENTION_POLICY`)

| Rule Key | Firestore Collection | Legacy Alias(es) | Default Enabled | Default Days | Allowed Bounds | Filter |
| :--- | :--- | :--- | :--- | ---: | ---: | :--- |
| `rateLimits` | `submissionRateLimits` | — | **`true`** | `2` | `1–30` | Age only |
| `telemetryRaw` | `telemetry_raw` | — | **`true`** | `30` | `7–180` | Age only |
| `authEventLogs` | `auth_event_logs` | `auth_logs` | **`true`** | `30` | `7–365` | Age only |
| `mailEvents` | `mail_events` | — | **`true`** | `30` | `7–180` | Age only |
| `mailLogs` | `mail_logs` | — | **`true`** | `90` | `30–365` | Age only |
| `readNotifications` | `notifications` | — | **`true`** | `30` | `7–365` | `read == true` |
| `unreadNotifications` | `notifications` | — | **`true`** | `90` | `30–365` | `read != true` |
| `resolvedCityRequests` | `cityRequests` *(fixed from typo in L5)* | — | **`true`** | `90` | `30–365` | Resolved status only |
| `auditLogs` | `audit_logs` | `auditLogs` | **`true`** | `180` | `90–1095` | Age only |
| `resolvedContacts` | `contacts` *(fixed from typo in L5)* | — | **`false`** (OFF) | `180` | `30–1095` | Resolved status only |
| `resolvedComplaints` | `complaints` | — | **`false`** (OFF) | `180` | `30–1095` | Resolved status only (incl. `resolved`, `closed`, `dismissed`, `rejected_with_reason`) |
| `resolvedReports` | `reports` | — | **`false`** (OFF) | `180` | `30–1095` | Resolved status only |

> **Why `contacts`, `complaints`, and `reports` default to `false`:** Grievance, copyright, counter-notice, and abuse records may be needed for appeals, repeat-infringer review, or legal disputes. They are **never** eligible for retention cleanup unless the Webmaster explicitly enables them after legal review.

---

## 2. Protected Collections (`NEVER_AUTO_DELETE_COLLECTIONS`)

Even if misconfigured in an API request, `retention-core.ts` **hard-refuses** to scan or delete any document in these collections:

- `groups`, `groupOwnership`
- `users`, `accountUidRegistry`, `deletedAccounts`, `webmaster`
- `categories`, `platforms`, `contentTypes`, `languages`
- `locations`, `states`, `districts`, `cities`
- `settings`, `cms_pages`, `faqs`, `help_articles`

---

## 3. L5 Collection-Name Bug Fixes Recorded
- `resolvedCityRequests`: fixed `"customCityRequests"` → **`"cityRequests"`** (matching `firestore.ts` & `firestore.rules`).
- `resolvedContacts`: fixed `"contactMessages"` → **`"contacts"`** (matching `firestore.ts`, `firestore.rules`, and all server handlers).
- `retention-core.ts`: added `"rejected_with_reason"` to `RESOLVED_STATUS_SET` so all 8-stage terminal complaint statuses (`resolved`, `closed`, `rejected_with_reason`) and legacy `dismissed` behave consistently if retention is ever manually enabled.

---

## 4. Legal Hold & Manual Deletion Policy
- **Legal Hold:** Setting `legalHold: true` on any Firestore document guarantees `retention-core.ts` skips it and counts it in `skippedLegalHold`.
- **Account Deletion:** User-initiated account deletion uses the dedicated account deletion flow and leaves minimal tombstone records in `accountUidRegistry` / `deletedAccounts` (both permanently protected).
- **Safe Run Order:**
  1. Open **Webmaster Console → Settings → System → Data Retention**.
  2. Run **Dry Run** and inspect `totalEligible`, `skippedLegalHold`, and per-collection counts.
  3. Confirm no active dispute lacks `legalHold: true`.
  4. Apply (capped at `500` deletes/run). Repeat if `remainingEligible > 0`.
  5. Confirm `DATA_RETENTION_RUN` summary appears in `audit_logs`.
