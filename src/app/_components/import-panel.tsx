"use client";

import { useRef, useState } from "react";

interface RowReport {
  rowNumber: number;
  status: "valid" | "warning" | "duplicate" | "error";
  title: string | null;
  messages: string[];
}
interface ImportReport {
  dryRun: boolean;
  imported?: number;
  summary: {
    total: number;
    valid: number;
    warning: number;
    duplicate: number;
    error: number;
  };
  rows: RowReport[];
}

const STATUS_STYLES: Record<RowReport["status"], string> = {
  valid: "text-emerald-700",
  warning: "text-amber-700",
  duplicate: "text-slate-500",
  error: "text-red-700",
};

export function ImportPanel({
  projectId,
  canImport,
  onImported,
}: {
  projectId: string;
  canImport: boolean;
  onImported: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);

  async function upload(dryRun: boolean) {
    if (!file) return;
    setBusy(true);
    setError(null);
    if (!dryRun) setReport((r) => (r?.dryRun ? null : r));
    try {
      const body = new FormData();
      body.append("file", file);
      if (dryRun) body.append("dryRun", "true");
      const res = await fetch(`/api/projects/${projectId}/import`, {
        method: "POST",
        body,
      });
      const json = (await res.json()) as ImportReport & { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Import failed.");
        return;
      }
      setReport(json);
      if (!dryRun) {
        onImported();
        if (fileRef.current) fileRef.current.value = "";
        setFile(null);
      }
    } catch {
      setError("Network error during upload.");
    } finally {
      setBusy(false);
    }
  }

  if (!canImport) {
    return (
      <p className="text-sm text-slate-500">
        Only project owners can import articles.
      </p>
    );
  }

  const problemRows = report?.rows.filter((r) => r.status !== "valid") ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setReport(null);
            setError(null);
          }}
          className="text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-slate-200"
        />
        <button
          onClick={() => upload(true)}
          disabled={!file || busy}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Preview
        </button>
        <button
          onClick={() => upload(false)}
          disabled={!file || busy}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
        >
          {busy ? "Working…" : "Import"}
        </button>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {report && (
        <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
          <p className="font-medium text-slate-800">
            {report.dryRun
              ? "Preview (nothing imported yet)"
              : `Imported ${report.imported} article${report.imported === 1 ? "" : "s"}.`}
          </p>
          <p className="mt-1 text-slate-600">
            {report.summary.total} rows · {report.summary.valid} clean ·{" "}
            {report.summary.warning} imported with warnings ·{" "}
            {report.summary.duplicate} duplicates skipped ·{" "}
            {report.summary.error} errors
          </p>
          {problemRows.length > 0 && (
            <ul className="mt-2 max-h-48 space-y-1 overflow-auto">
              {problemRows.map((r) => (
                <li key={r.rowNumber} className={STATUS_STYLES[r.status]}>
                  Row {r.rowNumber} [{r.status}]
                  {r.title ? ` "${r.title.slice(0, 40)}"` : ""}:{" "}
                  {r.messages.join(" ")}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
