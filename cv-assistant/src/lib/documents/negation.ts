// Motivation vs Logic:
// Motivation: "don't remove the email" contains "remove the email". Reading only the exact part does the opposite of what was asked.
// Logic: look at the words before the exact part, back to where its clause starts, and say whether it is asked for, refused, or unclear.
// Unclear parts are left for the model.

export type Reading = { reading: "asked" | "refused" | "unclear"; /** The words that refuse, as positions in the text. */ by: Array<[number, number]> };

const VERB = "(?:(?:please|also|just|then|i want|i'd like|let's) )*(?:make|use|using|put|keep|set|change|move|place|add|hide|show|remove|drop|delete|give|let|have|turn|switch|include|list|leave|take|bring|fit|limit|shorten|swap|go|cut|choose|pick|try|i|i'd|it)\\b";
const BOUNDARY = new RegExp(`[.;:!?](?=\\s|$)|,|\\b(?:but|then|instead(?! of)|except|apart from|other than|because|just|only|while)\\b|\\band(?= ${VERB})`, "gi");
const NOT = /\b(?:don't|dont|do not|never|no longer|must not|mustn't|should not|shouldn't|not|avoid|stop|hate|dislike|can't stand|cannot stand|sick of|tired of|fed up with)\b/gi;
/** These refuse only what comes straight after them. */
const JUST_BEFORE = /\b(?:no|without|instead of|rather than|get rid of|remove|drop|lose)(?: \w+ing| more)?(?: (?:the|a|an|any|my))*\s*$/i;
/** "Don't forget to", "why not": the words of a refusal, but a request. */
const REQUEST = /\b(?:don't|dont|do not|never) (?:forget|hesitate|mind)\b|\bwhy (?:not|don't)\b|\bnot only\b/gi;
/** "It is not one page" may be a complaint or a wish, and "don't change the navy headings" means keep them. */
const UNCLEAR = /\b(?:is|are|was|were|does|did|has|have|it's|that's) not\b|\b(?:isn't|aren't|wasn't|doesn't|didn't|hasn't)\b|\bnot sure\b|\b(?:don't|dont|do not|never|not) (?:change|touch|alter|replace|move|swap|edit|affect|reduce)\b|\b(?:from|than|less)(?: (?:the|a|any))?\s*$/i;

/** Whether a comma only separates the items of a refused list, as in "don't use navy, Georgia or a sidebar". */
function listComma(text: string, at: number): boolean {
  const tail = text.slice(at + 1).match(/^[^.;!?]*?\bn?or\b/i)?.[0];
  return Boolean(tail) && !new RegExp(`\\b${VERB}`, "i").test(tail!);
}

export function readRequest(text: string, at: number): Reading {
  let start = 0;
  for (const match of text.matchAll(BOUNDARY)) {
    if (match.index + match[0].length > at) break;
    if (match[0] !== "," || !listComma(text, match.index)) start = match.index + match[0].length;
  }
  const clause = text.slice(start, at).replace(REQUEST, (words) => " ".repeat(words.length));
  if (UNCLEAR.test(clause)) return { reading: "unclear", by: [] };
  const by = [...clause.matchAll(NOT)].slice(0, 1).concat([clause.match(JUST_BEFORE)].filter((item) => item !== null) as RegExpExecArray[]).map((match): [number, number] => [start + match.index, start + match.index + match[0].length]);
  return { reading: by.length === 1 ? "refused" : "asked", by };
}
