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
const idOf = (row: ConflictRow) => (row._id ? String(row._id) : "");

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
    const baseById = new Map((base[list] ?? []).filter((row) => Boolean(idOf(row))).map((row) => [idOf(row), row] as const));
    const savedRows = saved[list] ?? [];
    const savedById = new Map(savedRows.filter((row) => Boolean(idOf(row))).map((row) => [idOf(row), row] as const));
    const mineRows = mine[list] ?? [];
    const mineIds = new Set(mineRows.map(idOf).filter(Boolean));
    const out: ConflictRow[] = [];

    for (const card of mineRows) {
      const id = idOf(card);
      const before = id ? baseById.get(id) : undefined;
      if (!id || !before) {
        out.push(card);
        continue;
      }
      const latest = savedById.get(id);
      if (!latest) {
        if (changedCard(list, before, card)) {
          out.push(card);
          conflicts.push({ id: `${list}:${id}:card`, label: `${LIST_LABEL[list]} "${cardTitle(list, card)}"`, mine: "Kept on this page", saved: "Removed in the other tab", target: { kind: "card", list, id }, mineValue: card, savedValue: null });
        }
        continue;
      }
      const result: ConflictRow = { ...latest };
      if (card._clientId) result._clientId = card._clientId;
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
    }

    for (const latest of savedRows) {
      const id = idOf(latest);
      if (id && mineIds.has(id)) continue;
      const before = id ? baseById.get(id) : undefined;
      if (!before) {
        out.push(latest);
        continue;
      }
      if (changedCard(list, before, latest)) {
        conflicts.push({ id: `${list}:${id}:card`, label: `${LIST_LABEL[list]} "${cardTitle(list, latest)}"`, mine: "Removed on this page", saved: "Edited in the other tab", target: { kind: "card", list, id }, mineValue: null, savedValue: latest });
      }
    }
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
      [target.list]: profile[target.list].map((row) => (idOf(row) === target.id ? { ...row, [target.field]: text(value) } : row)),
    } as P;
  }
  const rows = profile[target.list];
  const present = rows.some((row) => idOf(row) === target.id);
  if (!value) return { ...profile, [target.list]: rows.filter((row) => idOf(row) !== target.id) } as P;
  const card = value as ConflictRow;
  if (!present) return { ...profile, [target.list]: [...rows, card] } as P;
  return {
    ...profile,
    [target.list]: rows.map((row) => (idOf(row) === target.id ? { ...card, _clientId: row._clientId ?? card._clientId } : row)),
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
