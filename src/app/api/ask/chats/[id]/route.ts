import { z } from "zod";
import { api, pathParam, readBody } from "@/server/http";
import { chat, remove, rename } from "@/server/services/ask-chats";
import { id, requiredText } from "@/server/validate";

const Body = z.object({ title: requiredText("Type a name for the chat.", 120) });

/** One of the viewer's own saved chats with all its messages. */
export const GET = api<{ id: string }>("staff", async ({ params, viewer }) => chat(viewer, pathParam(id(), params.id)));

export const PATCH = api<{ id: string }>("staff", async ({ req, params, viewer }) =>
  rename(viewer, pathParam(id(), params.id), (await readBody(req, Body)).title),
);

export const DELETE = api<{ id: string }>("staff", async ({ params, viewer }) => remove(viewer, pathParam(id(), params.id)));
