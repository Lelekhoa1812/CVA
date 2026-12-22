"use client";
import { useEffect, useRef } from "react";
import { rawFetch } from "@/lib/session-fetch";
import { buildApiUrl } from "@/lib/api";

const QUESTION = "You have changes that are not saved. Leave this page and lose them?";

/** Asks before unsaved work is lost, whether the person closes the tab or follows a link inside the app. */
export function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    const follow = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.hasAttribute("download") || link.origin !== window.location.origin || link.pathname === window.location.pathname) return;
      if (window.confirm(QUESTION)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", follow, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", follow, true);
    };
  }, [dirty]);
}

/** Saves a note a moment after typing stops, and at once when the person leaves the page by any route. */
export function useAutosave(value: string, saved: string, save: (value: string) => void, last: { path: string; body: (value: string) => unknown }) {
  const now = useRef({ value, saved, save, last });
  now.current = { value, saved, save, last };
  useEffect(() => {
    if (value === saved) return;
    const timer = window.setTimeout(() => now.current.save(value), 1_200);
    return () => window.clearTimeout(timer);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const flush = () => {
      const { value: text, saved: stored, last: request } = now.current;
      if (text === stored) return;
      now.current.saved = text;
      void rawFetch(buildApiUrl(request.path), { method: "PATCH", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(request.body(text)) }).catch(() => undefined);
    };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, []);
}
