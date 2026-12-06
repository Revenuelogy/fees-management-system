"use client";

import Link from "next/link";
import { useActionState, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Banknote, Building2, Check, CreditCard, FileCheck2, Minus, MoreHorizontal, PhoneCall, Smartphone, Sparkles } from "lucide-react";
import { collectPayment } from "./actions";
import type { ActionState } from "@/lib/action-state";
import type { DueLine, PaymentMode } from "@/lib/types";
import { fmtDate, parseRupees, pct, rupees, rupeesShort } from "@/lib/format";
import { Button, LinkButton } from "@/components/ui/button";
import { Field, FormError, Input, Textarea } from "@/components/ui/form";
import { Badge } from "@/components/ui/badge";
import { StackedBar, Legend } from "@/components/ui/bars";
import { KIND_LEGEND } from "@/components/ui/alloc";
import { cn } from "@/lib/cn";
import { installmentName, oldBalanceLabel } from "@/lib/glossary";

type SessionLite = { id: string; start: string; end: string; name: string };

/** A recent call to the family or an activity of the student that may have brought the payment in. */
export type PaymentSourceOption = {
  /** "call:<id>" or "activity:<participant id>" */
  value: string;
  kind: "call" | "activity";
  title: string;
  detail: string;
  /** calls: the call date; activities: the start date (receipts before it cannot be counted) */
  since: string;
};

/** Rupees for an amount box: whole rupees without decimals ("1500", "1500.50"). */
const asText = (paise: number) => (paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));

type FormAction = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/** A receipt being changed (the edit screen): what it says now. */
export type ReceiptDraft = {
  paymentId: string;
  receiptNo: string;
  sessionId: string;
  amount: number;
  paid_on: string;
  mode: PaymentMode;
  reference_no: string | null;
  remarks: string | null;
  /** what it pays for now, per fee */
  lines: { charge_id: string; amount: number }[];
  /** the part kept as paid in advance */
  advance: number;
  /** dated in a closed month: it cannot be changed */
  closed: boolean;
};

/** Default allocation rule, mirroring the database engine (used for the preview; the DB stores what you confirm). */
function autoAllocate(amount: number, dues: DueLine[], order: "oldest_first" | "current_first", paySessionId: string | null) {
  const out = new Map<string, number>();
  let left = amount;
  const ordered =
    order === "current_first" && paySessionId
      ? [...dues.filter((d) => d.session_id === paySessionId), ...dues.filter((d) => d.session_id !== paySessionId)]
      : dues;
  for (const d of ordered) {
    if (left <= 0) break;
    const a = Math.min(d.remaining, left);
    if (a > 0) {
      out.set(d.charge_id, a);
      left -= a;
    }
  }
  return out;
}

/**
 * How the form opens. A new payment: Automatic, empty. A receipt being changed: Choose with what it pays for now,
 * unless that is just what the rule picks for its amount (or part of it is paid in advance): then Automatic.
 */
function opening(edit: ReceiptDraft | undefined, dues: DueLine[], order: "oldest_first" | "current_first", sessions: SessionLite[]) {
  if (!edit) return { manual: false, amountText: "", lines: {} as Record<string, string> };
  const paySession = sessions.find((s) => edit.paid_on >= s.start && edit.paid_on <= s.end)?.id ?? null;
  const auto = autoAllocate(edit.amount, dues, order, paySession);
  const asRule = edit.lines.length === auto.size && edit.lines.every((l) => auto.get(l.charge_id) === l.amount);
  if (asRule || edit.advance > 0 || edit.lines.length === 0) return { manual: false, amountText: asText(edit.amount), lines: {} };
  return { manual: true, amountText: asText(edit.amount), lines: Object.fromEntries(edit.lines.map((l) => [l.charge_id, asText(l.amount)])) };
}

const MODES: { value: PaymentMode; label: string; icon: React.ElementType; ref?: string }[] = [
  { value: "cash", label: "Cash", icon: Banknote },
  { value: "upi", label: "UPI", icon: Smartphone, ref: "UPI transaction ID" },
  { value: "cheque", label: "Cheque", icon: FileCheck2, ref: "Cheque number & bank" },
  { value: "bank_transfer", label: "Bank", icon: Building2, ref: "UTR / NEFT reference" },
  { value: "card", label: "Card", icon: CreditCard, ref: "Card slip / approval code" },
  { value: "other", label: "Other", icon: MoreHorizontal, ref: "Reference" },
];

export function CollectForm({
  studentId,
  dues,
  today,
  advance,
  order,
  sessions,
  recent = [],
  sources = [],
  suggested = "",
  action = collectPayment,
  edit,
}: {
  studentId: string;
  dues: DueLine[];
  today: string;
  advance: number;
  order: "oldest_first" | "current_first";
  sessions: SessionLite[];
  recent?: { id: string; receipt_no: string; paid_on: string; amount: number; cancelled: boolean }[];
  /** recent calls and the student's activities: the cashier ticks the one that brought the payment in */
  sources?: PaymentSourceOption[];
  /** the option to tick by default (a recent fee call or a running promise), or "" */
  suggested?: string;
  /** what saving does (default: collect a new payment) */
  action?: FormAction;
  /** changing a receipt: what it says now (the dues are then the fees open to it) */
  edit?: ReceiptDraft;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, {});
  const router = useRouter();
  // saved: open the receipt (the button stays disabled so the payment cannot be sent twice)
  const saved = !!state.redirect;
  useEffect(() => {
    if (state.redirect) router.push(state.redirect);
  }, [state.redirect, router]);
  const [start] = useState(() => opening(edit, dues, order, sessions));
  const [amountText, setAmountText] = useState(start.amountText);
  const [paidOn, setPaidOn] = useState(edit?.paid_on ?? today);
  const [mode, setMode] = useState<PaymentMode>(edit?.mode ?? "cash");
  // Automatic: the amount typed is matched to the fees by the rule. Choose: each fee gets what is typed on its line,
  // and the amount received is their total.
  const [manual, setManual] = useState(start.manual);
  const [lines, setLines] = useState<Record<string, string>>(start.lines);
  const [showNote, setShowNote] = useState(!!edit?.remarks);
  // null: the suggestion (it may arrive after the form is shown)
  const [picked, setPicked] = useState<string | null>(null);

  const paySession = sessions.find((s) => paidOn >= s.start && paidOn <= s.end) ?? null;
  const paySessionStart = paySession?.start ?? "";
  const typedAmount = parseRupees(amountText) ?? 0;
  const totalDue = dues.reduce((a, d) => a + d.remaining, 0);
  const overdueLines = dues.filter((d) => d.is_overdue);
  const totalOverdue = overdueLines.reduce((a, d) => a + d.remaining, 0);
  const modeInfo = MODES.find((m) => m.value === mode)!;
  const sourceOptions = edit ? [] : sources.filter((o) => o.since <= paidOn);
  const source = picked ?? (sourceOptions.some((o) => o.value === suggested) ? suggested : "");

  // Choose: what is typed on each fee line; a line that is not an amount, or more than is left on it, is flagged
  const chosen = useMemo(() => {
    const m = new Map<string, number>();
    const problems = new Map<string, string>();
    for (const d of dues) {
      const text = (lines[d.charge_id] ?? "").trim();
      if (!text) continue;
      const v = parseRupees(text);
      if (v === null || v < 0) problems.set(d.charge_id, "Not an amount");
      else if (v > d.remaining) problems.set(d.charge_id, `Only ${rupees(d.remaining)} is left`);
      else if (v > 0) m.set(d.charge_id, v);
    }
    return { m, problems };
  }, [lines, dues]);

  const allocation = useMemo(
    () => (manual ? chosen.m : autoAllocate(typedAmount, dues, order, paySession?.id ?? null)),
    [manual, chosen, typedAmount, dues, order, paySession?.id],
  );
  const allocated = [...allocation.values()].reduce((a, v) => a + v, 0);
  // Choose: the amount received is always the total of the lines
  const amount = manual ? allocated : typedAmount;
  const unallocated = Math.max(0, amount - allocated);
  const problems = manual ? chosen.problems : new Map<string, string>();
  const kindOf = (sessionId: string, sessionStart: string) => (sessionId === paySession?.id ? "current" : sessionStart < paySessionStart ? "arrears" : "advance");
  const split = { current: 0, arrears: 0, advance: 0 };
  for (const d of dues) {
    const a = allocation.get(d.charge_id) ?? 0;
    if (a > 0) split[kindOf(d.session_id, d.session_start)] += a;
  }
  split.advance += unallocated;

  const groups = useMemo(() => {
    const g: { key: string; session: string; sessionId: string; sessionStart: string; inst: string; instNo: number; due: string; overdue: boolean; lines: DueLine[] }[] = [];
    for (const d of dues) {
      const key = `${d.session_id}|${d.installment_id}`;
      let grp = g.find((x) => x.key === key);
      if (!grp) {
        grp = { key, session: d.session_name, sessionId: d.session_id, sessionStart: d.session_start, inst: d.installment_name, instNo: d.installment_no, due: d.due_date, overdue: d.is_overdue, lines: [] };
        g.push(grp);
      }
      grp.lines.push(d);
    }
    return g;
  }, [dues]);

  /** Every one of these fees is chosen in full. */
  const isFull = (ls: DueLine[]) => manual && ls.every((l) => allocation.get(l.charge_id) === l.remaining);
  const isPart = (ls: DueLine[]) => manual && ls.some((l) => (allocation.get(l.charge_id) ?? 0) > 0);

  /** Choose just these fees, in full (the quick buttons, or a tick while on Automatic). */
  function chooseOnly(ls: DueLine[]) {
    setLines(Object.fromEntries(ls.map((l) => [l.charge_id, asText(l.remaining)])));
    setManual(true);
  }

  /** A tick on an installment or a fee: on Choose it adds them in full, or takes them off when they already are. */
  function toggle(ls: DueLine[]) {
    if (!manual) return chooseOnly(ls);
    const next = { ...lines };
    const off = isFull(ls);
    for (const l of ls) {
      if (off) delete next[l.charge_id];
      else next[l.charge_id] = asText(l.remaining);
    }
    setLines(next);
  }

  /** Switch between Automatic and Choose, keeping the money where it is. */
  function switchTo(toManual: boolean) {
    if (toManual === manual) return;
    if (toManual) setLines(Object.fromEntries([...allocation].map(([k, v]) => [k, asText(v)])));
    else if (amount > 0) setAmountText(asText(amount));
    setManual(toManual);
  }

  const targets = [...allocation.entries()].map(([charge_id, amt]) => ({ charge_id, amount: amt }));

  return (
    <form action={formAction} className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
      <input type="hidden" name="student_id" value={studentId} />
      {edit && <input type="hidden" name="payment_id" value={edit.paymentId} />}
      <input type="hidden" name="targets" value={JSON.stringify(targets)} />
      <input type="hidden" name="mode" value={mode} />

      <section className="rounded-[var(--radius-card)] bg-surface shadow-card">
        <header className="flex flex-wrap items-end justify-between gap-3 px-5 pt-5 sm:px-6">
          <div>
            <h2 className="text-headline font-semibold text-ink">{edit ? "Fees this receipt can pay for" : "Fees due"}</h2>
            <p className="mt-0.5 text-footnote text-ink-2">
              <span className="font-semibold text-ink">{rupees(totalDue)}</span> {edit ? "left after the student's other receipts" : "remaining"}
              {totalOverdue > 0 && (
                <>
                  {" "}· <span className="font-semibold text-critical-ink">{rupees(totalOverdue)}</span> due till today
                </>
              )}
              {advance > 0 && !edit && <> · {rupees(advance)} paid in advance</>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {totalOverdue > 0 && (
              <Button type="button" size="sm" onClick={() => chooseOnly(overdueLines)}>
                Pay what is due till today
              </Button>
            )}
            {totalDue > 0 && (
              <Button type="button" size="sm" onClick={() => chooseOnly(dues)}>
                Pay everything remaining
              </Button>
            )}
          </div>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 sm:px-6">
          <div className="inline-flex rounded-[10px] bg-fill p-[2px] text-footnote" role="group" aria-label="Allocation">
            {[
              { v: false, label: "Automatic" },
              { v: true, label: "Choose" },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                aria-pressed={manual === o.v}
                onClick={() => switchTo(o.v)}
                className={cn(
                  "rounded-[8px] px-3 py-[5px] font-medium transition-all",
                  manual === o.v ? "bg-surface text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12)] dark:bg-surface-3" : "text-ink-2",
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
          <span className="text-caption text-muted">
            {manual
              ? "Tick installments or fees, or type what each gets. The amount received is their total."
              : order === "oldest_first"
                ? "Oldest fees are cleared first. Tick an installment to choose instead."
                : "This session is cleared first. Tick an installment to choose instead."}
          </span>
        </div>

        {dues.length === 0 ? (
          <p className="px-6 py-14 text-center text-subhead text-ink-2">No fees due. Anything collected now is kept as paid in advance.</p>
        ) : (
          <div className="space-y-3 px-3 py-4 sm:p-6">
            {groups.map((g) => {
              const kind = kindOf(g.sessionId, g.sessionStart);
              const pendingTotal = g.lines.reduce((a, l) => a + l.remaining, 0);
              const allocatedHere = g.lines.reduce((a, l) => a + (allocation.get(l.charge_id) ?? 0), 0);
              const full = isFull(g.lines);
              const part = !full && isPart(g.lines);
              const label = kind === "arrears" ? oldBalanceLabel(g.session, g.inst) : `${g.session} · ${installmentName(g.inst)}`;
              const dot = { current: "bg-series-1", arrears: "bg-series-2", advance: "bg-series-3" }[kind];
              return (
                <div key={g.key} className={cn("rounded-2xl border p-3 transition-colors sm:p-4", allocatedHere > 0 ? "border-accent/40 bg-accent-soft/40" : "border-line bg-fill-2/60")}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Tick on={full} part={part} size="lg" label={`${full ? "Take off" : "Pay all of"} ${label}`} onClick={() => toggle(g.lines)} />
                    <span className={cn("size-2 rounded-full", dot)} aria-hidden />
                    <span className="text-subhead font-semibold text-ink max-sm:min-w-40 max-sm:flex-1">{label}</span>
                    {kind === "arrears" ? (
                      <Badge tone="serious">Past year</Badge>
                    ) : g.overdue ? (
                      <Badge tone="critical">Due till today</Badge>
                    ) : (
                      <Badge>Due {fmtDate(g.due)}</Badge>
                    )}
                    <span className="ml-auto text-subhead tabular">
                      {allocatedHere > 0 && <span className="mr-2 font-semibold text-accent">{rupees(allocatedHere)}</span>}
                      <span className={allocatedHere > 0 ? "text-muted" : "font-semibold text-ink"}>{rupees(pendingTotal)}</span>
                    </span>
                  </div>
                  <ul className="mt-3 space-y-1.5 pl-1 sm:pl-9">
                    {g.lines.map((l) => {
                      const a = allocation.get(l.charge_id) ?? 0;
                      const problem = problems.get(l.charge_id);
                      const lineFull = isFull([l]);
                      return (
                        <li key={l.charge_id} className="text-subhead">
                          <div className="flex items-center justify-between gap-2 sm:gap-3">
                            <span className="flex min-w-0 items-center gap-2">
                              <Tick on={lineFull} part={!lineFull && a > 0 && manual} label={`${lineFull ? "Take off" : "Pay all of"} ${label} ${l.fee_head}`} onClick={() => toggle([l])} />
                              <span className="min-w-0 truncate text-ink-2">
                                {l.fee_head}
                                {l.concession > 0 && <span className="ml-1 text-caption text-muted">(−{rupeesShort(l.concession)})</span>}
                              </span>
                            </span>
                            <span className="flex items-center gap-2 tabular sm:gap-3">
                              <span className="text-muted">{rupees(l.remaining)}</span>
                              {manual ? (
                                <input
                                  inputMode="decimal"
                                  aria-label={`Amount for ${label} ${l.fee_head}`}
                                  aria-invalid={!!problem}
                                  value={lines[l.charge_id] ?? ""}
                                  onChange={(e) => setLines((s) => ({ ...s, [l.charge_id]: e.target.value }))}
                                  placeholder="0"
                                  className={cn(
                                    "h-8 w-20 rounded-lg bg-surface sm:w-24 px-2 text-right text-subhead text-ink focus:outline-none focus:ring-4",
                                    problem ? "shadow-[0_0_0_1.5px_var(--critical)] focus:ring-critical/15" : "shadow-[0_0_0_1px_var(--line-strong)] focus:ring-accent/15",
                                  )}
                                />
                              ) : (
                                <span className={cn("w-20 text-right", a > 0 ? "font-semibold text-accent" : "text-transparent")}>{a > 0 ? rupees(a) : "—"}</span>
                              )}
                            </span>
                          </div>
                          {problem && <p className="mt-0.5 text-right text-caption font-medium text-critical-ink">{problem}</p>}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
        <section className="rounded-[var(--radius-card)] bg-surface p-5 shadow-card sm:p-6">
          {manual ? (
            <>
              <p className="text-footnote font-medium text-ink-2">Amount received</p>
              <input type="hidden" name="amount" value={asText(amount)} />
              <div className="figure mt-1.5 flex h-16 items-center rounded-2xl bg-fill-2 px-4 text-[32px] text-ink" aria-live="polite">
                {rupees(amount)}
              </div>
              <p className="mt-1.5 text-caption text-muted">
                The total of the fees you chose.{" "}
                <button type="button" onClick={() => switchTo(false)} className="font-medium text-accent">
                  Type an amount instead
                </button>
              </p>
            </>
          ) : (
            <>
              <label htmlFor="amount" className="text-footnote font-medium text-ink-2">
                Amount received
              </label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-title1 font-semibold text-muted">₹</span>
                <input
                  id="amount"
                  name="amount"
                  inputMode="decimal"
                  autoFocus
                  required
                  autoComplete="off"
                  value={amountText}
                  onChange={(e) => setAmountText(e.target.value)}
                  placeholder="0"
                  className="figure h-16 w-full rounded-2xl bg-fill-2 pl-11 pr-4 text-[32px] text-ink placeholder:text-muted/60 focus:bg-surface focus:outline-none focus:ring-4 focus:ring-accent/15"
                />
              </div>
            </>
          )}

          <p className="mb-2 mt-5 text-footnote font-medium text-ink-2">Paid by</p>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Payment mode">
            {MODES.map((m) => {
              const Icon = m.icon;
              const active = m.value === mode;
              return (
                <button
                  key={m.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setMode(m.value)}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-2xl py-2.5 text-caption font-semibold transition-all",
                    active ? "bg-accent text-accent-ink shadow-[0_2px_8px_rgba(0,113,227,0.3)]" : "bg-fill-2 text-ink-2 hover:bg-fill",
                  )}
                >
                  <Icon className="size-5" strokeWidth={2} />
                  {m.label}
                </button>
              );
            })}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3">
            {mode !== "cash" && (
              <Field label={modeInfo.ref ?? "Reference"} htmlFor="reference_no">
                <Input id="reference_no" name="reference_no" defaultValue={edit?.reference_no ?? ""} required={mode !== "card" && mode !== "other"} />
              </Field>
            )}
            <Field label="Date" htmlFor="paid_on">
              <Input id="paid_on" name="paid_on" type="date" max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} required />
            </Field>
            {edit && paySession && paySession.id !== edit.sessionId && (
              <p className="-mt-1 text-caption text-ink-2">This date is in {paySession.name}, so the receipt gets that year&apos;s next number.</p>
            )}
            {sourceOptions.length > 0 && (
              <fieldset>
                <legend className="mb-1.5 text-footnote font-medium text-ink-2">What brought this payment in?</legend>
                <input type="hidden" name="source" value={source} />
                <div className="space-y-1.5" role="radiogroup" aria-label="What brought this payment in">
                  {[...sourceOptions, { value: "", kind: null, title: "Nothing in particular", detail: "The family came on its own", since: "" }].map((o) => {
                    const active = o.value === source;
                    const Icon = o.kind === "call" ? PhoneCall : o.kind === "activity" ? Sparkles : Check;
                    return (
                      <button
                        key={o.value || "none"}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setPicked(o.value)}
                        className={cn(
                          "flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors",
                          active ? "bg-accent-soft ring-1 ring-accent" : "bg-fill-2 hover:bg-fill",
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full",
                            active ? "bg-accent text-accent-ink" : "bg-surface text-muted",
                          )}
                          aria-hidden
                        >
                          <Icon className="size-3" strokeWidth={2.5} />
                        </span>
                        <span className="min-w-0">
                          <span className={cn("block text-subhead font-medium", active ? "text-accent" : "text-ink")}>{o.title}</span>
                          <span className="block text-caption text-muted">{o.detail}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                {suggested && picked === null && source === suggested && (
                  <p className="mt-1.5 text-caption text-muted">Ticked because of the recent call. Change it if the family came for another reason.</p>
                )}
              </fieldset>
            )}
            {showNote ? (
              <Field label="Remarks" htmlFor="remarks">
                <Textarea id="remarks" name="remarks" rows={2} defaultValue={edit?.remarks ?? ""} autoFocus={!edit} />
              </Field>
            ) : (
              <button type="button" onClick={() => setShowNote(true)} className="justify-self-start text-footnote font-medium text-accent">
                + Add a remark
              </button>
            )}
          </div>

          {amount > 0 && (
            <div className="mt-5 rounded-2xl bg-fill-2 p-4">
              <StackedBar
                segments={[
                  { value: split.current, className: "bg-series-1", label: "This year", display: rupees(split.current) },
                  { value: split.arrears, className: "bg-series-2", label: "Past years", display: rupees(split.arrears) },
                  { value: split.advance, className: "bg-series-3", label: "Paid in advance", display: rupees(split.advance) },
                ]}
              />
              <Legend
                className="mt-3"
                items={[
                  { ...KIND_LEGEND[0], value: rupeesShort(split.current) },
                  { ...KIND_LEGEND[1], value: rupeesShort(split.arrears) },
                  { ...KIND_LEGEND[2], value: rupeesShort(split.advance) },
                ]}
              />
              <div className="mt-3 flex items-baseline justify-between border-t border-line pt-3 text-subhead">
                <span className="text-ink-2">{edit ? "Left to pay with this receipt" : "Left to pay after this"}</span>
                <span className="font-semibold tabular">{rupees(Math.max(0, totalDue - Math.min(amount, totalDue)))}</span>
              </div>
              {totalDue > 0 && <p className="mt-0.5 text-right text-caption text-muted">clears {pct((100 * Math.min(amount, totalDue)) / totalDue, 0)} of what remains</p>}
            </div>
          )}

          <div className="mt-4 space-y-2">
            {edit?.closed && <FormError message="This receipt is dated in a closed month. Reopen the month in Settings before changing it." />}
            {problems.size > 0 && <FormError message="Fix the amounts marked in red: each fee can get at most what is left on it." />}
            {!paySession && <FormError message="No academic session covers this date." />}
            <FormError message={state.error} />
          </div>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="mt-4 w-full"
            disabled={pending || saved || amount <= 0 || problems.size > 0 || !paySession || !!edit?.closed}
          >
            {pending || saved
              ? "Saving…"
              : amount <= 0
                ? manual
                  ? "Tick or type the fees it pays for"
                  : "Enter an amount"
                : edit
                  ? `Save receipt · ${rupees(amount)}`
                  : `Collect ${rupees(amount)}`}
          </Button>
          {edit && (
            <LinkButton href={`/payments/${edit.paymentId}`} variant="ghost" className="mt-2 w-full">
              Back to the receipt without saving
            </LinkButton>
          )}
        </section>

        {!edit && recent.length > 0 && (
          <section className="rounded-[var(--radius-card)] bg-surface p-5 shadow-card">
            <h3 className="mb-2 text-footnote font-medium text-ink-2">Recent receipts</h3>
            <ul className="space-y-1.5 text-subhead">
              {recent.map((r) => (
                <li key={r.id} className="flex justify-between gap-2">
                  <Link href={`/payments/${r.id}`} className="text-accent">
                    {r.receipt_no}
                  </Link>
                  <span className="tabular text-ink-2">
                    {fmtDate(r.paid_on)} · <span className={r.cancelled ? "line-through" : "font-medium text-ink"}>{rupees(r.amount)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </form>
  );
}

/** A round tick: on (chosen in full), part (some of it chosen) or off. */
function Tick({ on, part, label, onClick, size = "md" }: { on: boolean; part?: boolean; label: string; onClick: () => void; size?: "md" | "lg" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={on ? true : part ? "mixed" : false}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border-2 transition-colors",
        size === "lg" ? "size-6" : "size-5",
        on || part ? "border-accent bg-accent text-white" : "border-line-strong text-transparent hover:border-accent hover:text-accent/40",
      )}
    >
      {part && !on ? <Minus className="size-3" strokeWidth={3} /> : <Check className={size === "lg" ? "size-3.5" : "size-3"} strokeWidth={3} />}
    </button>
  );
}
