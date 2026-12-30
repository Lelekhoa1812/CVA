import { describeClaim, findUnsupportedClaims } from '@/lib/cover-letter-service';
import type { Profile } from '@/lib/models/User';

/**
 * Rule-based warnings for /generate cover letters and employer answers. It reuses the letter guard that Auto Apply already relies on
 * (findUnsupportedClaims), so no model is called. The model claim check still runs beside it; this only adds plain findings the
 * person can act on. Nothing is removed or rewritten here.
 */
const MAX_WARNINGS = 6;

/** An employer answer has no greeting or sign-off. The guard reads the middle paragraphs as the body, so the answer is framed as one. */
export function frameAnswerForCheck(answer: string) {
  return `Dear Hiring Manager\n\n${answer.trim()}\n\nKind regards`;
}

/** One guard finding in plain words, ending "is not in your profile" where that is the problem. */
export function plainWarning(term: string): string {
  const after = (prefix: string) => (term.startsWith(prefix) ? term.slice(prefix.length) : null);
  let value: string | null;
  if ((value = after('echo: '))) return `the wording "${value}" is copied from the job posting, so it is not in your profile`;
  if ((value = after('posting term: '))) return `"${value}" is not in your profile (only the job posting mentions it)`;
  if ((value = after('degree field: '))) return `a degree in ${value} is not in your profile`;
  if ((value = after('project as employer: '))) return `"${value}" is a project in your profile, not an employer`;
  if ((value = after('claims a history with the employer: '))) return `a past connection with the employer ("${value}") is not in your profile`;
  if ((value = after('invented detail: '))) return `the detail "${value}" is not in your profile`;
  if ((value = after('posting name: '))) return `"${value}" is not in your profile (only the job posting mentions it)`;
  if ((value = after('posting wording: '))) return `the wording "${value}" is not in your profile (only the job posting has it)`;
  if ((value = after('credential: '))) return `the credential "${value}" is not in your profile`;
  if ((value = after('duty only the posting mentions: '))) return `"${value}", a duty only the job posting mentions, is not in your profile`;
  if ((value = after('invented count: '))) return `"${value}" is not in your profile`;
  if ((value = after('invented employer: '))) return `work at ${value} is not in your profile`;
  if ((value = after('invented occupation: '))) return `being a ${value} is not in your profile`;
  if ((value = after('not in the profile: '))) return `"${value}" is not in your profile`;
  if ((value = after('employment at '))) return `work at ${value} is not in your profile`;
  return `${describeClaim(term)} is not in your profile`;
}

/** The plain warnings for a drafted letter or employer answer. Empty when nothing is flagged. */
export function studioClaimWarnings(input: {
  text: string;
  kind: 'letter' | 'answer';
  profile?: Partial<Profile> | null;
  company?: string;
  jobDescription?: string;
}): string[] {
  const draft = input.text.trim();
  if (!draft) return [];
  const checked = input.kind === 'answer' ? frameAnswerForCheck(draft) : draft;
  const terms = findUnsupportedClaims(checked, input.profile, input.company, input.jobDescription);
  return [...new Set(terms.map(plainWarning))].slice(0, MAX_WARNINGS);
}
