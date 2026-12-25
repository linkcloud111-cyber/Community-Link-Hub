import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  FileText,
  Globe,
  ListTree,
  Loader2,
  MessageSquare,
  Printer,
  Scale,
  Shield,
  ShieldAlert,
} from "lucide-react";
import type { CmsPageSlug, CmsSectionBlock } from "@/lib/types";
import { usePublishedCmsPage } from "@/lib/cms-client";
import { buildBreadcrumbJsonLd, usePageSEO } from "@/lib/page-meta";
import { useSiteSettings } from "@/contexts/SiteSettingsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { resolveActiveCanonicalOrigin } from "@/lib/settings-validation";
import {
  buildCmsBlockAnchorsAndToc,
  sanitizeAndResolvePublicCmsPage,
} from "@/lib/legal-content";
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

const RELATED_LEGAL_LINKS: Array<{
  slug: CmsPageSlug;
  href: string;
  label: string;
  labelHi: string;
  desc: string;
  descHi: string;
}> = [
  {
    slug: "privacy",
    href: "/privacy",
    label: "Privacy Policy",
    labelHi: "गोपनीयता नीति",
    desc: "Data collected, storage, retention & rights.",
    descHi: "डेटा संग्रह, संग्रहण, अवधारण और अधिकार।",
  },
  {
    slug: "terms",
    href: "/terms",
    label: "Terms & Conditions",
    labelHi: "नियम एवं शर्तें",
    desc: "Directory rules, submissions & moderation.",
    descHi: "डायरेक्टरी नियम, सबमिशन और मॉडरेशन।",
  },
  {
    slug: "dmca",
    href: "/dmca",
    label: "Copyright & DMCA",
    labelHi: "कॉपीराइट और DMCA",
    desc: "Notice, review, removal & counter-notice.",
    descHi: "सूचना, समीक्षा, हटाना और प्रत्युत्तर।",
  },
  {
    slug: "disclaimer",
    href: "/disclaimer",
    label: "Legal Disclaimer",
    labelHi: "कानूनी अस्वीकरण",
    desc: "Independent listings & safety guidance.",
    descHi: "स्वतंत्र सूचियाँ और सुरक्षा मार्गदर्शन।",
  },
];

function formatCmsDate(iso?: string | null, lang: "en" | "hi" = "en"): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function getHeroIcon(slug: CmsPageSlug) {
  switch (slug) {
    case "privacy":
      return Shield;
    case "terms":
      return Scale;
    case "dmca":
      return ShieldAlert;
    case "disclaimer":
      return AlertCircle;
    default:
      return FileText;
  }
}

/**
 * Builds up to 4 concise "Key points" strictly from real section headings/lead lines
 * of the active language (zero invented copy).
 */
function buildRealKeyPoints(blocks: CmsSectionBlock[]): string[] {
  const points: string[] = [];
  for (const b of blocks) {
    if (points.length >= 4) break;
    if (b.type === "paragraph" && b.text) {
      const firstSentence = b.text.split(/(?<=[.!?।])\s+/)[0]?.trim() || "";
      if (firstSentence.length >= 25 && firstSentence.length <= 160) {
        points.push(firstSentence);
        continue;
      }
    }
    if ((b.type === "bullet_list" || b.type === "numbered_list") && Array.isArray(b.items) && b.items[0]) {
      const item = b.items[0].trim();
      if (item.length >= 16 && item.length <= 160) {
        points.push(item);
      }
    }
  }
  return points;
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
  const { page: rawPage, published, disabled, loading } = usePublishedCmsPage(slug);
  const { settings } = useSiteSettings();
  const { lang, setLang, t } = useLanguage();
  const [activeId, setActiveId] = useState<string>("");
  const [scrollProgress, setScrollProgress] = useState(0);
  const [showTop, setShowTop] = useState(false);

  // Defensive client-side mirror of W1 server sanitizer (never alters genuine legal text)
  const page = useMemo(() => {
    if (!rawPage || !published) return null;
    return sanitizeAndResolvePublicCmsPage({ ...rawPage, slug });
  }, [rawPage, published, slug]);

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

  const hasHindi = Boolean(page && Array.isArray(page.blocksHi) && page.blocksHi.length > 0);
  const isHi = lang === "hi" && hasHindi;
  const missingHindiFallback = lang === "hi" && !hasHindi;
  const activeBlocks = useMemo(
    () => (page && isHi && page.blocksHi ? page.blocksHi : page?.blocks || []),
    [page, isHi]
  );
  const activeTitle =
    page && isHi && page.titleHi ? page.titleHi : page?.title || defaultTitle;
  const activeSubtitle =
    page && isHi && page.subtitleHi !== undefined ? page.subtitleHi : page?.subtitle || "";
  const activeDescription =
    page && isHi && page.descriptionHi ? page.descriptionHi : page?.description || "";

  usePageSEO({
    title:
      published && page
        ? isHi
          ? page.seo?.seoTitleHi || page.titleHi || page.seo?.seoTitle || page.title
          : page.seo?.seoTitle || page.title
        : defaultTitle,
    subtitle: published && page ? activeSubtitle || defaultSubtitle : defaultSubtitle,
    description:
      published && page
        ? isHi
          ? page.seo?.seoDescriptionHi ||
            page.descriptionHi ||
            page.seo?.seoDescription ||
            page.description ||
            defaultDescription
          : page.seo?.seoDescription || page.description || defaultDescription
        : defaultDescription,
    keywords:
      published && page
        ? (isHi && page.seo?.seoKeywordsHi) || page.seo?.seoKeywords
        : undefined,
    canonicalPath,
    canonicalUrl: published && page ? page.seo?.canonicalUrl : undefined,
    ogTitle: published && page ? page.seo?.ogTitle : undefined,
    ogDescription: published && page ? page.seo?.ogDescription : undefined,
    ogImage: published && page ? page.seo?.ogImage : undefined,
    noIndex: isNoIndex,
    jsonLd: breadcrumbJsonLd,
  });

  const { tocItems } = useMemo(() => buildCmsBlockAnchorsAndToc(activeBlocks), [activeBlocks]);
  const keyPoints = useMemo(
    () => (page?.isLegalPage ? buildRealKeyPoints(activeBlocks) : []),
    [page?.isLegalPage, activeBlocks]
  );

  // Reading progress bar + Back-to-top visibility
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onScroll = () => {
      const doc = document.documentElement;
      const scrollTop = window.scrollY || doc.scrollTop;
      const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
      setScrollProgress(Math.min(100, Math.max(0, (scrollTop / maxScroll) * 100)));
      setShowTop(scrollTop > 420);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [published, lang]);

  // Active TOC section highlight via IntersectionObserver
  useEffect(() => {
    if (typeof window === "undefined" || tocItems.length === 0) return;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target?.id) {
          setActiveId(visible[0].target.id);
        }
      },
      { rootMargin: "-90px 0px -65% 0px", threshold: 0.05 }
    );
    tocItems.forEach((item) => {
      const el = document.getElementById(item.id);
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [tocItems, isHi]);

  const badgeClass =
    badgeTone === "destructive"
      ? "bg-destructive/10 text-destructive"
      : badgeTone === "amber"
      ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
      : "bg-primary/10 text-primary";

  const HeroIcon = getHeroIcon(slug);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto py-16 flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="w-7 h-7 animate-spin text-primary" />
        <p className="text-xs font-medium">
          {t(`Loading ${defaultTitle}...`, `${defaultTitle} लोड हो रहा है...`)}
        </p>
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
            <HeroIcon className="w-3.5 h-3.5" /> {badgeLabel}
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">{defaultTitle}</h1>
        </div>

        <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-10 shadow-sm space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-foreground">
                {disabled
                  ? t(`${defaultTitle} Temporarily Unavailable`, `${defaultTitle} अस्थायी रूप से अनुपलब्ध है`)
                  : unavailableTitle}
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                {disabled
                  ? t(
                      "This page has been temporarily disabled by the Webmaster. Please browse public communities or reach out via Contact if you need help.",
                      "यह पृष्ठ वेबमास्टर द्वारा अस्थायी रूप से बंद किया गया है। कृपया सार्वजनिक ग्रुप देखें या सहायता के लिए संपर्क करें।"
                    )
                  : unavailableMessage}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/contact"
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:bg-primary/90 transition"
            >
              <MessageSquare className="w-3.5 h-3.5" /> {t("Contact Support", "सहायता से संपर्क करें")}
            </Link>
            <Link
              href="/complaint"
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-muted text-foreground border border-border text-xs font-bold hover:bg-muted/80 transition"
            >
              <ShieldAlert className="w-3.5 h-3.5" /> {t("Submit Complaint", "शिकायत दर्ज करें")}
            </Link>
            {!disabled && (
              <Link
                href="/groups"
                className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-muted text-foreground border border-border text-xs font-bold hover:bg-muted/80 transition"
              >
                {t("Browse Communities", "ग्रुप देखें")}
              </Link>
            )}
            <Link
              href="/"
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-transparent text-muted-foreground text-xs font-semibold hover:text-foreground transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> {t("Return Home", "होम पर लौटें")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const lastUpdated = formatCmsDate(page.lastPublishedAt || page.updatedAt, isHi ? "hi" : "en");
  const effectiveDate = formatCmsDate(page.effectiveDate, isHi ? "hi" : "en");
  const isLegal = Boolean(page.isLegalPage);

  return (
    <div
      className={`max-w-6xl mx-auto space-y-6 pb-20 ${isHi ? "lc-devanagari" : ""}`}
      lang={isHi ? "hi" : "en"}
    >
      {/* Thin top reading-progress bar */}
      <div
        aria-hidden="true"
        className="lc-print-hide fixed top-0 left-0 right-0 h-0.5 bg-transparent z-40 pointer-events-none"
      >
        <div
          className="h-full bg-primary transition-[width] duration-150 motion-reduce:transition-none"
          style={{ width: `${scrollProgress}%` }}
        />
      </div>

      {/* Skip link for keyboard accessibility */}
      <a
        href="#legal-main-content"
        className="lc-print-hide sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:rounded-xl focus:bg-primary focus:text-primary-foreground focus:text-xs focus:font-bold"
      >
        {isHi ? "मुख्य सामग्री पर जाएँ" : "Skip to document content"}
      </a>

      <div className="lc-print-hide">
        <PageBreadcrumb items={[{ label: activeTitle }]} />
      </div>

      {/* Hero Header */}
      <header className="rounded-3xl border border-border/80 bg-card p-5 sm:p-8 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0 max-w-3xl">
            <div
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl flex items-center justify-center shrink-0 ${badgeClass}`}
            >
              <HeroIcon className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="space-y-1.5 min-w-0">
              <p className="text-xs font-semibold text-primary tracking-wide">
                {badgeLabel}
              </p>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-foreground leading-tight text-balance">
                {activeTitle}
              </h1>
              {activeSubtitle && (
                <p className="text-xs sm:text-base text-muted-foreground leading-relaxed">
                  {activeSubtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 lc-print-hide">
            {hasHindi ? (
              <div
                className="inline-flex items-center rounded-xl border border-border bg-muted/40 p-1 text-xs"
                role="group"
                aria-label={isHi ? "भाषा चुनें" : "Reading language"}
              >
                <button
                  type="button"
                  onClick={() => setLang("en")}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 transition cursor-pointer ${
                    !isHi
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  aria-pressed={!isHi}
                >
                  <Globe className="w-3.5 h-3.5" /> English
                </button>
                <button
                  type="button"
                  onClick={() => setLang("hi")}
                  className={`inline-flex items-center min-h-[36px] px-3 rounded-lg font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 transition cursor-pointer lc-devanagari ${
                    isHi
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  aria-pressed={isHi}
                >
                  हिन्दी
                </button>
              </div>
            ) : missingHindiFallback ? (
              <span
                className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl border border-amber-500/30 bg-amber-500/10 text-[11px] font-medium text-amber-800 dark:text-amber-300 lc-devanagari"
                lang="hi"
              >
                <Globe className="w-3.5 h-3.5 shrink-0" />
                हिंदी संस्करण अभी प्रकाशित नहीं है — अंग्रेज़ी में दिखाया जा रहा है।
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined") window.print();
              }}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border border-border bg-background text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 transition"
            >
              <Printer className="w-3.5 h-3.5" /> {isHi ? "प्रिंट करें" : t("Print", "प्रिंट करें")}
            </button>
          </div>
        </div>

        {/* Genuine published metadata only — never shows drafts or review status */}
        {(lastUpdated || effectiveDate || page.version) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-3 border-t border-border/60 text-xs text-muted-foreground">
            {lastUpdated && (
              <span>
                <strong className="font-semibold text-foreground">
                  {isHi ? "अंतिम अपडेट" : "Last updated"}:
                </strong>{" "}
                {lastUpdated}
              </span>
            )}
            {effectiveDate && (
              <span>
                <strong className="font-semibold text-foreground">
                  {isHi ? "प्रभावी तिथि" : "Effective"}:
                </strong>{" "}
                {effectiveDate}
              </span>
            )}
            {typeof page.version === "number" && page.version > 0 && (
              <span>
                <strong className="font-semibold text-foreground">
                  {isHi ? "संस्करण" : "Version"}:
                </strong>{" "}
                v{page.version}
              </span>
            )}
          </div>
        )}
      </header>

      {/* Mobile collapsible TOC */}
      {tocItems.length >= 2 && (
        <details className="lg:hidden rounded-2xl border border-border bg-card px-4 py-3 text-xs lc-print-hide">
          <summary className="flex items-center justify-between min-h-[44px] font-bold text-foreground cursor-pointer list-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-lg">
            <span className="inline-flex items-center gap-2">
              <ListTree className="w-4 h-4 text-primary" />
              {isHi ? "विषय सूची" : "On this page"} ({tocItems.length})
            </span>
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          </summary>
          <ul className="mt-2 space-y-1 border-t border-border/60 pt-2">
            {tocItems.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  className={`flex items-center min-h-[44px] px-2 rounded-lg transition ${
                    item.level === 3 ? "pl-5 text-[11px]" : ""
                  } ${
                    activeId === item.id
                      ? "bg-primary/10 text-primary font-semibold"
                      : "text-muted-foreground hover:text-primary hover:bg-muted/50"
                  }`}
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_260px] gap-6 items-start">
        <article
          id="legal-main-content"
          className="bg-card border border-border/80 rounded-3xl p-4 sm:p-8 shadow-sm space-y-6"
        >
          {activeDescription && (
            <p className="text-xs sm:text-sm text-foreground/90 leading-relaxed border-b border-border/60 pb-5">
              {activeDescription}
            </p>
          )}

          {/* Real-content Key Points summary */}
          {isLegal && keyPoints.length >= 2 && (
            <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:p-5 space-y-2.5">
              <p className="text-xs font-bold text-primary">
                {isHi ? "मुख्य बिंदु" : "Key points"}
              </p>
              <ul className="space-y-1.5 text-xs sm:text-sm text-foreground/90 leading-relaxed list-disc pl-5">
                {keyPoints.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ul>
            </div>
          )}

          <CmsBlockRenderer
            blocks={activeBlocks}
            sectionCards={isLegal}
            showAnchorCopy={isLegal}
            lang={isHi ? "hi" : "en"}
          />

          {/* Related Policy Cards */}
          {isLegal && (
            <div className="pt-6 border-t border-border/60 space-y-3 lc-print-hide">
              <p className="text-xs font-bold text-foreground uppercase tracking-wider">
                {isHi ? "अन्य कानूनी दस्तावेज़" : "Related Policies & Support"}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {RELATED_LEGAL_LINKS.filter((l) => l.slug !== slug).map((l) => (
                  <Link
                    key={l.slug}
                    href={l.href}
                    className="group rounded-2xl border border-border/80 bg-muted/20 p-4 space-y-1 hover:border-primary/50 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 transition"
                  >
                    <p className="text-xs font-bold text-foreground group-hover:text-primary transition">
                      {isHi ? l.labelHi : l.label}
                    </p>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      {isHi ? l.descHi : l.desc}
                    </p>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {footerAction && (
            <div className="pt-4 border-t border-border/60 flex flex-wrap items-center justify-between gap-3 lc-print-hide">
              <Link
                href={footerAction.href}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 bg-primary text-primary-foreground font-semibold text-xs rounded-xl hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 transition"
              >
                {footerAction.label}
              </Link>
            </div>
          )}
        </article>

        {/* Desktop sticky TOC */}
        {tocItems.length >= 2 && (
          <aside
            aria-label={isHi ? "विषय सूची" : "Table of contents"}
            className="hidden lg:block sticky top-24 rounded-2xl border border-border/80 bg-card p-4 space-y-3 text-xs lc-print-hide max-h-[calc(100vh-7rem)] overflow-y-auto"
          >
            <p className="font-bold text-foreground flex items-center gap-2">
              <ListTree className="w-3.5 h-3.5 text-primary" />
              {isHi ? "विषय सूची" : "On this page"}
            </p>
            <nav className="space-y-1">
              {tocItems.map((item) => {
                const isActive = activeId === item.id;
                return (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={() => setActiveId(item.id)}
                    aria-current={isActive ? "location" : undefined}
                    className={`block py-1.5 px-2.5 rounded-lg leading-snug transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
                      item.level === 3 ? "pl-5 text-[11px]" : ""
                    } ${
                      isActive
                        ? "bg-primary/10 text-primary font-semibold"
                        : "text-muted-foreground hover:text-primary hover:bg-muted/50"
                    }`}
                  >
                    {item.label}
                  </a>
                );
              })}
            </nav>
          </aside>
        )}
      </div>

      {/* Back to top floating button */}
      {showTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label={isHi ? "शीर्ष पर वापस जाएँ" : "Back to top"}
          className="lc-print-hide fixed bottom-5 right-5 z-30 inline-flex items-center justify-center w-11 h-11 rounded-full bg-primary text-primary-foreground shadow-lg hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 transition"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
