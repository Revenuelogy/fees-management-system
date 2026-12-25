"use client";

import { useState } from "react";
import { useApi } from "@/lib/api/hooks";
import { MODE_LABELS, fmtDate, fmtDateTime, parseRupees, rupees } from "@/lib/format";
import { installmentName, oldBalanceLabel } from "@/lib/glossary";
import type { DueLine, PaymentMode, ReceiptData, ReceiptSnapshot, Student360Payment } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Drawer } from "@/components/ui/drawer";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { Pending } from "@/components/ui/page-state";
import { cn } from "@/lib/cn";
import { toRupeeInput } from "../../students/helpers";
import { useFormAction } from "../../students/use-form-action";
import { editReceipt } from "./actions";

const NEEDS_REF: PaymentMode[] = ["cheque", "upi", "bank_transfer"];

/** Correct a receipt in a side panel. The receipt keeps its number; the page shows what changed. */
export function EditReceipt({
  data,
  payment,
  open,
  onClose,
  onSaved,
}: {
  data: ReceiptData;
  payment: Student360Payment;
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  return (
    <Drawer open={open} onClose={onClose} title={`Edit receipt ${payment.receipt_no}`} description="The receipt number stays the same. The old values are kept in the receipt's history.">
      <EditForm data={data} payment={payment} onClose={onClose} onSaved={onSaved} />
    </Drawer>
  );
}

function EditForm({ data, payment: p, onClose, onSaved }: { data: ReceiptData; payment: Student360Payment; onClose: () => void; onSaved: (message: string) => void }) {
  const studentId = data.payment.student_id;
  const today = data.student.today;
  const res = useApi<DueLine[]>(`/api/students/${studentId}/dues`);
  const [state, onSubmit, pending] = useFormAction(async (prev, fd) => {
    const r = await editReceipt(prev, fd);
    if (r.ok) onSaved(r.message ?? "Receipt updated.");
    return r;
  });
  const [amountText, setAmountText] = useState(toRupeeInput(p.amount));
  const [mode, setMode] = useState<PaymentMode>(p.mode);
  const [choose, setChoose] = useState(false);
  const own = new Map(data.lines.map((l) => [l.charge_id, l.amount]));
  const [lines, setLines] = useState<Record<string, string>>(() => Object.fromEntries(data.lines.map((l) => [l.charge_id, toRupeeInput(l.amount)])));

  if (!res.data) return <Pending queries={[res]} />;

  // what this receipt could pay of each fee: what is unpaid now plus what the receipt itself paid
  const fees = res.data.map((d) => ({ ...d, room: d.remaining + (own.get(d.charge_id) ?? 0) })).filter((d) => d.room > 0);
  const amount = parseRupees(amountText) ?? 0;
  const chosen = fees.map((f) => ({ charge_id: f.charge_id, amount: parseRupees(lines[f.charge_id] ?? "") ?? 0, room: f.room }));
  const total = chosen.reduce((s, c) => s + c.amount, 0);
  const tooMuch = chosen.some((c) => c.amount > c.room);
  const over = choose && total > amount;
  const targets = choose ? chosen.filter((c) => c.amount > 0).map(({ charge_id, amount }) => ({ charge_id, amount })) : null;
  const groups: { key: string; title: string; fees: typeof fees }[] = [];
  for (const f of fees) {
    const key = `${f.session_id}|${f.installment_id}`;
    const g = groups.find((x) => x.key === key);
    if (g) g.fees.push(f);
    else {
      const past = f.session_name < p.session_name;
      groups.push({ key, title: past ? oldBalanceLabel(f.session_name, f.installment_name) : `${f.session_name} · ${installmentName(f.installment_name)}`, fees: [f] });
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <input type="hidden" name="payment_id" value={p.payment_id} />
      <input type="hidden" name="targets" value={JSON.stringify(targets)} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Amount received (₹)" htmlFor="edit-amount">
          <Input id="edit-amount" name="amount" inputMode="decimal" required autoComplete="off" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
        </Field>
        <Field label="Date" htmlFor="edit-date">
          <Input id="edit-date" name="paid_on" type="date" required max={today} defaultValue={p.paid_on} />
        </Field>
        <Field label="Paid by" htmlFor="edit-mode">
          <Select id="edit-mode" name="mode" value={mode} onChange={(e) => setMode(e.target.value as PaymentMode)}>
            {Object.entries(MODE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={mode === "cheque" ? "Cheque number & bank" : "Reference"} htmlFor="edit-ref">
          <Input id="edit-ref" name="reference_no" maxLength={100} defaultValue={p.reference_no ?? ""} required={mode !== p.mode && NEEDS_REF.includes(mode)} />
        </Field>
      </div>
      <Field label="Remarks" htmlFor="edit-remarks">
        <Textarea id="edit-remarks" name="remarks" rows={2} maxLength={500} defaultValue={p.remarks ?? ""} />
      </Field>

      <fieldset>
        <legend className="mb-1.5 text-footnote font-medium text-ink-2">Which fees it paid</legend>
        <div className="inline-flex rounded-[10px] bg-fill p-[2px] text-footnote">
          {[
            { v: false, label: "Same fees" },
            { v: true, label: "Choose fees" },
          ].map((o) => (
            <button
              key={o.label}
              type="button"
              aria-pressed={choose === o.v}
              onClick={() => setChoose(o.v)}
              className={cn("rounded-[8px] px-3 py-[5px] font-medium transition-all", choose === o.v ? "bg-surface text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12)]" : "text-ink-2")}
            >
              {o.label}
            </button>
          ))}
        </div>
        {!choose ? (
          <p className="mt-2 text-caption text-muted">If you raise the amount, the extra goes to the oldest unpaid fees. If you lower it, the later fees lose it first.</p>
        ) : (
          <div className="mt-3 space-y-3">
            {groups.map((g) => (
              <div key={g.key} className="rounded-2xl bg-fill-2 p-3.5">
                <p className="text-footnote font-semibold text-ink">{g.title}</p>
                <ul className="mt-2 space-y-2">
                  {g.fees.map((f) => {
                    const bad = (parseRupees(lines[f.charge_id] ?? "") ?? 0) > f.room;
                    return (
                      <li key={f.charge_id} className="flex items-center justify-between gap-3">
                        <span className="min-w-0 text-subhead text-ink-2">
                          {f.fee_head}
                          <span className={cn("block text-caption", bad ? "font-medium text-critical-ink" : "text-muted")}>up to {rupees(f.room)}</span>
                        </span>
                        <Input
                          inputMode="decimal"
                          aria-label={`Amount for ${g.title}, ${f.fee_head}`}
                          placeholder="0"
                          value={lines[f.charge_id] ?? ""}
                          onChange={(e) => setLines((s) => ({ ...s, [f.charge_id]: e.target.value }))}
                          className="h-9 w-28 bg-surface text-right text-subhead tabular"
                        />
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            <p className="flex justify-between text-footnote">
              <span className="text-ink-2">Given to fees</span>
              <span className={cn("font-semibold tabular", over && "text-critical-ink")}>
                {rupees(total)} of {rupees(amount)}
              </span>
            </p>
            {total < amount && <p className="text-caption text-muted">The other {rupees(amount - total)} goes to the oldest unpaid fees, or is kept as paid in advance.</p>}
          </div>
        )}
      </fieldset>

      <Field label="Reason for the change" htmlFor="edit-reason">
        <Input id="edit-reason" name="reason" required maxLength={500} placeholder="Wrong amount typed, wrong date, paid by UPI…" />
      </Field>
      {over && <FormError message={`You gave ${rupees(total)} to the fees, more than the ${rupees(amount)} received.`} />}
      <FormError message={state.error} />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={pending || amount <= 0 || over || (choose && tooMuch)}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
        <Button type="button" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

const paidForText = (s: ReceiptSnapshot) =>
  s.paid_for
    .map((l) => (l.installment ? `${l.session} ${installmentName(l.installment)}${l.fee_head && l.fee_head !== l.installment ? ` ${l.fee_head}` : ""} ${rupees(l.amount)}` : `Paid in advance ${rupees(l.amount)}`))
    .join(", ") || "—";

const FIELDS: { label: string; show: (s: ReceiptSnapshot) => string }[] = [
  { label: "Amount", show: (s) => rupees(s.amount) },
  { label: "Date", show: (s) => fmtDate(s.paid_on) },
  { label: "Paid by", show: (s) => MODE_LABELS[s.mode] },
  { label: "Reference", show: (s) => s.reference_no ?? "—" },
  { label: "Remarks", show: (s) => s.remarks ?? "—" },
  { label: "Fees paid", show: paidForText },
];

/** Every correction made to the receipt: what it said, what it says since, who changed it and why. */
export function ReceiptHistory({ edits }: { edits: ReceiptData["edits"] }) {
  if (edits.length === 0) return null;
  return (
    <Card title="Changes to this receipt" className="no-print mx-auto mt-4 max-w-[760px]">
      <ol className="space-y-3">
        {edits.map((e) => (
          <li key={e.id} className="rounded-2xl bg-fill-2 p-4">
            <p className="text-subhead font-medium text-ink">{e.reason}</p>
            <p className="text-caption text-muted">
              {e.author ?? "Staff"} · {fmtDateTime(e.edited_at)}
            </p>
            <dl className="mt-2 space-y-1 text-footnote">
              {FIELDS.filter((f) => f.show(e.before) !== f.show(e.after)).map((f) => (
                <div key={f.label} className="grid grid-cols-[80px_minmax(0,1fr)] gap-2">
                  <dt className="text-ink-2">{f.label}</dt>
                  <dd className="text-ink">
                    <span className="text-muted line-through">{f.show(e.before)}</span> → {f.show(e.after)}
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ol>
    </Card>
  );
}
