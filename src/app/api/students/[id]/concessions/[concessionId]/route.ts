import { api, pathParam } from "@/server/http";
import { removeConcession } from "@/server/services/students";
import { id } from "@/server/validate";

/** Take back a concession given from the profile: the fees it covered are payable again. */
export const DELETE = api<{ id: string; concessionId: string }>("writer", async ({ params, viewer }) =>
  removeConcession(viewer, pathParam(id(), params.id), pathParam(id(), params.concessionId)),
);
