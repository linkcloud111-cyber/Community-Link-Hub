# LinkCloud UX Feedback Standard (Q6)

Every interactive control across the public directory, member dashboard, and Webmaster Console follows six non-negotiable feedback guarantees:

## 1. Immediate Pending State
- Buttons and forms show an immediate disabled state + spinner (`Loader2 animate-spin`) or busy label on click/submit (`aria-busy="true"` where appropriate).
- Destructive or costly actions (delete, ban, recount, retention apply) open `ConfirmDialog` first, then lock controls until the request settles.

## 2. Explicit Success State (What Changed)
- Successful saves, status changes, exports, and cleanup runs confirm **what changed** (e.g., `"Exported 42 audit log entries to CSV."`, `"Removed 3 duplicate notification(s)."`, `"Cleared read notifications."`).
- List counts, badges, and summary panels refresh immediately after a successful mutation (via `ADMIN_STATS_INVALIDATED_EVENT` or live state update).

## 3. Actionable Failure State (What To Do Next)
- Errors explain **why** the action stopped and **what to do next** — never raw stack traces, secret values, or unstyled server exceptions.
- Form and panel errors render in accessible `role="alert"` regions or `toast.error(...)` notifications so keyboard and screen-reader users are informed.

## 4. Optimistic Updates with Rollback Where Safe
- Low-risk toggles (favorites, marking notifications read) may update immediately in UI state **only** when the previous snapshot is captured and restored automatically if the server/Firestore write fails.
- High-risk operations (role changes, deletions, approvals, counter recounts, data retention deletes) wait for server confirmation before updating authoritative state.

## 5. No Double Submission
- All async submit handlers guard against concurrent invocations with `isSubmitting` / `busyId` / `inFlight` state and disable buttons until the promise resolves or rejects.
- Notification and email-change writers also enforce server-side idempotency via deterministic document IDs and `currentDocument.exists=false` creation semantics.

## 6. No Silent Failures
- Empty `catch {}` blocks are forbidden for user-initiated mutations. Any background non-fatal catch (such as edge cache invalidation after a persisted DB write) logs only error names/safe metadata and never disguises a failed primary write as a success.
- Exports and downloads surface explicit info toasts when there are zero rows to export and formula-neutralize cells via `src/lib/csv.ts` (`escapeCsvCell` / `buildCsvDocument`).
