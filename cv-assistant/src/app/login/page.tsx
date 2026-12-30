"use client";
import Link from 'next/link';
import { useEffect, useState } from 'react';
import Icon from "@/components/app/Icon";
import { buildApiUrl } from "@/lib/api";
import { claimDrafts } from "@/lib/drafts";

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isRegister, setIsRegister] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // The server's username messages (too short, too long, characters, taken) all name the username.
  const usernameInvalid = isRegister && error !== null && /username/i.test(error);

  const [ended, setEnded] = useState(false);
  useEffect(() => setEnded(new URLSearchParams(window.location.search).has('ended')), []);

  // The stored name, as the server returns it, so the drafts belong to the account whatever case was typed.
  function redirectToAuthenticatedApp(storedName: string) {
    claimDrafts(storedName);
    // Back to the page that asked for a sign-in, but only a page of this app.
    const next = new URL(new URLSearchParams(window.location.search).get('next') || buildApiUrl('/'), window.location.origin);
    // A job sent by the bookmark travels after the "#", which the redirect to sign in carries along.
    const kept = next.pathname.endsWith('/jobs/save') ? window.location.hash : '';
    const back = next.origin === window.location.origin && !next.pathname.endsWith('/login') ? next.pathname + next.search + kept : buildApiUrl('/');
    // Root Cause vs Logic:
    // The login request sets the auth cookie asynchronously in the browser, so an immediate
    // client-side router transition can sometimes reuse stale auth state and strand the user
    // on `/login`. A full document navigation waits for the browser's cookie jar and reloads
    // protected routes against the fresh session without requiring a manual refresh.
    window.location.replace(back);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // The button stays focusable while waiting, so a second press is ignored here.
    if (loading) return;
    setError(null);
    setLoading(true);
    
    const endpoint = buildApiUrl(isRegister ? '/api/auth/register' : '/api/auth/login');
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ username, password }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(
          res.status === 429
            ? 'Too many attempts. Please wait a few minutes and try again.'
            : res.status >= 500
              ? (isRegister ? 'Could not create the account. Please try again.' : 'Sign-in failed. Please try again.')
              : res.status === 401
              ? 'Check the username and password, then try again.'
              : data.error || 'Sign-in failed. Please try again.'
        );
        setSuggestions(data.suggestions || []);
        return;
      }

      const data = (await res.json().catch(() => ({}))) as { username?: string };
      redirectToAuthenticatedApp(data.username || username);
    } catch {
      // A dropped connection used to leave the button on "Signing in…" forever.
      setError('Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-sm flex-col justify-center px-4 py-10">
      <span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-full bg-primary text-primary-foreground"><Icon name="resume" className="h-5 w-5" /></span>
      <h1 className="mt-5 font-display text-[1.75rem] leading-tight">{isRegister ? "Create your account" : "Sign in to CV Assistant"}</h1>
      <p className="mb-8 mt-2 text-sm leading-6 text-muted-foreground">Find jobs, tailor your resume and letters, and keep track of every application.</p>
      {ended ? <p role="status" className="-mt-4 mb-6 rounded-2xl bg-muted px-4 py-3 text-sm leading-6">Your session has ended. Sign in to go back to where you were.</p> : null}
            <form onSubmit={handleSubmit} className="space-y-6">
            {error && (
              <div role="alert" className="rounded-2xl border border-[hsl(var(--danger)/0.5)] bg-[hsl(var(--surface-2))] p-4">
                <p className="mb-2 flex items-center text-sm text-[hsl(var(--danger))]">
                  <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  {error}
                </p>
                <button type="submit" className="button-secondary mt-3 min-h-11" aria-disabled={loading}>Try again</button>
                {suggestions.length > 0 && (
                  <div className="mt-3">
                    <p className="text-muted-foreground mb-2 text-xs">Try one of these alternatives:</p>
                    <div className="flex flex-wrap gap-2">
                      {suggestions.map((suggestion, index) => (
                        <button
                          key={index}
                          type="button"
                          onClick={() => setUsername(suggestion)}
                          className="inline-flex min-h-11 items-center rounded-xl border border-border/80 bg-[hsl(var(--surface-2))] px-3 text-xs text-foreground hover:border-primary/35 hover:text-primary"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="login-username" className="text-foreground text-sm font-medium">Username</label>
              <div className="relative">
                <svg className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
                <input 
                  id="login-username"
                  name="username"
                  autoComplete="username"
                  maxLength={64}
                  value={username} 
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (error) {
                      setError(null);
                      setSuggestions([]);
                    }
                  }} 
                  className="input-premium pl-10 pr-4"
                  placeholder="Enter your username"
                  required
                  aria-invalid={usernameInvalid || undefined}
                  aria-describedby={isRegister ? 'login-username-help' : undefined}
                />
              </div>
              {isRegister ? <p id="login-username-help" className="text-xs leading-5 text-muted-foreground">3 to 20 characters: letters, numbers, hyphens and underscores.</p> : null}
            </div>

            <div className="space-y-2">
              <label htmlFor="login-password" className="text-foreground text-sm font-medium">Password</label>
              <div className="relative">
                <svg className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                </svg>
                <input 
                  id="login-password"
                  name="password"
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  maxLength={200}
                  type={showPassword ? 'text' : 'password'}
                  value={password} 
                  onChange={(e) => setPassword(e.target.value)} 
                  className="input-premium pl-10 pr-12" 
                  placeholder="Enter your password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(s => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1 top-1/2 inline-flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors duration-200"
                >
                  {showPassword ? (
                    // Eye-off icon
                    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M3.53 2.47a.75.75 0 1 0-1.06 1.06l2.26 2.26C3.56 7.08 2.39 8.68 1.6 10.5a.75.75 0 0 0 0 .6C3.35 14.7 7.33 18 12 18c1.86 0 3.6-.47 5.14-1.28l3.33 3.33a.75.75 0 0 0 1.06-1.06l-18-18ZM12 16.5c-3.9 0-7.26-2.7-8.9-5.7.66-1.28 1.68-2.54 2.93-3.55l2.2 2.2A4.5 4.5 0 0 0 12 16.5Zm0-9a4.5 4.5 0 0 1 4.5 4.5c0 .37-.05.73-.14 1.07l2.3 2.3c1.07-.86 1.99-1.9 2.64-3.07a.75.75 0 0 0 0-.6C20.65 7.3 16.67 4 12 4c-1.02 0-1.99.14-2.9.4l1.64 1.64c.41-.09.84-.14 1.26-.14Z" />
                    </svg>
                  ) : (
                    // Eye icon
                    <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 5c-4.67 0-8.65 3.3-10.4 7.1a.75.75 0 0 0 0 .6C3.35 16.7 7.33 20 12 20s8.65-3.3 10.4-7.1a.75.75 0 0 0 0-.6C20.67 8.3 16.69 5 12 5Zm0 12.5c-3.9 0-7.26-2.7-8.9-5.7 1.64-3 5-5.7 8.9-5.7s7.26 2.7 8.9 5.7c-1.64 3-5 5.7-8.9 5.7Zm0-9a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5Z" />
                    </svg>
                  )}
                </button>
              </div>
              {!isRegister ? (
                <div className="flex justify-end">
                  <Link href="/forgot-password" className="inline-flex min-h-11 items-center text-sm text-primary hover:text-primary/80 transition-colors duration-200">Forgot password?</Link>
                </div>
              ) : null}
            </div>

            <button
              type="submit"
              aria-disabled={loading}
              className="button-primary w-full"
            >
              {loading ? (
                <div className="flex items-center justify-center">
                  <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-[hsl(var(--primary-foreground))]" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  {isRegister ? 'Creating account…' : 'Signing in…'}
                </div>
              ) : (
                isRegister ? 'Create account' : 'Sign in'
              )}
            </button>

            <div className="text-center">
              <button 
                type="button" 
                onClick={() => {
                  setIsRegister(v => !v);
                  setError(null);
                  setSuggestions([]);
                }} 
                className="inline-flex min-h-11 items-center text-sm text-primary hover:text-primary/80 transition-colors duration-200"
              >
                {isRegister ? 'Already have an account? Sign in' : "Don't have an account? Create one"}
              </button>
            </div>
            </form>
    </div>
  );
}
