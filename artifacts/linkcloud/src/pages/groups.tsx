import { useState, useEffect, useMemo } from "react";
import { Link, useSearch } from "wouter";
import { useTaxonomy } from "@/contexts/TaxonomyContext";
import { useLocation } from "@/contexts/LocationContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { useAuth } from "@/contexts/AuthContext";
import {
  getApprovedGroups,
} from "@/lib/firestore";
import type { Group, FilterSettings } from "@/lib/types";
import GroupCard from "@/components/group-card";
import SkeletonCard from "@/components/skeleton-card";
import { PlatformIcon } from "@/components/platform-icon";
import { PageBreadcrumb } from "@/components/page-breadcrumb";
import { EmptyState } from "@/components/empty-state";
import { usePageSEO } from "@/lib/page-meta";
import { formatIndianNumber } from "@/lib/format";
import {
  Search,
  X,
  Compass,
  ArrowUpDown,
  Filter,
  RotateCcw,
  Sparkles,
  Flame,
  Clock,
  TrendingUp,
  Grid,
  ChevronDown,
} from "lucide-react";

const SORT_OPTIONS: { value: "latest" | "popular" | "most_viewed" | "most_joined" | "featured" | "a-z" | "z-a" | "oldest"; label: string }[] = [
  { value: "latest", label: "Latest" },
  { value: "popular", label: "Most Popular" },
  { value: "most_viewed", label: "Most Viewed" },
  { value: "featured", label: "Featured First" },
  { value: "a-z", label: "Name (A–Z)" },
  { value: "z-a", label: "Name (Z–A)" },
  { value: "oldest", label: "Oldest First" },
];

const PAGE_SIZE = 12;

export default function GroupsPage() {
  const searchString = useSearch();
  const queryParams = useMemo(() => new URLSearchParams(searchString), [searchString]);

  const {
    activeCategories: categories,
    activePlatforms: platforms,
    activeContentTypes: contentTypes,
    activeLanguages: languages,
  } = useTaxonomy();

  const { activeStates, getDistrictsForState, getCitiesForDistrict } = useLocation();

  const parseLinkStatus = (val: string | null): "all" | "active" | "inactive" =>
    val === "active" || val === "inactive" ? val : "all";

  type SortValue = "latest" | "popular" | "most_viewed" | "most_joined" | "featured" | "a-z" | "z-a" | "oldest";
  const VALID_SORTS: SortValue[] = ["latest", "popular", "most_viewed", "most_joined", "featured", "a-z", "z-a", "oldest"];
  const parseSort = (val: string | null): SortValue =>
    val && VALID_SORTS.includes(val as SortValue) ? (val as SortValue) : "latest";

  type TabValue = "all" | "featured" | "popular" | "latest";
  const parseTab = (val: string | null, isFeat: boolean, sortVal: SortValue): TabValue => {
    if (val === "all" || val === "featured" || val === "popular" || val === "latest") return val;
    if (isFeat) return "featured";
    if (sortVal === "popular" || sortVal === "most_joined") return "popular";
    return "all";
  };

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
  const [linkStatus, setLinkStatus] = useState<"all" | "active" | "inactive">(parseLinkStatus(queryParams.get("status")));
  const [featuredOnly, setFeaturedOnly] = useState(initialFeatured);
  const [sortBy, setSortBy] = useState<SortValue>(initialSort);

  // Quick section view filter tabs: 'all', 'featured', 'popular', 'latest'
  const [viewTab, setViewTab] = useState<TabValue>(initialTab);

  // Sync state when external navigation changes the URL search params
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

  const { settings } = useSiteSettings();
  const { isWebmaster } = useAuth();
  const [allApprovedGroups, setAllApprovedGroups] = useState<Group[]>([]);

  const filterSettings: FilterSettings = useMemo(() => {
    return settings?.filterSettings || {
      categoryFilterEnabled: true,
      platformFilterEnabled: true,
      contentTypeFilterEnabled: true,
      languageFilterEnabled: true,
      stateFilterEnabled: true,
      districtFilterEnabled: true,
      cityFilterEnabled: true,
      linkStatusFilterEnabled: true,
      featuredFilterEnabled: true,
      popularFilterEnabled: true,
      newestFilterEnabled: true,
      verifiedFilterEnabled: true,
      approvalStatusFilterEnabled: true,
    };
  }, [settings?.filterSettings]);

  const [loading, setLoading] = useState(true);
  const [showFiltersMobile, setShowFiltersMobile] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const availableDistricts = state ? getDistrictsForState(state) : [];
  const availableCities = state ? getCitiesForDistrict(state, district) : [];

  // Central Filter Management Enforcement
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

  const availableSortOptions = useMemo(() => {
    return SORT_OPTIONS.filter((opt) => {
      if (opt.value === "featured" && !isFeaturedEnabled) return false;
      if ((opt.value === "popular" || opt.value === "most_joined") && !isPopularEnabled) return false;
      if (opt.value === "latest" && !isNewestEnabled) return false;
      return true;
    });
  }, [isFeaturedEnabled, isPopularEnabled, isNewestEnabled]);

  const effectiveViewTab: TabValue = useMemo(() => {
    if (viewTab === "featured" && !isFeaturedEnabled) return "all";
    if (viewTab === "popular" && !isPopularEnabled) return "all";
    if (viewTab === "latest" && !isNewestEnabled) return "all";
    return viewTab;
  }, [viewTab, isFeaturedEnabled, isPopularEnabled, isNewestEnabled]);

  const effectiveDropdownSort: SortValue = useMemo(() => {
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
  const isSearchEnabled = settings?.searchEnabled !== false;
  const effectiveSearch = isSearchEnabled && search ? search : undefined;

  // Resolve matched category & human-readable category name for active filter chip + canonical slug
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

    // Fallback formatting if taxonomy is loading or raw string
    return effectiveCategory
      .replace(/[-_]+/g, " ")
      .split(" ")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" ");
  }, [effectiveCategory, matchedCategory]);

  const isPureCategoryPage = Boolean(
    effectiveCategory &&
      !effectiveSearch &&
      !effectivePlatform &&
      !effectiveContentType &&
      !effectiveLanguage &&
      !effectiveState &&
      !effectiveDistrict &&
      !effectiveCity &&
      !effectiveLinkStatus &&
      !featuredOnly &&
      effectiveViewTab === "all"
  );

  const isPurePlatformPage = Boolean(
    effectivePlatform &&
      !effectiveCategory &&
      !effectiveSearch &&
      !effectiveContentType &&
      !effectiveLanguage &&
      !effectiveState &&
      !effectiveDistrict &&
      !effectiveCity &&
      !effectiveLinkStatus &&
      !featuredOnly &&
      effectiveViewTab === "all"
  );

  const isUnknownCategory = Boolean(
    isPureCategoryPage && categories.length > 0 && !matchedCategory
  );
  const isEmptyAfterLoad = !loading && allApprovedGroups.length === 0;
  const shouldNoIndex = Boolean(
    settings?.publicDirectoryEnabled === false ||
      effectiveSearch ||
      isEmptyAfterLoad ||
      isUnknownCategory ||
      (!isPureCategoryPage &&
        (effectiveCategory ||
          effectivePlatform ||
          effectiveContentType ||
          effectiveLanguage ||
          effectiveState ||
          effectiveDistrict ||
          effectiveCity ||
          effectiveLinkStatus ||
          featuredOnly ||
          effectiveViewTab !== "all"))
  );

  const seoTitle = effectiveSearch
    ? `Search "${effectiveSearch}" — Indian Communities`
    : isPureCategoryPage
    ? `${selectedCategoryName} Communities & Groups`
    : isPurePlatformPage
    ? `${effectivePlatform} Communities & Groups`
    : effectivePlatform
    ? `${effectivePlatform} Communities & Groups`
    : "Browse Indian Communities & Groups";

  const seoDescription = isPureCategoryPage
    ? `Discover active Indian ${selectedCategoryName} WhatsApp groups, Telegram channels, and Discord communities moderated on LinkCloud.`
    : isPurePlatformPage
    ? `Browse verified Indian ${effectivePlatform} groups and active community invite links on LinkCloud.`
    : "Explore active Indian WhatsApp groups, Telegram channels, Discord servers, and regional communities. Moderated daily.";

  const canonicalCategoryKey = matchedCategory
    ? matchedCategory.slug || matchedCategory.id
    : effectiveCategory;

  const seoCanonicalPath =
    isPureCategoryPage && !isEmptyAfterLoad && !isUnknownCategory && canonicalCategoryKey
      ? `/groups?category=${encodeURIComponent(canonicalCategoryKey)}`
      : "/groups";

  usePageSEO({
    title: seoTitle,
    subtitle: effectiveSearch
      ? `Search: "${effectiveSearch}"`
      : isPureCategoryPage
      ? `${selectedCategoryName} Directory`
      : "Verified Directory",
    description: seoDescription,
    canonicalPath: seoCanonicalPath,
    noIndex: shouldNoIndex,
    noFollow:
      settings?.publicDirectoryEnabled === false ||
      Boolean(effectiveSearch) ||
      isEmptyAfterLoad ||
      isUnknownCategory,
  });

  // Fetch groups when main filters change
  useEffect(() => {
    let isCancelled = false;
    setLoading(true);

    const timer = setTimeout(async () => {
      try {
        const effectiveSortBy =
          effectiveViewTab === "popular"
            ? "popular"
            : effectiveViewTab === "featured"
            ? "featured"
            : effectiveViewTab === "latest"
            ? "latest"
            : effectiveDropdownSort;

        const effectiveFeatured = isFeaturedEnabled
          ? effectiveViewTab === "featured"
            ? true
            : featuredOnly
            ? true
            : undefined
          : undefined;

        const res = await getApprovedGroups({
          platform: effectivePlatform,
          categoryId: effectiveCategory,
          contentType: effectiveContentType,
          language: effectiveLanguage,
          state: effectiveState,
          district: effectiveDistrict,
          city: effectiveCity,
          linkStatus: effectiveLinkStatus,
          featured: effectiveFeatured,
          search: effectiveSearch,
          sortBy: effectiveSortBy,
        });

        if (!isCancelled) {
          setAllApprovedGroups(res);
          setVisibleCount(PAGE_SIZE);
        }
      } catch (err) {
        console.error("Error loading groups:", err);
      } finally {
        if (!isCancelled) {
          setLoading(false);
        }
      }
    }, 250);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [
    search,
    platform,
    categoryId,
    contentType,
    language,
    state,
    district,
    city,
    linkStatus,
    featuredOnly,
    effectiveDropdownSort,
    effectiveViewTab,
    filterSettings,
    isSearchEnabled,
  ]);

  // Synchronize URL query parameters with filter state
  useEffect(() => {
    const params = new URLSearchParams();
    if (isSearchEnabled && search.trim()) params.set("q", search.trim());
    if (platform && platform !== "All") params.set("platform", platform);
    if (categoryId) params.set("category", categoryId);
    if (contentType && contentType !== "All") params.set("type", contentType);
    if (language && language !== "All") params.set("lang", language);
    if (state) params.set("state", state);
    if (district) params.set("district", district);
    if (city) params.set("city", city);
    if (linkStatus && linkStatus !== "all") params.set("status", linkStatus);
    if (featuredOnly) params.set("featured", "true");
    if (viewTab && viewTab !== "all") params.set("tab", viewTab);
    if (sortBy && sortBy !== "latest") params.set("sort", sortBy);

    const newQuery = params.toString();
    const targetUrl = newQuery ? `/groups?${newQuery}` : "/groups";
    if (window.location.pathname + window.location.search !== targetUrl) {
      window.history.replaceState(null, "", targetUrl);
    }
  }, [
    search,
    platform,
    categoryId,
    contentType,
    language,
    state,
    district,
    city,
    linkStatus,
    featuredOnly,
    viewTab,
    sortBy,
    isSearchEnabled,
  ]);

  // Handle browser Back / Forward navigation popstate
  useEffect(() => {
    const handlePopState = () => {
      const p = new URLSearchParams(window.location.search);
      setSearch(p.get("q") || "");
      setPlatform(p.get("platform") || "All");
      setCategoryId(p.get("category") || "");
      setContentType(p.get("type") || "All");
      setLanguage(p.get("lang") || "All");
      setState(p.get("state") || "");
      setDistrict(p.get("district") || "");
      setCity(p.get("city") || "");
      setLinkStatus((p.get("status") as any) || "all");
      setViewTab((p.get("tab") as any) || "all");
      setSortBy((p.get("sort") as any) || "latest");
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // Realtime Search Suggestions
  const searchSuggestions = useMemo(() => {
    if (!search.trim() || search.length < 2) return [];
    const q = search.toLowerCase();
    const suggestionsSet = new Set<string>();

    allApprovedGroups.forEach((g) => {
      if (g.name.toLowerCase().includes(q)) suggestionsSet.add(g.name);
      if (g.categoryName?.toLowerCase().includes(q)) suggestionsSet.add(g.categoryName);
      if (g.platform?.toLowerCase().includes(q)) suggestionsSet.add(g.platform);
    });

    return Array.from(suggestionsSet).slice(0, 5);
  }, [search, allApprovedGroups]);

  const clearFilters = () => {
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
    setVisibleCount(PAGE_SIZE);
  };

  const activeCount = [
    !!effectivePlatform,
    !!effectiveCategory,
    !!effectiveContentType,
    !!effectiveLanguage,
    !!effectiveState,
    !!effectiveDistrict,
    !!effectiveCity,
    !!effectiveLinkStatus,
    featuredOnly && isFeaturedEnabled,
    !!effectiveSearch,
    effectiveViewTab !== "all",
  ].filter(Boolean).length;

  const visibleGroups = allApprovedGroups.slice(0, visibleCount);
  const hasMore = visibleCount < allApprovedGroups.length;

  if (settings?.publicDirectoryEnabled === false && !isWebmaster) {
    return (
      <div className="max-w-xl mx-auto py-20 px-4 text-center space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto border border-amber-500/20 shadow-lg">
          <Compass className="w-8 h-8" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground">
          Public Directory Temporarily Paused
        </h1>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Public community browsing is currently paused by the webmaster. Please check back later.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="px-6 py-2.5 bg-primary text-primary-foreground font-semibold text-sm rounded-xl hover:bg-primary/90 transition inline-block"
          >
            Return Home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20">
      <PageBreadcrumb items={[{ label: "Public Directory" }]} className="-mt-1" />

      {/* Page Heading & Quick View Tabs */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
            Public Community Directory
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground max-w-2xl">
            Discover verified, active invite links across WhatsApp, Telegram, Discord, and more.
          </p>
        </div>

        {/* View Tabs: All Groups, Featured, Popular, Latest */}
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-card border border-border rounded-xl shadow-sm self-start md:self-auto">
          <button
            type="button"
            onClick={() => setViewTab("all")}
            className={`min-h-10 px-3 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              viewTab === "all"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground hover:bg-muted"
            }`}
          >
            <Grid className="w-3.5 h-3.5" /> All Groups
          </button>
          {filterSettings.featuredFilterEnabled !== false && (
            <button
              type="button"
              onClick={() => setViewTab("featured")}
              className={`min-h-10 px-3 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viewTab === "featured"
                  ? "bg-amber-500 text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Featured
            </button>
          )}
          {filterSettings.popularFilterEnabled !== false && (
            <button
              type="button"
              onClick={() => setViewTab("popular")}
              className={`min-h-10 px-3 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viewTab === "popular"
                  ? "bg-rose-500 text-white shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              <Flame className="w-3.5 h-3.5" /> Popular
            </button>
          )}
          {filterSettings.newestFilterEnabled !== false && (
            <button
              type="button"
              onClick={() => setViewTab("latest")}
              className={`min-h-10 px-3 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viewTab === "latest"
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              <Clock className="w-3.5 h-3.5" /> Latest
            </button>
          )}
        </div>
      </div>

      {/* Main Filter & Search Bar */}
      <div className="bg-card border border-border rounded-2xl p-4 sm:p-6 shadow-sm space-y-4">
        {/* Full-Width Search + 2-Col Sort/Filters on Mobile */}
        <div className="flex flex-col md:flex-row gap-3">
          {settings?.searchEnabled !== false && (
            <div className="relative w-full md:flex-1">
              <Search className="w-5 h-5 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <input
                type="text"
                value={search}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 200)}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  settings?.searchPlaceholder?.trim() ||
                  "Search communities by name, category, platform, or city..."
                }
                aria-label="Search communities"
                className="w-full h-11 pl-11 pr-10 bg-background border border-border rounded-xl text-sm focus:ring-2 focus:ring-ring outline-none transition-colors"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg inline-flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              {/* Search Suggestions Dropdown */}
              {searchFocused && searchSuggestions.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-2 bg-card border border-border rounded-xl shadow-lg z-20 overflow-hidden p-2 space-y-1">
                  <p className="text-xs uppercase font-semibold text-muted-foreground px-3 py-1 tracking-wider">
                    Suggestions
                  </p>
                  {searchSuggestions.map((item, idx) => (
                    <button
                      type="button"
                      key={idx}
                      onClick={() => {
                        setSearch(item);
                        setSearchFocused(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold hover:bg-muted text-foreground transition-colors flex items-center justify-between cursor-pointer"
                    >
                      <span>{item}</span>
                      <TrendingUp className="w-3.5 h-3.5 text-muted-foreground" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 md:flex md:items-center shrink-0">
            <div className="relative w-full md:w-48">
              <select
                value={effectiveDropdownSort}
                onChange={(e) => setSortBy(e.target.value as any)}
                aria-label="Sort communities"
                className="w-full h-11 px-3.5 pr-9 bg-background border border-border rounded-xl text-sm font-semibold focus:ring-2 focus:ring-ring outline-none cursor-pointer appearance-none"
              >
                {availableSortOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ArrowUpDown className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            </div>

            <button
              type="button"
              onClick={() => setShowFiltersMobile(!showFiltersMobile)}
              aria-expanded={showFiltersMobile}
              className="md:hidden w-full h-11 px-3.5 bg-secondary text-secondary-foreground rounded-xl text-sm font-semibold border border-border flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Filter className="w-4 h-4 shrink-0" />
              <span className="truncate">
                Filters{activeCount > 0 ? ` (${activeCount})` : ""}
              </span>
            </button>
          </div>
        </div>

        {/* Platform Row Chips (wrapped, no horizontal scroll) */}
        {filterSettings.platformFilterEnabled !== false && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPlatform("All")}
              className={`min-h-10 flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                platform === "All"
                  ? "bg-primary text-primary-foreground border-primary shadow-sm"
                  : "bg-muted/50 text-muted-foreground hover:bg-muted border-border hover:text-foreground"
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>All</span>
            </button>
            {platforms.map((p) => {
              const isSelected = platform === p.name;
              return (
                <button
                  type="button"
                  key={p.id || p.name}
                  onClick={() => setPlatform(p.name)}
                  className={`min-h-10 flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors border cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    isSelected
                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                      : "bg-muted/50 text-muted-foreground hover:bg-muted border-border hover:text-foreground"
                  }`}
                >
                  <PlatformIcon platform={p.name} className="w-3.5 h-3.5" />
                  <span>{p.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Detailed Filters Dropdowns */}
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-3 border-t border-border/60 ${
            showFiltersMobile ? "block" : "hidden md:grid"
          }`}
        >
          {/* Category */}
          {filterSettings.categoryFilterEnabled !== false && (
            <select
              aria-label="Filter by Category"
              value={matchedCategory?.id || categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="px-3 py-2.5 bg-background border border-border rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary outline-none cursor-pointer"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.groupCount ?? 0})
                </option>
              ))}
            </select>
          )}

          {/* Content Type */}
          {filterSettings.contentTypeFilterEnabled !== false && (
            <select
              aria-label="Filter by Content Type"
              value={contentType}
              onChange={(e) => setContentType(e.target.value)}
              className="px-3 py-2.5 bg-background border border-border rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary outline-none cursor-pointer"
            >
              <option value="All">All Content Types</option>
              {contentTypes.map((t) => (
                <option key={t.id || t.name} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
          )}

          {/* Language */}
          {filterSettings.languageFilterEnabled !== false && (
            <select
              aria-label="Filter by Language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="px-3 py-2.5 bg-background border border-border rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary outline-none cursor-pointer"
            >
              <option value="All">All Languages</option>
              {languages.map((l) => (
                <option key={l.id || l.name} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>
          )}

          {/* State */}
          {filterSettings.stateFilterEnabled !== false && (
            <select
              aria-label="Filter by State"
              value={state}
              onChange={(e) => {
                setState(e.target.value);
                setDistrict("");
                setCity("");
              }}
              className="px-3 py-2.5 bg-background border border-border rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary outline-none cursor-pointer"
            >
              <option value="">All States (India)</option>
              {activeStates.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          )}

          {/* District */}
          {filterSettings.districtFilterEnabled !== false && (
            <select
              aria-label="Filter by District"
              value={district}
              onChange={(e) => {
                setDistrict(e.target.value);
                setCity("");
              }}
              disabled={!state}
              className="px-3 py-2.5 bg-background border border-border rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary outline-none cursor-pointer disabled:opacity-50"
            >
              <option value="">{state ? "All Districts" : "Select State First"}</option>
              {availableDistricts.map((d) => (
                <option key={d.id} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          )}

          {/* City */}
          {filterSettings.cityFilterEnabled !== false && (
            <select
              aria-label="Filter by City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              disabled={!state}
              className="px-3 py-2.5 bg-background border border-border rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary outline-none cursor-pointer disabled:opacity-50"
            >
              <option value="">{state ? "All Cities" : "Select State First"}</option>
              {availableCities.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          {/* Link Status */}
          {filterSettings.linkStatusFilterEnabled !== false && (
            <select
              aria-label="Filter by Link Status"
              value={linkStatus}
              onChange={(e) => setLinkStatus(e.target.value as any)}
              className="px-3 py-2.5 bg-background border border-border rounded-xl text-xs font-medium focus:ring-2 focus:ring-primary outline-none cursor-pointer"
            >
              <option value="all">All Link Status</option>
              <option value="active">Active Links Only</option>
              <option value="inactive">Inactive Links</option>
            </select>
          )}
        </div>

        {/* Active Filter Chips */}
        {activeCount > 0 && (
          <div className="flex items-center justify-between pt-2 border-t border-border/40 text-xs flex-wrap gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-muted-foreground font-medium">Active Filters:</span>
              {effectiveViewTab !== "all" && (
                <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20 font-semibold inline-flex items-center gap-1 capitalize">
                  <span>Tab: {effectiveViewTab}</span>
                  <button
                    type="button"
                    onClick={() => setViewTab("all")}
                    aria-label="Remove tab filter"
                    className="rounded p-0.5 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {effectivePlatform && (
                <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20 font-semibold inline-flex items-center gap-1">
                  <span>Platform: {effectivePlatform}</span>
                  <button
                    type="button"
                    onClick={() => setPlatform("All")}
                    aria-label={`Remove ${effectivePlatform} platform filter`}
                    className="rounded p-0.5 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {effectiveCategory && (
                <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20 font-semibold inline-flex items-center gap-1">
                  <span>Category: {selectedCategoryName}</span>
                  <button
                    type="button"
                    onClick={() => setCategoryId("")}
                    aria-label={`Remove ${selectedCategoryName} category filter`}
                    className="rounded p-0.5 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {effectiveContentType && (
                <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20 font-semibold inline-flex items-center gap-1">
                  <span>{effectiveContentType}</span>
                  <button
                    type="button"
                    onClick={() => setContentType("All")}
                    aria-label={`Remove ${effectiveContentType} content type filter`}
                    className="rounded p-0.5 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {effectiveLanguage && (
                <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20 font-semibold inline-flex items-center gap-1">
                  <span>{effectiveLanguage}</span>
                  <button
                    type="button"
                    onClick={() => setLanguage("All")}
                    aria-label={`Remove ${effectiveLanguage} language filter`}
                    className="rounded p-0.5 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {effectiveState && (
                <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20 font-semibold inline-flex items-center gap-1">
                  <span>{effectiveState}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setState("");
                      setDistrict("");
                      setCity("");
                    }}
                    aria-label={`Remove ${effectiveState} state filter`}
                    className="rounded p-0.5 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {effectiveDistrict && (
                <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20 font-semibold inline-flex items-center gap-1">
                  <span>{effectiveDistrict}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDistrict("");
                      setCity("");
                    }}
                    aria-label={`Remove ${effectiveDistrict} district filter`}
                    className="rounded p-0.5 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {effectiveCity && (
                <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20 font-semibold inline-flex items-center gap-1">
                  <span>{effectiveCity}</span>
                  <button
                    type="button"
                    onClick={() => setCity("")}
                    aria-label={`Remove ${effectiveCity} city filter`}
                    className="rounded p-0.5 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
              {effectiveLinkStatus && (
                <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20 font-semibold inline-flex items-center gap-1 capitalize">
                  <span>Link: {effectiveLinkStatus}</span>
                  <button
                    type="button"
                    onClick={() => setLinkStatus("all")}
                    aria-label="Remove link status filter"
                    className="rounded p-0.5 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={clearFilters}
              className="text-xs text-muted-foreground hover:text-destructive flex items-center gap-1 font-medium transition-colors ml-auto rounded px-1.5 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> Reset Filters
            </button>
          </div>
        )}
      </div>

      {/* Results Count Header (rendered once above list) */}
      <div className="flex items-center justify-between px-1">
        {loading ? (
          <div className="h-5 w-44 rounded-md skeleton-shimmer" aria-label="Loading result count" />
        ) : (
          <p className="text-sm font-semibold text-muted-foreground tabular-nums">
            {visibleGroups.length < allApprovedGroups.length ? (
              <>
                Showing{" "}
                <span className="text-foreground font-bold">
                  {formatIndianNumber(visibleGroups.length)}
                </span>{" "}
                of{" "}
                <span className="text-foreground font-bold">
                  {formatIndianNumber(allApprovedGroups.length)}
                </span>{" "}
                communities
              </>
            ) : (
              <>
                Showing{" "}
                <span className="text-foreground font-bold">
                  {formatIndianNumber(allApprovedGroups.length)}
                </span>{" "}
                {allApprovedGroups.length === 1 ? "community" : "communities"}
              </>
            )}
          </p>
        )}
      </div>

      {/* Group Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {Array.from({ length: 8 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : allApprovedGroups.length === 0 ? (
        /* Empty State */
        <EmptyState
          icon={<Search className="w-8 h-8" />}
          title="No communities found"
          description="No communities matched your active search terms or filters. Try clearing your filters or exploring another category."
          actionLabel="Reset All Filters"
          onAction={clearFilters}
          className="max-w-lg mx-auto"
        />
      ) : (
        <div className="space-y-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {visibleGroups.map((group, idx) => (
              <GroupCard key={group.id} group={group} delay={idx * 0.04} />
            ))}
          </div>

          {/* Load More Pagination */}
          {hasMore && (
            <div className="flex justify-center pt-4">
              <button
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="px-8 py-3 bg-card hover:bg-muted text-foreground border border-border rounded-2xl text-sm font-bold shadow-sm transition-all flex items-center gap-2"
              >
                Load More Communities ({allApprovedGroups.length - visibleCount} remaining)
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
