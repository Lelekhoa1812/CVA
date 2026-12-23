// Shared with the page, so it has no server imports.
export const ENOUGH_TO_JUDGE = 10;
export type OutcomeRow = { label: string; detail: string; applications: number; replies: number; interviews: number; tooFew: boolean };
export type Outcomes = { total: { applications: number; replies: number; interviews: number }; boards: OutcomeRow[]; resumes: OutcomeRow[]; unknownResume: number };

/** Counts only. "2 of 9 got a reply" is what happened; a percentage would read as what will happen. */
export const replyText = (row: { applications: number; replies: number }) => `${row.replies} of ${row.applications} got a reply`;
export const interviewText = (row: { applications: number; interviews: number }) => `${row.interviews} of ${row.applications} got an interview`;
export const TOO_FEW = `Too few to judge. Wait until there are at least ${ENOUGH_TO_JUDGE}.`;
