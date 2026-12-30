import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { NextRequest, NextResponse } from 'next/server';

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('Missing JWT_SECRET in environment');
  return secret;
}

export type AuthTokenPayload = {
  userId: string;
  username: string;
  /** The account's session version when this token was issued. */
  version?: number;
  /** This sign-in's own id, so signing out can end this sign-in alone. Tokens issued before ids existed have none. */
  jti?: string;
  /** When the token expires, in seconds since the epoch. */
  expiresAt?: number;
};

export function signAuthToken(payload: AuthTokenPayload): string {
  return jwt.sign({ userId: payload.userId, username: payload.username, version: payload.version }, getJwtSecret(), { expiresIn: '7d', algorithm: 'HS256', jwtid: randomUUID() });
}

export function verifyAuthToken(token: string): AuthTokenPayload | null {
  try {
    const payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] }) as jwt.JwtPayload & Partial<AuthTokenPayload>;
    if (typeof payload.userId !== 'string' || !payload.userId || typeof payload.username !== 'string') return null;
    return {
      userId: payload.userId,
      username: payload.username,
      version: typeof payload.version === 'number' ? payload.version : 0,
      ...(typeof payload.jti === 'string' && payload.jti ? { jti: payload.jti } : {}),
      ...(typeof payload.exp === 'number' ? { expiresAt: payload.exp } : {}),
    };
  } catch {
    return null;
  }
}

export function attachAuthCookie<T>(res: NextResponse<T>, token: string): NextResponse<T> {
  res.cookies.set('auth_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}

export function clearAuthCookieOnResponse<T>(res: NextResponse<T>): NextResponse<T> {
  res.cookies.delete('auth_token');
  return res;
}

/** Reads the token only. Routes use getSession (auth-session.ts), which also checks that the account still accepts it. */
export function getAuthFromCookies(req: NextRequest): AuthTokenPayload | null {
  const token = req.cookies.get('auth_token')?.value;
  if (!token) return null;
  return verifyAuthToken(token);
}


