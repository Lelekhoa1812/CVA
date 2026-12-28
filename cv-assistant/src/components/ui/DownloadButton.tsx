"use client";

import { useState, type ReactNode } from "react";
import { Problem } from "@/components/jobs/shared";
import { messageOf } from "@/lib/client";
import { fetchDownload, openBlob, saveBlob } from "@/lib/download";

type DownloadButtonProps = {
  href: string;
  filename?: string;
  className?: string;
  fallback: string;
  children: ReactNode;
  open?: boolean;
};

/** Fetches a private file, then saves or opens it. A failed request stays on the page with a way to try again. */
export default function DownloadButton({ href, filename, className, fallback, children, open = false }: DownloadButtonProps) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    setError("");
    try {
      const file = await fetchDownload(href, fallback);
      if (open) openBlob(file.blob);
      else saveBlob(file.blob, filename || file.filename || "download");
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-flex max-w-full flex-col items-start gap-2">
      <button type="button" className={className} disabled={busy} onClick={() => void run()}>{busy ? (open ? "Opening…" : "Downloading…") : children}</button>
      {error ? <Problem message={error} onRetry={() => void run()} /> : null}
    </span>
  );
}
