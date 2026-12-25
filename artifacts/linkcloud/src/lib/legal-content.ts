import type {
  CmsPageDocument,
  CmsPageSlug,
  CmsSectionBlock,
} from "./types";

// ─── W1: Internal Editorial Notice Detection & Public Sanitizer ──────────────

export const INTERNAL_EDITORIAL_PHRASES_EN: readonly string[] = [
  "draft legal notice",
  "draft legal agreement",
  "draft privacy policy",
  "draft disclaimer",
  "draft copyright",
  "requires owner review",
  "owner review required",
  "confirm designated privacy/grievance contact details",
  "confirm designated privacy",
  "confirm designated grievance",
  "internal review note",
  "editorial note for owner",
  "not legal advice",
  "placeholder for legal review",
  "remove before publishing",
  "verify before publishing",
  "owner must verify",
  "website owner to verify",
  "website owner should verify",
];

export const INTERNAL_EDITORIAL_PHRASES_HI: readonly string[] = [
  "ड्राफ्ट कानूनी सूचना",
  "ड्राफ्ट कानूनी समझौता",
  "ड्राफ्ट कानूनी",
  "ड्राफ्ट गोपनीयता नीति",
  "ड्राफ्ट गोपनीयता",
  "ड्राफ्ट अस्वीकरण",
  "ड्राफ्ट कॉपीराइट",
  "मालिक की समीक्षा आवश्यक",
  "स्वामी की समीक्षा आवश्यक",
  "प्रकाशित करने से पहले समीक्षा",
  "गोपनीयता/शिकायत संपर्क विवरण की पुष्टि",
  "संपर्क विवरण की पुष्टि करें",
  "कानूनी सलाह नहीं",
  "आंतरिक समीक्षा नोट",
];

export const INTERNAL_EDITORIAL_REGEXES: readonly RegExp[] = [
  /\bdraft\s+legal\s*(notice|agreement)?\b/i,
  /\bdraft\s+privacy\s*policy\b/i,
  /\bdraft\s+disclaimer\b/i,
  /\bdraft\s+copyright(\s+procedure|\s+policy)?\b/i,
  /\bdraft\s+terms(\s*(?:&|and)\s*conditions)?\b/i,
  /\brequires?\s+owner\s+review\b/i,
  /\bowner\s+review\s+required\b/i,
  /\bconfirm\s+designated\s+(?:privacy|grievance|legal|copyright)(?:\/(?:privacy|grievance|legal|copyright))?\s+contact\s+details\b/i,
  /\bnot\s+legal\s+advice\b/i,
  /\binternal\s+review\s+note\b/i,
  /\bwebsite\s+owner\s+(?:must|should|to)\s+(?:verify|confirm|replace)\b/i,
  /\bowner\s+must\s+(?:verify|confirm|replace)\b/i,
  /^\s*draft\s*:/i,
  /ड्राफ्ट\s+(?:कानूनी|गोपनीयता|अस्वीकरण|कॉपीराइट|नियम)/,
  /(?:मालिक|स्वामी)\s+की\s+समीक्षा\s+आवश्यक/,
  /प्रकाशित\s+करने\s+से\s+पहले\s+(?:मालिक|स्वामी|कानूनी)\s+समीक्षा/,
  /गोपनीयता\s*\/\s*शिकायत\s+संपर्क\s+विवरण\s+की\s+पुष्टि/,
  /कानूनी\s+सलाह\s+नहीं/,
  /आंतरिक\s+समीक्षा\s+नोट/,
];

export function containsInternalEditorialPhrase(raw?: string | null): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (INTERNAL_EDITORIAL_PHRASES_EN.some((p) => lower.includes(p))) return true;
  if (INTERNAL_EDITORIAL_PHRASES_HI.some((p) => trimmed.includes(p))) return true;
  return INTERNAL_EDITORIAL_REGEXES.some((re) => re.test(trimmed));
}

export function findMatchedInternalEditorialPhrases(raw?: string | null): string[] {
  if (typeof raw !== "string") return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const lower = trimmed.toLowerCase();
  const hits = new Set<string>();
  for (const p of INTERNAL_EDITORIAL_PHRASES_EN) {
    if (lower.includes(p)) hits.add(p);
  }
  for (const p of INTERNAL_EDITORIAL_PHRASES_HI) {
    if (trimmed.includes(p)) hits.add(p);
  }
  for (const re of INTERNAL_EDITORIAL_REGEXES) {
    const m = trimmed.match(re);
    if (m?.[0]) hits.add(m[0].trim());
  }
  return Array.from(hits);
}

export function isInternalEditorialSubtitle(raw?: string | null): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("draft ") || lower.startsWith("draft:") || trimmed.startsWith("ड्राफ्ट ")) {
    return true;
  }
  return containsInternalEditorialPhrase(trimmed);
}

/**
 * Strips individual sentences that carry internal editorial/draft boilerplate
 * while preserving all surrounding genuine legal text verbatim.
 */
export function stripInternalEditorialSentences(raw?: string | null): string {
  if (typeof raw !== "string") return "";
  const text = raw.trim();
  if (!text) return "";
  if (!containsInternalEditorialPhrase(text)) return text;

  const lines = text.split(/\n+/);
  const keptLines: string[] = [];
  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;
    if (!containsInternalEditorialPhrase(trimmedLine)) {
      keptLines.push(trimmedLine);
      continue;
    }
    // Split on English periods/!/? or Devanagari danda (।) preserving punctuation
    const sentences = trimmedLine.split(/(?<=[.!?।])\s+/);
    const keptSentences = sentences.filter((s) => s.trim() && !containsInternalEditorialPhrase(s));
    if (keptSentences.length > 0) {
      keptLines.push(keptSentences.join(" ").trim());
    }
  }
  return keptLines.join("\n").trim();
}

export function isInternalEditorialBlock(block: CmsSectionBlock | null | undefined): boolean {
  if (!block) return true;
  const heading = String(block.heading || "").trim();
  const text = String(block.text || "").trim();
  const combined = `${heading} ${text}`.trim();

  if (block.type === "notice") {
    return containsInternalEditorialPhrase(combined) || heading.toLowerCase().startsWith("draft ") || heading.startsWith("ड्राफ्ट ");
  }
  if (block.type === "heading") {
    return containsInternalEditorialPhrase(combined) || combined.toLowerCase().startsWith("draft ") || combined.startsWith("ड्राफ्ट ");
  }
  // If a paragraph is strictly an editorial warning with zero remaining genuine text, drop it
  if (block.type === "paragraph") {
    const cleanedHeading = isInternalEditorialSubtitle(heading) ? "" : heading;
    const cleanedText = stripInternalEditorialSentences(text);
    return !cleanedHeading && !cleanedText;
  }
  return false;
}

export function sanitizePublicCmsBlocks(
  blocks?: CmsSectionBlock[] | null
): CmsSectionBlock[] {
  if (!Array.isArray(blocks)) return [];
  const out: CmsSectionBlock[] = [];
  for (const block of blocks) {
    if (!block || isInternalEditorialBlock(block)) continue;
    const next: CmsSectionBlock = { ...block };

    if (typeof next.heading === "string" && isInternalEditorialSubtitle(next.heading)) {
      delete next.heading;
    }
    if (typeof next.text === "string" && containsInternalEditorialPhrase(next.text)) {
      next.text = stripInternalEditorialSentences(next.text);
    }
    if (typeof next.contactNote === "string" && containsInternalEditorialPhrase(next.contactNote)) {
      next.contactNote = stripInternalEditorialSentences(next.contactNote);
    }
    if (typeof next.question === "string" && containsInternalEditorialPhrase(next.question)) {
      next.question = stripInternalEditorialSentences(next.question);
    }
    if (typeof next.answer === "string" && containsInternalEditorialPhrase(next.answer)) {
      next.answer = stripInternalEditorialSentences(next.answer);
    }
    if (Array.isArray(next.items)) {
      next.items = next.items
        .map((item) => stripInternalEditorialSentences(item))
        .filter(Boolean);
    }
    if (Array.isArray(next.steps)) {
      next.steps = next.steps
        .map((step) => ({
          title: stripInternalEditorialSentences(step?.title || ""),
          description: stripInternalEditorialSentences(step?.description || ""),
        }))
        .filter((s) => s.title || s.description);
    }

    // Avoid emitting completely empty blocks after stripping editorial lines
    if (next.type === "paragraph" && !next.heading && !next.text) continue;
    if ((next.type === "bullet_list" || next.type === "numbered_list") && (!next.items || next.items.length === 0) && !next.heading) continue;
    if (next.type === "steps" && (!next.steps || next.steps.length === 0) && !next.heading) continue;
    if (next.type === "heading" && !next.text && !next.heading) continue;
    out.push(next);
  }
  return out;
}

// ─── W2: Owner Facts & Single-Source Token Resolution ────────────────────────

export type LegalOwnerFactPageSlug = "privacy" | "terms" | "dmca" | "disclaimer";

export const LEGAL_OWNER_FACT_SLUGS: readonly LegalOwnerFactPageSlug[] = [
  "privacy",
  "terms",
  "dmca",
  "disclaimer",
] as const;

export interface LegalOwnerFacts {
  operatorName: string;
  legalContactEmail: string;
  contactEmailConfirmed: boolean;
  grievanceContact: string;
  jurisdiction: string;
  minimumAge: string;
  breachNotification: string;
  effectiveDates: Partial<Record<LegalOwnerFactPageSlug, string | null>>;
  updatedAt?: string | null;
  updatedByUid?: string | null;
  updatedByEmail?: string | null;
}

export const LEGAL_OWNER_FACTS_DOC_PATH = "settings/legal_owner_facts";

export const DEFAULT_LEGAL_OWNER_FACTS: LegalOwnerFacts = {
  operatorName: "",
  legalContactEmail: "",
  contactEmailConfirmed: false,
  grievanceContact: "",
  jurisdiction: "",
  minimumAge: "",
  breachNotification: "",
  effectiveDates: {
    privacy: null,
    terms: null,
    dmca: null,
    disclaimer: null,
  },
  updatedAt: null,
  updatedByUid: null,
  updatedByEmail: null,
};

export type LegalTokenKey =
  | "operatorName"
  | "contactEmail"
  | "grievanceContact"
  | "jurisdiction"
  | "minimumAge"
  | "breachNotification"
  | "effectiveDate";

export const LEGAL_TOKEN_LABELS: Record<LegalTokenKey, string> = {
  operatorName: "Operator / Entity Name",
  contactEmail: "Confirmed Legal Contact Email",
  grievanceContact: "Grievance Contact (Optional)",
  jurisdiction: "Governing Court / Jurisdiction",
  minimumAge: "Minimum Age Requirement",
  breachNotification: "Breach Notification Policy",
  effectiveDate: "Page Effective Date",
};

const PLACEHOLDER_EMAIL_RE = /(?:@example\.(?:com|org|net)|@your-?domain\.|@linkcloud\.in$|your[-_.]?email@|placeholder@|test@example|noreply@|no-reply@)/i;
const STRICT_EMAIL_BASIC_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isPlaceholderOrLegacyEmail(email?: string | null): boolean {
  if (typeof email !== "string") return true;
  const trimmed = email.trim().toLowerCase();
  if (!trimmed || !STRICT_EMAIL_BASIC_RE.test(trimmed)) return true;
  if (trimmed.endsWith("@linkcloud.in") || trimmed.includes(".linkcloud.in")) return true;
  return PLACEHOLDER_EMAIL_RE.test(trimmed);
}

export function isSafeConfirmedLegalEmail(facts?: Partial<LegalOwnerFacts> | null): boolean {
  if (!facts || facts.contactEmailConfirmed !== true) return false;
  return !isPlaceholderOrLegacyEmail(facts.legalContactEmail);
}

export function normalizeDateOnly(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const d = new Date(`${trimmed}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) return trimmed;
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function cleanFactString(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/<[^>]*>/g, "")
    .trim()
    .slice(0, maxLen);
}

export function normalizeLegalOwnerFacts(raw?: Record<string, any> | null): LegalOwnerFacts {
  const src = raw && typeof raw === "object" ? raw : {};
  const rawDates =
    src.effectiveDates && typeof src.effectiveDates === "object" ? src.effectiveDates : {};
  return {
    operatorName: cleanFactString(src.operatorName, 160),
    legalContactEmail: cleanFactString(src.legalContactEmail, 160).toLowerCase(),
    contactEmailConfirmed: src.contactEmailConfirmed === true,
    grievanceContact: cleanFactString(src.grievanceContact, 240),
    jurisdiction: cleanFactString(src.jurisdiction, 240),
    minimumAge: cleanFactString(src.minimumAge, 160),
    breachNotification: cleanFactString(src.breachNotification, 400),
    effectiveDates: {
      privacy: normalizeDateOnly(rawDates.privacy),
      terms: normalizeDateOnly(rawDates.terms),
      dmca: normalizeDateOnly(rawDates.dmca),
      disclaimer: normalizeDateOnly(rawDates.disclaimer),
    },
    updatedAt: typeof src.updatedAt === "string" ? src.updatedAt : null,
    updatedByUid: typeof src.updatedByUid === "string" ? src.updatedByUid : null,
    updatedByEmail: typeof src.updatedByEmail === "string" ? src.updatedByEmail : null,
  };
}

export function getResolvedTokenMap(
  facts: Partial<LegalOwnerFacts> | null | undefined,
  slug?: CmsPageSlug | string | null,
  pageEffectiveDate?: string | null
): Record<LegalTokenKey, string> {
  const normalized = normalizeLegalOwnerFacts(facts as any);
  const confirmedEmail = isSafeConfirmedLegalEmail(normalized)
    ? normalized.legalContactEmail
    : "";
  const effectiveForSlug =
    slug && (LEGAL_OWNER_FACT_SLUGS as readonly string[]).includes(slug)
      ? normalized.effectiveDates[slug as LegalOwnerFactPageSlug] || null
      : null;
  const resolvedEffective = effectiveForSlug || normalizeDateOnly(pageEffectiveDate) || "";

  return {
    operatorName: normalized.operatorName,
    contactEmail: confirmedEmail,
    grievanceContact: normalized.grievanceContact,
    jurisdiction: normalized.jurisdiction,
    minimumAge: normalized.minimumAge,
    breachNotification: normalized.breachNotification,
    effectiveDate: resolvedEffective,
  };
}

const TOKEN_RE = /\{\{\s*(operatorName|contactEmail|grievanceContact|jurisdiction|minimumAge|breachNotification|effectiveDate)\s*\}\}/g;

export function findTokensInText(raw?: string | null): LegalTokenKey[] {
  if (typeof raw !== "string" || !raw.includes("{{")) return [];
  const found = new Set<LegalTokenKey>();
  const re = new RegExp(TOKEN_RE.source, "g");
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    found.add(match[1] as LegalTokenKey);
  }
  return Array.from(found);
}

/**
 * Resolves {{token}} placeholders in text.
 * - In public mode (`omitUnresolved = true`): removes ONLY the sentence(s)
 *   containing any unresolved token so visitors never see raw `{{...}}`.
 * - In Webmaster preview (`omitUnresolved = false`): replaces resolved tokens
 *   and leaves unresolved tokens clearly visible for review.
 */
export function resolveLegalTokensInText(
  raw: string | undefined | null,
  tokenMap: Record<LegalTokenKey, string>,
  omitUnresolved: boolean
): string {
  if (typeof raw !== "string") return "";
  if (!raw.includes("{{")) return raw;

  if (!omitUnresolved) {
    return raw.replace(new RegExp(TOKEN_RE.source, "g"), (full, key: LegalTokenKey) => {
      return tokenMap[key] ? tokenMap[key] : full;
    });
  }

  const lines = raw.split(/\n+/);
  const keptLines: string[] = [];
  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;
    const sentences = trimmedLine.split(/(?<=[.!?।])\s+/);
    const keptSentences: string[] = [];
    for (const sentence of sentences) {
      const tokens = findTokensInText(sentence);
      if (tokens.some((t) => !tokenMap[t])) {
        // Omit ONLY the sentence referencing a missing Owner Fact
        continue;
      }
      const replaced = sentence.replace(
        new RegExp(TOKEN_RE.source, "g"),
        (_full, key: LegalTokenKey) => tokenMap[key] || ""
      );
      if (replaced.trim()) keptSentences.push(replaced.trim());
    }
    if (keptSentences.length > 0) {
      keptLines.push(keptSentences.join(" "));
    }
  }
  return keptLines.join("\n").trim();
}

export function collectTokensInBlocks(blocks?: CmsSectionBlock[] | null): LegalTokenKey[] {
  if (!Array.isArray(blocks)) return [];
  const found = new Set<LegalTokenKey>();
  for (const b of blocks) {
    for (const field of [
      b?.heading,
      b?.text,
      b?.label,
      b?.question,
      b?.answer,
      b?.contactEmail,
      b?.contactNote,
    ]) {
      for (const t of findTokensInText(field)) found.add(t);
    }
    if (Array.isArray(b?.items)) {
      for (const item of b.items) {
        for (const t of findTokensInText(item)) found.add(t);
      }
    }
    if (Array.isArray(b?.steps)) {
      for (const step of b.steps) {
        for (const t of findTokensInText(step?.title)) found.add(t);
        for (const t of findTokensInText(step?.description)) found.add(t);
      }
    }
  }
  return Array.from(found);
}

export function listMissingOwnerFactTokens(
  page: Partial<CmsPageDocument> | null | undefined,
  facts: Partial<LegalOwnerFacts> | null | undefined
): LegalTokenKey[] {
  if (!page) return [];
  const tokenMap = getResolvedTokenMap(facts, page.slug, page.effectiveDate);
  const used = new Set<LegalTokenKey>();
  for (const t of [
    ...findTokensInText(page.title),
    ...findTokensInText(page.subtitle),
    ...findTokensInText(page.description),
    ...findTokensInText(page.titleHi),
    ...findTokensInText(page.subtitleHi),
    ...findTokensInText(page.descriptionHi),
    ...collectTokensInBlocks(page.blocks),
    ...collectTokensInBlocks(page.blocksHi),
  ]) {
    used.add(t);
  }
  return Array.from(used).filter((k) => !tokenMap[k]);
}

export function resolveLegalTokensInBlocks(
  blocks: CmsSectionBlock[] | undefined | null,
  tokenMap: Record<LegalTokenKey, string>,
  omitUnresolved: boolean,
  contactEmailAllowed: boolean
): CmsSectionBlock[] {
  if (!Array.isArray(blocks)) return [];
  const out: CmsSectionBlock[] = [];
  for (const block of blocks) {
    if (!block) continue;
    const next: CmsSectionBlock = { ...block };

    if (typeof next.heading === "string") {
      next.heading = resolveLegalTokensInText(next.heading, tokenMap, omitUnresolved);
    }
    if (typeof next.text === "string") {
      next.text = resolveLegalTokensInText(next.text, tokenMap, omitUnresolved);
    }
    if (typeof next.label === "string") {
      next.label = resolveLegalTokensInText(next.label, tokenMap, omitUnresolved);
    }
    if (typeof next.question === "string") {
      next.question = resolveLegalTokensInText(next.question, tokenMap, omitUnresolved);
    }
    if (typeof next.answer === "string") {
      next.answer = resolveLegalTokensInText(next.answer, tokenMap, omitUnresolved);
    }
    if (typeof next.contactNote === "string") {
      next.contactNote = resolveLegalTokensInText(next.contactNote, tokenMap, omitUnresolved);
    }
    if (Array.isArray(next.items)) {
      next.items = next.items
        .map((item) => resolveLegalTokensInText(item, tokenMap, omitUnresolved))
        .filter(Boolean);
    }
    if (Array.isArray(next.steps)) {
      next.steps = next.steps
        .map((step) => ({
          title: resolveLegalTokensInText(step?.title || "", tokenMap, omitUnresolved),
          description: resolveLegalTokensInText(step?.description || "", tokenMap, omitUnresolved),
        }))
        .filter((s) => s.title || s.description);
    }

    if (next.type === "contact_info") {
      const rawEmail = typeof next.contactEmail === "string" ? next.contactEmail.trim() : "";
      if (rawEmail.includes("{{")) {
        next.contactEmail = tokenMap.contactEmail || "";
      } else if (omitUnresolved && rawEmail) {
        // Public output NEVER displays an unconfirmed, placeholder, or legacy-domain email
        if (!contactEmailAllowed || isPlaceholderOrLegacyEmail(rawEmail)) {
          next.contactEmail = "";
        }
      }
      if (!next.contactEmail && omitUnresolved && !next.contactNote && !next.heading) {
        continue;
      }
    }

    if (omitUnresolved) {
      if (next.type === "paragraph" && !next.text) continue;
      if ((next.type === "bullet_list" || next.type === "numbered_list") && (!next.items || next.items.length === 0)) continue;
      if (next.type === "steps" && (!next.steps || next.steps.length === 0)) continue;
      if (next.type === "heading" && !next.text && !next.heading) continue;
    }

    out.push(next);
  }
  return out;
}

// ─── Combined Public Page Sanitizer (Single Source: API + Edge + Client) ────

export function sanitizePublicCmsSummary(raw: {
  title?: string;
  subtitle?: string;
  description?: string;
  seo?: Record<string, any> | null;
}) {
  const safeSubtitle = isInternalEditorialSubtitle(raw.subtitle)
    ? ""
    : stripInternalEditorialSentences(raw.subtitle || "");
  const safeDescription = stripInternalEditorialSentences(raw.description || "");
  const rawSeo = raw.seo && typeof raw.seo === "object" ? { ...raw.seo } : undefined;
  if (rawSeo) {
    if (typeof rawSeo.seoDescription === "string") {
      rawSeo.seoDescription = stripInternalEditorialSentences(rawSeo.seoDescription);
    }
    if (typeof rawSeo.ogDescription === "string") {
      rawSeo.ogDescription = stripInternalEditorialSentences(rawSeo.ogDescription);
    }
    if (typeof rawSeo.seoTitle === "string" && isInternalEditorialSubtitle(rawSeo.seoTitle)) {
      rawSeo.seoTitle = stripInternalEditorialSentences(rawSeo.seoTitle);
    }
  }
  return {
    title:
      typeof raw.title === "string" && isInternalEditorialSubtitle(raw.title)
        ? stripInternalEditorialSentences(raw.title)
        : raw.title || "",
    subtitle: safeSubtitle,
    description: safeDescription,
    seo: rawSeo,
  };
}

export function sanitizeAndResolvePublicCmsPage<T extends Record<string, any>>(
  rawPage: T,
  ownerFacts?: Partial<LegalOwnerFacts> | null
): T {
  const slug = rawPage.slug as CmsPageSlug;
  const tokenMap = getResolvedTokenMap(ownerFacts, slug, rawPage.effectiveDate);
  const emailAllowed = isSafeConfirmedLegalEmail(ownerFacts);

  const sanitizedBlocks = sanitizePublicCmsBlocks(rawPage.blocks);
  const resolvedBlocks = resolveLegalTokensInBlocks(sanitizedBlocks, tokenMap, true, emailAllowed);

  const sanitizedBlocksHi = sanitizePublicCmsBlocks(rawPage.blocksHi);
  const resolvedBlocksHi = resolveLegalTokensInBlocks(
    sanitizedBlocksHi,
    tokenMap,
    true,
    emailAllowed
  );

  const cleanEn = sanitizePublicCmsSummary({
    title: rawPage.title,
    subtitle: rawPage.subtitle,
    description: rawPage.description,
    seo: rawPage.seo,
  });

  const cleanTitleEn = resolveLegalTokensInText(cleanEn.title, tokenMap, true) || rawPage.title;
  const cleanSubtitleEn = resolveLegalTokensInText(cleanEn.subtitle, tokenMap, true);
  const cleanDescEn = resolveLegalTokensInText(cleanEn.description, tokenMap, true);

  const cleanTitleHi =
    typeof rawPage.titleHi === "string"
      ? resolveLegalTokensInText(
          isInternalEditorialSubtitle(rawPage.titleHi)
            ? stripInternalEditorialSentences(rawPage.titleHi)
            : rawPage.titleHi,
          tokenMap,
          true
        )
      : undefined;
  const cleanSubtitleHi =
    typeof rawPage.subtitleHi === "string"
      ? resolveLegalTokensInText(
          isInternalEditorialSubtitle(rawPage.subtitleHi)
            ? ""
            : stripInternalEditorialSentences(rawPage.subtitleHi),
          tokenMap,
          true
        )
      : undefined;
  const cleanDescHi =
    typeof rawPage.descriptionHi === "string"
      ? resolveLegalTokensInText(
          stripInternalEditorialSentences(rawPage.descriptionHi),
          tokenMap,
          true
        )
      : undefined;

  const cleanSeo = cleanEn.seo
    ? {
        ...cleanEn.seo,
        ...(typeof cleanEn.seo.seoDescription === "string"
          ? { seoDescription: resolveLegalTokensInText(cleanEn.seo.seoDescription, tokenMap, true) }
          : {}),
        ...(typeof cleanEn.seo.ogDescription === "string"
          ? { ogDescription: resolveLegalTokensInText(cleanEn.seo.ogDescription, tokenMap, true) }
          : {}),
      }
    : rawPage.seo;

  // Strip strictly private review fields AND raw Hindi fields before conditionally re-attaching sanitized values
  const clone: Record<string, any> = { ...rawPage };
  delete clone.reviewStatus;
  delete clone.internalReviewNotes;
  delete clone.lastPublishedByUid;
  delete clone.lastPublishedByEmail;
  delete clone.updatedByUid;
  delete clone.updatedByEmail;
  delete clone.titleHi;
  delete clone.subtitleHi;
  delete clone.descriptionHi;
  delete clone.blocksHi;

  const effectiveDate = tokenMap.effectiveDate || null;

  return {
    ...clone,
    title: cleanTitleEn,
    subtitle: cleanSubtitleEn,
    description: cleanDescEn,
    blocks: resolvedBlocks,
    ...(cleanTitleHi ? { titleHi: cleanTitleHi } : {}),
    ...(cleanSubtitleHi ? { subtitleHi: cleanSubtitleHi } : {}),
    ...(cleanDescHi ? { descriptionHi: cleanDescHi } : {}),
    ...(resolvedBlocksHi.length > 0 ? { blocksHi: resolvedBlocksHi } : {}),
    ...(effectiveDate ? { effectiveDate } : { effectiveDate: null }),
    ...(cleanSeo ? { seo: cleanSeo } : {}),
  } as unknown as T;
}

// ─── W4: Canonical Stable Slugs & Table of Contents Builder ──────────────────

export interface CmsTocItem {
  id: string;
  label: string;
  level: 2 | 3;
  blockIndex: number;
}

export function slugifyLegalHeading(raw: string, fallbackIndex = 0): string {
  const cleaned = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^\d+[.)]\s*/, "") // ignore leading numbering for clean semantic slug
    // Keep ASCII letters/digits and Devanagari code points (\u0900-\u097F)
    .replace(/[^a-z0-9\u0900-\u097f\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);

  return cleaned || `section-${fallbackIndex + 1}`;
}

export function getBlockHeadingText(block: CmsSectionBlock | null | undefined): string {
  if (!block) return "";
  if (block.type === "notice" || block.type === "faq_item") return "";
  const raw =
    block.type === "heading" ? block.text || block.heading || "" : block.heading || "";
  return raw.trim();
}

/**
 * Single-source anchor & TOC builder used by PublishedCmsPageView,
 * CmsBlockRenderer, Webmaster Preview, and Live Content Health.
 * Guarantees: zero empty entries, zero duplicate IDs, stable slug IDs.
 */
export function buildCmsBlockAnchorsAndToc(
  blocks?: CmsSectionBlock[] | null
): { anchorIds: string[]; tocItems: CmsTocItem[] } {
  const list = Array.isArray(blocks) ? blocks : [];
  const usedIds = new Map<string, number>();
  const anchorIds: string[] = [];
  const tocItems: CmsTocItem[] = [];

  for (let i = 0; i < list.length; i++) {
    const block = list[i];
    const headingText = getBlockHeadingText(block);
    const baseSlug = headingText
      ? slugifyLegalHeading(headingText, i)
      : String(block?.id || `section-${i + 1}`)
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9\u0900-\u097f_-]/g, "-") || `section-${i + 1}`;

    const count = usedIds.get(baseSlug) || 0;
    usedIds.set(baseSlug, count + 1);
    const uniqueId = count === 0 ? baseSlug : `${baseSlug}-${count + 1}`;
    anchorIds.push(uniqueId);

    if (headingText && block && block.type !== "notice" && block.type !== "faq_item") {
      tocItems.push({
        id: uniqueId,
        label: headingText,
        level: block.type === "heading" && block.level === 3 ? 3 : 2,
        blockIndex: i,
      });
    }
  }

  return { anchorIds, tocItems };
}

export function buildCmsTocItems(blocks?: CmsSectionBlock[] | null): CmsTocItem[] {
  return buildCmsBlockAnchorsAndToc(blocks).tocItems;
}

// ─── W7: Shared Live Content Health Inspector (Read-Only) ────────────────────

export interface LegalPageLiveHealthReport {
  slug: CmsPageSlug;
  liveVersion: number | null;
  draftVersion: number | null;
  liveHasInternalNotice: boolean;
  draftHasInternalNotice: boolean;
  matchedInternalPhrasesLive: string[];
  matchedInternalPhrasesDraft: string[];
  headingCountEn: number;
  tocCountEn: number;
  headingCountHi: number;
  tocCountHi: number;
  hasHindiCopy: boolean;
  hindiCompleteMatch: boolean;
  missingOwnerFacts: LegalTokenKey[];
  hasPlaceholderOrLegacyContact: boolean;
  publicOutputCleanAfterSanitizer: boolean;
  residualPhrasesAfterSanitizer: string[];
  missingEnFields?: string[];
  missingHiFields?: string[];
  hasTranslationGaps?: boolean;
}

function collectAllDocText(doc?: Partial<CmsPageDocument> | null): string {
  if (!doc) return "";
  const parts: string[] = [
    doc.title || "",
    doc.subtitle || "",
    doc.description || "",
    doc.titleHi || "",
    doc.subtitleHi || "",
    doc.descriptionHi || "",
  ];
  for (const b of [...(doc.blocks || []), ...(doc.blocksHi || [])]) {
    if (!b) continue;
    parts.push(
      b.heading || "",
      b.text || "",
      b.label || "",
      b.question || "",
      b.answer || "",
      b.contactEmail || "",
      b.contactNote || "",
      ...(Array.isArray(b.items) ? b.items : []),
      ...(Array.isArray(b.steps) ? b.steps.flatMap((s) => [s?.title || "", s?.description || ""]) : [])
    );
  }
  return parts.filter(Boolean).join("\n");
}

function hasPlaceholderEmailInDoc(doc?: Partial<CmsPageDocument> | null): boolean {
  const txt = collectAllDocText(doc).toLowerCase();
  return /linkcloud\.in|@example\.(com|org|net)/.test(txt);
}

export function computeLegalPageLiveHealth(
  slug: CmsPageSlug,
  published: Partial<CmsPageDocument> | null | undefined,
  draft: Partial<CmsPageDocument> | null | undefined,
  ownerFacts?: Partial<LegalOwnerFacts> | null
): LegalPageLiveHealthReport {
  const liveRawText = collectAllDocText(published);
  const draftRawText = collectAllDocText(draft);
  const matchedInternalPhrasesLive = findMatchedInternalEditorialPhrases(liveRawText);
  const matchedInternalPhrasesDraft = findMatchedInternalEditorialPhrases(draftRawText);

  const activeDoc = published || draft;
  const activeEnToc = buildCmsTocItems(activeDoc?.blocks);
  const activeHiToc = buildCmsTocItems(activeDoc?.blocksHi);
  const hasHindiCopy = Boolean(activeDoc && Array.isArray(activeDoc.blocksHi) && activeDoc.blocksHi.length > 0);
  const hindiCompleteMatch = hasHindiCopy && activeHiToc.length >= activeEnToc.length && activeEnToc.length > 0;

  const missingEnFields: string[] = [];
  const missingHiFields: string[] = [];
  if (activeDoc) {
    if (!String(activeDoc.title || "").trim()) missingEnFields.push("title");
    if (!String(activeDoc.description || "").trim()) missingEnFields.push("description");
    if (!String(activeDoc.titleHi || "").trim()) missingHiFields.push("titleHi");
    if (!String(activeDoc.descriptionHi || "").trim()) missingHiFields.push("descriptionHi");
    if (String(activeDoc.subtitle || "").trim() && !String(activeDoc.subtitleHi || "").trim()) {
      missingHiFields.push("subtitleHi");
    }
    if (activeEnToc.length > 0 && activeHiToc.length < activeEnToc.length) {
      missingHiFields.push("blocksHi.headings");
    } else if ((activeDoc.blocks || []).length > 0 && (activeDoc.blocksHi || []).length === 0) {
      missingHiFields.push("blocksHi");
    }
    if (String(activeDoc.seo?.seoTitle || "").trim() && !String(activeDoc.seo?.seoTitleHi || "").trim()) {
      missingHiFields.push("seo.seoTitleHi");
    }
    if (String(activeDoc.seo?.seoDescription || "").trim() && !String(activeDoc.seo?.seoDescriptionHi || "").trim()) {
      missingHiFields.push("seo.seoDescriptionHi");
    }
  }

  const missingOwnerFacts = listMissingOwnerFactTokens(activeDoc, ownerFacts);

  let residualPhrasesAfterSanitizer: string[] = [];
  if (published) {
    const sanitized = sanitizeAndResolvePublicCmsPage(
      { ...published, slug } as Record<string, any>,
      ownerFacts
    );
    residualPhrasesAfterSanitizer = findMatchedInternalEditorialPhrases(
      collectAllDocText(sanitized as Partial<CmsPageDocument>)
    );
  }

  const hasPlaceholderOrLegacyContact = Boolean(
    hasPlaceholderEmailInDoc(published) ||
      hasPlaceholderEmailInDoc(draft) ||
      (ownerFacts?.legalContactEmail && isPlaceholderOrLegacyEmail(ownerFacts.legalContactEmail))
  );

  return {
    slug,
    liveVersion: typeof published?.version === "number" ? published.version : null,
    draftVersion: typeof draft?.version === "number" ? draft.version : null,
    liveHasInternalNotice: matchedInternalPhrasesLive.length > 0,
    draftHasInternalNotice: matchedInternalPhrasesDraft.length > 0,
    matchedInternalPhrasesLive,
    matchedInternalPhrasesDraft,
    headingCountEn: activeEnToc.length,
    tocCountEn: activeEnToc.length,
    headingCountHi: activeHiToc.length,
    tocCountHi: activeHiToc.length,
    hasHindiCopy,
    hindiCompleteMatch,
    missingOwnerFacts,
    hasPlaceholderOrLegacyContact,
    publicOutputCleanAfterSanitizer: residualPhrasesAfterSanitizer.length === 0,
    residualPhrasesAfterSanitizer,
    missingEnFields,
    missingHiFields,
    hasTranslationGaps: missingEnFields.length > 0 || missingHiFields.length > 0,
  };
}
