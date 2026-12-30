// Motivation vs Logic:
// Motivation: Vercel refuses request bodies over 4.5 MB, but a CV import may be up to 8 MB.
// Logic: the browser sends a larger file as parts of at most 3.5 MB. Parts are kept for one account only, and joining them gives back the same bytes a direct upload would carry.
import { connectToDatabase } from "@/lib/db";
import { UploadPartModel } from "@/lib/models/UploadPart";

/** The largest part a single request carries. Vercel refuses bodies over 4.5 MB, so this leaves room for the request itself. */
export const PART_BYTES = 3_670_016;
export const MAX_IMPORT_FILE_BYTES = 8 * 1024 * 1024;
export const MIN_PARTS = 2;
export const MAX_PARTS = 3;
export const UPLOAD_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PartQuery = { uploadId: string; index: number; total: number };

/** Reads uploadId, index and total from the query string. Null when any is missing or out of range. */
export function parsePartQuery(params: URLSearchParams): PartQuery | null {
  const uploadId = params.get("uploadId") || "";
  const index = params.get("index") || "";
  const total = params.get("total") || "";
  if (!UPLOAD_ID_PATTERN.test(uploadId) || !/^\d+$/.test(index) || !/^\d+$/.test(total)) return null;
  const count = Number(total);
  const position = Number(index);
  if (count < MIN_PARTS || count > MAX_PARTS || position >= count) return null;
  return { uploadId, index: position, total: count };
}

/** Stores one part for this account. Sending part 0 first clears any other unfinished upload of the same account, so only one is pending at a time. */
export async function storeUploadPart(userId: string, part: PartQuery, data: Buffer) {
  await connectToDatabase();
  if (part.index === 0) await UploadPartModel.deleteMany({ userId, uploadId: { $ne: part.uploadId } });
  await UploadPartModel.updateOne(
    { userId, uploadId: part.uploadId, index: part.index },
    { $set: { total: part.total, data, createdAt: new Date() } },
    { upsert: true },
  );
}

export type JoinResult = { ok: true; data: Buffer } | { ok: false; status: number; error: string };

/** Joins this account's parts of one upload in order. The parts are removed whether the join succeeds or not. */
export async function takeUploadParts(userId: string, uploadId: string): Promise<JoinResult> {
  await connectToDatabase();
  const incomplete: JoinResult = { ok: false, status: 409, error: "The upload is incomplete or has expired. Choose the file again." };
  try {
    const parts = await UploadPartModel.find({ userId, uploadId }).select("index total data").exec();
    if (parts.length === 0) return incomplete;
    const total = parts[0].total;
    if (parts.length !== total || parts.some((part) => part.total !== total)) return incomplete;
    const ordered = [...parts].sort((a, b) => a.index - b.index);
    for (let position = 0; position < total; position += 1) {
      if (ordered[position].index !== position) return incomplete;
    }
    const size = ordered.reduce((sum, part) => sum + part.data.byteLength, 0);
    if (size > MAX_IMPORT_FILE_BYTES) return { ok: false, status: 413, error: "The file is too large. The limit is 8 MB." };
    return { ok: true, data: Buffer.concat(ordered.map((part) => part.data), size) };
  } finally {
    await UploadPartModel.deleteMany({ userId, uploadId }).catch(() => undefined);
  }
}
