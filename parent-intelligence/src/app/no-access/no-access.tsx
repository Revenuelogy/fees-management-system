"use client";

import { Hourglass } from "lucide-react";
import { signOut } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import type { Viewer } from "@/lib/types";
import { Button } from "@/components/ui/button";

export function NoAccess() {
  const me = useApi<Viewer>("/api/auth/me");
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="max-w-md rounded-[28px] bg-surface p-8 text-center shadow-card">
        <Hourglass className="mx-auto mb-3 size-8 text-muted" aria-hidden />
        <h1 className="text-headline font-semibold text-ink">Waiting for access</h1>
        <p className="mt-2 text-subhead text-ink-2">
          {me.data?.email ? `${me.data.email} has` : "Your account has"} no role yet. An admin gives it one in the Fees app under
          Settings → Staff.
        </p>
        <Button className="mt-5" onClick={signOut}>
          Sign out
        </Button>
      </div>
    </main>
  );
}
