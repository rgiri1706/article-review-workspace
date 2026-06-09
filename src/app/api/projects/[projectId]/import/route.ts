import { TRPCError } from "@trpc/server";
import { type NextRequest, NextResponse } from "next/server";

import { requireProjectAccess } from "~/server/api/authz";
import { auth } from "~/server/auth";
import { db } from "~/server/db";
import {
  readWorkbook,
  validateRows,
  type ExistingKeys,
} from "~/server/import/articleImport";

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * POST /api/projects/:projectId/import
 *
 * Accepts a multipart form upload with a `file` (.xlsx) field and an optional
 * `dryRun` field ("true" => validate and return a preview without inserting).
 *
 * Only project OWNERs may import. Returns a per-row report plus a summary.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;

  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Authorization: only OWNERs may import. Map our authz errors to HTTP codes.
  try {
    await requireProjectAccess(db, session.user.id, projectId, ["OWNER"]);
  } catch (err) {
    if (err instanceof TRPCError) {
      const status = err.code === "FORBIDDEN" ? 403 : 404;
      return NextResponse.json({ error: err.message }, { status });
    }
    throw err;
  }

  const form = await req.formData();
  const file = form.get("file");
  const dryRun = form.get("dryRun") === "true";

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
  }
  if (!file.name.toLowerCase().endsWith(".xlsx")) {
    return NextResponse.json(
      { error: "Please upload an .xlsx file." },
      { status: 400 },
    );
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: "File too large (max 5 MB)." },
      { status: 400 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());

  let rawRows;
  try {
    rawRows = await readWorkbook(buffer);
  } catch {
    return NextResponse.json(
      { error: "Could not read the spreadsheet. Is it a valid .xlsx file?" },
      { status: 400 },
    );
  }

  if (rawRows.length === 0) {
    return NextResponse.json(
      { error: "The spreadsheet has no data rows." },
      { status: 400 },
    );
  }

  // Load keys already present in this project for duplicate detection.
  const existingArticles = await db.article.findMany({
    where: { projectId },
    select: { pmid: true, doi: true },
  });
  const existing: ExistingKeys = {
    pmids: new Set(
      existingArticles.map((a) => a.pmid).filter((p): p is string => !!p),
    ),
    dois: new Set(
      existingArticles
        .map((a) => a.doi?.toLowerCase())
        .filter((d): d is string => !!d),
    ),
  };

  const { rows, summary } = validateRows(rawRows, existing);

  // Strip the heavy `data` field out of the report we send back.
  const report = rows.map((r) => ({
    rowNumber: r.rowNumber,
    status: r.status,
    title: r.title,
    messages: r.messages,
  }));

  if (dryRun) {
    return NextResponse.json({ dryRun: true, summary, rows: report });
  }

  // Insert the importable rows (valid + warning). skipDuplicates guards against
  // any race on the (projectId, pmid) unique constraint.
  const toInsert = rows
    .filter((r) => r.data !== null)
    .map((r) => ({ ...r.data!, projectId }));

  let imported = 0;
  if (toInsert.length > 0) {
    const result = await db.article.createMany({
      data: toInsert,
      skipDuplicates: true,
    });
    imported = result.count;
  }

  return NextResponse.json({ dryRun: false, imported, summary, rows: report });
}
