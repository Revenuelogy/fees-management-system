import Link from "next/link";
import { cn } from "@/lib/cn";

export type BarRow = { key: string; label: React.ReactNode; value: number; note?: React.ReactNode; href?: string; tone?: string };

/** Horizontal bars, each with its count and an optional note (e.g. the dues they hold). */
export function BarRows({ rows, total, empty = "Nothing recorded yet." }: { rows: BarRow[]; total?: number; empty?: string }) {
  const max = Math.max(total ?? 0, ...rows.map((r) => r.value), 1);
  if (rows.length === 0) return <p className="py-4 text-subhead text-ink-2">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => {
        const body = (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate text-footnote text-ink">{r.label}</span>
              <span className="shrink-0 text-footnote tabular text-ink-2">
                <span className="font-semibold text-ink">{r.value}</span>
                {r.note && <span className="ml-1.5 text-muted">{r.note}</span>}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-fill">
              <div className={cn("h-full rounded-full", r.tone ?? "bg-series-1")} style={{ width: `${(100 * r.value) / max}%` }} />
            </div>
          </>
        );
        return (
          <li key={r.key}>
            {r.href ? (
              <Link href={r.href} className="-mx-2 block rounded-xl px-2 py-1 transition-colors hover:bg-fill-2">
                {body}
              </Link>
            ) : (
              <div className="py-1">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] bg-surface p-5 shadow-card">
      <div className="text-footnote text-ink-2">{label}</div>
      <div className="mt-1 text-title1 figure text-ink">{value}</div>
      {sub && <div className="mt-0.5 text-caption text-muted">{sub}</div>}
    </div>
  );
}
