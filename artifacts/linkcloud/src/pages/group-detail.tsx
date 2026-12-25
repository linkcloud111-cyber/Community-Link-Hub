import { useState, useEffect } from "react";
import { useParams, Link } from "wouter";
import {
  fetchGroupDetailByRole,
  getRelatedGroups,
  incrementJoinCount,
  incrementViewCount,
  addFavorite,
  removeFavorite,
  isFavorited,
  getUserProfile,
  checkIsAccountDeleted,
  type GroupOwnershipMetadata,
} from "@/lib/firestore";
import type { Group } from "@/lib/types";
import { buildResponsiveCloudinaryImageProps } from "@/lib/cloudinary";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { useTaxonomy } from "@/contexts/TaxonomyContext";
import { useLocation as useAppLocation } from "@/contexts/LocationContext";
import { formatPublicGroupLocation } from "@/lib/location-utils";
import { isSafePublicUrl, resolveActiveCanonicalOrigin } from "@/lib/settings-validation";
import {
  resolvePersonFromMaps,
  type DeletedPersonRecordLike,
  type PersonRecordLike,
} from "@/lib/person-resolver";
import {
  Loader2,
  ShieldAlert,
  ExternalLink,
  Users,
  ArrowLeft,
  Hash,
  ShieldCheck,
  BadgeCheck,
  Pin,
  Heart,
  Share2,
  Globe,
  Copy,
  Eye,
  Calendar,
  Clock,
  Radio,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Lock,
  Phone,
} from "lucide-react";
import GroupCard from "@/components/group-card";
import { GroupLocationLine } from "@/components/group-location-line";
import ReportModal from "@/components/report-modal";
import { PlatformBadge, CategoryBadge, ContentTypeBadge, LanguageBadge } from "@/components/taxonomy-badge";
import { PageBreadcrumb } from "@/components/page-breadcrumb";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  buildGroupDetailJsonLd,
  normalizeMetaDescription,
  usePageSEO,
} from "@/lib/page-meta";
import { slugifySeoSegment } from "@/lib/seo-builder";
import { formatIndianNumber } from "@/lib/format";
import { formatIndianMobileDisplay } from "@/lib/utils";

export default function GroupDetail() {
  const { id } = useParams();
  const { user, profile, isWebmaster } = useAuth();
  const { settings } = useSiteSettings();
  const { activeCategories } = useTaxonomy();
  const { isStateEnabled, isDistrictEnabled, isCityEnabled } = useAppLocation();

  const [group, setGroup] = useState<Group | null>(null);
  const [related, setRelated] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [reportOpen, setReportOpen] = useState(false);
  const [favorited, setFavorited] = useState(false);
  const [favLoading, setFavLoading] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [viewerRole, setViewerRole] = useState<"public" | "owner" | "webmaster">("public");
  const [ownershipDetails, setOwnershipDetails] = useState<GroupOwnershipMetadata | null>(null);
  const [usersByUid, setUsersByUid] = useState<Map<string, PersonRecordLike>>(() => new Map());
  const [deletedByUid, setDeletedByUid] = useState<Map<string, DeletedPersonRecordLike>>(() => new Map());

  const canonicalBase = resolveActiveCanonicalOrigin({
    configuredCanonicalUrl: settings?.canonicalUrl,
    envOrigin: (typeof import.meta !== "undefined" ? (import.meta as any).env?.VITE_APP_URL : "") || "",
    runtimeOrigin: typeof window !== "undefined" ? window.location.origin : "",
  });

  const isMissingOrRestrictedGroup = accessDenied || (!loading && !group);
  const isUnindexableGroup =
    isMissingOrRestrictedGroup ||
    (group ? group.status !== "approved" || Boolean(group.hidden) : false);

  const groupUrl = group ? `${canonicalBase}/groups/${group.id}` : `${canonicalBase}/groups`;
  const visibleSeoState = group
    ? formatPublicGroupLocation(
        { state: group.state },
        settings,
        { isStateEnabled, isDistrictEnabled, isCityEnabled }
      )
    : "";

  const matchedCategoryForSeo = activeCategories.find(
    (c) =>
      c.id === group?.categoryId ||
      c.name.toLowerCase() === (group?.categoryName || "").toLowerCase()
  );
  const categorySlugForSeo = slugifySeoSegment(
    matchedCategoryForSeo?.slug ||
      matchedCategoryForSeo?.name ||
      group?.categoryName ||
      group?.categoryId ||
      ""
  );
  const siteNameForSchema = settings?.siteName?.trim() || "LinkCloud";

  usePageSEO({
    title: group ? `${group.name} - Join ${group.platform}` : isMissingOrRestrictedGroup ? "Community Not Found" : "Community Group Details",
    subtitle: group
      ? visibleSeoState
        ? `${group.categoryName || "Community"} in ${visibleSeoState}`
        : group.categoryName || "Community Listing"
      : undefined,
    description: group?.description
      ? normalizeMetaDescription(group.description, 155)
      : "Join verified Indian communities and groups on LinkCloud.",
    canonicalPath: group ? `/groups/${group.id}` : id ? `/groups/${id}` : "/groups",
    ogImage: group?.logoUrl || undefined,
    ogType: "website",
    noIndex: isUnindexableGroup,
    jsonLd:
      group && !isUnindexableGroup
        ? buildGroupDetailJsonLd({
            canonicalBase,
            siteName: siteNameForSchema,
            group: {
              id: group.id,
              name: group.name,
              platform: group.platform,
              categoryName: group.categoryName,
              categorySlug: categorySlugForSeo,
              description: group.description,
              logoUrl: group.logoUrl,
              createdAt: group.createdAt,
              updatedAt: group.updatedAt,
            },
          })
        : undefined,
  });

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadData() {
      if (!id) return;
      setLoading(true);
      setAccessDenied(false);
      setLoadError(null);
      setOwnershipDetails(null);
      setViewerRole("public");
      try {
        const isWebmasterHint = Boolean(isWebmaster || profile?.role === "webmaster");
        const result = await fetchGroupDetailByRole(id, {
          isWebmasterHint,
          currentUid: user?.uid || null,
          signal: controller.signal,
        });
        if (cancelled) return;

        if (result.restricted) {
          setAccessDenied(true);
          setGroup(null);
          setLoading(false);
          return;
        }
        const data = result.group;
        if (!data) {
          setGroup(null);
          setLoading(false);
          return;
        }

        const isApprovedPublic = data.status === "approved" && !data.hidden;
        const directoryPaused = settings?.publicDirectoryEnabled === false;
        const canView =
          (isApprovedPublic && !directoryPaused) ||
          result.isOwner ||
          result.viewerRole === "webmaster";

        if (!canView) {
          setAccessDenied(true);
          setGroup(null);
          setLoading(false);
          return;
        }

        setGroup(data);
        setViewerRole(result.viewerRole);
        const nextOwnership = result.viewerRole === "webmaster" ? result.ownership || null : null;
        setOwnershipDetails(nextOwnership);
        if (
          result.viewerRole === "webmaster" &&
          nextOwnership?.submittedBy &&
          nextOwnership.submitterType !== "visitor"
        ) {
          const targetUid = nextOwnership.submittedBy.trim();
          getUserProfile(targetUid)
            .then(async (liveProf) => {
              if (cancelled) return;
              const nextUsers = new Map<string, PersonRecordLike>();
              if (liveProf) {
                nextUsers.set(targetUid, liveProf);
                setUsersByUid(nextUsers);
              }
              if (!liveProf || String(liveProf.status || "").toLowerCase() === "deleted") {
                const delInfo = await checkIsAccountDeleted(undefined, undefined, targetUid).catch(() => null);
                if (cancelled) return;
                const nextDel = new Map<string, DeletedPersonRecordLike>();
                nextDel.set(targetUid, { reason: delInfo?.reason || (liveProf as any)?.deletionReason || "" });
                setDeletedByUid(nextDel);
              }
            })
            .catch(() => {});
        }

        // Increment view count in Firestore (preventing fake view inflation via session storage)
        if (isApprovedPublic) {
          incrementViewCount(id);
        }

        const [rel, fav] = await Promise.all([
          getRelatedGroups(data, 4),
          user ? isFavorited(user.uid, id) : Promise.resolve(false),
        ]);
        if (cancelled) return;
        setRelated(rel);
        setFavorited(fav);
      } catch (err: any) {
        if (cancelled || err?.name === "AbortError") return;
        console.error("Error loading group details:", err);
        setLoadError("Unable to load community details right now. Please try again.");
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    loadData();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [id, user, profile, settings?.publicDirectoryEnabled, isWebmaster, retryTick]);

  const isLinkActive = group?.linkStatus?.toLowerCase() !== "inactive";

  const handleJoin = () => {
    if (!group) return;
    if (!isLinkActive) {
      toast.error("This invite link is currently unavailable.");
      return;
    }
    if (!group.joinUrl?.trim() || !isSafePublicUrl(group.joinUrl, false)) {
      toast.error("This invite link is invalid or unsafe.");
      return;
    }
    setGroup((prev) => (prev ? { ...prev, joinCount: (prev.joinCount ?? 0) + 1 } : null));
    incrementJoinCount(group.id).catch(() => {
      // ignore telemetry error
    });
    window.open(group.joinUrl, "_blank", "noopener,noreferrer");
  };

  const handleCopyInviteLink = () => {
    if (!group) return;
    navigator.clipboard.writeText(group.joinUrl);
    toast.success("Invite link copied to clipboard!");
  };

  const handleFavorite = async () => {
    if (settings?.favoritesEnabled === false) {
      toast.error("Favorites are currently disabled by the webmaster.");
      return;
    }
    if (!user) {
      toast.error("Sign in to save favorites");
      return;
    }
    if (!group) return;
    setFavLoading(true);
    try {
      if (favorited) {
        await removeFavorite(user.uid, group.id);
        setFavorited(false);
        toast.success("Removed from favorites");
      } else {
        await addFavorite(user.uid, group.id);
        setFavorited(true);
        toast.success("Added to favorites");
      }
    } catch {
      toast.error("Failed to update favorites");
    } finally {
      setFavLoading(false);
    }
  };

  const handleShare = () => {
    const url = groupUrl;
    if (navigator.share) {
      navigator.share({ title: group?.name, url }).catch(() => {});
    } else {
      navigator.clipboard.writeText(url).then(() => toast.success("Page link copied!"));
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-10 h-10 animate-spin text-primary" />
      </div>
    );
  }

  if (accessDenied) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center space-y-4 max-w-md mx-auto p-8 bg-card border border-border rounded-3xl shadow-sm">
        <div className="w-16 h-16 bg-destructive/10 rounded-2xl flex items-center justify-center text-destructive">
          <Lock className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold">Access Restricted</h1>
        <p className="text-sm text-muted-foreground">
          This community is pending review, hidden, or unavailable. Only the Webmaster and the submitter can view unapproved groups.
        </p>
        <Link
          href="/groups"
          className="px-6 py-2.5 bg-primary text-primary-foreground text-sm font-bold rounded-xl hover:bg-primary/90 transition-colors"
        >
          Explore Approved Communities
        </Link>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center space-y-4 max-w-md mx-auto p-8 bg-card border border-border rounded-3xl shadow-sm">
        <div className="w-16 h-16 bg-destructive/10 rounded-2xl flex items-center justify-center text-destructive">
          <AlertTriangle className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="text-sm text-muted-foreground">{loadError}</p>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setRetryTick((t) => t + 1)}
            className="px-6 py-2.5 bg-primary text-primary-foreground text-sm font-bold rounded-xl hover:bg-primary/90 transition-colors"
          >
            Try Again
          </button>
          <Link
            href="/groups"
            className="px-5 py-2.5 bg-muted text-foreground text-sm font-semibold rounded-xl hover:bg-muted/80 transition-colors"
          >
            Browse Communities
          </Link>
        </div>
      </div>
    );
  }

  if (!group) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center space-y-4">
        <div className="w-20 h-20 bg-muted rounded-full flex items-center justify-center">
          <ShieldAlert className="w-10 h-10 text-muted-foreground" />
        </div>
        <h1 className="text-2xl font-bold">Community Not Found</h1>
        <p className="text-muted-foreground">
          The requested community does not exist or has been removed.
        </p>
        <Link
          href="/groups"
          className="px-6 py-2 bg-primary text-primary-foreground text-sm font-bold rounded-xl hover:bg-primary/90 transition-colors"
        >
          Browse Communities
        </Link>
      </div>
    );
  }

  const isVerifiedWebmaster = Boolean(
    viewerRole === "webmaster" && (isWebmaster || profile?.role === "webmaster")
  );

  const createdDateStr = group.createdAt?.toDate
    ? group.createdAt.toDate().toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "Recently";

  const updatedDateStr = group.updatedAt?.toDate
    ? group.updatedAt.toDate().toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "Recently";

  const matchedCategory = activeCategories.find(
    (c) =>
      c.id === group.categoryId ||
      c.name.toLowerCase() === (group.categoryName || "").toLowerCase()
  );
  const categoryKey = slugifySeoSegment(
    matchedCategory?.slug || matchedCategory?.name || group.categoryName || group.categoryId || ""
  );

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-20">
      {/* Breadcrumb Navigation */}
      <PageBreadcrumb
        items={[
          { label: "Directory", href: "/groups" },
          ...(group.categoryName && categoryKey
            ? [
                {
                  label: group.categoryName,
                  href: `/category/${encodeURIComponent(categoryKey)}`,
                },
              ]
            : []),
          { label: group.name },
        ]}
      />

      {/* Main Container */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="grid grid-cols-1 lg:grid-cols-3 gap-8"
      >
        {/* Main Details */}
        <div className="lg:col-span-2 space-y-8">
          {/* Header Card */}
          <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row gap-6 items-start">
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-3xl overflow-hidden bg-muted border-2 border-border/80 shadow-md flex-shrink-0 flex items-center justify-center">
                {group.logoUrl ? (
                  <img
                    {...buildResponsiveCloudinaryImageProps(group.logoUrl, 112, 112, { sizes: "(min-width: 640px) 112px, 96px" })}
                    alt={group.name}
                    fetchPriority="high"
                    decoding="async"
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = "none";
                    }}
                  />
                ) : (
                  <span className="text-4xl font-bold text-muted-foreground uppercase">
                    {group.name.substring(0, 2)}
                  </span>
                )}
              </div>

              <div className="flex-1 space-y-3 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
                    {group.name}
                  </h1>
                  {group.featured && (
                    <BadgeCheck className="w-6 h-6 text-amber-500 flex-shrink-0" />
                  )}
                </div>

                {group.tagline && (
                  <p className="text-sm sm:text-base font-medium text-muted-foreground leading-snug">
                    {group.tagline}
                  </p>
                )}

                {/* Badges row */}
                <div className="flex flex-wrap gap-2">
                  <PlatformBadge name={group.platform} size="md" />
                  <CategoryBadge name={group.categoryName} size="md" />
                  {group.contentType && <ContentTypeBadge name={group.contentType} size="md" />}
                  {group.language && <LanguageBadge name={group.language} size="md" />}
                </div>

                {/* Link status indicator */}
                <div className="flex items-center gap-2 pt-1">
                  {isLinkActive ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 text-xs font-bold uppercase tracking-wider">
                      <CheckCircle2 className="w-4 h-4" /> Invite Link Active
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-destructive/10 text-destructive text-xs font-bold uppercase tracking-wider">
                      <XCircle className="w-4 h-4" /> Invite Link Inactive
                    </span>
                  )}

                  {group.minimumAge && (
                    <span className="text-xs text-muted-foreground bg-muted px-2.5 py-1 rounded-full font-medium">
                      Min Age: {group.minimumAge}
                    </span>
                  )}
                </div>

                <GroupLocationLine
                  location={{ city: group.city, district: group.district, state: group.state }}
                  className="flex items-center gap-1.5 text-xs sm:text-sm text-muted-foreground pt-1"
                  iconClassName="w-4 h-4 flex-shrink-0 text-primary"
                />
              </div>
            </div>

            {/* Inactive Banner */}
            {!isLinkActive && (
              <div className="p-4 bg-destructive/10 border border-destructive/20 rounded-2xl flex items-center gap-3 text-destructive text-xs sm:text-sm">
                <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                <span>
                  <strong>This invite link is currently unavailable.</strong> The group admin may have reset or invalidated the link.
                </span>
              </div>
            )}
          </div>

          {/* Description */}
          <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 shadow-sm space-y-3">
            <h2 className="text-lg font-bold">Community Description</h2>
            <p className="text-muted-foreground whitespace-pre-wrap leading-relaxed text-sm sm:text-base">
              {group.description}
            </p>
          </div>

          {/* Rules */}
          {group.rules && (
            <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 shadow-sm space-y-3">
              <h2 className="text-lg font-bold flex items-center gap-2 text-destructive">
                <ShieldCheck className="w-5 h-5" /> Rules & Guidelines
              </h2>
              <p className="text-muted-foreground whitespace-pre-wrap text-sm leading-relaxed">
                {group.rules}
              </p>
            </div>
          )}

          {/* Webmaster-only Submission & Ownership Details */}
          {isVerifiedWebmaster && (
            <div className="bg-card border border-primary/20 bg-primary/5 rounded-3xl p-6 sm:p-8 shadow-sm space-y-4">
              <h2 className="text-base font-bold text-foreground flex items-center justify-between gap-2">
                <span>Submission &amp; Ownership Details</span>
                <span className="text-xs px-2.5 py-1 rounded-full font-bold bg-primary/10 text-primary uppercase tracking-wide shrink-0">
                  Webmaster Access
                </span>
              </h2>
              {(() => {
                const resolvedOwner = resolvePersonFromMaps({
                  uid: ownershipDetails?.submittedBy,
                  isVisitor: ownershipDetails?.submitterType === "visitor" || !ownershipDetails?.submittedBy,
                  fallbackName: ownershipDetails?.submittedByName,
                  fallbackEmail: ownershipDetails?.submittedByEmail,
                  usersByUid,
                  deletedByUid,
                  viewerIsWebmaster: true,
                });
                return (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                {(ownershipDetails?.submittedByName || ownershipDetails?.submittedBy) && (
                  <div className="p-3 bg-background/80 rounded-2xl space-y-1 border border-border/50">
                    <p className="text-muted-foreground font-medium">Submitted By Name</p>
                    <p className="font-bold text-foreground">
                      {resolvedOwner.label}
                      {resolvedOwner.status === "deleted" && resolvedOwner.deletedReason && (
                        <span className="block text-[11px] font-normal text-muted-foreground mt-0.5">
                          Reason: {resolvedOwner.deletedReason}
                        </span>
                      )}
                    </p>
                  </div>
                )}
                {resolvedOwner.email && (
                  <div className="p-3 bg-background/80 rounded-2xl space-y-1 border border-border/50">
                    <p className="text-muted-foreground font-medium">Submitter Email</p>
                    <p className="font-bold text-foreground">{resolvedOwner.email}</p>
                  </div>
                )}
                {ownershipDetails?.submittedBy && (
                  <div className="p-3 bg-background/80 rounded-2xl space-y-1 border border-border/50">
                    <p className="text-muted-foreground font-medium">Submitter UID</p>
                    <p className="font-bold text-foreground font-mono text-[11px] truncate">{ownershipDetails.submittedBy}</p>
                  </div>
                )}
                {group.id && (
                  <div className="p-3 bg-background/80 rounded-2xl space-y-1 border border-border/50">
                    <p className="text-muted-foreground font-medium">Firestore Document ID</p>
                    <p className="font-bold text-foreground font-mono text-[11px] truncate">{group.id}</p>
                  </div>
                )}
              </div>
                );
              })()}
            </div>
          )}

          {/* Tags */}
          {group.tags?.length > 0 && (
            <div className="space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                <Hash className="w-4 h-4" /> Community Tags
              </h2>
              <div className="flex flex-wrap gap-2">
                {group.tags.map((tag, i) => (
                  <span
                    key={i}
                    className="px-3 py-1 rounded-xl bg-card border border-border text-foreground text-xs font-semibold"
                  >
                    #{tag.trim()}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          <div className="bg-card border border-border/80 rounded-3xl p-6 shadow-xl lg:sticky lg:top-24 space-y-5">
            {/* Primary Action Button */}
            <button
              type="button"
              onClick={handleJoin}
              disabled={!isLinkActive}
              className={`w-full py-4 text-base font-bold rounded-2xl transition-all shadow-lg flex items-center justify-center gap-2 ${
                isLinkActive
                  ? "bg-primary text-primary-foreground hover:bg-primary/90 hover:scale-[1.02] shadow-primary/25"
                  : "bg-muted text-muted-foreground cursor-not-allowed opacity-60"
              }`}
            >
              {isLinkActive ? (
                <>Join Community <ExternalLink className="w-5 h-5" /></>
              ) : (
                "Link Unavailable"
              )}
            </button>

            {/* Secondary Action Buttons */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopyInviteLink}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold border border-border hover:bg-muted text-foreground transition-colors"
              >
                <Copy className="w-3.5 h-3.5" /> Copy Invite
              </button>

              <button
                type="button"
                onClick={handleShare}
                className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-semibold border border-border hover:bg-muted text-foreground transition-colors"
              >
                <Share2 className="w-3.5 h-3.5" /> Share
              </button>
            </div>

            {settings?.favoritesEnabled !== false && (
              <button
                type="button"
                onClick={handleFavorite}
                disabled={favLoading}
                className={`w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs font-semibold transition-colors border cursor-pointer ${
                  favorited
                    ? "bg-red-500/10 border-red-500/30 text-red-500"
                    : "border-border hover:bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                <Heart className={`w-4 h-4 ${favorited ? "fill-current" : ""}`} />
                {favorited ? "Saved to Favorites" : "Save to Favorites"}
              </button>
            )}

            {/* Quick Stats */}
            <div className="grid grid-cols-2 gap-3 pt-4 border-t border-border">
              <div className="text-center p-3 bg-muted/30 rounded-2xl">
                <p className="text-xs text-muted-foreground flex items-center justify-center gap-1 mb-0.5">
                  <Users className="w-3.5 h-3.5 text-primary" /> {(group.joinCount ?? 0) === 1 ? "Join" : "Joins"}
                </p>
                <p className="text-xl font-bold tabular-nums">
                  {formatIndianNumber(group.joinCount ?? 0)}
                </p>
              </div>

              <div className="text-center p-3 bg-muted/30 rounded-2xl">
                <p className="text-xs text-muted-foreground flex items-center justify-center gap-1 mb-0.5">
                  <Eye className="w-3.5 h-3.5 text-blue-500" /> {(group.viewsCount ?? 0) === 1 ? "View" : "Views"}
                </p>
                <p className="text-xl font-bold tabular-nums">
                  {formatIndianNumber(group.viewsCount ?? 0)}
                </p>
              </div>
            </div>

            {group.publicContactPhone && (
              <div className="p-3.5 bg-muted/30 border border-border/60 rounded-2xl flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-muted-foreground">Verified Organizer Contact</p>
                  <a
                    href={`tel:${group.publicContactPhone}`}
                    className="text-sm font-bold text-foreground hover:text-primary transition-colors tabular-nums"
                  >
                    {formatIndianMobileDisplay(group.publicContactPhone)}
                  </a>
                </div>
                <Phone className="w-4 h-4 text-primary flex-shrink-0" />
              </div>
            )}

            {/* Report Button (Open to anyone) */}
            {settings?.reportSystemEnabled !== false && (
              <button
                type="button"
                onClick={() => setReportOpen(true)}
                className="w-full py-2.5 bg-muted hover:bg-destructive/10 text-muted-foreground hover:text-destructive text-xs font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldAlert className="w-4 h-4" /> Report Group / Broken Link
              </button>
            )}
          </div>
        </div>
      </motion.div>

      {/* Related Groups */}
      {related.length > 0 && (
        <div className="pt-10 border-t border-border space-y-6">
          <div>
            <h2 className="text-2xl font-bold">Related {group.platform} Communities</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Discover similar groups you might be interested in</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {related.map((g, i) => (
              <GroupCard key={g.id} group={g} delay={i * 0.08} />
            ))}
          </div>
        </div>
      )}

      {/* Report Modal */}
      {settings?.reportSystemEnabled !== false && (
        <ReportModal
          isOpen={reportOpen}
          onClose={() => setReportOpen(false)}
          groupId={group.id}
          groupName={group.name}
        />
      )}
    </div>
  );
}
