# LinkCloud Firestore Composite Indexes (`docs/FIRESTORE_INDEXES.md`)

Machine-readable manifest: `/firestore.indexes.json` (deploy separately when ready via `firebase deploy --only firestore:indexes --project linkcloud-5bb2f`).

| Collection | Scope | Indexed Fields | Where Used |
| :--- | :--- | :--- | :--- |
| `deletionRequests` | Collection | `uid ASC`, `status ASC` | Active deletion request lookup |
| `favorites` | Collection | `userId ASC`, `groupId ASC` | Member saved-group toggle & duplicate guard |
| `notifications` | Collection | `userId ASC`, `read ASC` | Unread count, mark-all-read, clear-read |
| `cities` | Collection | `stateName ASC`, `districtName ASC` | Cascading location selectors |
| `email_history` | Collection Group | `newEmail ASC`, `status ASC` | Pending email change history updates |
| `groups` | Collection | `status ASC`, `hidden ASC`, `createdAt DESC` | Optional public directory filter optimization |

> **Spark Plan note:** Equality-only queries typically use Firestore's automatic single-field index merge. Deploy `firestore.indexes.json` only if you want explicit composite indexes pre-created or if the Firebase Console logs an index link during Preview testing.
