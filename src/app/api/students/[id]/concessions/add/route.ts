import { z } from "zod";
import { api, pathParam, readBody } from "@/server/http";
import { addConcession } from "@/server/services/students";
import { id, optionalText, paise } from "@/server/validate";

const Body = z.object({
  session_id: id("Unknown session."),
  /** null = all fee types */
  fee_head_id: id("Choose a fee type.").nullable(),
  amount: paise("Enter the concession (₹).").positive("Enter a concession greater than zero (₹)."),
  reason: optionalText(300),
});

/** Give a concession: it comes off what is still unpaid, oldest installment first. */
export const POST = api<{ id: string }>("writer", async ({ req, params, viewer }) =>
  addConcession(viewer, pathParam(id(), params.id), await readBody(req, Body)),
);
