import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

const JobLeadSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    campaignIds: { type: [Schema.Types.ObjectId], ref: "SearchCampaign", default: [] },
    source: { type: String, default: "", index: true },
    dedupeKey: { type: String, required: true },
    title: { type: String, default: "" },
    company: { type: String, default: "" },
    location: { type: String, default: "" },
    postedText: { type: String, default: "" },
    snippet: { type: String, default: "" },
    listingUrl: { type: String, default: "" },
    applicationUrl: { type: String, default: "" },
    applicationUrlType: { type: String, default: "listing" },
    searchQueryMatch: { type: String, default: "partial" },
    lifecycleState: {
      type: String,
      enum: ["lead_found", "enriched", "scored", "tailored", "exported", "tracked", "followup_due"],
      default: "lead_found",
      index: true,
    },
    liveStatus: {
      type: String,
      enum: ["unknown", "active", "expired", "uncertain"],
      default: "unknown",
    },
    canonicalJobDescription: { type: String, default: "" },
    /** LLM-extracted job understanding (v2). Legacy leads may omit this. */
    jobUnderstanding: { type: Schema.Types.Mixed, default: null },
    extractedKeywords: { type: [String], default: [] },
    salaryText: { type: String, default: "" },
    remotePolicy: { type: String, default: "" },
    employmentType: { type: String, default: "" },
    companySignals: { type: [String], default: [] },
    fitScore: { type: Number, default: 0 },
    recommendation: {
      type: String,
      enum: ["unscored", "prioritize", "consider", "skip"],
      default: "unscored",
    },
    /** Present only once the person tracks the job; a bare search result has none. */
    track: {
      type: new Schema({
        stage: { type: String, enum: ["saved", "applied", "interview", "offer", "rejected", "withdrawn"], required: true },
        notes: { type: String, default: "" },
        followUpOn: { type: String, default: null },
        /** An instant, so a calendar in any time zone shows the right hour. */
        interviewAt: { type: Date, default: null },
        /** The follow-up day and interview moment this entry had before its last move or clearing, for a cancellation file. One step back only. */
        calendarBefore: { type: new Schema({ interviewAt: { type: Date, default: null }, followUpOn: { type: String, default: null } }, { _id: false }), default: undefined },
        /** Which resume went out, copied here so the record outlives the Auto Apply search it came from. */
        resume: { type: new Schema({ name: String, hash: String }, { _id: false }), default: undefined },
        letter: { type: new Schema({ name: String, hash: String }, { _id: false }), default: undefined },
        /** The terms offered, for comparing one offer with another. */
        offer: { type: new Schema({ salary: Number, includesSuper: Boolean, superRate: Number, bonus: Number, extras: Number, leaveDays: Number, hours: Number, note: String }, { _id: false }), default: undefined },
        appliedAt: { type: Date, default: null },
        updatedAt: { type: Date, default: Date.now },
        history: { type: [new Schema({ stage: String, at: Date }, { _id: false })], default: [] },
      }, { _id: false }),
      default: undefined,
    },
    lastSeenAt: { type: Date, default: Date.now },
    lastWorkflowAt: { type: Date, default: null },
  },
  { timestamps: true },
);

JobLeadSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true });
JobLeadSchema.index({ userId: 1, "track.stage": 1, "track.updatedAt": -1 });
JobLeadSchema.index({ userId: 1, "track.stage": 1, _id: -1 });
JobLeadSchema.index({ userId: 1, updatedAt: -1 });
/** Search results: the ones with no stage, newest first. Without the stage in the key, every tracked job was read to find them. */
JobLeadSchema.index({ userId: 1, "track.stage": 1, updatedAt: -1 });

export type JobLead = InferSchemaType<typeof JobLeadSchema>;

export const JobLeadModel: Model<JobLead> =
  mongoose.models.JobLead || mongoose.model<JobLead>("JobLead", JobLeadSchema);
