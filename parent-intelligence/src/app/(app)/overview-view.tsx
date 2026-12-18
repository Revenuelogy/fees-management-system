"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Camera } from "lucide-react";
import { api, submit } from "@/lib/api/client";
import { useApi } from "@/lib/api/hooks";
import { rupeesShort } from "@/lib/format";
import { BEHAVIOUR_ORDER, BEHAVIOUR_TONE, CAREER, CHANNEL, label, RISK_FLAGS, SCORES } from "@/lib/labels";
import type { ActionState } from "@/lib/action-state";
import type { Overview } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Pending } from "@/components/ui/page-state";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { BarRows, Stat } from "@/components/intel/bars";
import { QuadrantMatrix } from "@/components/intel/quadrant";
import { ScoreBar, ScorePill } from "@/components/intel/scores";

const TONE_BAR: Record<string, string> = {
  good: "bg-good", accent: "bg-series-1", warning: "bg-warning", serious: "bg-serious", critical: "bg-critical", neutral: "bg-surface-3",
};

export function OverviewView() {
  const q = useApi<Overview>("/api/overview");
  const [snap, snapAction, snapping] = useActionState<ActionState>(
    () => submit(() => api.post<{ message: string }>("/api/snapshot"), (r) => ({ ok: true, message: r.message })),
    {},
  );
  if (!q.data) return <Pending queries={[q]} />;
  const o = q.data;
  const behaviours = [...o.behaviours].sort((a, b) => BEHAVIOUR_ORDER.indexOf(a.key) - BEHAVIOUR_ORDER.indexOf(b.key));
  const trendTotal = Object.values(o.trends).reduce((a, b) => a + (b ?? 0), 0);

  return (
    <div className="animate-rise space-y-4">
      <PageHeader
        title="Parents"
        description="How families pay, engage and feel about the school — and where effort pays off."
        info="Scores are 0-100 and come only from evidence: payments, calls, promises, PTMs and what staff record. A '?' means not enough evidence yet; nothing is guessed."
        actions={
          <form action={snapAction}>
            <Button type="submit" disabled={snapping} title="Keep today's scores of every family, so trends show over time">
              <Camera className="size-4" /> {snapping ? "Saving…" : snap.ok ? "Saved" : "Save today's scores"}
            </Button>
          </form>
        }
      />
      {snap.error && <p className="text-footnote text-critical-ink">{snap.error}</p>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Families" value={o.families} sub="with a child on the rolls" />
        <Stat
          label="Profiles started"
          value={`${o.profiled}`}
          sub={`${Math.round((100 * o.profiled) / Math.max(o.families, 1))}% of families · ${o.avg.completeness ?? 0}% complete on average`}
        />
        <Stat label="Consent given" value={o.with_consent} sub={`of ${o.profiled} profiles`} />
        <Stat label="Observations" value={o.observations_90d} sub="recorded in the last 90 days" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
        <Card
          title="Can pay × will pay"
          description="Capacity (means) against willingness (payment record, promises, refusals). Put calls where they change the outcome."
        >
          <QuadrantMatrix data={o.quadrants} />
        </Card>
        <Card title="School averages" description="Average of the families with enough evidence for each score.">
          <div className="grid gap-4">
            {SCORES.map((s) => (
              <ScoreBar key={s.key} k={s.key} value={o.avg[s.key]} compact />
            ))}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="How families pay" description="Each family's behaviour in its last closed school year; several years owing overrides it.">
          <BarRows
            rows={behaviours.map((b) => ({
              key: b.key,
              label: b.label,
              value: b.families,
              note: rupeesShort(b.due),
              href: `/families?behaviour=${b.key}&sort=due`,
              tone: TONE_BAR[BEHAVIOUR_TONE[b.key]],
            }))}
          />
          {trendTotal > 0 && (
            <p className="mt-4 text-footnote text-ink-2">
              This year against last: <span className="font-semibold text-good-ink">{o.trends.improving ?? 0} improving</span> ·{" "}
              {o.trends.steady ?? 0} steady · <span className="font-semibold text-serious-ink">{o.trends.worsening ?? 0} worsening</span>
              {o.trends.unknown ? ` · ${o.trends.unknown} too new to compare` : ""}
            </p>
          )}
        </Card>
        <Card title="Means" description="The 5-tier capacity scale: recorded, or worked out from the fees app's economic status, income band or payments.">
          <BarRows
            rows={o.capacity_tiers.map((t) => ({
              key: String(t.tier ?? "u"),
              label: t.label,
              value: t.families,
              note: `${rupeesShort(t.due)} due`,
              tone: t.tier === null ? "bg-surface-3" : t.tier <= 2 ? "bg-good" : t.tier === 3 ? "bg-series-1" : "bg-serious",
            }))}
          />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card
          title="Families who may leave"
          subtitle={`${o.at_risk.length} with risk 40 or more`}
          actions={
            <Link href="/families?risk=high" className="text-footnote text-accent hover:underline">
              See all
            </Link>
          }
        >
          {o.at_risk.length === 0 ? (
            <p className="py-4 text-subhead text-ink-2">No family shows signs of leaving.</p>
          ) : (
            <ul className="-mx-2 divide-y divide-line">
              {o.at_risk.slice(0, 8).map((f) => (
                <li key={f.parent_id}>
                  <Link href={`/families/${f.parent_id}`} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-fill-2">
                    <Avatar name={f.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-subhead font-semibold text-ink">{f.name}</div>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {f.risk_flags.map((r) => (
                          <Badge key={r} tone="serious">
                            {RISK_FLAGS[r] ?? r}
                          </Badge>
                        ))}
                        {f.risk_flags.length === 0 && (
                          <span className="truncate text-caption text-ink-2">{f.children_list.map((c) => c.name).join(", ")}</span>
                        )}
                      </div>
                    </div>
                    <ScorePill value={f.retention_risk} inverse title="Risk of leaving" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Champions" subtitle="Families who speak for the school: ask them for referrals and testimonials">
          {o.champions.length === 0 ? (
            <p className="py-4 text-subhead text-ink-2">Record referrals, PTA work or word of mouth to find them.</p>
          ) : (
            <ul className="-mx-2 divide-y divide-line">
              {o.champions.slice(0, 8).map((f) => (
                <li key={f.parent_id}>
                  <Link href={`/families/${f.parent_id}`} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-fill-2">
                    <Avatar name={f.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-subhead font-semibold text-ink">{f.name}</div>
                      <div className="truncate text-caption text-ink-2">{f.children_list.map((c) => (c.class_name ? `${c.name} · ${c.class_name}` : c.name)).join(", ")}</div>
                    </div>
                    <ScorePill value={f.advocacy} title="Advocacy" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="By class" description="Averages of the families with a child in each class (a family with two children counts in both classes).">
        <div className="-mx-5 overflow-x-auto sm:-mx-6">
          <table className="w-full min-w-[640px] text-footnote">
            <thead>
              <tr className="text-left text-caption text-muted">
                <th className="px-5 py-2 font-medium sm:px-6">Class</th>
                <th className="px-2 py-2 text-right font-medium">Families</th>
                <th className="px-2 py-2 text-center font-medium">Pays</th>
                <th className="px-2 py-2 text-center font-medium">Involved</th>
                <th className="px-2 py-2 text-center font-medium">Trust</th>
                <th className="px-2 py-2 text-center font-medium">Risk</th>
                <th className="px-5 py-2 text-right font-medium sm:px-6">Due</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {o.classes.map((c) => (
                <tr key={c.class_name} className="hover:bg-fill-2">
                  <td className="px-5 py-2 sm:px-6">
                    <Link href={`/families?class=${encodeURIComponent(c.class_name)}`} className="font-medium text-ink hover:text-accent">
                      {c.class_name}
                    </Link>
                  </td>
                  <td className="px-2 py-2 text-right tabular text-ink-2">{c.families}</td>
                  <td className="px-2 py-2 text-center"><ScorePill value={c.payment_reliability} /></td>
                  <td className="px-2 py-2 text-center"><ScorePill value={c.engagement} /></td>
                  <td className="px-2 py-2 text-center"><ScorePill value={c.satisfaction} /></td>
                  <td className="px-2 py-2 text-center"><ScorePill value={c.retention_risk} inverse /></td>
                  <td className="px-5 py-2 text-right tabular text-ink-2 sm:px-6">{rupeesShort(c.due)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="What parents worry about" subtitle="Families who raised it in the last year">
          <BarRows rows={o.concerns.map((c) => ({ key: c.code, label: c.label.replace(/^Worried about (\w)/, (_m, ch: string) => ch.toUpperCase()), value: c.families, tone: "bg-tile-indigo" }))} />
        </Card>
        <Card title="What they want for the child" subtitle="Career goal in the profile">
          <BarRows rows={o.career_goals.map((c) => ({ key: c.key, label: label(CAREER, c.key), value: c.families, tone: "bg-tile-teal" }))} />
        </Card>
        <Card title="How to reach them" subtitle="Preferred channel">
          <BarRows rows={o.channels.map((c) => ({ key: c.key, label: label(CHANNEL, c.key), value: c.families, tone: "bg-tile-green" }))} />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card
          title="What we know"
          description="Families with at least one observation in each domain. Short bars are blind spots: plan PTMs, surveys or calls to fill them."
        >
          <BarRows
            total={o.families}
            rows={o.coverage.map((c) => ({ key: c.key, label: c.label, value: c.families, note: `of ${o.families}`, tone: "bg-series-3" }))}
          />
        </Card>
        <Card
          title="PTMs & events"
          actions={
            <Link href="/events" className="text-footnote text-accent hover:underline">
              Record attendance
            </Link>
          }
        >
          {o.events.length === 0 ? (
            <p className="py-4 text-subhead text-ink-2">No PTM recorded yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {o.events.map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-subhead font-medium text-ink">{e.name}</div>
                    <div className="text-caption text-muted">
                      {e.held_on}
                      {e.class_name ? ` · ${e.class_name}` : " · whole school"}
                    </div>
                  </div>
                  <span className="shrink-0 text-footnote tabular text-ink-2">
                    <span className="font-semibold text-good-ink">{e.attended}</span> came ·{" "}
                    <span className="font-semibold text-serious-ink">{e.missed}</span> missed
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
