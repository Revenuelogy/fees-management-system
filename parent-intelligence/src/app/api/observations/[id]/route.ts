import { api, pathParam } from "@/server/http";
import { Uuid } from "@/server/schemas";
import { deleteObservation } from "@/server/services/pi";

/** Its author on the same day, or admin / accountant / principal (checked in the database). */
export const DELETE = api<{ id: string }>("observer", async ({ params, viewer }) => deleteObservation(viewer, pathParam(Uuid, params.id)));
