// Motivation vs Logic:
// Motivation: a sign-in token was good for seven days whatever happened, so changing the password, signing out everywhere or deleting the account
// left every other device signed in. Signing out on one device also left a copied token working for seven days.
// Logic: the token carries the account's session version and, for tokens issued since sign-outs became per sign-in, the id of that sign-in. A route
// accepts it only while the account exists, the version still matches and that sign-in has not been revoked. Both are remembered for a few seconds per
// server instance, so a page that makes ten requests reads them once. A request that changes something always checks the database, because another
// instance may have ended the session a moment ago. A database failure refuses the request rather than accepting a session it cannot check.
import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { getAuthFromCookies, type AuthTokenPayload } from "@/lib/auth";
import { connectToDatabase } from "@/lib/db";
import { RevokedSessionModel } from "@/lib/models/RevokedSession";
import { UserModel } from "@/lib/models/User";

const TTL_MS = 5_000;
const versions = new Map<string, { version: number | null; at: number }>();
const revoked = new Map<string, { isRevoked: boolean; at: number }>();

/** Records a version this server has just written, so the change applies here at once. null means the account is gone. */
export function rememberSessionVersion(userId: string, version: number | null) {
  versions.set(userId, { version, at: Date.now() });
}

async function currentVersion(userId: string, fresh: boolean) {
  const known = versions.get(userId);
  if (!fresh && known && Date.now() - known.at < TTL_MS) return known.version;
  await connectToDatabase();
  const user = await UserModel.findById(userId).select("sessionVersion").lean();
  const version = user ? user.sessionVersion || 0 : null;
  if (versions.size > 5_000) versions.clear();
  versions.set(userId, { version, at: Date.now() });
  return version;
}

async function isRevoked(jti: string, fresh: boolean) {
  const known = revoked.get(jti);
  if (!fresh && known && Date.now() - known.at < TTL_MS) return known.isRevoked;
  await connectToDatabase();
  const isRevoked = (await RevokedSessionModel.exists({ jti })) !== null;
  if (revoked.size > 5_000) revoked.clear();
  revoked.set(jti, { isRevoked, at: Date.now() });
  return isRevoked;
}

/** Ends one sign-in. Other devices, and sign-ins issued before ids existed, are not affected. Throws when the database cannot record it. */
export async function revokeSession(auth: AuthTokenPayload) {
  if (!auth.jti || !auth.expiresAt || !isValidObjectId(auth.userId)) return;
  await connectToDatabase();
  await RevokedSessionModel.updateOne(
    { jti: auth.jti },
    { $set: { userId: auth.userId, expiresAt: new Date(auth.expiresAt * 1000) } },
    { upsert: true },
  );
  if (revoked.size > 5_000) revoked.clear();
  revoked.set(auth.jti, { isRevoked: true, at: Date.now() });
}

/** The signed-in account, or null when the token is missing, expired, signed out elsewhere, or its account is gone. Throws when the database cannot say. */
export async function getSession(req: NextRequest): Promise<AuthTokenPayload | null> {
  const auth = getAuthFromCookies(req);
  if (!auth || !isValidObjectId(auth.userId)) return null;
  const fresh = req.method !== "GET" && req.method !== "HEAD";
  if ((await currentVersion(auth.userId, fresh)) !== (auth.version || 0)) return null;
  if (auth.jti && (await isRevoked(auth.jti, fresh))) return null;
  return auth;
}
