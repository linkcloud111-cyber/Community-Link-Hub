import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "wouter";
import { Compass, Layers, MapPin, ShieldAlert, ArrowRight } from "lucide-react";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { useTaxonomy } from "@/contexts/TaxonomyContext";
import { useLocation as useAppLocation } from "@/contexts/LocationContext";
import { useAuth } from "@/contexts/AuthContext";
import { getApprovedGroups } from "@/lib/firestore";
import { DEFAULT_FILTER_SETTINGS } from "@/lib/default-site-settings";
import {
  MIN_INDEXABLE_GROUPS,
  buildLocationDisabledSets,
  groupMatchesCategory,
  groupMatchesDistrict,
  groupMatchesPlatform,
  groupMatchesState,
  isApprovedPublicActiveGroup,
  isTaxonomyLandingIndexable,
  rankActiveCategoriesByGroupCount,
  slugifySeoSegment,
} from "@/lib/seo-builder";
import { resolveActiveCanonicalOrigin } from "@/lib/settings-validation";
import {
  buildCollectionPageJsonLd,
  normalizeMetaDescription,
  usePageSEO,
} from "@/lib/page-meta";
import type { Group } from "@/lib/types";
import GroupCard from "@/components/group-card";
import SkeletonCard from "@/components/skeleton-card";
import { PageBreadcrumb } from "@/components/page-breadcrumb";
import { EmptyState } from "@/components/empty-state";

export type DirectoryLandingKind = "category" | "platform" | "state" | "district";

const PAGE_SIZE = 12;

export default function DirectoryLanding({ kind }: { kind: DirectoryLandingKind }) {
  const { slug: rawSlug } = useParams<{ slug: string }>();
  const normalizedSlug = useMemo(() => {
    try {
      return decodeURIComponent(rawSlug || "").trim();
    } catch {
      return (rawSlug || "").trim();
    }
  }, [rawSlug]);

  const { settings } = useSiteSettings();
  const { isWebmaster } = useAuth();
  const { categories, platforms, activeCategories, activePlatforms } = useTaxonomy();
  const { states, districts, cities } = useAppLocation();

  const [allApproved, setAllApproved] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const filterSettings = useMemo(
    () => ({
      ...DEFAULT_FILTER_SETTINGS,
      ...(settings?.filterSettings || {}),
    }),
    [settings?.filterSettings]
  );

  const canonicalBase = resolveActiveCanonicalOrigin({
    configuredCanonicalUrl: settings?.canonicalUrl,
    envOrigin:
      (typeof import.meta !== "undefined" ? (import.meta as any).env?.VITE_APP_URL : "") || "",
    runtimeOrigin: typeof window !== "undefined" ? window.location.origin : "",
  });

  const targetLower = normalizedSlug.toLowerCase();
  const targetSlug = slugifySeoSegment(normalizedSlug);

  const matchedEntity = useMemo(() => {
    if (!targetLower) return null;
    if (kind === "category") {
      return (
        categories.find(
          (c) =>
            (c.slug || "").toLowerCase() === targetLower ||
            c.id.toLowerCase() === targetLower ||
            slugifySeoSegment(c.name) === targetSlug
        ) || null
      );
    }
    if (kind === "platform") {
      return (
        platforms.find(
          (p) =>
            (p.slug || "").toLowerCase() === targetLower ||
            p.id.toLowerCase() === targetLower ||
            slugifySeoSegment(p.name) === targetSlug
        ) || null
      );
    }
    if (kind === "state") {
      return (
        states.find(
          (s) =>
            (s.slug || "").toLowerCase() === targetLower ||
            s.id.toLowerCase() === targetLower ||
            slugifySeoSegment(s.name) === targetSlug
        ) || null
      );
    }
    return (
      districts.find(
        (d) =>
          (d.slug || "").toLowerCase() === targetLower ||
          d.id.toLowerCase() === targetLower ||
          slugifySeoSegment(d.name) === targetSlug
      ) || null
    );
  }, [kind, targetLower, targetSlug, categories, platforms, states, districts]);

  const filterEnabledForKind = useMemo(() => {
    if (kind === "category") return filterSettings.categoryFilterEnabled !== false;
    if (kind === "platform") return filterSettings.platformFilterEnabled !== false;
    if (kind === "state") return filterSettings.stateFilterEnabled !== false;
    return filterSettings.districtFilterEnabled !== false;
  }, [kind, filterSettings]);

  const entityEnabled = useMemo(() => {
    if (!matchedEntity) return false;
    if (matchedEntity.enabled === false || matchedEntity.status === "disabled") return false;
    if (kind === "district") {
      const distStateName = String((matchedEntity as any).stateName || "").trim().toLowerCase();
      if (distStateName) {
        const parentState = states.find((s) => s.name.trim().toLowerCase() === distStateName);
        if (parentState && (parentState.enabled === false || parentState.status === "disabled")) {
          return false;
        }
      }
    }
    return true;
  }, [matchedEntity, kind, states]);

  const directoryEnabled = settings?.publicDirectoryEnabled !== false;
  const isDirectoryBlocked = !directoryEnabled && !isWebmaster;
  const isUnavailable = isDirectoryBlocked || !matchedEntity || !entityEnabled || !filterEnabledForKind;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getApprovedGroups()
      .then((res) => {
        if (!cancelled) {
          setAllApproved(res);
          setVisibleCount(PAGE_SIZE);
        }
      })
      .catch((err) => {
        console.error("Failed loading groups for landing page:", err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, normalizedSlug]);

  const disabledSets = useMemo(
    () => buildLocationDisabledSets({ states, districts, cities }),
    [states, districts, cities]
  );

  const matchingGroups = useMemo(() => {
    if (!matchedEntity || !entityEnabled || !filterEnabledForKind) return [];
    return allApproved.filter((g) => {
      if (
        !isApprovedPublicActiveGroup(
          g,
          disabledSets.disabledStateSet,
          disabledSets.disabledDistrictSet,
          disabledSets.disabledCitySet
        )
      ) {
        return false;
      }
      if (kind === "category") return groupMatchesCategory(g, matchedEntity);
      if (kind === "platform") return groupMatchesPlatform(g, matchedEntity);
      if (kind === "state") return groupMatchesState(g, matchedEntity);
      return groupMatchesDistrict(g, matchedEntity);
    });
  }, [allApproved, matchedEntity, entityEnabled, filterEnabledForKind, disabledSets, kind]);

  const resolvedSlug =
    (matchedEntity as any)?.slug ||
    slugifySeoSegment(matchedEntity?.name || normalizedSlug) ||
    normalizedSlug;
  const canonicalPath = matchedEntity ? `/${kind}/${encodeURIComponent(resolvedSlug)}` : `/${kind}/${encodeURIComponent(normalizedSlug)}`;

  const entityLabel = useMemo(() => {
    if (!matchedEntity) return normalizedSlug;
    if (kind === "district") {
      const stateName = String((matchedEntity as any).stateName || "").trim();
      return stateName ? `${matchedEntity.name}, ${stateName}` : matchedEntity.name;
    }
    return matchedEntity.name;
  }, [matchedEntity, kind, normalizedSlug]);

  const indexable =
    !isUnavailable &&
    !loading &&
    isTaxonomyLandingIndexable({
      approvedActiveGroupCount: matchingGroups.length,
      filterEnabled: filterEnabledForKind,
      directoryEnabled,
      entityEnabled,
    });

  const pageTitle = isUnavailable
    ? "Collection Not Found"
    : kind === "category"
    ? `${entityLabel} Groups & Communities`
    : kind === "platform"
    ? `${entityLabel} Communities & Groups`
    : `${entityLabel} Regional Communities & Groups`;

  const siteName = settings?.siteName?.trim() || "LinkCloud";
  const pageDescription = isUnavailable
    ? "The requested directory collection is unavailable or disabled."
    : normalizeMetaDescription(
        `Explore moderated ${entityLabel} communities and public invite links across India on ${siteName}.`,
        155
      );

  const landingJsonLd = useMemo(() => {
    if (!indexable) return undefined;
    return buildCollectionPageJsonLd({
      canonicalBase,
      pagePath: canonicalPath,
      pageName: pageTitle,
      description: pageDescription,
      breadcrumbs: [
        { name: "Home", path: "/" },
        { name: "Communities", path: "/groups" },
        { name: entityLabel, path: canonicalPath },
      ],
      items: matchingGroups,
    });
  }, [indexable, canonicalBase, canonicalPath, entityLabel, matchingGroups, pageTitle, pageDescription]);

  usePageSEO({
    title: pageTitle,
    description: pageDescription,
    canonicalPath: isUnavailable ? "/groups" : canonicalPath,
    noIndex: !indexable,
    noFollow: isUnavailable,
    jsonLd: landingJsonLd,
  });

  if (isUnavailable) {
    return (
      <div className="max-w-xl mx-auto py-20 px-4 text-center space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto border border-amber-500/20">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground">
          Collection Not Found
        </h1>
        <p className="text-sm text-muted-foreground">
          This directory collection could not be found or is currently disabled.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Link
            href="/groups"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition"
          >
            <Compass className="w-4 h-4" />
            <span>Explore Communities</span>
          </Link>
        </div>
      </div>
    );
  }

  const fullFilterUrl =
    kind === "category"
      ? `/groups?category=${encodeURIComponent(matchedEntity!.id)}`
      : kind === "platform"
      ? `/groups?platform=${encodeURIComponent(matchedEntity!.name)}`
      : kind === "state"
      ? `/groups?state=${encodeURIComponent(matchedEntity!.name)}`
      : `/groups?state=${encodeURIComponent(
          String((matchedEntity as any).stateName || "")
        )}&district=${encodeURIComponent(matchedEntity!.name)}`;

  const visibleGroups = matchingGroups.slice(0, visibleCount);
  const hasMore = visibleCount < matchingGroups.length;
  const KindIcon = kind === "platform" ? Layers : kind === "category" ? Compass : MapPin;

  return (
    <div className="space-y-8 pb-20">
      <PageBreadcrumb
        items={[
          { label: "Communities", href: "/groups" },
          { label: entityLabel },
        ]}
      />

      <header className="space-y-3 border-b border-border pb-6">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-primary/10 text-primary text-xs font-semibold border border-primary/20">
          <KindIcon className="w-3.5 h-3.5" />
          <span className="capitalize">{kind} Directory</span>
        </div>
        <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
          {pageTitle}
        </h1>
        <p className="text-sm sm:text-base text-muted-foreground max-w-3xl leading-relaxed">
          {pageDescription}
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
          <Link
            href={fullFilterUrl}
            rel="nofollow"
            className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
          >
            <span>Refine with all filters</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          {!loading && matchingGroups.length > 0 && matchingGroups.length < MIN_INDEXABLE_GROUPS && (
            <span className="text-muted-foreground">
              · {matchingGroups.length} active {matchingGroups.length === 1 ? "community" : "communities"} listed
            </span>
          )}
        </div>
      </header>

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <SkeletonCard key={`landing-skel-${i}`} />
          ))}
        </div>
      ) : visibleGroups.length === 0 ? (
        <EmptyState
          title={`No active ${entityLabel} groups yet`}
          description="No approved public communities are listed under this filter right now. Try exploring other active categories or platforms."
          actionLabel="Browse All Communities"
          actionHref="/groups"
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {visibleGroups.map((group, idx) => (
              <GroupCard key={group.id} group={group} delay={idx * 0.03} />
            ))}
          </div>

          {hasMore && (
            <div className="flex justify-center pt-4">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="px-6 py-2.5 rounded-xl bg-card border border-border hover:border-primary/50 text-sm font-semibold text-foreground transition cursor-pointer"
              >
                Load More Communities
              </button>
            </div>
          )}
        </>
      )}

      {/* Clean internal navigation to categories with approved active groups */}
      {(() => {
        const rankedRelatedCategories = rankActiveCategoriesByGroupCount(
          activeCategories,
          allApproved,
          {
            disabledStateSet: disabledSets.disabledStateSet,
            disabledDistrictSet: disabledSets.disabledDistrictSet,
            disabledCitySet: disabledSets.disabledCitySet,
            limit: 10,
          }
        );
        const visiblePlatforms = activePlatforms.filter((plat) =>
          allApproved.some(
            (g) =>
              isApprovedPublicActiveGroup(
                g,
                disabledSets.disabledStateSet,
                disabledSets.disabledDistrictSet,
                disabledSets.disabledCitySet
              ) && groupMatchesPlatform(g, plat)
          )
        );
        if (rankedRelatedCategories.length === 0 && visiblePlatforms.length === 0) {
          return null;
        }
        return (
          <section className="pt-6 border-t border-border space-y-4">
            <h2 className="text-base font-bold text-foreground">
              {kind === "category"
                ? "Other Categories with Active Groups"
                : "Categories & Platforms with Active Groups"}
            </h2>
            <div className="flex flex-wrap gap-2">
              {rankedRelatedCategories.map(({ category: cat }) => {
                const catSlug = slugifySeoSegment(cat.slug || cat.name || cat.id);
                if (!catSlug) return null;
                return (
                  <Link
                    key={cat.id}
                    href={`/category/${encodeURIComponent(catSlug)}`}
                    className="px-3 py-1.5 rounded-lg bg-card border border-border hover:border-primary/40 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {cat.name}
                  </Link>
                );
              })}
              {visiblePlatforms.slice(0, 5).map((plat) => {
                const platSlug = slugifySeoSegment(plat.slug || plat.name || plat.id);
                if (!platSlug) return null;
                return (
                  <Link
                    key={plat.id}
                    href={`/platform/${encodeURIComponent(platSlug)}`}
                    className="px-3 py-1.5 rounded-lg bg-card border border-border hover:border-primary/40 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {plat.name}
                  </Link>
                );
              })}
            </div>
          </section>
        );
      })()}
    </div>
  );
}
