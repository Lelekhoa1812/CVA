import { hashApplicationPayload } from "./prepare";
import type { DraftAnswer } from "./questions";

/** True when the draft still holds exactly what was approved. Anything else must go back to review before it is used. */
export function draftMatchesApproval(draft: { answers?: unknown; coverLetterText?: string | null; applyUrl?: string | null; payloadHash?: string | null; resumeHash?: string | null; approvedAt?: Date | null }): boolean {
  if (!draft.approvedAt || !draft.payloadHash) return false;
  return draft.payloadHash === hashApplicationPayload({ answers: (draft.answers || []) as DraftAnswer[], coverLetter: draft.coverLetterText || "", applyUrl: draft.applyUrl || "", resumeHash: draft.resumeHash });
}
