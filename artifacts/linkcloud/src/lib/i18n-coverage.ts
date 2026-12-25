import type { CmsPageDocument, CmsSectionBlock, FAQItem, HelpArticle } from "./types";

/**
 * Single-source bilingual (EN / HI) coverage and fallback utilities.
 * Used by public views, edge SEO/JSON-LD builders, Webmaster coverage chips/filters,
 * Live Content Health diagnostics, and offline verification tests.
 */

export const LATIN_BRAND_AND_TECH_ALLOWLIST = [
  "LinkCloud",
  "WhatsApp",
  "Telegram",
  "Discord",
  "Signal",
  "Reddit",
  "YouTube",
  "Instagram",
  "Facebook",
  "X",
  "Twitter",
  "LinkedIn",
  "GitHub",
  "OTP",
  "SEO",
  "URL",
  "URLs",
  "HTTPS",
  "HTTP",
  "DMCA",
  "FAQ",
  "FAQs",
  "CSV",
  "ID",
  "IDs",
  "UID",
  "UI",
  "API",
  "JSON",
  "JSON-LD",
  "HTML",
  "CSS",
  "PDF",
  "JPG",
  "JPEG",
  "PNG",
  "WEBP",
  "SVG",
  "Cloudflare",
  "Turnstile",
  "Firebase",
  "Firestore",
  "Cloudinary",
  "Google",
  "Mailjet",
  "Resend",
  "DPDP",
  "SLA",
  "IST",
  "UTC",
  "2FA",
  "SMTP",
  "DNS",
] as const;

const DEVANAGARI_RE = /[\u0900-\u097F]/;

export function hasDevanagari(text?: string | null): boolean {
  if (typeof text !== "string") return false;
  return DEVANAGARI_RE.test(text);
}

function normalizeForComparison(s: string): string {
  return s.trim().replace(/\s+/g, " ").toLowerCase();
}

const ALLOWLIST_SET = new Set(LATIN_BRAND_AND_TECH_ALLOWLIST.map((t) => t.toLowerCase()));

export function isAllowlistedLatinTerm(text?: string | null): boolean {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  const stripped = trimmed.replace(/[.,:;!?()[\]{}"'`—–\-/]+/g, " ").trim();
  if (!stripped) return true;
  const tokens = stripped.split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((tok) => ALLOWLIST_SET.has(tok.toLowerCase()));
}

export function isIdenticalUntranslatedHindi(en?: string | null, hi?: string | null): boolean {
  if (typeof en !== "string" || typeof hi !== "string") return false;
  const e = normalizeForComparison(en);
  const h = normalizeForComparison(hi);
  if (!e || !h) return false;
  if (e !== h) return false;
  return !isAllowlistedLatinTerm(en);
}

export const HELP_CATEGORY_LABELS_HI: Record<string, string> = {
  "Getting Started": "शुरुआत करें",
  Discovery: "खोज और फ़िल्टर",
  Submissions: "ग्रुप सबमिशन",
  "Safety & Privacy": "सुरक्षा और गोपनीयता",
  "Safety & Reports": "सुरक्षा और रिपोर्ट",
  Troubleshooting: "समस्या निवारण",
  "Account & Access": "अकाउंट और लॉगिन",
  "Member Submissions": "सदस्य सबमिशन",
  "Account Features": "अकाउंट सुविधाएँ",
  "Webmaster Operations": "वेबमास्टर संचालन",
  "Webmaster Settings": "वेबमास्टर सेटिंग्स",
  "Content & Knowledgebase": "सामग्री और सहायता केंद्र",
  "SEO & Verification": "SEO और सत्यापन",
  "Security & Operations": "सुरक्षा और संचालन",
  General: "सामान्य",
};

export function getLocalizedHelpCategory(
  category?: string | null,
  lang: "en" | "hi" = "en",
  explicitCategoryHi?: string | null
): string {
  const en = (category || "").trim();
  if (lang !== "hi") return en || "General";
  const hi = (explicitCategoryHi || "").trim();
  if (hi) return hi;
  return HELP_CATEGORY_LABELS_HI[en] || en || "सामान्य";
}

export const FAQ_CATEGORY_MAP_EN_TO_HI: Record<string, string> = {
  General: "सामान्य",
  Discovery: "खोज और फ़िल्टर",
  Account: "अकाउंट",
  Submissions: "ग्रुप सबमिशन",
  "Safety & Reports": "सुरक्षा और रिपोर्ट",
  "Privacy & Policies": "गोपनीयता और नीतियाँ",
  Support: "सहायता",
};

export const FAQ_CATEGORY_MAP_HI_TO_EN: Record<string, string> = {
  "सामान्य (General)": "General",
  "सामान्य": "General",
  "खोज और फ़िल्टर (Discovery)": "Discovery",
  "खोज और फ़िल्टर": "Discovery",
  "अकाउंट (Account)": "Account",
  "अकाउंट": "Account",
  "ग्रुप सबमिशन (Submissions)": "Submissions",
  "ग्रुप सबमिशन": "Submissions",
  "सुरक्षा और रिपोर्ट (Safety & Reports)": "Safety & Reports",
  "सुरक्षा और रिपोर्ट": "Safety & Reports",
  "गोपनीयता और नीतियां (Privacy & Policies)": "Privacy & Policies",
  "गोपनीयता और नीतियाँ (Privacy & Policies)": "Privacy & Policies",
  "गोपनीयता और नीतियाँ": "Privacy & Policies",
  "सहायता (Support)": "Support",
  "सहायता": "Support",
};

export interface TranslationCoverageSummary {
  hasEn: boolean;
  hasHi: boolean;
  missingEnFields: string[];
  missingHiFields: string[];
  identicalFields: string[];
}

export type TranslationCoverageFilter = "all" | "missing_hi" | "missing_en" | "complete";

export function matchesCoverageFilter(
  cov: TranslationCoverageSummary,
  filter: TranslationCoverageFilter
): boolean {
  if (filter === "missing_hi") return !cov.hasHi || cov.missingHiFields.length > 0;
  if (filter === "missing_en") return !cov.hasEn || cov.missingEnFields.length > 0;
  if (filter === "complete") {
    return (
      cov.hasEn &&
      cov.hasHi &&
      cov.missingEnFields.length === 0 &&
      cov.missingHiFields.length === 0
    );
  }
  return true;
}

export function getCmsBlockTranslationCoverage(
  blocks?: CmsSectionBlock[],
  blocksHi?: CmsSectionBlock[]
): { missingHiHeadings: number; emptyHiBlocks: number } {
  const enArr = Array.isArray(blocks) ? blocks : [];
  const hiArr = Array.isArray(blocksHi) ? blocksHi : [];
  if (enArr.length === 0 && hiArr.length === 0) {
    return { missingHiHeadings: 0, emptyHiBlocks: 0 };
  }
  const enHeadings = enArr.filter((b) => typeof b?.heading === "string" && b.heading.trim().length > 0).length;
  const hiHeadings = hiArr.filter((b) => typeof b?.heading === "string" && b.heading.trim().length > 0).length;
  const missingHiHeadings = Math.max(0, enHeadings - hiHeadings);
  const emptyHiBlocks = hiArr.filter((b) => {
    const hasHeading = Boolean(b?.heading?.trim());
    const hasText = Boolean(b?.text?.trim());
    const hasItems = Array.isArray(b?.items) && b.items.some((i) => typeof i === "string" && i.trim().length > 0);
    const hasSteps =
      Array.isArray(b?.steps) &&
      b.steps.some((s) => Boolean(s?.title?.trim() || s?.description?.trim()));
    const hasUrl = Boolean(b?.url?.trim() && b?.label?.trim());
    const hasContact = Boolean(b?.contactEmail?.trim() || b?.contactNote?.trim());
    return !hasHeading && !hasText && !hasItems && !hasSteps && !hasUrl && !hasContact;
  }).length;
  return { missingHiHeadings, emptyHiBlocks };
}

export function getCmsPageTranslationCoverage(
  page?: Partial<CmsPageDocument> | null
): TranslationCoverageSummary {
  if (!page) {
    return {
      hasEn: false,
      hasHi: false,
      missingEnFields: ["title", "description"],
      missingHiFields: ["titleHi", "descriptionHi"],
      identicalFields: [],
    };
  }
  const missingEnFields: string[] = [];
  const missingHiFields: string[] = [];
  const identicalFields: string[] = [];

  const title = (page.title || "").trim();
  const titleHi = (page.titleHi || "").trim();
  if (!title) missingEnFields.push("title");
  if (!titleHi) missingHiFields.push("titleHi");
  else if (isIdenticalUntranslatedHindi(title, titleHi)) identicalFields.push("titleHi");

  const subtitle = (page.subtitle || "").trim();
  const subtitleHi = (page.subtitleHi || "").trim();
  if (subtitle && !subtitleHi) missingHiFields.push("subtitleHi");
  if (!subtitle && subtitleHi) missingEnFields.push("subtitle");
  if (isIdenticalUntranslatedHindi(subtitle, subtitleHi)) identicalFields.push("subtitleHi");

  const description = (page.description || "").trim();
  const descriptionHi = (page.descriptionHi || "").trim();
  if (!description) missingEnFields.push("description");
  if (!descriptionHi) missingHiFields.push("descriptionHi");
  else if (isIdenticalUntranslatedHindi(description, descriptionHi)) identicalFields.push("descriptionHi");

  const blocks = Array.isArray(page.blocks) ? page.blocks : [];
  const blocksHi = Array.isArray(page.blocksHi) ? page.blocksHi : [];
  if (blocks.length > 0 && blocksHi.length === 0) {
    missingHiFields.push("blocksHi");
  } else {
    const bc = getCmsBlockTranslationCoverage(blocks, blocksHi);
    if (bc.missingHiHeadings > 0) missingHiFields.push("blocksHi.headings");
    if (bc.emptyHiBlocks > 0) missingHiFields.push("blocksHi.empty");
  }
  if (blocksHi.length > 0 && blocks.length === 0) missingEnFields.push("blocks");

  const seoTitle = (page.seo?.seoTitle || "").trim();
  const seoTitleHi = (page.seo?.seoTitleHi || "").trim();
  if (seoTitle && !seoTitleHi) missingHiFields.push("seo.seoTitleHi");
  else if (isIdenticalUntranslatedHindi(seoTitle, seoTitleHi)) identicalFields.push("seo.seoTitleHi");

  const seoDesc = (page.seo?.seoDescription || "").trim();
  const seoDescHi = (page.seo?.seoDescriptionHi || "").trim();
  if (seoDesc && !seoDescHi) missingHiFields.push("seo.seoDescriptionHi");
  else if (isIdenticalUntranslatedHindi(seoDesc, seoDescHi)) identicalFields.push("seo.seoDescriptionHi");

  const hasEn = Boolean(title || description || blocks.length > 0);
  const hasHi = Boolean(titleHi || descriptionHi || blocksHi.length > 0);

  return { hasEn, hasHi, missingEnFields, missingHiFields, identicalFields };
}

export interface LocalizedFaqContent {
  question: string;
  answer: string;
  category: string;
  activeLang: "en" | "hi";
  isFallback: boolean;
}

/**
 * Resolves a FAQ's English or Hindi copy backward-compatibly.
 * Supports:
 * - New bilingual records (`questionEn`/`answerEn` + `questionHi`/`answerHi`)
 * - Legacy single-language Hindi records (`question`/`answer` in Devanagari)
 * - Legacy single-language English records (`question`/`answer` in Latin script)
 */
export function resolveFaqTranslations(faq: Partial<FAQItem>): {
  en: { question: string; answer: string; category: string };
  hi: { question: string; answer: string; category: string };
} {
  const baseQ = (faq.question || "").trim();
  const baseA = (faq.answer || "").trim();
  const baseC = (faq.category || "").trim();
  const baseIsHi = hasDevanagari(baseQ) || hasDevanagari(baseA);

  const qHi = (faq.questionHi || "").trim() || (baseIsHi ? baseQ : "");
  const aHi = (faq.answerHi || "").trim() || (baseIsHi ? baseA : "");
  const cHi =
    (faq.categoryHi || "").trim() ||
    (baseIsHi ? baseC : FAQ_CATEGORY_MAP_EN_TO_HI[baseC] || "");

  const qEn = (faq.questionEn || "").trim() || (!baseIsHi ? baseQ : "");
  const aEn = (faq.answerEn || "").trim() || (!baseIsHi ? baseA : "");
  const cEn =
    (faq.categoryEn || "").trim() ||
    (!baseIsHi ? baseC : FAQ_CATEGORY_MAP_HI_TO_EN[baseC] || "");

  return {
    en: { question: qEn, answer: aEn, category: cEn },
    hi: { question: qHi, answer: aHi, category: cHi },
  };
}

export function getLocalizedFaqContent(
  faq: Partial<FAQItem>,
  lang: "en" | "hi" = "en"
): LocalizedFaqContent {
  const both = resolveFaqTranslations(faq);
  if (lang === "hi") {
    if (both.hi.question && both.hi.answer) {
      return {
        question: both.hi.question,
        answer: both.hi.answer,
        category: both.hi.category || both.en.category || "सामान्य",
        activeLang: "hi",
        isFallback: false,
      };
    }
    return {
      question: both.hi.question || both.en.question || (faq.question || "").trim(),
      answer: both.hi.answer || both.en.answer || (faq.answer || "").trim(),
      category: both.hi.category || both.en.category || "General",
      activeLang: both.hi.question ? "hi" : "en",
      isFallback: Boolean(both.en.question),
    };
  }
  if (both.en.question && both.en.answer) {
    return {
      question: both.en.question,
      answer: both.en.answer,
      category: both.en.category || both.hi.category || "General",
      activeLang: "en",
      isFallback: false,
    };
  }
  return {
    question: both.en.question || both.hi.question || (faq.question || "").trim(),
    answer: both.en.answer || both.hi.answer || (faq.answer || "").trim(),
    category: both.en.category || both.hi.category || "General",
    activeLang: both.en.question ? "en" : "hi",
    isFallback: Boolean(both.hi.question),
  };
}

export function getFaqTranslationCoverage(faq: Partial<FAQItem>): TranslationCoverageSummary {
  const both = resolveFaqTranslations(faq);
  const missingEnFields: string[] = [];
  const missingHiFields: string[] = [];
  const identicalFields: string[] = [];

  if (!both.en.question) missingEnFields.push("questionEn");
  if (!both.en.answer) missingEnFields.push("answerEn");
  if (!both.hi.question) missingHiFields.push("questionHi");
  if (!both.hi.answer) missingHiFields.push("answerHi");

  if (isIdenticalUntranslatedHindi(both.en.question, both.hi.question)) {
    identicalFields.push("questionHi");
  }
  if (isIdenticalUntranslatedHindi(both.en.answer, both.hi.answer)) {
    identicalFields.push("answerHi");
  }

  return {
    hasEn: Boolean(both.en.question && both.en.answer),
    hasHi: Boolean(both.hi.question && both.hi.answer),
    missingEnFields,
    missingHiFields,
    identicalFields,
  };
}

export function getHelpArticleTranslationCoverage(
  article: Partial<HelpArticle>
): TranslationCoverageSummary {
  const missingEnFields: string[] = [];
  const missingHiFields: string[] = [];
  const identicalFields: string[] = [];

  const title = (article.title || "").trim();
  const content = (article.content || "").trim();
  const titleHi = (article.titleHi || "").trim();
  const contentHi = (article.contentHi || "").trim();

  if (!title) missingEnFields.push("title");
  if (!content) missingEnFields.push("content");
  if (!titleHi) missingHiFields.push("titleHi");
  if (!contentHi) missingHiFields.push("contentHi");

  if (isIdenticalUntranslatedHindi(title, titleHi)) identicalFields.push("titleHi");
  if (isIdenticalUntranslatedHindi(content, contentHi)) identicalFields.push("contentHi");

  const summary = (article.summary || "").trim();
  const summaryHi = (article.summaryHi || "").trim();
  if (summary && !summaryHi) missingHiFields.push("summaryHi");
  else if (isIdenticalUntranslatedHindi(summary, summaryHi)) identicalFields.push("summaryHi");

  const stepsLen = Array.isArray(article.steps) ? article.steps.length : 0;
  const stepsHiLen = Array.isArray(article.stepsHi) ? article.stepsHi.length : 0;
  if (stepsLen > 0 && stepsHiLen === 0) missingHiFields.push("stepsHi");

  return {
    hasEn: Boolean(title && content),
    hasHi: Boolean(titleHi && contentHi),
    missingEnFields,
    missingHiFields,
    identicalFields,
  };
}
