"use client";

import { signOut } from "next-auth/react";
import Link from "next/link";

export function AppHeader({ email }: { email?: string | null }) {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <Link href="/projects" className="font-semibold text-slate-900">
          Article Review Workspace
        </Link>
        <div className="flex items-center gap-3 text-sm text-slate-500">
          {email && <span className="hidden sm:inline">{email}</span>}
          <button
            onClick={() => signOut({ callbackUrl: "/signin" })}
            className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
          >
            Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
