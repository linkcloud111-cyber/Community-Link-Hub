/**
 * Single authoritative policy, limits, field schema, header-alias auto-mapping,
 * and header-only CSV template module for LinkCloud Bulk Group Import.
 *
 * Pure TypeScript only — zero Firebase or Node-only imports.
 */

import { buildCsvDocument } from "./csv";

export const IMPORT_BATCHES_COLLECTION = "importBatches" as const;
export const GROUP_IMPORT_META_COLLECTION = "groupImportMeta" as const;
export const BULK_IMPORT_SETTINGS_DOC = "settings/bulkImport" as const;
export const BULK_IMPORT_DAILY_COUNTER_DOC = "counters/bulk_import_daily" as const;

export const ROLLBACK_BATCH_CONFIRMATION_PHRASE = "ROLLBACK IMPORT BATCH" as const;

export const BULK_IMPORT_LIMITS = {
  maxFileSizeBytes: 5 * 1024 * 1024, // 5 MB
  maxChunkBodyBytes: 512 * 1024, // 512 KB per API chunk request
  maxRows: 2000,
  chunkSize: 25,
  concurrency: 1,
  maxBulkActionIds: 100,
  sparkDailyWriteLimit: 20000,
  defaultDailyWriteBudget: 8000,
  estimatedWritesPerImportedRow: 4, // groups + groupImportMeta + groupLinks + counter updates amortized
  minBackoffMs: 1200,
  maxBackoffMs: 12000,
  maxTransientRetries: 3,
} as const;

export const ALLOWED_MINIMUM_AGE_OPTIONS = ["All Ages", "13+", "16+", "18+", "21+"] as const;
export type AllowedMinimumAge = (typeof ALLOWED_MINIMUM_AGE_OPTIONS)[number];

export const XLSX_PENDING_MESSAGE =
  ".xlsx pending owner dependency approval. Please export or save your spreadsheet as UTF-8 CSV (.csv), or copy and paste rows directly into the Paste tab.";

export const BULK_IMPORT_FORBIDDEN_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "toString",
  "valueOf",
  "hasOwnProperty",
]);

export function isForbiddenObjectKey(key: string): boolean {
  return BULK_IMPORT_FORBIDDEN_KEYS.has(String(key || ""));
}

export type BulkImportFieldKey =
  | "name"
  | "tagline"
  | "platform"
  | "category"
  | "contentType"
  | "language"
  | "state"
  | "district"
  | "city"
  | "description"
  | "rules"
  | "minimumAge"
  | "tags"
  | "joinUrl"
  | "logoUrl";

export interface BulkImportFieldDef {
  key: BulkImportFieldKey;
  label: string;
  required: boolean;
  description: string;
  aliases: readonly string[];
}

export const BULK_IMPORT_FIELDS: readonly BulkImportFieldDef[] = [
  {
    key: "name",
    label: "Group Name",
    required: true,
    description: "Community title (3 to max length configured in Settings).",
    aliases: ["name", "group name", "groupname", "title", "community name", "community"],
  },
  {
    key: "tagline",
    label: "Short Tagline",
    required: false,
    description: "Optional brief one-line summary.",
    aliases: ["tagline", "short tagline", "subtitle", "summary", "short description"],
  },
  {
    key: "platform",
    label: "Platform",
    required: true,
    description: "Must match an enabled platform name or slug (e.g. WhatsApp, Telegram).",
    aliases: ["platform", "network", "app", "channel type", "service"],
  },
  {
    key: "category",
    label: "Category",
    required: true,
    description: "Must match an enabled category ID, slug, or name.",
    aliases: ["category", "category name", "categoryid", "category id", "topic", "niche"],
  },
  {
    key: "contentType",
    label: "Content Type",
    required: false,
    description: "Optional enabled content type (defaults to General Discussion).",
    aliases: ["contenttype", "content type", "type", "group type", "format"],
  },
  {
    key: "language",
    label: "Language",
    required: false,
    description: "Optional enabled language (defaults to Hindi).",
    aliases: ["language", "lang", "primary language"],
  },
  {
    key: "state",
    label: "State / UT",
    required: true,
    description: "Must match an enabled Indian State or Union Territory.",
    aliases: ["state", "state name", "state/ut", "ut", "province", "region"],
  },
  {
    key: "district",
    label: "District",
    required: true,
    description: "Must match an enabled District within the selected State.",
    aliases: ["district", "district name", "dist"],
  },
  {
    key: "city",
    label: "City / Town",
    required: true,
    description: "Matched against master cities; unknown cities are flagged as custom cities.",
    aliases: ["city", "city name", "town", "village", "location", "area"],
  },
  {
    key: "description",
    label: "Description",
    required: true,
    description: "At least 20 characters explaining what the community is about.",
    aliases: ["description", "desc", "about", "details", "group description"],
  },
  {
    key: "rules",
    label: "Rules",
    required: false,
    description: "Optional community rules text.",
    aliases: ["rules", "group rules", "guidelines"],
  },
  {
    key: "minimumAge",
    label: "Minimum Age",
    required: false,
    description: `One of: ${ALLOWED_MINIMUM_AGE_OPTIONS.join(", ")} (defaults to All Ages).`,
    aliases: ["minimumage", "minimum age", "min age", "age", "age limit", "age rating"],
  },
  {
    key: "tags",
    label: "Tags",
    required: true,
    description: "Comma-separated tags (1 to max tags configured in Settings).",
    aliases: ["tags", "tag", "keywords", "labels"],
  },
  {
    key: "joinUrl",
    label: "Invite Link",
    required: true,
    description: "Valid HTTP/HTTPS invite link matching the platform.",
    aliases: ["joinurl", "join url", "invite link", "invitelink", "link", "url", "group link", "invite url"],
  },
  {
    key: "logoUrl",
    label: "Logo URL",
    required: false,
    description: "Optional safe public HTTPS image URL (never fetched by server).",
    aliases: ["logourl", "logo url", "logo", "icon url", "image url", "image", "avatar"],
  },
] as const;

export const BULK_EDIT_ALLOWLIST_KEYS = [
  "categoryId",
  "categoryName",
  "platform",
  "contentType",
  "language",
  "state",
  "district",
  "city",
  "minimumAge",
  "featured",
  "pinned",
  "hidden",
  "linkStatus",
] as const;

export type BulkEditAllowlistKey = (typeof BULK_EDIT_ALLOWLIST_KEYS)[number];

export const BULK_ACTION_TYPES = [
  "approve",
  "reject",
  "hide",
  "unhide",
  "suspend",
  "edit",
  "delete",
] as const;

export type BulkActionType = (typeof BULK_ACTION_TYPES)[number];

export const BULK_IMPORT_HEADERS: readonly BulkImportFieldKey[] = BULK_IMPORT_FIELDS.map((f) => f.key);

/** Strictly header-only CSV template — zero fake sample rows. */
export function buildHeaderOnlyCsvTemplate(): string {
  return buildCsvDocument(BULK_IMPORT_HEADERS, []);
}

function normalizeHeaderToken(raw: string): string {
  return String(raw || "")
    .replace(/^\uFEFF/, "")
    .replace(/[\x00-\x1F\x7F]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

/**
 * Auto-maps incoming spreadsheet column headers to LinkCloud import fields
 * using alias matching while strictly dropping prototype-pollution keys.
 */
export function autoMapHeaders(
  headers: ReadonlyArray<string>
): Record<string, BulkImportFieldKey | ""> {
  const result = Object.create(null) as Record<string, BulkImportFieldKey | "">;
  const usedFields = new Set<BulkImportFieldKey>();

  for (const rawHeader of headers) {
    if (typeof rawHeader !== "string") continue;
    const cleanHeader = rawHeader.replace(/^\uFEFF/, "").trim();
    if (!cleanHeader || isForbiddenObjectKey(cleanHeader)) continue;

    const norm = normalizeHeaderToken(cleanHeader);
    let matched: BulkImportFieldKey | "" = "";

    for (const def of BULK_IMPORT_FIELDS) {
      if (usedFields.has(def.key)) continue;
      if (norm === def.key.toLowerCase() || def.aliases.includes(norm)) {
        matched = def.key;
        usedFields.add(def.key);
        break;
      }
    }
    result[cleanHeader] = matched;
  }

  return result;
}

export interface BulkImportConfig {
  enabled: boolean;
  dailyWriteBudget: number;
  updatedAt?: string;
  updatedBy?: string;
}

export function resolveBulkImportConfig(
  rawDoc?: Record<string, any> | null,
  env?: Record<string, any> | null
): { enabled: boolean; dailyWriteBudget: number; killedByEnv: boolean } {
  const envDisabled =
    String(env?.BULK_IMPORT_DISABLED || "").trim().toLowerCase() === "true" ||
    String(env?.BULK_IMPORT_DISABLED || "").trim() === "1";

  const docEnabled = rawDoc?.enabled !== false;
  const rawBudget = Number(rawDoc?.dailyWriteBudget);
  const dailyWriteBudget =
    Number.isFinite(rawBudget) && rawBudget >= 100 && rawBudget <= BULK_IMPORT_LIMITS.sparkDailyWriteLimit
      ? Math.floor(rawBudget)
      : BULK_IMPORT_LIMITS.defaultDailyWriteBudget;

  return {
    enabled: !envDisabled && docEnabled,
    dailyWriteBudget,
    killedByEnv: envDisabled,
  };
}
