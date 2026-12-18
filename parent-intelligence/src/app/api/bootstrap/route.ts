import { api } from "@/server/http";
import { bootstrap } from "@/server/services/pi";

/** The viewer, the school's name and its classes: loaded once by the app shell. */
export const GET = api("observer", async ({ viewer }) => ({ viewer, ...(await bootstrap(viewer)) }));
