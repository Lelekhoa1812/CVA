// Motivation vs Logic:
// Motivation: importing a resume into a filled-in profile kept the old name and email without a word, and added a second copy of every job already there.
// Logic: empty fields are filled, jobs and projects already in the profile are skipped, and every field that differs is handed back so the person can choose.

export const PROFILE_LABELS = {
  name: "Name", major: "Major", school: "School", studyPeriod: "Study period", email: "Email", workEmail: "Work email", phone: "Phone", website: "Website", linkedin: "LinkedIn", profileSummary: "Profile summary", skills: "Skills", languages: "Languages",
} as const;
export type ScalarField = keyof typeof PROFILE_LABELS;
export type Difference = { field: ScalarField; label: string; current: string; incoming: string };

/** Gives legacy profiles a controlled editor value for every scalar without rewriting existing text. */
export function profileScalars(profile?: Partial<Record<ScalarField, unknown>> | null): Record<ScalarField, string> {
  const fields = Object.keys(PROFILE_LABELS) as ScalarField[];
  return Object.fromEntries(fields.map((field) => {
    const value = profile?.[field];
    return [field, typeof value === "string" ? value : ""];
  })) as Record<ScalarField, string>;
}

const plain = (value: string | null | undefined) => (value ?? "").trim();
const key = (...values: Array<string | null | undefined>) => values.map((value) => plain(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")).join("|");

/** What an import may fill in by itself, and what the person has to choose. */
export function compareScalars(current: Partial<Record<ScalarField, string>>, incoming: Partial<Record<ScalarField, string>>): { fill: Partial<Record<ScalarField, string>>; differ: Difference[] } {
  const fill: Partial<Record<ScalarField, string>> = {};
  const differ: Difference[] = [];
  for (const field of Object.keys(PROFILE_LABELS) as ScalarField[]) {
    const [mine, theirs] = [plain(current[field]), plain(incoming[field])];
    if (!theirs || mine.replace(/\s+/g, " ").toLowerCase() === theirs.replace(/\s+/g, " ").toLowerCase()) continue;
    if (mine) differ.push({ field, label: PROFILE_LABELS[field], current: mine, incoming: theirs });
    else fill[field] = theirs;
  }
  return { fill, differ };
}

type Job = { companyName?: string; role?: string; timeFrom?: string };
/** Jobs that are not in the profile yet. The start year tells two spells in the same role apart. */
export function newJobs<T extends Job>(current: Job[], incoming: T[]): T[] {
  const year = (value?: string) => plain(value).match(/(?:19|20)\d{2}/)?.[0] ?? "";
  return incoming.filter((item) => !current.some((mine) => key(mine.companyName, mine.role) === key(item.companyName, item.role) && (!year(mine.timeFrom) || !year(item.timeFrom) || year(mine.timeFrom) === year(item.timeFrom))));
}
export const newProjects = <T extends { name?: string }>(current: Array<{ name?: string }>, incoming: T[]): T[] => incoming.filter((item) => !plain(item.name) || !current.some((mine) => key(mine.name) === key(item.name)));
