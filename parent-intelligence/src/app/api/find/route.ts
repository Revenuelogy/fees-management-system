import { api, readQuery } from "@/server/http";
import { FindQuery } from "@/server/schemas";
import { findFamilies } from "@/server/services/pi";

/** Families by name, phone or child, every family of a class, or one family by id (names and classes only). */
export const GET = api("observer", async ({ req, viewer }) => findFamilies(viewer, readQuery(req, FindQuery)));
