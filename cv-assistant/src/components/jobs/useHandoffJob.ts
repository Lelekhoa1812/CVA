"use client";
import { useCallback, useEffect, useState } from "react";
import { api, messageOf } from "@/lib/client";

export type HandoffJob = { id: string; title: string; company: string; description: string };
/** The job another page passed on with ?job=<id>, with its full advert, so nobody pastes it twice. */
export function useHandoffJob() {
  const [job, setJob] = useState<HandoffJob | null>(null);
  const [state, setState] = useState<{ loading: boolean; error: string }>({ loading: false, error: "" });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("job");
    if (!id) return;
    const controller = new AbortController();
    setState({ loading: true, error: "" });
    api<{ job: { _id: string; title: string; company: string; canonicalJobDescription?: string; snippet?: string } }>(`/api/jobs/${encodeURIComponent(id)}?full=1`, { signal: controller.signal }).then(
      ({ job: found }) => {
        setJob({ id: found._id, title: found.title, company: found.company, description: found.canonicalJobDescription || found.snippet || "" });
        setState({ loading: false, error: "" });
      },
      (reason) => { if (!controller.signal.aborted) setState({ loading: false, error: messageOf(reason) }); },
    );
    return () => controller.abort();
  }, [attempt]);
  return { job, ...state, reload };
}
