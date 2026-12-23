import { claimStalledRun, continueStalledRun } from "@/lib/auto-apply/sweep";
import { connectToDatabase } from "@/lib/db";
import { advanceRun } from "@/lib/documents/run";
import { endHopelessRuns, stalledRuns } from "@/lib/documents/sweep";
import { reportFailure, reportOutcome } from "@/lib/report";
import { runDueAlerts } from "@/lib/search/alerts";
import { pokeSweep } from "./poke";

/** Two, because each may start its own Chromium in the memory this function has. */
const DOCUMENTS_AT_ONCE = 2;
const ALERTS_AT_ONCE = 3;
/** Alerts stop here, well inside the 300 seconds the function has. */
const ALERTS_MS = 240_000;

export type SweepDeps = { advance: (runId: string) => Promise<void>; carryOn: typeof continueStalledRun; alerts: typeof runDueAlerts; poke: () => Promise<unknown> };
const live: SweepDeps = { advance: (runId) => advanceRun(runId), carryOn: continueStalledRun, alerts: runDueAlerts, poke: pokeSweep };

/** Finishes work whose browser tab was closed, then checks saved searches. Every item is claimed in the database first, so sweeps may overlap. */
export async function sweep(deps: SweepDeps = live) {
  const startedAt = Date.now();
  await connectToDatabase();
  const safe = async <T>(area: string, task: () => Promise<T>, otherwise: T): Promise<T> => { try { return await task(); } catch (error) { reportFailure(area, error); return otherwise; } };
  const ended = await safe("sweep-documents", endHopelessRuns, 0);
  const documents = await safe("sweep-documents", () => stalledRuns(DOCUMENTS_AT_ONCE), []);
  const rescue = await safe("sweep-auto-apply", claimStalledRun, null);
  const [alerts] = await Promise.all([
    safe("sweep-alerts", () => deps.alerts({ limit: ALERTS_AT_ONCE, until: startedAt + ALERTS_MS }), { checked: 0, found: 0 }),
    ...documents.map((runId) => safe("sweep-documents", () => deps.advance(runId), undefined)),
    ...(rescue ? [safe("sweep-auto-apply", () => deps.carryOn(rescue), undefined)] : []),
  ]);
  const summary = { documents: documents.length, ended, autoApply: rescue ? 1 : 0, alerts: alerts.checked, newJobs: alerts.found };
  reportOutcome("sweep", "done", { ...summary, seconds: Math.round((Date.now() - startedAt) / 1000) });
  // Each document run can be taken up only a set number of times, so this chain always ends.
  if (documents.length && (await safe("sweep-documents", () => stalledRuns(1), [])).length) await deps.poke();
  return summary;
}
