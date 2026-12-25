import { useState, useEffect, useMemo } from "react";
import {
  BookOpen,
  Search,
  MessageSquare,
  HelpCircle,
  Loader2,
  ListChecks,
  AlertTriangle,
  Wrench,
  Link2,
  Languages,
} from "lucide-react";
import { Link } from "wouter";
import { fetchPublicHelpArticles, usePublishedCmsPage } from "@/lib/cms-client";
import { buildBreadcrumbJsonLd, usePageSEO } from "@/lib/page-meta";
import CmsBlockRenderer from "@/components/cms/CmsBlockRenderer";
import { useAuth } from "@/contexts/AuthContext";
import { useSiteSettings, useSubmissionMode } from "@/contexts/SiteSettingsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { resolveActiveCanonicalOrigin } from "@/lib/settings-validation";
import { HELP_AUDIENCE_LABELS, formatIstTimestamp } from "@/lib/cms-schema";
import { getLocalizedHelpCategory } from "@/lib/i18n-coverage";
import type { HelpArticle, HelpArticleAudience } from "@/lib/types";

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

const HELP_AUDIENCE_LABELS_HI: Record<HelpArticleAudience, string> = {
  public: "सभी दर्शक",
  member: "पंजीकृत सदस्य",
  webmaster: "केवल वेबमास्टर",
};

function getLocalizedArticle(art: HelpArticle, lang: "en" | "hi") {
  const useHi = lang === "hi";
  const title = (useHi && art.titleHi?.trim()) || art.title;
  const summary = (useHi && art.summaryHi?.trim()) || art.summary || "";
  const content = (useHi && art.contentHi?.trim()) || art.content;
  const steps =
    useHi && Array.isArray(art.stepsHi) && art.stepsHi.length > 0
      ? art.stepsHi
      : Array.isArray(art.steps)
      ? art.steps
      : [];
  const troubleshooting =
    useHi && Array.isArray(art.troubleshootingHi) && art.troubleshootingHi.length > 0
      ? art.troubleshootingHi
      : Array.isArray(art.troubleshooting)
      ? art.troubleshooting
      : [];
  return { title, summary, content, steps, troubleshooting };
}

export default function HelpPage() {
  const { mode: submissionMode } = useSubmissionMode();
  const { settings } = useSiteSettings();
  const { user, isWebmaster } = useAuth();
  const { lang: selectedLang, setLang: setSelectedLang } = useLanguage();
  const canSubmit = Boolean(isWebmaster || submissionMode !== "closed");
  const { page, published, disabled, loading: pageLoading } = usePublishedCmsPage("help");
  const [articles, setArticles] = useState<HelpArticle[]>([]);
  const [viewerRole, setViewerRole] = useState<HelpArticleAudience>("public");
  const [articlesLoading, setArticlesLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [selectedAudience, setSelectedAudience] = useState<"ALL" | HelpArticleAudience>("ALL");
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const canonicalBase = resolveActiveCanonicalOrigin({
    configuredCanonicalUrl: settings?.canonicalUrl,
    envOrigin:
      (typeof import.meta !== "undefined" ? (import.meta as any).env?.VITE_APP_URL : "") || "",
    runtimeOrigin: typeof window !== "undefined" ? window.location.origin : "",
  });
  const isNoIndex = disabled || !published || !page ? true : Boolean(page.seo?.noIndex);
  const helpBreadcrumbJsonLd =
    !isNoIndex && page
      ? buildBreadcrumbJsonLd(canonicalBase, [
          { name: "Home", path: "/" },
          { name: page.title || "Help Center", path: "/help" },
        ])
      : undefined;

  const isHindiSeo = selectedLang === "hi";
  usePageSEO({
    title: disabled
      ? isHindiSeo
        ? "सहायता केंद्र अस्थायी रूप से अनुपलब्ध है"
        : "Help Center Temporarily Unavailable"
      : published && page
      ? isHindiSeo
        ? page.seo?.seoTitleHi || page.titleHi || page.seo?.seoTitle || page.title
        : page.seo?.seoTitle || page.title
      : isHindiSeo
      ? "सहायता केंद्र"
      : "Help Center",
    subtitle:
      published && page
        ? (isHindiSeo && page.subtitleHi) || page.subtitle || (isHindiSeo ? "गाइड और सहायता लेख" : "Guides & Support Articles")
        : isHindiSeo
        ? "गाइड और सहायता लेख"
        : "Guides & Support Articles",
    description:
      published && page
        ? isHindiSeo
          ? page.seo?.seoDescriptionHi ||
            page.descriptionHi ||
            page.seo?.seoDescription ||
            page.description ||
            "LinkCloud सहायता केंद्र गाइड, सुरक्षा निर्देश और सबमिशन चरण।"
          : page.seo?.seoDescription ||
            page.description ||
            "Browse LinkCloud Help Center guides, safety instructions, and submission walkthroughs."
        : isHindiSeo
        ? "LinkCloud सहायता केंद्र गाइड, सुरक्षा निर्देश और सबमिशन चरण।"
        : "Browse LinkCloud Help Center guides, safety instructions, and submission walkthroughs.",
    keywords:
      published && page
        ? (isHindiSeo && page.seo?.seoKeywordsHi) || page.seo?.seoKeywords
        : undefined,
    canonicalPath: "/help",
    canonicalUrl: published && page ? page.seo?.canonicalUrl : undefined,
    ogTitle: published && page ? page.seo?.ogTitle : undefined,
    ogDescription: published && page ? page.seo?.ogDescription : undefined,
    ogImage: published && page ? page.seo?.ogImage : undefined,
    noIndex: isNoIndex,
    jsonLd: helpBreadcrumbJsonLd,
  });

  useEffect(() => {
    let active = true;
    setArticlesLoading(true);
    fetchPublicHelpArticles(user)
      .then((res) => {
        if (!active) return;
        const safeArticles = res.articles.filter(
          (a) => a.enabled !== false && a.status !== "draft"
        );
        setArticles(safeArticles);
        setViewerRole(res.viewerRole);
        setSelectedAudience((prev) => {
          if (prev === "webmaster" && res.viewerRole !== "webmaster") return "ALL";
          if (prev === "member" && res.viewerRole === "public") return "ALL";
          return prev;
        });
      })
      .catch(() => {
        if (!active) return;
        setArticles([]);
        setViewerRole("public");
      })
      .finally(() => {
        if (active) setArticlesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.uid]);

  const permittedAudiences = useMemo<HelpArticleAudience[]>(() => {
    if (viewerRole === "webmaster") return ["public", "member", "webmaster"];
    if (viewerRole === "member") return ["public", "member"];
    return ["public"];
  }, [viewerRole]);

  const articleById = useMemo(() => {
    const map = new Map<string, HelpArticle>();
    articles.forEach((a) => map.set(a.id, a));
    return map;
  }, [articles]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    articles.forEach((a) => {
      if (a.category) set.add(a.category);
    });
    return ["ALL", ...Array.from(set)];
  }, [articles]);

  const filteredArticles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return articles.filter((art) => {
      const artAudience: HelpArticleAudience =
        art.audience === "member" || art.audience === "webmaster" ? art.audience : "public";
      const audOk = selectedAudience === "ALL" || artAudience === selectedAudience;
      const catOk = selectedCategory === "ALL" || art.category === selectedCategory;
      const stepsMatch = [
        ...(Array.isArray(art.steps) ? art.steps : []),
        ...(Array.isArray(art.stepsHi) ? art.stepsHi : []),
      ].some((s) => s.toLowerCase().includes(q));
      const troubleshootingMatch = [
        ...(Array.isArray(art.troubleshooting) ? art.troubleshooting : []),
        ...(Array.isArray(art.troubleshootingHi) ? art.troubleshootingHi : []),
      ].some((t) => t.toLowerCase().includes(q));
      const textOk =
        !q ||
        art.title.toLowerCase().includes(q) ||
        (art.titleHi || "").toLowerCase().includes(q) ||
        (art.summary || "").toLowerCase().includes(q) ||
        (art.summaryHi || "").toLowerCase().includes(q) ||
        art.content.toLowerCase().includes(q) ||
        (art.contentHi || "").toLowerCase().includes(q) ||
        (art.category || "").toLowerCase().includes(q) ||
        (art.categoryHi || "").toLowerCase().includes(q) ||
        stepsMatch ||
        troubleshootingMatch;
      return audOk && catOk && textOk;
    });
  }, [articles, search, selectedCategory, selectedAudience]);

  const handleJumpToArticle = (targetId: string) => {
    if (!articleById.has(targetId)) return;
    setSelectedCategory("ALL");
    setSelectedAudience("ALL");
    setSearch("");
    setHighlightedId(targetId);
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        const el = document.getElementById(targetId);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 60);
    });
    window.setTimeout(() => {
      setHighlightedId((curr) => (curr === targetId ? null : curr));
    }, 2400);
  };

  const hasCmsBlocks = Boolean(published && page && Array.isArray(page.blocks) && page.blocks.length > 0);
  const isLoading = pageLoading || articlesLoading;

  if (!pageLoading && disabled) {
    const isHiDisabled = selectedLang === "hi";
    return (
      <div className={`max-w-3xl mx-auto space-y-6 pb-20 ${isHiDisabled ? "lc-devanagari" : ""}`}>
        <div className="bg-card border border-border/80 rounded-3xl p-8 text-center space-y-4 shadow-sm">
          <BookOpen className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="text-2xl font-extrabold tracking-tight">
            {isHiDisabled ? "सहायता केंद्र अभी उपलब्ध नहीं है" : "Help Center Temporarily Unavailable"}
          </h1>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            {isHiDisabled
              ? "सहायता केंद्र वेबमास्टर द्वारा अस्थायी रूप से बंद किया गया है। सहायता के लिए कृपया संपर्क पेज का उपयोग करें।"
              : "The Help Center is currently disabled by the Webmaster. Please reach out via Contact Us if you need assistance."}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              href="/contact"
              className="px-5 py-2.5 bg-primary text-primary-foreground font-semibold text-xs rounded-xl hover:bg-primary/90 transition"
            >
              {isHiDisabled ? "संपर्क करें" : "Contact Us"}
            </Link>
            <Link
              href="/"
              className="px-5 py-2.5 bg-muted text-foreground font-semibold text-xs rounded-xl border border-border hover:bg-muted/80 transition"
            >
              {isHiDisabled ? "होम पेज पर जाएँ" : "Return Home"}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isHindi = selectedLang === "hi";
  const lastUpdated =
    published && page ? formatCmsDate(page.lastPublishedAt || page.updatedAt, isHindi ? "hi" : "en") : null;

  return (
    <div className={`max-w-5xl mx-auto space-y-8 sm:space-y-10 pb-20 px-1 sm:px-0 ${isHindi ? "lc-devanagari" : ""}`}>
      <div className="text-center space-y-2.5">
        <p className="text-xs font-semibold text-primary tracking-wide">
          {isHindi ? "सहायता केंद्र" : "Help Center"}
        </p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-balance">
          {isHindi
            ? (published && page?.titleHi) || "हम आपकी कैसे मदद कर सकते हैं?"
            : published && page?.title
            ? page.title
            : "How Can We Help You?"}
        </h1>
        <p className="text-sm sm:text-base text-muted-foreground max-w-xl mx-auto leading-relaxed">
          {isHindi
            ? (published && page?.descriptionHi) ||
              "कम्युनिटी खोजने, ग्रुप सबमिट करने, अकाउंट सेटिंग्स और समस्या रिपोर्ट करने के लिए चरण-दर-चरण गाइड।"
            : published && page?.description
            ? page.description
            : "Guides, instructions, and assistance for discovering communities, submitting listings, and reporting issues on LinkCloud."}
        </p>
        {published && page && (lastUpdated || page.version) && (
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground pt-1 tabular-nums">
            {lastUpdated && <span>{isHindi ? "अद्यतन" : "Updated"} {lastUpdated}</span>}
            {lastUpdated && page.version ? <span aria-hidden="true">·</span> : null}
            {page.version ? <span>{isHindi ? "संस्करण" : "Version"} {page.version}</span> : null}
          </div>
        )}
      </div>

      {/* Published CMS Overview & Walkthrough Blocks */}
      {hasCmsBlocks && page && (
        <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 shadow-sm">
          <CmsBlockRenderer
            blocks={
              isHindi && Array.isArray(page.blocksHi) && page.blocksHi.length > 0
                ? page.blocksHi
                : page.blocks
            }
            lang={isHindi ? "hi" : "en"}
          />
        </div>
      )}

      {/* Search, Language, Audience & Category Filters */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={isHindi ? "सहायता लेख खोजें" : "Search help articles"}
              placeholder={
                isHindi
                  ? "हेल्प गाइड, कैटेगरी या समस्या निवारण खोजें..."
                  : "Search help articles, categories, or step guides..."
              }
              className="w-full pl-12 pr-4 py-3.5 bg-card border border-border/80 rounded-2xl text-sm focus:ring-2 focus:ring-primary outline-none transition shadow-sm"
            />
          </div>

          <div
            className="inline-flex items-center gap-1 p-1 rounded-2xl bg-card border border-border/80 shadow-sm self-start sm:self-stretch shrink-0"
            role="group"
            aria-label={isHindi ? "सहायता केंद्र भाषा" : "Help Center language"}
          >
            <Languages className="w-4 h-4 text-muted-foreground ml-2 mr-1" />
            <button
              type="button"
              onClick={() => setSelectedLang("en")}
              aria-pressed={selectedLang === "en"}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                selectedLang === "en"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setSelectedLang("hi")}
              aria-pressed={selectedLang === "hi"}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer lc-devanagari ${
                selectedLang === "hi"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              हिन्दी
            </button>
          </div>
        </div>

        {permittedAudiences.length > 1 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={isHindi ? "दर्शक के अनुसार फ़िल्टर करें" : "Filter by audience"}>
            <button
              type="button"
              onClick={() => setSelectedAudience("ALL")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                selectedAudience === "ALL"
                  ? "bg-foreground text-background border-foreground"
                  : "bg-card text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              {isHindi ? "सभी गाइड" : "All Guides"}
            </button>
            {permittedAudiences.map((aud) => (
              <button
                key={aud}
                type="button"
                onClick={() => setSelectedAudience(aud)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  selectedAudience === aud
                    ? "bg-foreground text-background border-foreground"
                    : "bg-card text-muted-foreground border-border hover:text-foreground"
                }`}
              >
                {isHindi ? HELP_AUDIENCE_LABELS_HI[aud] : HELP_AUDIENCE_LABELS[aud]}
              </button>
            ))}
          </div>
        )}

        {categories.length > 2 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={isHindi ? "विषय के अनुसार फ़िल्टर करें" : "Filter by category"}>
            {categories.map((cat) => {
              const matchingArt = articles.find((a) => a.category === cat && a.categoryHi);
              const label =
                cat === "ALL"
                  ? isHindi
                    ? "सभी विषय"
                    : "All Topics"
                  : getLocalizedHelpCategory(cat, selectedLang, matchingArt?.categoryHi);
              return (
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
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Dynamic Help Articles from CMS Knowledgebase */}
      {isLoading ? (
        <div className="text-center py-12 bg-card border border-border/80 rounded-3xl p-6 flex flex-col items-center gap-2 text-muted-foreground">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
          <p className="text-xs font-medium">
            {isHindi ? "सहायता गाइड लोड हो रही हैं..." : "Loading Help Center guides..."}
          </p>
        </div>
      ) : filteredArticles.length > 0 ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-primary" />{" "}
              {isHindi ? "सहायता गाइड और नॉलेजबेस" : "Help Guides & Knowledgebase"}
            </h2>
            <span className="text-xs text-muted-foreground font-medium">
              {filteredArticles.length} {isHindi ? "लेख" : filteredArticles.length === 1 ? "article" : "articles"}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {filteredArticles.map((art) => {
              const loc = getLocalizedArticle(art, selectedLang);
              const audKey: HelpArticleAudience =
                art.audience === "member" || art.audience === "webmaster"
                  ? art.audience
                  : "public";
              const updatedIst = formatIstTimestamp(art.updatedAt);
              const restoredIst = formatIstTimestamp(art.restoredAt);
              const accessibleRelated = Array.isArray(art.relatedIds)
                ? art.relatedIds
                    .map((id) => articleById.get(id))
                    .filter((item): item is HelpArticle => Boolean(item))
                : [];
              const isHighlighted = highlightedId === art.id;

              return (
                <article
                  key={art.id}
                  id={art.id}
                  className={`p-5 sm:p-6 rounded-3xl bg-card border shadow-sm space-y-3.5 flex flex-col justify-between transition ${
                    isHighlighted
                      ? "border-primary ring-2 ring-primary/30"
                      : "border-border/80"
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-block text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-md bg-primary/10 text-primary">
                        {getLocalizedHelpCategory(art.category, selectedLang, art.categoryHi)}
                      </span>
                      {permittedAudiences.length > 1 && (
                        <span
                          className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                            audKey === "webmaster"
                              ? "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                              : audKey === "member"
                              ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                              : "border-border bg-muted text-muted-foreground"
                          }`}
                        >
                          {isHindi ? HELP_AUDIENCE_LABELS_HI[audKey] : HELP_AUDIENCE_LABELS[audKey]}
                        </span>
                      )}
                      {art.outdatedFlag && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                          <AlertTriangle className="w-3 h-3" />
                          {isHindi ? "समीक्षा आवश्यक" : "Outdated"}
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <h3 className="font-bold text-base text-foreground leading-snug">
                        {loc.title}
                      </h3>
                      {loc.summary && (
                        <p className="text-xs font-medium text-foreground/80 leading-relaxed">
                          {loc.summary}
                        </p>
                      )}
                    </div>

                    {art.outdatedFlag && art.outdatedReason && (
                      <p className="text-[11px] rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200 px-3 py-2">
                        {art.outdatedReason}
                      </p>
                    )}

                    <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">
                      {loc.content}
                    </p>

                    {loc.steps.length > 0 && (
                      <div className="pt-2.5 space-y-2 border-t border-border/50">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                          <ListChecks className="w-3.5 h-3.5 text-primary" />
                          {isHindi ? "चरण-दर-चरण निर्देश" : "Step-by-step instructions"}
                        </p>
                        <ol className="list-decimal pl-5 space-y-1 text-xs text-muted-foreground">
                          {loc.steps.map((step, sIdx) => (
                            <li key={sIdx}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    )}

                    {loc.troubleshooting.length > 0 && (
                      <div className="pt-2.5 space-y-2 border-t border-border/50">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-foreground flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5 text-primary" />
                          {isHindi ? "समस्या निवारण" : "Troubleshooting"}
                        </p>
                        <ul className="list-disc pl-5 space-y-1 text-xs text-muted-foreground">
                          {loc.troubleshooting.map((tip, tIdx) => (
                            <li key={tIdx}>{tip}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {(accessibleRelated.length > 0 || updatedIst || restoredIst) && (
                    <div className="pt-3 border-t border-border/50 space-y-2">
                      {accessibleRelated.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1">
                            <Link2 className="w-3 h-3" />
                            {isHindi ? "संबंधित लेख" : "Related Articles"}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {accessibleRelated.map((rel) => {
                              const relTitle =
                                (isHindi && rel.titleHi?.trim()) || rel.title;
                              return (
                                <button
                                  key={rel.id}
                                  type="button"
                                  onClick={() => handleJumpToArticle(rel.id)}
                                  className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-muted hover:bg-muted/80 text-foreground border border-border transition text-left"
                                >
                                  {relTitle}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {(updatedIst || restoredIst) && (
                        <p className="text-[10px] text-muted-foreground font-mono">
                          {updatedIst
                            ? `${isHindi ? "अपडेट" : "Updated"}: ${updatedIst}`
                            : ""}
                          {restoredIst
                            ? `${updatedIst ? " · " : ""}${
                                isHindi ? "पुनर्स्थापित" : "Restored"
                              }: ${restoredIst}`
                            : ""}
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      ) : !hasCmsBlocks ? (
        <div className="text-center py-12 bg-card border border-border/80 rounded-3xl p-6 space-y-4">
          <HelpCircle className="w-10 h-10 text-muted-foreground mx-auto" />
          <div className="space-y-1.5">
            <p className="text-sm font-semibold">
              {articles.length === 0
                ? isHindi
                  ? "सहायता केंद्र के लेख अभी प्रकाशित नहीं हुए हैं।"
                  : "Help Center articles are not yet published."
                : isHindi
                ? "आपकी खोज से कोई सहायता लेख मेल नहीं खाया।"
                : "No Help Center articles match your search."}
            </p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              {articles.length === 0
                ? isHindi
                  ? "वेबमास्टर द्वारा प्रकाशित किए जाने के बाद गाइड यहाँ दिखाई देंगी।"
                  : "Once published by the Webmaster, step-by-step guides and knowledgebase articles will appear here."
                : isHindi
                ? "खोज शब्द हटाकर या दूसरी कैटेगरी चुनकर देखें।"
                : "Try clearing your search or selecting another category."}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            <Link
              href="/groups"
              className="px-4 py-2 rounded-xl bg-muted text-foreground border border-border text-xs font-semibold hover:bg-muted/80 transition"
            >
              {isHindi ? "कम्युनिटी देखें" : "Browse Communities"}
            </Link>
            {canSubmit && (
              <Link
                href="/submit"
                className="px-4 py-2 rounded-xl bg-muted text-foreground border border-border text-xs font-semibold hover:bg-muted/80 transition"
              >
                {isHindi ? "ग्रुप जोड़ें" : "Submit a Group"}
              </Link>
            )}
            <Link
              href="/complaint"
              className="px-4 py-2 rounded-xl bg-muted text-foreground border border-border text-xs font-semibold hover:bg-muted/80 transition"
            >
              {isHindi ? "शिकायत दर्ज करें" : "Report / Complaint"}
            </Link>
          </div>
        </div>
      ) : null}

      <div className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 text-center space-y-4">
        <h2 className="text-xl font-bold">
          {isHindi ? "और सहायता चाहिए?" : "Need more help?"}
        </h2>
        <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
          {isHindi
            ? "यदि आपका सवाल ऊपर शामिल नहीं है, तो हमें संदेश भेजें या सामान्य प्रश्न देखें।"
            : "Send us a message if you need help with a listing, account, or question not covered above."}
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            href="/contact"
            className="inline-flex items-center gap-2 px-6 py-3 bg-primary text-primary-foreground font-bold text-sm rounded-xl hover:bg-primary/90 transition"
          >
            <MessageSquare className="w-4 h-4" />{" "}
            {isHindi ? "हमसे संपर्क करें" : "Contact Us"}
          </Link>
          <Link
            href="/faq"
            className="inline-flex items-center gap-2 px-6 py-3 bg-muted text-foreground border border-border font-bold text-sm rounded-xl hover:bg-muted/80 transition"
          >
            <HelpCircle className="w-4 h-4" />{" "}
            {isHindi ? "सामान्य प्रश्न (FAQ) देखें" : "Browse FAQs"}
          </Link>
        </div>
      </div>
    </div>
  );
}
