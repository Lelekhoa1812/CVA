"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { TrackedJob } from "./shared";

type Data = { jobs: TrackedJob[] };

/** Complete the traversal before showing counts or filters. */
export function useJobHistory(scope: "tracked" | "offers") {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError("");
    async function read() {
      const jobs = new Map<string, TrackedJob>();
      const cursors = new Set<string>();
      let cursor: string | null = null;
      do {
        const query = new URLSearchParams({ history: "1", scope });
        if (cursor) query.set("cursor", cursor);
        const page: { jobs: TrackedJob[]; nextCursor: string | null } = await api(`/api/jobs?${query}`, { signal: controller.signal });
        for (const job of page.jobs) jobs.set(job._id, job);
        cursor = page.nextCursor;
        if (cursor && cursors.has(cursor)) throw new Error("Could not finish loading your jobs. Please try again.");
        if (cursor) cursors.add(cursor);
      } while (cursor);
      return { jobs: [...jobs.values()] };
    }
    void read().then((result) => { if (!controller.signal.aborted) setData(result); }, (reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load jobs."); });
    return () => controller.abort();
  }, [scope, version]);
  const reload = useCallback(() => setVersion((current) => current + 1), []);
  return { data, setData, error, reload, loading: !data && !error };
}
