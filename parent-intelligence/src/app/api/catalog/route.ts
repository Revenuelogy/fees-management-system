import { api } from "@/server/http";
import { catalog } from "@/server/services/pi";

/** The domains and everything staff can record in each. */
export const GET = api("observer", async ({ viewer }) => catalog(viewer));
