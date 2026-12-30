"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Icon from "@/components/app/Icon";
import { buildApiUrl } from "@/lib/api";

export default function ResetPasswordPage() {
  // The token travels in the URL fragment, which the browser never sends to the server or writes to logs.
  const [token, setToken] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const found = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token');
    // Take the token out of the address bar straight away, so it is not left on screen or in the history.
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    setToken(found && found.length > 0 ? found : null);
    setChecked(true);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || !token) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(buildApiUrl('/api/auth/reset'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ token, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { error?: string };
        setError(
          res.status === 429
            ? 'Too many attempts. Please wait a few minutes and try again.'
            : res.status >= 500
              ? 'Could not reset the password. Please try again.'
              : data.error || 'Could not reset the password. Please try again.'
        );
        return;
      }
      setDone(true);
      setPassword('');
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center px-4 py-10">
      <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-full bg-primary text-primary-foreground"><Icon name="resume" className="h-5 w-5" /></span>
      <h1 className="mt-5 font-display text-[1.75rem] leading-tight">Choose a new password</h1>

      {!checked ? null : done ? (
        <div className="mt-8 space-y-6">
          <p role="status" className="rounded-2xl bg-muted px-4 py-3 text-sm leading-6">
            Your password has been changed, and you have been signed out on every device. Sign in with your new password.
          </p>
          <p className="text-center">
            <Link href="/login" className="button-primary inline-flex min-h-11 w-full items-center justify-center">Sign in</Link>
          </p>
        </div>
      ) : !token ? (
        <div className="mt-8 space-y-6">
          <p role="alert" className="rounded-2xl border border-[hsl(var(--danger)/0.5)] bg-[hsl(var(--surface-2))] p-4 text-sm leading-6 text-[hsl(var(--danger))]">
            This reset link is incomplete. Copy the whole link from the email, or ask for a new one.
          </p>
          <p className="text-center">
            <Link href="/forgot-password" className="inline-flex min-h-11 items-center text-sm text-primary hover:text-primary/80 transition-colors duration-200">Ask for a new reset link</Link>
          </p>
        </div>
      ) : (
        <>
          <p className="mb-8 mt-2 text-sm leading-6 text-muted-foreground">Choose a new password for your CV Assistant account. Reset links can be used once and expire after 30 minutes.</p>
          <form onSubmit={handleSubmit} className="space-y-6">
            {error && (
              <div role="alert" className="rounded-2xl border border-[hsl(var(--danger)/0.5)] bg-[hsl(var(--surface-2))] p-4">
                <p className="flex items-center text-sm text-[hsl(var(--danger))]">
                  <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  {error}
                </p>
                {error.includes('expired') || error.includes('already been used') ? (
                  <p className="mt-3 text-sm">
                    <Link href="/forgot-password" className="text-primary hover:text-primary/80">Ask for a new reset link</Link>
                  </p>
                ) : null}
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="reset-password" className="text-foreground text-sm font-medium">New password</label>
              <div className="relative">
                <svg className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                <input
                  id="reset-password"
                  name="password"
                  autoComplete="new-password"
                  maxLength={200}
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  className="input-premium pl-10 pr-12"
                  placeholder="Enter a new password"
                  required
                  aria-invalid={error ? true : undefined}
                  aria-describedby="reset-password-help"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1 top-1/2 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors duration-200"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
              <p id="reset-password-help" className="text-xs leading-5 text-muted-foreground">At least 8 characters, and no more than 72 bytes.</p>
            </div>

            <button type="submit" aria-disabled={loading} className="button-primary w-full">
              {loading ? 'Saving…' : 'Save new password'}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
