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

const STREET_WORDS = "Street|St|Road|Rd|Avenue|Ave|Drive|Dr|Lane|Ln|Court|Ct|Place|Pl|Boulevard|Blvd|Way|Terrace|Tce|Highway|Hwy|Parade|Pde|Crescent|Cres|Close|Cl|Circuit|Cct";

const PATTERNS: Array<[RegExp, string]> = [
  // Credentials first, so a key sitting next to other text is removed whole.
  [/\b(?:sk|nvapi|ghp|gho|ghs|xox[abp]|AKIA|AIza)[-_A-Za-z0-9]{12,}/g, "[secret]"],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, "[secret]"],
  [/\b(?:password|passwd|pwd|secret|token|api[_ -]?key|authorization)\s*[:=]\s*\S+/gi, "[secret]"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/g, "[secret]"],
  [/\b(?:mongodb(?:\+srv)?|postgres(?:ql)?|redis|mysql):\/\/\S+/gi, "[secret]"],
  // Contact details.
  [/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]"],
  [/\b(?:https?:\/\/|www\.)\S+/gi, "[link]"],
  [/\b(?:linkedin\.com|github\.com|gitlab\.com|bitbucket\.org|twitter\.com|x\.com|facebook\.com|instagram\.com|behance\.net|dribbble\.com|medium\.com|stackoverflow\.com)\/\S*/gi, "[link]"],
  [/(?<![\w@])@[A-Za-z0-9_.]{3,}/g, "[handle]"],
  [/\b(?:date of birth|dob|born on)\s*[:-]?\s*[0-9A-Za-z/ ,.-]{6,22}/gi, "[date of birth]"],
  [/(?:\+|\b00)\d{1,3}[\s().-]*\d(?:[\s().-]*\d){6,12}\b|\(0\d\)[\s.-]?\d{4}[\s.-]?\d{4}\b|\b0\d(?:[\s.-]?\d){8}\b/g, "[phone]"],
  [new RegExp(`\\b(?:(?:unit|apt|apartment|suite|flat)\\s*\\w+[,/ ]\\s*)?\\d{1,5}[A-Za-z]?(?:/\\d{1,5})?\\s+(?:[A-Z][A-Za-z'-]+\\s+){1,3}(?:${STREET_WORDS})\\b\\.?`, "g"), "[address]"],
  [/\b(?:VIC|NSW|QLD|SA|WA|TAS|NT|ACT)\s+\d{4}\b/g, "[postcode]"],
  [/\b\d{9,}\b/g, "[number]"],
];

/** Replaces direct identifiers and credentials with fixed placeholders. Pure and deterministic. */
export function redactForJev(text: string, known: RedactionContext = {}): string {
  let out = String(text || "");
  // Exact values from the user's own profile first: they catch forms a pattern would miss (a name inside a sentence, an unusual link).
  const exact: Array<[string, string]> = [];
  for (const value of known.emails || []) if (value && value.trim().length > 3) exact.push([value.trim(), "[email]"]);
  for (const value of known.links || []) if (value && value.trim().length > 3) exact.push([value.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, ""), "[link]"]);
  for (const value of known.phones || []) if (value && value.replace(/\D/g, "").length >= 6) exact.push([value.trim(), "[phone]"]);
  for (const [value, placeholder] of exact.sort((a, b) => b[0].length - a[0].length)) out = out.replace(new RegExp(escapeRegExp(value), "gi"), placeholder);
  const name = (known.name || "").trim();
  if (name.length > 1) {
    out = out.replace(new RegExp(escapeRegExp(name), "gi"), "[name]");
    for (const part of name.split(/\s+/).filter((token) => token.length >= 3)) out = out.replace(new RegExp(`\\b${escapeRegExp(part)}\\b`, "gi"), "[name]");
  }
  for (const [pattern, placeholder] of PATTERNS) out = out.replace(pattern, placeholder);
  return out;
}
