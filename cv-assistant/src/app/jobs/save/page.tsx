"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AddJob from "@/components/jobs/AddJob";
import { Skeleton } from "@/components/jobs/shared";
import ModuleShell from "@/components/ui/ModuleShell";
import { buildApiUrl } from "@/lib/api";
import { bookmarklet, readShared, type SharedJob } from "@/lib/jobs/bookmarklet";

const KEPT = "cva:shared-job";

export default function SaveJobPage() {
  const router = useRouter();
  const [shared, setShared] = useState<SharedJob | null | undefined>(undefined);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    const take = () => {
      // Kept for this tab, so a reload does not lose the job, and taken out of the address.
      let hash = window.location.hash;
      try {
        if (hash.startsWith("#job=")) sessionStorage.setItem(KEPT, hash);
        else hash = sessionStorage.getItem(KEPT) || "";
      } catch { /* A browser that blocks storage still shows the job once. */ }
      const job = readShared(hash);
      if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname);
      setShared((current) => job || current || null);
    };
    take();
    setCode(bookmarklet(window.location.origin, buildApiUrl("/").replace(/\/$/, "")));
    window.addEventListener("hashchange", take);
    return () => window.removeEventListener("hashchange", take);
  }, []);
  const forget = () => { try { sessionStorage.removeItem(KEPT); } catch { /* Nothing was kept. */ } };
  // React refuses a javascript: address in markup, and this one has to be there to be dragged to the bookmarks bar.
  const link = useCallback((node: HTMLAnchorElement | null) => { if (node && code) node.setAttribute("href", code); }, [code]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied("Copied. Make a new bookmark and paste this as its address.");
    } catch {
      setCopied("Your browser did not allow copying. Drag the button to your bookmarks bar instead.");
    }
  }

  return (
    <ModuleShell title={shared ? "Save this job" : "Save jobs from other sites"} description={shared ? "Check what was read from the page, then add it." : "Add a job from any website with one click."} actions={<Link href="/jobs" className="button-secondary">All jobs</Link>}>
      {shared === undefined ? <Skeleton /> : null}
      {shared ? (
        <AddJob key={shared.url + shared.title} initial={shared} onClose={() => { forget(); setShared(null); }} onAdded={(job) => { forget(); router.push(`/jobs/${job._id}`); }} />
      ) : null}
      {shared === null ? (
        <div className="panel max-w-2xl space-y-4 p-4 text-sm leading-6 sm:p-6">
          <h2 className="text-lg font-semibold">Set it up once</h2>
          <ol className="list-decimal space-y-2 pl-5">
            <li>Show your browser&apos;s bookmarks bar.</li>
            <li>Drag the button below onto it, or copy it and make a bookmark yourself.</li>
            <li>On a job advert, click the bookmark. Select the advert text first if the page is busy.</li>
          </ol>
          <div className="flex flex-wrap items-center gap-2">
            {/* eslint-disable-next-line jsx-a11y/anchor-is-valid */}
            <a ref={link} className="button-primary cursor-grab" onClick={(event) => { event.preventDefault(); setCopied("Drag this button to your bookmarks bar. Clicking it here does nothing."); }}>Save to CV Assistant</a>
            <button type="button" className="button-secondary" onClick={() => void copy()}>Copy bookmark</button>
          </div>
          <p role="status" className="text-muted-foreground">{copied}</p>
          <p className="text-muted-foreground">It reads only the page you click it on. Some sites block bookmarks like this; on those, use Add a job and paste the advert.</p>
        </div>
      ) : null}
    </ModuleShell>
  );
}
