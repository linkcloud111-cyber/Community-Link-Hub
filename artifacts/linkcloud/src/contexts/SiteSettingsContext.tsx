import React, { createContext, useContext, useEffect, useState, useMemo } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { getSiteSettings } from "@/lib/firestore";
import { isSafePublicUrl } from "@/lib/settings-validation";
import {
  DEFAULT_SITE_SETTINGS,
  normalizeSiteSettings,
  resolveSubmissionMode,
} from "@/lib/default-site-settings";
import type { SiteSettings, SubmissionMode } from "@/lib/types";

interface SiteSettingsContextType {
  settings: SiteSettings;
  loading: boolean;
  error: string | null;
  effectiveTheme: "dark" | "light";
  isThemeLockedByAdmin: boolean;
  userThemePreference: "light" | "dark" | null;
  setUserThemePreference: (theme: "light" | "dark" | null) => void;
  toggleUserTheme: () => void;
  refreshSettings: () => Promise<void>;
}

function hexToHslCssVars(hex: string): { primary: string; ring: string } | null {
  const clean = (hex || "").trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;

  const r = parseInt(clean.substring(0, 2), 16) / 255;
  const g = parseInt(clean.substring(2, 4), 16) / 255;
  const b = parseInt(clean.substring(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }

  const hDeg = Math.round(h * 360);
  const sPct = Math.round(s * 100);
  const lPct = Math.round(l * 100);
  const hslStr = `${hDeg} ${sPct}% ${lPct}%`;
  return { primary: hslStr, ring: hslStr };
}

function upsertFaviconLink(href: string) {
  if (typeof document === "undefined" || !href) return;
  if (!isSafePublicUrl(href, true)) return;
  let link = document.head.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "icon");
    document.head.appendChild(link);
  }
  link.setAttribute("href", href.trim());
}

const USER_THEME_STORAGE_KEY = "lc_user_theme_preference";

function readUserThemePreference(): "light" | "dark" | null {
  if (typeof window === "undefined") return null;
  try {
    const val = window.localStorage.getItem(USER_THEME_STORAGE_KEY);
    return val === "light" || val === "dark" ? val : null;
  } catch {
    return null;
  }
}

const SiteSettingsContext = createContext<SiteSettingsContextType>({
  settings: DEFAULT_SITE_SETTINGS,
  loading: true,
  error: null,
  effectiveTheme: "dark",
  isThemeLockedByAdmin: true,
  userThemePreference: null,
  setUserThemePreference: () => {},
  toggleUserTheme: () => {},
  refreshSettings: async () => {},
});

export function SiteSettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<SiteSettings>(() => {
    if (typeof window !== "undefined") {
      try {
        const cached = window.localStorage.getItem("lc_cached_site_settings");
        if (cached) {
          const parsed = JSON.parse(cached);
          return normalizeSiteSettings(parsed);
        }
      } catch {
        // Ignore storage read errors
      }
    }
    return DEFAULT_SITE_SETTINGS;
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userThemePreference, setUserThemePreferenceState] = useState<"light" | "dark" | null>(() =>
    readUserThemePreference()
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
    return true;
  });

  // Listen to OS/Browser color-scheme changes in real time
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemPrefersDark(mql.matches);
    const handler = (e: MediaQueryListEvent) => {
      setSystemPrefersDark(e.matches);
    };
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, []);

  const refreshSettings = async () => {
    try {
      const fresh = await getSiteSettings(true);
      setSettings(fresh);
      setError(null);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem("lc_cached_site_settings", JSON.stringify(fresh));
        } catch {}
      }
    } catch (err: any) {
      const msg = err?.message || "Failed to load site settings.";
      console.warn("[SiteSettings] Failed to refresh settings:", err);
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // Real-time Firestore listener on `settings/site` + cross-tab storage sync
  useEffect(() => {
    let unsub: (() => void) | null = null;

    if (db && typeof db === "object" && "app" in db) {
      unsub = onSnapshot(
        doc(db, "settings", "site"),
        (snap) => {
          if (!snap.exists() && snap.metadata?.fromCache) {
            setLoading(false);
            return;
          }
          const full = snap.exists()
            ? normalizeSiteSettings(snap.data() as Partial<SiteSettings>)
            : DEFAULT_SITE_SETTINGS;
          setSettings(full);
          setError(null);
          if (typeof window !== "undefined") {
            try {
              window.localStorage.setItem("lc_cached_site_settings", JSON.stringify(full));
            } catch {}
          }
          setLoading(false);
        },
        async (err) => {
          console.warn("[SiteSettings] Snapshot listener fallback:", err);
          setError(err?.message || "Real-time settings listener interrupted.");
          await refreshSettings();
        }
      );
    } else {
      refreshSettings();
    }

    const handleStorage = (e: StorageEvent) => {
      if (e.key === "lc_cached_site_settings" && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          setSettings((prev) => normalizeSiteSettings({ ...prev, ...parsed }));
        } catch {}
      } else if (e.key === USER_THEME_STORAGE_KEY) {
        setUserThemePreferenceState(
          e.newValue === "light" || e.newValue === "dark" ? e.newValue : null
        );
      }
    };

    const handleCustomUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<SiteSettings>;
      if (customEvent.detail) {
        setSettings((prev) => {
          const merged = normalizeSiteSettings({ ...prev, ...customEvent.detail });
          try {
            window.localStorage.setItem("lc_cached_site_settings", JSON.stringify(merged));
          } catch {}
          return merged;
        });
      } else {
        refreshSettings();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("storage", handleStorage);
      window.addEventListener("lc-site-settings-updated", handleCustomUpdate);
    }

    return () => {
      if (unsub) unsub();
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", handleStorage);
        window.removeEventListener("lc-site-settings-updated", handleCustomUpdate);
      }
    };
  }, []);

  const setUserThemePreference = (theme: "light" | "dark" | null) => {
    setUserThemePreferenceState(theme);
    if (typeof window !== "undefined") {
      try {
        if (theme) {
          window.localStorage.setItem(USER_THEME_STORAGE_KEY, theme);
        } else {
          window.localStorage.removeItem(USER_THEME_STORAGE_KEY);
        }
      } catch {}
    }
  };

  // Compute effective theme ('dark' | 'light')
  const rawWebsiteTheme = (settings.websiteTheme || "dark").toLowerCase();
  const isThemeLockedByAdmin = rawWebsiteTheme !== "system";

  const effectiveTheme: "dark" | "light" = useMemo(() => {
    if (rawWebsiteTheme === "light") return "light";
    if (rawWebsiteTheme === "system") {
      if (userThemePreference === "light" || userThemePreference === "dark") {
        return userThemePreference;
      }
      return systemPrefersDark ? "dark" : "light";
    }
    return "dark";
  }, [rawWebsiteTheme, userThemePreference, systemPrefersDark]);

  const toggleUserTheme = () => {
    if (isThemeLockedByAdmin) return;
    const next = effectiveTheme === "dark" ? "light" : "dark";
    setUserThemePreference(next);
  };

  // Synchronize Theme, Primary Color, Favicon, and SEO Metadata to DOM in real time
  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;

    if (effectiveTheme === "dark") {
      root.classList.add("dark");
      root.classList.remove("light");
      root.style.colorScheme = "dark";
    } else {
      root.classList.remove("dark");
      root.classList.add("light");
      root.style.colorScheme = "light";
    }

    // Apply Webmaster Primary Brand Color to CSS variables
    if (settings.primaryColor) {
      const hslVars = hexToHslCssVars(settings.primaryColor);
      if (hslVars) {
        root.style.setProperty("--primary", hslVars.primary);
        root.style.setProperty("--ring", hslVars.ring);
        root.style.setProperty("--sidebar-primary", hslVars.primary);
        root.style.setProperty("--sidebar-ring", hslVars.ring);
      }
    }

    // Apply Favicon
    if (settings.faviconUrl) {
      upsertFaviconLink(settings.faviconUrl);
    }
  }, [effectiveTheme, settings]);

  return (
    <SiteSettingsContext.Provider
      value={{
        settings,
        loading,
        error,
        effectiveTheme,
        isThemeLockedByAdmin,
        userThemePreference,
        setUserThemePreference,
        toggleUserTheme,
        refreshSettings,
      }}
    >
      {children}
    </SiteSettingsContext.Provider>
  );
}

export function useSiteSettings() {
  return useContext(SiteSettingsContext);
}

export function useSubmissionMode(): {
  mode: SubmissionMode;
  closedMessage: string;
  loading: boolean;
  error: string | null;
} {
  const { settings, loading, error } = useSiteSettings();
  return {
    mode: resolveSubmissionMode(settings),
    closedMessage: (settings?.submissionsClosedMessage || "").trim(),
    loading,
    error,
  };
}
