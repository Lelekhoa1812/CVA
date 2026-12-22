// Motivation vs Logic:
// Motivation: a rewrite can promote a person. "Leads a shift at a 60 bed home" became "managing 60-bed facilities": no new figure, tool or name.
// Logic: a verb that claims charge of something is allowed only when the source uses one at least as strong. A noun such as "medication
// management" supports "managing medication" and nothing else. Wording that fails goes back to the person's own.

const CHARGE = /\b(?:manag(?:e|es|ed|er|ers|ing)|overs(?:ee|ees|eeing|aw|een)|supervis(?:e|es|ed|ing|or|ors)|direct(?:ed|s|ing|or|ors)|head(?:ed|ing)? (?:of|up|the)|headed|in charge|r[au]n|runs|running|own(?:ed|er|s)|chief|principal|founde[dr]|quản lý|điều hành|giám sát)\b/i;
const LEAD = /\b(?:lead|leads|led|leader|leaders|leading|chair(?:ed|s|ing)?|captain(?:ed)?|dẫn dắt|trưởng)\b/i;

const CHARGE_CLAIM = /\b(manag(?:e|es|ed|ing)|overs(?:ee|ees|eeing|aw)|supervis(?:e|es|ed|ing)|directed|directing|headed|heading up|spearhead(?:s|ed|ing)?)\b/gi;
const LEAD_CLAIM = /\b(led|leads|lead (?:a|an|the|teams?)\b|leading (?:a|an|the|teams?|\d))/gi;

/** Verbs in the rewrite that put the person in charge of something the source does not. */
export function inventedAuthority(source: string, rewrite: string): string[] {
  const found: string[] = [];
  if (!CHARGE.test(source)) {
    for (const match of rewrite.matchAll(CHARGE_CLAIM)) {
      const objects = rewrite.slice(match.index + match[0].length).toLowerCase().match(/[\p{L}]{4,}/gu)?.slice(0, 3) ?? [];
      const managed = [...source.toLowerCase().matchAll(/([\p{L}]{4,})\s+(?:management|supervision|oversight)\b|\b(?:management|supervision|oversight) of (?:the |a |an )?([\p{L}]{4,})/gu)].map((item) => (item[1] ?? item[2]).slice(0, 6));
      if (!objects.some((item) => managed.includes(item.slice(0, 6)))) found.push(match[1].toLowerCase());
    }
  }
  if (!LEAD.test(source) && !CHARGE.test(source)) for (const match of rewrite.matchAll(LEAD_CLAIM)) found.push(match[1].toLowerCase());
  return [...new Set(found)];
}
