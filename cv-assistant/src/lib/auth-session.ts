// Motivation vs Logic:
// Motivation: a sign-in token was good for seven days whatever happened, so changing the password, signing out everywhere or deleting the account
// left every other device signed in.
// Logic: the token carries the account's session version. A route accepts it only while the account exists and the version still matches. The version is
// remembered for a few seconds per server instance, so a page that makes ten requests reads it once. A request that changes something always checks the
// database, because another instance may have ended the session a moment ago.
import { isValidObjectId } from "mongoose";
import type { NextRequest } from "next/server";
import { getAuthFromCookies, type AuthTokenPayload } from "@/lib/auth";
import { connectToDatabase } from "@/lib/db";
import { UserModel } from "@/lib/models/User";

const TTL_MS = 5_000;
const versions = new Map<string, { version: number | null; at: number }>();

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

/** The signed-in account, or null when the token is missing, expired, signed out elsewhere, or its account is gone. */
export async function getSession(req: NextRequest): Promise<AuthTokenPayload | null> {
  const auth = getAuthFromCookies(req);
  if (!auth || !isValidObjectId(auth.userId)) return null;
  return (await currentVersion(auth.userId, req.method !== "GET" && req.method !== "HEAD")) === (auth.version || 0) ? auth : null;
}
