import { COLOUR_NAMES, parseColour } from "./colour";
import { FONT_NAMES, FONTS } from "./font-catalog";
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
const FILLER = new Set("a an and also the to it its it's this that my me i i'd want would like please can could you make made use using with in on of for so is are be have put set change switch or nor any anymore turn give keep get let let's into onto then all everything whole fit fits fitted resume résumé cv letter cover document page style font typeface text body colour color coloured colored accent accents heading headings header headers section sections title titles name names look now just only size sized paper format by at up same but instead them they should need needs must limit limited down back shrink squeeze reduce thanks thank hi hello line lines rule rules layout column columns as well too us ats harvard friendly tracking applicant applying online formal".split(" "));

/** The version a message asks to go back to, when that is all it asks. "Bring the yellow back" is a change, not a return. */
export function goingBack(message: string): number | "first" | "previous" | null {
  const text = message.trim().replace(/[.!?\s]+$/, "");
  if (text.split(/\s+/).length > 28 || !/\b(?:go(?:ing)? back|take (?:me|it) back|revert|restore|undo|return to|(?:change|put|turn|switch|bring) (?:it|this|everything|that) back)\b/i.test(text)) return null;
  // Part of it stays, so it is an edit.
  if (/\b(?:but|except|keep|also|and|with|without)\b/i.test(text)) return null;
  const version = text.match(/\bversion (\d{1,3})\b/i);
  if (version) return Number(version[1]);
  if (/\b(?:very )?(?:start|beginning)$|\b(?:very |the )first (?:one|version|draft|design|page|resume|letter)$|\boriginal(?: one| version| draft| design)?$/i.test(text)) return "first";
  return /\b(?:how|the way|what) it (?:was|looked)(?: like)?(?: before)?$|\b(?:last|previous|earlier|prior) (?:one|version|draft|design)$/i.test(text) ? "previous" : null;
}

/** "Leave everything else as it is" is a promise about the edit, not something to see on the page. */
const KEEP_REST = /[,.;]?\s*(?:\b(?:but|and|just|please)\s+)*\b(?:(?:leave|leaving|keep|keeping)\s+(?:(?:(?!\band\b)[^,.;]){0,50}?\s(?:and\s+)?)??(?:everything else|the rest|all else|anything else|all the rest)(?:\s+(?:of (?:it|the page)\s*)?(?:alone|exactly as (?:it|they) (?:is|are)|as (?:it|they) (?:is|are)|as is|the same|unchanged|untouched))?|(?:don't|do not|without)\s+(?:touch|touching|change|changing)\s+(?:anything|everything|any of the rest|the rest)(?:\s+else)?|nothing else(?:\s+(?:changes|should change|changed|is to change))?|change nothing else|everything else (?:stays|should stay|remains)(?: (?:the same|as it is|unchanged))?)(?=\s*(?:$|[.,;!]))/gi;
const YEARS: Record<string, number> = { five: 5, ten: 10, fifteen: 15, twenty: 20 };
/** Asked for less text. Code sees that it really gets shorter. */
export function readShorter(text: string): Brief["shorter"] {
  const wants = /\b(?:make|keep|get|want|need) (?:it|this|the (?:resume|résumé|cv|page))\b[^.;]{0,20}\bshorter\b|\bshorten (?:it|this|the (?:whole )?(?:resume|résumé|cv|page))\b|\b(?:it'?s|it is|this is|far|way|much)? ?too (?:long|busy|wordy|crowded|full)\b|\bless text\b|\b(?:trim|cut|pare) (?:it|this) (?:down|back)\b|\bcondense\b/i.test(text);
  const drop = "(?:drop|remove|cut|delete|leave out|leave off|take out|take off)";
  const span = text.match(/\b(?:last|past) (\d{1,2}|five|ten|fifteen|twenty) years?\b/i);
  const years = span && (wants || new RegExp(`\\b(?:only|just|${drop})\\b`, "i").test(text)) ? YEARS[span[1].toLowerCase()] ?? Number(span[1]) : undefined;
  const oldest = new RegExp(`\\b${drop} (?:the |my )?(?:oldest|earliest) (?:job|role|position)\\b(?!,? if)`, "i").test(text);
  if (!wants && !years && !oldest) return undefined;
  return { ...(wants && !years && !oldest ? { share: 0.25 } : {}), ...(years ? { years } : {}), ...(oldest ? { oldest: true } : {}) };
}

export function parseInstruction(message: string): Brief {
  const text = message.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim()
    // A contact detail that should stay private must not be printed because of a spelling slip.
    .replace(/\b(?:e-?mial|e-?mal|e-?maill|imeil|emai)\b/gi, "email").replace(/\b(?:phone|fone|phon|mobile|telephone|tel) n(?:um+b+er+|umer|ubmer|umbr|o\.?|r)(?!\w)/gi, "phone number").replace(/\b(?:fone|telephone|telefone)\b/gi, "phone");
  const exact = text.replace(KEEP_REST, "").trim();
  let rest = ` ${text.replace(KEEP_REST, (part) => " ".repeat(part.length))} `;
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

  const back = goingBack(text);
  const undo = back !== null || /^(?:please )?(?:undo(?: that| it| the last change)?|revert(?: that| it)?|go back(?: to (?:the )?(?:previous|last)(?: version| one)?)?)[.!]?$/i.test(text);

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
  const minPages = pages && maxPages && maxPages > 1 && !/\b(?:no more than|at most|max\w*|up to|within|under|limit\w*|or less|or fewer)\b/i.test(text) ? maxPages : undefined;
  if (take(/\b(?:us |american )?letter[- ](?:size(?:d)?|paper|format)\b(?: paper)?|\bus letter\b/)) wants.page = "Letter";
  else if (take(/\ba4(?:[- ](?:size(?:d)?|paper|format))?\b/)) wants.page = "A4";
  else if (refuse(/\ba4(?:[- ](?:size(?:d)?|paper|format))?\b/)) wants.page = "Letter";
  const oneColumn = /\b(?:single|one|1)[- ]columns?\b(?: layout)?|\b(?:no|remove the|drop the|without (?:the|a)) (?:sidebar|side ?panel|second column|columns?|two columns)\b/;
  const twoColumns = /\b(?:two|2|double)[- ]columns?\b(?: layout)?|\b(?:with )?(?:a )?(?:coloured |tinted |left |right )?(?:sidebar|side ?panel)\b/;
  if (refuse(oneColumn)) wants.columns = 2;
  if (take(oneColumn)) { wants.columns = 1; refuse(twoColumns); } else if (refuse(twoColumns)) wants.columns = 1;
  else if (take(twoColumns)) wants.columns = 2;
  if (take(/\b(?:ats(?:[- ]friendly)?|applicant[- ]tracking|for applying online)\b/)) { wants.quality = "ats-plain"; wants.columns = 1; }
  else if (take(/\bharvard(?:[- ](?:style|formal|format|guide))?\b/)) wants.quality = "harvard-formal";
  // The smallest size allowed is not the size of the text.
  const least = rest.match(/\b(?:at least|minimum(?: of)?|no (?:smaller|less) than|not (?:be )?(?:smaller|less) than|nothing (?:smaller than|under|below)) (\d{1,2}(?:\.\d+)?)[ -]?(?:pt|points?)\b(?: (?:font|text|body|type|size))?|\b(\d{1,2}(?:\.\d+)?)[ -]?(?:pt|points?) (?:minimum|or (?:larger|bigger|more|above|over))\b/i);
  if (least) { const pt = Number(least[1] ?? least[2]); if (pt >= 8 && pt <= 14) { wants.minSize = pt; blank(least.index!, least.index! + least[0].length); } }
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
    // A display face is for names and headings. Handwriting is for a signature, which the page plan sets.
    if (plain && font.id !== "caveat") { if (!FONTS[font.id].displayOnly) wants.bodyFont ??= font.id; wants.headingFont ??= font.id; }
  }

  // Colours. A colour word counts only next to a word that shows it is about colour.
  const colours = `(?:${COLOUR_NAMES.map((name) => name.replace(/ /g, "[ -]")).join("|")}|#[0-9a-f]{6}|#[0-9a-f]{3})`;
  const shade = "(?:(?:dark|deep|soft|muted|rich|bright|subtle) )?";
  const headedPattern = new RegExp(`(?<![\\w#])${shade}(${colours}) (?:coloured |colored )?${HEADING_WORDS}\\b|\\b${HEADING_WORDS} (?:should be |to be |to |in |be |are )?${shade}(${colours})(?!\\w)`);
  const accentPattern = new RegExp(`(?<![\\w#])${shade}(${colours}) (?:accents?|colou?rs?|theme|highlights?|lines?|rules?|details?|header|band|tones?|sidebar|side ?panel|panel|bar|block|strip|stripe|border)\\b|\\b(?:bring|put|get) (?:the |my |that )?${shade}(${colours}) back\\b|\\b(?:in|to|make it|use|using|accents?|colou?r(?: scheme)?(?: to| of)?|theme|want|like|with) (?:a )?${shade}(${colours})(?!\\w)`);
  for (let match = refuse(headedPattern) ?? refuse(accentPattern); match; match = refuse(headedPattern) ?? refuse(accentPattern)) {
    const colour = parseColour((match[1] || match[2] || match[3]).toLowerCase().replace(/-/g, " "));
    if (colour) (not.accents ??= []).push(colour);
  }
  // "Change the red accent to a deep blue": the colour named first is the one that goes.
  const swapped = rest.match(new RegExp(`\\b(?:change|turn|switch|swap|replace|make|recolou?r)\\s+(?:(?:only|just|all|the|my|every|any|that)\\s+)*${shade}(${colours})(?:\\s+(?:accents?|colou?rs?|text|parts?|bits|headings?|lines?|details?|panel|side ?bar|band|bar|background))*\\s+(?:to|into|with|for|by)\\s+(?:an?\\s+|the\\s+)?((?:dark|deep)\\s+)?${shade}(${colours})(?![\\w])(?:,?\\s*(?:only|just)\\s+the\\s+(?:text|accent)(?:\\s+colou?r)?)?`, "i"));
  if (swapped) {
    const plain = (value: string) => value.toLowerCase().replace(/-/g, " ");
    const [from, to] = [parseColour(plain(swapped[1])), (swapped[2] ? parseColour(`dark ${plain(swapped[3])}`) : null) ?? parseColour(plain(swapped[3]))];
    if (from && to) { wants.swap = { from, to }; blank(swapped.index!, swapped.index! + swapped[0].length); }
  }
  const headed = take(headedPattern);
  const accent = headed ?? take(accentPattern);
  if (accent) {
    const raw = (accent[1] || accent[2] || accent[3]).toLowerCase().replace(/-/g, " ");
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
  contacts("(?:do ?n[o\u2019']?t|never) (?:want to |need to )?(?:put|print|list|display|give|write|use|want|need|have)(?: in| on| down)?", false);
  contacts(HIDE, false);
  // "Don't put my phone number, only email": the others go too.
  const only = wants.hideContacts?.length ? rest.match(new RegExp(`\\b(?:only|just) (?:my |the )?(?:${CONTACT_WORDS.map(([, words]) => `(${words})`).join("|")})(?=\\s*(?:$|[.,;!]))`, "i")) : null;
  if (only) { const kept = CONTACT_WORDS.find((_, i) => only[i + 1])![0]; wants.hideContacts = CONTACT_WORDS.map(([field]) => field).filter((field) => field !== kept); blank(only.index!, only.index! + only[0].length); }
  contacts(SHOW, true);
  for (const seed of SEEDS) {
    if (["margin", "brief", "console", "ledger"].includes(seed.id) ? take(new RegExp(`\\b(?:the )?${seed.id} (?:style|design|template|look)\\b`)) : take(new RegExp(`\\b(?:the )?${seed.id}\\b(?: style| design| template| look)?`))) wants.seed = seed.id;
  }
  const refreshProfile = Boolean(take(/\b(?:update|refresh|sync|use|with|match|pull(?: in)?)\b[^.]{0,40}\b(?:my )?(?:latest|current|new|updated)?\s?profile(?: details| information| info)\b|\b(?:latest|updated|current) profile\b/));

  if (Object.keys(not).length) wants.not = not;
  const leftover = rest.toLowerCase().split(/[^a-z0-9'é]+/).filter((word) => word && !FILLER.has(word));
  const found = maxPages !== undefined || Object.keys(wants).length > 0 || refreshProfile;
  return {
    intent: undo ? "undo" : refreshProfile ? "both" : "style", maxPages, exact, ...(minPages ? { minPages } : {}), ...(readShorter(text) ? { shorter: readShorter(text) } : {}), styleRequest: text, contentRequest: "", wants, stated: [], reply: "", refreshProfile, ...(back && back !== "previous" ? { goBackTo: back } : {}), simple: undo || (found && !leftover.length),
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
