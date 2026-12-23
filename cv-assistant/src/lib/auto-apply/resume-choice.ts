import type { Profile } from "@/lib/models/User";
import { CareerDocumentModel } from "@/lib/models/CareerDocument";
import { DocumentVersionModel } from "@/lib/models/DocumentVersion";
import { buildResumeHtml } from "./agent";
import { sha256 } from "./prepare";

export type LockedResume = { resumeHtml: string; resumePdf: Buffer | null; resumeName: string; resumeHash: string; note: string };

/** A chosen resume that is not there (deleted since, or never this person's) is not kept: the page shows "plain resume" for it. */
export async function ownedResumeId(userId: string, documentId: string | undefined): Promise<string> {
  return documentId && (await CareerDocumentModel.exists({ _id: documentId, userId, kind: "resume" })) ? documentId : "";
}

/**
 * The resume an application will send, fixed when it is prepared. It is a copy, so a later change to the document, or deleting it, cannot
 * change what the applicant approved. A document that cannot be used falls back to the plain resume and says so.
 */
export async function lockResume(userId: string, documentId: string | undefined, profile: Partial<Profile> | null | undefined): Promise<LockedResume> {
  if (documentId) {
    const document = await CareerDocumentModel.findOne({ _id: documentId, userId, kind: "resume" }).select("title currentVersionId").lean();
    const version = document?.currentVersionId ? await DocumentVersionModel.findOne({ _id: document.currentVersionId, userId, status: "published" }).select("pdf").lean() : null;
    // A lean read returns the driver's Binary, not a Buffer.
    const raw = version?.pdf as unknown as Buffer | { buffer: Uint8Array } | undefined;
    const pdf = raw ? (Buffer.isBuffer(raw) ? raw : Buffer.from(raw.buffer)) : null;
    if (document && pdf?.subarray(0, 5).toString() === "%PDF-") return { resumeHtml: "", resumePdf: pdf, resumeName: document.title, resumeHash: sha256(pdf), note: "" };
  }
  const resumeHtml = buildResumeHtml(profile || {});
  return { resumeHtml, resumePdf: null, resumeName: "Plain resume from your profile", resumeHash: sha256(resumeHtml), note: documentId ? "The resume you chose could not be used, so a plain one from your profile is attached. Choose another in the Brief and use Re-prepare." : "" };
}
