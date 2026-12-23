/** Shared by the cron, alert and interview suites: a disposable database on this machine, signed-in people and direct calls to route handlers. */
import { createRequire } from "node:module";
import mongoose from "mongoose";
import { NextRequest } from "next/server";

/** Work a route leaves for after its response. There is no web server here, so tests run it by hand. */
export const later: Array<() => unknown> = [];
Object.defineProperty(createRequire(__filename)("next/server"), "after", { value: (task: () => unknown) => later.push(task), configurable: true, writable: true });

export async function openDatabase(dbName: string) {
  const uri = process.env.TEST_MONGO_URI || "mongodb://127.0.0.1:27099/";
  if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri) || !dbName.startsWith("c_")) throw new Error("These tests only run against their own local database");
  process.env.MONGO_URI = uri;
  process.env.JWT_SECRET = "test-only-secret-0123456789-0123456789";
  const conn = await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5_000 });
  // connectToDatabase reuses this connection, so the app code never picks its own database.
  (globalThis as unknown as { mongoose: unknown }).mongoose = { conn, promise: Promise.resolve(conn) };
  await conn.connection.dropDatabase();
  return conn;
}

export async function person(name: string, profile: object = { name }) {
  const { UserModel } = await import("../../src/lib/models/User");
  const { signAuthToken } = await import("../../src/lib/auth");
  const user = await UserModel.create({ username: name, passwordHash: "x", profile });
  return { id: String(user._id), token: signAuthToken({ userId: String(user._id), username: name, version: 0 }) };
}

type Handler = (req: NextRequest, context: never) => Promise<Response>;
export async function call(handler: Handler, who: { token: string } | null, { body, id = "", headers = {}, method }: { body?: unknown; id?: string; headers?: Record<string, string>; method?: string } = {}) {
  const req = new NextRequest("http://localhost/api/x", { method: method || (body === undefined ? "GET" : "POST"), headers: { ...headers, ...(who ? { cookie: `auth_token=${who.token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const res = await handler(req, { params: Promise.resolve({ id }) } as never);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each test reads the fields it checks
  return { status: res.status, json: (await res.json()) as any };
}

export async function runSuite(suite: string, tests: Array<[string, () => Promise<void> | void]>) {
  for (const [name, run] of tests) {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) continue;
    try { await run(); console.log(`PASS ${suite}: ${name}`); } catch (error) { process.exitCode = 1; console.error(`FAIL ${suite}: ${name}`); console.error(error); }
  }
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
