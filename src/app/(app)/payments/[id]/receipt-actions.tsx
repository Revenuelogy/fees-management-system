"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import { Ban, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { useApi } from "@/lib/api/hooks";
import { addDays } from "@/lib/dates";
import { fmtDate } from "@/lib/format";
import { OUTCOME_LABELS, RESPONSE_LABELS } from "@/lib/recovery";
import { cancelReceipt, deleteReceipt, setReceiptSource } from "./actions";
import type { ActionState } from "@/lib/action-state";
import type { ReceiptData, StudentRecovery } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { FormError, FormSuccess, Input, Select } from "@/components/ui/form";

type Step = "delete" | "cancel" | "undo" | null;

/**
 * Fixing a receipt, for staff who collect fees: edit it (typed wrong), delete it (made by mistake) or cancel it (the
 * money came back). A cancelled receipt can have its cancellation undone; a cancellation entry can be undone.
 */
export function FixReceipt({
  paymentId,
  receiptNo,
  cancelled,
  isReversal,
  reversal,
}: {
  paymentId: string;
  receiptNo: string;
  cancelled: boolean;
  isReversal: boolean;
  /** the entry that cancelled this receipt */
  reversal: { id: string; receipt_no: string } | null;
}) {
  const [step, setStep] = useState<Step>(null);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [state, setState] = useState<ActionState>({});
  const [reason, setReason] = useState("");
  const pick = (s: Step) => {
    setStep(s);
    setState({});
    setReason("");
  };
  const remove = (id: string) =>
    start(async () => {
      const r = await deleteReceipt(id, reason);
      setState(r);
      if (r.redirect) router.push(r.redirect);
    });

  const tiles = isReversal
    ? [{ key: "undo" as const, icon: RotateCcw, title: "Undo this cancellation", text: "The receipt was cancelled by mistake. It counts again." }]
    : cancelled
      ? [
          { key: "undo" as const, icon: RotateCcw, title: "Undo cancellation", text: "Cancelled by mistake. The receipt counts again." },
          { key: "delete" as const, icon: Trash2, title: "Delete receipt", text: "It should never have been made. It goes, with its cancellation." },
        ]
      : [
          { key: "edit" as const, icon: Pencil, title: "Edit receipt", text: "The amount, date, mode or the fees it pays for was typed wrong." },
          { key: "delete" as const, icon: Trash2, title: "Delete receipt", text: "Made by mistake: wrong student, typed twice, a test." },
          { key: "cancel" as const, icon: Ban, title: "Cancel receipt", text: "The money came back: cheque bounced or refund. It stays, marked cancelled." },
        ];

  return (
    <section className="no-print mx-auto mt-4 max-w-[760px] rounded-[var(--radius-card)] bg-surface p-5 shadow-card sm:p-6" aria-label="Fix this receipt">
      <h2 className="text-headline font-semibold text-ink">Fix this receipt</h2>
      <div className={cn("mt-3 grid gap-2", tiles.length === 3 ? "sm:grid-cols-3" : tiles.length === 2 ? "sm:grid-cols-2" : "")}>
        {tiles.map((t) => {
          const Icon = t.icon;
          const body = (
            <>
              <span className={cn("flex items-center gap-2 text-subhead font-semibold", t.key === "delete" || t.key === "cancel" ? "text-critical-ink" : "text-ink")}>
                <Icon className="size-4" aria-hidden /> {t.title}
              </span>
              <span className="mt-0.5 block text-caption text-ink-2">{t.text}</span>
            </>
          );
          const box = cn("block min-h-11 rounded-2xl px-3.5 py-3 text-left transition-colors", step === t.key ? "bg-fill ring-1 ring-line-strong" : "bg-fill-2 hover:bg-fill");
          return t.key === "edit" ? (
            <Link key={t.key} href={`/payments/${paymentId}/edit`} className={box}>
              {body}
            </Link>
          ) : (
            <button key={t.key} type="button" onClick={() => pick(step === t.key ? null : t.key)} aria-expanded={step === t.key} className={box}>
              {body}
            </button>
          );
        })}
      </div>

      {(step === "delete" || step === "undo") && (
        <form
          className="mt-4 space-y-3 rounded-2xl bg-critical-soft p-4"
          onSubmit={(e) => {
            e.preventDefault();
            remove(step === "undo" && !isReversal && reversal ? reversal.id : paymentId);
          }}
        >
          <p className="text-footnote text-ink">
            {step === "delete" ? (
              <>
                Deleting <b>{receiptNo}</b> removes it{cancelled && reversal ? <> and its cancellation {reversal.receipt_no}</> : null} from every list and
                total. The fees it paid for are due again. A copy stays in the audit log, and its number is not used again.
              </>
            ) : isReversal ? (
              <>
                Undoing removes this cancellation entry <b>{receiptNo}</b>. The receipt it cancelled counts again and pays for fees as before. A copy stays in
                the audit log.
              </>
            ) : (
              <>
                <b>{receiptNo}</b> counts again and pays for fees as before. Its cancellation {reversal?.receipt_no} is removed; a copy stays in the audit log.
              </>
            )}
          </p>
          <Input
            aria-label="Why"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={step === "delete" ? "Why? (typed twice, wrong student, test entry…)" : "Why? (cancelled the wrong receipt…)"}
            maxLength={500}
            autoFocus
          />
          <FormError message={state.error} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="danger" size="sm" disabled={pending || !reason.trim()}>
              {pending ? "Saving…" : step === "delete" ? "Delete receipt" : "Undo cancellation"}
            </Button>
            <Button type="button" size="sm" onClick={() => pick(null)}>
              Keep it as it is
            </Button>
          </div>
        </form>
      )}
      {step === "cancel" && <CancelReceipt paymentId={paymentId} receiptNo={receiptNo} onClose={() => pick(null)} />}
    </section>
  );
}

/** Cancel a receipt whose money came back: a reversing entry dated today; the original stays on record. */
function CancelReceipt({ paymentId, receiptNo, onClose }: { paymentId: string; receiptNo: string; onClose: () => void }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(cancelReceipt, {});
  if (state.ok) return <FormSuccess message={state.message} />;
  return (
    <form action={action} className="mt-4 space-y-3 rounded-2xl bg-critical-soft p-4">
      <input type="hidden" name="payment_id" value={paymentId} />
      <p className="text-footnote text-ink">
        Cancelling <b>{receiptNo}</b> adds a reversing entry dated today. The receipt stays on record, marked cancelled, and the fees it cleared become due
        again.
      </p>
      <Input name="reason" placeholder="Reason (cheque bounced, refund…)" required autoFocus maxLength={500} />
      <FormError message={state.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="danger" size="sm" disabled={pending}>
          {pending ? "Cancelling…" : "Confirm cancellation"}
        </Button>
        <Button type="button" size="sm" onClick={onClose}>
          Keep receipt
        </Button>
      </div>
    </form>
  );
}

/**
 * What brought the receipt in (a call to the family or an activity of the student), shown to staff and changed by
 * the accountant when it was not ticked at the counter.
 */
export function ReceiptSource({
  paymentId,
  studentId,
  paidOn,
  source,
  writer,
}: {
  paymentId: string;
  studentId: string;
  paidOn: string;
  source: ReceiptData["source"];
  writer: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const rec = useApi<StudentRecovery>(editing ? `/api/students/${studentId}/recovery` : null);
  const [value, setValue] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [state, setState] = useState<ActionState>({});
  const current = source ? (source.call_id ? `call:${source.call_id}` : `activity:${source.participant_id}`) : "";
  const since = addDays(paidOn, -60);
  const options = rec.data
    ? [
        ...rec.data.calls
          .filter((c) => c.call_date <= paidOn && c.call_date >= since)
          .map((c) => ({ value: `call:${c.id}`, label: `Call on ${fmtDate(c.call_date)}${c.author ? ` by ${c.author}` : ""} · ${c.response ? RESPONSE_LABELS[c.response] : OUTCOME_LABELS[c.outcome]}` })),
        ...rec.data.activities.filter((a) => a.start_date <= paidOn).map((a) => ({ value: `activity:${a.participant_id}`, label: `Activity: ${a.name}` })),
      ]
    : [];

  return (
    <div className="flex flex-wrap items-center gap-2 text-subhead">
      <span className="text-ink-2">Brought in by:</span>
      {source ? (
        <Link href={source.href} className="font-medium text-accent">
          {source.label}
        </Link>
      ) : (
        <span className="text-ink">nothing in particular</span>
      )}
      {writer && !editing && (
        <button type="button" onClick={() => setEditing(true)} className="text-footnote font-medium text-accent">
          Change
        </button>
      )}
      {editing && (
        <span className="flex flex-wrap items-center gap-2">
          <Select aria-label="What brought this payment in" value={value ?? current} onChange={(e) => setValue(e.target.value)} className="h-9 w-auto max-w-[340px]">
            <option value="">Nothing in particular</option>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
          <Button
            size="sm"
            disabled={pending || value === null || value === current}
            onClick={() =>
              start(async () => {
                const r = await setReceiptSource(paymentId, value ?? current);
                setState(r);
                if (r.ok) setEditing(false);
              })
            }
          >
            {pending ? "Saving…" : "Save"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </span>
      )}
      <FormError message={state.error} />
    </div>
  );
}
