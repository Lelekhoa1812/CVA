"use client";
import { useCallback, useEffect, useState } from "react";
import { buildApiUrl } from "@/lib/api";
import { apiErrorText } from "@/lib/api-error";

/** Calls this app's API and turns every failure into a sentence a person can act on. */
export async function api<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), { method: init.method || (init.body === undefined ? "GET" : "POST"), signal: init.signal, ...(init.body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.body) }) });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(apiErrorText(data?.error, response.status === 504 ? "That took too long. Please try again." : "Something went wrong. Please try again."));
  return data as T;
}

export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    setError("");
    api<T>(path, { signal: controller.signal }).then(setData, (reason) => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [path, version]);
  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return { data, setData, error, reload, loading: Boolean(path) && !data && !error };
}
export const messageOf = (error: unknown) => apiErrorText(error instanceof Error ? error.message : "", "Something went wrong. Please try again.");
