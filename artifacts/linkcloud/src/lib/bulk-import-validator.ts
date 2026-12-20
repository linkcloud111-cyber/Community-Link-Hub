/**
 * Shared client + server validator for Bulk Group Import.
 * Reuses existing submission validators (`validateServerGroupSubmissionPayload`,
 * `validateInviteLink`, `isRecordDisabled`, `normalizePlatformKey`), taxonomy matching,
 * State -> District -> City resolution (unknown city -> custom city; unknown state/district
 * -> invalid with fuzzy suggestions), HTML/control-char stripping, duplicate detection,
 * and canonical SHA-256 `rowHash` calculation.
 *
 * Pure TypeScript only — zero Firebase or Node-only imports.
 */

import {
  ALLOWED_MINIMUM_AGE_OPTIONS,
  isForbiddenObjectKey,
  type BulkImportFieldKey,
} from "./bulk-import-policy";
import { stripHtmlAndControlChars } from "./bulk-import-parser";
import { computeInviteLinkHash, normalizeInviteLink } from "./link-index";
import {
  isRecordDisabled,
  normalizePlatformKey,
  validateInviteLink,
  validateServerGroupSubmissionPayload,
  type GroupSubmissionLimits,
  type ValidatedServerGroupPayload,
} from "./group-validation";
import { isSafePublicUrl } from "./settings-validation";

export interface TaxonomyRefItem {
  id: string;
  name: string;
  slug?: string;
  enabled?: boolean;
  status?: string;
  invitePattern?: string;
}

export interface LocationRefItem {
  id: string;
  name: string;
  stateName?: string;
  districtName?: string;
  enabled?: boolean;
  status?: string;
}

export interface BulkValidationReferenceData {
  categories: ReadonlyArray<TaxonomyRefItem>;
  platforms: ReadonlyArray<TaxonomyRefItem>;
  contentTypes: ReadonlyArray<TaxonomyRefItem>;
  languages: ReadonlyArray<TaxonomyRefItem>;
  states: ReadonlyArray<LocationRefItem>;
  districts: ReadonlyArray<LocationRefItem>;
  cities: ReadonlyArray<LocationRefItem>;
  limits: GroupSubmissionLimits;
}

export interface BulkRowValidationResult {
  valid: boolean;
  rowNumber: number;
  errors: string[];
  warnings: string[];
  isCustomCity: boolean;
  normalizedLink: string;
  linkHash: string;
  rowHash: string;
  data?: ValidatedServerGroupPayload;
  raw?: Record<string, string>;
}

function normToken(s: unknown): string {
  return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export function getFuzzySuggestions(
  input: string,
  candidates: ReadonlyArray<string>,
  maxSuggestions = 3
): string[] {
  const target = normToken(input);
  if (!target) return [];
  const scored: Array<{ name: string; score: number }> = [];
  const seen = new Set<string>();
  for (const name of candidates) {
    const norm = normToken(name);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    const dist = levenshtein(target, norm);
    const threshold = Math.max(2, Math.floor(Math.max(target.length, norm.length) * 0.45));
    if (dist <= threshold || norm.includes(target) || target.includes(norm)) {
      scored.push({ name, score: norm.startsWith(target) ? 0 : dist });
    }
  }
  scored.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
  return scored.slice(0, maxSuggestions).map((s) => s.name);
}

export async function computeCanonicalRowHash(payload: {
  name: string;
  tagline: string;
  platform: string;
  categoryId: string;
  contentType: string;
  language: string;
  state: string;
  district: string;
  city: string;
  description: string;
  rules: string;
  minimumAge: string;
  tags: ReadonlyArray<string>;
  joinUrl: string;
  logoUrl: string;
}): Promise<string> {
  const canonical = JSON.stringify([
    payload.name.trim(),
    payload.tagline.trim(),
    payload.platform.trim(),
    payload.categoryId.trim(),
    payload.contentType.trim(),
    payload.language.trim(),
    payload.state.trim(),
    payload.district.trim(),
    payload.city.trim(),
    payload.description.trim(),
    payload.rules.trim(),
    payload.minimumAge.trim(),
    [...payload.tags].map((t) => t.trim().toLowerCase()).sort(),
    normalizeInviteLink(payload.joinUrl),
    payload.logoUrl.trim(),
  ]);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function sanitizeRowObject(rawRow: unknown): Record<string, string> {
  const out = Object.create(null) as Record<string, string>;
  if (!rawRow || typeof rawRow !== "object" || Array.isArray(rawRow)) return out;
  for (const [k, v] of Object.entries(rawRow as Record<string, unknown>)) {
    if (isForbiddenObjectKey(k)) continue;
    out[k] = stripHtmlAndControlChars(v);
  }
  return out;
}

function findTaxonomyMatch<T extends TaxonomyRefItem>(
  raw: string,
  items: ReadonlyArray<T>,
  allowPlatformNormalize = false
): T | undefined {
  const needle = normToken(raw);
  if (!needle) return undefined;
  return items.find((item) => {
    const idMatch = normToken(item.id) === needle;
    const nameMatch = normToken(item.name) === needle;
    const slugMatch = item.slug ? normToken(item.slug) === needle : false;
    if (idMatch || nameMatch || slugMatch) return true;
    if (allowPlatformNormalize) {
      return normalizePlatformKey(item.name) === normalizePlatformKey(raw);
    }
    return false;
  });
}

export async function validateBulkRow(
  rawInput: Record<string, any>,
  refData: BulkValidationReferenceData,
  rowNumber = 1
): Promise<BulkRowValidationResult> {
  const clean = sanitizeRowObject(rawInput);
  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. Category (enabled match required)
  const rawCategory = clean.category || clean.categoryName || clean.categoryId || "";
  const matchedCat = findTaxonomyMatch(rawCategory, refData.categories);
  if (!rawCategory) {
    errors.push("Category is required.");
  } else if (!matchedCat) {
    const hints = getFuzzySuggestions(
      rawCategory,
      refData.categories.filter((c) => !isRecordDisabled(c)).map((c) => c.name)
    );
    errors.push(
      `Unknown category "${rawCategory}".${hints.length ? ` Did you mean: ${hints.join(", ")}?` : ""}`
    );
  } else if (isRecordDisabled(matchedCat)) {
    errors.push(`Category "${matchedCat.name}" is currently disabled.`);
  }

  // 2. Platform (enabled match required)
  const rawPlatform = clean.platform || "";
  const matchedPlatform = findTaxonomyMatch(rawPlatform, refData.platforms, true);
  if (!rawPlatform) {
    errors.push("Platform is required.");
  } else if (!matchedPlatform) {
    const hints = getFuzzySuggestions(
      rawPlatform,
      refData.platforms.filter((p) => !isRecordDisabled(p)).map((p) => p.name)
    );
    errors.push(
      `Unknown platform "${rawPlatform}".${hints.length ? ` Did you mean: ${hints.join(", ")}?` : ""}`
    );
  } else if (isRecordDisabled(matchedPlatform)) {
    errors.push(`Platform "${matchedPlatform.name}" is currently disabled.`);
  }

  // 3. Content Type (optional, default General Discussion)
  const rawContentType = clean.contentType || "";
  let resolvedContentType = "General Discussion";
  if (rawContentType) {
    const matchedCt = findTaxonomyMatch(rawContentType, refData.contentTypes);
    if (refData.contentTypes.length > 0 && !matchedCt) {
      const hints = getFuzzySuggestions(
        rawContentType,
        refData.contentTypes.filter((c) => !isRecordDisabled(c)).map((c) => c.name)
      );
      errors.push(
        `Unknown content type "${rawContentType}".${hints.length ? ` Did you mean: ${hints.join(", ")}?` : ""}`
      );
    } else if (matchedCt && isRecordDisabled(matchedCt)) {
      errors.push(`Content type "${matchedCt.name}" is currently disabled.`);
    } else if (matchedCt) {
      resolvedContentType = matchedCt.name;
    } else {
      resolvedContentType = rawContentType;
    }
  }

  // 4. Language (optional, default Hindi)
  const rawLang = clean.language || "";
  let resolvedLang = "Hindi";
  if (rawLang) {
    const matchedLang = findTaxonomyMatch(rawLang, refData.languages);
    if (refData.languages.length > 0 && !matchedLang) {
      const hints = getFuzzySuggestions(
        rawLang,
        refData.languages.filter((l) => !isRecordDisabled(l)).map((l) => l.name)
      );
      errors.push(
        `Unknown language "${rawLang}".${hints.length ? ` Did you mean: ${hints.join(", ")}?` : ""}`
      );
    } else if (matchedLang && isRecordDisabled(matchedLang)) {
      errors.push(`Language "${matchedLang.name}" is currently disabled.`);
    } else if (matchedLang) {
      resolvedLang = matchedLang.name;
    } else {
      resolvedLang = rawLang;
    }
  }

  // 5. State -> District -> City chain
  const rawState = clean.state || "";
  const rawDistrict = clean.district || "";
  const rawCity = clean.city || "";
  let resolvedState = rawState;
  let resolvedDistrict = rawDistrict;
  let resolvedCity = rawCity;
  let isCustomCity = false;

  const enabledStates = refData.states.filter((s) => !isRecordDisabled(s));
  const matchedState = refData.states.find((s) => normToken(s.name) === normToken(rawState));
  if (!rawState) {
    errors.push("State is required.");
  } else if (!matchedState) {
    const hints = getFuzzySuggestions(rawState, enabledStates.map((s) => s.name));
    errors.push(
      `Unknown state "${rawState}".${hints.length ? ` Did you mean: ${hints.join(", ")}?` : ""}`
    );
  } else if (isRecordDisabled(matchedState)) {
    errors.push(`State "${matchedState.name}" is currently disabled.`);
  } else {
    resolvedState = matchedState.name;
  }

  const stateDistricts = matchedState
    ? refData.districts.filter(
        (d) => !d.stateName || normToken(d.stateName) === normToken(matchedState.name)
      )
    : [];
  const matchedDistrict = matchedState
    ? stateDistricts.find((d) => normToken(d.name) === normToken(rawDistrict))
    : undefined;

  if (!rawDistrict) {
    errors.push("District is required.");
  } else if (matchedState && !matchedDistrict) {
    const hints = getFuzzySuggestions(
      rawDistrict,
      stateDistricts.filter((d) => !isRecordDisabled(d)).map((d) => d.name)
    );
    errors.push(
      `Unknown district "${rawDistrict}" in ${matchedState.name}.${hints.length ? ` Did you mean: ${hints.join(", ")}?` : ""}`
    );
  } else if (matchedDistrict && isRecordDisabled(matchedDistrict)) {
    errors.push(`District "${matchedDistrict.name}" is currently disabled.`);
  } else if (matchedDistrict) {
    resolvedDistrict = matchedDistrict.name;
  }

  if (!rawCity) {
    errors.push("City is required.");
  } else if (matchedState && matchedDistrict) {
    const matchedCity = refData.cities.find(
      (c) =>
        normToken(c.name) === normToken(rawCity) &&
        (!c.stateName || normToken(c.stateName) === normToken(matchedState.name)) &&
        (!c.districtName || normToken(c.districtName) === normToken(matchedDistrict.name))
    );
    if (matchedCity && isRecordDisabled(matchedCity)) {
      errors.push(`City "${matchedCity.name}" is currently disabled.`);
    } else if (matchedCity) {
      resolvedCity = matchedCity.name;
    } else {
      isCustomCity = true;
      warnings.push(`"${rawCity}" is not in master cities for ${matchedDistrict.name}; will be flagged as a custom city.`);
    }
  }

  // 6. Minimum Age allowlist check
  const rawAge = clean.minimumAge || "All Ages";
  const matchedAge = ALLOWED_MINIMUM_AGE_OPTIONS.find(
    (opt) => opt.toLowerCase() === rawAge.toLowerCase()
  );
  if (!matchedAge) {
    errors.push(
      `Invalid Minimum Age "${rawAge}". Allowed values: ${ALLOWED_MINIMUM_AGE_OPTIONS.join(", ")}.`
    );
  }

  // 7. Logo URL safety (never fetched, must be safe public https/http URL)
  const rawLogoUrl = clean.logoUrl || "";
  if (rawLogoUrl && !isSafePublicUrl(rawLogoUrl, false)) {
    errors.push("Logo URL must be a safe public http:// or https:// URL (no javascript:/data:).");
  }

  const normalizedLink = normalizeInviteLink(clean.joinUrl || "");
  const linkHash = normalizedLink ? await computeInviteLinkHash(normalizedLink) : "";
  const canonicalJoinUrl = normalizedLink || clean.joinUrl || "";

  // 8. Reuse exact server submission payload validator
  const candidatePayload: Record<string, any> = {
    name: clean.name || "",
    tagline: clean.tagline || "",
    platform: matchedPlatform?.name || rawPlatform,
    categoryId: matchedCat?.id || "",
    categoryName: matchedCat?.name || "",
    contentType: resolvedContentType,
    description: clean.description || "",
    language: resolvedLang,
    state: resolvedState,
    district: resolvedDistrict,
    city: resolvedCity,
    rules: clean.rules || "",
    minimumAge: matchedAge || "All Ages",
    joinUrl: canonicalJoinUrl,
    logoUrl: rawLogoUrl,
    tags: clean.tags || "",
  };

  const serverCheck = validateServerGroupSubmissionPayload(candidatePayload, refData.limits);
  if (!serverCheck.valid) {
    errors.push(serverCheck.error || "Invalid group fields.");
  }

  // 9. Platform-specific invite link check
  if (canonicalJoinUrl && matchedPlatform) {
    const linkCheck = validateInviteLink(
      canonicalJoinUrl,
      matchedPlatform.name,
      matchedPlatform.invitePattern
    );
    if (!linkCheck.valid) {
      errors.push(linkCheck.error || "Invalid invite link for selected platform.");
    }
  }

  if (errors.length > 0 || !serverCheck.data) {
    return {
      valid: false,
      rowNumber,
      errors: Array.from(new Set(errors)),
      warnings,
      isCustomCity,
      normalizedLink,
      linkHash,
      rowHash: "",
      raw: clean,
    };
  }

  const rowHash = await computeCanonicalRowHash(serverCheck.data);
  return {
    valid: true,
    rowNumber,
    errors: [],
    warnings,
    isCustomCity,
    normalizedLink,
    linkHash,
    rowHash,
    data: serverCheck.data,
    raw: clean,
  };
}

export interface BulkBatchValidationPreview {
  validRows: BulkRowValidationResult[];
  invalidRows: BulkRowValidationResult[];
  duplicateRows: Array<BulkRowValidationResult & { duplicateReason: string }>;
}

export async function validateBulkRowsBatch(
  rows: ReadonlyArray<Record<string, any>>,
  refData: BulkValidationReferenceData,
  existingLinkHashes?: Set<string>
): Promise<BulkBatchValidationPreview> {
  const validRows: BulkRowValidationResult[] = [];
  const invalidRows: BulkRowValidationResult[] = [];
  const duplicateRows: Array<BulkRowValidationResult & { duplicateReason: string }> = [];
  const seenInFile = new Map<string, number>();

  for (let i = 0; i < rows.length; i++) {
    const res = await validateBulkRow(rows[i], refData, i + 1);
    if (!res.valid) {
      invalidRows.push(res);
      continue;
    }
    if (res.linkHash && existingLinkHashes?.has(res.linkHash)) {
      duplicateRows.push({
        ...res,
        duplicateReason: "Duplicate of an existing or blocked invite link.",
      });
      continue;
    }
    if (res.linkHash && seenInFile.has(res.linkHash)) {
      duplicateRows.push({
        ...res,
        duplicateReason: `Duplicate invite link within file (matches row #${seenInFile.get(res.linkHash)}).`,
      });
      continue;
    }
    if (res.linkHash) seenInFile.set(res.linkHash, i + 1);
    validRows.push(res);
  }

  return { validRows, invalidRows, duplicateRows };
}
