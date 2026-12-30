import { createHash } from "node:crypto";
import type { Profile } from "@/lib/models/User";
import { sortExperiencesByRecency } from "@/lib/experience-ordering";
import { cleanPdfText } from "@/lib/resume/pdf-text";
import { splitSentences } from "@/lib/text/sentences";
import { LIMITS, type FactSnapshot, type TextBlock, type ContentDoc, type DocumentKind } from "./types";

// Motivation vs Logic:
// Motivation: a model that types an employer or a date can change it. A restyle must never do that.
// Logic: facts are copied once from the profile into a snapshot with short ids. The model refers to ids; code inserts the values.

type LooseProfile = Partial<Record<keyof Profile, unknown>> & Record<string, unknown>;
/** The most a short profile field (name, contact, employer, role, place, school, project, dates) can hold. Profile saving accepts this much, and the layout wraps it. */
const PROFILE_FIELD_CHARS = 500;
const str = (value: unknown, max = 400) => (typeof value === "string" ? cleanPdfText(value).replace(/\s+/g, " ").trim().slice(0, max) : "");
const long = (value: unknown, max = 8_000) => (typeof value === "string" ? cleanPdfText(value).replace(/\r\n?/g, "\n").trim().slice(0, max) : "");
const isLonger = (value: unknown, max: number) => typeof value === "string" && cleanPdfText(value).trim().length > max;
const short = (value: string) => `"${value.length > 60 ? `${value.slice(0, 57).trimEnd()}...` : value}"`;
/** "A, B, C and 4 more". */
export const nameSome = (names: string[], most = 3) => {
  const shown = names.length <= most ? names : [...names.slice(0, most), `${names.length - most} more`];
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : shown.join("");
};

export function stripMarkdown(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\((?:[^)]+)\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/(^|[\s(])\*(\S(?:.*?\S)?)\*(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1");
}

const BULLET = /^\s*(?:[-*•▪◦·–—]|\d{1,2}[.)])\s+/;

/** Splits a description into bullets: by its own lines first, then by inline markers, then by sentences. Never rewrites. */
export function splitBullets(value: string): string[] {
  const plain = stripMarkdown(value);
  const clean = (line: string) => line.replace(BULLET, "").replace(/\s+/g, " ").trim();
  const lines = plain.split(/\n+/).filter((line) => line.trim());
  // A wrapped line belongs to the bullet above it when the text uses bullet markers.
  const marked = lines.filter((line) => BULLET.test(line)).length;
  const joined = marked >= 2 ? lines.reduce<string[]>((all, line) => (BULLET.test(line) || !all.length ? [...all, line] : [...all.slice(0, -1), `${all[all.length - 1]} ${line}`]), []) : lines;
  if (joined.length > 1) return joined.map(clean).filter(Boolean);
  const inline = plain.replace(/\s+[•▪]\s+/g, "\n").split("\n").map(clean).filter(Boolean);
  if (inline.length > 1) return inline;
  // A piece that starts in lower case carries on from the one before it.
  return splitSentences(plain).reduce<string[]>((all, piece) => (all.length && /^\p{Ll}/u.test(piece) ? [...all.slice(0, -1), `${all[all.length - 1]} ${piece}`] : [...all, piece]), []).map(clean).filter(Boolean);
}

/** A job that has a start date and no end date is still running, so it reads "Present". No dates stay empty, and an end date alone stays as it is. */
function dates(from: string, to: string): string {
  if (from && to) return `${from} – ${to}`;
  return from ? `${from} – Present` : to;
}

export function buildSnapshot(input: unknown): FactSnapshot {
  const profile = (input && typeof input === "object" ? input : {}) as LooseProfile;
  const experiences = Array.isArray(profile.experiences) ? (profile.experiences as Array<Record<string, unknown>>) : [];
  const projects = Array.isArray(profile.projects) ? (profile.projects as Array<Record<string, unknown>>) : [];
  const details = (item: Record<string, unknown>) => long(item.description) || long(item.summary);
  const sorted = sortExperiencesByRecency(experiences.map((item) => ({ ...item })) as never[]) as Array<Record<string, unknown>>;
  const named = sorted.filter((item) => str(item.companyName) || str(item.role));
  const titled = projects.filter((item) => str(item.name));
  // Short fields are kept whole up to the length profile saving accepts. A value longer than that is named below, never cut silently.
  const cutFields: string[] = [];
  const field = (value: unknown, label: string) => {
    const text = typeof value === "string" ? cleanPdfText(value).replace(/\s+/g, " ").trim() : "";
    if (text.length > PROFILE_FIELD_CHARS) cutFields.push(label);
    return text.slice(0, PROFILE_FIELD_CHARS);
  };
  const school = field(profile.school, "your school");
  const major = field(profile.major, "your major");
  const skills = splitSkills(long(profile.skills, 24_000));
  const facts: FactSnapshot = {
    name: field(profile.name, "your name"),
    email: field(profile.email, "your email") || field(profile.workEmail, "your work email"),
    phone: field(profile.phone, "your phone"),
    website: field(profile.website, "your website"),
    linkedin: field(profile.linkedin, "your LinkedIn"),
    summary: stripMarkdown(long(profile.profileSummary, 3_000)).replace(/\s+/g, " ").trim(),
    experience: named.slice(0, LIMITS.jobs).map((item, index) => ({
      id: `e${index + 1}`,
      company: field(item.companyName, "an employer"),
      role: field(item.role, "a job title"),
      location: field(item.location, "a location"),
      dates: dates(field(item.timeFrom, "a start date"), field(item.timeTo, "an end date")),
      source: details(item),
    })),
    projects: titled.slice(0, LIMITS.projects).map((item, index) => ({ id: `p${index + 1}`, name: field(item.name, "a project name"), source: details(item) })),
    education: school || major ? [{ id: "d1", school, qualification: major, dates: field(profile.studyPeriod, "your study period") }] : [],
    skills: skills.filter((item) => item.length <= LIMITS.skillChars).slice(0, LIMITS.skills),
    languages: stripMarkdown(long(profile.languages, 600)).replace(/\s*\n+\s*/g, ", ").replace(/\s+/g, " ").trim(),
    stated: [],
  };

  // Everything that could not be copied is named, so nothing goes missing without a word.
  const dropped: string[] = [];
  const nameless = sorted.filter((item) => !named.includes(item)).map(details).filter(Boolean);
  if (nameless.length) dropped.push(`${nameless.length === 1 ? "One job has" : `${nameless.length} jobs have`} no title or employer in Your Profile, so I left ${nameless.length === 1 ? "it" : "them"} out: ${nameSome(nameless.map((text) => short(text.replace(/\s+/g, " "))))}.`);
  const unnamed = projects.filter((item) => !titled.includes(item)).map(details).filter(Boolean);
  if (unnamed.length) dropped.push(`${unnamed.length === 1 ? "One project has" : `${unnamed.length} projects have`} no name in Your Profile, so I left ${unnamed.length === 1 ? "it" : "them"} out: ${nameSome(unnamed.map((text) => short(text.replace(/\s+/g, " "))))}.`);
  const olderJobs = named.slice(LIMITS.jobs).map((item) => [str(item.role, 60), str(item.companyName, 60)].filter(Boolean).join(" at "));
  if (olderJobs.length) dropped.push(`I can use ${LIMITS.jobs} jobs, so I left out the oldest ${olderJobs.length}: ${nameSome(olderJobs.map(short))}.`);
  const moreProjects = titled.slice(LIMITS.projects).map((item) => str(item.name, 60));
  if (moreProjects.length) dropped.push(`I can use ${LIMITS.projects} projects, so I left out ${moreProjects.length}: ${nameSome(moreProjects.map(short))}.`);
  const kept = new Set(facts.skills);
  const lostSkills = skills.filter((item) => !kept.has(item));
  if (lostSkills.length) dropped.push(`I left out ${lostSkills.length === 1 ? "one skill" : `${lostSkills.length} skills`}, because a skill can be ${LIMITS.skillChars} letters long and I can use ${LIMITS.skills}: ${nameSome(lostSkills.map(short))}.`);
  const cut = [
    ...cutFields, ...(isLonger(profile.profileSummary, 3_000) ? ["your summary"] : []), ...(isLonger(profile.skills, 24_000) ? ["your skills"] : []), ...(isLonger(profile.languages, 600) ? ["your languages"] : []),
    ...[...named.slice(0, LIMITS.jobs), ...titled.slice(0, LIMITS.projects)].filter((item) => isLonger(str(item.description) ? item.description : item.summary, 8_000)).map((item) => str(item.companyName, 60) || str(item.role, 60) || str(item.name, 60)),
  ];
  if (cut.length) dropped.push(`Some text is longer than I can use, so I left out the end of ${nameSome(cut)}.`);
  return dropped.length ? { ...facts, dropped } : facts;
}

function splitSkills(value: string): string[] {
  const seen = new Set<string>();
  return stripMarkdown(value)
    .split(/[\n;,]+(?![^(]*\))/)
    // "Languages: Python" keeps the skill, drops the group heading the person typed.
    .map((item) => item.replace(BULLET, "").replace(/^[A-Z][\w &/]{2,30}:\s*/, "").replace(/\s+/g, " ").replace(/\.$/, "").trim())
    .filter((item) => item && !seen.has(item.toLowerCase()) && seen.add(item.toLowerCase()));
}

/** Changes when any fact changes. Used to tell the person that their profile has moved on since a version was made. */
export function snapshotHash(facts: FactSnapshot): string {
  return createHash("sha256").update(JSON.stringify({ ...facts, stated: [], dropped: undefined })).digest("hex").slice(0, 32);
}

export function contentHash(content: ContentDoc): string {
  return createHash("sha256").update(JSON.stringify(content)).digest("hex").slice(0, 32);
}

const block = (id: string, text: string, sourceIds: string[]): TextBlock => ({ id, text, sourceIds, origin: "verbatim" });

/** The person's own words, unedited. The starting point, and what we fall back to when a rewrite cannot be trusted. */
export function verbatimContent(kind: DocumentKind, facts: FactSnapshot): ContentDoc {
  return {
    kind,
    summary: facts.summary && kind === "resume" ? block("s", facts.summary, ["summary"]) : null,
    experience: kind === "resume" ? facts.experience.map((item) => ({ factId: item.id, bullets: splitBullets(item.source).map((text, i) => block(`${item.id}.${i + 1}`, text, [item.id])) })) : [],
    projects: kind === "resume" ? facts.projects.map((item) => ({ factId: item.id, bullets: splitBullets(item.source).map((text, i) => block(`${item.id}.${i + 1}`, text, [item.id])) })) : [],
    education: kind === "resume" ? facts.education.map((item) => item.id) : [],
    skills: kind === "resume" && facts.skills.length ? [{ label: "", items: facts.skills }] : [],
    showLanguages: kind === "resume" && Boolean(facts.languages),
    showHeadline: kind === "resume",
    hiddenContacts: [],
    letter: null,
    omitted: [],
  };
}

export const languageList = (facts: FactSnapshot) => facts.languages.split(/\s*(?:[,;|]|\band\b)\s*/).filter(Boolean);
/** The languages that match these names, or nothing when that is all of them. */
export function chooseLanguages(facts: FactSnapshot, names: string[]): string[] | undefined {
  const all = languageList(facts);
  const first = (value: string) => value.toLowerCase().match(/\p{L}+/u)?.[0] ?? "";
  const kept = all.filter((item) => names.some((name) => first(name) === first(item)));
  return kept.length && kept.length < all.length ? kept : undefined;
}
export const languagesOf = (content: ContentDoc, facts: FactSnapshot): string => (content.languages ? chooseLanguages(facts, content.languages)?.join(", ") : undefined) ?? facts.languages;

/** The text behind one source id. */
export function sourceText(facts: FactSnapshot, id: string): string {
  if (id === "summary") return facts.summary;
  if (id === "skills") return facts.skills.join(", ");
  if (id === "languages") return facts.languages;
  const experience = facts.experience.find((item) => item.id === id);
  if (experience) return [experience.role, experience.company, experience.location, experience.dates, stripMarkdown(experience.source)].join("\n");
  const project = facts.projects.find((item) => item.id === id);
  if (project) return `${project.name}\n${stripMarkdown(project.source)}`;
  const education = facts.education.find((item) => item.id === id);
  if (education) return [education.school, education.qualification, education.dates].join("\n");
  return facts.stated.find((item) => item.id === id)?.text ?? "";
}

export function allSourceIds(facts: FactSnapshot): string[] {
  return [
    ...(facts.summary ? ["summary"] : []), ...(facts.skills.length ? ["skills"] : []), ...(facts.languages ? ["languages"] : []),
    ...facts.experience.map((item) => item.id), ...facts.projects.map((item) => item.id), ...facts.education.map((item) => item.id), ...facts.stated.map((item) => item.id),
  ];
}
