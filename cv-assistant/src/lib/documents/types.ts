// Shared types for the Documents module. Nothing here imports server-only code, so the client can use these too.

import type { Layout } from "./layout";

export const DOCUMENT_KINDS = ["resume", "letter"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const SECTION_IDS = ["summary", "experience", "projects", "education", "skills", "languages"] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/** Facts copied from the profile. The model sees them but can never write them: it refers to them by id. */
export type FactExperience = { id: string; company: string; role: string; location: string; dates: string; source: string };
export type FactProject = { id: string; name: string; source: string };
export type FactEducation = { id: string; school: string; qualification: string; dates: string };
export type FactSnapshot = {
  name: string;
  email: string;
  phone: string;
  website: string;
  linkedin: string;
  summary: string;
  experience: FactExperience[];
  projects: FactProject[];
  education: FactEducation[];
  skills: string[];
  languages: string;
  /** Things the person stated in chat, quoted word for word. */
  stated: Array<{ id: string; text: string }>;
  /** What the profile holds that could not be copied, in plain words for the person. */
  dropped?: string[];
};

/** Wording. Every block names the facts it came from. */
export type TextBlock = { id: string; text: string; sourceIds: string[]; origin: "verbatim" | "rewritten" | "stated" };

export type LetterContent = {
  date: string;
  recipient: string[];
  greeting: string;
  paragraphs: TextBlock[];
  closing: string;
};

export type ContactField = "email" | "phone" | "website" | "linkedin";

export type ContentDoc = {
  kind: DocumentKind;
  summary: TextBlock | null;
  experience: Array<{ factId: string; bullets: TextBlock[] }>;
  projects: Array<{ factId: string; bullets: TextBlock[] }>;
  education: string[];
  skills: Array<{ label: string; items: string[] }>;
  showLanguages: boolean;
  /** Which languages are printed, when not all of them are. */
  languages?: string[];
  showHeadline: boolean;
  /** The title under the name when it is not the latest job title. */
  headline?: string;
  hiddenContacts: ContactField[];
  letter: LetterContent | null;
  /** What was left out, in plain words, so nothing disappears silently. */
  omitted: Array<{ what: string; reason: "space" | "relevance" | "asked"; cut?: { factId: string; index: number; block: TextBlock } }>;
};

export type PageSize = "A4" | "Letter";

export type DesignParams = {
  accent: string;
  ink: string;
  muted: string;
  tint: string;
  minSize?: number;
  bodyFont: string;
  headingFont: string;
  /** Body size in points. */
  size: number;
  lineHeight: number;
  /** Multiplier on every vertical gap. */
  gap: number;
  /** Page margins in millimetres. */
  marginX: number;
  marginY: number;
};

export type Design = {
  seed: string;
  params: DesignParams;
  columns: 1 | 2;
  order: SectionId[];
  sidebar: SectionId[];
  labels: Partial<Record<SectionId, string>>;
  page: PageSize;
  /** Pages the person asked to fill. */
  minPages?: number;
  /** Model-written stylesheet, already sanitised. */
  css: string;
  /** Model-written page layout, already sanitised. Empty means the seed's own layout. */
  html: string;
  /** A page designed for this person. When it is there it decides the arrangement, and css and html are not used. */
  layout?: Layout | null;
  /** The design in one sentence, as its designer put it. */
  idea?: string;
  /** What the person has asked of the look so far, so a later change does not undo it. */
  asks?: string[];
};

/** What the person asked for in this turn, after reading the message. */
export type Brief = {
  intent: "style" | "content" | "both" | "question" | "undo";
  /** Page limit. undefined: not mentioned, keep the one in force. null: the person lifted it. */
  maxPages?: number | null;
  /** Asked for as a length to fill ("two pages please"), not only a limit. */
  minPages?: number;
  /** Asked for less text: cut by this share, or keep only jobs from the last few years. */
  shorter?: { share?: number; years?: number; oldest?: boolean };
  /** The message without "leave everything else as it is". */
  exact?: string;
  styleRequest: string;
  /** Each separate thing the request asks to see on the page. Every one is checked on the finished page. */
  asks?: string[];
  contentRequest: string;
  /** The same for the wording, checked on the finished text. */
  wordingAsks?: string[];
  /** The version to return to, when that is what the whole message asks for. */
  goBackTo?: number | "first";
  /** Hard requirements that code reads from the words themselves and later checks. */
  wants: {
    accent?: string;
    /** "Change the red to blue": every shade of the first becomes the second, and nothing else changes. */
    swap?: { from: string; to: string };
    bodyFont?: string;
    headingFont?: string;
    size?: number;
    /** No text may be smaller than this. */
    minSize?: number;
    page?: PageSize;
    columns?: 1 | 2;
    /** ATS or Harvard floors on the typed plan. */
    quality?: "ats-plain" | "harvard-formal";
    /** Colour the section names, not only the accents. */
    colourHeadings?: boolean;
    before?: Array<[SectionId, SectionId]>;
    first?: SectionId[];
    last?: SectionId[];
    hideContacts?: ContactField[];
    showContacts?: ContactField[];
    seed?: string;
    /** What they asked not to have. */
    not?: { accents?: string[]; bodyFonts?: string[]; headingFonts?: string[]; first?: SectionId[]; last?: SectionId[] };
  };
  /** Facts the person stated, word for word from their message. */
  stated: string[];
  reply: string;
  refreshProfile: boolean;
  /** Code understood the whole message, so no model is needed. */
  simple: boolean;
};

export type CheckCode =
  | "page_count" | "page_size" | "file_size" | "blank_page" | "sparse_last_page" | "overflow" | "clipped" | "overlap" | "missing_text"
  | "added_text" | "reading_order" | "small_text" | "small_body" | "contrast" | "hidden_text" | "letter_spacing" | "orphan_heading" | "missing_glyphs" | "brief" | "hole" | "crossing" | "cut";

export type CheckIssue = { code: CheckCode; blocking: boolean; message: string; /** For page_count: how far over, as a share of the space allowed. */ over?: number };

export type CheckReport = {
  passed: boolean;
  issues: CheckIssue[];
  pageCount: number;
  bodySizePt: number;
  /** Share of the last page that holds text, 0 to 1. */
  lastPageFill: number;
};

export type ReviewIssue = { code: string; severity: "blocking" | "minor"; where: string; fix: string };
export type ReviewReport = { status: "reviewed" | "unavailable" | "skipped"; briefMatch: number | null; issues: ReviewIssue[]; /** One answer for each thing asked for. */ asks?: Array<{ ask: string; done: "yes" | "partly" | "no"; why: string }> };

export type RenderEngine = "designed" | "basic";

export const RUN_STEPS = ["brief", "content", "design", "render", "review", "publish"] as const;
export type RunStep = (typeof RUN_STEPS)[number];
export type RunStatus = "running" | "done" | "failed" | "cancelled";
export const ACTIVE_STATUSES: RunStatus[] = ["running"];

export const LIMITS = {
  renders: 9,
  reviews: 3,
  modelCalls: 18,
  activeMs: 8 * 60_000,
  keepVersions: 30,
  instructionChars: 4_000,
  jobTextChars: 20_000,
  titleChars: 120,
  documentsPerUser: 100,
  pdfBytes: 2_500_000,
  pngBytes: 1_500_000,
  pages: 6,
  jobs: 40,
  projects: 40,
  skills: 200,
  skillChars: 160,
} as const;

/** What the client receives. */
export type OmittedLine = { what: string; reason: "space" | "relevance" | "asked" };
export type VersionSummary = {
  id: string; n: number; note: string; changes: string[]; warnings: string[]; pageCount: number; pinned: boolean; engine: RenderEngine;
  reviewStatus: ReviewReport["status"]; columns: 1 | 2; createdAt: string; omitted: OmittedLine[];
};
export type TurnView = {
  id: string; instruction: string; status: RunStatus; step: RunStep; message: string; reply: string; versionId: string | null; versionN: number | null; createdAt: string;
  progress: Array<{ step: RunStep; text: string }>;
};
export type DocumentSummary = {
  id: string; kind: DocumentKind; title: string; jobTitle: string; company: string; leadId: string | null; currentVersionId: string | null; pageCount: number; versionN: number | null; busy: boolean; updatedAt: string;
};
export type DocumentDetail = DocumentSummary & { versions: VersionSummary[]; turns: TurnView[]; profileChanged: boolean };

/** An address broken over two lines is read as two pieces by application software, so in a narrow column it may go a little below the usual smallest size. */
export const MIN_CONTACT_PT = 7.5;
