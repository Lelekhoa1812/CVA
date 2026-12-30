"use client";
import Link from "next/link";
import { useState } from "react";
import Icon from "@/components/app/Icon";
import { buildApiUrl } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [username, setUsername] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Set once the server has answered. The answer is the same for every username, so it says only what was asked for.
  const [answer, setAnswer] = useState<{ mailConfigured: boolean } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // The button stays focusable while waiting, so a second press is ignored here.
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(buildApiUrl('/api/auth/forgot'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ username }),
      });
      const data = await res.json().catch(() => ({})) as { mailConfigured?: boolean; error?: string };
      if (!res.ok) {
        setError(
          res.status === 429
            ? 'Too many requests. Please wait a while and try again.'
            : res.status >= 500
              ? 'Could not send the request. Please try again.'
              : data.error || 'Could not send the request. Please try again.'
        );
        return;
      }
      setAnswer({ mailConfigured: data.mailConfigured !== false });
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center px-4 py-10">
      <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-full bg-primary text-primary-foreground"><Icon name="resume" className="h-5 w-5" /></span>
      <h1 className="mt-5 font-display text-[1.75rem] leading-tight">Forgotten your password?</h1>
      <p className="mb-8 mt-2 text-sm leading-6 text-muted-foreground">Enter your username. If an email address is saved on your account, we will send a link to choose a new password.</p>

      {answer ? (
        <div className="space-y-6">
          <p role="status" className="rounded-2xl bg-muted px-4 py-3 text-sm leading-6">
            If an account matches that username and has an email address, we have sent a link to reset its password. The link expires in 30 minutes. Check your spam folder if it does not arrive within a few minutes.
          </p>
          {!answer.mailConfigured ? (
            <p className="rounded-2xl border border-border/80 px-4 py-3 text-sm leading-6">
              Reset by email may not be available on this site at the moment. Contact the person who runs CV Assistant for help.
            </p>
          ) : null}
          <p className="text-center">
            <Link href="/login" className="inline-flex min-h-11 items-center text-sm text-primary hover:text-primary/80 transition-colors duration-200">Back to sign in</Link>
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6" noValidate={false}>
          {error && (
            <div role="alert" className="rounded-2xl border border-[hsl(var(--danger)/0.5)] bg-[hsl(var(--surface-2))] p-4">
              <p className="flex items-center text-sm text-[hsl(var(--danger))]">
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                {error}
              </p>
            </div>
          )}

          <div className="space-y-2">
            <label htmlFor="forgot-username" className="text-foreground text-sm font-medium">Username</label>
            <div className="relative">
              <svg className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
              <input
                id="forgot-username"
                name="username"
                autoComplete="username"
                maxLength={64}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (error) setError(null);
                }}
                className="input-premium pl-10 pr-4"
                placeholder="Enter your username"
                required
                aria-invalid={error ? true : undefined}
              />
            </div>
          </div>

          <button type="submit" aria-disabled={loading} className="button-primary w-full">
            {loading ? 'Sending…' : 'Send reset link'}
          </button>

          <div className="text-center">
            <Link href="/login" className="inline-flex min-h-11 items-center text-sm text-primary hover:text-primary/80 transition-colors duration-200">Back to sign in</Link>
          </div>
        </form>
      )}
    </div>
  );
}
