"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import { apiUrl } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import type { FoundFamily } from "@/lib/types";
import { useApp } from "@/components/layout/shell";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { ObservationForm } from "@/components/intel/observation-form";

/**
 * Quick logging: find a family (by name, phone or child, or by class), then record what happened. Teachers
 * land here; everyone else uses it to log several families in a row after a PTM or a round of calls.
 */
export function RecordView({ family, classId }: { family: string | null; classId: string | null }) {
  const router = useRouter();
  const { classes, reader } = useApp();
  const [q, setQ] = useState("");
  const pick = (id: string | null) => router.replace(apiUrl("/record", { family: id, class: classId }), { scroll: false });

  const chosen = useApi<FoundFamily[]>(family ? apiUrl("/api/find", { id: family }) : null);
  const list = useApi<FoundFamily[]>(
    !family && (q.trim().length >= 2 || classId) ? apiUrl("/api/find", { q: q.trim() || null, class: classId }) : null,
    { keepPreviousData: true },
  );
  const f = chosen.data?.[0];

  return (
    <div className="animate-rise">
      <PageHeader
        title="Record"
        description="Log what you saw or heard about a family: a PTM, a call, a classroom note."
        info="Every entry says where it came from and whether staff saw it or the parent said it. Scores use only these facts."
      />
      {family ? (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <Card>
            <button type="button" onClick={() => pick(null)} className="mb-4 inline-flex items-center gap-1 text-footnote text-accent hover:underline">
              <ArrowLeft className="size-3.5" /> Another family
            </button>
            {!f ? (
              <div className="h-20 animate-pulse rounded-xl bg-fill-2" />
            ) : (
              <>
                <div className="flex items-center gap-3">
                  <Avatar name={f.name} size="lg" />
                  <div className="min-w-0">
                    <div className="text-headline font-semibold text-ink">{f.name}</div>
                    {f.phone && <div className="text-footnote text-ink-2">{f.phone}</div>}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1">
                  {f.children.map((c) => (
                    <Badge key={c.id} tone="accent">
                      {c.name}
                      {c.class_name && ` · ${c.class_name}`}
                    </Badge>
                  ))}
                </div>
                {reader && (
                  <Link href={`/families/${f.parent_id}`} className="mt-4 inline-flex items-center gap-1 text-footnote text-accent hover:underline">
                    Open the full profile <ChevronRight className="size-3.5" />
                  </Link>
                )}
              </>
            )}
          </Card>
          <Card title="What happened">{f ? <ObservationForm parentId={f.parent_id} kids={f.children} /> : null}</Card>
        </div>
      ) : (
        <Card>
          <div className="flex flex-wrap gap-2">
            <label className="flex h-10 min-w-[220px] flex-1 items-center gap-2 rounded-xl bg-fill-2 px-3.5 text-ink-2">
              <Search className="size-4" aria-hidden />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Parent, child or phone"
                aria-label="Find a family"
                autoFocus
                className="min-w-0 flex-1 bg-transparent text-body text-ink placeholder:text-muted focus:outline-none"
              />
            </label>
            <Select
              aria-label="Class"
              value={classId ?? ""}
              onChange={(e) => router.replace(apiUrl("/record", { class: e.target.value || null }), { scroll: false })}
              className="w-auto"
            >
              <option value="">Or pick a class</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
          </div>
          <ul className="mt-4 divide-y divide-line">
            {(list.data ?? []).map((x) => (
              <li key={x.parent_id}>
                <button type="button" onClick={() => pick(x.parent_id)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-fill-2">
                  <Avatar name={x.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="text-subhead font-semibold text-ink">{x.name}</div>
                    <div className="truncate text-caption text-ink-2">
                      {x.children.map((c) => `${c.name}${c.class_name ? ` · ${c.class_name}` : ""}`).join(", ")}
                    </div>
                  </div>
                  <ChevronRight className="size-4 text-muted" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          {!list.data && <p className="mt-4 text-subhead text-ink-2">Type at least two letters, or pick a class.</p>}
          {list.data?.length === 0 && <p className="mt-4 text-subhead text-ink-2">No family found.</p>}
        </Card>
      )}
    </div>
  );
}
