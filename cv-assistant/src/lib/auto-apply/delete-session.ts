import { connectToDatabase } from "@/lib/db";
import { AutoApplyApplicationDraftModel } from "@/lib/models/AutoApplyApplicationDraft";
import { AutoApplyEventModel } from "@/lib/models/AutoApplyEvent";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { AutoApplySessionModel } from "@/lib/models/AutoApplySession";
import { AutoApplyUploadedFileModel } from "@/lib/models/AutoApplyUploadedFile";
import { PREPARE_LOCK_MS } from "./state";
import { RUNNING_STALE_MS } from "./worker";

/**
 * Removes one search with its roles, drafts, resume copies and activity. The record of what was sent stays, so a later search cannot apply to the
 * same posting twice, and so do the tracker and remembered answers.
 */
export async function deleteAutoApplySession(userId: string, sessionId: string): Promise<"deleted" | "busy" | "missing"> {
  await connectToDatabase();
  const where = { userId, sessionId };
  // A run that died leaves its row behind. Only a row that is still fresh by the same limits recovery uses counts as busy.
  const now = Date.now();
  const busy = [
    // Only a stamped run that has gone silent is dead. A run with no stamp is not proven dead, and deleting under a live send is the costly mistake.
    { "agent.running": true, "agent.at": { $not: { $lt: new Date(now - RUNNING_STALE_MS) } } },
    { status: "preparing" as const, preparingStartedAt: { $gt: new Date(now - PREPARE_LOCK_MS) } },
  ];
  if (await AutoApplyJobCandidateModel.exists({ ...where, $or: busy })) return "busy";
  // The session goes only while nothing is running in it. A run that starts afterwards finds no session.
  const gone = await AutoApplySessionModel.deleteOne({ _id: sessionId, userId, "run.phase": { $nin: ["searching", "scoring", "preparing"] } });
  if (!gone.deletedCount) return (await AutoApplySessionModel.exists({ _id: sessionId, userId })) ? "busy" : "missing";
  await Promise.all([AutoApplyJobCandidateModel, AutoApplyApplicationDraftModel, AutoApplyUploadedFileModel, AutoApplyEventModel].map((model) => (model as typeof AutoApplyEventModel).deleteMany(where)));
  return "deleted";
}
