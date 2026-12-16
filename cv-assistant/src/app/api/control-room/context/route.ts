import { NextRequest, NextResponse } from "next/server";
import { getAuthFromCookies } from "@/lib/auth";
import { readJsonBody } from "@/lib/http/json";
import { loadUserContextSnapshot, updateUserContextSnapshot } from "@/lib/career/context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const auth = getAuthFromCookies(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await loadUserContextSnapshot(auth.userId);
  return NextResponse.json({ context });
}

export async function PATCH(req: NextRequest) {
  const auth = getAuthFromCookies(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = await readJsonBody<Record<string, unknown>>(req, { maxBytes: 200_000 });
  if (!parsed.ok) return parsed.response;

  try {
    const context = await updateUserContextSnapshot(auth.userId, parsed.data);
    return NextResponse.json({ context });
  } catch {
    // A patch with the wrong shape (for example a list field sent as text) is a client error, not a server fault.
    return NextResponse.json({ error: "Invalid context payload." }, { status: 400 });
  }
}
