/**
 * Client-side zero-dependency tabular parser for LinkCloud Bulk Group Import.
 * Supports:
 *  - RFC-4180 CSV (UTF-8 BOM, quoted fields, embedded newlines, , / ; / \t auto-detect, Hindi/Unicode)
 *  - Excel/Sheets copy-paste into paste box
 *  - Manual single-row entry via the exact same row pipeline
 * Rejects .xlsx/.xlsm honestly with ".xlsx pending owner dependency approval" notice.
 *
 * Pure TypeScript only — zero external dependencies.
 */

import {
  BULK_IMPORT_LIMITS,
  XLSX_PENDING_MESSAGE,
  isForbiddenObjectKey,
  type BulkImportFieldKey,
} from "./bulk-import-policy";

export type TabularDelimiter = "," | ";" | "\t";

export interface ParsedTabularResult {
  delimiter: TabularDelimiter;
  headers: string[];
  rows: Array<Record<string, string>>;
  rawRowCount: number;
  truncated: boolean;
  warnings: string[];
}

export function stripHtmlAndControlChars(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw)
    .replace(/^\uFEFF/, "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .trim();
}

export function validateImportFileMeta(
  fileName: string,
  sizeBytes: number
): { ok: true } | { ok: false; code: string; error: string } {
  const lower = String(fileName || "").trim().toLowerCase();
  if (lower.endsWith(".xlsm")) {
    return {
      ok: false,
      code: "MACRO_WORKBOOK_BLOCKED",
      error: "Macro-enabled Excel workbooks (.xlsm) are strictly rejected for security. Save as UTF-8 CSV (.csv) instead.",
    };
  }
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    return {
      ok: false,
      code: "XLSX_PENDING_DEPENDENCY",
      error: XLSX_PENDING_MESSAGE,
    };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, code: "EMPTY_FILE", error: "The selected file is empty." };
  }
  if (sizeBytes > BULK_IMPORT_LIMITS.maxFileSizeBytes) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      error: `File exceeds the ${Math.round(BULK_IMPORT_LIMITS.maxFileSizeBytes / (1024 * 1024))} MB limit.`,
    };
  }
  return { ok: true };
}

function countDelimiterOutsideQuotes(line: string, delim: TabularDelimiter): number {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delim) {
      count++;
    }
  }
  return count;
}

export function detectDelimiter(text: string): TabularDelimiter {
  const sample = text.split("\n").slice(0, 5).join("\n");
  const tabCount = countDelimiterOutsideQuotes(sample, "\t");
  const semiCount = countDelimiterOutsideQuotes(sample, ";");
  const commaCount = countDelimiterOutsideQuotes(sample, ",");

  if (tabCount >= semiCount && tabCount >= commaCount && tabCount > 0) return "\t";
  if (semiCount > commaCount && semiCount > 0) return ";";
  return ",";
}

export function parseCsvMatrix(
  rawText: string,
  forcedDelimiter?: TabularDelimiter
): { delimiter: TabularDelimiter; matrix: string[][] } {
  const cleanText = String(rawText || "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");

  const delimiter = forcedDelimiter || detectDelimiter(cleanText);
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];

    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      field = "";
      if (row.some((cell) => cell.trim().length > 0)) {
        matrix.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  row.push(field);
  if (row.some((cell) => cell.trim().length > 0)) {
    matrix.push(row);
  }

  return { delimiter, matrix };
}

export function parseTabularText(
  rawText: string,
  options?: { maxRows?: number; forcedDelimiter?: TabularDelimiter }
): ParsedTabularResult {
  const maxRows = options?.maxRows ?? BULK_IMPORT_LIMITS.maxRows;
  const warnings: string[] = [];

  if (!rawText || !rawText.trim()) {
    return {
      delimiter: ",",
      headers: [],
      rows: [],
      rawRowCount: 0,
      truncated: false,
      warnings: ["No input data provided."],
    };
  }

  const { delimiter, matrix } = parseCsvMatrix(rawText, options?.forcedDelimiter);
  if (matrix.length === 0) {
    return {
      delimiter,
      headers: [],
      rows: [],
      rawRowCount: 0,
      truncated: false,
      warnings: ["No non-empty rows found."],
    };
  }

  const rawHeaders = matrix[0].map((h, idx) => {
    const cleaned = stripHtmlAndControlChars(h);
    return cleaned || `column_${idx + 1}`;
  });

  // Deduplicate headers safely & strip forbidden prototype keys
  const headers: string[] = [];
  const headerCounts = new Map<string, number>();
  const skipCols = new Set<number>();

  rawHeaders.forEach((h, idx) => {
    if (isForbiddenObjectKey(h)) {
      skipCols.add(idx);
      warnings.push(`Ignored unsafe column header "${h}".`);
      headers.push(h);
      return;
    }
    const count = (headerCounts.get(h) || 0) + 1;
    headerCounts.set(h, count);
    headers.push(count === 1 ? h : `${h}_${count}`);
  });

  const dataRows = matrix.slice(1);
  const truncated = dataRows.length > maxRows;
  if (truncated) {
    warnings.push(`Input had ${dataRows.length} rows; truncated to the maximum of ${maxRows} rows.`);
  }

  const limited = dataRows.slice(0, maxRows);
  const rows: Array<Record<string, string>> = [];

  for (const cells of limited) {
    const obj = Object.create(null) as Record<string, string>;
    let hasValue = false;
    for (let c = 0; c < headers.length; c++) {
      if (skipCols.has(c)) continue;
      const key = headers[c];
      if (!key || isForbiddenObjectKey(key)) continue;
      const val = stripHtmlAndControlChars(cells[c] ?? "");
      if (val) hasValue = true;
      obj[key] = val;
    }
    if (hasValue) rows.push(obj);
  }

  return {
    delimiter,
    headers: headers.filter((_, idx) => !skipCols.has(idx)),
    rows,
    rawRowCount: dataRows.length,
    truncated,
    warnings,
  };
}

export function buildManualRow(
  input: Partial<Record<BulkImportFieldKey, string>>
): Record<string, string> {
  const row = Object.create(null) as Record<string, string>;
  for (const [k, v] of Object.entries(input || {})) {
    if (isForbiddenObjectKey(k)) continue;
    row[k] = stripHtmlAndControlChars(v);
  }
  return row;
}

export function applyHeaderMapping(
  rows: ReadonlyArray<Record<string, string>>,
  mapping: Record<string, BulkImportFieldKey | "">
): Array<Record<string, string>> {
  return rows.map((rawRow) => {
    const mapped = Object.create(null) as Record<string, string>;
    for (const [col, target] of Object.entries(mapping)) {
      if (!target || isForbiddenObjectKey(col) || isForbiddenObjectKey(target)) continue;
      const val = rawRow[col];
      if (val !== undefined && String(val).trim() !== "") {
        mapped[target] = stripHtmlAndControlChars(val);
      }
    }
    return mapped;
  });
}
