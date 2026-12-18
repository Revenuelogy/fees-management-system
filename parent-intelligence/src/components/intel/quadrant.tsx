import Link from "next/link";
import { cn } from "@/lib/cn";
import { rupeesShort } from "@/lib/format";
import { QUADRANTS } from "@/lib/labels";
import type { Overview, Quadrant } from "@/lib/types";

const CELLS: { key: Quadrant; tint: string }[] = [
  { key: "can_wont", tint: "bg-warning-soft" },
  { key: "can_will", tint: "bg-good-soft" },
  { key: "cant_wont", tint: "bg-critical-soft" },
  { key: "cant_will", tint: "bg-accent-soft" },
];

/**
 * Can pay × will pay. Each cell: families, the dues they hold, and what to do. Calling effort belongs in the
 * top-left (can, won't) and bottom-right (can't, will) cells; the bottom-left needs a meeting, not calls.
 */
export function QuadrantMatrix({ data }: { data: Overview["quadrants"] }) {
  const by = new Map(data.map((q) => [q.key, q]));
  const unknown = by.get(null);
  return (
    <div>
      <div className="grid grid-cols-[18px_1fr_1fr] gap-2">
        <span />
        <span className="text-center text-caption font-semibold text-ink-2">Won&rsquo;t pay</span>
        <span className="text-center text-caption font-semibold text-ink-2">Will pay</span>
        {[0, 1].map((row) => (
          <div key={row} className="contents">
            <span className="flex items-center justify-center text-caption font-semibold text-ink-2 [writing-mode:vertical-rl] rotate-180">
              {row === 0 ? "Can pay" : "Can't pay"}
            </span>
            {CELLS.slice(row * 2, row * 2 + 2).map((c) => {
              const q = by.get(c.key);
              const def = QUADRANTS[c.key];
              return (
                <Link
                  key={c.key}
                  href={`/families?quadrant=${c.key}&sort=due`}
                  className={cn("rounded-2xl p-3.5 transition-transform hover:scale-[1.01] sm:p-4", c.tint)}
                >
                  <div className="text-title2 figure text-ink">{q?.families ?? 0}</div>
                  <div className="text-footnote font-semibold text-ink">{def.label}</div>
                  <div className="mt-0.5 text-caption tabular text-ink-2">{rupeesShort(q?.due ?? 0)} due</div>
                  <div className="mt-1.5 hidden text-caption text-ink-2 sm:block">{def.hint}</div>
                </Link>
              );
            })}
          </div>
        ))}
      </div>
      {unknown && unknown.families > 0 && (
        <p className="mt-3 text-caption text-muted">
          <Link href="/families?quadrant=none&sort=completeness" className="text-accent hover:underline">
            {unknown.families} families
          </Link>{" "}
          ({rupeesShort(unknown.due)} due) can&rsquo;t be placed yet: record their means or let a year of payments build up.
        </p>
      )}
    </div>
  );
}
