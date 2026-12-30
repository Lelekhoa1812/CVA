// Motivation vs Logic:
// Motivation: a forgotten password had no way back. A reset must not reveal which accounts exist, must not build its link from the request's Host
// header, and must work once and only for a short time.
// Logic: POST /api/auth/forgot answers the same way for every username and hands the lookup and the email to a scheduler, so they run after the
// answer and timing does not show an account. The link carries 32 random bytes; only their SHA-256 is stored. Using a link deletes it in one atomic
// step, asking again cancels older links, and a reset bumps the session version so every device is signed out.
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectToDatabase } from "@/lib/db";
import { findAccountForSignIn } from "@/lib/account/names";
import { passwordProblem } from "@/lib/account/password-rules";
import { rememberSessionVersion } from "@/lib/auth-session";
import { errorCodeFor } from "@/lib/http/error";
import { readJsonBody } from "@/lib/http/json";
import { mailSenderFromEnv, type MailSender } from "@/lib/mail";
import { PasswordResetModel } from "@/lib/models/PasswordReset";
import { UserModel } from "@/lib/models/User";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rate-limit";

export const RESET_TTL_MS = 30 * 60_000;
export const RESET_LINK_INVALID_MESSAGE = "This reset link has expired or has already been used. Ask for a new reset link.";

const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const forgotSchema = z.object({ username: z.string().max(64) });
const resetSchema = z.object({ token: z.string().max(200), password: z.string().max(200) });

/** A new token and the only form of it that is stored. */
export function newResetToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashResetToken(token) };
}

export function hashResetToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Where reset links point, from configuration only. APP_URL when it is set (and must be a web address), else the production Vercel host
 * in production, else localhost outside production. Null means no link can be made, so no email is sent.
 */
export function resetLinkBase(env: NodeJS.ProcessEnv = process.env): string | null {
  const basePath = (env.NEXT_PUBLIC_BASE_PATH ?? "").trim().replace(/\/+$/, "");
  const appUrl = env.APP_URL?.trim();
  if (appUrl) {
    let url: URL;
    try {
      url = new URL(appUrl);
    } catch {
      return null;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  }
  const production = env.NODE_ENV === "production";
  if (production) {
    const host = env.VERCEL_PROJECT_PRODUCTION_URL?.trim().replace(/\/+$/, "");
    if (!host) return null;
    return `${/^https?:\/\//.test(host) ? host : `https://${host}`}${basePath}`;
  }
  return `http://localhost:3000${basePath}`;
}

/** True when a reset email could actually be sent: a sender is configured and a link base exists. Says nothing about any account. */
export function passwordResetMailReady(): boolean {
  return Boolean(mailSenderFromEnv() && resetLinkBase());
}

export function resetEmail({ username, link }: { username: string; link: string }) {
  return {
    subject: "Reset your CV Assistant password",
    text: [
      "Hello,",
      "",
      `We received a request to reset the password for the CV Assistant account "${username}".`,
      "",
      "To choose a new password, open this link within 30 minutes:",
      "",
      link,
      "",
      "The link can be used once. If you did not ask for this, ignore this email. Your password will stay the same.",
    ].join("\n"),
  };
}

/** The address the link goes to: the profile email, else the work email. Null when neither is a usable address. */
function accountEmail(profile: { email?: string | null; workEmail?: string | null } | null | undefined): string | null {
  const candidates = [profile?.email, profile?.workEmail].map((value) => (value ?? "").trim()).filter(Boolean);
  const first = candidates[0];
  return first && first.length <= 254 && EMAIL_FORMAT.test(first) ? first : null;
}

function errorName(error: unknown) {
  return error instanceof Error ? error.name : "error";
}

/** Looks up the account, stores a new link and sends it. Runs after the answer. Never throws; logs the error's name only. */
export async function deliverPasswordReset(username: string, options: { sendAllowed: boolean; send?: MailSender | null }): Promise<void> {
  if (!options.sendAllowed) return;
  try {
    const send = options.send === undefined ? mailSenderFromEnv() : options.send;
    const base = resetLinkBase();
    if (!send || !base) {
      console.warn("password reset email not sent: mail or APP_URL is not configured");
      return;
    }
    await connectToDatabase();
    const account = await findAccountForSignIn(username);
    const email = account ? accountEmail(account.profile) : null;
    if (!account || !email) return;

    const { token, tokenHash } = newResetToken();
    const issuedAt = new Date();
    const issued = await PasswordResetModel.create({ tokenHash, userId: account._id, createdAt: issuedAt, expiresAt: new Date(issuedAt.getTime() + RESET_TTL_MS) });
    try {
      await send({ to: email, ...resetEmail({ username: account.username, link: `${base}/reset-password#token=${token}` }) });
    } catch (error) {
      // Only this link is removed, so a link that was emailed earlier still works.
      await PasswordResetModel.deleteOne({ _id: issued._id });
      console.warn("password reset email failed", errorName(error));
      return;
    }
    // Once this email has gone, older links stop working. Only links issued strictly earlier are removed, so the newest link is never removed
    // by an overlapping request, and two requests finishing together cannot both delete each other's link.
    await PasswordResetModel.deleteMany({ userId: account._id, createdAt: { $lt: issuedAt } });
  } catch (error) {
    console.warn("password reset request failed", errorName(error));
  }
}

/**
 * POST /api/auth/forgot. The answer does not depend on the username, on whether an account has an email, or on whether sending works.
 * The lookup and the email are handed to `schedule`, which the route points at `after()` so they run once the answer has gone.
 */
export async function handleForgotRequest(req: NextRequest, schedule: (task: () => Promise<void>) => void): Promise<Response> {
  const ipLimited = tooManyRequests(await rateLimit(`forgot:ip:${clientIp(req.headers)}`, 10, 60 * 60_000));
  if (ipLimited) return ipLimited;
  const body = await readJsonBody(req, { maxBytes: 4_000, schema: forgotSchema });
  if (!body.ok) return body.response.status === 413 ? body.response : NextResponse.json({ error: "Enter your username.", code: errorCodeFor(400) }, { status: 400 });
  const username = body.data.username.trim();
  if (!username) return NextResponse.json({ error: "Enter your username.", code: errorCodeFor(400) }, { status: 400 });
  // Counted on the name typed, whether or not an account has it. Over the limit, the answer is the same and no email goes out.
  const accountLimit = await rateLimit(`forgot:account:${username.toLowerCase()}`, 5, 60 * 60_000);
  schedule(() => deliverPasswordReset(username, { sendAllowed: accountLimit.allowed }));
  return NextResponse.json({ ok: true, mailConfigured: passwordResetMailReady() }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/auth/reset. The password is checked first, so a weak password does not use up the link. The link is taken in one atomic step,
 * so two requests cannot both use it. Nobody is signed in by this.
 */
export async function handleResetRequest(req: NextRequest): Promise<Response> {
  const ipLimited = tooManyRequests(await rateLimit(`reset:ip:${clientIp(req.headers)}`, 20, 15 * 60_000));
  if (ipLimited) return ipLimited;
  const body = await readJsonBody(req, { maxBytes: 4_000, schema: resetSchema });
  if (!body.ok) return body.response.status === 413 ? body.response : NextResponse.json({ error: "Enter your new password.", code: errorCodeFor(400) }, { status: 400 });
  const { token, password } = body.data;
  const problem = passwordProblem(password);
  if (problem) return NextResponse.json({ error: problem, code: errorCodeFor(400) }, { status: 400 });
  if (!TOKEN_FORMAT.test(token)) return NextResponse.json({ error: RESET_LINK_INVALID_MESSAGE, code: errorCodeFor(400) }, { status: 400 });
  try {
    await connectToDatabase();
    // The link is marked used in one atomic step, so two requests cannot both take it. It stays marked only if the password is written.
    const link = await PasswordResetModel.findOneAndUpdate(
      { tokenHash: hashResetToken(token), expiresAt: { $gt: new Date() }, usedAt: null },
      { $set: { usedAt: new Date() } },
      { returnDocument: "before", lean: true },
    );
    if (!link) return NextResponse.json({ error: RESET_LINK_INVALID_MESSAGE, code: errorCodeFor(400) }, { status: 400 });
    let saved;
    try {
      const passwordHash = await bcrypt.hash(password, 10);
      saved = await UserModel.findOneAndUpdate({ _id: link.userId }, { $set: { passwordHash }, $inc: { sessionVersion: 1 } }, { returnDocument: "after" });
    } catch (error) {
      // The password did not change, so the link goes back to usable and the person can try again.
      await PasswordResetModel.updateOne({ _id: link._id }, { $set: { usedAt: null } }).catch(() => undefined);
      throw error;
    }
    if (!saved) return NextResponse.json({ error: RESET_LINK_INVALID_MESSAGE, code: errorCodeFor(400) }, { status: 400 });
    rememberSessionVersion(String(link.userId), saved.sessionVersion || 0);
    // The password has changed, so the answer is success even if this tidy-up fails. The used link cannot be taken again either way.
    try {
      await PasswordResetModel.deleteMany({ userId: link.userId });
    } catch (error) {
      console.warn("password reset clean-up failed", errorName(error));
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("password reset failed", errorName(error));
    return NextResponse.json({ error: "Server error", code: errorCodeFor(500) }, { status: 500 });
  }
}
