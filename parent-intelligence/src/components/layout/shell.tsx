"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { SWRConfig, type SWRConfiguration } from "swr";
import { CalendarCheck, LayoutGrid, LogOut, Menu, NotebookPen, ShieldAlert, UsersRound, X } from "lucide-react";
import { ApiError, signOut } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { cn } from "@/lib/cn";
import { canEdit, canRead, homeFor, ROLE_LABELS, seesSensitive } from "@/lib/roles";
import type { AppRole, SchoolClass, Viewer } from "@/lib/types";
import { Avatar } from "@/components/ui/avatar";
import { ErrorCard } from "@/components/ui/page-state";
import { FamilySearch } from "@/components/layout/family-search";

type Bootstrap = { viewer: Viewer; school_name: string; classes: SchoolClass[] };

type AppContextValue = Bootstrap & {
  viewer: Viewer & { role: AppRole };
  /** reads family profiles and scores */
  reader: boolean;
  /** edits profiles, sees school analytics */
  editor: boolean;
  /** sees home learning, stability, child health */
  sensitive: boolean;
};

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp() is only available inside the signed-in app shell.");
  return ctx;
}

const SWR_OPTIONS: SWRConfiguration = {
  dedupingInterval: 5_000,
  focusThrottleInterval: 15_000,
  refreshInterval: 120_000,
  errorRetryCount: 3,
  shouldRetryOnError: (e) => !(e instanceof ApiError) || e.status === 0 || e.status >= 500,
};

const NAV: { href: string; label: string; icon: React.ElementType; color: string; show: (r: AppRole) => boolean; match?: string[] }[] = [
  { href: "/", label: "Overview", icon: LayoutGrid, color: "bg-tile-indigo", show: canEdit },
  { href: "/families", label: "Families", icon: UsersRound, color: "bg-tile-blue", show: canRead },
  { href: "/record", label: "Record", icon: NotebookPen, color: "bg-tile-green", show: () => true },
  { href: "/events", label: "PTMs & events", icon: CalendarCheck, color: "bg-tile-orange", show: () => true },
];

/** Pages a role may open (the API refuses the data either way). */
function mayOpen(role: AppRole, pathname: string) {
  if (pathname === "/") return canEdit(role);
  if (pathname.startsWith("/families")) return canRead(role);
  return true;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <SWRConfig value={SWR_OPTIONS}>
      <Shell>{children}</Shell>
    </SWRConfig>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const boot = useApi<Bootstrap>("/api/bootstrap");
  const pathname = usePathname();
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const role = boot.data?.viewer.role ?? null;
  // each role lands on its own first page
  useEffect(() => {
    if (role && pathname === "/" && !canEdit(role)) router.replace(homeFor(role));
  }, [role, pathname, router]);

  if (!boot.data) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        {boot.error ? (
          <ErrorCard message={boot.error.message} onRetry={() => boot.mutate()} />
        ) : (
          <span className="size-9 animate-pulse rounded-[11px] bg-gradient-to-b from-[#7a78ff] to-[#4b49c8]" aria-label="Loading" />
        )}
      </div>
    );
  }

  const r = boot.data.viewer.role as AppRole;
  const value: AppContextValue = {
    ...boot.data,
    viewer: { ...boot.data.viewer, role: r },
    reader: canRead(r),
    editor: canEdit(r),
    sensitive: seesSensitive(r),
  };
  const name = boot.data.viewer.full_name || boot.data.viewer.email;
  const items = NAV.filter((i) => i.show(r));
  const allowed = mayOpen(r, pathname);

  const nav = (
    <nav className="flex flex-col gap-0.5 px-3 pb-6" aria-label="Main" onClick={(e) => (e.target as HTMLElement).closest("a") && setMenu(false)}>
      {items.map((i) => {
        const active = i.href === "/" ? pathname === "/" : pathname === i.href || pathname.startsWith(i.href + "/");
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-[10px] px-2 py-[7px] text-subhead transition-colors",
              active ? "bg-fill font-semibold text-ink" : "text-ink hover:bg-fill-2",
            )}
          >
            <span className={cn("inline-flex size-[26px] items-center justify-center rounded-[7px] text-white", i.color)}>
              <i.icon className="size-[15px]" strokeWidth={2.2} aria-hidden />
            </span>
            {i.label}
          </Link>
        );
      })}
      {value.reader && process.env.NEXT_PUBLIC_FEES_URL && (
        <a
          href={process.env.NEXT_PUBLIC_FEES_URL}
          className="mt-4 rounded-[10px] px-2 py-[7px] text-footnote text-ink-2 hover:bg-fill-2 hover:text-ink"
        >
          Open the Fees app ↗
        </a>
      )}
    </nav>
  );

  const brand = (
    <Link href={homeFor(r)} className="flex items-center gap-3 px-5 pb-5 pt-5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] bg-gradient-to-b from-[#7a78ff] to-[#4b49c8] text-white shadow-[0_2px_6px_rgba(75,73,200,0.35)]">
        <UsersRound className="size-[18px]" strokeWidth={2.4} aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-subhead font-semibold leading-tight text-ink">{boot.data.school_name}</span>
        <span className="block text-caption text-muted">Parent Intelligence</span>
      </span>
    </Link>
  );

  return (
    <AppContext.Provider value={value}>
      <div className="min-h-screen">
        <button
          type="button"
          onClick={() => setMenu(true)}
          className="no-print fixed left-3 top-[10px] z-40 inline-flex size-9 items-center justify-center rounded-full bg-fill text-ink backdrop-blur lg:hidden"
          aria-label="Open menu"
        >
          <Menu className="size-5" />
        </button>
        <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col overflow-y-auto border-r border-line bg-[color-mix(in_srgb,var(--surface)_72%,transparent)] backdrop-blur-2xl lg:flex">
          {brand}
          {nav}
        </aside>
        {menu && (
          <div className="no-print fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
            <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={() => setMenu(false)} />
            <aside className="animate-rise absolute inset-y-0 left-0 flex w-[272px] flex-col overflow-y-auto bg-surface shadow-pop">
              <div className="flex items-center justify-between pr-3">
                {brand}
                <button type="button" onClick={() => setMenu(false)} aria-label="Close menu" className="rounded-full p-1.5 text-ink-2 hover:bg-fill">
                  <X className="size-5" />
                </button>
              </div>
              {nav}
            </aside>
          </div>
        )}
        <div className="lg:pl-[232px] print:pl-0">
          <header className="no-print sticky top-0 z-20 border-b border-line bg-glass backdrop-blur-2xl backdrop-saturate-150">
            <div className="mx-auto flex h-14 max-w-[1320px] items-center gap-3 pl-14 pr-3 sm:pr-6 lg:pl-8">
              <FamilySearch className="min-w-0 max-w-[420px] flex-1" target={value.reader ? "profile" : "record"} />
              <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
                <div className="hidden items-center gap-2.5 md:flex">
                  <Avatar name={name} size="sm" />
                  <div className="leading-tight">
                    <div className="max-w-[140px] truncate text-footnote font-semibold text-ink">{name}</div>
                    <div className="text-caption text-muted">{ROLE_LABELS[r]}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={signOut}
                  title="Sign out"
                  aria-label="Sign out"
                  className="inline-flex size-8 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-fill hover:text-ink"
                >
                  <LogOut className="size-4" />
                </button>
              </div>
            </div>
          </header>
          <main className="mx-auto max-w-[1320px] px-4 pb-16 pt-6 sm:px-6 sm:pt-8 lg:px-8">
            {allowed ? (
              children
            ) : (
              <div className="mx-auto mt-10 max-w-md rounded-[28px] bg-surface p-8 text-center shadow-card">
                <ShieldAlert className="mx-auto mb-3 size-8 text-muted" aria-hidden />
                <h1 className="text-headline font-semibold text-ink">You don&rsquo;t have access to this page</h1>
                <p className="mt-2 text-subhead text-ink-2">
                  {canRead(r) ? "School-wide parent analytics are for admin, accountant and principal." : "Teachers record observations, PTMs and events."}
                </p>
                <Link href={homeFor(r)} className="mt-5 inline-flex h-11 items-center rounded-full bg-accent px-5 text-subhead font-semibold text-accent-ink">
                  Go to my page
                </Link>
              </div>
            )}
          </main>
        </div>
      </div>
    </AppContext.Provider>
  );
}
