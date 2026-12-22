"use client";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="page-shell">
      <div role="alert" className="surface-subtle mx-auto max-w-lg space-y-3 rounded-3xl p-6 text-center">
        <h1 className="text-foreground font-semibold text-lg">Something went wrong</h1>
        <p className="text-muted-foreground text-sm leading-6">Your saved profile and applications are safe. Try again, or reload the page.</p>
        {error.digest ? <p className="text-muted-foreground text-xs">Reference: {error.digest}</p> : null}
        <button type="button" className="button-primary min-h-11" onClick={reset}>Try again</button>
      </div>
    </div>
  );
}
