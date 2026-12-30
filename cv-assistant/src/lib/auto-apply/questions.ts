// Application-form question model shared by the resolver (schema ingestion), the preparer (answer drafting),
// the review UI, and the autofill script. Everything here is pure so it can be unit tested.

import { answerWorkRightsYesNo, yesMeans } from "./work-rights";

export type FormQuestionType =
  | "text"
  | "textarea"
  | "email"
  | "phone"
  | "url"
  | "number"
  | "date"
  | "select"
  | "multiselect"
  | "boolean"
  | "file";

export type QuestionCategory =
  | "first_name"
  | "last_name"
  | "full_name"
  | "preferred_name"
  | "email"
  | "phone"
  | "location"
  | "current_company"
  | "linkedin"
  | "github"
  | "website"
  | "resume"
  | "cover_letter"
  | "work_rights"
  | "sponsorship"
  | "salary"
  | "notice"
  | "relocation"
  | "workplace"
  | "source"
  | "demographic"
  | "consent"
  | "relatives"
  | "previous_employment"
  | "motivation"
  | "experience"
  | "other";

export type QuestionOption = { label: string; value: string };

export type FormQuestion = {
  id: string;
  /** The form field's own name/path (e.g. question_123, urls[LinkedIn], _systemfield_email). */
  fieldName: string;
  label: string;
  type: FormQuestionType;
  required: boolean;
  options: QuestionOption[];
  description?: string;
  category: QuestionCategory;
};

export type AnswerSource = "profile" | "preference" | "memory" | "ai" | "user" | "document" | "default";

export type DraftAnswer = {
  questionId: string;
  fieldName: string;
  label: string;
  type: FormQuestionType;
  category: QuestionCategory;
  required: boolean;
  options: QuestionOption[];
  value: string;
  source: AnswerSource;
  confidence: number;
  needsInput: boolean;
  sensitive: boolean;
  note?: string;
};

export type ApplicantPreferences = {
  workRights: string;
  requiresSponsorship: "" | "yes" | "no";
  salaryExpectation: string;
  noticePeriod: string;
  currentLocation: string;
  willingToRelocate: "" | "yes" | "no";
  hybridOk: "" | "yes" | "no";
  howHeard: string;
  github: string;
  currentCompany: string;
  /** The applicant has told us once that privacy, terms and background-check consents may be confirmed for them. */
  standingConsent: "" | "yes";
};

export const EMPTY_PREFERENCES: ApplicantPreferences = {
  workRights: "",
  requiresSponsorship: "",
  salaryExpectation: "",
  noticePeriod: "",
  currentLocation: "",
  willingToRelocate: "",
  hybridOk: "",
  howHeard: "",
  github: "",
  currentCompany: "",
  standingConsent: "",
};

export type CandidateProfile = {
  employers?: string[];
  /** Employer of the experience marked as ongoing, when there is one. */
  currentEmployer?: string;
  name?: string;
  email?: string;
  workEmail?: string;
  phone?: string;
  website?: string;
  linkedin?: string;
  location?: string;
};

const SENSITIVE_CATEGORIES = new Set<QuestionCategory>([
  "work_rights",
  "sponsorship",
  "salary",
  "notice",
  "relocation",
  "workplace",
  "demographic",
  "consent",
  "relatives",
]);

export function normalizeQuestionLabel(label: string) {
  return label
    .toLowerCase()
    .replace(/<[^>]+>/g, " ")
    .replace(/[✱*]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const CATEGORY_RULES: Array<[QuestionCategory, RegExp]> = [
  ["preferred_name", /\bpreferred (first )?name\b|\bname you go by\b/],
  ["first_name", /\bfirst name\b|\bgiven name\b|^first$/],
  ["last_name", /\blast name\b|\bsurname\b|\bfamily name\b/],
  ["full_name", /^(full |legal |your )?name\b(?! of )|\bfull name\b|^legal name/],
  ["email", /\be ?mail\b/],
  ["phone", /\bphone\b|\bmobile\b|\bcontact number\b/],
  ["linkedin", /linked ?in/],
  ["github", /\bgithub\b/],
  ["website", /\bportfolio\b|\bwebsite\b|\bpersonal (site|url)\b|^urls? other|\bother (url|website|link)\b/],
  ["resume", /\bresume\b|\bcurriculum vitae\b|^cv\b|\bcv\b/],
  ["cover_letter", /\bcover letter\b/],
  ["sponsorship", /\bsponsor|\bvisa (assistance|support)\b/],
  [
    "work_rights",
    /\b(right|rights|eligib\w*|authori[sz]\w*|entitle\w*|permitted|legally able)\b.{0,40}\bwork\b|\bwork(ing)? (rights|permit|authori[sz]ation|visa)\b|\bvisa (status|type)\b|\b(need|require)\b.{0,20}\b(visa|permit)\b.{0,20}\bwork\b|\bcitizen(ship)?\b|\bpermanent resident\b/,
  ],
  ["salary", /\bsalary\b|\bcompensation\b|\bremuneration\b|\bpay expectation|\brate expectation|\bdaily rate\b/],
  ["notice", /\bnotice period\b|\bstart date\b|\bwhen (can|could) you start\b|\bavailab(le|ility) to start\b|\bearliest start\b/],
  ["relocation", /\breloca/],
  ["workplace", /\bflexible working\b|\bworking arrangement\b|\bhybrid\b|\bin[- ]office\b|\bon[- ]?site\b|\bcommute\b|\bremote\b.{0,20}\b(ok|comfortable|able)\b/],
  ["previous_employment", /\b(previously|ever|before)\b.{0,30}\b(employed|worked|work)\b.{0,20}\b(by|for|at)\b|\bformer (\w+ ){0,3}(employee|staff)\b|\bex[- ]employee\b/],
  ["relatives", /\brelative|\bfamily member\b.{0,40}\bwork/],
  [
    "demographic",
    /\bgender\b|\bpronoun|\bethnic|\brace\b|\bveteran\b|\bdisabilit|\bsexual orientation\b|\baboriginal\b|\btorres strait\b|\bindigenous\b|\blgbt|\btransgender\b|\bage range\b/,
  ],
  [
    "consent",
    /\bconsent\b|\bprivacy (policy|notice|statement)\b|\bi (agree|acknowledge|confirm|certify|declare)\b|\backnowledg|\bterms\b|\bdeclaration\b|\bbackground check\b/,
  ],
  ["source", /\bhow did you (first )?(hear|find|learn)\b|\bhow (have|did) you (first )?(heard|found)\b|\bwhere did you (hear|find|see)\b|\breferr(al|ed) source\b|^source$/],
  ["current_company", /\bcurrent (company|employer|organi[sz]ation)\b|^company$|^org$/],
  ["location", /\blocation\b|\bwhere (are you|do you) (currently )?(located|live|based)\b|\bcity\b|\bcountry of residence\b|\baddress\b/],
  ["motivation", /\bwhy\b.{0,40}\b(join|work|interested|apply|us|role|company|position)\b|\bwhat (excites|interests|attracts|draws) you\b|\bmotivat/],
  [
    "experience",
    /\bdescribe\b|\btell us\b|\bexample\b|\bexperience (with|in)\b|\bhow many years\b|\byears of experience\b|\bproject\b|\bachievement\b|\bwalk us through\b|\bexplain\b/,
  ],
];

/** Consents to how the employer handles the application (privacy, terms, background checks) can be given once. Attestations about the applicant's own history never can. */
const PERSONAL_ATTESTATION = /\b(convict\w*|criminal|offen[cs]e|bankrupt\w*|conflict of interest|disciplin\w*|misconduct|dismiss\w*|police|medical|health|disabilit\w*|pregnan\w*|declare (?:that )?(?:i|my)|certify (?:that )?(?:i|my)|i (?:have|has|am|was|do not have|did not|have not|haven't|have never) (?:been|ever|never|any|no|not|a|an|currently|previously|worked|held|served|convicted|declared))\b/i;
const CONFIRMABLE_CONSENT = /\b(privacy (?:policy|notice|statement)|terms|consent\w*|background (?:check\w*|screening)|reference check\w*|acknowledg\w*|agree\w*)\b/i;
/**
 * Questions that ask the applicant to declare a personal fact a CV does not hold (clearance, licence, criminal record, age, medical and similar).
 * They are never drafted by a model. This is the deterministic rule; the Jev check in jev/decisions.ts can only add to what it catches.
 */
const PERSONAL_DECLARATION_QUESTION =
  /\b((?:visa|entry|application)\b.{0,40}\b(?:refused|denied|cancell?ed|revoked)|(?:refused|denied)\b.{0,20}\bvisa|security clearance|clearance|baseline vetting|nv[12]|police (?:check|clearance|certificate)|criminal|convict\w*|working with children|wwcc|blue card|(?:drivers?|driving) ?licen[cs]e|licen[cs]e|vaccinat\w*|immuni[sz]\w*|drug (?:test|screen)\w*|medically|medical (?:conditions?|history|examinations?|clearances?|reasons?|leave|fitness|assessments?)|disabilit\w*|date of birth|dob|tax file|tfn|passport|over (?:the age of )?18|18 years|at least 18|bankrupt\w*|right to (?:live|reside)|criminal history|dismissed|terminated|disciplinary|misconduct|sacked|(?:asked|forced|told) to (?:leave|resign)|let go (?:from|by)|conflicts? of interest|(?:subject (?:to|of)|under|bound by) (?:an? |any )?court orders?|court orders? (?:against|restricting|preventing) you|pending (?:charges?|court)|charged with (?:an? |any )?(?:criminal|offen[cs]e|crime|felony|fraud|assault|misdemean\w*)|under investigation|subject (?:of|to) (?:an? |any )?(?:investigations?|inquir\w+|complaints?|orders?|conditions?)|complaints? (?:made )?against you|(?:registration|registered|registration board)[^.?]{0,60}\b(?:suspend\w*|cancel\w*|revok\w*|conditions?|restrict\w*|refus\w*)|(?:suspend\w*|revok\w*|cancel\w*|restrict\w*)[^.?]{0,40}\bregistration|ahpra|practi[sc]ing certificate|licen[cs]ed to (?:practi[sc]e|work|drive)|(?:are you|you are|i am)(?: \w+){0,2} fit (?:for|to) (?:work|duty|duties|perform\w*)|fitness (?:for|to) (?:work|duty|duties|perform\w*)|(?:your|any)(?: (?:pre-?existing|existing|current|ongoing|physical|mental|other|significant|or|and)){0,4} health (?:conditions?|issues?|problems?|status)|(?:your|any|have (?:a|an))(?: \w+){0,2} impairments?)\b/i;
/**
 * Whether the question plainly asks if the applicant has worked for this employer, the one record question the profile answers.
 * "Have you ever been asked to leave work for a breach of policy?" and "worked for a competitor?" have the same words and are not it.
 */
export function asksIfWorkedHere(label: string, company: string): boolean {
  const text = normalizeQuestionLabel(label);
  const name = normalizeQuestionLabel(company);
  const first = name.split(" ").find((word) => word.length > 3 && word !== "the") || name;
  const here = [name, first].filter(Boolean).map((item) => item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const employer = `(?:${[...here, "us", "here", "(?:this|our|the) (?:company|organi[sz]ation|business|group|employer|firm)"].join("|")})\\b`;
  return new RegExp(`\\b(?:have|had|did|were|are|do) you (?:(?:ever|previously|currently|before|been|also) )*(?:employed|worked|work|working)(?: (?:previously|before))?(?: (?:by|for|at|with|in))? (?:the )?${employer}`).test(text)
    || (/\b(?:former|previous|current|ex) (?:employee|staff)\b/.test(text) && new RegExp(`\\b(?:of|at|for|with) (?:the )?${employer}`).test(text))
    || new RegExp(`\\b(?:former|previous|current|ex) (?:the )?${employer} (?:employee|staff)\\b`).test(text);
}

export function isPersonalDeclarationQuestion(label: string) {
  return PERSONAL_DECLARATION_QUESTION.test(label.replace(/\s+/g, " "));
}

export function isAutoConfirmableConsent(label: string) {
  const text = label.replace(/\s+/g, " ").trim();
  return CONFIRMABLE_CONSENT.test(text) && !PERSONAL_ATTESTATION.test(text);
}

/** Optional opt-ins to future contact: talent pools, job alerts, newsletters, marketing. */
const OPTIONAL_CONTACT_OPT_IN = /\b(contact me (?:about|regarding|for)|future (?:job )?(?:opportunities|roles|vacancies)|talent (?:pool|community|network)|job alerts?|newsletters?|marketing|keep my (?:resume|cv|details|information|profile) on file|stay in touch)\b/i;

export const isOptionalContact = (label: string) => OPTIONAL_CONTACT_OPT_IN.test(label);

export function classifyQuestion(label: string, type?: FormQuestionType): QuestionCategory {
  const normalized = normalizeQuestionLabel(label);
  if (type === "file") {
    if (/cover letter/.test(normalized)) return "cover_letter";
    return "resume";
  }
  for (const [category, pattern] of CATEGORY_RULES) {
    // A long statement that merely mentions the resume ("you will need to submit your resume ... Privacy Statement") is not the upload.
    if (category === "resume" && normalized.length > 45) continue;
    if (pattern.test(normalized)) return category;
  }
  return "other";
}

export function isSensitiveCategory(category: QuestionCategory) {
  return SENSITIVE_CATEGORIES.has(category);
}

export function buildQuestion(input: Omit<FormQuestion, "category"> & { category?: QuestionCategory }): FormQuestion {
  return {
    ...input,
    label: input.label.replace(/\s+/g, " ").replace(/[✱*]\s*$/, "").trim(),
    options: input.options || [],
    category: input.category || classifyQuestion(input.label, input.type),
  };
}

/** The question set used when the employer form schema cannot be read (job boards, Workday, PageUp, ...). */
export function standardQuestionSet(company: string): FormQuestion[] {
  const base: Array<[string, string, FormQuestionType, boolean]> = [
    ["first_name", "First name", "text", true],
    ["last_name", "Last name", "text", true],
    ["email", "Email", "email", true],
    ["phone", "Phone", "phone", true],
    ["location", "Current location", "text", true],
    ["linkedin", "LinkedIn profile", "url", false],
    ["website", "Portfolio or website", "url", false],
    ["resume", "Resume/CV", "file", true],
    ["cover_letter", "Cover letter", "textarea", false],
    ["work_rights", "Do you have the right to work in Australia?", "text", true],
    ["sponsorship", "Will you now or in the future require visa sponsorship?", "boolean", true],
    ["salary", "What are your salary expectations?", "text", false],
    ["notice", "What is your notice period / earliest start date?", "text", false],
    ["motivation", `Why do you want to work at ${company || "this company"}?`, "textarea", false],
  ];
  return base.map(([id, label, type, required]) =>
    buildQuestion({ id: `std:${id}`, fieldName: id, label, type, required, options: [] }),
  );
}

function splitName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { first: parts[0] || "", last: "" };
  return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
}

function normalizeUrl(value?: string) {
  const trimmed = (value || "").trim();
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

const YES = /^(y|yes|true|1|i do|i will|i am|correct)\b/i;
const NO = /^(n|no|false|0|i do not|i don t|i will not|not required|none)\b/i;
// Option labels are matched on words only: a numbered option such as "1. AU Citizen" must never read as "yes".
const OPTION_YES = /^(y|yes|true|i do|i will|i am|correct)\b/i;
const OPTION_NO = /^(n|no|false|i do not|i don t|i will not|not required|none)\b/i;

/** Map a free-text answer onto one of a question's options (exact, contains, yes/no synonyms). */
export function matchOption(value: string, options: QuestionOption[]): QuestionOption | null {
  if (!options.length || !value.trim()) return null;
  const target = normalizeQuestionLabel(value);
  const normalized = options.map((option) => ({ option, label: normalizeQuestionLabel(option.label) }));
  const exact = normalized.find((entry) => entry.label === target || normalizeQuestionLabel(entry.option.value) === target);
  if (exact) return exact.option;
  if (YES.test(target)) {
    const yes = normalized.find((entry) => OPTION_YES.test(entry.label));
    if (yes) return yes.option;
  }
  if (NO.test(target)) {
    const no = normalized.find((entry) => OPTION_NO.test(entry.label));
    if (no) return no.option;
  }
  const contains = normalized.find((entry) => entry.label && (entry.label.includes(target) || target.includes(entry.label)));
  if (contains) return contains.option;
  const targetTokens = new Set(target.split(" ").filter((token) => token.length > 2));
  let best: { option: QuestionOption; score: number } | null = null;
  for (const entry of normalized) {
    const tokens = entry.label.split(" ").filter((token) => token.length > 2);
    if (!tokens.length) continue;
    const shared = tokens.filter((token) => targetTokens.has(token)).length;
    const score = shared / Math.max(tokens.length, targetTokens.size || 1);
    if (shared && (!best || score > best.score)) best = { option: entry.option, score };
  }
  return best && best.score >= 0.34 ? best.option : null;
}

const DECLINE_OPTION = /decline|prefer not|don t wish|do not wish|not to (say|answer|disclose)|rather not/;

function yesNo(value: "" | "yes" | "no") {
  return value === "yes" ? "Yes" : value === "no" ? "No" : "";
}

/** "Australian citizen" answers "Are you legally authorised to work here?" with Yes. A status that does not clearly give the right is never turned into an answer. */
export function yesNoFromWorkRights(status: string) {
  const text = status.trim();
  return /citizen|permanent|unrestricted|full|yes|valid|working visa|right to work|authori[sz]ed/i.test(text) && !/\b(no|not|requires?|need)\b/i.test(text) ? "Yes" : "";
}

function isYesNoQuestion(question: Pick<FormQuestion, "type" | "options">) {
  return question.type === "boolean" || (question.options.length === 2 && question.options.every((option) => /^(yes|no)\b/i.test(option.label.trim())));
}

/** One "yes" choice and at least one "no": the wording decides the answer, even with a third choice such as "Unsure". */
function takesYesOrNo(question: Pick<FormQuestion, "type" | "options">) {
  const labels = question.options.map((option) => normalizeQuestionLabel(option.label));
  return isYesNoQuestion(question) || (labels.filter((label) => OPTION_YES.test(label)).length === 1 && labels.some((label) => OPTION_NO.test(label)));
}

function makeAnswer(
  question: FormQuestion,
  value: string,
  source: AnswerSource,
  confidence: number,
  note?: string,
): DraftAnswer {
  const sensitive = isSensitiveCategory(question.category);
  let finalValue = value.trim();
  let needsInput = false;
  if (question.type === "boolean" || question.options.length === 2) {
    if (/^(true|yes|y)$/i.test(finalValue)) finalValue = "Yes";
    else if (/^(false|no|n)$/i.test(finalValue)) finalValue = "No";
  }
  if (question.options.length && finalValue && question.type !== "file") {
    const option = matchOption(finalValue, question.options);
    if (option) finalValue = option.label;
    else {
      // A value that is not one of the form's options cannot be submitted, so leave it for the applicant to choose.
      needsInput = question.required;
      finalValue = "";
      note = note || "Could not map the answer onto one of the form's options.";
    }
  }
  // A yes/no question cannot take a sentence: leave it for the applicant rather than send text a form will not accept.
  if (question.type === "boolean" && !question.options.length && finalValue && !/^(yes|no)$/i.test(finalValue)) {
    needsInput = question.required;
    finalValue = "";
    note = note || "This question needs a Yes or No.";
  }
  if (!finalValue && question.required && question.type !== "file") needsInput = true;
  return {
    questionId: question.id,
    fieldName: question.fieldName,
    label: question.label,
    type: question.type,
    category: question.category,
    required: question.required,
    options: question.options,
    value: finalValue,
    source,
    confidence: finalValue ? confidence : 0,
    needsInput,
    sensitive,
    note,
  };
}

/** Yes/No work-rights and sponsorship questions are answered by what "Yes" means in their own wording, never by the category alone. */
function answerRightsQuestion(question: FormQuestion, preferences: ApplicantPreferences, memory: MemoryEntry[]): DraftAnswer {
  const meaning = yesMeans(question.label);
  // A remembered status ("Australian citizen") is not an answer to a yes/no question, unless the form offers it as an option or takes free text.
  const usable = (value: string) =>
    (!question.options.length && question.type !== "boolean") ||
    /^(yes|no|true|false|y|n)$/i.test(value.trim()) ||
    question.options.some((option) => normalizeQuestionLabel(option.label) === normalizeQuestionLabel(value));
  const exact = memory.find((entry) => normalizeQuestionLabel(entry.questionPattern) === normalizeQuestionLabel(question.label) && entry.answer.trim() && usable(entry.answer));
  const same = exact ?? (meaning === "unclear" ? undefined : memory.find((entry) => /^(yes|no|true|false|y|n)$/i.test(entry.answer.trim()) && yesMeans(entry.questionPattern) === meaning));
  if (same) return makeAnswer(question, same.answer, "memory", 0.95);
  const answer = answerWorkRightsYesNo(question.label, preferences);
  if (answer) return makeAnswer(question, answer, "preference", 0.95);
  return { ...makeAnswer(question, "", "preference", 0, "Your saved work rights do not clearly answer this wording. Please answer it once; it is remembered."), needsInput: question.required };
}

const FILLER = new Set("a an the your you do does did have has any of in with to for is are at on and or this that our we us will would can could be as if please".split(" "));
/** What a question is about, without the words that only join it together. "C#", "C++" and "R" stay apart. */
const subject = (label: string) => new Set(normalizeQuestionLabel(label.replace(/c\+\+/gi, " cplusplus ").replace(/\b([cf])#/gi, " $1sharp ").replace(/\.net\b/gi, " dotnet ")).split(" ").filter((word) => word && !FILLER.has(word)));
const sameSubject = (left: string, right: string) => {
  const a = subject(left);
  const b = subject(right);
  return a.size === b.size && [...a].every((word) => b.has(word));
};

export type MemoryEntry = { questionPattern: string; answer: string };

export function findMemoryAnswer(question: FormQuestion, memory: MemoryEntry[]): MemoryEntry | null {
  const target = normalizeQuestionLabel(question.label);
  if (!target) return null;
  const targetTokens = new Set(target.split(" ").filter((token) => token.length > 2));
  let best: { entry: MemoryEntry; score: number } | null = null;
  for (const entry of memory) {
    const pattern = normalizeQuestionLabel(entry.questionPattern);
    if (!pattern || !entry.answer.trim()) continue;
    if (pattern === target && sameSubject(entry.questionPattern, question.label)) return entry;
    if (classifyQuestion(pattern) !== question.category) continue;
    const tokens = pattern.split(" ").filter((token) => token.length > 2);
    const shared = tokens.filter((token) => targetTokens.has(token)).length;
    const score = (2 * shared) / (tokens.length + targetTokens.size || 1);
    if (!best || score > best.score) best = { entry, score };
  }
  // These share one meaning however they are worded. Anything else must be about the same thing: "years with Python" does not answer "years with Java".
  if (question.category === "sponsorship" || question.category === "work_rights" || question.category === "notice") return best && best.score >= 0.4 ? best.entry : null;
  return memory.find((entry) => entry.answer.trim() && classifyQuestion(entry.questionPattern) === question.category && sameSubject(entry.questionPattern, question.label)) || null;
}

/**
 * Deterministic answers from the profile, saved preferences, and the question bank. Returns null when the
 * question needs generated (AI) content.
 */
export function answerDeterministically(args: {
  question: FormQuestion;
  profile: CandidateProfile;
  preferences: ApplicantPreferences;
  memory: MemoryEntry[];
  company: string;
}): DraftAnswer | null {
  const { question, profile, preferences } = args;
  // An optional tick-box that asks to be contacted about other roles or marketing is the applicant's own choice: it is left unticked, never guessed.
  if (!question.required && question.type !== "file" && OPTIONAL_CONTACT_OPT_IN.test(question.label)) {
    return { ...makeAnswer(question, "", "default", 1, "Left unticked: being contacted about other roles is your choice."), needsInput: false };
  }
  const name = splitName(profile.name || "");
  const remembered = findMemoryAnswer(question, args.memory);

  switch (question.category) {
    case "first_name":
      return makeAnswer(question, name.first, "profile", 0.99);
    case "last_name":
      return makeAnswer(question, name.last, "profile", 0.99);
    case "full_name":
      return makeAnswer(question, profile.name || "", "profile", 0.99);
    case "preferred_name":
      return makeAnswer(question, name.first, "profile", 0.9);
    case "email":
      return makeAnswer(question, profile.email || profile.workEmail || "", "profile", 0.99);
    case "phone":
      return makeAnswer(question, profile.phone || "", "profile", 0.99);
    case "linkedin":
      return makeAnswer(question, normalizeUrl(profile.linkedin), "profile", 0.97);
    case "github":
      return makeAnswer(question, normalizeUrl(preferences.github), "preference", 0.95);
    case "website":
      return makeAnswer(question, normalizeUrl(profile.website), "profile", 0.95);
    case "location":
      return makeAnswer(question, preferences.currentLocation || profile.location || "", "preference", 0.95);
    case "current_company":
      if (remembered) return makeAnswer(question, remembered.answer, "memory", 0.95);
      if (preferences.currentCompany) return makeAnswer(question, preferences.currentCompany, "preference", 0.9);
      return makeAnswer(question, profile.currentEmployer || "", "profile", 0.85, profile.currentEmployer ? undefined : "Add your current employer in Application preferences.");
    case "resume":
      return { ...makeAnswer(question, "Attached resume", "document", 1), needsInput: false };
    case "cover_letter":
      // Filled with the generated cover letter by the preparer.
      return null;
    case "work_rights":
      if (takesYesOrNo(question)) return answerRightsQuestion(question, preferences, args.memory);
      if (remembered && !(isYesNoQuestion(question) && !/^(yes|no|true|false|y|n)$/i.test(remembered.answer.trim()))) {
        const fromMemory = makeAnswer(question, remembered.answer, "memory", 0.95);
        // A remembered status from another form's wording may not exist in this form's options; then use the saved preference.
        if (!fromMemory.needsInput || !question.options.length) return fromMemory;
      }
      {
        // Status lists ("AU citizen / NZ citizen / other visa"): a visa holder takes the visa or "other" option, never a citizenship one.
        const statusList = question.options.length > 0 && !question.options.every((option) => OPTION_YES.test(normalizeQuestionLabel(option.label)) || OPTION_NO.test(normalizeQuestionLabel(option.label)));
        if (statusList && /\b(visa|temporary|work permit|subclass|485|482|working holiday)\b/i.test(preferences.workRights)) {
          const visaOption = question.options.find((option) => /\b(visa|temporary|permit|holder|other)\b/i.test(option.label) && !/\b(citizen|permanent resident)\b/i.test(option.label));
          if (visaOption) return makeAnswer(question, visaOption.label, "preference", 0.85);
        }
      }
      if (question.options.length || question.type === "boolean") {
        const hasRights = yesNoFromWorkRights(preferences.workRights) === "Yes";
        const answer = preferences.workRights ? (hasRights ? "Yes" : preferences.workRights) : "";
        return makeAnswer(question, answer, "preference", 0.9);
      }
      return makeAnswer(question, preferences.workRights, "preference", 0.95);
    case "sponsorship":
      if (takesYesOrNo(question) || !question.options.length) return answerRightsQuestion(question, preferences, args.memory);
      return makeAnswer(question, remembered?.answer || yesNo(preferences.requiresSponsorship), remembered ? "memory" : "preference", 0.95);
    case "salary":
      return makeAnswer(question, remembered?.answer || preferences.salaryExpectation, remembered ? "memory" : "preference", 0.9);
    case "notice":
      return makeAnswer(question, remembered?.answer || preferences.noticePeriod, remembered ? "memory" : "preference", 0.9);
    case "relocation": {
      const value = remembered?.answer || yesNo(preferences.willingToRelocate);
      return value ? makeAnswer(question, value, remembered ? "memory" : "preference", 0.85) : null;
    }
    case "workplace": {
      // Choice lists like "office / hybrid / remote" cannot take a Yes/No: a hybrid-friendly applicant picks the hybrid option.
      const wantsHybrid = YES.test(normalizeQuestionLabel(preferences.hybridOk || ""));
      const hybridOption = question.options.length ? question.options.find((option) => /\bhybrid\b/i.test(option.label)) : undefined;
      const isYesNoList = question.options.every((option) => YES.test(normalizeQuestionLabel(option.label)) || NO.test(normalizeQuestionLabel(option.label)));
      if (!remembered && wantsHybrid && hybridOption && !isYesNoList) return makeAnswer(question, hybridOption.label, "preference", 0.85);
      // "In the office five days a week" is stricter than hybrid: a hybrid preference never answers it.
      if (!remembered && /\b(in[- ]?office|on[- ]?site|five days|5 days|full[- ]?time in)\b/i.test(question.label)) {
        return { ...makeAnswer(question, "", "default", 0, "Your hybrid preference does not cover full-time office attendance; please confirm."), needsInput: question.required };
      }
      const value = remembered?.answer || yesNo(preferences.hybridOk);
      return value ? makeAnswer(question, value, remembered ? "memory" : "preference", 0.85) : null;
    }
    case "previous_employment": {
      // "Have you ever been dismissed by an employer?" is about the applicant's record, not about where they worked.
      if (isPersonalDeclarationQuestion(question.label) || PERSONAL_ATTESTATION.test(question.label)) {
        if (remembered) return makeAnswer(question, remembered.answer, "memory", 0.9);
        return { ...makeAnswer(question, "", "default", 0, "Only you can answer this: it is about your own record."), needsInput: question.required };
      }
      if (!asksIfWorkedHere(question.label, args.company)) {
        if (remembered) return makeAnswer(question, remembered.answer, "memory", 0.9);
        return { ...makeAnswer(question, "", "default", 0, "Your profile does not answer this."), needsInput: question.required };
      }
      const company = normalizeQuestionLabel(args.company);
      const worked = Boolean(company) && (profile.employers || []).some((employer) => {
        const name = normalizeQuestionLabel(employer);
        return Boolean(name) && (name.includes(company) || company.includes(name));
      });
      return makeAnswer(question, worked ? "Yes" : "No", "profile", 0.9);
    }
    case "relatives":
      if (remembered) return makeAnswer(question, remembered.answer, "memory", 0.9);
      return { ...makeAnswer(question, "", "default", 0, "Only you can answer this: it is a conflict-of-interest question."), needsInput: question.required };
    case "source":
      return makeAnswer(question, remembered?.answer || preferences.howHeard || "Company careers page", remembered ? "memory" : preferences.howHeard ? "preference" : "default", 0.8, remembered || preferences.howHeard ? undefined : "Defaulted to the company careers page; change it if you heard another way.");
    case "demographic": {
      const decline = question.options.find((option) => DECLINE_OPTION.test(normalizeQuestionLabel(option.label)));
      if (remembered) return makeAnswer(question, remembered.answer, "memory", 0.95);
      if (decline) return makeAnswer(question, decline.label, "default", 0.9, "Voluntary disclosure defaulted to decline.");
      return { ...makeAnswer(question, "", "default", 0), needsInput: question.required };
    }
    case "consent": {
      // A declaration is the applicant's own attestation: only a remembered confirmation fills it, otherwise it waits for them once.
      if (remembered) return makeAnswer(question, remembered.answer, "memory", 0.9);
      // A standing consent the applicant gave once covers privacy, terms and background-check consents. A statement of fact about them never is.
      if (preferences.standingConsent === "yes" && isAutoConfirmableConsent(question.label)) {
        // A consent box may offer "I agree" rather than "Yes": confirm with the form's own affirmative option.
        const agree = question.options.find((option) => /^(yes|i agree|agree|i accept|accept|i consent|consent|i acknowledge|acknowledge|i confirm|confirm)\b/i.test(option.label.trim()));
        return makeAnswer(question, agree ? agree.label : "Yes", "preference", 0.9, "Confirmed from your standing consent.");
      }
      return { ...makeAnswer(question, "", "default", 0, "Your confirmation is required. Tick Remember and it is filled automatically next time."), needsInput: question.required };
    }
    default:
      if (remembered) return makeAnswer(question, remembered.answer, "memory", 0.9);
      return null;
  }
}

/**
 * Picks the most plausible option for a choice question when no better signal exists: the option whose words overlap the
 * candidate and job text most, skipping opt-out choices. Used so candidates review a suggestion instead of starting blank.
 */
export function suggestOption(question: FormQuestion, evidenceText: string): QuestionOption | null {
  // A yes or no about the person ("Have you used Kafka?") is never picked for them. It waits for their answer, which is then remembered.
  if (!question.options.length || takesYesOrNo(question)) return null;
  const words = (value: string) => normalizeQuestionLabel(value).split(" ").filter((token) => token.length > 3);
  const evidence = new Set(words(evidenceText));
  const optOut = /\b(prefer not|decline|none of|not applicable|n a)\b/i;
  let best: { option: QuestionOption; score: number } | null = null;
  for (const option of question.options) {
    if (optOut.test(option.label)) continue;
    const tokens = words(option.label);
    const score = tokens.filter((token) => evidence.has(token)).length / Math.max(tokens.length, 1);
    if (!best || score > best.score) best = { option, score };
  }
  return best ? best.option : question.options[0];
}

/** A model-written answer below this confidence is not approved without a person looking at it. */
export const AUTO_APPROVE_MIN_ANSWER_CONFIDENCE = 0.75;

/** Drafts that could be sent without the applicant reading them, so their facts have to be checked. Weaker ones are held for the applicant anyway. */
export function couldSendUnread(answer: DraftAnswer) {
  return answer.source === "ai" && Boolean(answer.value.trim()) && answer.confidence >= AUTO_APPROVE_MIN_ANSWER_CONFIDENCE;
}

export function finalizeGeneratedAnswer(question: FormQuestion, value: string, confidence = 0.75, note?: string): DraftAnswer {
  return makeAnswer(question, value, "ai", confidence, note);
}

export function applyUserAnswer(answer: DraftAnswer, value: string): DraftAnswer {
  const question: FormQuestion = {
    id: answer.questionId,
    fieldName: answer.fieldName,
    label: answer.label,
    type: answer.type,
    required: answer.required,
    options: answer.options,
    category: answer.category,
  };
  const asked = question.category === "work_rights" && isYesNoQuestion(question) && !/^(yes|no|true|false|y|n)$/i.test(value.trim()) ? answerWorkRightsYesNo(question.label, { workRights: value, requiresSponsorship: "" }) || value : value;
  const next = makeAnswer(question, asked, "user", 1);
  return { ...next, note: next.needsInput ? next.note : undefined };
}

export function countMissing(answers: DraftAnswer[]) {
  return answers.filter((answer) => answer.needsInput).length;
}
