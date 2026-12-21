import type { SiteSettings } from "./types";

export interface ContentCheckFinding {
  field: string;
  label: string;
  matchedPhrase: string;
  snippet: string;
  suggestedReplacement: string;
}

export interface ContentCheckReport {
  findings: ContentCheckFinding[];
  metaKeywordsWarning: boolean;
  metaKeywordsValue: string;
  hasWarnings: boolean;
}

interface ClaimRule {
  pattern: RegExp;
  label: string;
  suggestedReplacement: string;
}

const CLAIM_RULES: readonly ClaimRule[] = [
  {
    pattern: /#\s*1\b|\bnumber\s+one\b/i,
    label: "#1 / number one",
    suggestedReplacement: "Use neutral phrasing such as 'a moderated community directory' or 'organized by topic and location'.",
  },
  {
    pattern: /\bleading\b/i,
    label: "leading",
    suggestedReplacement: "Describe what the directory actually lists (e.g., 'public community links') instead of 'leading'.",
  },
  {
    pattern: /\bbest\b/i,
    label: "best",
    suggestedReplacement: "Replace 'best' with factual attributes (e.g., 'active', 'moderated', 'organized').",
  },
  {
    pattern: /\bthousands\b|\bmillions\b|\blakhs\b|\bcrores\b/i,
    label: "unverified scale claim",
    suggestedReplacement: "Avoid static volume words unless tied directly to live directory counts.",
  },
  {
    pattern: /\bverified\b/i,
    label: "verified",
    suggestedReplacement: "Use 'reviewed' or 'moderated' unless each listing undergoes formal third-party verification.",
  },
  {
    pattern: /\bguaranteed\b|\b100%\s*safe\b/i,
    label: "guaranteed / 100% safe",
    suggestedReplacement: "Use 'reviewed before listing' or 'community-moderated' instead of absolute guarantees.",
  },
  {
    pattern: /\btop[\s-]?rated\b/i,
    label: "top-rated",
    suggestedReplacement: "Remove 'top-rated' unless backed by a verifiable public rating system.",
  },
  {
    pattern: /\bofficial\b/i,
    label: "official",
    suggestedReplacement: "Clarify 'listed' or 'public' unless referring specifically to the site's own channels.",
  },
];

const SCANNED_FIELDS: ReadonlyArray<{ key: keyof SiteSettings; label: string }> = [
  { key: "siteName", label: "Site Name" },
  { key: "siteTagline", label: "Site Tagline" },
  { key: "siteDescription", label: "Site Description" },
  { key: "heroTitle", label: "Hero Headline" },
  { key: "heroSubtitle", label: "Hero Subtitle" },
  { key: "footerDescription", label: "Footer Description" },
  { key: "metaTitle", label: "Default Meta Title" },
  { key: "metaDescription", label: "Default Meta Description" },
  { key: "ogTitle", label: "Default OG Title" },
  { key: "ogDescription", label: "Default OG Description" },
  { key: "twitterCardTitle", label: "Twitter Card Title" },
  { key: "twitterCardDescription", label: "Twitter Card Description" },
];

function buildSnippet(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 24);
  const end = Math.min(text.length, index + length + 24);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}

/**
 * Non-blocking scan of stored SiteSettings copy for unverifiable superlative/claim
 * words and legacy metaKeywords usage. Never mutates or auto-edits saved settings.
 */
export function scanStoredCopyForClaims(
  settings: Partial<SiteSettings> | null | undefined
): ContentCheckReport {
  const findings: ContentCheckFinding[] = [];
  if (settings && typeof settings === "object") {
    for (const { key, label } of SCANNED_FIELDS) {
      const raw = settings[key];
      if (typeof raw !== "string") continue;
      const text = raw.replace(/\s+/g, " ").trim();
      if (!text) continue;

      const seenInField = new Set<string>();
      for (const rule of CLAIM_RULES) {
        const match = text.match(rule.pattern);
        if (!match || match.index === undefined) continue;
        const matchedPhrase = match[0];
        const dedupKey = `${key}:${matchedPhrase.toLowerCase()}`;
        if (seenInField.has(dedupKey)) continue;
        seenInField.add(dedupKey);

        findings.push({
          field: String(key),
          label,
          matchedPhrase,
          snippet: buildSnippet(text, match.index, matchedPhrase.length),
          suggestedReplacement: rule.suggestedReplacement,
        });
      }
    }
  }

  const metaKeywordsValue =
    typeof settings?.metaKeywords === "string" ? settings.metaKeywords.trim() : "";
  const metaKeywordsWarning = metaKeywordsValue.length > 0;

  return {
    findings,
    metaKeywordsWarning,
    metaKeywordsValue,
    hasWarnings: findings.length > 0 || metaKeywordsWarning,
  };
}
