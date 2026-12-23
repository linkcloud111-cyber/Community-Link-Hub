import { useMemo, useState } from "react";
import { Link } from "wouter";
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  FileText,
  Globe,
  ListTree,
  Loader2,
  MessageSquare,
  Printer,
  ShieldAlert,
} from "lucide-react";
import type { CmsPageSlug } from "@/lib/types";
import { usePublishedCmsPage } from "@/lib/cms-client";
import { buildBreadcrumbJsonLd, usePageSEO } from "@/lib/page-meta";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { resolveActiveCanonicalOrigin } from "@/lib/settings-validation";
import {
  isInternalDraftEditorialNoticeBlock,
  isInternalDraftEditorialSubtitle,
} from "@/lib/cms-schema";
import { PageBreadcrumb } from "@/components/page-breadcrumb";
import CmsBlockRenderer from "@/components/cms/CmsBlockRenderer";

interface PublishedCmsPageViewProps {
  slug: CmsPageSlug;
  badgeLabel: string;
  badgeTone?: "primary" | "destructive" | "amber";
  defaultTitle: string;
  defaultSubtitle: string;
  defaultDescription: string;
  canonicalPath: string;
  unavailableTitle?: string;
  unavailableMessage?: string;
  footerAction?: {
    href: string;
    label: string;
  };
}

const RELATED_LEGAL_LINKS: Array<{ slug: CmsPageSlug; href: string; label: string }> = [
  { slug: "privacy", href: "/privacy", label: "Privacy Policy" },
  { slug: "terms", href: "/terms", label: "Terms & Conditions" },
  { slug: "dmca", href: "/dmca", label: "Copyright & DMCA" },
  { slug: "disclaimer", href: "/disclaimer", label: "Legal Disclaimer" },
];

function formatCmsDate(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function PublishedCmsPageView({
  slug,
  badgeLabel,
  badgeTone = "primary",
  defaultTitle,
  defaultSubtitle,
  defaultDescription,
  canonicalPath,
  unavailableTitle = "Page Pending Review",
  unavailableMessage = "This page is currently unpublished or undergoing Webmaster review. Please check back soon or contact our support desk if you need assistance.",
  footerAction,
}: PublishedCmsPageViewProps) {
  const { page, published, disabled, loading } = usePublishedCmsPage(slug);
  const { settings } = useSiteSettings();
  const [lang, setLang] = useState<"en" | "hi">("en");
  const canonicalBase = resolveActiveCanonicalOrigin({
    configuredCanonicalUrl: settings?.canonicalUrl,
    envOrigin:
      (typeof import.meta !== "undefined" ? (import.meta as any).env?.VITE_APP_URL : "") || "",
    runtimeOrigin: typeof window !== "undefined" ? window.location.origin : "",
  });
  const isNoIndex = published && page ? Boolean(page.seo?.noIndex) : true;
  const breadcrumbJsonLd =
    published && page && !isNoIndex
      ? buildBreadcrumbJsonLd(canonicalBase, [
          { name: "Home", path: "/" },
          { name: page.title || defaultTitle, path: canonicalPath },
        ])
      : undefined;

  usePageSEO({
    title: published && page ? page.seo?.seoTitle || page.title : defaultTitle,
    subtitle: published && page ? page.subtitle || defaultSubtitle : defaultSubtitle,
    description:
      published && page
        ? page.seo?.seoDescription || page.description || defaultDescription
        : defaultDescription,
    keywords: published && page ? page.seo?.seoKeywords : undefined,
    canonicalPath,
    canonicalUrl: published && page ? page.seo?.canonicalUrl : undefined,
    ogTitle: published && page ? page.seo?.ogTitle : undefined,
    ogDescription: published && page ? page.seo?.ogDescription : undefined,
    ogImage: published && page ? page.seo?.ogImage : undefined,
    noIndex: isNoIndex,
    jsonLd: breadcrumbJsonLd,
  });

  const hasHindi = Boolean(page && Array.isArray(page.blocksHi) && page.blocksHi.length > 0);
  const rawBlocks =
    page && lang === "hi" && hasHindi && page.blocksHi ? page.blocksHi : page?.blocks || [];
  const activeBlocks = useMemo(
    () => rawBlocks.filter((b) => !isInternalDraftEditorialNoticeBlock(b)),
    [rawBlocks]
  );
  const activeTitle =
    page && lang === "hi" && hasHindi && page.titleHi ? page.titleHi : page?.title || defaultTitle;
  const rawSubtitle =
    page && lang === "hi" && hasHindi && page.subtitleHi ? page.subtitleHi : page?.subtitle;
  const activeSubtitle = isInternalDraftEditorialSubtitle(rawSubtitle) ? undefined : rawSubtitle;
  const activeDescription =
    page && lang === "hi" && hasHindi && page.descriptionHi
      ? page.descriptionHi
      : page?.description;

  const tocItems = useMemo(() => {
    const seen = new Set<string>();
    const items: Array<{ id: string; label: string }> = [];
    activeBlocks.forEach((block, index) => {
      if (block.type === "notice" || block.type === "faq_item") return;
      const key = String(block.id || `cms_block_${index}`).trim();
      const rawLabel =
        block.type === "heading" ? block.text || block.heading || "" : block.heading || "";
      const label = rawLabel.trim();
      if (!key || !label || seen.has(key)) return;
      seen.add(key);
      items.push({ id: key, label });
    });
    return items;
  }, [activeBlocks]);

  const badgeClass =
    badgeTone === "destructive"
      ? "bg-destructive/10 text-destructive"
      : badgeTone === "amber"
      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
      : "bg-primary/10 text-primary";

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto py-16 flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="w-7 h-7 animate-spin text-primary" />
        <p className="text-xs font-medium">Loading {defaultTitle}...</p>
      </div>
    );
  }

  if (!published || !page) {
    return (
      <div className="max-w-3xl mx-auto space-y-6 pb-20">
        <PageBreadcrumb items={[{ label: defaultTitle }]} />
        <div className="space-y-3">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold uppercase tracking-wider ${badgeClass}`}
          >
            <FileText className="w-3.5 h-3.5" /> {badgeLabel}
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">{defaultTitle}</h1>
        </div>

        <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-10 shadow-sm space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-foreground">
                {disabled ? `${defaultTitle} Temporarily Unavailable` : unavailableTitle}
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {disabled
                  ? "This page has been temporarily disabled by the Webmaster. Please browse public communities or reach out via Contact if you need help."
                  : unavailableMessage}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/contact"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition"
            >
              <MessageSquare className="w-3.5 h-3.5" /> Contact Support
            </Link>
            <Link
              href="/complaint"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-muted text-foreground border border-border text-xs font-bold hover:bg-muted/80 transition"
            >
              <ShieldAlert className="w-3.5 h-3.5" /> Submit Complaint
            </Link>
            {!disabled && (
              <Link
                href="/groups"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-muted text-foreground border border-border text-xs font-bold hover:bg-muted/80 transition"
              >
                Browse Communities
              </Link>
            )}
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-transparent text-muted-foreground text-xs font-semibold hover:text-foreground transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Return Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const lastUpdated = formatCmsDate(page.lastPublishedAt || page.updatedAt);
  const effectiveDate = formatCmsDate(page.effectiveDate);
  const isLegal = Boolean(page.isLegalPage);

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-20" lang={lang === "hi" && hasHindi ? "hi" : "en"}>
      <div className="lc-print-hide">
        <PageBreadcrumb items={[{ label: activeTitle }]} />
      </div>

      <div className="space-y-3 max-w-4xl">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold uppercase tracking-wider ${badgeClass}`}
          >
            {badgeLabel}
          </span>
        </div>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">{activeTitle}</h1>
        {activeSubtitle && (
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            {activeSubtitle}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {lastUpdated && (
              <span>
                {lang === "hi" && hasHindi ? "अंतिम अपडेट" : "Last updated"}: {lastUpdated}
              </span>
            )}
            {effectiveDate && (
              <span>
                • {lang === "hi" && hasHindi ? "प्रभावी तिथि" : "Effective"}: {effectiveDate}
              </span>
            )}
            {page.version ? (
              <span>
                • {lang === "hi" && hasHindi ? "संस्करण" : "Version"} {page.version}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 lc-print-hide">
            {hasHindi && (
              <div
                className="inline-flex items-center rounded-xl border border-border bg-card p-0.5 text-xs"
                role="group"
                aria-label="Language switcher"
              >
                <button
                  type="button"
                  onClick={() => setLang("en")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold transition ${
                    lang === "en"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Globe className="w-3 h-3" /> English
                </button>
                <button
                  type="button"
                  onClick={() => setLang("hi")}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition ${
                    lang === "hi"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  हिन्दी
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") window.print();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted transition"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
          </div>
        </div>
      </div>

      {/* Mobile collapsible TOC */}
      {tocItems.length >= 2 && (
        <details className="lg:hidden rounded-2xl border border-border bg-card px-4 py-3 text-xs lc-print-hide">
          <summary className="flex items-center justify-between font-bold text-foreground cursor-pointer list-none">
            <span className="inline-flex items-center gap-2">
              <ListTree className="w-3.5 h-3.5 text-primary" />
              {lang === "hi" ? "विषय सूची" : "On this page"}
            </span>
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          </summary>
          <ul className="mt-3 space-y-1.5 border-t border-border/60 pt-2.5">
            {tocItems.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  className="block py-1 text-muted-foreground hover:text-primary transition"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_240px] gap-6 items-start">
        <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-10 shadow-sm space-y-6">
          {activeDescription && (
            <p className="text-xs sm:text-sm text-foreground/90 leading-relaxed border-b border-border/50 pb-5">
              {activeDescription}
            </p>
          )}

          <CmsBlockRenderer blocks={activeBlocks} />

          {isLegal && (
            <div className="pt-5 border-t border-border/50 space-y-3 lc-print-hide">
              <p className="text-xs font-bold text-foreground uppercase tracking-wider">
                {lang === "hi" ? "अन्य कानूनी दस्तावेज़" : "Related Policies & Support"}
              </p>
              <div className="flex flex-wrap gap-2">
                {RELATED_LEGAL_LINKS.filter((l) => l.slug !== slug).map((l) => (
                  <Link
                    key={l.slug}
                    href={l.href}
                    className="px-3 py-1.5 rounded-xl border border-border bg-muted/40 text-xs font-medium text-foreground hover:bg-muted transition"
                  >
                    {l.label}
                  </Link>
                ))}
                <Link
                  href="/help"
                  className="px-3 py-1.5 rounded-xl border border-border bg-muted/40 text-xs font-medium text-foreground hover:bg-muted transition"
                >
                  Help Center
                </Link>
              </div>
            </div>
          )}

          {footerAction && (
            <div className="pt-4 border-t border-border/50 flex flex-wrap items-center justify-between gap-3 lc-print-hide">
              <Link
                href={footerAction.href}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-primary text-primary-foreground font-semibold text-xs rounded-xl hover:bg-primary/90 transition"
              >
                {footerAction.label}
              </Link>
            </div>
          )}
        </div>

        {/* Desktop sticky TOC */}
        {tocItems.length >= 2 && (
          <aside
            aria-label="Table of contents"
            className="hidden lg:block sticky top-24 rounded-2xl border border-border/80 bg-card p-4 space-y-2.5 text-xs lc-print-hide"
          >
            <p className="font-bold text-foreground flex items-center gap-2">
              <ListTree className="w-3.5 h-3.5 text-primary" />
              {lang === "hi" ? "विषय सूची" : "On this page"}
            </p>
            <nav className="space-y-1.5">
              {tocItems.map((item) => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  className="block py-1 text-muted-foreground hover:text-primary leading-snug transition"
                >
                  {item.label}
                </a>
              ))}
            </nav>
          </aside>
        )}
      </div>
    </div>
  );
}
