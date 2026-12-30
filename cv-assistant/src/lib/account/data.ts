import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db";
import "@/lib/models/registry";

/** Every collection that holds a person's data has a userId, so a new one is exported and deleted without anyone remembering to list it here. */
export function userOwnedModels() {
  return Object.values(mongoose.models).filter((model) => model.modelName !== "User" && model.schema.path("userId"));
}

const HIDDEN = new Set(["passwordHash", "sessionVersion", "__v"]);
function tidy(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(tidy);
  if (Buffer.isBuffer(value) || (value && typeof value === "object" && (value as { _bsontype?: string })._bsontype === "Binary")) return "[file: download it from the app]";
  if (value instanceof Date || value === null || typeof value !== "object" || (value as { _bsontype?: string })._bsontype) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !HIDDEN.has(key)).map(([key, entry]) => [key, tidy(entry)]));
}

/** Owned by the person, but left out of the export: reset links hold only a hash, and a link is of no use to anyone but the account it was sent to; a username claim only repeats the account's name. Deletion still removes them. */
const NOT_EXPORTED = new Set(["PasswordReset", "UsernameClaim", "AutoApplyDailyQuota"]);

/** Stored resume PDFs the person can download from the app. They are select:false, so the export asks for them by name. */
const DOWNLOADABLE_FILES: Record<string, string[]> = { AutoApplyApplicationDraft: ["resumePdf"] };

function bytesOf(value: unknown): Buffer | null {
  if (Buffer.isBuffer(value)) return value;
  const binary = value as { _bsontype?: string; buffer?: Uint8Array; position?: number } | null;
  if (binary && typeof binary === "object" && binary._bsontype === "Binary" && binary.buffer) return Buffer.from(binary.buffer.subarray(0, binary.position ?? binary.buffer.length));
  return null;
}

/** A downloadable file as base64, so the export holds the file itself rather than a note about it. */
function withFiles(modelName: string, record: Record<string, unknown>) {
  const fields = DOWNLOADABLE_FILES[modelName] || [];
  if (!fields.length) return record;
  return Object.fromEntries(Object.entries(record).map(([key, value]) => {
    const bytes = fields.includes(key) ? bytesOf(value) : null;
    return [key, bytes?.length ? { base64: bytes.toString("base64"), type: "application/pdf" } : value];
  }));
}

/** Streams the export one record at a time, so a large account is never held in memory. */
export async function* exportAccount(userId: string): AsyncGenerator<string> {
  await connectToDatabase();
  const user = await mongoose.models.User.findById(userId).lean();
  yield `{"exportedAt":${JSON.stringify(new Date())},"account":${JSON.stringify(tidy(user))}`;
  for (const model of userOwnedModels()) {
    if (NOT_EXPORTED.has(model.modelName)) continue;
    yield `,${JSON.stringify(model.modelName)}:[`;
    let first = true;
    const query = model.find({ userId });
    if (DOWNLOADABLE_FILES[model.modelName]) query.select(DOWNLOADABLE_FILES[model.modelName].map((field) => `+${field}`).join(" "));
    for await (const record of query.lean().cursor()) {
      yield `${first ? "" : ","}${JSON.stringify(tidy(withFiles(model.modelName, record as Record<string, unknown>)))}`;
      first = false;
    }
    yield "]";
  }
  yield "}";
}

async function removeOwned(userId: string) {
  await connectToDatabase();
  for (const model of userOwnedModels()) await model.deleteMany({ userId });
}

const SWEEP_AFTER_MS = [20_000, 90_000, 280_000];
/** Work that was already running when the account was deleted can still save something. A request lasts at most 300 seconds, so later passes catch it. */
export async function sweepDeletedAccount(userId: string, waits: number[] = SWEEP_AFTER_MS) {
  let waited = 0;
  for (const at of waits) {
    await new Promise((resolve) => setTimeout(resolve, at - waited));
    waited = at;
    await removeOwned(userId).catch((error: unknown) => console.warn("account sweep failed", error instanceof Error ? error.name : "error"));
  }
}

/** The account goes last, so an interrupted deletion can be run again by the same person. */
export async function deleteAccount(userId: string) {
  await removeOwned(userId);
  await mongoose.models.User.deleteOne({ _id: userId });
}
