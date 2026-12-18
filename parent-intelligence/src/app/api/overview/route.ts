import { api } from "@/server/http";
import { overview } from "@/server/services/pi";

export const GET = api("editor", async ({ viewer }) => overview(viewer));
