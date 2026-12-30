import { NextResponse, type NextRequest } from "next/server";
import { attachAuthCookie, signAuthToken } from "@/lib/auth";
import { rememberSessionVersion } from "@/lib/auth-session";
import { withSession } from "@/lib/http/route";
import { UserModel } from "@/lib/models/User";
import { notAllowed } from "@/lib/http/method";
import { errorCodeFor } from "@/lib/http/error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Signs out every other device. */
export const DELETE = (req: NextRequest) => withSession(req, async (auth) => {
  const user = await UserModel.findByIdAndUpdate(auth.userId, { $inc: { sessionVersion: 1 } }, { returnDocument: "after" });
  // The account was deleted after the session was checked. Nothing is signed, so no token for a version-0 account is handed out.
  if (!user) {
    rememberSessionVersion(auth.userId, null);
    return NextResponse.json({ error: "Please sign in again.", code: errorCodeFor(401) }, { status: 401 });
  }
  rememberSessionVersion(auth.userId, user.sessionVersion || 0);
  return attachAuthCookie(NextResponse.json({ ok: true }), signAuthToken({ userId: auth.userId, username: auth.username, version: user.sessionVersion || 0 }));
});

export const GET = notAllowed("DELETE");
export const POST = notAllowed("DELETE");
export const PUT = notAllowed("DELETE");
export const PATCH = notAllowed("DELETE");
