"use client";

import Link from "next/link";
import { useState } from "react";

import { api } from "~/trpc/react";

export function ProjectsView() {
  const utils = api.useUtils();
  const orgs = api.organization.list.useQuery();
  const projects = api.project.list.useQuery();

  const [orgName, setOrgName] = useState("");
  const [projectName, setProjectName] = useState("");
  const [selectedOrg, setSelectedOrg] = useState("");

  const createOrg = api.organization.create.useMutation({
    onSuccess: async () => {
      setOrgName("");
      await utils.organization.list.invalidate();
    },
  });
  const createProject = api.project.create.useMutation({
    onSuccess: async () => {
      setProjectName("");
      await utils.project.list.invalidate();
    },
  });

  const orgOptions = orgs.data ?? [];
  const activeOrg = selectedOrg !== "" ? selectedOrg : (orgOptions[0]?.id ?? "");

  return (
    <div className="space-y-8">
      {/* Organizations */}
      <section>
        <h2 className="text-lg font-semibold text-slate-900">Organizations</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {orgs.isLoading && <p className="text-sm text-slate-500">Loading…</p>}
          {orgOptions.map((o) => (
            <span
              key={o.id}
              className="rounded-full bg-white px-3 py-1 text-sm text-slate-700 ring-1 ring-slate-200"
            >
              {o.name} · {o.role.toLowerCase()}
            </span>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (orgName.trim()) createOrg.mutate({ name: orgName.trim() });
          }}
          className="mt-3 flex gap-2"
        >
          <input
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            placeholder="New organization name"
            className="w-64 rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            disabled={createOrg.isPending}
            className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-60"
          >
            {createOrg.isPending ? "Adding…" : "Add org"}
          </button>
        </form>
      </section>

      {/* Projects */}
      <section>
        <h2 className="text-lg font-semibold text-slate-900">Projects</h2>

        {projects.isLoading ? (
          <p className="mt-3 text-sm text-slate-500">Loading projects…</p>
        ) : projects.data && projects.data.length > 0 ? (
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {projects.data.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/projects/${p.id}`}
                  className="block rounded-lg border border-slate-200 bg-white p-4 hover:border-slate-300 hover:shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-medium text-slate-900">{p.name}</h3>
                    <span className="text-xs text-slate-400">
                      {p.role.toLowerCase()}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {p.organization.name} · {p.articleCount} article
                    {p.articleCount === 1 ? "" : "s"}
                  </p>
                  {p.description && (
                    <p className="mt-2 line-clamp-2 text-sm text-slate-600">
                      {p.description}
                    </p>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
            No projects yet. Create one below to get started.
          </div>
        )}

        {/* Create project */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (projectName.trim() && activeOrg)
              createProject.mutate({
                orgId: activeOrg,
                name: projectName.trim(),
              });
          }}
          className="mt-4 flex flex-wrap items-center gap-2"
        >
          <input
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="New project name"
            className="w-64 rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={activeOrg}
            onChange={(e) => setSelectedOrg(e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            {orgOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <button
            disabled={createProject.isPending || !activeOrg}
            className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-60"
          >
            {createProject.isPending ? "Creating…" : "Create project"}
          </button>
        </form>
        {createProject.error && (
          <p className="mt-2 text-sm text-red-600">
            {createProject.error.message}
          </p>
        )}
      </section>
    </div>
  );
}
