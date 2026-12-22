import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = { title: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string };

/** Every page opens the same way: what it is, one line on what it does, its main actions, then the work. */
export default function ModuleShell({ title, description, actions, children, className }: Props) {
  return (
    <div className={cn("page-shell", className)}>
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-balance break-words font-display text-[1.75rem] leading-tight text-foreground sm:text-[2rem]">{title}</h1>
          {description ? <p className="mt-1.5 max-w-[68ch] text-sm leading-6 text-muted-foreground sm:text-base">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      <div className="mt-6 space-y-6">{children}</div>
    </div>
  );
}
