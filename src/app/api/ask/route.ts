import { z } from "zod";
import { api, readBody } from "@/server/http";
import { ask, status } from "@/server/services/ask";
import { requiredText } from "@/server/validate";

const Body = z.object({
  question: requiredText("Type a question.", 500),
  /** The questions before this one, oldest first, so that "and by class?" is understood */
  history: z
    .array(z.object({ question: z.string().max(500), sql: z.string().max(8000).nullable() }))
    .max(5)
    .default([]),
});

export const maxDuration = 120;

/** Is Ask AI set up on this server? */
export const GET = api("staff", async () => status());

/** Answer a question from the data. A POST because of its size: it never changes anything. */
export const POST = api("staff", async ({ req, viewer }) => ask(viewer, await readBody(req, Body)));
