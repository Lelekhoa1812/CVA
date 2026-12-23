import type { Types } from "mongoose";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { connectToDatabase } from "@/lib/db";
import { DocumentPhotoModel } from "@/lib/models/DocumentPhoto";
import { findBlock } from "./layout";
import type { Design } from "./types";

// Motivation vs Logic:
// Motivation: a photo is personal, can hide where it was taken, and can be a small file that unpacks to gigabytes.
// Logic: the size written in the file is read before anything is unpacked, then the picture is drawn again from its pixels, so only pixels are
// kept. There is one per person. It is printed only by a page that has a place for it, and it is never sent to a model.

export const PICTURE_BYTES = 4_000_000;
const MAX_SIDE = 6_000;
const KEEP_SIDE = 900;

/** Width and height as the file states them, for JPEG and PNG. Null for anything else. */
export function pictureSize(file: Buffer): { width: number; height: number; type: "jpeg" | "png" } | null {
  if (file.length > 24 && file.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { width: file.readUInt32BE(16), height: file.readUInt32BE(20), type: "png" };
  if (file[0] !== 0xff || file[1] !== 0xd8) return null;
  for (let at = 2; at + 9 < file.length;) {
    if (file[at] !== 0xff) return null;
    const marker = file[at + 1];
    if (marker === 0xff) { at += 1; continue; }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: file.readUInt16BE(at + 5), width: file.readUInt16BE(at + 7), type: "jpeg" };
    at += 2 + file.readUInt16BE(at + 2);
  }
  return null;
}

export const PICTURE_PROBLEM = "Use a JPEG or PNG picture up to 4 MB.";
/** Draws a picture again at no more than `side` pixels. Returns null for a file that is not a usable picture. */
export async function redraw(file: Buffer, side: number, type: "jpeg" | "png"): Promise<{ image: Buffer; width: number; height: number; pixels: Uint8ClampedArray } | null> {
  const size = file.length <= PICTURE_BYTES ? pictureSize(file) : null;
  if (!size || !size.width || !size.height || size.width > MAX_SIDE || size.height > MAX_SIDE) return null;
  try {
    const picture = await loadImage(file);
    const scale = Math.min(1, side / Math.max(picture.width, picture.height));
    const [width, height] = [Math.max(1, Math.round(picture.width * scale)), Math.max(1, Math.round(picture.height * scale))];
    const canvas = createCanvas(width, height);
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(picture, 0, 0, width, height);
    return { image: type === "jpeg" ? Buffer.from(await canvas.encode("jpeg", 88)) : Buffer.from(await canvas.encode("png")), width, height, pixels: context.getImageData(0, 0, width, height).data };
  } catch { return null; }
}

/** Saves the photo and returns false when the file is not a usable picture. */
export async function savePhoto(userId: string, file: Buffer): Promise<boolean> {
  const made = await redraw(file, KEEP_SIDE, "jpeg");
  if (!made || Math.min(made.width, made.height) < 150) return false;
  await connectToDatabase();
  await DocumentPhotoModel.updateOne({ userId }, { $set: { image: made.image, width: made.width, height: made.height } }, { upsert: true });
  return true;
}

export async function readPhoto(userId: string | Types.ObjectId): Promise<Buffer | null> {
  await connectToDatabase();
  const found = await DocumentPhotoModel.findOne({ userId }).select("image").lean();
  const image = found?.image as unknown as Buffer | { buffer: Uint8Array } | undefined;
  return image ? (Buffer.isBuffer(image) ? image : Buffer.from(image.buffer)) : null;
}
export async function deletePhoto(userId: string): Promise<void> {
  await connectToDatabase();
  await DocumentPhotoModel.deleteOne({ userId });
}
export async function photoUrl(userId: Types.ObjectId): Promise<string | undefined> {
  const image = await readPhoto(userId);
  return image ? `data:image/jpeg;base64,${image.toString("base64")}` : undefined;
}
/** The photo, only for a design that has a place for it. */
export const photoFor = async (design: Design, userId: Types.ObjectId) => (design.layout && findBlock(design.layout, "photo") ? photoUrl(userId) : undefined);
