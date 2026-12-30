import mongoose, { Schema, InferSchemaType, Model } from 'mongoose';

// One row per sign-out. The record is removed by MongoDB once the token it names would have expired anyway.
const RevokedSessionSchema = new Schema({
  jti: { type: String, required: true, unique: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  expiresAt: { type: Date, required: true },
});

RevokedSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type RevokedSession = InferSchemaType<typeof RevokedSessionSchema>;

export const RevokedSessionModel: Model<RevokedSession> = mongoose.models.RevokedSession || mongoose.model<RevokedSession>('RevokedSession', RevokedSessionSchema);
