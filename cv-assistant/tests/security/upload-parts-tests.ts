// Split CV uploads against a disposable MongoDB on this machine (TEST_MONGO_URI). No model is called: a joined file is sent to the
// DOCX parser with bytes that are not a DOCX, so the join is proven by the parser being reached, and it fails before any model.
// Skips with a message when TEST_MONGO_URI is not set, so `npm run test:security` still runs without a database.
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { runSuite, type TestCase } from "./harness";

const uri = process.env.TEST_MONGO_URI || "";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri)) {
  console.log("SKIP upload-parts-tests: set TEST_MONGO_URI to a disposable MongoDB on this machine to run them");
  process.exit(0);
}

const DB_NAME = "cva_test_parts";
process.env.JWT_SECRET ||= "upload-parts-test-secret-not-real";
// The app opens the database named in db.ts; the tests hand it a connection to their own disposable database instead.
(global as unknown as { mongoose: unknown }).mongoose = { conn: null, promise: mongoose.connect(uri, { dbName: DB_NAME }) };

type Who = { id: string; cookie: string };

function bytesOf(size: number, seed = 0): Buffer {
  const out = Buffer.alloc(size);
  for (let i = 0; i < size; i += 1) out[i] = (i * 7 + seed) % 256;
  return out;
}

const UPLOAD = "6f1d2c3a-1111-4aaa-8bbb-222233334444";
const OTHER_UPLOAD = "6f1d2c3a-2222-4aaa-8bbb-222233334444";

async function main() {
  const { connectToDatabase } = await import("../../src/lib/db");
  await connectToDatabase();
  if (mongoose.connection.db?.databaseName !== DB_NAME) throw new Error("Wrong database; refusing to drop it.");
  await mongoose.connection.db.dropDatabase();

  const { signAuthToken } = await import("../../src/lib/auth");
  const { UserModel } = await import("../../src/lib/models/User");
  const { UploadPartModel } = await import("../../src/lib/models/UploadPart");
  const partsRoute = await import("../../src/app/api/ocr/parts/route");
  const ocrRoute = await import("../../src/app/api/ocr/route");
  const { PART_BYTES, MAX_IMPORT_FILE_BYTES, storeUploadPart, takeUploadParts } = await import("../../src/lib/upload-parts");
  const { resetRateLimits } = await import("../../src/lib/rate-limit");

  let people = 0;
  const person = async (): Promise<Who> => {
    people += 1;
    const name = `parts-user-${people}-${Date.now()}`;
    const user = await UserModel.create({ username: name, passwordHash: "x" });
    const id = String(user._id);
    return { id, cookie: `auth_token=${signAuthToken({ userId: id, username: name, version: 0 })}` };
  };
  const sendPart = async (who: Who | null, uploadId: string, index: number, total: number, bytes: Buffer) => {
    const query = new URLSearchParams({ uploadId, index: String(index), total: String(total) });
    const req = new NextRequest(`http://localhost/api/ocr/parts?${query}`, {
      method: "POST",
      headers: who ? { cookie: who.cookie, "content-type": "application/octet-stream" } : { "content-type": "application/octet-stream" },
      body: new Uint8Array(bytes),
    });
    const res = await partsRoute.POST(req);
    return { status: res.status, json: await res.json() };
  };
  const join = async (who: Who, body: Record<string, unknown>) => {
    const req = new NextRequest("http://localhost/api/ocr", {
      method: "POST",
      headers: { cookie: who.cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const res = await ocrRoute.POST(req);
    return { status: res.status, json: await res.json() };
  };
  const partCount = (userId: string, uploadId?: string) => UploadPartModel.countDocuments(uploadId ? { userId, uploadId } : { userId });

  const tests: TestCase[] = [
    {
      name: "joined parts give back the exact bytes in order, and the parts are removed",
      run: async () => {
        await resetRateLimits();
        const who = await person();
        const first = bytesOf(PART_BYTES, 1);
        const second = bytesOf(1000, 2);
        await storeUploadPart(who.id, { uploadId: UPLOAD, index: 1, total: 2 }, second);
        await storeUploadPart(who.id, { uploadId: UPLOAD, index: 0, total: 2 }, first);
        const joined = await takeUploadParts(who.id, UPLOAD);
        assert.equal(joined.ok, true);
        if (!joined.ok) return;
        assert.ok(joined.data.equals(Buffer.concat([first, second])), "the joined bytes differ from the parts in order");
        assert.equal(await partCount(who.id, UPLOAD), 0, "parts are still stored after a join");
      },
    },
    {
      name: "POST /api/ocr joins the parts sent to POST /api/ocr/parts and removes them",
      run: async () => {
        await resetRateLimits();
        const who = await person();
        const a = await sendPart(who, UPLOAD, 0, 2, bytesOf(PART_BYTES, 3));
        const b = await sendPart(who, UPLOAD, 1, 2, bytesOf(2000, 4));
        assert.equal(a.status, 200, JSON.stringify(a.json));
        assert.equal(b.status, 200, JSON.stringify(b.json));
        assert.equal(await partCount(who.id, UPLOAD), 2);
        // The bytes are not a DOCX, so the parser refuses them after the join. A 500 with server_error shows the join ran.
        const result = await join(who, { uploadId: UPLOAD, name: "cv.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
        assert.equal(result.status, 500, JSON.stringify(result.json));
        assert.equal(result.json.code, "server_error");
        assert.equal(await partCount(who.id, UPLOAD), 0, "parts are kept after the join");
      },
    },
    {
      name: "another person's parts are not usable and are left alone",
      run: async () => {
        await resetRateLimits();
        const alice = await person();
        const bob = await person();
        await sendPart(alice, UPLOAD, 0, 2, bytesOf(PART_BYTES, 5));
        await sendPart(alice, UPLOAD, 1, 2, bytesOf(500, 6));
        const result = await join(bob, { uploadId: UPLOAD, name: "cv.docx" });
        assert.equal(result.status, 409, JSON.stringify(result.json));
        assert.equal(result.json.code, "conflict");
        assert.equal(await partCount(alice.id, UPLOAD), 2, "another person's join removed these parts");
        assert.equal(await partCount(bob.id), 0);
        // Sending a part for someone else's upload id under bob's account stores it under bob, not alice.
        await sendPart(bob, UPLOAD, 0, 2, bytesOf(100, 7));
        assert.equal(await partCount(alice.id, UPLOAD), 2);
        assert.equal(await partCount(bob.id, UPLOAD), 1);
      },
    },
    {
      name: "a joined file over 8 MB is refused and its parts are removed",
      run: async () => {
        await resetRateLimits();
        const who = await person();
        for (let index = 0; index < 3; index += 1) {
          const sent = await sendPart(who, UPLOAD, index, 3, bytesOf(PART_BYTES, index));
          assert.equal(sent.status, 200, JSON.stringify(sent.json));
        }
        const result = await join(who, { uploadId: UPLOAD, name: "cv.pdf" });
        assert.equal(result.status, 413, JSON.stringify(result.json));
        assert.equal(result.json.code, "payload_too_large");
        assert.ok(3 * PART_BYTES > MAX_IMPORT_FILE_BYTES, "the test must exceed the limit");
        assert.equal(await partCount(who.id), 0, "parts are kept after a refused join");
      },
    },
    {
      name: "a single part over the part size is refused",
      run: async () => {
        await resetRateLimits();
        const who = await person();
        const sent = await sendPart(who, UPLOAD, 0, 2, bytesOf(PART_BYTES + 1, 8));
        assert.equal(sent.status, 413, JSON.stringify(sent.json));
        assert.equal(await partCount(who.id), 0);
      },
    },
    {
      name: "a missing part is refused and the others are removed",
      run: async () => {
        await resetRateLimits();
        const who = await person();
        await sendPart(who, UPLOAD, 0, 3, bytesOf(PART_BYTES, 9));
        await sendPart(who, UPLOAD, 2, 3, bytesOf(PART_BYTES, 10));
        const result = await join(who, { uploadId: UPLOAD, name: "cv.docx" });
        assert.equal(result.status, 409, JSON.stringify(result.json));
        assert.equal(await partCount(who.id), 0, "parts are kept after a refused join");
      },
    },
    {
      name: "a join of an upload that was never sent is refused",
      run: async () => {
        await resetRateLimits();
        const who = await person();
        const result = await join(who, { uploadId: UPLOAD, name: "cv.docx" });
        assert.equal(result.status, 409, JSON.stringify(result.json));
      },
    },
    {
      name: "a joined file that is not a PDF or DOCX is refused and its parts are removed",
      run: async () => {
        await resetRateLimits();
        const who = await person();
        await sendPart(who, UPLOAD, 0, 2, bytesOf(PART_BYTES, 11));
        await sendPart(who, UPLOAD, 1, 2, bytesOf(10, 12));
        const result = await join(who, { uploadId: UPLOAD, name: "cv.txt" });
        assert.equal(result.status, 415, JSON.stringify(result.json));
        assert.equal(await partCount(who.id), 0);
      },
    },
    {
      name: "starting part 0 of a new upload clears the person's other unfinished upload",
      run: async () => {
        await resetRateLimits();
        const who = await person();
        await sendPart(who, UPLOAD, 0, 2, bytesOf(PART_BYTES, 13));
        await sendPart(who, OTHER_UPLOAD, 0, 2, bytesOf(PART_BYTES, 14));
        assert.equal(await partCount(who.id, UPLOAD), 0, "the earlier upload was kept");
        assert.equal(await partCount(who.id, OTHER_UPLOAD), 1);
      },
    },
    {
      name: "a part sent again replaces the earlier copy instead of adding one",
      run: async () => {
        await resetRateLimits();
        const who = await person();
        await sendPart(who, UPLOAD, 0, 2, bytesOf(PART_BYTES, 15));
        await sendPart(who, UPLOAD, 0, 2, bytesOf(PART_BYTES, 16));
        assert.equal(await partCount(who.id, UPLOAD), 1);
      },
    },
    {
      name: "a part needs a session and valid query values",
      run: async () => {
        await resetRateLimits();
        const who = await person();
        const body = bytesOf(10, 17);
        assert.equal((await sendPart(null, UPLOAD, 0, 2, body)).status, 401);
        assert.equal((await sendPart(who, "not-a-uuid", 0, 2, body)).status, 400);
        assert.equal((await sendPart(who, UPLOAD, 0, 4, body)).status, 400, "total above 3");
        assert.equal((await sendPart(who, UPLOAD, 0, 1, body)).status, 400, "total below 2");
        assert.equal((await sendPart(who, UPLOAD, 2, 2, body)).status, 400, "index outside the total");
        assert.equal((await sendPart(who, UPLOAD, 0, 2, Buffer.alloc(0))).status, 400, "empty part");
        assert.equal(await partCount(who.id), 0);
      },
    },
    {
      name: "the parts model has a ten-minute expiry and a unique index per person, upload and part",
      run: async () => {
        await UploadPartModel.init();
        const indexes = await UploadPartModel.collection.indexes();
        assert.ok(indexes.some((index) => index.expireAfterSeconds === 600 && Object.keys(index.key).join() === "createdAt"), "no ten-minute TTL index");
        assert.ok(indexes.some((index) => index.unique && Object.keys(index.key).join() === "userId,uploadId,index"), "no unique index on (userId, uploadId, index)");
      },
    },
  ];

  try {
    await runSuite("Split CV upload", tests);
  } finally {
    await mongoose.connection.db?.dropDatabase();
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
