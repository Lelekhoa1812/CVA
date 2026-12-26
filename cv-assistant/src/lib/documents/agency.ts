import { sourceText } from "./facts";
import type { FactSnapshot, TextBlock } from "./types";

// A narrow contradiction check, not a general proof of agency.
// Recognize regular English past-tense actions only in the explicit actor frames below.
const VERB = "(?:[a-z]{3,}ed|deliver(?:ed|s)?|select(?:ed|s)?|complet(?:e|ed|es)|led|lead(?:s)?|made|make(?:s)?|manag(?:e|ed|es)|launch(?:ed|es)?|built|build(?:s)?|wrote|writ(?:e|es)|prepar(?:e|ed|es)|maintain(?:ed|s)?|replac(?:e|ed|es)|approv(?:e|ed|es)|design(?:ed|s)?)";
const ACTOR = "(?:(?:the|my|our)\\s+)?(?:team|group|department|company|project lead|lead|manager|director|supervisor|colleague|engineers|we)";
const stop = new Set("the and for with from into that this after before during their your user its together june july august march april january february september october november december".split(" "));
type Frame = { action: string; objects: Set<string> };
function actionKey(value: string): string {
  const word = value.toLowerCase();
  if (word === "led") return "lead";
  if (word === "built") return "build";
  if (word === "wrote") return "writ";
  if (word === "made" || word === "make" || word === "makes") return "make";
  return word.replace(/(?:ed|es|s|e)$/, "");
}
const frame = (action: string, tail: string): Frame => ({ action: actionKey(action), objects: new Set((tail.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((word) => !stop.has(word)).map((word) => word.slice(0, 5))) });
const parts = (text: string) => text.split(/[;.!?\n]+|\s+and\s+(?=(?:I|we|the team|the group|the manager|the project lead)\b)/i);
const negative = (text: string) => /\b(?:not|never|didn['’]t|doesn['’]t|cannot|couldn['’]t)\b/i.test(text);
function personal(text: string, implied: boolean): Frame[] {
  return parts(text).flatMap((part) => {
    if (negative(part)) return [];
    const start = implied ? "(?:\\bI\\s+|^\\s*)" : "\\bI\\s+";
    const matches = [...part.matchAll(new RegExp(`${start}(${VERB})\\s+([^;.!?]+)`, "gi"))];
    return matches.flatMap((match) => {
      const tail = match[2].split(new RegExp(`\\s+and\\s+(?=${VERB}\\b)`, "i"));
      const result = [frame(match[1], tail[0])];
      for (const next of tail.slice(1)) {
        const item = new RegExp(`^(${VERB})\\s+(.+)`, "i").exec(next);
        if (item) result.push(frame(item[1], item[2]));
      }
      return result;
    });
  });
}
function others(text: string): Frame[] {
  return parts(text).flatMap((part) => {
    if (negative(part)) return [];
    const found: Frame[] = [];
    // Assisting a named lead with an activity does not by itself establish leading that activity.
    for (const match of part.matchAll(/\bI\s+(?:assisted|helped|supported)\s+(?:the\s+)?(?:project\s+)?lead\s+with\s+([^;.!?]+)/gi)) found.push(frame("lead", match[1]));
    for (const match of part.matchAll(new RegExp(`\\b${ACTOR}\\s+(${VERB})\\s+([^;.!?]+)`, "gi"))) {
      const tail = match[2].split(/\s+and\s+I\b/i)[0].split(new RegExp(`\\s+and\\s+(?=${VERB}\\b)`, "i"));
      found.push(frame(match[1], tail[0]));
      for (const next of tail.slice(1)) {
        const item = new RegExp(`^(${VERB})\\s+(.+)`, "i").exec(next);
        if (item) found.push(frame(item[1], item[2]));
      }
    }
    for (const match of part.matchAll(new RegExp(`\\bI\\s+(?:helped|assisted|supported)\\s+${ACTOR}\\s+(?:to\\s+)?(${VERB})\\s+([^;.!?]+)`, "gi"))) found.push(frame(match[1], match[2]));
    for (const match of part.matchAll(new RegExp(`(?:^|,\\s*)(?:the\\s+)?((?:[\\p{L}][\\p{L}-]*\\s+){0,4}[\\p{L}][\\p{L}-]*)\\s+(?:was|were)\\s+(${VERB})(?:\\s+(?:for|to)\\s+me)?\\s+by\\s+${ACTOR}\\b`, "giu"))) found.push(frame(match[2], match[1]));
    return found;
  });
}
function negativePassive(text: string): Frame[] {
  const pattern = new RegExp(`(?:^|,\\s*)(?:the\\s+)?((?:[\\p{L}][\\p{L}-]*\\s+){0,4}[\\p{L}][\\p{L}-]*)\\s+(?:was|were)\\s+not\\s+(${VERB})(?:\\s+(?:for|to)\\s+me)?\\s+by\\s+${ACTOR}\\b`, "giu");
  return parts(text).flatMap((part) => [...part.matchAll(pattern)].map((match) => frame(match[2], match[1])));
}
function passiveRoles(text: string): Array<Frame & { relation: string; actor: string }> {
  const pattern = new RegExp(`(?:^|,\\s*)(?:the\\s+)?((?:[\\p{L}][\\p{L}-]*\\s+){0,4}[\\p{L}][\\p{L}-]*)\\s+(?:was|were)\\s+(${VERB})\\s+(by|for|to)\\s+(${ACTOR})\\b`, "giu");
  return parts(text).flatMap((part) => negative(part) ? [] : [...part.matchAll(pattern)].map((match) => ({ ...frame(match[2], match[1]), relation: match[3].toLowerCase(), actor: match[4].toLowerCase().replace(/^(?:the|my|our)\s+/, "") })));
}
function collaborated(text: string): Frame[] {
  return parts(text).flatMap((part) => {
    if (negative(part)) return [];
    const pattern = new RegExp(`\\bI\\s+worked\\s+(?:with|alongside)\\s+(?:the\\s+)?(?:[\\p{L}-]+\\s+)?team\\s+to\\s+(${VERB})\\s+([^;.!?]+)`, "giu");
    return [...part.matchAll(pattern)].map((match) => frame(match[1], match[2]));
  });
}
// Matching a shared modifier ("customer") is not enough to equate different objects.
const same = (a: Frame, b: Frame) => a.action === b.action && a.objects.size > 0 && a.objects.size === b.objects.size && [...a.objects].every((word) => b.objects.has(word));
// A shorter object needs at least two shared words; an exact object may have one.
const sameWork = (claim: Frame, source: Frame) => same(claim, source) || (claim.action === source.action && claim.objects.size >= 2 && [...claim.objects].every((word) => source.objects.has(word)));
function helpers(text: string): Array<Frame & { role: "helper" | "beneficiary" }> {
  const found: Array<Frame & { role: "helper" | "beneficiary" }> = [];
  for (const part of parts(text)) {
    if (negative(part)) continue;
    const helper = new RegExp(`\\bI\\s+(?:helped|assisted|supported)\\s+${ACTOR}\\s+(?:to\\s+)?(${VERB})\\s+([^;.!?]+)`, "gi");
    const beneficiary = new RegExp(`\\b${ACTOR}\\s+(?:helped|assisted|supported)\\s+me\\s+(?:to\\s+)?(${VERB})\\s+([^;.!?]+)`, "gi");
    for (const match of part.matchAll(helper)) found.push({ ...frame(match[1], match[2]), role: "helper" });
    for (const match of part.matchAll(beneficiary)) found.push({ ...frame(match[1], match[2]), role: "beneficiary" });
  }
  return found;
}
export function uncertainAgency(block: TextBlock, facts: FactSnapshot, implied = true): boolean {
  const owner = /^([ep]\d+)\./.exec(block.id)?.[1];
  const ids = owner ? block.sourceIds.filter((id) => id === owner || /^m\d+$/.test(id)) : block.sourceIds;
  const sources = ids.map((id) => [...facts.experience, ...facts.projects].find((entry) => entry.id === id)?.source ?? sourceText(facts, id));
  const changedPassiveRole = passiveRoles(block.text).some((claim) => sources.some((source) => {
    const candidates = passiveRoles(source).filter((item) => item.actor === claim.actor && same(claim, item));
    return candidates.some((item) => item.relation !== claim.relation) && !candidates.some((item) => item.relation === claim.relation);
  }));
  const reassigned = others(block.text).some((claim) => sources.some((source) => {
    const own = [...personal(source, false), ...collaborated(source)].some((item) => sameWork(claim, item));
    const team = others(source).some((item) => sameWork(claim, item));
    return own && !team;
  }));
  const reversed = helpers(block.text).some((claim) => sources.some((source) => {
    const candidates = helpers(source).filter((item) => same(claim, item));
    return candidates.some((item) => item.role !== claim.role) && !candidates.some((item) => item.role === claim.role);
  }));
  return changedPassiveRole || reassigned || reversed || personal(block.text, implied).some((claim) => sources.some((source) => [...others(source), ...negativePassive(source)].some((other) => same(claim, other)) && !personal(source, false).some((own) => same(claim, own))));
}
