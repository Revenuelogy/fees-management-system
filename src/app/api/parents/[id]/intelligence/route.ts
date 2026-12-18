import { api, pathParam } from "@/server/http";
import { intelligence } from "@/server/services/parents";
import { id } from "@/server/validate";

/** The family's Parent Intelligence card (callers see it on the call page too). */
export const GET = api<{ id: string }>("caller", async ({ params, viewer }) => intelligence(viewer, pathParam(id(), params.id)));
