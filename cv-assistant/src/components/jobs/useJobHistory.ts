"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { TrackedJob } from "./shared";

type Data = { jobs: TrackedJob[] };

/** Show received jobs while later pages load. Counts are complete only after the final page. */
export function useJobHistory(scope: "tracked" | "offers") {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [stale, setStale] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setLoading(true);
    setStale(version > 0);
    const jobs = new Map<string, TrackedJob>();
    let receivedPage = false;
    const ordered = () => [...jobs.values()].sort((a, b) =>
      (b.track?.updatedAt || "").localeCompare(a.track?.updatedAt || "") || b._id.localeCompare(a._id));

    async function read() {
      const cursors = new Set<string>();
      let cursor: string | null = null;
      do {
        const query = new URLSearchParams({ history: "1", scope });
        if (cursor) query.set("cursor", cursor);
        const page: { jobs: TrackedJob[]; nextCursor: string | null } = await api(`/api/jobs?${query}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        receivedPage = true;
        for (const job of page.jobs) jobs.set(job._id, job);
        if (version === 0 || page.nextCursor === null) {
          setData({ jobs: ordered() });
          setStale(false);
        }
        cursor = page.nextCursor;
        if (cursor && cursors.has(cursor)) throw new Error("Could not finish loading your jobs. Please try again.");
        if (cursor) cursors.add(cursor);
      } while (cursor);
    }

    void read().catch((reason) => {
      if (!controller.signal.aborted) {
        if (receivedPage) {
          setData({ jobs: ordered() });
          setStale(false);
        }
        setError(reason instanceof Error ? reason.message : "Could not load jobs. Try again.");
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [scope, version]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);
  return { data, setData, error, reload, loading, stale, complete: Boolean(data) && !loading && !error };
}
