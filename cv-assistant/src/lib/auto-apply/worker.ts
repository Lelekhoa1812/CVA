// Lets the deployed site use the agent on the applicant's own computer. The site only leaves a request on the session; the worker, which runs on that
// computer, picks it up. Nothing on the site can reach into the computer.
import { connectToDatabase } from "@/lib/db";
import { AutoApplySessionModel } from "@/lib/models/AutoApplySession";
import { UserModel } from "@/lib/models/User";
import { ApplicationSubmissionModel } from "@/lib/models/ApplicationSubmission";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { isAgentEnabled, type AgentMode } from "./agent";

/** A run reports every half minute, so three minutes of silence means it died. */
export const RUNNING_STALE_MS = 3 * 60_000;
export const WORKER_ONLINE_MS = 90_000;
/** A request nobody picked up in this time is dropped: applications must not go out days after they were approved. */
export const REQUEST_TTL_MS = 12 * 60 * 60_000;

export async function agentAvailable(userId: string): Promise<{ available: boolean; where: "here" | "worker" | "" }> {
  if (isAgentEnabled()) return { available: true, where: "here" };
  await connectToDatabase();
  const user = await UserModel.findById(userId).select("autoApplyWorkerAt").lean();
  const online = Boolean(user?.autoApplyWorkerAt && Date.now() - new Date(user.autoApplyWorkerAt).getTime() < WORKER_ONLINE_MS);
  return { available: online, where: online ? "worker" : "" };
}

export async function requestAgentRun(args: { sessionId: string; userId: string; mode: AgentMode; force?: boolean }) {
  await AutoApplySessionModel.updateOne({ _id: args.sessionId, userId: args.userId }, { $set: { agentRequest: { mode: args.mode, force: Boolean(args.force), at: new Date() } } });
}

/** Takes one waiting request. Only one worker can get it. It is kept, marked as taken, until the batch is done, so a crash does not lose the rest. */
export async function takeAgentRequest(userId: string) {
  const session = await AutoApplySessionModel.findOneAndUpdate(
    { userId, "agentRequest.at": { $gt: new Date(Date.now() - REQUEST_TTL_MS) }, "agentRequest.takenAt": null },
    { $set: { "agentRequest.takenAt": new Date() } },
    { new: false, projection: { agentRequest: 1 } },
  ).lean();
  return session?.agentRequest ? { sessionId: session._id.toString(), mode: session.agentRequest.mode as AgentMode, force: Boolean(session.agentRequest.force) } : null;
}

/** The batch is done. A newer request left meanwhile has no mark, so it stays. */
export const finishAgentRequest = (userId: string, sessionId: string) =>
  AutoApplySessionModel.updateOne({ _id: sessionId, userId, "agentRequest.takenAt": { $ne: null } }, { $unset: { agentRequest: 1 } });

/**
 * Puts right what a killed or crashed run left behind. An application it had claimed may have been sent, so it is left for the applicant to check;
 * one it had not is free again, and its session is asked for once more. `restarted` is for a starting worker: tabs left open by the last one are gone.
 */
export async function recoverAbandoned(userId: string, options: { restarted?: boolean; sessionId?: string } = {}) {
  const dead = { userId, "agent.running": true, "agent.at": { $lt: new Date(Date.now() - RUNNING_STALE_MS) }, ...(options.sessionId ? { sessionId: options.sessionId } : {}) };
  const jobs = await AutoApplyJobCandidateModel.find(dead).select("_id sessionId").lean();
  const free = new Set<string>();
  for (const job of jobs) {
    const claimed = await ApplicationSubmissionModel.findOneAndUpdate({ userId, jobCandidateId: job._id, state: "intent" }, { $set: { state: "uncertain" } }).lean();
    const reason = claimed ? "The agent stopped while it was sending this. Check your email or the employer's site, then say what you found." : "";
    const fixed = await AutoApplyJobCandidateModel.updateOne({ ...dead, _id: job._id }, { $set: { "agent.running": false, "agent.waiting": false, "agent.step": "", "agent.status": claimed ? "uncertain" : "", "agent.reason": reason, lastError: reason } });
    if (fixed.modifiedCount && !claimed) free.add(job.sessionId.toString());
  }
  if (options.restarted) {
    await AutoApplyJobCandidateModel.updateMany({ userId, "agent.waiting": true }, { $set: { "agent.waiting": false, "agent.reason": "The agent was restarted, so its tab is gone. Run it again to go back to this form." } });
    await AutoApplySessionModel.updateMany({ userId, "agentRequest.takenAt": { $ne: null } }, { $unset: { "agentRequest.takenAt": 1 } });
  }
  for (const sessionId of free) {
    const session = await AutoApplySessionModel.findOne({ _id: sessionId, userId, status: { $ne: "stopped" }, "run.phase": { $ne: "cancelled" } }).select("filters.applyMode").lean();
    const applyMode = (session?.filters as { applyMode?: string } | undefined)?.applyMode;
    const mode = applyMode === "agent_submit" ? "submit" : applyMode === "agent_check" ? "check" : null;
    if (mode) await requestAgentRun({ sessionId, userId, mode });
  }
  return jobs.length;
}

export const workerSeen = (userId: string, at: Date | null = new Date()) => UserModel.updateOne({ _id: userId }, { $set: { autoApplyWorkerAt: at } });
