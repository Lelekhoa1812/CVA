import bcrypt from "bcrypt";
import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { deleteAccount, sweepDeletedAccount } from "@/lib/account/data";
import { clearAuthCookieOnResponse } from "@/lib/auth";
import { rememberSessionVersion } from "@/lib/auth-session";
import { readJsonBody } from "@/lib/http/json";
import { withSession } from "@/lib/http/route";
import { UserModel } from "@/lib/models/User";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = (req: NextRequest) => withSession(req, async (auth) => NextResponse.json({ username: auth.username }));

/** Deletes the account and everything it owns. Needs the password and the username typed out. */
export const DELETE = (req: NextRequest) => withSession(req, async (auth) => {
  const limited = tooManyRequests(await rateLimit(`password:${auth.userId}`, 8, 15 * 60_000));
  if (limited) return limited;
  const body = await readJsonBody(req, { maxBytes: 4_000, schema: z.object({ password: z.string().min(1).max(200), confirm: z.string().max(64) }) });
  if (!body.ok) return NextResponse.json({ error: "Enter your password and username.", code: errorCodeFor(400) }, { status: 400 });
  const user = await UserModel.findById(auth.userId);
  if (!user || !(await bcrypt.compare(body.data.password, user.passwordHash))) return NextResponse.json({ error: "That password is not right.", code: errorCodeFor(403) }, { status: 403 });
  if (body.data.confirm !== user.username) return NextResponse.json({ error: "The username does not match.", code: errorCodeFor(400) }, { status: 400 });
  await deleteAccount(auth.userId);
  rememberSessionVersion(auth.userId, null);
  after(() => sweepDeletedAccount(auth.userId));
  return clearAuthCookieOnResponse(NextResponse.json({ ok: true }));
});

export const POST = notAllowed("GET, DELETE");
export const PUT = notAllowed("GET, DELETE");
export const PATCH = notAllowed("GET, DELETE");
