import { api, pathParam, readBody } from "@/server/http";
import { ProfileBody, Uuid } from "@/server/schemas";
import { saveProfile } from "@/server/services/pi";

/** Save some fields of the family's profile; fields not sent stay as they are. */
export const PATCH = api<{ id: string }>("editor", async ({ req, params, viewer }) =>
  saveProfile(viewer, pathParam(Uuid, params.id), await readBody(req, ProfileBody)),
);
