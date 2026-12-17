import { useState, useEffect, useMemo, useCallback } from "react";
import { useTaxonomy } from "@/contexts/TaxonomyContext";
import { useLocation } from "@/contexts/LocationContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { DEFAULT_FILTER_SETTINGS } from "@/lib/default-site-settings";
import { computeDirectoryAvailableLocations } from "@/lib/location-utils";
import type { FilterSettings } from "@/lib/types";

export const DIRECTORY_SORT_OPTIONS: {
  value:
    | "latest"
    | "popular"
    | "most_viewed"
    | "most_joined"
    | "featured"
    | "a-z"
    | "z-a"
    | "oldest";
  label: string;
}[] = [
  { value: "latest", label: "Latest" },
  { value: "popular", label: "Most Popular" },
  { value: "most_viewed", label: "Most Viewed" },
  { value: "featured", label: "Featured First" },
  { value: "a-z", label: "Name (A–Z)" },
  { value: "z-a", label: "Name (Z–A)" },
  { value: "oldest", label: "Oldest First" },
];

export type DirectorySortValue =
  | "latest"
  | "popular"
  | "most_viewed"
  | "most_joined"
  | "featured"
  | "a-z"
  | "z-a"
  | "oldest";

export type DirectoryTabValue = "all" | "featured" | "popular" | "latest";

const VALID_SORTS: DirectorySortValue[] = [
  "latest",
  "popular",
  "most_viewed",
  "most_joined",
  "featured",
  "a-z",
  "z-a",
  "oldest",
];

function parseLinkStatus(val: string | null): "all" | "active" | "inactive" {
  return val === "active" || val === "inactive" ? val : "all";
}

function parseSort(val: string | null): DirectorySortValue {
  return val && VALID_SORTS.includes(val as DirectorySortValue)
    ? (val as DirectorySortValue)
    : "latest";
}

function parseTab(
  val: string | null,
  isFeat: boolean,
  sortVal: DirectorySortValue
): DirectoryTabValue {
  if (val === "all" || val === "featured" || val === "popular" || val === "latest") return val;
  if (isFeat) return "featured";
  if (sortVal === "popular" || sortVal === "most_joined") return "popular";
  return "all";
}

export function useDirectoryFilters(searchString: string) {
  const queryParams = useMemo(() => new URLSearchParams(searchString), [searchString]);

  const {
    activeCategories: categories,
    activePlatforms: platforms,
    activeContentTypes: contentTypes,
    activeLanguages: languages,
  } = useTaxonomy();

  const {
    activeStates,
    activeDistricts,
    activeCities,
    ensureDistrictsAndCitiesLoaded,
    getDistrictsForState,
    getCitiesForDistrict,
    isStateEnabled: isLocationStateEnabled,
    isDistrictEnabled: isLocationDistrictEnabled,
  } = useLocation();

  useEffect(() => {
    void ensureDistrictsAndCitiesLoaded();
  }, [ensureDistrictsAndCitiesLoaded]);

  const { settings } = useSiteSettings();

  const initialFeatured = queryParams.get("featured") === "true";
  const initialSort = parseSort(queryParams.get("sort"));
  const initialTab = parseTab(queryParams.get("tab"), initialFeatured, initialSort);

  const [search, setSearch] = useState(queryParams.get("q") || "");
  const [platform, setPlatform] = useState<string>(queryParams.get("platform") || "All");
  const [categoryId, setCategoryId] = useState(queryParams.get("category") || "");
  const [contentType, setContentType] = useState(queryParams.get("type") || "All");
  const [language, setLanguage] = useState(queryParams.get("lang") || "All");
  const [state, setState] = useState(queryParams.get("state") || "");
  const [district, setDistrict] = useState(queryParams.get("district") || "");
  const [city, setCity] = useState(queryParams.get("city") || "");
  const [linkStatus, setLinkStatus] = useState<"all" | "active" | "inactive">(
    parseLinkStatus(queryParams.get("status"))
  );
  const [featuredOnly, setFeaturedOnly] = useState(initialFeatured);
  const [sortBy, setSortBy] = useState<DirectorySortValue>(initialSort);
  const [viewTab, setViewTab] = useState<DirectoryTabValue>(initialTab);

  // Sync state when external navigation changes URL search params
  useEffect(() => {
    const qFeatured = queryParams.get("featured") === "true";
    const qSort = parseSort(queryParams.get("sort"));
    const qTab = parseTab(queryParams.get("tab"), qFeatured, qSort);
    setSearch(queryParams.get("q") || "");
    setPlatform(queryParams.get("platform") || "All");
    setCategoryId(queryParams.get("category") || "");
    setContentType(queryParams.get("type") || "All");
    setLanguage(queryParams.get("lang") || "All");
    setState(queryParams.get("state") || "");
    setDistrict(queryParams.get("district") || "");
    setCity(queryParams.get("city") || "");
    setLinkStatus(parseLinkStatus(queryParams.get("status")));
    setFeaturedOnly(qFeatured);
    setSortBy(qSort);
    setViewTab(qTab);
  }, [queryParams]);

  // Handle browser Back / Forward navigation popstate
  useEffect(() => {
    const handlePopState = () => {
      const p = new URLSearchParams(window.location.search);
      const qFeatured = p.get("featured") === "true";
      const qSort = parseSort(p.get("sort"));
      const qTab = parseTab(p.get("tab"), qFeatured, qSort);
      setSearch(p.get("q") || "");
      setPlatform(p.get("platform") || "All");
      setCategoryId(p.get("category") || "");
      setContentType(p.get("type") || "All");
      setLanguage(p.get("lang") || "All");
      setState(p.get("state") || "");
      setDistrict(p.get("district") || "");
      setCity(p.get("city") || "");
      setLinkStatus(parseLinkStatus(p.get("status")));
      setFeaturedOnly(qFeatured);
      setSortBy(qSort);
      setViewTab(qTab);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const filterSettings: FilterSettings = useMemo(() => {
    return {
      ...DEFAULT_FILTER_SETTINGS,
      ...(settings?.filterSettings || {}),
    };
  }, [settings?.filterSettings]);

  const isPlatformEnabled = filterSettings.platformFilterEnabled !== false;
  const isCategoryEnabled = filterSettings.categoryFilterEnabled !== false;
  const isContentTypeEnabled = filterSettings.contentTypeFilterEnabled !== false;
  const isLanguageEnabled = filterSettings.languageFilterEnabled !== false;
  const isStateEnabled = filterSettings.stateFilterEnabled !== false;
  const isDistrictEnabled = filterSettings.districtFilterEnabled !== false;
  const isCityEnabled = filterSettings.cityFilterEnabled !== false;
  const isLinkStatusEnabled = filterSettings.linkStatusFilterEnabled !== false;
  const isFeaturedEnabled = filterSettings.featuredFilterEnabled !== false;
  const isPopularEnabled = filterSettings.popularFilterEnabled !== false;
  const isNewestEnabled = filterSettings.newestFilterEnabled !== false;
  const isSearchEnabled = settings?.searchEnabled !== false;

  const hasAnyDropdownFilter =
    isCategoryEnabled ||
    isContentTypeEnabled ||
    isLanguageEnabled ||
    isStateEnabled ||
    isDistrictEnabled ||
    isCityEnabled ||
    isLinkStatusEnabled;

  const availableSortOptions = useMemo(() => {
    return DIRECTORY_SORT_OPTIONS.filter((opt) => {
      if (opt.value === "featured" && !isFeaturedEnabled) return false;
      if ((opt.value === "popular" || opt.value === "most_joined") && !isPopularEnabled)
        return false;
      if (opt.value === "latest" && !isNewestEnabled) return false;
      return true;
    });
  }, [isFeaturedEnabled, isPopularEnabled, isNewestEnabled]);

  const effectiveViewTab: DirectoryTabValue = useMemo(() => {
    if (viewTab === "featured" && !isFeaturedEnabled) return "all";
    if (viewTab === "popular" && !isPopularEnabled) return "all";
    if (viewTab === "latest" && !isNewestEnabled) return "all";
    return viewTab;
  }, [viewTab, isFeaturedEnabled, isPopularEnabled, isNewestEnabled]);

  const effectiveDropdownSort: DirectorySortValue = useMemo(() => {
    const isAllowed = availableSortOptions.some((o) => o.value === sortBy);
    if (isAllowed) return sortBy;
    return availableSortOptions[0]?.value || "most_viewed";
  }, [availableSortOptions, sortBy]);

  const effectivePlatform = isPlatformEnabled && platform !== "All" ? platform : undefined;
  const effectiveCategory = isCategoryEnabled && categoryId ? categoryId : undefined;
  const effectiveContentType = isContentTypeEnabled && contentType !== "All" ? contentType : undefined;
  const effectiveLanguage = isLanguageEnabled && language !== "All" ? language : undefined;
  const effectiveState = isStateEnabled && state ? state : undefined;
  const effectiveDistrict = isDistrictEnabled && district ? district : undefined;
  const effectiveCity = isCityEnabled && city ? city : undefined;
  const effectiveLinkStatus = isLinkStatusEnabled && linkStatus !== "all" ? linkStatus : undefined;
  const effectiveSearch = isSearchEnabled && search.trim() ? search.trim() : undefined;
  const effectiveFeaturedOnly = isFeaturedEnabled && featuredOnly;

  // Non-deadlocking District/City availability whether State filter is ON or OFF
  const {
    districts: availableDistricts,
    cities: availableCities,
    districtDisabled,
    cityDisabled,
  } = useMemo(
    () =>
      computeDirectoryAvailableLocations({
        isStateFilterEnabled: isStateEnabled,
        isDistrictFilterEnabled: isDistrictEnabled,
        selectedState: state,
        selectedDistrict: district,
        activeDistricts,
        activeCities,
        getDistrictsForState,
        getCitiesForDistrict,
        isStateEnabled: isLocationStateEnabled,
        isDistrictEnabled: isLocationDistrictEnabled,
      }),
    [
      isStateEnabled,
      isDistrictEnabled,
      state,
      district,
      activeDistricts,
      activeCities,
      getDistrictsForState,
      getCitiesForDistrict,
      isLocationStateEnabled,
      isLocationDistrictEnabled,
    ]
  );

  const matchedCategory = useMemo(() => {
    if (!effectiveCategory) return null;
    const target = effectiveCategory.trim().toLowerCase();
    return (
      categories.find((c) => c.id.toLowerCase() === target) ||
      categories.find((c) => c.slug?.toLowerCase() === target) ||
      categories.find((c) => c.name.toLowerCase() === target) ||
      null
    );
  }, [effectiveCategory, categories]);

  const selectedCategoryName = useMemo(() => {
    if (!effectiveCategory) return "";
    if (matchedCategory) return matchedCategory.name;
    return effectiveCategory
      .replace(/[-_]+/g, " ")
      .split(" ")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" ");
  }, [effectiveCategory, matchedCategory]);

  // Synchronize URL query parameters cleanly using ONLY effective (enabled) filters
  useEffect(() => {
    const params = new URLSearchParams();
    if (effectiveSearch) params.set("q", effectiveSearch);
    if (effectivePlatform) params.set("platform", effectivePlatform);
    if (effectiveCategory) params.set("category", effectiveCategory);
    if (effectiveContentType) params.set("type", effectiveContentType);
    if (effectiveLanguage) params.set("lang", effectiveLanguage);
    if (effectiveState) params.set("state", effectiveState);
    if (effectiveDistrict) params.set("district", effectiveDistrict);
    if (effectiveCity) params.set("city", effectiveCity);
    if (effectiveLinkStatus) params.set("status", effectiveLinkStatus);
    if (effectiveFeaturedOnly) params.set("featured", "true");
    if (effectiveViewTab && effectiveViewTab !== "all") params.set("tab", effectiveViewTab);
    if (effectiveDropdownSort && effectiveDropdownSort !== "latest") {
      params.set("sort", effectiveDropdownSort);
    }

    const newQuery = params.toString();
    const targetUrl = newQuery ? `/groups?${newQuery}` : "/groups";
    if (window.location.pathname + window.location.search !== targetUrl) {
      window.history.replaceState(null, "", targetUrl);
    }
  }, [
    effectiveSearch,
    effectivePlatform,
    effectiveCategory,
    effectiveContentType,
    effectiveLanguage,
    effectiveState,
    effectiveDistrict,
    effectiveCity,
    effectiveLinkStatus,
    effectiveFeaturedOnly,
    effectiveViewTab,
    effectiveDropdownSort,
  ]);

  const clearFilters = useCallback(() => {
    setSearch("");
    setPlatform("All");
    setCategoryId("");
    setContentType("All");
    setLanguage("All");
    setState("");
    setDistrict("");
    setCity("");
    setLinkStatus("all");
    setFeaturedOnly(false);
    setSortBy("latest");
    setViewTab("all");
  }, []);

  const activeCount = [
    Boolean(effectivePlatform),
    Boolean(effectiveCategory),
    Boolean(effectiveContentType),
    Boolean(effectiveLanguage),
    Boolean(effectiveState),
    Boolean(effectiveDistrict),
    Boolean(effectiveCity),
    Boolean(effectiveLinkStatus),
    effectiveFeaturedOnly,
    Boolean(effectiveSearch),
    effectiveViewTab !== "all",
  ].filter(Boolean).length;

  return {
    categories,
    platforms,
    contentTypes,
    languages,
    activeStates,
    filterSettings,
    isPlatformEnabled,
    isCategoryEnabled,
    isContentTypeEnabled,
    isLanguageEnabled,
    isStateEnabled,
    isDistrictEnabled,
    isCityEnabled,
    isLinkStatusEnabled,
    isFeaturedEnabled,
    isPopularEnabled,
    isNewestEnabled,
    isSearchEnabled,
    hasAnyDropdownFilter,
    search,
    setSearch,
    platform,
    setPlatform,
    categoryId,
    setCategoryId,
    contentType,
    setContentType,
    language,
    setLanguage,
    state,
    setState,
    district,
    setDistrict,
    city,
    setCity,
    linkStatus,
    setLinkStatus,
    featuredOnly,
    setFeaturedOnly,
    sortBy,
    setSortBy,
    viewTab,
    setViewTab,
    availableSortOptions,
    effectiveViewTab,
    effectiveDropdownSort,
    effectivePlatform,
    effectiveCategory,
    effectiveContentType,
    effectiveLanguage,
    effectiveState,
    effectiveDistrict,
    effectiveCity,
    effectiveLinkStatus,
    effectiveSearch,
    effectiveFeaturedOnly,
    availableDistricts,
    availableCities,
    districtDisabled,
    cityDisabled,
    matchedCategory,
    selectedCategoryName,
    activeCount,
    clearFilters,
  };
}
