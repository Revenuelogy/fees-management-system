"use client";

import { useState, useTransition } from "react";
import { Percent, Trash2 } from "lucide-react";
import { useApi } from "@/lib/api/hooks";
import type { ActionState } from "@/lib/action-state";
import { cn } from "@/lib/cn";
import { fmtDate, parseRupees, rupees } from "@/lib/format";
import { MONEY, installmentName, oldBalanceLabel } from "@/lib/glossary";
import type { DueLine, StudentConcessions } from "@/lib/types";
import { useApp } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";
import { Field, FormError, FormSuccess, Input } from "@/components/ui/form";
import { Pending } from "@/components/ui/page-state";
import { useFormAction } from "../use-form-action";
import { toRupeeInput } from "../helpers";
import { addConcession, removeConcession } from "./concession-actions";

/** The student's concessions, by fee type, each with what it was taken off. Writers give and take back here. */
export function ConcessionCard({ studentId, onAdd, onRemove }: { studentId: string; onAdd: () => void; onRemove: () => void }) {
  const { writer } = useApp();
  const res = useApi<StudentConcessions>(`/api/students/${studentId}/concessions`);
  const [pending, start] = useTransition();
  const [state, setState] = useState<ActionState>({});
  if (!res.data) return null;
  const { given, other } = res.data;
  const total = [...given, ...other].reduce((s, c) => s + c.amount, 0);

  return (
    <Card
      title="Concessions"
      subtitle={total > 0 ? `${rupees(total)} in all` : undefined}
      description="Taken off the unpaid installments of the chosen fee type, oldest first. Total fees and what remains are shown after concession."
      actions={
        writer && (
          <Button
            size="sm"
            onClick={() => {
              setState({});
              onAdd();
            }}
          >
            <Percent className="size-3.5" /> Add concession
          </Button>
        )
      }
    >
      <div className="space-y-2.5">
        <FormSuccess message={state.message} />
        <FormError message={state.error} />
        {total === 0 && <p className="text-footnote text-muted">No concession given.</p>}
        <ul className="space-y-2.5">
          {given.map((c) => (
            <li key={c.id} className="rounded-2xl bg-fill-2 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-subhead font-semibold text-ink">
                    {c.fee_head ?? "All fee types"} <span className="tabular">· {rupees(c.amount)}</span>
                  </p>
                  {c.reason && <p className="text-footnote text-ink">{c.reason}</p>}
                </div>
                {writer && (
                  <button
                    type="button"
                    disabled={pending}
                    aria-label={`Remove the ${rupees(c.amount)} concession`}
                    onClick={() => {
                      if (confirm(`Remove this ${rupees(c.amount)} concession? The fees it covered become payable again.`)) {
                        onRemove();
                        start(async () => setState(await removeConcession(studentId, c.id)));
                      }
                    }}
                    className="shrink-0 rounded-full p-1.5 text-muted transition-colors hover:bg-fill hover:text-critical-ink"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
              <ul className="mt-1.5 space-y-0.5 text-caption text-ink-2">
                {c.lines.map((l, i) => (
                  <li key={i} className="flex justify-between gap-2 tabular">
                    <span>{lineName(l.installment, l.fee_head)}</span>
                    <span>−{rupees(l.amount)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 text-caption text-muted">
                {!c.is_current && `${c.session_name} · `}
                {c.author ?? "Staff"} · {fmtDate(c.created_at)}
              </p>
            </li>
          ))}
          {other.map((o) => (
            <li key={`${o.session_name}|${o.fee_head}`} className="rounded-2xl bg-fill-2 p-3.5">
              <p className="text-subhead font-semibold text-ink">
                {o.fee_head} <span className="tabular">· {rupees(o.amount)}</span>
              </p>
              <p className="text-caption text-muted">{o.session_name} · from the old records or set in the fee plan</p>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

/** "Installment 1 · School Fee"; one-off items carry a fee type of the same name, so it is said once. */
function lineName(installment: string, feeHead: string) {
  const inst = installmentName(installment);
  return inst === feeHead ? inst : `${inst} · ${feeHead}`;
}

/** Give a concession: which fee, how much, why. Shows what it will be taken off before saving. */
export function AddConcession({ studentId, open, onClose, onSaved }: { studentId: string; open: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  return (
    <Drawer open={open} onClose={onClose} title="Add concession" description="It comes off the unpaid installments right away, oldest first.">
      <ConcessionForm studentId={studentId} onClose={onClose} onSaved={onSaved} />
    </Drawer>
  );
}

function ConcessionForm({ studentId, onClose, onSaved }: { studentId: string; onClose: () => void; onSaved: (message: string) => void }) {
  const { sessions } = useApp();
  const res = useApi<DueLine[]>(`/api/students/${studentId}/dues`);
  const [state, onSubmit, pending] = useFormAction(async (prev, fd) => {
    const r = await addConcession(prev, fd);
    if (r.ok) onSaved(r.message ?? "Concession given.");
    return r;
  });
  const [fee, setFee] = useState("");
  const [amountText, setAmountText] = useState("");
  if (!res.data) return <Pending queries={[res]} />;

  const unpaid = res.data.filter((d) => d.remaining > 0);
  const current = sessions.find((s) => s.is_current);
  // one choice per fee type of a year that still has something unpaid; this year first, then past years
  const options: { value: string; label: string; year: string; left: number; lines: DueLine[] }[] = [];
  const years = [...new Set(unpaid.map((d) => d.session_id))].sort((a, b) => Number(b === current?.id) - Number(a === current?.id));
  for (const sid of years) {
    const lines = unpaid.filter((d) => d.session_id === sid);
    const past = !!current && lines[0].session_start < current.start_date;
    const heads = [...new Map([...lines].sort((a, b) => a.fee_head_priority - b.fee_head_priority).map((l) => [l.fee_head_id, l.fee_head]))];
    for (const [hid, name] of heads) {
      const own = lines.filter((l) => l.fee_head_id === hid);
      options.push({ value: `${sid}|${hid}`, label: past ? (heads.length === 1 ? MONEY.old_balance.label : `${MONEY.old_balance.label}: ${name}`) : name, year: lines[0].session_name, left: sum(own), lines: own });
    }
    if (heads.length > 1) options.push({ value: `${sid}|`, label: past ? `All of ${oldBalanceLabel(lines[0].session_name)}` : "All fee types", year: lines[0].session_name, left: sum(lines), lines });
  }

  if (options.length === 0) return <p className="py-10 text-center text-subhead text-ink-2">Nothing is unpaid, so there is nothing to take a concession off.</p>;

  const picked = options.find((o) => o.value === fee);
  const amount = parseRupees(amountText) ?? 0;
  const over = !!picked && amount > picked.left;
  // preview of what add_concession() will do: oldest installment first
  const preview: { line: DueLine; take: number }[] = [];
  let left = amount;
  for (const line of [...(picked?.lines ?? [])].sort((a, b) => a.due_date.localeCompare(b.due_date) || a.installment_no - b.installment_no || a.fee_head_priority - b.fee_head_priority)) {
    const take = Math.min(line.remaining, left);
    if (take <= 0) break;
    preview.push({ line, take });
    left -= take;
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <input type="hidden" name="student_id" value={studentId} />
      <input type="hidden" name="fee" value={fee} />
      <fieldset>
        <legend className="mb-1.5 text-footnote font-medium text-ink-2">Concession on</legend>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Fee type">
          {options.map((o) => {
            const active = o.value === fee;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setFee(o.value)}
                className={cn("rounded-2xl px-3.5 py-2.5 text-left transition-colors", active ? "bg-accent-soft ring-1 ring-accent" : "bg-fill-2 hover:bg-fill")}
              >
                <span className={cn("block text-subhead font-semibold", active ? "text-accent" : "text-ink")}>{o.label}</span>
                <span className="block text-caption text-muted tabular">
                  {rupees(o.left)} unpaid · {o.year}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <Field label="Concession amount (₹)" htmlFor="concession-amount">
        <div className="flex gap-2">
          <Input id="concession-amount" name="amount" inputMode="decimal" required autoComplete="off" placeholder="e.g. 2000" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
          {picked && (
            <Button type="button" className="h-10" onClick={() => setAmountText(toRupeeInput(picked.left))}>
              All unpaid
            </Button>
          )}
        </div>
      </Field>

      <Field label="Reason (optional)" htmlFor="concession-reason">
        <Input id="concession-reason" name="reason" maxLength={300} placeholder="Sibling, staff child, principal's approval…" />
      </Field>

      {picked && amount > 0 && !over && (
        <div className="rounded-2xl bg-fill-2 p-4">
          <p className="text-footnote font-medium text-ink-2">Taken off</p>
          <ul className="mt-2 space-y-2">
            {preview.map(({ line, take }) => (
              <li key={line.charge_id} className="flex items-baseline justify-between gap-3 text-subhead">
                <span className="text-ink">{lineName(line.installment_name, line.fee_head)}</span>
                <span className="text-right tabular">
                  <span className="text-muted line-through">{rupees(line.remaining)}</span> <span className="font-semibold text-ink">{rupees(line.remaining - take)}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex justify-between border-t border-line pt-3 text-subhead">
            <span className="text-ink-2">Unpaid after concession</span>
            <span className="font-semibold tabular">{rupees(picked.left - amount)}</span>
          </p>
        </div>
      )}
      {over && <FormError message={`Only ${rupees(picked.left)} is unpaid here, so the concession cannot be more than that.`} />}
      <FormError message={state.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={pending || !picked || amount <= 0 || over}>
          {pending ? "Saving…" : !picked ? "Choose the fee type" : amount > 0 ? `Give ${rupees(amount)} concession` : "Enter the amount"}
        </Button>
        <Button type="button" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

const sum = (lines: DueLine[]) => lines.reduce((s, l) => s + l.remaining, 0);
