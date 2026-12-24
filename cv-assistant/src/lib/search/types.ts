export const SEARCH_SOURCES = [
  "linkedin",
  "seek",
  "indeed",
  "careerone",
  "adzuna",
  "talent",
] as const;
export type SearchSource = (typeof SEARCH_SOURCES)[number];

export const POSTED_WITHIN_OPTIONS = ["any", "24h", "3d", "7d", "14d", "30d"] as const;
export type PostedWithin = (typeof POSTED_WITHIN_OPTIONS)[number];

export const WORKPLACE_MODE_OPTIONS = ["any", "remote", "hybrid", "onsite"] as const;
export type WorkplaceMode = (typeof WORKPLACE_MODE_OPTIONS)[number];

export const EMPLOYMENT_TYPE_OPTIONS = [
  "any",
  "full-time",
  "part-time",
  "contract",
  "internship",
] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPE_OPTIONS)[number];

export const MAX_RESULTS_OPTIONS = [25, 50, 100] as const;
export type MaxResultsPerSource = (typeof MAX_RESULTS_OPTIONS)[number];

export type SearchFilters = {
  postedWithin: PostedWithin;
  workplaceMode: WorkplaceMode;
  employmentType: EmploymentType;
};

export type SearchInstructionExpansion = {
  normalizedInstruction: string;
  suggestedJobTitle?: string;
  suggestedLocation?: string;
  suggestedSources?: SearchSource[];
  suggestedFilters?: Partial<SearchFilters>;
  preferredKeywords: string[];
  optionalKeywords: string[];
  summary: string;
};

export type SearchInstructionContext = {
  targetRoles: string[];
  preferredLocations: string[];
  preferredSources: SearchSource[];
  remoteOnly: boolean;
  techStackPreferences: string[];
  cultureSignals: string[];
};

export type AdvancedSearchQuestionPlan = {
  summary: string;
  questions: AdvancedSearchQuestion[];
};

export type AdvancedSearchAnswer = {
  questionId: string;
  answer: string;
};

export type AdvancedSearchQuestion = {
  id: string;
  prompt: string;
  helperText?: string;
};

export type AdvancedSearchSession = {
  summary: string;
  questionsAsked: AdvancedSearchQuestion[];
  answers: AdvancedSearchAnswer[];
};

export type SearchRequest = {
  jobTitle: string;
  location: string;
  filters: SearchFilters;
  maxResultsPerSource: MaxResultsPerSource;
  selectedSources: SearchSource[];
  searchInstruction?: string;
  instructionExpansion?: SearchInstructionExpansion | null;
  advancedSearchSession?: AdvancedSearchSession | null;
};

export type ApplicationUrlType = "external" | "board-detail" | "listing";
export type SearchQueryMatch = "strong" | "partial";
export type SourceProgressStatus = "pending" | "running" | "complete" | "blocked" | "error";
export type SourceFailureReason = "timeout" | "retries-exhausted";

export type JobSearchResult = {
  id: string;
  source: SearchSource;
  title: string;
  company: string;
  location: string;
  postedText: string;
  snippet: string;
  listingUrl: string;
  applicationUrl: string;
  applicationUrlType: ApplicationUrlType;
  searchQueryMatch: SearchQueryMatch;
  dedupeKey: string;
  /** Set when the result is saved: whether an earlier search already found it, its record, and whether it is tracked. */
  seenBefore?: boolean;
  leadId?: string;
  tracked?: boolean;
  duplicateGroupKey: string;
};

export type SourceProgressEvent = {
  type: "source-progress";
  source: SearchSource;
  status: SourceProgressStatus;
  pagesScanned: number;
  resultsFound: number;
  message?: string;
  blockedReason?: string;
  failureReason?: SourceFailureReason;
};

export type StatusEvent = {
  type: "status";
  phase: "starting" | "running" | "finished";
  message: string;
};

export type ResultEvent = {
  type: "result";
  result: JobSearchResult;
};

export type CompleteEvent = {
  type: "complete";
  totalResults: number;
  blockedSources: SearchSource[];
  elapsedMs: number;
};

export type ErrorEvent = {
  type: "error";
  message: string;
  source?: SearchSource;
  fatal?: boolean;
  failureReason?: SourceFailureReason;
};

export type SearchStreamEvent =
  | StatusEvent
  | SourceProgressEvent
  | ResultEvent
  | CompleteEvent
  | ErrorEvent;

export type SourceProgressState = Omit<SourceProgressEvent, "type">;

export const SOURCE_LABELS: Record<SearchSource, string> = {
  linkedin: "LinkedIn",
  seek: "SEEK",
  indeed: "Indeed",
  careerone: "CareerOne",
  adzuna: "Adzuna",
  talent: "Talent.com",
};

export function createInitialSourceProgress(): Record<SearchSource, SourceProgressState> {
  return Object.fromEntries(
    SEARCH_SOURCES.map((source) => [
      source,
      {
        source,
        status: "pending",
        pagesScanned: 0,
        resultsFound: 0,
        message: "Queued",
      },
    ]),
  ) as Record<SearchSource, SourceProgressState>;
}
