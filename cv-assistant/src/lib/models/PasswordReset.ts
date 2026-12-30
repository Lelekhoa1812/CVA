import mongoose, { Schema, InferSchemaType, Model } from 'mongoose';

// One row per reset link that has been sent and not yet used. Only the SHA-256 of the token is stored, so a copy of this collection cannot reset anyone's password.
// A row is deleted when its link is used, when a newer link replaces it, when the account is deleted, and by MongoDB once the link has expired.
const PasswordResetSchema = new Schema({
  tokenHash: { type: String, required: true, unique: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  // Set when a reset takes the link. Cleared again only if the password write fails, so a link that was used is never usable twice.
  usedAt: { type: Date },
});

PasswordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type PasswordReset = InferSchemaType<typeof PasswordResetSchema>;

export const PasswordResetModel: Model<PasswordReset> = mongoose.models.PasswordReset || mongoose.model<PasswordReset>('PasswordReset', PasswordResetSchema);
