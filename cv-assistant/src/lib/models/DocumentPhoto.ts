import mongoose, { InferSchemaType, Model, Schema } from "mongoose";

/** The one photo a person may place on their pages. It is redrawn when it is uploaded, so nothing hidden in the original file (such as where it was taken) is kept. */
const DocumentPhotoSchema = new Schema(
  { userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true }, image: { type: Buffer, required: true }, width: { type: Number, required: true }, height: { type: Number, required: true } },
  { timestamps: true },
);

export type DocumentPhoto = InferSchemaType<typeof DocumentPhotoSchema>;
export const DocumentPhotoModel: Model<DocumentPhoto> = mongoose.models.DocumentPhoto || mongoose.model<DocumentPhoto>("DocumentPhoto", DocumentPhotoSchema);
