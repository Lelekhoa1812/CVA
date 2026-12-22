// Motivation vs Logic:
// Motivation: every work-rights question was answered from the applicant's status with the same "Yes", and every sponsorship question with the same
// saved Yes or No, whatever the question asked. "Are there any restrictions on your right to work?" got Yes for a citizen, and "Can you work without
// sponsorship?" got No for someone who needs none. A wrong answer here can end an application, or be a false statement.
// Logic: first decide what a "Yes" would mean for this wording. Only plain wordings are recognised, and each has its own answer. Anything else is
// "unclear" and goes to the applicant. A remembered Yes or No is reused only for a question where Yes means the same thing.

export type YesMeans =
  /** Yes = I may work here. */
  | "has_right"
  /** Yes = I am a citizen (or a citizen or permanent resident). */
  | "is_citizen"
  | "is_citizen_or_pr"
  /** Yes = I need sponsorship. */
  | "needs_sponsorship"
  /** Yes = I do not need sponsorship. */
  | "no_sponsorship_needed"
  /** Yes = my right to work has limits. */
  | "has_restriction"
  /** Yes = I need a permit, visa or authorisation before I can work. */
  | "needs_permit"
  | "unclear";

const ELSEWHERE = /\b(united states|usa|u s|america|united kingdom|uk|britain|england|canada|new zealand|nz|singapore|ireland|germany|france|netherlands|india|hong kong|japan|european union|eu|uae|dubai)\b/;

export function yesMeans(label: string): YesMeans {
  const text = label.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  // Past events and problems with a visa are personal history, not a status.
  if (/\b(refused|denied|cancell?ed|revoked|expir\w*|breach\w*|overstay\w*|deport\w*|removed from)\b/.test(text)) return "unclear";
  if (ELSEWHERE.test(text)) return "unclear";
  const freeOfLimits = /\b(without|no|free of|free from)\b.{0,20}\b(restrict\w*|limit\w*|condition\w*)\b|\bunrestricted\b/.test(text);
  if (!freeOfLimits && /\b(restrict\w*|limit\w*|condition\w*)\b/.test(text)) return "has_restriction";
  if (/\bsponsor\w*\b|\bvisa (assistance|support)\b/.test(text)) {
    if (/\bwithout\b.{0,40}\b(sponsor\w*|visa (assistance|support))\b|\b(not|dont|never|no longer|wont)\b.{0,20}\b(need|require)\b|\bno (sponsorship|visa sponsorship) (is )?(needed|required)\b/.test(text)) return "no_sponsorship_needed";
    if (/\b(need|require|requires|required|requiring|seeking)\b/.test(text)) return "needs_sponsorship";
    return "unclear";
  }
  // "Do you need a work permit?" mentions the right to work, but Yes means the opposite.
  if (/\b(need|require|requires|required)\b.{0,30}\b(permit|visa|authori[sz]ation|approval|permission)\b/.test(text)) return /\b(not|dont|no|without)\b/.test(text) ? "unclear" : "needs_permit";
  if (/\b(not|dont|cannot|cant|unable|never|lack)\b/.test(text)) return "unclear";
  const right = /\b(right|rights|eligib\w*|authori[sz]\w*|entitle\w*|permitted|legally able|permit)\b/.test(text);
  if (/\bcitizen\w*\b/.test(text) && !right) return /\bpermanent residen\w*\b|\bpr\b/.test(text) ? "is_citizen_or_pr" : "is_citizen";
  if (/\bpermanent residen\w*\b/.test(text) && !right) return "unclear";
  return right ? "has_right" : "unclear";
}

type Status = "citizen" | "permanent" | "visa_full" | "limited" | "unknown";
function statusOf(workRights: string): Status {
  const text = workRights.toLowerCase();
  if (!text.trim() || /\b(no|not|requires?|needs?)\b/.test(text)) return "unknown";
  if (/\b(student|working holiday|bridging|limited|restricted|hours|temporary|417|462|500|482)\b/.test(text) && !/unrestricted|full/.test(text)) return "limited";
  if (/\bcitizen/.test(text)) return /\b(new zealand|nz)\b/.test(text) ? "visa_full" : "citizen";
  if (/\bpermanent\b|\bpr\b/.test(text)) return "permanent";
  if (/\b(unrestricted|full|valid|working visa|right to work|authori[sz]ed|yes)\b/.test(text)) return "visa_full";
  return "unknown";
}

/** "Yes", "No", or "" when the saved facts do not settle it and the applicant must answer. */
export function answerWorkRightsYesNo(label: string, saved: { workRights: string; requiresSponsorship: "" | "yes" | "no" }): "Yes" | "No" | "" {
  const status = statusOf(saved.workRights);
  const settled = status === "citizen" || status === "permanent";
  switch (yesMeans(label)) {
    case "needs_sponsorship":
      return saved.requiresSponsorship === "yes" ? "Yes" : saved.requiresSponsorship === "no" ? "No" : settled ? "No" : "";
    case "no_sponsorship_needed":
      return saved.requiresSponsorship === "yes" ? "No" : saved.requiresSponsorship === "no" ? "Yes" : settled ? "Yes" : "";
    case "has_restriction":
    case "needs_permit":
      return settled ? "No" : "";
    case "is_citizen":
      return status === "citizen" ? "Yes" : status === "permanent" ? "No" : "";
    case "is_citizen_or_pr":
      return settled ? "Yes" : "";
    case "has_right": {
      if (settled) return "Yes";
      const unlimited = /\b(without|no)\b.{0,20}\b(restrict|limit|condition)|\bunrestricted\b|\bfull\b/i.test(label);
      if (status === "visa_full") return unlimited && !/unrestricted|full/i.test(saved.workRights) ? "" : "Yes";
      return "";
    }
    default:
      return "";
  }
}
