// Usernames that differ only by case. New accounts refuse one, and login matches the exact name first, then falls back to a
// case-insensitive match only when exactly one account matches. Runs against a disposable MongoDB named by TEST_MONGO_URI
// (a local host) and skips with a message when it is not set.
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { NextRequest } from "next/server";
import { runSuite, type TestCase } from "./harness";
import { verifyAuthToken } from "../../src/lib/auth";

process.env.JWT_SECRET ||= "route-test-secret-not-real";
const LOCAL = /^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/;
const tag = Date.now().toString(36).slice(-6);
const ipBase = 10 + (Date.now() % 200);
let ipCount = 0;
const nextIp = () => {
  ipCount += 1;
  return `10.${ipBase}.${Math.floor(ipCount / 250)}.${ipCount % 250}`;
};

const post = (path: string, body: unknown) =>
  new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": nextIp() },
    body: JSON.stringify(body),
  });

function tokenFrom(res: Response): string | null {
  const match = /auth_token=([^;]+)/.exec(res.headers.get("set-cookie") || "");
  return match ? match[1] : null;
}

async function main() {
  const uri = process.env.TEST_MONGO_URI || "";
  if (!LOCAL.test(uri) || !LOCAL.test(process.env.MONGO_URI || uri)) {
    console.log("SKIP username case tests: set TEST_MONGO_URI and MONGO_URI to a disposable MongoDB on this machine to run them");
    return;
  }
  process.env.MONGO_URI = process.env.MONGO_URI || uri;

  const { connectToDatabase } = await import("../../src/lib/db");
  const { UserModel } = await import("../../src/lib/models/User");
  const { POST: register } = await import("../../src/app/api/auth/register/route");
  const { POST: login } = await import("../../src/app/api/auth/login/route");
  await connectToDatabase();
  await UserModel.init();

  const legacy = async (username: string, password: string) =>
    String((await UserModel.create({ username, passwordHash: await bcrypt.hash(password, 4) }))._id);

  const signIn = async (username: string, password: string) => {
    const res = await login(post("/api/auth/login", { username, password }));
    return { status: res.status, body: await res.clone().json().catch(() => ({})) as Record<string, unknown>, token: tokenFrom(res) };
  };

  const tests: TestCase[] = [
    {
      name: "a new account is refused when its name differs from an existing one only by case",
      run: async () => {
        const name = `Alex${tag}`;
        assert.equal((await register(post("/api/auth/register", { username: name, password: "long-password-1" }))).status, 200);
        for (const variant of [name.toLowerCase(), name.toUpperCase()]) {
          const res = await register(post("/api/auth/register", { username: variant, password: "long-password-2" }));
          assert.equal(res.status, 409, `${variant} was accepted`);
        }
        assert.equal(await UserModel.countDocuments({ username: { $in: [name, name.toLowerCase(), name.toUpperCase()] } }), 1);
      },
    },
    {
      name: "login uses the exact name first, so two legacy accounts that differ only by case each keep their own sign-in",
      run: async () => {
        const low = `bob${tag}`;
        const up = `Bob${tag}`;
        const lowId = await legacy(low, "low-password-1");
        const upId = await legacy(up, "up-password-2");
        const asLow = await signIn(low, "low-password-1");
        assert.equal(asLow.status, 200);
        assert.equal(verifyAuthToken(asLow.token!)?.userId, lowId, "the lower-case name signs in to its own account");
        const asUp = await signIn(up, "up-password-2");
        assert.equal(asUp.status, 200);
        assert.equal(verifyAuthToken(asUp.token!)?.userId, upId, "the capitalised name signs in to its own account");
        const ambiguous = await signIn(up.toUpperCase(), "low-password-1");
        assert.equal(ambiguous.status, 401, "a case-only variant matching two accounts must not pick one");
        assert.equal(ambiguous.token, null);
      },
    },
    {
      name: "two sign-ups that differ only by case and are sent at the same instant: exactly one succeeds",
      run: async () => {
        for (let round = 0; round < 4; round += 1) {
          const name = `Race${tag}${round}`;
          const [first, second] = await Promise.all([
            register(post("/api/auth/register", { username: name, password: "race-password-1" })),
            register(post("/api/auth/register", { username: name.toLowerCase(), password: "race-password-2" })),
          ]);
          assert.deepEqual([first.status, second.status].sort(), [200, 409], `round ${round}: both case variants were accepted`);
          assert.equal(await UserModel.countDocuments({ username: { $in: [name, name.toLowerCase()] } }), 1, `round ${round}: two accounts exist`);
        }
      },
    },
    {
      name: "a failed sign-up releases its name, and deleting the account releases it too",
      run: async () => {
        const gwen = `Gwen${tag}`;
        const original = UserModel.create.bind(UserModel);
        (UserModel as unknown as { create: unknown }).create = async () => { throw new Error("simulated failure"); };
        try {
          assert.equal((await register(post("/api/auth/register", { username: gwen, password: "gwen-password-1" }))).status, 500);
        } finally {
          (UserModel as unknown as { create: unknown }).create = original;
        }
        const made = await register(post("/api/auth/register", { username: gwen.toLowerCase(), password: "gwen-password-1" }));
        assert.equal(made.status, 200, "the name is free again after a failed sign-up");
        const { deleteAccount } = await import("../../src/lib/account/data");
        const id = (await UserModel.findOne({ username: gwen.toLowerCase() }).lean())!._id;
        await deleteAccount(String(id));
        const again = await register(post("/api/auth/register", { username: gwen, password: "gwen-password-2" }));
        assert.equal(again.status, 200, "the name is free again after the account is deleted");
      },
    },
    {
      name: "an existing account blocks case variants even though it has no claim on its name",
      run: async () => {
        const hugo = `Hugo${tag}`;
        await legacy(hugo, "hugo-password-1");
        const res = await register(post("/api/auth/register", { username: hugo.toUpperCase(), password: "hugo-password-2" }));
        assert.equal(res.status, 409);
      },
    },
    {
      name: "a name that differs only by case from a single account signs in to that account, and returns the stored name",
      run: async () => {
        const carl = `Carl${tag}`;
        const carlId = await legacy(carl, "carl-password-1");
        const res = await signIn(carl.toLowerCase(), "carl-password-1");
        assert.equal(res.status, 200);
        assert.equal(verifyAuthToken(res.token!)?.userId, carlId);
        assert.equal(res.body.username, carl, "the stored name comes back, so drafts follow the account rather than the typed case");
      },
    },
    {
      name: "a registered account signs in with any case and returns its stored name",
      run: async () => {
        const dana = `Dana${tag}`;
        assert.equal((await register(post("/api/auth/register", { username: dana, password: "dana-password-1" }))).status, 200);
        const res = await signIn(dana.toLowerCase(), "dana-password-1");
        assert.equal(res.status, 200);
        assert.equal(res.body.username, dana);
      },
    },
    {
      name: "a name is never read as a pattern, so wildcards do not match another account",
      run: async () => {
        const erin = `Erin${tag}`;
        await legacy(erin, "erin-password-1");
        for (const pattern of [".*", `E.in${tag}`, `E.*${tag}`, `^${erin}$`]) {
          const res = await signIn(pattern, "erin-password-1");
          assert.equal(res.status, 401, `${pattern} matched an account`);
        }
      },
    },
  ];

  await runSuite("username case", tests);
  await (await import("mongoose")).default.disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
