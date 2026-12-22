// Lets the deployed site use the agent on the applicant's own computer. The site only leaves a request on the session; the worker, which runs on that
// computer, picks it up. Nothing on the site can reach into the computer.
import { connectToDatabase } from "@/lib/db";
import { AutoApplySessionModel } from "@/lib/models/AutoApplySession";
import { UserModel } from "@/lib/models/User";
import { isAgentEnabled, type AgentMode } from "./agent";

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

/** Takes one waiting request. Only one worker can get it. */
export async function takeAgentRequest(userId: string) {
  const session = await AutoApplySessionModel.findOneAndUpdate(
    { userId, "agentRequest.at": { $gt: new Date(Date.now() - REQUEST_TTL_MS) } },
    { $unset: { agentRequest: 1 } },
    { new: false, projection: { agentRequest: 1 } },
  ).lean();
  return session?.agentRequest ? { sessionId: session._id.toString(), mode: session.agentRequest.mode as AgentMode, force: Boolean(session.agentRequest.force) } : null;
}

export const workerSeen = (userId: string, at: Date | null = new Date()) => UserModel.updateOne({ _id: userId }, { $set: { autoApplyWorkerAt: at } });
