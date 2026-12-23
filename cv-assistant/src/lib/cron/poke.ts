import { buildApiUrl } from "@/lib/api";
import { reportFailure } from "@/lib/report";

// Motivation vs Logic:
// Motivation: one function call lasts at most 300 seconds. Work that needs longer used to wait for the browser to ask again, so a closed tab stopped it.
// Logic: the call that ran out of time asks the sweep endpoint to carry on, which starts a fresh function. The address comes only from Vercel's own
// variables, never from a request, because the secret is sent to it. Anywhere else this does nothing and the schedule picks the work up.
export async function pokeSweep(): Promise<boolean> {
  const secret = process.env.CRON_SECRET?.trim();
  const host = process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : "";
  if (!secret || !host) return false;
  try {
    const response = await fetch(`https://${host}${buildApiUrl("/api/cron/sweep")}`, { headers: { authorization: `Bearer ${secret}` }, redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw Object.assign(new Error("The sweep refused"), { status: response.status });
    return true;
  } catch (error) {
    reportFailure("sweep-poke", error);
    return false;
  }
}
