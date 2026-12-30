import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

/**
 * How many agent submissions one person has used on one Sydney day. Changed only by a single conditional write, so concurrent sessions cannot
 * go past the daily cap together.
 */
const AutoApplyDailyQuotaSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  /** The Sydney calendar day, as YYYY-MM-DD. */
  day: { type: String, required: true },
  used: { type: Number, default: 0 },
});

AutoApplyDailyQuotaSchema.index({ userId: 1, day: 1 }, { unique: true });

export type AutoApplyDailyQuota = InferSchemaType<typeof AutoApplyDailyQuotaSchema>;

export const AutoApplyDailyQuotaModel: Model<AutoApplyDailyQuota> =
  mongoose.models.AutoApplyDailyQuota ||
  mongoose.model<AutoApplyDailyQuota>("AutoApplyDailyQuota", AutoApplyDailyQuotaSchema);
