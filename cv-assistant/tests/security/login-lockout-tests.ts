// Sign-in throttling. Only failed sign-ins count. The tight limit is per username and address; the ceiling is per username from any
// address. Runs against a disposable MongoDB named by TEST_MONGO_URI (a local host) and skips with a message when it is not set.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { NextRequest } from "next/server";
import { runSuite, type TestCase } from "./harness";

process.env.JWT_SECRET ||= "route-test-secret-not-real";
const LOCAL = /^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/;
const PASSWORD = "owner-password-1";
const tag = Date.now().toString(36).slice(-6);
// Rate-limit counts are kept in the database between runs, so each run takes its own block of addresses and usernames.
const ipBlock = randomBytes(2);
let ipCount = 0;
const nextIp = () => {
  ipCount += 1;
  return `100.${ipBlock[0]}.${ipBlock[1]}.${ipCount}`;
};

const login = (username: string, password: string, ip: string) =>
  new NextRequest("http://localhost/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: JSON.stringify({ username, password }),
  });

async function main() {
  const uri = process.env.TEST_MONGO_URI || "";
  if (!LOCAL.test(uri) || !LOCAL.test(process.env.MONGO_URI || uri)) {
    console.log("SKIP login lockout tests: set TEST_MONGO_URI and MONGO_URI to a disposable MongoDB on this machine to run them");
    return;
  }
  process.env.MONGO_URI = process.env.MONGO_URI || uri;

  const { connectToDatabase } = await import("../../src/lib/db");
  const { UserModel } = await import("../../src/lib/models/User");
  const { POST: register } = await import("../../src/app/api/auth/register/route");
  const { POST: signIn } = await import("../../src/app/api/auth/login/route");
  await connectToDatabase();
  await UserModel.init();

  const owner = `owner${tag}`;
  const reg = await register(new NextRequest("http://localhost/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": nextIp() },
    body: JSON.stringify({ username: owner, password: PASSWORD }),
  }));
  assert.equal(reg.status, 200, "owner account registered");

  const tests: TestCase[] = [
    {
      name: "ten wrong passwords from one address lock that address out for the username, even with the right password",
      run: async () => {
        const attacker = nextIp();
        for (let i = 0; i < 10; i++) assert.equal((await signIn(login(owner, "guess-" + i, attacker))).status, 401, `wrong attempt ${i + 1}`);
        assert.equal((await signIn(login(owner, "guess-11", attacker))).status, 429, "the eleventh failed attempt is refused");
        assert.equal((await signIn(login(owner, PASSWORD, attacker))).status, 429, "the right password from the same address is refused");
      },
    },
    {
      name: "the owner's correct password from another address still signs in while the attacker is locked out",
      run: async () => {
        const attacker = nextIp();
        for (let i = 0; i < 10; i++) await signIn(login(owner, "guess-" + i, attacker));
        assert.equal((await signIn(login(owner, "guess-x", attacker))).status, 429);
        const ownerAddress = nextIp();
        const res = await signIn(login(owner, PASSWORD, ownerAddress));
        assert.equal(res.status, 200, "a correct password from another address works");
        assert.match(res.headers.get("set-cookie") || "", /auth_token=/);
      },
    },
    {
      name: "successful sign-ins are not counted as failures",
      run: async () => {
        const address = nextIp();
        for (let i = 0; i < 9; i++) assert.equal((await signIn(login(owner, PASSWORD, address))).status, 200, `sign-in ${i + 1}`);
        for (let i = 0; i < 10; i++) assert.equal((await signIn(login(owner, "guess-" + i, address))).status, 401, `wrong attempt ${i + 1} is still allowed`);
        assert.equal((await signIn(login(owner, "guess-11", address))).status, 429, "only the failures count toward the limit");
      },
    },
    {
      name: "a username ceiling of 100 failures from many addresses holds the name for 15 minutes; other usernames are unaffected",
      run: async () => {
        const target = `target${tag}`;
        const reg2 = await register(new NextRequest("http://localhost/api/auth/register", {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": nextIp() },
          body: JSON.stringify({ username: target, password: PASSWORD }),
        }));
        assert.equal(reg2.status, 200);
        for (let i = 0; i < 100; i++) assert.equal((await signIn(login(target, "guess-" + i, nextIp()))).status, 401, `distributed attempt ${i + 1}`);
        assert.equal((await signIn(login(target, PASSWORD, nextIp()))).status, 429, "the name is held from every address");
        assert.equal((await signIn(login(owner, PASSWORD, nextIp()))).status, 200, "another account is unaffected");
      },
    },
  ];

  await runSuite("login lockout (database)", tests);
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
