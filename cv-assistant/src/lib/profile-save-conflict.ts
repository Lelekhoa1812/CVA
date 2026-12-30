// Motivation vs Logic:
// Motivation: when a save met a newer profile saved from another tab, the page could only be reloaded, and reloading threw away what was typed.
// Logic: merge three versions field by field: the version this page last loaded or saved (base), the version on the page (mine),
// and the latest saved version (saved). A field changed on one side only takes that side. A field changed differently on both sides
// is a conflict: the page's version is kept until the person picks the saved one. A removed card is a conflict only if the other side edited it.

import { PROFILE_LABELS } from "@/lib/profile-merge";

export type ConflictRow = { _id?: string; _clientId?: string; [key: string]: unknown };
export type ConflictableProfile = { projects: ConflictRow[]; experiences: ConflictRow[]; [key: string]: unknown };
type ListName = "projects" | "experiences";
export type ConflictSide = "mine" | "saved";

const CARD_FIELDS: Record<ListName, Array<{ field: string; label: string }>> = {
  projects: [
    { field: "name", label: "Name" },
    { field: "description", label: "Description" },
  ],
  experiences: [
    { field: "companyName", label: "Company" },
    { field: "role", label: "Role" },
    { field: "location", label: "Location" },
    { field: "timeFrom", label: "Start" },
    { field: "timeTo", label: "End" },
    { field: "description", label: "Description" },
  ],
};
const LIST_LABEL: Record<ListName, string> = { projects: "Project", experiences: "Job" };

export type ConflictTarget =
  | { kind: "scalar"; field: string }
  | { kind: "card-field"; list: ListName; id: string; field: string }
  | { kind: "card"; list: ListName; id: string };

export type ProfileConflict = {
  id: string;
  /** Plain name for the person, e.g. "Work email" or "Job \"Acme\": Role". */
  label: string;
  /** What this page holds, shown for "Keep mine". */
  mine: string;
  /** What the other tab saved, shown for "Use saved". */
  saved: string;
  target: ConflictTarget;
  mineValue: unknown;
  savedValue: unknown;
};

export type ConflictMerge<P> = { profile: P; conflicts: ProfileConflict[] };

const text = (value: unknown) => (typeof value === "string" ? value : "");
// A card's identity: its _id when it has one, else its _clientId. Cards stored without an _id still get matched across the three versions.
const identityOf = (row: ConflictRow) => (row._id ? `id:${String(row._id)}` : row._clientId ? `client:${row._clientId}` : "");

function cardTitle(list: ListName, row: ConflictRow | null | undefined) {
  if (!row) return "";
  if (list === "projects") return text(row.name).trim() || "Untitled project";
  const company = text(row.companyName).trim() || "Untitled job";
  const role = text(row.role).trim();
  return role ? `${company}, ${role}` : company;
}

function changedCard(list: ListName, before: ConflictRow, after: ConflictRow) {
  return CARD_FIELDS[list].some(({ field }) => text(before[field]) !== text(after[field]));
}

/** Gives a card an identity when it has none, so a conflict or a later pick can find it again. */
function ensureIdentity(row: ConflictRow, fallbackKey: string): ConflictRow {
  return identityOf(row) ? row : { ...row, _clientId: fallbackKey };
}

/**
 * For each card in `rows`, the key of its base copy (or undefined when it has no base copy, i.e. it was added). A card is matched by its _id,
 * else by its _clientId, else by its visible fields: the base copy that agrees on the most fields wins, if that is at least half of them and
 * only one base copy is that close. Each base copy is claimed by one card per side.
 */
function matchToBase(list: ListName, base: ConflictRow[], rows: ConflictRow[]): Array<string | undefined> {
  const keyed = base.map((row, index) => ({ row, key: identityOf(row) || `slot:${list}:${index}` }));
  const claimed = new Set<number>();
  const needed = Math.ceil(CARD_FIELDS[list].length / 2);
  return rows.map((row) => {
    const id = identityOf(row);
    if (id) {
      const byIdentity = keyed.find((entry) => identityOf(entry.row) === id);
      if (byIdentity) return byIdentity.key;
    }
    if (row._clientId) {
      const byClientId = keyed.find((entry, index) => !entry.row._id && entry.row._clientId === row._clientId && !claimed.has(index));
      if (byClientId) {
        claimed.add(keyed.indexOf(byClientId));
        return byClientId.key;
      }
    }
    if (row._id) return undefined;
    let best = -1;
    let bestIndexes: number[] = [];
    keyed.forEach((entry, index) => {
      if (entry.row._id || claimed.has(index)) return;
      const score = CARD_FIELDS[list].filter(({ field }) => text(entry.row[field]) === text(row[field])).length;
      if (score > best) {
        best = score;
        bestIndexes = [index];
      } else if (score === best) {
        bestIndexes.push(index);
      }
    });
    if (best < needed || bestIndexes.length !== 1) return undefined;
    claimed.add(bestIndexes[0]);
    return keyed[bestIndexes[0]].key;
  });
}

/** Merges what this page holds with the latest saved profile, using the base both were built from. Conflicts keep the page's version. */
export function mergeSavedProfile<P extends ConflictableProfile>(base: P, mine: P, saved: P): ConflictMerge<P> {
  const conflicts: ProfileConflict[] = [];
  const merged: Record<string, unknown> = { ...saved };

  for (const field of Object.keys(PROFILE_LABELS)) {
    const [b, m, s] = [text(base[field]), text(mine[field]), text(saved[field])];
    if (m === b) {
      merged[field] = s;
    } else if (s === b || s === m) {
      merged[field] = m;
    } else {
      merged[field] = m;
      conflicts.push({ id: `scalar:${field}`, label: PROFILE_LABELS[field as keyof typeof PROFILE_LABELS], mine: m, saved: s, target: { kind: "scalar", field }, mineValue: m, savedValue: s });
    }
  }

  for (const list of ["projects", "experiences"] as const) {
    const baseRows = base[list] ?? [];
    const savedRows = saved[list] ?? [];
    const mineRows = mine[list] ?? [];
    const baseByKey = new Map(baseRows.map((row, index) => [identityOf(row) || `slot:${list}:${index}`, row] as const));
    const mineKeys = matchToBase(list, baseRows, mineRows);
    const savedKeys = matchToBase(list, baseRows, savedRows);
    const savedByKey = new Map<string, ConflictRow>();
    savedRows.forEach((row, index) => {
      const key = savedKeys[index];
      if (key && !savedByKey.has(key)) savedByKey.set(key, row);
    });
    const handled = new Set<string>();
    const out: ConflictRow[] = [];

    mineRows.forEach((card, index) => {
      const key = mineKeys[index];
      const before = key ? baseByKey.get(key) : undefined;
      if (!key || !before) {
        out.push(card);
        return;
      }
      handled.add(key);
      const latest = savedByKey.get(key);
      if (!latest) {
        if (changedCard(list, before, card)) {
          const kept = ensureIdentity(card, key);
          out.push(kept);
          conflicts.push({ id: `${list}:${identityOf(kept)}:card`, label: `${LIST_LABEL[list]} "${cardTitle(list, card)}"`, mine: "Kept on this page", saved: "Removed in the other tab", target: { kind: "card", list, id: identityOf(kept) }, mineValue: kept, savedValue: null });
        }
        return;
      }
      const result: ConflictRow = ensureIdentity({ ...latest, ...(card._clientId ? { _clientId: card._clientId } : {}) }, key);
      const id = identityOf(result);
      for (const { field, label } of CARD_FIELDS[list]) {
        const [b, m, s] = [text(before[field]), text(card[field]), text(latest[field])];
        if (m === b) {
          result[field] = s;
        } else if (s === b || s === m) {
          result[field] = m;
        } else {
          result[field] = m;
          conflicts.push({ id: `${list}:${id}:${field}`, label: `${LIST_LABEL[list]} "${cardTitle(list, card)}": ${label}`, mine: m, saved: s, target: { kind: "card-field", list, id, field }, mineValue: m, savedValue: s });
        }
      }
      out.push(result);
    });

    savedRows.forEach((latest, index) => {
      const key = savedKeys[index];
      if (key && handled.has(key)) return;
      const before = key ? baseByKey.get(key) : undefined;
      if (!key || !before) {
        out.push(latest);
        return;
      }
      if (changedCard(list, before, latest)) {
        const removedHere = ensureIdentity(latest, key);
        conflicts.push({ id: `${list}:${identityOf(removedHere)}:card`, label: `${LIST_LABEL[list]} "${cardTitle(list, latest)}"`, mine: "Removed on this page", saved: "Edited in the other tab", target: { kind: "card", list, id: identityOf(removedHere) }, mineValue: null, savedValue: removedHere });
      }
    });
    merged[list] = out;
  }

  return { profile: merged as P, conflicts };
}

/** Sets one conflict to the page's version or the saved one, leaving every other field as it is. */
export function chooseConflictSide<P extends ConflictableProfile>(profile: P, conflict: ProfileConflict, side: ConflictSide): P {
  const value = side === "mine" ? conflict.mineValue : conflict.savedValue;
  const target = conflict.target;
  if (target.kind === "scalar") {
    return { ...profile, [target.field]: text(value) } as P;
  }
  if (target.kind === "card-field") {
    return {
      ...profile,
      [target.list]: profile[target.list].map((row) => (identityOf(row) === target.id ? { ...row, [target.field]: text(value) } : row)),
    } as P;
  }
  const rows = profile[target.list];
  const present = rows.some((row) => identityOf(row) === target.id);
  if (!value) return { ...profile, [target.list]: rows.filter((row) => identityOf(row) !== target.id) } as P;
  const card = value as ConflictRow;
  if (!present) return { ...profile, [target.list]: [...rows, card] } as P;
  return {
    ...profile,
    [target.list]: rows.map((row) => (identityOf(row) === target.id ? { ...card, _clientId: row._clientId ?? card._clientId } : row)),
  } as P;
}

/** A stable text form of a profile, so two equal profiles compare equal whatever order their keys were added in. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
