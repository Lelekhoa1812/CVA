"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { buildApiUrl } from "@/lib/api";
import { claimDrafts, draftOwner, rememberOwner } from "@/lib/drafts";
import { rawFetch, setRawFetch } from "@/lib/session-fetch";
import { isSignedOutPage } from "@/lib/signed-out-pages";

// Motivation vs Logic:
// Motivation: the middleware only checks that a sign-in cookie exists, so an ended session loaded the page and then every request failed. Sending the
// person to the sign-in page at that moment lost whatever they had typed.
// Logic: wrap window.fetch once. A page that cannot load its own data goes to sign-in and comes back. Any later 401 opens a sign-in box over the page,
// so the work underneath stays as it was.
export default function AuthFetchGuard() {
  const pathname = usePathname() || "/";
  const opened = useRef(0);
  const [ended, setEnded] = useState(false);
  useEffect(() => { opened.current = Date.now(); setEnded(false); }, [pathname]);

  useEffect(() => {
    const original = window.fetch;
    setRawFetch(original);
    const apiPrefix = buildApiUrl("/api/");
    const authPrefix = buildApiUrl("/api/auth/");
    let leaving = false;
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const response = await original.apply(window, args);
      try {
        const input = args[0];
        const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const path = new URL(raw, window.location.origin).pathname;
        const method = (args[1]?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
        if (response.status !== 401 || leaving || !path.startsWith(apiPrefix) || path.startsWith(authPrefix) || isSignedOutPage(window.location.pathname)) return response;
        if (method === "GET" && Date.now() - opened.current < 5_000) {
          leaving = true;
          window.location.replace(`${buildApiUrl("/login")}?${new URLSearchParams({ ended: "1", next: window.location.pathname + window.location.search })}`);
        } else setEnded(true);
      } catch {
        // A URL that cannot be parsed is left to the caller.
      }
      return response;
    };
    return () => { window.fetch = original; setRawFetch(null); };
  }, []);

  // Someone who signed in before drafts had an owner: record whose they are, so a sign-in by anyone else clears them.
  useEffect(() => {
    if (isSignedOutPage(pathname) || draftOwner()) return;
    rawFetch(buildApiUrl("/api/account")).then((response) => (response.ok ? response.json() : null)).then((data: { username?: string } | null) => { if (data?.username) rememberOwner(data.username); }).catch(() => undefined);
  }, [pathname]);

  return <SignInAgain open={ended} onDone={() => setEnded(false)} />;
}

function SignInAgain({ open, onDone }: { open: boolean; onDone: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setUsername(draftOwner() || ""); setPassword(""); setError(""); } }, [open]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await rawFetch(buildApiUrl("/api/auth/login"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(response.status === 429 ? "Too many attempts. Wait a few minutes and try again." : data.error || "Sign-in failed. Please try again.");
        return;
      }
      // Someone else must never see what is on this page. The name the server stored decides whose drafts these are.
      const data = (await response.json().catch(() => ({}))) as { username?: string };
      if (claimDrafts(data.username || username)) onDone();
      else window.location.replace(buildApiUrl("/"));
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onDone(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader className="pr-0">
          <DialogTitle>Your session has ended</DialogTitle>
          <DialogDescription>Sign in to carry on. What you typed is still on this page. Then press the button again.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error ? <p role="alert" className="text-sm text-[hsl(var(--danger))]">{error}</p> : null}
          <label className="field"><span>Username</span><input required autoComplete="username" maxLength={64} className="input-premium" value={username} onChange={(event) => setUsername(event.target.value)} /></label>
          <label className="field"><span>Password</span><input required type="password" autoComplete="current-password" maxLength={200} className="input-premium" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <div className="flex justify-end gap-2"><button type="button" className="button-secondary" onClick={onDone}>Not now</button><button className="button-primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
