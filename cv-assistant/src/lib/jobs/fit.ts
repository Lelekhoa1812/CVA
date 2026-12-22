import { scoreLeadFit } from "@/lib/career/career-strategist";
import { loadUserContextSnapshot } from "@/lib/career/context";
import { enrichLead } from "@/lib/career/market-analyst";
import { loadOutcomeTelemetry } from "@/lib/career/telemetry";
import { JobEvaluationModel } from "@/lib/models/JobEvaluation";

const FIELDS = "fitScore recommendation matchedRequirements gapMap reasoningSummary analysisSource createdAt";
export const latestFit = (userId: string, leadId: string) => JobEvaluationModel.findOne({ userId, leadId }).select(FIELDS).sort({ createdAt: -1 }).lean();

/** Reads the advert, scores it against the person's profile and preferences, and keeps the result with the job. */
export async function assessFit(userId: string, leadId: string) {
  const [context, telemetry] = await Promise.all([loadUserContextSnapshot(userId), loadOutcomeTelemetry(userId)]);
  const { lead } = await enrichLead(userId, leadId);
  const result = await scoreLeadFit(lead, context, telemetry);
  await JobEvaluationModel.create({ userId, leadId: lead._id, ...result });
  await lead.updateOne({ $set: { fitScore: result.fitScore, recommendation: result.recommendation, lifecycleState: "scored", lastWorkflowAt: new Date() } });
  return latestFit(userId, leadId);
}
