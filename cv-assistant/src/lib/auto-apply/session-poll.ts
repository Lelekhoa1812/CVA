import { createHash } from "node:crypto";

/** Job list fields the Auto Apply page never reads. The job's own page still returns the long ones. */
export const SESSION_JOB_LIST_EXCLUDE = [
  "userId",
  "sessionId",
  "__v",
  "createdAt",
  "updatedAt",
  "descriptionText",
  "questions",
  "stageHistory",
  "resolutionNotes",
  "requirements",
  "responsibilities",
  "missingRequirements",
  "applicationStrategy",
  "snippet",
  "recommendation",
  "salary",
  "workMode",
  "dedupeKey",
  "sourceJobId",
  "heuristicScore",
  "resolvedAt",
  "preparingStartedAt",
  "approvedAt",
  "appliedAt",
  "attempts",
  "leadId",
  "applyUrlType",
  "postedAt",
  "riskFlags",
  "ats.matchedBy",
  "ats.confidence",
  "agent.screenshot",
  "agent.missing",
  "agent.confirmation",
] as const;

/** Mongoose projection string for the job list, e.g. "-descriptionText -questions ...". */
export const SESSION_JOB_LIST_SELECT = SESSION_JOB_LIST_EXCLUDE.map((field) => `-${field}`).join(" ");

/** Session fields the page never reads on a poll. */
const SESSION_FIELDS_NOT_SENT = ["userId", "__v", "preferences", "selectedGroundTruthIds", "uploadedAdditionalDocumentIds", "sessionGroundTruthSnapshot"] as const;

export function slimSessionForPoll<T extends Record<string, unknown>>(session: T): Omit<T, (typeof SESSION_FIELDS_NOT_SENT)[number]> {
  const copy: Record<string, unknown> = { ...session };
  for (const field of SESSION_FIELDS_NOT_SENT) delete copy[field];
  return copy as Omit<T, (typeof SESSION_FIELDS_NOT_SENT)[number]>;
}

/** A strong ETag for the exact JSON body sent, so an unchanged poll can answer 304 with no body. */
export function sessionEtag(serialised: string): string {
  return `"${createHash("sha1").update(serialised).digest("hex")}"`;
}

/** True when an If-None-Match header (which may list several tags, or be *) already names this ETag. */
export function isUnchanged(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch.split(",").some((tag) => {
    const value = tag.trim().replace(/^W\//, "");
    return value === "*" || value === etag;
  });
}
