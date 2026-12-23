import { Types } from "mongoose";
import { pokeSweep } from "@/lib/cron/poke";
import { DocumentRunModel } from "@/lib/models/DocumentRun";
import { reportOutcome } from "@/lib/report";
import { advanceRun, release } from "./run";

/** Older runs are left for the person: they would not expect a change to appear days later. */
export const MAX_RUN_AGE_MS = 24 * 60 * 60_000;
/** A healthy turn needs two or three workers. One that has used this many keeps killing them. */
export const MAX_CLAIMS = 8;

const stopped = () => ({ _id: { $gte: Types.ObjectId.createFromTime(Math.floor((Date.now() - MAX_RUN_AGE_MS) / 1000)) }, status: "running" as const, $or: [{ leaseUntil: null }, { leaseUntil: { $lt: new Date() } }] });

/** Runs that stopped part way and that nobody holds, oldest first. advanceRun still decides who gets each one. */
export async function stalledRuns(limit: number): Promise<string[]> {
  const rows = await DocumentRunModel.find({ ...stopped(), claims: { $lt: MAX_CLAIMS } }).sort({ _id: 1 }).limit(limit).select("_id").lean();
  return rows.map((row) => String(row._id));
}

/** Ends runs that have been taken up too often, so they are not tried for ever and the document can be used again. */
export async function endHopelessRuns(): Promise<number> {
  const hopeless = { ...stopped(), claims: { $gte: MAX_CLAIMS } };
  const rows = await DocumentRunModel.find(hopeless).limit(20).select("documentId userId step claims").lean();
  let ended = 0;
  for (const row of rows) {
    const result = await DocumentRunModel.updateOne({ ...hopeless, _id: row._id }, { $set: { status: "failed", state: null, message: "", reply: "This kept stopping before it was finished, so I have ended it. Please send your request again.", leaseUntil: null, finishedAt: new Date() } });
    if (!result.modifiedCount) continue;
    ended += 1;
    reportOutcome("document", "abandoned", { step: row.step, claims: row.claims });
    await release(row._id as Types.ObjectId, row.documentId, row.userId);
  }
  return ended;
}

/** advanceRun, and when this function runs out of time first, a fresh one carries on without waiting for the browser. */
export async function advanceAndPassOn(runId: string, advance: (runId: string) => Promise<void> = advanceRun, poke: () => Promise<unknown> = pokeSweep): Promise<void> {
  await advance(runId);
  if (await DocumentRunModel.exists({ _id: runId, status: "running", leaseUntil: null, claims: { $lt: MAX_CLAIMS } })) await poke();
}
