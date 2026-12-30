import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

/**
 * Holds a username in lower case for the account that owns it. A unique index on the lower-case key means two sign-ups that differ only by case
 * cannot both be saved, even when they are sent at the same instant. Existing accounts have no claim until they are touched, so they are still
 * checked by name (see lib/account/names.ts). The claim is removed with the account, and when creating the account fails.
 */
const UsernameClaimSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

export type UsernameClaim = InferSchemaType<typeof UsernameClaimSchema>;

export const UsernameClaimModel: Model<UsernameClaim> =
  mongoose.models.UsernameClaim || mongoose.model<UsernameClaim>("UsernameClaim", UsernameClaimSchema);
