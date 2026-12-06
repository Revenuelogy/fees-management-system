import { z } from "zod";
import { ApiError, api, readBody, readQuery } from "@/server/http";
import { collect, register } from "@/server/services/payments";
import { isoDate } from "@/server/validate";
import { CollectBody } from "@/server/schemas/payments";

const Query = z.object({ from: isoDate("Choose the first day."), to: isoDate("Choose the last day.") });

/** Payment register for a date range (inclusive). */
export const GET = api("staff", async ({ req, viewer }) => {
  const { from, to } = readQuery(req, Query);
  if (from > to) throw new ApiError(400, "The first day must not be after the last day.");
  return register(viewer, from, to);
});

/** Collect a fee payment (optionally counted for the call or the activity that brought it in). Returns the receipt's id and number. */
export const POST = api("writer", async ({ req, viewer }) => collect(viewer, await readBody(req, CollectBody)));
