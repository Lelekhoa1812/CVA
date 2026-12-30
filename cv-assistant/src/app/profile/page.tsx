"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import HoverTooltip from "@/components/ui/HoverTooltip";
import ModuleShell from "@/components/ui/ModuleShell";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import GlassPanel from "@/components/ui/GlassPanel";
import SectionHeading from "@/components/ui/SectionHeading";
import { Reveal, StaggerGroup, StaggerItem } from "@/components/motion/Reveal";
import { buildApiUrl } from "@/lib/api";
import { apiErrorText } from "@/lib/api-error";
import {
  sortExperiencesByRecency,
  type ExperienceOrderingMetadata,
} from "@/lib/experience-ordering";
import type { ImportedProfileData } from "@/lib/profile-import";
import { useUnsavedGuard } from "@/lib/unsaved";
import { compareScalars, newJobs, newProjects, profileScalars, type Difference } from "@/lib/profile-merge";
import { applyImport, importChangeFrom, undoImport } from "@/lib/profile-import-undo";
import { canonicalJson, chooseConflictSide, mergeSavedProfile, type ConflictSide, type ProfileConflict } from "@/lib/profile-save-conflict";
import { broadcastProfileUpdated } from "@/lib/profile-sync";

type Project = {
  _id?: string;
  name: string;
  description: string;
  summary?: string;
  _needsSummary?: boolean;
  _clientId?: string;
  createdAt?: string;
};

type Experience = {
  _id?: string;
  location?: string;
  companyName: string;
  role: string;
  timeFrom: string;
  timeTo: string;
  description: string;
  summary?: string;
  _needsSummary?: boolean;
  _clientId?: string;
  createdAt?: string;
  updatedAt?: string;
  normalizedTimeTo?: ExperienceOrderingMetadata["normalizedTimeTo"];
  normalizedTimeToSortKey?: ExperienceOrderingMetadata["normalizedTimeToSortKey"];
  normalizedTimeToIsPresent?: ExperienceOrderingMetadata["normalizedTimeToIsPresent"];
  normalizedTimeToSource?: ExperienceOrderingMetadata["normalizedTimeToSource"];
};

type Profile = {
  name: string;
  major: string;
  school: string;
  studyPeriod?: string;
  email: string;
  workEmail?: string;
  phone: string;
  website?: string;
  linkedin?: string;
  profileSummary?: string;
  skills?: string;
  projects: Project[];
  experiences: Experience[];
  languages?: string;
};

type TextSectionField = "profileSummary" | "skills";
type TextSectionAction = "enhance" | "explore";

const TEXT_SECTION_META = {
  profileSummary: {
    apiType: "profile" as const,
    name: "Profile",
    label: "profile",
    exploreTooltip:
      "Explore writes a direct, concise profile from your education, projects, experience, and saved skills so the summary sounds confident and employer-ready.",
  },
  skills: {
    apiType: "skills" as const,
    name: "Skills",
    label: "skills",
    exploreTooltip:
      "Explore derives the strongest employer-friendly skills from your education, projects, and experience so this section stays concise, focused, and ATS-friendly.",
  },
} as const;

const emptyProfile: Profile = {
  ...profileScalars(),
  projects: [],
  experiences: [],
};

const createClientId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
};

const cleanString = (value: string | undefined | null) => value?.trim() || "";

/* Motivation vs Logic:
   Motivation: Explore should build Profile and Skills copy from evidence the user already entered elsewhere instead of making them restate the same story manually.
   Logic: normalize education, projects, experiences, and optional saved skills into one shared payload so both text sections can reuse the same request shape. */
function getTextSectionExploreContext(profile: Profile, field: TextSectionField) {
  const projects = profile.projects
    .map((project) => ({
      name: cleanString(project.name),
      description: cleanString(project.description),
      summary: cleanString(project.summary),
    }))
    .filter((project) => project.name || project.description || project.summary);

  const experiences = profile.experiences
    .map((experience) => ({
      companyName: cleanString(experience.companyName),
      role: cleanString(experience.role),
      timeFrom: cleanString(experience.timeFrom),
      timeTo: cleanString(experience.timeTo),
      description: cleanString(experience.description),
      summary: cleanString(experience.summary),
    }))
    .filter(
      (experience) =>
        experience.companyName ||
        experience.role ||
        experience.timeFrom ||
        experience.timeTo ||
        experience.description ||
        experience.summary
    );

  return {
    major: cleanString(profile.major),
    school: cleanString(profile.school),
    studyPeriod: cleanString(profile.studyPeriod),
    skills: field === "profileSummary" ? cleanString(profile.skills) : "",
    projects,
    experiences,
  };
}

function hasTextSectionExploreEvidence(profile: Profile) {
  const context = getTextSectionExploreContext(profile, "skills");

  return Boolean(
    context.major ||
      context.school ||
      context.studyPeriod ||
      context.projects.length ||
      context.experiences.length
  );
}

function getListIdentity<T extends { _id?: string; createdAt?: string }>(item: T, index: number) {
  if (item._id) return `id:${item._id}`;
  if (item.createdAt) return `created:${item.createdAt}`;
  return `index:${index}`;
}

function ensureClientIds<T extends { _clientId?: string; _id?: string; createdAt?: string }>(
  items: T[] | undefined,
  fallback?: T[]
) {
  const list = items || [];
  const fallbackByIdentity = new Map(
    (fallback || []).map((item, index) => [getListIdentity(item, index), item] as const)
  );

  return list.map((item, index) => ({
    ...item,
    _clientId:
      item._clientId ??
      fallbackByIdentity.get(getListIdentity(item, index))?._clientId ??
      fallback?.[index]?._clientId ??
      createClientId(),
  }));
}

const timestampFrom = (value?: string) => {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isNaN(parsed) ? 0 : parsed;
};

/* Motivation vs Logic:
   Motivation: project cards still follow creation order, so fresh portfolio work should remain visible at the top after an API roundtrip.
   Logic: preserve creation timestamps on each project and sort only that collection by `createdAt` during hydration. */
function sortByCreatedAtDescending<T extends { createdAt?: string }>(items: T[]) {
  return [...items].sort((a, b) => timestampFrom(b.createdAt) - timestampFrom(a.createdAt));
}

const hydrateList = <T extends { createdAt?: string; _clientId?: string; _id?: string }>(
  items: T[] | undefined,
  previous?: T[]
) => sortByCreatedAtDescending(ensureClientIds(items, previous));

const hydrateExperiences = (
  items: Experience[] | undefined,
  previous?: Experience[]
) => sortExperiencesByRecency(ensureClientIds(items, previous));

/* Root Cause vs Logic:
   Root Cause: newly added cards were only pinned while completely blank, so the first keystroke dropped them back into the persisted sort order and made the editor jump to the bottom mid-entry.
   Logic: keep fresh local cards pinned by client ID during rendering until a successful save clears that temporary pin, preserving the stable editing surface without mutating the stored order. */
/** Reads a failed action response and turns Unauthorized into a sign-in sentence. */
async function actionError(response: Response, fallback: string) {
  const data = await response.json().catch(() => ({}));
  return apiErrorText((data as { error?: unknown }).error, fallback);
}

function prioritizeFreshEntries<T extends { _clientId?: string }>(
  items: T[],
  pinnedEntryIds: string[]
) {
  const entries = items.map((item, index) => ({ item, index }));

  if (pinnedEntryIds.length === 0) {
    return entries;
  }

  const pinnedOrder = new Map(pinnedEntryIds.map((id, index) => [id, index] as const));
  const pinnedEntries = entries
    .filter(({ item }) => item._clientId && pinnedOrder.has(item._clientId))
    .sort(
      (left, right) =>
        pinnedOrder.get(left.item._clientId || "")! - pinnedOrder.get(right.item._clientId || "")!
    );

  if (pinnedEntries.length === 0) {
    return entries;
  }

  const pinnedIds = new Set(pinnedEntries.map(({ item }) => item._clientId));
  return [
    ...pinnedEntries,
    ...entries.filter(({ item }) => !item._clientId || !pinnedIds.has(item._clientId)),
  ];
}

/* Root Cause vs Logic:
   Root Cause: using editable strings as React keys caused cards to unmount mid-edit when the key value changed.
   Logic: persist per-card IDs on every project and experience so keyboard input updates the card without the key shifting. */
function hydrateProfile(profile: Partial<Profile> | null | undefined, previous?: Profile): Profile {
  const base = profile || emptyProfile;
  const projects = hydrateList(base.projects, previous?.projects);
  /* Root Cause vs Logic:
     Root Cause: the profile page used to reapply a created-at sort during hydration, so a fresh API response could undo backend reindexing and leave Experience 01 tied to save order instead of role recency.
     Logic: keep project hydration unchanged, but hydrate experiences through the shared recency sorter so the client preserves the same chronology rule the backend persists. */
  const experiences = hydrateExperiences(base.experiences, previous?.experiences);
  return {
    ...base,
    ...profileScalars(base),
    projects,
    experiences,
  };
}

function stripClientIds(profile: Profile): Profile {
  const withoutClientId = <T extends { _clientId?: string }>(item: T) => {
    const clone = { ...item };
    delete clone._clientId;
    return clone;
  };

  return {
    ...profile,
    projects: profile.projects.map(withoutClientId),
    experiences: profile.experiences.map(withoutClientId),
  };
}

/** The saved-state text the page compares its draft with. Key order does not matter, so a merged profile compares equal to the same saved content. */
function profileSnapshot(profile: Profile) {
  return canonicalJson(stripClientIds(profile));
}

type FieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  type?: string;
};

function TextField({ label, value, onChange, placeholder, hint, type = "text" }: FieldProps) {
  // Unique per field: the repeated "Company", "Role" and "Description" fields of every card used to share one id, so only the first card was labelled.
  const id = useId();

  return (
    <label htmlFor={id} className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <span className="text-foreground text-sm font-medium">{label}</span>
        {hint ? <span className="text-muted-foreground text-xs">{hint}</span> : null}
      </div>
      <input
        id={id}
        type={type}
        className="input-premium"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

type TextareaFieldProps = FieldProps & {
  rows?: number;
};

function TextareaField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  rows = 5,
}: TextareaFieldProps) {
  // Unique per field: the repeated "Company", "Role" and "Description" fields of every card used to share one id, so only the first card was labelled.
  const id = useId();

  return (
    <label htmlFor={id} className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <span className="text-foreground text-sm font-medium">{label}</span>
        {hint ? <span className="text-muted-foreground text-xs">{hint}</span> : null}
      </div>
      <textarea
        id={id}
        rows={rows}
        className="input-premium min-h-32 resize-y"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

type TextSectionActionButtonsProps = {
  field: TextSectionField;
  helperText?: string;
  activeAction: TextSectionAction | null;
  copied: boolean;
  onExplore: () => void;
  onEnhance: () => void;
  onCopy: () => void;
};

function TextSectionActionButtons({
  field,
  helperText,
  activeAction,
  copied,
  onExplore,
  onEnhance,
  onCopy,
}: TextSectionActionButtonsProps) {
  const meta = TEXT_SECTION_META[field];

  return (
    <div className="flex flex-wrap items-center gap-2">
      {helperText ? (
        <span className="text-muted-foreground hidden text-xs 2xl:inline">{helperText}</span>
      ) : null}
      <HoverTooltip message={meta.exploreTooltip}>
        <button
          type="button"
          onClick={onExplore}
          className="button-secondary"
          disabled={activeAction !== null}
          title={meta.exploreTooltip}
        >
          {activeAction === "explore" ? "Exploring..." : "Explore"}
        </button>
      </HoverTooltip>
      <button
        type="button"
        onClick={onEnhance}
        className="button-secondary"
        disabled={activeAction !== null}
      >
        {activeAction === "enhance" ? "Enhancing..." : "Enhance"}
      </button>
      <button type="button" onClick={onCopy} className="button-secondary">
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

// Files up to this size go in one request. Larger ones are sent as parts of this size, because the host refuses request bodies over 4.5 MB.
const UPLOAD_PART_BYTES = 3_670_016;

function newUploadId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Sends the parts of one file in turn. The first failure stops the upload and returns its message. */
async function sendUploadParts(file: File, uploadId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const total = Math.ceil(file.size / UPLOAD_PART_BYTES);
  for (let index = 0; index < total; index += 1) {
    const part = file.slice(index * UPLOAD_PART_BYTES, (index + 1) * UPLOAD_PART_BYTES);
    const query = new URLSearchParams({ uploadId, index: String(index), total: String(total) });
    try {
      const res = await fetch(buildApiUrl(`/api/ocr/parts?${query.toString()}`), {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: part,
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return { ok: false, error: apiErrorText(data.error, "Failed to parse file. Try again.") };
      }
    } catch {
      return { ok: false, error: "Failed to parse file. Try again." };
    }
  }
  return { ok: true };
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile>(hydrateProfile(emptyProfile));
  const profileRef = useRef(profile);
  const profileRevisionRef = useRef(0);
  const saveInFlightRef = useRef(false);
  const revisionRef = useRef<string | undefined>(undefined);
  // The saved profile this page last loaded or saved. Two tabs' edits are merged against it when a save finds a newer one.
  const serverBaseRef = useRef<Profile | null>(null);
  const [conflicts, setConflicts] = useState<ProfileConflict[]>([]);
  const [conflictSides, setConflictSides] = useState<Record<string, ConflictSide>>({});
  const [loading, setLoading] = useState(true);
  // Saving is blocked until the stored profile has loaded: saving an empty form over a profile that failed to load would erase it.
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadError, setLoadError] = useState("Nothing has been changed. Check your connection and try again; saving is switched off until your profile has loaded.");
  const [loadAttempt, setLoadAttempt] = useState(0);
  // What the server holds, so unsaved work can be named, guarded and saved from anywhere on the page.
  const [savedCopy, setSavedCopy] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ label: string; restore: () => void } | null>(null);
  const dirty = savedCopy !== null && profileSnapshot(profile) !== savedCopy;
  useUnsavedGuard(dirty);
  const [savedNotice, setSavedNotice] = useState(false);
  // The save bar is sticky at the bottom of the screen. A field that takes focus under it is scrolled clear of it (WCAG 2.4.11);
  // the browser does not do this itself, because a field under the bar still counts as on screen.
  const saveBarShown = Boolean(dirty || undo || savedNotice);
  const saveBarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!saveBarShown) return;
    const keepClear = (event: FocusEvent) => {
      const field = event.target as HTMLElement;
      setTimeout(() => {
        const bar = saveBarRef.current;
        if (!bar || bar.contains(field) || !field.isConnected) return;
        const box = field.getBoundingClientRect();
        const covered = box.bottom - bar.getBoundingClientRect().top;
        if (covered > 0 && box.top < bar.getBoundingClientRect().bottom) window.scrollBy({ top: covered + 16, behavior: "instant" });
      }, 0);
    };
    document.addEventListener("focusin", keepClear);
    return () => document.removeEventListener("focusin", keepClear);
  }, [saveBarShown]);
  const [error, setError] = useState<string | null>(null);
  const [retrySave, setRetrySave] = useState(false);
  const [retryAction, setRetryAction] = useState<(() => void) | null>(null);
  const rememberRetry = (next: (() => void) | null) => setRetryAction(() => next);
  const lastImportFile = useRef<File | null>(null);
  /** Details in the imported resume that are not the ones in the profile. */
  const [differences, setDifferences] = useState<Difference[]>([]);
  const [saving, setSaving] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [textImportOpen, setTextImportOpen] = useState(false);
  const [textImportError, setTextImportError] = useState("");
  const [textImportValue, setTextImportValue] = useState("");
  const [enhancingProject, setEnhancingProject] = useState<number | null>(null);
  const [enhancingExperience, setEnhancingExperience] = useState<number | null>(null);
  const [copiedProject, setCopiedProject] = useState<number | null>(null);
  const [copiedExperience, setCopiedExperience] = useState<number | null>(null);
  const [activeTextSectionAction, setActiveTextSectionAction] = useState<{
    field: TextSectionField;
    action: TextSectionAction;
  } | null>(null);
  const [copiedTextSection, setCopiedTextSection] = useState<TextSectionField | null>(null);
  const [newProjectDraftIds, setNewProjectDraftIds] = useState<string[]>([]);
  const [newExperienceDraftIds, setNewExperienceDraftIds] = useState<string[]>([]);

  function commitProfile(updater: Profile | ((current: Profile) => Profile)) {
    setProfile((current) => {
      const next = typeof updater === "function" ? updater(current) : updater;
      profileRef.current = next;
      profileRevisionRef.current += 1;
      return next;
    });
  }

  function updateProject(index: number, updater: (project: Project) => Project) {
    commitProfile((current) => {
      const nextProjects = [...current.projects];
      nextProjects[index] = updater(nextProjects[index]);
      return { ...current, projects: nextProjects };
    });
  }

  function updateExperience(index: number, updater: (experience: Experience) => Experience) {
    commitProfile((current) => {
      const nextExperiences = [...current.experiences];
      nextExperiences[index] = updater(nextExperiences[index]);
      return { ...current, experiences: nextExperiences };
    });
  }

  function takeImported(items: Difference[]) {
    commitProfile((current) => ({ ...current, ...Object.fromEntries(items.map((item) => [item.field, item.incoming])) }));
    setDifferences((list) => list.filter((item) => !items.includes(item)));
  }

  async function applyImportedData(imported: ImportedProfileData) {
    const before = profileRef.current;
    const after = applyImport(before, imported, { newId: createClientId, now: Date.now() });
    // Undo reverses only what this import changed, so edits typed after it are kept.
    const change = importChangeFrom(before, after);
    const differ = compareScalars(before, imported).differ;
    const known = (imported.experiences || []).length - newJobs(before.experiences, imported.experiences || []).length + (imported.projects || []).length - newProjects(before.projects, imported.projects || []).length;
    setDifferences(differ);
    setUndo({ label: `Resume imported.${known ? ` ${known === 1 ? "One job or project was" : `${known} jobs or projects were`} already here and left as is.` : ""}`, restore: () => { commitProfile((current) => undoImport(current, change)); setDifferences([]); } });
    commitProfile(after);
    setTextImportValue("");
    setTextImportOpen(false);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(buildApiUrl("/api/profile"));
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(apiErrorText(data.error, "Could not load your profile. Try again."));
        }
        const data = await res.json();
        if (cancelled) return;
        const loaded = hydrateProfile(data.profile || profileRef.current, profileRef.current);
        revisionRef.current = data.revision;
        commitProfile(loaded);
        serverBaseRef.current = stripClientIds(loaded);
        setSavedCopy(profileSnapshot(loaded));
        setLoadFailed(false);
      } catch (reason) {
        if (!cancelled) {
          setLoadFailed(true);
          setLoadError(apiErrorText(reason instanceof Error ? reason.message : "", "Nothing has been changed. Check your connection and try again; saving is switched off until your profile has loaded."));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadAttempt]);

  function up<K extends keyof Profile>(key: K, value: Profile[K]) {
    commitProfile((current) => ({ ...current, [key]: value }));
  }

  function addProject() {
    const clientId = createClientId();
    commitProfile((current) => ({
      ...current,
      projects: [
        {
          name: "",
          description: "",
          _needsSummary: true,
          _clientId: clientId,
          createdAt: new Date().toISOString(),
        },
        ...current.projects,
      ],
    }));
    setNewProjectDraftIds((current) => [clientId, ...current.filter((id) => id !== clientId)]);
  }

  function addExperience() {
    const timestamp = new Date().toISOString();
    const clientId = createClientId();
    commitProfile((current) => ({
      ...current,
      experiences: [
        {
          companyName: "",
          role: "",
          timeFrom: "",
          timeTo: "",
          description: "",
          _needsSummary: true,
          _clientId: clientId,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
        ...current.experiences,
      ],
    }));
    setNewExperienceDraftIds((current) => [clientId, ...current.filter((id) => id !== clientId)]);
  }

  function deleteProject(index: number) {
    const removed = profile.projects[index];
    const removedClientId = removed?._clientId;
    if (removed) setUndo({ label: `${removed.name || "Project"} removed.`, restore: () => commitProfile((current) => ({ ...current, projects: [...current.projects.slice(0, index), removed, ...current.projects.slice(index)] })) });
    commitProfile((current) => ({
      ...current,
      projects: current.projects.filter((_, itemIndex) => itemIndex !== index),
    }));
    if (removedClientId) {
      setNewProjectDraftIds((current) => current.filter((id) => id !== removedClientId));
    }
  }

  function deleteExperience(index: number) {
    const removed = profile.experiences[index];
    const removedClientId = removed?._clientId;
    if (removed) setUndo({ label: `${removed.companyName || "Experience"} removed.`, restore: () => commitProfile((current) => ({ ...current, experiences: [...current.experiences.slice(0, index), removed, ...current.experiences.slice(index)] })) });
    commitProfile((current) => ({
      ...current,
      experiences: current.experiences.filter((_, itemIndex) => itemIndex !== index),
    }));
    if (removedClientId) {
      setNewExperienceDraftIds((current) => current.filter((id) => id !== removedClientId));
    }
  }

  /* Motivation: users need one-click explore, enhancement, and copy-to-paste output without duplicating formatting logic across cards.
     Logic: share the text-section metadata and handlers so both narrative fields follow the same editing workflow. */
  function getTextSectionAction(field: TextSectionField) {
    return activeTextSectionAction?.field === field ? activeTextSectionAction.action : null;
  }

  function getTextSectionContent(field: TextSectionField) {
    return (profile[field] || "").trim();
  }

  async function copyTextSection(field: TextSectionField) {
    const formatted = getTextSectionContent(field);
    const meta = TEXT_SECTION_META[field];
    if (!formatted) {
      rememberRetry(null);
      setError(`Please add ${meta.label} details before copying`);
      return;
    }

    try {
      await navigator.clipboard.writeText(formatted);
      setError(null);
      rememberRetry(null);
      setCopiedTextSection(field);
      window.setTimeout(() => {
        setCopiedTextSection((current) => (current === field ? null : current));
      }, 1500);
    } catch {
      rememberRetry(() => void copyTextSection(field));
      setError(`Failed to copy ${meta.label} details. Try again.`);
    }
  }

  async function rewriteTextSection(field: TextSectionField, action: TextSectionAction) {
    const content = getTextSectionContent(field);
    const meta = TEXT_SECTION_META[field];

    if (action === "enhance" && !content) {
      rememberRetry(null);
      setError(`Please add ${meta.label} details before enhancing`);
      return;
    }

    if (action === "explore" && !hasTextSectionExploreEvidence(profile)) {
      rememberRetry(null);
      setError(`Please add education, project, or experience details before exploring ${meta.label}`);
      return;
    }

    setActiveTextSectionAction({ field, action });
    setError(null);
    rememberRetry(null);

    try {
      const res = await fetch(buildApiUrl("/api/enhance"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: meta.apiType,
          name: meta.name,
          description: content,
          mode: action,
          context: action === "explore" ? getTextSectionExploreContext(profile, field) : undefined,
        }),
      });

      if (!res.ok) {
        rememberRetry(() => void rewriteTextSection(field, action));
        setError(await actionError(res, `Failed to ${action} ${meta.label} content. Try again.`));
        return;
      }

      const data = await res.json();
      const before = profileRef.current[field];
      up(field, data.enhancedDescription);
      setUndo({ label: `Your ${meta.label} was rewritten.`, restore: () => up(field, before) });
    } catch {
      rememberRetry(() => void rewriteTextSection(field, action));
      setError(`Failed to ${action} ${meta.label} content. Try again.`);
    } finally {
      setActiveTextSectionAction((current) =>
        current?.field === field && current.action === action ? null : current
      );
    }
  }

  function formatProjectForCopy(project: Project) {
    return [
      project.name.trim() ? `Project: ${project.name.trim()}` : null,
      project.description.trim() ? `Description: ${project.description.trim()}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  }

  function formatExperienceForCopy(experience: Experience) {
    return [
      experience.companyName.trim() ? `Company: ${experience.companyName.trim()}` : null,
      experience.role.trim() ? `Role: ${experience.role.trim()}` : null,
      experience.timeFrom.trim() ? `Start: ${experience.timeFrom.trim()}` : null,
      experience.timeTo.trim() ? `End: ${experience.timeTo.trim()}` : null,
      experience.description.trim() ? `Description: ${experience.description.trim()}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  }

  async function copyProject(index: number) {
    const formatted = formatProjectForCopy(profile.projects[index]);
    if (!formatted) {
      rememberRetry(null);
      setError("Please add project details before copying");
      return;
    }

    try {
      await navigator.clipboard.writeText(formatted);
      setError(null);
      rememberRetry(null);
      setCopiedProject(index);
      window.setTimeout(() => {
        setCopiedProject((current) => (current === index ? null : current));
      }, 1500);
    } catch {
      rememberRetry(() => void copyProject(index));
      setError("Failed to copy project details. Try again.");
    }
  }

  async function copyExperience(index: number) {
    const formatted = formatExperienceForCopy(profile.experiences[index]);
    if (!formatted) {
      rememberRetry(null);
      setError("Please add experience details before copying");
      return;
    }

    try {
      await navigator.clipboard.writeText(formatted);
      setError(null);
      rememberRetry(null);
      setCopiedExperience(index);
      window.setTimeout(() => {
        setCopiedExperience((current) => (current === index ? null : current));
      }, 1500);
    } catch {
      rememberRetry(() => void copyExperience(index));
      setError("Failed to copy experience details. Try again.");
    }
  }

  async function enhanceProject(index: number) {
    const project = profile.projects[index];
    if (!project.description.trim()) {
      rememberRetry(null);
      setError("Please add a description before enhancing");
      return;
    }

    setEnhancingProject(index);
    setError(null);
    rememberRetry(null);

    try {
      const res = await fetch(buildApiUrl("/api/enhance"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "project",
          name: project.name,
          description: project.description,
        }),
      });

      if (!res.ok) {
        rememberRetry(() => void enhanceProject(index));
        setError(await actionError(res, "Failed to enhance project description. Try again."));
        return;
      }

      const data = await res.json();
      setUndo({ label: `${project.name || "Project"} was rewritten.`, restore: () => updateProject(index, (current) => ({ ...current, description: project.description })) });
      updateProject(index, (current) => ({
        ...current,
        description: data.enhancedDescription,
        _needsSummary: true,
      }));
    } catch {
      rememberRetry(() => void enhanceProject(index));
      setError("Failed to enhance project description. Try again.");
    } finally {
      setEnhancingProject(null);
    }
  }

  async function enhanceExperience(index: number) {
    const experience = profile.experiences[index];
    if (!experience.description.trim()) {
      rememberRetry(null);
      setError("Please add a description before enhancing");
      return;
    }

    setEnhancingExperience(index);
    setError(null);
    rememberRetry(null);

    try {
      const res = await fetch(buildApiUrl("/api/enhance"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "experience",
          name: `${experience.companyName} - ${experience.role}`,
          description: experience.description,
        }),
      });

      if (!res.ok) {
        rememberRetry(() => void enhanceExperience(index));
        setError(await actionError(res, "Failed to enhance experience description. Try again."));
        return;
      }

      const data = await res.json();
      setUndo({ label: `${experience.companyName || "Experience"} was rewritten.`, restore: () => updateExperience(index, (current) => ({ ...current, description: experience.description })) });
      updateExperience(index, (current) => ({
        ...current,
        description: data.enhancedDescription,
        _needsSummary: true,
      }));
    } catch {
      rememberRetry(() => void enhanceExperience(index));
      setError("Failed to enhance experience description. Try again.");
    } finally {
      setEnhancingExperience(null);
    }
  }

  /** A save met a newer saved profile (409), or sent no revision (428). Loads the latest saved profile and merges the unsaved edits onto it. */
  async function resolveSaveConflict(reply: { profile?: unknown; revision?: unknown }) {
    try {
      let latest = reply.profile as Partial<Profile> | null | undefined;
      let revision = typeof reply.revision === "string" ? reply.revision : undefined;
      if (!latest || !revision) {
        const res = await fetch(buildApiUrl("/api/profile"));
        if (!res.ok) throw new Error("reload");
        const fresh = await res.json();
        latest = fresh.profile;
        revision = fresh.revision;
      }
      const savedProfile = hydrateProfile(latest || emptyProfile, profileRef.current);
      const savedStripped = stripClientIds(savedProfile);
      const merge = mergeSavedProfile(serverBaseRef.current ?? savedStripped, profileRef.current, savedStripped);
      revisionRef.current = revision;
      serverBaseRef.current = savedStripped;
      setSavedCopy(profileSnapshot(savedProfile));
      commitProfile((current) => hydrateProfile(merge.profile, current));
      setConflicts(merge.conflicts);
      setConflictSides({});
      setUndo(null);
      setRetrySave(false);
      setError(null);
    } catch {
      setRetrySave(true);
      setError("Your profile was changed in another tab, and its latest version could not be loaded. Check your connection and try again. Your edits are still on this page.");
    }
  }

  function pickConflictSide(conflict: ProfileConflict, side: ConflictSide) {
    setConflictSides((current) => ({ ...current, [conflict.id]: side }));
    commitProfile((current) => hydrateProfile(chooseConflictSide(current, conflict, side), current));
  }

  async function save() {
    if (saveInFlightRef.current || loadFailed) {
      return;
    }

    saveInFlightRef.current = true;
    setSaving(true);
    setError(null);
    setRetrySave(false);
    rememberRetry(null);

    try {
      /* Root Cause vs Logic:
         Root Cause: once we stopped hydrating stale save responses, any edits made while the request was still running stayed
         in local state only, so refreshes could "lose" the newest changes even though the user had already pressed save.
         Logic: keep saving in a loop until the server has persisted the latest draft revision, while still refusing to
         overwrite newer in-memory edits with an older response payload. */
      while (true) {
        const saveRevision = profileRevisionRef.current;
        const payload = stripClientIds(profileRef.current);
        const res = await fetch(buildApiUrl("/api/profile"), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...payload, baseRevision: revisionRef.current }),
        });

        if (res.status === 409 || res.status === 428) {
          const data = await res.json().catch(() => ({}));
          await resolveSaveConflict(data);
          return;
        }

        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          setRetrySave(true);
          setError(apiErrorText(data.error, "Could not save your profile. Try again."));
          return;
        }

        const data = await res.json();
        revisionRef.current = data.revision;

        if (saveRevision !== profileRevisionRef.current) {
          continue;
        }

        const saved = hydrateProfile(data.profile || profileRef.current, profileRef.current);
        commitProfile(saved);
        serverBaseRef.current = stripClientIds(saved);
        setSavedCopy(profileSnapshot(saved));
        setConflicts([]);
        setConflictSides({});
        setUndo(null);
        setNewProjectDraftIds([]);
        setNewExperienceDraftIds([]);
        broadcastProfileUpdated();
        setSavedNotice(true);
        setRetrySave(false);
        window.setTimeout(() => setSavedNotice(false), 4000);
        return;
      }
    } catch {
      // A dropped connection or a non-JSON reply used to surface as an unhandled rejection with no message.
      setRetrySave(true);
      setError("Could not save your profile. Check your connection and try again.");
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  }

  async function importResumeFile(file: File) {
    if (file.size > 8 * 1024 * 1024) {
      lastImportFile.current = null;
      rememberRetry(null);
      setError("That file is larger than 8 MB. Import a text-based PDF or DOCX CV instead.");
      return;
    }

    lastImportFile.current = file;
    setOcrLoading(true);
    setError(null);
    rememberRetry(null);

    const retry = () => rememberRetry(() => { const kept = lastImportFile.current; if (kept) void importResumeFile(kept); });

    try {
      let res: Response;
      if (file.size <= UPLOAD_PART_BYTES) {
        const form = new FormData();
        form.append("file", file);
        res = await fetch(buildApiUrl("/api/ocr"), { method: "POST", body: form });
      } else {
        // A larger file goes up in parts, then is joined on the server. Retrying starts the whole upload again with a new id.
        const uploadId = newUploadId();
        const sent = await sendUploadParts(file, uploadId);
        if (!sent.ok) {
          retry();
          setError(sent.error);
          return;
        }
        res = await fetch(buildApiUrl("/api/ocr"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ uploadId, name: file.name, type: file.type }),
        });
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        rememberRetry(() => { const kept = lastImportFile.current; if (kept) void importResumeFile(kept); });
        setError(apiErrorText(data.error, "Failed to parse file. Try again."));
        return;
      }

      const data: { data?: ImportedProfileData } = await res.json();
      lastImportFile.current = null;
      await applyImportedData(data.data || {});
    } catch {
      rememberRetry(() => { const kept = lastImportFile.current; if (kept) void importResumeFile(kept); });
      setError("Failed to parse file. Try again.");
    } finally {
      setOcrLoading(false);
    }
  }

  async function importFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    await importResumeFile(file);
  }

  async function importText() {
    if (!textImportValue.trim()) {
      setTextImportError("Paste resume text before importing");
      return;
    }

    setOcrLoading(true);
    setTextImportError("");

    try {
      const res = await fetch(buildApiUrl("/api/ocr"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: textImportValue }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setTextImportError(apiErrorText(data.error, "Could not read that text. Try again."));
        return;
      }

      const data: { data?: ImportedProfileData } = await res.json();
      await applyImportedData(data.data || {});
    } catch {
      setTextImportError("The text could not be read just now. Please try again.");
    } finally {
      setOcrLoading(false);
    }
  }

  const orderedProjects = useMemo(
    () =>
      prioritizeFreshEntries(profile.projects, newProjectDraftIds),
    [newProjectDraftIds, profile.projects]
  );

  const draftProjects = useMemo(
    () =>
      orderedProjects.filter(({ item }) => item._clientId && newProjectDraftIds.includes(item._clientId)),
    [newProjectDraftIds, orderedProjects]
  );

  const savedProjects = useMemo(
    () =>
      orderedProjects.filter(({ item }) => !item._clientId || !newProjectDraftIds.includes(item._clientId)),
    [newProjectDraftIds, orderedProjects]
  );

  const orderedExperiences = useMemo(
    () =>
      prioritizeFreshEntries(profile.experiences, newExperienceDraftIds),
    [newExperienceDraftIds, profile.experiences]
  );

  const draftExperiences = useMemo(
    () =>
      orderedExperiences.filter(
        ({ item }) => item._clientId && newExperienceDraftIds.includes(item._clientId)
      ),
    [newExperienceDraftIds, orderedExperiences]
  );

  const savedExperiences = useMemo(
    () =>
      orderedExperiences.filter(
        ({ item }) => !item._clientId || !newExperienceDraftIds.includes(item._clientId)
      ),
    [newExperienceDraftIds, orderedExperiences]
  );

  if (loading) {
    return (
      <div className="page-shell flex min-h-[70vh] items-center justify-center">
        <GlassPanel className="flex items-center gap-4 px-6 py-5">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-[hsl(var(--primary)/0.2)] border-t-[hsl(var(--primary))]" />
          <div>
            <p className="text-foreground text-sm font-medium">Loading your profile</p>
          </div>
        </GlassPanel>
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="page-shell flex min-h-[70vh] items-center justify-center">
        <GlassPanel className="max-w-md space-y-4 p-6 text-center">
          <p role="alert" className="text-foreground text-sm font-medium">We could not load your profile.</p>
          <p className="text-muted-foreground text-xs leading-5">{loadError}</p>
          <button type="button" className="button-primary min-h-11" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Try again</button>
        </GlassPanel>
      </div>
    );
  }

  return (
    <>
      <Dialog open={textImportOpen} onOpenChange={(open) => { setTextImportOpen(open); if (!open) setTextImportError(""); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader className="pr-0">
            <DialogTitle>Paste your resume or profile text</DialogTitle>
            <DialogDescription>Free-form text is fine. We will sort it into your details, projects and experience. You can check it before saving.</DialogDescription>
          </DialogHeader>
          <textarea
            aria-label="Resume text to import"
            maxLength={100000}
            className="textarea-premium min-h-[18rem] w-full"
            placeholder="Paste your resume or LinkedIn profile here"
            value={textImportValue}
            onChange={(event) => setTextImportValue(event.target.value)}
          />
          {textImportError ? (
            <div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm leading-6 text-[hsl(var(--danger))]">
              <span>{textImportError}</span>
              {textImportValue.trim() ? <button type="button" className="button-secondary min-h-11" disabled={ocrLoading} onClick={() => void importText()}>Try again</button> : null}
            </div>
          ) : null}
          <div className="mt-4 flex flex-wrap justify-end gap-3">
            <button type="button" onClick={() => { setTextImportOpen(false); setTextImportError(""); }} className="button-secondary">Cancel</button>
            <button type="button" onClick={importText} className="button-primary" disabled={ocrLoading || !textImportValue.trim()}>{ocrLoading ? "Reading the text…" : "Import text"}</button>
          </div>
        </DialogContent>
      </Dialog>

      <ModuleShell title="Profile" description="Your resumes, letters and applications are written from what is here."
        actions={<>
          <label className="button-secondary cursor-pointer focus-within:ring-2 focus-within:ring-ring">
            {ocrLoading ? "Reading file…" : "Import resume"}
            <input type="file" accept=".pdf,.docx" className="sr-only" aria-label="Import a PDF or DOCX resume" onChange={importFile} />
          </label>
          <button type="button" className="button-secondary" onClick={() => setTextImportOpen(true)}>Paste text</button>
        </>}>
      {error ? (
        <Reveal>
          <GlassPanel className="border-destructive/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p role="alert" className="text-sm text-[hsl(var(--danger))]">{error}</p>
              {retrySave ? <button type="button" className="button-secondary min-h-11" onClick={() => void save()}>Try again</button> : retryAction ? <button type="button" className="button-secondary min-h-11" onClick={() => retryAction()}>Try again</button> : null}
            </div>
          </GlassPanel>
        </Reveal>
      ) : null}

      {conflicts.length ? (
        <GlassPanel className="p-4 sm:p-6">
          <div role="status">
            <h2 className="text-base font-semibold">Your profile changed in another tab</h2>
            <p className="mt-1 text-sm text-muted-foreground">We loaded the latest saved profile and kept your unsaved edits. These parts were changed in both places, so your version is kept until you choose. Check them, then save.</p>
          </div>
          <ul className="mt-4 divide-y divide-border">
            {conflicts.map((item) => {
              const side = conflictSides[item.id] ?? "mine";
              return (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <dl className="min-w-0 flex-1 basis-64 text-sm">
                    <dt className="font-medium">{item.label}</dt>
                    <dd className="line-clamp-2 break-words text-muted-foreground">Your version: {item.mine || "Empty"}</dd>
                    <dd className="line-clamp-2 break-words">Saved version: {item.saved || "Empty"}</dd>
                  </dl>
                  <div className="flex gap-2">
                    <button type="button" aria-pressed={side === "mine"} className={side === "mine" ? "button-primary min-h-11" : "button-secondary min-h-11"} onClick={() => pickConflictSide(item, "mine")}>Keep mine</button>
                    <button type="button" aria-pressed={side === "saved"} className={side === "saved" ? "button-primary min-h-11" : "button-secondary min-h-11"} onClick={() => pickConflictSide(item, "saved")}>Use saved</button>
                  </div>
                </li>
              );
            })}
          </ul>
        </GlassPanel>
      ) : null}

      {differences.length ? (
        <GlassPanel className="p-4 sm:p-6">
          <div role="status">
            <h2 className="text-base font-semibold">Your resume says something different</h2>
            <p className="mt-1 text-sm text-muted-foreground">We kept what was in your profile. Choose the resume&rsquo;s version where it is right.</p>
          </div>
          <ul className="mt-4 divide-y divide-border">
            {differences.map((item) => (
              <li key={item.field} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <dl className="min-w-0 flex-1 basis-64 text-sm">
                  <dt className="font-medium">{item.label}</dt>
                  <dd className="line-clamp-2 break-words text-muted-foreground">Profile: {item.current}</dd>
                  <dd className="line-clamp-2 break-words">Resume: {item.incoming}</dd>
                </dl>
                <button type="button" className="button-secondary min-h-11" aria-label={`Use the resume's ${item.label.toLowerCase()}`} onClick={() => takeImported([item])}>Use this</button>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="button-primary min-h-11" onClick={() => takeImported(differences)}>Use all from the resume</button>
            <button type="button" className="button-secondary min-h-11" onClick={() => setDifferences([])}>Keep my profile</button>
          </div>
        </GlassPanel>
      ) : null}

      <Reveal>
        <GlassPanel className="p-6 sm:p-8">
          <SectionHeading
            title="Your details"
            description="These appear at the top of every resume and letter."
            action={
              <div className="flex items-center gap-3">
                {savedNotice ? <span role="status" className="text-muted-foreground text-xs">Saved</span> : null}
                <button onClick={save} className="button-primary" disabled={saving || loadFailed}>
                  {saving ? "Saving…" : "Save"}
                </button>
              </div>
            }
          />

          {/* Motivation: the profile form was previously one long utility list with little hierarchy.
              Logic: group the fields into a two-column editorial layout so scanning, editing, and confidence all improve. */}
          <div className="mt-8 grid gap-4 md:grid-cols-2">
            <TextField label="Name" value={profile.name} onChange={(value) => up("name", value)} />
            <TextField label="Major" value={profile.major} onChange={(value) => up("major", value)} />
            <TextField label="School" value={profile.school} onChange={(value) => up("school", value)} />
            <TextField
              label="Study Period"
              value={profile.studyPeriod || ""}
              onChange={(value) => up("studyPeriod", value)}
              placeholder="2019 - 2023"
            />
            <TextField label="Email" value={profile.email} onChange={(value) => up("email", value)} type="email" />
            <TextField
              label="Work Email"
              value={profile.workEmail || ""}
              onChange={(value) => up("workEmail", value)}
              placeholder="you@company.com"
              type="email"
              hint="Optional"
            />
            <TextField
              label="Website URL"
              value={profile.website || ""}
              onChange={(value) => up("website", value)}
              placeholder="https://yourwebsite.com"
              hint="Optional"
            />
            <TextField
              label="LinkedIn URL"
              value={profile.linkedin || ""}
              onChange={(value) => up("linkedin", value)}
              placeholder="https://linkedin.com/in/yourprofile"
              hint="Optional"
            />
            <TextField label="Phone Number" value={profile.phone} onChange={(value) => up("phone", value)} />
            <TextField
              label="Languages"
              value={profile.languages || ""}
              onChange={(value) => up("languages", value)}
              placeholder="English, Spanish, French"
              hint="Comma separated"
            />
          </div>

          {/* Motivation vs Logic:
              Motivation: Resume generation needs optional narrative and capability sections that users can refine in one
              place, then reuse downstream without rebuilding the same copy on every screen.
              Logic: Persist both long-form Profile and Skills fields on the profile object, and keep their explore/enhance/copy
              actions on shared helpers so both sections follow the same editing workflow. */}
          <div className="mt-8 border-t border-border pt-6">
            <div className="mb-3">
              <h3 className="text-foreground mt-2 text-lg font-semibold">Context you want resumes to carry forward</h3>
              <p className="text-muted-foreground mt-2 text-sm">
                Optional. Add a short professional profile, personal positioning, or any context that helps explain who you are.
              </p>
            </div>
            <label htmlFor="profile-summary" className="space-y-2">
              <div className="flex items-center justify-between gap-4">
                <span className="text-foreground text-sm font-medium">Profile (Optional)</span>
                <TextSectionActionButtons
                  field="profileSummary"
                  activeAction={getTextSectionAction("profileSummary")}
                  copied={copiedTextSection === "profileSummary"}
                  onExplore={() => rewriteTextSection("profileSummary", "explore")}
                  onEnhance={() => rewriteTextSection("profileSummary", "enhance")}
                  onCopy={() => copyTextSection("profileSummary")}
                />
              </div>
              <textarea
                id="profile-summary"
                className="textarea-premium min-h-[12rem]"
                value={profile.profileSummary || ""}
                placeholder="Product-minded software engineer with experience shipping AI-assisted workflows, translating ambiguity into systems, and collaborating across design, product, and engineering."
                onChange={(event) => up("profileSummary", event.target.value)}
              />
            </label>
          </div>

          <div className="mt-8 border-t border-border pt-6">
            <div className="mb-3">
              <h3 className="text-foreground mt-2 text-lg font-semibold">Capabilities you want resumes to reuse</h3>
              <p className="text-muted-foreground mt-2 text-sm">
                Optional. Add technical skills, tools, frameworks, and domains you want prefilled in Resume Lab.
              </p>
            </div>
            {/* Motivation vs Logic:
                Motivation: the skills textarea should feel generous so people can list full tool stacks without scrolling immediately.
                Logic: raise the minimum height and keep the premium textarea styling responsible for strong contrast in both themes. */}
            <label htmlFor="profile-skills" className="space-y-2">
              <div className="flex items-center justify-between gap-4">
                <span className="text-foreground text-sm font-medium">Skills (Optional)</span>
                <TextSectionActionButtons
                  field="skills"
                  helperText="Comma separated or line separated"
                  activeAction={getTextSectionAction("skills")}
                  copied={copiedTextSection === "skills"}
                  onExplore={() => rewriteTextSection("skills", "explore")}
                  onEnhance={() => rewriteTextSection("skills", "enhance")}
                  onCopy={() => copyTextSection("skills")}
                />
              </div>
              <textarea
                id="profile-skills"
                className="textarea-premium min-h-[12rem]"
                value={profile.skills || ""}
                placeholder="Python, TypeScript, React, Node.js, Docker, RAG, LLM evaluation"
                onChange={(event) => up("skills", event.target.value)}
              />
            </label>
          </div>
        </GlassPanel>
      </Reveal>

      <Reveal delay={0.06}>
        <GlassPanel className="p-6 sm:p-8">
          <SectionHeading
            title="Show scope, ownership, and outcomes"
            description="Write each role so it gives the resume builder and cover letter generator clear achievement material to work with."
            action={
              <button onClick={addExperience} className="button-secondary">
                Add Experience
              </button>
            }
          />

          <StaggerGroup className="mt-8 space-y-4">
            {profile.experiences.length === 0 ? (
              <GlassPanel className="interactive-card p-5">
                <p className="text-muted-foreground text-sm">
                  No experience entries yet. Add internships, freelance work, or employment to widen your evidence base.
                </p>
                <button type="button" onClick={addExperience} className="button-secondary mt-3 min-h-11">Add Experience</button>
              </GlassPanel>
            ) : null}

            {draftExperiences.length > 0 ? (
              <div className="space-y-4">
                {draftExperiences.map(({ item: experience, index }) => (
                  <div
                    key={experience._id ?? experience._clientId ?? `${experience.companyName}-${experience.role}-${index}`}
                    className="interactive-card space-y-5 border-border"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 basis-56">
                        <h3 className="text-foreground mt-2 text-base font-semibold leading-tight sm:text-lg">
                          {experience.companyName || "Company"} · {experience.role || "Role"}
                        </h3>
                      </div>
                      <div className="flex flex-nowrap items-start gap-2">
                        <button
                          onClick={() => enhanceExperience(index)}
                          className="button-secondary whitespace-nowrap px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm"
                          disabled={enhancingExperience === index}
                        >
                          {enhancingExperience === index ? "Enhancing..." : "Enhance"}
                        </button>
                        <button
                          onClick={() => copyExperience(index)}
                          className="button-secondary whitespace-nowrap px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm"
                        >
                          {copiedExperience === index ? "Copied" : "Copy"}
                        </button>
                        <button
                          onClick={() => {
                            deleteExperience(index);
                          }}
                          className="button-danger min-h-11 whitespace-nowrap px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm"
                        >
                          Remove
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      <TextField
                        label="Company"
                        value={experience.companyName}
                        onChange={(value) => {
                          updateExperience(index, (current) => ({
                            ...current,
                            companyName: value,
                            _needsSummary: true,
                          }));
                        }}
                      />
                      <TextField
                        label="Role"
                        value={experience.role}
                        onChange={(value) => {
                          updateExperience(index, (current) => ({
                            ...current,
                            role: value,
                            _needsSummary: true,
                          }));
                        }}
                      />
                      <TextField
                        label="Location"
                        hint="Optional"
                        value={experience.location || ""}
                        onChange={(value) => {
                          updateExperience(index, (current) => ({ ...current, location: value }));
                        }}
                      />
                      <TextField
                        label="Start"
                        value={experience.timeFrom}
                        onChange={(value) => {
                          updateExperience(index, (current) => ({
                            ...current,
                            timeFrom: value,
                            _needsSummary: true,
                          }));
                        }}
                        placeholder="Jan 2023"
                      />
                      <TextField
                        label="End"
                        value={experience.timeTo}
                        onChange={(value) => {
                          updateExperience(index, (current) => ({
                            ...current,
                            timeTo: value,
                            _needsSummary: true,
                          }));
                        }}
                        placeholder="Present"
                      />
                      <div className="md:col-span-2">
                        <TextareaField
                          label="Description"
                          value={experience.description}
                          onChange={(value) => {
                            updateExperience(index, (current) => ({
                              ...current,
                              description: value,
                              _needsSummary: true,
                            }));
                          }}
                          rows={5}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {savedExperiences.length > 0 ? (
              <StaggerGroup className="space-y-4">
                {savedExperiences.map(({ item: experience, index }) => (
                  <StaggerItem
                    key={experience._id ?? experience._clientId ?? `${experience.companyName}-${experience.role}-${index}`}
                  >
                    <div className="interactive-card space-y-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 basis-56">
                          <h3 className="text-foreground mt-2 text-base font-semibold leading-tight sm:text-lg">
                            {experience.companyName || "Company"} · {experience.role || "Role"}
                          </h3>
                        </div>
                        <div className="flex flex-nowrap items-start gap-2">
                          <button
                            onClick={() => enhanceExperience(index)}
                            className="button-secondary whitespace-nowrap px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm"
                            disabled={enhancingExperience === index}
                          >
                            {enhancingExperience === index ? "Enhancing..." : "Enhance"}
                          </button>
                          <button
                            onClick={() => copyExperience(index)}
                            className="button-secondary whitespace-nowrap px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm"
                          >
                            {copiedExperience === index ? "Copied" : "Copy"}
                          </button>
                          <button
                            onClick={() => {
                              deleteExperience(index);
                            }}
                            className="button-danger min-h-11 whitespace-nowrap px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm"
                          >
                            Remove
                          </button>
                        </div>
                      </div>

                      <div className="grid gap-4 md:grid-cols-2">
                        <TextField
                          label="Company"
                          value={experience.companyName}
                          onChange={(value) => {
                            updateExperience(index, (current) => ({
                              ...current,
                              companyName: value,
                              _needsSummary: true,
                            }));
                          }}
                        />
                        <TextField
                          label="Role"
                          value={experience.role}
                          onChange={(value) => {
                            updateExperience(index, (current) => ({
                              ...current,
                              role: value,
                              _needsSummary: true,
                            }));
                          }}
                        />
                        <TextField
                          label="Location"
                          hint="Optional"
                          value={experience.location || ""}
                          onChange={(value) => {
                            updateExperience(index, (current) => ({ ...current, location: value }));
                          }}
                        />
                        <TextField
                          label="Start"
                          value={experience.timeFrom}
                          onChange={(value) => {
                            updateExperience(index, (current) => ({
                              ...current,
                              timeFrom: value,
                              _needsSummary: true,
                            }));
                          }}
                          placeholder="Jan 2023"
                        />
                        <TextField
                          label="End"
                          value={experience.timeTo}
                          onChange={(value) => {
                            updateExperience(index, (current) => ({
                              ...current,
                              timeTo: value,
                              _needsSummary: true,
                            }));
                          }}
                          placeholder="Present"
                        />
                        <div className="md:col-span-2">
                          <TextareaField
                            label="Description"
                            value={experience.description}
                            onChange={(value) => {
                              updateExperience(index, (current) => ({
                                ...current,
                                description: value,
                                _needsSummary: true,
                              }));
                            }}
                            rows={5}
                          />
                        </div>
                      </div>
                    </div>
                  </StaggerItem>
                ))}
              </StaggerGroup>
            ) : null}
          </StaggerGroup>
        </GlassPanel>
      </Reveal>

      <Reveal delay={0.1}>
        <GlassPanel className="p-6 sm:p-8">
          <SectionHeading
            title="Keep proof points specific"
            description="Projects should read like compact case studies: what you built, how you built it, and why it mattered."
            action={
              <button onClick={addProject} className="button-secondary">
                Add Project
              </button>
            }
          />

          <StaggerGroup className="mt-8 space-y-4">
            {profile.projects.length === 0 ? (
              <GlassPanel className="interactive-card p-5">
                <p className="text-muted-foreground text-sm">
                  No projects yet. Add a few signature builds to strengthen your application evidence.
                </p>
                <button type="button" onClick={addProject} className="button-secondary mt-3 min-h-11">Add Project</button>
              </GlassPanel>
            ) : null}

            {draftProjects.length > 0 ? (
              <div className="space-y-4">
                {draftProjects.map(({ item: project, index }) => (
                  <div
                    key={project._id ?? project._clientId ?? `${project.name}-${index}`}
                    className="interactive-card space-y-5 border-border"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 basis-56">
                        <h3 className="text-foreground mt-2 text-base font-semibold leading-tight sm:text-lg">
                          {project.name || "Untitled Project"}
                        </h3>
                      </div>
                      <div className="flex flex-nowrap items-start gap-2">
                        <button
                          onClick={() => enhanceProject(index)}
                          className="button-secondary whitespace-nowrap px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm"
                          disabled={enhancingProject === index}
                        >
                          {enhancingProject === index ? "Enhancing..." : "Enhance"}
                        </button>
                        <button
                          onClick={() => copyProject(index)}
                          className="button-secondary whitespace-nowrap px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm"
                        >
                          {copiedProject === index ? "Copied" : "Copy"}
                        </button>
                        <button
                          onClick={() => {
                            deleteProject(index);
                          }}
                          className="button-danger min-h-11 whitespace-nowrap px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm"
                        >
                          Remove
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-4 md:grid-cols-[0.9fr_1.1fr]">
                      <TextField
                        label="Project Name"
                        value={project.name}
                        onChange={(value) => {
                          updateProject(index, (current) => ({
                            ...current,
                            name: value,
                            _needsSummary: true,
                          }));
                        }}
                      />
                      <TextareaField
                        label="Project Description"
                        value={project.description}
                        onChange={(value) => {
                          updateProject(index, (current) => ({
                            ...current,
                            description: value,
                            _needsSummary: true,
                          }));
                        }}
                        rows={5}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {savedProjects.length > 0 ? (
              <StaggerGroup className="space-y-4">
                {savedProjects.map(({ item: project, index }) => (
                  <StaggerItem key={project._id ?? project._clientId ?? `${project.name}-${index}`}>
                    <div className="interactive-card space-y-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 basis-56">
                          <h3 className="text-foreground mt-2 text-base font-semibold leading-tight sm:text-lg">
                            {project.name || "Untitled Project"}
                          </h3>
                        </div>
                        <div className="flex flex-nowrap items-start gap-2">
                          <button
                            onClick={() => enhanceProject(index)}
                            className="button-secondary whitespace-nowrap px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm"
                            disabled={enhancingProject === index}
                          >
                            {enhancingProject === index ? "Enhancing..." : "Enhance"}
                          </button>
                          <button
                            onClick={() => copyProject(index)}
                            className="button-secondary whitespace-nowrap px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm"
                          >
                            {copiedProject === index ? "Copied" : "Copy"}
                          </button>
                          <button
                            onClick={() => {
                              deleteProject(index);
                            }}
                            className="button-danger min-h-11 whitespace-nowrap px-3 py-2 text-xs sm:px-4 sm:py-3 sm:text-sm"
                          >
                            Remove
                          </button>
                        </div>
                      </div>

                      <div className="grid gap-4 md:grid-cols-[0.9fr_1.1fr]">
                        <TextField
                          label="Project Name"
                          value={project.name}
                          onChange={(value) => {
                            updateProject(index, (current) => ({
                              ...current,
                              name: value,
                              _needsSummary: true,
                            }));
                          }}
                        />
                        <TextareaField
                          label="Project Description"
                          value={project.description}
                          onChange={(value) => {
                            updateProject(index, (current) => ({
                              ...current,
                              description: value,
                              _needsSummary: true,
                            }));
                          }}
                          rows={5}
                        />
                      </div>
                    </div>
                  </StaggerItem>
                ))}
              </StaggerGroup>
            ) : null}
          </StaggerGroup>
        </GlassPanel>
      </Reveal>
      {saveBarShown ? (
        <div ref={saveBarRef} className="sticky bottom-4 z-20 mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-lg">
          <p role="status" className="text-sm">{undo ? undo.label : dirty ? "You have unsaved changes." : "Saved."}{undo && dirty ? " Not saved yet." : ""}</p>
          <div className="flex gap-2">
            {undo ? <button type="button" className="button-secondary" onClick={() => { undo.restore(); setUndo(null); }}>Undo</button> : null}
            {dirty ? <button type="button" className="button-primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</button> : null}
          </div>
        </div>
      ) : null}
      </ModuleShell>
    </>
  );
}
