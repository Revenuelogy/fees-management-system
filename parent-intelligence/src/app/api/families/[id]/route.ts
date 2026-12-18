import { api, pathParam } from "@/server/http";
import { Uuid } from "@/server/schemas";
import { family } from "@/server/services/pi";

export const GET = api<{ id: string }>("reader", async ({ params, viewer }) => family(viewer, pathParam(Uuid, params.id)));
