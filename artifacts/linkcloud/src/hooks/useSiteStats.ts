import { useCallback, useEffect, useState } from "react";
import { useTaxonomy } from "@/contexts/TaxonomyContext";
import { useLocation as useAppLocation } from "@/contexts/LocationContext";
import { getApprovedGroupsForStats } from "@/lib/firestore";
import {
  SITE_STATS_CACHE_STORAGE_KEY,
  readPublicBootstrapSnapshot,
} from "@/lib/public-bootstrap";
import type { Group, PlatformItem } from "@/lib/types";

export interface SiteStats {
  states: number;
  categories: number;
  enabledPlatforms: PlatformItem[];
  platforms: number;
  contentTypes: number;
  languages: number;
  approvedGroups: number | null;
  totalJoins: number | null;
  countsReady: boolean;
  loading: boolean;
  error: string | null;
  retry: () => void;
}

interface ApprovedStatsCache {
  approvedGroups: number;
  totalJoins: number;
  fetchedAt: number;
}

const SITE_STATS_TTL_MS = 60_000;
const STORED_STATS_MAX_AGE_MS = 10 * 60_000;
let cachedApprovedStats: ApprovedStatsCache | null = null;
let inFlightApprovedStats: Promise<ApprovedStatsCache> | null = null;
let bootstrapSeeded = false;

function readStoredStats(): ApprovedStatsCache | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SITE_STATS_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.approvedGroups === "number" &&
      typeof parsed.totalJoins === "number" &&
      typeof parsed.fetchedAt === "number" &&
      Date.now() - parsed.fetchedAt < STORED_STATS_MAX_AGE_MS
    ) {
      return parsed as ApprovedStatsCache;
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredStats(cache: ApprovedStatsCache): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SITE_STATS_CACHE_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

function ensureInitialApprovedStats(): ApprovedStatsCache | null {
  if (!bootstrapSeeded) {
    bootstrapSeeded = true;
    const bootstrap = readPublicBootstrapSnapshot();
    if (
      bootstrap?.stats &&
      typeof bootstrap.stats.approvedGroups === "number" &&
      typeof bootstrap.stats.totalJoins === "number"
    ) {
      cachedApprovedStats = {
        approvedGroups: bootstrap.stats.approvedGroups,
        totalJoins: bootstrap.stats.totalJoins,
        fetchedAt: typeof bootstrap.generatedAt === "number" ? bootstrap.generatedAt : Date.now(),
      };
      writeStoredStats(cachedApprovedStats);
      return cachedApprovedStats;
    }
    const stored = readStoredStats();
    if (stored) {
      cachedApprovedStats = stored;
      return stored;
    }
  }
  return cachedApprovedStats;
}

async function fetchApprovedGroupAggregates(force = false): Promise<ApprovedStatsCache> {
  const existing = ensureInitialApprovedStats();
  const now = Date.now();
  if (!force && existing && now - existing.fetchedAt < SITE_STATS_TTL_MS) {
    return existing;
  }
  if (!force && inFlightApprovedStats) {
    return inFlightApprovedStats;
  }

  const run = getApprovedGroupsForStats(force)
    .then((groups: Group[]) => {
      const result: ApprovedStatsCache = {
        approvedGroups: groups.length,
        totalJoins: groups.reduce((sum, g) => sum + (g.joinCount ?? 0), 0),
        fetchedAt: Date.now(),
      };
      cachedApprovedStats = result;
      writeStoredStats(result);
      return result;
    })
    .finally(() => {
      inFlightApprovedStats = null;
    });

  inFlightApprovedStats = run;
  return run;
}

export function useSiteStats(): SiteStats {
  const {
    activeCategories,
    activePlatforms,
    activeContentTypes,
    activeLanguages,
    taxonomyReady,
  } = useTaxonomy();
  const { activeStates, statesReady } = useAppLocation();

  const initialStats = ensureInitialApprovedStats();
  const [approvedGroups, setApprovedGroups] = useState<number | null>(
    initialStats ? initialStats.approvedGroups : null
  );
  const [totalJoins, setTotalJoins] = useState<number | null>(
    initialStats ? initialStats.totalJoins : null
  );
  const [groupsLoading, setGroupsLoading] = useState<boolean>(!initialStats);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((force = false) => {
    const existing = ensureInitialApprovedStats();
    const isFresh = Boolean(!force && existing && Date.now() - existing.fetchedAt < SITE_STATS_TTL_MS);
    if (isFresh && existing) {
      setApprovedGroups(existing.approvedGroups);
      setTotalJoins(existing.totalJoins);
      setGroupsLoading(false);
      return;
    }
    if (!existing) {
      setGroupsLoading(true);
    }
    setError(null);
    fetchApprovedGroupAggregates(force)
      .then((res) => {
        setApprovedGroups(res.approvedGroups);
        setTotalJoins(res.totalJoins);
      })
      .catch((err) => {
        console.warn("[useSiteStats] Failed to fetch live community counts:", err);
        if (!existing) {
          setError("Unable to load live stats.");
        }
      })
      .finally(() => {
        setGroupsLoading(false);
      });
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const retry = useCallback(() => {
    load(true);
  }, [load]);

  const countsReady = taxonomyReady && statesReady;

  return {
    states: activeStates.length,
    categories: activeCategories.length,
    enabledPlatforms: activePlatforms,
    platforms: activePlatforms.length,
    contentTypes: activeContentTypes.length,
    languages: activeLanguages.length,
    approvedGroups,
    totalJoins,
    countsReady,
    loading: !countsReady || (groupsLoading && approvedGroups === null),
    error,
    retry,
  };
}
