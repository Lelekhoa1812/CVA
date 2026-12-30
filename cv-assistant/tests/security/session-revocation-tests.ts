// Signing out ends that one sign-in, not the person's other devices. Tokens issued before the change keep working until they expire.
// A database failure while checking a revoked session never lets a write through. Runs against a disposable MongoDB named by
// TEST_MONGO_URI (a local host) and skips with a message when it is not set.
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { NextRequest } from "next/server";
import { runSuite, type TestCase } from "./harness";
import { verifyAuthToken } from "../../src/lib/auth";

process.env.JWT_SECRET ||= "route-test-secret-not-real";
const LOCAL = /^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/;
const tag = Date.now().toString(36).slice(-6);
const ipBase = 10 + ((Date.now() >> 4) % 200);
let ipCount = 0;
const nextIp = () => {
  ipCount += 1;
  return `10.${ipBase}.${Math.floor(ipCount / 250)}.${ipCount % 250}`;
};

const req = (method: string, path: string, token?: string, body?: unknown) =>
  new NextRequest(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": nextIp(), ...(token ? { cookie: `auth_token=${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

function tokenFrom(res: Response): string | null {
  const match = /auth_token=([^;]+)/.exec(res.headers.get("set-cookie") || "");
  return match ? match[1] : null;
}

async function main() {
  const uri = process.env.TEST_MONGO_URI || "";
  if (!LOCAL.test(uri) || !LOCAL.test(process.env.MONGO_URI || uri)) {
    console.log("SKIP session revocation tests: set TEST_MONGO_URI and MONGO_URI to a disposable MongoDB on this machine to run them");
    return;
  }
  process.env.MONGO_URI = process.env.MONGO_URI || uri;

  const { connectToDatabase } = await import("../../src/lib/db");
  const { UserModel } = await import("../../src/lib/models/User");
  const { RevokedSessionModel } = await import("../../src/lib/models/RevokedSession");
  const { userOwnedModels, deleteAccount } = await import("../../src/lib/account/data");
  const { POST: register } = await import("../../src/app/api/auth/register/route");
  const { POST: login } = await import("../../src/app/api/auth/login/route");
  const { POST: logout } = await import("../../src/app/api/auth/logout/route");
  const { GET: account } = await import("../../src/app/api/account/route");
  const jobs = await import("../../src/app/api/jobs/route");
  const { DELETE: sessions } = await import("../../src/app/api/account/sessions/route");
  await connectToDatabase();
  await UserModel.init();
  await RevokedSessionModel.init();

  let n = 0;
  const newAccount = async (label: string) => {
    n += 1;
    const username = `${label}${tag}${n}`;
    const res = await register(req("POST", "/api/auth/register", undefined, { username, password: "session-password-1" }));
    assert.equal(res.status, 200, `register ${username}`);
    const user = await UserModel.findOne({ username }).lean();
    return { id: String(user!._id), username, token: tokenFrom(res)! };
  };
  const otherDevice = async (username: string) => {
    const res = await login(req("POST", "/api/auth/login", undefined, { username, password: "session-password-1" }));
    assert.equal(res.status, 200, "second sign-in");
    return tokenFrom(res)!;
  };
  const readsAs = async (token: string) => (await account(req("GET", "/api/account", token))).status;
  const writesAs = async (token: string) => (await jobs.POST(req("POST", "/api/jobs", token, { title: `T${tag}` }))).status;

  const tests: TestCase[] = [
    {
      name: "signing out ends that sign-in for reads and writes, and leaves the person's other device signed in",
      run: async () => {
        const me = await newAccount("rev");
        const laptop = await otherDevice(me.username);
        assert.equal(await readsAs(me.token), 200, "the first sign-in works before sign-out");
        assert.equal((await logout(req("POST", "/api/auth/logout", me.token))).status, 200);
        assert.equal(await readsAs(me.token), 401, "a copied token stops working on reads after sign-out");
        assert.equal(await writesAs(me.token), 401, "a copied token stops working on writes after sign-out");
        assert.equal(await readsAs(laptop), 200, "the other device stays signed in on reads");
        assert.notEqual(await writesAs(laptop), 401, "the other device stays signed in on writes");
      },
    },
    {
      name: "a sign-in from before this change keeps working until it expires, and signing out does not touch it",
      run: async () => {
        const old = await newAccount("old");
        const legacy = jwt.sign({ userId: old.id, username: old.username, version: 0 }, process.env.JWT_SECRET!, { expiresIn: "7d", algorithm: "HS256" });
        assert.equal(verifyAuthToken(legacy)?.jti, undefined, "a token without an id is what an older sign-in looks like");
        assert.equal(await readsAs(legacy), 200);
        assert.notEqual(await writesAs(legacy), 401);
        assert.equal((await logout(req("POST", "/api/auth/logout", legacy))).status, 200);
        assert.equal(await readsAs(legacy), 200, "until it expires, an older sign-in is not revoked by sign-out");
        assert.equal(await RevokedSessionModel.countDocuments({ userId: old.id }), 0, "no revocation is recorded for an id-less token");
      },
    },
    {
      name: "a sign-out made on another server stops a session at once for writes, even when this server has cached it as valid",
      run: async () => {
        const far = await newAccount("far");
        assert.equal(await readsAs(far.token), 200, "this server caches the session as valid");
        await RevokedSessionModel.create({ jti: verifyAuthToken(far.token)!.jti, userId: far.id, expiresAt: new Date(Date.now() + 86_400_000) });
        assert.equal(await writesAs(far.token), 401, "the write checks the database, not the cache");
      },
    },
    {
      name: "a database failure while checking the session refuses writes and reads; nothing is accepted or saved",
      run: async () => {
        const down = await newAccount("down");
        const original = RevokedSessionModel.exists;
        (RevokedSessionModel as unknown as { exists: unknown }).exists = async () => { throw new Error("simulated outage"); };
        try {
          const status = await writesAs(down.token);
          assert.ok(status >= 500, `a write with the check failing returned ${status}`);
          assert.equal(await RevokedSessionModel.countDocuments({ userId: down.id }), 0);
          assert.ok((await readsAs(down.token)) >= 500, "a read with the check failing is not accepted either");
        } finally {
          (RevokedSessionModel as unknown as { exists: unknown }).exists = original;
        }
        const back = await writesAs(down.token);
        assert.ok(back !== 401 && back < 500, `the session works again once the database answers (status ${back})`);
      },
    },
    {
      name: "a sign-out that cannot be recorded is reported, and the session stays open rather than appearing closed",
      run: async () => {
        const stuck = await newAccount("stuck");
        const original = RevokedSessionModel.updateOne;
        (RevokedSessionModel as unknown as { updateOne: unknown }).updateOne = async () => { throw new Error("simulated outage"); };
        try {
          const res = await logout(req("POST", "/api/auth/logout", stuck.token));
          assert.equal(res.status, 500);
          assert.equal(tokenFrom(res), null, "the cookie is not cleared when sign-out did not happen");
        } finally {
          (RevokedSessionModel as unknown as { updateOne: unknown }).updateOne = original;
        }
        assert.equal(await readsAs(stuck.token), 200);
      },
    },
    {
      name: "a revoked session records its token's own expiry, and the record removes itself at that time",
      run: async () => {
        const timed = await newAccount("timed");
        const payload = verifyAuthToken(timed.token)!;
        assert.equal((await logout(req("POST", "/api/auth/logout", timed.token))).status, 200);
        const record = await RevokedSessionModel.findOne({ jti: payload.jti }).lean();
        assert.ok(record, "the revocation is stored");
        assert.equal(new Date(record!.expiresAt).getTime(), (payload.expiresAt ?? 0) * 1000);
        const ttl = RevokedSessionModel.schema.indexes().find(([fields]) => fields.expiresAt === 1);
        assert.equal(ttl?.[1]?.expireAfterSeconds, 0, "an expiry index removes the record once the token has expired");
      },
    },
    {
      name: "deleting an account removes its revoked sessions, because the model is covered by export and deletion",
      run: async () => {
        const gone = await newAccount("gone");
        assert.equal((await logout(req("POST", "/api/auth/logout", gone.token))).status, 200);
        assert.ok(userOwnedModels().some((model) => model.modelName === "RevokedSession"), "RevokedSession is an account-owned model");
        assert.equal(await RevokedSessionModel.countDocuments({ userId: gone.id }), 1);
        await deleteAccount(gone.id);
        assert.equal(await RevokedSessionModel.countDocuments({ userId: gone.id }), 0);
      },
    },
    {
      name: "signing out other devices when the account is deleted in the middle of the request is refused, with no new cookie",
      run: async () => {
        const gone = await newAccount("ghost");
        // The session check passed, then the account was deleted before the version was bumped.
        const update = UserModel.findByIdAndUpdate.bind(UserModel);
        (UserModel as unknown as { findByIdAndUpdate: unknown }).findByIdAndUpdate = async () => null;
        let res: Response;
        try {
          res = await sessions(req("DELETE", "/api/account/sessions", gone.token));
        } finally {
          (UserModel as unknown as { findByIdAndUpdate: unknown }).findByIdAndUpdate = update;
        }
        assert.equal(res.status, 401);
        assert.equal(res.headers.get("set-cookie"), null, "no cookie is set for an account that no longer exists");
      },
    },
  ];

  await runSuite("session revocation", tests);
  await (await import("mongoose")).default.disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
