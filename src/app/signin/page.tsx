import { redirect } from "next/navigation";

import { auth } from "~/server/auth";
import { SignInForm } from "~/app/_components/signin-form";

export default async function SignInPage() {
  const session = await auth();
  if (session?.user) redirect("/projects");

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">
          Article Review Workspace
        </h1>
        <p className="mt-1 text-sm text-slate-500">Sign in to continue.</p>
        <SignInForm />
        <div className="mt-6 rounded-md bg-slate-50 p-3 text-xs text-slate-500">
          <p className="font-medium text-slate-600">Demo account</p>
          <p>demo@easyslr.com / demo1234</p>
        </div>
      </div>
    </main>
  );
}
