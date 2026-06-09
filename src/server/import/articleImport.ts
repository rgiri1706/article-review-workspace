import ExcelJS from "exceljs";

/**
 * Article Excel import: parsing, normalization and validation.
 *
 * This module is intentionally free of any database access so it can be unit
 * tested in isolation. `readWorkbook` turns an .xlsx buffer into raw rows;
 * `validateRows` normalizes + classifies them given the keys already present
 * in the target project.
 */

/** Normalized, insert-ready article fields. */
export interface ArticleInput {
  pmid: string | null;
  title: string;
  authors: string | null;
  citation: string | null;
  firstAuthor: string | null;
  journal: string | null;
  publicationYear: number | null;
  createDate: Date | null;
  pmcid: string | null;
  nihmsId: string | null;
  doi: string | null;
}

/** A raw row as read from the spreadsheet (values may be missing/messy). */
export interface RawRow {
  rowNumber: number;
  pmid?: unknown;
  title?: unknown;
  authors?: unknown;
  citation?: unknown;
  firstAuthor?: unknown;
  journal?: unknown;
  publicationYear?: unknown;
  createDate?: unknown;
  pmcid?: unknown;
  nihmsId?: unknown;
  doi?: unknown;
}

export type RowStatus = "valid" | "warning" | "duplicate" | "error";

export interface RowResult {
  rowNumber: number;
  status: RowStatus;
  /** Human-readable notes about what was wrong / cleaned. */
  messages: string[];
  /** Normalized data, present unless the row is an error or duplicate. */
  data: ArticleInput | null;
  title: string | null;
}

export interface ValidationSummary {
  total: number;
  valid: number;
  warning: number;
  duplicate: number;
  error: number;
}

export interface ValidationResult {
  rows: RowResult[];
  summary: ValidationSummary;
}

/** Maps a normalized header label to a RawRow field key. */
const HEADER_MAP: Record<string, keyof Omit<RawRow, "rowNumber">> = {
  pmid: "pmid",
  title: "title",
  authors: "authors",
  citation: "citation",
  firstauthor: "firstAuthor",
  journalbook: "journal",
  journal: "journal",
  publicationyear: "publicationYear",
  createdate: "createDate",
  pmcid: "pmcid",
  nihmsid: "nihmsId",
  doi: "doi",
};

const normalizeHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Coerce an ExcelJS cell value (which may be rich text / hyperlink) to string. */
function cellToString(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    const obj = value as { text?: unknown; result?: unknown; richText?: unknown };
    if (typeof obj.text === "string") return obj.text;
    if (typeof obj.result === "string" || typeof obj.result === "number")
      return String(obj.result);
    if (Array.isArray(obj.richText))
      return obj.richText.map((r: { text?: string }) => r.text ?? "").join("");
  }
  return undefined;
}

/** Parse an .xlsx buffer into raw rows keyed by our known fields. */
export async function readWorkbook(buffer: Buffer): Promise<RawRow[]> {
  const wb = new ExcelJS.Workbook();
  // exceljs accepts a Node Buffer at runtime; cast around a Buffer-generics
  // mismatch in newer @types/node.
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];

  // Build a column-index -> field map from the header row.
  const headerRow = ws.getRow(1);
  const colToField = new Map<number, keyof Omit<RawRow, "rowNumber">>();
  headerRow.eachCell((cell, colNumber) => {
    const label = cellToString(cell.value);
    if (!label) return;
    const field = HEADER_MAP[normalizeHeader(label)];
    if (field) colToField.set(colNumber, field);
  });

  const rows: RawRow[] = [];
  for (let i = 2; i <= ws.rowCount; i++) {
    const row = ws.getRow(i);
    const raw: RawRow = { rowNumber: i };
    let hasAny = false;
    colToField.forEach((field, colNumber) => {
      const value = cellToString(row.getCell(colNumber).value);
      if (value !== undefined && value.trim() !== "") {
        raw[field] = value;
        hasAny = true;
      }
    });
    if (hasAny) rows.push(raw);
  }
  return rows;
}

/** Trim a value to a non-empty string, or null. */
function str(value: unknown): string | null {
  const s = cellToString(value);
  if (s === undefined) return null;
  const t = s.trim();
  return t === "" ? null : t;
}

/** Normalize a DOI: trim, drop a leading "doi:" prefix. */
function normalizeDoi(value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  return s.replace(/^doi:\s*/i, "").trim() || null;
}

const MIN_YEAR = 1500;

/** Parse + range-check a publication year. */
function parseYear(
  value: unknown,
  maxYear: number,
): { year: number | null; message?: string } {
  const s = str(value);
  if (!s) return { year: null };
  const n = Number(s);
  if (!Number.isInteger(n)) {
    return { year: null, message: `Invalid publication year "${s}" (ignored).` };
  }
  if (n < MIN_YEAR || n > maxYear) {
    return {
      year: null,
      message: `Publication year ${n} out of range (ignored).`,
    };
  }
  return { year: n };
}

/** Parse a "YYYY/MM/DD" (or ISO) create date; returns null if unparseable. */
function parseDate(value: unknown): Date | null {
  const s = str(value);
  if (!s) return null;
  const d = new Date(s.replace(/\//g, "-"));
  return isNaN(d.getTime()) ? null : d;
}

export interface ExistingKeys {
  pmids: Set<string>;
  dois: Set<string>; // store lower-cased
}

/**
 * Normalize and classify raw rows.
 *
 * Rules:
 *  - Title is required; rows without one are errors.
 *  - PMID and most fields are optional.
 *  - Invalid / out-of-range publication years are nulled with a warning
 *    (the row is still imported — "partially usable").
 *  - Duplicates are detected by PMID first, then DOI (case-insensitive),
 *    both within the file and against keys already in the project.
 */
export function validateRows(
  rawRows: RawRow[],
  existing: ExistingKeys = { pmids: new Set(), dois: new Set() },
  now: Date = new Date(),
): ValidationResult {
  const maxYear = now.getFullYear() + 1;
  const seenPmids = new Set<string>();
  const seenDois = new Set<string>();
  const rows: RowResult[] = [];

  for (const raw of rawRows) {
    const messages: string[] = [];
    const title = str(raw.title);
    const pmid = str(raw.pmid);
    const doi = normalizeDoi(raw.doi);
    const doiKey = doi?.toLowerCase();

    // 1. Hard requirement: title.
    if (!title) {
      rows.push({
        rowNumber: raw.rowNumber,
        status: "error",
        messages: ["Missing title — row skipped."],
        data: null,
        title: null,
      });
      continue;
    }

    // 2. Duplicate detection (PMID first, then DOI).
    let duplicateReason: string | null = null;
    if (pmid) {
      if (existing.pmids.has(pmid))
        duplicateReason = `PMID ${pmid} already exists in this project.`;
      else if (seenPmids.has(pmid))
        duplicateReason = `Duplicate PMID ${pmid} within the file.`;
    }
    if (!duplicateReason && doiKey) {
      if (existing.dois.has(doiKey))
        duplicateReason = `DOI ${doi} already exists in this project.`;
      else if (seenDois.has(doiKey))
        duplicateReason = `Duplicate DOI ${doi} within the file.`;
    }

    if (duplicateReason) {
      rows.push({
        rowNumber: raw.rowNumber,
        status: "duplicate",
        messages: [duplicateReason],
        data: null,
        title,
      });
      continue;
    }

    if (pmid) seenPmids.add(pmid);
    if (doiKey) seenDois.add(doiKey);

    // 3. Soft validation: publication year.
    const { year, message: yearMessage } = parseYear(
      raw.publicationYear,
      maxYear,
    );
    if (yearMessage) messages.push(yearMessage);

    const data: ArticleInput = {
      pmid,
      title,
      authors: str(raw.authors),
      citation: str(raw.citation),
      firstAuthor: str(raw.firstAuthor),
      journal: str(raw.journal),
      publicationYear: year,
      createDate: parseDate(raw.createDate),
      pmcid: str(raw.pmcid),
      nihmsId: str(raw.nihmsId),
      doi,
    };

    rows.push({
      rowNumber: raw.rowNumber,
      status: messages.length > 0 ? "warning" : "valid",
      messages,
      data,
      title,
    });
  }

  const summary: ValidationSummary = {
    total: rows.length,
    valid: rows.filter((r) => r.status === "valid").length,
    warning: rows.filter((r) => r.status === "warning").length,
    duplicate: rows.filter((r) => r.status === "duplicate").length,
    error: rows.filter((r) => r.status === "error").length,
  };

  return { rows, summary };
}
