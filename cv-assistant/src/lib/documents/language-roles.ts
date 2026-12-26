import { splitSentences } from "@/lib/text/sentences";
import { sourceText } from "./facts";
import type { FactSnapshot, TextBlock } from "./types";

// This intentionally handles only two explicitly paired roles in the same sentence.
const LANGUAGE = "(?:English|Mandarin|Spanish|French|German|Italian|Portuguese|Japanese|Arabic|Chinese|Vietnamese|Korean)";
const pair = new RegExp(`^(.+?)\\s+in\\s+(${LANGUAGE})\\s*,?\\s+with\\s+(.+?)\\s+in\\s+(${LANGUAGE})[.!?]?$`, "i");
const normal = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
type Roles = { first: string; firstLanguage: string; second: string; secondLanguage: string };
function roles(text: string): Roles[] {
  return splitSentences(text).flatMap((sentence) => {
    const match = pair.exec(sentence.trim());
    return match ? [{ first: normal(match[1]), firstLanguage: normal(match[2]), second: normal(match[3]), secondLanguage: normal(match[4]) }] : [];
  });
}
export function uncertainLanguageRoles(block: TextBlock, facts: FactSnapshot): boolean {
  const owner = /^([ep]\d+)\./.exec(block.id)?.[1];
  const ids = owner ? block.sourceIds.filter((id) => id === owner || /^m\d+$/.test(id)) : block.sourceIds;
  const known = ids.flatMap((id) => {
    const entry = [...facts.experience, ...facts.projects].find((item) => item.id === id);
    return roles(entry?.source ?? sourceText(facts, id));
  });
  return roles(block.text).some((claim) => {
    const candidates = known.filter((item) => item.first === claim.first && item.second === claim.second && item.firstLanguage !== item.secondLanguage);
    return candidates.some((item) => item.firstLanguage !== claim.firstLanguage || item.secondLanguage !== claim.secondLanguage)
      && !candidates.some((item) => item.firstLanguage === claim.firstLanguage && item.secondLanguage === claim.secondLanguage);
  });
}
