/**
 * Runs the application agent on this computer for one CV Assistant account, so the deployed site can hand approved applications to it.
 * Usage: CVA_AGENT_USER=<username> npm run agent
 */
import mongoose from "mongoose";

const LOOK_EVERY_MS = 10_000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const username = process.env.CVA_AGENT_USER?.trim();
  if (!username) throw new Error("Set CVA_AGENT_USER to your CV Assistant username.");
  process.env.AUTO_APPLY_AGENT = "true";
  const { connectToDatabase } = await import("../src/lib/db");
  const { UserModel } = await import("../src/lib/models/User");
  const { agentApplySession } = await import("../src/lib/auto-apply/agent-run");
  const { closeApplicationBrowsers } = await import("../src/lib/auto-apply/chrome-session");
  const { releaseHeldTabs } = await import("../src/lib/auto-apply/held-tabs");
  const { finishAgentRequest, recoverAbandoned, takeAgentRequest, workerSeen } = await import("../src/lib/auto-apply/worker");
  await connectToDatabase();
  const user = await UserModel.findOne({ username }).select("_id").lean();
  if (!user) throw new Error("There is no account with that username.");
  const userId = user._id.toString();
  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => stop.abort());
  const beat = setInterval(() => void workerSeen(userId).catch(() => undefined), 30_000);
  await workerSeen(userId);
  await recoverAbandoned(userId, { restarted: true });
  console.log("The application agent is ready. Leave this window open. Press Control-C to stop.");
  try {
    while (!stop.signal.aborted) {
      await recoverAbandoned(userId).catch(() => undefined);
      const request = await takeAgentRequest(userId).catch(() => null);
      if (!request) { await Promise.race([wait(LOOK_EVERY_MS), new Promise((resolve) => stop.signal.addEventListener("abort", resolve, { once: true }))]); continue; }
      const counts = await agentApplySession({ ...request, userId, signal: stop.signal });
      if (!stop.signal.aborted) await finishAgentRequest(userId, request.sessionId).catch(() => undefined);
      console.log(`Finished a batch: ${counts.submitted} sent, ${counts.stopped} waiting for you.`);
    }
  } finally {
    clearInterval(beat);
    await workerSeen(userId, null).catch(() => undefined);
    await releaseHeldTabs("The agent was stopped, so its tab was closed. Run it again to go back to this form.");
    await closeApplicationBrowsers();
    await mongoose.disconnect();
  }
}

main().then(() => process.exit(0), (error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
