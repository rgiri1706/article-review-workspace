import { redirect } from "next/navigation";

import { AppHeader } from "~/app/_components/app-header";
import { ProjectsView } from "~/app/_components/projects-view";
import { auth } from "~/server/auth";

export default async function ProjectsPage() {
  const session = await auth();
  if (!session?.user) redirect("/signin");

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader email={session.user.email} />
      <main className="mx-auto max-w-6xl px-4 py-8">
        <ProjectsView />
      </main>
    </div>
  );
}
