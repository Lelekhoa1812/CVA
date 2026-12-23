import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

const InterviewPrepSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    leadId: { type: Schema.Types.ObjectId, ref: "JobLead", required: true },
    /** [{ id, question, why, kind, sourceIds, situation, task, action, result, gap, notes, practice?: { answer, at, feedback } }] */
    questions: { type: [Schema.Types.Mixed], default: [] },
    askThem: { type: [String], default: [] },
  },
  { timestamps: true },
);
InterviewPrepSchema.index({ userId: 1, leadId: 1 }, { unique: true });
export type InterviewPrep = InferSchemaType<typeof InterviewPrepSchema>;
export const InterviewPrepModel: Model<InterviewPrep> = mongoose.models.InterviewPrep || mongoose.model<InterviewPrep>("InterviewPrep", InterviewPrepSchema);
