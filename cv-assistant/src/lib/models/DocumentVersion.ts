import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

/**
 * A finished set of pages. Never edited after it is published, apart from the pin. While a run is working its drafts are kept here as
 * candidates (n is null) so a restarted run can pick up a page it has already printed. Page images are made from the PDF when asked for,
 * which keeps a version at roughly 50 KB.
 */
const DocumentVersionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    documentId: { type: Schema.Types.ObjectId, ref: "CareerDocument", required: true },
    runId: { type: Schema.Types.ObjectId, ref: "DocumentRun", default: null },
    status: { type: String, enum: ["candidate", "published"], required: true },
    n: { type: Number, default: null },
    attempt: { type: Number, default: 0 },
    parentId: { type: Schema.Types.ObjectId, default: null },
    content: { type: Schema.Types.Mixed, required: true },
    design: { type: Schema.Types.Mixed, required: true },
    facts: { type: Schema.Types.Mixed, required: true },
    maxPages: { type: Number, default: null },
    checks: { type: Schema.Types.Mixed, default: null },
    review: { type: Schema.Types.Mixed, default: null },
    engine: { type: String, enum: ["designed", "basic"], default: "designed" },
    note: { type: String, default: "" },
    changes: { type: [String], default: [] },
    warnings: { type: [String], default: [] },
    pageCount: { type: Number, default: 0 },
    /** Spacing level used by Chromium, saved so the worker can repeat the decision to restore cut lines. */
    fit: { type: Number, default: undefined },
    pinned: { type: Boolean, default: false },
    pdf: { type: Buffer, required: true },
    /** The same words in one column, made the first time a form needs it. */
    plainPdf: { type: Buffer, default: undefined },
    /** The lines a version lists as left out, saved when it is written so a list never has to read its content. Missing on versions saved before this field existed. */
    omittedLines: { type: [Schema.Types.Mixed], default: undefined },
    /** A short fingerprint of the facts the version was made from, so the list can tell whether the profile has moved on. Missing on older versions. */
    factsHash: { type: String, default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false }, minimize: false },
);
DocumentVersionSchema.index({ documentId: 1, n: -1 }, { unique: true, partialFilterExpression: { n: { $type: "number" } } });
/** The version list: one document's published versions, newest first. */
DocumentVersionSchema.index({ userId: 1, documentId: 1, status: 1, n: -1 });
DocumentVersionSchema.index({ runId: 1, attempt: 1 }, { unique: true, partialFilterExpression: { runId: { $type: "objectId" } } });

export type DocumentVersion = InferSchemaType<typeof DocumentVersionSchema>;
export const DocumentVersionModel: Model<DocumentVersion> = mongoose.models.DocumentVersion || mongoose.model<DocumentVersion>("DocumentVersion", DocumentVersionSchema);
