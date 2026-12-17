/**
 * Shared Indian-locale numeric formatting, singular/plural helpers,
 * and the single authoritative hero copy resolver shared by Edge SSR (`edge-seo.ts`)
 * and the live React homepage (`home.tsx`) (H2, H3).
 */

const enInFormatter = new Intl.NumberFormat("en-IN");

/** Count-free fallback intro used when live stats are unavailable (never fabricates numbers). */
export const NEUTRAL_HERO_SUBTITLE =
  "Discover and join moderated public communities across India by topic, platform, and location." as const;

export const DEFAULT_HERO_HEADLINE = "Discover & Join India's Best Communities" as const;
export const DEFAULT_HERO_BADGE = "India's Community Link Directory" as const;

export function formatIndianNumber(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "0";
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return String(value);
  return enInFormatter.format(num);
}

export function formatCountLabel(
  count: number,
  singular: string,
  plural = `${singular}s`
): string {
  const n = Number.isFinite(count) ? count : 0;
  return `${formatIndianNumber(n)} ${n === 1 ? singular : plural}`;
}

export function isLegacyHardcodedSubtitle(trimmed: string): boolean {
  const lower = trimmed.toLowerCase();
  return (
    lower.includes("28 states") ||
    lower.includes("50+") ||
    lower.startsWith("browse verified whatsapp groups, telegram channels") ||
    lower.startsWith("find active whatsapp, telegram, discord")
  );
}

export function hasHeroSubtitlePlaceholders(trimmed: string): boolean {
  return (
    trimmed.includes("{states}") ||
    trimmed.includes("{categories}") ||
    trimmed.includes("{platforms}")
  );
}

export function formatHeroSubtitleText(
  rawSubtitle: string | undefined | null,
  stats: { states: number; categories: number; platforms: number } | null | undefined
): string {
  const trimmed = (rawSubtitle || "").trim();
  const hasRealCounts = Boolean(
    stats &&
      Number.isFinite(stats.states) &&
      Number.isFinite(stats.categories) &&
      Number.isFinite(stats.platforms) &&
      (stats.states > 0 || stats.categories > 0 || stats.platforms > 0)
  );

  if (!hasRealCounts || !stats) {
    if (!trimmed || isLegacyHardcodedSubtitle(trimmed) || hasHeroSubtitlePlaceholders(trimmed)) {
      return NEUTRAL_HERO_SUBTITLE;
    }
    return trimmed;
  }

  const statesStr = formatIndianNumber(stats.states);
  const categoriesStr = formatIndianNumber(stats.categories);
  const platformsStr = formatIndianNumber(stats.platforms);

  const liveSentence = `Verified group links across ${statesStr} states & UTs, ${categoriesStr} categories and ${platformsStr} platforms.`;

  if (!trimmed || isLegacyHardcodedSubtitle(trimmed)) {
    return liveSentence;
  }

  if (hasHeroSubtitlePlaceholders(trimmed)) {
    return trimmed
      .replace(/\{states\}/g, statesStr)
      .replace(/\{categories\}/g, categoriesStr)
      .replace(/\{platforms\}/g, platformsStr);
  }

  return trimmed;
}

export function resolveHeroCopy(input: {
  heroTitle?: string | null;
  heroSubtitle?: string | null;
  siteTagline?: string | null;
  stats?: { states: number; categories: number; platforms: number } | null;
}): { headline: string; badge: string; subtitle: string } {
  const headline = (input.heroTitle || "").trim() || DEFAULT_HERO_HEADLINE;
  const badge = (input.siteTagline || "").trim() || DEFAULT_HERO_BADGE;
  const subtitle = formatHeroSubtitleText(input.heroSubtitle, input.stats ?? null);
  return { headline, badge, subtitle };
}
