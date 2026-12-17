/**
 * Single authoritative theme policy module for LinkCloud (H1).
 *
 * Consolidates all theme keys, defaults, legacy migrations, resolution logic,
 * storage helpers, and DOM synchronization into one module.
 *
 * Canonical Firestore key: `settings/site.themePolicy`
 * Canonical shape:         `{ mode: "system" | "light" | "dark", locked: boolean }`
 * Canonical default:       `{ mode: "system", locked: false }`
 */

export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export interface ThemePolicy {
  mode: ThemeMode;
  locked: boolean;
}

export const DEFAULT_THEME_POLICY: Readonly<ThemePolicy> = Object.freeze({
  mode: "system",
  locked: false,
});

/** Compact cached policy read synchronously before first paint in `index.html`. */
export const THEME_POLICY_STORAGE_KEY = "lc_theme_policy_v1" as const;

/** Visitor's local override (`"light"` | `"dark"`), honored only when `!policy.locked`. */
export const USER_THEME_STORAGE_KEY = "lc_user_theme_preference" as const;

/** Cached normalized `settings/site` JSON (shared with SiteSettingsProvider & firestore.ts). */
export const SITE_SETTINGS_CACHE_KEY = "lc_cached_site_settings" as const;

/** Exact honest label & toast message shown only when tapping a confirmed-locked toggle. */
export const THEME_LOCKED_LABEL = "Theme is fixed by the site admin" as const;

/**
 * Surface palette matching `src/index.css` `:root` (210 40% 98% / 222 47% 11%)
 * and `.dark` (220 49% 8% / 210 40% 96%). Kept in sync with `index.html` critical CSS.
 */
export const THEME_SURFACE_COLORS: Readonly<
  Record<ResolvedTheme, Readonly<{ background: string; foreground: string; themeColor: string }>>
> = Object.freeze({
  light: Object.freeze({
    background: "#f8fafc",
    foreground: "#0f172a",
    themeColor: "#f8fafc",
  }),
  dark: Object.freeze({
    background: "#0a111e",
    foreground: "#f1f5f9",
    themeColor: "#0a111e",
  }),
});

export function isValidThemeMode(value: unknown): value is ThemeMode {
  return value === "system" || value === "light" || value === "dark";
}

export function isValidThemePolicy(value: unknown): value is ThemePolicy {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return isValidThemeMode(candidate.mode) && typeof candidate.locked === "boolean";
}

/**
 * Normalizes any theme policy input or legacy settings payload (`websiteTheme`, `theme`, `themeLocked`)
 * into the canonical `{ mode, locked }` shape.
 *
 * Legacy migration semantics:
 * - `"system"` -> `{ mode: "system", locked: false }`
 * - `"light"` / `"dark"` without explicit `locked` -> `{ mode, locked: true }`
 *   (preserves prior Webmaster behavior where non-system forced the theme, unless `themeLocked: false`)
 * - Missing / invalid / failed -> `{ mode: "system", locked: false }` (never `"dark"`)
 */
export function normalizeThemePolicy(input: unknown): ThemePolicy {
  if (typeof input === "string") {
    const clean = input.trim().toLowerCase();
    if (clean === "light" || clean === "dark") {
      return { mode: clean, locked: true };
    }
    return { ...DEFAULT_THEME_POLICY };
  }

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ...DEFAULT_THEME_POLICY };
  }

  const record = input as Record<string, unknown>;

  if (
    record.themePolicy &&
    typeof record.themePolicy === "object" &&
    !Array.isArray(record.themePolicy)
  ) {
    const nested = record.themePolicy as Record<string, unknown>;
    const rawNestedMode =
      typeof nested.mode === "string" ? nested.mode.trim().toLowerCase() : "";
    if (isValidThemeMode(rawNestedMode)) {
      return {
        mode: rawNestedMode,
        locked: Boolean(nested.locked),
      };
    }
  }

  if (typeof record.mode === "string") {
    const rawMode = record.mode.trim().toLowerCase();
    if (isValidThemeMode(rawMode)) {
      return {
        mode: rawMode,
        locked: Boolean(record.locked),
      };
    }
  }

  const legacyRaw =
    typeof record.websiteTheme === "string"
      ? record.websiteTheme.trim().toLowerCase()
      : typeof record.theme === "string"
      ? record.theme.trim().toLowerCase()
      : "";

  if (legacyRaw === "system") {
    return { mode: "system", locked: false };
  }
  if (legacyRaw === "light" || legacyRaw === "dark") {
    return {
      mode: legacyRaw,
      locked: typeof record.themeLocked === "boolean" ? record.themeLocked : true,
    };
  }

  return { ...DEFAULT_THEME_POLICY };
}

export function resolveEffectiveTheme(
  policy: ThemePolicy,
  userPreference: ResolvedTheme | null,
  systemPrefersDark: boolean
): ResolvedTheme {
  const osTheme: ResolvedTheme = systemPrefersDark ? "dark" : "light";
  const policyTheme: ResolvedTheme = policy.mode === "system" ? osTheme : policy.mode;
  if (policy.locked) {
    return policyTheme;
  }
  if (userPreference === "light" || userPreference === "dark") {
    return userPreference;
  }
  return policyTheme;
}

export function readUserThemePreference(): ResolvedTheme | null {
  if (typeof window === "undefined") return null;
  try {
    const val = window.localStorage.getItem(USER_THEME_STORAGE_KEY);
    return val === "light" || val === "dark" ? val : null;
  } catch {
    return null;
  }
}

export function writeUserThemePreference(theme: ResolvedTheme | null): void {
  if (typeof window === "undefined") return;
  try {
    if (theme === "light" || theme === "dark") {
      window.localStorage.setItem(USER_THEME_STORAGE_KEY, theme);
    } else {
      window.localStorage.removeItem(USER_THEME_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function readCachedThemePolicy(): ThemePolicy | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(THEME_POLICY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return normalizeThemePolicy(parsed);
    }
  } catch {
    // Fall through to cached site settings
  }
  try {
    const cachedSettings = window.localStorage.getItem(SITE_SETTINGS_CACHE_KEY);
    if (cachedSettings) {
      const parsed = JSON.parse(cachedSettings);
      if (
        parsed &&
        typeof parsed === "object" &&
        ("themePolicy" in parsed || "websiteTheme" in parsed || "theme" in parsed)
      ) {
        return normalizeThemePolicy(parsed);
      }
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function writeCachedThemePolicy(policy: ThemePolicy): void {
  if (typeof window === "undefined") return;
  try {
    const normalized = normalizeThemePolicy(policy);
    window.localStorage.setItem(THEME_POLICY_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/**
 * Applies the resolved theme class to `<html>`, updates `colorScheme`, and syncs
 * `<meta name="theme-color">`. Uses `classList.replace` so switching emits at most
 * one DOM `class` mutation (and zero when already in sync).
 */
export function applyRootTheme(theme: ResolvedTheme, doc?: Document): boolean {
  const targetDoc = doc || (typeof document !== "undefined" ? document : undefined);
  if (!targetDoc || !targetDoc.documentElement) return false;
  const root = targetDoc.documentElement;
  const opposite: ResolvedTheme = theme === "dark" ? "light" : "dark";
  const hasTheme = root.classList.contains(theme);
  const hasOpposite = root.classList.contains(opposite);

  let classChanged = false;
  if (!hasTheme && hasOpposite) {
    root.classList.replace(opposite, theme);
    classChanged = true;
  } else if (!hasTheme) {
    root.classList.add(theme);
    classChanged = true;
  } else if (hasOpposite) {
    root.classList.remove(opposite);
    classChanged = true;
  }

  if (root.style.colorScheme !== theme) {
    root.style.colorScheme = theme;
  }

  const desiredColor = THEME_SURFACE_COLORS[theme].themeColor;
  let meta = targetDoc.head?.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
  if (!meta && targetDoc.head) {
    meta = targetDoc.createElement("meta");
    meta.setAttribute("name", "theme-color");
    targetDoc.head.appendChild(meta);
  }
  if (meta && meta.getAttribute("content") !== desiredColor) {
    meta.setAttribute("content", desiredColor);
  }

  return classChanged;
}
