import { api } from "@/server/http";
import { takeSnapshot } from "@/server/services/pi";

/** Keep today's scores of every family (for trends). */
export const POST = api("editor", async ({ viewer }) => takeSnapshot(viewer));
