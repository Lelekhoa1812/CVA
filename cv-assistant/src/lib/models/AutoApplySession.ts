import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

const AutoApplySessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    mode: {
      type: String,
      enum: ["ai_coaching", "manual_curate"],
      default: "ai_coaching",
      index: true,
    },
    status: {
      type: String,
      enum: [
        "idle",
        "searching",
        "scoring",
        "ranking",
        "review",
        "applying",
        "awaiting_selection",
        "preparing",
        "browser_active",
        "awaiting_user_answer",
        "ready_for_review",
        "submitting",
        "submitted",
        "blocked",
        "failed",
        "stopped",
        "completed",
      ],
      default: "idle",
      index: true,
    },
    /** Set when the session was started from one job in My jobs, and is only for that job. */
    leadId: { type: Schema.Types.ObjectId, ref: "JobLead" },
    prompt: { type: String, default: "" },
    filters: { type: Schema.Types.Mixed, default: {} },
    /** Left by the deployed site for the application agent on the person's own computer. */
    agentRequest: { type: new Schema({ mode: String, force: Boolean, at: Date, takenAt: Date }, { _id: false }), default: undefined },
    uploadedResumeId: { type: Schema.Types.ObjectId, ref: "AutoApplyUploadedFile", default: null },
    uploadedAdditionalDocumentIds: {
      type: [Schema.Types.ObjectId],
      ref: "AutoApplyUploadedFile",
      default: [],
    },
    selectedGroundTruthIds: { type: [String], default: [] },
    sessionGroundTruthSnapshot: { type: Schema.Types.Mixed, default: {} },
    allowFullResumeContext: { type: Boolean, default: false },
    currentJobCandidateId: {
      type: Schema.Types.ObjectId,
      ref: "AutoApplyJobCandidate",
      default: null,
    },
    lastError: { type: String, default: "" },
    preferences: { type: Schema.Types.Mixed, default: {} },
    run: {
      id: { type: String, default: "" },
      phase: { type: String, default: "" },
      message: { type: String, default: "" },
      startedAt: { type: Date, default: null },
      updatedAt: { type: Date, default: null },
      /** The account's session version when the person started this search. A later change stops the run. */
      userVersion: { type: Number, default: null },
      stats: { type: Schema.Types.Mixed, default: {} },
    },
    stoppedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Pressing "Apply for me" twice at once must not start two applications for one job.
AutoApplySessionSchema.index({ userId: 1, leadId: 1 }, { unique: true, partialFilterExpression: { leadId: { $type: "objectId" } } });

export type AutoApplySession = InferSchemaType<typeof AutoApplySessionSchema>;

export const AutoApplySessionModel: Model<AutoApplySession> =
  mongoose.models.AutoApplySession ||
  mongoose.model<AutoApplySession>("AutoApplySession", AutoApplySessionSchema);
