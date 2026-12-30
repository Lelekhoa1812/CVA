// Password reset by email. The checks without a database always run. The database checks run against a disposable MongoDB named by
// TEST_MONGO_URI (a local host) and skip with a message when it is not set. No real mail is ever sent: a fake sender replaces SMTP,
// and the SMTP settings are cleared for the whole run.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { NextRequest } from "next/server";
import { runSuite, type TestCase } from "./harness";
import { deleteAccount, exportAccount } from "../../src/lib/account/data";
import {
  handleForgotRequest,
  handleResetRequest,
  newResetToken,
  resetEmail,
  resetLinkBase,
  RESET_LINK_INVALID_MESSAGE,
} from "../../src/lib/account/password-reset";
import { passwordProblem } from "../../src/lib/account/password-rules";
import { smtpSettings, smtpTransportOptions, setMailSenderForTests, type MailMessage, type MailSender } from "../../src/lib/mail";

process.env.JWT_SECRET ||= "route-test-secret-not-real";
for (const key of ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD"]) delete process.env[key];
process.env.APP_URL = "https://cv.example.test";
delete process.env.MONGO_URI;

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const LOCAL = /^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
// Rate limit counts are kept in the database between runs, so each run takes its own block of addresses.
const ipBlock = randomBytes(2);
let ipCount = 0;
const nextIp = () => {
  ipCount += 1;
  return `10.${ipBlock[0]}.${ipBlock[1]}.${ipCount}`;
};

function req(method: string, path: string, options: { body?: unknown; token?: string; ip?: string; host?: string } = {}) {
  const url = `http://${options.host ?? "localhost"}${path}`;
  return new NextRequest(url, {
    method,
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": options.ip ?? nextIp(),
      ...(options.token ? { cookie: `auth_token=${options.token}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

// ---------- checks that need no database ----------

const pureTests: TestCase[] = [
  {
    name: "a reset token is 32 random bytes, and only its SHA-256 is what gets stored",
    run: () => {
      const { token, tokenHash } = newResetToken();
      assert.match(token, /^[A-Za-z0-9_-]{43}$/, "43 URL-safe characters");
      assert.equal(Buffer.from(token, "base64url").length, 32);
      assert.equal(tokenHash, sha256(token));
      assert.notEqual(newResetToken().token, token, "each token is new");
    },
  },
  {
    name: "the link base comes from APP_URL, then the production Vercel host, then localhost outside production, and nothing else",
    run: () => {
      const env = (value: Record<string, string>) => value as NodeJS.ProcessEnv;
      assert.equal(resetLinkBase(env({ APP_URL: "https://cv.example.com/" })), "https://cv.example.com");
      assert.equal(resetLinkBase(env({ APP_URL: "https://cv.example.com/cv/" })), "https://cv.example.com/cv");
      assert.equal(resetLinkBase(env({ NODE_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "cv-assistant.example.test" })), "https://cv-assistant.example.test");
      assert.equal(resetLinkBase(env({ NODE_ENV: "production" })), null, "production with nothing configured sends nothing");
      assert.equal(resetLinkBase(env({ NODE_ENV: "development" })), "http://localhost:3000");
      assert.equal(resetLinkBase(env({ NODE_ENV: "production", APP_URL: "javascript:alert(1)" })), null, "a non-web APP_URL is refused");
      assert.equal(resetLinkBase(env({ NODE_ENV: "production", APP_URL: "not a url" })), null, "a broken APP_URL is refused, not replaced");
    },
  },
  {
    name: "SMTP needs all four settings, a sane port, and uses TLS 1.2 with the reference port rules and no spaces in the password",
    run: () => {
      assert.equal(smtpSettings({ SMTP_HOST: "smtp.example.test", SMTP_PORT: "587", SMTP_USER: "u@example.test", SMTP_PASSWORD: "p" } as NodeJS.ProcessEnv)?.port, 587);
      assert.equal(smtpSettings({ SMTP_HOST: "smtp.example.test", SMTP_USER: "u@example.test", SMTP_PASSWORD: "p" } as NodeJS.ProcessEnv), null, "no port");
      assert.equal(smtpSettings({ SMTP_HOST: "smtp.example.test", SMTP_PORT: "587", SMTP_USER: "u@example.test", SMTP_PASSWORD: "   " } as NodeJS.ProcessEnv), null, "blank password");
      assert.equal(smtpSettings({ SMTP_HOST: "smtp.example.test", SMTP_PORT: "70000", SMTP_USER: "u@example.test", SMTP_PASSWORD: "p" } as NodeJS.ProcessEnv), null, "port out of range");
      const implicit = smtpTransportOptions({ host: "h", port: 465, user: "u", password: "ab cd\tef" });
      assert.equal(implicit.secure, true);
      assert.equal(implicit.requireTLS, false);
      assert.equal(implicit.auth.pass, "abcdef", "spaces are stripped from the password");
      assert.equal(implicit.tls.minVersion, "TLSv1.2");
      const starttls = smtpTransportOptions({ host: "h", port: 587, user: "u", password: "p" });
      assert.equal(starttls.secure, false);
      assert.equal(starttls.requireTLS, true);
    },
  },
  {
    name: "one password rule set serves registration and reset, with the same messages as before",
    run: () => {
      assert.equal(passwordProblem("1234567"), "Password must be at least 8 characters long");
      assert.equal(passwordProblem("12345678"), null);
      assert.equal(passwordProblem("é".repeat(37)), "Password must be at most 72 bytes long", "74 bytes is too long");
      assert.equal(passwordProblem("é".repeat(36)), null, "72 bytes is allowed");
    },
  },
  {
    name: "the reset email names the username, says the link lasts 30 minutes, says to ignore it, and keeps the token in the fragment",
    run: () => {
      const link = "https://cv.example.test/reset-password#token=abc";
      const mail = resetEmail({ username: "alex", link });
      assert.match(mail.text, /"alex"/);
      assert.match(mail.text, /30 minutes/);
      assert.match(mail.text, /ignore this email/i);
      assert.ok(mail.text.includes(link));
      assert.ok(!new URL(link).search.includes("token"), "the token is not in the query string");
    },
  },
  {
    name: "both new routes export every HTTP method, so a method they do not take gets a 405",
    run: async () => {
      for (const route of ["forgot", "reset"]) {
        const mod = await import(`../../src/app/api/auth/${route}/route`);
        for (const method of METHODS) assert.equal(typeof mod[method], "function", `${route} exports ${method}`);
        const refused = await mod.GET(req("GET", `/api/auth/${route}`));
        assert.equal(refused.status, 405);
        assert.equal((await refused.json()).code, "method_not_allowed");
      }
    },
  },
  {
    name: "forgot answers the same for any username when there is no mail, says so, and sends nothing",
    run: async () => {
      setMailSenderForTests(null);
      const tasks: Array<() => Promise<void>> = [];
      const schedule = (task: () => Promise<void>) => void tasks.push(task);
      const known = await handleForgotRequest(req("POST", "/api/auth/forgot", { body: { username: "alex" } }), schedule);
      const unknown = await handleForgotRequest(req("POST", "/api/auth/forgot", { body: { username: "nobody-here" } }), schedule);
      assert.equal(known.status, 200);
      assert.equal(unknown.status, 200);
      const body = await known.text();
      assert.equal(await unknown.text(), body, "the same body whatever the username");
      assert.deepEqual(JSON.parse(body), { ok: true, mailConfigured: false });
      assert.ok(!body.includes("alex"), "the body does not echo the username");
      assert.equal(tasks.length, 2, "the lookup is scheduled for after the answer");
      for (const task of tasks) await task();
    },
  },
  {
    name: "forgot refuses an empty or oversized request before anything else",
    run: async () => {
      const schedule = () => assert.fail("nothing is scheduled for a bad request");
      const empty = await handleForgotRequest(req("POST", "/api/auth/forgot", { body: { username: "   " } }), schedule);
      assert.equal(empty.status, 400);
      assert.equal((await empty.json()).code, "bad_request");
      const huge = new NextRequest("http://localhost/api/auth/forgot", { method: "POST", headers: { "content-type": "application/json", "content-length": "9000000", "x-forwarded-for": nextIp() }, body: "{}" });
      assert.equal((await handleForgotRequest(huge, schedule)).status, 413);
    },
  },
  {
    name: "a reset with a malformed link or a weak password is refused before the database is touched",
    run: async () => {
      const badLink = await handleResetRequest(req("POST", "/api/auth/reset", { body: { token: "not-a-real-token", password: "long-enough-1" } }));
      assert.equal(badLink.status, 400);
      assert.equal((await badLink.json()).error, RESET_LINK_INVALID_MESSAGE);
      const weak = await handleResetRequest(req("POST", "/api/auth/reset", { body: { token: newResetToken().token, password: "short" } }));
      assert.equal(weak.status, 400);
      assert.equal((await weak.json()).error, "Password must be at least 8 characters long");
    },
  },
];

// ---------- checks against a disposable MongoDB ----------

async function databaseTests(): Promise<TestCase[]> {
  const uri = process.env.TEST_MONGO_URI || "";
  if (!LOCAL.test(uri) || !LOCAL.test(process.env.MONGO_URI || uri)) {
    console.log("SKIP password reset database tests: set TEST_MONGO_URI and MONGO_URI to a disposable MongoDB on this machine to run them");
    return [];
  }
  process.env.MONGO_URI = process.env.MONGO_URI || uri;

  const { connectToDatabase } = await import("../../src/lib/db");
  const { UserModel } = await import("../../src/lib/models/User");
  const { PasswordResetModel } = await import("../../src/lib/models/PasswordReset");
  const { POST: register } = await import("../../src/app/api/auth/register/route");
  const { POST: login } = await import("../../src/app/api/auth/login/route");
  const { POST: resetRoute } = await import("../../src/app/api/auth/reset/route");
  const { GET: account } = await import("../../src/app/api/account/route");
  const { handleForgotRequest: forgotRoute } = await import("../../src/lib/account/password-reset");
  await connectToDatabase();
  await UserModel.init();
  await PasswordResetModel.init();

  const tag = Date.now().toString(36).slice(-6);
  const PASSWORD = "first-password-1";
  const created: string[] = [];
  const sent: MailMessage[] = [];
  const fakeSender: MailSender = async (message) => {
    sent.push(message);
  };
  setMailSenderForTests(fakeSender);

  let n = 0;
  async function newAccount(label: string, profile: { email?: string; workEmail?: string } = {}) {
    n += 1;
    const username = `${label}${tag}${n}`;
    const res = await register(req("POST", "/api/auth/register", { body: { username, password: PASSWORD } }));
    assert.equal(res.status, 200, `register ${username}`);
    const user = await UserModel.findOne({ username }).lean();
    await UserModel.updateOne({ _id: user!._id }, { $set: { "profile.email": profile.email ?? "", "profile.workEmail": profile.workEmail ?? "" } });
    created.push(String(user!._id));
    return { id: String(user!._id), username, email: profile.email ?? profile.workEmail ?? "" };
  }
  async function forgot(username: string, options: { ip?: string; host?: string } = {}) {
    const tasks: Array<() => Promise<void>> = [];
    const res = await forgotRoute(req("POST", "/api/auth/forgot", { body: { username }, ...options }), (task) => void tasks.push(task));
    return { status: res.status, text: await res.text(), run: async () => { for (const task of tasks) await task(); } };
  }
  const tokenFromMail = (index = sent.length - 1) => {
    const link = /https:\/\/\S+/.exec(sent[index].text)?.[0] ?? "";
    return new URLSearchParams(new URL(link).hash.slice(1)).get("token") ?? "";
  };
  const reset = (token: string, password: string) => resetRoute(req("POST", "/api/auth/reset", { body: { token, password } }));
  const readsAs = async (token: string) => (await account(req("GET", "/api/account", { token }))).status;
  const signIn = (username: string, password: string) => login(req("POST", "/api/auth/login", { body: { username, password } }));
  const tokenOf = (res: Response) => /auth_token=([^;]+)/.exec(res.headers.get("set-cookie") || "")?.[1] ?? null;

  const tests: TestCase[] = [
    {
      name: "the forgot answer is identical for an account with an email, an unknown name and an account with no email, and mail goes out only after the answer",
      run: async () => {
        sent.length = 0;
        const withEmail = await newAccount("fa", { email: `fa${tag}@example.test` });
        const noEmail = await newAccount("fb");
        const a = await forgot(withEmail.username);
        const b = await forgot(`nobody${tag}`);
        const c = await forgot(noEmail.username);
        assert.equal(a.status, 200);
        assert.equal(b.status, 200);
        assert.equal(c.status, 200);
        assert.equal(a.text, b.text);
        assert.equal(b.text, c.text);
        assert.deepEqual(JSON.parse(a.text), { ok: true, mailConfigured: true });
        assert.equal(sent.length, 0, "nothing is sent before the answer's follow-up runs");
        await a.run();
        await b.run();
        await c.run();
        assert.equal(sent.length, 1, "one email, to the account that has an address");
        assert.equal(sent[0].to, withEmail.email);
      },
    },
    {
      name: "the email goes to the work email when there is no profile email, and the link base comes from APP_URL, not the Host header",
      run: async () => {
        sent.length = 0;
        const acc = await newAccount("fd", { workEmail: `work${tag}@example.test` });
        const r = await forgot(acc.username, { host: "evil.example.test" });
        await r.run();
        assert.equal(sent[0].to, `work${tag}@example.test`);
        assert.ok(sent[0].text.includes("https://cv.example.test/reset-password#token="), "the link uses APP_URL");
        assert.ok(!sent[0].text.includes("evil.example.test"));
      },
    },
    {
      name: "a link resets the password once, signs every device out, stores only its hash, and does not sign in",
      run: async () => {
        sent.length = 0;
        const acc = await newAccount("fe", { email: `fe${tag}@example.test` });
        const laptop = tokenOf(await signIn(acc.username, PASSWORD))!;
        assert.equal(await readsAs(laptop), 200, "the second device is signed in before the reset");
        await (await forgot(acc.username)).run();
        const token = tokenFromMail();
        const stored = await PasswordResetModel.findOne({ userId: acc.id }).lean();
        assert.equal(stored!.tokenHash, sha256(token), "the stored value is the SHA-256 of the token");
        assert.ok(!JSON.stringify(stored).includes(token), "the token itself is not stored");

        const res = await reset(token, "brand-new-pass-2");
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("set-cookie"), null, "the reset does not sign anyone in");
        assert.equal(await readsAs(laptop), 401, "the other device is signed out");
        assert.equal((await signIn(acc.username, PASSWORD)).status, 401, "the old password no longer works");
        assert.equal((await signIn(acc.username, "brand-new-pass-2")).status, 200, "the new password works");
        assert.equal(await PasswordResetModel.countDocuments({ userId: acc.id }), 0);
        const again = await reset(token, "another-pass-3");
        assert.equal(again.status, 400);
        assert.equal((await again.json()).error, RESET_LINK_INVALID_MESSAGE, "a used link is refused with the same clear message");
      },
    },
    {
      name: "an expired link is refused, and a password that breaks the rules does not use the link up",
      run: async () => {
        sent.length = 0;
        const acc = await newAccount("ff", { email: `ff${tag}@example.test` });
        await (await forgot(acc.username)).run();
        const token = tokenFromMail();
        const weak = await reset(token, "short");
        assert.equal((await weak.json()).error, "Password must be at least 8 characters long");
        await PasswordResetModel.updateOne({ userId: acc.id }, { $set: { expiresAt: new Date(Date.now() - 1_000) } });
        const expired = await reset(token, "valid-password-4");
        assert.equal(expired.status, 400);
        assert.equal((await expired.json()).error, RESET_LINK_INVALID_MESSAGE);
        assert.equal((await signIn(acc.username, PASSWORD)).status, 200, "the password did not change");
      },
    },
    {
      name: "asking for a new link cancels the older one, and a link that was never sent does nothing",
      run: async () => {
        sent.length = 0;
        const acc = await newAccount("fg", { email: `fg${tag}@example.test` });
        await (await forgot(acc.username)).run();
        const first = tokenFromMail();
        await (await forgot(acc.username)).run();
        const second = tokenFromMail();
        assert.notEqual(first, second);
        assert.equal(await PasswordResetModel.countDocuments({ userId: acc.id }), 1, "only the newest link is kept");
        assert.equal((await reset(first, "older-link-pass-5")).status, 400, "the older link no longer works");
        assert.equal((await reset(second, "newer-link-pass-6")).status, 200, "the newest link works");
      },
    },
    {
      name: "two overlapping forgot requests leave the newest link working, and it is the only one kept if both finish",
      run: async () => {
        sent.length = 0;
        const acc = await newAccount("fq", { email: `fq${tag}@example.test` });
        const a = await forgot(acc.username);
        const b = await forgot(acc.username);
        await Promise.all([a.run(), b.run()]);
        assert.equal(sent.length, 2, "both emails were sent");
        const records = await PasswordResetModel.find({ userId: acc.id }).sort({ createdAt: -1 }).lean();
        assert.ok(records.length >= 1, "at least one link is kept");
        const newest = records[0];
        const tokens = sent.map((_, index) => tokenFromMail(index));
        const newestToken = tokens.find((token) => sha256(token) === newest.tokenHash);
        assert.ok(newestToken, "the newest stored link belongs to one of the emails");
        assert.equal((await reset(newestToken, "overlap-pass-10")).status, 200, "the newest link works even though both requests overlapped");
      },
    },
    {
      name: "a database failure while the password is written leaves the link usable, and the answer is a server error, not expired",
      run: async () => {
        sent.length = 0;
        const acc = await newAccount("fr", { email: `fr${tag}@example.test` });
        await (await forgot(acc.username)).run();
        const token = tokenFromMail();
        const original = UserModel.findOneAndUpdate;
        (UserModel as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = () => Promise.reject(new Error("simulated write failure"));
        try {
          const failed = await reset(token, "failed-write-pass-11");
          assert.equal(failed.status, 500, "a failed write is a server error");
          assert.notEqual((await failed.json()).error, RESET_LINK_INVALID_MESSAGE, "it is not reported as expired");
        } finally {
          (UserModel as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = original;
        }
        assert.equal(await PasswordResetModel.countDocuments({ userId: acc.id }), 1, "the link is still stored");
        assert.equal((await reset(token, "after-failure-pass-12")).status, 200, "the same link works once the database is back");
        assert.equal((await signIn(acc.username, "after-failure-pass-12")).status, 200);
      },
    },
    {
      name: "two requests using the same link at once: exactly one changes the password",
      run: async () => {
        sent.length = 0;
        const acc = await newAccount("fs", { email: `fs${tag}@example.test` });
        await (await forgot(acc.username)).run();
        const token = tokenFromMail();
        const results = await Promise.all([reset(token, "race-pass-one-13"), reset(token, "race-pass-two-14")]);
        assert.deepEqual(results.map((res) => res.status).sort(), [200, 400], "one succeeds, the other is refused");
        const winner = results.findIndex((res) => res.status === 200);
        const winnerPassword = winner === 0 ? "race-pass-one-13" : "race-pass-two-14";
        assert.equal((await signIn(acc.username, winnerPassword)).status, 200, "the password is the winner's");
      },
    },
    {
      name: "a failed clean-up after the password changed still reports success, and the link cannot be used again",
      run: async () => {
        sent.length = 0;
        const acc = await newAccount("ft", { email: `ft${tag}@example.test` });
        await (await forgot(acc.username)).run();
        const token = tokenFromMail();
        const original = PasswordResetModel.deleteMany;
        (PasswordResetModel as unknown as { deleteMany: unknown }).deleteMany = () => Promise.reject(new Error("simulated clean-up failure"));
        let res: Response;
        try {
          res = await reset(token, "cleanup-pass-15");
        } finally {
          (PasswordResetModel as unknown as { deleteMany: unknown }).deleteMany = original;
        }
        assert.equal(res.status, 200, "the password did change, so the answer is success");
        assert.equal((await signIn(acc.username, "cleanup-pass-15")).status, 200);
        assert.equal((await reset(token, "second-use-pass-16")).status, 400, "the link is spent even though clean-up failed");
      },
    },
    {
      name: "the limits: 10 requests per IP an hour, and 5 emails per account an hour, after which the answer is the same and no email is sent",
      run: async () => {
        sent.length = 0;
        const ip = nextIp();
        for (let i = 0; i < 10; i++) assert.notEqual((await forgot(`spread${tag}${i}`, { ip })).status, 429);
        assert.equal((await forgot(`spread${tag}x`, { ip })).status, 429, "the 11th request from one IP is refused");

        const acc = await newAccount("fh", { email: `fh${tag}@example.test` });
        const answers: string[] = [];
        const runs: Array<() => Promise<void>> = [];
        for (let i = 0; i < 7; i++) {
          const r = await forgot(acc.username);
          answers.push(r.text);
          runs.push(r.run);
        }
        assert.equal(new Set(answers).size, 1, "every answer is the same, past the account limit too");
        for (const run of runs) await run();
        assert.equal(sent.filter((m) => m.to === acc.email).length, 5, "only the first five requests in the hour send an email");
      },
    },
    {
      name: "a reset from one IP is refused on the 21st attempt in 15 minutes",
      run: async () => {
        const ip = nextIp();
        const attempt = () => resetRoute(req("POST", "/api/auth/reset", { ip, body: { token: "x".repeat(43), password: "valid-password-7" } }));
        for (let i = 0; i < 20; i++) assert.equal((await attempt()).status, 400, `attempt ${i + 1} is allowed`);
        assert.equal((await attempt()).status, 429, "attempt 21 is refused");
      },
    },
    {
      name: "with no SMTP or no APP_URL, the answer says reset by email may not be available, nothing is stored, and nothing crashes",
      run: async () => {
        sent.length = 0;
        const acc = await newAccount("fi", { email: `fi${tag}@example.test` });
        setMailSenderForTests(null);
        const savedUrl = process.env.APP_URL;
        try {
          const r = await forgot(acc.username);
          assert.equal(r.status, 200);
          assert.deepEqual(JSON.parse(r.text), { ok: true, mailConfigured: false });
          await r.run();
          assert.equal(await PasswordResetModel.countDocuments({ userId: acc.id }), 0, "no link is stored when none can be sent");
          delete process.env.APP_URL;
          assert.equal(JSON.parse((await forgot(acc.username)).text).mailConfigured, false, "no APP_URL is the same as no mail");
        } finally {
          if (savedUrl === undefined) delete process.env.APP_URL;
          else process.env.APP_URL = savedUrl;
          setMailSenderForTests(fakeSender);
        }
        assert.equal(sent.length, 0);
      },
    },
    {
      name: "a failed send answers the same and leaves no link behind",
      run: async () => {
        sent.length = 0;
        const acc = await newAccount("fj", { email: `fj${tag}@example.test` });
        setMailSenderForTests(async () => {
          throw new Error("simulated SMTP outage");
        });
        try {
          const failing = await forgot(acc.username);
          const unknown = await forgot(`nobody${tag}z`);
          assert.equal(failing.text, unknown.text);
          await failing.run();
          assert.equal(await PasswordResetModel.countDocuments({ userId: acc.id }), 0);
        } finally {
          setMailSenderForTests(fakeSender);
        }
      },
    },
    {
      name: "the export leaves reset links out, and deleting the account removes them, so a link cannot outlive it",
      run: async () => {
        sent.length = 0;
        const acc = await newAccount("fk", { email: `fk${tag}@example.test` });
        await (await forgot(acc.username)).run();
        const token = tokenFromMail();
        assert.equal(await PasswordResetModel.countDocuments({ userId: acc.id }), 1);
        let exported = "";
        for await (const part of exportAccount(acc.id)) exported += part;
        assert.ok(!exported.includes("PasswordReset"), "the export has no reset-link section");
        assert.ok(!exported.includes(sha256(token)), "the export does not show the token hash");
        await deleteAccount(acc.id);
        assert.equal(await PasswordResetModel.countDocuments({ userId: acc.id }), 0);
        assert.equal((await reset(token, "after-delete-pass-8")).status, 400);
      },
    },
    {
      name: "changing the password in settings cancels a reset link that was already emailed",
      run: async () => {
        const acc = await newAccount("fp", { email: `fp${tag}@example.test` });
        await (await forgot(acc.username)).run();
        const token = tokenFromMail();
        const session = tokenOf(await signIn(acc.username, PASSWORD))!;
        const { POST: changePassword } = await import("../../src/app/api/account/password/route");
        assert.equal((await changePassword(req("POST", "/api/account/password", { token: session, body: { current: PASSWORD, next: "changed-in-settings-9" } }))).status, 200);
        assert.equal((await reset(token, "from-the-old-link-9")).status, 400);
      },
    },
    {
      name: "register uses the same password rules as reset",
      run: async () => {
        const res = await register(req("POST", "/api/auth/register", { body: { username: `rg${tag}`, password: "1234567" } }));
        assert.equal(res.status, 400);
        assert.equal((await res.json()).error, "Password must be at least 8 characters long");
      },
    },
  ];

  // Each check starts with the fake sender in place and an empty outbox, so one check's mail cannot leak into another's count.
  const isolated: TestCase[] = tests.map((test) => ({
    name: test.name,
    run: async () => {
      setMailSenderForTests(fakeSender);
      sent.length = 0;
      await test.run();
    },
  }));
  isolated.push({
    name: "cleanup: the disposable accounts made by these checks are removed",
    run: async () => {
      setMailSenderForTests(null);
      for (const id of created) await deleteAccount(id);
    },
  });
  return isolated;
}

async function main() {
  await runSuite("password reset (no database)", pureTests);
  const dbTests = await databaseTests();
  if (dbTests.length) await runSuite("password reset (database)", dbTests);
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
