import { buildApiUrl } from "@/lib/api";
import { apiErrorText } from "@/lib/api-error";
import type { OpenQuestionGroup } from "@/lib/auto-apply/inbox";
import type { ApplicantPreferences, BriefForm, JobDetail, SessionData, SessionSummary } from "./types";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  } catch {
    throw new ApiError("Network error. Check your connection and try again.", 0);
  }
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiError(apiErrorText(data.error, `Request failed (${response.status}). Try again.`), response.status);
  return data;
}

export type SessionFetch = { changed: false } | { changed: true; data: SessionData; etag: string };

/** Asks for the session again, but only sends the body when it differs from the copy the page already has. */
async function getSessionIfChanged(id: string, etag?: string): Promise<SessionFetch> {
  let response: Response;
  try {
    response = await fetch(buildApiUrl(`/api/auto-apply/session/${id}`), { headers: etag ? { "If-None-Match": etag } : {} });
  } catch {
    throw new ApiError("Network error. Check your connection and try again.", 0);
  }
  if (response.status === 304) return { changed: false };
  const data = (await response.json().catch(() => ({}))) as SessionData & { error?: string };
  if (!response.ok) throw new ApiError(apiErrorText(data.error, `Request failed (${response.status}). Try again.`), response.status);
  return { changed: true, data, etag: response.headers.get("ETag") || "" };
}

const splitCsv = (value: string) => value.split(",").map((item) => item.trim()).filter(Boolean);

export function filtersFromBrief(brief: BriefForm) {
  return {
    location: brief.location,
    workplaceMode: brief.workplaceMode,
    employmentType: brief.employmentType,
    seniority: brief.seniority,
    mustHaveKeywords: splitCsv(brief.mustHaveKeywords),
    excludeKeywords: splitCsv(brief.excludeKeywords),
    companyBlacklist: splitCsv(brief.companyBlacklist),
    applicationLimit: brief.applicationLimit,
    autoApproveMinFit: brief.autoApproveMinFit,
    applyMode: brief.applyMode,
    resumeDocumentId: brief.resumeDocumentId,
    selectedSources: brief.selectedSources,
    maxResultsPerSource: 25,
  };
}

export const autoApplyApi = {
  listSessions: () => call<{ sessions: SessionSummary[] }>("/api/auto-apply/session"),
  createSession: (brief: BriefForm) =>
    call<{ session: SessionSummary }>("/api/auto-apply/session", {
      method: "POST",
      body: JSON.stringify({ mode: brief.mode, prompt: brief.prompt, filters: filtersFromBrief(brief) }),
    }),
  getSession: (id: string) => call<SessionData>(`/api/auto-apply/session/${id}`),
  getSessionIfChanged,
  deleteSession: (id: string) => call<{ ok: boolean }>(`/api/auto-apply/session/${id}`, { method: "DELETE" }),
  updateSession: (id: string, brief: BriefForm) =>
    call<{ session: SessionSummary }>(`/api/auto-apply/session/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ mode: brief.mode, prompt: brief.prompt, filters: filtersFromBrief(brief) }),
    }),
  run: (id: string, mode?: "prepare") => call<{ started: boolean }>(`/api/auto-apply/session/${id}/run`, { method: "POST", body: JSON.stringify({ mode }) }),
  cancel: (id: string) => call<{ cancelled: boolean }>(`/api/auto-apply/session/${id}/cancel`, { method: "POST" }),
  approve: (id: string, jobIds?: string[], undo?: boolean) =>
    call<{ approved: string[]; skipped: Array<{ id: string; reason: string }> }>(`/api/auto-apply/session/${id}/approve`, { method: "POST", body: JSON.stringify({ jobIds, all: !jobIds, undo }) }),
  agentRun: (id: string, force?: boolean) => call<{ started: boolean; mode: string; approved: number }>(`/api/auto-apply/session/${id}/agent-run`, { method: "POST", body: JSON.stringify({ force }) }),
  agentJob: (id: string, mode: "check" | "submit", force?: boolean) => call<{ outcome: { status: string; reason: string } }>(`/api/auto-apply/job/${id}/agent`, { method: "POST", body: JSON.stringify({ mode, force }) }),
  openQuestions: (id: string) => call<{ groups: OpenQuestionGroup[] }>(`/api/auto-apply/session/${id}/open-questions`),
  answerOpenQuestion: (id: string, body: { key: string; value: string; remember: boolean }) =>
    call<{ filled: number; stillOpen: number }>(`/api/auto-apply/session/${id}/open-questions`, { method: "POST", body: JSON.stringify(body) }),
  refreshAnswers: (id: string) => call<{ updated: number }>(`/api/auto-apply/session/${id}/refresh-answers`, { method: "POST" }),
  getJob: (id: string) => call<JobDetail>(`/api/auto-apply/job/${id}`),
  setStage: (id: string, stage: "selected" | "skipped" | "shortlisted" | "discovered") =>
    call<{ ok: boolean }>(`/api/auto-apply/job/${id}`, { method: "PATCH", body: JSON.stringify({ stage }) }),
  saveAnswers: (id: string, body: { answers?: Array<{ questionId: string; value: string; remember?: boolean }>; coverLetterText?: string; confirmCoverLetter?: boolean }) =>
    call<{ ok: boolean }>(`/api/auto-apply/job/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  rewriteCoverLetter: (id: string, advanced: boolean) => call<{ coverLetter: string; mode: string; reviewWarning?: string; fallbackNote?: string }>(`/api/auto-apply/job/${id}/cover-letter`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ advanced }) }),
  prepare: (id: string) => call<{ outcome: string }>(`/api/auto-apply/job/${id}/prepare`, { method: "POST" }),
  pack: (id: string) => call<{ pack: unknown; text: string; applyUrl: string }>(`/api/auto-apply/job/${id}/pack`),
  /** The applicant checked an uncertain attempt and it was not sent, so the role can be tried again. */
  markNotSent: (id: string) => call<{ stage: string }>(`/api/auto-apply/job/${id}/applied`, { method: "POST", body: JSON.stringify({ notSent: true }) }),
  markApplied: (id: string, undo = false) => call<{ stage: string }>(`/api/auto-apply/job/${id}/applied`, { method: "POST", body: JSON.stringify(undo ? { undo: true } : { confirm: true }) }),
  getPreferences: () => call<{ preferences: ApplicantPreferences; hasProfile: boolean; profileName: string; agent?: { available: boolean; where: "here" | "worker" | ""; dailyCap: number } }>("/api/auto-apply/preferences"),
  savePreferences: (preferences: ApplicantPreferences) => call<{ preferences: ApplicantPreferences }>("/api/auto-apply/preferences", { method: "PUT", body: JSON.stringify(preferences) }),
};
