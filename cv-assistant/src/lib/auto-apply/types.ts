import { z } from "zod";
import {
  EMPLOYMENT_TYPE_OPTIONS,
  MAX_RESULTS_OPTIONS,
  SEARCH_SOURCES,
  WORKPLACE_MODE_OPTIONS,
  type SearchRequest,
  type SearchSource,
} from "../search/types";

export const autoApplyModeSchema = z.enum(["ai_coaching", "manual_curate"]);
export type AutoApplyMode = z.infer<typeof autoApplyModeSchema>;

export const autoApplyStatusSchema = z.enum([
  "idle",
  "searching",
  "ranking",
  "awaiting_selection",
  "preparing",
  "browser_active",
  "awaiting_user_answer",
  "ready_for_review",
  "submitting",
  "submitted",
  "blocked",
  "failed",
  "stopped",
  "completed",
]);

export const autoApplyFiltersSchema = z.object({
  location: z.string().trim().max(200).default(""),
  workplaceMode: z.enum(WORKPLACE_MODE_OPTIONS).default("any"),
  employmentType: z.enum(EMPLOYMENT_TYPE_OPTIONS).default("any"),
  seniority: z.string().trim().max(200).default(""),
  salaryMin: z.string().trim().max(200).default(""),
  salaryMax: z.string().trim().max(200).default(""),
  workRights: z.string().trim().max(200).default(""),
  mustHaveKeywords: z.array(z.string().trim().max(100)).max(50).default([]),
  excludeKeywords: z.array(z.string().trim().max(100)).max(50).default([]),
  companyBlacklist: z.array(z.string().trim().max(100)).max(50).default([]),
  applicationLimit: z.number().int().min(1).max(100).default(10),
  /** 0 = off. Otherwise a prepared application with at least this fit and nothing left to check is approved automatically. */
  autoApproveMinFit: z.number().int().min(0).max(100).default(0),
  /** manual: the applicant opens each form and presses Submit. agent_check: the local agent fills and verifies it. agent_submit: it also presses Submit. */
  applyMode: z.enum(["manual", "agent_check", "agent_submit"]).default("manual"),
  /** The document to attach. Empty means a plain resume made from the profile. */
  resumeDocumentId: z.string().regex(/^([0-9a-f]{24})?$/i).default(""),
  selectedSources: z.array(z.enum(SEARCH_SOURCES)).min(1).max(SEARCH_SOURCES.length).default([...SEARCH_SOURCES]),
  maxResultsPerSource: z
    .union(MAX_RESULTS_OPTIONS.map((value) => z.literal(value)) as [
      z.ZodLiteral<25>,
      z.ZodLiteral<50>,
      z.ZodLiteral<100>,
    ])
    .default(25),
});
export type AutoApplyFilters = z.infer<typeof autoApplyFiltersSchema>;

export const defaultAutoApplyFilters: AutoApplyFilters = {
  location: "",
  workplaceMode: "any",
  employmentType: "any",
  seniority: "",
  salaryMin: "",
  salaryMax: "",
  workRights: "",
  mustHaveKeywords: [],
  excludeKeywords: [],
  companyBlacklist: [],
  applicationLimit: 10,
  autoApproveMinFit: 0,
  applyMode: "manual",
  resumeDocumentId: "",
  selectedSources: [...SEARCH_SOURCES],
  maxResultsPerSource: 25,
};

export const createAutoApplySessionSchema = z.object({
  mode: autoApplyModeSchema.default("ai_coaching"),
  prompt: z.string().trim().min(1, "Prompt is required.").max(4000, "Prompt is too long."),
  filters: autoApplyFiltersSchema.default(defaultAutoApplyFilters),
  selectedGroundTruthIds: z.array(z.string().max(100)).max(100).default([]),
  allowFullResumeContext: z.boolean().default(false),
});

export const updateAutoApplySessionSchema = z.object({
  mode: autoApplyModeSchema.optional(),
  prompt: z.string().trim().max(4000, "Prompt is too long.").optional(),
  filters: autoApplyFiltersSchema.partial().optional(),
  selectedGroundTruthIds: z.array(z.string().max(100)).max(100).optional(),
  allowFullResumeContext: z.boolean().optional(),
});

export const saveAnswerSchema = z.object({
  questionPattern: z.string().trim().min(1),
  answer: z.string().trim().min(1),
  scope: z.enum(["session", "reusable_profile"]).default("session"),
  source: z
    .enum(["user", "resume", "selected_project", "generated_with_user_approval"])
    .default("user"),
  provenance: z.array(z.string()).default([]),
  confidence: z.number().min(0).max(1).default(0.8),
  explicitReusableConsent: z.boolean().default(false),
});

export const answerQuestionSchema = z.object({
  question: z.string().trim().min(1),
  draftAnswer: z.string().trim().optional(),
});

export const submitApplicationSchema = z.object({
  confirmSubmit: z.boolean(),
});

export function toSearchRequest(prompt: string, filters: AutoApplyFilters): SearchRequest {
  return {
    jobTitle: prompt.trim(),
    location: filters.location.trim() || "Australia",
    filters: {
      postedWithin: "any",
      workplaceMode: filters.workplaceMode,
      employmentType: filters.employmentType,
    },
    maxResultsPerSource: filters.maxResultsPerSource,
    selectedSources: filters.selectedSources as SearchSource[],
  };
}

/**
 * Merges a filters patch into the stored filters. zod's partial() still applies defaults, so a client that sent only { location }
 * would otherwise reset applyMode, autoApproveMinFit and the rest. Only keys present in the raw body are applied.
 */
export function mergeFilterChanges(existing: object, parsedPatch: Partial<AutoApplyFilters>, rawPatch: unknown): AutoApplyFilters {
  const sent = new Set(Object.keys(rawPatch && typeof rawPatch === "object" ? (rawPatch as Record<string, unknown>) : {}));
  const changes = Object.fromEntries(Object.entries(parsedPatch).filter(([key]) => sent.has(key)));
  return autoApplyFiltersSchema.parse({ ...existing, ...changes });
}
