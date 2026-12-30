import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models/User';
import { signAuthToken, attachAuthCookie } from '@/lib/auth';
import { readJsonBody } from '@/lib/http/json';
import { clientIp, rateLimit, tooManyRequests } from '@/lib/rate-limit';
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from '@/lib/http/method';

const MIN_PASSWORD_LENGTH = 8;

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
  if (password.length < MIN_PASSWORD_LENGTH) {
    return NextResponse.json({ error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`, code: errorCodeFor(400) }, { status: 400 });
  }
  // bcrypt ignores everything after 72 bytes, so a longer password would silently weaken.
  if (Buffer.byteLength(password, 'utf8') > 72) {
    return NextResponse.json({ error: 'Password must be at most 72 bytes long', code: errorCodeFor(400) }, { status: 400 });
  }

  try {
    await connectToDatabase();
    const existing = await UserModel.findOne({ username: { $eq: username } });
    if (existing) {
      const suggestions = [
        `${username}123`,
        `${username}${new Date().getFullYear().toString().slice(-2)}`,
        `${username}${Math.random().toString(36).substring(2, 5)}`,
      ].filter((s) => s.length <= 20);
      return NextResponse.json({
        error: `Username "${username}" is already taken. Please choose a different username.`, code: errorCodeFor(409),
        suggestions,
      }, { status: 409 });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await UserModel.create({ username, passwordHash });
    const token = signAuthToken({ userId: String(user._id), username });
    return attachAuthCookie(NextResponse.json({ ok: true }), token);
  } catch (error) {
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
