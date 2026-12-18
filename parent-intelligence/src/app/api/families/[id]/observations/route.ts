import { api, pathParam, readBody } from "@/server/http";
import { ObservationBody, Uuid } from "@/server/schemas";
import { addObservation } from "@/server/services/pi";

/** Record something seen or heard about the family (teachers too; the database checks which codes). */
export const POST = api<{ id: string }>("observer", async ({ req, params, viewer }) =>
  addObservation(viewer, pathParam(Uuid, params.id), await readBody(req, ObservationBody)),
);
