import { z } from "zod";
import { api, readBody } from "@/server/http";
import { ask, status } from "@/server/services/ask";
import { id, requiredText } from "@/server/validate";

const Body = z.object({
  question: requiredText("Type a question.", 1000),
  /** The chat to go on with; without it a new one starts */
  chat_id: id("Unknown chat.").nullish(),
});

export const maxDuration = 120;

/** Is Ask AI set up on this server, and the viewer's own chats and memory. */
export const GET = api("staff", async ({ viewer }) => status(viewer));

/** Answer a question from the data and save it in the chat. It never changes school data. */
export const POST = api("staff", async ({ req, viewer }) => {
  const { question, chat_id } = await readBody(req, Body);
  return ask(viewer, chat_id ?? null, question, req.signal);
});
