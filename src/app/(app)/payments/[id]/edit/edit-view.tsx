"use client";

import { useApi } from "@/lib/api/hooks";
import { MODE_LABELS, fmtDate, rupees } from "@/lib/format";
import type { PaymentForEdit } from "@/lib/types";
import { useApp } from "@/components/layout/app-shell";
import { Pending } from "@/components/ui/page-state";
import { Breadcrumbs } from "@/components/ui/page-header";
import { Avatar } from "@/components/ui/avatar";
import { CollectForm } from "../../../collect/[studentId]/collect-form";
import { saveReceipt } from "../actions";

/** Change a receipt typed wrong, on the same form it was collected with. */
export function EditReceiptView({ id }: { id: string }) {
  const { sessions, settings } = useApp();
  // no background refresh while the form is being changed
  const res = useApi<PaymentForEdit>(`/api/payments/${id}/edit`, { refreshInterval: 0, revalidateOnFocus: false });
  if (!res.data) return <Pending queries={[res]} />;
  const d = res.data;
  const p = d.payment;

  return (
    <>
      <Breadcrumbs
        items={[
          { label: "Payments", href: "/payments" },
          { label: p.receipt_no, href: `/payments/${id}` },
        ]}
      />
      <section className="mb-6 flex flex-wrap items-center gap-4">
        <Avatar name={p.student_name} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-title1 font-bold text-ink">Edit receipt {p.receipt_no}</h1>
          <p className="text-subhead text-ink-2">
            {p.student_name} · {p.admission_no} · now {rupees(p.amount)} on {fmtDate(p.paid_on)} by {MODE_LABELS[p.mode]}
          </p>
          <p className="mt-1 text-footnote text-muted">
            Change whatever was typed wrong. The receipt keeps its number and the old values stay in the audit log. Made by mistake? Delete it on the
            receipt instead.
          </p>
        </div>
      </section>
      <CollectForm
        studentId={p.student_id}
        dues={d.dues}
        today={d.today}
        advance={0}
        order={settings?.allocation_order ?? "oldest_first"}
        sessions={sessions.map((s) => ({ id: s.id, start: s.start_date, end: s.end_date, name: s.name }))}
        action={saveReceipt}
        edit={{
          paymentId: p.id,
          receiptNo: p.receipt_no,
          sessionId: p.session_id,
          amount: p.amount,
          paid_on: p.paid_on,
          mode: p.mode,
          reference_no: p.reference_no,
          remarks: p.remarks,
          lines: d.lines,
          advance: d.advance,
          closed: d.closed,
        }}
      />
    </>
  );
}
