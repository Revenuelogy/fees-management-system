import { z } from "zod";
import { api, pathParam, readBody } from "@/server/http";
import { edit, receipt } from "@/server/services/payments";
import { id, isoDate, optionalText, paise, requiredText } from "@/server/validate";

/** A receipt with the student's balances, allocations, who recorded it and any cancellation. */
export const GET = api<{ id: string }>("staff", async ({ params, viewer }) => receipt(viewer, pathParam(id(), params.id)));

const Body = z
  .object({
    amount: paise("Enter the amount received.").positive("Enter the amount received."),
    paid_on: isoDate("Enter the payment date."),
    mode: z.enum(["cash", "upi", "cheque", "bank_transfer", "card", "other"], { error: "Choose a payment mode." }),
    reference_no: optionalText(100),
    remarks: optionalText(500),
    reason: requiredText("Give a reason for the change (e.g. wrong amount typed).", 500),
    /** null: keep the fees it was meant for; [] = oldest unpaid fees first */
    targets: z
      .array(z.object({ charge_id: id("Invalid allocation lines."), amount: paise().positive() }))
      .max(500)
      .nullable()
      .default(null),
  })
  .refine((b) => (b.targets ?? []).reduce((a, t) => a + t.amount, 0) <= b.amount, "The amounts given to the fees add up to more than the amount received.");

/** Correct a receipt (amount, date, mode, reference, remarks, what it paid for). It keeps its number and a history. */
export const PATCH = api<{ id: string }>("writer", async ({ req, params, viewer }) =>
  edit(viewer, pathParam(id(), params.id), await readBody(req, Body)),
);
