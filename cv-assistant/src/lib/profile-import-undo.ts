// Motivation vs Logic:
// Motivation: Undo after a CV import put back a whole-profile snapshot, so everything typed since the import was thrown away.
// Logic: record what the import changed (the empty fields it filled and the jobs and projects it added) and reverse only those.
// A field the person has edited since the import keeps their edit, and a card keeps any field they have changed.

import { sortExperiencesByRecency } from "@/lib/experience-ordering";
import type { ImportedProfileData } from "@/lib/profile-import";
import { compareScalars, newJobs, newProjects, PROFILE_LABELS, type ScalarField } from "@/lib/profile-merge";

export type ImportCard = { _id?: string; _clientId?: string; createdAt?: string; updatedAt?: string; [key: string]: unknown };
export type ImportableProfile = { projects: ImportCard[]; experiences: ImportCard[]; [key: string]: unknown };

export type ImportChange = {
  /** Empty fields the import filled, with the value it wrote. */
  filled: Partial<Record<ScalarField, string>>;
  /** Projects and jobs the import added, as they were when added. */
  projects: ImportCard[];
  experiences: ImportCard[];
};

const SCALAR_FIELDS = Object.keys(PROFILE_LABELS) as ScalarField[];
const PROJECT_FIELDS = ["name", "description"] as const;
const EXPERIENCE_FIELDS = ["companyName", "role", "location", "timeFrom", "timeTo", "description"] as const;

const text = (value: unknown) => (typeof value === "string" ? value : "");
const same = (a: unknown, b: unknown) => text(a).trim() === text(b).trim();

/** Puts an import into the profile. Empty fields are filled and jobs or projects already there are skipped. */
export function applyImport<P extends ImportableProfile>(
  current: P,
  imported: ImportedProfileData,
  options: { newId: () => string; now: number },
): P {
  const stamp = (index: number) => new Date(options.now + index).toISOString();
  const importedProjects: ImportCard[] = newProjects(current.projects as Array<{ name?: string }>, imported.projects || []).map((item, index) => ({
    name: item.name || "",
    description: item.description || "",
    createdAt: stamp(index),
    _clientId: options.newId(),
    _needsSummary: true,
  }));
  const importedExperiences: ImportCard[] = newJobs(current.experiences as Array<{ companyName?: string; role?: string; timeFrom?: string }>, imported.experiences || []).map((item, index) => ({
    companyName: item.companyName || "",
    role: item.role || "",
    timeFrom: item.timeFrom || "",
    timeTo: item.timeTo || "",
    description: item.description || "",
    createdAt: stamp(index),
    updatedAt: stamp(index),
    _clientId: options.newId(),
    _needsSummary: true,
  }));
  const next = {
    ...current,
    ...compareScalars(current as Partial<Record<ScalarField, string>>, imported).fill,
    projects: [...importedProjects, ...current.projects],
    experiences: sortExperiencesByRecency([...importedExperiences, ...current.experiences]),
  };
  return next as P;
}

/** Works out what applyImport changed: the fields that were empty and are now filled, and the cards that are new. */
export function importChangeFrom(before: ImportableProfile, after: ImportableProfile): ImportChange {
  const filled: Partial<Record<ScalarField, string>> = {};
  for (const field of SCALAR_FIELDS) {
    if (!text(before[field]).trim() && text(after[field]).trim()) filled[field] = text(after[field]);
  }
  const known = (list: ImportCard[]) => new Set(list.map((item) => item._clientId).filter(Boolean));
  const beforeProjects = known(before.projects);
  const beforeExperiences = known(before.experiences);
  return {
    filled,
    projects: after.projects.filter((item) => !beforeProjects.has(item._clientId)).map((item) => ({ ...item })),
    experiences: after.experiences.filter((item) => !beforeExperiences.has(item._clientId)).map((item) => ({ ...item })),
  };
}

/** Clears the fields an import wrote, where the person has not changed them since, and removes the cards it added that are now empty. */
function revertCards(cards: ImportCard[], added: ImportCard[], fields: readonly string[]) {
  const addedById = new Map(added.map((item) => [item._clientId, item] as const));
  return cards.flatMap((card) => {
    const was = card._clientId ? addedById.get(card._clientId) : undefined;
    if (!was) return [card];
    const reverted: ImportCard = { ...card };
    for (const field of fields) {
      if (same(card[field], was[field])) reverted[field] = "";
    }
    return fields.some((field) => text(reverted[field]).trim()) ? [reverted] : [];
  });
}

/** Reverses only what an import changed. Anything typed since then stays. Call it with the profile as it is now. */
export function undoImport<P extends ImportableProfile>(current: P, change: ImportChange): P {
  const next: Record<string, unknown> = { ...current };
  for (const field of Object.keys(change.filled) as ScalarField[]) {
    if (same(current[field], change.filled[field])) next[field] = "";
  }
  next.projects = revertCards(current.projects, change.projects, PROJECT_FIELDS);
  next.experiences = revertCards(current.experiences, change.experiences, EXPERIENCE_FIELDS);
  return next as P;
}
