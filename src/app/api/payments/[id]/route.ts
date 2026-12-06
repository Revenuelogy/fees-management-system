import { api, pathParam, readBody } from "@/server/http";
import { DeleteReceiptBody, EditReceiptBody } from "@/server/schemas/payments";
import { edit, receipt, remove } from "@/server/services/payments";
import { id } from "@/server/validate";

type P = { id: string };

/** A receipt with the student's balances, allocations, who recorded or last changed it and any cancellation. */
export const GET = api<P>("staff", async ({ params, viewer }) => receipt(viewer, pathParam(id(), params.id)));

/** Change a receipt typed wrong: amount, date, mode, reference, remarks and the fees it pays for. */
export const PUT = api<P>("writer", async ({ req, params, viewer }) =>
  edit(viewer, pathParam(id(), params.id), await readBody(req, EditReceiptBody)),
);

/** Delete a receipt made by mistake (with its cancellation, if any); given a cancellation entry, undo it. */
export const DELETE = api<P>("writer", async ({ req, params, viewer }) =>
  remove(viewer, pathParam(id(), params.id), (await readBody(req, DeleteReceiptBody)).reason),
);
