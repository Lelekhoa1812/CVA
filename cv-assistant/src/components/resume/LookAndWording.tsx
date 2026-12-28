"use client";

import { useEffect, useRef, useState } from "react";
import { controlClassName } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, messageOf } from "@/lib/client";
import type { AccentColor, Look, Profile, TextSize } from "@/components/resume/types";
import { cn } from "@/lib/utils";

const SIZES: Array<{ value: TextSize; label: string }> = [
  { value: "auto", label: "Automatic: as large as fits" },
  { value: "large", label: "Large: may use a second page" },
  { value: "small", label: "Small: stays at the readable size" },
];

/** The swatches are the colours the PDF is printed in. */
const ACCENTS: Array<{ value: AccentColor; label: string; swatch: string }> = [
  { value: "black", label: "Black", swatch: "#0a0a0a" },
  { value: "dark-blue", label: "Blue", swatch: "#0f2954" },
  { value: "dark-gray", label: "Grey", swatch: "#292929" },
  { value: "dark-green", label: "Green", swatch: "#0d4224" },
  { value: "crimson", label: "Crimson", swatch: "#7a0f1a" },
];

const LENGTHS = [
  { value: "preserve", label: "About the same length" },
  { value: "concise", label: "Shorter" },
  { value: "enhance", label: "Longer, with more detail" },
];

type Item = { key: string; type: "experience" | "project"; name: string; source: string };

function chosenItems(profile: Profile, experiences: number[], projects: number[]): Item[] {
  return [
    ...experiences.flatMap((index) => { const one = profile.experiences?.[index]; return one ? [{ key: `experience-${index}`, type: "experience" as const, name: [one.role, one.companyName].filter(Boolean).join(", "), source: one.description || one.summary || "" }] : []; }),
    ...projects.flatMap((index) => { const one = profile.projects?.[index]; return one ? [{ key: `project-${index}`, type: "project" as const, name: one.name || "Untitled project", source: one.description || one.summary || "" }] : []; }),
  ].filter((item) => item.source.trim());
}

function ItemRewrite({ item, rewrite, onChange }: { item: Item; rewrite?: string; onChange: (text: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [length, setLength] = useState("preserve");
  const [focus, setFocus] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  async function write() {
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setNote("");
    try {
      const { enhancedContent, changed } = await api<{ enhancedContent: string; changed: boolean }>("/api/resume/enhance-targeted", {
        method: "POST",
        body: { itemType: item.type, itemName: item.name, originalContent: item.source, userPreferences: { format: length, modifications: focus } },
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (changed) onChange(enhancedContent);
      else setNote("Your own words were kept: the rewrite added something you never said.");
    } catch (error) {
      if (!controller.signal.aborted) setNote(messageOf(error));
    } finally {
      if (running.current === controller) setBusy(false);
    }
  }

  function stop() {
    running.current?.abort();
    running.current = null;
    setBusy(false);
  }

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-sm font-medium text-foreground">{item.name}</p>
          <p className="text-xs text-muted-foreground">{rewrite ? "Rewritten for this resume" : "In your own words"}</p>
        </div>
        <Button type="button" size="sm" variant="ghost" className="min-h-11" aria-expanded={open} aria-label={`${open ? "Close" : "Rewrite"} ${item.name}`} onClick={() => setOpen(!open)}>{open ? "Close" : "Rewrite"}</Button>
      </div>
      {open ? (
        <div className="mt-3 space-y-3">
          <div className="space-y-1">
            <Label htmlFor={`${item.key}-length`} className="block">Length</Label>
            <select id={`${item.key}-length`} className={cn("h-11 w-full px-3 sm:max-w-xs", controlClassName)} value={length} disabled={busy} onChange={(event) => setLength(event.target.value)}>
              {LENGTHS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${item.key}-focus`} className="block">What to bring out (optional)</Label>
            <Textarea id={`${item.key}-focus`} rows={2} maxLength={1000} className="min-h-16" placeholder="e.g. leading the team, or the move to the cloud" value={focus} disabled={busy} onChange={(event) => setFocus(event.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            {busy ? <Button type="button" variant="secondary" onClick={stop}>Stop</Button> : <Button type="button" variant="secondary" onClick={() => void write()}>{rewrite ? "Rewrite again" : "Rewrite"}</Button>}
            {rewrite && !busy ? <Button type="button" variant="ghost" onClick={() => onChange(null)}>Use my own words</Button> : null}
          </div>
          <div role="status" className="text-sm text-muted-foreground">{busy ? "Rewriting. This usually takes 10 to 40 seconds." : note}</div>
          {!busy && note && !note.startsWith("Your own words were kept") ? <button type="button" className="button-secondary min-h-11" onClick={() => void write()}>Try again</button> : null}
          {rewrite ? <p className="whitespace-pre-line break-words border-t border-border pt-3 text-sm text-foreground">{rewrite}</p> : null}
        </div>
      ) : null}
    </li>
  );
}

type Props = {
  profile: Profile;
  look: Look;
  setLook: (look: Look) => void;
  tailoring: boolean;
  enhance: boolean;
  setEnhance: (value: boolean) => void;
  selectedExperiences: number[];
  selectedProjects: number[];
  rewrites: Record<string, string>;
  setRewrite: (key: string, text: string | null) => void;
};

export function LookAndWording({ profile, look, setLook, tailoring, enhance, setEnhance, selectedExperiences, selectedProjects, rewrites, setRewrite }: Props) {
  const accents = useRef<HTMLDivElement>(null);
  const items = chosenItems(profile, selectedExperiences, selectedProjects);

  function moveAccent(delta: number) {
    const current = ACCENTS.findIndex((option) => option.value === look.accentColor);
    const next = ACCENTS[(current + delta + ACCENTS.length) % ACCENTS.length];
    setLook({ ...look, accentColor: next.value });
    accents.current?.querySelector<HTMLButtonElement>(`[data-accent="${next.value}"]`)?.focus();
  }

  return (
    <div className="mt-6 space-y-6">
      <div className="space-y-1">
        <Label htmlFor="resume-text-size" className="block">Text size</Label>
        <select id="resume-text-size" className={cn("h-11 w-full px-3 sm:max-w-xs", controlClassName)} value={look.textSize} onChange={(event) => setLook({ ...look, textSize: event.target.value as TextSize })}>
          {SIZES.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>

      <div className="space-y-2">
        <p id="accent-label" className="text-sm font-medium text-foreground">Colour</p>
        <div
          ref={accents}
          role="radiogroup"
          aria-labelledby="accent-label"
          className="flex flex-wrap gap-2"
          onKeyDown={(event) => {
            const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
            if (!step) return;
            event.preventDefault();
            moveAccent(step);
          }}
        >
          {ACCENTS.map((option) => {
            const selected = look.accentColor === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                data-accent={option.value}
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setLook({ ...look, accentColor: option.value })}
                className={cn("inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm text-foreground", selected ? "border-primary bg-[hsl(var(--surface-2))]" : "border-border hover:bg-muted")}
              >
                <span aria-hidden="true" className="h-4 w-4 rounded-full border border-border" style={{ backgroundColor: option.swatch }} />
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {tailoring ? (
        <p className="text-sm text-muted-foreground">Tailoring already rewrites each item for the job. Turn it off above to rewrite items yourself.</p>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <Switch id="enhance" checked={enhance} onCheckedChange={setEnhance} aria-describedby="enhance-help" />
            <div>
              <Label htmlFor="enhance">Tighten all the wording with AI</Label>
              <p id="enhance-help" className="mt-1 text-sm text-muted-foreground">Rewrites the skills and every item you chose when you generate. It takes longer.</p>
            </div>
          </div>
          <div>
            <h3 className="text-sm font-medium text-foreground">Rewrite one item</h3>
            {items.length ? (
              <ul className="mt-1 divide-y divide-border">
                {items.map((item) => <ItemRewrite key={item.key} item={item} rewrite={rewrites[item.key]} onChange={(text) => setRewrite(item.key, text)} />)}
              </ul>
            ) : (
              <div className="mt-1 space-y-3">
                <p className="text-sm text-muted-foreground">Choose an experience or project above first.</p>
                <a href="#resume-items" className="button-secondary inline-flex min-h-11">Choose an item</a>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
