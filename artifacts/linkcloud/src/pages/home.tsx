import { useState, useEffect, useMemo, useRef } from "react";
import { Link, useLocation } from "wouter";
import {
  getApprovedGroups,
  getTrendingGroups,
  getFeaturedGroups,
  getLatestGroups,
  logVisitorHit,
  logSearchQuery,
} from "@/lib/firestore";
import { fetchPublicFaqs } from "@/lib/cms-client";
import type { Group, FAQItem } from "@/lib/types";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings, useSubmissionMode } from "@/contexts/SiteSettingsContext";
import { useTaxonomy } from "@/contexts/TaxonomyContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useSiteStats } from "@/hooks/useSiteStats";
import {
  formatCountLabel,
  formatIndianNumber,
  hasHeroSubtitlePlaceholders,
  isLegacyHardcodedSubtitle,
  resolveHeroCopy,
} from "@/lib/format";
import {
  HOME_FEED_CACHE_STORAGE_KEY,
  HOME_FEED_CACHE_TTL_MS,
  hydrateBootstrapGroup,
  readPublicBootstrapSnapshot,
  type BootstrapGroup,
} from "@/lib/public-bootstrap";
import GroupCard from "@/components/group-card";
import SkeletonCard from "@/components/skeleton-card";
import { buildResponsiveCloudinaryImageProps } from "@/lib/cloudinary";
import { PlatformIcon } from "@/components/platform-icon";
import { CategoryIcon } from "@/components/category-icon";
import { getPlatformVisual, getCategoryVisual } from "@/lib/taxonomy-visuals";
import {
  Search,
  Compass,
  Flame,
  Sparkles,
  Clock,
  ChevronDown,
  ChevronRight,
  X,
  Layers,
  HelpCircle,
  Wrench,
  ShieldAlert,
  RefreshCw,
} from "lucide-react";
import { buildHomePageJsonLd, usePageSEO } from "@/lib/page-meta";
import { resolveActiveCanonicalOrigin } from "@/lib/settings-validation";
import { rankActiveCategoriesByGroupCount, slugifySeoSegment } from "@/lib/seo-builder";
import { getSubmissionNavTarget } from "@/lib/submission-availability";
import { getLocalizedFaqContent } from "@/lib/i18n-coverage";


interface StoredHomeFeed {
  featured: BootstrapGroup[];
  popular: BootstrapGroup[];
  latest: BootstrapGroup[];
  faqs: FAQItem[];
  savedAt: number;
}

function readCachedHomeFeed(): StoredHomeFeed | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(HOME_FEED_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof parsed.savedAt === "number" &&
      Date.now() - parsed.savedAt < HOME_FEED_CACHE_TTL_MS &&
      Array.isArray(parsed.latest)
    ) {
      return parsed as StoredHomeFeed;
    }
    return null;
  } catch {
    return null;
  }
}

function serializeGroupForCache(g: Group): BootstrapGroup {
  const created = g.createdAt as any;
  const createdAtMs =
    typeof created?.toMillis === "function"
      ? created.toMillis()
      : typeof created?.seconds === "number"
      ? created.seconds * 1000
      : 0;
  return {
    id: g.id,
    name: g.name,
    ...(g.tagline ? { tagline: g.tagline } : {}),
    description: g.description || "",
    platform: g.platform || "",
    categoryId: g.categoryId || "",
    categoryName: g.categoryName || "",
    ...(g.contentType ? { contentType: g.contentType } : {}),
    language: g.language || "",
    state: g.state || "",
    district: g.district || "",
    city: g.city || "",
    logoUrl: g.logoUrl || "",
    joinUrl: g.joinUrl || "",
    rules: "",
    status: "approved",
    hidden: false,
    linkStatus: g.linkStatus === "inactive" ? "inactive" : "active",
    featured: g.featured === true,
    trending: g.trending === true,
    pinned: g.pinned === true,
    memberCount: Number(g.memberCount ?? 0) || 0,
    joinCount: Number(g.joinCount ?? 0) || 0,
    viewsCount: Number(g.viewsCount ?? 0) || 0,
    reportCount: Number(g.reportCount ?? 0) || 0,
    tags: Array.isArray(g.tags) ? g.tags : [],
    ...(typeof g.minimumAge === "number" ? { minimumAge: g.minimumAge } : {}),
    createdAtMs,
  };
}

function writeCachedHomeFeed(payload: {
  featured: Group[];
  popular: Group[];
  latest: Group[];
  faqs: FAQItem[];
}): void {
  if (typeof window === "undefined") return;
  try {
    const record: StoredHomeFeed = {
      featured: payload.featured.slice(0, 8).map(serializeGroupForCache),
      popular: payload.popular.slice(0, 8).map(serializeGroupForCache),
      latest: payload.latest.slice(0, 12).map(serializeGroupForCache),
      faqs: payload.faqs.slice(0, 30),
      savedAt: Date.now(),
    };
    window.localStorage.setItem(HOME_FEED_CACHE_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota errors
  }
}

function resolveInitialHomeFeed() {
  const bootstrap = readPublicBootstrapSnapshot();
  const cached = readCachedHomeFeed();
  const hasEdgeGroups = Boolean(bootstrap?.hasGroups);
  const hasEdgeFaqs = Boolean(bootstrap?.hasFaqs);

  const featured: Group[] = hasEdgeGroups
    ? (bootstrap?.featured || []).map((g) => hydrateBootstrapGroup<Group>(g))
    : cached
    ? (cached.featured || []).map((g) => hydrateBootstrapGroup<Group>(g))
    : [];
  const popular: Group[] = hasEdgeGroups
    ? (bootstrap?.popular || []).map((g) => hydrateBootstrapGroup<Group>(g))
    : cached
    ? (cached.popular || []).map((g) => hydrateBootstrapGroup<Group>(g))
    : [];
  const latest: Group[] = hasEdgeGroups
    ? (bootstrap?.latest || []).map((g) => hydrateBootstrapGroup<Group>(g))
    : cached
    ? (cached.latest || []).map((g) => hydrateBootstrapGroup<Group>(g))
    : [];
  const faqs: FAQItem[] = hasEdgeFaqs
    ? ((bootstrap?.faqs || []) as unknown as FAQItem[])
    : cached && Array.isArray(cached.faqs)
    ? cached.faqs
    : [];

  return {
    featured,
    popular,
    latest,
    faqs,
    hasEdgeGroups,
    hasEdgeFaqs,
    hasInitialGroups: hasEdgeGroups || Boolean(cached),
  };
}

export default function Home() {
  const { user, isWebmaster } = useAuth();
  const [, setLocation] = useLocation();
  const { activeCategories: categories, categoriesReady, platformsReady } = useTaxonomy();
  const { lang, t, isHi } = useLanguage();
  const siteStats = useSiteStats();

  const initialFeedRef = useRef<ReturnType<typeof resolveInitialHomeFeed> | null>(null);
  if (!initialFeedRef.current) {
    initialFeedRef.current = resolveInitialHomeFeed();
  }

  const [search, setSearch] = useState("");
  const [featured, setFeatured] = useState<Group[]>(() => initialFeedRef.current!.featured);
  const [popular, setPopular] = useState<Group[]>(() => initialFeedRef.current!.popular);
  const [latest, setLatest] = useState<Group[]>(() => initialFeedRef.current!.latest);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(
    () => !initialFeedRef.current!.hasInitialGroups
  );
  const [faqOpen, setFaqOpen] = useState<number | null>(0);

  // Settings from live context & FAQs from edge bootstrap / Firestore
  const { settings, settingsReady } = useSiteSettings();
  const { availability: submissionAvailability } = useSubmissionMode();
  const [faqs, setFaqs] = useState<FAQItem[]>(() => initialFeedRef.current!.faqs);

  const canonicalBase = resolveActiveCanonicalOrigin({
    configuredCanonicalUrl: settings?.canonicalUrl,
    envOrigin:
      (typeof import.meta !== "undefined" ? (import.meta as any).env?.VITE_APP_URL : "") || "",
    runtimeOrigin: typeof window !== "undefined" ? window.location.origin : "",
  });

  const homeJsonLd = useMemo(() => {
    const publishedFaqs =
      settings?.faqSectionEnabled === false
        ? []
        : faqs
            .filter((f) => f.enabled !== false && f.status !== "draft")
            .map((f) => getLocalizedFaqContent(f, lang));
    return buildHomePageJsonLd(canonicalBase, publishedFaqs);
  }, [canonicalBase, settings?.faqSectionEnabled, faqs, lang]);

  usePageSEO({
    title: "Discover & Join Public Communities",
    subtitle: "India's Public Community Directory",
    canonicalPath: "/",
    jsonLd: homeJsonLd,
  });

  // Suggestions for autocomplete search bar
  const [suggestions, setSuggestions] = useState<Group[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  useEffect(() => {
    logVisitorHit();

    const init = initialFeedRef.current!;
    if (init.hasEdgeGroups && init.hasEdgeFaqs) {
      writeCachedHomeFeed({
        featured: init.featured,
        popular: init.popular,
        latest: init.latest,
        faqs: init.faqs,
      });
      return;
    }

    let cancelled = false;
    async function loadInitial() {
      try {
        const [feat, trend, late, faqData] = await Promise.all([
          init.hasEdgeGroups ? Promise.resolve(init.featured) : getFeaturedGroups(),
          init.hasEdgeGroups ? Promise.resolve(init.popular) : getTrendingGroups(),
          init.hasEdgeGroups ? Promise.resolve(init.latest) : getLatestGroups(),
          init.hasEdgeFaqs
            ? Promise.resolve(init.faqs)
            : fetchPublicFaqs().catch((): FAQItem[] => init.faqs),
        ]);
        if (cancelled) return;
        const publishedFaqs = faqData.filter((f) => f.enabled !== false && f.status !== "draft");
        if (!init.hasEdgeGroups) {
          setFeatured(feat);
          setPopular(trend);
          setLatest(late);
        }
        if (!init.hasEdgeFaqs) {
          setFaqs(publishedFaqs);
        }
        writeCachedHomeFeed({
          featured: feat,
          popular: trend,
          latest: late,
          faqs: publishedFaqs,
        });
      } catch (err) {
        console.error(err);
      } finally {
        if (!cancelled) {
          setLoadingInitial(false);
        }
      }
    }
    loadInitial();
    return () => {
      cancelled = true;
    };
  }, []);

  const isSearchEnabled = settings?.searchEnabled !== false;
  const isPublicDirectoryVisible = settings?.publicDirectoryEnabled !== false || isWebmaster;

  // Show only active categories with >= 1 approved group, ranked by real count desc
  const sortedCategories = useMemo(() => {
    return rankActiveCategoriesByGroupCount(categories, [], {
      useCategoryGroupCountFallback: true,
      limit: 12,
    }).map((entry) => ({
      ...entry.category,
      groupCount: entry.groupCount,
    }));
  }, [categories]);

  // Handle instant autocomplete suggestions
  useEffect(() => {
    if (!search.trim() || !isSearchEnabled || !isPublicDirectoryVisible) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const results = await getApprovedGroups({ search });
        setSuggestions(results.slice(0, 5));
        setShowSuggestions(true);
      } catch {
        // ignore
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [search, isSearchEnabled, isPublicDirectoryVisible]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSearchEnabled) return;
    if (search.trim()) {
      logSearchQuery(search.trim());
      setLocation(`/groups?q=${encodeURIComponent(search.trim())}`);
    } else {
      setLocation(settings?.heroButtonLink?.trim() || "/groups");
    }
  };

  // Build dynamic Home stats items (hide 0 metrics; replace 0 joins slot with Verified Communities)
  const visibleStatItems = useMemo(() => {
    const items: Array<{ key: string; value: string; label: string }> = [];
    const approved = siteStats.approvedGroups ?? 0;
    const joins = siteStats.totalJoins ?? 0;

    if (approved > 0) {
      items.push({
        key: "groups",
        value: formatIndianNumber(approved),
        label: t("Active Groups", "सक्रिय ग्रुप"),
      });
    }
    if (siteStats.states > 0) {
      items.push({
        key: "states",
        value: formatIndianNumber(siteStats.states),
        label: t("Indian States & UTs", "राज्य व केंद्रशासित प्रदेश"),
      });
    }
    if (siteStats.platforms > 0) {
      items.push({
        key: "platforms",
        value: formatIndianNumber(siteStats.platforms),
        label: t("Platforms", "प्लेटफॉर्म"),
      });
    }
    if (joins > 0) {
      items.push({
        key: "joins",
        value: formatIndianNumber(joins),
        label: t("Join Clicks", "जॉइन क्लिक"),
      });
    } else if (approved > 0) {
      items.push({
        key: "verified",
        value: formatIndianNumber(approved),
        label: t("Approved Communities", "स्वीकृत कम्युनिटी"),
      });
    }
    return items;
  }, [siteStats.approvedGroups, siteStats.states, siteStats.platforms, siteStats.totalJoins, t]);

  const statsGridColsClass =
    visibleStatItems.length === 1
      ? "grid-cols-1"
      : visibleStatItems.length === 2
      ? "grid-cols-2"
      : visibleStatItems.length === 3
      ? "grid-cols-1 sm:grid-cols-3"
      : "grid-cols-2 sm:grid-cols-4";

  const trimmedHeroSubtitle = (settings?.heroSubtitle || "").trim();
  const subtitleNeedsCounts =
    !trimmedHeroSubtitle ||
    isLegacyHardcodedSubtitle(trimmedHeroSubtitle) ||
    hasHeroSubtitlePlaceholders(trimmedHeroSubtitle);
  const heroSubtitleReady = settingsReady && (!subtitleNeedsCounts || siteStats.countsReady);
  const heroCopy = useMemo(
    () =>
      resolveHeroCopy({
        heroTitle: settings?.heroTitle,
        heroSubtitle: settings?.heroSubtitle,
        siteTagline: settings?.siteTagline,
        stats: siteStats.countsReady
          ? {
              states: siteStats.states,
              categories: siteStats.categories,
              platforms: siteStats.platforms,
            }
          : null,
      }),
    [
      settings?.heroTitle,
      settings?.heroSubtitle,
      settings?.siteTagline,
      siteStats.countsReady,
      siteStats.states,
      siteStats.categories,
      siteStats.platforms,
    ]
  );

  // Maintenance Screen Bypass for Webmaster
  if (settings?.maintenanceMode && !isWebmaster) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center text-center p-6 space-y-6">
        <div className="w-20 h-20 rounded-full bg-amber-500/10 text-amber-500 flex items-center justify-center border border-amber-500/20 shadow-sm">
          <Wrench className="w-10 h-10" />
        </div>
        <div className="max-w-md space-y-2">
          <h1 className="text-3xl font-bold text-foreground">Under Maintenance</h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            {settings?.maintenanceMessage?.trim() ||
              "LinkCloud is currently undergoing scheduled system upgrades and database optimization. We will be back online shortly!"}
          </p>
        </div>
        <div className="pt-4 flex items-center gap-2 text-xs font-sans text-muted-foreground bg-muted/40 px-4 py-2 rounded-xl border border-border">
          <ShieldAlert className="w-4 h-4 text-amber-500" /> Webmaster Bypass Enabled in Header
        </div>
      </div>
    );
  }

  return (
    <div className={`space-y-14 pb-20 ${isHi ? "lc-devanagari" : ""}`}>
      {/* Hero Section */}
      {settings?.heroSectionEnabled !== false && (
        <section className="relative pt-10 sm:pt-12 pb-4 flex flex-col items-center text-center">
          <div
            className="w-full max-w-3xl space-y-5 z-10 px-1 sm:px-4 transition-opacity duration-200"
          >
            {settingsReady ? (
              <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-primary/10 text-primary text-xs sm:text-sm font-semibold tracking-wide border border-primary/20">
                <span aria-hidden="true">🇮🇳</span>
                <span>{heroCopy.badge}</span>
              </span>
            ) : (
              <span
                className="inline-block h-7 w-56 max-w-full rounded-lg skeleton-shimmer"
                aria-label="Loading tagline"
              />
            )}

            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-[1.15] text-foreground [text-wrap:balance]">
              {settingsReady ? (
                heroCopy.headline
              ) : (
                <>
                  <span className="sr-only">{settings?.siteName || "LinkCloud"}</span>
                  <span
                    aria-hidden="true"
                    className="block h-10 sm:h-14 w-4/5 mx-auto rounded-xl skeleton-shimmer"
                  />
                  <span
                    aria-hidden="true"
                    className="block h-10 sm:h-14 w-3/5 mx-auto mt-2 rounded-xl skeleton-shimmer"
                  />
                </>
              )}
            </h1>

            {heroSubtitleReady ? (
              <p className="text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto leading-relaxed">
                {heroCopy.subtitle}
              </p>
            ) : (
              <div
                className="h-6 w-80 max-w-full mx-auto rounded-md skeleton-shimmer"
                aria-label="Loading directory summary"
              />
            )}

            {/* Stacked Search Input + Full-Width Explore Groups Button */}
            {settings?.searchEnabled !== false && (
              <div className="max-w-xl mx-auto w-full pt-2 relative z-40">
                <form onSubmit={handleSearchSubmit} className="flex flex-col gap-3 w-full">
                  <div className="relative w-full">
                    <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onFocus={() => search.trim() && setShowSuggestions(true)}
                      placeholder={
                        isHi
                          ? "ग्रुप, शहर या विषय खोजें..."
                          : settings?.searchPlaceholder?.trim() || "Search communities"
                      }
                      aria-label={t("Search communities", "कम्युनिटी खोजें")}
                      className="w-full h-12 pl-12 pr-10 bg-card border border-border rounded-xl text-sm sm:text-base text-foreground placeholder:text-muted-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-ring transition-colors"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearch("");
                          setShowSuggestions(false);
                        }}
                        aria-label={t("Clear search", "खोज साफ़ करें")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-lg inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}

                    {/* Instant Suggestions Dropdown */}
                    {showSuggestions && suggestions.length > 0 && (
                      <div
                        className="absolute top-full left-0 right-0 mt-2 bg-card border border-border rounded-xl shadow-lg overflow-hidden text-left z-50 divide-y divide-border transition-opacity duration-150"
                      >
                        <div className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wider bg-muted/40">
                          {t("Top Live Matches", "सबसे अच्छे परिणाम")}
                        </div>
                        {suggestions.map((g) => (
                          <Link
                            key={g.id}
                            href={`/groups/${g.id}`}
                            onClick={() => setShowSuggestions(false)}
                            className="flex items-center gap-3 p-3.5 hover:bg-muted/60 transition-colors group"
                          >
                            {g.logoUrl ? (
                              <img
                                {...buildResponsiveCloudinaryImageProps(g.logoUrl, 36, 36, { sizes: "36px" })}
                                alt={g.name}
                                loading="lazy"
                                decoding="async"
                                className="w-9 h-9 rounded-xl object-cover border border-border flex-shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-xl bg-muted border border-border flex items-center justify-center flex-shrink-0">
                                <PlatformIcon platform={g.platform} className="w-4 h-4" />
                              </div>
                            )}
                            <div className="flex-1 min-w-0">
                              <p className="font-semibold text-sm text-foreground group-hover:text-primary truncate">
                                {g.name}
                              </p>
                              <p className="text-xs text-muted-foreground truncate">
                                {g.platform} • {g.categoryName}
                              </p>
                            </div>
                            <span className="text-xs font-semibold px-2.5 py-1 rounded-md bg-muted text-muted-foreground group-hover:bg-primary/10 group-hover:text-primary shrink-0">
                              {t("Join", "जुड़ें")}
                            </span>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    className="w-full h-12 px-6 bg-primary text-primary-foreground font-semibold rounded-xl text-sm shadow-sm hover:bg-primary/90 transition-colors flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>
                      {isHi
                        ? "सभी ग्रुप देखें"
                        : settings?.heroButtonText || "Explore Groups"}
                    </span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </form>
              </div>
            )}

            {settings?.searchEnabled === false && isPublicDirectoryVisible && (
              <div className="max-w-xl mx-auto w-full pt-2">
                <Link
                  href={
                    settings?.heroButtonLink?.trim() === "/submit"
                      ? getSubmissionNavTarget(
                          submissionAvailability,
                          Boolean(user),
                          Boolean(isWebmaster)
                        )
                      : settings?.heroButtonLink?.trim() || "/groups"
                  }
                  className="w-full h-12 px-6 bg-primary text-primary-foreground font-semibold rounded-xl text-sm shadow-sm hover:bg-primary/90 transition-colors inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>{settings?.heroButtonText || "Explore Groups"}</span>
                  <ChevronRight className="w-4 h-4" />
                </Link>
              </div>
            )}
          </div>
        </section>
      )}

      {!isPublicDirectoryVisible && (
        <section className="max-w-2xl mx-auto p-8 rounded-2xl bg-card border border-amber-500/30 text-center space-y-3 shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto border border-amber-500/20">
            <Compass className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-foreground">Public Directory Temporarily Paused</h2>
          <p className="text-sm text-muted-foreground">
            Community browsing is currently paused by the webmaster. Please check back later.
          </p>
        </section>
      )}

      {/* Featured Groups Section */}
      {isPublicDirectoryVisible && settings?.featuredGroupsEnabled !== false && (loadingInitial || featured.length > 0) && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-500/20 shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-bold tracking-tight text-foreground">Featured Communities</h2>
                <p className="text-xs text-muted-foreground">Featured community listings reviewed by our team</p>
              </div>
            </div>
            <Link
              href={settings?.filterSettings?.featuredFilterEnabled !== false ? "/groups?featured=true" : "/groups"}
              rel={settings?.filterSettings?.featuredFilterEnabled !== false ? "nofollow" : undefined}
              className="text-xs sm:text-sm font-semibold text-primary hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>View all</span>
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {loadingInitial
              ? Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={`feat-skel-${i}`} />)
              : featured.map((g, idx) => <GroupCard key={g.id} group={g} delay={idx * 0.04} />)}
          </div>
        </section>
      )}

      {/* Supported Platforms Grid */}
      {isPublicDirectoryVisible &&
        settings?.popularPlatformsEnabled !== false &&
        (!platformsReady || siteStats.enabledPlatforms.length > 0) && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
            <div className="min-w-0">
              <h2 className="text-xl font-bold tracking-tight flex items-center gap-2 text-foreground">
                <Layers className="w-5 h-5 text-primary shrink-0" />
                <span>Supported Platforms</span>
              </h2>
              <p className="text-xs text-muted-foreground">Browse active communities across messaging networks</p>
            </div>
            <Link
              href="/groups"
              className="text-xs sm:text-sm font-semibold text-primary hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>View all</span>
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>

          {!platformsReady && siteStats.enabledPlatforms.length === 0 ? (
            <div
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-3"
              aria-label="Loading supported platforms"
            >
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={`plat-skel-${i}`} className="min-h-[96px] rounded-xl skeleton-shimmer" />
              ))}
            </div>
          ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-3">
            {siteStats.enabledPlatforms.map((p) => {
              const pVisual = getPlatformVisual(p.name, p.themeColor, p.icon);
              const isPlatformFilterEnabled = settings?.filterSettings?.platformFilterEnabled !== false;
              const platSlug = slugifySeoSegment((p as any).slug || p.name || p.id);
              const targetHref =
                isPlatformFilterEnabled && platSlug
                  ? `/platform/${encodeURIComponent(platSlug)}`
                  : "/groups";

              return (
                <Link
                  key={p.id || p.name}
                  href={targetHref}
                  className="min-h-[96px] h-full p-3.5 bg-card border border-border hover:border-primary/50 hover:shadow-sm rounded-xl transition-colors flex flex-col items-center justify-center text-center gap-2 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center border shrink-0"
                    style={{ backgroundColor: pVisual.bgColor, borderColor: pVisual.borderColor }}
                  >
                    <PlatformIcon platform={p.name} color={p.themeColor} icon={p.icon} className="w-5 h-5" style={pVisual.iconStyle} />
                  </div>
                  <span className="text-xs font-semibold truncate max-w-full text-foreground">{p.name.split(" ")[0]}</span>
                </Link>
              );
            })}
          </div>
          )}
        </section>
      )}

      {/* Popular Categories Grid */}
      {isPublicDirectoryVisible &&
        settings?.popularCategoriesEnabled !== false &&
        (!categoriesReady || sortedCategories.length > 0) && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
            <div className="min-w-0">
              <h2 className="text-xl font-bold tracking-tight flex items-center gap-2 text-foreground">
                <Compass className="w-5 h-5 text-primary shrink-0" />
                <span>Categories with Active Groups</span>
              </h2>
              <p className="text-xs text-muted-foreground">Ranked by approved community count</p>
            </div>
            <Link
              href="/groups"
              className="text-xs sm:text-sm font-semibold text-primary hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>View all</span>
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>

          {!categoriesReady && sortedCategories.length === 0 ? (
            <div
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3"
              aria-label="Loading categories"
            >
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={`cat-skel-${i}`} className="h-[62px] rounded-xl skeleton-shimmer" />
              ))}
            </div>
          ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
            {sortedCategories.slice(0, 12).map((c) => {
              const cVisual = getCategoryVisual(c.name, c.themeColor, c.icon);
              const isCategoryFilterEnabled = settings?.filterSettings?.categoryFilterEnabled !== false;
              const catSlug = slugifySeoSegment(c.slug || c.name || c.id);
              const targetHref =
                isCategoryFilterEnabled && catSlug
                  ? `/category/${encodeURIComponent(catSlug)}`
                  : "/groups";

              return (
                <Link
                  key={c.id}
                  href={targetHref}
                  className="p-3.5 bg-card border border-border hover:border-primary/50 hover:shadow-sm rounded-xl transition-colors flex items-center gap-3 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border"
                    style={{ backgroundColor: cVisual.bgColor, borderColor: cVisual.borderColor, color: cVisual.color }}
                  >
                    <CategoryIcon icon={c.icon} name={c.name} color={c.themeColor} className="w-5 h-5" style={{ color: cVisual.color }} />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-xs text-foreground truncate group-hover:text-primary transition-colors">
                      {c.name}
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {formatCountLabel(c.groupCount ?? 0, "group")}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
          )}
        </section>
      )}

      {/* Popular & Trending Section */}
      {isPublicDirectoryVisible && settings?.popularGroupsEnabled !== false && (loadingInitial || popular.length > 0) && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center border border-rose-500/20 shrink-0">
                <Flame className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-bold tracking-tight text-foreground">Trending &amp; Popular Groups</h2>
                <p className="text-xs text-muted-foreground">Highest join activity across the directory</p>
              </div>
            </div>
            <Link
              href={settings?.filterSettings?.popularFilterEnabled !== false ? "/groups?sort=popular" : "/groups"}
              rel={settings?.filterSettings?.popularFilterEnabled !== false ? "nofollow" : undefined}
              className="text-xs sm:text-sm font-semibold text-primary hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>View all</span>
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {loadingInitial
              ? Array.from({ length: 8 }).map((_, i) => <SkeletonCard key={`pop-skel-${i}`} />)
              : popular.slice(0, 8).map((g, idx) => (
                  <GroupCard key={g.id} group={g} delay={idx * 0.04} />
                ))}
          </div>
        </section>
      )}

      {/* Latest Submissions */}
      {isPublicDirectoryVisible && settings?.latestGroupsEnabled !== false && (loadingInitial || latest.length > 0) && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center border border-primary/20 shrink-0">
                <Clock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-bold tracking-tight text-foreground">Recently Added Communities</h2>
                <p className="text-xs text-muted-foreground">Recently approved links added to the directory</p>
              </div>
            </div>
            <Link
              href={settings?.filterSettings?.newestFilterEnabled !== false ? "/groups?sort=latest" : "/groups"}
              rel={settings?.filterSettings?.newestFilterEnabled !== false ? "nofollow" : undefined}
              className="text-xs sm:text-sm font-semibold text-primary hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>View all</span>
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {loadingInitial
              ? Array.from({ length: 8 }).map((_, i) => <SkeletonCard key={`lat-skel-${i}`} />)
              : latest.slice(0, 8).map((g, idx) => (
                  <GroupCard key={g.id} group={g} delay={idx * 0.04} />
                ))}
          </div>
        </section>
      )}

      {/* Live Directory Statistics Counter */}
      {isPublicDirectoryVisible &&
        settings?.statisticsSectionEnabled !== false &&
        (siteStats.loading || Boolean(siteStats.error) || visibleStatItems.length > 0) && (
          <section className="bg-card border border-border rounded-2xl p-6 sm:p-8 shadow-sm">
            {siteStats.loading ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 text-center" aria-label="Loading live statistics">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="space-y-2 flex flex-col items-center">
                    <div className="h-9 w-20 rounded-md skeleton-shimmer" />
                    <div className="h-3 w-28 rounded skeleton-shimmer" />
                  </div>
                ))}
              </div>
            ) : siteStats.error ? (
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 text-center py-2">
                <span className="text-2xl font-bold text-foreground tabular-nums">—</span>
                <span className="text-xs text-muted-foreground">{siteStats.error}</span>
                <button
                  type="button"
                  onClick={siteStats.retry}
                  className="h-10 px-4 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-primary inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              </div>
            ) : (
              <div className={`grid ${statsGridColsClass} gap-6 text-center`}>
                {visibleStatItems.map((item) => (
                  <div key={item.key} className="space-y-1">
                    <p className="text-3xl sm:text-4xl font-bold text-foreground tabular-nums tracking-tight">
                      {item.value}
                    </p>
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      {item.label}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

      {/* Dynamic FAQ Accordion */}
      {settings?.faqSectionEnabled !== false && faqs.length > 0 && (
        <section className={`max-w-3xl mx-auto space-y-6 ${isHi ? "lc-devanagari" : ""}`}>
          <div className="text-center space-y-2">
            <h2 className="text-2xl font-bold tracking-tight flex items-center justify-center gap-2 text-foreground">
              <HelpCircle className="w-6 h-6 text-primary" />{" "}
              {t("Frequently Asked Questions", "अक्सर पूछे जाने वाले सवाल")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t(
                `Everything you need to know about ${settings?.siteName || "LinkCloud"}`,
                `${settings?.siteName || "LinkCloud"} के बारे में जरूरी जानकारी`
              )}
            </p>
          </div>

          <div className="space-y-3">
            {faqs.filter((f) => f.enabled !== false && f.status !== "draft").map((faq, idx) => {
              const loc = getLocalizedFaqContent(faq, lang);
              const isOpen = faqOpen === idx;
              const panelId = `faq-panel-${faq.id || idx}`;
              const triggerId = `faq-trigger-${faq.id || idx}`;
              return (
                <div
                  key={faq.id}
                  className="bg-card border border-border rounded-xl overflow-hidden shadow-sm"
                >
                  <button
                    id={triggerId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setFaqOpen(isOpen ? null : idx)}
                    className="w-full min-h-[48px] p-4 text-left font-semibold text-sm flex items-center justify-between gap-4 text-foreground hover:text-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span>{loc.question}</span>
                    <ChevronDown className={`w-4 h-4 shrink-0 transition-transform duration-200 text-muted-foreground ${isOpen ? "rotate-180 text-primary" : ""}`} />
                  </button>
                  {isOpen && (
                    <div
                      id={panelId}
                      role="region"
                      aria-labelledby={triggerId}
                      className="px-4 pb-4 pt-2 text-xs text-muted-foreground leading-relaxed border-t border-border"
                    >
                      {loc.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
