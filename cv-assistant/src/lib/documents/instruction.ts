import { COLOUR_NAMES, parseColour } from "./colour";
import { FONT_NAMES } from "./font-catalog";
import { SEEDS } from "./templates";
import type { Brief, ContactField, SectionId } from "./types";

// Motivation vs Logic:
// Motivation: "make it one page, navy headings, Georgia, projects before experience" is exact. A model may drop one of the four.
// Logic: code reads the exact requirements itself. They always win over the model's choices, and when nothing else is left in the message the
// request is carried out without any model at all.

const SECTION_WORDS: Array<[SectionId, string]> = [
  ["summary", "(?:profile|summary|about(?: me)?|introduction|intro|overview)(?: section| statement| paragraph)?"],
  ["experience", "(?:work |professional |my )?(?:experience|employment|work history|jobs|roles|career history)(?: section)?"],
  ["projects", "projects?(?: section)?"],
  ["education", "(?:education|study|studies|qualifications?|degree)(?: section)?"],
  ["skills", "(?:technical |key |my )?skills(?: section)?"],
  ["languages", "languages?(?: section)?"],
];
const ANY_SECTION = SECTION_WORDS.map(([, pattern]) => pattern).join("|");
const sectionOf = (text: string): SectionId | null => SECTION_WORDS.find(([, pattern]) => new RegExp(`^(?:the |my )?${pattern}$`, "i").test(text.trim()))?.[0] ?? null;
const COUNTS: Record<string, number> = { one: 1, single: 1, "1": 1, two: 2, "2": 2, three: 3, "3": 3, four: 4, "4": 4 };
const CONTACT_WORDS: Array<[ContactField, string]> = [["phone", "phone(?: number)?|mobile(?: number)?"], ["email", "e-?mail(?: address)?"], ["linkedin", "linked ?in(?: link| url| profile)?"], ["website", "website|portfolio link|web address"]];
const HEADING_WORDS = "(?:headings?|headers?|section (?:names|titles|headings?)|titles?)";
const NOT_BEFORE = /(?:\bnot|\bno|\bnever|\bfrom|\bthan|\bwithout|\binstead of|\bremove(?: the)?|\bavoid|\bless)\s+(?:the\s+|a\s+|any\s+)?$/i;
/** Names that are also everyday words need "font" next to them. */
const EVERYDAY = new Set(["times", "optima", "charter", "plex", "franklin", "cooper", "mono", "courier", "courier new", "inter", "monospace", "lora"]);
const FILLER = new Set("a an and also the to it its it's this that my me i i'd want would like please can could you make made use using with in on of for so is are be have put set change switch turn give keep get let let's into onto then all everything whole fit fits fitted resume résumé cv letter cover document page style font typeface text body colour color coloured colored accent accents heading headings header headers section sections title titles name names look now just only size sized paper format by at up same but instead them they should need needs must limit limited down back shrink squeeze reduce thanks thank hi hello line lines rule rules layout column columns as well too us".split(" "));

export function parseInstruction(message: string): Brief {
  const text = message.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
  let rest = ` ${text} `;
  const wants: Brief["wants"] = {};
  let maxPages: number | null | undefined;
  /** Finds a pattern, removes it from what is left to understand, and returns it. */
  const take = (pattern: RegExp): RegExpMatchArray | null => {
    const flags = pattern.flags.includes("i") ? pattern : new RegExp(pattern.source, `${pattern.flags}i`);
    const match = rest.match(flags);
    if (!match || match.index === undefined || NOT_BEFORE.test(rest.slice(0, match.index))) return null;
    rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`;
    return match;
  };

  const undo = /^(?:please )?(?:undo(?: that| it| the last change)?|revert(?: that| it)?|go back(?: to (?:the )?(?:previous|last)(?: version| one)?)?)[.!]?$/i.test(text);

  if (take(/\b(?:no|remove the|lift the|drop the) page limit\b|\bas many pages as (?:it )?needs?\b|\bany length\b/)) maxPages = null;
  const pages = take(/\b(?:(?:no more than|at most|maximum(?: of)?|max|up to|exactly|within|under)\s+)?(one|single|two|three|four|[1-4])[- ]?(?:a4 )?(?:pages?|pagers?)\b(?: (?:max(?:imum)?|only|long))?/);
  if (pages) maxPages = COUNTS[pages[1].toLowerCase()];
  if (take(/\b(?:us |american )?letter[- ](?:size(?:d)?|paper|format)\b(?: paper)?|\bus letter\b/)) wants.page = "Letter";
  else if (take(/\ba4(?:[- ](?:size(?:d)?|paper|format))?\b/)) wants.page = "A4";
  if (take(/\b(?:single|one|1)[- ]columns?\b(?: layout)?|\b(?:no|remove the|drop the|without (?:the|a)) (?:sidebar|side ?panel|second column|columns?|two columns)\b/)) wants.columns = 1;
  else if (take(/\b(?:two|2|double)[- ]columns?\b(?: layout)?|\b(?:with )?(?:a )?(?:coloured |tinted |left |right )?(?:sidebar|side ?panel)\b/)) wants.columns = 2;
  const size = take(/\b(\d{1,2}(?:\.\d+)?) ?(?:pt|points?)\b(?: (?:font|text|body|type))?/);
  if (size) wants.size = Number(size[1]);

  // Fonts.
  for (const font of FONT_NAMES) {
    const name = font.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const near = EVERYDAY.has(font.name) ? new RegExp(`\\b${name} (?:font|typeface)\\b(?: (?:for|on|in) (?:the |all )?${HEADING_WORDS})?|\\bfont (?:to |is |should be )?${name}\\b`) : null;
    const headings = take(new RegExp(`\\b${name}(?: font| typeface)? (?:(?:for|on|in) (?:the |all )?)?${HEADING_WORDS}\\b|\\b${HEADING_WORDS} (?:(?:set|written) )?(?:in|to|use|using) (?:the )?${name}\\b(?: font)?`));
    if (headings) { wants.headingFont ??= font.id; continue; }
    const body = take(new RegExp(`\\b${name}(?: font| typeface)? (?:for|on|in) (?:the )?(?:body|text|rest|everything else)\\b(?: text)?|\\bbody(?: text)? (?:in|to) ${name}\\b`));
    if (body) { wants.bodyFont ??= font.id; continue; }
    const plain = take(near ?? new RegExp(`\\b${name}\\b(?: font| typeface)?`));
    if (plain) { wants.bodyFont ??= font.id; wants.headingFont ??= font.id; }
  }

  // Colours. A colour word counts only next to a word that shows it is about colour.
  const colours = `(?:${COLOUR_NAMES.map((name) => name.replace(/ /g, "[ -]")).join("|")}|#[0-9a-f]{6}|#[0-9a-f]{3})`;
  const shade = "(?:(?:dark|deep|soft|muted|rich|bright|subtle) )?";
  const headed = take(new RegExp(`(?<![\\w#])${shade}(${colours}) (?:coloured |colored )?${HEADING_WORDS}\\b|\\b${HEADING_WORDS} (?:should be |to be |to |in |be |are )?${shade}(${colours})(?!\\w)`));
  const accent = headed ?? take(new RegExp(`(?<![\\w#])${shade}(${colours}) (?:accents?|colou?rs?|theme|highlights?|lines?|rules?|details?|header|band|tones?)\\b|\\b(?:in|to|make it|use|using|accents?|colou?r(?: scheme)?(?: to| of)?|theme|with) (?:a )?${shade}(${colours})(?!\\w)`));
  if (accent) {
    const raw = (accent[1] || accent[2]).toLowerCase().replace(/-/g, " ");
    const dark = /\b(dark|deep)\b/i.test(accent[0]) ? parseColour(`dark ${raw}`) : null;
    wants.accent = dark ?? parseColour(raw) ?? undefined;
    if (headed) wants.colourHeadings = true;
  }

  // Section order.
  const pair = new RegExp(`\\b(?:put |move |place |show |list )?(?:the |my )?(${ANY_SECTION}) (?:to be |go |goes |come |comes )?(before|above|ahead of|after|below|under) (?:the |my )?(${ANY_SECTION})\\b`);
  for (let match = take(pair); match; match = take(pair)) {
    const a = sectionOf(match[1]);
    const b = sectionOf(match[3]);
    if (a && b && a !== b) (wants.before ??= []).push(/before|above|ahead/i.test(match[2]) ? [a, b] : [b, a]);
  }
  const edge = take(new RegExp(`\\b(?:put |move |place |show |list )?(?:the |my )?(${ANY_SECTION}) (?:to (?:the )?|at (?:the )?|go |goes |come |comes )?(first|top|last|end|bottom)\\b`));
  const edgeSection = edge ? sectionOf(edge[1]) : null;
  if (edge && edgeSection) { if (/first|top/i.test(edge[2])) wants.first = [edgeSection]; else wants.last = [edgeSection]; }

  for (const [field, words] of CONTACT_WORDS) {
    if (take(new RegExp(`\\b(?:remove|hide|drop|leave out|leave off|take off|take out|delete|no|without)(?: the| my)? (?:${words})\\b`))) (wants.hideContacts ??= []).push(field);
    else if (take(new RegExp(`\\b(?:show|include|add back|bring back|restore)(?: the| my)? (?:${words})\\b`))) (wants.showContacts ??= []).push(field);
  }
  for (const seed of SEEDS) {
    if (["margin", "brief", "console", "ledger"].includes(seed.id) ? take(new RegExp(`\\b(?:the )?${seed.id} (?:style|design|template|look)\\b`)) : take(new RegExp(`\\b(?:the )?${seed.id}\\b(?: style| design| template| look)?`))) wants.seed = seed.id;
  }
  const refreshProfile = Boolean(take(/\b(?:update|refresh|sync|use|with|match|pull(?: in)?)\b[^.]{0,40}\b(?:my )?(?:latest|current|new|updated)?\s?profile(?: details| information| info)\b|\b(?:latest|updated|current) profile\b/));

  const leftover = rest.toLowerCase().split(/[^a-z0-9'é]+/).filter((word) => word && !FILLER.has(word));
  const found = maxPages !== undefined || Object.keys(wants).length > 0 || refreshProfile;
  return {
    intent: undo ? "undo" : refreshProfile ? "both" : "style", maxPages, styleRequest: text, contentRequest: "", wants, stated: [], reply: "", refreshProfile, simple: undo || (found && !leftover.length),
  };
}

/** Applies "X before Y", "X first" and "X last" to an order, moving as little as possible. */
export function reorder(order: SectionId[], wants: Brief["wants"]): SectionId[] {
  let next = [...order];
  for (const [first, second] of wants.before ?? []) {
    if (next.indexOf(first) > next.indexOf(second)) { next = next.filter((id) => id !== first); next.splice(next.indexOf(second), 0, first); }
  }
  for (const id of wants.first ?? []) next = [id, ...next.filter((item) => item !== id)];
  for (const id of wants.last ?? []) next = [...next.filter((item) => item !== id), id];
  return next;
}
