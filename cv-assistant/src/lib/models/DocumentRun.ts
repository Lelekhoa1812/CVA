import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

/** One message from the person and the work it started. `state` is the checkpoint and is cleared when the run ends. */
const DocumentRunSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    documentId: { type: Schema.Types.ObjectId, ref: "CareerDocument", required: true },
    instruction: { type: String, required: true },
    status: { type: String, enum: ["running", "done", "failed", "cancelled"], default: "running" },
    step: { type: String, enum: ["brief", "content", "design", "render", "review", "publish"], default: "brief" },
    /** Times the current step has been started. A step that keeps dying is not started for ever. */
    stepStarts: { type: Number, default: 0 },
    /** Who is working on it now, and until when that claim holds without a heartbeat. */
    owner: { type: String, default: "" },
    leaseUntil: { type: Date, default: null },
    claims: { type: Number, default: 0 },
    used: {
      renders: { type: Number, default: 0 },
      reviews: { type: Number, default: 0 },
      modelCalls: { type: Number, default: 0 },
      activeMs: { type: Number, default: 0 },
    },
    message: { type: String, default: "" },
    progress: { type: [{ _id: false, step: String, text: String, at: Date }], default: [] },
    state: { type: Schema.Types.Mixed, default: null },
    reply: { type: String, default: "" },
    versionId: { type: Schema.Types.ObjectId, default: null },
    versionN: { type: Number, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true, minimize: false },
);
DocumentRunSchema.index({ documentId: 1, createdAt: -1 });
// The library asks for runs that stopped part way.
DocumentRunSchema.index({ userId: 1, status: 1 });
// The scheduled sweep looks for runs whose lease has lapsed.
DocumentRunSchema.index({ status: 1, leaseUntil: 1 });

export type DocumentRun = InferSchemaType<typeof DocumentRunSchema>;
export const DocumentRunModel: Model<DocumentRun> = mongoose.models.DocumentRun || mongoose.model<DocumentRun>("DocumentRun", DocumentRunSchema);
