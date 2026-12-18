import { rupees, rupeesShort } from "@/lib/format";
import type { FeeSession, Parent360, Receipt } from "@/lib/types";
import { BehaviourBadge } from "@/components/intel/scores";

const W = 760; // timeline width in viewBox units (the labels live in HTML beside it)
const ROW = 64;
const PAD = 14;
const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];

const day = (iso: string) => Date.parse(iso + "T00:00:00Z") / 86_400_000;

/** Position of a date inside a session row, 0..1 (a year Apr → Mar). */
function frac(s: FeeSession, iso: string) {
  const a = day(s.start_date);
  const b = day(s.end_date);
  return Math.min(1, Math.max(0, (day(iso) - a) / (b - a)));
}

function radius(amount: number, max: number) {
  return 4 + 12 * Math.sqrt(amount / Math.max(max, 1));
}

/**
 * The payment fingerprint: one row per school year, receipts as dots (size = amount; orange = mostly paid
 * past years' dues) against the installment due dates. A family drifting late reads at a glance.
 */
export function Fingerprint({ data }: { data: Pick<Parent360, "fee_sessions" | "receipts" | "installments"> }) {
  const sessions = data.fee_sessions;
  if (sessions.length === 0) {
    return <p className="py-6 text-center text-subhead text-ink-2">No fee history for this family yet.</p>;
  }
  const max = Math.max(...data.receipts.map((r) => r.amount), 1);
  const today = new Date().toISOString().slice(0, 10);
  const H = sessions.length * ROW + 24;

  return (
    <div className="grid gap-x-4 gap-y-3 xl:grid-cols-[minmax(0,1fr)_240px]">
      <div className="min-w-0 overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="block w-full min-w-[560px]" role="img" aria-label="Payment timeline by school year">
          {/* month grid */}
          {MONTHS.map((m, i) => {
            const x = PAD + ((W - 2 * PAD) * i) / 12;
            return (
              <g key={m}>
                <line x1={x} x2={x} y1={0} y2={H - 20} stroke="var(--chart-grid)" />
                <text x={x + 4} y={H - 6} fontSize={11} fill="var(--muted)">
                  {m}
                </text>
              </g>
            );
          })}
          {sessions.map((s, row) => {
            const y0 = row * ROW;
            const mid = y0 + ROW / 2;
            const insts = data.installments.filter((i) => i.session_id === s.session_id);
            const receipts = data.receipts.filter((r) => r.session_id === s.session_id && !r.cancelled);
            const x = (iso: string) => PAD + (W - 2 * PAD) * frac(s, iso);
            return (
              <g key={s.session_id}>
                <rect x={PAD} y={y0 + 8} width={W - 2 * PAD} height={ROW - 16} rx={10} fill="var(--fill-2)" />
                {s.is_running && today <= s.end_date && (
                  <rect x={x(today)} y={y0 + 8} width={Math.max(0, W - PAD - x(today))} height={ROW - 16} rx={10} fill="var(--page)" opacity={0.7} />
                )}
                {insts.map((i) => (
                  <g key={i.number}>
                    <line x1={x(i.due_date)} x2={x(i.due_date)} y1={y0 + 6} y2={y0 + ROW - 6} stroke="var(--ink-2)" strokeDasharray="3 3" strokeWidth={1.2} />
                    <text x={x(i.due_date) + 3} y={y0 + 18} fontSize={10} fill="var(--ink-2)">
                      I{i.number}
                    </text>
                  </g>
                ))}
                {receipts.map((r) => (
                  <Dot key={r.payment_id} r={r} cx={x(r.paid_on)} cy={mid + 4} radius={radius(r.amount, max)} />
                ))}
                {s.is_running && today <= s.end_date && (
                  <g>
                    <line x1={x(today)} x2={x(today)} y1={y0 + 4} y2={y0 + ROW - 4} stroke="var(--accent)" strokeWidth={1.5} />
                    <text x={x(today) + 3} y={y0 + ROW - 8} fontSize={10} fill="var(--accent)">
                      today
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption text-ink-2">
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block size-2.5 rounded-full bg-series-1" /> Paid this year&rsquo;s fees
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block size-2.5 rounded-full bg-series-2" /> Mostly paid past years&rsquo; dues
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="inline-block h-3 w-0 border-l border-dashed border-ink-2" /> Installment due date
          </span>
          <span>Dot size = amount</span>
        </div>
      </div>
      <ul className="grid min-w-0 content-start gap-2 sm:grid-cols-2 xl:grid-cols-1">
        {sessions.map((s) => (
          <SessionSummary key={s.session_id} s={s} />
        ))}
      </ul>
    </div>
  );
}

function Dot({ r, cx, cy, radius }: { r: Receipt; cx: number; cy: number; radius: number }) {
  const past = r.to_past > r.to_current;
  return (
    <circle cx={cx} cy={cy} r={radius} fill={past ? "var(--series-2)" : "var(--series-1)"} fillOpacity={0.85} stroke="var(--surface)" strokeWidth={1.5}>
      <title>
        {`${r.paid_on} · ${rupees(r.amount)} (${r.mode}) · ${r.student_name}` +
          (r.to_past > 0 ? `\n${rupees(r.to_past)} went to past years' dues` : "")}
      </title>
    </circle>
  );
}

function SessionSummary({ s }: { s: FeeSession }) {
  const base = s.is_running ? s.due_till_today : s.expected;
  const paid = s.is_running ? s.paid_of_due : s.paid_in_session;
  const pctPaid = base > 0 ? Math.round((100 * paid) / base) : null;
  const pctOnTime = base > 0 ? Math.round((100 * s.paid_on_time) / base) : null;
  return (
    <li className="rounded-2xl bg-fill-2 px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-footnote font-semibold text-ink">
          {s.session_name}
          {s.is_running && <span className="ml-1 font-normal text-muted">· running</span>}
        </span>
        <span className="text-caption tabular text-ink-2">{rupeesShort(s.expected)}</span>
      </div>
      <div className="mt-1.5">
        <BehaviourBadge behaviour={s.behaviour} label={s.behaviour_label} />
      </div>
      <p className="mt-1.5 text-caption text-ink-2">
        {pctPaid === null ? "Nothing due yet" : `${pctPaid}% of ${s.is_running ? "what is due" : "the year"} paid`}
        {pctOnTime !== null && ` · ${pctOnTime}% on time`}
        {s.avg_lag_days ? ` · ${s.avg_lag_days} days late on average` : ""}
        {s.paid_after > 0 && ` · ${rupeesShort(s.paid_after)} paid after the year`}
        {s.remaining > 0 && !s.is_running && ` · ${rupeesShort(s.remaining)} still owed`}
      </p>
    </li>
  );
}
