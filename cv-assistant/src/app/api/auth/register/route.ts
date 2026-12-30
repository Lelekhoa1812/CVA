import { NextRequest, NextResponse } from 'next/server';
import { Types } from 'mongoose';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models/User';
import { signAuthToken, attachAuthCookie } from '@/lib/auth';
import { findAccountNamed } from '@/lib/account/names';
import { claimUsername, releaseUsername } from '@/lib/account/username-claim';
import { passwordProblem } from '@/lib/account/password-rules';
import { readJsonBody } from '@/lib/http/json';
import { clientIp, rateLimit, tooManyRequests } from '@/lib/rate-limit';
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from '@/lib/http/method';

const registerSchema = z.object({
  username: z.string().max(64),
  password: z.string().max(200),
});

export async function POST(req: NextRequest) {
  const limited = tooManyRequests(await rateLimit(`register:ip:${clientIp(req.headers)}`, 10, 60 * 60_000));
  if (limited) return limited;
  const body = await readJsonBody(req, { maxBytes: 4_000, schema: registerSchema });
  if (!body.ok) return body.response.status === 413 ? body.response : NextResponse.json({ error: 'Missing username or password', code: errorCodeFor(400) }, { status: 400 });
  const { username, password } = body.data;
  if (!username || !password) {
    return NextResponse.json({ error: 'Missing username or password', code: errorCodeFor(400) }, { status: 400 });
  }

  // Validate before touching the database or echoing the username back.
  if (username.length < 3) return NextResponse.json({ error: 'Username must be at least 3 characters long', code: errorCodeFor(400) }, { status: 400 });
  if (username.length > 20) return NextResponse.json({ error: 'Username must be no more than 20 characters long', code: errorCodeFor(400) }, { status: 400 });
  if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
    return NextResponse.json({ error: 'Username can only contain letters, numbers, hyphens, and underscores', code: errorCodeFor(400) }, { status: 400 });
  }
  const passwordError = passwordProblem(password);
  if (passwordError) return NextResponse.json({ error: passwordError, code: errorCodeFor(400) }, { status: 400 });

  const taken = () => {
    const suggestions = [
      `${username}123`,
      `${username}${new Date().getFullYear().toString().slice(-2)}`,
      `${username}${Math.random().toString(36).substring(2, 5)}`,
    ].filter((s) => s.length <= 20);
    return NextResponse.json({
      error: `Username "${username}" is already taken. Please choose a different username.`, code: errorCodeFor(409),
      suggestions,
    }, { status: 409 });
  };
  let claimed: Types.ObjectId | null = null;
  try {
    await connectToDatabase();
    // Ignores case, so "Alex" and "alex" cannot both exist. Accounts made before the claim collection are checked here too.
    if (await findAccountNamed(username)) return taken();
    // Hashed first, so the name is held for as short a time as possible.
    const passwordHash = await bcrypt.hash(password, 10);
    // The claim is the step that decides two sign-ups sent at the same instant, so it is made before the account is written.
    claimed = await claimUsername(username);
    if (!claimed) return taken();

    const user = await UserModel.create({ _id: claimed, username, passwordHash });
    const token = signAuthToken({ userId: String(user._id), username: user.username });
    return attachAuthCookie(NextResponse.json({ ok: true, username: user.username }), token);
  } catch (error) {
    // The name was reserved but no account was saved, so it is given back.
    if (claimed) await releaseUsername(claimed).catch(() => undefined);
    // Duplicate-key race between the lookup and the insert.
    if ((error as { code?: number })?.code === 11000) {
      return NextResponse.json({ error: 'That username is already taken. Please choose a different username.', code: errorCodeFor(409) }, { status: 409 });
    }
    console.error('Register failed');
    return NextResponse.json({ error: 'Server error', code: errorCodeFor(500) }, { status: 500 });
  }
}

export const GET = notAllowed('POST');
export const PUT = notAllowed('POST');
export const PATCH = notAllowed('POST');
export const DELETE = notAllowed('POST');
