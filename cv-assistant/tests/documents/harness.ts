import mongoose from "mongoose";

type Test = { name: string; run: () => void | Promise<void> };
export async function runSuite(suite: string, tests: Test[]): Promise<void> {
  const only = process.env.ONLY;
  let failed = 0;
  for (const test of tests.filter((item) => !only || item.name.includes(only))) {
    const started = Date.now();
    try { await test.run(); console.log(`PASS ${suite}: ${test.name} (${Date.now() - started} ms)`); } catch (error) { failed += 1; console.error(`FAIL ${suite}: ${test.name}`); console.error(error); }
  }
  if (failed) { console.error(`${failed} failed`); process.exitCode = 1; }
}

/** Only ever a database on this machine. The name is our own, so other suites on the same server are not touched. */
export async function connectTestDatabase(): Promise<void> {
  const uri = process.env.DOCUMENTS_TEST_MONGO_URI || "mongodb://127.0.0.1:27099";
  if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri)) throw new Error("Document tests only run against a local database");
  process.env.MONGO_URI = uri;
  const connection = await mongoose.connect(uri, { dbName: process.env.DOCUMENTS_TEST_DB || "cva_documents_test", serverSelectionTimeoutMS: 5_000 });
  (globalThis as unknown as { mongoose: unknown }).mongoose = { conn: connection, promise: Promise.resolve(connection) };
}
