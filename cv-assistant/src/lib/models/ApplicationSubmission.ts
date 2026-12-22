import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

/**
 * One record per person and posting, written BEFORE Submit is pressed. The unique index is what stops a crash, a retry or a later
 * session from sending the same application twice, so nothing else may decide that a posting is free to submit.
 */
const ApplicationSubmissionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    postingKey: { type: String, required: true },
    /** Company and title: a softer match for the same role found through another link. */
    similarKey: { type: String, default: "" },
    jobCandidateId: { type: Schema.Types.ObjectId, ref: "AutoApplyJobCandidate", default: null },
    title: { type: String, default: "" },
    company: { type: String, default: "" },
    /** intent: Submit was about to be pressed. It stays "intent" only if the process died, and is then treated as uncertain. */
    state: { type: String, enum: ["intent", "submitted", "uncertain"], default: "intent" },
    by: { type: String, enum: ["agent", "user"], default: "agent" },
    /** Which run owns this record: only it may settle or release it. */
    attemptId: { type: String, default: "" },
    payloadHash: { type: String, default: "" },
    confirmation: { type: String, default: "" },
    url: { type: String, default: "" },
  },
  { timestamps: true },
);
ApplicationSubmissionSchema.index({ userId: 1, postingKey: 1 }, { unique: true });
ApplicationSubmissionSchema.index({ userId: 1, similarKey: 1 });

export type ApplicationSubmission = InferSchemaType<typeof ApplicationSubmissionSchema>;
export const ApplicationSubmissionModel: Model<ApplicationSubmission> =
  mongoose.models.ApplicationSubmission || mongoose.model<ApplicationSubmission>("ApplicationSubmission", ApplicationSubmissionSchema);
