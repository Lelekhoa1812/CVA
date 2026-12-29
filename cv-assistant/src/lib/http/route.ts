import { NextResponse, type NextRequest } from "next/server";
import type { AuthTokenPayload } from "@/lib/auth";
import { getSession } from "@/lib/auth-session";
import { reportFailure } from "@/lib/report";
import { errorCodeFor } from "@/lib/http/error";

/** Runs a handler for the signed-in account. An unexpected failure is logged without its message and returned as JSON the page can show. */
export async function withSession(req: NextRequest, handler: (auth: AuthTokenPayload) => Promise<Response>): Promise<Response> {
  try {
    const auth = await getSession(req);
    if (!auth) return NextResponse.json({ error: "Please sign in again.", code: errorCodeFor(401) }, { status: 401 });
    return await handler(auth);
  } catch (error) {
    reportFailure("route", error, { method: req.method, path: req.nextUrl.pathname.replace(/[a-f0-9]{24}/g, ":id") });
    return NextResponse.json({ error: "Something went wrong on our side. Nothing was lost; please try again.", code: errorCodeFor(500) }, { status: 500 });
  }
}

export const notFound = (what: string) => NextResponse.json({ error: `${what} not found.`, code: errorCodeFor(404) }, { status: 404 });
export const badRequest = (error: string) => NextResponse.json({ error, code: errorCodeFor(400) }, { status: 400 });
