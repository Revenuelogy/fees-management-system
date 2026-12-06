import { z } from "zod";
import { id, isoDate, optionalText, paise, requiredText } from "@/server/validate";

export const PAYMENT_MODES = ["cash", "upi", "cheque", "bank_transfer", "card", "other"] as const;

/** What the cashier types for a receipt, new or changed: the amount, date, mode and the fees it pays for. */
export const ReceiptFields = z.object({
  amount: paise("Enter the amount received.").positive("Enter the amount received."),
  paid_on: isoDate("Enter the payment date."),
  mode: z.enum(PAYMENT_MODES, { error: "Choose a payment mode." }),
  reference_no: optionalText(100),
  remarks: optionalText(500),
  /** the fees it pays for, chosen at the counter (paise per charge); empty: the usual rule decides */
  targets: z.array(z.object({ charge_id: id("Invalid allocation lines."), amount: paise().positive() })).max(500).default([]),
});

type Receipt = { mode: string; reference_no: string | null; amount: number; targets: { amount: number }[] };

/** Cheque, UPI and bank transfers carry their reference. */
export const hasReference = [
  (b: Receipt) => !["cheque", "upi", "bank_transfer"].includes(b.mode) || !!b.reference_no,
  {
    error: (iss: { input: unknown }) =>
      (iss.input as { mode?: string }).mode === "cheque" ? "Enter the cheque number." : "Enter the transaction / UTR reference.",
  },
] as const;

/** The fees chosen cannot add up to more than the money received. */
export const targetsFit = [
  (b: Receipt) => b.targets.reduce((a, t) => a + t.amount, 0) <= b.amount,
  "The amounts given to the fees add up to more than the amount received.",
] as const;

/** POST /api/payments: collect a payment. */
export const CollectBody = ReceiptFields.extend({
  student_id: id("Unknown student."),
  credit_call_id: id("Unknown call.")
    .nullish()
    .transform((v) => v ?? null),
  credit_participant_id: id("Unknown activity.")
    .nullish()
    .transform((v) => v ?? null),
})
  .refine((b) => b.credit_call_id === null || b.credit_participant_id === null, "Choose a call or an activity, not both.")
  .refine(...hasReference)
  .refine(...targetsFit);

/** PUT /api/payments/[id]: change a receipt. */
export const EditReceiptBody = ReceiptFields.refine(...hasReference).refine(...targetsFit);

/** DELETE /api/payments/[id]: delete a receipt made by mistake (or undo a cancellation). */
export const DeleteReceiptBody = z.object({
  reason: requiredText("Say why (typed twice, wrong student, test entry…).", 500),
});
