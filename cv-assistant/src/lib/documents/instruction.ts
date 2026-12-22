import { COLOUR_NAMES, parseColour } from "./colour";
import { FONT_NAMES } from "./font-catalog";
import { readRequest, type Reading } from "./negation";
import { SEEDS } from "./templates";
import type { Brief, ContactField, SectionId } from "./types";

// Motivation vs Logic:
// Motivation: "make it one page, navy headings, Georgia, projects before experience" is exact. A model may drop one of the four.
// Logic: code reads the exact requirements itself. They always win over the model's choices, and when nothing else is left in the message the
// request is carried out without any model at all. Each part is read together with the words before it, so "don't" is never missed.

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
const ALL_CONTACTS = "contact (?:details|info|information)";
const HIDE = "remov(?:e|ing)|hid(?:e|ing)|drop(?:ping)?|leav(?:e|ing) (?:out|off)|tak(?:e|ing) (?:off|out)|delet(?:e|ing)|get(?:ting)? rid of|omit(?:ting)?|exclud(?:e|ing)|no|without";
const SHOW = "show(?:ing)?|includ(?:e|ing)|add(?:ing)? back|bring(?:ing)? back|restor(?:e|ing)|keep(?:ing)?";
/** Between the items of a list: ", ", " and ", " or ", "/". */
const NEXT_ITEM = /^\s*(?:,\s*(?:and |or |nor )?|(?:and|or|nor)\s|&|\/|\+)\s*/i;
/** What may follow a contact detail. "Email" in "remove the email marketing line" is not one. */
const ITEM_ENDS = "(?=\\s*(?:$|[,.;:!?&/+)]|(?:and|or|nor|but|from|at|on|in|off|out|please|for|because|so|as|if|too|then|while|with|to|this|back|to be|listed|shown|visible|anywhere|completely|entirely|altogether|again)\\b))";
const NEW_REQUEST = /^(?:please |then |also )*(?:make|use|put|keep|set|change|move|place|add|hide|show|remove|give|let|have|turn|switch|include|fit|limit|shorten|it|i|i'd)\b/i;
const HEADING_WORDS = "(?:headings?|headers?|section (?:names|titles|headings?)|titles?)";
/** Names that are also everyday words need "font" next to them. */
const EVERYDAY = new Set(["times", "optima", "charter", "plex", "franklin", "cooper", "mono", "courier", "courier new", "inter", "monospace", "lora"]);
const FILLER = new Set("a an and also the to it its it's this that my me i i'd want would like please can could you make made use using with in on of for so is are be have put set change switch or nor any anymore turn give keep get let let's into onto then all everything whole fit fits fitted resume résumé cv letter cover document page style font typeface text body colour color coloured colored accent accents heading headings header headers section sections title titles name names look now just only size sized paper format by at up same but instead them they should need needs must limit limited down back shrink squeeze reduce thanks thank hi hello line lines rule rules layout column columns as well too us".split(" "));

export function parseInstruction(message: string): Brief {
  const text = message.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
  let rest = ` ${text} `;
  const wants: Brief["wants"] = {};
  let maxPages: number | null | undefined;
  const whole = rest;
  const blank = (from: number, to: number) => { rest = rest.slice(0, from) + " ".repeat(to - from) + rest.slice(to); };
  /** Finds a pattern that is asked for (or refused), removes it from what is left to understand, and returns it. */
  const find = (pattern: RegExp, wanted: Reading["reading"]): RegExpMatchArray | null => {
    for (const match of rest.matchAll(new RegExp(pattern.source, "gi"))) {
      const { reading, by } = readRequest(whole, match.index);
      if (reading !== wanted) continue;
      for (const [from, to] of [...by, [match.index, match.index + match[0].length]]) blank(from, to);
      return match;
    }
    return null;
  };
  const take = (pattern: RegExp) => find(pattern, "asked");
  const refuse = (pattern: RegExp) => find(pattern, "refused");
  const not: NonNullable<Brief["wants"]["not"]> = {};

  const undo = /^(?:please )?(?:undo(?: that| it| the last change)?|revert(?: that| it)?|go back(?: to (?:the )?(?:previous|last)(?: version| one)?)?)[.!]?$/i.test(text);

  if (take(/\b(?:no|remove the|lift the|drop the) page limit\b|\bas many pages as (?:it )?needs?\b|\bany length\b/)) maxPages = null;
  const count = "(one|single|two|three|four|[1-4])[- ]?(?:a4 )?(?:pages?|pagers?)\\b";
  // "No longer than one page" and "don't go over one page" are limits, although they start like a refusal.
  const limit = rest.match(new RegExp(`\\b(?:no|not|never|don't|dont|shouldn't|mustn't)(?: (?:be|want|let|make|go|run|get|spill|it|to|the|my|resume|cv|letter|any))* (?:(?:longer|more|bigger|greater) than|over|past|beyond|exceed|above) ${count}`, "i"));
  if (limit) { maxPages = COUNTS[limit[1].toLowerCase()]; blank(limit.index!, limit.index! + limit[0].length); }
  const pagesPattern = new RegExp(`\\b(?:(?:no more than|at most|maximum(?: of)?|max|up to|exactly|within|under)\\s+)?${count}(?: (?:max(?:imum)?|only|long))?`);
  const tooMany = limit ? null : refuse(pagesPattern);
  // Refusing one page lifts the limit. Refusing two or more asks for fewer.
  if (tooMany) { const n = COUNTS[tooMany[1].toLowerCase()]; maxPages = n === 1 ? null : n - 1; }
  const pages = take(pagesPattern);
  if (pages) maxPages = COUNTS[pages[1].toLowerCase()];
  if (take(/\b(?:us |american )?letter[- ](?:size(?:d)?|paper|format)\b(?: paper)?|\bus letter\b/)) wants.page = "Letter";
  else if (take(/\ba4(?:[- ](?:size(?:d)?|paper|format))?\b/)) wants.page = "A4";
  else if (refuse(/\ba4(?:[- ](?:size(?:d)?|paper|format))?\b/)) wants.page = "Letter";
  const oneColumn = /\b(?:single|one|1)[- ]columns?\b(?: layout)?|\b(?:no|remove the|drop the|without (?:the|a)) (?:sidebar|side ?panel|second column|columns?|two columns)\b/;
  const twoColumns = /\b(?:two|2|double)[- ]columns?\b(?: layout)?|\b(?:with )?(?:a )?(?:coloured |tinted |left |right )?(?:sidebar|side ?panel)\b/;
  if (refuse(oneColumn)) wants.columns = 2;
  if (take(oneColumn)) { wants.columns = 1; refuse(twoColumns); } else if (refuse(twoColumns)) wants.columns = 1;
  else if (take(twoColumns)) wants.columns = 2;
  const size = take(/\b(\d{1,2}(?:\.\d+)?) ?(?:pt|points?)\b(?: (?:font|text|body|type))?/);
  if (size) wants.size = Number(size[1]);

  // Fonts.
  for (const font of FONT_NAMES) {
    const name = font.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const near = EVERYDAY.has(font.name) ? new RegExp(`\\b${name} (?:font|typeface)\\b(?: (?:for|on|in) (?:the |all )?${HEADING_WORDS})?|\\bfont (?:to |is |should be )?${name}\\b`) : null;
    const headingPattern = new RegExp(`\\b${name}(?: font| typeface)? (?:(?:for|on|in) (?:the |all )?)?${HEADING_WORDS}\\b|\\b${HEADING_WORDS} (?:(?:set|written) )?(?:in|to|use|using) (?:the )?${name}\\b(?: font)?`);
    const plainPattern = near ?? new RegExp(`\\b${name}\\b(?: font| typeface)?`);
    if (refuse(headingPattern)) (not.headingFonts ??= []).push(font.id);
    else if (refuse(plainPattern)) { (not.bodyFonts ??= []).push(font.id); (not.headingFonts ??= []).push(font.id); }
    const headings = take(headingPattern);
    if (headings) { wants.headingFont ??= font.id; continue; }
    const body = take(new RegExp(`\\b${name}(?: font| typeface)? (?:for|on|in) (?:the )?(?:body|text|rest|everything else)\\b(?: text)?|\\bbody(?: text)? (?:in|to) ${name}\\b`));
    if (body) { wants.bodyFont ??= font.id; continue; }
    const plain = take(plainPattern);
    if (plain) { wants.bodyFont ??= font.id; wants.headingFont ??= font.id; }
  }

  // Colours. A colour word counts only next to a word that shows it is about colour.
  const colours = `(?:${COLOUR_NAMES.map((name) => name.replace(/ /g, "[ -]")).join("|")}|#[0-9a-f]{6}|#[0-9a-f]{3})`;
  const shade = "(?:(?:dark|deep|soft|muted|rich|bright|subtle) )?";
  const headedPattern = new RegExp(`(?<![\\w#])${shade}(${colours}) (?:coloured |colored )?${HEADING_WORDS}\\b|\\b${HEADING_WORDS} (?:should be |to be |to |in |be |are )?${shade}(${colours})(?!\\w)`);
  const accentPattern = new RegExp(`(?<![\\w#])${shade}(${colours}) (?:accents?|colou?rs?|theme|highlights?|lines?|rules?|details?|header|band|tones?)\\b|\\b(?:in|to|make it|use|using|accents?|colou?r(?: scheme)?(?: to| of)?|theme|want|like|with) (?:a )?${shade}(${colours})(?!\\w)`);
  for (let match = refuse(headedPattern) ?? refuse(accentPattern); match; match = refuse(headedPattern) ?? refuse(accentPattern)) {
    const colour = parseColour((match[1] || match[2]).toLowerCase().replace(/-/g, " "));
    if (colour) (not.accents ??= []).push(colour);
  }
  const headed = take(headedPattern);
  const accent = headed ?? take(accentPattern);
  if (accent) {
    const raw = (accent[1] || accent[2]).toLowerCase().replace(/-/g, " ");
    const dark = /\b(dark|deep)\b/i.test(accent[0]) ? parseColour(`dark ${raw}`) : null;
    wants.accent = dark ?? parseColour(raw) ?? undefined;
    if (headed) wants.colourHeadings = true;
  }

  // Section order.
  const pair = new RegExp(`\\b(?:put |move |place |show |list )?(?:the |my )?(${ANY_SECTION}) (?:to be |go |goes |come |comes )?(before|above|ahead of|after|below|under) (?:the |my )?(${ANY_SECTION})\\b`);
  for (const find of [take, refuse]) {
    for (let match = find(pair); match; match = find(pair)) {
      const a = sectionOf(match[1]);
      const b = sectionOf(match[3]);
      if (a && b && a !== b) (wants.before ??= []).push(/before|above|ahead/i.test(match[2]) === (find === take) ? [a, b] : [b, a]);
    }
  }
  const edgePattern = new RegExp(`\\b(?:put |move |place |show |list )?(?:the |my )?(${ANY_SECTION}) (?:to (?:the )?|at (?:the )?|go |goes |come |comes )?(first|top|last|end|bottom)\\b`);
  const edge = take(edgePattern);
  const edgeSection = edge ? sectionOf(edge[1]) : null;
  if (edge && edgeSection) { if (/first|top/i.test(edge[2])) wants.first = [edgeSection]; else wants.last = [edgeSection]; }
  const noEdge = refuse(edgePattern);
  const noEdgeSection = noEdge ? sectionOf(noEdge[1]) : null;
  if (noEdge && noEdgeSection) (/first|top/i.test(noEdge[2]) ? (not.first ??= []) : (not.last ??= [])).push(noEdgeSection);

  /** "Hide my phone, email and LinkedIn": every contact detail in the list after the verb. `after` must follow the list, as in "take my phone off". */
  const contacts = (verbs: string, showing: boolean, after?: RegExp) => {
    for (const verb of [...rest.matchAll(new RegExp(`\\b(?:${verbs})\\s+`, "gi"))]) {
      const { reading, by } = readRequest(whole, verb.index);
      let at = verb.index + verb[0].length;
      const fields: ContactField[] = [];
      const spans: Array<[number, number]> = [];
      let others = false;
      for (;;) {
        const list = rest.slice(at);
        const known = list.match(new RegExp(`^(?:(?:my|the|any|all|both|an?) )*(?:(${ALL_CONTACTS})|${CONTACT_WORDS.map(([, words]) => `(${words})`).join("|")})${ITEM_ENDS}`, "i"));
        const other = known ? null : list.match(/^[\w'-]+(?: [\w'-]+){0,3}?(?=\s*[,&/+]|\s(?:and|or|nor)\s)/i);
        if (known) { fields.push(...(known[1] ? CONTACT_WORDS.map(([field]) => field) : CONTACT_WORDS.filter((_, i) => known[i + 2]).map(([field]) => field))); spans.push([at, at + known[0].length]); }
        else if (!other || NEW_REQUEST.test(other[0])) break;
        else others = true;
        at += (known ?? other)![0].length;
        const next = rest.slice(at).match(NEXT_ITEM);
        if (!next) break;
        at += next[0].length;
      }
      const tail = after ? rest.slice(at).match(after) : null;
      if (!fields.length || reading === "unclear" || (after && !tail)) continue;
      const show = (reading === "asked") === showing;
      const list = show ? (wants.showContacts ??= []) : (wants.hideContacts ??= []);
      list.push(...fields.filter((field) => !list.includes(field)));
      // An item that is not a contact detail stays, with the verb, for the model.
      for (const [from, to] of [...spans, ...(others ? [] : [...by, [at, at + (tail?.[0].length ?? 0)], [verb.index, verb.index + verb[0].length]])]) blank(from, to);
    }
  };
  contacts("tak(?:e|ing)|leav(?:e|ing)|keep(?:ing)?", false, /^\s*(?:off|out)\b/i);
  contacts("want|need|have|like", true, /^\s*(?:to be |on (?:it|the page|there)|shown|showing|visible|listed|included|printed)(?: shown| visible| listed)?/i);
  contacts("bring(?:ing)?|put(?:ting)?|add(?:ing)?", true, /^\s*back\b/i);
  contacts(HIDE, false);
  contacts(SHOW, true);
  for (const seed of SEEDS) {
    if (["margin", "brief", "console", "ledger"].includes(seed.id) ? take(new RegExp(`\\b(?:the )?${seed.id} (?:style|design|template|look)\\b`)) : take(new RegExp(`\\b(?:the )?${seed.id}\\b(?: style| design| template| look)?`))) wants.seed = seed.id;
  }
  const refreshProfile = Boolean(take(/\b(?:update|refresh|sync|use|with|match|pull(?: in)?)\b[^.]{0,40}\b(?:my )?(?:latest|current|new|updated)?\s?profile(?: details| information| info)\b|\b(?:latest|updated|current) profile\b/));

  if (Object.keys(not).length) wants.not = not;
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
  // A section that must not lead (or close) the page swaps with its neighbour.
  for (const id of wants.not?.first ?? []) if (next[0] === id && next.length > 1) next = [next[1], id, ...next.slice(2)];
  for (const id of wants.not?.last ?? []) if (next[next.length - 1] === id && next.length > 1) next = [...next.slice(0, -2), id, next[next.length - 2]];
  return next;
}
