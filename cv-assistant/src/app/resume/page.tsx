"use client";

import { useRef } from "react";
import Link from "next/link";
import ModuleShell from "@/components/ui/ModuleShell";
import HandoffNote from "@/components/jobs/HandoffNote";
import { Problem } from "@/components/jobs/shared";
import AtsCheck from "@/components/resume/AtsCheck";
import GlassPanel from "@/components/ui/GlassPanel";
import SectionHeading from "@/components/ui/SectionHeading";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { AICoachingInput } from "@/components/resume/AICoachingInput";
import { LookAndWording } from "@/components/resume/LookAndWording";
import { ResumePreview } from "@/components/resume/ResumePreview";
import { SelectionList } from "@/components/resume/SelectionList";
import { StylePickerDialog } from "@/components/resume/StylePickerDialog";
import { useResumeStudio } from "@/components/resume/useResumeStudio";
import type { Profile } from "@/components/resume/types";
import { MAX_RESUME_ITEMS } from "@/lib/resume/constants";
import { cn } from "@/lib/utils";

const SECTION_LINKS = [
  ["include", "Include"],
  ["tailor", "Tailor"],
  ["look", "Look"],
  ["preview", "Preview"],
] as const;

function ResumeGate({
  missing,
  error,
  onRetry,
}: {
  missing: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const unavailable = Boolean(missing || error);

  return (
    <ModuleShell
      title={missing ? "Your profile is needed" : error ? "Could not load your profile" : "Resume Lab"}
      description={missing ? "Resumes are built from your profile. Add your experience there, then come back." : error || "Reading your profile…"}
    >
      {unavailable ? (
        <GlassPanel className="p-6">
          <div className="flex flex-col gap-3 sm:flex-row" role="alert">
            {/* The alert has to say what happened; the buttons alone do not. */}
            <span className="sr-only">{error || "Your profile is needed."}</span>
            {error ? (
              <Button type="button" variant="secondary" className="w-full sm:w-auto" onClick={onRetry}>
                Try again
              </Button>
            ) : null}
            <Link href="/profile" className={cn(buttonVariants(), "w-full sm:w-auto")}>
              Open profile
            </Link>
          </div>
        </GlassPanel>
      ) : (
        <GlassPanel className="p-6">
          <div className="flex items-center gap-4" role="status" aria-live="polite" aria-busy="true">
            <span className="h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-primary/30 border-t-primary" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">Loading your profile...</p>
          </div>
        </GlassPanel>
      )}
    </ModuleShell>
  );
}

function ResumeStudio({
  studio,
  profile,
}: {
  studio: ReturnType<typeof useResumeStudio>;
  profile: Profile;
}) {
  const blocked = studio.generateDisabled && !studio.loading;
  const previewRef = useRef<HTMLDivElement>(null);

  return (
    <ModuleShell title="Resume Lab" description="Choose what to include, match it to a job, then download the PDF.">
      <StylePickerDialog
        open={studio.isStyleModalOpen}
        style={studio.style}
        restoreFocusRef={studio.generateButtonRef}
        onClose={studio.closeStyleModal}
        onChoose={studio.setStyle}
        onGenerate={() => {
          studio.confirmStyle();
          // Generate is disabled while it works, so focus moves to where the result will appear.
          setTimeout(() => previewRef.current?.focus(), 0);
        }}
      />

      <HandoffNote {...studio.handoff} />
      <nav
        aria-label="Resume studio sections"
        className="sticky top-16 z-30 -mx-1 flex snap-x gap-2 overflow-x-auto rounded-2xl border border-border bg-[hsl(var(--surface-1))] p-2 shadow-elevated xl:hidden"
      >
        {SECTION_LINKS.map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className="inline-flex min-h-11 shrink-0 snap-start items-center rounded-xl border border-border/70 bg-[hsl(var(--surface-2))] px-3 text-xs font-medium text-muted-foreground"
          >
            {label}
          </a>
        ))}
      </nav>

      {studio.error ? <Problem message={studio.error} onRetry={studio.retryGenerate} /> : null}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        <div className="min-w-0 space-y-6">
          <GlassPanel id="include" className="scroll-mt-36 p-4 sm:p-8">
            <SectionHeading
              title="What to include"
              description="Edit the skills for this application, then choose the experiences and projects that should be considered."
              action={
                <Badge variant={studio.limitReached ? "destructive" : "secondary"} className="whitespace-normal">
                  {studio.aiCoachingEnabled
                    ? "Chosen for you"
                    : `${studio.totalSelected}/${MAX_RESUME_ITEMS} selected`}
                </Badge>
              }
            />
            <div className="mt-6 space-y-2">
              <Label htmlFor="resume-skills">Skills</Label>
              <p className="text-sm text-muted-foreground">Add the skills most relevant to this application.</p>
              <Textarea
                id="resume-skills"
                className="min-h-28 resize-y"
                placeholder="e.g., JavaScript, React, Node.js, Python, SQL"
                value={studio.skills}
                onChange={(event) => studio.setSkills(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">Separate skills with commas. Keep the list concise and relevant.</p>
            </div>
            <Separator className="my-6" />
            <div id="resume-items" className="grid gap-6 lg:grid-cols-2">
              <SelectionList
                title="Experiences"
                emptyLabel="No experiences yet. Add them on your profile."
                emptyAction={<Link href="/profile" className="button-secondary min-h-11">Open profile</Link>}
                disabled={studio.aiCoachingEnabled}
                selected={studio.selectedExperiences}
                onToggle={studio.toggleExperience}
                items={(profile.experiences ?? []).map((experience, index) => ({
                  index,
                  title: [experience.role, experience.companyName].filter(Boolean).join(", "),
                  summary: experience.summary,
                }))}
              />
              <SelectionList
                title="Projects"
                emptyLabel="No projects yet. Add them on your profile."
                emptyAction={<Link href="/profile" className="button-secondary min-h-11">Open profile</Link>}
                disabled={studio.aiCoachingEnabled}
                selected={studio.selectedProjects}
                onToggle={studio.toggleProject}
                items={(profile.projects ?? []).map((project, index) => ({
                  index,
                  title: project.name || "Untitled Project",
                  summary: project.summary,
                }))}
              />
            </div>
            {studio.limitReached ? (
              <p className="mt-4 text-sm text-destructive" role="alert">
                You can include at most {MAX_RESUME_ITEMS} items. Please deselect some.
              </p>
            ) : null}
          </GlassPanel>

          <GlassPanel id="tailor" className="scroll-mt-36 p-4 sm:p-8">
            <SectionHeading
              title="Tailor to a job"
              description="Paste a job description to have the closest parts of your history chosen and reworded for it."
            />
            <div className="mt-6">
              <AICoachingInput
                enabled={studio.aiCoachingEnabled}
                jobDescription={studio.jobDescription}
                disabled={studio.loading}
                error={studio.aiCoachingInputError}
                onEnabledChange={studio.setAiCoachingEnabled}
                onJobDescriptionChange={studio.setJobDescription}
              />
            </div>
            {studio.aiCoachingEnabled ? (
              <div className="surface-subtle mt-4 rounded-2xl p-4 text-sm text-foreground">
                Every experience and project in your profile is compared with the job. The closest matches are kept and
                reworded for it, using only what you wrote.
              </div>
            ) : null}
          </GlassPanel>

          <GlassPanel id="look" className="scroll-mt-36 p-4 sm:p-8">
            <SectionHeading title="Look and wording" description="Set the text size and colour, and rewrite any item you want to say better." />
            <LookAndWording
              profile={profile}
              look={studio.look}
              setLook={studio.setLook}
              tailoring={studio.aiCoachingEnabled}
              enhance={studio.enhance}
              setEnhance={studio.setEnhance}
              selectedExperiences={studio.selectedExperiences}
              selectedProjects={studio.selectedProjects}
              rewrites={studio.rewrites}
              setRewrite={studio.setRewrite}
            />
          </GlassPanel>
        </div>

        <div
          id="preview"
          ref={previewRef}
          tabIndex={-1}
          className="min-w-0 scroll-mt-36 outline-none focus-visible:outline-none xl:sticky xl:top-6 xl:max-h-[calc(100vh-3rem)] xl:overflow-y-auto"
        >
          <GlassPanel className="p-4 sm:p-6">
            <SectionHeading
              title="Generate and preview"
              description="Pick a style, then check the PDF here before you download it."
            />
            <div className="mt-6 space-y-4">
              {studio.limitReached ? (
                <p className="text-sm text-destructive" role="alert">
                  You can include at most {MAX_RESUME_ITEMS} items across projects and experiences.
                </p>
              ) : null}
              <Button
                ref={studio.generateButtonRef}
                type="button"
                variant={blocked ? "secondary" : "default"}
                className="w-full"
                disabled={studio.generateDisabled}
                title={studio.aiCoachingInputError || undefined}
                onClick={studio.openStyleModal}
              >
                {studio.loading ? studio.loadingMessage : "Choose a style and generate"}
              </Button>
              {studio.nothingChosen ? <p className="text-sm text-muted-foreground" role="status">Choose at least one experience or project first.</p> : null}
              <ResumePreview
                name={profile.name}
                pdfUrl={studio.pdfUrl}
                loading={studio.loading}
                loadingMessage={studio.loadingMessage}
                onEdit={studio.resetPreview}
              />
              <p role="status" className="text-sm text-muted-foreground empty:hidden">{studio.pdfUrl ? studio.printedNote : ""}</p>
              <AtsCheck pdfUrl={studio.pdfUrl} jobText={studio.jobDescription} />
            </div>
          </GlassPanel>
        </div>
      </div>
    </ModuleShell>
  );
}

export default function ResumePage() {
  const studio = useResumeStudio();

  if (!studio.profile) {
    return (
      <ResumeGate
        missing={studio.profileMissing}
        error={studio.profileLoadError}
        onRetry={studio.retryProfile}
      />
    );
  }

  return <ResumeStudio studio={studio} profile={studio.profile} />;
}
