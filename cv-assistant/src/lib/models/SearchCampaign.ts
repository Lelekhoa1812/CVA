import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

const SearchCampaignQuerySchema = new Schema(
  {
    jobTitle: { type: String, required: true },
    location: { type: String, required: true },
    filters: { type: Schema.Types.Mixed, default: {} },
    maxResultsPerSource: { type: Number, default: 50 },
    selectedSources: { type: [String], default: [] },
    searchInstruction: { type: String, default: "" },
    instructionExpansion: { type: Schema.Types.Mixed, default: null },
    advancedSearchSession: { type: Schema.Types.Mixed, default: null },
  },
  { _id: false },
);

const SearchCampaignSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    status: {
      type: String,
      enum: ["active", "completed", "failed", "canceled"],
      default: "active",
      index: true,
    },
    query: { type: SearchCampaignQuerySchema, required: true },
    totalResults: { type: Number, default: 0 },
    blockedSources: { type: [String], default: [] },
    errorMessage: { type: String, default: "" },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
    /** Present only while the person wants to hear about new jobs for this search. `lib/search/alerts.ts` owns it. */
    alert: {
      type: new Schema({
        on: { type: Boolean, default: true },
        /** One alert for each distinct search, however often it was run. */
        key: { type: String, required: true },
        checkedAt: { type: Date, required: true },
        /** When the person last had the app open. Alerts pause when this gets old. */
        openedAt: { type: Date, required: true },
        newIds: { type: [Schema.Types.ObjectId], default: [] },
        /** The last batch they looked at, so the page is not empty after a reload. */
        shownIds: { type: [Schema.Types.ObjectId], default: [] },
        /** Boards that did not answer at the last check. */
        quiet: { type: [String], default: [] },
        /** Boards the time limit cut off before they gave an answer. They are searched again on the next pass. */
        pending: { type: [String], default: [] },
        /** Passes in a row that ended with boards still pending. */
        resumes: { type: Number, default: 0 },
      }, { _id: false }),
      default: undefined,
    },
  },
  { timestamps: true },
);
SearchCampaignSchema.index({ userId: 1, "alert.key": 1 }, { unique: true, partialFilterExpression: { "alert.key": { $exists: true } } });
SearchCampaignSchema.index({ "alert.checkedAt": 1 }, { partialFilterExpression: { "alert.on": true } });

export type SearchCampaign = InferSchemaType<typeof SearchCampaignSchema>;

export const SearchCampaignModel: Model<SearchCampaign> =
  mongoose.models.SearchCampaign ||
  mongoose.model<SearchCampaign>("SearchCampaign", SearchCampaignSchema);
