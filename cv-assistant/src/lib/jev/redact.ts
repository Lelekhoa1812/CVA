// Motivation vs Logic:
// Motivation: Jev decisions about a CV (which bullet fits a job, is this sentence supported) do not need to know who the person is. Sending a
// name, email, phone number, street address or personal handle to an outside service buys nothing and costs the user their privacy.
// Logic: every text that carries CV or profile content goes through redactForJev before it leaves the app. Known identifiers from the user's own
// profile are replaced exactly, then general patterns catch the rest (emails, links, phone numbers, street addresses, handles, dates of birth,
// long ID numbers) and anything that looks like a credential. The output uses fixed placeholders so the meaning of a sentence is kept.

export type RedactionContext = {
  name?: string | null;
  emails?: Array<string | null | undefined>;
  phones?: Array<string | null | undefined>;
  links?: Array<string | null | undefined>;
};

type ProfileLike = { name?: string | null; email?: string | null; workEmail?: string | null; phone?: string | null; website?: string | null; linkedin?: string | null };

export function redactionContextFromProfile(profile?: ProfileLike | null): RedactionContext {
  return {
    name: profile?.name,
    emails: [profile?.email, profile?.workEmail],
    phones: [profile?.phone],
    links: [profile?.website, profile?.linkedin],
  };
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const STREET_WORDS = "Street|St|Road|Rd|Avenue|Ave|Drive|Dr|Lane|Ln|Court|Ct|Place|Pl|Boulevard|Blvd|Way|Terrace|Tce|Highway|Hwy|Parade|Pde|Crescent|Cres|Close|Cl|Circuit|Cct|Grove|Esplanade|Square|Mews|Quay|Rise|Walk|Loop|Promenade";
/** "10 High Street stores" is work, not a home. */
const NOT_A_HOME = "(?!\\s+(?:stores?|shops?|branch(?:es)?|outlets?|locations?|sites?|retailers?)\\b)";

const PATTERNS: Array<[RegExp, string]> = [
  // Credentials first, so a key sitting next to other text is removed whole.
  [/\b(?:sk|nvapi|gh[pousr]|github_pat|glpat|xox[abp]|AKIA|AIza)[-_A-Za-z0-9]{12,}/g, "[secret]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, "[secret]"],
  [/\b(?:password|passwd|pwd|secret|api[_ -]?key)\s*[:=]\s*\S+/gi, "[secret]"],
  [/\b(?:token|authorization)\s*[:=]\s*(?=\S*\d|\S{12})\S+/gi, "[secret]"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/g, "[secret]"],
  [/\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|redis|mysql):\/\/\S+/gi, "[secret]"],
  // Contact details.
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]"],
  [/\b(?:https?:\/\/|www\.)\S+/gi, "[link]"],
  [/\b(?:linkedin\.com|github\.com|gitlab\.com|bitbucket\.org|twitter\.com|x\.com|facebook\.com|instagram\.com|behance\.net|dribbble\.com|medium\.com|stackoverflow\.com)\/\S*/gi, "[link]"],
  // "@angular/core" is a package, not a person.
  [/(?<![\w@])@(?![\w.-]+\/)[A-Za-z0-9_.]{3,}/g, "[handle]"],
  [/\bborn\s*[:-]?\s*\d{1,2}[\s/.-]+(?:\d{1,2}|[A-Za-z]{3,9})[\s/.-]+\d{2,4}\b/gi, "[date of birth]"],
  [/\b(?:date of birth|birth ?date|d\.?\s?o\.?\s?b\b\.?|born on)\s*[:-]?\s*[0-9A-Za-z/ ,.-]{6,22}/gi, "[date of birth]"],
  [/(?:\+|\b00)\d{1,3}[\s().-]*\d(?:[\s().-]*\d){6,12}\b|\(0\d\)[\s.-]?\d{4}[\s.-]?\d{4}\b|\b0\d(?:[\s.-]?\d){8}\b|\b\d{3}\.\d{3}\.\d{4}\b/g, "[phone]"],
  [new RegExp(`\\b(?:(?:unit|apt|apartment|suite|flat)\\s*\\w+[,/ ]\\s*)?\\d{1,5}[A-Za-z]?(?:/\\d{1,5})?\\s+(?:[A-Z][A-Za-z'-]+\\s+){1,3}(?:${STREET_WORDS})\\b\\.?${NOT_A_HOME}`, "g"), "[address]"],
  [/\b\d{1,5}[A-Za-z]?(?:\/\d{1,5})?\s+(?:[A-Za-z][A-Za-z'-]+\s+){1,3}(?:street|road|avenue|boulevard|terrace|highway|parade|crescent)\b(?!\s*-?\s*map)(?!\s+(?:stores?|shops?|branch(?:es)?|outlets?|locations?|sites?|retailers?)\b)/gi, "[address]"],
  [/\b\d{1,5}[a-z]?(?:\/\d{1,5})?\s+(?:[a-z][a-z'-]+\s+){1,2}(?:st|rd|ave|blvd|tce|hwy|pde|cres)\b\.?/g, "[address]"],
  [/\b(?:p\.?\s?o\.?|gpo|locked)\s*(?:box|bag)\s*\d+/gi, "[address]"],
  [/\b(?:VIC|NSW|QLD|SA|WA|TAS|NT|ACT)\s+\d{4}\b/g, "[postcode]"],
  [/\b(?:Victoria|Queensland|South Australia|Western Australia|Tasmania|Northern Territory)\s+(?!(?:19|20)\d{2}\b)\d{4}\b/g, "[postcode]"],
  [/\bNew South Wales\s+2\d{3}\b(?!\s*(?:-|–|to\b))/g, "[postcode]"],
  [/\b\d{9,}\b/g, "[number]"],
];

const ID_LABEL = "passport|driver'?s? licen[cs]e|licen[cs]e|medicare|tfn|tax file|abn|acn|ahpra|wwcc|working with children(?: check)?|visa(?: grant)?|employee|staff|student|registration|member(?:ship)?|policy|reference|crn|vevo|usi|national id|ssn|social security";
const LABELLED_ID = new RegExp(`\\b(${ID_LABEL})((?:\\s+(?:no\\.?|number|num|id|card))*\\s*[:#-]?\\s*)([A-Z]{0,4}\\d[A-Z0-9-]{4,}(?:[ ]\\d{2,5}){0,3})\\b`, "gi");
const SPACED_ID = /\b(passport|licen[cs]e|ahpra|registration)((?:\s+(?:no\.?|number|num|id))*\s*[:#-]?\s*)[A-Z]{1,3} \d{5,}\b/gi;
const PERSON = "\\p{Lu}[\\p{L}\\p{M}'’.-]+(?:[ \\t]+\\p{Lu}[\\p{L}\\p{M}'’.-]+){1,3}";
/** A referee is someone else, who has not agreed to anything. Every name up to the next blank line goes. */
const maskReferees = (text: string) =>
  text
    .replace(/\b(referees?)[ \t]*[:-][ \t]*(?=\S)([^\n,;|]{3,60})/gi, "$1: [name]")
    .replace(new RegExp(`\\b((?:[Rr]eferees?|REFEREES?)[ \\t]*(?:[:-]|\\n)|(?:[Rr]eferences?|REFERENCES?)[ \\t]*[:-]?\\s*(?=${PERSON}))((?:(?!\\n\\s*\\n)[\\s\\S]){0,400})`, "gu"), (_, label: string, rest: string) => label + rest.replace(new RegExp(PERSON, "gu"), "[name]"));
const YEAR = /^(?:19|20)\d{2}$/;

/** Digits written in groups ("123 456 789", "9555 1234") are an ID or a phone number once there are eight or more, unless every group is a year. */
const maskDigitGroups = (text: string) =>
  text.replace(/(?<![\d.,$])\b\d{2,5}(?:[ -]\d{1,5}){1,5}\b(?![.,]\d)/g, (match) => {
    const groups = match.split(/[ -]/);
    return groups.every((group) => YEAR.test(group)) || groups.join("").length < 8 || / 000$/.test(match) ? match : "[number]";
  });

/** Letters that do not come apart into a plain letter and a mark: "Đức" is also written "Duc", and "Łukasz" "Lukasz". */
const SPELLINGS: Record<string, string> = { d: "(?:d|đ|ð)", l: "(?:l|ł)", o: "(?:o|ø)" };
const PLAIN: Record<string, string> = { đ: "d", ð: "d", ł: "l", ø: "o", Đ: "D", Ð: "D", Ł: "L", Ø: "O" };
const letters = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đðłøĐÐŁØ]/g, (char) => PLAIN[char]);
const spelling = (char: string) => { const forms = SPELLINGS[char.toLowerCase()]; return !forms ? char : char === char.toLowerCase() ? forms : forms.toUpperCase(); };
/** Matches a name with or without its accents. The text is decomposed first, so an accent is a separate mark after its letter. */
const accentFree = (value: string) => [...letters(value)].map((char) => (/\p{L}/u.test(char) ? `${spelling(char)}\\p{M}*` : /\s/.test(char) ? "\\s+" : escapeRegExp(char))).join("");
const wholeWord = (value: string, flags: string) => new RegExp(`(?<![\\p{L}\\p{M}])${accentFree(value)}(?![\\p{L}\\p{M}])`, flags);

/** Sites many people use: their own name is a skill or a place ("GitHub"), so only the path after it identifies anyone. */
const SHARED_HOST = /^(?:[a-z]+\.)?(?:linkedin|github|gitlab|bitbucket|medium|behance|dribbble|notion|wordpress|facebook|instagram|twitter|x|youtube|stackoverflow|kaggle)\./i;

/** Account names the person uses elsewhere: the end of their LinkedIn link, the start of their website and the front of their email address. */
function knownHandles(known: RedactionContext) {
  const compact = letters(known.name || "").replace(/[^\p{L}]/gu, "");
  const fromLinks = (known.links || []).flatMap((link) => {
    const bare = (link || "").trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/[/?#]+$/, "");
    return [bare.split("/").length > 1 ? bare.split("/").pop() : "", SHARED_HOST.test(bare) ? "" : bare.split(".")[0]];
  });
  const fromEmails = (known.emails || []).map((email) => (email || "").split("@")[0]);
  return [...new Set([compact, ...fromLinks, ...fromEmails].map((item) => (item || "").trim()).filter((item) => item.length >= 5))].sort((a, b) => b.length - a.length);
}

/** Replaces direct identifiers and credentials with fixed placeholders. Pure and deterministic. When in doubt it masks. */
export function redactForJev(text: string, known: RedactionContext = {}): string {
  let out = String(text || "").normalize("NFC");
  // Exact values from the user's own profile first: they catch forms a pattern would miss (a name inside a sentence, an unusual link).
  const exact: Array<[string, string]> = [];
  for (const value of known.emails || []) if (value && value.trim().length > 3) exact.push([value.trim(), "[email]"]);
  for (const value of known.links || []) if (value && value.trim().length > 3) exact.push([value.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, ""), "[link]"]);
  for (const value of known.phones || []) if (value && value.replace(/\D/g, "").length >= 6) exact.push([value.trim(), "[phone]"]);
  for (const [value, placeholder] of exact.sort((a, b) => b[0].length - a[0].length)) out = out.replace(new RegExp(`${escapeRegExp(value)}${placeholder === "[link]" ? "(?:/\\S*)?" : ""}`, "gi"), placeholder);
  // Patterns run before the name, so an address or link that contains the name goes as a whole.
  for (const [pattern, placeholder] of PATTERNS) out = out.replace(pattern, placeholder);
  out = maskReferees(out);
  out = out.replace(LABELLED_ID, (match, label: string, gap: string, id: string) => (id.split("-").every((part) => YEAR.test(part)) ? match : `${label}${gap}[number]`)).replace(SPACED_ID, "$1$2[number]");
  out = maskDigitGroups(out);
  for (const handle of knownHandles(known)) out = out.replace(new RegExp(`(?<![\\p{L}\\d])${escapeRegExp(handle)}(?:\\.[a-z]{2,})*(?![\\p{L}\\d])`, "giu"), "[handle]");
  const name = (known.name || "").trim();
  if (name.length > 1) {
    out = out.normalize("NFD").replace(wholeWord(name, "giu"), "[name]");
    for (const part of name.split(/[\s'’-]+/)) {
      if ([...part].length >= 3) out = out.replace(wholeWord(part, "giu"), "[name]");
      // A two-letter name such as "Le" or "Ng" is also an ordinary word or syllable, so only its capitalised forms count.
      else if ([...part].length === 2) for (const form of [part[0].toUpperCase() + part.slice(1).toLowerCase(), part.toUpperCase()]) out = out.replace(wholeWord(form, "gu"), "[name]");
    }
    out = out.normalize("NFC");
  }
  return out;
}
