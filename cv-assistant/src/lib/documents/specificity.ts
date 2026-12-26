import { splitSentences } from "@/lib/text/sentences";
import { sourceText } from "./facts";
import type { FactSnapshot, TextBlock } from "./types";

// These are deliberately bounded checks, not a general semantic proof. A missing or ambiguous
// detail sends a rewrite back to source wording rather than asserting that a paraphrase is false.
const DETAILS: Array<{ name: string; pattern: RegExp }> = [
  { name: "daily", pattern: /\b(?:daily|every day|each day|per day|a day)\b/i },
  { name: "weekly", pattern: /\b(?:weekly|every week|each week|per week|a week)\b/i },
  { name: "biweekly", pattern: /\bbiweekly\b/i },
  { name: "fortnightly", pattern: /\b(?:fortnightly|every fortnight|each fortnight|per fortnight|a fortnight|every (?:two|2) weeks)\b/i },
  { name: "monthly", pattern: /\b(?:monthly|every month|each month|per month|a month)\b/i },
  { name: "every other month", pattern: /\bevery other month\b/i },
  { name: "quarterly", pattern: /\b(?:quarterly|every quarter|each quarter|per quarter|a quarter)\b/i },
  { name: "annually", pattern: /\b(?:annually|annual|yearly|every year|each year|per year|a year)\b/i },
  { name: "finance", pattern: /\b(?:finance|financial)\b/i },
  { name: "health", pattern: /\bhealth\b/i },
  { name: "healthcare", pattern: /\bhealthcare\b/i },
  { name: "retail", pattern: /\bretail\b/i },
  { name: "retail stores", pattern: /\b(?:retail stores?|stores? in retail)\b/i },
];
const NEGATED = /\b(?:not|never|neither|without|no|lacked?|lack(?:ing)?|unable|cannot|can['’]t|don['’]t|didn['’]t|doesn['’]t|haven['’]t|hasn['’]t|hadn['’]t|isn['’]t|wasn['’]t|aren['’]t|weren['’]t|couldn['’]t|wouldn['’]t|won['’]t)\b/i;
const negative = (text: string) => NEGATED.test(text.replace(/\bnot only\b/gi, ""));
const normal = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const STOP = new Set("about across after also and are been each every for from have into more most our per that the their these this through using was were with work works working worked year years day week weeks month quarter fortnight".split(" "));
const stem = (word: string) => word.toLowerCase().slice(0, 5);
const anchors = (text: string) => (text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((word) => !STOP.has(word) && !DETAILS.some(({ pattern }) => pattern.test(word))).map(stem);
const clauses = (text: string) => splitSentences(text).flatMap((sentence) => sentence.split(/\s*[,;]?\s+\b(?:but|however|although|whereas)\b\s*/i)).filter(Boolean);
const claimWords = (text: string) => (text.toLowerCase().match(/\p{L}{3,}/gu) ?? []).filter((word) => !STOP.has(word) && !/^(?:not|never|did|does|has|had|have|was|were|the|and|for|with|without|unable)$/.test(word)).map(stem);
const PERSON = /\b(?:I|[Mm]y\s+(?:work|experience|role|responsibilities|career|background|duties|projects|skills))\b/;
const EVENT_TIME = /\b(before and after|prior to|following|before|after)\s+(?:the\s+|an?\s+)?([\p{L}][\p{L}\p{N}-]{2,})\b/giu;
const AMBIGUOUS_TIME = /\b(?:before|after|prior to|following)\s+or\s+(?:before|after|prior to|following)\s+(?:the\s+|an?\s+)?[\p{L}][\p{L}\p{N}-]{2,}\b/giu;
const AMBIGUOUS_EVENTS = /\b(?:before|after|prior to|following)\s+(?:the\s+|an?\s+)?[\p{L}][\p{L}\p{N}-]{2,}\s+or\s+(?:before|after|prior to|following)\s+(?:the\s+|an?\s+)?[\p{L}][\p{L}\p{N}-]{2,}\b/giu;
const withoutAmbiguousTimes = (text: string) => text.replace(AMBIGUOUS_EVENTS, " ").replace(AMBIGUOUS_TIME, " ");
function temporalUse(text: string, at: number, relation: string, event: string): boolean {
  if (/^(?:and|or|the|this|that)$/i.test(event)) return false;
  if (/^after$/i.test(relation) && /\b(?:look(?:ed|ing)?|take|took|taking)\s*$/i.test(text.slice(0, at))) return false;
  if (/^following$/i.test(relation) && /^(?:guidelines?|instructions?|procedures?|rules?|protocols?|standards?|polic(?:y|ies)|directions?|requirements?)$/i.test(event)) return false;
  return true;
}
function eventTimes(text: string): Array<{ relation: "before" | "after"; event: string }> {
  const clean = withoutAmbiguousTimes(text);
  return [...clean.matchAll(EVENT_TIME)].flatMap((match) => {
    const event = match[2].toLowerCase();
    if (!temporalUse(clean, match.index, match[1], event)) return [];
    const relation = match[1].toLowerCase();
    if (relation === "before and after") return [{ relation: "before" as const, event }, { relation: "after" as const, event }];
    return [{ relation: relation === "before" || relation === "prior to" ? "before" as const : "after" as const, event }];
  });
}
const withoutEventTimes = (text: string) => withoutAmbiguousTimes(text).replace(EVENT_TIME, (whole, relation: string, event: string, at: number, input: string) => temporalUse(input, at, relation, event) ? " " : whole);
const timingAnchors = (text: string) => anchors(withoutEventTimes(text)).filter((word) => !(word === "perce" && /\d+\s*(?:%|percent\b)/i.test(text))).map((word) => /\b(?:complaints|costs|prices|rates|sales|errors)\b/i.test(text) && word === "fell" ? "decre" : word);
const timingClauses = (text: string) => clauses(text).flatMap((clause) => {
  const parts = clause.split(/;\s*|\s+and\s+(?=(?:(?:I|we)\s+)?(?:\p{L}+ed|led|ran|built|wrote|made|held|grew|reported|prepared|before|after|prior to|following)\b)/iu);
  return parts.reduce<string[]>((all, part) => {
    if (all.length && /\bbefore$/i.test(all[all.length - 1]) && /^after\b/i.test(part)) all[all.length - 1] += ` and ${part}`;
    else all.push(part);
    return all;
  }, []);
});

/** Separate a contrast when its second clause explicitly or implicitly continues an I statement. */
export function splitLetterClauses(sentence: string): string[] {
  const parts = sentence.split(/(?:\s*,?\s+but\s+|;\s*(?:however\s+)?(?=(?:I|my)\b)|\s+and\s+(?=(?:I|my)\b))/i);
  if (parts.length === 1) {
    const ambiguous = sentence.split(/\s+and\s+(?=(?:also\s+)?(?:(?:have|had|was|were|am)\s+)?(?:\p{L}+ed|led|ran|built|wrote|made|held|managed|report|manage|work|responsible|experience)\b)/iu);
    if (ambiguous.length === 2 && (negative(sentence) || ambiguous[0].trim().split(/\s+/).length >= 4)) parts.splice(0, 1, ...ambiguous);
  }
  if (parts.length !== 2 || !PERSON.test(parts[0])) return [sentence];
  const next = parts[1].trim();
  const continuation = /^(?:(?:I|my)\b|(?:also\s+)?(?:(?:have|had|was|were|am)\s+)?(?:\p{L}+ed|led|ran|built|wrote|made|held|managed|report|manage|work|responsible|experience)\b)/iu.test(next);
  if (!continuation) return [sentence];
  const first = /[.!?]$/.test(parts[0]) ? parts[0] : `${parts[0]}.`;
  const subject = parts[0].match(/\b[Mm]y\s+(?:work|experience|role|responsibilities|career|background|duties|projects|skills)\b/)?.[0] ?? "I";
  return [first, /^(?:I|my)\b/i.test(next) ? next : `${subject} ${next}`];
}

/** Explicit first-person factual clauses; wishes, applications and honest gaps are not experience claims. */
export function personalClaims(text: string): string[] {
  return splitSentences(text).flatMap(splitLetterClauses).flatMap((sentence) => sentence.split(/\s*[,;]?\s+\b(?:but|however|whereas)\b\s*|\s*,?\s+and\s+(?=I\b)/i)).flatMap((clause) => {
    const at = clause.search(PERSON);
    if (at < 0) return [];
    const claim = clause.slice(at).trim();
    if (negative(claim) || /^I(?: would| will| hope| want| wish| plan| look| thank| welcome| seek| admire| appreciate| value|['’]d)(?:\s|\b)/i.test(claim) || /^I(?:['’]m| am| have been)?\s+(?:applying|keen|eager|interested|excited|looking|learning)\b/i.test(claim)) return [];
    return [claim];
  });
}

/** A supported detail must appear in a cited source clause about the same work, with compatible polarity. */
export function uncertainSpecificity(block: TextBlock, facts: FactSnapshot): string | null {
  const owner = /^([ep]\d+)\./.exec(block.id)?.[1];
  const ids = owner ? block.sourceIds.filter((id) => id === owner || /^m\d+$/.test(id)) : block.sourceIds;
  const descriptions = ids.flatMap((id) => {
    const entry = [...facts.experience, ...facts.projects].find((item) => item.id === id);
    return entry ? [entry.source] : [sourceText(facts, id)];
  });
  const sources = descriptions.flatMap(clauses);
  const timingSources = descriptions.flatMap(timingClauses);
  for (const claim of clauses(block.text)) {
    // Do not infer the scope of a negation within a paraphrase or a coordinated clause.
    const withoutFirstPerson = (text: string) => normal(text).replace(/^i\s+/, "");
    if (negative(claim) && !sources.some((source) => withoutFirstPerson(source) === withoutFirstPerson(claim))) return "a negative claim";
    // A few identical words can describe the opposite of a negated fact. Match the whole
    // positive claim against the words after the negation, not merely the isolated word.
    if (!negative(claim)) {
      const terms = [...new Set(claimWords(claim))];
      const contradicted = terms.length >= 2 && sources.some((source) => {
        // An explicit new subject may introduce a positive action; keep ambiguous continuations together.
        return source.split(/;\s*(?=I\b|(?:not|never|without|no|unable)\b)|\s+and\s+(?=I\b)/i).some((part) => {
          const tail = part.match(/\b(?:not(?! only\b)|never|without|no|unable to)\s+(.+)/i)?.[1];
          const words = new Set(claimWords(tail ?? ""));
          return tail && terms.every((term) => words.has(term));
        });
      });
      if (contradicted) return "a claim contradicted by the cited wording";
    }
    const known = new Set(anchors(claim));
    const timingKnown = new Set(timingAnchors(claim));
    const times = eventTimes(claim);
    const exactTiming = sources.some((source) => withoutFirstPerson(source) === withoutFirstPerson(claim));
    if ((claim.match(AMBIGUOUS_TIME) || claim.match(AMBIGUOUS_EVENTS)) && !exactTiming) return "ambiguous event timing";
    if (times.length > 1 && !exactTiming) return "complex event timing";
    for (const time of exactTiming ? [] : times) {
      const supported = timingKnown.size > 0 && timingSources.some((source) => {
        const sourceWords = new Set(timingAnchors(source));
        return negative(claim) === negative(source) && eventTimes(source).some((item) => item.relation === time.relation && item.event === time.event) && [...timingKnown].every((word) => sourceWords.has(word));
      });
      if (!supported) return `timing around ${time.event}`;
    }
    for (const detail of DETAILS.filter(({ pattern }) => pattern.test(claim))) {
      const supported = known.size > 0 && sources.some((source) => {
        const sourceWords = new Set(anchors(source));
        return detail.pattern.test(source) && negative(claim) === negative(source) && [...known].every((word) => sourceWords.has(word));
      });
      if (!supported) return detail.name;
    }
  }
  return null;
}
