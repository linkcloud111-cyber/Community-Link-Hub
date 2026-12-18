# LinkCloud Removals & Dead-Code Proof (`P8`)

**Date:** 2026-12-18  
**Phase:** Fixpack `P8` (Cleanup & Dead Code)  
**Scope:** `artifacts/linkcloud` and `scripts` (separate workspace `artifacts/mockup-sandbox` intentionally untouched; `package.json` untouched per zero-dependency-change hard limit).  
**Canonical Origin:** `https://community-link-hub.pages.dev`

---

## 1. Deleted Zero-Reference UI Files (`11` files, `20,628` bytes, `623` lines)

All `11` files lived under `artifacts/linkcloud/src/components/ui/` and were pure presentational UI primitive wrappers with **zero** side effects, **zero** global registrations, and **zero** references anywhere in `artifacts/linkcloud`, `scripts`, or root workspace files.

### Verification Commands & Result
1. Scoped `grep` across `artifacts/linkcloud` and `scripts` (excluding `node_modules`, `dist`, `*.tsbuildinfo`, and lockfiles):
   ```bash
   grep -rnIE "(components/ui/|/ui/|from [\"']\./)(dialog|input|label|separator|sheet|skeleton|textarea|toast|toggle|tooltip)([^a-zA-Z0-9_-]|$)" \
     artifacts/linkcloud scripts \
     --exclude-dir=node_modules --exclude-dir=dist --exclude='*.tsbuildinfo' \
     --exclude='package-lock.json' --exclude='pnpm-lock.yaml'
   ```
   **Result:** `0` matches (`ZERO_MATCHES`).
2. Self-excluded AST/regex file walk across every `.ts`, `.tsx`, `.js`, `.jsx`, `.cjs`, `.mjs`, `.css`, `.html`, and `.json` file under `artifacts/linkcloud` and `scripts` (excluding `node_modules`, `dist`, `.git`, `.vite`) for all `19` files in `artifacts/linkcloud/src/components/ui/`:
   - Confirmed `0` external references for all `10` candidates from `docs/FIXPACK_TRIAGE.md` (`dialog`, `input`, `label`, `separator`, `sheet`, `skeleton`, `textarea`, `toast`, `toggle`, `tooltip`) **plus** `alert.tsx` (also verified `0` matches for `AlertTitle`, `AlertDescription`, `ui/alert`, and `./alert` outside `alert.tsx` itself across `artifacts/linkcloud`, `scripts`, and root workspace files).
   - Confirmed `0` re-exports of any deleted file from the `8` retained files in `artifacts/linkcloud/src/components/ui/`.
   - Post-deletion `npm run typecheck`, `npm --workspace=@workspace/linkcloud run typecheck`, `lint`, and `build` all pass with `0` errors.

*(Note: `artifacts/mockup-sandbox/src/components/ui/*` belongs to a separate workspace package with its own `@/components/ui/*` alias and was intentionally left untouched.)*

### Deleted File Ledger

| # | Deleted File Path | Bytes | Lines | Refs (excl. self) | Behavior / Replacement Proof |
| :- | :--- | ---: | ---: | ---: | :--- |
| 1 | `artifacts/linkcloud/src/components/ui/alert.tsx` | 1,609 | 58 | 0 | Pure presentational wrapper (`Alert`, `AlertTitle`, `AlertDescription`); found during P8 full-directory check; zero side effects. |
| 2 | `artifacts/linkcloud/src/components/ui/dialog.tsx` | 3,889 | 119 | 0 | Pure Radix dialog wrapper; app modals use `modal-shell.tsx` and `alert-dialog.tsx`. |
| 3 | `artifacts/linkcloud/src/components/ui/input.tsx` | 775 | 21 | 0 | Pure `<input>` wrapper; unused across app (`phone-input.tsx` and `full-name-input.tsx` are retained). |
| 4 | `artifacts/linkcloud/src/components/ui/label.tsx` | 733 | 25 | 0 | Pure Radix label wrapper; app forms render native `<label>` with explicit `htmlFor`/`id`. |
| 5 | `artifacts/linkcloud/src/components/ui/separator.tsx` | 764 | 28 | 0 | Pure Radix separator wrapper; unused across app. |
| 6 | `artifacts/linkcloud/src/components/ui/sheet.tsx` | 4,307 | 139 | 0 | Pure Radix sheet wrapper; mobile sheets use `modal-shell.tsx` / `AdminConsoleUI.tsx`. |
| 7 | `artifacts/linkcloud/src/components/ui/skeleton.tsx` | 269 | 15 | 0 | Pure `<div>` shimmer stub; app loading states use `.skeleton-shimmer` from `src/index.css`. |
| 8 | `artifacts/linkcloud/src/components/ui/textarea.tsx` | 655 | 21 | 0 | Pure `<textarea>` wrapper; unused across app. |
| 9 | `artifacts/linkcloud/src/components/ui/toast.tsx` | 4,871 | 126 | 0 | Pure Radix toast wrapper; notifications use `sonner.tsx`. |
| 10 | `artifacts/linkcloud/src/components/ui/toggle.tsx` | 1,494 | 42 | 0 | Pure Radix toggle wrapper; unused across app. |
| 11 | `artifacts/linkcloud/src/components/ui/tooltip.tsx` | 1,262 | 29 | 0 | Pure Radix tooltip wrapper; unused across app. |
| | **Total** | **20,628** | **623** | **0** | All 11 files removed cleanly. |

### Retained UI Files (`8` files — all actively referenced)
`alert-dialog.tsx` (`2` refs), `button.tsx` (`1` ref: `alert-dialog.tsx`), `confirm-dialog.tsx` (`7` refs), `full-name-input.tsx` (`6` refs), `modal-shell.tsx` (`6` refs), `phone-input.tsx` (`8` refs), `popover.tsx` (`1` ref: `EmailVerificationHelper.tsx`), `sonner.tsx` (`1` ref: `App.tsx`).

---

## 2. Duplicate Code Merged During Fixpack

| Duplicate | Previous Locations | Single Replacement | Phase |
| :--- | :--- | :--- | :--- |
| Group Submission Preview modal | `artifacts/linkcloud/src/pages/submit.tsx:1435-1436` & `artifacts/linkcloud/src/pages/dashboard-submit.tsx:1172-1173` | `artifacts/linkcloud/src/components/GroupSubmissionPreviewModal.tsx` (using portal-based `src/components/ui/modal-shell.tsx` and ref-counted `src/lib/scroll-lock.ts`) | `P3` |
| Direct body scroll lock (`document.body.style.overflow`) | `artifacts/linkcloud/src/components/dashboard/DashboardSidebar.tsx:56-69` (and ad-hoc overlays) | `artifacts/linkcloud/src/lib/scroll-lock.ts` (`acquireScrollLock`, `resetAllScrollLocks`) + `ModalShell` | `P3` |
| Route-file edge cache invalidation helpers | Duplicated dynamic/static imports of `functions/robots.txt.ts` & `functions/sitemap.xml.ts` across `settings.ts`, `settings/reset.ts`, `cms/*.ts`, `groups/submit.ts` | Non-route `artifacts/linkcloud/functions/_cache.ts` + shared `artifacts/linkcloud/src/lib/cache-policy.ts` | `P1` |
| Ad-hoc counter/clamp/serial math & inline formatting | Scattered client mutations and raw numeric formatting (`admin-settings.tsx:3848,3872`, etc.) | `artifacts/linkcloud/src/lib/counting.ts` + `src/lib/format.ts` (`formatIndianNumber`, `formatSafeCount`, `formatCompactIndianNumber`) | `P4` |

---

## 3. Settings & Feature Flags

Zero `SiteSettings` keys or active feature flags were removed in `P8`.
- Legacy `websiteTheme` / `themeLocked` were retired in `H1` in favor of `themePolicy: { mode, locked }`.
- Legacy `requireApproval === false` fallback was removed in `G4`.
- In `P5`, `ogTitle`, `ogDescription`, `twitterCardTitle`, and `twitterCardDescription` default strings were blanked to `""` so `metaTitle` and `metaDescription` serve as the single default source while preserving the optional override keys.

---

## 4. Deferred Unused Dependencies in `artifacts/linkcloud/package.json` (`37` packages — NOT Modified)

Per the strict **no dependency changes** hard limit, `artifacts/linkcloud/package.json` and lockfiles were **NOT** edited. None of the `37` packages below are imported by active `artifacts/linkcloud` runtime code (`src/`, `functions/`, `index.html`). The owner may optionally prune them in a future dedicated maintenance change and also remove the corresponding `id.includes(...)` substrings in `artifacts/linkcloud/vite.config.ts:503,507,511` (`manualChunks`).

### 4.1 Zero References in App Code or `vite.config.ts` (`23` packages)
- `@radix-ui/react-accordion`
- `@radix-ui/react-aspect-ratio`
- `@radix-ui/react-avatar`
- `@radix-ui/react-checkbox`
- `@radix-ui/react-collapsible`
- `@radix-ui/react-context-menu`
- `@radix-ui/react-dropdown-menu`
- `@radix-ui/react-hover-card`
- `@radix-ui/react-menubar`
- `@radix-ui/react-navigation-menu`
- `@radix-ui/react-progress`
- `@radix-ui/react-radio-group`
- `@radix-ui/react-scroll-area`
- `@radix-ui/react-select`
- `@radix-ui/react-slider`
- `@radix-ui/react-switch`
- `@radix-ui/react-tabs`
- `@radix-ui/react-toggle-group`
- `@tailwindcss/typography`
- `date-fns`
- `react-day-picker`
- `react-resizable-panels`
- `tw-animate-css`

### 4.2 Zero Imports — Referenced Only as `manualChunks` String Patterns in `vite.config.ts` (`8` packages)
These appear solely inside `id.includes(...)` expressions in `artifacts/linkcloud/vite.config.ts:503,507,511`:
- `@hookform/resolvers` (`'@hookform'` at `vite.config.ts:507`)
- `cmdk` (`'cmdk'` at `vite.config.ts:503`)
- `embla-carousel-react` (`'embla-carousel'` at `vite.config.ts:503`)
- `input-otp` (`'input-otp'` at `vite.config.ts:503`)
- `next-themes` (`'next-themes'` at `vite.config.ts:511`; replaced in `H1` by `src/lib/theme-policy.ts`)
- `react-hook-form` (`'react-hook-form'` at `vite.config.ts:507`)
- `vaul` (`'vaul'` at `vite.config.ts:503`)
- `zod` (`'zod'` at `vite.config.ts:507`)

### 4.3 Previously Imported Only by Deleted `components/ui/*.tsx` Files (`6` packages)
*(Note: `vite.config.ts:503` matches `'@radix-ui'` — keep that `manualChunks` rule because `@radix-ui/react-alert-dialog`, `@radix-ui/react-popover`, and `@radix-ui/react-slot` remain in use.)*
- `@radix-ui/react-dialog` (previously imported only by `dialog.tsx` and `sheet.tsx`)
- `@radix-ui/react-label` (previously imported only by `label.tsx`)
- `@radix-ui/react-separator` (previously imported only by `separator.tsx`)
- `@radix-ui/react-toast` (previously imported only by `toast.tsx`)
- `@radix-ui/react-toggle` (previously imported only by `toggle.tsx`)
- `@radix-ui/react-tooltip` (previously imported only by `tooltip.tsx`)

### 4.4 Actively Referenced / Toolchain Packages Intentionally Excluded from the List Above
Do **not** remove these during dependency cleanup:
- `@replit/vite-plugin-cartographer` & `@replit/vite-plugin-dev-banner` (dynamically imported in `artifacts/linkcloud/vite.config.ts:426,431`)
- `@tanstack/react-query` (imported in `artifacts/linkcloud/src/App.tsx:1`)
- `@replit/vite-plugin-runtime-error-modal`, `@tailwindcss/vite`, `@vitejs/plugin-react`, `vite` (imported/used by `artifacts/linkcloud/vite.config.ts`)
- `typescript`, `@types/node`, `@types/react`, `@types/react-dom` (listed under `dependencies` in `artifacts/linkcloud/package.json`; required for TypeScript checks)
- `prettier` (`devDependencies`)
