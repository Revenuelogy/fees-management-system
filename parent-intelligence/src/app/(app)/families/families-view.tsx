"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { apiUrl } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { rupeesShort } from "@/lib/format";
import { BEHAVIOUR_ORDER, QUADRANTS, RISK_FLAGS } from "@/lib/labels";
import type { FamilyScores, Quadrant } from "@/lib/types";
import { useApp } from "@/components/layout/shell";
import { PageHeader } from "@/components/ui/page-header";
import { Pending } from "@/components/ui/page-state";
import { Select } from "@/components/ui/form";
import { Badge } from "@/components/ui/badge";
import { Empty } from "@/components/ui/empty";
import { BehaviourBadge, ScorePill, TrendBadge } from "@/components/intel/scores";
import { cn } from "@/lib/cn";

type Filters = { q: string; behaviour: string; quadrant: string; class: string; risk: string; flag: string; sort: string };

const BEHAVIOUR_NAMES: Record<string, string> = {
  upfront: "Pays upfront", on_time: "On time", late_complete: "Late but complete", behind: "Behind this year", carries_part: "Carries part",
  mostly_carried: "Half or less", next_year: "Pays next year", nothing_yet: "Nothing paid yet", multi_year_dues: "Several years owing",
  unpaid: "Has not paid", new: "Too new",
};

export function FamiliesView({ filters }: { filters: Filters }) {
  const router = useRouter();
  const { classes } = useApp();
  const [q, setQ] = useState(filters.q);
  const set = (patch: Partial<Filters>) => router.replace(apiUrl("/families", { ...filters, ...patch }), { scroll: false });

  // the search box updates the URL after a short pause
  useEffect(() => {
    if (q === filters.q) return;
    const t = setTimeout(() => router.replace(apiUrl("/families", { ...filters, q }), { scroll: false }), 300);
    return () => clearTimeout(t);
  }, [q, filters, router]);

  const list = useApi<FamilyScores[]>(apiUrl("/api/families", filters), { keepPreviousData: true });
  const active = Object.entries(filters).filter(([k, v]) => v && k !== "sort" && k !== "q");

  return (
    <div className="animate-rise">
      <PageHeader
        title="Families"
        description={list.data ? `${list.data.length} families` : "Every family with a child on the rolls"}
        info="Pays = payment reliability · Means = capacity to pay · Involved = engagement · Trust = satisfaction · Risk = risk of leaving. '?' means not enough evidence."
      >
        <label className="flex h-9 min-w-[220px] flex-1 items-center gap-2 rounded-full bg-surface px-3.5 text-ink-2 shadow-card sm:max-w-[320px]">
          <Search className="size-4" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Parent, child or phone"
            aria-label="Search families"
            className="min-w-0 flex-1 bg-transparent text-subhead text-ink placeholder:text-muted focus:outline-none"
          />
        </label>
        <Select aria-label="Payment behaviour" value={filters.behaviour} onChange={(e) => set({ behaviour: e.target.value })} className="h-9 w-auto bg-surface shadow-card">
          <option value="">Any behaviour</option>
          {BEHAVIOUR_ORDER.map((b) => (
            <option key={b} value={b}>{BEHAVIOUR_NAMES[b]}</option>
          ))}
        </Select>
        <Select aria-label="Can pay × will pay" value={filters.quadrant} onChange={(e) => set({ quadrant: e.target.value })} className="h-9 w-auto bg-surface shadow-card">
          <option value="">Any quadrant</option>
          {(Object.keys(QUADRANTS) as Quadrant[]).map((k) => (
            <option key={k} value={k}>{QUADRANTS[k].label}</option>
          ))}
          <option value="none">Not enough data</option>
        </Select>
        <Select aria-label="Class" value={filters.class} onChange={(e) => set({ class: e.target.value })} className="h-9 w-auto bg-surface shadow-card">
          <option value="">Any class</option>
          {classes.map((c) => (
            <option key={c.id} value={c.name}>{c.name}</option>
          ))}
        </Select>
        <Select aria-label="Sort" value={filters.sort || "risk"} onChange={(e) => set({ sort: e.target.value })} className="h-9 w-auto bg-surface shadow-card">
          <option value="risk">Most at risk first</option>
          <option value="due">Most due first</option>
          <option value="reliability">Least reliable first</option>
          <option value="engagement">Least involved first</option>
          <option value="completeness">Least known first</option>
          <option value="name">By name</option>
        </Select>
        <button
          type="button"
          onClick={() => set({ risk: filters.risk === "high" ? "" : "high" })}
          aria-pressed={filters.risk === "high"}
          className={cn(
            "h-9 rounded-full px-3.5 text-footnote font-medium shadow-card",
            filters.risk === "high" ? "bg-serious text-white" : "bg-surface text-ink-2 hover:text-ink",
          )}
        >
          May leave
        </button>
        {active.length > 0 && (
          <button
            type="button"
            onClick={() => router.replace(apiUrl("/families", { q: filters.q, sort: filters.sort }))}
            className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-footnote text-accent hover:bg-accent-soft"
          >
            <X className="size-3.5" /> Clear filters
          </button>
        )}
      </PageHeader>

      {!list.data ? (
        <Pending queries={[list]} />
      ) : list.data.length === 0 ? (
        <div className="rounded-[var(--radius-card)] bg-surface shadow-card">
          <Empty title="No family matches">Try fewer filters.</Empty>
        </div>
      ) : (
        <div className="overflow-hidden rounded-[var(--radius-card)] bg-surface shadow-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] text-footnote">
              <thead className="border-b border-line">
                <tr className="text-left text-caption text-muted">
                  <th className="px-5 py-3 font-medium">Family</th>
                  <th className="px-2 py-3 font-medium">How they pay</th>
                  <th className="px-2 py-3 text-center font-medium" title="Payment reliability">Pays</th>
                  <th className="px-2 py-3 text-center font-medium" title="Capacity to pay">Means</th>
                  <th className="px-2 py-3 text-center font-medium" title="Engagement">Involved</th>
                  <th className="px-2 py-3 text-center font-medium" title="Satisfaction & trust">Trust</th>
                  <th className="px-2 py-3 text-center font-medium" title="Risk of leaving">Risk</th>
                  <th className="px-2 py-3 font-medium">Quadrant</th>
                  <th className="px-2 py-3 text-right font-medium">Due</th>
                  <th className="px-5 py-3 text-right font-medium" title="Share of the profile's key facts recorded">Known</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.data.map((f) => (
                  <tr key={f.parent_id} className="cursor-pointer hover:bg-fill-2" onClick={() => router.push(`/families/${f.parent_id}`)}>
                    <td className="max-w-[260px] px-5 py-2.5">
                      <Link href={`/families/${f.parent_id}`} className="font-semibold text-ink hover:text-accent" onClick={(e) => e.stopPropagation()}>
                        {f.name}
                      </Link>
                      <div className="truncate text-caption text-ink-2">
                        {f.children_list.map((c) => `${c.name}${c.class_name ? ` · ${c.class_name}` : ""}`).join(", ")}
                      </div>
                      {f.risk_flags.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {f.risk_flags.map((r) => (
                            <Badge key={r} tone="serious">{RISK_FLAGS[r] ?? r}</Badge>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-2.5">
                      <div className="flex flex-col items-start gap-1">
                        <BehaviourBadge behaviour={f.behaviour} label={BEHAVIOUR_NAMES[f.behaviour] ?? f.behaviour_label} />
                        {f.trend && f.trend !== "steady" && <TrendBadge trend={f.trend} />}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-center"><ScorePill value={f.payment_reliability} /></td>
                    <td className="px-2 py-2.5 text-center"><ScorePill value={f.capacity} /></td>
                    <td className="px-2 py-2.5 text-center"><ScorePill value={f.engagement} /></td>
                    <td className="px-2 py-2.5 text-center"><ScorePill value={f.satisfaction} /></td>
                    <td className="px-2 py-2.5 text-center"><ScorePill value={f.retention_risk} inverse /></td>
                    <td className="px-2 py-2.5 text-caption text-ink-2">{f.quadrant ? QUADRANTS[f.quadrant].label : "—"}</td>
                    <td className="px-2 py-2.5 text-right tabular text-ink">{f.total_due > 0 ? rupeesShort(f.total_due) : "—"}</td>
                    <td className="px-5 py-2.5 text-right tabular text-ink-2">{f.completeness}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
