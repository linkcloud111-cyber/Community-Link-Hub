import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { collection, doc, getDocs, limit, onSnapshot, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { LocationState, LocationDistrict, LocationCity } from "@/lib/types";
import {
  DEFAULT_LOCATION_STATES,
  DEFAULT_LOCATION_DISTRICTS,
} from "@/lib/default-taxonomies";

interface LocationSearchResult {
  type: "state" | "district" | "city";
  stateName: string;
  districtName?: string;
  cityName?: string;
  displayName: string;
  matchText: string;
}

interface LocationContextType {
  states: LocationState[];
  activeStates: LocationState[];
  districts: LocationDistrict[];
  activeDistricts: LocationDistrict[];
  cities: LocationCity[];
  activeCities: LocationCity[];
  loading: boolean;
  getDistrictsForState: (stateName: string, includeDisabled?: boolean) => LocationDistrict[];
  getCitiesForDistrict: (stateName: string, districtName?: string, includeDisabled?: boolean) => LocationCity[];
  isStateEnabled: (stateName: string) => boolean;
  isDistrictEnabled: (stateName: string, districtName: string) => boolean;
  isCityEnabled: (stateName: string, districtName: string | undefined, cityName: string) => boolean;
  searchLocations: (query: string) => LocationSearchResult[];
}

const LocationContext = createContext<LocationContextType | undefined>(undefined);

const DISTRICTS_CACHE_KEY = "lc_session_districts_v1";
const CITIES_CACHE_KEY = "lc_session_cities_v1";
const LOCATIONS_SYNC_EVENT = "lc_locations_updated";
const DISTRICTS_CACHE_TTL_MS = 120_000;

let sessionDistrictsCache: { items: LocationDistrict[]; fetchedAt: number } | null = null;
let sessionCitiesCache: { items: LocationCity[]; fetchedAt: number } | null = null;
let inFlightDistricts: Promise<LocationDistrict[]> | null = null;
let inFlightCities: Promise<LocationCity[]> | null = null;

function readSessionTimedArray<T>(key: string, maxAgeMs: number): T[] | null {
  if (typeof window === "undefined" || !window.sessionStorage) return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return null;
    }
    if (
      parsed &&
      Array.isArray(parsed.items) &&
      typeof parsed.fetchedAt === "number" &&
      Date.now() - parsed.fetchedAt < maxAgeMs
    ) {
      return parsed.items as T[];
    }
    return null;
  } catch {
    return null;
  }
}

function writeSessionTimedArray<T>(key: string, items: T[]): void {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    sessionStorage.setItem(key, JSON.stringify({ items, fetchedAt: Date.now() }));
  } catch {
    // Ignore storage quota errors
  }
}

export function invalidateLocationSessionCache(): void {
  sessionDistrictsCache = null;
  sessionCitiesCache = null;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage?.removeItem(DISTRICTS_CACHE_KEY);
      window.sessionStorage?.removeItem(CITIES_CACHE_KEY);
    } catch {}
    try {
      window.dispatchEvent(new Event(LOCATIONS_SYNC_EVENT));
    } catch {}
  }
}

async function loadDistricts(forceRefresh = false): Promise<LocationDistrict[]> {
  if (
    !forceRefresh &&
    sessionDistrictsCache &&
    Date.now() - sessionDistrictsCache.fetchedAt < DISTRICTS_CACHE_TTL_MS
  ) {
    return sessionDistrictsCache.items;
  }
  if (!forceRefresh) {
    const stored = readSessionTimedArray<LocationDistrict>(
      DISTRICTS_CACHE_KEY,
      DISTRICTS_CACHE_TTL_MS
    );
    if (stored && stored.length > 0) {
      sessionDistrictsCache = { items: stored, fetchedAt: Date.now() };
      return stored;
    }
  }
  if (!forceRefresh && inFlightDistricts) return inFlightDistricts;

  inFlightDistricts = getDocs(query(collection(db, "districts"), limit(1500)))
    .then((snap) => {
      if (snap.empty) {
        sessionDistrictsCache = {
          items: DEFAULT_LOCATION_DISTRICTS,
          fetchedAt: Date.now(),
        };
        return DEFAULT_LOCATION_DISTRICTS;
      }
      const firestoreDistricts: LocationDistrict[] = snap.docs.map((d) => {
        const data = d.data();
        const isEnabled = data.enabled !== false && data.status !== "disabled";
        return {
          id: d.id,
          stateId: data.stateId || "",
          stateName: data.stateName || "",
          name: data.name || "",
          slug: data.slug || d.id,
          country: data.country || "India",
          enabled: isEnabled,
          status: data.status || (isEnabled ? "active" : "disabled"),
          displayOrder: data.displayOrder ?? 0,
        } as LocationDistrict;
      });

      let list = firestoreDistricts;
      if (firestoreDistricts.length < 50) {
        const existingKeys = new Set(
          firestoreDistricts.map(
            (d) => `${d.stateName.trim().toLowerCase()}::${d.name.trim().toLowerCase()}`
          )
        );
        const merged = [...firestoreDistricts];
        for (const def of DEFAULT_LOCATION_DISTRICTS) {
          const k = `${def.stateName.trim().toLowerCase()}::${def.name.trim().toLowerCase()}`;
          if (!existingKeys.has(k)) {
            merged.push(def);
          }
        }
        list = merged;
      }

      list.sort((a, b) => {
        if ((a.displayOrder ?? 0) !== (b.displayOrder ?? 0)) {
          return (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
        }
        return a.name.localeCompare(b.name);
      });

      sessionDistrictsCache = { items: list, fetchedAt: Date.now() };
      writeSessionTimedArray(DISTRICTS_CACHE_KEY, list);
      return list;
    })
    .catch((err) => {
      console.warn("Firestore districts fetch error:", err);
      return sessionDistrictsCache?.items || DEFAULT_LOCATION_DISTRICTS;
    })
    .finally(() => {
      inFlightDistricts = null;
    });

  return inFlightDistricts;
}

async function loadCities(forceRefresh = false): Promise<LocationCity[]> {
  if (
    !forceRefresh &&
    sessionCitiesCache &&
    Date.now() - sessionCitiesCache.fetchedAt < DISTRICTS_CACHE_TTL_MS
  ) {
    return sessionCitiesCache.items;
  }
  if (!forceRefresh) {
    const stored = readSessionTimedArray<LocationCity>(
      CITIES_CACHE_KEY,
      DISTRICTS_CACHE_TTL_MS
    );
    if (stored) {
      sessionCitiesCache = { items: stored, fetchedAt: Date.now() };
      return stored;
    }
  }
  if (!forceRefresh && inFlightCities) return inFlightCities;

  inFlightCities = getDocs(query(collection(db, "cities"), limit(1500)))
    .then((snap) => {
      const list: LocationCity[] = snap.docs.map((d) => {
        const data = d.data();
        const isEnabled = data.enabled !== false && data.status !== "disabled";
        return {
          id: d.id,
          stateId: data.stateId || "",
          stateName: data.stateName || "",
          districtId: data.districtId || "",
          districtName: data.districtName || "",
          name: data.name || "",
          slug: data.slug || d.id,
          country: data.country || "India",
          enabled: isEnabled,
          status: data.status || (isEnabled ? "active" : "disabled"),
          displayOrder: data.displayOrder ?? 0,
        } as LocationCity;
      });

      list.sort((a, b) => {
        if ((a.displayOrder ?? 0) !== (b.displayOrder ?? 0)) {
          return (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
        }
        return a.name.localeCompare(b.name);
      });

      sessionCitiesCache = { items: list, fetchedAt: Date.now() };
      writeSessionTimedArray(CITIES_CACHE_KEY, list);
      return list;
    })
    .catch((err) => {
      console.warn("Firestore cities fetch error:", err);
      return sessionCitiesCache?.items || [];
    })
    .finally(() => {
      inFlightCities = null;
    });

  return inFlightCities;
}

export function LocationProvider({ children }: { children: React.ReactNode }) {
  const [states, setStates] = useState<LocationState[]>(DEFAULT_LOCATION_STATES);
  const [districts, setDistricts] = useState<LocationDistrict[]>(
    sessionDistrictsCache?.items || DEFAULT_LOCATION_DISTRICTS
  );
  const [cities, setCities] = useState<LocationCity[]>(sessionCitiesCache?.items || []);
  const [loading, setLoading] = useState(false);

  const reloadDistrictsAndCities = useCallback(async (force = false) => {
    try {
      const [dList, cList] = await Promise.all([
        loadDistricts(force),
        loadCities(force),
      ]);
      setDistricts(dList);
      setCities(cList);
    } catch {
      // swallow fallback error
    }
  }, []);

  useEffect(() => {
    if (!db || typeof db !== "object" || !("app" in db)) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    let firstMetaSnapshot = true;

    // 1. Live States listener (~36 docs)
    const unsubStates = onSnapshot(
      collection(db, "states"),
      (snap) => {
        if (snap.empty) {
          setStates(DEFAULT_LOCATION_STATES);
          return;
        }
        const firestoreStates: LocationState[] = snap.docs.map((d) => {
          const data = d.data();
          const isEnabled = data.enabled !== false && data.status !== "disabled";
          return {
            id: d.id,
            name: data.name || "",
            slug: data.slug || d.id,
            country: data.country || "India",
            enabled: isEnabled,
            status: data.status || (isEnabled ? "active" : "disabled"),
            displayOrder: data.displayOrder ?? 0,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            createdBy: data.createdBy || "system",
            updatedBy: data.updatedBy || "system",
          } as LocationState;
        });

        let list = firestoreStates;
        if (firestoreStates.length < 10) {
          const existingKeys = new Set(
            firestoreStates.map((s) => s.name.trim().toLowerCase())
          );
          const merged = [...firestoreStates];
          for (const def of DEFAULT_LOCATION_STATES) {
            if (!existingKeys.has(def.name.trim().toLowerCase())) {
              merged.push(def);
            }
          }
          list = merged;
        }

        list.sort((a, b) => {
          if ((a.displayOrder ?? 0) !== (b.displayOrder ?? 0)) {
            return (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
          }
          return a.name.localeCompare(b.name);
        });

        setStates(list);
      },
      (err) => console.warn("Firestore states snapshot error:", err)
    );

    // 2. Live Cities listener (lightweight custom cities list)
    const unsubCities = onSnapshot(
      collection(db, "cities"),
      (snap) => {
        const list: LocationCity[] = snap.docs.map((d) => {
          const data = d.data();
          const isEnabled = data.enabled !== false && data.status !== "disabled";
          return {
            id: d.id,
            stateId: data.stateId || "",
            stateName: data.stateName || "",
            districtId: data.districtId || "",
            districtName: data.districtName || "",
            name: data.name || "",
            slug: data.slug || d.id,
            country: data.country || "India",
            enabled: isEnabled,
            status: data.status || (isEnabled ? "active" : "disabled"),
            displayOrder: data.displayOrder ?? 0,
          } as LocationCity;
        });
        list.sort((a, b) => {
          if ((a.displayOrder ?? 0) !== (b.displayOrder ?? 0)) {
            return (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
          }
          return a.name.localeCompare(b.name);
        });
        sessionCitiesCache = { items: list, fetchedAt: Date.now() };
        writeSessionTimedArray(CITIES_CACHE_KEY, list);
        if (!cancelled) setCities(list);
      },
      () => {
        // fallback to timed getDocs if snapshot unavailable
      }
    );

    // 3. Lightweight live invalidation marker listener for Districts across tabs/users
    const unsubMeta = onSnapshot(
      doc(db, "settings", "locations_meta"),
      () => {
        if (firstMetaSnapshot) {
          firstMetaSnapshot = false;
          return;
        }
        if (cancelled) return;
        invalidateLocationSessionCache();
        void reloadDistrictsAndCities(true);
      },
      () => {}
    );

    const handleSyncEvent = () => {
      if (!cancelled) {
        void reloadDistrictsAndCities(true);
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener(LOCATIONS_SYNC_EVENT, handleSyncEvent);
    }

    Promise.all([loadDistricts(false), loadCities(false)])
      .then(([dList, cList]) => {
        if (cancelled) return;
        setDistricts(dList);
        if (cList.length > 0) setCities(cList);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      unsubStates();
      unsubCities();
      unsubMeta();
      if (typeof window !== "undefined") {
        window.removeEventListener(LOCATIONS_SYNC_EVENT, handleSyncEvent);
      }
    };
  }, [reloadDistrictsAndCities]);

  const activeStates = states.filter((s) => s.enabled !== false && s.status !== "disabled");
  const activeDistricts = districts.filter((d) => d.enabled !== false && d.status !== "disabled");
  const activeCities = cities.filter((c) => c.enabled !== false && c.status !== "disabled");

  const getDistrictsForState = (stateName: string, includeDisabled = false) => {
    if (!stateName) return [];
    const source = includeDisabled ? districts : activeDistricts;
    return source.filter((d) => d.stateName.toLowerCase().trim() === stateName.toLowerCase().trim());
  };

  const getCitiesForDistrict = (stateName: string, districtName?: string, includeDisabled = false) => {
    if (!stateName) return [];
    const source = includeDisabled ? cities : activeCities;
    const normalizedState = stateName.toLowerCase().trim();
    const normalizedDistrict = (districtName || "").toLowerCase().trim();
    return source.filter((c) => {
      const stateMatch = c.stateName.toLowerCase().trim() === normalizedState;
      if (!stateMatch) return false;
      if (!normalizedDistrict) return true;
      const cityDistrict = (c.districtName || "").toLowerCase().trim();
      return cityDistrict === normalizedDistrict || cityDistrict === "";
    });
  };

  const isStateEnabled = (stateName: string) => {
    if (!stateName) return true;
    const st = states.find((s) => s.name.toLowerCase().trim() === stateName.toLowerCase().trim());
    return st ? st.enabled !== false && st.status !== "disabled" : true;
  };

  const isDistrictEnabled = (stateName: string, districtName: string) => {
    if (!stateName || !districtName) return true;
    const dist = districts.find(
      (d) =>
        d.stateName.toLowerCase().trim() === stateName.toLowerCase().trim() &&
        d.name.toLowerCase().trim() === districtName.toLowerCase().trim()
    );
    return dist ? dist.enabled !== false && dist.status !== "disabled" : true;
  };

  const isCityEnabled = (stateName: string, districtName: string | undefined, cityName: string) => {
    if (!cityName) return true;
    const normState = (stateName || "").toLowerCase().trim();
    const normDist = (districtName || "").toLowerCase().trim();
    const normCity = cityName.toLowerCase().trim();
    const matched = cities.find((c) => {
      if (c.name.toLowerCase().trim() !== normCity) return false;
      if (normState && c.stateName.toLowerCase().trim() !== normState) return false;
      if (normDist && c.districtName && c.districtName.toLowerCase().trim() !== normDist) {
        return false;
      }
      return true;
    });
    return matched ? matched.enabled !== false && matched.status !== "disabled" : true;
  };

  const searchLocations = (query: string): LocationSearchResult[] => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const results: LocationSearchResult[] = [];

    for (const st of activeStates) {
      if (st.name.toLowerCase().includes(q)) {
        results.push({
          type: "state",
          stateName: st.name,
          displayName: st.name,
          matchText: `${st.name} (State)`,
        });
      }
    }

    for (const dist of activeDistricts) {
      if (isStateEnabled(dist.stateName) && dist.name.toLowerCase().includes(q)) {
        results.push({
          type: "district",
          stateName: dist.stateName,
          districtName: dist.name,
          displayName: `${dist.name}, ${dist.stateName}`,
          matchText: `${dist.name} (District, ${dist.stateName})`,
        });
      }
    }

    for (const c of activeCities) {
      if (isStateEnabled(c.stateName) && c.name.toLowerCase().includes(q)) {
        results.push({
          type: "city",
          stateName: c.stateName,
          districtName: c.districtName,
          cityName: c.name,
          displayName: `${c.name}, ${c.districtName ? c.districtName + ", " : ""}${c.stateName}`,
          matchText: `${c.name} (City)`,
        });
      }
    }

    return results.slice(0, 30);
  };

  return (
    <LocationContext.Provider
      value={{
        states,
        activeStates,
        districts,
        activeDistricts,
        cities,
        activeCities,
        loading,
        getDistrictsForState,
        getCitiesForDistrict,
        isStateEnabled,
        isDistrictEnabled,
        isCityEnabled,
        searchLocations,
      }}
    >
      {children}
    </LocationContext.Provider>
  );
}

export function useLocation() {
  const context = useContext(LocationContext);
  if (!context) {
    throw new Error("useLocation must be used within a LocationProvider");
  }
  return context;
}
export default LocationContext;
