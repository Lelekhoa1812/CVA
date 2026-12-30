import bcrypt from "bcrypt";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { attachAuthCookie, signAuthToken } from "@/lib/auth";
import { rememberSessionVersion } from "@/lib/auth-session";
import { readJsonBody } from "@/lib/http/json";
import { badRequest, withSession } from "@/lib/http/route";
import { PasswordResetModel } from "@/lib/models/PasswordReset";
import { UserModel } from "@/lib/models/User";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Changes the password and signs out every other device. This one stays signed in. */
export const POST = (req: NextRequest) => withSession(req, async (auth) => {
  const limited = tooManyRequests(await rateLimit(`password:${auth.userId}`, 8, 15 * 60_000));
  if (limited) return limited;
  const body = await readJsonBody(req, { maxBytes: 4_000, schema: z.object({ current: z.string().min(1).max(200), next: z.string().max(200) }) });
  if (!body.ok) return badRequest("Enter your current password and a new one.");
  const { current, next } = body.data;
  if (next.length < 8) return badRequest("Use at least 8 characters.");
  if (Buffer.byteLength(next, "utf8") > 72) return badRequest("Use at most 72 bytes.");
  const user = await UserModel.findById(auth.userId);
  if (!user || !(await bcrypt.compare(current, user.passwordHash))) return NextResponse.json({ error: "Your current password is not right.", code: errorCodeFor(403) }, { status: 403 });
  const saved = await UserModel.findOneAndUpdate({ _id: user._id, passwordHash: user.passwordHash }, { $set: { passwordHash: await bcrypt.hash(next, 10) }, $inc: { sessionVersion: 1 } }, { returnDocument: "after" });
  if (!saved) return NextResponse.json({ error: "Your password was just changed somewhere else. Please sign in again.", code: errorCodeFor(409) }, { status: 409 });
  // A reset link emailed before this change must not undo it.
  await PasswordResetModel.deleteMany({ userId: user._id });
  rememberSessionVersion(auth.userId, saved.sessionVersion || 0);
  return attachAuthCookie(NextResponse.json({ ok: true }), signAuthToken({ userId: auth.userId, username: user.username, version: saved.sessionVersion }));
});

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
