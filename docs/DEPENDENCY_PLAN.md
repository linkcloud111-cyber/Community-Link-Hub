# LinkCloud Dependency Vulnerability Remediation Plan (`bun audit`)

**Snapshot Source:** `bun audit` against `bun.lock` (`package.json` / `bun.lock` locked untouched during local code remediation per Hard Limits).  
**Observed Baseline:** **60 vulnerabilities** (`3` Critical, `28` High, `22` Moderate, `7` Low).

---

## 1. Critical Advisories (3)

| Package & Version | Workspace Path | CVE / GHSA | Fixed Version | Risk in LinkCloud & Remediation |
| :--- | :--- | :--- | :--- | :--- |
| `cross-spawn@7.0.6` | `eslint > cross-spawn`, `@workspace/api-spec > orval > execa > cross-spawn`, `firebase-admin > @google-cloud/firestore > ... > glob > foreground-child > cross-spawn` | `GHSA-ghv9-86vm-4v8m` (Command injection on Windows batch files) | `>=7.1.0` / `>=7.1.1` | Build/CLI & Windows-only surface. Remove unused `/lib/api-spec` scaffold or bump transitive lockfile resolution (`bun update --latest cross-spawn`). |
| `proxy-addr@2.0.7` | `workspace:@workspace/api-server > express > proxy-addr` | `GHSA-jqcg-44mw-7w3h` (IP spoofing via IPv4-mapped IPv6 trust subnet) | `>=2.0.8` | Present only in unused template `/artifacts/api-server` or Express chain; update `express` / `proxy-addr >=2.0.8` or drop unused template server workspace. |
| `websocket-driver@0.7.5` | `firebase > @firebase/database-compat > faye-websocket > websocket-driver` & `firebase-admin > @firebase/database-compat > ...` | `GHSA-v36f-rjg3-3v46` (+7 High advisories) | `>=0.8.4` | Realtime Database (`@firebase/database-compat`) is NOT imported by LinkCloud (Firestore + Auth only). Upgrade `firebase` & `firebase-admin` or exclude RTDB compat in lockfile resolution (`bun update`). |

---

## 2. High Advisories (28)

| Package & Version | Advisory Count & GHSAs | Target Version | Workspace Exposure & Action |
| :--- | :--- | :--- | :--- |
| `websocket-driver@0.7.5` | 7 High (`c4gv`, `9g4r`, `7487`, `v674`, `j7r2`, `mxfr`, `pgmr`) | `>=0.8.4` | Unused Firebase RTDB transitive dep; remediate via `firebase` / `firebase-admin` upgrade. |
| `fast-uri@3.1.5` | 5 High (`5jgf`, `f65p`, `fph4`, `jqff`, `qw65`) | `>=3.1.9` | Dev-only (`eslint`, `@firebase/eslint-plugin-security-rules`, `orval`); bump `fast-uri`. |
| `brace-expansion@5.0.9, 2.1.4` | 4 High (`qhr7`, `6j4f` x2, `qhr7`) | `>=5.0.12` / `>=2.1.7` | `eslint` + `firebase-admin > @google-cloud/firestore > rimraf > glob > minimatch`; update `firebase-admin` & `eslint`. |
| `@grpc/grpc-js@1.9.16, 1.14.4` | 2 High (`m9gg` x2) | `>=1.14.5` / `>=1.13.6` | `@firebase/firestore` & `@google-cloud/firestore`; update `firebase` & `firebase-admin`. |
| `cross-spawn@7.0.6` | 2 High (`m6qr`, `w3gc`) | `>=7.1.1` | Covered above with `cross-spawn` critical fix. |
| `markdown-it@14.3.0` | 2 High (`gfr2`, `r7fv`) | `>=14.3.3` | Only via unused `@workspace/api-spec > orval > typedoc`; delete/remove unused Orval workspace or bump `markdown-it`. |
| `body-parser@2.3.0` | 1 High (`27r3`) | `>=2.4.0` | Unused `@workspace/api-server > express`; update `express`. |
| `js-yaml@4.3.1` | 1 High (`2883`) | `>=4.3.2` | Unused `@workspace/api-spec > orval`; remove or update. |
| `re2js@2.8.6` | 1 High (`gg6h`) | `>=2.8.7` | `@firebase/firestore`; update `firebase`. |
| `source-map-js@1.2.1` | 1 High (`68fv`) | `>=1.2.2` | Dev/build-time only (`vite`, `@tailwindcss/vite`); update build resolution. |
| `vite@7.3.6` (`launch-editor`) | 1 High (`587h`) | `>7.3.6` / `^8.x` | Dev server Windows-only `launch-editor` check; update Vite in scheduled release window. |
| `zod@3.25.76` | 1 High (`mrhx` oversized collection validation memory DoS) | `>=4.6.6` (v4 migration) or validate max array bounds strictly | Plan Zod v4 upgrade alongside `@hookform/resolvers`; current runtime enforces bounded arrays in `group-validation.ts` & `settings-validation.ts`. |

---

## 3. Moderate (22) & Low (7) Advisories

- **Moderate (`22`):** `@fastify/busboy@3.2.1` (`<3.2.2`), `brace-expansion` (2), `esbuild@0.18–0.28` (`GHSA-67mh`, dev-only CORS), `fast-copy@4.0.4`, `fast-uri` (3), `fast-xml-parser@5.10.1`, `glob@10.5.0` (2), `markdown-it@14.3.0`, `minimatch@10.2.6 / 9.0.9` (2), `postcss-selector-parser@6.0.10`, `qs@6.15.3` (3), `uuid@9.0.1`, `vite@7.3.6` (3).
- **Low (`7`):** `@grpc/grpc-js` (2), `fast-uri` (1), `fast-xml-parser` (1), `markdown-it` (1), `vite` (1), `zod`/`eslint` transitive chains.

---

## 4. Recommended Execution Order (Next Dependency Window)

1. Remove dead scaffold workspaces (`lib/api-spec`, `lib/api-zod`, `lib/api-client-react`, `lib/db`) from `package.json` workspaces once archived — immediately eliminates `orval`, `typedoc`, `markdown-it`, `js-yaml`, and old `esbuild` chains.
2. Run `bun update firebase firebase-admin eslint` and add package overrides/resolutions for `cross-spawn >=7.1.1`, `brace-expansion >=5.0.12`, `fast-uri >=3.1.9`, `minimatch >=11.0.8`, `glob >=13.0.7`, `websocket-driver >=0.8.4`, `source-map-js >=1.2.2`, and `proxy-addr >=2.0.8`.
3. Schedule breaking-change validation for `vite` + `zod v4` + `@hookform/resolvers`.
4. Re-run `bun audit`, `npm run typecheck`, `npm run build`, and full Playwright + offline security test suites before shipping lockfile updates.

---

## 5. Deferred Unused Dependencies in `artifacts/linkcloud/package.json` (`37` packages — NOT Modified)

Per the strict **no dependency changes** hard limit, `package.json` and `bun.lock` remain untouched. Full proof is recorded in `docs/REMOVALS.md` §4.

- **Zero references anywhere (`23`):** `@radix-ui/react-accordion`, `@radix-ui/react-aspect-ratio`, `@radix-ui/react-avatar`, `@radix-ui/react-checkbox`, `@radix-ui/react-collapsible`, `@radix-ui/react-context-menu`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-hover-card`, `@radix-ui/react-menubar`, `@radix-ui/react-navigation-menu`, `@radix-ui/react-progress`, `@radix-ui/react-radio-group`, `@radix-ui/react-scroll-area`, `@radix-ui/react-select`, `@radix-ui/react-slider`, `@radix-ui/react-switch`, `@radix-ui/react-tabs`, `@radix-ui/react-toggle-group`, `@tailwindcss/typography`, `date-fns`, `react-day-picker`, `react-resizable-panels`, `tw-animate-css`.
- **`vite.config.ts` `manualChunks` string patterns only (`8`):** `@hookform/resolvers`, `cmdk`, `embla-carousel-react`, `input-otp`, `next-themes`, `react-hook-form`, `vaul`, `zod`.
- **Previously used only by deleted `components/ui/*.tsx` files (`6`):** `@radix-ui/react-dialog`, `@radix-ui/react-label`, `@radix-ui/react-separator`, `@radix-ui/react-toast`, `@radix-ui/react-toggle`, `@radix-ui/react-tooltip`.

*(Keep `@radix-ui/react-alert-dialog`, `@radix-ui/react-popover`, `@radix-ui/react-slot`, and all Vite/TypeScript toolchain packages listed in `docs/REMOVALS.md` §4.4.)*

