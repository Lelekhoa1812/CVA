import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/db';
import { signAuthToken, attachAuthCookie } from '@/lib/auth';
import { findAccountForSignIn } from '@/lib/account/names';
import { readJsonBody } from '@/lib/http/json';
import { clientIp, peekRateLimit, rateLimit, tooManyRequests } from '@/lib/rate-limit';
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from '@/lib/http/method';

// bcrypt hash of a throwaway string; compared when the user does not exist so both outcomes cost the same time.
const DUMMY_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8.n3p9bF0u7s6jYxH7iF4n1xXH0dEa';

// Only failed sign-ins count. A failure is counted against the username and address (the tight limit), and against the username from any
// address (a higher ceiling, so spreading guesses over many addresses still stops). A correct password from another address is never held
// by the tight limit, and a successful sign-in is never counted.
const WINDOW_MS = 15 * 60_000;
const FAILURES_PER_USERNAME_AND_ADDRESS = 10;
const FAILURES_PER_USERNAME = 100;

const loginSchema = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(200),
});

export async function POST(req: NextRequest) {
  const ipLimit = tooManyRequests(await rateLimit(`login:ip:${clientIp(req.headers)}`, 30, 15 * 60_000));
  if (ipLimit) return ipLimit;
  const body = await readJsonBody(req, { maxBytes: 4_000, schema: loginSchema });
  if (!body.ok) return body.response.status === 413 ? body.response : NextResponse.json({ error: 'Missing username or password', code: errorCodeFor(400) }, { status: 400 });
  const { username, password } = body.data;
  const name = username.toLowerCase();
  const pairKey = `login:failed:pair:${name}:${clientIp(req.headers)}`;
  const userKey = `login:failed:user:${name}`;
  const [pair, all] = await Promise.all([peekRateLimit(pairKey, FAILURES_PER_USERNAME_AND_ADDRESS), peekRateLimit(userKey, FAILURES_PER_USERNAME)]);
  const held = [pair, all].find((result) => !result.allowed);
  const limited = held ? tooManyRequests(held) : null;
  if (limited) return limited;
  try {
    await connectToDatabase();
    // username is a validated string here, so a query-operator object can never reach the filter. The exact name wins; a name that differs
    // only by case is accepted only when it identifies exactly one account.
    const user = await findAccountForSignIn(username);
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) {
      await Promise.all([rateLimit(pairKey, FAILURES_PER_USERNAME_AND_ADDRESS, WINDOW_MS), rateLimit(userKey, FAILURES_PER_USERNAME, WINDOW_MS)]);
      return NextResponse.json({ error: 'Invalid credentials', code: errorCodeFor(401) }, { status: 401 });
    }
    const token = signAuthToken({ userId: String(user._id), username: user.username, version: user.sessionVersion || 0 });
    // The stored name comes back, so the browser keys its drafts on the account rather than on the typed case.
    return attachAuthCookie(NextResponse.json({ ok: true, username: user.username }), token);
  } catch {
    return NextResponse.json({ error: 'Server error', code: errorCodeFor(500) }, { status: 500 });
  }
}

export const GET = notAllowed('POST');
export const PUT = notAllowed('POST');
export const PATCH = notAllowed('POST');
export const DELETE = notAllowed('POST');
