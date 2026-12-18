import { api, pathParam, readBody } from "@/server/http";
import { GuardianBody, Uuid } from "@/server/schemas";
import { deleteGuardian, saveGuardian } from "@/server/services/pi";

export const PUT = api<{ id: string; gid: string }>("editor", async ({ req, params, viewer }) =>
  saveGuardian(viewer, pathParam(Uuid, params.id), await readBody(req, GuardianBody), pathParam(Uuid, params.gid)),
);

export const DELETE = api<{ id: string; gid: string }>("editor", async ({ params, viewer }) =>
  deleteGuardian(viewer, pathParam(Uuid, params.gid)),
);
