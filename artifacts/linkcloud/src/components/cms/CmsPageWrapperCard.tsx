import { Edit2, Eye, FileText } from "lucide-react";
import type { CmsPageAdminOverview, CmsPageSlug } from "@/lib/types";
import { CMS_PAGE_LABELS } from "@/lib/cms-schema";
import {
  AdminActionButton,
  AdminBadge,
  AdminCard,
  AdminCardTitle,
  type AdminBadgeVariant,
} from "@/components/admin/AdminConsoleUI";

interface CmsPageWrapperCardProps {
  title: string;
  helper: string;
  slugs: CmsPageSlug[];
  pages: CmsPageAdminOverview[];
  loading?: boolean;
  onEditPage: (overview: CmsPageAdminOverview) => void;
  onPreviewPage: (overview: CmsPageAdminOverview) => void;
}

const WRAPPER_NOTES: Partial<Record<CmsPageSlug, string>> = {
  faq: "Public page intro, heading, and SEO metadata shown above your live FAQ list.",
  contact: "Introductory text and SEO metadata shown above the live Contact form.",
  complaint: "Introductory guidance and SEO metadata shown above the live Grievance Desk form.",
};

export default function CmsPageWrapperCard({
  title,
  helper,
  slugs,
  pages,
  loading = false,
  onEditPage,
  onPreviewPage,
}: CmsPageWrapperCardProps) {
  const matched = slugs
    .map((slug) => pages.find((p) => p.slug === slug))
    .filter((p): p is CmsPageAdminOverview => Boolean(p));

  return (
    <AdminCard className="space-y-4">
      <AdminCardTitle icon={FileText} title={title} helper={helper} className="mb-0" />

      {loading ? (
        <p className="text-xs text-muted-foreground py-2">Loading page details...</p>
      ) : matched.length === 0 ? (
        <p className="text-xs text-muted-foreground py-2">
          No CMS wrapper records loaded yet. Refresh settings to check availability.
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {matched.map((pg) => {
            const doc = pg.published || pg.draft;
            const isDisabled = doc?.enabled === false;
            const badge: { label: string; variant: AdminBadgeVariant } = isDisabled
              ? { label: "Disabled", variant: "danger" }
              : pg.hasPublished
              ? { label: "Published", variant: "success" }
              : pg.hasDraft
              ? { label: "Draft", variant: "warning" }
              : { label: "Not Created", variant: "danger" };
            const hasHindi = Boolean(
              (pg.draft?.blocksHi && pg.draft.blocksHi.length > 0) ||
                (pg.published?.blocksHi && pg.published.blocksHi.length > 0)
            );
            return (
              <div
                key={pg.slug}
                className="p-4 rounded-xl border border-border bg-muted/15 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">
                        {CMS_PAGE_LABELS[pg.slug]}
                      </p>
                      <p className="text-[11px] font-mono text-muted-foreground">
                        {pg.route} · {hasHindi ? "EN + HI" : "EN only"}
                      </p>
                    </div>
                    <AdminBadge variant={badge.variant} className="shrink-0">
                      {badge.label}
                    </AdminBadge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {WRAPPER_NOTES[pg.slug] || "Edit page intro content and SEO settings."}
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                  <AdminActionButton
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={Eye}
                    onClick={() => onPreviewPage(pg)}
                    className="min-h-[44px] sm:min-h-[34px] flex-1 sm:flex-initial justify-center"
                  >
                    Preview
                  </AdminActionButton>
                  <AdminActionButton
                    type="button"
                    variant="primary"
                    size="sm"
                    icon={Edit2}
                    onClick={() => onEditPage(pg)}
                    className="min-h-[44px] sm:min-h-[34px] flex-1 sm:flex-initial justify-center"
                  >
                    Edit Page
                  </AdminActionButton>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </AdminCard>
  );
}
