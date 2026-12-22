// Motivation vs Logic:
// Motivation: splitting on every full stop broke "St. Vincent's Hospital" and "Dr. Moss" in two, in resumes and in letters.
// Logic: cut only where white space follows . ! or ?, then join pieces again when the stop belongs to an abbreviation or an initial.
// Decimals and version numbers have no space after their stop, so they are never cut. When it is not clear, the text stays joined: a long
// sentence reads better than a broken one.

/** Titles, always followed by a name. Case matters: "a sales rep." can end a sentence. */
const TITLE = /^(?:St|Ste|Mt|Dr|Mr|Mrs|Ms|Mx|Prof|Assoc|Asst|Rev|Hon|Fr|Sr|Capt|Lt|Col|Gen|Sgt|Cpl|Gov|Sen|Rep|Messrs)\.$/;
const MID_SENTENCE = /^(?:e\.?g|i\.?e|cf|viz|vs|incl|approx)\.$/i;
/** Short forms that belong to the number after them, as in "No. 5", "approx. 30" or "Jan. 2020". */
const BEFORE_NUMBER = /^(?:no|nos|p|pp|fig|ref|vol|ch|sec|ver|v|ext|tel|ph|max|min|est|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.$/i;
const COMPANY_PREFIX = /^(?:pty|co|bros)\.$/i;
const COMPANY_SUFFIX = /^(?:ltd|limited|inc|llc)\b/i;
/** "Plan B. Then" ends a sentence, "J. Moss" does not. */
const LETTERED = /^(?:plan|vitamin|grade|level|class|type|group|team|part|section|appendix|stage|block|option|category|schedule)$/i;

function carriesOn(before: string, next: string): boolean {
  if (/^[\p{Ll}&,]/u.test(next)) return true;
  if (/^\d+\.$/.test(before)) return true; // a list number
  const words = before.split(/\s+/);
  const word = (words.at(-1) ?? '').replace(/^[("'\u2018\u201C[]+/, '');
  if (TITLE.test(word) || MID_SENTENCE.test(word)) return true;
  if (/^(?:\p{Lu}\.)+$/u.test(word)) return !LETTERED.test(words.at(-2) ?? '');
  if (BEFORE_NUMBER.test(word)) return /^\d/.test(next);
  return COMPANY_PREFIX.test(word) && COMPANY_SUFFIX.test(next);
}

/** Splits text into sentences. Joining the result with a space gives back the text, apart from white space. */
export function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  for (const piece of text.trim().split(/(?<=[.!?\u2026][)"'\u2019\u201D\]]*)\s+/)) {
    if (!piece) continue;
    const last = sentences.at(-1);
    if (last !== undefined && carriesOn(last, piece)) sentences[sentences.length - 1] = `${last} ${piece}`;
    else sentences.push(piece);
  }
  return sentences;
}
