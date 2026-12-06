import { api, pathParam } from "@/server/http";
import { forEdit } from "@/server/services/payments";
import { id } from "@/server/validate";

/** A receipt as the edit screen needs it: its details, what it pays for and every fee still open to it. */
export const GET = api<{ id: string }>("writer", async ({ params, viewer }) => forEdit(viewer, pathParam(id(), params.id)));
