import { api, readQuery } from "@/server/http";
import { FamiliesQuery } from "@/server/schemas";
import { families } from "@/server/services/pi";

export const GET = api("reader", async ({ req, viewer }) => families(viewer, readQuery(req, FamiliesQuery)));
