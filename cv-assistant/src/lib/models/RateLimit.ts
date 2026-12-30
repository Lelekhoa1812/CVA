import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

// One fixed-window counter shared by every server instance. _id is the SHA-256 of the limit key: keys hold usernames and IP addresses,
// so the raw key is never stored. There is deliberately no userId; this holds counters, not a person's data, so account export and deletion skip it.
const RateLimitSchema = new Schema(
  {
    _id: { type: String, required: true },
    count: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);

// Mongo removes a counter once its window has ended; the limiter also treats an ended window as empty, so the delay does not matter.
RateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type RateLimit = InferSchemaType<typeof RateLimitSchema>;

export const RateLimitModel: Model<RateLimit> =
  mongoose.models.RateLimit || mongoose.model<RateLimit>("RateLimit", RateLimitSchema);
