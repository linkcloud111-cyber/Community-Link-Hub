import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { collection, doc, getDocs, limit, onSnapshot, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { LocationState, LocationDistrict, LocationCity } from "@/lib/types";
import {
  STATES_CACHE_STORAGE_KEY,
  readPublicBootstrapSnapshot,
  type BootstrapState,
} from "@/lib/public-bootstrap";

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
  statesReady: boolean;
  districtsLoaded: boolean;
  loading: boolean;
  ensureDistrictsAndCitiesLoaded: () => Promise<void>;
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
// 30-minute session cache; invalidated immediately whenever Webmaster updates `settings/locations_meta`.
const DISTRICTS_CACHE_TTL_MS = 30 * 60 * 1000;

let sessionDistrictsCache: { items: LocationDistrict[]; fetchedAt: number } | null = null;
let sessionCitiesCache: { items: LocationCity[]; fetchedAt: number } | null = null;
let inFlightDistricts: Promise<LocationDistrict[]> | null = null;
let inFlightCities: Promise<LocationCity[]> | null = null;

function hydrateBootstrapState(raw: BootstrapState): LocationState {
  const isEnabled = raw.enabled !== false && raw.status !== "disabled";
  return {
    id: raw.id,
    name: raw.name,
    slug: raw.slug || raw.id,
    country: raw.country || "India",
    enabled: isEnabled,
    status: isEnabled ? "active" : "disabled",
    displayOrder: raw.displayOrder ?? 0,
  };
}

function readCachedStates(): LocationState[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STATES_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed as LocationState[];
    if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
      return parsed.items as LocationState[];
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedStates(items: LocationState[]): void {
  if (typeof window === "undefined") return;
  try {
    const compact = items.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest);
    window.localStorage.setItem(
      STATES_CACHE_STORAGE_KEY,
      JSON.stringify({ items: compact, updatedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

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

export function invalidateLocationSessionCache(dispatchSyncEvent = true): void {
  sessionDistrictsCache = null;
  sessionCitiesCache = null;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage?.removeItem(DISTRICTS_CACHE_KEY);
      window.sessionStorage?.removeItem(CITIES_CACHE_KEY);
    } catch {
      // Ignore storage errors
    }
    if (dispatchSyncEvent) {
      try {
        window.dispatchEvent(new Event(LOCATIONS_SYNC_EVENT));
      } catch {
        // Ignore dispatch errors
      }
    }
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
    .then(async (snap) => {
      if (snap.empty) {
        const { DEFAULT_LOCATION_DISTRICTS } = await import("@/lib/default-taxonomies");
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
        const { DEFAULT_LOCATION_DISTRICTS } = await import("@/lib/default-taxonomies");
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
      return sessionDistrictsCache?.items || [];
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

function resolveInitialStates() {
  const bootstrap = readPublicBootstrapSnapshot();
  if (bootstrap?.hasStates && Array.isArray(bootstrap.states)) {
    return {
      states: bootstrap.states.map(hydrateBootstrapState),
      ready: true,
      fromEdge: true,
    };
  }
  const cached = readCachedStates();
  if (cached && cached.length > 0) {
    return { states: cached, ready: true, fromEdge: false };
  }
  return { states: [] as LocationState[], ready: false, fromEdge: false };
}

export function LocationProvider({ children }: { children: React.ReactNode }) {
  const initialRef = useRef<ReturnType<typeof resolveInitialStates> | null>(null);
  if (!initialRef.current) {
    initialRef.current = resolveInitialStates();
  }

  const [states, setStates] = useState<LocationState[]>(() => initialRef.current!.states);
  const [statesReady, setStatesReady] = useState<boolean>(() => initialRef.current!.ready);
  const [districts, setDistricts] = useState<LocationDistrict[]>(
    () => sessionDistrictsCache?.items || []
  );
  const [cities, setCities] = useState<LocationCity[]>(() => sessionCitiesCache?.items || []);
  const [districtsLoaded, setDistrictsLoaded] = useState<boolean>(() =>
    Boolean(sessionDistrictsCache?.items?.length)
  );
  const districtsRequestedRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (initialRef.current?.fromEdge && initialRef.current.states.length > 0) {
      writeCachedStates(initialRef.current.states);
    }
  }, []);

  const reloadDistrictsAndCities = useCallback(async (force = false) => {
    if (!db || typeof db !== "object" || !("app" in db)) return;
    districtsRequestedRef.current = true;
    try {
      const [dList, cList] = await Promise.all([loadDistricts(force), loadCities(force)]);
      if (!mountedRef.current) return;
      setDistricts(dList);
      setCities(cList);
      setDistrictsLoaded(true);
    } catch {
      // swallow fallback error
    }
  }, []);

  const ensureDistrictsAndCitiesLoaded = useCallback(async () => {
    if (districtsRequestedRef.current && sessionDistrictsCache) {
      return;
    }
    await reloadDistrictsAndCities(false);
  }, [reloadDistrictsAndCities]);

  useEffect(() => {
    if (!db || typeof db !== "object" || !("app" in db)) {
      return;
    }

    let cancelled = false;
    let firstMetaSnapshot = true;

    // 1. Live States listener (bounded with limit(100)); no static 36-state default flash
    const unsubStates = onSnapshot(
      query(collection(db, "states"), limit(100)),
      (snap) => {
        if (cancelled) return;
        if (snap.empty && snap.metadata?.fromCache) {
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

        firestoreStates.sort((a, b) => {
          if ((a.displayOrder ?? 0) !== (b.displayOrder ?? 0)) {
            return (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
          }
          return a.name.localeCompare(b.name);
        });

        setStates(firestoreStates);
        setStatesReady(true);
        if (firestoreStates.length > 0) {
          writeCachedStates(firestoreStates);
        }
      },
      (err) => console.warn("Firestore states snapshot error:", err)
    );

    // 2. Lightweight 1-doc invalidation marker listener for Districts & Cities across tabs/users.
    // Eliminates the redundant `cities` real-time listener and double-read on every page load.
    const unsubMeta = onSnapshot(
      doc(db, "settings", "locations_meta"),
      () => {
        if (firstMetaSnapshot) {
          firstMetaSnapshot = false;
          return;
        }
        if (cancelled) return;
        invalidateLocationSessionCache(false);
        if (districtsRequestedRef.current) {
          void reloadDistrictsAndCities(true);
        }
      },
      (err) => {
        console.warn("[LocationContext] locations_meta snapshot error:", err?.message || err);
      }
    );

    const handleSyncEvent = () => {
      if (!cancelled) {
        if (districtsRequestedRef.current) {
          void reloadDistrictsAndCities(true);
        } else {
          sessionDistrictsCache = null;
          sessionCitiesCache = null;
        }
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener(LOCATIONS_SYNC_EVENT, handleSyncEvent);
    }

    // 3. Defer heavy districts & cities reads on `/` until a directory/form/admin route or consumer requests them.
    const pathname =
      typeof window !== "undefined" ? (window.location.pathname || "/").replace(/\/+$/, "") || "/" : "/";
    if (pathname !== "/") {
      void ensureDistrictsAndCitiesLoaded();
    }

    return () => {
      cancelled = true;
      unsubStates();
      unsubMeta();
      if (typeof window !== "undefined") {
        window.removeEventListener(LOCATIONS_SYNC_EVENT, handleSyncEvent);
      }
    };
  }, [reloadDistrictsAndCities, ensureDistrictsAndCitiesLoaded]);

  const activeStates = useMemo(
    () => states.filter((s) => s.enabled !== false && s.status !== "disabled"),
    [states]
  );
  const activeDistricts = useMemo(
    () => districts.filter((d) => d.enabled !== false && d.status !== "disabled"),
    [districts]
  );
  const activeCities = useMemo(
    () => cities.filter((c) => c.enabled !== false && c.status !== "disabled"),
    [cities]
  );

  const scheduleDistrictsLoadIfNeeded = useCallback(() => {
    if (!districtsRequestedRef.current && typeof queueMicrotask === "function") {
      districtsRequestedRef.current = true;
      queueMicrotask(() => {
        void reloadDistrictsAndCities(false);
      });
    }
  }, [reloadDistrictsAndCities]);

  const getDistrictsForState = useCallback(
    (stateName: string, includeDisabled = false) => {
      if (!stateName) return [];
      scheduleDistrictsLoadIfNeeded();
      const source = includeDisabled ? districts : activeDistricts;
      return source.filter((d) => d.stateName.toLowerCase().trim() === stateName.toLowerCase().trim());
    },
    [districts, activeDistricts, scheduleDistrictsLoadIfNeeded]
  );

  const getCitiesForDistrict = useCallback(
    (stateName: string, districtName?: string, includeDisabled = false) => {
      if (!stateName) return [];
      scheduleDistrictsLoadIfNeeded();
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
    },
    [cities, activeCities, scheduleDistrictsLoadIfNeeded]
  );

  const isStateEnabled = useCallback(
    (stateName: string) => {
      if (!stateName) return true;
      const st = states.find((s) => s.name.toLowerCase().trim() === stateName.toLowerCase().trim());
      return st ? st.enabled !== false && st.status !== "disabled" : true;
    },
    [states]
  );

  const isDistrictEnabled = useCallback(
    (stateName: string, districtName: string) => {
      if (!stateName || !districtName) return true;
      const dist = districts.find(
        (d) =>
          d.stateName.toLowerCase().trim() === stateName.toLowerCase().trim() &&
          d.name.toLowerCase().trim() === districtName.toLowerCase().trim()
      );
      return dist ? dist.enabled !== false && dist.status !== "disabled" : true;
    },
    [districts]
  );

  const isCityEnabled = useCallback(
    (stateName: string, districtName: string | undefined, cityName: string) => {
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
    },
    [cities]
  );

  const searchLocations = useCallback(
    (qRaw: string): LocationSearchResult[] => {
      const q = qRaw.trim().toLowerCase();
      if (!q) return [];
      scheduleDistrictsLoadIfNeeded();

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
    },
    [activeStates, activeDistricts, activeCities, isStateEnabled, scheduleDistrictsLoadIfNeeded]
  );

  return (
    <LocationContext.Provider
      value={{
        states,
        activeStates,
        districts,
        activeDistricts,
        cities,
        activeCities,
        statesReady,
        districtsLoaded,
        loading: !statesReady,
        ensureDistrictsAndCitiesLoaded,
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
