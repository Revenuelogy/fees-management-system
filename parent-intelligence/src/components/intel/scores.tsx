import { ArrowDownRight, ArrowRight, ArrowUpRight, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { BEHAVIOUR_TONE, CONFIDENCE, QUADRANTS, scoreTone, SCORES, TREND } from "@/lib/labels";
import type { Behaviour, Confidence, Quadrant, ScoreKey, Trend } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { InfoTip } from "@/components/ui/info-tip";

const BAR: Record<string, string> = {
  good: "bg-good",
  warning: "bg-warning",
  serious: "bg-serious",
  neutral: "bg-surface-3",
};
const INK: Record<string, string> = {
  good: "text-good-ink",
  warning: "text-warning-ink",
  serious: "text-serious-ink",
  neutral: "text-muted",
};

/** A 0-100 score as a labelled bar. Unknown scores say so instead of guessing. */
export function ScoreBar({ k, value, compact = false }: { k: ScoreKey; value: number | null | undefined; compact?: boolean }) {
  const def = SCORES.find((s) => s.key === k)!;
  const tone = scoreTone(value, def.inverse);
  const known = value !== null && value !== undefined;
  return (
    <div className={cn("min-w-0", compact ? "space-y-1" : "space-y-1.5")}>
      <div className="flex items-baseline justify-between gap-2">
        <span className={cn("flex items-center gap-1 text-ink-2", compact ? "text-caption" : "text-footnote")}>
          {def.label}
          {!compact && <InfoTip align="start">{def.info}</InfoTip>}
        </span>
        <span className={cn("tabular font-semibold", compact ? "text-footnote" : "text-headline", INK[tone])}>{known ? value : "?"}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-fill" aria-hidden>
        {known && <div className={cn("h-full rounded-full", BAR[tone])} style={{ width: `${Math.max(3, value)}%` }} />}
      </div>
      {!compact && !known && <p className="text-caption text-muted">Not enough evidence yet</p>}
    </div>
  );
}

/** A compact score pill for tables: "72" in its tone, "?" when unknown. */
export function ScorePill({ value, inverse = false, title }: { value: number | null | undefined; inverse?: boolean; title?: string }) {
  const tone = scoreTone(value, inverse);
  return (
    <span
      title={title}
      className={cn(
        "inline-flex min-w-[34px] justify-center rounded-full px-2 py-[2px] text-caption font-semibold tabular",
        tone === "good" && "bg-good-soft text-good-ink",
        tone === "warning" && "bg-warning-soft text-warning-ink",
        tone === "serious" && "bg-serious-soft text-serious-ink",
        tone === "neutral" && "bg-fill text-muted",
      )}
    >
      {value ?? "?"}
    </span>
  );
}

export function BehaviourBadge({ behaviour, label }: { behaviour: Behaviour; label: string }) {
  return <Badge tone={BEHAVIOUR_TONE[behaviour] ?? "neutral"}>{label}</Badge>;
}

export function TrendBadge({ trend }: { trend: Trend | null }) {
  if (!trend) return <Badge title="Needs a closed year and dues this year to compare">Trend not established</Badge>;
  const t = TREND[trend];
  const Icon = trend === "improving" ? ArrowUpRight : trend === "worsening" ? ArrowDownRight : ArrowRight;
  return (
    <Badge tone={t.tone}>
      <Icon className="size-3" strokeWidth={2.6} aria-hidden />
      {t.label}
    </Badge>
  );
}

export function QuadrantBadge({ quadrant }: { quadrant: Quadrant | null }) {
  if (!quadrant) return <Badge>Not enough data</Badge>;
  const q = QUADRANTS[quadrant];
  return (
    <Badge tone={q.tone} title={q.hint}>
      {q.label}
    </Badge>
  );
}

export function ConfidenceNote({ confidence, evidence, sessions }: { confidence: Confidence; evidence: number; sessions: number }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-footnote", confidence === "low" ? "text-serious-ink" : "text-ink-2")}>
      <ShieldCheck className="size-4" aria-hidden />
      {CONFIDENCE[confidence]} · {sessions} {sessions === 1 ? "year" : "years"} of fees · {evidence} data points
    </span>
  );
}
