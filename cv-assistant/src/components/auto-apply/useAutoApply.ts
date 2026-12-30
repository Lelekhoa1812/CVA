"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SEARCH_SOURCES } from "@/lib/search/types";
import { autoApplyApi, ApiError } from "./api";
import { nextPollDelay } from "./poll-timing";
import { RUNNING_PHASES, type ApplicantPreferences, type BriefForm, type JobDetail, type SessionData, type SessionSummary } from "./types";

export const EMPTY_PREFS: ApplicantPreferences = {
  workRights: "",
  requiresSponsorship: "",
  salaryExpectation: "",
  noticePeriod: "",
  currentLocation: "",
  willingToRelocate: "",
  hybridOk: "",
  howHeard: "",
  github: "",
  currentCompany: "",
  standingConsent: "",
};

export const DEFAULT_BRIEF: BriefForm = {
  prompt: "",
  mode: "ai_coaching",
  location: "",
  applicationLimit: 10,
  autoApproveMinFit: 0,
  applyMode: "manual",
  resumeDocumentId: "",
  seniority: "",
  workplaceMode: "any",
  employmentType: "any",
  mustHaveKeywords: "",
  excludeKeywords: "",
  companyBlacklist: "",
  selectedSources: [...SEARCH_SOURCES],
};

/** The brief a saved search was made with. Every filter comes back, or the next search would save the missing ones as blank. */
function briefFrom(session: SessionSummary, current: BriefForm): BriefForm {
  const filters = session.filters;
  return {
    ...current,
    prompt: session.prompt,
    mode: session.mode,
    location: filters?.location || "",
    applicationLimit: filters?.applicationLimit || 10,
    autoApproveMinFit: filters?.autoApproveMinFit || 0,
    applyMode: filters?.applyMode || "manual",
    resumeDocumentId: filters?.resumeDocumentId || "",
    seniority: filters?.seniority || "",
    workplaceMode: filters?.workplaceMode || "any",
    employmentType: filters?.employmentType || "any",
    mustHaveKeywords: (filters?.mustHaveKeywords || []).join(", "),
    excludeKeywords: (filters?.excludeKeywords || []).join(", "),
    companyBlacklist: (filters?.companyBlacklist || []).join(", "),
    selectedSources: filters?.selectedSources?.length ? filters.selectedSources : current.selectedSources,
  };
}

export type Notice = { kind: "success" | "error" | "info"; message: string; id: number };
export type StepId = "brief" | "matches" | "review" | "apply";

/** Where an application is in the four steps. */
const stepFor = (status: string): StepId => (["approved", "applied"].includes(status) ? "apply" : ["prepared", "needs_input"].includes(status) ? "review" : "matches");

function message(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

export function useAutoApply() {
  const [brief, setBriefState] = useState<BriefForm>(DEFAULT_BRIEF);
  const [prefs, setPrefsState] = useState<ApplicantPreferences>(EMPTY_PREFS);
  // Blank answers shown because they failed to load must never be saved over the real ones.
  const [prefsFailed, setPrefsFailed] = useState(false);
  const [prefsDirty, setPrefsDirty] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [hasProfile, setHasProfile] = useState<boolean | null>(null);
  // The local apply agent needs a browser on this machine, so the server says whether it is switched on.
  const [agentWhere, setAgentWhere] = useState<"here" | "worker" | "">("");
  const agentAvailable = Boolean(agentWhere);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [data, setData] = useState<SessionData | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [step, setStep] = useState<StepId>("brief");
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionsFailed, setSessionsFailed] = useState(false);
  const [retryNotice, setRetryNotice] = useState<(() => void) | null>(null);
  const rememberRetry = (next: (() => void) | null) => setRetryNotice(() => next);
  const noticeId = useRef(0);
  const briefDirty = useRef(false);
  const lastPhase = useRef<string>("");
  const refreshFailed = useRef(false);
  /** The last session copy and its ETag, so an unchanged poll is answered with 304 and no body. */
  const sessionCopy = useRef<{ id: string; etag: string; data: SessionData } | null>(null);
  /** The one job the person came here for from My jobs, until they go elsewhere. */
  const focus = useRef<{ session: string; job: string } | null | undefined>(undefined);

  const notify = useCallback((kind: Notice["kind"], text: string) => {
    noticeId.current += 1;
    if (kind !== "error") rememberRetry(null);
    setNotice({ kind, message: text, id: noticeId.current });
  }, []);

  const setBusyKey = useCallback((key: string, value: boolean) => setBusy((current) => ({ ...current, [key]: value })), []);

  const setBrief = useCallback((patch: Partial<BriefForm>) => {
    briefDirty.current = true;
    setBriefState((current) => ({ ...current, ...patch }));
  }, []);

  const setPrefs = useCallback((patch: Partial<ApplicantPreferences>) => {
    setPrefsDirty(true);
    setPrefsState((current) => ({ ...current, ...patch }));
  }, []);

  const refresh = useCallback(async (id: string | null = activeId) => {
    if (!id) return null;
    try {
      const cached = sessionCopy.current?.id === id && sessionCopy.current.etag ? sessionCopy.current : null;
      const result = await autoApplyApi.getSessionIfChanged(id, cached?.etag);
      if (result.changed) sessionCopy.current = result.etag ? { id, etag: result.etag, data: result.data } : null;
      const next = result.changed ? result.data : cached?.data || null;
      if (!next) return null;
      setData(next);
      if (refreshFailed.current) {
        refreshFailed.current = false;
        rememberRetry(null);
      }
      return next;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        sessionCopy.current = null;
        setActiveId(null);
        setData(null);
        rememberRetry(() => void loadWorkspace());
        notify("error", "That search is no longer here. Try again to reload your workspace.");
        return null;
      }
      if (!refreshFailed.current) {
        refreshFailed.current = true;
        rememberRetry(() => void refresh(id));
        notify("error", message(error, "Could not load this search. Try again."));
      }
      return null;
    }
    // loadWorkspace is declared below and never changes (notify and showPrefs are stable), so it is not listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, notify]);

  const openJob = useCallback(async (id: string | null) => {
    setSelectedJobId(id);
    setDetail(null);
    if (!id) return;
    setDetailLoading(true);
    try {
      setDetail(await autoApplyApi.getJob(id));
    } catch (error) {
      rememberRetry(() => void openJob(id));
      notify("error", message(error, "Could not load this application. Try again."));
    } finally {
      setDetailLoading(false);
    }
  }, [notify]);

  const showPrefs = useCallback((result: Awaited<ReturnType<typeof autoApplyApi.getPreferences>>) => {
    setPrefsState({ ...EMPTY_PREFS, ...result.preferences });
    setHasProfile(result.hasProfile);
    setAgentWhere(result.agent?.where || "");
    setProfileName(result.profileName);
    setPrefsFailed(false);
    setPrefsDirty(false);
  }, []);
  const reloadPrefs = useCallback(() => autoApplyApi.getPreferences().then(showPrefs, (error) => {
    rememberRetry(() => void reloadPrefs());
    notify("error", message(error, "Your standing answers still could not be loaded. Try again."));
  }), [showPrefs, notify]);

  const loadWorkspace = useCallback(async (cancelled: () => boolean = () => false) => {
    if (focus.current === undefined) {
      const params = new URLSearchParams(window.location.search);
      const [session, job] = [params.get("session") || "", params.get("job") || ""];
      focus.current = session && job ? { session, job } : null;
    }
    const wanted = focus.current;
    setLoading(true);
    const [sessionResult, prefResult] = await Promise.allSettled([autoApplyApi.listSessions(), autoApplyApi.getPreferences()]);
    if (cancelled()) return;
    if (sessionResult.status === "fulfilled") {
      setSessionsFailed(false);
      setSessions(sessionResult.value.sessions);
      const sessions = sessionResult.value.sessions;
      // The list holds recent searches only, so an older one is asked for by itself.
      let asked = wanted ? sessions.find((item) => item._id === wanted.session) || null : null;
      if (wanted && !asked) {
        try {
          asked = (await autoApplyApi.getSession(wanted.session)).session;
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 404)) {
            rememberRetry(() => void loadWorkspace());
            notify("error", message(error, "Could not open that application. Try again."));
            if (prefResult.status === "fulfilled") showPrefs(prefResult.value);
            else {
              setHasProfile(true);
              setPrefsFailed(true);
            }
            setLoading(false);
            return;
          }
        }
      }
      if (cancelled()) return;
      if (wanted && !asked) {
        focus.current = null;
        rememberRetry(() => void loadWorkspace());
        notify("error", "That application is no longer here. Open the job in My jobs and choose Apply for me again.");
      }
      const latest = asked || sessions[0];
      if (latest) {
        setActiveId(latest._id);
        if (!briefDirty.current) {
          setBriefState((current) => briefFrom(latest, current));
        }
      }
    } else {
      setSessionsFailed(true);
      rememberRetry(() => void loadWorkspace());
      notify("error", message(sessionResult.reason, "Could not load your sessions. Try again."));
    }
    if (prefResult.status === "fulfilled") showPrefs(prefResult.value);
    else {
      setHasProfile(true);
      setPrefsFailed(true);
    }
    setLoading(false);
  }, [notify, showPrefs]);

  // Initial load: sessions + preferences. Never overwrites fields the user has started typing.
  useEffect(() => {
    let cancelled = false;
    void loadWorkspace(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [loadWorkspace]);

  // Load the active session, and decide which step to show the first time.
  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    (async () => {
      const next = await refresh(activeId);
      if (cancelled || !next) return;
      const counts = next.counts;
      const wanted = focus.current?.session === activeId ? next.jobs.find((job) => job._id === focus.current?.job) : null;
      if (wanted) {
        const target = stepFor(wanted.status);
        if (target !== "matches") {
          focus.current = null;
          void openJob(wanted._id);
        }
        setStep(target);
        return;
      }
      setStep((current) => {
        if (current !== "brief") return current;
        if (RUNNING_PHASES.has(next.session.run?.phase || "")) return "matches";
        if (counts.approved || counts.applied) return "apply";
        if (counts.prepared || counts.needs_input) return "review";
        if (counts.total) return "matches";
        return current;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [activeId, refresh, openJob]);

  const running = RUNNING_PHASES.has(data?.session.run?.phase || "");

  // The agent works on after an approval, so its progress is followed too: slower than a run.
  const agentBusy = Boolean(data?.jobs.some((job) => job.agent?.running || job.agent?.waiting || (agentWhere && job.status === "approved" && !job.agent?.status && brief.applyMode !== "manual")));

  // Poll while a run is active (and once more after it ends to settle), or while the agent works. Nothing is polled
  // in a hidden tab: the page refreshes when the person comes back. Polls back off while nothing changes.
  useEffect(() => {
    if (!activeId || !(running || agentBusy)) return;
    const base = running ? 2500 : 5000;
    let timer = 0;
    let unchanged = 0;
    let live = true;
    const arm = () => {
      window.clearTimeout(timer);
      if (live && !document.hidden) timer = window.setTimeout(() => void tick(), nextPollDelay(unchanged, base));
    };
    const tick = async () => {
      if (!live || document.hidden) return;
      const before = sessionCopy.current?.etag;
      await refresh(activeId);
      if (!live) return;
      unchanged = sessionCopy.current?.etag === before ? unchanged + 1 : 0;
      arm();
    };
    const onVisibility = () => {
      if (document.hidden) {
        window.clearTimeout(timer);
        return;
      }
      unchanged = 0;
      void tick();
    };
    document.addEventListener("visibilitychange", onVisibility);
    arm();
    return () => {
      live = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeId, running, agentBusy, refresh]);

  // Coming back from starting the agent should show it as running.
  useEffect(() => {
    const check = () => void autoApplyApi.getPreferences().then((result) => setAgentWhere(result.agent?.where || "")).catch((error) => {
      rememberRetry(() => check());
      notify("error", message(error, "Could not check whether the apply agent is available. Try again."));
    });
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [notify]);

  // The job from My jobs is ready, whether its own run wrote it or a busy search had it written alongside.
  useEffect(() => {
    if (!data || focus.current?.session !== data.session._id) return;
    const job = data.jobs.find((item) => item._id === focus.current?.job);
    const target = job ? stepFor(job.status) : "matches";
    if (!job || target === "matches") return;
    focus.current = null;
    void openJob(job._id);
    setStep(target);
  }, [data, openJob]);

  const savePrefs = useCallback(async () => {
    if (prefsFailed) return false;
    try {
      const result = await autoApplyApi.savePreferences(prefs);
      setPrefsState({ ...EMPTY_PREFS, ...result.preferences });
      setPrefsDirty(false);
      // Existing applications waiting on these answers are filled in immediately.
      if (activeId && (data?.counts.needs_input || 0) > 0) {
        try {
          const { updated } = await autoApplyApi.refreshAnswers(activeId);
          if (updated) {
            notify("success", `Added your usual answers to ${updated} application${updated === 1 ? "" : "s"}.`);
            await refresh(activeId);
          }
        } catch (error) {
          rememberRetry(() => void savePrefs());
          notify("error", message(error, "Your usual answers were saved, but waiting applications were not updated. Try again."));
        }
      }
      return true;
    } catch (error) {
      rememberRetry(() => void savePrefs());
      notify("error", message(error, "Could not save your preferences. Try again."));
      return false;
    }
  }, [prefs, prefsFailed, notify, activeId, data, refresh]);

  const start = useCallback(
    async (opts: { fresh?: boolean } = {}) => {
      if (!brief.prompt.trim()) {
        rememberRetry(null);
        notify("error", "Describe the role you want first, for example “AI Engineer”.");
        return;
      }
      if (!brief.selectedSources.length) {
        rememberRetry(null);
        notify("error", "Choose at least one source to search.");
        return;
      }
      setBusyKey("start", true);
      try {
        if (prefsDirty && !(await savePrefs())) return;
        // A session made for one job is not reused for a search.
        let id = opts.fresh || data?.session.leadId ? null : activeId;
        if (id) await autoApplyApi.updateSession(id, brief);
        else {
          const created = await autoApplyApi.createSession(brief);
          id = created.session._id;
          setSessions((current) => [created.session, ...current]);
          setActiveId(id);
        }
        await autoApplyApi.run(id);
        setStep("matches");
        await refresh(id);
      } catch (error) {
        rememberRetry(() => void start(opts));
        notify("error", message(error, "Could not start the search. Try again."));
      } finally {
        setBusyKey("start", false);
      }
    },
    [brief, prefsDirty, savePrefs, activeId, data?.session.leadId, notify, refresh, setBusyKey],
  );

  useEffect(() => {
    const phase = data?.session.run?.phase || "";
    if (lastPhase.current && RUNNING_PHASES.has(lastPhase.current) && !RUNNING_PHASES.has(phase)) {
      if (phase === "failed") {
        rememberRetry(() => void start());
        notify("error", data?.session.run?.message || "The run failed. Try again.");
      }
      else if (data?.session.status === "stopped") notify("info", "Run stopped.");
      else {
        const counts = data?.counts;
        if (data?.session.leadId) {
          const failed = data.jobs.some((job) => job.status === "failed");
          notify(failed ? "error" : "success", data.session.run?.message || "Finished.");
        } else if (counts && (counts.prepared || counts.needs_input)) {
          const ready = counts.prepared + counts.needs_input;
          notify("success", `${ready} ${ready === 1 ? "application" : "applications"} prepared.`);
          setStep("review");
        } else if (counts?.total) {
          notify("success", `Found ${counts.total} ${counts.total === 1 ? "role" : "roles"}.`);
          setStep("matches");
        }
      }
    }
    lastPhase.current = phase;
  }, [data, notify, start]);

  const cancel = useCallback(async () => {
    if (!activeId) return;
    try {
      await autoApplyApi.cancel(activeId);
      notify("info", "Stopping after the current step.");
    } catch (error) {
      rememberRetry(() => void cancel());
      notify("error", message(error, "Could not stop the run. Try again."));
    }
  }, [activeId, notify]);

  const reloadDetail = useCallback(async () => {
    if (selectedJobId) {
      try {
        setDetail(await autoApplyApi.getJob(selectedJobId));
      } catch (error) {
        rememberRetry(() => void reloadDetail());
        notify("error", message(error, "Could not reload this application. The earlier copy is still shown. Try again."));
      }
    }
    await refresh();
  }, [selectedJobId, refresh, notify]);

  const act = useCallback(
    async (key: string, work: () => Promise<unknown>, success?: string) => {
      setBusyKey(key, true);
      try {
        await work();
        if (success) notify("success", success);
        await reloadDetail();
        return true;
      } catch (error) {
        rememberRetry(() => void act(key, work, success));
        notify("error", message(error, "That did not work. Try again."));
        await reloadDetail();
        return false;
      } finally {
        setBusyKey(key, false);
      }
    },
    [notify, reloadDetail, setBusyKey],
  );

  const newSearch = useCallback(() => {
    focus.current = null;
    setActiveId(null);
    setData(null);
    setSelectedJobId(null);
    setDetail(null);
    setStep("brief");
  }, []);

  const deleteSearch = useCallback(async (session: SessionSummary) => {
    setBusyKey(`delete:${session._id}`, true);
    try {
      await autoApplyApi.deleteSession(session._id);
      setSessions((current) => current.filter((item) => item._id !== session._id));
      if (session._id === activeId) newSearch();
      notify("success", "Search deleted.");
    } catch (error) {
      rememberRetry(() => void deleteSearch(session));
      notify("error", message(error, "Could not delete this search. Try again."));
    } finally {
      setBusyKey(`delete:${session._id}`, false);
    }
  }, [activeId, newSearch, notify, setBusyKey]);

  const resumeSession = useCallback((session: SessionSummary) => {
    focus.current = null;
    briefDirty.current = true;
    setBriefState((current) => briefFrom(session, current));
    setSelectedJobId(null);
    setDetail(null);
    setActiveId(session._id);
    setStep("matches");
  }, []);

  const counts = data?.counts;
  const steps = useMemo(() => {
    const c = counts;
    const has = (value?: number) => Boolean(value);
    return {
      matches: has(c?.total),
      review: has((c?.prepared || 0) + (c?.needs_input || 0) + (c?.approved || 0) + (c?.applied || 0)),
      // Reachable once anything is ready, so "Nothing approved yet" guides people to Review instead of a dead button.
      apply: has((c?.prepared || 0) + (c?.needs_input || 0) + (c?.approved || 0) + (c?.applied || 0)),
    };
  }, [counts]);

  return {
    brief, setBrief, prefs, setPrefs, prefsFailed, reloadPrefs, prefsDirty, savePrefs, profileName, hasProfile, agentAvailable, agentWhere,
    sessions, activeId, data, running, loading, sessionsFailed, retryNotice, reloadWorkspace: loadWorkspace, step, setStep, steps,
    selectedJobId, detail, detailLoading, openJob, reloadDetail,
    busy, act, notice, setNotice, notify,
    start, cancel, newSearch, deleteSearch, resumeSession, refresh,
  };
}

export type AutoApplyController = ReturnType<typeof useAutoApply>;
