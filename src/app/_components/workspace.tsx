"use client";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";

import { ImportPanel } from "~/app/_components/import-panel";
import { api } from "~/trpc/react";

type Decision = "UNSCREENED" | "INCLUDE" | "EXCLUDE" | "MAYBE";
type Priority = "LOW" | "MEDIUM" | "HIGH";
type SortBy = "title" | "publicationYear" | "createdAt" | "decision";

const DECISIONS: Decision[] = ["INCLUDE", "MAYBE", "EXCLUDE"];
const DECISION_STYLES: Record<Decision, string> = {
  UNSCREENED: "bg-slate-100 text-slate-600",
  INCLUDE: "bg-emerald-100 text-emerald-800",
  MAYBE: "bg-amber-100 text-amber-800",
  EXCLUDE: "bg-red-100 text-red-800",
};

const FILTERS: { label: string; value: Decision | "ALL" }[] = [
  { label: "All", value: "ALL" },
  { label: "Unscreened", value: "UNSCREENED" },
  { label: "Include", value: "INCLUDE" },
  { label: "Maybe", value: "MAYBE" },
  { label: "Exclude", value: "EXCLUDE" },
];

/** Small debounce hook for the search box. */
function useDebounced<T>(value: T, ms = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

export function Workspace({
  projectId,
  projectName,
  role,
}: {
  projectId: string;
  projectName: string;
  role: "OWNER" | "REVIEWER";
}) {
  const utils = api.useUtils();

  const [searchInput, setSearchInput] = useState("");
  const search = useDebounced(searchInput);
  const [decisionFilter, setDecisionFilter] = useState<Decision | "ALL">("ALL");
  const [sortBy, setSortBy] = useState<SortBy>("createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [editingNotes, setEditingNotes] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");

  // Reset to page 1 whenever filters change.
  useEffect(() => setPage(1), [search, decisionFilter, sortBy, sortDir]);

  const list = api.article.list.useQuery({
    projectId,
    search: search || undefined,
    decision: decisionFilter === "ALL" ? undefined : decisionFilter,
    sortBy,
    sortDir,
    page,
    pageSize: 20,
  });

  const updateReview = api.article.updateReview.useMutation({
    onSuccess: async () => {
      await utils.article.list.invalidate();
    },
  });

  function toggleSort(field: SortBy) {
    if (sortBy === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(field);
      setSortDir("asc");
    }
  }

  const sortArrow = (field: SortBy) =>
    sortBy === field ? (sortDir === "asc" ? " ▲" : " ▼") : "";

  return (
    <main className="mx-auto max-w-6xl px-4 py-6">
      <div className="mb-4">
        <Link href="/projects" className="text-sm text-slate-500 hover:underline">
          ← Projects
        </Link>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">
          {projectName}
        </h1>
      </div>

      {/* Import */}
      <section className="mb-6 rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="mb-2 text-sm font-semibold text-slate-700">
          Import articles (.xlsx)
        </h2>
        <ImportPanel
          projectId={projectId}
          canImport={role === "OWNER"}
          onImported={() => utils.article.list.invalidate()}
        />
      </section>

      {/* Toolbar */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search title, author, journal…"
          className="w-72 rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <div className="flex gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              onClick={() => setDecisionFilter(f.value)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                decisionFilter === f.value
                  ? "bg-slate-900 text-white"
                  : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th
                className="cursor-pointer px-3 py-2 font-medium"
                onClick={() => toggleSort("title")}
              >
                Title{sortArrow("title")}
              </th>
              <th className="px-3 py-2 font-medium">PMID</th>
              <th
                className="cursor-pointer px-3 py-2 font-medium"
                onClick={() => toggleSort("publicationYear")}
              >
                Year{sortArrow("publicationYear")}
              </th>
              <th className="px-3 py-2 font-medium">Decision</th>
              <th className="px-3 py-2 font-medium">Priority</th>
              <th className="px-3 py-2 font-medium">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.isLoading && (
              <tr>
                <td colSpan={6} className="px-3 py-10 text-center text-slate-400">
                  Loading articles…
                </td>
              </tr>
            )}
            {list.isError && (
              <tr>
                <td colSpan={6} className="px-3 py-10 text-center text-red-600">
                  Failed to load articles.{" "}
                  <button
                    onClick={() => list.refetch()}
                    className="underline"
                  >
                    Retry
                  </button>
                </td>
              </tr>
            )}
            {list.data?.items.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-10 text-center text-slate-400">
                  {search || decisionFilter !== "ALL"
                    ? "No articles match your filters."
                    : "No articles yet. Import an .xlsx file above to begin."}
                </td>
              </tr>
            )}
            {list.data?.items.map((a) => (
              <Fragment key={a.id}>
                <tr className="align-top hover:bg-slate-50">
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-900">{a.title}</div>
                    <div className="text-xs text-slate-500">
                      {[a.firstAuthor, a.journal, a.publicationYear]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-slate-600">{a.pmid ?? "—"}</td>
                  <td className="px-3 py-2 text-slate-600">
                    {a.publicationYear ?? "—"}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex gap-1">
                      {DECISIONS.map((d) => {
                        const active = a.decision === d;
                        return (
                          <button
                            key={d}
                            onClick={() =>
                              updateReview.mutate({
                                articleId: a.id,
                                decision: active ? "UNSCREENED" : d,
                              })
                            }
                            className={`rounded px-2 py-1 text-xs font-medium ${
                              active
                                ? DECISION_STYLES[d]
                                : "bg-slate-50 text-slate-400 hover:bg-slate-100"
                            }`}
                          >
                            {d[0] + d.slice(1).toLowerCase()}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={a.priority ?? ""}
                      onChange={(e) =>
                        updateReview.mutate({
                          articleId: a.id,
                          priority: (e.target.value || null) as Priority | null,
                        })
                      }
                      className="rounded border border-slate-200 px-1.5 py-1 text-xs"
                    >
                      <option value="">—</option>
                      <option value="LOW">Low</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="HIGH">High</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <button
                      onClick={() => {
                        setEditingNotes(editingNotes === a.id ? null : a.id);
                        setNoteDraft(a.notes ?? "");
                      }}
                      className="text-xs text-slate-500 underline"
                    >
                      {a.notes ? "Edit" : "Add"}
                      {a.notes ? ` (${a.notes.length})` : ""}
                    </button>
                  </td>
                </tr>
                {editingNotes === a.id && (
                  <tr className="bg-slate-50">
                    <td colSpan={6} className="px-3 py-2">
                      <textarea
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        rows={2}
                        className="w-full rounded border border-slate-300 p-2 text-sm"
                        placeholder="Reviewer notes…"
                      />
                      <div className="mt-1 flex gap-2">
                        <button
                          onClick={() => {
                            updateReview.mutate({
                              articleId: a.id,
                              notes: noteDraft || null,
                            });
                            setEditingNotes(null);
                          }}
                          className="rounded bg-slate-900 px-3 py-1 text-xs font-medium text-white"
                        >
                          Save
                        </button>
                        <button
                          onClick={() => setEditingNotes(null)}
                          className="rounded px-3 py-1 text-xs text-slate-500"
                        >
                          Cancel
                        </button>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {list.data && list.data.total > 0 && (
        <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
          <span>
            {list.data.total} article{list.data.total === 1 ? "" : "s"}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
            >
              Prev
            </button>
            <span>
              Page {list.data.page} of {Math.max(1, list.data.pageCount)}
            </span>
            <button
              onClick={() => setPage((p) => p + 1)}
              disabled={page >= list.data.pageCount}
              className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
