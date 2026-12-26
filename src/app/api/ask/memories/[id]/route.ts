import { api, pathParam } from "@/server/http";
import { forget } from "@/server/services/ask-chats";
import { id } from "@/server/validate";

export const DELETE = api<{ id: string }>("staff", async ({ params, viewer }) => forget(viewer, pathParam(id(), params.id)));
