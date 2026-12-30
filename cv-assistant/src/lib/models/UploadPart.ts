import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

// A piece of a CV upload too big for one request. Parts are removed once the file is joined, and anything left over expires after ten minutes.
const UploadPartSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    uploadId: { type: String, required: true },
    index: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 2, max: 3 },
    data: { type: Buffer, required: true },
    createdAt: { type: Date, default: Date.now },
  },
);

UploadPartSchema.index({ userId: 1, uploadId: 1, index: 1 }, { unique: true });
UploadPartSchema.index({ createdAt: 1 }, { expireAfterSeconds: 600 });

export type UploadPart = InferSchemaType<typeof UploadPartSchema>;

export const UploadPartModel: Model<UploadPart> =
  mongoose.models.UploadPart || mongoose.model<UploadPart>("UploadPart", UploadPartSchema);
