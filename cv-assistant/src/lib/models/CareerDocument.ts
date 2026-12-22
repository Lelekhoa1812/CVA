import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

/** One resume or cover letter. Its pages live in DocumentVersion; its conversation is the list of DocumentRun records. */
const CareerDocumentSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    kind: { type: String, enum: ["resume", "letter"], required: true },
    title: { type: String, required: true, maxlength: 120 },
    leadId: { type: Schema.Types.ObjectId, ref: "JobLead", default: null },
    jobTitle: { type: String, default: "" },
    company: { type: String, default: "" },
    jobText: { type: String, default: "" },
    currentVersionId: { type: Schema.Types.ObjectId, ref: "DocumentVersion", default: null },
    pageCount: { type: Number, default: 0 },
    /** Highest version number used. Numbers are never reused. */
    versionCounter: { type: Number, default: 0 },
    /** The run that may change this document. One at a time. */
    activeRunId: { type: Schema.Types.ObjectId, ref: "DocumentRun", default: null },
  },
  { timestamps: true },
);
CareerDocumentSchema.index({ userId: 1, updatedAt: -1 });

export type CareerDocument = InferSchemaType<typeof CareerDocumentSchema>;
export const CareerDocumentModel: Model<CareerDocument> = mongoose.models.CareerDocument || mongoose.model<CareerDocument>("CareerDocument", CareerDocumentSchema);
