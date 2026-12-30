// Rate limits shared through MongoDB. The memory-only tests always run; the database tests run against a disposable MongoDB
// named by TEST_MONGO_URI (a local host, database name starting with cva_test) and skip with a message when it is not set.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { runSuite, type TestCase } from "./harness";
import { clearRateLimitMemory, modelRateLimit, rateLimit, rateLimitInMemory, resetRateLimits } from "../../src/lib/rate-limit";
import { RateLimitModel } from "../../src/lib/models/RateLimit";

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

// Runs a check with no MONGO_URI, so the limiter has no database and must use its in-memory window.
async function withoutDatabase<T>(work: () => Promise<T>): Promise<T> {
  const saved = process.env.MONGO_URI;
  delete process.env.MONGO_URI;
  try {
    return await work();
  } finally {
    if (saved !== undefined) process.env.MONGO_URI = saved;
  }
}

const memoryTests: TestCase[] = [
  {
    name: "without a database the limit holds in memory and resets when the window ends",
    run: () =>
      withoutDatabase(async () => {
        await resetRateLimits();
        for (let i = 0; i < 3; i++) assert.equal((await rateLimit("mem-window", 3, 1000, 1000)).allowed, true);
        const blocked = await rateLimit("mem-window", 3, 1000, 1500);
        assert.equal(blocked.allowed, false);
        assert.ok(blocked.retryAfterSeconds >= 1);
        assert.equal((await rateLimit("mem-window", 3, 1000, 2100)).allowed, true, "a new window starts after expiry");
        assert.equal((await rateLimit("mem-other", 3, 1000, 1500)).allowed, true, "keys are independent");
      }),
  },
  {
    name: "without a database the call returns at once rather than waiting on a connection",
    run: () =>
      withoutDatabase(async () => {
        const started = Date.now();
        const result = await rateLimit("mem-fast", 5, 60_000);
        assert.equal(result.allowed, true);
        assert.ok(Date.now() - started < 500, `took ${Date.now() - started} ms`);
      }),
  },
  {
    name: "modelRateLimit answers 429 with Retry-After once the bucket is full",
    run: () =>
      withoutDatabase(async () => {
        await resetRateLimits();
        assert.equal(await modelRateLimit("user-1", "shared-test", 2), null);
        assert.equal(await modelRateLimit("user-1", "shared-test", 2), null);
        const limited = await modelRateLimit("user-1", "shared-test", 2);
        assert.ok(limited);
        assert.equal(limited.status, 429);
        assert.ok(Number(limited.headers.get("Retry-After")) >= 1);
      }),
  },
  {
    name: "a database that never answers falls back to the instance count in about 2 seconds",
    run: async () => {
      const savedState = global.mongoose;
      const savedUri = process.env.MONGO_URI;
      const savedUpdate = RateLimitModel.findOneAndUpdate;
      process.env.MONGO_URI = "mongodb://127.0.0.1:1/never";
      // Pretend a connection exists so the limiter tries the database; the update call then hangs.
      global.mongoose = { conn: {} as never, promise: null };
      (RateLimitModel as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = () => new Promise(() => {});
      try {
        const started = Date.now();
        const result = await rateLimit("hung-db", 1, 60_000);
        const elapsed = Date.now() - started;
        assert.equal(result.allowed, true, "the request is still answered, counted in memory");
        assert.ok(elapsed >= 1900 && elapsed < 3500, `took ${elapsed} ms`);
      } finally {
        (RateLimitModel as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = savedUpdate;
        global.mongoose = savedState;
        if (savedUri === undefined) delete process.env.MONGO_URI;
        else process.env.MONGO_URI = savedUri;
        clearRateLimitMemory();
      }
    },
  },
  {
    name: "a database error falls back to the instance count and still blocks",
    run: async () => {
      const savedState = global.mongoose;
      const savedUri = process.env.MONGO_URI;
      const savedUpdate = RateLimitModel.findOneAndUpdate;
      process.env.MONGO_URI = "mongodb://127.0.0.1:1/never";
      global.mongoose = { conn: {} as never, promise: null };
      (RateLimitModel as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = () => Promise.reject(new Error("connection refused"));
      try {
        assert.equal((await rateLimit("db-error", 2, 60_000)).allowed, true);
        assert.equal((await rateLimit("db-error", 2, 60_000)).allowed, true);
        assert.equal((await rateLimit("db-error", 2, 60_000)).allowed, false, "never allow unlimited");
      } finally {
        (RateLimitModel as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = savedUpdate;
        global.mongoose = savedState;
        if (savedUri === undefined) delete process.env.MONGO_URI;
        else process.env.MONGO_URI = savedUri;
        clearRateLimitMemory();
      }
    },
  },
  {
    name: "the in-memory window keeps its original rules",
    run: () => {
      clearRateLimitMemory();
      assert.equal(rateLimitInMemory("pure", 1, 1000, 0).allowed, true);
      assert.equal(rateLimitInMemory("pure", 1, 1000, 10).allowed, false);
      assert.equal(rateLimitInMemory("pure", 1, 1000, 1000).allowed, true);
    },
  },
];

async function databaseTests(): Promise<TestCase[]> {
  return [
    {
      name: "two instances share one limit: a second instance with an empty memory map keeps counting",
      run: async () => {
        await resetRateLimits();
        const key = "login:user:shared";
        assert.equal((await rateLimit(key, 3, 60_000)).allowed, true);
        assert.equal((await rateLimit(key, 3, 60_000)).allowed, true);
        clearRateLimitMemory(); // what a fresh serverless instance starts with
        const third = await rateLimit(key, 3, 60_000);
        assert.equal(third.allowed, true);
        assert.equal(third.remaining, 0);
        const fourth = await rateLimit(key, 3, 60_000);
        assert.equal(fourth.allowed, false);
        assert.ok(fourth.retryAfterSeconds >= 1);
        const stored = await RateLimitModel.findById(hash(key)).lean();
        assert.equal(stored?.count, 4, "the count lives in MongoDB");
      },
    },
    {
      name: "keys are stored only as SHA-256 digests and the model has no userId",
      run: async () => {
        await resetRateLimits();
        const key = "login:ip:203.0.113.7";
        await rateLimit(key, 5, 60_000);
        const stored = await RateLimitModel.findById(hash(key)).lean();
        assert.ok(stored, "no document under the digest of the key");
        const docs = await RateLimitModel.collection.find({}).toArray();
        assert.ok(docs.every((doc) => /^[0-9a-f]{64}$/.test(String(doc._id))), "an _id is not a SHA-256 digest");
        assert.ok(!JSON.stringify(docs).includes("203.0.113.7"), "the raw key is stored");
        assert.equal(RateLimitModel.schema.path("userId"), undefined, "a userId would be exported and deleted with the account");
      },
    },
    {
      name: "an expired window starts a new count in the database",
      run: async () => {
        await resetRateLimits();
        const t0 = Date.now();
        assert.equal((await rateLimit("db-expiry", 1, 60_000, t0)).allowed, true);
        assert.equal((await rateLimit("db-expiry", 1, 60_000, t0 + 10)).allowed, false);
        assert.equal((await rateLimit("db-expiry", 1, 60_000, t0 + 60_001)).allowed, true);
      },
    },
    {
      name: "concurrent hits, including the first-insert race, are counted exactly",
      run: async () => {
        await resetRateLimits();
        const results = await Promise.all(Array.from({ length: 60 }, () => rateLimit("burst", 25, 60_000)));
        assert.equal(results.filter((result) => result.allowed).length, 25);
        const stored = await RateLimitModel.findById(hash("burst")).lean();
        assert.equal(stored?.count, 60, "every hit reached the database rather than falling back to memory");
      },
    },
    {
      name: "the collection has a TTL index on expiresAt",
      run: async () => {
        // The suite dropped the database after the model built its indexes, so build them again as a fresh instance would.
        await RateLimitModel.createIndexes();
        const indexes = await RateLimitModel.collection.indexes();
        assert.ok(indexes.some((index) => Object.keys(index.key).join() === "expiresAt" && index.expireAfterSeconds === 0), "no TTL index on expiresAt");
      },
    },
    {
      name: "resetRateLimits empties the collection and the memory map",
      run: async () => {
        await rateLimit("to-clear", 5, 60_000);
        await resetRateLimits();
        assert.equal(await RateLimitModel.countDocuments({}), 0);
        assert.equal((await rateLimit("to-clear", 5, 60_000)).remaining, 4);
      },
    },
  ];
}

async function main() {
  await runSuite("rate limits (memory)", memoryTests);

  const uri = process.env.TEST_MONGO_URI || "";
  if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri)) {
    console.log("SKIP rate-limit database tests: set TEST_MONGO_URI to a disposable MongoDB on this machine to run them");
    return;
  }
  const dbName = new URL(uri).pathname.replace(/^\//, "");
  if (!/^cva_test/.test(dbName)) throw new Error("TEST_MONGO_URI must name a database starting with cva_test; refusing to drop anything else.");

  // The app reads the database through db.ts; hand it a connection to the disposable database, as upload-parts-tests does.
  (global as unknown as { mongoose: unknown }).mongoose = { conn: null, promise: mongoose.connect(uri) };
  const { connectToDatabase } = await import("../../src/lib/db");
  await connectToDatabase();
  if (mongoose.connection.db?.databaseName !== dbName) throw new Error("Wrong database; refusing to drop it.");
  await mongoose.connection.db.dropDatabase();
  try {
    await runSuite("rate limits (MongoDB)", await databaseTests());
  } finally {
    await mongoose.connection.db?.dropDatabase();
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
