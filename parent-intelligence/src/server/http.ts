import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { friendlyError } from "@/lib/action-state";
import { canEdit, canObserve, canRead } from "@/lib/roles";
import { AUTH_COOKIE, viewerForToken, type Viewer } from "@/server/auth/session";
import { isDbError } from "@/server/db";

/** An error whose message is safe to show to the user. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

export const notFound = (message = "Not found.") => new ApiError(404, message, "not_found");
export const badRequest = (message: string) => new ApiError(400, message);

const NO_STORE = { "Cache-Control": "private, no-store" };

export function json(data: unknown, init: ResponseInit = {}) {
  return NextResponse.json(data, { ...init, headers: { ...NO_STORE, ...init.headers } });
}

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof ApiError) return json({ error: e.message, code: e.code }, { status: e.status });
  if (e instanceof z.ZodError) return json({ error: e.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  if (isDbError(e)) {
    const code = e.code ?? "";
    const status =
      code === "42501" ? 403
      : code === "23514" || code === "P0001" || code.startsWith("22") ? 400
      : code.startsWith("23") ? 409
      : 500;
    if (status === 500) console.error(e);
    // the pi.* functions word their refusals for the user ("Teachers can't record this observation")
    const own = code === "42501" && e.message && !/row-level security|permission denied/i.test(e.message);
    return json({ error: status === 500 ? "The database could not complete this request." : own ? e.message : friendlyError(e) }, { status });
  }
  console.error(e);
  return json({ error: "Something went wrong." }, { status: 500 });
}

/**
 * Who may call a route: `signed-in`; `observer` = records observations (teachers too); `reader` = reads family
 * profiles (admin, accountant, principal, caller); `editor` = edits profiles, sees school analytics.
 */
type Access = "signed-in" | "observer" | "reader" | "editor";

function allowed(access: Access, viewer: Viewer) {
  if (access === "signed-in") return true;
  if (access === "observer") return canObserve(viewer.role);
  if (access === "reader") return canRead(viewer.role);
  return canEdit(viewer.role);
}

function denied(access: Access, viewer: Viewer) {
  if (!viewer.role) return new ApiError(403, "Your account is waiting for access. An administrator needs to give it a role.", "no_role");
  if (access === "editor") return new ApiError(403, "Only admin, accountant and principal can do this.", "forbidden");
  return new ApiError(403, "You don't have access to this page.", "forbidden");
}

function assertSameOrigin(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin && host && originHost(origin) !== host) throw new ApiError(403, "Cross-site request refused.");
}

function originHost(origin: string) {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

export async function currentViewer(req: NextRequest): Promise<Viewer | null> {
  return viewerForToken(req.cookies.get(AUTH_COOKIE)?.value);
}

type Handler<P> = (ctx: { req: NextRequest; params: P; viewer: Viewer }) => Promise<unknown>;

/** Session + role check, same-origin writes, errors as JSON `{ error }`, the result as JSON. */
export function api<P = Record<string, never>>(access: Access, fn: Handler<P>) {
  return async (req: NextRequest, ctx: { params: Promise<P> }): Promise<Response> => {
    try {
      assertSameOrigin(req);
      const viewer = await currentViewer(req);
      if (!viewer) {
        const res = json({ error: "Your session has ended. Sign in again.", code: "unauthenticated" }, { status: 401 });
        if (req.cookies.has(AUTH_COOKIE)) res.cookies.delete(AUTH_COOKIE);
        return res;
      }
      if (!allowed(access, viewer)) throw denied(access, viewer);
      const result = await fn({ req, params: await ctx.params, viewer });
      return result instanceof Response ? result : json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function publicApi<P = Record<string, never>>(fn: (ctx: { req: NextRequest; params: P }) => Promise<unknown>) {
  return async (req: NextRequest, ctx: { params: Promise<P> }): Promise<Response> => {
    try {
      assertSameOrigin(req);
      const result = await fn({ req, params: await ctx.params });
      return result instanceof Response ? result : json(result ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export async function readBody<S extends z.ZodType>(req: Request, schema: S): Promise<z.output<S>> {
  if (!req.headers.get("content-type")?.includes("application/json")) throw new ApiError(415, "Send the request body as JSON.");
  let data: unknown;
  try {
    data = await req.json();
  } catch {
    throw badRequest("The request body is not valid JSON.");
  }
  return schema.parse(data);
}

export function pathParam<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value);
  if (!r.success) throw notFound();
  return r.data;
}

export function readQuery<S extends z.ZodType>(req: NextRequest, schema: S): z.output<S> {
  return schema.parse(Object.fromEntries(req.nextUrl.searchParams));
}
