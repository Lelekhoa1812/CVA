import { randomUUID } from "node:crypto";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { AutoApplySessionModel } from "@/lib/models/AutoApplySession";
import { reportFailure } from "@/lib/report";
import { mapWithConcurrency } from "./discovery";
import { isCancelled, prepareJobById, PREPARE_HARD_DEADLINE_MS, PREPARE_START_CUTOFF_MS, runPipeline, startHeartbeat } from "./engine";
import { logAutoApplyEvent } from "./persistence";
import { PREPARE_LOCK_MS, stalledRunMessage } from "./state";
import { currentUserVersion, STALE_VERSION_REASON, versionMatches } from "./session-version";

// Motivation vs Logic:
// Motivation: a run whose function was killed waited until its owner opened the page again.
// Logic: the sweep takes the run over in one conditional write that names the exact state it read, so two sweeps, a Stop or a new Start cannot both
// win. It prepares only: it never calls the auto-approve rule, because an approval can start a submission while nobody is looking. How often a run
// has been taken over travels in its id, so the count is part of that same write and a new Start begins at zero.

export const MAX_RESCUES = 3;
const MAX_RUN_AGE_MS = 24 * 60 * 60_000;
/** Longer than the lock on one application, so nothing the dead run was preparing can still be alive. */
export const SILENT_MS = PREPARE_LOCK_MS + 60_000;
const PHASES: Array<"searching" | "scoring" | "preparing"> = ["searching", "scoring", "preparing"];

export type Rescue = { sessionId: string; userId: string; runId: string; phase: string };
const rescues = (runId?: string | null) => Number(/^rescue(\d+):/.exec(runId || "")?.[1] || 0);
const freeJobs = (sessionId: string, userId: string) => AutoApplyJobCandidateModel.updateMany(
  { sessionId, userId, status: "preparing", $or: [{ preparingStartedAt: null }, { preparingStartedAt: { $lt: new Date(Date.now() - PREPARE_LOCK_MS) } }] },
  { $set: { status: "selected", preparingStartedAt: null } },
);

type StalledRow = { _id: unknown; userId: unknown; run?: { id?: string | null; phase?: string | null; updatedAt?: Date | null; userVersion?: number | null } | null; filters?: unknown };

/** Takes over one silent run, or ends it when it cannot be carried on. */
async function claimRow(row: StalledRow): Promise<Rescue | "ended" | null> {
  const [sessionId, userId, phase] = [String(row._id), String(row.userId), row.run!.phase!];
  const seen = { _id: row._id, "run.id": row.run!.id, "run.phase": phase, "run.updatedAt": row.run!.updatedAt };
  // The person changed their password or signed out everywhere after this search began: it is ended, not carried on.
  if (!versionMatches(row.run!.userVersion, await currentUserVersion(userId))) {
    const ended = await AutoApplySessionModel.updateOne(seen, { $set: { "run.phase": "idle", "run.message": STALE_VERSION_REASON, "run.updatedAt": new Date(), status: "stopped", stoppedAt: new Date(), lastError: STALE_VERSION_REASON } });
    if (!ended.modifiedCount) return null;
    await freeJobs(sessionId, userId);
    await logAutoApplyEvent({ userId, sessionId, type: "run_stopped", message: STALE_VERSION_REASON });
    return "ended";
  }
  const tries = rescues(row.run!.id);
  // A search ends by applying the auto-approve rule, so with that rule on it waits for the person.
  const needsPerson = phase !== "preparing" && Boolean((row.filters as { autoApproveMinFit?: number } | undefined)?.autoApproveMinFit);
  if (tries >= MAX_RESCUES || needsPerson) {
    const message = needsPerson ? stalledRunMessage(phase) : phase === "preparing" ? "This run kept stopping, so it was ended. Open Matches and press Prepare to try again." : "This search kept stopping, so it was ended. Press Search to try again.";
    const ended = await AutoApplySessionModel.updateOne(seen, { $set: { "run.phase": needsPerson ? "idle" : "failed", "run.message": message, "run.updatedAt": new Date(), status: needsPerson ? "review" : "failed", lastError: needsPerson ? "" : message } });
    if (!ended.modifiedCount) return null;
    await freeJobs(sessionId, userId);
    await logAutoApplyEvent({ userId, sessionId, type: "run_failed", message });
    return "ended";
  }
  const runId = `rescue${tries + 1}:${randomUUID()}`;
  // The rule is checked again in the write, in case it was switched on a moment ago.
  const claimed = await AutoApplySessionModel.updateOne(phase === "preparing" ? seen : { ...seen, "filters.autoApproveMinFit": { $in: [0, null] } }, { $set: { "run.id": runId, "run.message": "Carrying on where it stopped", "run.updatedAt": new Date() } });
  return claimed.modifiedCount ? { sessionId, userId, runId, phase } : null;
}

const silentSince = () => {
  const now = Date.now();
  return { status: { $in: PHASES }, "run.phase": { $in: PHASES }, "run.startedAt": { $gte: new Date(now - MAX_RUN_AGE_MS) }, "run.updatedAt": { $lt: new Date(now - SILENT_MS) } };
};

/** Takes over the run that has been silent longest. Runs that keep dying are ended on the way, with a message that says what to press. */
export async function claimStalledRun(): Promise<Rescue | null> {
  const rows = await AutoApplySessionModel.find(silentSince()).sort({ "run.updatedAt": 1 }).limit(10).select("userId run filters.autoApproveMinFit").lean();
  for (const row of rows) {
    const claimed = await claimRow(row);
    if (claimed && claimed !== "ended") return claimed;
  }
  return null;
}

/** The open workspace asks for the same rescue, so looking at a silent run does not end it before the sweep can carry it on. */
export async function claimOwnedStalledRun(sessionId: string, userId: string): Promise<Rescue | null> {
  const row = await AutoApplySessionModel.findOne({ _id: sessionId, userId, ...silentSince() }).select("userId run filters.autoApproveMinFit").lean();
  if (!row) return null;
  const claimed = await claimRow(row);
  return claimed && claimed !== "ended" ? claimed : null;
}

type Deps = { pipeline: (args: { sessionId: string; userId: string; runId: string; hold?: boolean }) => Promise<unknown>; prepare: typeof prepareJobById };

/** Carries on with a run that claimStalledRun handed over. */
export async function continueStalledRun(rescue: Rescue, deps: Deps = { pipeline: runPipeline, prepare: prepareJobById }): Promise<void> {
  const { sessionId, userId, runId, phase } = rescue;
  if (phase !== "preparing") { await deps.pipeline({ sessionId, userId, runId, hold: true }); return; }
  const startedAt = Date.now();
  const say = (set: Record<string, unknown>) => AutoApplySessionModel.updateOne({ _id: sessionId, "run.id": runId, "run.phase": { $ne: "cancelled" } }, { $set: { ...set, "run.updatedAt": new Date() } });
  const stopHeartbeat = startHeartbeat(sessionId, runId);
  try {
    await freeJobs(sessionId, userId);
    const waiting = await AutoApplyJobCandidateModel.find({ sessionId, userId, status: "selected" }).sort({ fitScore: -1 }).select("_id").lean();
    let done = 0;
    await mapWithConcurrency(waiting, 3, async (job) => {
      if (Date.now() - startedAt > PREPARE_START_CUTOFF_MS || (await isCancelled(sessionId, runId))) return;
      await deps.prepare({ jobId: String(job._id), userId, deadlineAt: startedAt + PREPARE_HARD_DEADLINE_MS });
      done += 1;
      await say({ "run.message": `Prepared ${done} of ${waiting.length}` });
    });
    if (await isCancelled(sessionId, runId)) {
      await AutoApplySessionModel.updateOne({ _id: sessionId, "run.id": runId }, { $set: { "run.phase": "idle", "run.message": "Stopped", "run.updatedAt": new Date(), status: "stopped", stoppedAt: new Date() } });
      return;
    }
    const left = await AutoApplyJobCandidateModel.countDocuments({ sessionId, userId, status: "selected" });
    const message = left ? `${left} more ${left === 1 ? "application is" : "applications are"} queued. Open Matches and press Prepare to continue.` : "Applications ready to review";
    await say({ "run.phase": "idle", "run.message": message, status: "review" });
    await logAutoApplyEvent({ userId, sessionId, type: "prepare_completed", message });
  } catch (error) {
    // The run keeps its phase and goes silent, so a later sweep tries again until MAX_RESCUES.
    reportFailure("auto-apply-sweep", error);
  } finally {
    stopHeartbeat();
  }
}
