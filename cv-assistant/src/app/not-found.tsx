import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page-shell">
      <div className="surface-subtle mx-auto max-w-lg space-y-3 rounded-3xl p-6 text-center">
        <h1 className="text-foreground font-display text-2xl">Page not found</h1>
        <p className="text-muted-foreground text-sm leading-6">That page does not exist or has moved.</p>
        <Link href="/profile" className="button-primary inline-flex min-h-11 items-center">Go to your profile</Link>
      </div>
    </div>
  );
}
