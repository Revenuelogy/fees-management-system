import { api, readBody } from "@/server/http";
import { EventBody } from "@/server/schemas";
import { events, recordEvent } from "@/server/services/pi";

export const GET = api("observer", async ({ viewer }) => events(viewer));

/** A PTM or event with the families who came and who did not. */
export const POST = api("observer", async ({ req, viewer }) => recordEvent(viewer, await readBody(req, EventBody)));
