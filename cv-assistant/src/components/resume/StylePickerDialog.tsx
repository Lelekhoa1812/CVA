"use client";

import { useRef, type RefObject } from "react";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { STYLE_OPTIONS } from "@/components/resume/style-options";
import type { StyleId } from "@/components/resume/types";
import { cn } from "@/lib/utils";

type StylePickerDialogProps = {
  open: boolean;
  style: StyleId;
  restoreFocusRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  onChoose: (style: StyleId) => void;
  onGenerate: () => void;
};

export function StylePickerDialog({ open, style, restoreFocusRef, onClose, onChoose, onGenerate }: StylePickerDialogProps) {
  const group = useRef<HTMLDivElement>(null);
  const index = Math.max(0, STYLE_OPTIONS.findIndex((option) => option.id === style));
  const current = STYLE_OPTIONS[index];

  function move(step: number) {
    const next = STYLE_OPTIONS[(index + step + STYLE_OPTIONS.length) % STYLE_OPTIONS.length];
    onChoose(next.id);
    group.current?.querySelector<HTMLButtonElement>(`[data-style="${next.id}"]`)?.focus();
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }} restoreFocusRef={restoreFocusRef}>
      <DialogContent>
        <DialogClose aria-label="Close">
          <span aria-hidden="true" className="text-xl leading-none">×</span>
        </DialogClose>
        <DialogHeader>
          <DialogTitle>Choose a resume style</DialogTitle>
          <DialogDescription>The sample uses a made-up person. Your own details go in the same places.</DialogDescription>
        </DialogHeader>
        <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
          <div
            ref={group}
            role="radiogroup"
            aria-label="Resume style"
            className="flex flex-col gap-1"
            onKeyDown={(event) => {
              const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
              if (!step) return;
              event.preventDefault();
              move(step);
            }}
          >
            {STYLE_OPTIONS.map((option) => {
              const selected = option.id === current.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  data-style={option.id}
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => onChoose(option.id)}
                  className={cn("min-h-11 rounded-xl border px-3 py-2 text-left", selected ? "border-primary bg-[hsl(var(--surface-2))]" : "border-transparent hover:bg-muted")}
                >
                  <span className="block font-medium text-foreground">{option.label}</span>
                  <span className={cn("text-sm text-muted-foreground md:block", selected ? "block" : "hidden")}>{option.summary}</span>
                </button>
              );
            })}
          </div>
          <div className="h-[28vh] overflow-y-auto rounded-2xl border border-border bg-white md:h-[min(60vh,620px)]" tabIndex={0} role="group" aria-label={`${current.label} sample`}>
            <Image key={current.id} src={current.image} alt={`Sample resume in the ${current.label} style`} width={800} height={1132} unoptimized className="h-auto w-full" />
          </div>
        </div>
        <DialogFooter className="mt-4">
          <Button type="button" variant="secondary" className="w-full sm:w-auto" onClick={onClose}>Cancel</Button>
          <Button type="button" className="w-full sm:w-auto" onClick={onGenerate}>Generate</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
