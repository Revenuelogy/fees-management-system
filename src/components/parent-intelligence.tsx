"use client";

import { ArrowDownRight, ArrowRight, ArrowUpRight, ExternalLink, Sparkles } from "lucide-react";
import { useApi } from "@/lib/api/hooks";
import { cn } from "@/lib/cn";
import type { ParentIntelligenceCard } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

/** Where the Parent Intelligence app runs (parent-intelligence/, deployed on its own URL). */
const PI_URL = process.env.NEXT_PUBLIC_PI_URL;

const BEHAVIOUR_TONE: Record<string, "good" | "accent" | "warning" | "serious" | "critical" | "neutral"> = {
  upfront: "good", on_time: "good", late_complete: "accent", carries_part: "warning", mostly_carried: "serious",
  next_year: "serious", multi_year_dues: "critical", unpaid: "critical", behind: "warning", nothing_yet: "serious",
};

const QUADRANT_TONE = { can_will: "good", can_wont: "warning", cant_will: "accent", cant_wont: "critical" } as const;

const FLAGS: Record<string, string> = {
  tc_enquiry: "Asked about a TC",
  comparing_schools: "Comparing schools",
  negative_word_of_mouth: "Speaks badly of the school",
  relocation: "Planning to move",
  hardship: "Recent hardship",
};

const SCORES: { key: keyof ParentIntelligenceCard; label: string; inverse?: boolean }[] = [
  { key: "payment_reliability", label: "Pays" },
  { key: "capacity", label: "Means" },
  { key: "engagement", label: "Involved" },
  { key: "satisfaction", label: "Trust" },
  { key: "retention_risk", label: "Risk", inverse: true },
];

function tone(v: number | null, inverse?: boolean) {
  if (v === null) return "bg-fill text-muted";
  const x = inverse ? 100 - v : v;
  return x >= 65 ? "bg-good-soft text-good-ink" : x >= 45 ? "bg-warning-soft text-warning-ink" : "bg-serious-soft text-serious-ink";
}

/**
 * The family as Parent Intelligence sees it: how they pay year by year, the scores, and how to approach them.
 * Loads on its own; if the Parent Intelligence migration is not applied the card simply does not show.
 */
export function ParentIntelligence({ parentId, compact = false }: { parentId: string; compact?: boolean }) {
  const q = useApi<ParentIntelligenceCard>(`/api/parents/${parentId}/intelligence`);
  if (q.error) return null;
  if (!q.data) return <div className="h-48 animate-pulse rounded-[var(--radius-card)] bg-surface shadow-card" />;
  const c = q.data;
  const TrendIcon = c.trend === "improving" ? ArrowUpRight : c.trend === "worsening" ? ArrowDownRight : ArrowRight;

  return (
    <Card
      title={
        <span className="flex items-center gap-1.5">
          <Sparkles className="size-4 text-tile-indigo" aria-hidden /> Parent intelligence
        </span>
      }
      description="From all the family's payments, promises, calls and what staff recorded. Scores are 0-100; '?' means not enough evidence yet."
      actions={
        PI_URL && (
          <a href={`${PI_URL}/families/${parentId}`} className="inline-flex items-center gap-1 text-footnote font-medium text-accent">
            Full profile <ExternalLink className="size-3.5" />
          </a>
        )
      }
    >
      <div className="flex flex-wrap gap-1.5">
        <Badge tone={BEHAVIOUR_TONE[c.behaviour] ?? "neutral"}>{c.behaviour_label}</Badge>
        {c.trend && c.trend !== "steady" && (
          <Badge tone={c.trend === "improving" ? "good" : "serious"}>
            <TrendIcon className="size-3" aria-hidden /> {c.trend === "improving" ? "Improving" : "Worsening"}
          </Badge>
        )}
        {c.quadrant && <Badge tone={QUADRANT_TONE[c.quadrant]}>{c.quadrant_label}</Badge>}
        {c.risk_flags.filter((f) => FLAGS[f]).map((f) => (
          <Badge key={f} tone="serious">{FLAGS[f]}</Badge>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-5 gap-1.5">
        {SCORES.map((s) => {
          const v = c[s.key] as number | null;
          return (
            <div key={s.key} className={cn("rounded-xl px-1 py-2 text-center", tone(v, s.inverse))}>
              <div className="text-headline font-semibold tabular">{v ?? "?"}</div>
              <div className="text-caption">{s.label}</div>
            </div>
          );
        })}
      </div>

      {!compact && c.fee_sessions.length > 0 && (
        <ul className="mt-4 space-y-1.5">
          {c.fee_sessions.map((s) => {
            const base = s.is_running ? s.due_till_today : s.expected;
            const onTime = base > 0 ? Math.round((100 * s.paid_on_time) / base) : null;
            return (
              <li key={s.session_name} className="text-footnote">
                <span className="font-medium text-ink">{s.session_name}</span>{" "}
                <span className="text-ink-2">
                  {s.behaviour_label}
                  {onTime !== null && ` · ${onTime}% on time`}
                  {s.avg_lag_days ? ` · ${s.avg_lag_days} days late on average` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {c.approach.length > 0 && (
        <ul className="mt-4 space-y-1.5 border-t border-line pt-3">
          {c.approach.slice(0, compact ? 2 : 4).map((a) => (
            <li key={a.kind} className="flex gap-2 text-footnote text-ink">
              <span className="mt-[6px] size-1.5 shrink-0 rounded-full bg-tile-indigo" aria-hidden />
              {a.text}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-caption text-muted">
        {c.confidence === "low" ? "Low confidence — little history yet." : c.confidence === "medium" ? "Medium confidence." : "High confidence."}
        {c.concerns.length > 0 && ` ${c.concerns.join(" · ")}.`}
      </p>
    </Card>
  );
}
