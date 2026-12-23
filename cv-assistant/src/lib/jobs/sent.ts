import { isValidObjectId } from "mongoose";
import { CareerDocumentModel } from "@/lib/models/CareerDocument";

export type SentChoice = { documentId: string } | { name: string } | null;
export type Sent = { name: string; hash: string };

/**
 * What to store for a resume or letter the person says they sent. A library document is recorded as the version it is at now, so later edits
 * do not change the record. Returns undefined when the document is not theirs or has no finished version.
 */
export async function sentRecord(userId: string, kind: "resume" | "letter", choice: SentChoice): Promise<Sent | null | undefined> {
  if (!choice) return null;
  if ("name" in choice) return { name: choice.name, hash: `text:${choice.name.toLowerCase().replace(/\s+/g, " ")}` };
  if (!isValidObjectId(choice.documentId)) return undefined;
  const document = await CareerDocumentModel.findOne({ _id: choice.documentId, userId, kind }).select("title currentVersionId").lean();
  if (!document?.currentVersionId) return undefined;
  const { DocumentVersionModel } = await import("@/lib/models/DocumentVersion");
  const version = await DocumentVersionModel.findOne({ _id: document.currentVersionId, userId }).select("n").lean();
  if (!version) return undefined;
  return { name: `${document.title}, version ${version.n}`.slice(0, 200), hash: `doc:${version._id}` };
}
