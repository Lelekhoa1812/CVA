"use client";
import { useEffect, useState } from "react";
import AtsReport from "@/components/jobs/AtsReport";
import { api, messageOf } from "@/lib/client";
import type { AtsReport as Report } from "@/lib/jobs/ats-report";

async function base64(url: string) {
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  if (!response.ok) throw new Error("The PDF could not be read. Generate it again, then check.");
  const blob = await response.blob();
  if (!blob.size) throw new Error("The PDF could not be read. Generate it again, then check.");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("The PDF could not be read."));
    reader.readAsDataURL(blob);
  });
}

/** Reads the finished PDF back, as an applicant tracking system would, and compares it with the advert. */
export default function AtsCheck({ pdfUrl, jobText }: { pdfUrl: string | null; jobText: string }) {
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setReport(null), [pdfUrl, jobText]);
  if (!pdfUrl || jobText.trim().length < 80) return null;
  async function check() {
    setBusy(true);
    setError("");
    try {
      setReport((await api<{ report: Report }>("/api/ats-match", { body: { jobText, pdf: await base64(pdfUrl!) } })).report);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Keyword match</h3><button type="button" className="button-secondary" disabled={busy} onClick={() => void check()}>{busy ? "Reading the PDF…" : report ? "Check again" : "Check this resume"}</button></div>
      {error ? (
        <div role="alert" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-[hsl(var(--danger))]">
          <span>{error}</span>
          <button type="button" className="button-secondary min-h-11" disabled={busy} onClick={() => void check()}>Try again</button>
        </div>
      ) : null}
      {report ? <div className="mt-3"><AtsReport report={report} /></div> : <p className="mt-1 text-sm text-muted-foreground">See which of the advert&apos;s keywords this PDF contains.</p>}
    </section>
  );
}
