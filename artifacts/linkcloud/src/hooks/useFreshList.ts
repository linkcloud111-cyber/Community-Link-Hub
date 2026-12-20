import { useCallback, useEffect, useRef, useState } from "react";

export interface UseFreshListOptions {
  /** Minimum gap between automatic focus/reconnect refreshes (default 5s). */
  minGapMs?: number;
  enabled?: boolean;
}

/**
 * Shared freshness controller for Webmaster & Member lists:
 * - tracks `lastUpdatedAt`
 * - refreshes automatically on window `focus`, `visibilitychange`, and `online` reconnect
 * - exposes `markUpdated()` for post-mutation freshness and `triggerRefresh()` for manual refresh
 */
export function useFreshList(
  refreshFn: () => void | Promise<unknown>,
  options: UseFreshListOptions = {}
) {
  const { minGapMs = 5_000, enabled = true } = options;
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refreshRef = useRef(refreshFn);
  const lastRunRef = useRef(0);

  useEffect(() => {
    refreshRef.current = refreshFn;
  }, [refreshFn]);

  const markUpdated = useCallback((timestampMs: number = Date.now()) => {
    lastRunRef.current = timestampMs;
    setLastUpdatedAt(timestampMs);
  }, []);

  const triggerRefresh = useCallback(async (force = true) => {
    const now = Date.now();
    if (!force && now - lastRunRef.current < minGapMs) return;
    lastRunRef.current = now;
    setRefreshing(true);
    try {
      await refreshRef.current();
      setLastUpdatedAt(Date.now());
    } finally {
      setRefreshing(false);
    }
  }, [minGapMs]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const onFocus = () => {
      void triggerRefresh(false);
    };
    const onOnline = () => {
      void triggerRefresh(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void triggerRefresh(false);
      }
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, triggerRefresh]);

  return {
    lastUpdatedAt,
    refreshing,
    markUpdated,
    triggerRefresh,
  };
}
