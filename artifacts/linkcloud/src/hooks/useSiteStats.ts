import { useCallback, useEffect, useState } from "react";
import { useTaxonomy } from "@/contexts/TaxonomyContext";
import { useLocation as useAppLocation } from "@/contexts/LocationContext";
import { getApprovedGroupsForStats } from "@/lib/firestore";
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
let cachedApprovedStats: ApprovedStatsCache | null = null;
let inFlightApprovedStats: Promise<ApprovedStatsCache> | null = null;

async function fetchApprovedGroupAggregates(force = false): Promise<ApprovedStatsCache> {
  const now = Date.now();
  if (!force && cachedApprovedStats && now - cachedApprovedStats.fetchedAt < SITE_STATS_TTL_MS) {
    return cachedApprovedStats;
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
    loading: taxonomyLoading,
  } = useTaxonomy();
  const { activeStates, loading: locationsLoading } = useAppLocation();

  const [approvedGroups, setApprovedGroups] = useState<number | null>(
    cachedApprovedStats ? cachedApprovedStats.approvedGroups : null
  );
  const [totalJoins, setTotalJoins] = useState<number | null>(
    cachedApprovedStats ? cachedApprovedStats.totalJoins : null
  );
  const [groupsLoading, setGroupsLoading] = useState<boolean>(!cachedApprovedStats);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((force = false) => {
    setGroupsLoading(true);
    setError(null);
    fetchApprovedGroupAggregates(force)
      .then((res) => {
        setApprovedGroups(res.approvedGroups);
        setTotalJoins(res.totalJoins);
      })
      .catch((err) => {
        console.warn("[useSiteStats] Failed to fetch live community counts:", err);
        setError("Unable to load live stats.");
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

  return {
    states: activeStates.length,
    categories: activeCategories.length,
    enabledPlatforms: activePlatforms,
    platforms: activePlatforms.length,
    contentTypes: activeContentTypes.length,
    languages: activeLanguages.length,
    approvedGroups,
    totalJoins,
    loading: taxonomyLoading || locationsLoading || groupsLoading,
    error,
    retry,
  };
}
