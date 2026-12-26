import { sourceText } from "./facts";
import type { FactSnapshot, TextBlock } from "./types";

// Deliberately limited to explicit approval/authorization actions, not general duty inference.
const APPROVAL = /\b(?:approv(?:e|es|ed|ing)|authori[sz](?:e|es|ed|ing)|sign(?:ed|s|ing)? off(?: on)?)\s+([^;.!?]+?)(?=\s+and\s+(?:I\s+)?(?:\p{L}+ed|led|ran|made)\b|[;.!?]|$)/giu;
const STOP = new Set("the their your our with from into that this those these for and over under after before during".split(" "));
const object = (text: string) => new Set((text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((word) => !STOP.has(word)).map((word) => word.slice(0, 5)));
function approvals(text: string, implied: boolean): Array<Set<string>> {
  return text.split(/[;.!?\n]+|\s+and\s+(?=I\b)/i).flatMap((part) => {
    if (/\b(?:not|never|without|didn['’]t|doesn['’]t|cannot|couldn['’]t)\b/i.test(part)) return [];
    return [...part.matchAll(APPROVAL)].flatMap((match) => {
      const prefix = part.slice(0, match.index).trim();
      const person = /\bI$/i.test(prefix) || (/\band$/i.test(prefix) && /\bI\b/.test(prefix)) || (implied && (!prefix || /^(?:\p{L}+ed|led|ran|built|made|wrote)\b.*\band$/iu.test(prefix)));
      // Resolve only a single explicit object in this exact coordination; leave other pronouns uncertain.
      const antecedent = /^I\s+(?:reviewed|checked|processed)\s+(?:the\s+)?([\p{L}]{4,})\s+and$/iu.exec(prefix)?.[1];
      const words = object(/^them$/i.test(match[1].trim()) && antecedent ? antecedent : match[1]);
      return person && words.size ? [words] : [];
    });
  });
}
const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((word) => b.has(word));
export function uncertainApproval(block: TextBlock, facts: FactSnapshot): boolean {
  const owner = /^([ep]\d+)\./.exec(block.id)?.[1];
  const ids = owner ? block.sourceIds.filter((id) => id === owner || /^m\d+$/.test(id)) : block.sourceIds;
  const known = ids.flatMap((id) => {
    const entry = [...facts.experience, ...facts.projects].find((item) => item.id === id);
    return approvals(entry?.source ?? sourceText(facts, id), true);
  });
  return approvals(block.text, true).some((claim) => !known.some((item) => same(claim, item)));
}
