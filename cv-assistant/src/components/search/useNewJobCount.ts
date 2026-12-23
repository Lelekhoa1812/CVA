"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";

const SEEN = "cva:new-jobs-seen";
export const announceSeen = () => window.dispatchEvent(new Event(SEEN));

/** New jobs from alerts. Asked when the app opens, when the person returns to the tab and after they looked at them. */
export function useNewJobCount(signedIn: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!signedIn) return setCount(0);
    const controller = new AbortController();
    const load = () => {
      if (document.visibilityState !== "visible") return;
      // The badge is an extra: without an answer the menu simply shows no number.
      api<{ count: number }>("/api/searches/alerts", { signal: controller.signal }).then((data) => setCount(data.count), () => undefined);
    };
    load();
    window.addEventListener(SEEN, load);
    document.addEventListener("visibilitychange", load);
    return () => {
      controller.abort();
      window.removeEventListener(SEEN, load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [signedIn]);
  return count;
}
