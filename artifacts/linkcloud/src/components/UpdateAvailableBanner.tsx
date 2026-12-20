import { useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";

const VERSION_CHECK_INTERVAL_MS = 3 * 60 * 1000;

/**
 * Compares the currently loaded build version against `/version.json` (no-store)
 * on window focus, visibility restore, and every 3 minutes.
 * Never reloads automatically while a form is open — shows a non-blocking prompt instead.
 */
export function UpdateAvailableBanner() {
  const baselineVersionRef = useRef<string | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof fetch !== "function") return;
    let active = true;

    const checkVersion = async () => {
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, {
          cache: "no-store",
          headers: { "Cache-Control": "no-cache" },
        });
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as { version?: string } | null;
        const remoteVersion = typeof data?.version === "string" ? data.version.trim() : "";
        if (!remoteVersion || !active) return;

        if (!baselineVersionRef.current) {
          baselineVersionRef.current = remoteVersion;
          return;
        }
        if (remoteVersion !== baselineVersionRef.current) {
          setUpdateAvailable(true);
        }
      } catch {
        // Ignore transient offline errors
      }
    };

    void checkVersion();
    const intervalId = window.setInterval(() => {
      void checkVersion();
    }, VERSION_CHECK_INTERVAL_MS);

    const onFocus = () => {
      void checkVersion();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void checkVersion();
      }
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  if (!updateAvailable || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9990] max-w-[calc(100vw-24px)] flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-card border border-primary/40 shadow-xl text-xs sm:text-sm text-foreground"
    >
      <span className="font-semibold whitespace-nowrap">Update available. Refresh</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition min-h-[32px] whitespace-nowrap"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        Refresh
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss update notification"
        className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
