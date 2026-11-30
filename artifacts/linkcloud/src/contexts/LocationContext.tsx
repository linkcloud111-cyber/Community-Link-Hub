import React, { createContext, useContext, useEffect, useState } from "react";
import { collection, getDocs, onSnapshot } from "firebase/firestore";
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
  searchLocations: (query: string) => LocationSearchResult[];
}

const LocationContext = createContext<LocationContextType | undefined>(undefined);

const DISTRICTS_CACHE_KEY = "lc_session_districts_v1";
const CITIES_CACHE_KEY = "lc_session_cities_v1";

let sessionDistrictsCache: LocationDistrict[] | null = null;
let sessionCitiesCache: LocationCity[] | null = null;
let inFlightDistricts: Promise<LocationDistrict[]> | null = null;
let inFlightCities: Promise<LocationCity[]> | null = null;

function readSessionArray<T>(key: string): T[] | null {
  if (typeof window === "undefined" || !window.sessionStorage) return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : null;
  } catch {
    return null;
  }
}

function writeSessionArray<T>(key: string, items: T[]): void {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

async function loadDistrictsOncePerSession(): Promise<LocationDistrict[]> {
  if (sessionDistrictsCache) return sessionDistrictsCache;
  const stored = readSessionArray<LocationDistrict>(DISTRICTS_CACHE_KEY);
  if (stored && stored.length > 0) {
    sessionDistrictsCache = stored;
    return stored;
  }
  if (inFlightDistricts) return inFlightDistricts;

  inFlightDistricts = getDocs(collection(db, "districts"))
    .then((snap) => {
      if (snap.empty) {
        sessionDistrictsCache = DEFAULT_LOCATION_DISTRICTS;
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

      sessionDistrictsCache = list;
      writeSessionArray(DISTRICTS_CACHE_KEY, list);
      return list;
    })
    .catch((err) => {
      console.warn("Firestore districts fetch error:", err);
      return DEFAULT_LOCATION_DISTRICTS;
    })
    .finally(() => {
      inFlightDistricts = null;
    });

  return inFlightDistricts;
}

async function loadCitiesOncePerSession(): Promise<LocationCity[]> {
  if (sessionCitiesCache) return sessionCitiesCache;
  const stored = readSessionArray<LocationCity>(CITIES_CACHE_KEY);
  if (stored) {
    sessionCitiesCache = stored;
    return stored;
  }
  if (inFlightCities) return inFlightCities;

  inFlightCities = getDocs(collection(db, "cities"))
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

      sessionCitiesCache = list;
      writeSessionArray(CITIES_CACHE_KEY, list);
      return list;
    })
    .catch((err) => {
      console.warn("Firestore cities fetch error:", err);
      return [];
    })
    .finally(() => {
      inFlightCities = null;
    });

  return inFlightCities;
}

export function LocationProvider({ children }: { children: React.ReactNode }) {
  const [states, setStates] = useState<LocationState[]>(DEFAULT_LOCATION_STATES);
  const [districts, setDistricts] = useState<LocationDistrict[]>(
    sessionDistrictsCache || DEFAULT_LOCATION_DISTRICTS
  );
  const [cities, setCities] = useState<LocationCity[]>(sessionCitiesCache || []);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!db || typeof db !== "object" || !("app" in db)) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    // 1. Small Real-time Listener for States (~36 docs)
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

    // 2 & 3. Session-cached fetch for Districts and Cities (no large onSnapshot)
    Promise.all([loadDistrictsOncePerSession(), loadCitiesOncePerSession()])
      .then(([dList, cList]) => {
        if (cancelled) return;
        setDistricts(dList);
        setCities(cList);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      unsubStates();
    };
  }, []);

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

  const searchLocations = (query: string): LocationSearchResult[] => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const results: LocationSearchResult[] = [];

    // Search active states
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

    // Search active districts
    for (const dist of activeDistricts) {
      // Check if state is also enabled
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

    // Search active cities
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
