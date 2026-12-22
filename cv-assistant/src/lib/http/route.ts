import { NextResponse, type NextRequest } from "next/server";
import type { AuthTokenPayload } from "@/lib/auth";
import { getSession } from "@/lib/auth-session";

/** Runs a handler for the signed-in account. An unexpected failure is logged by name only and returned as JSON the page can show. */
export async function withSession(req: NextRequest, handler: (auth: AuthTokenPayload) => Promise<Response>): Promise<Response> {
  try {
    const auth = await getSession(req);
    if (!auth) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    return await handler(auth);
  } catch (error) {
    console.error("route failed", req.method, req.nextUrl.pathname.replace(/[a-f0-9]{24}/g, ":id"), error instanceof Error ? error.name : "error");
    return NextResponse.json({ error: "Something went wrong on our side. Nothing was lost; please try again." }, { status: 500 });
  }
}

export const notFound = (what: string) => NextResponse.json({ error: `${what} not found.` }, { status: 404 });
export const badRequest = (error: string) => NextResponse.json({ error }, { status: 400 });
