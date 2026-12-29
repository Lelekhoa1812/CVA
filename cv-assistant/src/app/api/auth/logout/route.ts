import { NextResponse } from 'next/server';
import { clearAuthCookieOnResponse } from '@/lib/auth';
import { notAllowed } from '@/lib/http/method';

export async function POST() {
  let res = NextResponse.json({ ok: true });
  res = clearAuthCookieOnResponse(res);
  return res;
}

export const GET = notAllowed('POST');
export const PUT = notAllowed('POST');
export const PATCH = notAllowed('POST');
export const DELETE = notAllowed('POST');
