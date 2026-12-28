"use client";

import { useEffect, useRef, useState } from "react";
import { useHandoffJob } from "@/components/jobs/useHandoffJob";
import { buildApiUrl } from "@/lib/api";
import { apiErrorText } from "@/lib/api-error";
import { STYLE_OPTIONS } from "@/components/resume/style-options";
import { MAX_RESUME_ITEMS, MIN_JOB_DESCRIPTION_WORDS } from "@/lib/resume/constants";
import type { Look, Profile, StyleId } from "@/components/resume/types";

const DRAFT_KEY = "cv-assistant.resume.v1";
type ResumeDraft = { skills: string; projects: number[]; experiences: number[]; jobDescription: string; enhance: boolean; coaching: boolean; look: Look; style: StyleId };
const PLAIN_LOOK: Look = { textSize: "auto", accentColor: "black" };

function savedDraft(): Partial<ResumeDraft> | null {
  try {
    const draft = JSON.parse(window.localStorage.getItem(DRAFT_KEY) || "null");
    return draft && typeof draft === "object" ? draft : null;
  } catch {
    return null;
  }
}

export function useResumeStudio() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [skills, setSkills] = useState("");
  const [selectedProjects, setSelectedProjects] = useState<number[]>([]);
  const [selectedExperiences, setSelectedExperiences] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("Generating PDF...");
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [enhance, setEnhance] = useState(false);
  const [aiCoachingEnabled, setAiCoachingEnabled] = useState(false);
  const [jobDescription, setJobDescription] = useState("");
  const [look, setLook] = useState<Look>(PLAIN_LOOK);
  const [rewrites, setRewrites] = useState<Record<string, string>>({});
  const [printedNote, setPrintedNote] = useState("");
  const [isStyleModalOpen, setIsStyleModalOpen] = useState(false);
  const [style, setStyle] = useState<StyleId>(STYLE_OPTIONS[0].id);
  const [profileLoadError, setProfileLoadError] = useState<string | null>(null);
  const [profileMissing, setProfileMissing] = useState(false);
  const [profileLoadAttempt, setProfileLoadAttempt] = useState(0);
  const [draftReady, setDraftReady] = useState(false);
  const handoff = useHandoffJob();
  const handoffText = handoff.job?.description;
  useEffect(() => {
    if (!handoffText) return;
    setJobDescription(handoffText);
    setAiCoachingEnabled(true);
  }, [handoffText]);
  const generateButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    setProfileLoadError(null);
    setProfileMissing(false);
    (async () => {
      try {
        const res = await fetch(buildApiUrl("/api/profile"));
        if (!res.ok) throw new Error(`Profile request failed (${res.status}).`);
        const data = await res.json();
        if (!active) return;
        if (!data.profile) {
          setProfileMissing(true);
          return;
        }
        setProfile(data.profile);
        const draft = savedDraft();
        const kept = (list: unknown, length: number) => (Array.isArray(list) ? list.filter((item): item is number => Number.isInteger(item) && item >= 0 && item < length) : []);
        setSkills(typeof draft?.skills === "string" && draft.skills.trim() ? draft.skills : data.profile.skills || "");
        const all = (length: number) => Array.from({ length }, (_, index) => index);
        const counts = { experiences: data.profile.experiences?.length || 0, projects: data.profile.projects?.length || 0 };
        const experiences = kept(draft?.experiences, counts.experiences);
        const projects = kept(draft?.projects, counts.projects);
        // A resume with no work on it is no use to anyone, so everything that fits is chosen until the person says otherwise.
        const nothing = !experiences.length && !projects.length;
        const jobsIn = nothing ? all(counts.experiences).slice(0, MAX_RESUME_ITEMS) : experiences;
        setSelectedExperiences(jobsIn);
        setSelectedProjects(nothing ? all(counts.projects).slice(0, MAX_RESUME_ITEMS - jobsIn.length) : projects);
        if (draft) {
          // A job handed over from another page wins over the one left here last time.
          setJobDescription((current) => current || (typeof draft.jobDescription === "string" ? draft.jobDescription : ""));
          if (draft.enhance) setEnhance(true);
          if (draft.coaching) setAiCoachingEnabled(true);
          if (STYLE_OPTIONS.some((option) => option.id === draft.style)) setStyle(draft.style!);
          if (draft.look) setLook({ ...PLAIN_LOOK, ...draft.look });
        }
        setDraftReady(true);
      } catch {
        if (active) setProfileLoadError("We couldn’t load your profile. Check your connection or sign-in, then try again.");
      }
    })();
    return () => {
      active = false;
    };
  }, [profileLoadAttempt]);

  useEffect(() => {
    if (!draftReady) return;
    const draft: ResumeDraft = { skills, projects: selectedProjects, experiences: selectedExperiences, jobDescription, enhance, coaching: aiCoachingEnabled, look, style };
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Storage can be full or blocked; the page still works.
    }
  }, [draftReady, skills, selectedProjects, selectedExperiences, jobDescription, enhance, aiCoachingEnabled, look, style]);

  useEffect(() => () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

  const totalSelected = selectedProjects.length + selectedExperiences.length;
  const nothingChosen = !aiCoachingEnabled && Boolean(profile) && !totalSelected;
  const limitReached = !aiCoachingEnabled && totalSelected > MAX_RESUME_ITEMS;
  const jobDescriptionWordCount = jobDescription.trim() ? jobDescription.trim().split(/\s+/).filter(Boolean).length : 0;
  const aiCoachingInputError = !aiCoachingEnabled
    ? null
    : !jobDescription.trim()
      ? "Paste the job description to tailor to."
      : jobDescriptionWordCount < MIN_JOB_DESCRIPTION_WORDS
        ? `That is too short to tailor to. Paste at least ${MIN_JOB_DESCRIPTION_WORDS} words of the job description.`
        : null;
  function toggle(index: number, list: number[], setList: (value: number[]) => void) {
    if (aiCoachingEnabled) return;
    setList(list.includes(index) ? list.filter((item) => item !== index) : [...list, index]);
  }

  async function requestResumePreview(chosenStyle: StyleId) {
    if (!profile) return;
    if (limitReached) {
      setError(`You can include at most ${MAX_RESUME_ITEMS} items across projects and experiences.`);
      return;
    }
    if (aiCoachingInputError) {
      setError(aiCoachingInputError);
      return;
    }

    setLoading(true);
    setLoadingMessage(aiCoachingEnabled ? "Tailoring your resume…" : "Generating your PDF…");
    setError(null);

    try {
      const res = await fetch(buildApiUrl("/api/generate-resume"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectedStyle: chosenStyle,
          skills,
          selectedProjects,
          selectedExperiences,
          enhance,
          stylePreferences: look,
          // Tailoring writes its own wording, so earlier rewrites are left out of it.
          contentEnhancementData: aiCoachingEnabled ? {} : rewrites,
          ai_coaching_enabled: aiCoachingEnabled,
          job_description: jobDescription,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(apiErrorText(data.error, "Failed to generate PDF. Please try again."));
      }
      const blob = await res.blob();
      if (blob.size === 0) throw new Error("Generated PDF is empty. Please check your selections and try again.");
      setPdfUrl(URL.createObjectURL(blob));
      const printed = [Number(res.headers.get("X-CV-Assistant-Resume-Selected-Experiences")), Number(res.headers.get("X-CV-Assistant-Resume-Selected-Projects"))];
      const requested = [Number(res.headers.get("X-CV-Assistant-Resume-Requested-Experiences")), Number(res.headers.get("X-CV-Assistant-Resume-Requested-Projects"))];
      const asked = (Number.isFinite(requested[0]) ? requested[0] : totalSelected) + (Number.isFinite(requested[1]) ? requested[1] : 0);
      const leftOut = Math.max(0, (aiCoachingEnabled ? asked : totalSelected) - printed[0] - printed[1]);
      const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
      if (res.headers.get("X-CV-Assistant-Resume-Untailored")) setPrintedNote("The AI could not be reached, so this is your resume in your own words. It was not tailored to the job. Try again in a few minutes.");
      else setPrintedNote(res.headers.get("X-CV-Assistant-Resume-Truncated") === "true"
        ? "This did not fit on two pages, so the end was cut. Choose fewer items."
        : leftOut > 0
          ? `${count(leftOut, "item")} did not fit on two pages and ${leftOut === 1 ? "was" : "were"} left out.`
          : aiCoachingEnabled ? `Chosen for this job: ${count(printed[0], "experience")} and ${count(printed[1], "project")}.` : "");
      if (aiCoachingEnabled && leftOut > 0 && res.headers.get("X-CV-Assistant-Resume-Truncated") !== "true" && !res.headers.get("X-CV-Assistant-Resume-Untailored")) {
        setPrintedNote(`Chosen for this job: ${count(printed[0], "experience")} and ${count(printed[1], "project")}. ${count(leftOut, "item")} did not fit on two pages and ${leftOut === 1 ? "was" : "were"} left out.`);
      }
    } catch (generationError) {
      setError(apiErrorText(generationError instanceof Error ? generationError.message : "", "Could not generate the PDF. Please try again."));
    } finally {
      setLoading(false);
    }
  }

  return {
    profile,
    profileLoadError,
    profileMissing,
    retryProfile: () => setProfileLoadAttempt((attempt) => attempt + 1),
    skills,
    setSkills,
    selectedProjects,
    selectedExperiences,
    toggleProject: (index: number) => toggle(index, selectedProjects, setSelectedProjects),
    toggleExperience: (index: number) => toggle(index, selectedExperiences, setSelectedExperiences),
    totalSelected,
    limitReached,
    error,
    loading,
    loadingMessage,
    pdfUrl,
    resetPreview: () => setPdfUrl(null),
    enhance,
    setEnhance,
    aiCoachingEnabled,
    setAiCoachingEnabled,
    handoff,
    jobDescription,
    setJobDescription,
    aiCoachingInputError,
    nothingChosen,
    generateDisabled: loading || limitReached || nothingChosen || !!aiCoachingInputError,
    generateButtonRef,
    openStyleModal: () => setIsStyleModalOpen(true),
    isStyleModalOpen,
    closeStyleModal: () => setIsStyleModalOpen(false),
    confirmStyle: () => {
      setIsStyleModalOpen(false);
      void requestResumePreview(style);
    },
    retryGenerate: () => { void requestResumePreview(style); },
    style,
    setStyle,
    look,
    setLook,
    printedNote,
    rewrites,
    setRewrite: (key: string, text: string | null) => setRewrites((current) => { const next = { ...current }; if (text) next[key] = text; else delete next[key]; return next; }),
  };
}
