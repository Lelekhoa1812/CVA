/** Shared by the tracker feature tests: a disposable MongoDB on this machine, two people, no AI and no internet. */
import { createRequire } from "node:module";
import mongoose from "mongoose";
import { NextRequest } from "next/server";

export type Who = { id: string; token: string };
export type Page = { status?: number; body: string };

export async function setup(dbName: string) {
  const uri = process.env.TEST_MONGO_URI || "";
  if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri)) { console.error("Set TEST_MONGO_URI to a disposable MongoDB on this machine."); process.exit(1); }
  process.env.MONGO_URI = uri;
  process.env.JWT_SECRET ||= "test-only-secret-0123456789-0123456789";
  // The tests run in plain Node, so any key here was exported by the shell. None may be used.
  for (const name of Object.keys(process.env)) if (/_(API_KEYS?|TOKEN)(_\d+)?$/.test(name)) delete process.env[name];
  // The app always opens the database named in db.ts, so the tests hand it a connection to their own.
  (global as unknown as { mongoose: unknown }).mongoose = { conn: null, promise: mongoose.connect(uri, { dbName }) };

  const require = createRequire(__filename);
  const later: Array<() => unknown> = [];
  Object.defineProperty(require("next/server"), "after", { value: (task: () => unknown) => later.push(task), configurable: true, writable: true });
  const pages = new Map<string, Page>();
  const asked: string[] = [];
  (require("node:dns/promises") as { lookup: unknown }).lookup = async () => [{ address: "93.184.215.14", family: 4 }];
  // The guarded transport does not use global fetch. This opts the fetch helper back into it, so the pages below are what it reads.
  process.env.CVA_ALLOW_PRIVATE_FETCH = "1";
  global.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url);
    const page = pages.get(url) || { status: 404, body: "" };
    const response = new Response(page.body, { status: page.status || 200, headers: { "content-type": "text/html" } });
    Object.defineProperty(response, "url", { value: url });
    return response;
  }) as typeof fetch;

  const { connectToDatabase } = await import("../../src/lib/db");
  await connectToDatabase();
  if (mongoose.connection.db?.databaseName !== dbName) throw new Error("Wrong database.");
  await mongoose.connection.db.dropDatabase();
  const { signAuthToken } = await import("../../src/lib/auth");
  const { UserModel } = await import("../../src/lib/models/User");
  const person = async (name: string, profile: Record<string, unknown> = {}): Promise<Who> => {
    const user = await UserModel.create({ username: name, passwordHash: "x", profile: { name, ...profile } });
    return { id: String(user._id), token: signAuthToken({ userId: String(user._id), username: name, version: 0 }) };
  };
  const call = async (handler: (req: NextRequest, context: never) => Promise<Response>, who: Who | null, options: { body?: unknown; id?: string; query?: string; method?: string } = {}) => {
    const { body, id = "", query = "" } = options;
    const req = new NextRequest(`http://localhost/api/x${query}`, { method: options.method || (body === undefined ? "GET" : "POST"), headers: who ? { cookie: `auth_token=${who.token}` } : {}, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const res = await handler(req, { params: Promise.resolve({ id }) } as never);
    const raw = await res.text();
    let json: any = {}; // eslint-disable-line @typescript-eslint/no-explicit-any -- each test reads what it expects
    try { json = JSON.parse(raw); } catch { /* a calendar file */ }
    return { status: res.status, json, raw, headers: res.headers };
  };
  const finish = async () => { await mongoose.connection.db!.dropDatabase(); await mongoose.disconnect(); };
  return { person, call, pages, asked, later, finish, runLater: async () => { while (later.length) await later.shift()!(); } };
}

/** Runs each test, says which failed, and ends the process with the result. */
export async function runAll(tests: Array<[string, () => unknown]>, finish: () => Promise<unknown> = async () => undefined) {
  let failed = 0;
  for (const [name, test] of tests) {
    try { await test(); console.log(`ok   ${name}`); } catch (error) { failed += 1; console.error(`FAIL ${name}\n`, error instanceof Error ? error.message : error); }
  }
  await finish();
  console.log(`${tests.length - failed} of ${tests.length} passed`);
  process.exit(failed ? 1 : 0);
}
