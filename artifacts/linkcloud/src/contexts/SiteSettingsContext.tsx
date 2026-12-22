import React, { createContext, useContext, useEffect, useState, useMemo, useRef } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { getSiteSettings } from "@/lib/firestore";
import { isSafePublicUrl } from "@/lib/settings-validation";
import {
  DEFAULT_SITE_SETTINGS,
  normalizeSiteSettings,
  resolveSubmissionMode,
} from "@/lib/default-site-settings";
import {
  SUBMISSION_AVAILABILITY_COPY,
  resolveSubmissionAvailability,
  type SubmissionAvailabilityCopyEntry,
  type SubmissionAvailabilityState,
} from "@/lib/submission-availability";
import {
  normalizeSettingsVersion,
  readPublicBootstrapSnapshot,
  shouldAcceptIncomingSettings,
} from "@/lib/public-bootstrap";
import {
  DEFAULT_THEME_POLICY,
  SITE_SETTINGS_CACHE_KEY,
  THEME_POLICY_STORAGE_KEY,
  USER_THEME_STORAGE_KEY,
  applyRootTheme,
  normalizeThemePolicy,
  readCachedThemePolicy,
  readUserThemePreference,
  resolveEffectiveTheme,
  writeCachedThemePolicy,
  writeUserThemePreference,
  type ResolvedTheme,
  type ThemePolicy,
} from "@/lib/theme-policy";
import type { SiteSettings, SubmissionMode } from "@/lib/types";

export type SettingsSource = "edge" | "live" | "cache" | "default";

interface SiteSettingsContextType {
  settings: SiteSettings;
  loading: boolean;
  settingsReady: boolean;
  settingsSource: SettingsSource;
  error: string | null;
  themePolicy: ThemePolicy;
  effectiveTheme: ResolvedTheme;
  isThemeLockedByAdmin: boolean;
  isThemePolicyConfirmed: boolean;
  userThemePreference: ResolvedTheme | null;
  setUserThemePreference: (theme: ResolvedTheme | null) => void;
  toggleUserTheme: () => void;
  refreshSettings: () => Promise<void>;
  serverTurnstileConfigured: boolean | null;
  serverGuestSubmissionAvailable: boolean | null;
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
  const cleanHref = href.trim();
  if (link.getAttribute("href") !== cleanHref) {
    link.setAttribute("href", cleanHref);
  }
}

function readCachedSettingsObject(): Partial<SiteSettings> | null {
  if (typeof window === "undefined") return null;
  try {
    const cached = window.localStorage.getItem(SITE_SETTINGS_CACHE_KEY);
    if (!cached) return null;
    const parsed = JSON.parse(cached);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function persistSettingsSilently(full: SiteSettings): void {
  if (typeof window === "undefined") return;
  writeCachedThemePolicy(full.themePolicy);
  try {
    const version = normalizeSettingsVersion(full.updatedAt);
    const serializable = version ? { ...full, updatedAt: version } : full;
    window.localStorage.setItem(SITE_SETTINGS_CACHE_KEY, JSON.stringify(serializable));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

const SiteSettingsContext = createContext<SiteSettingsContextType>({
  settings: DEFAULT_SITE_SETTINGS,
  loading: true,
  settingsReady: false,
  settingsSource: "default",
  error: null,
  themePolicy: DEFAULT_THEME_POLICY,
  effectiveTheme: "light",
  isThemeLockedByAdmin: false,
  isThemePolicyConfirmed: false,
  userThemePreference: null,
  setUserThemePreference: () => {},
  toggleUserTheme: () => {},
  refreshSettings: async () => {},
  serverTurnstileConfigured: null,
  serverGuestSubmissionAvailable: null,
});

function resolveInitialSettingsState(): {
  settings: SiteSettings;
  source: SettingsSource;
  hasEdgeSettings: boolean;
  turnstileConfigured: boolean | null;
  guestSubmissionAvailable: boolean | null;
} {
  const bootstrap = readPublicBootstrapSnapshot();
  const cachedSettings = readCachedSettingsObject();

  const bootTurnstile =
    typeof bootstrap?.turnstileConfigured === "boolean"
      ? bootstrap.turnstileConfigured
      : null;
  const bootGuest =
    typeof bootstrap?.guestSubmissionAvailable === "boolean"
      ? bootstrap.guestSubmissionAvailable
      : null;

  if (
    bootstrap?.hasSettings &&
    bootstrap.settings &&
    (!cachedSettings || shouldAcceptIncomingSettings(cachedSettings, bootstrap.settings))
  ) {
    const merged = normalizeSiteSettings({
      ...(cachedSettings || {}),
      ...bootstrap.settings,
      themePolicy: bootstrap.themePolicy,
    });
    return {
      settings: merged,
      source: "edge",
      hasEdgeSettings: true,
      turnstileConfigured: bootTurnstile,
      guestSubmissionAvailable: bootGuest,
    };
  }

  const cachedPolicy = readCachedThemePolicy();
  if (cachedSettings) {
    const merged = normalizeSiteSettings({
      ...cachedSettings,
      ...(cachedPolicy ? { themePolicy: cachedPolicy } : {}),
    });
    return {
      settings: merged,
      source: "cache",
      hasEdgeSettings: false,
      turnstileConfigured: bootTurnstile,
      guestSubmissionAvailable: bootGuest,
    };
  }

  if (cachedPolicy) {
    const merged = normalizeSiteSettings({
      ...DEFAULT_SITE_SETTINGS,
      themePolicy: cachedPolicy,
    });
    return {
      settings: merged,
      source: "default",
      hasEdgeSettings: false,
      turnstileConfigured: bootTurnstile,
      guestSubmissionAvailable: bootGuest,
    };
  }

  return {
    settings: DEFAULT_SITE_SETTINGS,
    source: "default",
    hasEdgeSettings: false,
    turnstileConfigured: bootTurnstile,
    guestSubmissionAvailable: bootGuest,
  };
}

export function SiteSettingsProvider({ children }: { children: React.ReactNode }) {
  const initialRef = useRef<ReturnType<typeof resolveInitialSettingsState> | null>(null);
  if (!initialRef.current) {
    initialRef.current = resolveInitialSettingsState();
  }

  const [settings, setSettings] = useState<SiteSettings>(() => initialRef.current!.settings);
  const [settingsSource, setSettingsSource] = useState<SettingsSource>(() => initialRef.current!.source);
  const [loading, setLoading] = useState<boolean>(() => initialRef.current!.source === "default");
  const [error, setError] = useState<string | null>(null);
  const [serverTurnstileConfigured, setServerTurnstileConfigured] = useState<boolean | null>(
    () => initialRef.current!.turnstileConfigured
  );
  const [serverGuestSubmissionAvailable, setServerGuestSubmissionAvailable] = useState<
    boolean | null
  >(() => initialRef.current!.guestSubmissionAvailable);
  const liveFirestoreReceivedRef = useRef(false);

  const [userThemePreference, setUserThemePreferenceState] = useState<ResolvedTheme | null>(() =>
    readUserThemePreference()
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    }
    return false;
  });

  // Listen to OS/Browser color-scheme changes in real time
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    setSystemPrefersDark(mql.matches);
    const handler = (e: MediaQueryListEvent) => {
      setSystemPrefersDark(e.matches);
    };
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", handler);
      return () => mql.removeEventListener("change", handler);
    }
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }, []);

  // Silently persist edge-injected policy & settings into local cache (never toast on load)
  useEffect(() => {
    if (initialRef.current?.hasEdgeSettings) {
      persistSettingsSilently(initialRef.current.settings);
    }
  }, []);

  const refreshSettings = async () => {
    try {
      const fresh = await getSiteSettings(true);
      liveFirestoreReceivedRef.current = true;
      setSettings(fresh);
      setSettingsSource("live");
      setError(null);
      persistSettingsSilently(fresh);
    } catch (err: any) {
      const msg = err?.message || "Failed to load site settings.";
      console.warn("[SiteSettings] Failed to refresh settings:", err);
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  // Fast public HTTP read (when edge bootstrap was absent) + real-time Firestore listener + cross-tab sync
  useEffect(() => {
    let unsub: (() => void) | null = null;
    let active = true;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;

    if (!initialRef.current?.hasEdgeSettings && typeof fetch === "function") {
      fetch("/api/public/site-settings", {
        method: "GET",
        headers: { Accept: "application/json" },
        ...(controller ? { signal: controller.signal } : {}),
      })
        .then(async (res) => {
          if (!active || liveFirestoreReceivedRef.current) return;
          const ct = (res.headers.get("content-type") || "").toLowerCase();
          if (!res.ok || !ct.includes("application/json")) {
            setLoading(false);
            return;
          }
          const data = await res.json();
          if (!active || liveFirestoreReceivedRef.current) return;
          if (data && typeof data.turnstileConfigured === "boolean") {
            setServerTurnstileConfigured(data.turnstileConfigured);
          }
          if (data && typeof data.guestSubmissionAvailable === "boolean") {
            setServerGuestSubmissionAvailable(data.guestSubmissionAvailable);
          }
          if (data && data.hasSettings && data.settings && typeof data.settings === "object") {
            const incomingPolicy = normalizeThemePolicy(data.themePolicy ?? data.settings);
            setSettings((prev) => {
              const cached = readCachedSettingsObject();
              const base = cached || prev;
              if (!shouldAcceptIncomingSettings(base, data.settings)) {
                return prev;
              }
              const merged = normalizeSiteSettings({
                ...base,
                ...data.settings,
                themePolicy: incomingPolicy,
              });
              persistSettingsSilently(merged);
              return merged;
            });
            setSettingsSource("live");
            setError(null);
          } else if (data && data.success === true && data.hasSettings === false) {
            writeCachedThemePolicy(DEFAULT_THEME_POLICY);
          }
          setLoading(false);
        })
        .catch(() => {
          if (!active || liveFirestoreReceivedRef.current) return;
          // Failure never forces dark mode and never emits a toast on load
          setLoading(false);
        });
    }

    if (db && typeof db === "object" && "app" in db) {
      unsub = onSnapshot(
        doc(db, "settings", "site"),
        (snap) => {
          if (!active) return;
          if (!snap.exists() && snap.metadata?.fromCache) {
            return;
          }
          liveFirestoreReceivedRef.current = true;
          const full = snap.exists()
            ? normalizeSiteSettings(snap.data() as Partial<SiteSettings>)
            : DEFAULT_SITE_SETTINGS;
          setSettings(full);
          setSettingsSource("live");
          setError(null);
          persistSettingsSilently(full);
          setLoading(false);
        },
        async (err) => {
          if (!active) return;
          console.warn("[SiteSettings] Snapshot listener fallback:", err);
          setError(err?.message || "Real-time settings listener interrupted.");
          await refreshSettings();
        }
      );
    } else if (initialRef.current?.hasEdgeSettings) {
      setLoading(false);
    }

    const handleStorage = (e: StorageEvent) => {
      if (e.key === SITE_SETTINGS_CACHE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          setSettings((prev) =>
            shouldAcceptIncomingSettings(prev, parsed)
              ? normalizeSiteSettings({ ...prev, ...parsed })
              : prev
          );
        } catch {
          // Ignore malformed storage entry
        }
      } else if (e.key === THEME_POLICY_STORAGE_KEY && e.newValue) {
        try {
          const nextPolicy = normalizeThemePolicy(JSON.parse(e.newValue));
          setSettings((prev) => ({ ...prev, themePolicy: nextPolicy }));
        } catch {
          // Ignore malformed policy entry
        }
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
          persistSettingsSilently(merged);
          return merged;
        });
        setSettingsSource("live");
      } else {
        refreshSettings();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("storage", handleStorage);
      window.addEventListener("lc-site-settings-updated", handleCustomUpdate);
    }

    return () => {
      active = false;
      if (controller) controller.abort();
      if (unsub) unsub();
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", handleStorage);
        window.removeEventListener("lc-site-settings-updated", handleCustomUpdate);
      }
    };
  }, []);

  const setUserThemePreference = (theme: ResolvedTheme | null) => {
    setUserThemePreferenceState(theme);
    writeUserThemePreference(theme);
  };

  const themePolicy: ThemePolicy = useMemo(
    () => normalizeThemePolicy(settings.themePolicy),
    [settings.themePolicy]
  );
  const isThemeLockedByAdmin = themePolicy.locked;
  const isThemePolicyConfirmed = settingsSource === "edge" || settingsSource === "live";
  const settingsReady = settingsSource !== "default";

  const effectiveTheme: ResolvedTheme = useMemo(
    () => resolveEffectiveTheme(themePolicy, userThemePreference, systemPrefersDark),
    [themePolicy, userThemePreference, systemPrefersDark]
  );

  const toggleUserTheme = () => {
    if (isThemeLockedByAdmin) return;
    const next: ResolvedTheme = effectiveTheme === "dark" ? "light" : "dark";
    setUserThemePreference(next);
  };

  // Synchronize Theme, Primary Color, and Favicon to DOM silently (at most 1 class mutation)
  useEffect(() => {
    if (typeof document === "undefined") return;
    applyRootTheme(effectiveTheme, document);

    const root = document.documentElement;
    if (settings.primaryColor) {
      const hslVars = hexToHslCssVars(settings.primaryColor);
      if (hslVars) {
        root.style.setProperty("--primary", hslVars.primary);
        root.style.setProperty("--ring", hslVars.ring);
        root.style.setProperty("--sidebar-primary", hslVars.primary);
        root.style.setProperty("--sidebar-ring", hslVars.ring);
      }
    }

    if (settings.faviconUrl) {
      upsertFaviconLink(settings.faviconUrl);
    }
  }, [effectiveTheme, settings.primaryColor, settings.faviconUrl]);

  return (
    <SiteSettingsContext.Provider
      value={{
        settings,
        loading,
        settingsReady,
        settingsSource,
        error,
        themePolicy,
        effectiveTheme,
        isThemeLockedByAdmin,
        isThemePolicyConfirmed,
        userThemePreference,
        setUserThemePreference,
        toggleUserTheme,
        refreshSettings,
        serverTurnstileConfigured,
        serverGuestSubmissionAvailable,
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
  availability: SubmissionAvailabilityState;
  copy: SubmissionAvailabilityCopyEntry;
  turnstileReady: boolean;
  closedMessage: string;
  loading: boolean;
  error: string | null;
} {
  const {
    settings,
    loading,
    error,
    serverTurnstileConfigured,
    serverGuestSubmissionAvailable,
  } = useSiteSettings();
  const mode = resolveSubmissionMode(settings);
  const turnstileReady =
    typeof serverTurnstileConfigured === "boolean"
      ? serverTurnstileConfigured
      : typeof serverGuestSubmissionAvailable === "boolean" && mode === "public"
      ? serverGuestSubmissionAvailable
      : Boolean(
          typeof import.meta !== "undefined" &&
            (import.meta as any).env?.VITE_TURNSTILE_SITE_KEY
        );
  const availability = resolveSubmissionAvailability(mode, turnstileReady);
  return {
    mode,
    availability,
    copy: SUBMISSION_AVAILABILITY_COPY[availability],
    turnstileReady,
    closedMessage: (settings?.submissionsClosedMessage || "").trim(),
    loading,
    error,
  };
}
