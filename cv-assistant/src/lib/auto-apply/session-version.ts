// Motivation vs Logic:
// Motivation: changing the password, resetting it or signing out everywhere ended the sign-ins, but an approved application, a search or a waiting
// tab carried on with what had been approved or started before the change.
// Logic: the account's session version changes on each of those. An approval records the version it was given under, and a search records the one
// it started under. The agent, the sweep and a running search refuse any record whose version has since changed. A stale approval goes back to
// review, so only the person can approve it again. Signing out of one device changes nothing here.
import { connectToDatabase } from "@/lib/db";
import { AutoApplyApplicationDraftModel } from "@/lib/models/AutoApplyApplicationDraft";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { UserModel } from "@/lib/models/User";

export const STALE_VERSION_REASON = "This was approved or started before your last password change or sign-out everywhere, or before an app update, so nothing was sent. Approve it or start it again.";

/** The account's session version now, or null when the account no longer exists. */
export async function currentUserVersion(userId: string): Promise<number | null> {
  await connectToDatabase();
  const user = await UserModel.findById(userId).select("sessionVersion").lean();
  return user ? user.sessionVersion || 0 : null;
}

/** Whether a recorded version is still the account's. A record without one counts as version 0, the value every account starts with. */
export function versionMatches(recorded: number | null | undefined, current: number | null) {
  return current !== null && (recorded ?? 0) === current;
}

/** Puts one approved application back in review. Nothing but the person's own approval can approve it again. */
async function returnToReview(jobId: string, userId: string) {
  const moved = await AutoApplyJobCandidateModel.updateOne(
    { _id: jobId, userId, status: "approved" },
    { $set: { status: "prepared", approvedAt: null, approvedUserVersion: null, lastError: STALE_VERSION_REASON }, $push: { stageHistory: { stage: "prepared", at: new Date(), note: "Approval ended: password change or sign-out everywhere" } } },
  );
  if (moved.modifiedCount) await AutoApplyApplicationDraftModel.updateOne({ jobCandidateId: jobId, userId }, { $set: { approvedAt: null, finalReviewStatus: "ready" } });
  return moved.modifiedCount;
}

/** The reason an approved application must not go on, or null when it may. A stale approval is sent back to review. */
export async function staleApprovalReason(jobId: string, userId: string): Promise<string | null> {
  const job = await AutoApplyJobCandidateModel.findOne({ _id: jobId, userId }).select("approvedUserVersion").lean();
  if (!job) return null;
  if (versionMatches(job.approvedUserVersion, await currentUserVersion(userId))) return null;
  await returnToReview(jobId, userId);
  return STALE_VERSION_REASON;
}

/** Sends every stale approval of a session back to review. Returns how many there were. */
export async function expireStaleApprovals(sessionId: string, userId: string): Promise<number> {
  const current = await currentUserVersion(userId);
  const approved = await AutoApplyJobCandidateModel.find({ sessionId, userId, status: "approved" }).select("_id approvedUserVersion").lean();
  let expired = 0;
  for (const job of approved) if (!versionMatches(job.approvedUserVersion, current)) expired += await returnToReview(String(job._id), userId);
  return expired;
}
