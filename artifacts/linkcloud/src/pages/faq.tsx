import { useState, useEffect, useMemo } from "react";
import { HelpCircle, ChevronDown, Search, MessageSquare, ArrowRight, Loader2 } from "lucide-react";
import { Link } from "wouter";
import { fetchPublicFaqs, usePublishedCmsPage } from "@/lib/cms-client";
import { buildBreadcrumbJsonLd, buildFaqPageJsonLd, usePageSEO } from "@/lib/page-meta";
import CmsBlockRenderer from "@/components/cms/CmsBlockRenderer";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings, useSubmissionMode } from "@/contexts/SiteSettingsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { resolveActiveCanonicalOrigin } from "@/lib/settings-validation";
import { getLocalizedFaqContent, resolveFaqTranslations } from "@/lib/i18n-coverage";
import type { FAQItem } from "@/lib/types";

function formatCmsDate(iso?: string, lang: "en" | "hi" = "en"): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function FAQPage() {
  const { mode: submissionMode } = useSubmissionMode();
  const { settings } = useSiteSettings();
  const { isWebmaster } = useAuth();
  const { lang, t, isHi } = useLanguage();
  const canSubmit = Boolean(isWebmaster || submissionMode !== "closed");
  const { page, published, disabled, loading: pageLoading } = usePublishedCmsPage("faq");
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  const [faqs, setFaqs] = useState<FAQItem[]>([]);
  const [faqsLoading, setFaqsLoading] = useState(true);

  // Render only non-Q&A CMS layout blocks (intro, notices, contact CTA) on /faq
  const pageLayoutBlocks = useMemo(() => {
    if (!published || !page) return [];
    const sourceBlocks =
      isHi && Array.isArray(page.blocksHi) && page.blocksHi.length > 0
        ? page.blocksHi
        : Array.isArray(page.blocks)
        ? page.blocks
        : [];
    return sourceBlocks.filter((b) => b.type !== "faq_item");
  }, [published, page, isHi]);

  const canonicalBase = resolveActiveCanonicalOrigin({
    configuredCanonicalUrl: settings?.canonicalUrl,
    envOrigin: (typeof import.meta !== "undefined" ? (import.meta as any).env?.VITE_APP_URL : "") || "",
    runtimeOrigin: typeof window !== "undefined" ? window.location.origin : "",
  });

  const isNoIndex = disabled || !published || !page ? true : Boolean(page.seo?.noIndex);
  // Authoritative Q&A entries come exclusively from the faqs/* collection (/api/faqs)
  const authoritativeFaqs = useMemo(() => {
    return faqs.map((f) => {
      const loc = getLocalizedFaqContent(f, lang);
      const both = resolveFaqTranslations(f);
      return {
        id: f.id,
        question: loc.question,
        answer: loc.answer,
        category: loc.category || (isHi ? "सामान्य" : "General"),
        searchBlob: [
          both.en.question,
          both.en.answer,
          both.en.category,
          both.hi.question,
          both.hi.answer,
          both.hi.category,
          f.question,
          f.answer,
          f.category,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase(),
      };
    });
  }, [faqs, lang, isHi]);

  const faqJsonLd = useMemo(() => {
    if (isNoIndex) return undefined;
    const nodes: Record<string, any>[] = [];
    const faqNode = buildFaqPageJsonLd(authoritativeFaqs);
    if (faqNode) {
      const { "@context": _c, ...rest } = faqNode;
      nodes.push(rest);
    }
    const breadcrumbNode = buildBreadcrumbJsonLd(canonicalBase, [
      { name: isHi ? "होम" : "Home", path: "/" },
      {
        name:
          (isHi && page?.titleHi) ||
          page?.title ||
          (isHi ? "अक्सर पूछे जाने वाले सवाल" : "Frequently Asked Questions"),
        path: "/faq",
      },
    ]);
    if (breadcrumbNode) {
      const { "@context": _c, ...rest } = breadcrumbNode;
      nodes.push(rest);
    }
    return nodes.length > 0 ? { "@context": "https://schema.org", "@graph": nodes } : undefined;
  }, [isNoIndex, authoritativeFaqs, canonicalBase, page?.title, page?.titleHi, isHi]);

  usePageSEO({
    title: disabled
      ? isHi
        ? "सामान्य प्रश्न पृष्ठ अस्थायी रूप से अनुपलब्ध है"
        : "FAQ Temporarily Unavailable"
      : published && page
      ? isHi
        ? page.seo?.seoTitleHi || page.titleHi || page.seo?.seoTitle || page.title
        : page.seo?.seoTitle || page.title
      : isHi
      ? "अक्सर पूछे जाने वाले सवाल"
      : "Frequently Asked Questions",
    subtitle:
      published && page
        ? (isHi && page.subtitleHi) || page.subtitle || (isHi ? "सहायता और प्रश्नोत्तर" : "Help & Platform Answers")
        : isHi
        ? "सहायता और प्रश्नोत्तर"
        : "Help & Platform Answers",
    description:
      published && page
        ? isHi
          ? page.seo?.seoDescriptionHi ||
            page.descriptionHi ||
            page.seo?.seoDescription ||
            page.description ||
            "LinkCloud पर ग्रुप खोजने, सबमिट करने और सुरक्षा से जुड़े सामान्य सवालों के जवाब।"
          : page.seo?.seoDescription ||
            page.description ||
            "Find answers to common questions about discovering communities, submitting listings, and safety on LinkCloud."
        : isHi
        ? "LinkCloud पर ग्रुप खोजने, सबमिट करने और सुरक्षा से जुड़े सामान्य सवालों के जवाब।"
        : "Find answers to common questions about discovering communities, submitting listings, and safety on LinkCloud.",
    keywords:
      published && page
        ? (isHi && page.seo?.seoKeywordsHi) || page.seo?.seoKeywords
        : undefined,
    canonicalPath: "/faq",
    canonicalUrl: published && page ? page.seo?.canonicalUrl : undefined,
    ogTitle: published && page ? page.seo?.ogTitle : undefined,
    ogDescription: published && page ? page.seo?.ogDescription : undefined,
    ogImage: published && page ? page.seo?.ogImage : undefined,
    noIndex: isNoIndex,
    jsonLd: faqJsonLd,
  });

  useEffect(() => {
    let active = true;
    setFaqsLoading(true);
    fetchPublicFaqs()
      .then((items) => {
        if (!active) return;
        setFaqs(items.filter((f) => f.enabled !== false && f.status !== "draft"));
      })
      .catch(() => {
        if (active) setFaqs([]);
      })
      .finally(() => {
        if (active) setFaqsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setSelectedCategory("ALL");
  }, [lang]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    authoritativeFaqs.forEach((f) => {
      if (f.category) set.add(f.category);
    });
    return ["ALL", ...Array.from(set)];
  }, [authoritativeFaqs]);

  const filteredFaqs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return authoritativeFaqs.filter((item) => {
      const catOk = selectedCategory === "ALL" || item.category === selectedCategory;
      const textOk = !q || item.searchBlob.includes(q);
      return catOk && textOk;
    });
  }, [authoritativeFaqs, search, selectedCategory]);

  const isLoading = pageLoading || faqsLoading;

  if (!pageLoading && disabled) {
    return (
      <div className={`max-w-3xl mx-auto space-y-6 pb-20 ${isHi ? "lc-devanagari" : ""}`}>
        <div className="bg-card border border-border/80 rounded-3xl p-8 text-center space-y-4 shadow-sm">
          <HelpCircle className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="text-2xl font-extrabold tracking-tight">
            {t("FAQ Temporarily Unavailable", "सामान्य प्रश्न पृष्ठ अभी उपलब्ध नहीं है")}
          </h1>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            {t(
              "This page has been temporarily disabled by the Webmaster. Please browse public communities or reach out through Contact Us.",
              "यह पृष्ठ वेबमास्टर द्वारा अस्थायी रूप से बंद किया गया है। कृपया सार्वजनिक ग्रुप देखें या संपर्क करें।"
            )}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              href="/contact"
              className="px-5 py-2.5 bg-primary text-primary-foreground font-semibold text-xs rounded-xl hover:bg-primary/90 transition"
            >
              {t("Contact Us", "संपर्क करें")}
            </Link>
            <Link
              href="/"
              className="px-5 py-2.5 bg-muted text-foreground font-semibold text-xs rounded-xl border border-border hover:bg-muted/80 transition"
            >
              {t("Return Home", "होम पेज पर जाएँ")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const lastUpdated = published && page ? formatCmsDate(page.lastPublishedAt || page.updatedAt, isHi ? "hi" : "en") : null;

  return (
    <div className={`max-w-3xl mx-auto space-y-8 pb-20 ${isHi ? "lc-devanagari" : ""}`}>
      <div className="text-center space-y-2.5">
        <p className="text-xs font-semibold text-primary tracking-wide">
          {t("Questions & Answers", "सामान्य प्रश्न")}
        </p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-balance">
          {published && page
            ? (isHi && page.titleHi) || page.title
            : t("Frequently Asked Questions", "अक्सर पूछे जाने वाले सवाल")}
        </h1>
        <p className="text-sm sm:text-base text-muted-foreground leading-relaxed max-w-xl mx-auto">
          {published && page
            ? (isHi && page.descriptionHi) || page.description
            : t(
                "Find answers to common questions about joining communities, submitting listings, and site safety.",
                "ग्रुप से जुड़ने, अपना ग्रुप जोड़ने और सुरक्षा से जुड़े आम सवालों के जवाब पढ़ें।"
              )}
        </p>
        {published && page && (lastUpdated || page.version) && (
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground pt-1 tabular-nums">
            {lastUpdated && <span>{t("Updated", "अद्यतन")} {lastUpdated}</span>}
            {lastUpdated && page.version ? <span aria-hidden="true">·</span> : null}
            {page.version ? <span>{t("Version", "संस्करण")} {page.version}</span> : null}
          </div>
        )}
      </div>

      {pageLayoutBlocks.length > 0 && (
        <div className="bg-card border border-border/80 rounded-3xl p-6 shadow-sm">
          <CmsBlockRenderer blocks={pageLayoutBlocks} compact lang={isHi ? "hi" : "en"} />
        </div>
      )}

      {/* Search Input & Category Filters */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={t("Search frequently asked questions", "सामान्य प्रश्न खोजें")}
            placeholder={t("Search questions or keywords...", "सवाल या शब्द खोजें...")}
            className="w-full pl-12 pr-4 py-3.5 bg-card border border-border/80 rounded-2xl text-sm focus:ring-2 focus:ring-primary outline-none transition shadow-sm"
          />
        </div>

        {categories.length > 2 && (
          <div className="flex flex-wrap gap-2">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  selectedCategory === cat
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                {cat === "ALL" ? t("All Categories", "सभी श्रेणियाँ") : cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Accordion List */}
      <div className="space-y-3">
        {isLoading ? (
          <div className="text-center py-12 bg-card border border-border rounded-3xl p-6 flex flex-col items-center gap-2 text-muted-foreground">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
            <p className="text-xs font-medium">{t("Loading published FAQs...", "सवाल लोड हो रहे हैं...")}</p>
          </div>
        ) : authoritativeFaqs.length === 0 ? (
          <div className="text-center py-10 bg-card border border-border rounded-3xl p-6 space-y-4">
            <HelpCircle className="w-10 h-10 text-muted-foreground mx-auto mb-1" />
            <div className="space-y-1.5">
              <p className="text-sm font-semibold">{t("No FAQs are currently published.", "अभी कोई सवाल प्रकाशित नहीं है।")}</p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                {t(
                  "Published frequently asked questions from the Webmaster CMS will appear here automatically.",
                  "प्रकाशित होने पर सामान्य प्रश्न यहाँ दिखाई देंगे।"
                )}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <Link
                href="/groups"
                className="px-4 py-2 rounded-xl bg-muted text-foreground border border-border text-xs font-semibold hover:bg-muted/80 transition"
              >
                {t("Browse Communities", "ग्रुप देखें")}
              </Link>
              {canSubmit && (
                <Link
                  href="/submit"
                  className="px-4 py-2 rounded-xl bg-muted text-foreground border border-border text-xs font-semibold hover:bg-muted/80 transition"
                >
                  {t("Submit a Community", "अपना ग्रुप जोड़ें")}
                </Link>
              )}
              <Link
                href="/help"
                className="px-4 py-2 rounded-xl bg-muted text-foreground border border-border text-xs font-semibold hover:bg-muted/80 transition"
              >
                {t("Help Center", "सहायता केंद्र")}
              </Link>
            </div>
          </div>
        ) : filteredFaqs.length === 0 ? (
          <div className="text-center py-10 bg-card border border-border rounded-3xl p-6">
            <HelpCircle className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm font-semibold">{t("No questions match your search.", "आपकी खोज से कोई सवाल मेल नहीं खाया।")}</p>
          </div>
        ) : (
          filteredFaqs.map((faq, idx) => {
            const isOpen = openIdx === idx;
            return (
              <div
                key={faq.id}
                className="bg-card border border-border/80 rounded-2xl overflow-hidden transition-all shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => setOpenIdx(isOpen ? null : idx)}
                  className="w-full p-5 text-left font-bold text-sm sm:text-base flex items-center justify-between gap-4 hover:bg-muted/40 transition-colors"
                >
                  <div className="space-y-1">
                    {faq.category && (
                      <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider text-primary">
                        {faq.category}
                      </span>
                    )}
                    <div className="text-foreground">{faq.question}</div>
                  </div>
                  <ChevronDown
                    className={`w-5 h-5 text-muted-foreground flex-shrink-0 transition-transform duration-200 ${
                      isOpen ? "rotate-180 text-primary" : ""
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-5 text-xs sm:text-sm text-muted-foreground leading-relaxed border-t border-border/40 pt-3 whitespace-pre-line">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Contact Card */}
      <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 text-center space-y-4">
        <h2 className="text-lg font-bold">{t("Still have questions?", "अभी भी कोई सवाल है?")}</h2>
        <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
          {t(
            "If you couldn't find the answer you need, reach out to our support team.",
            "अगर आपको अपना जवाब नहीं मिला, तो हमारी सहायता टीम से संपर्क करें।"
          )}
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            href="/contact"
            className="px-5 py-2.5 bg-primary text-primary-foreground font-semibold text-xs rounded-xl hover:bg-primary/90 transition flex items-center gap-2"
          >
            <MessageSquare className="w-4 h-4" /> {t("Contact Us", "संपर्क करें")}
          </Link>
          <Link
            href="/complaint"
            className="px-5 py-2.5 bg-muted text-foreground font-semibold text-xs rounded-xl hover:bg-muted/80 transition flex items-center gap-2 border border-border"
          >
            {t("Submit a Complaint", "शिकायत दर्ज करें")} <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}
