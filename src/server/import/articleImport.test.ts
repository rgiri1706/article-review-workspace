import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  readWorkbook,
  validateRows,
  type RawRow,
} from "./articleImport";

const FIXED_NOW = new Date("2026-06-06T00:00:00Z");

function row(rowNumber: number, data: Partial<RawRow>): RawRow {
  return { rowNumber, ...data };
}

describe("validateRows", () => {
  it("accepts a complete, valid row", () => {
    const { rows, summary } = validateRows(
      [row(2, { pmid: "1", title: "A study", publicationYear: "2020" })],
      undefined,
      FIXED_NOW,
    );
    expect(summary.valid).toBe(1);
    expect(rows[0]!.status).toBe("valid");
    expect(rows[0]!.data?.publicationYear).toBe(2020);
  });

  it("rejects a row with no title", () => {
    const { rows, summary } = validateRows(
      [row(2, { pmid: "1", publicationYear: "2020" })],
      undefined,
      FIXED_NOW,
    );
    expect(summary.error).toBe(1);
    expect(rows[0]!.status).toBe("error");
    expect(rows[0]!.data).toBeNull();
  });

  it("allows a blank PMID when a title is present", () => {
    const { summary } = validateRows(
      [row(2, { title: "No PMID here" })],
      undefined,
      FIXED_NOW,
    );
    expect(summary.valid).toBe(1);
  });

  it("nulls a non-numeric publication year with a warning", () => {
    const { rows } = validateRows(
      [row(2, { title: "Bad year", publicationYear: "Twenty twenty" })],
      undefined,
      FIXED_NOW,
    );
    expect(rows[0]!.status).toBe("warning");
    expect(rows[0]!.data?.publicationYear).toBeNull();
    expect(rows[0]!.messages[0]).toMatch(/Invalid publication year/);
  });

  it("nulls a future / out-of-range publication year with a warning", () => {
    const { rows } = validateRows(
      [row(2, { title: "Future", publicationYear: "2035" })],
      undefined,
      FIXED_NOW,
    );
    expect(rows[0]!.status).toBe("warning");
    expect(rows[0]!.data?.publicationYear).toBeNull();
  });

  it("flags a duplicate PMID within the same file", () => {
    const { rows, summary } = validateRows(
      [
        row(2, { pmid: "100", title: "First" }),
        row(3, { pmid: "100", title: "Second" }),
      ],
      undefined,
      FIXED_NOW,
    );
    expect(summary.valid).toBe(1);
    expect(summary.duplicate).toBe(1);
    expect(rows[1]!.status).toBe("duplicate");
  });

  it("flags a duplicate DOI within the same file (case-insensitive)", () => {
    const { summary } = validateRows(
      [
        row(2, { title: "First", doi: "10.1/ABC" }),
        row(3, { title: "Second", doi: "10.1/abc" }),
      ],
      undefined,
      FIXED_NOW,
    );
    expect(summary.duplicate).toBe(1);
  });

  it("flags duplicates against keys already in the project", () => {
    const { rows } = validateRows(
      [row(2, { pmid: "999", title: "Already imported" })],
      { pmids: new Set(["999"]), dois: new Set() },
      FIXED_NOW,
    );
    expect(rows[0]!.status).toBe("duplicate");
  });

  it("trims whitespace and strips a DOI: prefix", () => {
    const { rows } = validateRows(
      [row(2, { pmid: "  42  ", title: "  Spaced  ", doi: " DOI:10.1/x " })],
      undefined,
      FIXED_NOW,
    );
    expect(rows[0]!.data?.pmid).toBe("42");
    expect(rows[0]!.data?.title).toBe("Spaced");
    expect(rows[0]!.data?.doi).toBe("10.1/x");
  });
});

describe("readWorkbook + validateRows against the sample file", () => {
  it("classifies the provided sample_article_import.xlsx correctly", async () => {
    const buffer = readFileSync(
      join(process.cwd(), "sample_article_import.xlsx"),
    );
    const raw = await readWorkbook(buffer);
    const { summary } = validateRows(raw, undefined, FIXED_NOW);

    expect(summary.total).toBe(25);
    expect(summary.error).toBe(1); // missing title
    expect(summary.duplicate).toBe(2); // dup PMID + dup DOI
    expect(summary.warning).toBe(2); // bad year + future year
    expect(summary.valid).toBe(20);
  });
});
