import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { collection, limit, onSnapshot, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Category, PlatformItem, ContentTypeItem, LanguageItem } from "@/lib/types";
import { slugify } from "@/lib/firestore";
import {
  TAXONOMY_CACHE_STORAGE_KEY,
  readPublicBootstrapSnapshot,
  type BootstrapCategory,
  type BootstrapPlatform,
} from "@/lib/public-bootstrap";
import {
  getCategoryVisual,
  getPlatformVisual,
  getContentTypeVisual,
  getLanguageVisual,
} from "@/lib/taxonomy-visuals";

interface TaxonomyContextType {
  categories: Category[];
  activeCategories: Category[];
  platforms: PlatformItem[];
  activePlatforms: PlatformItem[];
  contentTypes: ContentTypeItem[];
  activeContentTypes: ContentTypeItem[];
  languages: LanguageItem[];
  activeLanguages: LanguageItem[];
  categoriesReady: boolean;
  platformsReady: boolean;
  taxonomyReady: boolean;
  loading: boolean;
  getCategoryById: (id: string) => Category | undefined;
  getCategoryByName: (name: string) => Category | undefined;
  getPlatformByName: (name: string) => PlatformItem | undefined;
}

interface StoredTaxonomyCache {
  categories?: Category[];
  platforms?: PlatformItem[];
  contentTypes?: ContentTypeItem[];
  languages?: LanguageItem[];
  updatedAt?: number;
}

function hydrateBootstrapCategory(raw: BootstrapCategory): Category {
  const visual = getCategoryVisual(raw.name, raw.themeColor || raw.color, raw.icon);
  const enabled = raw.enabled !== false && raw.status !== "disabled";
  return {
    id: raw.id,
    name: raw.name,
    slug: raw.slug || slugify(raw.name),
    icon: raw.icon || visual.iconName,
    color: visual.color,
    themeColor: visual.color,
    status: enabled ? "active" : "disabled",
    enabled,
    displayOrder: raw.displayOrder ?? 0,
    groupCount: raw.groupCount ?? 0,
  };
}

function hydrateBootstrapPlatform(raw: BootstrapPlatform): PlatformItem {
  const visual = getPlatformVisual(raw.name, raw.themeColor || raw.color, raw.icon);
  const enabled = raw.enabled !== false && raw.status !== "disabled";
  return {
    id: raw.id,
    name: raw.name,
    slug: raw.slug || slugify(raw.name),
    icon: raw.icon || visual.iconName,
    color: visual.color,
    themeColor: visual.color,
    badgeColor: raw.badgeColor || "bg-primary/10 text-primary border-primary/20",
    iconUrl: raw.iconUrl || "",
    status: enabled ? "active" : "disabled",
    enabled,
    displayOrder: raw.displayOrder ?? raw.order ?? 0,
    order: raw.order ?? raw.displayOrder ?? 0,
  };
}

function readCachedTaxonomy(): StoredTaxonomyCache {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(TAXONOMY_CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeCachedTaxonomy(cache: StoredTaxonomyCache): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      TAXONOMY_CACHE_STORAGE_KEY,
      JSON.stringify({ ...cache, updatedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function resolveInitialTaxonomy() {
  const bootstrap = readPublicBootstrapSnapshot();
  const cached = readCachedTaxonomy();

  const categories =
    bootstrap?.hasCategories && Array.isArray(bootstrap.categories)
      ? bootstrap.categories.map(hydrateBootstrapCategory)
      : Array.isArray(cached.categories) && cached.categories.length > 0
      ? cached.categories
      : [];
  const categoriesReady = Boolean(
    (bootstrap?.hasCategories && Array.isArray(bootstrap.categories)) ||
      (Array.isArray(cached.categories) && cached.categories.length > 0)
  );

  const platforms =
    bootstrap?.hasPlatforms && Array.isArray(bootstrap.platforms)
      ? bootstrap.platforms.map(hydrateBootstrapPlatform)
      : Array.isArray(cached.platforms) && cached.platforms.length > 0
      ? cached.platforms
      : [];
  const platformsReady = Boolean(
    (bootstrap?.hasPlatforms && Array.isArray(bootstrap.platforms)) ||
      (Array.isArray(cached.platforms) && cached.platforms.length > 0)
  );

  const contentTypes = Array.isArray(cached.contentTypes) ? cached.contentTypes : [];
  const languages = Array.isArray(cached.languages) ? cached.languages : [];

  return {
    categories,
    platforms,
    contentTypes,
    languages,
    categoriesReady,
    platformsReady,
    seededFromEdge: Boolean(bootstrap?.hasCategories || bootstrap?.hasPlatforms),
  };
}

const TaxonomyContext = createContext<TaxonomyContextType | undefined>(undefined);

export function TaxonomyProvider({ children }: { children: React.ReactNode }) {
  const initialRef = useRef<ReturnType<typeof resolveInitialTaxonomy> | null>(null);
  if (!initialRef.current) {
    initialRef.current = resolveInitialTaxonomy();
  }

  const [categories, setCategories] = useState<Category[]>(() => initialRef.current!.categories);
  const [platforms, setPlatforms] = useState<PlatformItem[]>(() => initialRef.current!.platforms);
  const [contentTypes, setContentTypes] = useState<ContentTypeItem[]>(
    () => initialRef.current!.contentTypes
  );
  const [languages, setLanguages] = useState<LanguageItem[]>(() => initialRef.current!.languages);
  const [categoriesReady, setCategoriesReady] = useState<boolean>(
    () => initialRef.current!.categoriesReady
  );
  const [platformsReady, setPlatformsReady] = useState<boolean>(
    () => initialRef.current!.platformsReady
  );

  const cacheRef = useRef<StoredTaxonomyCache>({
    ...(initialRef.current.categoriesReady ? { categories: initialRef.current.categories } : {}),
    ...(initialRef.current.platformsReady ? { platforms: initialRef.current.platforms } : {}),
    ...(initialRef.current.contentTypes.length > 0
      ? { contentTypes: initialRef.current.contentTypes }
      : {}),
    ...(initialRef.current.languages.length > 0 ? { languages: initialRef.current.languages } : {}),
  });

  useEffect(() => {
    if (initialRef.current?.seededFromEdge) {
      writeCachedTaxonomy(cacheRef.current);
    }
  }, []);

  useEffect(() => {
    if (!db || typeof db !== "object" || !("app" in db)) {
      return;
    }

    const persistPartial = (patch: Partial<StoredTaxonomyCache>) => {
      cacheRef.current = { ...cacheRef.current, ...patch };
      writeCachedTaxonomy(cacheRef.current);
    };

    const unsubCats = onSnapshot(
      query(collection(db, "categories"), limit(500)),
      (snap) => {
        if (snap.empty && snap.metadata?.fromCache) {
          return;
        }
        const list: Category[] = snap.docs.map((d) => {
          const data = d.data();
          const visual = getCategoryVisual(data.name, data.themeColor || data.color, data.icon);
          return {
            id: d.id,
            name: data.name || "",
            slug: data.slug || slugify(data.name || ""),
            icon: data.icon || visual.iconName,
            color: visual.color,
            themeColor: visual.color,
            status: data.status || (data.enabled === false ? "disabled" : "active"),
            enabled: data.enabled !== false && data.status !== "disabled",
            displayOrder: data.displayOrder ?? data.order ?? 0,
            groupCount: data.groupCount ?? 0,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            createdBy: data.createdBy || "system",
            updatedBy: data.updatedBy || "system",
          } as Category;
        });

        list.sort((a, b) => {
          if ((a.displayOrder ?? 0) !== (b.displayOrder ?? 0)) {
            return (a.displayOrder ?? 0) - (b.displayOrder ?? 0);
          }
          return a.name.localeCompare(b.name);
        });

        setCategories(list);
        setCategoriesReady(true);
        persistPartial({
          categories: list.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
        });
      },
      (err) => console.warn("Firestore categories snapshot error:", err)
    );

    const unsubPlats = onSnapshot(
      query(collection(db, "platforms"), limit(500)),
      (snap) => {
        if (snap.empty && snap.metadata?.fromCache) {
          return;
        }
        const list: PlatformItem[] = snap.docs.map((d) => {
          const data = d.data();
          const visual = getPlatformVisual(data.name, data.themeColor || data.color, data.icon);
          return {
            id: d.id,
            name: data.name || "",
            slug: data.slug || slugify(data.name || ""),
            icon: data.icon || visual.iconName,
            color: visual.color,
            themeColor: visual.color,
            badgeColor: data.badgeColor || "bg-primary/10 text-primary border-primary/20",
            iconUrl: data.iconUrl || "",
            status: data.status || (data.enabled === false ? "disabled" : "active"),
            enabled: data.enabled !== false && data.status !== "disabled",
            displayOrder: data.displayOrder ?? data.order ?? 0,
            order: data.order ?? data.displayOrder ?? 0,
            invitePattern: data.invitePattern || "",
            helpText: data.helpText || "",
            errorText: data.errorText || "",
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            createdBy: data.createdBy || "system",
            updatedBy: data.updatedBy || "system",
          } as PlatformItem;
        });

        list.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
        setPlatforms(list);
        setPlatformsReady(true);
        persistPartial({
          platforms: list.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
        });
      },
      (err) => console.warn("Firestore platforms snapshot error:", err)
    );

    const unsubCts = onSnapshot(
      query(collection(db, "contentTypes"), limit(500)),
      (snap) => {
        if (snap.empty && snap.metadata?.fromCache) {
          return;
        }
        const list: ContentTypeItem[] = snap.docs.map((d) => {
          const data = d.data();
          const visual = getContentTypeVisual(data.name, data.themeColor || data.color, data.icon);
          return {
            id: d.id,
            name: data.name || "",
            slug: data.slug || slugify(data.name || ""),
            icon: data.icon || visual.iconName,
            color: visual.color,
            themeColor: visual.color,
            categoryId: data.categoryId || "",
            status: data.status || (data.enabled === false ? "disabled" : "active"),
            enabled: data.enabled !== false && data.status !== "disabled",
            displayOrder: data.displayOrder ?? data.order ?? 0,
            order: data.order ?? data.displayOrder ?? 0,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            createdBy: data.createdBy || "system",
            updatedBy: data.updatedBy || "system",
          } as ContentTypeItem;
        });

        list.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
        setContentTypes(list);
        persistPartial({
          contentTypes: list.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
        });
      },
      (err) => console.warn("Firestore contentTypes snapshot error:", err)
    );

    const unsubLangs = onSnapshot(
      query(collection(db, "languages"), limit(500)),
      (snap) => {
        if (snap.empty && snap.metadata?.fromCache) {
          return;
        }
        const list: LanguageItem[] = snap.docs.map((d) => {
          const data = d.data();
          const visual = getLanguageVisual(data.name, data.themeColor || data.color, data.icon);
          return {
            id: d.id,
            name: data.name || "",
            slug: data.slug || slugify(data.name || ""),
            code: data.code || "",
            icon: data.icon || visual.iconName,
            color: visual.color,
            themeColor: visual.color,
            status: data.status || (data.enabled === false ? "disabled" : "active"),
            enabled: data.enabled !== false && data.status !== "disabled",
            displayOrder: data.displayOrder ?? data.order ?? 0,
            order: data.order ?? data.displayOrder ?? 0,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            createdBy: data.createdBy || "system",
            updatedBy: data.updatedBy || "system",
          } as LanguageItem;
        });

        list.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
        setLanguages(list);
        persistPartial({
          languages: list.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
        });
      },
      (err) => console.warn("Firestore languages snapshot error:", err)
    );

    return () => {
      unsubCats();
      unsubPlats();
      unsubCts();
      unsubLangs();
    };
  }, []);

  const activeCategories = useMemo(
    () => categories.filter((c) => c.status === "active" && c.enabled !== false),
    [categories]
  );
  const activePlatforms = useMemo(
    () => platforms.filter((p) => p.status === "active" && p.enabled !== false),
    [platforms]
  );
  const activeContentTypes = useMemo(
    () => contentTypes.filter((ct) => ct.status === "active" && ct.enabled !== false),
    [contentTypes]
  );
  const activeLanguages = useMemo(
    () => languages.filter((l) => l.status === "active" && l.enabled !== false),
    [languages]
  );
  const taxonomyReady = categoriesReady && platformsReady;

  const getCategoryById = (id: string) => categories.find((c) => c.id === id);
  const getCategoryByName = (name: string) =>
    categories.find((c) => c.name.toLowerCase().trim() === name.toLowerCase().trim());
  const getPlatformByName = (name: string) =>
    platforms.find((p) => p.name.toLowerCase().trim() === name.toLowerCase().trim());

  return (
    <TaxonomyContext.Provider
      value={{
        categories,
        activeCategories,
        platforms,
        activePlatforms,
        contentTypes,
        activeContentTypes,
        languages,
        activeLanguages,
        categoriesReady,
        platformsReady,
        taxonomyReady,
        loading: !taxonomyReady,
        getCategoryById,
        getCategoryByName,
        getPlatformByName,
      }}
    >
      {children}
    </TaxonomyContext.Provider>
  );
}

export function useTaxonomy() {
  const context = useContext(TaxonomyContext);
  if (!context) {
    throw new Error("useTaxonomy must be used within a TaxonomyProvider");
  }
  return context;
}
