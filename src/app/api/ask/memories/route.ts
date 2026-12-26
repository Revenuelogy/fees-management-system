import { z } from "zod";
import { api, readBody } from "@/server/http";
import { remember } from "@/server/services/ask-chats";
import { requiredText } from "@/server/validate";

const Body = z.object({ note: requiredText("Type what to remember.", 300) });

/** Add a note to the viewer's own memory (GET /api/ask lists them). */
export const POST = api("staff", async ({ req, viewer }) => remember(viewer, (await readBody(req, Body)).note));
