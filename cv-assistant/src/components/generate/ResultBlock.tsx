import type { ReactNode } from "react";

export default function ResultBlock({
  loading,
  loadingLabel,
  text,
  warning,
  checks,
  emptyTitle,
  emptyDescription,
  actions,
  notice,
  maxHeightClass,
  onRestore,
  onCancel,
}: {
  loading: boolean;
  loadingLabel: string;
  text: string;
  warning?: string;
  /** Plain "Check these" findings from the rule-based check. They never block or change the text. */
  checks?: string[];
  emptyTitle: string;
  emptyDescription: string;
  actions?: ReactNode;
  notice?: string;
  maxHeightClass: string;
  /** Brings back the draft that was replaced or cleared. */
  onRestore?: () => void;
  onCancel?: () => void;
}) {
  const restore = onRestore ? <button type="button" onClick={onRestore} className="min-h-11 rounded-xl px-2 text-sm font-semibold text-primary underline-offset-4 hover:underline">Bring back the earlier draft</button> : null;
  return (
    <div className="result-well min-w-0 p-4">
      {loading ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center text-sm leading-6">
          <p role="status" className="text-muted-foreground">{loadingLabel}</p>
          {onCancel ? <button type="button" onClick={onCancel} className="button-secondary">Cancel</button> : null}
        </div>
      ) : text ? (
        <div className="min-w-0 space-y-4">
          <p className="text-muted-foreground text-xs leading-6">Review the draft and check every claim before sending it.</p>
          {warning ? (
            <p
              role="status"
              className="break-words rounded-2xl border border-[hsl(var(--warning)/0.5)] bg-[hsl(var(--surface-2))] p-3 text-sm leading-6 text-foreground"
            >
              {warning}
            </p>
          ) : null}
          {checks?.length ? (
            <div
              role="status"
              className="break-words rounded-2xl border border-[hsl(var(--warning)/0.5)] bg-[hsl(var(--surface-2))] p-3 text-sm leading-6 text-foreground"
            >
              <p className="font-medium">Check these:</p>
              <ul className="list-disc space-y-1 pl-5">
                {checks.map((item) => (
                  <li key={item}>{item}.</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className={`text-foreground max-w-3xl overflow-auto whitespace-pre-wrap break-words text-sm leading-8 ${maxHeightClass}`}>
            {text}
          </div>
          {actions ? (
            <div role="group" aria-label="Draft actions" className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {actions}
            </div>
          ) : null}
          {restore}
          {notice ? <p className="text-muted-foreground text-sm leading-6">{notice}</p> : null}
        </div>
      ) : (
        <div className="space-y-2 py-6 text-center sm:py-8">
          <p className="text-foreground font-medium">{emptyTitle}</p>
          <p className="text-muted-foreground text-sm leading-6">{emptyDescription}</p>
          {restore}
          {notice ? <p className="text-muted-foreground text-sm leading-6">{notice}</p> : null}
        </div>
      )}
    </div>
  );
}
