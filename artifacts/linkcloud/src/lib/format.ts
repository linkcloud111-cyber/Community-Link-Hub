/**
 * Shared Indian-locale numeric formatting and singular/plural helpers.
 */

const enInFormatter = new Intl.NumberFormat("en-IN");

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

export function formatHeroSubtitleText(
  rawSubtitle: string | undefined | null,
  stats: { states: number; categories: number; platforms: number }
): string {
  const statesStr = formatIndianNumber(stats.states);
  const categoriesStr = formatIndianNumber(stats.categories);
  const platformsStr = formatIndianNumber(stats.platforms);

  const liveSentence = `Verified group links across ${statesStr} states & UTs, ${categoriesStr} categories and ${platformsStr} platforms.`;

  const trimmed = (rawSubtitle || "").trim();
  if (!trimmed) return liveSentence;

  // Replace stale legacy defaults or hardcoded marketing numbers
  const lower = trimmed.toLowerCase();
  if (
    lower.includes("28 states") ||
    lower.includes("50+") ||
    lower.startsWith("browse verified whatsapp groups, telegram channels") ||
    lower.startsWith("find active whatsapp, telegram, discord")
  ) {
    return liveSentence;
  }

  // Support dynamic placeholders in custom Webmaster subtitle
  if (
    trimmed.includes("{states}") ||
    trimmed.includes("{categories}") ||
    trimmed.includes("{platforms}")
  ) {
    return trimmed
      .replace(/\{states\}/g, statesStr)
      .replace(/\{categories\}/g, categoriesStr)
      .replace(/\{platforms\}/g, platformsStr);
  }

  return trimmed;
}
