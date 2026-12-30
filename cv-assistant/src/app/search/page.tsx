"use client";

import { FormEvent, startTransition, useEffect, useRef, useState } from "react";
import { Problem } from "@/components/jobs/shared";
import GlassPanel from "@/components/ui/GlassPanel";
import ModuleShell from "@/components/ui/ModuleShell";
import SectionHeading from "@/components/ui/SectionHeading";
import { Reveal } from "@/components/motion/Reveal";
import CrawlFilters from "@/components/search/CrawlFilters";
import MobileSearchBar from "@/components/search/MobileSearchBar";
import PlatformPicker from "@/components/search/PlatformPicker";
import SavedSearches from "@/components/search/SavedSearches";
import ResultCard from "@/components/search/ResultCard";
import ResultToolbar from "@/components/search/ResultToolbar";
import SourceRail from "@/components/search/SourceRail";
import { AUTOMATIC_RETRY_MESSAGE, sourceFailureCopy, type ResultFilters } from "@/components/search/labels";
import { defaultSearchRequest } from "@/lib/search/schema";
import { addResult, oneSourceRequest } from "@/lib/search/retry";
import { buildApiUrl } from "@/lib/api";
import { apiErrorText } from "@/lib/api-error";
import { passesPostFilters } from "@/lib/search/filters";
import {
  createInitialSourceProgress,
  SEARCH_SOURCES,
  SOURCE_LABELS,
  type JobSearchResult,
  type SearchFilters,
  type SearchRequest,
  type SearchSource,
  type SearchStreamEvent,
} from "@/lib/search/types";

type CompletionSummary = {
  totalResults: number;
  blockedSources: SearchSource[];
  elapsedMs: number;
};

type AdvancedSearchQuestionDraft = {
  id: string;
  prompt: string;
  helperText?: string;
};

function normalizeText(value: string | null | undefined) {
  if (!value) return "";
  return value.replace(/\s+/g, " ").trim();
}

function buildQuestionId(index: number) {
  return `question-${index + 1}`;
}

function buildQuestionHelper(question: string) {
  const lowered = normalizeText(question).toLowerCase();
  if (lowered.includes("location")) return "Mention places you want to prioritize or avoid.";
  if (lowered.includes("remote") || lowered.includes("hybrid") || lowered.includes("onsite")) {
    return "Describe the work setup that would make you say yes quickly.";
  }
  if (lowered.includes("stack") || lowered.includes("technology") || lowered.includes("tool")) {
    return "List the technologies or problem spaces you want to stay close to.";
  }
  return "Keep the answer brief and concrete so the search brief can stay specific.";
}

async function readJsonResponse(response: Response) {
  return response.json().catch(() => ({}));
}

function buildAdvancedSearchSession(
  questions: AdvancedSearchQuestionDraft[],
  answers: Record<string, string>,
  summary: string,
): SearchRequest["advancedSearchSession"] {
  const answered = questions
    .map((question) => ({
      questionId: question.id,
      answer: normalizeText(answers[question.id]),
      prompt: question.prompt,
      helperText: question.helperText,
    }))
    .filter((entry) => entry.answer.length > 0);

  if (!summary && answered.length === 0) {
    return null;
  }

  return {
    summary,
    questionsAsked: questions.map(({ id, prompt, helperText }) => ({ id, prompt, helperText })),
    answers: answered.map(({ questionId, answer }) => ({ questionId, answer })),
  };
}

function formatInstructionExpansionSummary(request: SearchRequest) {
  const summaryParts = [request.instructionExpansion?.summary, request.advancedSearchSession?.summary]
    .map((value) => normalizeText(value))
    .filter(Boolean);
  return summaryParts.join(" ");
}

function getDuplicateGroupCount(results: JobSearchResult[], duplicateGroupKey: string) {
  return results.filter((result) => result.duplicateGroupKey === duplicateGroupKey).length;
}

function formatElapsed(elapsedMs: number) {
  if (elapsedMs < 1000) return `${elapsedMs} ms`;
  return `${(elapsedMs / 1000).toFixed(1)} s`;
}

const KEPT_SEARCH = "cv-assistant.search";
type KeptSearch = { form: SearchRequest; results: JobSearchResult[]; summary: CompletionSummary | null; onlyNew: boolean; sourceProgress: ReturnType<typeof createInitialSourceProgress>; runSources: SearchSource[]; archivedDuplicateGroups: string[]; partial: boolean };

export default function SearchPage() {
  const [form, setForm] = useState<SearchRequest>(defaultSearchRequest);
  const [results, setResults] = useState<JobSearchResult[]>([]);
  const [sourceProgress, setSourceProgress] = useState(createInitialSourceProgress());
  const [summary, setSummary] = useState<CompletionSummary | null>(null);
  const [statusMessage, setStatusMessage] = useState("Ready to scan public job sources.");
  const [error, setError] = useState<string | null>(null);
  const [retryError, setRetryError] = useState<(() => void) | null>(null);
  const rememberRetry = (next: (() => void) | null) => setRetryError(() => next);
  const [onlyNew, setOnlyNew] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [runSources, setRunSources] = useState<SearchSource[]>([...SEARCH_SOURCES]);
  const [resultFilters, setResultFilters] = useState<ResultFilters>({
    match: "any",
    platform: "any",
    postedWithin: "any",
    workplaceMode: "any",
    employmentType: "any",
  });
  const [archivedDuplicateGroups, setArchivedDuplicateGroups] = useState<string[]>([]);
  const [advancedQuestions, setAdvancedQuestions] = useState<AdvancedSearchQuestionDraft[]>([]);
  const [advancedAnswers, setAdvancedAnswers] = useState<Record<string, string>>({});
  const [advancedSummary, setAdvancedSummary] = useState("");
  const [isPreparingAdvancedSearch, setIsPreparingAdvancedSearch] = useState(false);
  const [advancedSearchError, setAdvancedSearchError] = useState<string | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState<AdvancedSearchQuestionDraft | null>(null);
  const [currentAnswer, setCurrentAnswer] = useState("");
  const [isAdvancedSearchComplete, setIsAdvancedSearchComplete] = useState(false);
  const [isLoadingNextQuestion, setIsLoadingNextQuestion] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const incomingResults = useRef(false);
  // The request behind the list on screen, so one failed board can be asked again in the same words.
  const lastRequest = useRef<SearchRequest | null>(null);
  const previousSearch = useRef<{ results: JobSearchResult[]; summary: CompletionSummary | null; archivedDuplicateGroups: string[] } | null>(null);

  // The search takes minutes, so its results are still here after opening one and pressing Back.
  const kept = useRef<KeptSearch | null>(null);
  // Until a new search has its first result, the list on screen is still the last search's, so it is not kept under the new query.
  kept.current = results.length && !(isSearching && !incomingResults.current) ? { form, results, summary, onlyNew, sourceProgress, runSources, archivedDuplicateGroups, partial: isSearching } : null;
  useEffect(() => {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(KEPT_SEARCH) || "null") as KeptSearch | null;
      if (saved?.results?.length) {
        setForm({ ...defaultSearchRequest, ...saved.form });
        setResults(saved.results);
        setSummary(saved.summary);
        setOnlyNew(saved.onlyNew);
        setSourceProgress({ ...createInitialSourceProgress(), ...saved.sourceProgress });
        setRunSources(saved.runSources);
        setArchivedDuplicateGroups(saved.archivedDuplicateGroups);
        setStatusMessage(saved.partial ? "You left before this search finished, so it is incomplete." : "Results from your last search.");
      }
    } catch {
      // Nothing usable was kept.
    }
    const keep = () => {
      try {
        if (kept.current) window.sessionStorage.setItem(KEPT_SEARCH, JSON.stringify(kept.current));
      } catch {
        // Storage is full or blocked. The search still works, it just starts empty next time.
      }
    };
    window.addEventListener("pagehide", keep);
    return () => {
      window.removeEventListener("pagehide", keep);
      keep();
      abortRef.current?.abort();
    };
  }, []);

  function clearKeptSearch() {
    kept.current = null;
    try {
      window.sessionStorage.removeItem(KEPT_SEARCH);
    } catch {
      // Storage may be unavailable; the search still starts normally.
    }
  }

  function handleEvent(event: SearchStreamEvent, request: SearchRequest) {
    if (event.type === "status") {
      setStatusMessage(event.message);
      return;
    }

    if (event.type === "source-progress") {
      setSourceProgress((current) => ({
        ...current,
        [event.source]: {
          source: event.source,
          status: event.status,
          pagesScanned: event.pagesScanned,
          resultsFound: event.resultsFound,
          message: event.message || current[event.source].message,
          blockedReason: event.blockedReason,
          failureReason: event.failureReason,
        },
      }));
      if (event.status === "running" && event.message === AUTOMATIC_RETRY_MESSAGE) {
        setStatusMessage(`${SOURCE_LABELS[event.source]} is retrying automatically.`);
      } else if (event.status !== "error" && event.message) {
        setStatusMessage(event.message);
      }
      return;
    }

    if (event.type === "result") {
      // Recorded now, not inside the update: a transition runs later, and "complete" can arrive in the same chunk and must see that results exist.
      const first = !incomingResults.current;
      incomingResults.current = true;
      startTransition(() => {
        setResults((current) => {
          const base = first ? [] : current;
          if (base.some((item) => item.id === event.result.id)) {
            return base;
          }
          return [...base, event.result];
        });
      });
      return;
    }

    if (event.type === "complete") {
      if (!incomingResults.current) setResults([]);
      setSummary({
        totalResults: event.totalResults,
        blockedSources: event.blockedSources,
        elapsedMs: event.elapsedMs,
      });
      setStatusMessage(
        event.totalResults
          ? `Search finished with ${event.totalResults} ${event.totalResults === 1 ? "job" : "jobs"}.`
          : "Search finished without any matching jobs.",
      );
      return;
    }

    if (event.type === "error") {
      if (event.fatal || !event.source) {
        rememberRetry(() => void runSearch(request));
        setError(event.message);
      }
      if (event.fatal) {
        setStatusMessage("The search ended early because the worker failed.");
      } else if (event.source) {
        setStatusMessage(sourceFailureCopy(event.failureReason, SOURCE_LABELS[event.source]));
      }
    }
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOnlyNew(false);
    void runSearch(form);
  }

  function runSaved(request: SearchRequest) {
    setForm(request);
    setOnlyNew(true);
    void runSearch(request);
  }

  /** Runs one search stream and hands each event on. Returns whether it ended properly, or null when a newer search has replaced it. */
  async function readSearchStream(payload: SearchRequest, controller: AbortController, onEvent: (event: SearchStreamEvent) => void) {
    const response = await fetch(buildApiUrl("/api/search/jobs/stream"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(apiErrorText(data.error, "Could not start the job search. Try again."));
    }

    if (!response.body) {
      throw new Error("The search stream did not return a body. Try again.");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let sawTerminalEvent = false;
    const fold = (line: string) => {
      let parsed: SearchStreamEvent;
      try {
        parsed = JSON.parse(line) as SearchStreamEvent;
      } catch {
        return; // A half-written line from a dropped connection is ignored rather than crashing the whole search.
      }
      if (parsed.type === "complete" || (parsed.type === "error" && (parsed.fatal || !parsed.source))) sawTerminalEvent = true;
      onEvent(parsed);
    };

    while (true) {
      const { done, value } = await reader.read();
      if (abortRef.current !== controller) return null;
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      let newlineIndex = buffer.indexOf("\n");
      while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);
        if (line) fold(line);
        newlineIndex = buffer.indexOf("\n");
      }
    }

    const trailing = buffer.trim();
    if (trailing) fold(trailing);
    return sawTerminalEvent;
  }

  /** Searches one failed board again. Everything already listed stays. */
  async function retrySource(source: SearchSource) {
    if (isSearching) return;
    const controller = new AbortController();
    abortRef.current = controller;
    const before = summary;
    const startedAt = Date.now();
    const label = SOURCE_LABELS[source];
    let added = 0;
    let listed = results;
    // What is on screen is this search's own, so it is still kept for Back while the board is asked again.
    incomingResults.current = true;
    setIsSearching(true);
    setError(null);
    rememberRetry(null);
    setSummary(null);
    setSourceProgress((current) => ({ ...current, [source]: createInitialSourceProgress()[source] }));
    setStatusMessage(`Trying ${label} again.`);

    try {
      const ended = await readSearchStream(oneSourceRequest(lastRequest.current ?? form, source), controller, (event) => {
        if (event.type === "result") {
          const next = addResult(listed, event.result);
          if (next === listed) return;
          listed = next;
          added += 1;
          startTransition(() => setResults((current) => addResult(current, event.result)));
          return;
        }
        // The board's own progress shows as usual. The end of this one-board run is summed up below, not as a whole search.
        if (event.type === "source-progress") handleEvent(event, form);
        if (event.type === "error" && event.fatal) setError(event.message);
      });
      if (ended === null) return;
      if (!ended) throw new Error("The connection dropped before the board finished.");
      setStatusMessage(added ? `${label} added ${added} ${added === 1 ? "job" : "jobs"}.` : `${label} added nothing new.`);
    } catch {
      if (abortRef.current !== controller) return;
      setSourceProgress((current) => ({ ...current, [source]: { ...current[source], status: "error", message: "Not finished." } }));
      setStatusMessage(controller.signal.aborted ? "Search canceled. Partial results are still available below." : `${label} could not be searched again.`);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setSummary({
          totalResults: listed.length,
          blockedSources: before?.blockedSources ?? [],
          elapsedMs: (before?.elapsedMs ?? 0) + (Date.now() - startedAt),
        });
        setIsSearching(false);
      }
    }
  }

  async function runSearch(request: SearchRequest) {
    clearKeptSearch();
    abortRef.current?.abort();

    const controller = new AbortController();
    abortRef.current = controller;
    setIsSearching(true);
    setError(null);
    rememberRetry(null);
    previousSearch.current = { results, summary, archivedDuplicateGroups };
    incomingResults.current = false;
    setSummary(null);
    setArchivedDuplicateGroups([]);
    setSourceProgress(createInitialSourceProgress());
    setStatusMessage("Starting the search.");
    setRunSources(request.selectedSources);

    try {
      // Motivation vs Logic:
      // Motivation: This feature needs to feel live while the crawler moves through multiple sources, blocked-source
      // fallbacks, and detail pages that can take noticeably longer than a normal form submit.
      // Logic: Stream NDJSON from the backend and fold each event into local UI state so the user sees per-source
      // progress, partial results, and cancellation feedback without waiting for the full crawl to complete.
      const requestPayload: SearchRequest = {
        ...request,
        searchInstruction: normalizeText(request.searchInstruction),
        advancedSearchSession: request === form ? activeAdvancedSearchSession : request.advancedSearchSession,
      };
      lastRequest.current = requestPayload;
      const sawTerminalEvent = await readSearchStream(requestPayload, controller, (event) => handleEvent(event, request));
      if (sawTerminalEvent === null) return;
      if (!sawTerminalEvent) {
        // The server function can be cut off at its time limit or the connection can drop; say so instead of showing a silent partial list as complete.
        rememberRetry(() => void runSearch(request));
        if (!incomingResults.current && previousSearch.current) {
          setResults(previousSearch.current.results);
          setSummary(previousSearch.current.summary);
          setArchivedDuplicateGroups(previousSearch.current.archivedDuplicateGroups);
        }
        setError("The search ended early (the connection dropped or the time limit was reached). The results below are partial; run it again for the rest.");
        setStatusMessage("The search did not finish.");
      }
    } catch (searchError) {
      if (abortRef.current === controller && controller.signal.aborted) {
        if (!incomingResults.current && previousSearch.current) {
          setResults(previousSearch.current.results);
          setSummary(previousSearch.current.summary);
          setArchivedDuplicateGroups(previousSearch.current.archivedDuplicateGroups);
        }
        setStatusMessage("Search canceled. Partial results are still available below.");
      } else if (abortRef.current === controller) {
        const message = searchError instanceof Error ? searchError.message : "Search failed unexpectedly.";
        rememberRetry(() => void runSearch(request));
        if (!incomingResults.current && previousSearch.current) {
          setResults(previousSearch.current.results);
          setSummary(previousSearch.current.summary);
          setArchivedDuplicateGroups(previousSearch.current.archivedDuplicateGroups);
        }
        setError(apiErrorText(message, "Search failed unexpectedly. Try again."));
        setStatusMessage("The search could not complete.");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setIsSearching(false);
      }
    }
  }

  function cancelSearch() {
    abortRef.current?.abort();
  }

  function toggleAllSources(checked: boolean) {
    setForm((current) => ({
      ...current,
      selectedSources: checked ? [...SEARCH_SOURCES] : [],
    }));
  }

  function toggleSource(source: SearchSource, checked: boolean) {
    setForm((current) => ({
      ...current,
      selectedSources: checked
        ? SEARCH_SOURCES.filter((item) => item === source || current.selectedSources.includes(item))
        : current.selectedSources.filter((item) => item !== source),
    }));
  }

  function resetSearch() {
    clearKeptSearch();
    abortRef.current?.abort();
    abortRef.current = null;
    setIsSearching(false);
    setError(null);
    rememberRetry(null);
    setResults([]);
    setSummary(null);
    setArchivedDuplicateGroups([]);
    setAdvancedQuestions([]);
    setAdvancedAnswers({});
    setAdvancedSummary("");
    setAdvancedSearchError(null);
    setCurrentQuestion(null);
    setCurrentAnswer("");
    setIsAdvancedSearchComplete(false);
    setAdvancedOpen(false);
    setForm(defaultSearchRequest);
    setSourceProgress(createInitialSourceProgress());
    setStatusMessage("Ready to scan public job sources.");
  }

  async function prepareAdvancedSearch() {
    if (!form.jobTitle.trim()) {
      setAdvancedSearchError("Fill in the job title and location first, then start questions again.");
      setAdvancedOpen(true);
      return;
    }

    setAdvancedOpen(true);
    setIsPreparingAdvancedSearch(true);
    setError(null);
    rememberRetry(null);
    setAdvancedSearchError(null);
    setAdvancedQuestions([]);
    setAdvancedAnswers({});
    setCurrentAnswer("");
    setIsAdvancedSearchComplete(false);

    try {
      const response = await fetch(buildApiUrl("/api/search/advanced-sequential"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobTitle: form.jobTitle,
          location: form.location,
          selectedSources: form.selectedSources,
          filters: form.filters,
          searchInstruction: form.searchInstruction || "",
          previousQuestions: [],
          previousAnswers: [],
        }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(apiErrorText(data.error, "Could not prepare the extra questions. Try again."));
      }

      if (data.isComplete) {
        setIsAdvancedSearchComplete(true);
        setCurrentQuestion(null);
        setAdvancedSummary(typeof data.summary === "string" ? data.summary : "");
        setStatusMessage("Ready to search.");
      } else if (data.question) {
        const question = {
          id: data.question.id || buildQuestionId(0),
          prompt: data.question.prompt,
          helperText: data.question.helperText || buildQuestionHelper(data.question.prompt),
        };
        setCurrentQuestion(question);
        setStatusMessage("Answer the question to help refine your search.");
      } else {
        throw new Error("No question came back. Try again.");
      }
    } catch (advancedError) {
      rememberRetry(() => void prepareAdvancedSearch());
      setError(apiErrorText(advancedError instanceof Error ? advancedError.message : "", "Could not prepare the extra questions. Try again."));
    } finally {
      setIsPreparingAdvancedSearch(false);
    }
  }

  async function submitCurrentAnswer() {
    if (!currentQuestion || !currentAnswer.trim()) {
      return;
    }

    setIsLoadingNextQuestion(true);
    setError(null);
    rememberRetry(null);

    try {
      const updatedQuestions = [...advancedQuestions, currentQuestion];
      const updatedAnswers = { ...advancedAnswers, [currentQuestion.id]: currentAnswer };

      const response = await fetch(buildApiUrl("/api/search/advanced-sequential"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobTitle: form.jobTitle,
          location: form.location,
          selectedSources: form.selectedSources,
          filters: form.filters,
          searchInstruction: form.searchInstruction || "",
          previousQuestions: updatedQuestions.map(({ id, prompt, helperText }) => ({ id, prompt, helperText })),
          previousAnswers: Object.entries(updatedAnswers).map(([questionId, answer]) => ({ questionId, answer })),
        }),
      });
      const data = await readJsonResponse(response);
      if (!response.ok) {
        throw new Error(apiErrorText(data.error, "Could not get the next question. Try again."));
      }

      setAdvancedQuestions(updatedQuestions);
      setAdvancedAnswers(updatedAnswers);
      setCurrentAnswer("");
      setAdvancedOpen(true);

      if (data.isComplete) {
        setIsAdvancedSearchComplete(true);
        setCurrentQuestion(null);
        setAdvancedSummary(typeof data.summary === "string" ? data.summary : "");
        setStatusMessage("Ready to search.");
      } else if (data.question) {
        const question = {
          id: data.question.id || buildQuestionId(updatedQuestions.length),
          prompt: data.question.prompt,
          helperText: data.question.helperText || buildQuestionHelper(data.question.prompt),
        };
        setCurrentQuestion(question);
        setStatusMessage("Answer the next question to continue refining your search.");
      } else {
        setIsAdvancedSearchComplete(true);
        setCurrentQuestion(null);
        setStatusMessage("Ready to search.");
      }
    } catch (nextQuestionError) {
      rememberRetry(() => void submitCurrentAnswer());
      setError(apiErrorText(nextQuestionError instanceof Error ? nextQuestionError.message : "", "Could not get the next question. Try again."));
    } finally {
      setIsLoadingNextQuestion(false);
    }
  }

  function toggleDuplicateArchive(duplicateGroupKey: string) {
    setArchivedDuplicateGroups((current) =>
      current.includes(duplicateGroupKey)
        ? current.filter((item) => item !== duplicateGroupKey)
        : [...current, duplicateGroupKey],
    );
  }

  // Motivation vs Logic:
  // Motivation: The user-facing filter includes an "All platforms" shortcut, but the backend contract should stay a
  // plain list of concrete sources so the route and crawler do not need UI-specific translation rules.
  // Logic: Store only selected source ids in form state, then derive the "all" view state and visible source cards
  // from that array for both the pre-run brief and the live progress panel.
  const selectedAllSources = form.selectedSources.length === SEARCH_SOURCES.length;
  const selectedForRun = isSearching || summary ? runSources : form.selectedSources;
  const visibleSources: SearchSource[] = selectedForRun.length > 0 ? selectedForRun : [...SEARCH_SOURCES];
  const activeAdvancedSearchSession = buildAdvancedSearchSession(
    advancedQuestions,
    advancedAnswers,
    normalizeText(advancedSummary),
  );
  const canSearch =
    !isSearching && Boolean(form.jobTitle.trim()) && Boolean(form.location.trim()) && form.selectedSources.length > 0;
  const searchFilters: SearchFilters = {
    postedWithin: resultFilters.postedWithin,
    workplaceMode: resultFilters.workplaceMode,
    employmentType: resultFilters.employmentType,
  };
  // Motivation vs Logic:
  // Motivation: Result cards should be fine-grained so readers can dial in a subset of matches without re-running the crawl.
  // Logic: Track dedicated UI filters and reuse the server heuristics to drop cards before we render them.
  const filteredResults = results.filter((result) => {
    if (onlyNew && result.seenBefore) return false;
    if (archivedDuplicateGroups.includes(result.duplicateGroupKey)) {
      return false;
    }
    if (resultFilters.match !== "any" && result.searchQueryMatch !== resultFilters.match) {
      return false;
    }
    if (resultFilters.platform !== "any" && result.source !== resultFilters.platform) {
      return false;
    }
    if (!passesPostFilters(result, searchFilters)) {
      return false;
    }
    return true;
  });
  const archivedResultCount = results.length - filteredResults.length;
  const instructionSummary = formatInstructionExpansionSummary({
    ...form,
    advancedSearchSession: activeAdvancedSearchSession,
  });

  return (
    <ModuleShell title="Find jobs" description="Search six job boards at once. Track the ones you like.">
      {error ? (
        <Reveal>
          <Problem message={error} onRetry={retryError ? () => retryError() : undefined} />
        </Reveal>
      ) : null}

      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-6">
        <Reveal className={isSearching || summary ? "order-2 xl:order-1" : undefined}>
          <GlassPanel className="min-w-0 p-4 sm:p-6">
            <SectionHeading
              title="What are you looking for?"
            />

            <form id="job-search-form" className="mt-5 min-w-0 space-y-4" onSubmit={handleSearch}>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                <label className="min-w-0 space-y-1.5">
                  <span className="text-muted-foreground text-xs font-medium">Job title</span>
                  <input
                    id="job-title"
                    className="input-premium min-h-11"
                    placeholder="Software Engineer"
                    value={form.jobTitle}
                    onChange={(event) => {
                      setForm((current) => ({ ...current, jobTitle: event.target.value }));
                      if (advancedSearchError) setAdvancedSearchError(null);
                    }}
                  />
                </label>
                <label className="min-w-0 space-y-1.5">
                  <span className="text-muted-foreground text-xs font-medium">Location</span>
                  <input
                    className="input-premium min-h-11"
                    placeholder="Melbourne"
                    value={form.location}
                    onChange={(event) => setForm((current) => ({ ...current, location: event.target.value }))}
                  />
                </label>
              </div>

              <fieldset className="min-w-0 space-y-2">
                <legend className="text-muted-foreground text-xs font-medium">Platforms</legend>
                <PlatformPicker
                  selectedSources={form.selectedSources}
                  allSelected={selectedAllSources}
                  onToggleAll={toggleAllSources}
                  onToggleSource={toggleSource}
                />
                {form.selectedSources.length === 0 ? (
                  <p className="text-muted-foreground text-xs">Select at least one platform.</p>
                ) : null}
              </fieldset>

              <label className="block min-w-0 space-y-1.5">
                <span className="text-muted-foreground text-xs font-medium">Anything else</span>
                <textarea
                  className="input-premium min-h-20 sm:min-h-24"
                  placeholder="Optional. Tools, industries, or work setup."
                  value={form.searchInstruction || ""}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      searchInstruction: event.target.value,
                    }))
                  }
                />
              </label>

              <CrawlFilters
                filters={form.filters}
                maxResultsPerSource={form.maxResultsPerSource}
                onFiltersChange={(filters) => setForm((current) => ({ ...current, filters }))}
                onMaxResultsChange={(maxResultsPerSource) =>
                  setForm((current) => ({ ...current, maxResultsPerSource }))
                }
              />

              <div className="surface-subtle min-w-0 rounded-2xl px-3">
                <button
                  className="flex min-h-11 w-full min-w-0 cursor-pointer items-center justify-between gap-3 text-left text-sm font-medium text-foreground"
                  type="button"
                  aria-expanded={advancedOpen}
                  onClick={() => setAdvancedOpen((open) => !open)}
                >
                  <span>Answer a few questions to narrow it down</span>
                  <span className="text-muted-foreground shrink-0 text-xs font-normal">
                    {isAdvancedSearchComplete
                      ? "Ready"
                      : currentQuestion
                        ? `Question ${advancedQuestions.length + 1}`
                        : "Optional"}
                  </span>
                </button>
                {advancedOpen ? (
                <div className="space-y-4 pb-3">
                  <button
                    className="button-secondary min-h-11"
                    type="button"
                    onClick={prepareAdvancedSearch}
                    disabled={isSearching || isPreparingAdvancedSearch}
                  >
                    {isPreparingAdvancedSearch
                      ? "Preparing..."
                      : advancedQuestions.length
                        ? "Refresh questions"
                        : "Start questions"}
                  </button>

                  {advancedSearchError ? (
                    <div className="rounded-2xl border border-[hsl(var(--danger)/0.5)] bg-[hsl(var(--surface-2))] p-3">
                      <p className="break-words text-sm text-[hsl(var(--danger))]">{advancedSearchError}</p>
                    </div>
                  ) : null}

                  {isAdvancedSearchComplete && advancedSummary ? (
                    <div className="rounded-2xl border border-[hsl(var(--success)/0.5)] bg-[hsl(var(--surface-2))] p-3">
                      <p className="break-words text-sm leading-6 text-[hsl(var(--success))]">
                        <span className="font-semibold">Complete:</span> {advancedSummary}
                      </p>
                      {advancedQuestions.length > 0 ? (
                        <p className="text-muted-foreground mt-2 text-xs">
                          {advancedQuestions.length} question{advancedQuestions.length === 1 ? "" : "s"} answered
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {currentQuestion ? (
                    <div className="space-y-3">
                      {advancedQuestions.length > 0 ? (
                        <p className="text-muted-foreground text-xs">Question {advancedQuestions.length + 1} of 5</p>
                      ) : null}
                      <label className="block min-w-0 space-y-1.5">
                        <span className="text-foreground text-sm font-medium">{currentQuestion.prompt}</span>
                        <textarea
                          className="input-premium min-h-20"
                          placeholder="Add your answer"
                          value={currentAnswer}
                          onChange={(event) => setCurrentAnswer(event.target.value)}
                          disabled={isLoadingNextQuestion}
                        />
                        {currentQuestion.helperText ? (
                          <span className="text-muted-foreground block text-xs leading-5">
                            {currentQuestion.helperText}
                          </span>
                        ) : null}
                      </label>
                      <button
                        className="button-primary min-h-11 disabled:cursor-not-allowed"
                        type="button"
                        onClick={submitCurrentAnswer}
                        disabled={isLoadingNextQuestion || !currentAnswer.trim()}
                      >
                        {isLoadingNextQuestion ? "Loading next question..." : "Submit answer"}
                      </button>
                      {advancedQuestions.length > 0 ? (
                        <div className="surface-subtle rounded-2xl p-3">
                          <p className="text-muted-foreground text-xs font-medium">Previous answers</p>
                          <div className="mt-2 space-y-2">
                            {advancedQuestions.map((question, index) => (
                              <p key={question.id} className="break-words text-xs">
                                <span className="text-foreground font-medium">Q{index + 1}:</span>{" "}
                                <span className="text-muted-foreground">{advancedAnswers[question.id] || "—"}</span>
                              </p>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                ) : null}
              </div>

              <div className="hidden min-w-0 gap-2 sm:flex">
                <button
                  className="button-primary min-h-11 disabled:cursor-not-allowed"
                  disabled={!canSearch}
                  type="submit"
                >
                  {isSearching ? "Searching…" : "Search"}
                </button>
                {isSearching ? <button className="button-secondary min-h-11" type="button" onClick={cancelSearch}>Cancel</button> : null}
                <button className="button-secondary min-h-11" type="button" onClick={resetSearch}>
                  Reset
                </button>
              </div>
              {!canSearch && !isSearching ? <p className="text-sm text-muted-foreground">Add {[!form.jobTitle.trim() && "a job title", !form.location.trim() && "a location", !form.selectedSources.length && "at least one job site"].filter(Boolean).join(" and ")} to search.</p> : null}
            </form>
          </GlassPanel>
        </Reveal>

        <Reveal delay={0.06} className={isSearching || summary ? "order-1 xl:order-2" : undefined}>
          {isSearching || summary ? (
            <GlassPanel className="min-w-0 p-4 sm:p-5">
              <SourceRail
                sources={visibleSources}
                sourceProgress={sourceProgress}
                isSearching={isSearching}
                statusMessage={statusMessage}
                summary={summary}
                onRetry={(source) => void retrySource(source)}
              />
            </GlassPanel>
          ) : !results.length ? (
            <SavedSearches disabled={isSearching} onRun={runSaved} />
          ) : null}
        </Reveal>
      </div>

      {isSearching || summary || results.length ? <Reveal delay={0.08}>
        <GlassPanel className="min-w-0 p-4 sm:p-6">
          <SectionHeading
            title={onlyNew ? "New results" : "Results"}
            description={onlyNew ? "Jobs you have already seen are hidden." : undefined}
            action={
              summary ? (
                <div className="metric-chip">
                  {summary.totalResults} in {formatElapsed(summary.elapsedMs)}
                </div>
              ) : (
                <div className="metric-chip">{results.length} {results.length === 1 ? "result" : "results"}</div>
              )
            }
          />

          {instructionSummary || archivedDuplicateGroups.length > 0 || archivedResultCount > 0 ? (
            <div className="surface-subtle mt-4 min-w-0 space-y-2 rounded-2xl p-3 text-sm leading-6 text-muted-foreground">
              {instructionSummary ? (
                <p className="break-words">
                  <span className="text-foreground font-semibold">AI brief:</span> {instructionSummary}
                </p>
              ) : null}
              {archivedDuplicateGroups.length > 0 ? (
                <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <p>
                    <span className="text-foreground font-semibold">Archived groups:</span>{" "}
                    {archivedDuplicateGroups.length}
                  </p>
                  {archivedDuplicateGroups.map((key, index) => (
                    <button
                      key={key}
                      className="button-secondary min-h-11"
                      type="button"
                      onClick={() => toggleDuplicateArchive(key)}
                    >
                      {archivedDuplicateGroups.length > 1 ? `Unarchive group ${index + 1}` : "Unarchive linked duplicates"}
                    </button>
                  ))}
                </div>
              ) : null}
              {archivedResultCount > 0 ? (
                <p>
                  <span className="text-foreground font-semibold">Hidden cards:</span> {archivedResultCount}
                </p>
              ) : null}
            </div>
          ) : null}

          {onlyNew ? <button type="button" className="button-secondary mt-4" onClick={() => setOnlyNew(false)}>Show all {results.length} {results.length === 1 ? "result" : "results"}</button> : null}
          <div className="mt-4">
            <ResultToolbar filters={resultFilters} onChange={setResultFilters} />
          </div>

          {filteredResults.length ? (
            <div className="mt-4 grid min-w-0 gap-3 xl:grid-cols-2">
              {filteredResults.map((result) => (
                <ResultCard
                  key={result.id}
                  result={result}
                  duplicateCount={getDuplicateGroupCount(results, result.duplicateGroupKey)}
                  archived={archivedDuplicateGroups.includes(result.duplicateGroupKey)}
                  onToggleArchive={toggleDuplicateArchive}
                />
              ))}
            </div>
          ) : (
            <div className="text-muted-foreground mt-4 rounded-2xl border border-dashed border-border/75 bg-[hsl(var(--surface-1))] p-5 text-sm leading-6">
              {results.length === 0
                ? summary
                  ? "No jobs matched. Try a broader title, a nearby city, or more job boards."
                  : "Results appear here as each job board answers."
                : onlyNew && !isSearching
                  ? "Nothing new since you last ran this search."
                  : "No results match these filters."}
              {results.length > 0 && filteredResults.length === 0 && !(onlyNew && !isSearching) ? (
                <button type="button" className="button-secondary mt-3 min-h-11" onClick={() => setResultFilters({ match: "any", platform: "any", postedWithin: "any", workplaceMode: "any", employmentType: "any" })}>Clear filters</button>
              ) : null}
              {results.length === 0 && summary && !isSearching ? (
                <button type="button" className="button-secondary mt-3 min-h-11" onClick={() => document.getElementById("job-title")?.focus()}>Change the search</button>
              ) : null}
            </div>
          )}
        </GlassPanel>
      </Reveal> : null}

      <MobileSearchBar isSearching={isSearching} canSearch={canSearch} onCancel={cancelSearch} onReset={resetSearch} />
      <div className="h-[calc(5.75rem+env(safe-area-inset-bottom))] sm:hidden" aria-hidden="true" />
    </ModuleShell>
  );
}
