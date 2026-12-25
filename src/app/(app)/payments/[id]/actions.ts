// Form handlers for correcting a receipt (API: PATCH /api/payments/[id]), cancelling it (POST …/cancel) and for what
// brought it in (PUT …/source).

import { api, submit } from "@/lib/api/client";
import type { ActionState } from "@/lib/action-state";
import { parseRupees } from "@/lib/format";
import { text } from "../../students/helpers";

export async function editReceipt(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const amount = parseRupees(text(formData, "amount"));
  const reason = text(formData, "reason");
  if (amount === null || amount <= 0) return { error: "Enter the amount received." };
  if (!reason) return { error: "Give a reason for the change (e.g. wrong amount typed)." };
  return submit(
    () =>
      api.patch<{ message: string }>(`/api/payments/${text(formData, "payment_id")}`, {
        amount,
        paid_on: text(formData, "paid_on"),
        mode: text(formData, "mode"),
        reference_no: text(formData, "reference_no"),
        remarks: text(formData, "remarks"),
        reason,
        targets: JSON.parse(text(formData, "targets") ?? "null"),
      }),
    (r) => ({ ok: true, message: r.message }),
  );
}

export async function cancelReceipt(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const paymentId = String(formData.get("payment_id") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!reason) return { error: "Give a reason for cancelling (e.g. cheque bounced, wrong student)." };
  return submit(
    () => api.post<{ message: string }>(`/api/payments/${paymentId}/cancel`, { reason }),
    (r) => ({ ok: true, message: r.message }),
  );
}

/** "call:<id>", "activity:<participant id>" or "" (nothing in particular). */
export async function setReceiptSource(paymentId: string, value: string): Promise<ActionState> {
  const [kind, id] = value.split(":");
  return submit(
    () =>
      api.put<{ message: string }>(`/api/payments/${paymentId}/source`, {
        call_id: kind === "call" ? id : null,
        participant_id: kind === "activity" ? id : null,
      }),
    (r) => ({ ok: true, message: r.message }),
  );
}
