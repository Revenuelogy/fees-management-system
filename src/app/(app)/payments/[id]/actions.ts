// Form handlers for a receipt: change it (API: PUT /api/payments/[id]), delete it or undo its cancellation
// (DELETE /api/payments/[id]), cancel it (POST /api/payments/[id]/cancel) and what brought it in
// (PUT /api/payments/[id]/source).

import { api, errorMessage, forget, refreshAll, submit } from "@/lib/api/client";
import type { ActionState } from "@/lib/action-state";
import type { DeleteReceiptResult, EditReceiptResult } from "@/lib/types";
import { readReceipt } from "../../collect/[studentId]/actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Save a changed receipt, then open it again (saying so, with a new number if its date moved to another year). */
export async function saveReceipt(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const paymentId = String(formData.get("payment_id") ?? "");
  if (!UUID.test(paymentId)) return { error: "Unknown receipt." };
  const r = readReceipt(formData);
  if ("error" in r) return r;
  return submit(
    async () => {
      const res = await api.put<EditReceiptResult>(`/api/payments/${paymentId}`, r.body);
      await forget(`/api/payments/${paymentId}`, `/api/students/${res.student_id}/360`);
      return res;
    },
    (res) => {
      const q = new URLSearchParams({ saved: "1" });
      if (res.renumbered) q.set("was", res.old_receipt_no);
      if (res.credit_dropped) q.set("credit", "dropped");
      return { ok: true, message: res.message, redirect: `/payments/${paymentId}?${q}` };
    },
  );
}

/**
 * Delete a receipt made by mistake and open the student's profile; for a cancellation entry, undo the cancellation
 * and open the receipt it had cancelled.
 */
export async function deleteReceipt(paymentId: string, reason: string): Promise<ActionState> {
  if (!reason.trim()) return { error: "Say why (typed twice, wrong student, test entry…)." };
  try {
    const r = await api.delete<DeleteReceiptResult>(`/api/payments/${paymentId}`, { reason: reason.trim() });
    // Forget first: refreshAll then refetches what is on screen, and the page that opens next loads fresh.
    await forget(`/api/students/${r.student_id}/360`, ...(r.payment_id ? [`/api/payments/${r.payment_id}`] : []));
    await refreshAll(paymentId); // this receipt is gone; do not refetch it
    return {
      ok: true,
      message: r.message,
      redirect:
        r.action === "undo_cancel" && r.payment_id
          ? `/payments/${r.payment_id}?restored=1`
          : `/students/${r.student_id}?deleted=${encodeURIComponent(r.receipt_no)}`,
    };
  } catch (e) {
    return { error: errorMessage(e) };
  }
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
