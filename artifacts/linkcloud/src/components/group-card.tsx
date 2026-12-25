import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  Users,
  ExternalLink,
  BadgeCheck,
  Pin,
  Share2,
  Copy,
  Check,
  Info,
  Globe,
  Radio,
  CheckCircle2,
  XCircle,
  Eye,
  ShieldAlert,
} from "lucide-react";
import type { Group } from "@/lib/types";
import { incrementJoinCount } from "@/lib/firestore";
import { buildResponsiveCloudinaryImageProps } from "@/lib/cloudinary";
import { PlatformIcon } from "@/components/platform-icon";
import { CategoryIcon } from "@/components/category-icon";
import { getPlatformVisual, getCategoryVisual } from "@/lib/taxonomy-visuals";
import ReportModal from "@/components/report-modal";
import { GroupLocationLine } from "@/components/group-location-line";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { isSafePublicUrl, resolveActiveCanonicalOrigin } from "@/lib/settings-validation";
import { formatCountLabel } from "@/lib/format";
import { toast } from "sonner";

interface GroupCardProps {
  group: Group;
  delay?: number;
}

export default function GroupCard({ group, delay: _delay = 0 }: GroupCardProps) {
  const [, setLocation] = useLocation();
  const { settings } = useSiteSettings();
  const [imageError, setImageError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const reportEnabled = settings?.reportSystemEnabled !== false;

  const isLinkActive = group.linkStatus?.toLowerCase() !== "inactive";
  const platVisual = getPlatformVisual(group.platform);
  const catVisual = getCategoryVisual(group.categoryName);

  const handleJoin = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isLinkActive) {
      toast.error("Invite Link Currently Unavailable.");
      return;
    }
    if (!group.joinUrl?.trim() || !isSafePublicUrl(group.joinUrl, false)) {
      toast.error("Invite link is invalid or unsafe.");
      return;
    }
    incrementJoinCount(group.id).catch(() => {
      // ignore telemetry error
    });
    window.open(group.joinUrl, "_blank", "noopener,noreferrer");
  };

  const handleCopyLink = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    navigator.clipboard.writeText(group.joinUrl);
    setCopied(true);
    toast.success("Community invite link copied to clipboard!");
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const canonicalBase = resolveActiveCanonicalOrigin({
      configuredCanonicalUrl: settings?.canonicalUrl,
      envOrigin: (typeof import.meta !== "undefined" ? (import.meta as any).env?.VITE_APP_URL : "") || "",
      runtimeOrigin: typeof window !== "undefined" ? window.location.origin : "",
    });
    const pageUrl = `${canonicalBase}/groups/${group.id}`;
    if (navigator.share) {
      navigator.share({
        title: group.name,
        text: `Check out ${group.name} on LinkCloud!`,
        url: pageUrl,
      }).catch(() => {});
    } else {
      navigator.clipboard.writeText(pageUrl);
      toast.success("Group page URL copied to clipboard!");
    }
  };

  const handleReport = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setReportOpen(true);
  };

  return (
    <>
      <div className="h-full transition-transform duration-200 hover:-translate-y-0.5">
        <div
          onClick={() => setLocation(`/groups/${group.id}`)}
          className="group relative h-full flex flex-col rounded-2xl border border-border bg-card overflow-hidden hover:border-primary/50 transition-colors shadow-sm hover:shadow-md cursor-pointer"
        >
          <div className="p-4 sm:p-5 flex-1 flex flex-col gap-3">
            {/* Header row: logo + wrapping badges */}
            <div className="flex items-start justify-between gap-3">
              <div className="relative w-14 h-14 rounded-2xl overflow-hidden bg-muted flex-shrink-0 flex items-center justify-center border border-border shadow-sm">
                {!imageError && group.logoUrl ? (
                  <img
                    {...buildResponsiveCloudinaryImageProps(group.logoUrl, 56, 56, { sizes: "56px" })}
                    alt={group.name}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                    onError={() => setImageError(true)}
                  />
                ) : (
                  <PlatformIcon
                    platform={group.platform}
                    className="w-7 h-7"
                    style={platVisual.iconStyle}
                  />
                )}
                {/* Platform badge icon overlay */}
                <div className="absolute -bottom-1 -right-1 w-5 h-5 bg-card rounded-full flex items-center justify-center shadow-sm border border-border">
                  <PlatformIcon
                    platform={group.platform}
                    className="w-3 h-3"
                    style={platVisual.iconStyle}
                  />
                </div>
              </div>

              <div className="flex flex-wrap justify-end items-start gap-1.5 min-w-0">
                {group.pinned && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded-md border border-primary/20 whitespace-nowrap">
                    <Pin className="w-3 h-3" /> Pinned
                  </span>
                )}
                {group.featured && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-md border border-amber-500/20 whitespace-nowrap">
                    <BadgeCheck className="w-3 h-3" /> Featured
                  </span>
                )}
                <span
                  style={catVisual.badgeStyle}
                  className="text-xs font-semibold px-2 py-0.5 rounded-md border max-w-full inline-flex items-center gap-1"
                >
                  <CategoryIcon name={group.categoryName} className="w-3 h-3 shrink-0" style={catVisual.iconStyle} />
                  <span className="truncate">{group.categoryName}</span>
                </span>
              </div>
            </div>

            {/* Group Name (line-clamp-2), Tagline & Location */}
            <div>
              <h3 className="text-base font-bold text-foreground leading-snug line-clamp-2 group-hover:text-primary transition-colors">
                <Link
                  href={`/groups/${group.id}`}
                  onClick={(e) => e.stopPropagation()}
                  className="hover:underline focus-visible:outline-none focus-visible:underline"
                >
                  {group.name}
                </Link>
              </h3>
              {group.tagline && (
                <p className="text-xs font-medium text-muted-foreground mt-1 line-clamp-1">
                  {group.tagline}
                </p>
              )}
              <GroupLocationLine
                location={{ city: group.city, district: group.district, state: group.state }}
              />
            </div>

            {/* Badges row: Content Type, Language, Active Status (wrap cleanly) */}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border inline-flex items-center gap-1">
                <Radio className="w-3 h-3 shrink-0" />
                <span>{group.contentType || "Public Community"}</span>
              </span>

              {group.language && (
                <span className="text-xs font-medium px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border inline-flex items-center gap-1">
                  <Globe className="w-3 h-3 shrink-0" />
                  <span>{group.language}</span>
                </span>
              )}

              {isLinkActive ? (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  <span>Active Link</span>
                </span>
              ) : (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-destructive/10 text-destructive border border-destructive/20 inline-flex items-center gap-1">
                  <XCircle className="w-3 h-3 shrink-0" />
                  <span>Inactive</span>
                </span>
              )}
            </div>

            {/* Description */}
            <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed flex-1">
              {group.description}
            </p>

            {/* Tags preview: first 3 tags + +n */}
            {group.tags && group.tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {group.tags.slice(0, 3).map((tag, idx) => (
                  <span
                    key={idx}
                    className="text-xs bg-primary/10 text-primary font-medium px-2 py-0.5 rounded-md"
                  >
                    #{tag}
                  </span>
                ))}
                {group.tags.length > 3 && (
                  <span className="text-xs text-muted-foreground font-semibold px-1 tabular-nums">
                    +{group.tags.length - 3}
                  </span>
                )}
              </div>
            )}

            {/* Join and View stats (en-IN tabular-nums + singular/plural) */}
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground font-medium pt-2 border-t border-border tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-primary shrink-0" />
                <span>{formatCountLabel(group.joinCount ?? 0, "join")}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-primary shrink-0" />
                <span>{formatCountLabel(group.viewsCount ?? 0, "view")}</span>
              </span>
            </div>
          </div>

          {/* Action Button Bar: full-width Join (h-11) + icon buttons (h-11 w-11) on one row */}
          <div className="px-3 pb-3 pt-2.5 border-t border-border bg-muted/30 flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleJoin}
              disabled={!isLinkActive}
              className={`flex-1 min-w-0 h-11 px-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                isLinkActive
                  ? "bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer"
                  : "bg-muted text-muted-foreground cursor-not-allowed opacity-60"
              }`}
              title={isLinkActive ? "Join Group" : "Invite Link Currently Unavailable."}
            >
              <span>Join</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </button>

            <Link
              href={`/groups/${group.id}`}
              onClick={(e) => e.stopPropagation()}
              className="h-11 w-11 shrink-0 bg-card hover:bg-muted text-muted-foreground hover:text-foreground border border-border rounded-xl transition-colors inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title="View Details"
              aria-label={`View details for ${group.name}`}
            >
              <Info className="w-4 h-4" />
            </Link>

            <button
              type="button"
              onClick={handleCopyLink}
              className="h-11 w-11 shrink-0 bg-card hover:bg-muted text-muted-foreground hover:text-foreground border border-border rounded-xl transition-colors inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title="Copy Invite Link"
              aria-label={`Copy invite link for ${group.name}`}
            >
              {copied ? <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="h-11 w-11 shrink-0 bg-card hover:bg-muted text-muted-foreground hover:text-foreground border border-border rounded-xl transition-colors inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title="Share Group"
              aria-label={`Share ${group.name}`}
            >
              <Share2 className="w-4 h-4" />
            </button>

            {reportEnabled && (
              <button
                type="button"
                onClick={handleReport}
                className="h-11 w-11 shrink-0 bg-card hover:bg-destructive/10 text-muted-foreground hover:text-destructive border border-border rounded-xl transition-colors inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title="Report Group"
                aria-label={`Report ${group.name}`}
              >
                <ShieldAlert className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Report Modal */}
      {reportEnabled && (
        <ReportModal
          isOpen={reportOpen}
          onClose={() => setReportOpen(false)}
          groupId={group.id}
          groupName={group.name}
        />
      )}
    </>
  );
}
