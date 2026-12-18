import { api, pathParam, readBody } from "@/server/http";
import { GuardianBody, Uuid } from "@/server/schemas";
import { saveGuardian } from "@/server/services/pi";

export const POST = api<{ id: string }>("editor", async ({ req, params, viewer }) =>
  saveGuardian(viewer, pathParam(Uuid, params.id), await readBody(req, GuardianBody)),
);
