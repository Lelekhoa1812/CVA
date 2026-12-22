import type { Types } from "mongoose";
import { trackApplied } from "@/lib/jobs/tracker";
import { AutoApplyApplicationDraftModel } from "@/lib/models/AutoApplyApplicationDraft";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { logAutoApplyEvent } from "./persistence";
import { recordUserSubmission } from "./submission-ledger";

type Job = { _id: Types.ObjectId; sessionId: Types.ObjectId; applyUrl?: string | null; url?: string | null; company?: string | null; title?: string | null };

/** Records an application the applicant sent themselves, whether they said so or the agent saw the employer's confirmation in their tab. */
export async function recordAppliedByUser(userId: string, job: Job, note = "Marked applied by candidate") {
  const at = new Date();
  await recordUserSubmission(userId, job);
  await trackApplied(userId, job as Parameters<typeof trackApplied>[1]);
  await AutoApplyApplicationDraftModel.updateOne({ jobCandidateId: job._id, userId }, { $set: { finalReviewStatus: "applied", submittedAt: at } });
  const marked = await AutoApplyJobCandidateModel.updateOne({ _id: job._id, userId, status: { $ne: "applied" } }, { $set: { status: "applied", appliedAt: at, lastError: "" }, $push: { stageHistory: { stage: "applied", at, note } } });
  if (marked.matchedCount) await logAutoApplyEvent({ userId, sessionId: job.sessionId.toString(), jobCandidateId: job._id.toString(), type: "applied", message: `Marked applied: ${job.title} at ${job.company}.` });
}
