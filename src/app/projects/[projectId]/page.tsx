import { TRPCError } from "@trpc/server";
import { notFound, redirect } from "next/navigation";

import { AppHeader } from "~/app/_components/app-header";
import { Workspace } from "~/app/_components/workspace";
import { auth } from "~/server/auth";
import { api } from "~/trpc/server";

export default async function ProjectWorkspacePage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect("/signin");

  const { projectId } = await params;

  // Server-side access check: project.get throws NOT_FOUND for non-members.
  let project;
  try {
    project = await api.project.get({ projectId });
  } catch (err) {
    if (err instanceof TRPCError && err.code === "NOT_FOUND") notFound();
    throw err;
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader email={session.user.email} />
      <Workspace
        projectId={project.id}
        projectName={project.name}
        role={project.role}
      />
    </div>
  );
}
