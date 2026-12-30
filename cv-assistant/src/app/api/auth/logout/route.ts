import { NextRequest, NextResponse } from 'next/server';
import { clearAuthCookieOnResponse, verifyAuthToken } from '@/lib/auth';
import { revokeSession } from '@/lib/auth-session';
import { errorCodeFor } from '@/lib/http/error';
import { notAllowed } from '@/lib/http/method';

/** Ends this sign-in only. If it cannot be recorded, the cookie stays and the person is told, rather than appearing signed out. */
export async function POST(req: NextRequest) {
  const token = req.cookies.get('auth_token')?.value;
  const auth = token ? verifyAuthToken(token) : null;
  if (auth) {
    try {
      await revokeSession(auth);
    } catch {
      return NextResponse.json({ error: 'Could not sign you out. Check your connection and try again.', code: errorCodeFor(500) }, { status: 500 });
    }
  }
  return clearAuthCookieOnResponse(NextResponse.json({ ok: true }));
}

export const GET = notAllowed('POST');
export const PUT = notAllowed('POST');
export const PATCH = notAllowed('POST');
export const DELETE = notAllowed('POST');
